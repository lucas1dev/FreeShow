import { get } from "svelte/store"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Output } from "../../../types/Output"
import { applyLayout, createProjection, fontSizeRatioFor, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

const h = vi.hoisted(() => ({ toasts: [] as string[], sent: [] as [string, any][], toggled: [] as [string[], any][], questions: [] as string[], answer: true }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return {
        activePopup: writable(null),
        audioRouting: writable({ channels: [], connections: [] }),
        currentOutputSettings: writable(null),
        dictionary: writable({}),
        outputDisplay: writable(false),
        outputs: writable({}),
        outputState: writable([]),
        popupData: writable({}),
        projectionDisplays: writable(null),
        saved: writable(true),
        savedOutputs: writable([]),
        special: writable({}),
        styles: writable({}),
        toggleOutputEnabled: writable(false)
    }
})
vi.mock("../../audio/audioAnalyser", () => ({ AudioAnalyser: { recorderActivate: () => {} } }))
vi.mock("../../utils/common", () => ({ newToast: (text: string) => h.toasts.push(text), waitUntilValueIsDefined: async () => true }))
vi.mock("../../utils/language", () => ({ translateText: (text: string, _: any, values: string[] = []) => [text.replace("saved_outputs.", ""), ...values].join(" ") }))
vi.mock("../../utils/popup", () => ({
    confirmCustom: async (text: string) => {
        h.questions.push(text)
        return h.answer
    }
}))
vi.mock("../../utils/request", () => ({ send: (_id: string, [channel]: string[], data: any) => h.sent.push([channel, data]) }))
vi.mock("../../utils/save", () => ({ save: () => {} }))
vi.mock("../../IPC/main", () => ({ requestMain: async () => null }))
vi.mock("./array", () => ({ clone: (value: any) => (value === undefined ? value : JSON.parse(JSON.stringify(value))) }))
vi.mock("./output", async () => {
    const { get } = await import("svelte/store")
    const { outputs } = (await import("../../stores")) as any
    const primaryOutput = () => ({ enabled: true, active: true, name: "Primary", color: "#F0008C", bounds: { x: 0, y: 0, width: 1920, height: 1080 }, screen: null, style: "default", show: {} })
    const keepNormalOutput = () => {
        if (!Object.values(get(outputs) as object).some((a) => !a.stageOutput)) outputs.update((a: any) => ({ ...a, default: primaryOutput() }))
    }
    return {
        checkFFmpeg: async () => true,
        getAllOutputs: () => Object.entries(get(outputs) as object).map(([id, a]) => ({ ...a, id })),
        getCurrentStyle: () => ({}),
        getFirstActiveOutput: () => null,
        isDisplayOutput: () => true,
        keepNormalOutput,
        primaryOutput,
        refreshOut: () => {},
        toggleOutputs: (ids: string[], options: any) => h.toggled.push([ids, options])
    }
})

import { audioRouting, currentOutputSettings, outputs, outputState, projectionDisplays, savedOutputs, special, styles } from "../../stores"
import { keepCanvasSize, storeProjection } from "./projection"
import { keepDisplaysFound } from "./projectionRecovery"
import { duplicateSavedOutput, keepStyles, keepVenue, openingWarnings, openSavedOutput, saveAndCloseOutput, savedState, saveOutput } from "./savedOutputs"

const display = (id: number, place = id, label = "ZH521"): DisplayInfo => ({ id: String(id), label, scaleFactor: 1, frequency: 60, bounds: { x: place * 1920, y: 0, width: 1920, height: 1080 } })
const environment = (...displays: DisplayInfo[]) => ({ displays: [display(1, 0, "DELL"), ...displays], operatorDisplayId: "1", windowed: false })
const projectionOn = (...displays: DisplayInfo[]) => displays.reduce((config, a, i) => setScreen(config, `p${i + 1}`, a), createProjection(displays.length))

const output = (extra: Partial<Output> = {}): Output => ({ enabled: true, active: true, name: "Stream", color: "#f00", bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, screen: "2", style: "default", ...extra })
const panoramic = (projection: ProjectionConfig, extra: Partial<Output> = {}) => output({ name: "Temple", bounds: { x: 0, y: 0, ...projection.canvas }, screen: null, invisible: true, style: "pano", projection, ...extra })
const open = (list: Record<string, Output>) => outputs.set(list as any)
const entry = (name: string) => get(savedOutputs).find((a) => a.setup.name === name)!
const names = () => Object.values(get(outputs)).map((a) => a.name)
const isChanged = (id: string) => savedState(get(outputs)[id], get(savedOutputs), get(projectionDisplays)).isChanged

const twins = [display(2, 1), display(3, 2)]
const temple = projectionOn(...twins)
const epsons = [display(4, 1, "EB-L200"), display(5, 2, "EB-L200"), display(6, 3, "EB-L200")]
const chapel = projectionOn(epsons[0], epsons[1])
const hall = projectionOn(...epsons)

let stop: (() => void)[] = []
beforeAll(() => {
    keepStyles()
    keepCanvasSize()
})
beforeEach(() => {
    stop.forEach((a) => a())
    for (const list of [outputs, styles, special]) list.set({} as any)
    savedOutputs.set([])
    outputState.set([])
    audioRouting.set({ channels: [], connections: [] })
    projectionDisplays.set(null)
    h.toasts.length = h.sent.length = h.toggled.length = h.questions.length = 0
    h.answer = true
    // as when FreeShow opens
    stop = [keepDisplaysFound(), keepVenue()]
})

describe("mudou desde que foi salva?", () => {
    it("só um operador sabe qual projetor é qual: trocar os dois é uma mudança, que dá para salvar", () => {
        projectionDisplays.set(environment(...twins))
        open({ a: panoramic(temple) })
        saveOutput("a")
        expect(isChanged("a")).toBe(false)

        storeProjection("a", projectionOn(twins[1], twins[0]))
        expect(isChanged("a")).toBe(true)
        saveOutput("a")
        expect(isChanged("a")).toBe(false)
        expect(entry("Temple").setup.projection!.projectors.map((a) => a.screen?.id)).toEqual(["3", "2"])
    })

    it("as mesmas telas com outros ids, ou uma delas desligada, não", () => {
        projectionDisplays.set(environment(...twins))
        open({ a: panoramic(temple) })
        saveOutput("a")
        projectionDisplays.set(environment())
        expect(isChanged("a")).toBe(false)
        projectionDisplays.set(environment(display(3, 1)))
        expect(isChanged("a")).toBe(false)
        projectionDisplays.set(environment(display(7, 1), display(8, 2)))
        expect(isChanged("a")).toBe(false)
    })
})

describe("abrir uma saída salva", () => {
    const primary = output({ name: "Primary", color: "#F0008C", show: {} })

    it("a principal que alguém pôs em um projetor continua aberta", async () => {
        open({ default: primary, cam: output({ ndi: true }) })
        saveAndCloseOutput("cam")
        await openSavedOutput(entry("Stream"), "default")
        expect(names()).toEqual(["Primary", "Stream"])
    })

    it("a que só existe porque não restou outra sai", async () => {
        open({ cam: output() })
        await saveAndCloseOutput("cam")
        expect(names()).toEqual(["Primary"])
        expect(openingWarnings(entry("Stream"), "default")).toEqual([])
        await openSavedOutput(entry("Stream"), "default")
        expect(names()).toEqual(["Stream"])
    })

    it("o áudio de uma saída de rede volta como estava, também com outro id", async () => {
        const connections = [
            { from: "mic_pulpit", to: "channel_cam" },
            { from: "channel_cam", to: "network_sub_cam" },
            { from: "output_win_sub_default", to: "main" }
        ]
        audioRouting.set({
            channels: [
                { id: "main", name: "Main" },
                { id: "channel_cam", name: "Stream", outputLink: "cam" }
            ],
            connections: [...connections]
        })
        open({ default: primary, cam: output({ ndi: true }) })
        await saveAndCloseOutput("cam")
        expect(get(audioRouting)!.connections).toEqual([connections[2]])

        await openSavedOutput(entry("Stream"), "default")
        const sorted = (list: { from: string; to: string }[]) => list.map((a) => `${a.from} > ${a.to}`).sort()
        expect(sorted(get(audioRouting)!.connections)).toEqual(sorted(connections))

        // the id is in use by another output now
        await saveAndCloseOutput("cam")
        open({ default: primary, cam: output({ name: "Other" }) })
        await openSavedOutput(entry("Stream"), "default")
        const id = Object.keys(get(outputs)).find((a) => !["default", "cam"].includes(a))!
        expect(sorted(get(audioRouting)!.connections)).toEqual(sorted([{ from: "mic_pulpit", to: `channel_${id}` }, { from: `channel_${id}`, to: `network_sub_${id}` }, connections[2]]))
        expect(get(audioRouting)!.channels[1]).toMatchObject({ id: `channel_${id}`, outputLink: id })
    })

    it("a principal que está ligada continua, mesmo onde ela nasce", async () => {
        open({ cam: output() })
        await saveAndCloseOutput("cam")
        outputState.set([{ id: "default", active: true }])
        await openSavedOutput(entry("Stream"), "default")
        expect(names()).toEqual(["Primary", "Stream"])
    })

    describe("o áudio de um local que também vai para a rede", () => {
        const connections = () => get(audioRouting)!.connections.map((a) => `${a.from} > ${a.to}`)
        const both = () => {
            open({ a: panoramic(temple, { ndi: true }) })
            audioRouting.set({
                channels: [
                    { id: "main", name: "Main" },
                    { id: "channel_a", name: "Temple", outputLink: "a" },
                    { id: "channel_b", name: "B", outputLink: "b" }
                ],
                connections: [{ from: "mic_pulpit", to: "channel_a" }]
            })
            saveOutput("a")
        }

        it("a cópia tem as mesmas ligações", async () => {
            both()
            duplicateSavedOutput(entry("Temple"))
            await openSavedOutput(entry("Temple 2"), "a")
            expect(connections()).toEqual(["mic_pulpit > channel_a"])
        })

        it("o que mudou depois de salvar volta, sem os canais que já não existem", async () => {
            both()
            saveOutput("a", "Chapel")
            audioRouting.update((a) => ({ ...a!, connections: [...a!.connections, { from: "playlist_sub_1", to: "channel_a" }, { from: "channel_b", to: "channel_a" }] }))
            await openSavedOutput(entry("Temple"), "a")
            expect(connections()).toEqual(["mic_pulpit > channel_a"])
            audioRouting.update((a) => ({ ...a!, channels: a!.channels.filter((b) => b.id !== "channel_b") }))
            await openSavedOutput(entry("Chapel"), "a")
            expect(connections()).toEqual(["mic_pulpit > channel_a", "playlist_sub_1 > channel_a"])
        })

        it("salvo por uma versão anterior, sem o áudio: o canal que está na aba fica", async () => {
            both()
            savedOutputs.update((a) => [...a, { ...a[0], id: "old", setup: { ...a[0].setup, name: "Old" }, audio: undefined }])
            await openSavedOutput(entry("Old"), "a")
            expect(connections()).toEqual(["mic_pulpit > channel_a"])
        })
    })
})

describe("o estilo", () => {
    const ratio = () => get(styles).pano.aspectRatio!.fontSizeRatio
    const style = (fontSizeRatio: number) => ({ name: "Pano", aspectRatio: { width: 16, height: 9, outputResolutionAsRatio: true, fontSizeRatio } })

    it("dois locais com o mesmo estilo e telas virtuais diferentes: o tamanho do texto segue o que está aberto", async () => {
        styles.set({ pano: style(fontSizeRatioFor(temple.canvas)) } as any)
        open({ a: panoramic(temple) })
        saveOutput("a")
        saveOutput("a", "Chapel")
        const wide = applyLayout(temple, { count: 3 })
        storeProjection("a", wide)
        saveOutput("a")
        expect(ratio()).toBe(fontSizeRatioFor(wide.canvas))

        await openSavedOutput(entry("Temple"), "a")
        expect(ratio()).toBe(fontSizeRatioFor(temple.canvas))

        // from no panoramic output
        await saveAndCloseOutput("a")
        await openSavedOutput(entry("Chapel"), "default")
        expect(ratio()).toBe(fontSizeRatioFor(wide.canvas))
    })

    it("outro local aberto com o mesmo estilo não muda por causa do que abre", async () => {
        styles.set({ pano: style(fontSizeRatioFor(temple.canvas)) } as any)
        const wide = applyLayout(temple, { count: 3 })
        open({ a: panoramic(temple), b: panoramic(wide, { name: "Wide" }), c: output() })
        await saveAndCloseOutput("b")
        await openSavedOutput(entry("Wide"), "c")
        expect(names()).toEqual(["Temple", "Stream", "Wide"])
        expect(ratio()).toBe(fontSizeRatioFor(temple.canvas))
    })

    it("um tamanho escolhido à mão fica", async () => {
        styles.set({ pano: style(42) } as any)
        open({ a: panoramic(temple) })
        saveOutput("a")
        saveOutput("a", "Chapel")
        storeProjection("a", applyLayout(temple, { count: 3 }))
        saveOutput("a")
        await openSavedOutput(entry("Temple"), "a")
        expect(ratio()).toBe(42)
    })

    it("excluído depois de editado, volta com a última versão", async () => {
        styles.set({ pano: style(42), other: { name: "Other" } } as any)
        open({ a: panoramic(temple), b: output() })
        await saveAndCloseOutput("a")
        styles.update((a) => {
            a.pano.name = "Edited"
            return a
        })
        styles.update((a) => {
            delete a.pano
            return a
        })
        await openSavedOutput(entry("Temple"), "b")
        expect(get(styles).pano.name).toBe("Edited")
    })
})

describe("salvar e fechar", () => {
    it("ligada, ou transmitindo, pergunta antes", async () => {
        h.answer = false
        open({ a: output(), b: output({ name: "B" }) })
        outputState.set([{ id: "a", active: true }])
        await saveAndCloseOutput("a")
        outputState.set([])
        open({ a: output({ webrtc: true, webrtcData: { streaming: true } }), b: output({ name: "B" }) })
        await saveAndCloseOutput("a")
        open({ a: output(), b: output({ name: "B" }) })
        outputState.set([{ id: "a", active: false, waiting: true }])
        await saveAndCloseOutput("a")
        expect(h.questions).toHaveLength(3)
        expect(names()).toEqual(["Stream", "B"])

        h.answer = true
        await saveAndCloseOutput("a")
        expect(names()).toEqual(["B"])
    })

    it("desligada, não pergunta", async () => {
        open({ a: output(), b: output({ name: "B" }) })
        await saveAndCloseOutput("a")
        expect(h.questions).toEqual([])
        expect(names()).toEqual(["B"])
    })
})

describe("o local pelas telas", () => {
    const save = (...list: [string, ProjectionConfig][]) => {
        for (const [name, projection] of list) {
            open({ a: panoramic(projection, { name }) })
            saveOutput("a")
        }
    }

    it("os projetores ligam um a um: passa do local de dois para o de três, que também se completou", async () => {
        save(["Chapel", chapel], ["Hall", hall], ["Temple", temple])
        projectionDisplays.set(environment(epsons[0], epsons[1]))
        await vi.waitFor(() => expect(names()).toEqual(["Chapel"]))
        projectionDisplays.set(environment(...epsons))
        await vi.waitFor(() => expect(names()).toEqual(["Hall"]))
        // off before, off now
        expect(h.toggled).toEqual([])
    })

    it("o de dois foi aberto por alguém: fica", async () => {
        save(["Chapel", chapel], ["Hall", hall], ["Temple", temple])
        // also after it was opened by itself
        projectionDisplays.set(environment(epsons[0], epsons[1]))
        await vi.waitFor(() => expect(names()).toEqual(["Chapel"]))
        await openSavedOutput(entry("Temple"), "a")
        await openSavedOutput(entry("Chapel"), "a")
        projectionDisplays.set(environment(...epsons))
        await new Promise((resolve) => setTimeout(resolve, 50))
        expect(names()).toEqual(["Chapel"])
    })

    it("transmitindo, só avisa", async () => {
        save(["Chapel", chapel], ["Temple", temple])
        outputs.update((a) => {
            a.a = { ...a.a, webrtc: true, webrtcData: { streaming: true } }
            return a
        })
        saveOutput("a")
        projectionDisplays.set(environment(epsons[0], epsons[1]))
        expect(h.toasts).toEqual(["venue_fits Chapel"])
        expect(names()).toEqual(["Temple"])
    })

    it("esperando pelas telas de outro local: abre o daqui, e liga", async () => {
        save(["Chapel", chapel], ["Temple", temple])
        currentOutputSettings.set("a")
        outputState.set([{ id: "a", active: false, waiting: true }])
        projectionDisplays.set(environment(epsons[0], epsons[1]))
        await vi.waitFor(() => expect(h.toggled).toHaveLength(2))
        expect(names()).toEqual(["Chapel"])
        expect(h.toggled.map(([ids, { state }]) => [ids, state])).toEqual([
            [["a"], false],
            [["a"], true]
        ])
    })
})
