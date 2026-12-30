import { BrowserWindow } from "electron"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { applyLayout, createProjection, setRegion, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

// The rules of projectors that are on, with fake windows and displays. The real ones are in config/testing/outputs/projection*.test.ts

// stack: the open windows, the one in front last
const h = vi.hoisted(() => ({ displays: [] as any[], operator: 1, sent: [] as { channel: string; data: any }[], outputs: {} as { [id: string]: any }, stack: [] as any[], toPages: [] as [any, { channel: string; data: any }][], toOutputs: [] as [string, { channel: string; data: any }][], alone: new Map<string, boolean>(), mainPage: {} as { [event: string]: (...args: any[]) => void }, createOutput: vi.fn(), boundsChanged: vi.fn(), canDraw: true }))

vi.mock("electron", () => {
    class BrowserWindow {
        webContents = { on: () => {}, send: (_id: string, message: any) => h.toPages.push([this, message]) }
        private destroyed = false
        private onClosed = () => {}
        constructor(private bounds: any) {}
        getBounds = () => this.bounds
        setBounds = (bounds: any) => void (this.bounds = bounds)
        isDestroyed = () => this.destroyed
        destroy = () => {
            this.destroyed = true
            this.hide()
            this.onClosed()
        }
        once = (event: string, listener: () => void) => {
            if (event === "closed") this.onClosed = listener
        }
        moveTop = () => {
            this.hide()
            h.stack.push(this)
        }
        hide = () => void (h.stack = h.stack.filter((a) => a !== this))
        isVisible = () => h.stack.includes(this)
        isAlwaysOnTop = () => true
        showInactive() {}
        setKiosk() {}
        setSkipTaskbar() {}
        setIgnoreMouseEvents() {}
    }
    const operatorDisplay = () => h.displays.find((a) => a.id === h.operator)
    return { BrowserWindow, screen: { getAllDisplays: () => [...h.displays], getPrimaryDisplay: operatorDisplay, getDisplayMatching: operatorDisplay } }
})
vi.mock("../..", () => {
    const webContents = { on: (event: string, listener: () => void) => (h.mainPage[event] = listener) }
    const mainWindow = { getBounds: () => ({ x: 2000, y: 0, width: 1920, height: 1080 }), isDestroyed: () => false, on: () => {}, webContents } // display 1
    return { getMainWindow: () => mainWindow, mainWindow, isMac: true, loadWindowContent: () => {}, toApp: (_id: string, message: any) => h.sent.push(message) }
})
vi.mock("../../capture/CaptureHelper", () => ({ CaptureHelper: { MAX_CONFIGURABLE_FPS: 60, updateRenderRate: () => {} } }))
vi.mock("../../blackmagic/bmdTalk", () => ({ initializeSender: () => {} }))
vi.mock("../../utils/windowOptions", () => ({ outputOptions: {} }))
vi.mock("../OutputHelper", () => ({ OutputHelper: { getOutput: (id: string) => h.outputs[id], setOutput: () => {}, Bounds: { updateBounds: () => {} }, Lifecycle: { requestRepaint: () => {}, createOutput: h.createOutput, boundsChanged: h.boundsChanged, presenterCanDraw: () => h.canDraw }, Send: { sendToWindow: (id: string, message: any) => h.toOutputs.push([id, message]) } } }))
vi.mock("./OutputAlwaysOnTop", () => ({ setOutputAlwaysOnTop: () => {}, useOutputPanel: () => false }))
vi.mock("./OutputBounds", () => ({ OutputBounds: { disableWindowMoveListener: () => {}, updateBounds: () => {} } }))
vi.mock("./OutputPresenter", () => ({ OutputPresenter: { connect: () => {}, disconnect: () => {}, resetWorker: () => {} } }))
vi.mock("./RenderGroups", () => ({ RenderGroups: { rendererOf: () => "", setAlone: (id: string, alone: boolean) => h.alone.set(id, alone) } }))

import { OutputValues } from "./OutputValues"
import { OutputVisibility } from "./OutputVisibility"
import { ProjectionWindows } from "./ProjectionWindows"

const connect = (...ids: number[]) => (h.displays = ids.map((id) => ({ id, label: "ZH521", internal: id === 1, scaleFactor: 1, displayFrequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 }, workArea: { x: id * 2000, y: 0, width: 1920, height: 1080 } })))
const display = (id: number): DisplayInfo => ({ id: String(id), label: "ZH521", scaleFactor: 1, frequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 } })
const config = setScreen(setScreen(createProjection(), "p1", display(2)), "p2", display(3))

