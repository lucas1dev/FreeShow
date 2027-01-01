import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Output } from "../../../types/Output"
import { applyLayout, createProjection, setRegion, type ProjectionConfig, type Size } from "../../../types/Projection"

// The size of the frames an output delivers, with a fake window and capture worker. The real ones are in config/testing/outputs/projection*.test.ts

const h = vi.hoisted(() => {
    const outputs: { [id: string]: any } = {}
    // Bounds and Lifecycle are the real ones, added below
    const helper: any = { getKeys: () => Object.keys(outputs), getOutput: (id: string) => outputs[id], setOutput: (id: string, output: any) => (outputs[id] = output), deleteOutput: (id: string) => delete outputs[id], Send: { sendToWindow: () => {} } }
    return { outputs, helper, frames: [] as any[], isOn: true }
})

vi.mock("electron", () => {
    class BrowserWindow {
        private listeners: { [event: string]: ((...args: any[]) => void)[] } = {}
        private limits = { min: { width: 0, height: 0 }, max: { width: Infinity, height: Infinity } }
        private bounds: any
        webContents = { on: (event: string, listener: any) => this.on(event, listener), once: () => {}, send: () => {}, setFrameRate: () => {}, ipc: { on: () => {} } }
        constructor({ x, y, width, height }: any) {
            this.bounds = { x, y, width, height }
        }
        on(event: string, listener: any) {
            ;(this.listeners[event] ||= []).push(listener)
        }
        once(event: string, listener: any) {
            if (event === "closed") this.on(event, listener)
        }
        removeAllListeners() {}
        close = () =>
            void setTimeout(() => {
                if (this.destroyed) return
                this.destroy()
                this.emit("closed")
            }, 50)
        emit = (event: string, ...args: any[]) => this.listeners[event]?.forEach((listener) => listener(...args))
        getBounds = () => this.bounds
        // as on macOS, where the limits also hold for the app itself
        setBounds = ({ x, y, width, height }: any) => {
            const { min, max } = this.limits
            this.bounds = { x, y, width: Math.min(max.width, Math.max(min.width, width)), height: Math.min(max.height, Math.max(min.height, height)) }
        }
        setMinimumSize = (width: number, height: number) => (this.limits.min = { width, height })
        setMaximumSize = (width: number, height: number) => (this.limits.max = { width, height })
        private destroyed = false
        isDestroyed = () => this.destroyed
        destroy = () => void (this.destroyed = true)
        minimized = false
        minimize = () => void (this.minimized = true)
        isVisible = () => false
        setSkipTaskbar() {}
        setResizable() {}
        setMovable() {}
    }
    return { BrowserWindow, screen: { getAllDisplays: () => [], getDisplayMatching: () => ({ scaleFactor: 1 }) } }
})
vi.mock("../..", () => ({ OUTPUT_CONSOLE: false, getMainWindow: () => null, hardwareAccelerationDisabled: false, isMac: true, loadWindowContent: () => {}, toApp: () => {} }))
vi.mock("../../blackmagic/BlackmagicBridge", () => ({ BlackmagicBridge: { isReady: () => false, stop: () => {} } }))
vi.mock("../../blackmagic/bmdTalk", () => ({ initializeSender: () => {} }))
vi.mock("../../capture/CaptureHelper", () => ({
    CaptureHelper: {
        MAX_CONFIGURABLE_FPS: 60,
        updateRenderRate: () => {},
        Lifecycle: { startCapture: () => {}, stopCapture: () => {} },
        Transmitter: { getReadbackFormat: () => 0, groupOffMainInfo: () => ({ eligible: true, needsScaled: false }), stageStreamRequest: () => null, serverStreamRequest: () => null, thumbRequest: () => null, transmitFrame: () => {} }
    }
}))
vi.mock("../../capture/PreviewStream", () => ({ PreviewStream: { hasSubscribers: () => false } }))
vi.mock("../../capture/SenderCapture", () => ({ SenderCapture: { releaseTextureCallbacks: {}, captureDoneCallbacks: {}, captureFrame: (id: string, _source: any, options: any) => void h.frames.push({ id, ...options }) } }))
vi.mock("../../capture/StreamReceiverHost", () => ({ StreamReceiverHost: {} }))
vi.mock("../../ndi/NdiSender", () => ({ NdiSender: { NDI: {}, startMainDiag: () => {}, createSenderNDI: async () => {}, stopSenderNDI: () => {}, initNameNDI: () => "" } }))
vi.mock("../../ndi/talk", () => ({ setDataNDI: () => {} }))
vi.mock("../../omt/OmtSender", () => ({ OmtSender: { OMT: {}, stopSenderOMT: () => {} } }))
vi.mock("../../omt/talk", () => ({ setDataOMT: () => {} }))
vi.mock("../../streaming/RtmpBridge", () => ({ RtmpBridge: { runningConfig: () => null } }))
vi.mock("../../streaming/WebRtcHost", () => ({ WebRtcHost: { isRunning: () => false } }))
vi.mock("../../utils/gpu", () => ({ gpuCompositingAvailable: () => true, gpuStateSettled: Promise.resolve() }))
vi.mock("../../utils/ruleCheck", () => ({ ruleViolation: () => {} }))
vi.mock("../../utils/windowOptions", () => ({ outputOptions: {} }))
vi.mock("../OutputHelper", () => ({ OutputHelper: h.helper }))
vi.mock("./MediaLayers", () => ({ MediaLayers: { removeOutput: () => {} } }))
vi.mock("./OutputAlwaysOnTop", () => ({ setOutputAlwaysOnTop: () => {}, useOutputPanel: () => false }))
vi.mock("./OutputPresenter", () => ({ OutputPresenter: { isPresenting: () => h.isOn, stop: () => {} } }))
vi.mock("./OutputVisibility", () => ({ OutputVisibility: { asShown: (output: any) => output, resolveOutputBounds: (output: any) => output.bounds } }))
vi.mock("./ProjectionControl", () => ({ ProjectionControl: { update: () => {} } }))
vi.mock("./ProjectionWindows", () => ({ ProjectionWindows: { isActive: () => h.isOn, targets: (id: string) => [`${id}#p1`, `${id}#p2`], refreshRate: () => 60 } }))

