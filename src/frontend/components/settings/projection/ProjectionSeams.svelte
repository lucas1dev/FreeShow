<script lang="ts">
    import type { ProjectionConfig } from "../../../../types/Projection"
    import { visibleSeams } from "../../helpers/projection"

    // The seams over a small preview of the whole canvas

    export let projection: ProjectionConfig

    $: ({ width, height } = projection.canvas)
    $: isRow = projection.arrangement === "row"
</script>

<svg viewBox="0 0 {width} {height}">
    {#each visibleSeams(projection) as { start, end }}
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
    line {
        stroke: white;
        stroke-width: 1px;
        stroke-dasharray: 3 2;
        vector-effect: non-scaling-stroke;
    }
</style>
