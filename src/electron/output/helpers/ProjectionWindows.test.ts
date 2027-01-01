import { BrowserWindow } from "electron"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { applyLayout, createProjection, setRegion, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

// The rules of projectors that are on, with fake windows and displays. The real ones are in config/testing/outputs/projection*.test.ts

// stack: the open windows, the one in front last
const h = vi.hoisted(() => ({
    displays: [] as any[],
    operator: 1,
    sent: [] as { channel: string; data: any }[],
    outputs: {} as { [id: string]: any },
    stack: [] as any[],
    toPages: [] as [any, { channel: string; data: any }][],
    toOutputs: [] as [string, { channel: string; data: any }][],
    alone: new Map<string, boolean>(),
    mainPage: {} as { [event: string]: (...args: any[]) => void },
    createOutput: vi.fn(),
    boundsChanged: vi.fn(),
    canDraw: true,
    accelerationOff: false,
    appEvents: {} as { [event: string]: () => void },
    onMove: () => {}
}))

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
    return { BrowserWindow, app: { on: (event: string, listener: () => void) => (h.appEvents[event] = listener) }, screen: { getAllDisplays: () => [...h.displays], getPrimaryDisplay: operatorDisplay, getDisplayMatching: operatorDisplay } }
})
vi.mock("../..", () => {
    const webContents = { on: (event: string, listener: () => void) => (h.mainPage[event] = listener) }
    const mainWindow = { getBounds: () => ({ x: 2000, y: 0, width: 1920, height: 1080 }), isDestroyed: () => false, on: (_event: string, listener: () => void) => (h.onMove = listener), webContents } // display 1
    return { getMainWindow: () => mainWindow, mainWindow, isMac: true, loadWindowContent: () => {}, toApp: (_id: string, message: any) => h.sent.push(message) }
})
vi.mock("../../capture/CaptureHelper", () => ({ CaptureHelper: { MAX_CONFIGURABLE_FPS: 60, updateRenderRate: () => {} } }))
vi.mock("../../blackmagic/bmdTalk", () => ({ initializeSender: () => {} }))
vi.mock("../../utils/windowOptions", () => ({ outputOptions: {} }))
vi.mock("../OutputHelper", () => ({ OutputHelper: { getOutput: (id: string) => h.outputs[id], setOutput: () => {}, Bounds: { updateBounds: () => {} }, Lifecycle: { requestRepaint: () => {}, createOutput: h.createOutput, boundsChanged: h.boundsChanged, presenterCanDraw: () => h.canDraw, isHardwareAccelerationDisabled: () => h.accelerationOff }, Send: { sendToWindow: (id: string, message: any) => h.toOutputs.push([id, message]) } } }))
vi.mock("./OutputAlwaysOnTop", () => ({ setOutputAlwaysOnTop: () => {}, useOutputPanel: () => false }))
vi.mock("./OutputBounds", () => ({ OutputBounds: { disableWindowMoveListener: () => {}, updateBounds: () => {} } }))
vi.mock("./OutputPresenter", () => ({ OutputPresenter: { connect: () => {}, disconnect: () => {}, resetWorker: () => {} } }))
vi.mock("./RenderGroups", () => ({ RenderGroups: { rendererOf: () => "", setAlone: (id: string, alone: boolean) => h.alone.set(id, alone) } }))

import { chooseDisplay, pictureFor } from "../../../types/projectionDisplays"
import { OutputValues } from "./OutputValues"
import { OutputVisibility } from "./OutputVisibility"
import { ProjectionControl } from "./ProjectionControl"
import { ProjectionWindows } from "./ProjectionWindows"

const connect = (...ids: number[]) => (h.displays = ids.map((id) => ({ id, label: "ZH521", internal: id === 1, scaleFactor: 1, displayFrequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 }, workArea: { x: id * 2000, y: 0, width: 1920, height: 1080 } })))
const display = (id: number): DisplayInfo => ({ id: String(id), label: "ZH521", scaleFactor: 1, frequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 } })
const config = setScreen(setScreen(createProjection(), "p1", display(2)), "p2", display(3))
const pano = { name: "Pano", enabled: true, invisible: true, bounds: { x: 0, y: 0, ...config.canvas }, projection: config } as any