const setValue = (projection: ProjectionConfig) => OutputVisibility.updateProjection("pano", { invisible: true, projection })
const lastState = () => h.sent.filter((a) => a.channel === "OUTPUT_STATE").pop()?.data[0]

const projectors = () => ["pano#p1", "pano#p2"].map((id) => ProjectionWindows.getWindow(id)!)
const pagesReady = () => projectors().forEach((a) => ProjectionWindows.pageReady(a.webContents))
/** the system closes them, as when the app is asked to quit */
const closeWindows = () => projectors().forEach((a) => a.destroy())

beforeEach(() => {
    vi.useFakeTimers()
    ProjectionWindows.hide("pano")
    connect(1, 2, 3, 4)
    h.operator = 1
    h.stack = []
    h.outputs = { pano: { window: new BrowserWindow({}) }, primary: { window: new BrowserWindow({}) } }
    OutputVisibility["revisions"].clear() // it keeps the numbers for as long as the app runs
    ProjectionWindows.show("pano", config)
    h.sent.length = 0
})
afterEach(() => vi.useRealTimers())

describe("mudanças com os projetores ligados", () => {
    it("um ajuste simples vale na hora, e o estado leva a configuração em uso", () => {
        const wider = applyLayout(config, { overlap: 200 })
        setValue(wider)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config: wider })
    })

    it("um ajuste simples não leva um projetor para outra tela", () => {
        setValue(applyLayout(setScreen(config, "p2", display(4)), { overlap: 200 }))
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    it("com a pergunta, o projetor muda de tela", () => {
        const moved = setScreen(config, "p2", display(4))
        OutputVisibility.tryProjection({ id: "pano", config: moved })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "4" }, config: moved })
        OutputVisibility.revertProjection("pano")
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })
})

describe("ver sem mesclagem", () => {
    const received = () => h.toPages.filter(([_, a]) => a.channel === "PROJECTION_UNBLENDED").map(([window, a]) => [projectors().indexOf(window), a.data])
    beforeEach(() => {
        ProjectionWindows.pageReady(projectors()[0].webContents)
        h.toPages.length = 0
    })

    it("vai só às páginas que já escutam, e não muda a configuração em uso", () => {
        ProjectionWindows.showUnblended("pano", true)
        ProjectionWindows.showUnblended("other", true)
        ProjectionWindows.showUnblended("pano", false)
        expect(received()).toEqual([
            [0, true],
            [0, false]
        ])
        expect(ProjectionWindows.configInUse("pano")).toEqual(config)
        expect(h.sent).toEqual([])
    })

    it("uma página que carrega de novo começa normal", () => {
        ProjectionWindows.showUnblended("pano", true)
        h.toPages.length = 0
        pagesReady()
        expect(received()).toEqual([])
        expect(h.toPages.map(([_, a]) => a.channel)).toEqual(["PROJECTION", "PROJECTION"])
    })

    it("acaba quando a página da interface cai ou recarrega, quantas vezes for", () => {
        ProjectionWindows.followEnvironment()
        const crash = () => h.mainPage["render-process-gone"]({}, { reason: "crashed" })
        const navigate = (isMainFrame: boolean, isSameDocument: boolean) => h.mainPage["did-start-navigation"]({ isMainFrame, isSameDocument })

        for (const goAway of [crash, crash, () => navigate(true, false)]) {
            h.toPages.length = 0
            ProjectionWindows.showUnblended("pano", true)
            goAway()
            expect(received()).toEqual([
                [0, true],
                [0, false]
            ])
        }

        h.toPages.length = 0
        navigate(false, false)
        navigate(true, true)
        expect(received()).toEqual([])
    })
})