import { OutputBounds } from "./OutputBounds"
import { OutputLifecycle } from "./OutputLifecycle"
import { RenderGroups } from "./RenderGroups"

Object.assign(h.helper, { Bounds: OutputBounds, Lifecycle: OutputLifecycle })

const config = createProjection()
const boundsOf = ({ width, height }: Size) => ({ x: 0, y: 0, width, height })
const pano = { id: "pano", name: "Pano", enabled: true, active: true, color: "", screen: null, invisible: true, bounds: boundsOf(config.canvas), projection: config } as Output & { id: string }

async function create(output: Output) {
    await OutputLifecycle.createOutput(output)
    await vi.advanceTimersByTimeAsync(100)
}

/** what the output's page paints, and the frame made from it for whoever shows the output */
async function sizes(id = "pano") {
    const { width, height } = h.outputs[id].window.getBounds()
    h.frames.length = 0
    h.outputs[id].window.emit("paint", { texture: { textureInfo: { codedSize: { width, height }, handle: {} }, release: () => {} } }, null, null)
    await vi.advanceTimersByTimeAsync(100)
    return { page: { width, height }, frame: h.frames[0].presentMembers[id] }
}

/** as the interface does when the canvas changes */
async function resize({ canvas }: ProjectionConfig, id = "pano") {
    OutputLifecycle.boundsChanged({ id, bounds: boundsOf(canvas) })
    await vi.advanceTimersByTimeAsync(100)
}

beforeEach(() => {
    vi.useFakeTimers()
    // the native module is not available here
    ;(OutputLifecycle as any).osrCaptureAddon = { targetsSupported: true }
    h.isOn = true
})
afterEach(() => {
    Object.keys(h.outputs).forEach((id) => {
        RenderGroups.remove(id)
        h.outputs[id].window.emit("closed")
        delete h.outputs[id]
    })
    vi.useRealTimers()
})

