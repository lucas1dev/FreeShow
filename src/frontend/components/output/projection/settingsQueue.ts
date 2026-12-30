// Which settings a picture is drawn with. A new canvas size gets here before the first frame of that size,
// and its settings on an older frame would move the picture for an instant.

import type { ProjectionConfig, Size } from "../../../../types/Projection"

export type ProjectorSettings = { projectorId: string; config: ProjectionConfig }

const MAX_WAIT_MS = 1000

export class SettingsQueue {
    // one for each canvas size, the newest last
    private received: { settings: ProjectorSettings; waitUntil: number }[] = []
    private picked: ProjectorSettings | null = null

    add(settings: ProjectorSettings, now: number) {
        this.received = this.received.filter((a) => !isSameSize(a.settings.config.canvas, settings.config.canvas))
        this.received.push({ settings, waitUntil: now + MAX_WAIT_MS })
    }

    /** `frame`: size of the frame to draw; null: none yet, so nothing can move */
    pick(frame: Size | null, now: number): ProjectorSettings | null {
        const newest = this.received[this.received.length - 1]
        if (!newest) return null
        // by now its frames came, or they never will
        if (!frame || now >= newest.waitUntil) this.received = [newest]

        // frames can have a size that no canvas has: then stay with the canvas in use
        this.picked = this.find(frame) || this.find(this.picked?.config.canvas) || newest.settings
        return this.picked
    }

    private find(canvas: Size | null | undefined): ProjectorSettings | undefined {
        return this.received.find((a) => canvas && isSameSize(a.settings.config.canvas, canvas))?.settings
    }
}

function isSameSize(a: Size, b: Size): boolean {
    return a.width === b.width && a.height === b.height
}
