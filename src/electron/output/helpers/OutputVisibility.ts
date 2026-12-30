import type { BrowserWindow, Rectangle } from "electron"
import { screen } from "electron"
import { isMac, mainWindow, toApp } from "../.."
import { MAIN, OUTPUT } from "../../../types/Channels"
import type { Output, OutputState } from "../../../types/Output"
import type { ProjectionConfig } from "../../../types/Projection"
import { wait } from "../../utils/helpers"
import { OutputHelper } from "../OutputHelper"
import { setOutputAlwaysOnTop } from "./OutputAlwaysOnTop"
import { OutputBounds } from "./OutputBounds"
import { isSpan, spanDisplays } from "./outputSpan"
import { ProjectionWindows } from "./ProjectionWindows"

export class OutputVisibility {
    // of the last settings the interface sent for each panoramic output
    private static revisions = new Map<string, number>()
    // outputs whose window is being made again, because they now cover more or fewer displays
    private static changing = new Map<string, Promise<void>>()

    static async toggleOutputs(data: { outputs: (Output & { id: string })[]; state: boolean; force?: boolean; autoStartup?: boolean; autoPosition?: boolean; resume?: boolean }) {
        const newStates: OutputState[] = []

        for (const { id } of data.outputs) if (this.changing.has(id)) await this.changing.get(id)

        const asked = data.outputs.map((a) => this.asShown(a))
        // presenting again turns on what is not on a screen, and leaves the rest alone
        const kept = data.resume ? asked.filter((a) => this.staysOn(a)) : []
        kept.forEach(({ id }) => newStates.push(this.stateOf(id, true)))
        const outputs = asked.filter((a) => !kept.includes(a))

        // list order decides stacking; offscreen outputs are created first (awaited) so displayed ones can join their render
        const rendersOffscreen = (o: Output) => !!(o.ndi || o.omt || o.webrtc || o.rtmp || o.blackmagic || o.invisible)
        const missing = outputs.filter((o) => !this.hasWindow(o.id))
        for (const output of [...missing.filter(rendersOffscreen), ...missing.filter((o) => !rendersOffscreen(o))]) {
            await OutputHelper.Lifecycle.createOutput(output, data.state)
        }
        for (const output of outputs) if (!this.isFit(output)) await this.inTurn(output.id, () => this.fitWindow(output, data.state))

        outputs.forEach((output) => {
            const autoPosition = output.boundsLocked ? false : data.autoPosition
            const newState = OutputVisibility.toggleOutput(output, data.state, data.autoStartup, autoPosition, data.force)
            newStates.push(this.stateOf(output.id, newState))
        })
        if (data.state) ProjectionWindows.raise()

        toApp(OUTPUT, { channel: "OUTPUT_STATE", data: newStates })
    }

    /**
     * macOS draws a window on one display only. There, an ordinary output over several displays is drawn once, in a hidden window,
     * and each display gets a window with its part, like the projectors of a panoramic output
     */
    static asShown<T extends Output>(output: T): T {
        // those windows draw frames of the graphics card
        if (!isMac || output.invisible || !output.bounds || !OutputHelper.Lifecycle.presenterCanDraw()) return output
        const projection = spanDisplays(output.bounds, ProjectionWindows.environment())
        return projection ? { ...output, invisible: true, projection } : output
    }

    /** a new position or size, which can also be on more or fewer displays than before */
    static async boundsChanged(data: { id: string; bounds: Rectangle } & Partial<Output>) {
        // without its settings, only a panoramic output sends them (keepCanvasSize)
        const isWhole = "enabled" in data
        const output = isWhole ? this.asShown(data as Output & { id: string }) : data
        const spans = isSpan(output) || !!OutputHelper.getOutput(data.id)?.span
        if (!isWhole || (!spans && !this.changing.has(data.id))) return OutputHelper.Lifecycle.boundsChanged(data)

        await this.inTurn(data.id, async () => {
            const current = OutputHelper.getOutput(data.id)
            if (!current) return
            const wasOn = current.span ? ProjectionWindows.hasWindows(data.id) : this.hasWindow(data.id) && current.window.isVisible()

            await this.fitWindow(output as Output & { id: string }, wasOn)
            const isReady = this.isFit(output as Output & { id: string }) // not when it was deleted in the meantime
            if (isReady) OutputHelper.Lifecycle.boundsChanged(output)
            if (!wasOn) return

            const active = isReady && this.toggleOutput(output as Output & { id: string }, true, false, false, true)
            toApp(OUTPUT, { channel: "OUTPUT_STATE", data: [this.stateOf(data.id, active)] })
        })
    }