describe("padrão de teste", () => {
    beforeEach(() => {
        pagesReady()
        h.toPages.length = 0
        h.toOutputs.length = 0
        h.alone.clear()
    })

    const onAir = () => lastState()?.pattern
    /** what each projector page was last told */
    const onProjectors = () => projectors().map((window) => h.toPages.filter(([to, a]) => to === window && a.channel === "PROJECTION").pop()?.[1].data)
    /** what the page of the output was last told */
    const onOutput = () => h.toOutputs.filter(([id, a]) => id === "pano" && a.channel === "PROJECTION_PATTERN").pop()?.[1].data

    it("vai aos projetores, à página da saída e à interface, e troca na hora", () => {
        for (const pattern of ["grid", "white"] as const) {
            ProjectionWindows.setPattern("pano", pattern)
            expect(onProjectors()).toEqual([
                { projectorId: "p1", config, pattern },
                { projectorId: "p2", config, pattern }
            ])
            expect(onOutput()).toEqual({ pattern, config })
            expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config, pattern })
            expect(h.alone.get("pano")).toBe(true) // an equal output would show it too
        }
    })

    it("Parar: todos voltam ao conteúdo", () => {
        ProjectionWindows.setPattern("pano", "white")
        ProjectionWindows.setPattern("pano", null)
        expect(onProjectors().map((a) => a.pattern)).toEqual([undefined, undefined])
        expect(onOutput()).toEqual({ pattern: null, config })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
        expect(h.alone.get("pano")).toBe(false)
    })

    it("não começa sem projetores ligados, nem numa saída que não é panorâmica", () => {
        ProjectionWindows.setPattern("primary", "white")
        ProjectionWindows.hide("pano")
        h.toOutputs.length = 0
        ProjectionWindows.setPattern("pano", "white")
        expect(h.toOutputs).toEqual([])

        ProjectionWindows.show("pano", config)
        OutputVisibility.sendProjectionState("pano")
        expect(onAir()).toBeUndefined()
    })

    it("uma página que carrega de novo recebe o mesmo que as outras", () => {
        ProjectionWindows.setPattern("pano", "grid")
        h.toPages.length = 0
        ProjectionWindows.pageReady(projectors()[1].webContents)
        expect(onProjectors()).toEqual([undefined, { projectorId: "p2", config, pattern: "grid" }])

        // the page of the output asks for it
        h.toOutputs.length = 0
        ProjectionWindows.sendPattern("pano")
        expect(onOutput()).toEqual({ pattern: "grid", config })
    })

    it("sem padrão, a página da saída que pergunta recebe nenhum", () => {
        ProjectionWindows.sendPattern("pano")
        expect(onOutput()).toEqual({ pattern: null, config })
        ProjectionWindows.sendPattern("primary")
        expect(h.toOutputs).toHaveLength(1)
    })

    it("fica no ar com os ajustes, com outra pergunta, e quando a página da saída é feita de novo", () => {
        ProjectionWindows.setPattern("pano", "motion")
        h.toOutputs.length = 0
        const adjusted = { ...config, gamma: 1.8 }
        setValue(adjusted) // also how the main process reacts while the page is made again
        expect(lastState()).toMatchObject({ config: adjusted, pattern: "motion" })
        expect(onProjectors().map((a) => a.pattern)).toEqual(["motion", "motion"])
        // the page that draws the output gets nothing while something is dragged
        expect(h.toOutputs).toEqual([])

        const column = applyLayout(config, { arrangement: "column" })
        setValue(column)
        expect(onOutput()).toEqual({ pattern: "motion", config: column })

        OutputVisibility.tryProjection({ id: "pano", config: setScreen(column, "p2", display(4)) })
        OutputVisibility.revertProjection("pano")
        expect(onAir()).toBe("motion")
    })

    const ends: { [name: string]: () => void } = {
        "ao desligar os projetores": () => {
            ProjectionWindows.hide("pano")
            OutputVisibility.sendProjectionState("pano")
        },
        "quando a pergunta sem resposta os desliga": () => {
            ProjectionWindows.hide("pano")
            OutputVisibility.tryProjection({ id: "pano", config })
            ProjectionWindows.setPattern("pano", "white")
            expect(onAir()).toBe("white")
            vi.advanceTimersByTime(15_000)
        },
        "quando as telas somem": () => {
            connect(1)
            ProjectionWindows.syncDisplays()
        },
        "quando o sistema fecha as janelas": closeWindows,
        "quando nenhum projetor tem mais tela": () => void OutputVisibility.tryProjection({ id: "pano", config: setScreen(setScreen(config, "p1", null), "p2", null) }),
        "quando a saída deixa de ser panorâmica": () => OutputVisibility.updateProjection("pano", { invisible: true }),
        "quando a saída é removida": () => OutputVisibility.updateProjection("pano", null)
    }
    for (const [name, end] of Object.entries(ends)) {
        it(`acaba ${name}, e ligar de novo mostra o conteúdo`, () => {
            ProjectionWindows.setPattern("pano", "white")
            expect(onAir()).toBe("white")
            end()
            expect(lastState()).toEqual({ id: "pano", active: false })
            expect(onOutput()).toMatchObject({ pattern: null })
            expect(h.alone.get("pano")).toBe(false)

            connect(1, 2, 3, 4)
            ProjectionWindows.show("pano", config)
            pagesReady()
            expect(onProjectors().map((a) => a.pattern)).toEqual([undefined, undefined])
        })
    }

    it("com um projetor ainda ligado, continua", () => {
        ProjectionWindows.setPattern("pano", "white")
        projectors()[0].destroy()
        expect(lastState()).toMatchObject({ active: true, displays: { p2: "3" }, pattern: "white" })
    })

    it("acaba quando a página da interface cai ou recarrega", () => {
        ProjectionWindows.followEnvironment()
        const goAway = [() => h.mainPage["render-process-gone"]({}, { reason: "crashed" }), () => h.mainPage["did-start-navigation"]({ isMainFrame: true, isSameDocument: false })]
        for (const leave of goAway) {
            ProjectionWindows.setPattern("pano", "black")
            leave()
            expect(onProjectors().map((a) => a.pattern)).toEqual([undefined, undefined])
            expect(onOutput()).toMatchObject({ pattern: null })
            expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
        }
    })
})

