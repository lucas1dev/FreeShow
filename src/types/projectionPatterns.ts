// Test patterns of a panoramic output, to align its projectors. Pure, as Projection.ts.
// The output draws them over its content, except the grid: each projector draws its own, in its own colour.
// The shader in ProjectionRenderer.ts repeats the formulas of the grid under the same names: change both together.

import type { Point, ProjectionConfig, Size } from "./Projection"

export type ProjectionPatternId = "grid" | "white" | "gray" | "black" | "ramp" | "motion"
export const PROJECTION_PATTERNS: ProjectionPatternId[] = ["grid", "white", "gray", "black", "ramp", "motion"]
export type Light = [number, number, number] // red, green and blue, 0..1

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

/** what projector `index` shows at a point of the canvas, in canvas px. Without blending, brightness or black compensation */
export function gridLight(config: ProjectionConfig, index: number, position: Point): Light {
    const { canvas } = config
    const square = gridSquare(canvas)
    // one square is in the middle of the canvas, so the lines are half a square away from there
    const toLine = (at: number, length: number) => Math.abs(fraction((at - length / 2) / square) - 0.5) * square
    const line = lineCoverage(Math.min(toLine(position.x, canvas.width), toLine(position.y, canvas.height)))

    const { x, y, radius } = gridCircle(config, index)
    const circle = lineCoverage(Math.abs(Math.hypot(position.x - x, position.y - y) - radius))

    return gridColor(index).map((a) => Math.max(a * line, circle)) as Light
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

// `away`: canvas px from the middle of the line, which is 3 px wide with soft edges: a warped line has no whole pixels
function lineCoverage(away: number): number {
    return Math.max(0, Math.min(1, 2 - away))
}

function fraction(value: number): number {
    return value - Math.floor(value)
}
