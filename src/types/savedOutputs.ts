// Setups of outputs, kept when the output is closed. Pure module (no Electron, no DOM)

import type { AudioRoutingChannel, AudioRoutingConnection } from "./AudioRouting"
import type { Output } from "./Output"
import type { ProjectionConfig, ProjectionEnvironment } from "./Projection"
import { connectedDisplay, rebindDisplays } from "./projectionDisplays"
import type { Styles } from "./Settings"

/** everything about an output, except what it is doing now */
export type OutputSetup = Omit<Output, "id" | "enabled" | "active" | "hideFromPreview" | "out" | "savedId">
/** the audio channel of a network output, and what it is connected to */
export type OutputAudio = { channel: AudioRoutingChannel; connections: AudioRoutingConnection[] }
/**
 * `outputId`: what is bound to the output still is when it is opened again. `style`: as it was last, in case it is deleted in the meantime.
 * `audio`: as it was when the output was closed
 */
export type SavedOutput = { id: string; outputId?: string; updatedAt: number; setup: OutputSetup; style?: Styles; audio?: OutputAudio }

export function setupOf(output: Output): OutputSetup {
    const { id: _id, enabled: _enabled, active: _active, hideFromPreview: _hidden, out: _out, savedId: _savedId, ...setup } = output
    const copy: OutputSetup = JSON.parse(JSON.stringify(setup))
    for (const stream of [copy.webrtcData, copy.rtmpData]) {
        delete stream?.streaming
        delete stream?.startedAt
    }
    return copy
}

/** `environment`: to tell identical projectors apart; without it, which of them is which does not count */
export function isSameSetup(saved: OutputSetup, current: OutputSetup, environment: ProjectionEnvironment | null = null): boolean {
    return comparable(saved) === comparable(current) && hasSameDisplays(saved.projection, current.projection, environment)
}

/**
 * The saved output that was set up for the displays that are connected, when the current settings were not. null also when more than one fits.
 * `mayGrow`: one with more projectors will do as well, as they are not turned on all at once
 */
export function venueFor(current: ProjectionConfig, saved: SavedOutput[], environment: ProjectionEnvironment, mayGrow = false): SavedOutput | null {
    const isCurrentComplete = isComplete(current, environment)
    if (isCurrentComplete && !mayGrow) return null

    const count = ({ setup }: SavedOutput) => setup.projection!.projectors.length
    const least = isCurrentComplete ? current.projectors.length + 1 : 1
    const complete = saved.filter((a) => a.setup.projection?.enabled && count(a) >= least && isComplete(a.setup.projection, environment))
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

// whether opening the saved one would give each projector the display that it has now. Nobody can tell while one is missing
function hasSameDisplays(saved: ProjectionConfig | undefined, current: ProjectionConfig | undefined, environment: ProjectionEnvironment | null): boolean {
    if (!saved || !current || !environment) return true

    const { displays, operatorDisplayId } = environment
    const idsOf = ({ projectors }: ProjectionConfig) => projectors.map(({ screen }) => screen && (connectedDisplay(screen, displays)?.id || ""))
    const ids = idsOf(current)
    return ids.includes("") || ids.join() === idsOf(rebindDisplays(saved, displays, operatorDisplayId)).join()
}

// an option that was turned on and off again is as if never used; this one is on from the start
const isUnused = (key: string, value: unknown) => value === null || value === "" || value === (key === "alwaysOnTop")

// the id and the place of a display change by themselves. The screen of an output comes from its position
function comparable({ screen: _screen, ...setup }: OutputSetup): string {
    const used = Object.fromEntries(Object.entries(setup).filter(([key, value]) => !isUnused(key, value)))
    return JSON.stringify(used, (key, value) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) return value

        const { id: _id, x: _x, y: _y, found: _found, ...others } = value
        const compared = key === "screen" ? others : value
        return Object.fromEntries(Object.entries(compared).sort(([a], [b]) => (a < b ? -1 : 1)))
    })
}