const setValue = (projection: ProjectionConfig) => ProjectionControl.update("pano", { invisible: true, projection })
/** the displays change, and the app looks at them */
const displays = (...ids: number[]) => {
    connect(...ids)
    ProjectionWindows.syncDisplays()
    ProjectionWindows.sendEnvironment()
}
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
    ProjectionControl["revisions"].clear() // it keeps the numbers for as long as the app runs
    ProjectionWindows["seen"] = []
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
        ProjectionControl.start({ id: "pano", config: moved })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "4" }, config: moved })
        ProjectionControl.revert("pano")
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
        ProjectionControl.sendState("pano")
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

        ProjectionControl.start({ id: "pano", config: setScreen(column, "p2", display(4)) })
        ProjectionControl.revert("pano")
        expect(onAir()).toBe("motion")
    })

    const ends: { [name: string]: () => void } = {
        "ao desligar os projetores": () => {
            ProjectionWindows.hide("pano")
            ProjectionControl.sendState("pano")
        },
        "quando a pergunta sem resposta os desliga": () => {
            ProjectionWindows.hide("pano")
            ProjectionControl.start({ id: "pano", config })
            ProjectionWindows.setPattern("pano", "white")
            expect(onAir()).toBe("white")
            vi.advanceTimersByTime(15_000)
        },
        "quando as telas somem": () => {
            connect(1)
            ProjectionWindows.syncDisplays()
        },
        "quando o sistema fecha as janelas": closeWindows,
        "quando nenhum projetor tem mais tela": () => void ProjectionControl.start({ id: "pano", config: setScreen(setScreen(config, "p1", null), "p2", null) }),
        "quando a saída deixa de ser panorâmica": () => ProjectionControl.update("pano", { invisible: true }),
        "quando a saída é removida": () => ProjectionControl.update("pano", null)
    }
    for (const [name, end] of Object.entries(ends)) {
        it(`acaba ${name}, e ligar de novo mostra o conteúdo`, () => {
            ProjectionWindows.setPattern("pano", "white")
            expect(onAir()).toBe("white")
            end()
            expect(lastState()).toMatchObject({ id: "pano", active: false })
            expect(!!lastState().waiting).toBe(name === "quando as telas somem")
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

/** what the interface was told about projectors that went away and came back */
const changes = () => h.sent.filter((a) => a.channel === "PROJECTORS_CHANGED").map(({ data: { on, ...change } }) => change)
const reverted = () => h.sent.filter((a) => a.channel === "PROJECTION_REVERTED").map((a) => a.data)
const isOn = (...ids: string[]) => expect(Object.keys(lastState().displays || {})).toEqual(ids)

describe("telas que somem e voltam", () => {
    const manual: ProjectionConfig = { ...config, reconnect: false }

    it("o que caiu volta sozinho, com a mesma calibração, sem perguntar e sem mexer no outro", () => {
        const [p1, p2] = projectors()
        displays(1, 2, 4)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
        expect(p2.isDestroyed()).toBe(true)
        expect(changes()).toEqual([{ id: "pano", lost: ["p2"], back: [] }])

        displays(1, 2, 3, 4)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
        expect(projectors()[0]).toBe(p1)
        expect(projectors()[1].getBounds()).toMatchObject(display(3).bounds)
        expect(ProjectionWindows.isUnconfirmed("pano")).toBe(false)
        expect(changes().slice(1)).toEqual([{ id: "pano", lost: [], back: ["p2"] }])
        expect(h.sent.filter((a) => a.channel === "PROJECTORS_CHANGED").map((a) => a.data.on)).toEqual([["p1"], ["p1", "p2"]])

        // nothing else to say while nothing changes
        displays(1, 2, 3, 4)
        expect(changes()).toHaveLength(2)
    })

    it("três quedas seguidas: volta todas as vezes", () => {
        for (let i = 0; i < 3; i++) {
            displays(1, 2, 4)
            isOn("p1")
            displays(1, 2, 3, 4)
            isOn("p1", "p2")
        }
    })

    it("volta com outro id: a configuração em uso passa a ter o novo", () => {
        displays(1, 2, 4)
        h.displays = [...h.displays, { ...h.displays[0], id: 9, internal: false, bounds: display(3).bounds }]
        ProjectionWindows.syncDisplays()
        expect(lastState().displays).toEqual({ p1: "2", p2: "9" })
        expect(lastState().config.projectors[1].screen).toEqual({ ...config.projectors[1].screen, id: "9" })
    })

    it("o que recebe cada ajuste enquanto o outro está fora vale para os dois na volta", () => {
        displays(1, 2, 4)
        const wider = applyLayout(config, { overlap: 200 })
        setValue(wider)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: wider })
        displays(1, 2, 3, 4)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config: wider })
    })

    it("sem reconectar sozinho, só volta quando alguém pede", () => {
        setValue(manual)
        displays(1, 2, 4)
        displays(1, 2, 3, 4)
        isOn("p1")
        expect(changes()).toEqual([{ id: "pano", lost: ["p2"], back: [] }])
        setValue({ ...manual, gamma: 1.8 })
        isOn("p1")

        ProjectionControl.start({ id: "pano", config: manual })
        isOn("p1", "p2")
    })

    it("todos caem: fica esperando, e liga de novo o que voltar", () => {
        displays(1)
        expect(lastState()).toEqual({ id: "pano", active: false, waiting: true })
        expect(changes()).toEqual([{ id: "pano", lost: ["p1", "p2"], back: [] }])

        displays(1, 3)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p2: "3" }, config })
        displays(1, 2, 3)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    it("todos caem sem reconectar sozinho: desligada, e não volta", () => {
        setValue(manual)
        displays(1)
        expect(lastState()).toEqual({ id: "pano", active: false })
        displays(1, 2, 3)
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
        expect(ProjectionWindows.show("pano", manual)).toBe(true)
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "3" })
    })

    it("desligar enquanto espera acaba com a espera", async () => {
        displays(1)
        await OutputVisibility.toggleOutputs({ outputs: [{ ...pano, id: "pano" }], state: false })
        expect(lastState()).toEqual({ id: "pano", active: false })
        displays(1, 2, 3)
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
    })

    it("enquanto espera, um ajuste fica guardado, e a saída refeita não acaba com a espera", () => {
        displays(1)
        const wider = applyLayout(config, { overlap: 200 })
        setValue(wider)
        expect(lastState()).toEqual({ id: "pano", active: false, waiting: true })
        displays(1, 2, 3)
        expect(lastState().config).toEqual(wider)
    })

    it("enquanto espera, escolher outra tela, ou não reconectar mais, acaba com a espera", () => {
        for (const ended of [setScreen(config, "p2", display(4)), manual]) {
            ProjectionWindows.show("pano", config)
            displays(1)
            expect(lastState()).toMatchObject({ waiting: true })
            setValue(ended)
            expect(lastState()).toEqual({ id: "pano", active: false })
            displays(1, 2, 3, 4)
            expect(ProjectionWindows.hasWindows("pano")).toBe(false)
        }
    })

    it("o FreeShow está na tela que voltou: abre quando ele sair de lá", () => {
        ProjectionWindows.followEnvironment()
        displays(1, 2, 4)
        h.operator = 3
        displays(1, 2, 3, 4)
        isOn("p1")
        h.operator = 1
        h.onMove()
        isOn("p1", "p2")
    })

    it("uma janela que o sistema fechou não volta sozinha com a próxima mudança de telas", () => {
        projectors()[0].destroy()
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p2: "3" }, config })
        displays(1, 2, 3)
        isOn("p2")
        ProjectionWindows.getWindow("pano#p2")!.destroy()
        expect(lastState()).toEqual({ id: "pano", active: false })

        expect(ProjectionWindows.show("pano", config)).toBe(true)
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "3" })
    })

    it("um projetor retirado e criado de novo não herda a espera do antigo", () => {
        displays(1, 2, 4)
        setValue(applyLayout(config, { count: 3 }))
        setValue({ ...config, projectors: [config.projectors[0]], seams: [] })
        setValue(config)
        displays(1, 2, 3, 4)
        isOn("p1")
    })
})