    private static inTurn(id: string, change: () => Promise<void>): Promise<void> {
        const before = this.changing.get(id)
        const done = (before ? before.then(change) : change()).catch(console.error).then(() => {
            if (this.changing.get(id) === done) this.changing.delete(id)
        })
        this.changing.set(id, done)
        return done
    }

    private static isFit(output: Output & { id: string }): boolean {
        return this.hasWindow(output.id) && !!OutputHelper.getOutput(output.id).span === isSpan(output)
    }

    // one that lost a display goes on with the others, and one that now covers more of them is made again
    private static staysOn(output: Output & { id: string }): boolean {
        if (!this.hasWindow(output.id)) return false

        const { span, window } = OutputHelper.getOutput(output.id)
        if (span || (output.projection?.enabled && !isSpan(output))) return ProjectionWindows.hasWindows(output.id)
        return this.isFit(output) && window.isVisible()
    }

    // whether a window is hidden or shown on a display is fixed when it is made
    private static async fitWindow(output: Output & { id: string }, isShownNext: boolean) {
        if (this.isFit(output)) return
        await OutputHelper.Lifecycle.createOutput(output, isShownNext)
        for (const end = Date.now() + 3000; !this.isFit(output) && Date.now() < end;) await wait(20)
    }

    /** the system can close it while the output stays registered, as when quitting is cancelled */
    private static hasWindow(id: string): boolean {
        const window = OutputHelper.getOutput(id)?.window
        return !!window && !window.isDestroyed()
    }

    static toggleOutput(output: Output & { id: string }, state: boolean, autoStartup?: boolean, autoPosition?: boolean, force?: boolean) {
        if (!output?.id) return false

        if (!this.hasWindow(output.id)) {
            OutputHelper.Lifecycle.createOutput(output, state)
            if (!this.hasWindow(output.id)) return false
        }
        const window: BrowserWindow = OutputHelper.getOutput(output.id).window

        if (output.invisible) {
            OutputHelper.setOutput(output.id, { ...OutputHelper.getOutput(output.id), invisible: true })
            if (window.isVisible()) this.hideWindow(window)
            // capture-only: render at the configured resolution (DPI-corrected)
            OutputBounds.updateBounds({ id: output.id, bounds: output.bounds })
            // a panoramic output is seen through its projectors, not through its own window
            if (output.projection?.enabled) return this.toggleProjection(output.id, output.projection, state, autoStartup)
            return "invisible"
        }

        const displays = screen.getAllDisplays()
        const isSingleScreenAutoStartup = autoStartup && displays.length <= 1
        if (isSingleScreenAutoStartup) return false

        const bounds: Rectangle = this.resolveOutputBounds(output, autoPosition)

        const checkIfCovering = !force && !output.boundsLocked
        const windowCoveringMain = checkIfCovering ? this.amountCovered(bounds, this.getMainWindowBounds()) > 0.5 : false
        const invalidWindowPosition = windowCoveringMain && (autoPosition || autoStartup || this.isAlwaysOnTop(window))

        if (state === true && !invalidWindowPosition) {
            this.showWindow(window, output.alwaysOnTop !== false)

            OutputHelper.Bounds.updateBounds({ id: output.id, bounds })
            return true
        } else {
            this.hideWindow(window, output)
            // returning to capture-only: render at the configured resolution (DPI-corrected)
            OutputBounds.updateBounds({ id: output.id, bounds: output.bounds })

            if (state === true && !autoStartup) toApp(MAIN, { channel: "ALERT", data: { message: "error.display", outputId: output.id } })
            return false
        }
    }

