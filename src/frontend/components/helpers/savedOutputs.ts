// Saved outputs: the setup of an output is kept, so it can be closed, opened again, or changed for another one

import { get } from "svelte/store"
import { uid } from "uid"
import { OUTPUT } from "../../../types/Channels"
import type { Output } from "../../../types/Output"
import { isSameSetup, setupOf, venueFor, type SavedOutput } from "../../../types/savedOutputs"
import { AudioAnalyser } from "../../audio/audioAnalyser"
import { checkPrimaryOutputRouting, createOutputAudioChannel, removeOutputAudioChannel, syncOutputAudioChannels } from "../../audio/routing/audioRoutingInit"
import { currentOutputSettings, outputs, outputState, projectionDisplays, savedOutputs, special, styles, toggleOutputEnabled } from "../../stores"
import { newToast } from "../../utils/common"
import { translateText } from "../../utils/language"
import { confirmCustom } from "../../utils/popup"
import { send } from "../../utils/request"
import { save } from "../../utils/save"
import { clone } from "./array"
import { checkFFmpeg, keepNormalOutput, primaryOutput, refreshOut, toggleOutputs } from "./output"
import { markOutputsUnsaved, sizeLabel } from "./projection"
import { findDisplays } from "./projectionRecovery"

/** the saved output of an open one, and whether the open one is different now */
export function savedState(output: Output | undefined, list: SavedOutput[]): { entry: SavedOutput | null; isChanged: boolean } {
    const entry = list.find((a) => a.id === output?.savedId) || null
    return { entry, isChanged: !!output && !!entry && !isSameSetup(entry.setup, setupOf(output)) }
}

/** `name`: as a new one; the open output takes the name too */
export function saveOutput(outputId: string, name = "") {
    storeOutput(outputId, name)
    save()
}

function storeOutput(outputId: string, name = "") {
    const output = get(outputs)[outputId]
    if (!output) return

    const current = name ? null : savedState(output, get(savedOutputs)).entry
    const id = current?.id || uid()
    if (name || output.savedId !== id) {
        outputs.update((a) => {
            a[outputId] = { ...a[outputId], savedId: id, ...(name && { name }) }
            return a
        })
        if (name) syncOutputAudioChannels()
    }

    const saved = get(outputs)[outputId]
    const style = get(styles)[saved.style || ""]
    const entry: SavedOutput = { id, outputId, updatedAt: Date.now(), setup: setupOf(saved), ...(style && { style: clone(style) }) }
    savedOutputs.update((a) => (current ? a.map((b) => (b.id === id ? entry : b)) : [...a, entry]))
}

/** not in the undo history: opening it again is the way back */
export function saveAndCloseOutput(outputId: string) {
    const name = get(outputs)[outputId]?.name
    if (!name) return

    storeOutput(outputId)
    removeOutput(outputId)
    keepNormalOutput()
    if (get(currentOutputSettings) === outputId) currentOutputSettings.set(Object.keys(get(outputs))[0])

    newToast(translateText("saved_outputs.closed", null, [name]))
    save()
}

function removeOutput(outputId: string) {
    outputs.update((a) => {
        delete a[outputId]
        return a
    })
    removeOutputAudioChannel(outputId)
}

/**
 * The open output that leaves when this one is opened, if any: the venue of a panoramic output is changed in its own tab,
 * and the output that is only there because no other was left is not needed anymore
 */
export function replacedBy({ setup }: SavedOutput, outputId: string): string {
    if (setup.projection?.enabled && get(outputs)[outputId]?.projection?.enabled) return outputId
    return setup.stageOutput ? "" : Object.keys(get(outputs)).find(isPlaceholder) || ""
}

function isPlaceholder(outputId: string): boolean {
    const output = get(outputs)[outputId]
    if (outputId !== "default" || output.savedId) return false
    // its window is placed on a screen by itself
    const { bounds, screen } = output
    return isSameSetup(setupOf(output), setupOf({ ...primaryOutput(), bounds, screen }))
}

/** what would be lost by opening it; empty: nothing */
export function openingWarnings(entry: SavedOutput, outputId: string): string[] {
    const replacedId = replacedBy(entry, outputId)
    const output = get(outputs)[replacedId]
    if (!output) return []

    const { entry: current, isChanged } = savedState(output, get(savedOutputs))
    const isLost = !isPlaceholder(replacedId) && (!current || isChanged)
    return [...(isLost ? [translateText("saved_outputs.not_saved", null, [output.name])] : []), ...(isOn(replacedId) ? [translateText("saved_outputs.turns_off", null, [output.name])] : [])]
}

function isOn(outputId: string): boolean {
    return get(outputState).some((a) => a.id === outputId && (a.active === true || a.waiting))
}

export function openIdOf(entry: SavedOutput, list = get(outputs)): string {
    return Object.keys(list).find((id) => list[id].savedId === entry.id) || ""
}