describe("tamanho dos quadros de uma saída panorâmica", () => {
    const changes = {
        sobreposição: applyLayout(config, { overlap: 200 }),
        arranjo: applyLayout(config, { arrangement: "column" }),
        "número de projetores": applyLayout(config, { count: 3 }),
        "tamanhos manuais": setRegion(setRegion(config, "p1", { start: 0, size: 2000 }), "p2", { start: 1700, size: 1700 })
    }

    for (const [name, changed] of Object.entries(changes)) {
        for (const isOn of [true, false]) {
            it(`segue a tela virtual: ${name}, com os projetores ${isOn ? "ligados" : "desligados"}`, async () => {
                await create(pano)
                h.isOn = isOn
                await resize(changed)
                h.isOn = true
                expect(await sizes()).toEqual({ page: changed.canvas, frame: changed.canvas })
                await resize(config)
                expect(await sizes()).toEqual({ page: config.canvas, frame: config.canvas })
            })
        }
    }

    it("também com NDI, que envia o mesmo tamanho", async () => {
        await create({ ...pano, ndi: true })
        await resize(changes.sobreposição)
        expect(await sizes()).toEqual({ page: changes.sobreposição.canvas, frame: changes.sobreposição.canvas })
        expect(h.frames[0].memberSizes.pano).toEqual(changes.sobreposição.canvas)
    })

    it("duas mudanças seguidas: vale a última", async () => {
        await create(pano)
        OutputLifecycle.boundsChanged({ id: "pano", bounds: boundsOf(changes.arranjo.canvas) })
        await vi.advanceTimersByTimeAsync(50)
        await resize(changes.sobreposição)
        expect(await sizes()).toEqual({ page: changes.sobreposição.canvas, frame: changes.sobreposição.canvas })
    })

    it("as outras saídas ficam como eram", async () => {
        const { projection, ...plain } = { ...pano, id: "plain" }
        await create(plain)
        await resize(changes.sobreposição, "plain")
        expect(await sizes("plain")).toEqual({ page: projection!.canvas, frame: projection!.canvas })
    })
})

it("uma página que o sistema fechou já está no lugar quando createOutput termina", async () => {
    await create(pano)
    const { window } = h.outputs.pano
    window.destroy()
    await OutputLifecycle.createOutput(pano)
    expect(h.outputs.pano.window).not.toBe(window)
    expect(h.outputs.pano.window.isDestroyed()).toBe(false)
})

// on macOS the end of the animation hides the window, also when it was shown in the meantime
it("uma janela que aparece logo depois de criada não nasce minimizada, também quando substitui outra", async () => {
    const plain = { ...pano, id: "shown", invisible: false, projection: undefined } as Output & { id: string }
    await create(plain)
    expect(h.outputs.shown.window.minimized).toBe(true)

    h.outputs.shown.window.destroy()
    await OutputLifecycle.createOutput(plain, true)
    expect(h.outputs.shown.window.isDestroyed()).toBe(false)
    expect(h.outputs.shown.window.minimized).toBe(false)
})

it("uma saída excluída enquanto a janela é refeita não volta, e duas mudanças seguidas deixam uma janela só", async () => {
    await create(pano)
    OutputLifecycle.createOutput(pano)
    await vi.advanceTimersByTimeAsync(10)
    OutputLifecycle.removeOutput("pano")
    await vi.advanceTimersByTimeAsync(500)
    expect(h.outputs.pano).toBe(undefined)

    await create(pano)
    const { window } = h.outputs.pano
    OutputLifecycle.createOutput({ ...pano, name: "First" })
    OutputLifecycle.createOutput({ ...pano, name: "Last", transparent: true })
    await vi.advanceTimersByTimeAsync(500)
    expect(h.outputs.pano.window).not.toBe(window)
    expect(h.outputs.pano.transparent).toBe(true)
})
