import { toApp } from "../.."
import { MAIN, OUTPUT } from "../../../types/Channels"
import type { Output, OutputState } from "../../../types/Output"
import type { ProjectionConfig } from "../../../types/Projection"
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

        if (ProjectionWindows.show(id, config)) return true

        // one that lost all its projectors while on is off from here, as the button says
        ProjectionWindows.hide(id)
        if (!autoStartup) toApp(MAIN, { channel: "ALERT", data: "projection.error_displays" })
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
        toApp(MAIN, { channel: "ALERT", data: "projection.error_displays" })
    }

    static revert(id: string) {
        const config = ProjectionWindows.revert(id)
        toApp(OUTPUT, { channel: "PROJECTION_REVERTED", data: { id, config } })
        this.sendState(id)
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
        return { id, active, ...inUse, ...(revision === undefined ? {} : { revision }), ...(pattern && { pattern }) }
    }
}
