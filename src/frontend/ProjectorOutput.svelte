<script lang="ts">
    import { onMount } from "svelte"
    import { OUTPUT } from "../types/Channels"
    import type { StreamFrame } from "./components/drawer/live/streamCanvas"
    import { FrameQueue } from "./components/output/projection/frameQueue"
    import { ProjectionRenderer } from "./components/output/projection/ProjectionRenderer"
    import type { ProjectorSettings } from "./components/output/projection/settingsQueue"
    import { receive, send } from "./utils/request"
    import { onStreamFrame } from "./utils/streamPort"

    // The page of one projector: draws its part of the frames a panoramic output renders (ProjectionWindows.ts).

    const MAX_WAITING_FRAMES = 2

    let page: HTMLElement
    let renderer: ProjectionRenderer | null = null

    const queue = new FrameQueue<{ frame: StreamFrame; release?: () => void }>(MAX_WAITING_FRAMES, (dropped) => dropped.release?.())

    function present(now: number) {
        requestAnimationFrame(present)

        const next = queue.next()
        try {
            renderer?.refresh(next?.frame || null, now)
        } finally {
            // the sender has only a few buffers, and stops when none comes back
            next?.release?.()
        }
    }

    // the window is destroyed when its projector turns off, so nothing here needs to be undone
    onMount(() => {
        renderer = new ProjectionRenderer(page, () => send(OUTPUT, ["PROJECTION_REPAINT"]))
        onStreamFrame("PRESENT", ({ frame, hold }) => queue.push({ frame, release: hold?.() }))
        receive(OUTPUT, {
            // sent before the first frame, and again whenever they change
            PROJECTION: (settings: ProjectorSettings) => {
                if (settings.config.projectors.some((a) => a.id === settings.projectorId)) renderer?.configure(settings)
            },
            PROJECTION_UNBLENDED: (active: boolean) => renderer?.showUnblended(active)
        })
        requestAnimationFrame(present)

        // the window is shown and gets its settings and frames after this
        send(OUTPUT, ["PROJECTION_READY"])
    })
</script>

<!-- the canvas follows the window's size, so a still picture has to be drawn again -->
<svelte:window on:resize={() => renderer?.resized()} />

<div bind:this={page}></div>

<style>
    div {
        position: fixed;
        inset: 0;
        background-color: black;
    }
    div :global(canvas) {
        display: block;
        width: 100%;
        height: 100%;
    }
</style>