describe("ligar com telas faltando", () => {
    const alerts = () => h.sent.filter((a) => a.channel === "ALERT").map((a) => a.data)
    const turnOn = (options = {}) => OutputVisibility.toggleOutputs({ outputs: [{ ...pano, id: "pano" }], state: true, ...options })

    beforeEach(() => {
        ProjectionWindows.hide("pano")
        ProjectionWindows["seen"] = []
    })

    it("liga os que estão conectados, diz qual falta, e liga o outro quando chegar", async () => {
        connect(1, 2)
        await turnOn()
        // P2 may be the one that is on: that is only known with both
        const [p1, p2] = config.projectors
        const guess = { ...config, projectors: [{ ...p1, screen: { ...p1.screen, found: "guess" } }, p2] }
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: guess })
        expect(changes()).toEqual([{ id: "pano", lost: ["p2"], back: [] }])
        expect(alerts()).toEqual([])
        displays(1, 2, 3)
        isOn("p1", "p2")
    })

    it("nenhum conectado: espera, e diz isso a quem apertou o botão, mas não ao abrir o FreeShow", async () => {
        connect(1)
        await turnOn({ autoStartup: true })
        expect(lastState()).toEqual({ id: "pano", active: false, waiting: true })
        expect(alerts()).toEqual([])
        await turnOn()
        expect(alerts()).toEqual(["projection.waiting_displays"])
        // presenting the content again on the other outputs is not about this one
        await turnOn({ resume: true })
        expect(alerts()).toHaveLength(1)
        expect(lastState()).toEqual({ id: "pano", active: false, waiting: true })

        displays(1, 2, 3)
        isOn("p1", "p2")
    })

    it("nenhum conectado, sem reconectar sozinho: recusa", async () => {
        connect(1)
        await turnOn({ outputs: [{ ...pano, id: "pano", projection: { ...config, reconnect: false } }] })
        expect(lastState()).toEqual({ id: "pano", active: false })
        expect(alerts()).toEqual(["projection.error_displays"])
    })

    it("sem tela escolhida, ou com o FreeShow na tela de um projetor, não liga", async () => {
        for (const refused of [setScreen(config, "p2", null), setScreen(config, "p2", display(1))]) {
            await turnOn({ outputs: [{ ...pano, id: "pano", projection: refused }] })
            expect(lastState()).toEqual({ id: "pano", active: false })
        }
        expect(alerts()).toEqual(["projection.error_displays", "projection.error_displays"])
    })

    it("ligam um de cada vez, com os ids trocados desde a última vez: o primeiro não muda, e cada um tem a sua", async () => {
        const at = (id: number, place: number) => ({ ...h.displays[0], id, internal: false, bounds: display(place).bounds })
        const change = (...others: any[]) => {
            h.displays = [h.displays[0], ...others]
            ProjectionWindows.syncDisplays()
        }
        connect(1)
        await turnOn()
        change(at(3, 2))
        const [p1] = projectors()
        expect(lastState().displays).toEqual({ p1: "3" })
        change(at(3, 2), at(2, 3))
        expect(lastState().displays).toEqual({ p1: "3", p2: "2" })
        expect(projectors()[0]).toBe(p1)
    })

    it("sozinho, o da direita aparece no lugar do outro: quando o outro liga, as imagens se acertam", async () => {
        connect(1)
        await turnOn()
        const right = { ...h.displays[0], id: 3, internal: false, bounds: display(2).bounds }
        h.displays = [h.displays[0], right]
        ProjectionWindows.syncDisplays()
        displays(1, 2, 3)
        expect(lastState().displays).toEqual({ p1: "2", p2: "3" })
        expect(projectors().map((a) => a.getBounds())).toMatchObject([display(2).bounds, display(3).bounds])
    })

    it("o operador diz que o que está ligado é o outro: a parte certa vai para a parede, com a pergunta", async () => {
        connect(1, 2)
        await turnOn()
        const inUse: ProjectionConfig = lastState().config
        const connected = [display(1), display(2)]
        const corrected = chooseDisplay(inUse, "p2", display(2), connected)
        ProjectionControl.start({ id: "pano", config: corrected })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p2: "2" }, config: corrected })
        expect(reverted()).toEqual([])
        ProjectionWindows.confirm("pano")

        displays(1, 2, 3)
        expect(lastState().displays).toEqual({ p1: "3", p2: "2" })
    })

    it("idem, sem resposta: volta a ser como estava", async () => {
        connect(1, 2)
        await turnOn()
        const inUse: ProjectionConfig = lastState().config
        ProjectionControl.start({ id: "pano", config: chooseDisplay(inUse, "p2", display(2), [display(1), display(2)]) })
        vi.advanceTimersByTime(15_000)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: inUse })
    })

    it("as telas mudaram de id desde a última vez: cada projetor abre na sua", async () => {
        connect(1)
        h.displays = [...h.displays, ...[3, 2].map((id, i) => ({ ...h.displays[0], id, internal: false, bounds: display(i + 2).bounds }))]
        await turnOn()
        expect(lastState().displays).toEqual({ p1: "3", p2: "2" })
        expect(projectors().map((a) => a.getBounds())).toMatchObject([display(2).bounds, display(3).bounds])
    })
})

