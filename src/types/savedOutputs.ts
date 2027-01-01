// Setups of outputs, kept when the output is closed. Pure module (no Electron, no DOM)

import type { Output } from "./Output"
import type { ProjectionConfig, ProjectionEnvironment } from "./Projection"
import { connectedDisplay, rebindDisplays } from "./projectionDisplays"
import type { Styles } from "./Settings"

/** everything about an output, except what it is doing now */
export type OutputSetup = Omit<Output, "id" | "enabled" | "active" | "hideFromPreview" | "out" | "savedId">
/** `outputId`: what is bound to the output still is when it is opened again. `style`: as it was, in case it is deleted in the meantime */
export type SavedOutput = { id: string; outputId?: string; updatedAt: number; setup: OutputSetup; style?: Styles }

export function setupOf(output: Output): OutputSetup {
    const { id: _id, enabled: _enabled, active: _active, hideFromPreview: _hidden, out: _out, savedId: _savedId, ...setup } = output
    const copy: OutputSetup = JSON.parse(JSON.stringify(setup))
    for (const stream of [copy.webrtcData, copy.rtmpData]) {
        delete stream?.streaming
        delete stream?.startedAt
    }
    return copy
}

export function isSameSetup(a: OutputSetup, b: OutputSetup): boolean {
    return comparable(a) === comparable(b)
}

/** the saved output that was set up for the displays that are connected, when the current settings were not. null also when more than one fits */
export function venueFor(current: ProjectionConfig, saved: SavedOutput[], environment: ProjectionEnvironment): SavedOutput | null {
    if (isComplete(current, environment)) return null

    const count = ({ setup }: SavedOutput) => setup.projection!.projectors.length
    const complete = saved.filter(({ setup }) => setup.projection?.enabled && isComplete(setup.projection, environment))
    const best = complete.filter((a) => count(a) === Math.max(...complete.map(count)))
    return best.length === 1 ? best[0] : null
}

/// HELPERS ///

function isComplete(config: ProjectionConfig, { displays, operatorDisplayId }: ProjectionEnvironment): boolean {
    return rebindDisplays(config, displays, operatorDisplayId).projectors.every(({ screen }) => {
        const display = connectedDisplay(screen, displays)
        if (!screen || !display || display.id === operatorDisplayId) return false
        const { bounds, scaleFactor } = display
        return screen.width === Math.round(bounds.width * scaleFactor) && screen.height === Math.round(bounds.height * scaleFactor)
    })
}

// the id and the place of a display change by themselves, and an option that was turned on and off again is as if never used
function comparable(setup: OutputSetup): string {
    const used = Object.fromEntries(Object.entries(setup).filter(([_, value]) => value !== false && value !== null && value !== ""))
    return JSON.stringify(used, (key, value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return value

        const { id: _id, x: _x, y: _y, ...others } = value
        const compared = key === "screen" ? others : value
        return Object.fromEntries(Object.entries(compared).sort(([a], [b]) => (a < b ? -1 : 1)))
    })
}
