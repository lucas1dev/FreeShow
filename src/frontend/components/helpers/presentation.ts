// What the screens show: the content, only the background of their style ("standby"), or nothing, with the desktop visible.
// The preview keeps the content in every case.

import { get } from "svelte/store"
import { outputDisplay, outputs, outputState, presentationStopped, standbyOutputs } from "../../stores"
import { isDisplayOutput, toggleOutputs } from "./output"

/** how long the background takes to cover the content, in ms */
export const STANDBY_FADE = 400

let turningOn: ReturnType<typeof setTimeout> | undefined

/** the "Present" button: turns the outputs on when all are off, and then goes between the content and only the background */
export function togglePresenting(options: { force?: boolean } = {}) {
    if (!get(outputDisplay)) {
        resetWhenOff()
        toggleOutputs(null, options)
    } else if (!get(presentationStopped)) presentationStopped.set(true)
    else present()
}

/** Only the background, without presenting first. The hidden pages draw it before the windows open, or the content would show for an instant */
export function turnOnOutputs(options: { force?: boolean } = {}) {
    presentationStopped.set(true)
    clearTimeout(turningOn)
    turningOn = setTimeout(() => {
        // something else can have turned them on or off in the meantime
        if (get(presentationStopped)) toggleOutputs(null, { ...options, state: true })
    }, STANDBY_FADE + 100)
}

function present() {
    presentationStopped.set(false)
    // one can be off while the others are on; those stay as they are
    toggleOutputs(null, { state: true, resume: true })
}

/** for actions, MIDI and the API, where on and off are about the windows. `value` undefined: the opposite */
export function toggleWindows(value?: boolean) {
    if (value !== false && get(outputDisplay) && get(presentationStopped)) return present()
    resetWhenOff()
    toggleOutputs(null, { state: value })
}

export function forceOutputs() {
    presentationStopped.set(false)
    toggleOutputs(null, { force: true })
}

/** the outputs that are on also show on a display that was just connected, when they were placed over it */
export function displayAdded() {
    const on = get(outputState).flatMap(({ id, active }) => (active === true ? [id] : []))
    if (on.length) toggleOutputs(on, { state: true, resume: true })
}

/** every screen goes back to its desktop; until then it stays as it is, or the content would show for an instant */
export function turnOffOutputs() {
    toggleOutputs(null, { state: false })
}

/** From now on, the outputs shown on a screen get only their background while the presentation is stopped. Once, in the main window */
export function keepStandby() {
    outputs.subscribe(updateStandby)
    presentationStopped.subscribe(updateStandby)
    outputDisplay.subscribe(resetWhenOff)
}

/** Turned on again, it starts with the content, unless `turnOnOutputs` does it. Also after it could not turn any output on */
export function resetWhenOff() {
    if (!get(outputDisplay)) presentationStopped.set(false)
}

function updateStandby() {
    const ids = get(presentationStopped) ? Object.entries(get(outputs)).flatMap(([id, a]) => (a.enabled && isDisplayOutput(a) ? [id] : [])) : []

    const current = get(standbyOutputs)
    if (ids.length === Object.keys(current).length && ids.every((id) => current[id])) return
    standbyOutputs.set(Object.fromEntries(ids.map((id) => [id, true])))
}
