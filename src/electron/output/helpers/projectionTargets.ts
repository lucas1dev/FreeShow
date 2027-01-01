// Who draws the frames of a panoramic output, and how. No Electron here, so it can be unit tested.
import { projectorTargetId, type Rect, type Size } from "../../../types/Projection"

/** the windows a captured frame goes to: one per projector, or the output's own */
export function presentTargetsFor(outputId: string, activeProjectorIds: string[]): string[] {
    if (!activeProjectorIds.length) return [outputId]
    return activeProjectorIds.map((id) => projectorTargetId(outputId, id))
}

/** the rate every projector can follow; `fallback` when none of the displays reports one */
export function lowestRefresh(frequencies: number[], fallback: number): number {
    const known = frequencies.filter((a) => a > 0)
    return known.length ? Math.round(Math.min(...known)) : fallback
}

/** how many displays a computer with this processor accepts, its own included; undefined when that is not known */
export function displayLimitOf(processor: string | undefined): number | undefined {
    return processor === "Apple M4" ? 3 : undefined
}

/** "abc#p1" → "abc"; an output's own id stays as it is */
export function outputIdOf(targetId: string): string {
    return targetId.split("#")[0]
}

/** a projector simulated by a window: its real pixel count, along the bottom of the work area */
export function windowedBounds(index: number, count: number, output: Size, workArea: Rect, scaleFactor: number): Rect {
    const width = Math.round(output.width / scaleFactor)
    const height = Math.round(output.height / scaleFactor)
    const step = count > 1 ? (workArea.width - width) / (count - 1) : 0

    return { x: workArea.x + Math.round(index * step), y: workArea.y + workArea.height - height, width, height }
}
