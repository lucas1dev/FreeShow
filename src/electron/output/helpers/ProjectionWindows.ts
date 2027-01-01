import { app, BrowserWindow, screen, type BrowserWindowConstructorOptions, type WebContents } from "electron"
import os from "os"
import { getMainWindow, loadWindowContent, toApp } from "../.."
import { OUTPUT } from "../../../types/Channels"
import { PROJECTION_CONFIRM_MS, blockingIssues, canChangeWhileOn, changesDisplay, projectionIssues, projectorTargetId, type DisplayInfo, type DisplaysInUse, type ProjectionConfig, type ProjectionEnvironment, type ProjectorConfig, type Rect } from "../../../types/Projection"
import { pictureFor, rebindDisplays, reconnects, withSeen } from "../../../types/projectionDisplays"
import type { ProjectionPatternId } from "../../../types/projectionPatterns"
import { CaptureHelper } from "../../capture/CaptureHelper"
import { outputOptions } from "../../utils/windowOptions"
import { OutputHelper } from "../OutputHelper"
import { useOutputPanel } from "./OutputAlwaysOnTop"
import { OutputPresenter } from "./OutputPresenter"
import { OutputVisibility } from "./OutputVisibility"
import { ProjectionControl } from "./ProjectionControl"
import { RevertTimer } from "./projectionRevert"
import { spanAgain } from "./outputSpan"
import { displayLimitOf, lowestRefresh, outputIdOf, presentTargetsFor, windowedBounds } from "./projectionTargets"
import { RenderGroups } from "./RenderGroups"

// displayId: null for a projector simulated by a window
type Place = { displayId: string | null; bounds: Rect; frequency: number }
type ProjectorWindow = { targetId: string; projectorId: string; window: BrowserWindow; place: Place; ready: boolean }

// The windows of panoramic outputs, one per projector. The output itself stays hidden and renders the whole canvas once.
// They are not outputs: OutputHelper does not know them.
export class ProjectionWindows {
    // of the outputs that are on, or waiting for a display
    private static configs = new Map<string, ProjectionConfig>()
    private static windows = new Map<string, ProjectorWindow>()
    // the targets of projectors that would have a window, if their display was there
    private static lost = new Set<string>()
    // settings nobody confirmed yet, with the ones to go back to, and the projectors that can have a window then; before: null when all were off
    private static unconfirmed = new Map<string, { timer: RevertTimer; before: ProjectionConfig | null; mayOpen: string[] }>()
    // test patterns on air, of outputs with projector windows. Never saved
    private static patterns = new Map<string, ProjectionPatternId>()
    // the main window, once the interface asked for the displays, and what it was told
    private static followed: BrowserWindow | null = null
    private static sentOperatorDisplayId = ""
    /** what the interface knows */
    static sentCannotDraw: ProjectionEnvironment["cannotDraw"]
    // every display since the app started; the settings in use have the ids of these
    private static seen: DisplayInfo[] = []
    // a page that crashes again right after a reload waits this long for the next one
    private static readonly RELOAD_INTERVAL_MS = 5000
    // a page that has not announced itself by then is reloaded once
    private static readonly READY_LIMIT_MS = 10000

    static environment(): ProjectionEnvironment {
        // the interface numbers the displays in this order, the same as in Screens.svelte
        const sorted = screen.getAllDisplays().sort((a, b) => Number(b.internal) - Number(a.internal) || a.bounds.x - b.bounds.x)
        const displays = sorted.map((a) => ({ id: a.id.toString(), label: a.label, bounds: a.bounds, scaleFactor: a.scaleFactor, frequency: a.displayFrequency }))

        return { displays, operatorDisplayId: this.operatorDisplayId(), windowed: process.env.FS_PROJECTION_WINDOWED === "1" }
    }

