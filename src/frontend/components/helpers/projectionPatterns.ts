// Test patterns of a panoramic output: which one fits where, and when they leave the air.
// The main process has the one on air (ProjectionWindows.ts); here it is only asked for, and `outputState` says what is true

import { get, writable } from "svelte/store"
import { OUTPUT } from "../../../types/Channels"
import type { ProjectionPatternId } from "../../../types/projectionPatterns"
import { activePage, currentOutputSettings, outputState, settingsTab } from "../../stores"
import { send } from "../../utils/request"

export type ProjectionStep = "screens" | "geometry" | "blending" | "verification"
export type CheckId = "geometry" | "blending" | "black_level" | "sync" | "text"
/** where the operator is in the settings of one panoramic output; never saved */
export type ProjectionView = { outputId: string; step: ProjectionStep; check: CheckId; passed: CheckId[] }

/** in this order; without a pattern: needs a real slide */
export const CHECKS: { id: CheckId; pattern: ProjectionPatternId | null }[] = [
    { id: "geometry", pattern: "grid" },
    { id: "blending", pattern: "white" },
    { id: "black_level", pattern: "black" },
    { id: "sync", pattern: "motion" },
    { id: "text", pattern: null }
]

export function startView(outputId: string): ProjectionView {
    return { outputId, step: "screens", check: CHECKS[0].id, passed: [] }
}

/** of the last panoramic output whose settings were open; also for the panel on the right */
export const projectionView = writable(startView(""))

/** goes on where it was left: the last check needs a slide from another page */
export function openView(outputId: string) {
    projectionView.update((a) => (a.outputId === outputId ? a : startView(outputId)))
}

/** null: back to the content */
export function setPattern(outputId: string, pattern: ProjectionPatternId | null) {
    send(OUTPUT, ["PROJECTION_PATTERN"], { id: outputId, pattern })
}

/** the check that uses this pattern; gray and ramp also show the seam */
export function checkFor(pattern: ProjectionPatternId): CheckId {
    return CHECKS.find((a) => a.pattern === pattern)?.id || "blending"
}

export function patternOfCheck(check: CheckId): ProjectionPatternId | null {
    return CHECKS.find((a) => a.id === check)!.pattern
}

/** the pattern that helps with what is being done */
export function patternFor({ step, check }: ProjectionView): ProjectionPatternId {
    if (step === "blending") return "white"
    if (step === "verification") return patternOfCheck(check) || "white"
    return "grid"
}

/** marks the current check, and goes on to the next one */
export function passCheck(view: ProjectionView): ProjectionView {
    const next = CHECKS[CHECKS.findIndex((a) => a.id === view.check) + 1]
    return { ...view, check: next?.id || view.check, passed: [...new Set([...view.passed, view.check])] }
}

/** the audience gets the content back, whatever is being adjusted */
export function stopPatterns() {
    stopPatternsExcept(null)
}

/** From now on, a pattern is only on air while the settings of its output are open. Once, in the main window. */
export function keepPatternInSettings() {
    const check = () => {
        const isOpen = get(activePage) === "settings" && get(settingsTab) === "display_settings"
        stopPatternsExcept(isOpen ? get(currentOutputSettings) : null)
    }
    // also the state: a pattern asked for just before leaving gets there later
    for (const store of [activePage, settingsTab, currentOutputSettings, outputState]) store.subscribe(check)
}

function stopPatternsExcept(outputId: string | null) {
    get(outputState).forEach((a) => {
        if (a.pattern && a.id !== outputId) setPattern(a.id, null)
    })
}
