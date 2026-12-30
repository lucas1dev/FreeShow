import { get } from "svelte/store"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { OutputState } from "../../../types/Output"
import { applyLayout, createProjection, fontSizeRatioFor, moveSeamEdge, setRegion, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

const h = vi.hoisted(() => ({ sent: [] as { channel: string; data: any }[] }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { activePopup: writable(null), outputDisplay: writable(false), outputs: writable({}), outputState: writable([]), popupData: writable({}), projectionDisplays: writable(null), saved: writable(true), styles: writable({}) }
})
vi.mock("../../utils/language", () => ({ translateText: (text: string, _: any, values: string[] = []) => [text, ...values].join(" ") }))
vi.mock("../../utils/request", () => ({ send: (_id: string, [channel]: string[], data: any) => h.sent.push({ channel, data }) }))
vi.mock("./array", () => ({ clone: structuredClone }))
vi.mock("./output", () => ({ getCurrentStyle: () => ({}), isDisplayOutput: (a: any) => !a.invisible || !!a.projection?.enabled }))

import { activePopup, outputDisplay, outputs, outputState, projectionDisplays, saved as isSaved, styles } from "../../stores"
import { adjustProjection, applyProjection, closeDeletedOutputs, inAdjustFrame, keepCanvasSize, keepDisplayButton, keepUnsaved, onlyProjectionChanged, projectionReverted, projectionsTaken, saveProjection, setupFor, sharedDisplayWarnings, unappliedNotice, withLatestConfig } from "./projection"

const display = (id: number): DisplayInfo => ({ id: String(id), label: "ZH521", scaleFactor: 1, frequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 } })
const config = setScreen(setScreen(createProjection(), "p1", display(2)), "p2", display(3))
const boundsOf = ({ canvas }: ProjectionConfig) => ({ x: 0, y: 0, ...canvas })

const saved = () => get(outputs).pano.projection!
const state = (): OutputState | undefined => get(outputState).find((a) => a.id === "pano")
const notice = () => unappliedNotice(saved(), state(), get(projectionDisplays))
const isPending = () => notice()?.texts.includes("projection.unapplied") === true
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
    projectionsTaken()
    isSaved.set(true)
    h.sent.length = 0
})

describe("aviso de que há algo a salvar", () => {
    const wider = applyLayout(config, { overlap: 200 })
    // as in storeSubscriber
    beforeAll(() => keepUnsaved())

    it("qualquer mudança da projeção o liga, também a que a resposta desfaz", () => {
        saveProjection("pano", wider)
        expect(get(isSaved)).toBe(false)

        projectionsTaken()
        isSaved.set(true)
        projectionReverted({ id: "pano", config })
        expect(get(isSaved)).toBe(false)
    })

    it("nada mudou: continua salvo", () => {
        saveProjection("pano", structuredClone(config))
        projectionReverted({ id: "pano", config: null })
        projectionReverted({ id: "other", config })
        expect(get(isSaved)).toBe(true)
    })

    it("quem marca tudo como salvo sem salvar, como ao carregar uma apresentação, não o apaga", () => {
        saveProjection("pano", wider)
        isSaved.set(true)
        expect(get(isSaved)).toBe(false)
    })

    it("salvar o apaga; o que mudou depois de o salvamento começar fica para o próximo", () => {
        saveProjection("pano", wider)
        projectionsTaken()
        isSaved.set(true)
        expect(get(isSaved)).toBe(true)

        projectionsTaken()
        saveProjection("pano", config)
        isSaved.set(true)
        expect(get(isSaved)).toBe(false)
    })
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
        expect(h.sent.find((a) => a.channel === "PROJECTION_START")?.data).toEqual({ id: "pano", config: saved(), output: { ...get(outputs).pano, id: "pano" }, revision: expect.any(Number) })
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

    it("não avisa com tudo aplicado, nem com os projetores desligados", () => {
        expect(notice()).toBe(null)
        turnedOff()
        expect(notice()).toBe(null)
    })
})

