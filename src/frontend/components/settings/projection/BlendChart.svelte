<script lang="ts">
    import { physicalOverlap, type ProjectionConfig } from "../../../../types/Projection"
    import { projectorWeight } from "../../../../types/projectionMath"
    import { translateText } from "../../../utils/language"
    import { PROJECTOR_COLORS } from "../../helpers/projection"

    // How much light each of the two projectors gives across their overlap, and the sum on the wall

    export let config: ProjectionConfig
    export let index: number

    const SAMPLES = 48
    const LABEL_WIDTH = 36

    let plotWidth = 0

    $: overlap = physicalOverlap(config, index)
    $: seam = config.seams[index]
    $: projectors = [index, index + 1]

    $: positions = [overlap.start, ...Array.from({ length: SAMPLES + 1 }, (_, i) => seam.start + ((seam.end - seam.start) * i) / SAMPLES), overlap.end]
    $: weights = projectors.map((projector) => positions.map((a) => projectorWeight(config, projector, a)))
    $: sums = positions.map((_, i) => weights[0][i] + weights[1][i])

    $: percent = (position: number) => (100 * (position - overlap.start)) / (overlap.end - overlap.start)
    $: line = (values: number[]) => values.map((value, i) => `${i ? "L" : "M"}${percent(positions[i])} ${100 - 100 * value}`).join("")

    $: labels = getLabels(overlap, seam, (percent(seam.start) / 100) * plotWidth, (percent(seam.end) / 100) * plotWidth, plotWidth)
    /** the seam's positions under their lines, side by side when they are close; the overlap's at the ends, if there is room */
    function getLabels(outer: typeof overlap, inner: typeof seam, start: number, end: number, width: number) {
        const half = LABEL_WIDTH / 2
        const middle = Math.max(LABEL_WIDTH, Math.min((start + end) / 2, width - LABEL_WIDTH))
        const first = Math.max(half, Math.min(start, middle - half))
        const last = Math.min(width - half, Math.max(end, middle + half))

        return [
            { value: outer.start, x: half, isShown: first - half > LABEL_WIDTH, isOuter: true },
            { value: inner.start, x: first, isShown: true, isOuter: false },
            { value: inner.end, x: last, isShown: true, isOuter: false },
            { value: outer.end, x: width - half, isShown: last + half < width - LABEL_WIDTH, isOuter: true }
        ].filter((a) => a.isShown)
    }
</script>

<div class="chart">
    <p class="sum">{translateText("projection.light_sum")}</p>

    <div class="plot" bind:clientWidth={plotWidth}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            {#each projectors as projector, i}
                <path class="light" style="fill: {PROJECTOR_COLORS[projector]};" d="{line(weights[i])}V100H0Z" />
            {/each}
            {#each [seam.start, seam.end] as edge}
                <path class="edge" d="M{percent(edge)} 0V100" />
            {/each}
            <path class="total" d={line(sums)} />
            {#each projectors as projector, i}
                <path style="stroke: {PROJECTOR_COLORS[projector]};" d={line(weights[i])} />
            {/each}
        </svg>

        <span style="right: min({100 - percent(seam.start)}% + 10px, 100% - 24px);color: {PROJECTOR_COLORS[index]};">{config.projectors[index].name}</span>
        <span style="left: min({percent(seam.end)}% + 10px, 100% - 24px);color: {PROJECTOR_COLORS[index + 1]};">{config.projectors[index + 1].name}</span>
    </div>

    <div class="labels">
        {#each labels as { value, x, isOuter }}
            <span class:outer={isOuter} style="left: {x}px;">{value}</span>
        {/each}
    </div>
</div>

<style>
    .chart {
        display: flex;
        flex-direction: column;
        height: 100%;
        padding: 8px 14px 6px;
        border-radius: 4px;
        background-color: var(--primary-darkest);
        font-size: 0.75em;
    }

    .sum {
        margin-bottom: 6px;
    }

    .plot {
        position: relative;
        flex: 1;
        min-height: 110px;
    }
    .plot span {
        position: absolute;
        top: 12px;
    }

    svg {
        position: absolute;
        width: 100%;
        height: 100%;
        overflow: visible;
    }
    path {
        fill: none;
        stroke-width: 2px;
        vector-effect: non-scaling-stroke;
    }
    .light {
        opacity: 0.18;
    }
    .edge {
        stroke: rgb(255 255 255 / 0.4);
        stroke-width: 1px;
        stroke-dasharray: 3 2;
    }
    .total {
        stroke: white;
        stroke-dasharray: 5 3;
    }

    .labels {
        position: relative;
        height: 1.5em;
        margin-top: 4px;
    }
    .labels span {
        position: absolute;
        transform: translateX(-50%);
    }
    .labels .outer {
        opacity: 0.6;
    }
</style>
