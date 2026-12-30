import { get } from "svelte/store"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { OutputState } from "../../../types/Output"
import { applyLayout, createProjection, fontSizeRatioFor, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

const h = vi.hoisted(() => ({ sent: [] as { channel: string; data: any }[] }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { activePopup: writable(null), outputDisplay: writable(false), outputs: writable({}), outputState: writable([]), popupData: writable({}), projectionDisplays: writable(null), styles: writable({}) }
})
vi.mock("../../utils/language", () => ({ translateText: (text: string, _: any, values: string[] = []) => [text, ...values].join(" ") }))
vi.mock("../../utils/request", () => ({ send: (_id: string, [channel]: string[], data: any) => h.sent.push({ channel, data }) }))
vi.mock("./array", () => ({ clone: structuredClone }))
vi.mock("./output", () => ({ getCurrentStyle: () => ({}), isDisplayOutput: (a: any) => !a.invisible || !!a.projection?.enabled }))

import { activePopup, outputDisplay, outputs, outputState, projectionDisplays, styles } from "../../stores"
import { applyProjection, closeDeletedPanoramics, hasUnappliedChanges, keepCanvasSize, keepDisplayButton, saveProjection, setupFor, sharedDisplayWarnings } from "./projection"

const display = (id: number): DisplayInfo => ({ id: String(id), label: "ZH521", scaleFactor: 1, frequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 } })
const config = setScreen(setScreen(createProjection(), "p1", display(2)), "p2", display(3))
const boundsOf = ({ canvas }: ProjectionConfig) => ({ x: 0, y: 0, ...canvas })

const saved = () => get(outputs).pano.projection!
const state = (): OutputState | undefined => get(outputState).find((a) => a.id === "pano")
const isPending = () => hasUnappliedChanges(saved(), state())
const channels = () => h.sent.map((a) => a.channel)

// what the main process tells
const connect = (operatorDisplayId: number, ...ids: number[]) => projectionDisplays.set({ displays: ids.map(display), operatorDisplayId: String(operatorDisplayId), windowed: false })
const turnedOn = (inUse = config, displays: { [id: string]: string } = { p1: "2", p2: "3" }) => outputState.set([{ id: "pano", active: true, displays, config: inUse }])
const turnedOff = () => outputState.set([{ id: "pano", active: false }])

beforeEach(() => {
    outputState.set([])
    styles.set({ wide: { name: "Wide", aspectRatio: { width: 16, height: 9, outputResolutionAsRatio: true, fontSizeRatio: fontSizeRatioFor(config.canvas) } } } as any)
    outputs.set({ pano: { enabled: true, active: true, name: "Pano", color: "", bounds: boundsOf(config), screen: null, invisible: true, style: "wide", projection: config } } as any)
    connect(1, 1, 2, 3, 4)
    activePopup.set(null)
    turnedOn()
    h.sent.length = 0
})

describe("mudanças que os projetores ignoraram", () => {
    it("o problema some sozinho: nada é aplicado, a página avisa, e o próximo ajuste pergunta antes de trocar a tela", () => {
        saveProjection("pano", setScreen(config, "p2", display(1)))
        expect(channels()).toEqual(["SET_VALUE"]) // the main process ignores it: the FreeShow window is there
        expect(isPending()).toBe(true)

        h.sent.length = 0
        connect(4, 1, 2, 3, 4)
        expect(h.sent).toEqual([])
        expect(isPending()).toBe(true)

        saveProjection("pano", applyLayout(saved(), { overlap: 200 }))
        expect(channels()).toContain("PROJECTION_START")
        expect(channels()).not.toContain("SET_VALUE")
        expect(get(activePopup)).toBe("confirm_projection")
    })

    it("Aplicar pergunta quando troca a tela", () => {
        saveProjection("pano", setScreen(config, "p2", display(1)))
        connect(4, 1, 2, 3, 4)
        h.sent.length = 0

        applyProjection("pano")
        expect(h.sent.find((a) => a.channel === "PROJECTION_START")?.data).toEqual({ id: "pano", config: saved(), output: { ...get(outputs).pano, id: "pano" } })
        expect(get(activePopup)).toBe("confirm_projection")
    })

    it("Aplicar não pergunta quando as telas são as mesmas", () => {
        turnedOn(applyLayout(config, { overlap: 200 }))
        expect(isPending()).toBe(true)

        applyProjection("pano")
        expect(channels()).toEqual(["SET_VALUE"])
        expect(get(activePopup)).toBe(null)
        expect(isPending()).toBe(false)
    })

    it("avisa quando um projetor perdeu a janela, com a mesma configuração", () => {
        turnedOn(config, { p1: "2" })
        expect(isPending()).toBe(true)
    })

    it("não avisa com tudo aplicado, nem com os projetores desligados", () => {
        expect(isPending()).toBe(false)
        turnedOff()
        expect(isPending()).toBe(false)
    })
})

