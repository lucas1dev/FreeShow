<script lang="ts">
    import { onMount } from "svelte"
    import { OUTPUT } from "../../../../types/Channels"
    import type { ProjectionConfig } from "../../../../types/Projection"
    import type { ProjectionPatternId } from "../../../../types/projectionPatterns"
    import { destroy, receive, send } from "../../../utils/request"
    import ProjectionPattern from "./ProjectionPattern.svelte"

    // The test pattern on air, over everything else in the page of a panoramic output. The main process has it (ProjectionWindows.ts)

    export let outputId: string

    let onAir: { pattern: ProjectionPatternId | null; config: ProjectionConfig } | null = null

    onMount(() => {
        receive(OUTPUT, { PROJECTION_PATTERN: (data: typeof onAir) => (onAir = data) }, "PROJECTION_PATTERN")
        // one that was on air before this page
        send(OUTPUT, ["PROJECTION_PATTERN_ASK"], { id: outputId })

        return () => destroy(OUTPUT, "PROJECTION_PATTERN")
    })
</script>

<!-- the projectors draw the grid by themselves; black under it, or the content would show for an instant when another pattern follows -->
{#if onAir?.pattern}
    <div class="onAir">
        <ProjectionPattern pattern={onAir.pattern === "grid" ? "black" : onAir.pattern} config={onAir.config} />
    </div>
{/if}

<style>
    .onAir {
        position: absolute;
        inset: 0;
        z-index: 100;
    }
</style>
