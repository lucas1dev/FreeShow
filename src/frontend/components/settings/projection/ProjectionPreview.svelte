<script lang="ts">
    import { axis, type ProjectionConfig, type Rect } from "../../../../types/Projection"
    import { outputs, outputState, projectionDisplays, showProjectionSeams } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { PROJECTOR_COLORS, sizeLabel, visibleSeams } from "../../helpers/projection"
    import { darkAreas } from "../../helpers/projectionRecovery"
    import PreviewOutput from "../../output/preview/PreviewOutput.svelte"

    // What the output shows, with the part of each projector. Everything is placed in virtual canvas pixels.

    export let outputId: string
    export let projection: ProjectionConfig

    const MAX_HEIGHT = 340

    $: canvas = { x: 0, y: 0, ...projection.canvas }
    $: view = areaOf([canvas, ...projection.projectors.map((a) => a.region)])
    $: isRow = projection.arrangement === "row"
    $: state = $outputs[outputId]?.enabled ? $outputState.find((a) => a.id === outputId) : null
    $: size = axis(projection).size

    // also what the projectors cover past the canvas, which stays black
    function areaOf(rects: Rect[]): Rect {
        const x = Math.min(...rects.map((a) => a.x))
        const y = Math.min(...rects.map((a) => a.y))
        return { x, y, width: Math.max(...rects.map((a) => a.x + a.width)) - x, height: Math.max(...rects.map((a) => a.y + a.height)) - y }
    }

    function place(rect: Rect, view: Rect): string {
        const percent = (value: number, total: number) => `${(100 * value) / total}%`
        return `left: ${percent(rect.x - view.x, view.width)};top: ${percent(rect.y - view.y, view.height)};width: ${percent(rect.width, view.width)};height: ${percent(rect.height, view.height)};`
    }

    // in a corner no other projector covers
    function labelPosition(index: number, count: number): string {
        if (index === 0) return "first"
        return index === count - 1 ? "last" : "middle"
    }
</script>

<div class="view" class:column={!isRow} style="width: min(100%, {(MAX_HEIGHT * view.width) / view.height}px);aspect-ratio: {view.width} / {view.height};">
    <div class="area picture" style={place(canvas, view)}>
        <PreviewOutput {outputId} disableTransitions />
    </div>

    {#each darkAreas(projection, state, $projectionDisplays) as area}
        <div class="area dark" style={place(area, view)}></div>
    {/each}

    {#if $showProjectionSeams}
        {#each visibleSeams(projection) as { start, end }}
            <div class="area seam" style={place(isRow ? { ...canvas, x: start, width: end - start } : { ...canvas, y: start, height: end - start }, view)}></div>
        {/each}
    {/if}

    {#each projection.projectors as projector, i}
        <div class="area frame" style="{place(projector.region, view)}--color: {PROJECTOR_COLORS[i]};">
            <p class="label {labelPosition(i, projection.projectors.length)}">
                {projector.name} · {projection.layout === "manual" ? translateText("projection.covers", null, [String(projector.region[size])]) : sizeLabel(projector.output)}
            </p>
        </div>
    {/each}

    {#if $showProjectionSeams}
        {#each visibleSeams(projection) as { start, end }}
            <div class="area width" style={place(isRow ? { ...canvas, x: start, width: end - start } : { ...canvas, y: start, height: end - start }, view)}>
                <p>{end - start} px</p>
            </div>
        {/each}
    {/if}
</div>

<style>
    .view {
        position: relative;
        margin: 0 auto;
        background-color: black;
        overflow: hidden;
    }

    .area {
        position: absolute;
    }

    /* settings that were not accepted yet have another shape than the picture */
    .picture {
        overflow: hidden;
    }

    .dark {
        background-color: rgb(0 0 0 / 0.7);
    }

    .frame {
        border: 2px solid var(--color);
    }

    .label,
    .width p {
        position: absolute;
        padding: 4px 8px;
        border-radius: 4px;

        font-size: 0.75em;
        font-weight: bold;
        white-space: nowrap;
        overflow: visible;
    }
    .label {
        top: 8px;
        background-color: var(--color);
        color: black;
    }
    .label.first {
        left: 8px;
    }
    .label.middle {
        left: 50%;
        transform: translateX(-50%);
    }
    .label.last {
        right: 8px;
    }
    .column .label {
        left: 8px;
        right: unset;
        transform: none;
    }
    .column .label.middle {
        top: 50%;
        transform: translateY(-50%);
    }
    .column .label.last {
        top: unset;
        bottom: 8px;
    }

    .seam {
        background-color: rgb(255 255 255 / 0.25);
    }
    .width p {
        bottom: 8px;
        left: 50%;
        transform: translateX(-50%);

        background-color: var(--primary-darkest);
        color: var(--text);
    }
    .column .width p {
        bottom: 50%;
        left: unset;
        right: 8px;
        transform: translateY(50%);
    }
</style>
