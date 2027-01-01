import { toApp } from "../.."
import { MAIN, OUTPUT } from "../../../types/Channels"
import type { Output, OutputState } from "../../../types/Output"
import type { ProjectionConfig } from "../../../types/Projection"
import type { ProjectorChanges } from "../../../types/projectionDisplays"
import { OutputHelper } from "../OutputHelper"
import { OutputVisibility } from "./OutputVisibility"
import { ProjectionWindows } from "./ProjectionWindows"

// What the interface asks of the projectors of a panoramic output, and what it is told about them
export class ProjectionControl {
    // of the last settings the interface sent for each panoramic output
    private static revisions = new Map<string, number>()

    static toggle(id: string, config: ProjectionConfig, state: boolean, autoStartup?: boolean): boolean {
        if (!state) {
            ProjectionWindows.hide(id)
            return false
        }

        const wereOn = ProjectionWindows.hasWindows(id)
        if (ProjectionWindows.show(id, config)) {
            if (!wereOn) this.sendChanges(id, { lost: ProjectionWindows.lostOf(id), back: [] })
            return true
        }

        if (ProjectionWindows.isWaiting(id)) {
            if (!autoStartup) toApp(MAIN, { channel: "ALERT", data: "projection.waiting_displays" })
            return false
        }

        ProjectionWindows.hide(id)
        if (!autoStartup) this.sayWhyOff()
        return false
    }

    /** a projection that is on takes its new settings, or turns off without them; the on/off button follows, unless it is `isShownNext` another way */
    static update(id: string, output: { invisible?: boolean; projection?: ProjectionConfig } | null, isShownNext = false) {
        if (!ProjectionWindows.isActive(id)) return

        if (output?.invisible && output.projection?.enabled) ProjectionWindows.update(id, output.projection)
        else ProjectionWindows.hide(id)
        if (!isShownNext) this.sendState(id)
    }

    /** from the settings: the projectors go back to how they were unless the operator confirms the picture */
    static async start({ id, config, output, revision }: { id: string; config: ProjectionConfig; output?: Output; revision?: number }) {
        this.noteRevision(id, revision)

        // without the page of the output, the projectors would be on and black
        if (!OutputVisibility.hasWindow(id) && output) await OutputHelper.Lifecycle.createOutput({ ...output, id })

        if (OutputVisibility.hasWindow(id) && ProjectionWindows.tryOut(id, config, () => this.revert(id))) {
            this.sendState(id)
            return
        }

        this.revert(id)
        this.sayWhyOff()
    }

    private static sayWhyOff() {
        const reason = ProjectionWindows.cannotDraw()
        toApp(MAIN, { channel: "ALERT", data: reason ? `projection.cannot_draw_${reason}` : "projection.error_displays" })
    }

    /** The graphics card can be ready only after the interface asked about it, and it can stop for good while the projectors are on */
    static graphicsChanged() {
        const reason = ProjectionWindows.cannotDraw()
        if (reason === ProjectionWindows.sentCannotDraw) return
        ProjectionWindows.sendEnvironment()

        // they stay on without a picture: turning them off would show the desktop to the audience
        if (reason && ProjectionWindows.isAnyActive()) toApp(MAIN, { channel: "ALERT", data: "projection.picture_lost" })
    }

    static revert(id: string) {
        const config = ProjectionWindows.revert(id)
        toApp(OUTPUT, { channel: "PROJECTION_REVERTED", data: { id, config } })
        this.sendState(id)
    }

    /** for the operator, who is rarely looking at the settings: the projectors that lost their display, and the ones that are on again */
    static sendChanges(id: string, changes: { lost: string[]; back: string[] }) {
        if (changes.lost.length || changes.back.length) toApp(OUTPUT, { channel: "PROJECTORS_CHANGED", data: { id, ...changes, on: ProjectionWindows.onNow(id) } satisfies ProjectorChanges })
    }

    static sendState(id: string) {
        toApp(OUTPUT, { channel: "OUTPUT_STATE", data: [this.stateOf(id, ProjectionWindows.hasWindows(id))] })
    }

    /** every state from here on says so: one that is still on its way to the interface is about older settings */
    static noteRevision(id: string, revision: number | undefined) {
        if (revision !== undefined) this.revisions.set(id, revision)
    }

    static stateOf(id: string, active: OutputState["active"]): OutputState {
        const config = ProjectionWindows.configInUse(id)
        const inUse = config ? { displays: ProjectionWindows.displaysInUse(id), config } : {}
        const revision = this.revisions.get(id)
        const pattern = ProjectionWindows.patternOnAir(id)
        const isWaiting = ProjectionWindows.isWaiting(id)
        return { id, active, ...(isWaiting && { waiting: true }), ...inUse, ...(revision === undefined ? {} : { revision }), ...(pattern && { pattern }) }
    }
}
