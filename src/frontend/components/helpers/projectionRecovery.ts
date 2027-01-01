// Projectors that lost their display: what is said about them, and how they are on again

import { get } from "svelte/store"
import { Main } from "../../../types/IPC/Main"
import type { OutputState } from "../../../types/Output"
import { axis, blockingIssues, projectionIssues, withoutWindow, type DisplayInfo, type ProjectionConfig, type ProjectionEnvironment, type Rect } from "../../../types/Projection"
import { bindDisplays, connectedDisplay, rebindDisplays, withSeen, type ProjectorChanges } from "../../../types/projectionDisplays"
import { requestMain } from "../../IPC/main"
import { outputs, outputState, projectionDisplays } from "../../stores"
import { newToast } from "../../utils/common"
import { translateText } from "../../utils/language"
import { applyProjection, startProjection, storeProjection } from "./projection"

/// DISPLAYS ///

/** Asks the main process for the displays, once; from then on it tells every change */
export async function findProjectors() {
    if (!get(projectionDisplays)) projectionDisplays.set((await requestMain(Main.PROJECTION_DISPLAYS)) || null)
}

/** after outputs are loaded, which may be from another day, as in a backup */
export async function findLoadedProjectors() {
    const environment = get(projectionDisplays)
    if (environment) updateOutputs((config) => bindDisplays(config, environment.displays, environment.operatorDisplayId))
    else await findProjectors()
}

/** for settings from another day that are not in an output yet */
export async function findDisplays(config: ProjectionConfig): Promise<ProjectionConfig> {
    await findProjectors()
    const environment = get(projectionDisplays)
    return environment ? bindDisplays(config, environment.displays, environment.operatorDisplayId) : config
}

/** From now on, each projector has the display it was set up with, whatever id the system gives to it now. Once, in the main window */
export function keepDisplaysFound() {
    let seen: DisplayInfo[] = []
    return projectionDisplays.subscribe((environment) => {
        if (!environment) return
        updateOutputs((config) => rebindDisplays(config, environment.displays, environment.operatorDisplayId, seen))
        seen = withSeen(seen, environment.displays)
    })
}

// not something to save: it is found again the next time
function updateOutputs(find: (config: ProjectionConfig) => ProjectionConfig) {
    Object.entries(get(outputs)).forEach(([id, { projection }]) => {
        if (!projection?.enabled) return
        const found = find(projection)
        if (found === projection) return

        storeProjection(id, found, false)
        applyProjection(id, false)
    })
}

/** turning on does not wait for the projectors that are not connected, as long as there is one */
export function canTurnOn(config: ProjectionConfig, environment: ProjectionEnvironment | null): boolean {
    if (!environment || environment.cannotDraw) return false
    const blocking = blockingIssues(projectionIssues(config, environment))
    return blocking.every((a) => a.code === "missing_display") && blocking.length < config.projectors.length
}

/// WITHOUT A PICTURE ///

// off: its display is there, but something closed the window, or it does not reconnect by itself
type Reason = "disconnected" | "operator" | "off"

/** the projectors that should have a picture and do not; none while they are off */
export function lostProjectors(config: ProjectionConfig, state: OutputState | null | undefined, environment: ProjectionEnvironment | null): { id: string; reason: Reason }[] {
    if (!environment || !state || (state.active !== true && !state.waiting)) return []

    return withoutWindow(config, state.displays || {}).map(({ id, screen }) => {
        const display = connectedDisplay(screen, environment.displays)
        if (!display) return { id, reason: "disconnected" }
        return { id, reason: display.id === environment.operatorDisplayId ? "operator" : "off" }
    })
}

export type LossNotice = { title: string; text: string; help: string }

