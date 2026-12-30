// Settings of a panoramic output: its projectors, the size of its canvas and its own style

import { uid } from "uid"
import { get } from "svelte/store"
import { OUTPUT } from "../../../types/Channels"
import { canChangeWhileOn, createProjection, fontSizeRatioFor, physicalOverlap, projectionIssues, type DisplayInfo, type ProjectionConfig, type ProjectionIssue, type Seam, type Size } from "../../../types/Projection"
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

export function isProjectionOn(outputId: string, states = get(outputState)): boolean {
    return !!get(outputs)[outputId]?.enabled && states.find((a) => a.id === outputId)?.active === true
}

/** saves the settings and applies them; `confirm`: projectors that are on ask if the picture appeared, and go back without an answer */
export function saveProjection(outputId: string, config: ProjectionConfig, { confirm = false } = {}) {
    const output = get(outputs)[outputId]
    if (!output?.projection) return

    const followsCanvas = projectorsAccept(outputId, config)
    const sameCanvas = !followsCanvas || (output.bounds.width === config.canvas.width && output.bounds.height === config.canvas.height)
    if (sameCanvas && JSON.stringify(output.projection) === JSON.stringify(config)) return

    storeProjection(outputId, config, followsCanvas)

    if (!output.enabled) return
    if (confirm && followsCanvas && isProjectionOn(outputId)) startProjection(outputId, config)
    else send(OUTPUT, ["SET_VALUE"], { id: outputId, key: "projection", value: config })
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
    if (config && get(outputs)[id]?.projection) storeProjection(id, config, true)
}

// the size of the picture stays with the settings the projectors are using
function projectorsAccept(outputId: string, config: ProjectionConfig): boolean {
    const environment = get(projectionDisplays)
    if (!environment || !isProjectionOn(outputId)) return true

    const inUse = get(outputState).find((a) => a.id === outputId)?.displays || {}
    return canChangeWhileOn(config, projectionIssues(config, environment), inUse)
}

function storeProjection(outputId: string, config: ProjectionConfig, followsCanvas: boolean) {
    const previous = get(outputs)[outputId].bounds
    const bounds = boundsOf(config.canvas)
    const resized = followsCanvas && (previous.width !== bounds.width || previous.height !== bounds.height)

    outputs.update((a) => {
        a[outputId].projection = config
        if (resized) a[outputId].bounds = bounds
        return a
    })
    if (!resized) return

    updateFontSizeRatio(get(outputs)[outputId].style || "", previous, bounds)
    if (get(outputs)[outputId].enabled) send(OUTPUT, ["UPDATE_BOUNDS"], { id: outputId, bounds })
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
