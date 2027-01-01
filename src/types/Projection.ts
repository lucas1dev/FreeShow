// Panoramic projection: one virtual canvas shared by several projectors.
// Pure module (no Electron, no DOM), imported by both the main process and the interface.

import { connectedDisplay } from "./projectionDisplays"

export type Size = { width: number; height: number }
export type Rect = Size & { x: number; y: number }
export type Point = { x: number; y: number }
export type Seam = { start: number; end: number } // virtual canvas px, along the arrangement axis
export type BlendCurve = "cosine" | "linear" | "smooth" // smooth: 3t² − 2t³
export type Corners = [Point, Point, Point, Point] // TL, TR, BR, BL; 0..1 of the projector
export type ProjectionMesh = { cols: number; rows: number; offsets: Point[]; smooth: boolean } // offsets 0..1

export interface ProjectorConfig {
    id: string // "p1", "p2"...
    name: string
    // width and height in physical px; x and y: where the system had it placed, in points, when all projectors were on.
    // found: until they all are, whether it was only taken for it, as identical ones cannot be told apart, or chosen by the operator
    screen: { id: string; label: string; width: number; height: number; x?: number; y?: number; found?: "guess" | "hand" } | null
    output: Size
    area?: Rect // points; the part of the display it uses, if not all of it (only in a "span")
    region: Rect // virtual canvas px; may go past the edge, and the excess stays black
    corners: Corners
    mesh: ProjectionMesh | null
    brightness: number // 0..1
    gain: [number, number, number]
}
export interface ProjectionConfig {
    enabled: boolean
    canvas: Size
    arrangement: "row" | "column"
    layout: "auto" | "manual" | "span" // manual: start and size per projector; span: an ordinary output over several displays, never saved
    overlap: number // px, auto layout only
    seams: Seam[] // seams[i]: between projectors[i] and projectors[i + 1]
    curve: BlendCurve
    gamma: number
    blackLevel: number // 0..0.2
    onLost: "keep" | "fit" // what is left when a projector loses its display: its own part, or the whole picture
    reconnect?: boolean // false: it stays off when its display is back
    projectors: ProjectorConfig[]
}
export type DisplayInfo = { id: string; label: string; bounds: Rect; scaleFactor: number; frequency: number } // bounds in points, as in Electron
export type ProjectionIssue = { code: "no_display" | "missing_display" | "duplicate_display" | "operator_display" | "no_overlap" | "triple_overlap" | "mixed_refresh"; projectorId: string }

/**
 * What the main process knows about the displays. `windowed`: the projectors are simulated by windows.
 * `maxDisplays`: how many this computer accepts, when that is known. `cannotDraw`: why the projectors would stay black
 */
export type ProjectionEnvironment = { displays: DisplayInfo[]; operatorDisplayId: string; windowed: boolean; maxDisplays?: number; cannotDraw?: "acceleration" | "graphics" }
/** the display each projector that has a window uses, by projector id; null when it is simulated by a window */
export type DisplaysInUse = { [projectorId: string]: string | null }

export const MIN_PROJECTORS = 2
export const MAX_PROJECTORS = 4 // wider canvases were never measured
export const MAX_CANVAS = 16384 // px, the largest texture graphics cards commonly accept
export const MIN_SEAM = 8
export const MIN_REGION = 100
export const BLEND_CURVES: BlendCurve[] = ["cosine", "linear", "smooth"]
/** what the blending settings accept; the brightness is one per projector */
export const BLEND_RANGES = {
    gamma: { min: 1, max: 3 },
    blackLevel: { min: 0, max: 0.2 },
    brightness: { min: 0.5, max: 1 }
}
/** time to confirm that the picture appeared */
export const PROJECTION_CONFIRM_MS = 15000

export function createProjection(count = 2, output: Size = { width: 1920, height: 1080 }, overlap = 288): ProjectionConfig {
    const empty: ProjectionConfig = {
        enabled: true,
        canvas: { width: 0, height: 0 },
        arrangement: "row",
        layout: "auto",
        overlap,
        seams: [],
        curve: "cosine",
        gamma: 2.2,
        blackLevel: 0,
        onLost: "keep",
        projectors: [createProjector(0, output)]
    }

    return applyLayout(empty, { count })
}