describe("telas que somem", () => {
    it("avisa a interface quando uma janela fecha, e não a reabre sozinha", () => {
        connect(1, 2, 4)
        ProjectionWindows.syncDisplays()
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })

        connect(1, 2, 3, 4)
        ProjectionWindows.syncDisplays()
        const wider = applyLayout(config, { overlap: 200 })
        setValue(wider)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: wider })
        expect(ProjectionWindows.getWindow("pano#p2")).toBe(null)
    })

    it("sem nenhuma tela está desligada: ligar de novo abre as janelas", () => {
        connect(1)
        ProjectionWindows.syncDisplays()
        expect(lastState()).toEqual({ id: "pano", active: false })

        connect(1, 2, 3)
        expect(ProjectionWindows.show("pano", config)).toBe(true)
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "3" })
    })

    it("sem nenhuma tela, voltar atrás de uma nova tentativa desliga", () => {
        connect(1)
        ProjectionWindows.syncDisplays()
        connect(1, 2, 3)
        OutputVisibility.tryProjection({ id: "pano", config })
        OutputVisibility.revertProjection("pano")
        expect(h.sent.find((a) => a.channel === "PROJECTION_REVERTED")?.data).toEqual({ id: "pano", config: null })
        expect(lastState()).toEqual({ id: "pano", active: false })
    })

    it("avisa quando o sistema fecha as janelas, e ligar de novo as abre", () => {
        projectors()[0].destroy()
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p2: "3" }, config })
        ProjectionWindows.getWindow("pano#p2")!.destroy()
        expect(lastState()).toEqual({ id: "pano", active: false })

        expect(ProjectionWindows.show("pano", config)).toBe(true)
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "3" })
    })
})