/** one for each reason */
export function lossNotices(config: ProjectionConfig, state: OutputState | null | undefined, environment: ProjectionEnvironment | null): LossNotice[] {
    const lost = lostProjectors(config, state, environment)
    const on = Object.keys(state?.displays || {})
    const reasons: Reason[] = ["disconnected", "operator", "off"]

    return reasons.flatMap((reason) => {
        const ids = lost.filter((a) => a.reason === reason).map((a) => a.id)
        if (!ids.length) return []
        if (reason === "disconnected") return [disconnected(config, ids, on)]

        const names = namesOf(config, ids)
        return [{ title: text("no_picture", ids.length, names), text: text(reason === "operator" ? "lost_operator" : "lost_off", ids.length, names), help: "" }]
    })
}

function disconnected(config: ProjectionConfig, ids: string[], on: string[]): LossNotice {
    const help = translateText("projection.lost_help")
    if (ids.length === config.projectors.length) return { title: translateText("projection.lost_all"), text: translateText("projection.lost_all_returns"), help }

    const title = text("lost", ids.length, namesOf(config, ids))
    if (isWholeOn(config, on)) return { title, text: translateText("projection.lost_fit", null, [namesOf(config, on)]), help }

    const sides = config.arrangement === "column" ? ["top", "bottom"] : ["left", "right"]
    const isPair = config.projectors.length === 2
    const side = sides[config.projectors.findIndex((a) => a.id === ids[0])]
    return { title, text: isPair ? translateText(`projection.lost_${side}`) : text("lost_part", ids.length, namesOf(config, ids)), help }
}

function isWholeOn(config: ProjectionConfig, on: string[]): boolean {
    return config.onLost === "fit" && on.length === 1
}

function namesOf({ projectors }: ProjectionConfig, ids: string[]): string {
    return projectors
        .filter((a) => ids.includes(a.id))
        .map((a) => a.name)
        .join(", ")
}

function text(id: string, count: number, names: string): string {
    return translateText(`projection.${id}${count > 1 ? "_many" : ""}`, null, [names])
}

/** the operator is rarely looking at the settings when a cable comes loose */
export function projectorsChanged({ id, lost, back, on }: ProjectorChanges) {
    const config = get(outputs)[id]?.projection
    if (!config) return

    if (lost.length) {
        const isNoneOn = !on.length
        const { title, text } = disconnected(config, isNoneOn ? config.projectors.map((a) => a.id) : lost, on)
        newToast(`${title}. ${text}`)
    }
    if (back.length) newToast(text("returned", back.length, namesOf(config, back)))
}

/** asks if the picture appeared, when there is a display to open on */
export function retryProjectors(outputId: string) {
    const config = get(outputs)[outputId]?.projection
    const state = get(outputState).find((a) => a.id === outputId)
    if (!config) return

    if (lostProjectors(config, state, get(projectionDisplays)).some((a) => a.reason === "off")) return startProjection(outputId, config)
    const [notice] = lossNotices(config, state, get(projectionDisplays))
    if (notice) newToast(`${notice.title}. ${notice.help || notice.text}`)
}

/** what nobody sees of the canvas, in the previews */
export function darkAreas(config: ProjectionConfig, state: OutputState | null | undefined, environment: ProjectionEnvironment | null): Rect[] {
    const lost = lostProjectors(config, state, environment).map((a) => a.id)
    if (!lost.length || isWholeOn(config, Object.keys(state?.displays || {}))) return []

    const { start, size } = axis(config)
    const { projectors, canvas } = config
    const isLit = (index: number) => !lost.includes(projectors[index].id)
    return projectors.flatMap(({ region }, i) => {
        if (isLit(i)) return []
        const ends = projectors.slice(0, i).flatMap((a, j) => (isLit(j) ? [a.region[start] + a.region[size]] : []))
        const starts = projectors.slice(i + 1).flatMap((a, j) => (isLit(i + 1 + j) ? [a.region[start]] : []))
        const from = Math.max(0, region[start], ...ends)
        const to = Math.min(canvas[size], region[start] + region[size], ...starts)
        return to > from ? [{ x: 0, y: 0, ...canvas, [start]: from, [size]: to - from }] : []
    })
}
