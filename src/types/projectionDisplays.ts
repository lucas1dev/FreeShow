// Which display is the one of each projector, after a restart or a loose cable, and what the others show without it.
// Pure module (no Electron, no DOM), used by both the main process and the interface.

import { setScreen, type DisplayInfo, type ProjectionConfig, type ProjectorConfig, type Rect } from "./Projection"

/** ids of the projectors that lost their display and of the ones that are on again, and of all that are on now */
export type ProjectorChanges = { id: string; lost: string[]; back: string[]; on: string[] }

type ProjectorScreen = NonNullable<ProjectorConfig["screen"]>

/** The display that `screen` was chosen from. The id alone says little: after a restart, the system can give it to another display */
export function connectedDisplay<T extends { id: string; label: string }>(screen: { id: string; label: string } | null, displays: T[]): T | null {
    return (screen && displays.find((a) => a.id === screen.id && hasSameName(screen, a))) || null
}

type Evidence = (screen: ProjectorScreen, display: DisplayInfo) => boolean

// from the surest to the last resort. Twins have the same name and size, and the system remembers where each one was placed
const EVIDENCE: Evidence[] = [(a, b) => a.id === b.id && hasSameName(a, b) && hasSamePlace(a, b), (a, b) => hasSameName(a, b) && hasSamePlace(a, b), (a, b) => a.id === b.id && hasSameName(a, b), (a, b) => !!a.label && hasSameName(a, b) && hasSameSize(a, b), (a, b) => !!a.label && hasSameName(a, b)]

/**
 * The same settings, with the display that each projector has now; the same object when nothing changed.
 * One that was not found keeps what is known about its display.
 * `previous`: the displays from before the last change, when the settings already had their ids. Since then the same id is the same display,
 * wherever it is placed now, and any other one that was already there is not the one that was missing
 */
export function rebindDisplays(config: ProjectionConfig, displays: DisplayInfo[], operatorDisplayId: string, previous: DisplayInfo[] = []): ProjectionConfig {
    if (config.layout === "span") return config // it follows the displays, not the other way around

    const found = new Map<ProjectorConfig, DisplayInfo>()
    const isFree = (display: DisplayInfo) => ![...found.values()].includes(display)

    if (previous.length) {
        for (const projector of config.projectors) {
            const display = connectedDisplay(projector.screen, displays)
            if (display && isFree(display)) found.set(projector, display)
        }
    }

    // the first projector is the one on the left, or on top
    const start = config.arrangement === "column" ? "y" : "x"
    const candidates = displays.filter((a) => !connectedDisplay(a, previous)).sort((a, b) => a.bounds[start] - b.bounds[start])
    EVIDENCE.forEach((isMatch, i) => {
        for (const projector of config.projectors) {
            const { screen } = projector
            if (!screen || found.has(projector)) continue
            // only when there is no doubt: then it is the operator who has to move the FreeShow window
            const mayBeOperators = i === 0
            const display = candidates.find((a) => isFree(a) && (mayBeOperators || a.id !== operatorDisplayId) && isMatch(screen, a))
            if (display) found.set(projector, display)
        }
    })

    const screens = config.projectors.map((projector) => {
        const { screen } = projector
        const display = found.get(projector)
        if (!screen) return null
        if (display) return withPlace(screen, display)
        // its id now belongs to the display of another projector
        const taken = connectedDisplay(screen, displays)
        return taken && !isFree(taken) ? { ...screen, id: "" } : screen
    })
    if (screens.every((screen, i) => screen === config.projectors[i].screen)) return config
    return { ...config, projectors: config.projectors.map((a, i) => ({ ...a, screen: screens[i] })) }
}

/**
 * The operator picked `display` for a projector. If it was the one of another projector, the two change places:
 * only the operator can tell identical projectors apart
 */
export function chooseDisplay(config: ProjectionConfig, projectorId: string, display: DisplayInfo, displays: DisplayInfo[]): ProjectionConfig {
    const { screen } = config.projectors.find((a) => a.id === projectorId)!
    const other = config.projectors.find((a) => a.id !== projectorId && connectedDisplay(a.screen, displays)?.id === display.id)
    const chosen = setScreen(config, projectorId, display)
    if (!screen || !other) return chosen

    // what is known about it, as it may not be connected
    const { id, label, width, height, x = 0, y = 0 } = screen
    return setScreen(chosen, other.id, { id, label, bounds: { x, y, width, height }, scaleFactor: 1, frequency: 0 })
}

/** a projector that lost its display gets it back by itself, unless that was turned off */
export function reconnects({ reconnect, layout }: ProjectionConfig): boolean {
    return reconnect !== false && layout !== "span"
}

/**
 * What the projectors draw while only the ones in `on` have a display.
 * The whole picture on the last one left, if asked for; with more of them, each one only makes sense with its own part
 */
export function pictureFor(config: ProjectionConfig, on: string[]): ProjectionConfig {
    const left = config.projectors.filter((a) => on.includes(a.id))
    if (config.onLost !== "fit" || left.length !== 1 || config.projectors.length === 1) return config

    return { ...config, seams: [], blackLevel: 0, projectors: [{ ...left[0], region: around(config.canvas, left[0].output) }] }
}

/// HELPERS ///

// the smallest area with the proportion of the projector that has the whole canvas in the middle
function around(canvas: { width: number; height: number }, output: { width: number; height: number }): Rect {
    const scale = Math.max(canvas.width / output.width, canvas.height / output.height)
    const width = Math.round(output.width * scale)
    const height = Math.round(output.height * scale)
    return { x: Math.round((canvas.width - width) / 2), y: Math.round((canvas.height - height) / 2), width, height }
}

function withPlace(screen: ProjectorScreen, { id, bounds }: DisplayInfo): ProjectorScreen {
    const isSame = screen.id === id && screen.x === bounds.x && screen.y === bounds.y
    return isSame ? screen : { ...screen, id, x: bounds.x, y: bounds.y }
}

function hasSameName(a: { label: string }, b: { label: string }): boolean {
    return nameOf(a) === nameOf(b)
}

// macOS numbers displays with the same name, "ZH521 (1)", but only while more than one is connected
function nameOf({ label }: { label: string }): string {
    return label.replace(/ \(\d+\)$/, "")
}

function hasSamePlace({ x, y }: ProjectorScreen, { bounds }: DisplayInfo): boolean {
    return x === bounds.x && y === bounds.y
}

function hasSameSize({ width, height }: ProjectorScreen, { bounds, scaleFactor }: DisplayInfo): boolean {
    return width === Math.round(bounds.width * scaleFactor) && height === Math.round(bounds.height * scaleFactor)
}
