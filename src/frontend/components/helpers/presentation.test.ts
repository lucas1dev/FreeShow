import { get } from "svelte/store"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ toggled: [] as any[] }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { outputDisplay: writable(false), outputs: writable({}), presentationStopped: writable(false), standbyOutputs: writable({}) }
})
vi.mock("./output", () => ({ isDisplayOutput: (a: any) => !a.invisible || !!a.projection?.enabled, toggleOutputs: (...args: any[]) => h.toggled.push(args) }))

import { outputDisplay, outputs, presentationStopped, standbyOutputs } from "../../stores"
import { keepStandby, togglePresenting, turnOffOutputs } from "./presentation"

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

        togglePresenting()
        expect(get(standbyOutputs)).toEqual({})
        expect(h.toggled).toEqual([])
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
})