    private static toggleProjection(id: string, config: ProjectionConfig, state: boolean, autoStartup?: boolean): boolean {
        if (!state) {
            ProjectionWindows.hide(id)
            return false
        }

        if (ProjectionWindows.show(id, config)) return true

        // one that lost all its projectors while on is off from here, as the button says
        ProjectionWindows.hide(id)
        if (!autoStartup) toApp(MAIN, { channel: "ALERT", data: "projection.error_displays" })
        return false
    }

    /** a projection that is on takes its new settings, or turns off without them; the on/off button follows, unless it is `isShownNext` another way */
    static updateProjection(id: string, output: { invisible?: boolean; projection?: ProjectionConfig } | null, isShownNext = false) {
        if (!ProjectionWindows.isActive(id)) return

        if (output?.invisible && output.projection?.enabled) ProjectionWindows.update(id, output.projection)
        else ProjectionWindows.hide(id)
        if (!isShownNext) this.sendProjectionState(id)
    }

    /** from the settings: the projectors go back to how they were unless the operator confirms the picture */
    static async tryProjection({ id, config, output, revision }: { id: string; config: ProjectionConfig; output?: Output; revision?: number }) {
        this.noteRevision(id, revision)

        // without the page of the output, the projectors would be on and black
        if (!this.hasWindow(id) && output) await OutputHelper.Lifecycle.createOutput({ ...output, id })

        if (this.hasWindow(id) && ProjectionWindows.tryOut(id, config, () => this.revertProjection(id))) {
            this.sendProjectionState(id)
            return
        }

        this.revertProjection(id)
        toApp(MAIN, { channel: "ALERT", data: "projection.error_displays" })
    }

    static revertProjection(id: string) {
        const config = ProjectionWindows.revert(id)
        toApp(OUTPUT, { channel: "PROJECTION_REVERTED", data: { id, config } })
        this.sendProjectionState(id)
    }

    static sendProjectionState(id: string) {
        toApp(OUTPUT, { channel: "OUTPUT_STATE", data: [this.stateOf(id, ProjectionWindows.hasWindows(id))] })
    }

    /** every state from here on says so: one that is still on its way to the interface is about older settings */
    static noteRevision(id: string, revision: number | undefined) {
        if (revision !== undefined) this.revisions.set(id, revision)
    }

    private static stateOf(id: string, active: OutputState["active"]): OutputState {
        const config = ProjectionWindows.configInUse(id)
        const inUse = config ? { displays: ProjectionWindows.displaysInUse(id), config } : {}
        const revision = this.revisions.get(id)
        const pattern = ProjectionWindows.patternOnAir(id)
        return { id, active, ...inUse, ...(revision === undefined ? {} : { revision }), ...(pattern && { pattern }) }
    }

    static resolveOutputBounds(output: Partial<Output> & { bounds: Rectangle; boundsLocked?: boolean; screen?: string | null }, autoPosition = false): Rectangle {
        const displays = screen.getAllDisplays()
        const primaryBounds = displays.length ? displays[0].bounds : { x: 0, y: 0, width: 1920, height: 1080 }
        const hasValidBounds = !!(output.bounds?.width && output.bounds?.height)
        const outputBounds = hasValidBounds ? output.bounds : primaryBounds

        // never auto position locked bounds
        if (output.boundsLocked) return outputBounds

        // 1. Primary: Preserve valid coordinates if already within an active physical display
        if (displays.length > 0 && hasValidBounds && output.bounds) {
            const isCenterOnDisplay = displays.some((d) => {
                const centerX = output.bounds.x + output.bounds.width / 2
                const centerY = output.bounds.y + output.bounds.height / 2
                return centerX >= d.bounds.x && centerX < d.bounds.x + d.bounds.width && centerY >= d.bounds.y && centerY < d.bounds.y + d.bounds.height
            })

            if (isCenterOnDisplay) return output.bounds
        }

        // 2. Secondary fallback: Look up by target display ID if coordinates are off-screen (e.g. topology changed)
        if (displays.length > 0 && output.screen) {
            const isCoveringMain = this.amountCovered(outputBounds, this.getMainWindowBounds()) > 0.5
            const targetDisplay = isCoveringMain ? null : displays.find((d) => d.id.toString() === output.screen)
            if (targetDisplay) return { ...targetDisplay.bounds }
        }

        // fallback to second display auto positioning if not locked and autoPosition requested or bounds are undefined
        // (not on macOS due to window detection quirks)
        if ((autoPosition || !hasValidBounds) && displays.length > 1 && !isMac) {
            return this.getSecondDisplay(outputBounds)
        }

        return outputBounds
    }