export function applyLayout(config: ProjectionConfig, patch: Partial<Pick<ProjectionConfig, "arrangement" | "overlap">> & { count?: number }): ProjectionConfig {
    const next = copy(config)
    next.layout = "auto"
    next.arrangement = patch.arrangement ?? next.arrangement
    next.overlap = patch.overlap ?? next.overlap

    const count = Math.max(MIN_PROJECTORS, patch.count ?? next.projectors.length)
    const output = next.projectors[0].output
    next.projectors = Array.from({ length: count }, (_, i) => next.projectors[i] || createProjector(i, output))

    autoLayout(next)
    next.seams = next.projectors.slice(1).map((_, i) => physicalOverlap(next, i))

    return next
}

export function setRegion(config: ProjectionConfig, projectorId: string, region: { start: number; size: number }): ProjectionConfig {
    const next = copy(config)
    const projector = next.projectors.find((a) => a.id === projectorId)
    if (!projector) return next

    next.layout = "manual"
    placeAlong(next, projector, Math.round(region.start), Math.max(MIN_REGION, Math.round(region.size)))
    const shift = fitCanvas(next)
    carrySeams(config, next, shift)

    return next
}

export function setSeam(config: ProjectionConfig, index: number, seam: Seam): ProjectionConfig {
    const next = copy(config)
    if (!next.seams[index]) return next

    const overlap = physicalOverlap(next, index)
    if (overlap.start < overlap.end) next.seams[index] = limitSeam(seam, overlap)

    return next
}

/** moves one edge of a seam; the other one stays, and stops it */
export function moveSeamEdge(config: ProjectionConfig, index: number, edge: "start" | "end", position: number): ProjectionConfig {
    const seam = config.seams[index]
    const { min, max } = seamEdgeRange(config, index, edge)
    return setSeam(config, index, { ...seam, [edge]: Math.max(min, Math.min(Math.round(position), max)) })
}

/** how far `moveSeamEdge` can take it */
export function seamEdgeRange(config: ProjectionConfig, index: number, edge: "start" | "end"): { min: number; max: number } {
    const overlap = physicalOverlap(config, index)
    const { start, end } = config.seams[index]
    const minimum = minimumSeam(overlap)
    return edge === "start" ? { min: overlap.start, max: end - minimum } : { min: start + minimum, max: overlap.end }
}

/** the same settings, with every blending value usable: a saved file can have anything */
export function validBlending(config: ProjectionConfig): ProjectionConfig {
    const { gamma, blackLevel, brightness } = BLEND_RANGES
    const seams = config.projectors.slice(1).map((_, i) => {
        const seam = config.seams?.[i]
        const overlap = physicalOverlap(config, i)
        const isUsable = Number.isFinite(seam?.start) && Number.isFinite(seam?.end)
        return isUsable && overlap.start < overlap.end ? limitSeam(seam, overlap) : isUsable ? seam : overlap
    })

    return {
        ...config,
        seams,
        curve: BLEND_CURVES.includes(config.curve) ? config.curve : "cosine",
        gamma: within(gamma, config.gamma, 2.2),
        blackLevel: within(blackLevel, config.blackLevel, 0),
        projectors: config.projectors.map((a) => ({ ...a, brightness: within(brightness, a.brightness, 1) }))
    }
}

export function physicalOverlap(config: ProjectionConfig, index: number): Seam {
    const { start, size } = axis(config)
    const first = config.projectors[index].region
    const second = config.projectors[index + 1].region

    return { start: Math.max(first[start], second[start]), end: Math.min(first[start] + first[size], second[start] + second[size]) }
}

/** Pixels turned off at the end of projector `index` and at the start of the next one */
export function seamCuts(config: ProjectionConfig, index: number): { before: number; after: number } {
    const overlap = physicalOverlap(config, index)
    if (overlap.start >= overlap.end) return { before: 0, after: 0 }

    const seam = config.seams[index]
    return { before: overlap.end - seam.end, after: seam.start - overlap.start }
}

export function setScreen(config: ProjectionConfig, projectorId: string, display: DisplayInfo | null): ProjectionConfig {
    const next = copy(config)
    const projector = next.projectors.find((a) => a.id === projectorId)
    if (!projector) return next

    if (!display) {
        projector.screen = null
        return next
    }

    const width = Math.round(display.bounds.width * display.scaleFactor)
    const height = Math.round(display.bounds.height * display.scaleFactor)
    projector.screen = { id: display.id, label: display.label, width, height, x: display.bounds.x, y: display.bounds.y }
    projector.output = { width, height }

    // the region follows the projector's proportion
    if (next.layout === "auto") autoLayout(next)
    else {
        const { start, size } = axis(next)
        placeAlong(next, projector, projector.region[start], projector.region[size])
        fitCanvas(next) // starts are unchanged, so nothing shifts
    }
    carrySeams(config, next)

    return next
}