describe("tamanho da saída", () => {
    // as in storeSubscriber
    beforeAll(() => keepCanvasSize())

    const column = applyLayout(config, { arrangement: "column" })
    const ratio = () => (get(styles).wide.aspectRatio as any).fontSizeRatio

    // P2 has no display, so the new arrangement is ignored; then the display comes back
    function ignoredArrangement() {
        connect(1, 1, 2, 4)
        turnedOn(config, { p1: "2" })
        saveProjection("pano", column)
        connect(1, 1, 2, 3, 4)
    }

    it("segue a configuração em uso enquanto a mudança é ignorada", () => {
        ignoredArrangement()
        expect(saved().canvas).toEqual({ width: 1920, height: 1872 })
        expect(get(outputs).pano.bounds).toEqual(boundsOf(config))
    })

    it("segue a configuração salva quando os projetores são desligados em outro lugar", () => {
        ignoredArrangement()
        h.sent.length = 0
        turnedOff()
        expect(get(outputs).pano.bounds).toEqual(boundsOf(column))
        expect(ratio()).toBe(fontSizeRatioFor(column.canvas))
        expect(h.sent).toEqual([{ channel: "UPDATE_BOUNDS", data: { id: "pano", bounds: boundsOf(column) } }])
    })

    it("corrige o que foi salvo com o app fechado enquanto estava ligado", () => {
        outputState.set([])
        outputs.set({ pano: { ...get(outputs).pano, projection: column, bounds: boundsOf(config) } })
        expect(get(outputs).pano.bounds).toEqual(boundsOf(column))
        expect(ratio()).toBe(fontSizeRatioFor(column.canvas))
    })

    it("segue um ajuste aceito, e volta se o processo principal o recusar", () => {
        saveProjection("pano", column)
        expect(get(outputs).pano.bounds).toEqual(boundsOf(column))
        turnedOn(config)
        expect(get(outputs).pano.bounds).toEqual(boundsOf(config))
    })

    it("não toca nas outras saídas", () => {
        const plain = { enabled: true, active: true, name: "Plain", bounds: { x: 5, y: 5, width: 800, height: 600 }, style: "wide" } as any
        outputs.set({ plain, off: { ...plain, projection: { ...column, enabled: false } } })
        expect(get(outputs).plain.bounds).toEqual(plain.bounds)
        expect(get(outputs).off.bounds).toEqual(plain.bounds)
        expect(h.sent).toEqual([])
    })
})

describe("botão da barra superior", () => {
    beforeAll(() => keepDisplayButton())

    const primary = { enabled: true, active: true, name: "Primary", bounds: { x: 0, y: 0, width: 1920, height: 1080 } } as any
    const states = (pano: boolean, other: boolean | "invisible") =>
        outputState.set([
            { id: "pano", active: pano },
            { id: "primary", active: other }
        ])

    it("com uma panorâmica, está ligado enquanto qualquer saída estiver ligada", () => {
        outputs.set({ ...get(outputs), primary })
        for (const [pano, other, on] of [
            [true, false, true],
            [false, true, true],
            [true, true, true],
            [false, false, false]
        ]) {
            states(pano, other)
            expect(get(outputDisplay)).toBe(on)
        }
    })

    it("não conta uma saída desativada, nem uma só de rede", () => {
        outputs.set({ ...get(outputs), primary })
        states(false, true)
        outputs.set({ ...get(outputs), primary: { ...primary, enabled: false } })
        expect(get(outputDisplay)).toBe(false)

        outputs.set({ ...get(outputs), primary: { ...primary, invisible: true } })
        states(false, "invisible")
        expect(get(outputDisplay)).toBe(false)
    })

    it("sem uma panorâmica ativa, a regra é a de antes (receivers.ts)", () => {
        states(false, false)
        const { pano } = get(outputs)
        for (const others of [{}, { pano: { ...pano, enabled: false } }]) {
            outputs.set({ ...others, primary, second: primary })
            outputState.set([
                { id: "primary", active: true },
                { id: "second", active: false }
            ])
            expect(get(outputDisplay)).toBe(false)
        }
    })
})

