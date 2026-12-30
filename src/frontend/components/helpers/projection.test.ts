import { get } from "svelte/store"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { OutputState } from "../../../types/Output"
import { applyLayout, createProjection, fontSizeRatioFor, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

const h = vi.hoisted(() => ({ sent: [] as { channel: string; data: any }[] }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { activePopup: writable(null), outputs: writable({}), outputState: writable([]), popupData: writable({}), projectionDisplays: writable(null), styles: writable({}) }
})
vi.mock("../../utils/language", () => ({ translateText: (text: string) => text }))
vi.mock("../../utils/request", () => ({ send: (_id: string, [channel]: string[], data: any) => h.sent.push({ channel, data }) }))
vi.mock("./array", () => ({ clone: structuredClone }))
vi.mock("./output", () => ({ getCurrentStyle: () => ({}) }))

import { activePopup, outputs, outputState, projectionDisplays, styles } from "../../stores"
import { applyProjection, hasUnappliedChanges, keepCanvasSize, saveProjection } from "./projection"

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
        expect(h.sent.find((a) => a.channel === "PROJECTION_START")?.data).toEqual({ id: "pano", config: saved() })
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
