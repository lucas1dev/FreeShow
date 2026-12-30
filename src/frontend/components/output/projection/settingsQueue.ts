// Which settings a picture is drawn with. A new canvas size gets here before the first frame of that size,
// and its settings on an older frame would move the picture for an instant.

import type { ProjectionConfig, Size } from "../../../../types/Projection"
import type { ProjectionPatternId } from "../../../../types/projectionPatterns"

export type ProjectorSettings = { projectorId: string; config: ProjectionConfig; pattern?: ProjectionPatternId }

const MAX_WAIT_MS = 1000
// when new sizes keep coming and no frame follows
const MAX_TOTAL_WAIT_MS = 2000

export class SettingsQueue {
    // one for each canvas size, the newest last
    private received: ProjectorSettings[] = []
    private picked: ProjectorSettings | null = null

    // the newest size waits for its first frame until then
    private waitUntil = 0
    // since then, no frame of a newer size came
    private stuckSince = 0

    add(settings: ProjectorSettings, now: number) {
        const { canvas } = settings.config
        // another adjustment on the size that is already waited for does not extend its limit
        if (this.newest && !isSameSize(this.newest.config.canvas, canvas)) {
            if (this.received.length === 1) this.stuckSince = now
            this.waitUntil = Math.min(now + MAX_WAIT_MS, this.stuckSince + MAX_TOTAL_WAIT_MS)
        }

        this.received = this.received.filter((a) => !isSameSize(a.config.canvas, canvas))
        this.received.push(settings)
    }

    /** `frame`: size of the frame to draw */
    pick(frame: Size, now: number): ProjectorSettings | null {
        if (!this.newest) return null
        // by now its frames came, or they never will
        if (now >= this.waitUntil) this.received = [this.newest]

        const inUse = this.picked?.config.canvas
        const own = this.find(frame)
        if (own && inUse && !isSameSize(inUse, frame)) this.stuckSince = now

        // frames can have a size that no canvas has: then stay with the canvas in use
        this.picked = own || (inUse && this.find(inUse)) || this.newest
        return this.picked
    }

    private get newest(): ProjectorSettings | undefined {
        return this.received[this.received.length - 1]
    }

    private find(canvas: Size): ProjectorSettings | undefined {
        return this.received.find((a) => isSameSize(a.config.canvas, canvas))
    }
}

export function isSameSize(a: Size, b: Size): boolean {
    return a.width === b.width && a.height === b.height
}