    /** the interface asks once, and gets every change from here on */
    static followEnvironment(): ProjectionEnvironment {
        const mainWindow = getMainWindow()
        if (mainWindow && this.followed !== mainWindow) {
            if (!this.followed) app.on("gpu-info-update", () => ProjectionControl.graphicsChanged())
            this.followed = mainWindow
            mainWindow.on("move", () => {
                if (this.operatorDisplayId() === this.sentOperatorDisplayId) return
                this.syncDisplays() // it may have left the display of a projector
                this.sendEnvironment()
            })

            // whatever happens next: a page that crashed twice in a minute is not loaded again
            mainWindow.webContents.on("render-process-gone", () => this.endTransient())
            mainWindow.webContents.on("did-start-navigation", (details) => {
                if (details.isMainFrame && !details.isSameDocument) this.endTransient()
            })
        }

        const environment: ProjectionEnvironment = { ...this.environment(), maxDisplays: displayLimitOf(os.cpus()[0]?.model), cannotDraw: this.cannotDraw() }
        this.sentOperatorDisplayId = environment.operatorDisplayId
        this.sentCannotDraw = environment.cannotDraw
        if (!this.seen.length) this.seen = environment.displays // the interface finds the projectors among these
        return environment
    }

    static sendEnvironment() {
        if (this.followed) toApp(OUTPUT, { channel: "PROJECTION_DISPLAYS", data: this.followEnvironment() })
    }

    /** the capture worker gives them their frames, and it needs the graphics card: without it they would stay black */
    static cannotDraw(): ProjectionEnvironment["cannotDraw"] {
        const { Lifecycle } = OutputHelper
        if (Lifecycle.presenterCanDraw()) return undefined
        return Lifecycle.isHardwareAccelerationDisabled() ? "acceleration" : "graphics"
    }

    /**
     * Turns on the projectors that have their display. The others follow when theirs is back, unless that was turned off.
     * false: no projector window exists, because something keeps them from turning on, or because it waits for a display (`isWaiting`)
     */
    static show(outputId: string, settings: ProjectionConfig): boolean {
        if (!this.isActive(outputId) && this.cannotDraw()) return false

        const config = this.withDisplays(settings)
        if (config.layout === "span") this.apply(outputId, config)
        else if (this.hasWindows(outputId)) this.update(outputId, config)
        // checked here because the displays may have changed since the projection was set up
        else if (blockingIssues(projectionIssues(config, this.environment())).every((a) => a.code === "missing_display")) this.apply(outputId, config)
        else return false

        if (!this.hasWindows(outputId) && !this.isWaiting(outputId)) this.hide(outputId)
        return this.hasWindows(outputId)
    }

    /**
     * Ignored when it has a problem, or takes a projector to another display, which only `tryOut` does.
     * A projector that lost its display does not hold back the others, and no window opens here
     */
    static update(outputId: string, settings: ProjectionConfig) {
        if (this.isWaiting(outputId)) return this.updateWaiting(outputId, settings)
        if (!this.hasWindows(outputId)) return

        const config = this.withDisplays(settings)
        // it goes where the output was placed
        if (config.layout === "span") this.apply(outputId, config)
        else if (!changesDisplay(config, this.displaysInUse(outputId))) this.change(outputId, config, [])
    }

    // it would come back with a picture that was never seen on the new display
    private static updateWaiting(outputId: string, config: ProjectionConfig) {
        const before = this.configs.get(outputId)!
        const isSameDisplay = config.projectors.every(({ id, screen }) => screen?.id === before.projectors.find((a) => a.id === id)?.screen?.id)
        if (isSameDisplay && reconnects(config)) this.configs.set(outputId, config)
        else this.hide(outputId)
    }

    /** turns on or changes the projectors until `confirm`; `onTimeout` should call `revert`. false: refused, nothing changed */
    static tryOut(outputId: string, config: ProjectionConfig, onTimeout: () => void): boolean {
        const waiting = this.unconfirmed.get(outputId)
        const { before, mayOpen } = waiting || this.inUse(outputId)

        const accepted = this.hasWindows(outputId) ? this.change(outputId, this.withDisplays(config)) : this.show(outputId, config)
        if (!accepted) return false

        const timer = waiting?.timer || new RevertTimer(PROJECTION_CONFIRM_MS, onTimeout)
        timer.start()
        this.unconfirmed.set(outputId, { timer, before, mayOpen })
        return true
    }