describe("um projetor sem a tela dele, e os outros ligados", () => {
    const adjusted = { ...config, gamma: 1.8 }
    /** what the page of P1 was last told */
    const onP1 = () => h.toPages.filter(([to, a]) => to === ProjectionWindows.getWindow("pano#p1") && a.channel === "PROJECTION").pop()?.[1].data
    const reverted = () => h.sent.filter((a) => a.channel === "PROJECTION_REVERTED").map((a) => a.data)
    const displays = (...ids: number[]) => {
        connect(...ids)
        ProjectionWindows.syncDisplays()
    }

    beforeEach(() => {
        pagesReady()
        displays(1, 2, 4)
        h.toPages.length = 0
        h.sent.length = 0
    })

    it("os outros recebem cada ajuste, e nenhuma janela abre", () => {
        setValue(adjusted)
        expect(onP1()).toEqual({ projectorId: "p1", config: adjusted, pattern: undefined })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: adjusted })

        // also with its display back
        displays(1, 2, 3, 4)
        const again = { ...adjusted, blackLevel: 0.1 }
        setValue(again)
        expect(onP1().config).toEqual(again)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: again })
        expect(ProjectionWindows.getWindow("pano#p2")).toBe(null)
    })

    it("um projetor com janela continua sem trocar de tela por um ajuste, e os outros problemas continuam recusados", () => {
        for (const refused of [setScreen(adjusted, "p1", display(4)), setScreen(adjusted, "p1", null), setRegion(adjusted, "p2", { start: 3000, size: 1920 }), setScreen(adjusted, "p2", display(1))]) {
            setValue(refused)
            expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
        }
        expect(h.toPages).toEqual([])
    })

    it("a tela volta e a pergunta fica sem resposta: os ajustes feitos no meio tempo ficam", () => {
        setValue(adjusted)
        displays(1, 2, 3, 4)
        OutputVisibility.tryProjection({ id: "pano", config: adjusted })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config: adjusted })

        vi.advanceTimersByTime(15_000)
        expect(reverted()).toEqual([{ id: "pano", config: adjusted }])
        expect(lastState()).toMatchObject({ active: true, config: adjusted })
        expect(onP1().config).toEqual(adjusted)
    })

    it("com a pergunta, outro projetor pode trocar de tela", () => {
        const moved = setScreen(adjusted, "p1", display(4))
        OutputVisibility.tryProjection({ id: "pano", config: moved })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "4" }, config: moved })

        // P2 has its display back, but going back does not turn it on by itself
        displays(1, 2, 3, 4)
        vi.advanceTimersByTime(15_000)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
    })

    it("uma tentativa recusada também não o liga", () => {
        displays(1, 2, 3, 4)
        OutputVisibility.tryProjection({ id: "pano", config: setScreen(config, "p2", display(1)) })
        expect(h.sent.map((a) => a.channel)).toContain("ALERT")
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
    })
})

describe("pergunta depois de ligar ou de trocar as telas", () => {
    const moved = setScreen(config, "p2", display(4))
    const reverted = () => h.sent.filter((a) => a.channel === "PROJECTION_REVERTED").map((a) => a.data)

    it("sem resposta em 15 s, desliga os projetores que estavam desligados", () => {
        ProjectionWindows.hide("pano")
        OutputVisibility.tryProjection({ id: "pano", config })
        vi.advanceTimersByTime(14_999)
        expect(lastState()).toMatchObject({ active: true })
        expect(reverted()).toEqual([])

        vi.advanceTimersByTime(1)
        expect(reverted()).toEqual([{ id: "pano", config: null }])
        expect(lastState()).toEqual({ id: "pano", active: false })
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
    })

    it("sem resposta em 15 s, volta para as telas de antes", () => {
        OutputVisibility.tryProjection({ id: "pano", config: moved })
        vi.advanceTimersByTime(15_000)
        expect(reverted()).toEqual([{ id: "pano", config }])
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    it("depois de Manter, nada volta", () => {
        OutputVisibility.tryProjection({ id: "pano", config: moved })
        ProjectionWindows.confirm("pano")
        vi.advanceTimersByTime(60_000)
        expect(reverted()).toEqual([])
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "4" })
    })

    it("recusado: fecha a pergunta antes de mostrar o aviso", () => {
        ProjectionWindows.hide("pano")
        connect(1, 2)
        OutputVisibility.tryProjection({ id: "pano", config })
        expect(h.sent).toEqual([
            { channel: "PROJECTION_REVERTED", data: { id: "pano", config: null } },
            { channel: "OUTPUT_STATE", data: [{ id: "pano", active: false }] },
            { channel: "ALERT", data: "projection.error_displays" }
        ])
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
        vi.advanceTimersByTime(60_000)
        expect(h.sent).toHaveLength(3)
    })

    it("recusado com os projetores ligados: ficam como estavam", () => {
        connect(1, 2, 3)
        OutputVisibility.tryProjection({ id: "pano", config: moved })
        expect(h.sent.map((a) => a.channel)).toEqual(["PROJECTION_REVERTED", "OUTPUT_STATE", "ALERT"])
        expect(reverted()).toEqual([{ id: "pano", config }])
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    const losses = {
        "as telas somem": () => {
            connect(1)
            ProjectionWindows.syncDisplays()
        },
        "o sistema fecha as janelas": closeWindows
    }
    for (const [name, lose] of Object.entries(losses)) {
        it(`${name} durante a pergunta: nada liga nem desliga sozinho depois`, () => {
            OutputVisibility.tryProjection({ id: "pano", config: moved })
            lose()
            expect(lastState()).toEqual({ id: "pano", active: false })
            expect(ProjectionWindows.isUnconfirmed("pano")).toBe(false)

            // turned on again elsewhere, which asks nothing
            connect(1, 2, 3, 4)
            ProjectionWindows.show("pano", moved)
            vi.advanceTimersByTime(60_000)
            expect(reverted()).toEqual([])
            expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "4" })
        })
    }

    it("com um projetor ainda ligado, a pergunta continua", () => {
        OutputVisibility.tryProjection({ id: "pano", config: moved })
        projectors()[0].destroy()
        vi.advanceTimersByTime(15_000)
        expect(reverted()).toEqual([{ id: "pano", config }])
    })
})