describe("outra saída na tela de um projetor", () => {
    const displays = [1, 2, 3, 4].map(display)
    const plain = (id: number, fields = {}) => ({ enabled: true, name: "Primary", bounds: display(id).bounds, screen: String(id), ...fields })
    const warnings = (others: object) => config.projectors.map((projector) => sharedDisplayWarnings("pano", projector, { ...get(outputs), ...others } as any, displays))

    it("avisa junto do projetor, e diz quem fica na frente", () => {
        expect(warnings({ primary: plain(2) })).toEqual([["projection.shared_display Primary projection.stays_in_front"], []])
    })

    it("entre duas panorâmicas, ninguém fica sempre na frente", () => {
        const second = { enabled: true, invisible: true, name: "Pano 2", projection: setScreen(config, "p1", display(4)) }
        expect(warnings({ second })).toEqual([[], ["projection.shared_display Pano 2"]])
    })

    it("não avisa por saídas em outra tela, desativadas ou só de rede", () => {
        expect(warnings({ a: plain(4), b: plain(2, { enabled: false }), c: plain(2, { invisible: true }) })).toEqual([[], []])
    })

    it("vale onde a janela vai abrir, como no processo principal", () => {
        // the position says one display, the last choice another
        expect(warnings({ a: plain(3, { screen: "2" }) })).toEqual([[], [expect.any(String)]])
        // outside every display: goes to the chosen one, unless its position is locked
        const outside = { bounds: { x: -9000, y: 0, width: 1920, height: 1080 } }
        expect(warnings({ a: plain(2, outside) })).toEqual([[expect.any(String)], []])
        expect(warnings({ a: plain(2, { ...outside, boundsLocked: true }) })).toEqual([[], []])
        // one window over both projectors
        expect(warnings({ a: plain(2, { bounds: { x: 4000, y: 0, width: 4100, height: 1080 } }) })).toEqual([[expect.any(String)], [expect.any(String)]])
    })
})

it("o palco nunca fica panorâmico, mesmo se pedirem", () => {
    const asked = { localType: "panoramic", networkType: "ndi" }
    expect(setupFor("normal", asked)).toEqual(asked)
    expect(setupFor("stage", asked)).toEqual({ localType: "window", networkType: "ndi" })
    expect(setupFor("stage", { localType: "", networkType: "ndi" })).toEqual({ localType: "", networkType: "ndi" })
})

describe("saída panorâmica que sai da lista", () => {
    beforeAll(() => closeDeletedPanoramics())

    const plain = { enabled: true, active: true, name: "Primary", bounds: { x: 0, y: 0, width: 1920, height: 1080 } } as any
    // as history does: the same object, changed
    const remove = (...ids: string[]) => ids.forEach((id) => outputs.update((a) => (delete a[id], a)))
    const restore = (id: string, output: any) => outputs.update((a) => ({ ...a, [id]: output }))

    it("é fechada no processo principal, uma vez", () => {
        restore("primary", plain)
        remove("pano")
        remove("primary")
        expect(h.sent).toEqual([{ channel: "REMOVE", data: { id: "pano" } }])
    })

    it("várias de uma vez, também uma desativada; as comuns ficam como eram", () => {
        const { pano } = get(outputs)
        outputs.set({ pano, second: { ...pano, enabled: false }, primary: plain })
        remove("primary", "pano", "second")
        expect(h.sent.map((a) => [a.channel, a.data.id])).toEqual([
            ["REMOVE", "pano"],
            ["REMOVE", "second"]
        ])
    })

    it("desfazer não liga nada, e refazer fecha de novo", () => {
        const { pano } = get(outputs)
        remove("pano")
        turnedOff()
        h.sent.length = 0
        restore("pano", pano)
        expect(h.sent).toEqual([])
        expect(state()?.active).toBe(false)
        remove("pano")
        expect(channels()).toEqual(["REMOVE"])
    })

    it("o botão da barra superior deixa de dizer que está ligado", () => {
        restore("primary", plain)
        expect(get(outputDisplay)).toBe(true)
        remove("pano")
        expect(get(outputDisplay)).toBe(false)
    })
})
