import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { applyLayout, createProjection, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

const h = vi.hoisted(() => ({ sent: [] as { channel: string; data: any }[], toasts: [] as string[], environment: null as any, asked: 0 }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { activePopup: writable(null), outputDisplay: writable(false), outputs: writable({}), outputState: writable([]), popupData: writable({}), projectionDisplays: writable(null), saved: writable(true), styles: writable({}) }
})
vi.mock("../../utils/language", () => ({ translateText: (text: string, _: any, values: string[] = []) => [text.replace("projection.", ""), ...values].join(" ") }))
vi.mock("../../utils/request", () => ({ send: (_id: string, [channel]: string[], data: any) => h.sent.push({ channel, data }) }))
vi.mock("../../utils/common", () => ({ newToast: (text: string) => h.toasts.push(text) }))
vi.mock("../../IPC/main", () => ({
    requestMain: async () => {
        h.asked++
        return h.environment
    }
}))
vi.mock("./array", () => ({ clone: structuredClone }))
vi.mock("./output", () => ({ getCurrentStyle: () => ({}), isDisplayOutput: () => true }))

import { activePopup, outputs, outputState, projectionDisplays, saved } from "../../stores"
import { canTurnOn, darkAreas, findDisplays, findLoadedProjectors, findProjectors, keepDisplaysFound, lossNotices, projectorsChanged, retryProjectors } from "./projectionRecovery"

const display = (id: number, place = id): DisplayInfo => ({ id: String(id), label: "ZH521", scaleFactor: 1, frequency: 60, bounds: { x: place * 2000, y: 0, width: 1920, height: 1080 } })
const config = setScreen(setScreen(createProjection(), "p1", display(2)), "p2", display(3))
const environment = (operator: number, ...displays: DisplayInfo[]) => ({ displays, operatorDisplayId: String(operator), windowed: false })
const all = environment(1, display(1), display(2), display(3))
const onlyP1 = { id: "pano", active: true as const, displays: { p1: "2" }, config }
const waiting = { id: "pano", active: false as const, waiting: true }

const projection = () => get(outputs).pano.projection!
const setOutput = (projection: ProjectionConfig = config) => outputs.set({ pano: { enabled: true, name: "Pano", invisible: true, bounds: {}, projection } } as any)

let stop = () => {}
beforeEach(() => {
    // as when FreeShow opens
    stop()
    projectionDisplays.set(null)
    stop = keepDisplaysFound()
    setOutput()
    outputState.set([])
    saved.set(true)
    activePopup.set(null)
    h.sent.length = h.toasts.length = h.asked = 0
})

describe("telas com outro id", () => {
    it("ao abrir, cada projetor acha a sua, sem contar como algo a salvar", async () => {
        h.environment = environment(1, display(1), display(7, 3), display(8, 2))
        await findProjectors()
        expect(projection().projectors.map((a) => a.screen?.id)).toEqual(["8", "7"])
        expect(get(saved)).toBe(true)

        // asked only once; outputs that come later, as from a backup, are looked at with what is known
        setOutput()
        await findLoadedProjectors()
        expect(h.asked).toBe(1)
        expect(projection().projectors.map((a) => a.screen?.id)).toEqual(["8", "7"])
    })

    it("as mesmas telas: nada muda nem é enviado", async () => {
        h.environment = all
        await findProjectors()
        expect(projection()).toBe(config)
        expect(h.sent).toEqual([])
    })

    it("os projetores ligam um de cada vez, com os ids trocados desde ontem: cada um tem a sua", () => {
        const ids = () => projection().projectors.map((a) => a.screen?.id)
        projectionDisplays.set(environment(1, display(1)))
        projectionDisplays.set(environment(1, display(1), display(3, 2)))
        projectionDisplays.set(environment(1, display(1), display(3, 2), display(2, 3)))
        expect(ids()).toEqual(["3", "2"])
    })

    it("o que só um dos dois ligado fica no lugar do outro, abrir as configurações não muda", async () => {
        projectionDisplays.set(all)
        projectionDisplays.set(environment(1, display(1)))
        projectionDisplays.set(environment(1, display(1), display(3, 2)))
        const before = projection()
        expect(before.projectors.map((a) => a.screen?.id)).toEqual(["2", "3"])
        await findProjectors()
        expect(projection()).toBe(before)
    })

    it("uma configuração guardada em outro dia, aberta com os projetores desligados: os ids dela não valem para os que ligarem", async () => {
        projectionDisplays.set(all)
        projectionDisplays.set(environment(1, display(1)))
        const old = setScreen(setScreen(createProjection(), "p1", display(3, 2)), "p2", display(2, 3))
        setOutput(await findDisplays(old))
        projectionDisplays.set(all)
        expect(projection().projectors.map((a) => a.screen?.id)).toEqual(["2", "3"])

        projectionDisplays.set(environment(1, display(1)))
        setOutput(old)
        await findLoadedProjectors()
        projectionDisplays.set(all)
        expect(projection().projectors.map((a) => a.screen?.id)).toEqual(["2", "3"])
    })

    it("com os projetores ligados, a nova configuração vai sem perguntar", () => {
        projectionDisplays.set(all)
        projectionDisplays.set(environment(1, display(1), display(2)))
        expect(projection()).toBe(config)
        outputState.set([{ ...onlyP1, displays: { p1: "2", p2: "9" } }])
        projectionDisplays.set(environment(1, display(1), display(2), display(9, 3)))
        expect(projection().projectors[1].screen?.id).toBe("9")
        expect(h.sent.map((a) => a.channel)).toEqual(["SET_VALUE"])
        expect(get(activePopup)).toBe(null)
    })
})

describe("o que se diz de um projetor sem imagem", () => {
    const without3 = environment(1, display(1), display(2))

    it("diz qual caiu, o que ficou sem imagem e o que conferir", () => {
        expect(lossNotices(config, onlyP1, without3)).toEqual([{ title: "lost P2", text: "lost_right", help: "lost_help" }])
        expect(lossNotices({ ...config, arrangement: "column" }, { ...onlyP1, displays: { p2: "3" } }, environment(1, display(3)))).toMatchObject([{ title: "lost P1", text: "lost_top" }])
        expect(lossNotices({ ...config, onLost: "fit" }, onlyP1, without3)).toMatchObject([{ title: "lost P2", text: "lost_fit P1" }])
    })

    it("com todos no lugar, desligados, ou antes de saber as telas, nada", () => {
        expect(lossNotices(config, { ...onlyP1, displays: { p1: "2", p2: "3" } }, all)).toEqual([])
        expect(lossNotices(config, { id: "pano", active: false }, without3)).toEqual([])
        expect(lossNotices(config, undefined, without3)).toEqual([])
        expect(lossNotices(config, onlyP1, null)).toEqual([])
    })

    it("nenhum conectado: diz que voltam sozinhos", () => {
        expect(lossNotices(config, waiting, environment(1, display(1)))).toEqual([{ title: "lost_all", text: "lost_all_returns", help: "lost_help" }])
    })

    it("a tela está conectada: diz o que fazer", () => {
        expect(lossNotices(config, onlyP1, all)).toEqual([{ title: "no_picture P2", text: "lost_off P2", help: "" }])
        expect(lossNotices(config, onlyP1, { ...all, operatorDisplayId: "3" })).toEqual([{ title: "no_picture P2", text: "lost_operator P2", help: "" }])
    })

    it("mais de dois projetores: os nomes juntos, e um aviso por motivo", () => {
        const four = [2, 3, 4, 5].reduce((a, id, i) => setScreen(a, `p${i + 1}`, display(id)), applyLayout(config, { count: 4 }))
        const state = { ...onlyP1, config: four }
        expect(lossNotices(four, state, without3)).toMatchObject([{ title: "lost_many P2, P3, P4", text: "lost_part_many P2, P3, P4" }])
        expect(lossNotices(four, state, environment(1, display(2), display(4))).map((a) => a.title)).toEqual(["lost_many P2, P4", "no_picture P3"])
    })

    it("um projetor ainda sem tela escolhida não entra", () => {
        const three = applyLayout(config, { count: 3 })
        expect(lossNotices(three, { ...onlyP1, displays: { p1: "2", p2: "3" }, config: three }, all)).toEqual([])
    })

    it("avisa onde o operador estiver, também quando volta", () => {
        projectorsChanged({ id: "pano", lost: ["p2"], back: [], on: ["p1"] })
        projectorsChanged({ id: "pano", lost: ["p1"], back: [], on: [] })
        projectorsChanged({ id: "pano", lost: [], back: ["p1", "p2"], on: ["p1", "p2"] })
        // an ordinary output over several displays has no projectors to name
        projectorsChanged({ id: "wide", lost: ["p1"], back: [], on: [] })
        expect(h.toasts).toEqual(["lost P2. lost_right", "lost_all. lost_all_returns", "returned_many P1, P2"])
    })
})

describe("Tentar de novo", () => {
    it("com a tela conectada, liga e pergunta; sem ela, diz o que falta", () => {
        outputState.set([onlyP1])
        projectionDisplays.set(all)
        retryProjectors("pano")
        expect(h.sent.map((a) => a.channel)).toEqual(["PROJECTION_START"])
        expect(get(activePopup)).toBe("confirm_projection")

        projectionDisplays.set(environment(1, display(1), display(2)))
        retryProjectors("pano")
        expect(h.sent).toHaveLength(1)
        expect(h.toasts).toEqual(["lost P2. lost_help"])
    })
})

describe("o que dá para ligar", () => {
    it("basta um projetor conectado, mas nada mais pode estar errado", () => {
        expect(canTurnOn(config, all)).toBe(true)
        expect(canTurnOn(config, environment(1, display(1), display(3)))).toBe(true)
        expect(canTurnOn(config, environment(1, display(1)))).toBe(false)
        expect(canTurnOn(config, null)).toBe(false)
        expect(canTurnOn(setScreen(config, "p2", null), all)).toBe(false)
        expect(canTurnOn(config, { ...all, operatorDisplayId: "3" })).toBe(false)
    })

    it("sem a placa de vídeo, nada: os projetores ficariam pretos", () => {
        expect(canTurnOn(config, { ...all, cannotDraw: "graphics" })).toBe(false)
        expect(canTurnOn(config, { ...all, cannotDraw: "acceleration" })).toBe(false)
    })
})

describe("parte escura nas prévias", () => {
    it("só o que ninguém mostra: a emenda continua com o outro", () => {
        expect(darkAreas(config, onlyP1, all)).toEqual([{ x: 1920, y: 0, width: 1632, height: 1080 }])
        expect(darkAreas(config, { ...onlyP1, displays: { p2: "3" } }, all)).toEqual([{ x: 0, y: 0, width: 1632, height: 1080 }])
    })

    it("nada, com a imagem inteira em um só, nem com todos ligados; tudo, com todos caídos", () => {
        expect(darkAreas({ ...config, onLost: "fit" }, onlyP1, all)).toEqual([])
        expect(darkAreas(config, { ...onlyP1, displays: { p1: "2", p2: "3" } }, all)).toEqual([])
        expect(darkAreas(config, waiting, all)).toEqual([
            { x: 0, y: 0, width: 1920, height: 1080 },
            { x: 1632, y: 0, width: 1920, height: 1080 }
        ])
    })
})