describe("sem a página da saída, que o sistema também fecha", () => {
    const output = { name: "Pano", enabled: true, invisible: true, bounds: { x: 0, y: 0, ...config.canvas }, projection: config } as any
    const losses = {
        fechada: () => h.outputs.pano.window.destroy(),
        "que nunca existiu": () => void delete h.outputs.pano
    }

    beforeEach(() => {
        closeWindows()
        h.sent.length = 0
        h.createOutput.mockReset()
    })

    for (const [name, lose] of Object.entries(losses)) {
        it(`${name}: Ligar projetores a cria de novo antes de abrir as janelas`, async () => {
            lose()
            h.createOutput.mockImplementation(async (created: any) => {
                expect(ProjectionWindows.hasWindows("pano")).toBe(false)
                await Promise.resolve()
                h.outputs[created.id] = { window: new BrowserWindow({}) }
            })
            await OutputVisibility.tryProjection({ id: "pano", config, output })
            expect(h.createOutput.mock.calls).toEqual([[{ ...output, id: "pano" }]])
            expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })

            OutputVisibility.revertProjection("pano")
            expect(lastState()).toEqual({ id: "pano", active: false })
        })

        it(`${name}, e não foi possível criar: recusa, sem dizer que está ligado`, async () => {
            lose()
            await OutputVisibility.tryProjection({ id: "pano", config, output })
            expect(h.createOutput).toHaveBeenCalledTimes(1)
            expect(h.sent).toEqual([
                { channel: "PROJECTION_REVERTED", data: { id: "pano", config: null } },
                { channel: "OUTPUT_STATE", data: [{ id: "pano", active: false }] },
                { channel: "ALERT", data: "projection.error_displays" }
            ])
            expect(ProjectionWindows.hasWindows("pano")).toBe(false)
        })
    }

    it("criar a saída de novo não liga projetores simulados, que não têm tela escolhida", () => {
        vi.stubEnv("FS_PROJECTION_WINDOWED", "1")
        setValue(createProjection())
        vi.unstubAllEnvs()
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
        expect(lastState()).toEqual({ id: "pano", active: false })
    })

    it("com a página no lugar, não cria outra", async () => {
        await OutputVisibility.tryProjection({ id: "pano", config, output })
        expect(h.createOutput).not.toHaveBeenCalled()
        expect(lastState()).toMatchObject({ active: true })
    })
})

describe("com outra saída ligada", () => {
    const pano = { id: "pano", name: "Pano", enabled: true, invisible: true, bounds: { x: 0, y: 0, ...config.canvas }, projection: config } as any
    const primaryOn = (id: number) => ({ id: "primary", name: "Primary", enabled: true, bounds: display(id).bounds }) as any

    it("os projetores ficam na frente dela depois de ligar", async () => {
        pagesReady()
        await OutputVisibility.toggleOutputs({ outputs: [pano, primaryOn(2)], state: true })
        expect(h.stack).toEqual([h.outputs.primary.window, ...projectors()])

        // also when only the other one is turned on
        await OutputVisibility.toggleOutputs({ outputs: [primaryOn(3)], state: true })
        expect(h.stack).toEqual([h.outputs.primary.window, ...projectors()])
    })

    it("uma página que ainda carrega não aparece antes da hora", async () => {
        await OutputVisibility.toggleOutputs({ outputs: [primaryOn(2)], state: true })
        expect(h.stack).toEqual([h.outputs.primary.window])
        pagesReady()
        expect(h.stack).toEqual([h.outputs.primary.window, ...projectors()])
    })

    it("a saída recusada vai no aviso, para a interface abrir a tela dela", async () => {
        await OutputVisibility.toggleOutputs({ outputs: [pano, primaryOn(1)], state: true })
        expect(h.sent.find((a) => a.channel === "ALERT")?.data).toEqual({ message: "error.display", outputId: "primary" })
    })
})

