// An ordinary output over several displays. No Electron here, so it can be unit tested.
import type { Output } from "../../../types/Output"
import { createProjector, type DisplayInfo, type ProjectionConfig, type ProjectionEnvironment, type Rect } from "../../../types/Projection"

// a window slightly over the edge of the next display is still on one display
const MIN_SHARE = 0.1

/**
 * macOS draws a window on a single display, whatever its size ("Displays have separate Spaces", on by default).
 * So the output is drawn once, and each display it covers gets a window with its part: a projection without overlap or blending.
 * null: at most one display besides the operator's, which is never covered
 */
export function spanDisplays(bounds: Rect, { displays, operatorDisplayId }: ProjectionEnvironment): ProjectionConfig | null {
    const covered = displays
        .filter((a) => a.id !== operatorDisplayId)
        .map((display) => ({ display, area: intersection(display.bounds, bounds) }))
        .filter(({ display, area }) => area.width > 0 && area.height > 0 && (area.width * area.height) / (display.bounds.width * display.bounds.height) >= MIN_SHARE)
    if (covered.length < 2) return null

    return {
        enabled: true,
        canvas: { width: bounds.width, height: bounds.height },
        arrangement: "row",
        layout: "span",
        overlap: 0,
        seams: [],
        curve: "cosine",
        gamma: 2.2,
        blackLevel: 0,
        onLost: "keep",
        projectors: covered.map(({ display, area }, i) => ({
            ...createProjector(i, area),
            screen: screenOf(display),
            area,
            region: { ...area, x: area.x - bounds.x, y: area.y - bounds.y }
        }))
    }
}

/** drawn that way; `projection` then comes from spanDisplays, not from the settings */
export function isSpan(output: { projection?: Output["projection"] }): boolean {
    return output.projection?.layout === "span"
}

/** the same output after the displays changed */
export function spanAgain({ canvas, projectors }: ProjectionConfig, environment: ProjectionEnvironment): ProjectionConfig | null {
    const { area, region } = projectors[0]
    return area ? spanDisplays({ x: area.x - region.x, y: area.y - region.y, ...canvas }, environment) : null
}

function screenOf({ id, label, bounds, scaleFactor }: DisplayInfo) {
    return { id, label, width: Math.round(bounds.width * scaleFactor), height: Math.round(bounds.height * scaleFactor) }
}

function intersection(a: Rect, b: Rect): Rect {
    const x = Math.max(a.x, b.x)
    const y = Math.max(a.y, b.y)
    return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y }
}
