// Settings of a panoramic output: its projectors, the size of its canvas and its own style

import { uid } from "uid"
import { get } from "svelte/store"
import { OUTPUT } from "../../../types/Channels"
import type { Output, Outputs, OutputState } from "../../../types/Output"
import { canChangeWhileOn, changesDisplay, createProjection, fontSizeRatioFor, physicalOverlap, projectionIssues, withoutWindow, type DisplayInfo, type ProjectionConfig, type ProjectionEnvironment, type ProjectionIssue, type ProjectorConfig, type Rect, type Seam, type Size } from "../../../types/Projection"
import { activePopup, outputDisplay, outputs, outputState, popupData, projectionDisplays, saved, styles } from "../../stores"
import { translateText } from "../../utils/language"
import { send } from "../../utils/request"
import { clone } from "./array"
import { getCurrentStyle, isDisplayOutput } from "./output"

// P1 and P2 are complementary: where their lines meet on the wall, the light adds up to white
export const PROJECTOR_COLORS = ["#1FB6D9", "#E04926", "#F2B632", "#5CC46A"]

/** what makes a new output panoramic; it gets its own copy of the style, because the text size depends on the canvas */
export function createPanoramicOutput(styleId: string) {
    const projection = createProjection()
    return { invisible: true, projection, bounds: boundsOf(projection.canvas), style: createPanoramicStyle(styleId, projection.canvas) }
}

/** a stage output is never panoramic, whatever was chosen */
export function setupFor(type: "normal" | "stage", setup: { localType: string; networkType: string }) {
    return type === "stage" && setup.localType === "panoramic" ? { ...setup, localType: "window" } : setup
}

function createPanoramicStyle(styleId: string, canvas: Size): string {
    const id = uid()

    styles.update((a) => {
        const source = clone(getCurrentStyle(a, styleId))
        const names = Object.values(a).map((style) => style.name)
        // as when the first style is made in its own settings (StylesTabs.svelte)
        if (!names.length) a.default = getCurrentStyle(a, "")

        const baseName = translateText("projection.panoramic")
        let name = baseName
        for (let n = 2; names.includes(name); n++) name = `${baseName} ${n}`

        a[id] = { ...source, name, aspectRatio: { width: 16, height: 9, ...source.aspectRatio, outputResolutionAsRatio: true, fontSizeRatio: fontSizeRatioFor(canvas) } }
        return a
    })

    return id
}

/** what the projectors use; null when they are off */
export function projectionInUse(outputId: string, states = get(outputState)): OutputState | null {
    const state = states.find((a) => a.id === outputId)
    return get(outputs)[outputId]?.enabled && state?.active === true ? state : null
}

/** `apply`: what the button that applies them can do; null when it has nothing to do */
export type UnappliedNotice = { texts: string[]; apply: "ready" | "blocked" | null }

/** what the projectors that are on do not show, and why; null: they show the settings */
export function unappliedNotice(projection: ProjectionConfig, inUse: OutputState | null | undefined, environment: ProjectionEnvironment | null): UnappliedNotice | null {
    if (!inUse?.config) return null

    const displays = inUse.displays || {}
    const isAccepted = !!environment && projectorsAccept(projection, inUse, environment)
    const dark = environment ? withoutWindow(projection, displays) : []
    const isReturning = (a: ProjectorConfig) => isConnected(a, environment)
    // something else also keeps it off: then the button does not turn it on
    const isBlocked = !isAccepted && dark.some(isReturning)
    const isChanged = JSON.stringify(inUse.config) !== JSON.stringify(projection) || changesDisplay(projection, displays)

    const texts = [
        ...withoutPicture(
            "no_picture_disconnected",
            dark.filter((a) => !isReturning(a))
        ),
        ...withoutPicture("no_picture", isBlocked ? [] : dark.filter(isReturning)),
        ...(isChanged || isBlocked ? [translateText("projection.unapplied")] : [])
    ]
    if (!texts.length) return null

    const canChange = isChanged || dark.some(isReturning)
    return { texts, apply: canChange ? (isAccepted ? "ready" : "blocked") : null }
}

function withoutPicture(text: string, projectors: ProjectorConfig[]): string[] {
    if (!projectors.length) return []
    return [translateText(`projection.${text}${projectors.length > 1 ? "_many" : ""}`, null, [projectors.map((a) => a.name).join(", ")])]
}