export function validateProjection(config: ProjectionConfig, displays: DisplayInfo[], operatorDisplayId: string): ProjectionIssue[] {
    const issues: ProjectionIssue[] = []
    const used: string[] = []
    let refreshRate: number | null = null

    config.projectors.forEach((projector, i) => {
        const add = (code: ProjectionIssue["code"]) => issues.push({ code, projectorId: projector.id })

        if (!projector.screen) add("no_display")
        else {
            const display = connectedDisplay(projector.screen, displays)

            if (!display) add("missing_display")
            else {
                if (display.id === operatorDisplayId) add("operator_display")
                if (used.includes(display.id)) add("duplicate_display")
                used.push(display.id)
            }

            // rounded, so 59.94 and 60 Hz count as equal
            if (display) {
                const frequency = Math.round(display.frequency)
                if (refreshRate === null) refreshRate = frequency
                else if (frequency !== refreshRate) add("mixed_refresh")
            }
        }

        if (config.layout === "span") return // the displays are side by side, in any arrangement
        if (i > 0 && !overlapsInOrder(config, i - 1, i)) add("no_overlap")
        if (config.projectors.slice(0, Math.max(0, i - 1)).some((_, other) => crosses(config, other, i))) add("triple_overlap")
    })

    return issues
}

/** Issues that keep the projectors from turning on (mixed refresh rates are only a warning) */
export function blockingIssues(issues: ProjectionIssue[]): ProjectionIssue[] {
    return issues.filter((a) => a.code !== "mixed_refresh")
}

/** validateProjection for the displays of this computer; a simulated projector needs none */
export function projectionIssues(config: ProjectionConfig, { displays, operatorDisplayId, windowed }: ProjectionEnvironment): ProjectionIssue[] {
    const issues = validateProjection(config, displays, operatorDisplayId)
    return windowed ? issues.filter((a) => a.code !== "no_display") : issues
}

/** when there are not enough displays for the projectors and the operator. One that was disconnected is not counted: it has its own warning */
export function displayShortage(config: ProjectionConfig, { displays, windowed }: ProjectionEnvironment): { needed: number; connected: number } | null {
    const connected = displays.length
    const disconnected = config.projectors.filter((a) => a.screen && !connectedDisplay(a.screen, displays)).length
    const needed = config.projectors.length + 1
    return !windowed && needed - disconnected > connected ? { needed, connected } : null
}

/** false: projectors that are on ignore these settings and keep the last valid ones */
export function canChangeWhileOn(config: ProjectionConfig, issues: ProjectionIssue[], inUse: DisplaysInUse): boolean {
    const isOfAnother = (projectorId: string) => config.projectors.some((a) => a.id !== projectorId && !!a.screen && a.screen.id === inUse[projectorId])
    return blockingIssues(issues).every(({ code, projectorId }) => {
        // the others can go on without it, also when its display was taken for it, and is the one of another
        if (code === "no_display") return true
        if (code === "missing_display") return !(projectorId in inUse) || isOfAnother(projectorId)
        // the operator may have moved the main window to the display of a projector
        if (code === "operator_display") return inUse[projectorId] === config.projectors.find((a) => a.id === projectorId)?.screen?.id
        return false
    })
}

/** whether a projector that has a window would leave its display, which the operator has to confirm */
export function changesDisplay(config: ProjectionConfig, inUse: DisplaysInUse): boolean {
    return config.projectors.some(({ id, screen }) => id in inUse && (screen?.id ?? null) !== inUse[id])
}

/** while others are on: the projectors that have a display and show nothing, as after it was disconnected */
export function withoutWindow(config: ProjectionConfig, inUse: DisplaysInUse): ProjectorConfig[] {
    return config.projectors.filter(({ id, screen }) => screen && !(id in inUse))
}

/** whether every projector is where the automatic layout puts it */
export function isAutoLayout(config: ProjectionConfig): boolean {
    const { start, size } = axis(config)
    const auto = applyLayout(config, {}).projectors
    return config.projectors.every(({ region }, i) => region[start] === auto[i].region[start] && region[size] === auto[i].region[size])
}

/** FreeShow enlarges the text with the width of the canvas; this keeps the size it has at 1920 x 1080 */
export function fontSizeRatioFor(canvas: Size): number {
    return Math.round((100 * (1920 * canvas.height)) / (1080 * canvas.width))
}

export function projectorTargetId(outputId: string, projectorId: string): string {
    return `${outputId}#${projectorId}`
}

