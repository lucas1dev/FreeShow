import { BrowserWindow, screen, type BrowserWindowConstructorOptions, type WebContents } from "electron"
import { getMainWindow, loadWindowContent } from "../.."
import { OUTPUT } from "../../../types/Channels"
import { blockingIssues, projectorTargetId, validateProjection, type DisplayInfo, type ProjectionConfig, type ProjectionIssue, type ProjectorConfig, type Rect } from "../../../types/Projection"
import { CaptureHelper } from "../../capture/CaptureHelper"
import { outputOptions } from "../../utils/windowOptions"
import { OutputHelper } from "../OutputHelper"
import { useOutputPanel } from "./OutputAlwaysOnTop"
import { OutputPresenter } from "./OutputPresenter"
import { OutputVisibility } from "./OutputVisibility"
import { lowestRefresh, outputIdOf, presentTargetsFor, windowedBounds } from "./projectionTargets"
import { RenderGroups } from "./RenderGroups"

// displayId: null for a projector simulated by a window
type Place = { displayId: string | null; bounds: Rect; frequency: number }
type ProjectorWindow = { targetId: string; projectorId: string; window: BrowserWindow; place: Place; ready: boolean }

// The windows of panoramic outputs, one per projector. The output itself stays hidden and renders the whole canvas once.
// They are not outputs: OutputHelper does not know them.
export class ProjectionWindows {
    private static configs = new Map<string, ProjectionConfig>()
    private static windows = new Map<string, ProjectorWindow>()
    // a page that crashes again right after a reload waits this long for the next one
    private static readonly RELOAD_INTERVAL_MS = 5000

    static environment(): { displays: DisplayInfo[]; operatorDisplayId: string; windowed: boolean } {
        const displays = screen.getAllDisplays().map((a) => ({ id: a.id.toString(), label: a.label, bounds: a.bounds, scaleFactor: a.scaleFactor, frequency: a.displayFrequency }))
        const mainWindow = getMainWindow()
        const operatorDisplay = mainWindow ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay()

        return { displays, operatorDisplayId: operatorDisplay.id.toString(), windowed: process.env.FS_PROJECTION_WINDOWED === "1" }
    }

    static issues(config: ProjectionConfig): ProjectionIssue[] {
        const { displays, operatorDisplayId, windowed } = this.environment()
        const issues = validateProjection(config, displays, operatorDisplayId)
        return windowed ? issues.filter((a) => a.code !== "no_display") : issues
    }

    /** false: something keeps the projectors from turning on, and nothing was opened */
    static show(outputId: string, config: ProjectionConfig): boolean {
        if (this.isActive(outputId)) {
            this.update(outputId, config)
            return true
        }
        // checked here because the displays may have changed since the projection was set up
        if (blockingIssues(this.issues(config)).length) return false

        this.configs.set(outputId, config)
        config.projectors.forEach((projector, i) => {
            const place = this.placeOf(config, projector, i)
            if (place) this.open(outputId, projector.id, place)
        })
        this.updateRenderRate(outputId)

        return true
    }

    /** opens, closes or moves only the windows whose display changed; the others just get the new config */
    static update(outputId: string, config: ProjectionConfig) {
        if (!this.isActive(outputId)) return
        this.configs.set(outputId, config)

        const issues = this.issues(config)
        config.projectors.forEach((projector, i) => {
            const current = this.windows.get(projectorTargetId(outputId, projector.id))
            const place = this.placeOf(config, projector, i)
            const has = (code: ProjectionIssue["code"]) => issues.some((a) => a.code === code && a.projectorId === projector.id)
            // the main window moving onto a projector in use is no reason to turn that projector off
            const coversOperator = has("operator_display") && current?.place.displayId !== place?.displayId

            if (!place || has("duplicate_display") || coversOperator) {
                if (current) this.close(current)
            } else if (current) this.move(current, place)
            else this.open(outputId, projector.id, place)
        })

        for (const projector of this.windowsOf(outputId)) {
            if (!config.projectors.some((a) => a.id === projector.projectorId)) this.close(projector)
            else if (projector.ready) this.sendConfig(projector)
        }
        this.updateRenderRate(outputId)
    }

    /** a window without its display closes, before the system drops it over the operator's controls */
    static syncDisplays() {
        for (const [outputId, config] of this.configs) {
            config.projectors.forEach((projector, i) => {
                const current = this.windows.get(projectorTargetId(outputId, projector.id))
                if (!current) return

                const place = this.placeOf(config, projector, i)
                if (place) this.move(current, place)
                else this.close(current)
            })
            this.updateRenderRate(outputId)
        }
    }

    static hide(outputId: string) {
        if (!this.configs.delete(outputId)) return

        this.windowsOf(outputId).forEach((a) => this.close(a))
        OutputPresenter.resetWorker()
        this.updateRenderRate(outputId)
    }

    /** the output is going away */
    static remove(outputId: string) {
        this.hide(outputId)
    }

    /** on, even while no window is ready yet */
    static isActive(outputId: string): boolean {
        return this.configs.has(outputId)
    }

    static getWindow(targetId: string): BrowserWindow | null {
        const window = this.windows.get(targetId)?.window
        return window && !window.isDestroyed() ? window : null
    }

