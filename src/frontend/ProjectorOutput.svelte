<script lang="ts">
    import { onMount } from "svelte"
    import { OUTPUT } from "../types/Channels"
    import type { ProjectionConfig } from "../types/Projection"
    import type { StreamFrame } from "./components/drawer/live/streamCanvas"
    import { FrameQueue } from "./components/output/projection/frameQueue"
    import { ProjectionRenderer } from "./components/output/projection/ProjectionRenderer"
    import { receive, send } from "./utils/request"
    import { onStreamFrame } from "./utils/streamPort"

    // The page of one projector: draws its part of the frames a panoramic output renders (ProjectionWindows.ts).

    const MAX_WAITING_FRAMES = 2

    let canvas: HTMLCanvasElement
    const renderer = new ProjectionRenderer()

    // sent before the first frame, and again whenever they change
    let settings: { projectorId: string; config: ProjectionConfig } | null = null
    function configure() {
        const projector = settings?.config.projectors.find((a) => a.id === settings?.projectorId)
        if (settings && projector) renderer.configure(projector, settings.config)
    }

    const queue = new FrameQueue<{ frame: StreamFrame; release?: () => void }>(MAX_WAITING_FRAMES, (dropped) => dropped.release?.())

    let reportedFailure = false
    function present() {
        requestAnimationFrame(present)

        const next = queue.next()
        if (!next) return

        const drawn = renderer.draw(canvas, next.frame)
        next.release?.()
        if (!drawn && !reportedFailure) {
            reportedFailure = true
            console.error("[projection] WebGL is not available, so this projector stays black")
        }
    }

    // the window is destroyed when its projector turns off, so nothing here needs to be undone
    onMount(() => {
        onStreamFrame("PRESENT", ({ frame, hold }) => queue.push({ frame, release: hold?.() }))
        receive(OUTPUT, {
            PROJECTION: (data: typeof settings) => {
                settings = data
                configure()
            }
        })
        requestAnimationFrame(present)

        // the window is shown and gets its settings and frames after this
        send(OUTPUT, ["PROJECTION_READY"])
    })
</script>

<!-- the canvas follows the window's size, so a still picture has to be drawn again -->
<svelte:window on:resize={configure} />

<canvas bind:this={canvas}></canvas>

<style>
    canvas {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        background-color: black;
    }
</style>
