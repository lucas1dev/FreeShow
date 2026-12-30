<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import type { Point, ProjectorConfig } from "../../../../types/Projection"
    import { OUTSIDE, meshOf, positionRange, toPixels, warp } from "../../../../types/projectionGeometry"

    // The picture of one projector as a grid, in its place on the projector, which is the dashed frame.
    // Its corners, or the points of its mesh, are dragged here. Drawn in px of the projector.

    export let projector: ProjectorConfig
    export let color: string
    export let mode: "corners" | "mesh"
    /** the corners or the points, 0..1 of the projector */
    export let positions: Point[]
    export let names: string[]
    export let chosen: number

    const dispatch = createEventDispatcher<{ choose: number; move: Point; step: Point; release: null }>()

    const MAX_HEIGHT = 480
    const GRID_CELLS = 16 // along the longest side
    const STEPS = 32 // straight pieces of a curved line
    const VISIBLE = 1 + 2 * OUTSIDE

    $: ({ width, height } = projector.output)
    $: range = positionRange(projector)

    // LINES

    type PicturePoint = [u: number, v: number]

    $: shape = draw(projector, mode)
    function draw(projector: ProjectorConfig, mode: "corners" | "mesh") {
        const { width, height } = projector.output
        const place = warp(projector)
        const steps = projector.mesh ? STEPS : 1 // corners alone keep straight lines straight

        const along = ([u1, v1]: PicturePoint, [u2, v2]: PicturePoint) => Array.from({ length: steps + 1 }, (_, i): PicturePoint => [u1 + ((u2 - u1) * i) / steps, v1 + ((v2 - v1) * i) / steps])
        const path = (points: PicturePoint[]) =>
            points
                .map(([u, v], i) => {
                    const { x, y } = place(u, v)
                    return `${i ? "L" : "M"}${(x * width).toFixed(1)} ${(y * height).toFixed(1)}`
                })
                .join("")

        const { cols, rows } = mode === "mesh" ? meshCells(projector) : squareCells(projector)
        const positions = (cells: number) => Array.from({ length: cells + 1 }, (_, i) => i / cells)
        const radius = 0.35 * Math.min(width, height)
        const angles = positions(64).map((a) => a * 2 * Math.PI)

        return {
            outline: path([...along([0, 0], [1, 0]), ...along([1, 0], [1, 1]), ...along([1, 1], [0, 1]), ...along([0, 1], [0, 0])]),
            grid: [...positions(cols).map((u) => path(along([u, 0], [u, 1]))), ...positions(rows).map((v) => path(along([0, v], [1, v])))].join(""),
            diagonals: path(along([0, 0], [1, 1])) + path(along([1, 0], [0, 1])),
            circle: path(angles.map((a) => [0.5 + (radius * Math.cos(a)) / width, 0.5 + (radius * Math.sin(a)) / height]))
        }
    }

    function meshCells(projector: ProjectorConfig) {
        const { cols, rows } = meshOf(projector)
        return { cols: cols - 1, rows: rows - 1 }
    }
    function squareCells({ output }: ProjectorConfig) {
        const side = Math.max(output.width, output.height) / GRID_CELLS
        return { cols: Math.round(output.width / side), rows: Math.round(output.height / side) }
    }

    // HANDLES

    let viewElement: HTMLElement
    let grabbed: { offset: Point } | null = null

    const percent = (value: number) => `${(100 * (value + OUTSIDE)) / VISIBLE}%`

    /** px of the projector, not rounded */
    function pointerPosition(e: PointerEvent): Point {
        const view = viewElement.getBoundingClientRect()
        return { x: (((e.clientX - view.left) / view.width) * VISIBLE - OUTSIDE) * width, y: (((e.clientY - view.top) / view.height) * VISIBLE - OUTSIDE) * height }
    }

    function grab(e: PointerEvent & { currentTarget: HTMLElement }, index: number) {
        if (e.button || e.ctrlKey) return
        e.currentTarget.setPointerCapture(e.pointerId)
        dispatch("choose", index)

        // keeps the distance to the point, which must not jump to the pointer
        const pointer = pointerPosition(e)
        grabbed = { offset: { x: positions[index].x * width - pointer.x, y: positions[index].y * height - pointer.y } }
    }

    function drag(e: PointerEvent) {
        if (!grabbed) return
        const pointer = pointerPosition(e)
        dispatch("move", { x: pointer.x + grabbed.offset.x, y: pointer.y + grabbed.offset.y })
    }

    function drop() {
        if (!grabbed) return
        grabbed = null
        dispatch("release")
    }

    const directions: { [key: string]: Point } = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 }
    }
    function press(e: KeyboardEvent) {
        const direction = directions[e.key]
        if (!direction || e.ctrlKey || e.metaKey || e.altKey) return

        // the arrow keys also change slides
        e.preventDefault()
        e.stopPropagation()
        const pixels = e.shiftKey ? 10 : 1
        dispatch("step", { x: direction.x * pixels, y: direction.y * pixels })
    }
</script>

<div class="view" style="width: min(100%, {(MAX_HEIGHT * width) / height}px);aspect-ratio: {width} / {height};--color: {color};" bind:this={viewElement}>
    <svg viewBox="{-OUTSIDE * width} {-OUTSIDE * height} {VISIBLE * width} {VISIBLE * height}">
        <path class="picture" d={shape.outline} />
        <rect class="projector" {width} {height} />
        <path class="grid" d={shape.grid} />
        {#if mode === "corners"}<path class="diagonals" d={shape.diagonals} />{/if}
        <path class="circle" d={shape.circle} />
    </svg>

    {#each positions as position, i}
        {@const { x, y } = toPixels(position, projector)}
        <div class="handle" class:chosen={i === chosen} style="left: {percent(position.x)};top: {percent(position.y)};" role="slider" tabindex="0" aria-label={names[i]} aria-valuemin={range.x.min} aria-valuemax={range.x.max} aria-valuenow={x} aria-valuetext="X {x} px, Y {y} px" on:focus={() => dispatch("choose", i)} on:pointerdown={(e) => grab(e, i)} on:pointermove={drag} on:lostpointercapture={drop} on:keydown={press}>
            <div class="knob"></div>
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

    svg {
        position: absolute;
        width: 100%;
        height: 100%;
    }
    path,
    rect {
        fill: none;
        stroke-width: 1px;
        vector-effect: non-scaling-stroke;
    }
    .picture {
        fill: var(--color);
        opacity: 0.12;
    }
    .projector {
        stroke: rgb(255 255 255 / 0.4);
        stroke-dasharray: 4 3;
    }
    .grid {
        stroke: var(--color);
    }
    .diagonals {
        stroke: rgb(255 255 255 / 0.5);
    }
    .circle {
        stroke: white;
        stroke-width: 1.5px;
    }

    .handle {
        position: absolute;
        display: flex;
        align-items: center;
        justify-content: center;
        transform: translate(-50%, -50%);

        width: 24px;
        height: 24px;
        cursor: move;
        touch-action: none;
        outline: none;
    }
    .handle.chosen {
        z-index: 1;
    }
    .knob {
        width: 11px;
        height: 11px;
        border: 2px solid white;
        border-radius: 50%;
        background-color: var(--primary-darkest);
        pointer-events: none;
    }
    .handle:hover .knob {
        width: 14px;
        height: 14px;
    }
    .chosen .knob,
    .handle.chosen:hover .knob {
        width: 16px;
        height: 16px;
        background-color: var(--secondary);
    }
    .handle:focus-visible .knob {
        outline: 3px solid var(--secondary);
        outline-offset: 2px;
    }
</style>
