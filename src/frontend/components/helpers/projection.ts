// Settings of a panoramic output: its projectors, the size of its canvas and its own style

import { uid } from "uid"
import { get } from "svelte/store"
import { OUTPUT } from "../../../types/Channels"
import type { OutputState } from "../../../types/Output"
import { canChangeWhileOn, changesDisplay, createProjection, fontSizeRatioFor, physicalOverlap, projectionIssues, type DisplayInfo, type ProjectionConfig, type ProjectionIssue, type Seam, type Size } from "../../../types/Projection"
import { activePopup, outputs, outputState, popupData, projectionDisplays, styles } from "../../stores"
import { translateText } from "../../utils/language"
import { send } from "../../utils/request"
import { clone } from "./array"
import { getCurrentStyle } from "./output"

// P1 and P2 are complementary: where their lines meet on the wall, the light adds up to white
export const PROJECTOR_COLORS = ["#1FB6D9", "#E04926", "#F2B632", "#5CC46A"]

/** what makes a new output panoramic; it gets its own copy of the style, because the text size depends on the canvas */
export function createPanoramicOutput(styleId: string) {
    const projection = createProjection()
    return { invisible: true, projection, bounds: boundsOf(projection.canvas), style: createPanoramicStyle(styleId, projection.canvas) }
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

/** whether projectors that are on use something else than the saved settings */
export function hasUnappliedChanges(saved: ProjectionConfig, inUse: OutputState | null | undefined): boolean {
    if (!inUse?.config) return false
    return JSON.stringify(inUse.config) !== JSON.stringify(saved) || changesDisplay(saved, inUse.displays || {})
}

export function saveProjection(outputId: string, config: ProjectionConfig) {
    const saved = get(outputs)[outputId]?.projection
    if (!saved || JSON.stringify(saved) === JSON.stringify(config)) return

    storeProjection(outputId, config)
    applyProjection(outputId)
}

/** gives the saved settings to projectors that are on; if one goes to another display, asks if the picture appeared */
export function applyProjection(outputId: string) {
    const { enabled, projection } = get(outputs)[outputId]
    if (!enabled || !projection) return

    const inUse = projectionInUse(outputId)
    if (inUse && projectorsAccept(projection, inUse)) {
        // the answer of the main process corrects it; until then the page would say that this is not applied
        outputState.update((a) => a.map((state) => (state === inUse ? { ...state, config: projection } : state)))
        if (changesDisplay(projection, inUse.displays || {})) return startProjection(outputId, projection)
    }
    send(OUTPUT, ["SET_VALUE"], { id: outputId, key: "projection", value: projection })
}

/** turns the projectors on, or changes their displays, and asks if the picture appeared. The main process counts the time */
export function startProjection(outputId: string, config: ProjectionConfig) {
    send(OUTPUT, ["PROJECTION_START"], { id: outputId, config })
    popupData.set({ outputId, popupTitle: "projection.confirm_title" })
    activePopup.set("confirm_projection")
}

/** nobody confirmed the picture; config: the settings from before, or null when the projectors were off */
export function projectionReverted({ id, config }: { id: string; config: ProjectionConfig | null }) {
    if (get(activePopup) === "confirm_projection" && get(popupData).outputId === id) activePopup.set(null)
    if (config && get(outputs)[id]?.projection) storeProjection(id, config)
}

function projectorsAccept(config: ProjectionConfig, inUse: OutputState): boolean {
    const environment = get(projectionDisplays)
    return !environment || canChangeWhileOn(config, projectionIssues(config, environment), inUse.displays || {})
}

function storeProjection(outputId: string, config: ProjectionConfig) {
    outputs.update((a) => {
        a[outputId].projection = config
        return a
    })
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
