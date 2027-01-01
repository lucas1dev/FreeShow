<script lang="ts">
    import type { ProjectionConfig } from "../../../../types/Projection"
    import { outputState, projectionDisplays, showProjectionSeams } from "../../../stores"
    import { visibleSeams } from "../../helpers/projection"
    import { darkAreas } from "../../helpers/projectionRecovery"

    // Over a small preview of the whole canvas: what has no picture, which the operator sees on every page, and the seams

    export let outputId: string
    export let projection: ProjectionConfig
    export let showSeams = true

    $: state = $outputState.find((a) => a.id === outputId)

    $: ({ width, height } = projection.canvas)
    $: isRow = projection.arrangement === "row"
</script>

<svg viewBox="0 0 {width} {height}">
    {#each darkAreas(projection, state, $projectionDisplays) as { x, y, width, height }}
        <rect class="dark" {x} {y} {width} {height} />
    {/each}
    {#each showSeams && $showProjectionSeams ? visibleSeams(projection) : [] as { start, end }}
        <rect x={isRow ? start : 0} y={isRow ? 0 : start} width={isRow ? end - start : width} height={isRow ? height : end - start} />
        {#each [start, end] as edge}
            <line x1={isRow ? edge : 0} y1={isRow ? 0 : edge} x2={isRow ? edge : width} y2={isRow ? height : edge} />
        {/each}
    {/each}
</svg>

<style>
    svg {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
    }

    rect {
        fill: rgb(255 255 255 / 0.25);
    }
    rect.dark {
        fill: rgb(0 0 0 / 0.7);
    }
    line {
        stroke: white;
        stroke-width: 1px;
        stroke-dasharray: 3 2;
        vector-effect: non-scaling-stroke;
    }
</style>