    static confirm(outputId: string) {
        this.unconfirmed.get(outputId)?.timer.confirm()
        this.unconfirmed.delete(outputId)
    }

    static isUnconfirmed(outputId: string): boolean {
        return this.unconfirmed.has(outputId)
    }

    /** back to the last confirmed settings, which it returns; null: the projectors were off */
    static revert(outputId: string): ProjectionConfig | null {
        const { before, mayOpen } = this.unconfirmed.get(outputId) || this.inUse(outputId)
        this.confirm(outputId)
        if (!before) {
            this.hide(outputId)
            return null
        }

        // turned on by what was not confirmed
        this.windowsOf(outputId).forEach((a) => !mayOpen.includes(a.projectorId) && this.close(a))
        this.apply(outputId, before, mayOpen)
        return before
    }

    /** to compare, while a button is pressed. Not a setting: nothing remembers it, and a page that starts is normal */
    static showUnblended(outputId: string, active: boolean) {
        for (const { ready, window } of this.windowsOf(outputId)) if (ready && !window.isDestroyed()) window.webContents.send(OUTPUT, { channel: "PROJECTION_UNBLENDED", data: active })
    }

    /** null: back to the content. The interface shows what the state says, not what it asked for */
    static setPattern(outputId: string, pattern: ProjectionPatternId | null) {
        if (!this.hasWindows(outputId) || this.patternOnAir(outputId) === pattern) return

        if (pattern) this.startPattern(outputId, pattern)
        else this.endPattern(outputId)
        this.sendConfigs(outputId)
        ProjectionControl.sendState(outputId)
    }

    static patternOnAir(outputId: string): ProjectionPatternId | null {
        return this.patterns.get(outputId) || null
    }

    /** to the page of the output, which draws every pattern but the grid: then it is black */
    static sendPattern(outputId: string) {
        const config = this.configs.get(outputId)
        if (config) OutputHelper.Send.sendToWindow(outputId, { channel: "PROJECTION_PATTERN", data: { pattern: this.patternOnAir(outputId), config } })
    }

    /** the page of the interface went away: what the projectors only show while it asks for it has nobody left to end it */
    private static endTransient() {
        for (const outputId of this.configs.keys()) {
            this.showUnblended(outputId, false)
            this.setPattern(outputId, null)
        }
    }

    /**
     * A window without its display closes, before the system drops it over the operator's controls.
     * One whose display is back opens again with the same settings, without asking: the others stay as they are
     */
    static syncDisplays() {
        const environment = this.environment()
        for (const [outputId, config] of this.configs) {
            const before = this.onNow(outputId)
            if (config.layout === "span") this.syncSpan(outputId, config)
            else this.syncProjectors(outputId)
            this.updateRenderRate(outputId)
            this.windowsChanged(outputId)

            const after = this.onNow(outputId)
            ProjectionControl.sendChanges(outputId, { lost: before.filter((a) => !after.includes(a)), back: after.filter((a) => !before.includes(a)) })
        }
        this.seen = withSeen(this.seen, environment.displays)
    }

    private static syncSpan(outputId: string, config: ProjectionConfig) {
        const span = this.hasWindows(outputId) ? spanAgain(config, this.environment()) : null
        if (span) this.apply(outputId, span)
        else this.windowsOf(outputId).forEach((a) => this.keepInPlace(a))
    }

    private static syncProjectors(outputId: string) {
        const config = this.withDisplays(this.configs.get(outputId)!)
        const question = this.unconfirmed.get(outputId)
        if (question?.before) question.before = this.withDisplays(question.before)

        const mayOpen = reconnects(config) ? this.lostOf(outputId) : []
        this.apply(outputId, config, mayOpen)
        // nobody can answer without a picture: what comes back is what was confirmed
        if (question && !this.hasWindows(outputId)) ProjectionControl.revert(outputId)
    }