describe("número do último ajuste recebido", () => {
    const set = (value: ProjectionConfig, revision: number) => OutputValues.updateValue({ id: "pano", key: "projection", value, revision })
    const wider = applyLayout(config, { overlap: 200 })
    beforeEach(() => void (h.outputs.pano.invisible = true))

    it("vai em todo estado, também quando o ajuste foi ignorado", () => {
        set(wider, 7)
        expect(lastState()).toMatchObject({ config: wider, revision: 7 })
        set(setScreen(config, "p2", display(4)), 8)
        expect(lastState()).toMatchObject({ config: wider, revision: 8 })

        projectors()[0].destroy()
        expect(lastState()).toMatchObject({ active: true, revision: 8 })
    })

    it("conta também o que chegou com os projetores desligados, ou sem a página da saída", async () => {
        ProjectionWindows.hide("pano")
        set(wider, 9)
        delete h.outputs.pano
        set(wider, 10)
        h.outputs.pano = { window: new BrowserWindow({}) }
        await OutputVisibility.tryProjection({ id: "pano", config })
        expect(lastState()).toMatchObject({ active: true, revision: 10 })
    })

    it("a pergunta também leva o seu", () => {
        OutputVisibility.tryProjection({ id: "pano", config: setScreen(config, "p2", display(4)), revision: 11 })
        expect(lastState()).toMatchObject({ displays: { p1: "2", p2: "4" }, revision: 11 })
    })
})

