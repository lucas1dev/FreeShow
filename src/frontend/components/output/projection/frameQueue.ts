// Frames waiting for a display refresh. Arrivals are uneven, so drawing on arrival would lose the ones that share a refresh.
export class FrameQueue<T> {
    private frames: T[] = []

    constructor(
        private max: number,
        private onDrop: (frame: T) => void
    ) {}

    push(frame: T) {
        this.frames.push(frame)
        if (this.frames.length > this.max) this.onDrop(this.frames.shift()!)
    }

    next(): T | null {
        return this.frames.shift() ?? null
    }
}