describe("um projetor sem a tela dele, e os outros ligados", () => {
    const adjusted = { ...config, gamma: 1.8 }
    /** what the page of P1 was last told */
    const onP1 = () => h.toPages.filter(([to, a]) => to === ProjectionWindows.getWindow("pano#p1") && a.channel === "PROJECTION").pop()?.[1].data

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
        expect(ProjectionWindows.getWindow("pano#p2")).toBe(null)
    })

    it("imagem inteira no que sobrou, e cada um com a sua parte quando o outro volta", () => {
        const fit: ProjectionConfig = { ...config, onLost: "fit" }
        setValue(fit)
        expect(onP1().config).toEqual(pictureFor(fit, ["p1"]))
        expect(onP1().config.seams).toEqual([])
        // the interface goes on with the settings as they are
        expect(lastState().config).toEqual(fit)

        displays(1, 2, 3, 4)
        expect(onP1().config).toEqual(fit)
        // also when the system closes a window
        ProjectionWindows.getWindow("pano#p2")!.destroy()
        expect(onP1().config.seams).toEqual([])
    })

    it("um projetor com janela continua sem trocar de tela por um ajuste, e os outros problemas continuam recusados", () => {
        for (const refused of [setScreen(adjusted, "p1", display(4)), setScreen(adjusted, "p1", null), setRegion(adjusted, "p2", { start: 3000, size: 1920 }), setScreen(adjusted, "p2", display(1))]) {
            setValue(refused)
            expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
        }
        expect(h.toPages).toEqual([])
    })

    it("com a pergunta, outro projetor pode trocar de tela; o que volta no meio dela fica, e o outro volta atrás", () => {
        const moved = setScreen(adjusted, "p1", display(4))
        ProjectionControl.start({ id: "pano", config: moved })
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "4" }, config: moved })

        displays(1, 2, 3, 4)
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "4", p2: "3" }, config: moved })
        vi.advanceTimersByTime(15_000)
        expect(reverted()).toEqual([{ id: "pano", config }])
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    it("a tela nova não é confirmada: o projetor volta a esperar pela antiga", () => {
        ProjectionControl.start({ id: "pano", config: setScreen(config, "p2", display(4)) })
        isOn("p1", "p2")
        ProjectionControl.revert("pano")
        isOn("p1")
        displays(1, 2, 3, 4)
        expect(lastState().displays).toEqual({ p1: "2", p2: "3" })
    })

    it("sem reconectar sozinho, voltar atrás fecha o que o pedido abriu", () => {
        const manual: ProjectionConfig = { ...adjusted, reconnect: false }
        setValue(manual)
        displays(1, 2, 3, 4)
        ProjectionControl.start({ id: "pano", config: manual })
        isOn("p1", "p2")
        vi.advanceTimersByTime(15_000)
        expect(reverted()).toEqual([{ id: "pano", config: manual }])
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config: manual })
    })

    it("uma tentativa recusada não muda nada", () => {
        ProjectionControl.start({ id: "pano", config: setScreen(config, "p2", display(1)) })
        expect(h.sent.map((a) => a.channel)).toContain("ALERT")
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
        displays(1, 2, 3, 4)
        isOn("p1", "p2")
    })

    it("a página da saída sendo feita de novo: o ajuste chega aos projetores", () => {
        h.outputs.pano.window.destroy()
        OutputValues.updateValue({ id: "pano", key: "projection", value: adjusted, revision: 3 })
        expect(lastState()).toMatchObject({ config: adjusted, revision: 3 })
        delete h.outputs.pano
        OutputValues.updateValue({ id: "pano", key: "projection", value: { ...adjusted, gamma: 2 }, revision: 4 })
        expect(lastState()).toMatchObject({ config: { gamma: 2 }, revision: 4 })
    })
})