// about 30 times a second. Each time, the settings page is drawn again by the graphics card that also draws the projectors:
// with every display frame, a computer that is busy with something else would drop frames on the wall
const ADJUST_INTERVAL = 30 // ms

let lastAdjusted = -ADJUST_INTERVAL

/** in a display frame, about 30 times a second: for everything that is drawn again while the pointer moves */
export function inAdjustFrame(run: () => void) {
    requestAnimationFrame(function wait(time) {
        if (time - lastAdjusted < ADJUST_INTERVAL) return void requestAnimationFrame(wait)
        lastAdjusted = time
        run()
    })
}

const adjustments = new Map<string, ((config: ProjectionConfig) => ProjectionConfig)[]>()

/**
 * For changes that follow the pointer or a held key: saves in a display frame, with every change until then.
 * Never moves a projector to another display, which would ask in the middle of a drag: until "Apply", the projectors ignore it
 */
export function adjustProjection(outputId: string, change: (config: ProjectionConfig) => ProjectionConfig) {
    const waiting = adjustments.get(outputId)
    if (waiting) return void waiting.push(change)

    const changes = [change]
    adjustments.set(outputId, changes)
    inAdjustFrame(() => {
        adjustments.delete(outputId)
        const saved = get(outputs)[outputId]?.projection
        if (!saved) return

        const adjusted = changes.reduce((config, apply) => apply(config), saved)
        saveProjection(outputId, adjusted, false)
    })
}

export function saveProjection(outputId: string, config: ProjectionConfig, mayAsk = true) {
    const saved = get(outputs)[outputId]?.projection
    if (!saved || JSON.stringify(saved) === JSON.stringify(config)) return

    storeProjection(outputId, config)
    applyProjection(outputId, mayAsk)
}

/**
 * Gives the saved settings to projectors that are on. If one goes to another display, or has to be turned on again, asks if the picture appeared.
 * Not allowed to ask: a move changes nothing, and one that is off stays off
 */
export function applyProjection(outputId: string, mayAsk = true) {
    const { enabled, projection } = get(outputs)[outputId]
    if (!enabled || !projection) return

    const inUse = projectionInUse(outputId)
    const displays = inUse?.displays || {}
    const environment = get(projectionDisplays)
    const isMoved = !!inUse && changesDisplay(projection, displays)
    if (inUse && (!isMoved || mayAsk) && projectorsAccept(projection, inUse, environment)) {
        // the answer of the main process corrects it; until then the page would say that this is not applied
        outputState.update((a) => a.map((state) => (state === inUse ? { ...state, config: projection } : state)))

        const turnsOn = withoutWindow(projection, displays).some((a) => isConnected(a, environment))
        if (mayAsk && (isMoved || turnsOn)) return startProjection(outputId, projection)
    }
    send(OUTPUT, ["SET_VALUE"], { id: outputId, key: "projection", value: projection, revision: nextRevision(outputId) })
}

/** turns the projectors on, or changes their displays, and asks if the picture appeared. The main process counts the time */
export function startProjection(outputId: string, config: ProjectionConfig) {
    // the whole output, in case its window has to be made again
    send(OUTPUT, ["PROJECTION_START"], { id: outputId, config, output: { ...get(outputs)[outputId], id: outputId }, revision: nextRevision(outputId) })
    popupData.set({ outputId, popupTitle: "projection.confirm_title" })
    activePopup.set("confirm_projection")
}

let revision = 0
const lastSent: { [outputId: string]: number } = {}

function nextRevision(outputId: string): number {
    return (lastSent[outputId] = ++revision)
}

/** the state to keep: an answer from before the last settings sent says nothing about those, and their own is on its way */
export function withLatestConfig(answer: OutputState, current: OutputState | undefined): OutputState {
    const isLate = (answer.revision ?? 0) < (lastSent[answer.id] ?? 0)
    return isLate && answer.config && current?.config ? { ...answer, config: current.config } : answer
}

let lastOutputs = { projections: "", others: "" }

/**
 * Whether nothing but the settings of a projection changed since the last call. Only the projectors use them, and they get their own message:
 * during an adjustment, sending the whole list with every frame would take time from the page that draws the output
 */
