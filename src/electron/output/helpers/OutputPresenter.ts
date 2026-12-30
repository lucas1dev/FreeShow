import type { BrowserWindow } from "electron"
import { SenderCapture } from "../../capture/SenderCapture"
import { OUTPUT } from "../../../types/Channels"
import { NdiSender } from "../../ndi/NdiSender"
import { OutputHelper } from "../OutputHelper"
import { ProjectionWindows } from "./ProjectionWindows"
import { outputIdOf } from "./projectionTargets"

// Draws frames rendered elsewhere into an output's window, delivered by the capture worker over shared memory.
// A panoramic output has several windows, one per projector (ProjectionWindows), each with its own target id.
export class OutputPresenter {
    private static wsInfo: { port: number; token: string } | null = null
    private static presenting = new Set<string>()
    private static wanted = new Set<string>()
    private static hooked = false

    static isPresenting(id: string) {
        return this.presenting.has(id) || ProjectionWindows.isActive(id)
    }

    private static hook() {
        if (this.hooked) return
        this.hooked = true
        SenderCapture.presentMessageHandler = (msg) => {
            if (msg.type === "presentWs") {
                this.wsInfo = { port: msg.port, token: msg.token }
                // the address changes when the worker restarts, and projector windows connect only when told to
                for (const id of new Set([...this.wanted, ...ProjectionWindows.allTargets()])) this.wire(id)
            } else if (msg.type === "presentNeedTarget") {
                this.wire(msg.targetId)
            } else if (msg.type === "presentConnected") {
                OutputHelper.Lifecycle.requestRepaint(outputIdOf(msg.targetId))
            }
        }
    }

    // the window stops rendering content and draws the capture instead
    static start(id: string, window: BrowserWindow) {
        this.hook()
        if (this.presenting.has(id)) return
        this.presenting.add(id)
        if (!window.isDestroyed()) window.webContents.send(OUTPUT, { channel: "PRESENT", data: { id, active: true } })
        this.wire(id)
    }

    static stop(id: string) {
        if (!this.presenting.delete(id)) return
        this.wanted.delete(id)
        const window = OutputHelper.getOutput(id)?.window
        if (window && !window.isDestroyed()) window.webContents.send(OUTPUT, { channel: "PRESENT", data: { id, active: false } })
        this.resetWorker()
    }

    /** a projector window is ready to draw */
    static connect(targetId: string) {
        this.hook()
        this.wire(targetId)
    }

    /** a projector window closed; the worker drops its socket by itself */
    static disconnect(targetId: string) {
        this.wanted.delete(targetId)
    }

    /** forgets every window; the ones still presenting connect again on their next frame */
    static resetWorker() {
        NdiSender.postToWorker({ type: "presentReset" })
    }

    // the worker asks once per target, so remember outputs wired before the socket or window exists
    private static wire(id: string) {
        const outputId = outputIdOf(id)
        // a projector window that closed or is still loading connects when its page is ready
        const isProjector = outputId !== id
        if (isProjector && !ProjectionWindows.targets(outputId).includes(id)) return

        if (!this.isPresenting(outputId) || !this.wsInfo) {
            this.wanted.add(id)
            return
        }
        const window = ProjectionWindows.getWindow(id) || OutputHelper.getOutput(id)?.window
        if (!window || window.isDestroyed()) {
            this.wanted.add(id)
            return
        }
        this.wanted.delete(id)
        window.webContents.send("STREAM_WS", { targetId: id, port: this.wsInfo.port, token: this.wsInfo.token })
    }
}
