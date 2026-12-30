// Undoes a change that nobody confirms in time. No Electron here, so it can be unit tested.

export class RevertTimer {
    private timer: NodeJS.Timeout | null = null
    private endsAt = 0

    constructor(
        private ms: number,
        private onRevert: () => void
    ) {}

    /** counts from now, also when it was already counting */
    start(): void {
        this.confirm()
        this.endsAt = Date.now() + this.ms
        this.timer = setTimeout(() => {
            this.timer = null
            this.onRevert()
        }, this.ms)
    }

    confirm(): void {
        if (this.timer) clearTimeout(this.timer)
        this.timer = null
    }

    /** ms left; 0 when it is not counting */
    remaining(): number {
        return this.timer ? Math.max(0, this.endsAt - Date.now()) : 0
    }
}