export function onlyProjectionChanged(all: Outputs): boolean {
    const outputList = Object.entries(all)
    const hasProjection = outputList.some(([_, a]) => a.projection)
    const projections = hasProjection ? JSON.stringify(outputList.map(([_, a]) => a.projection)) : ""
    const others = hasProjection ? JSON.stringify(outputList.map(([id, { projection: _, ...output }]) => [id, output])) : ""

    const isOnly = hasProjection && others === lastOutputs.others && projections !== lastOutputs.projections
    lastOutputs = { projections, others }
    return isOnly
}

/** to compare on the wall, while a button is pressed; never saved */
export function showUnblended(outputId: string, active: boolean) {
    send(OUTPUT, ["PROJECTION_UNBLENDED"], { id: outputId, active })
}

/** nobody confirmed the picture; config: the settings from before, or null when the projectors were off */
export function projectionReverted({ id, config }: { id: string; config: ProjectionConfig | null }) {
    if (get(activePopup) === "confirm_projection" && get(popupData).outputId === id) activePopup.set(null)
    if (config && get(outputs)[id]?.projection) storeProjection(id, config)
}

// null: not known yet, so the main process decides
function projectorsAccept(config: ProjectionConfig, inUse: OutputState, environment: ProjectionEnvironment | null): boolean {
    return !environment || canChangeWhileOn(config, projectionIssues(config, environment), inUse.displays || {})
}

function isConnected({ screen }: ProjectorConfig, environment: ProjectionEnvironment | null): boolean {
    return !environment || environment.displays.some((a) => a.id === screen?.id)
}

function storeProjection(outputId: string, config: ProjectionConfig) {
    outputs.update((a) => {
        a[outputId].projection = config
        return a
    })

    // save.ts does not watch the outputs: without this, closing the app would lose the change without a word
    hasUnsavedProjection = true
    saved.set(false)
}

/// SAVING ///

// a projection changed after the last save took its settings
let hasUnsavedProjection = false

/** a save starts, with every projection as it is now */
export function projectionsTaken() {
    hasUnsavedProjection = false
}

/**
 * From now on, a changed projection stays unsaved until a save takes it. `saved` alone could lose it when the app closes:
 * loading a show, or a save that started before the change, sets it back to true some time later. Once, in the main window.
 */
export function keepUnsaved() {
    saved.subscribe((isSaved) => {
        if (isSaved && hasUnsavedProjection) saved.set(false)
    })
}

/// DELETED ///

/**
 * From now on, a panoramic output that leaves the store (deleted, or its creation undone) is closed in the main process too:
 * its projectors would have no button left. Other outputs are only closed when disabled. Once, in the main window.
 */
export function closeDeletedPanoramics() {
    let panoramics: string[] = []
    outputs.subscribe((a) => {
        panoramics.filter((id) => !a[id]).forEach((id) => send(OUTPUT, ["REMOVE"], { id }))
        panoramics = Object.keys(a).filter((id) => a[id].projection?.enabled)
    })
}

/// OTHER OUTPUTS ///

/**
 * From now on, while a panoramic output is enabled, the on/off button of the top bar is "on" as long as any output is on:
 * one press always turns all of them off. Without one, only the rule in receivers.ts (OUTPUT_STATE) counts. Once, in the main window.
 */
export function keepDisplayButton() {
    outputs.subscribe(updateDisplayButton)
    outputState.subscribe(updateDisplayButton)
}

let hadPanoramic = false
function updateDisplayButton() {
    const displayed = Object.entries(get(outputs)).filter(([_, a]) => a.enabled && isDisplayOutput(a))
    const hasPanoramic = displayed.some(([_, a]) => a.projection?.enabled)
    // once more after the last one is gone: it may have been the only output that was on
    if (!hasPanoramic && !hadPanoramic) return
    hadPanoramic = hasPanoramic

    const isOn = (id: string) => get(outputState).find((a) => a.id === id)?.active === true
    outputDisplay.set(displayed.some(([id]) => isOn(id)))
}

/** other enabled outputs on the display of a projector; only a warning, it can be on purpose */
export function sharedDisplayWarnings(outputId: string, { screen }: ProjectorConfig, allOutputs: Outputs, displays: DisplayInfo[]): string[] {
    const display = displays.find((a) => a.id === screen?.id)
    if (!display) return []

    return Object.entries(allOutputs).flatMap(([id, output]) => {
        if (id === outputId || !output.enabled) return []

        const text = translateText("projection.shared_display", null, [output.name])
        if (output.projection?.enabled) return output.projection.projectors.some((a) => a.screen?.id === display.id) ? [text] : []
        return !output.invisible && opensOn(output, display, displays) ? [`${text} ${translateText("projection.stays_in_front")}`] : []
    })
}