describe("saída comum sobre várias telas (macOS)", () => {
    // displays 2 and 3 are at 4000 and 6000; the operator is on 1
    const wide = { id: "wide", enabled: true, name: "Wide", bounds: { x: 4000, y: 0, width: 3920, height: 1080 } } as any
    const single = { ...wide, bounds: { x: 4000, y: 0, width: 1920, height: 1080 } }
    const window = (id: string) => ProjectionWindows.getWindow(`wide#${id}`)
    const toggle = async (output: any, state: boolean) => {
        const done = OutputVisibility.toggleOutputs({ outputs: [output], state, force: true })
        await vi.advanceTimersByTimeAsync(200)
        await done
    }
    const change = async (output: any) => {
        const done = OutputVisibility.boundsChanged(output)
        await vi.advanceTimersByTimeAsync(200)
        await done
    }

    beforeEach(() => {
        h.createOutput.mockReset()
        h.boundsChanged.mockReset()
        // as OutputLifecycle: closes the window, and makes it again as asked
        h.createOutput.mockImplementation(async (output: any, isShownNext: boolean) => {
            if (h.outputs[output.id]) OutputVisibility.updateProjection(output.id, output, isShownNext)
            h.outputs[output.id]?.window.destroy()
            h.outputs[output.id] = { window: new BrowserWindow(output.bounds), invisible: output.invisible, span: output.projection?.layout === "span" }
        })
        ProjectionWindows.hide("wide")
    })

    it("cada tela ganha uma janela com a sua parte, e desligar fecha todas", async () => {
        await toggle(wide, true)
        expect(h.createOutput.mock.calls.map(([a]) => [a.id, a.invisible])).toEqual([["wide", true]])
        expect([window("p1"), window("p2")].map((a) => a?.getBounds())).toMatchObject([
            { x: 4000, y: 0, width: 1920, height: 1080 },
            { x: 6000, y: 0, width: 1920, height: 1080 }
        ])
        expect(lastState()).toMatchObject({ id: "wide", active: true })

        await toggle(wide, false)
        expect([window("p1"), window("p2")]).toEqual([null, null])
        expect(lastState()).toMatchObject({ id: "wide", active: false })
    })

    it("em uma tela só é uma janela comum", async () => {
        await toggle(single, true)
        expect(h.createOutput.mock.calls[0][0].invisible).toBe(undefined)
        expect(window("p1")).toBe(null)
    })

    it("ligada, segue a posição nova: outra parte, mais telas ou uma só", async () => {
        await toggle(wide, true)
        await change({ ...wide, bounds: { x: 4100, y: 100, width: 3820, height: 900 } })
        expect(window("p1")?.getBounds()).toEqual({ x: 4100, y: 100, width: 1820, height: 900 })
        expect(h.createOutput).toHaveBeenCalledTimes(1)

        await change({ ...wide, bounds: { x: 6000, y: 0, width: 3920, height: 1080 } })
        expect([window("p1"), window("p2")].map((a) => a?.getBounds().x)).toEqual([6000, 8000])

        h.outputs.wide.window.isVisible = () => false
        await change(single)
        expect([window("p1"), window("p2")]).toEqual([null, null])
        expect(h.createOutput).toHaveBeenCalledTimes(2)
        expect(lastState()).toMatchObject({ id: "wide", active: true })
        expect(h.outputs.wide.window.isVisible()).toBe(true)
    })

    it("desligada, uma posição nova não liga nada", async () => {
        await toggle(single, true)
        await toggle(single, false)
        await change(wide)
        expect(h.outputs.wide.span).toBe(true)
        expect(window("p1")).toBe(null)
    })

    it("mudanças seguidas acabam na última", async () => {
        await toggle(single, true)
        const all = [wide, single, wide].map((a) => OutputVisibility.boundsChanged(a))
        await vi.advanceTimersByTimeAsync(1000)
        await Promise.all(all)
        expect(h.outputs.wide.span).toBe(true)
        expect(window("p2")?.getBounds().x).toBe(6000)
    })

    it("uma tela que sai e volta não apaga a outra, e ganha a sua janela de novo", async () => {
        await toggle(wide, true)
        connect(1, 2, 4)
        ProjectionWindows.syncDisplays()
        expect([window("p1")?.getBounds().x, window("p2")]).toEqual([4000, null])

        connect(1, 2, 3, 4)
        ProjectionWindows.syncDisplays()
        expect([window("p1")?.getBounds().x, window("p2")?.getBounds().x]).toEqual([4000, 6000])
    })

    it("passar para uma tela só não diz que desligou no caminho, ou a apresentação parada voltaria com o conteúdo", async () => {
        await toggle(wide, true)
        h.sent.length = 0
        await change(single)
        const states = h.sent.filter((a) => a.channel === "OUTPUT_STATE").flatMap((a) => a.data)
        expect(states.map((a) => a.active)).toEqual([true])
    })

    describe("apresentar de novo, com as saídas ligadas", () => {
        const resume = async (output: any) => {
            const done = OutputVisibility.toggleOutputs({ outputs: [output], state: true, resume: true })
            await vi.advanceTimersByTimeAsync(200)
            await done
        }

        it("o que está na tela fica como está, também sobre a janela do operador", async () => {
            const covering = { ...single, bounds: { x: 2000, y: 0, width: 1920, height: 1080 } }
            await toggle(covering, true)
            const { window } = h.outputs.wide
            const stack = [...h.stack]
            await resume(covering)
            expect(h.outputs.wide.window).toBe(window)
            expect(h.stack).toEqual(stack)
            expect(lastState()).toMatchObject({ id: "wide", active: true })
        })

        it("uma saída que tinha ficado escondida volta à tela", async () => {
            await toggle(single, true)
            h.outputs.wide.window.hide()
            await resume(single)
            expect(h.outputs.wide.window.isVisible()).toBe(true)
        })

        it("uma tela que chegou depois ganha a sua parte", async () => {
            connect(1, 2)
            await toggle(wide, true)
            expect(window("p1")).toBe(null)

            connect(1, 2, 3)
            await resume(wide)
            expect([window("p1"), window("p2")].map((a) => a?.getBounds().x)).toEqual([4000, 6000])
        })

        it("com uma tela a menos, a que ficou não é refeita", async () => {
            await toggle(wide, true)
            connect(1, 2)
            ProjectionWindows.syncDisplays()
            const left = window("p1")
            h.createOutput.mockClear()
            await resume(wide)
            expect(h.createOutput).not.toHaveBeenCalled()
            expect(window("p1")).toBe(left)
        })
    })

    it("sem a placa de vídeo, que desenha as janelas de cada tela, continua uma janela comum", async () => {
        h.canDraw = false
        await toggle(wide, true)
        expect(h.createOutput.mock.calls[0][0].invisible).toBe(undefined)
        h.canDraw = true
    })

    it("excluída enquanto a janela é refeita, não é ligada", async () => {
        await toggle(single, true)
        h.createOutput.mockImplementation(async (output: any) => {
            h.outputs[output.id]?.window.destroy()
            delete h.outputs[output.id]
        })
        h.createOutput.mockClear()
        const done = OutputVisibility.boundsChanged(wide)
        await vi.advanceTimersByTimeAsync(5000)
        await done
        expect(h.createOutput).toHaveBeenCalledTimes(1)
        expect(window("p1")).toBe(null)
    })
})
