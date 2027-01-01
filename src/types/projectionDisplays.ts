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
 * `seen`: every display since FreeShow started (see withSeen), when the settings are from then on. Until the computer restarts an id stays
 * with its display, wherever it is placed. So one that was seen is only the one it was, and only a new one can be the one that is missing.
 * But identical projectors can only be told apart together: alone, the system may place one where the other was. Until all were on at once,
 * which one is which is a guess, and they are all looked at again when there is more to see
 */
export function rebindDisplays(config: ProjectionConfig, displays: DisplayInfo[], operatorDisplayId: string, seen: DisplayInfo[] = []): ProjectionConfig {
    if (config.layout === "span") return config // it follows the displays, not the other way around

    const chosen = config.projectors.filter((a) => a.screen)
    const isKnown = (a: { id: string; label: string } | null) => !!connectedDisplay(a, seen)
    const hasProjector = (a: DisplayInfo) => isKnown(a) && chosen.some(({ screen }) => connectedDisplay(screen, [a]))

    const isSure = chosen.every(({ screen }) => isKnown(screen) && !screen!.found)
    const guesses = chosen.filter(({ screen }) => screen!.found === "guess" && connectedDisplay(screen, displays))
    const mayBeMissing = displays.filter((a) => a.id !== operatorDisplayId && !hasProjector(a) && chosen.some(({ screen }) => hasSameName(screen!, a)))
    const startsOver = !isSure && (mayBeMissing.length > 0 || guesses.length > 1)
    const isKept = ({ screen }: ProjectorConfig) => isKnown(screen) && (!startsOver || screen!.found === "hand")

    const found = new Map<ProjectorConfig, DisplayInfo>()
    const isFree = (display: DisplayInfo) => ![...found.values()].includes(display)
    for (const projector of chosen.filter(isKept)) {
        const display = connectedDisplay(projector.screen, displays)
        if (display && isFree(display)) found.set(projector, display)
    }

    // the first projector is the one on the left, or on top
    const [start, cross] = config.arrangement === "column" ? (["y", "x"] as const) : (["x", "y"] as const)
    type Place = { x: number; y: number }
    const inOrder = (a: Place, b: Place) => a[start] - b[start] || a[cross] - b[cross]
    const candidates = displays.filter((a) => startsOver || !isKnown(a)).sort((a, b) => inOrder(a.bounds, b.bounds))

    // all the identical ones are on: the order they were placed in says more than an id from before the restart, or the exact place
    for (const name of new Set(chosen.map((a) => nameOf(a.screen!)))) {
        const missing = chosen.filter((a) => !found.has(a) && nameOf(a.screen!) === name)
        const twins = candidates.filter((a) => isFree(a) && nameOf(a) === name && a.id !== operatorDisplayId)
        if (!name || missing.length !== twins.length || missing.some((a) => a.screen!.x === undefined)) continue
        missing.sort((a, b) => inOrder(a.screen as Place, b.screen as Place)).forEach((a, i) => found.set(a, twins[i]))
    }

    EVIDENCE.forEach((isMatch, i) => {
        for (const projector of chosen) {
            if (found.has(projector)) continue
            // only when there is no doubt: then it is the operator who has to move the FreeShow window
            const mayBeOperators = i === 0
            const display = candidates.find((a) => isFree(a) && (mayBeOperators || a.id !== operatorDisplayId) && isMatch(projector.screen!, a))
            if (display) found.set(projector, display)
        }
    })

    const screens = config.projectors.map((projector) => {
        const { screen } = projector
        const display = found.get(projector)
        if (!screen) return null
        if (display) {
            if (found.size === chosen.length) return settled(screen, display)
            return isKept(projector) && screen.id === display.id ? screen : withId(screen, display.id, "guess")
        }
        // its id now belongs to the display of another projector
        const taken = connectedDisplay(screen, displays)
        return taken && !isFree(taken) ? withId(screen, "") : screen
    })
    if (screens.every((screen, i) => screen === config.projectors[i].screen)) return config
    return { ...config, projectors: config.projectors.map((a, i) => ({ ...a, screen: screens[i] })) }
}

/** settings from another day, as rebindDisplays does; the ids they have say nothing about the displays that come later */
export function bindDisplays(config: ProjectionConfig, displays: DisplayInfo[], operatorDisplayId: string): ProjectionConfig {
    const found = rebindDisplays(config, displays, operatorDisplayId)
    return { ...found, projectors: found.projectors.map((a) => (a.screen && !connectedDisplay(a.screen, displays) ? { ...a, screen: withId(a.screen, "") } : a)) }
}

/** to remember after each change of the displays: the ones that were already seen, and these */
export function withSeen(seen: DisplayInfo[], displays: DisplayInfo[]): DisplayInfo[] {
    return [...seen.filter((a) => !connectedDisplay(a, displays)), ...displays]
}

/**
 * The operator picked `display` for a projector. If it was the one of another projector, the two change places:
 * only the operator can tell identical projectors apart
 */
export function chooseDisplay(config: ProjectionConfig, projectorId: string, display: DisplayInfo, displays: DisplayInfo[]): ProjectionConfig {
    const other = config.projectors.find((a) => a.id !== projectorId && connectedDisplay(a.screen, displays)?.id === display.id)
    const { screen } = config.projectors.find((a) => a.id === projectorId)!
    let next = setScreen(config, projectorId, display)
    if (screen && other) {
        // what is known about it, as it may not be connected
        const { id, label, width, height, x = 0, y = 0 } = screen
        next = setScreen(next, other.id, { id, label, bounds: { x, y, width, height }, scaleFactor: 1, frequency: 0 })
    }

    const areAllOn = next.projectors.every((a) => !a.screen || connectedDisplay(a.screen, displays))
    const projectors = next.projectors.map((a, i) => {
        if (!a.screen) return a
        if (areAllOn) return { ...a, screen: settled(a.screen, connectedDisplay(a.screen, displays)!) }
        if (a.id !== projectorId && a.id !== other?.id) return a

        // where it is placed now may be the place of another one: each projector keeps its own
        const before = config.projectors[i].screen
        const place = before ? { x: before.x, y: before.y } : {}
        return { ...a, screen: { ...withId(a.screen, a.screen.id, a.id === projectorId ? "hand" : "guess"), ...place } }
    })
    return { ...next, projectors }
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

function withId({ found: _found, ...screen }: ProjectorScreen, id: string, found?: ProjectorScreen["found"]): ProjectorScreen {
    return { ...screen, id, ...(found && { found }) }
}

// with all projectors on, there is nothing left to guess
function settled(screen: ProjectorScreen, { id, bounds }: DisplayInfo): ProjectorScreen {
    const isSame = screen.id === id && !screen.found && screen.x === bounds.x && screen.y === bounds.y
    return isSame ? screen : { ...withId(screen, id), x: bounds.x, y: bounds.y }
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
