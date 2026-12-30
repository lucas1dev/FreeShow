import { beforeEach, describe, expect, it, vi } from "vitest"
import { applyLayout, createProjection, setScreen, type DisplayInfo, type ProjectionConfig } from "../../../types/Projection"

// The rules of projectors that are on, with fake windows and displays. The real ones are in config/testing/outputs/projection.test.ts

const h = vi.hoisted(() => ({ displays: [] as any[], operator: 1, sent: [] as { channel: string; data: any }[], output: {} as any }))

vi.mock("electron", () => {
    class BrowserWindow {
        webContents = { on: () => {}, send: () => {} }
        private destroyed = false
        constructor(private bounds: any) {}
        getBounds = () => this.bounds
        setBounds = (bounds: any) => void (this.bounds = bounds)
        isDestroyed = () => this.destroyed
        destroy = () => void (this.destroyed = true)
        setSkipTaskbar() {}
        setIgnoreMouseEvents() {}
        once() {}
    }
    const operatorDisplay = () => h.displays.find((a) => a.id === h.operator)
    return { BrowserWindow, screen: { getAllDisplays: () => [...h.displays], getPrimaryDisplay: operatorDisplay, getDisplayMatching: operatorDisplay } }
})
vi.mock("../..", () => ({ getMainWindow: () => ({ getBounds: () => ({}) }), loadWindowContent: () => {}, toApp: (_id: string, message: any) => h.sent.push(message) }))
vi.mock("../../capture/CaptureHelper", () => ({ CaptureHelper: { MAX_CONFIGURABLE_FPS: 60, updateRenderRate: () => {} } }))
vi.mock("../../utils/windowOptions", () => ({ outputOptions: {} }))
vi.mock("../OutputHelper", () => ({ OutputHelper: { getOutput: () => h.output } }))
vi.mock("./OutputAlwaysOnTop", () => ({ useOutputPanel: () => false }))
vi.mock("./OutputBounds", () => ({ OutputBounds: {} }))
vi.mock("./OutputPresenter", () => ({ OutputPresenter: { disconnect: () => {}, resetWorker: () => {} } }))
vi.mock("./RenderGroups", () => ({ RenderGroups: { rendererOf: () => "" } }))

import { OutputVisibility } from "./OutputVisibility"
import { ProjectionWindows } from "./ProjectionWindows"

const connect = (...ids: number[]) => (h.displays = ids.map((id) => ({ id, label: "ZH521", internal: id === 1, scaleFactor: 1, displayFrequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 } })))
const display = (id: number): DisplayInfo => ({ id: String(id), label: "ZH521", scaleFactor: 1, frequency: 60, bounds: { x: id * 2000, y: 0, width: 1920, height: 1080 } })
const config = setScreen(setScreen(createProjection(), "p1", display(2)), "p2", display(3))

const setValue = (projection: ProjectionConfig) => OutputVisibility.updateProjection("pano", { invisible: true, projection })
const lastState = () => h.sent.filter((a) => a.channel === "OUTPUT_STATE").pop()?.data[0]

beforeEach(() => {
    ProjectionWindows.hide("pano")
    connect(1, 2, 3, 4)
    h.operator = 1
    ProjectionWindows.show("pano", config)
    h.sent.length = 0
})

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

describe("telas que somem", () => {
    it("avisa a interface quando uma janela fecha, e não a reabre sozinha", () => {
        connect(1, 2, 4)
        ProjectionWindows.syncDisplays()
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })

        connect(1, 2, 3, 4)
        ProjectionWindows.syncDisplays()
        setValue(applyLayout(config, { overlap: 200 }))
        expect(lastState()).toEqual({ id: "pano", active: true, displays: { p1: "2" }, config })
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
})