describe("pergunta depois de ligar ou de trocar as telas", () => {
    const moved = setScreen(config, "p2", display(4))

    it("sem resposta em 15 s, desliga os projetores que estavam desligados", () => {
        ProjectionWindows.hide("pano")
        ProjectionControl.start({ id: "pano", config })
        vi.advanceTimersByTime(14_999)
        expect(lastState()).toMatchObject({ active: true })
        expect(reverted()).toEqual([])

        vi.advanceTimersByTime(1)
        expect(reverted()).toEqual([{ id: "pano", config: null }])
        expect(lastState()).toEqual({ id: "pano", active: false })
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
    })

    it("sem resposta em 15 s, volta para as telas de antes", () => {
        ProjectionControl.start({ id: "pano", config: moved })
        vi.advanceTimersByTime(15_000)
        expect(reverted()).toEqual([{ id: "pano", config }])
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    it("depois de Manter, nada volta", () => {
        ProjectionControl.start({ id: "pano", config: moved })
        ProjectionWindows.confirm("pano")
        vi.advanceTimersByTime(60_000)
        expect(reverted()).toEqual([])
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "4" })
    })

    it("recusado: fecha a pergunta antes de mostrar o aviso", () => {
        ProjectionWindows.hide("pano")
        ProjectionControl.start({ id: "pano", config: setScreen(config, "p2", display(1)) })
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
        ProjectionControl.start({ id: "pano", config: moved })
        expect(h.sent.map((a) => a.channel)).toEqual(["PROJECTION_REVERTED", "OUTPUT_STATE", "ALERT"])
        expect(reverted()).toEqual([{ id: "pano", config }])
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })
    })

    it("o sistema fecha as janelas durante a pergunta: nada liga nem desliga sozinho depois", () => {
        ProjectionControl.start({ id: "pano", config: moved })
        closeWindows()
        expect(lastState()).toEqual({ id: "pano", active: false })
        expect(ProjectionWindows.isUnconfirmed("pano")).toBe(false)

        // turned on again elsewhere, which asks nothing
        ProjectionWindows.show("pano", moved)
        vi.advanceTimersByTime(60_000)
        expect(reverted()).toEqual([])
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "4" })
    })

    it("as telas somem durante a pergunta: o que volta é o que estava confirmado", () => {
        ProjectionControl.start({ id: "pano", config: moved })
        displays(1)
        expect(reverted()).toEqual([{ id: "pano", config }])
        expect(lastState()).toEqual({ id: "pano", active: false, waiting: true })
        displays(1, 2, 3, 4)
        vi.advanceTimersByTime(60_000)
        expect(reverted()).toHaveLength(1)
        expect(ProjectionWindows.displaysInUse("pano")).toEqual({ p1: "2", p2: "3" })
    })

    it("as telas somem antes de confirmar que ligou: fica desligada", () => {
        ProjectionWindows.hide("pano")
        ProjectionControl.start({ id: "pano", config })
        displays(1)
        expect(reverted()).toEqual([{ id: "pano", config: null }])
        expect(lastState()).toEqual({ id: "pano", active: false })
        displays(1, 2, 3)
        expect(ProjectionWindows.hasWindows("pano")).toBe(false)
    })

    it("com um projetor ainda ligado, a pergunta continua", () => {
        ProjectionControl.start({ id: "pano", config: moved })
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
            await ProjectionControl.start({ id: "pano", config, output })
            expect(h.createOutput.mock.calls).toEqual([[{ ...output, id: "pano" }]])
            expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2", p2: "3" }, config })

            ProjectionControl.revert("pano")
            expect(lastState()).toEqual({ id: "pano", active: false })
        })

        it(`${name}, e não foi possível criar: recusa, sem dizer que está ligado`, async () => {
            lose()
            await ProjectionControl.start({ id: "pano", config, output })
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
    })

    it("com a página no lugar, não cria outra", async () => {
        await ProjectionControl.start({ id: "pano", config, output })
        expect(h.createOutput).not.toHaveBeenCalled()
        expect(lastState()).toMatchObject({ active: true })
    })
})