describe("um projetor sem a tela dele", () => {
    /** P2 lost its display */
    const lose = (inUse = config) => {
        connect(1, 1, 2, 4)
        turnedOn(inUse, { p1: "2" })
    }
    const notConnected = "projection.no_picture_disconnected P2"
    const canReturn = "projection.no_picture P2"

    it("o aviso diz por quê, e só tem o botão quando ele pode funcionar", () => {
        lose()
        expect(notice()).toEqual({ texts: [notConnected], apply: null })
        connect(1, 1, 2, 3, 4)
        expect(notice()).toEqual({ texts: [canReturn], apply: "ready" })
        turnedOn()
        expect(notice()).toBe(null)
    })

    it("uma mudança comum vale para os outros sem perguntar, e o aviso continua o mesmo", () => {
        lose()
        const wider = applyLayout(config, { overlap: 200 })
        saveProjection("pano", wider)
        expect(channels()).toEqual(["SET_VALUE"])
        expect(get(activePopup)).toBe(null)
        expect(state()?.config).toEqual(wider)
        expect(notice()).toEqual({ texts: [notConnected], apply: null })
    })

    it("escolher outra tela para ele pergunta, como sempre", () => {
        lose()
        saveProjection("pano", setScreen(config, "p2", display(4)))
        expect(channels()).toEqual(["PROJECTION_START"])
        expect(get(activePopup)).toBe("confirm_projection")
    })

    it("uma mudança que os projetores não aceitam aparece junto, com o botão parado", () => {
        lose()
        saveProjection("pano", setRegion(config, "p2", { start: 3000, size: 1920 }))
        expect(state()?.config).toEqual(config)
        expect(notice()).toEqual({ texts: [notConnected, "projection.unapplied"], apply: "blocked" })
    })

    it("uma mudança que ainda pode ser aplicada aos outros tem o botão", () => {
        lose()
        outputs.update((a) => ({ ...a, pano: { ...a.pano, projection: { ...config, gamma: 1.8 } } }))
        expect(notice()).toEqual({ texts: [notConnected, "projection.unapplied"], apply: "ready" })
        applyProjection("pano")
        expect(channels()).toEqual(["SET_VALUE"])
        expect(notice()).toEqual({ texts: [notConnected], apply: null })
    })

    it("com a tela de volta, mas com a janela do FreeShow nela, não promete o que o botão não faz", () => {
        lose()
        connect(3, 1, 2, 3, 4)
        expect(notice()).toEqual({ texts: ["projection.unapplied"], apply: "blocked" })
    })

    it("vários ao mesmo tempo: os nomes ficam juntos, e cada motivo na sua linha", () => {
        const four = [2, 3, 4, 5].reduce((a, id, i) => setScreen(a, `p${i + 1}`, display(id)), applyLayout(config, { count: 4 }))
        outputs.update((a) => ({ ...a, pano: { ...a.pano, projection: four } }))
        turnedOn(four, { p1: "2" })
        connect(1, 1, 2)
        expect(notice()).toEqual({ texts: ["projection.no_picture_disconnected_many P2, P3, P4"], apply: null })
        connect(1, 1, 2, 3, 4)
        expect(notice()).toEqual({ texts: ["projection.no_picture_disconnected P4", "projection.no_picture_many P2, P3"], apply: "ready" })
    })

    it("antes de saber quais telas existem, não diz o motivo", () => {
        lose()
        projectionDisplays.set(null)
        expect(notice()).toBe(null)
    })

    it("um projetor ainda sem tela escolhida não entra nele", () => {
        const three = applyLayout(config, { count: 3 })
        outputs.update((a) => ({ ...a, pano: { ...a.pano, projection: three } }))
        turnedOn(three)
        expect(notice()).toBe(null)
    })
})