    static hide(outputId: string) {
        this.confirm(outputId) // nothing to go back to
        this.endPattern(outputId)
        if (!this.configs.delete(outputId)) return

        this.windowsOf(outputId).forEach((a) => this.close(a))
        this.lostOf(outputId).forEach((a) => this.lost.delete(projectorTargetId(outputId, a)))
        OutputPresenter.resetWorker()
        this.updateRenderRate(outputId)
    }

    /** in front of the other outputs, which may use the same display */
    static raise() {
        for (const { ready, window } of this.windows.values()) if (ready && !window.isDestroyed()) window.moveTop()
    }

    /** on, even while no window is ready yet, or waiting for a display */
    static isActive(outputId: string): boolean {
        return this.configs.has(outputId)
    }

    static isAnyActive(): boolean {
        return this.configs.size > 0
    }

    /** no projector has its display: the first one that is back turns on by itself */
    static isWaiting(outputId: string): boolean {
        const config = this.configs.get(outputId)
        return !!config && reconnects(config) && !this.hasWindows(outputId) && this.lostOf(outputId).length > 0
    }

    /** the projectors that have a window */
    static onNow(outputId: string): string[] {
        return this.windowsOf(outputId).map((a) => a.projectorId)
    }

    /** the projectors that would have a window, if their display was there */
    static lostOf(outputId: string): string[] {
        return (this.configs.get(outputId)?.projectors || []).map((a) => a.id).filter((id) => this.lost.has(projectorTargetId(outputId, id)))
    }

    static hasWindows(outputId: string): boolean {
        return this.windowsOf(outputId).length > 0
    }

    static configInUse(outputId: string): ProjectionConfig | null {
        return (this.hasWindows(outputId) && this.configs.get(outputId)) || null
    }