describe("sem a placa de vídeo, que entrega a imagem aos projetores", () => {
    const alerts = () => h.sent.filter((a) => a.channel === "ALERT").map((a) => a.data)
    beforeEach(() => {
        ProjectionWindows.hide("pano")
        h.canDraw = false
        h.sent.length = 0
    })
    afterEach(() => {
        h.canDraw = true
        h.accelerationOff = false
    })

    it("a interface sabe o motivo", () => {
        expect(ProjectionWindows.followEnvironment().cannotDraw).toBe("graphics")
        h.accelerationOff = true
        expect(ProjectionWindows.followEnvironment().cannotDraw).toBe("acceleration")
        h.canDraw = true
        expect(ProjectionWindows.followEnvironment().cannotDraw).toBeUndefined()
    })

    it("não liga, nem fica à espera, e diz por quê", () => {
        expect(ProjectionControl.toggle("pano", config, true)).toBe(false)
        expect([h.stack.length, ProjectionWindows.isActive("pano")]).toEqual([0, false])
        expect(alerts()).toEqual(["projection.cannot_draw_graphics"])

        h.accelerationOff = true
        connect(1)
        expect(ProjectionControl.toggle("pano", config, true)).toBe(false)
        expect(ProjectionWindows.isWaiting("pano")).toBe(false)
        expect(alerts()).toEqual(["projection.cannot_draw_graphics", "projection.cannot_draw_acceleration"])
    })

    it("ao abrir o FreeShow, não interrompe com um aviso", () => {
        expect(ProjectionControl.toggle("pano", config, true, true)).toBe(false)
        expect(alerts()).toEqual([])
    })

    it("pelas configurações, volta a como estava e diz por quê", async () => {
        await ProjectionControl.start({ id: "pano", config })
        expect(h.sent.find((a) => a.channel === "PROJECTION_REVERTED")?.data).toEqual({ id: "pano", config: null })
        expect(lastState()).toEqual({ id: "pano", active: false })
        expect(alerts()).toEqual(["projection.cannot_draw_graphics"])
    })

    it("se ela falha com os projetores ligados, a área de trabalho não aparece para o público, e o operador fica sabendo", () => {
        h.canDraw = true
        ProjectionWindows.followEnvironment()
        ProjectionWindows.show("pano", config)
        expect(projectors().every((a) => !!a)).toBe(true)
        const windows = [...h.stack]

        h.canDraw = false
        h.sent.length = 0
        ProjectionControl.graphicsChanged()
        expect(h.stack).toEqual(windows)
        expect(ProjectionWindows.isActive("pano")).toBe(true)
        expect(alerts()).toEqual(["projection.picture_lost"])
        expect(h.sent.find((a) => a.channel === "PROJECTION_DISPLAYS")?.data.cannotDraw).toBe("graphics")

        // also not when something is adjusted
        expect(ProjectionWindows.show("pano", { ...config, gamma: 1.8 })).toBe(true)
        expect(h.stack).toEqual(windows)

        ProjectionControl.toggle("pano", config, false)
        expect([h.stack.length, ProjectionWindows.isActive("pano")]).toEqual([0, false])
    })

    it("se ela só fica pronta depois de o app abrir, a interface deixa de dizer que não dá", () => {
        expect(ProjectionWindows.followEnvironment().cannotDraw).toBe("graphics")
        h.canDraw = true
        h.appEvents["gpu-info-update"]()
        expect(h.sent.map((a) => [a.channel, a.data.cannotDraw])).toEqual([["PROJECTION_DISPLAYS", undefined]])
    })

    it("se o sistema avisa que ela se foi, o operador fica sabendo uma vez só", () => {
        h.canDraw = true
        ProjectionWindows.followEnvironment()
        ProjectionWindows.show("pano", config)
        h.sent.length = 0
        h.appEvents["gpu-info-update"]() // ela também avisa quando só recomeça
        expect(h.sent).toEqual([])

        h.canDraw = false
        h.appEvents["gpu-info-update"]()
        h.appEvents["gpu-info-update"]()
        expect(alerts()).toEqual(["projection.picture_lost"])
        expect(h.sent.filter((a) => a.channel === "PROJECTION_DISPLAYS").length).toBe(1)
        expect(ProjectionWindows.isActive("pano")).toBe(true)
    })

    it("se ela falha com os projetores desligados, só a interface fica sabendo", () => {
        h.canDraw = true
        ProjectionWindows.followEnvironment()
        h.canDraw = false
        ProjectionControl.graphicsChanged()
        expect(h.sent.map((a) => a.channel)).toEqual(["PROJECTION_DISPLAYS"])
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
        await ProjectionControl.start({ id: "pano", config })
        expect(lastState()).toMatchObject({ active: true, revision: 10 })
    })

    it("a pergunta também leva o seu", () => {
        ProjectionControl.start({ id: "pano", config: setScreen(config, "p2", display(4)), revision: 11 })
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
            if (h.outputs[output.id]) ProjectionControl.update(output.id, output, isShownNext)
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