/// HELPERS ///

function copy(config: ProjectionConfig): ProjectionConfig {
    return JSON.parse(JSON.stringify(config))
}

export function createProjector(index: number, output: Size): ProjectorConfig {
    return {
        id: `p${index + 1}`,
        name: `P${index + 1}`,
        screen: null,
        output: { width: output.width, height: output.height },
        region: { x: 0, y: 0, width: 0, height: 0 },
        corners: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 }
        ],
        mesh: null,
        brightness: 1,
        gain: [1, 1, 1]
    }
}

/** property names along the arrangement axis and across it */
export function axis(config: ProjectionConfig) {
    if (config.arrangement === "column") return { start: "y", size: "height", cross: "x", crossSize: "width" } as const
    return { start: "x", size: "width", cross: "y", crossSize: "height" } as const
}

function placeAlong(config: ProjectionConfig, projector: ProjectorConfig, position: number, length: number) {
    const { start, size, crossSize } = axis(config)

    projector.region[start] = position
    projector.region[size] = length
    projector.region[crossSize] = Math.round((length * projector.output[crossSize]) / projector.output[size])
}

// equal sizes along the axis (the first projector's), evenly overlapped
function autoLayout(config: ProjectionConfig) {
    const length = config.projectors[0].output[axis(config).size]
    config.overlap = Math.max(0, Math.min(config.overlap, Math.floor(length / 2)))

    config.projectors.forEach((projector, i) => placeAlong(config, projector, i * (length - config.overlap), length))
    fitCanvas(config)
}

// moves the first region to 0 and sizes the canvas; returns how far the regions moved
function fitCanvas(config: ProjectionConfig): number {
    const { start, size, cross, crossSize } = axis(config)
    const regions = config.projectors.map((a) => a.region)

    const shift = -Math.min(...regions.map((a) => a[start]))
    regions.forEach((a) => (a[start] += shift))

    // the smallest projector sets the usable size
    const usable = evenDown(Math.min(...regions.map((a) => a[crossSize])))
    regions.forEach((a) => (a[cross] = Math.floor((usable - a[crossSize]) / 2)))

    // an odd length leaves the last projector with one black column (or row)
    config.canvas[size] = evenDown(Math.max(...regions.map((a) => a[start] + a[size])))
    config.canvas[crossSize] = usable

    return shift
}

// NDI, OMT and the packed readback formats refuse an odd size
function evenDown(length: number): number {
    return Math.floor(length / 2) * 2
}

// a seam that filled the whole overlap keeps filling it, an adjusted one is only limited to it
// `shift`: how far the canvas origin moved
function carrySeams(previous: ProjectionConfig, next: ProjectionConfig, shift = 0) {
    next.seams = previous.seams.map((seam, i) => {
        const before = physicalOverlap(previous, i)
        const after = physicalOverlap(next, i)
        const moved = { start: seam.start + shift, end: seam.end + shift }

        // without an overlap there is nothing to fit into: keep the last valid seam
        if (after.start >= after.end) return moved
        // a seam coming back from no overlap was never adjusted to this one, so it fills it
        const wasApart = before.start >= before.end
        if (wasApart || (seam.start === before.start && seam.end === before.end)) return after
        return limitSeam(moved, after)
    })
}

function limitSeam(seam: Seam, overlap: Seam): Seam {
    const minimum = minimumSeam(overlap)
    const start = Math.max(overlap.start, Math.min(seam.start, overlap.end - minimum))
    const end = Math.max(start + minimum, Math.min(seam.end, overlap.end))

    return { start, end }
}

function minimumSeam(overlap: Seam): number {
    return Math.min(MIN_SEAM, overlap.end - overlap.start)
}

function within({ min, max }: { min: number; max: number }, value: number, fallback: number): number {
    return Number.isFinite(value) ? Math.max(min, Math.min(value, max)) : fallback
}

/** the seam needs the second projector to start and end after the first: not reversed, not contained */
export function overlapsInOrder(config: ProjectionConfig, first: number, second: number): boolean {
    const { start, size } = axis(config)
    const a = config.projectors[first].region
    const b = config.projectors[second].region

    return crosses(config, first, second) && a[start] < b[start] && a[start] + a[size] < b[start] + b[size]
}

function crosses(config: ProjectionConfig, first: number, second: number): boolean {
    const { start, size } = axis(config)
    const a = config.projectors[first].region
    const b = config.projectors[second].region

    return Math.max(a[start], b[start]) < Math.min(a[start] + a[size], b[start] + b[size])
}