/** in a tab of its own, or in the one of the output that it replaces (see replacedBy). Already open: goes there */
export async function openSavedOutput(entry: SavedOutput, outputId = "") {
    if (openIdOf(entry)) return currentOutputSettings.set(openIdOf(entry))
    if (entry.setup.rtmp && !(await checkFFmpeg())) return

    const setup = clone(entry.setup)
    // the system may have given other ids to the displays
    if (setup.projection?.enabled) setup.projection = await findDisplays(setup.projection)
    bringStyle(entry)

    const replacedId = replacedBy(entry, outputId)
    const replaced = get(outputs)[replacedId]
    if (isOn(replacedId)) {
        toggleOutputs([replacedId], { state: false })
        // the answer comes later, and until then the new one would have the size of what is on
        outputState.update((a) => a.filter((b) => b.id !== replacedId))
    }

    toggleOutputEnabled.set(true) // disable preview output transitions (to prevent visual svelte bug)

    let id = replacedId
    let now: Partial<Output> = { enabled: true, active: true }
    if (replaced && !isPlaceholder(replacedId)) {
        // what is bound to it, and what it is showing, stay
        now = { enabled: replaced.enabled, active: replaced.active, out: replaced.out, ...(replaced.hideFromPreview && { hideFromPreview: true }) }
    } else {
        id = entry.outputId && (!get(outputs)[entry.outputId] || entry.outputId === replacedId) ? entry.outputId : uid()
        if (replaced && id !== replacedId) removeOutput(replacedId)
    }

    const output = { ...setup, ...now, savedId: entry.id } as Output
    outputs.update((a) => ({ ...a, [id]: output }))
    currentOutputSettings.set(id)
    markOutputsUnsaved()

    if (output.enabled) {
        send(OUTPUT, ["CREATE"], { ...output, id })
        AudioAnalyser.recorderActivate()
    }
    if (isNetwork(output)) createOutputAudioChannel(id)
    else {
        removeOutputAudioChannel(id)
        if (!output.stageOutput) checkPrimaryOutputRouting()
    }
    syncOutputAudioChannels()
    refreshOut([id])
}

function isNetwork({ ndi, omt, webrtc, rtmp }: Output): boolean {
    return !!(ndi || omt || webrtc || rtmp)
}

function bringStyle({ setup, style }: SavedOutput) {
    if (!setup.style || !style || get(styles)[setup.style]) return
    styles.update((a) => ({ ...a, [setup.style!]: clone(style) }))
}

export function duplicateSavedOutput({ id, setup, style }: SavedOutput) {
    const names = get(savedOutputs).map((a) => a.setup.name)
    let n = 2
    while (names.includes(`${setup.name} ${n}`)) n++

    savedOutputs.update((a) => {
        const copy = clone({ id: uid(), updatedAt: Date.now(), setup: { ...setup, name: `${setup.name} ${n}` }, ...(style && { style }) })
        const index = a.findIndex((b) => b.id === id)
        return [...a.slice(0, index + 1), copy, ...a.slice(index + 1)]
    })
    save()
}

/** an open one stays open. Returns whether it was deleted */
export async function deleteSavedOutput({ id, setup }: SavedOutput): Promise<boolean> {
    const isOpen = Object.values(get(outputs)).some((a) => a.savedId === id)
    const question = translateText("saved_outputs.confirm_delete", null, [setup.name])
    if (!(await confirmCustom(isOpen ? `${question} ${translateText("saved_outputs.stays_open")}` : question))) return false

    savedOutputs.update((a) => a.filter((b) => b.id !== id))
    save()
    return true
}

/** "2 projetores · 3552 × 1080 · malha 5 × 5", or the kind of output and its size */
export function savedDetails({ setup }: SavedOutput): string {
    const { projection, bounds, forcedResolution } = setup
    if (!projection?.enabled) {
        const size = forcedResolution?.width ? forcedResolution : bounds
        return [kindOf(setup), sizeLabel(size)].join(" · ")
    }

    const mesh = projection.projectors.find((a) => a.mesh)?.mesh
    const shape = mesh ? translateText("saved_outputs.mesh", null, [`${mesh.cols} × ${mesh.rows}`]) : translateText("projection.four_corners")
    return [translateText("saved_outputs.projectors", null, [String(projection.projectors.length)]), sizeLabel(projection.canvas), shape].join(" · ")
}

function kindOf(setup: SavedOutput["setup"]): string {
    if (setup.stageOutput) return translateText("menu.stage")
    if (setup.blackmagic) return "Blackmagic Design"
    if (setup.ndi) return "NDI"
    if (setup.omt) return "OMT"
    if (setup.webrtc) return "WebRTC"
    if (setup.rtmp) return "RTMP"
    return translateText("settings.window")
}

/// VENUES ///

/**
 * From now on, a panoramic output whose projectors are not the connected ones opens the saved one that was set up for those.
 * Only while it is off. One with changes that were not saved stays, with a message. Once, in the main window, after the displays are found
 */
export function keepVenue() {
    projectionDisplays.subscribe((environment) => environment && findVenues())
}

let lastSuggested = ""

function findVenues() {
    const environment = get(projectionDisplays)!
    if (get(special).recognizeVenue === false || !get(savedOutputs).length) return

    for (const [id, output] of Object.entries(get(outputs))) {
        if (!output.enabled || !output.projection?.enabled) continue

        const open = Object.values(get(outputs)).map((a) => a.savedId)
        const venue = venueFor(output.projection, get(savedOutputs), environment)
        if (!venue || open.includes(venue.id)) continue

        const { entry, isChanged } = savedState(output, get(savedOutputs))
        if (!entry || isChanged || isOn(id)) {
            // once for these displays: they are also told when only the FreeShow window moved
            const suggested = [venue.id, ...environment.displays.map((a) => a.id)].join()
            if (suggested !== lastSuggested) newToast(translateText("saved_outputs.venue_fits", null, [venue.setup.name]))
            lastSuggested = suggested
            continue
        }

        newToast(translateText("saved_outputs.venue_opened", null, [venue.setup.name]))
        return openSavedOutput(venue, id)
    }
}