    /** only windows whose page is listening: a frame nobody acknowledges would hold a slot */
    static targets(outputId: string): string[] {
        const ready = this.windowsOf(outputId).filter((a) => a.ready)
        if (!ready.length) return []
        return presentTargetsFor(
            outputId,
            ready.map((a) => a.projectorId)
        )
    }

    /** the rate of the slowest projector: more frames than that would only be dropped */
    static refreshRate(outputId: string): number {
        const frequencies = this.windowsOf(outputId).map((a) => a.place.frequency)
        return lowestRefresh(frequencies, CaptureHelper.MAX_CONFIGURABLE_FPS)
    }

    /** a projector page started listening, for the first time or after a reload */
    static pageReady(sender: WebContents) {
        const projector = [...this.windows.values()].find((a) => !a.window.isDestroyed() && a.window.webContents === sender)
        if (!projector) return

        projector.ready = true
        this.sendConfig(projector)
        OutputVisibility.showWindow(projector.window)
        this.applyBounds(projector)

        OutputPresenter.connect(projector.targetId)
        // a still page sends no frame until it paints
        OutputHelper.Lifecycle.requestRepaint(outputIdOf(projector.targetId))
    }

    /// WINDOWS ///

    private static open(outputId: string, projectorId: string, place: Place) {
        const options: BrowserWindowConstructorOptions = { ...outputOptions, ...place.bounds, transparent: false, focusable: false, movable: false }
        if (useOutputPanel(true, false)) options.type = "panel"
        const window = new BrowserWindow(options)
        window.setSkipTaskbar(true)
        window.setIgnoreMouseEvents(true)

        const projector: ProjectorWindow = { targetId: projectorTargetId(outputId, projectorId), projectorId, window, place, ready: false }
        this.windows.set(projector.targetId, projector)
        this.setListeners(projector)

        // shown once its page is listening (pageReady)
        loadWindowContent(window, "projector")
    }

    private static setListeners(projector: ProjectorWindow) {
        const { targetId, window } = projector

        // closed by the system; close() has already forgotten the ones closed here
        window.once("closed", () => {
            if (this.windows.get(targetId) !== projector) return
            this.forget(projector)
            this.updateRenderRate(outputIdOf(targetId))
        })

        window.webContents.on("did-start-navigation", (details) => {
            if (details.isMainFrame && !details.isSameDocument) projector.ready = false
        })

        let nextReload = 0
        window.webContents.on("render-process-gone", (_e, details) => {
            projector.ready = false
            if (!this.isOpen(projector)) return
            console.error(`[Projection ${targetId}] Renderer gone (${details.reason}), reloading...`)

            const delay = Math.max(0, nextReload - Date.now())
            nextReload = Date.now() + delay + this.RELOAD_INTERVAL_MS
            setTimeout(() => {
                if (this.isOpen(projector)) window.webContents.reload()
            }, delay)
        })
    }

    private static close(projector: ProjectorWindow) {
        this.forget(projector)
        if (!projector.window.isDestroyed()) projector.window.destroy()
    }

    private static forget(projector: ProjectorWindow) {
        this.windows.delete(projector.targetId)
        OutputPresenter.disconnect(projector.targetId)
    }

    private static move(projector: ProjectorWindow, place: Place) {
        projector.place = place
        // the system may have moved the window too, so compare with where it really is
        const current = projector.window.getBounds()
        const inPlace = current.x === place.bounds.x && current.y === place.bounds.y && current.width === place.bounds.width && current.height === place.bounds.height
        if (!inPlace) this.applyBounds(projector)
    }

    // again shortly after: the first time can miss when the display's scale differs (as in OutputBounds.updateBounds)
    private static applyBounds(projector: ProjectorWindow) {
        const apply = () => {
            if (this.isOpen(projector)) projector.window.setBounds(projector.place.bounds)
        }
        apply()
        setTimeout(apply, 80)
    }

    /// HELPERS ///

    // null: its display is not connected
    private static placeOf(config: ProjectionConfig, projector: ProjectorConfig, index: number): Place | null {
        const { displays, windowed } = this.environment()

        if (!projector.screen) {
            if (!windowed) return null
            const { workArea, scaleFactor, displayFrequency } = screen.getPrimaryDisplay()
            return { displayId: null, bounds: windowedBounds(index, config.projectors.length, projector.output, workArea, scaleFactor), frequency: displayFrequency }
        }

        const id = projector.screen.id
        const display = displays.find((a) => a.id === id)
        return display ? { displayId: id, bounds: display.bounds, frequency: display.frequency } : null
    }

    private static windowsOf(outputId: string): ProjectorWindow[] {
        return [...this.windows.values()].filter((a) => outputIdOf(a.targetId) === outputId)
    }

    // false for a window that was closed, or replaced by a newer one with the same id
    private static isOpen(projector: ProjectorWindow): boolean {
        return this.windows.get(projector.targetId) === projector && !projector.window.isDestroyed()
    }

    private static sendConfig(projector: ProjectorWindow) {
        const config = this.configs.get(outputIdOf(projector.targetId))
        if (config) projector.window.webContents.send(OUTPUT, { channel: "PROJECTION", data: { projectorId: projector.projectorId, config } })
    }

    private static updateRenderRate(outputId: string) {
        CaptureHelper.updateRenderRate(RenderGroups.rendererOf(outputId))
    }
}