    static displaysInUse(outputId: string): DisplaysInUse {
        return Object.fromEntries(this.windowsOf(outputId).map((a) => [a.projectorId, a.place.displayId]))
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

    /** every window whose page is listening, of all outputs */
    static allTargets(): string[] {
        return [...this.windows.values()].filter((a) => a.ready).map((a) => a.targetId)
    }

    /** the rate of the slowest projector: more frames than that would only be dropped. 0 without windows */
    static refreshRate(outputId: string): number {
        const frequencies = this.windowsOf(outputId).map((a) => a.place.frequency)
        if (!frequencies.length) return 0
        return lowestRefresh(frequencies, CaptureHelper.MAX_CONFIGURABLE_FPS)
    }

    /** a projector page started listening, for the first time or after a reload */
    static pageReady(sender: WebContents) {
        const projector = this.projectorOf(sender)
        if (!projector) return

        projector.ready = true
        this.sendConfig(projector)
        OutputVisibility.showWindow(projector.window)
        this.applyBounds(projector)

        OutputPresenter.connect(projector.targetId)
        this.requestRepaint(sender)
    }

    /** a projector page has nothing to draw, and a still output sends no frame until it paints */
    static requestRepaint(sender: WebContents) {
        const projector = this.projectorOf(sender)
        if (projector) OutputHelper.Lifecycle.requestRepaint(outputIdOf(projector.targetId))
    }

    /// WINDOWS ///

    private static inUse(outputId: string): { before: ProjectionConfig | null; mayOpen: string[] } {
        const before = this.configInUse(outputId)
        const returning = before && reconnects(before) ? this.lostOf(outputId) : []
        return { before, mayOpen: [...this.onNow(outputId), ...returning] }
    }

    private static withDisplays(config: ProjectionConfig): ProjectionConfig {
        const { displays, operatorDisplayId } = this.environment()
        const rebound = rebindDisplays(config, displays, operatorDisplayId, this.seen)
        if (!this.seen.length) this.seen = displays
        return rebound
    }

    // false: ignored, because of a problem in the new settings; the projectors keep the last valid ones
    private static change(outputId: string, config: ProjectionConfig, mayOpen?: string[]): boolean {
        if (!canChangeWhileOn(config, projectionIssues(config, this.environment()), this.displaysInUse(outputId))) return false

        this.apply(outputId, config, mayOpen)
        return true
    }

    // opens, closes or moves only the windows whose display changed; the others just get the new settings.
    // `mayOpen`: the only projectors that can get a window on a display, if not all of them. A simulated one always can
    private static apply(outputId: string, config: ProjectionConfig, mayOpen?: string[]) {
        const before = this.configs.get(outputId)
        this.configs.set(outputId, config)

        const operatorDisplayId = this.operatorDisplayId()
        config.projectors.forEach((projector, i) => {
            const targetId = projectorTargetId(outputId, projector.id)
            const current = this.windows.get(targetId)
            const place = this.placeOf(config, projector, i)
            // going back to a display must not cover the operator's controls, if they are there now
            const coversOperator = place?.displayId === operatorDisplayId && current?.place.displayId !== operatorDisplayId
            const isAsked = !!current || !mayOpen || mayOpen.includes(projector.id)

            if (!place || coversOperator) {
                if (current) this.close(current)
                if (isAsked && projector.screen) this.lost.add(targetId)
            } else if (current) this.move(current, place)
            else if (isAsked || place.displayId === null) this.open(outputId, projector.id, place)
        })

        const isGone = (projectorId: string) => !config.projectors.some((a) => a.id === projectorId)
        for (const projector of this.windowsOf(outputId)) if (isGone(projector.projectorId)) this.close(projector)
        for (const targetId of this.lost) if (outputIdOf(targetId) === outputId && isGone(targetId.slice(outputId.length + 1))) this.lost.delete(targetId)
        if (!this.hasWindows(outputId)) this.endPattern(outputId)
        // only when it has to be drawn in another way: the page is busy with the picture while something is adjusted
        else if (this.patternOnAir(outputId) && !isSameCanvas(before, config)) this.sendPattern(outputId)
        this.sendConfigs(outputId)
        this.updateRenderRate(outputId)
    }

    private static open(outputId: string, projectorId: string, place: Place) {
        const options: BrowserWindowConstructorOptions = { ...outputOptions, ...place.bounds, transparent: false, focusable: false, movable: false }
        if (useOutputPanel(true, false)) options.type = "panel"
        const window = new BrowserWindow(options)
        window.setSkipTaskbar(true)
        window.setIgnoreMouseEvents(true)

        const projector: ProjectorWindow = { targetId: projectorTargetId(outputId, projectorId), projectorId, window, place, ready: false }
        this.windows.set(projector.targetId, projector)
        this.lost.delete(projector.targetId)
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
            this.windowsChanged(outputIdOf(targetId))
        })

        let readyTimer: NodeJS.Timeout | undefined
        let retried = false
        window.webContents.on("did-start-navigation", (details) => {
            if (!details.isMainFrame || details.isSameDocument) return
            projector.ready = false

            clearTimeout(readyTimer)
            readyTimer = setTimeout(() => {
                if (projector.ready || !this.isOpen(projector)) return
                console.error(`[Projection ${targetId}] Page did not start within ${this.READY_LIMIT_MS / 1000} s${retried ? "" : ", reloading..."}`)
                if (retried) return
                retried = true
                window.webContents.reload()
            }, this.READY_LIMIT_MS)
        })