// where the main process puts the window: OutputVisibility.resolveOutputBounds
function opensOn({ bounds, boundsLocked, screen }: Output, display: DisplayInfo, displays: DisplayInfo[]): boolean {
    const x = bounds.x + bounds.width / 2
    const y = bounds.y + bounds.height / 2
    const hasCenter = ({ bounds: a }: DisplayInfo) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height

    if (!boundsLocked && !displays.some(hasCenter)) return screen === display.id
    // one window can also cover several displays
    return hasCenter(display) || coveredShare(display.bounds, bounds) > 0.5
}

function coveredShare(area: Rect, by: Rect): number {
    const width = Math.min(area.x + area.width, by.x + by.width) - Math.max(area.x, by.x)
    const height = Math.min(area.y + area.height, by.y + by.height) - Math.max(area.y, by.y)
    return (Math.max(0, width) * Math.max(0, height)) / (area.width * area.height)
}

/// SIZE ///

/**
 * From now on, every panoramic output has the size of its canvas: the one the projectors use while they are on,
 * and the saved one otherwise. Once, in the main window: whatever changes an output or its state goes through these stores.
 */
export function keepCanvasSize() {
    outputs.subscribe(fitToCanvas)
    outputState.subscribe(fitToCanvas)
}

function fitToCanvas() {
    Object.entries(get(outputs)).forEach(([id, { enabled, projection, bounds: previous, style }]) => {
        if (!projection?.enabled) return

        const bounds = boundsOf((projectionInUse(id)?.config || projection).canvas)
        if (previous.width === bounds.width && previous.height === bounds.height) return

        outputs.update((a) => {
            a[id].bounds = bounds
            return a
        })
        updateFontSizeRatio(style || "", previous, bounds)
        if (enabled) send(OUTPUT, ["UPDATE_BOUNDS"], { id, bounds })
    })
}

// a value changed by hand stays
function updateFontSizeRatio(styleId: string, previous: Size, canvas: Size) {
    const aspectRatio = get(styles)[styleId]?.aspectRatio
    if (!aspectRatio?.outputResolutionAsRatio || aspectRatio.fontSizeRatio !== fontSizeRatioFor(previous)) return

    const fontSizeRatio = fontSizeRatioFor(canvas)
    if (fontSizeRatio === aspectRatio.fontSizeRatio) return
    styles.update((a) => {
        a[styleId].aspectRatio = { ...aspectRatio, fontSizeRatio }
        return a
    })
}

function boundsOf({ width, height }: Size) {
    return { x: 0, y: 0, width, height }
}

/** the seams between projectors that do overlap */
export function visibleSeams(config: ProjectionConfig): Seam[] {
    return config.seams.filter((_, i) => {
        const { start, end } = physicalOverlap(config, i)
        return start < end
    })
}

/// TEXTS ///

/** "Left" and "Right", or "Top" and "Bottom"; only a pair has clear sides */
export function projectorSide({ projectors, arrangement }: ProjectionConfig, index: number): string {
    if (projectors.length !== 2) return ""
    const sides = arrangement === "column" ? ["top", "bottom"] : ["left", "right"]
    return translateText(`projection.${sides[index]}`)
}

export function projectorLabel(config: ProjectionConfig, index: number): string {
    return [config.projectors[index].name, projectorSide(config, index)].filter(Boolean).join(" · ")
}

/** `index`: in the list of displays, as shown by "Identify screens" */
export function displayDetails(display: DisplayInfo, index: number, show: "name" | "size"): string {
    const { bounds, scaleFactor, frequency } = display
    const size = sizeLabel({ width: Math.round(bounds.width * scaleFactor), height: Math.round(bounds.height * scaleFactor) })
    return [translateText("projection.screen_number", null, [String(index + 1)]), show === "name" ? display.label : size, frequency ? `${Math.round(frequency)} Hz` : ""].filter(Boolean).join(" · ")
}

export function sizeLabel({ width, height }: Size): string {
    return `${width} × ${height}`
}

export function issueText(code: ProjectionIssue["code"]): string {
    return translateText(`projection.${code}`)
}

export function identifyDisplays() {
    // numbered by position in this list
    send(OUTPUT, ["IDENTIFY_SCREENS"], get(projectionDisplays)?.displays || [])
}
