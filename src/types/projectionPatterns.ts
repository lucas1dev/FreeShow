// Test patterns of a panoramic output, to align its projectors. Pure, as Projection.ts.
// The output draws them over its content, except the grid: each projector draws its own, in its own colour, and the output is black.
// The shader in ProjectionRenderer.ts repeats the formulas of the grid under the same names: change both together.

import { axis, physicalOverlap, type Point, type ProjectionConfig, type Seam, type Size } from "./Projection"

export type ProjectionPatternId = "grid" | "white" | "gray" | "black" | "ramp" | "motion"
export const PROJECTION_PATTERNS: ProjectionPatternId[] = ["grid", "white", "gray", "black", "ramp", "motion"]
export type Light = [number, number, number] // red, green and blue, 0..1

// widths, in canvas px
const GRID_LINE = 3
const GRID_CROSS = 9

const CIRCLE_RADIUS = 0.35 // of the shorter side of the projector's region

/** side of one square, in canvas px */
export function gridSquare({ width, height }: Size): number {
    return Math.min(width, height) / 9
}

/** Pure colours, unlike PROJECTOR_COLORS: where the lines of two neighbours meet on the wall, their light adds up to white */
export function gridColor(index: number): Light {
    return index % 2 ? [1, 0, 0] : [0, 1, 1]
}

/** around the middle of the projector's region, in canvas px */
export function gridCircle({ projectors }: ProjectionConfig, index: number): Point & { radius: number } {
    const { x, y, width, height } = projectors[index].region
    return { x: x + width / 2, y: y + height / 2, radius: Math.min(width, height) * CIRCLE_RADIUS }
}

/**
 * The overlaps of projector `index` with its neighbours, along the arrangement axis. Each has a thick cross in the middle, that both draw:
 * the lines are all alike, so they also meet when a projector is a whole square away from its place. The cross does not
 */
export function gridCrosses(config: ProjectionConfig, index: number): Seam[] {
    return [index - 1, index]
        .filter((i) => i >= 0 && i < config.projectors.length - 1)
        .map((i) => physicalOverlap(config, i))
        .filter(({ start, end }) => start < end)
}

/** what projector `index` shows at a point of the canvas, in canvas px. Without blending, brightness or black compensation */
export function gridLight(config: ProjectionConfig, index: number, position: Point): Light {
    const { canvas } = config
    const crosses = gridCrosses(config, index).map((overlap) => gridCross(config, overlap, position))
    const square = gridSquare(canvas)
    // one square is in the middle of the canvas, so the lines are half a square away from there
    const toLine = (at: number, length: number) => Math.abs(fraction((at - length / 2) / square) - 0.5) * square
    const line = lineCoverage(Math.min(toLine(position.x, canvas.width), toLine(position.y, canvas.height)), GRID_LINE)

    const { x, y, radius } = gridCircle(config, index)
    const circle = lineCoverage(Math.abs(Math.hypot(position.x - x, position.y - y) - radius), GRID_LINE)

    return gridColor(index).map((a) => Math.max(a * Math.max(line, ...crosses), circle)) as Light
}

/** where the lines are, in canvas px */
export function gridLines(canvas: Size): { x: number[]; y: number[] } {
    const square = gridSquare(canvas)
    const along = (length: number) => {
        const first = (length / 2 - square / 2) % square
        return Array.from({ length: Math.floor((length - first) / square) + 1 }, (_, i) => first + i * square)
    }
    return { x: along(canvas.width), y: along(canvas.height) }
}

/// HELPERS ///

// a line along the middle of the overlap, over the whole canvas, and a bar from one side of the overlap to the other
function gridCross(config: ProjectionConfig, overlap: Seam, position: Point): number {
    const { start, cross, crossSize } = axis(config)
    const along = position[start]
    const isInside = along >= overlap.start && along < overlap.end

    const toLine = Math.abs(along - (overlap.start + overlap.end) / 2)
    const toBar = isInside ? Math.abs(position[cross] - config.canvas[crossSize] / 2) : Infinity
    return lineCoverage(Math.min(toLine, toBar), GRID_CROSS)
}

// `away`: canvas px from the middle of the line, which has soft edges: a warped line has no whole pixels
function lineCoverage(away: number, width: number): number {
    return Math.max(0, Math.min(1, width / 2 + 0.5 - away))
}

function fraction(value: number): number {
    return value - Math.floor(value)
}