describe("tamanho da saída", () => {
    // as in storeSubscriber
    beforeAll(() => keepCanvasSize())

    const column = applyLayout(config, { arrangement: "column" })
    const ratio = () => (get(styles).wide.aspectRatio as any).fontSizeRatio

    // the FreeShow window is on the display of P2, so the new arrangement is ignored; then it goes away
    function ignoredArrangement() {
        connect(4, 1, 2, 3, 4)
        saveProjection("pano", setScreen(column, "p2", display(4)))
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

    it("também só com saídas comuns: nunca desligado com uma tela ainda projetando", () => {
        states(false, false)
        const { pano } = get(outputs)
        for (const others of [{}, { pano: { ...pano, enabled: false } }]) {
            outputs.set({ ...others, primary, second: primary })
            for (const active of [true, false]) {
                outputState.set([
                    { id: "primary", active },
                    { id: "second", active: false }
                ])
                expect(get(outputDisplay)).toBe(active)
            }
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

describe("saída que sai da lista", () => {
    beforeAll(() => closeDeletedOutputs())

    const plain = { enabled: true, active: true, name: "Primary", bounds: { x: 0, y: 0, width: 1920, height: 1080 } } as any
    // as history does: the same object, changed
    const remove = (...ids: string[]) => ids.forEach((id) => outputs.update((a) => (delete a[id], a)))
    const restore = (id: string, output: any) => outputs.update((a) => ({ ...a, [id]: output }))

    it("é fechada no processo principal, uma vez", () => {
        restore("primary", plain)
        remove("pano")
        remove("primary")
        expect(h.sent).toEqual([
            { channel: "REMOVE", data: { id: "pano" } },
            { channel: "REMOVE", data: { id: "primary" } }
        ])
    })

    it("várias de uma vez, também uma desativada", () => {
        const { pano } = get(outputs)
        outputs.set({ pano, second: { ...pano, enabled: false }, primary: plain })
        remove("primary", "pano", "second")
        expect(h.sent.map((a) => [a.channel, a.data.id])).toEqual([
            ["REMOVE", "primary"],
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

    it("uma excluída ou desativada não deixa estado: ligada de novo, começa desligada", () => {
        restore("primary", plain)
        outputState.set([
            { id: "pano", active: true },
            { id: "primary", active: true }
        ])
        outputs.update((a) => ({ ...a, primary: { ...plain, enabled: false } }))
        expect(get(outputState).map((a) => a.id)).toEqual(["pano"])
        restore("primary", plain)
        remove("pano")
        expect(get(outputDisplay)).toBe(false)
    })
})

describe("ajuste contínuo", () => {
    let frames: ((time: number) => void)[] = []
    let time = 0 // goes on from one test to the next, as the clock of a page
    const nextFrame = (ms = 1000 / 60) => {
        time += ms
        frames.splice(0).forEach((run) => run(time))
    }
    const drag = (position: number) => adjustProjection("pano", (a) => moveSeamEdge(a, 0, "start", position))
    const sentStarts = () => h.sent.filter((a) => a.channel === "SET_VALUE").map((a) => a.data.value.seams[0].start)

    beforeEach(() => {
        frames = []
        time += 1000
        vi.stubGlobal("requestAnimationFrame", (run: (time: number) => void) => frames.push(run))
    })
    afterEach(() => vi.unstubAllGlobals())

    it("envia no máximo uma vez por quadro da tela, e termina com o último valor", () => {
        for (const position of [1640, 1650, 1660]) drag(position)
        expect(h.sent).toEqual([])
        nextFrame()
        expect(sentStarts()).toEqual([1660])

        drag(1670)
        drag(1680)
        for (let i = 0; i < 3; i++) nextFrame()
        expect(sentStarts()).toEqual([1660, 1680])
        expect(saved().seams[0].start).toBe(1680)
        expect(frames).toEqual([])
    })

    it.each([60, 120])("num arraste contínuo a %i Hz, aplica 30 por segundo, sem atrasar o primeiro nem perder o último", (hertz) => {
        for (let i = 1; i <= hertz; i++) {
            drag(1640 + i)
            nextFrame(1000 / hertz)
            if (i === 1) expect(sentStarts()).toEqual([1641])
        }
        expect(sentStarts().length).toBeGreaterThanOrEqual(29)
        expect(sentStarts().length).toBeLessThanOrEqual(31)

        while (frames.length) nextFrame(1000 / hertz)
        expect(sentStarts().pop()).toBe(1640 + hertz)
    })

    it("cada ajuste parte do anterior, também no mesmo quadro", () => {
        for (let i = 0; i < 3; i++) adjustProjection("pano", (a) => moveSeamEdge(a, 0, "start", a.seams[0].start + 1))
        adjustProjection("pano", (a) => ({ ...a, gamma: 1.8 }))
        nextFrame()
        expect(saved()).toMatchObject({ gamma: 1.8, seams: [{ start: 1635, end: 1920 }] })
    })

    it("não perde o que mudou em outro lugar enquanto esperava", () => {
        drag(1700)
        saveProjection("pano", { ...saved(), blackLevel: 0.1 })
        nextFrame()
        expect(saved()).toMatchObject({ blackLevel: 0.1, seams: [{ start: 1700 }] })
    })

    it("não reabre um projetor que perdeu a janela, nem pergunta: os outros o seguem, o aviso fica, e só Aplicar o liga", () => {
        turnedOn(config, { p1: "2" })
        for (let i = 1; i <= 5; i++) {
            drag(1640 + i)
            nextFrame(40)
            expect(state()?.config).toEqual(saved())
            turnedOn(saved(), { p1: "2" }) // the answer
            expect(notice()).toEqual({ texts: ["projection.no_picture P2"], apply: "ready" })
        }
        expect(channels()).toEqual(Array(5).fill("SET_VALUE"))
        expect(saved().seams[0].start).toBe(1645)
        expect(get(activePopup)).toBe(null)

        applyProjection("pano")
        expect(h.sent.pop()).toMatchObject({ channel: "PROJECTION_START", data: { config: saved() } })
        expect(get(activePopup)).toBe("confirm_projection")
    })

    it("o que só a página mostra segue o mesmo ritmo, contando os dois juntos", () => {
        let shown = 0
        inAdjustFrame(() => shown++)
        nextFrame(1000 / 60)
        expect(shown).toBe(1)

        drag(1700)
        inAdjustFrame(() => shown++)
        nextFrame(1000 / 60)
        expect(shown).toBe(1)
        expect(sentStarts()).toEqual([])
        while (frames.length) nextFrame(1000 / 60)
        expect(shown).toBe(2)
        expect(sentStarts()).toEqual([1700])
    })

    it("uma saída apagada enquanto esperava não volta", () => {
        drag(1700)
        outputs.set({})
        nextFrame()
        expect(get(outputs)).toEqual({})
        expect(channels()).not.toContain("SET_VALUE")
    })
})

describe("lista de saídas enviada às páginas", () => {
    const plain = { enabled: true, name: "Primary" }
    const list = (projection: object, fields = {}) => ({ pano: { ...get(outputs).pano, projection: { ...config, ...projection }, ...fields }, plain }) as any

    it("um ajuste da projeção não a reenvia; qualquer outra mudança, sim", () => {
        expect(onlyProjectionChanged(list({}))).toBe(false)
        expect(onlyProjectionChanged(list({ gamma: 1.8 }))).toBe(true)
        expect(onlyProjectionChanged(list({ gamma: 1.9 }))).toBe(true)
        expect(onlyProjectionChanged(list({ gamma: 2 }, { style: "other" }))).toBe(false)
    })

    it("nem segura um reenvio pedido sem mudança nenhuma", () => {
        onlyProjectionChanged(list({}))
        expect(onlyProjectionChanged(list({}))).toBe(false)
    })

    it("sem panorâmica, sempre envia", () => {
        for (let i = 0; i < 2; i++) expect(onlyProjectionChanged({ plain } as any)).toBe(false)
        expect(onlyProjectionChanged(list({}))).toBe(false)
    })
})

describe("resposta atrasada do processo principal", () => {
    const states: { [overlap: number]: ProjectionConfig } = Object.fromEntries([200, 220, 240].map((overlap) => [overlap, applyLayout(config, { overlap })]))
    const revisions = () => h.sent.filter((a) => a.channel === "SET_VALUE" || a.channel === "PROJECTION_START").map((a) => a.data.revision)
    // as receivers.ts does
    const answer = (inUse: ProjectionConfig, revision?: number, displays: { [id: string]: string } = { p1: "2", p2: "3" }) => outputState.update((a) => [withLatestConfig({ id: "pano", active: true, displays, config: inUse, revision }, a[0])])

    it("não traz de volta a configuração antiga, nem o tamanho da saída", () => {
        saveProjection("pano", states[200])
        saveProjection("pano", states[220])
        saveProjection("pano", states[240])
        const [first, second, third] = revisions()

        for (const [inUse, revision] of [
            [states[200], first],
            [states[220], second],
            [states[240], third]
        ] as const) {
            answer(inUse, revision)
            expect(isPending()).toBe(false)
            expect(get(outputs).pano.bounds).toEqual(boundsOf(states[240]))
        }
        expect(h.sent.filter((a) => a.channel === "UPDATE_BOUNDS")).toHaveLength(3)
    })

    it("nem uma de antes do primeiro ajuste, que não traz número", () => {
        saveProjection("pano", states[200])
        answer(config)
        expect(isPending()).toBe(false)
    })

    it("mas a que responde ao último ajuste vale: recusado, a página avisa", () => {
        saveProjection("pano", states[200])
        saveProjection("pano", states[220])
        answer(config, revisions()[1])
        expect(isPending()).toBe(true)
    })

    it("uma atrasada ainda conta que um projetor perdeu a tela, ou que tudo desligou", () => {
        saveProjection("pano", states[200])
        saveProjection("pano", states[220])
        const [first] = revisions()
        answer(states[200], first, { p1: "2" })
        expect(state()).toMatchObject({ displays: { p1: "2" }, config: states[220] })

        outputState.update((a) => [withLatestConfig({ id: "pano", active: false, revision: first }, a[0])])
        expect(state()).toMatchObject({ active: false })
        expect(state()?.config).toBeUndefined()
    })

    it("a pergunta entra na mesma ordem", () => {
        saveProjection("pano", states[200])
        saveProjection("pano", setScreen(states[200], "p2", display(4)))
        const [set, start] = revisions()
        expect(channels().slice(-1)).toEqual(["PROJECTION_START"])
        expect(start).toBeGreaterThan(set)
    })

    it("outras saídas não têm nada disso", () => {
        const plain: OutputState = { id: "primary", active: true }
        expect(withLatestConfig(plain, undefined)).toBe(plain)
    })
})
