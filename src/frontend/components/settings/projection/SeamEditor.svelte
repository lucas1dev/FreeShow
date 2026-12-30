<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { physicalOverlap, seamCuts, seamEdgeRange, type ProjectionConfig } from "../../../../types/Projection"
    import { translateText } from "../../../utils/language"
    import { PROJECTOR_COLORS } from "../../helpers/projection"
    import PreviewOutput from "../../output/preview/PreviewOutput.svelte"

    // One seam, enlarged, over what the output shows. Its start and end are dragged here.
    // Everything is placed in virtual canvas pixels along the arrangement axis: to the right, or down in a column.

    export let outputId: string
    export let config: ProjectionConfig
    export let index: number

    type Edge = "start" | "end"
    const edges: Edge[] = ["start", "end"]
    const dispatch = createEventDispatcher<{ move: { edge: Edge; to: number }; step: { edge: Edge; by: number } }>()

    // px around a line where it can be grabbed; toward the other handle, only halfway, so that both can always be reached
    const GRAB = 12
    // a very small overlap is not enlarged further than this
    const MIN_LENGTH = 200
    // the frames come at the size they are drawn, for every preview of this output: the whole canvas enlarged would be too much
    const MAX_FRAME_WIDTH = 2560

    let viewWidth = 0
    $: isRow = config.arrangement === "row"
    $: viewHeight = isRow ? 150 : 300

    $: overlap = physicalOverlap(config, index)
    $: seam = config.seams[index]
    $: cuts = seamCuts(config, index)
    $: names = config.projectors.map((a) => a.name)

    // VIEW

    $: view = getView(overlap, isRow)
    function getView({ start, end }: typeof overlap, isRow: boolean) {
        const length = end - start
        const margin = Math.max(isRow ? length : length / 2, (MIN_LENGTH - length) / 2)
        return { start: start - margin, length: length + margin * 2 }
    }

    $: scale = (isRow ? viewWidth : viewHeight) / view.length
    $: maxWidth = isRow ? "100%" : `min(100%, ${config.canvas.width * scale}px)`
    $: picture = getPicture(config, view.start, scale, viewWidth, viewHeight)
    function getPicture({ canvas, arrangement }: ProjectionConfig, start: number, scale: number, viewWidth: number, viewHeight: number): string {
        const width = canvas.width * scale
        const height = canvas.height * scale
        const drawnWidth = Math.min(width, canvas.width / window.devicePixelRatio, MAX_FRAME_WIDTH / window.devicePixelRatio)

        const x = arrangement === "row" ? -start * scale : (viewWidth - width) / 2
        const y = arrangement === "row" ? (viewHeight - height) / 2 : -start * scale
        return `width: ${drawnWidth}px;height: ${(drawnWidth * height) / width}px;transform: translate(${x}px, ${y}px) scale(${width / drawnWidth});`
    }

    /** the part of the view from one position to another */
    function place(start: number, end: number, { view, isRow }: { view: { start: number; length: number }; isRow: boolean }): string {
        const from = (100 * (start - view.start)) / view.length
        const size = (100 * (end - start)) / view.length
        return isRow ? `left: ${from}%;width: ${size}%;` : `top: ${from}%;height: ${size}%;`
    }
    $: at = { view, isRow }

    // HANDLES

    let viewElement: HTMLElement
    let grabbed: { edge: Edge; offset: number } | null = null

    function pointerPosition(e: PointerEvent): number {
        const { left, top, width, height } = viewElement.getBoundingClientRect()
        return view.start + (view.length * (isRow ? e.clientX - left : e.clientY - top)) / (isRow ? width : height)
    }

    function grab(e: PointerEvent & { currentTarget: HTMLElement }, edge: Edge) {
        if (e.button || e.ctrlKey) return
        e.currentTarget.setPointerCapture(e.pointerId)
        // keeps the distance to the line, which must not jump to the pointer
        grabbed = { edge, offset: seam[edge] - pointerPosition(e) }
    }

    function drag(e: PointerEvent) {
        if (grabbed) dispatch("move", { edge: grabbed.edge, to: pointerPosition(e) + grabbed.offset })
    }

    const directions: { [key: string]: { row: number; column: number } } = {
        ArrowLeft: { row: -1, column: -1 },
        ArrowRight: { row: 1, column: 1 },
        ArrowUp: { row: 1, column: -1 },
        ArrowDown: { row: -1, column: 1 }
    }
    function press(e: KeyboardEvent, edge: Edge) {
        const direction = directions[e.key]?.[config.arrangement]
        if (!direction || e.ctrlKey || e.metaKey || e.altKey) return

        // the arrow keys also change slides
        e.preventDefault()
        e.stopPropagation()
        dispatch("step", { edge, by: direction * (e.shiftKey ? 10 : 1) })
    }
</script>