    static getSecondDisplay(bounds: Rectangle) {
        const displays = screen.getAllDisplays()
        if (displays.length !== 2) return bounds

        const mainWindowBounds = this.getMainWindowBounds()
        const amountCoveredByWindow = this.amountCovered(displays[1].bounds, mainWindowBounds)

        let secondDisplay = displays[1]
        if (amountCoveredByWindow > 0.5) secondDisplay = displays[0]

        return { ...secondDisplay.bounds }
    }

    static amountCovered(displayBounds: Rectangle, windowBounds: Rectangle | null) {
        if (!windowBounds) return 0

        const overlapX = Math.max(0, Math.min(displayBounds.x + displayBounds.width, windowBounds.x + windowBounds.width) - Math.max(displayBounds.x, windowBounds.x))
        const overlapY = Math.max(0, Math.min(displayBounds.y + displayBounds.height, windowBounds.y + windowBounds.height) - Math.max(displayBounds.y, windowBounds.y))
        const overlapArea = overlapX * overlapY

        const totalArea = displayBounds.width * displayBounds.height
        const overlapAmount = overlapArea / totalArea

        return overlapAmount
    }

    private static getMainWindowBounds(): Rectangle | null {
        try {
            if (!mainWindow || mainWindow.isDestroyed()) return null
            return mainWindow.getBounds()
        } catch {
            return null
        }
    }

    private static isAlwaysOnTop(window: BrowserWindow): boolean {
        try {
            return !window.isDestroyed() && window.isAlwaysOnTop() === true
        } catch {
            return false
        }
    }

    // MacOS Menu Bar
    // https://stackoverflow.com/questions/39091964/remove-menubar-from-electron-app
    // https://stackoverflow.com/questions/69629262/how-can-i-hide-the-menubar-from-an-electron-app
    // https://github.com/electron/electron/issues/1415
    // https://github.com/electron/electron/issues/1054

    static showWindow(window: BrowserWindow, alwaysOnTop = true) {
        if (!window || window.isDestroyed()) return

        window.showInactive()
        if (alwaysOnTop) setOutputAlwaysOnTop(window, true)
        window.moveTop()
    }

    static hideWindow(window: BrowserWindow, data: Output | null = null) {
        if (!window || window.isDestroyed()) return

        OutputBounds.disableWindowMoveListener()

        window.setKiosk(false)
        window.hide()

        // seems to be fixed:
        if (!data) return

        // // this is only needed if the output is being captured!! (has to reset for capture to work when window is hidden)
        // const captureEnabled = Object.values(OutputHelper.getOutput(data.id!)?.captureOptions?.options || {}).find((a) => a === true)
        // if (!captureEnabled) return

        // console.info("RESTARTING OUTPUT:", data.id)
        // toApp(OUTPUT, { channel: "RESTART", data: { id: data.id } })
    }

    /*
    static hideAllPreviews() {
        OutputHelper.getKeys().forEach((outputId) => {
            let output = OutputHelper.getOutput(outputId)
            if (output.previewWindow) output.previewWindow.hide()
        })
    }

    static showAllPreviews() {
        OutputHelper.getKeys().forEach((outputId) => {
            let output = OutputHelper.getOutput(outputId)
            if (output.previewWindow) output.previewWindow.showInactive()
        })
    }
    */
}
