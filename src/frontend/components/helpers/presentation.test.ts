import { get } from "svelte/store"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ toggled: [] as any[] }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { outputDisplay: writable(false), outputs: writable({}), outputState: writable([]), presentationStopped: writable(false), standbyOutputs: writable({}) }
})
vi.mock("./output", () => ({ isDisplayOutput: (a: any) => !a.invisible || !!a.projection?.enabled, toggleOutputs: (...args: any[]) => h.toggled.push(args) }))

import { outputDisplay, outputs, outputState, presentationStopped, standbyOutputs } from "../../stores"
import { displayAdded, forceOutputs, keepStandby, resetWhenOff, togglePresenting, toggleWindows, turnOffOutputs, turnOnOutputs } from "./presentation"

beforeAll(() => keepStandby())
beforeEach(() => {
    outputDisplay.set(false)
    outputs.set({ screen: { enabled: true }, pano: { enabled: true, invisible: true, projection: { enabled: true } }, ndi: { enabled: true, invisible: true, ndi: true }, disabled: { enabled: false } } as any)
    h.toggled.length = 0
})

describe("apresentar, parar e desativar", () => {
    it("desligado: liga as saídas com o conteúdo", () => {
        togglePresenting({ force: true })
        expect(h.toggled).toEqual([[null, { force: true }]])
        expect(get(standbyOutputs)).toEqual({})
    })

    it("parar deixa só o fundo nas telas, sem desligar nenhuma; apresentar traz o conteúdo de volta", () => {
        outputDisplay.set(true)
        togglePresenting()
        expect(get(standbyOutputs)).toEqual({ screen: true, pano: true })

        expect(h.toggled).toEqual([])

        togglePresenting()
        expect(get(standbyOutputs)).toEqual({})
        // an output that is off although the others are on, or that needs a window on one more display, is repaired here
        expect(h.toggled).toEqual([[null, { state: true, resume: true }]])
    })

    it("desativar desliga as saídas, e o fundo fica até elas fecharem", () => {
        outputDisplay.set(true)
        togglePresenting()
        turnOffOutputs()
        expect(h.toggled).toEqual([[null, { state: false }]])
        // the content must not show for an instant before the windows close
        expect(get(presentationStopped)).toBe(true)

        outputDisplay.set(false)
        expect(get(presentationStopped)).toBe(false)
        expect(get(standbyOutputs)).toEqual({})
    })

    it("uma tela que entra com a apresentação parada também fica só com o fundo", () => {
        outputDisplay.set(true)
        togglePresenting()
        outputs.update((a: any) => ({ ...a, disabled: { enabled: true } }))
        expect(get(standbyOutputs)).toEqual({ screen: true, pano: true, disabled: true })
    })

    it("não avisa de novo enquanto nada muda", () => {
        outputDisplay.set(true)
        togglePresenting()
        let count = 0
        const stop = standbyOutputs.subscribe(() => count++)
        outputs.update((a) => a)
        stop()
        expect(count).toBe(1)
    })

    it("ações, MIDI e API: com a apresentação parada, ligar ou alternar apresenta; desligar mostra o desktop", () => {
        for (const value of [true, undefined]) {
            outputDisplay.set(true)
            presentationStopped.set(true)
            toggleWindows(value)
            expect(get(presentationStopped)).toBe(false)
            expect(h.toggled.pop()).toEqual([null, { state: true, resume: true }])
        }

        presentationStopped.set(true)
        toggleWindows(false)
        expect(get(presentationStopped)).toBe(true) // until the windows close
        expect(h.toggled.pop()).toEqual([null, { state: false }])
    })

    it("ações, MIDI e API: apresentando ou com tudo desligado, continuam como eram", () => {
        for (const isOn of [true, false]) {
            outputDisplay.set(isOn)
            for (const value of [true, false, undefined]) {
                toggleWindows(value)
                expect(h.toggled.pop()).toEqual([null, { state: value }])
            }
        }
    })

    it("forçar as saídas também traz o conteúdo", () => {
        outputDisplay.set(true)
        presentationStopped.set(true)
        forceOutputs()
        expect(get(presentationStopped)).toBe(false)
        expect(h.toggled).toEqual([[null, { force: true }]])
    })

    it("uma tela conectada depois: só as saídas ligadas são conferidas, e as paradas seguem paradas", () => {
        outputState.set([])
        displayAdded()
        expect(h.toggled).toEqual([])

        outputDisplay.set(true)
        presentationStopped.set(true)
        outputState.set([
            { id: "screen", active: true },
            { id: "pano", active: false },
            { id: "ndi", active: "invisible" }
        ])
        displayAdded()
        expect(h.toggled).toEqual([[["screen"], { state: true, resume: true }]])
        expect(get(presentationStopped)).toBe(true)
    })
})

describe("ativar a projeção sem apresentar", () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it("as telas só ligam depois que o fundo já cobriu o conteúdo", () => {
        turnOnOutputs({ force: true })
        expect(get(standbyOutputs)).toEqual({ screen: true, pano: true })
        vi.advanceTimersByTime(400) // the background is still fading in
        expect(h.toggled).toEqual([])

        vi.runAllTimers()
        expect(h.toggled).toEqual([[null, { force: true, state: true }]])

        outputDisplay.set(true)
        resetWhenOff()
        expect(get(standbyOutputs)).toEqual({ screen: true, pano: true })

        togglePresenting()
        expect(get(standbyOutputs)).toEqual({})
    })

    it("apresentar logo em seguida vale: o conteúdo aparece e nada liga de novo", () => {
        turnOnOutputs()
        togglePresenting()
        vi.runAllTimers()
        expect(get(standbyOutputs)).toEqual({})
        expect(h.toggled).toEqual([[null, {}]])
    })

    it("se nenhuma tela ligou, a próxima vez que apresentar mostra o conteúdo", () => {
        turnOnOutputs()
        vi.runAllTimers()
        resetWhenOff()
        expect(get(presentationStopped)).toBe(false)
        expect(get(standbyOutputs)).toEqual({})
    })

    it("ações, MIDI e API também apresentam enquanto ela está ligando", () => {
        turnOnOutputs()
        toggleWindows(true)
        vi.runAllTimers()
        expect(get(standbyOutputs)).toEqual({})
        expect(h.toggled).toEqual([[null, { state: true }]])
    })

    it("desligar enquanto ela está ligando deixa tudo desligado", () => {
        turnOnOutputs()
        toggleWindows(false)
        vi.runAllTimers()
        expect(h.toggled).toEqual([[null, { state: false }]])
    })
})