<div class="view" class:column={!isRow} style="height: {viewHeight}px;width: {maxWidth};" bind:clientWidth={viewWidth} bind:this={viewElement}>
    {#if viewWidth}
        <div class="picture" style={picture}>
            <PreviewOutput {outputId} disableTransitions />
        </div>
    {/if}

    <div class="area seam" style={place(seam.start, seam.end, at)}></div>
    <div class="area cut" style="{place(overlap.start, seam.start, at)}--color: {PROJECTOR_COLORS[index + 1]};">
        {#if cuts.after}<p>{cuts.after} px</p>{/if}
    </div>
    <div class="area cut" style="{place(seam.end, overlap.end, at)}--color: {PROJECTOR_COLORS[index]};">
        {#if cuts.before}<p>{cuts.before} px</p>{/if}
    </div>

    <div class="area limit" style="{place(overlap.start, overlap.start, at)}--color: {PROJECTOR_COLORS[index + 1]};">
        <p class="before">{translateText("projection.projector_starts", null, [names[index + 1]])}</p>
    </div>
    <div class="area limit" style="{place(overlap.end, overlap.end, at)}--color: {PROJECTOR_COLORS[index]};">
        <p class="after">{translateText("projection.projector_ends", null, [names[index]])}</p>
    </div>

    {#each edges as edge}
        {@const { min, max } = seamEdgeRange(config, index, edge)}
        <div
            class="area handle {edge}"
            class:grabbed={grabbed?.edge === edge}
            style="{place(seam[edge], seam[edge], at)}--inside: {Math.min(GRAB, (scale * (seam.end - seam.start)) / 2)}px;--outside: {GRAB}px;"
            role="slider"
            tabindex="0"
            aria-label={translateText(`projection.seam_${edge}`)}
            aria-orientation={isRow ? "horizontal" : "vertical"}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={seam[edge]}
            aria-valuetext="{seam[edge]} px"
            on:pointerdown={(e) => grab(e, edge)}
            on:pointermove={drag}
            on:lostpointercapture={() => (grabbed = null)}
            on:keydown={(e) => press(e, edge)}
        >
            <div class="line"><div class="knob"></div></div>
        </div>
    {/each}
</div>

<style>
    .view {
        position: relative;
        margin: 0 auto;
        border-radius: 4px;
        background-color: black;
        overflow: hidden;
        user-select: none;
    }

    .picture {
        position: absolute;
        top: 0;
        left: 0;
        transform-origin: 0 0;
        pointer-events: none;
    }

    .area {
        position: absolute;
        top: 0;
        height: 100%;
        pointer-events: none;
    }
    .column .area {
        top: unset;
        left: 0;
        width: 100%;
        height: unset;
    }

    .area p {
        position: absolute;
        font-size: 0.75em;
        font-weight: bold;
        white-space: nowrap;
        overflow: visible;
    }

    .seam {
        background-color: rgb(255 255 255 / 0.25);
    }

    .cut::before {
        content: "";
        position: absolute;
        inset: 0;
        background-color: var(--color);
        opacity: 0.6;
    }
    .cut p {
        bottom: 8px;
        left: 50%;
        transform: translateX(-50%);
        color: white;
        text-shadow: 0 0 3px black;
    }
    .column .cut p {
        bottom: 50%;
        left: unset;
        right: 10px;
        transform: translateY(50%);
    }

    .limit::before {
        content: "";
        position: absolute;
        inset: 0 -1px;
        background-color: var(--color);
    }
    .column .limit::before {
        inset: -1px 0;
    }
    .limit p {
        top: 10px;
        padding: 4px 8px;
        border-radius: 4px;
        background-color: var(--color);
        color: black;
    }
    .limit .before {
        right: 8px;
    }
    .limit .after {
        left: 8px;
    }
    .column .limit p {
        top: unset;
        left: 10px;
        right: unset;
    }
    .column .limit .before {
        bottom: 8px;
    }
    .column .limit .after {
        top: 8px;
    }

    .handle {
        pointer-events: auto;
        cursor: ew-resize;
        touch-action: none;
        outline: none;
    }
    .column .handle {
        cursor: ns-resize;
    }
    .handle::before {
        content: "";
        position: absolute;
        inset: 0 calc(-1 * var(--inside)) 0 calc(-1 * var(--outside));
    }
    .handle.end::before {
        inset: 0 calc(-1 * var(--outside)) 0 calc(-1 * var(--inside));
    }
    .column .handle::before {
        inset: calc(-1 * var(--outside)) 0 calc(-1 * var(--inside));
    }
    .column .handle.end::before {
        inset: calc(-1 * var(--inside)) 0 calc(-1 * var(--outside));
    }
    .line {
        position: absolute;
        inset: 0 -1px;
        background-color: white;
        pointer-events: none;
    }
    .column .line {
        inset: -1px 0;
    }
    .knob {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);

        width: 14px;
        height: 14px;
        border: 2px solid white;
        border-radius: 50%;
        background-color: var(--secondary);
    }
    .handle:hover .knob,
    .handle.grabbed .knob {
        width: 18px;
        height: 18px;
    }
    .handle:focus-visible .knob {
        outline: 3px solid var(--secondary);
        outline-offset: 2px;
    }
</style>
