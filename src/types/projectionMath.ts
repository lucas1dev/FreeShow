// How much light each projector of a panoramic output gives at each point of the canvas. Pure, as Projection.ts.
// The shader in ProjectionRenderer.ts repeats these formulas under the same names: change both together.

import { axis, physicalOverlap, type BlendCurve, type ProjectionConfig, type Seam } from "./Projection"

/** share of the light; `t`: 0 where the projector is already off, 1 where it is full. The two sides of a seam always add up to 1 */
export function blendWeight(curve: BlendCurve, t: number): number {
    const x = Math.max(0, Math.min(1, t))

    if (curve === "linear") return x
    if (curve === "smooth") return x * x * (3 - 2 * x)
    return 0.5 - 0.5 * Math.cos(Math.PI * x)
}

/** the signal that gives that share: a projector turns half the signal into much less than half the light */
export function blendSignal(curve: BlendCurve, t: number, gamma: number): number {
    return blendWeight(curve, t) ** (1 / gamma)
}

/** share of the light of projector `index`; `position`: canvas px, along the arrangement axis */
export function projectorWeight(config: ProjectionConfig, index: number, position: number): number {
    const { fadeIn, fadeOut } = projectorEdges(config, index)

    const before = blendWeight(config.curve, (position - fadeIn.start) / (fadeIn.end - fadeIn.start))
    const after = blendWeight(config.curve, (fadeOut.end - position) / (fadeOut.end - fadeOut.start))
    return before * after
}

/** black level of projector `index` at `position`: none where a neighbour also reaches, because their leftover light already adds up */
export function projectorBlack(config: ProjectionConfig, index: number, position: number): number {
    const { overlapBefore, overlapAfter } = projectorEdges(config, index)
    return isWithin(overlapBefore, position) || isWithin(overlapAfter, position) ? 0 : config.blackLevel
}

/** raises the darkest level to `black` and keeps the brightest */
export function outputLevel(signal: number, black: number): number {
    return black + (1 - black) * signal
}

/** the same settings with the whole light of every projector everywhere, to compare */
export function withoutBlending(config: ProjectionConfig): ProjectionConfig {
    return { ...config, seams: [], blackLevel: 0 }
}

/** the seams of projector `index`, and the overlaps they are in. On a side without a neighbour, ranges the canvas never reaches */
export function projectorEdges(config: ProjectionConfig, index: number) {
    const length = config.canvas[axis(config).size]
    const start = { start: -2, end: -1 }
    const end = { start: length + 1, end: length + 2 }
    const previous = seamAt(config, index - 1) || { seam: start, overlap: start }
    const next = seamAt(config, index) || { seam: end, overlap: end }

    return { fadeIn: previous.seam, fadeOut: next.seam, overlapBefore: previous.overlap, overlapAfter: next.overlap }
}

/// HELPERS ///

// null: no neighbour there, or it does not reach this far
function seamAt(config: ProjectionConfig, index: number): { seam: Seam; overlap: Seam } | null {
    const seam = config.seams[index]
    if (!seam) return null

    const overlap = physicalOverlap(config, index)
    return overlap.start < overlap.end ? { seam, overlap } : null
}

function isWithin({ start, end }: Seam, position: number): boolean {
    return position >= start && position < end
}
