<script lang="ts">
    import type { ProjectionConfig } from "../../../../types/Projection"
    import { gridCircle, gridColor, gridCrosses, gridLines, gridSquare, type ProjectionPatternId } from "../../../../types/projectionPatterns"

    // A test pattern over the whole canvas: in the picture of the output, and over its previews.
    // The grid is only drawn like this in the previews: on the wall, each projector draws its own (ProjectionRenderer.ts)

    export let pattern: ProjectionPatternId
    export let config: ProjectionConfig

    const SPEED = 900 // canvas px per second: whole pixels in each frame, at 60 and at 30 per second
    const TRAIL = 4.5 // times the bar

    $: ({ canvas, arrangement, projectors } = config)
    $: isRow = arrangement === "row"

    // MOTION: the bar and its trail come in from one side of the canvas, and leave by the other

    $: length = isRow ? canvas.width : canvas.height
    $: bar = gridSquare(canvas)
    $: moving = bar * (1 + TRAIL)
    $: motion = `--size: ${(100 * moving) / length}%;--end: ${(100 * length) / moving}%;--bar: ${100 / (1 + TRAIL)}%;animation-duration: ${(length + moving) / SPEED}s;`

    // GRID

    $: lines = gridLines(canvas)
    $: grid = [...lines.x.map((x) => `M${x} 0V${canvas.height}`), ...lines.y.map((y) => `M0 ${y}H${canvas.width}`)].join("")
    function crossPath(config: ProjectionConfig, index: number): string {
        const { width, height } = config.canvas
        return gridCrosses(config, index)
            .map(({ start, end }) => {
                const middle = (start + end) / 2
                return config.arrangement === "row" ? `M${middle} 0V${height}M${start} ${height / 2}H${end}` : `M0 ${middle}H${width}M${width / 2} ${start}V${end}`
            })
            .join("")
    }
    const cssColor = (index: number) => `rgb(${gridColor(index).map((a) => a * 255)})`
</script>

<div class="pattern {pattern}">
    {#if pattern === "motion"}
        <div class="moving" class:column={!isRow} style={motion}></div>
    {:else if pattern === "grid"}
        <svg viewBox="0 0 {canvas.width} {canvas.height}">
            {#each projectors as { region: { x, y, width, height } }, i}
                {@const circle = gridCircle(config, i)}
                <!-- cut to what the projector covers -->
                <g>
                    <svg {x} {y} {width} {height} viewBox="{x} {y} {width} {height}">
                        <path d={grid} stroke={cssColor(i)} />
                        <path class="cross" d={crossPath(config, i)} stroke={cssColor(i)} />
                        <circle cx={circle.x} cy={circle.y} r={circle.radius} />
                    </svg>
                </g>
            {/each}
        </svg>
    {/if}
</div>

<style>
    .pattern {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background-color: black;
    }
    .white {
        background-color: white;
    }
    .gray {
        background-color: rgb(128 128 128);
    }
    .ramp {
        background-image: linear-gradient(to right, black, white);
    }

    .moving {
        --direction: right;
        position: absolute;
        width: var(--size);
        height: 100%;
        background-image: linear-gradient(to var(--direction), black, #555555 calc(100% - var(--bar)), white calc(100% - var(--bar)));

        animation: across linear infinite;
        will-change: transform;
    }
    .moving.column {
        --direction: bottom;
        width: 100%;
        height: var(--size);
        animation-name: down;
    }
    @keyframes across {
        from {
            transform: translateX(-100%);
        }
        to {
            transform: translateX(var(--end));
        }
    }
    @keyframes down {
        from {
            transform: translateY(-100%);
        }
        to {
            transform: translateY(var(--end));
        }
    }

    svg {
        display: block;
        width: 100%;
        height: 100%;
    }
    /* light adds up, as on the wall */
    g {
        mix-blend-mode: screen;
    }
    path,
    circle {
        fill: none;
        stroke-width: 1px;
        vector-effect: non-scaling-stroke;
    }
    /* three times the others, as on the wall */
    .cross {
        stroke-width: 3px;
    }
    circle {
        stroke: white;
    }
</style>