        let nextReload = 0
        window.webContents.on("render-process-gone", (_e, details) => {
            projector.ready = false
            clearTimeout(readyTimer)
            if (!this.isOpen(projector)) return
            console.error(`[Projection ${targetId}] Renderer gone (${details.reason}), reloading...`)

            const delay = Math.max(0, nextReload - Date.now())
            nextReload = Date.now() + delay + this.RELOAD_INTERVAL_MS
            setTimeout(() => {
                if (this.isOpen(projector)) window.webContents.reload()
            }, delay)
        })
    }

    // for changes nobody asked for here
    private static windowsChanged(outputId: string) {
        if (!this.hasWindows(outputId)) {
            // nothing left to confirm; going back later would turn projectors on or off by itself
            this.confirm(outputId)
            this.endPattern(outputId)
            if (!this.isWaiting(outputId)) this.hide(outputId)
        } else this.sendConfigs(outputId) // the whole picture may be on the last one now
        ProjectionControl.sendState(outputId)
    }

    private static startPattern(outputId: string, pattern: ProjectionPatternId) {
        this.patterns.set(outputId, pattern)
        RenderGroups.setAlone(outputId, true) // an equal output would show it too
        this.sendPattern(outputId)
    }

    // the caller tells the projectors, if there are any left, and the interface
    private static endPattern(outputId: string) {
        if (!this.patterns.delete(outputId)) return
        this.sendPattern(outputId)
        RenderGroups.setAlone(outputId, false)
    }

    private static close(projector: ProjectorWindow) {
        this.forget(projector)
        if (!projector.window.isDestroyed()) projector.window.destroy()
    }

    private static forget(projector: ProjectorWindow) {
        this.windows.delete(projector.targetId)
        OutputPresenter.disconnect(projector.targetId)
    }

    // on the display it is using, which may not be the chosen one; closes when that display is gone
    private static keepInPlace(projector: ProjectorWindow) {
        const { displayId, bounds } = projector.place
        const isPart = this.configs.get(outputIdOf(projector.targetId))?.layout === "span"
        const place = displayId === null ? projector.place : this.placeOnDisplay(displayId, isPart ? bounds : undefined)
        if (place) this.move(projector, place)
        else this.close(projector)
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

    private static operatorDisplayId(): string {
        const mainWindow = getMainWindow()
        const display = mainWindow ? screen.getDisplayMatching(mainWindow.getBounds()) : screen.getPrimaryDisplay()
        return display.id.toString()
    }

    // null: its display is not connected
    private static placeOf(config: ProjectionConfig, projector: ProjectorConfig, index: number): Place | null {
        if (projector.screen) return this.placeOnDisplay(projector.screen.id, projector.area)
        if (!this.environment().windowed) return null

        const { workArea, scaleFactor, displayFrequency } = screen.getPrimaryDisplay()
        return { displayId: null, bounds: windowedBounds(index, config.projectors.length, projector.output, workArea, scaleFactor), frequency: displayFrequency }
    }

    private static placeOnDisplay(displayId: string, area?: Rect): Place | null {
        const display = this.environment().displays.find((a) => a.id === displayId)
        return display ? { displayId, bounds: area || display.bounds, frequency: display.frequency } : null
    }

    private static windowsOf(outputId: string): ProjectorWindow[] {
        return [...this.windows.values()].filter((a) => outputIdOf(a.targetId) === outputId)
    }

    private static projectorOf(sender: WebContents): ProjectorWindow | undefined {
        return [...this.windows.values()].find((a) => !a.window.isDestroyed() && a.window.webContents === sender)
    }

    // false for a window that was closed, or replaced by a newer one with the same id
    private static isOpen(projector: ProjectorWindow): boolean {
        return this.windows.get(projector.targetId) === projector && !projector.window.isDestroyed()
    }

    private static sendConfigs(outputId: string) {
        for (const projector of this.windowsOf(outputId)) if (projector.ready && !projector.window.isDestroyed()) this.sendConfig(projector)
    }

    private static sendConfig(projector: ProjectorWindow) {
        const outputId = outputIdOf(projector.targetId)
        const settings = this.configs.get(outputId)
        const pattern = this.patterns.get(outputId)
        if (!settings) return
        const config = pictureFor(settings, this.onNow(outputId))
        projector.window.webContents.send(OUTPUT, { channel: "PROJECTION", data: { projectorId: projector.projectorId, config, pattern } })
    }

    private static updateRenderRate(outputId: string) {
        CaptureHelper.updateRenderRate(RenderGroups.rendererOf(outputId))
    }
}

function isSameCanvas(a: ProjectionConfig | undefined, b: ProjectionConfig): boolean {
    return a?.arrangement === b.arrangement && a.canvas.width === b.canvas.width && a.canvas.height === b.canvas.height
}
