<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import type { ProjectionConfig } from "../../../../types/Projection"
    import { PROJECTION_PATTERNS, type ProjectionPatternId } from "../../../../types/projectionPatterns"
    import { outputs, outputState } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { projectionInUse } from "../../helpers/projection"
    import { CHECKS, checkFor, passCheck, patternOfCheck, projectionView, setPattern, type CheckId } from "../../helpers/projectionPatterns"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import Title from "../../input/Title.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import UnappliedNotice from "./UnappliedNotice.svelte"

    // What to look for on the wall, each with its test pattern

    export let outputId: string
    export let projection: ProjectionConfig

    const dispatch = createEventDispatcher<{ blending: null }>()

    $: inUse = $outputs[outputId]?.enabled ? projectionInUse(outputId, $outputState) : null
    $: onAir = inUse?.pattern || null

    // the first two have the names of their steps
    const checkNames: { [id in CheckId]: string } = { geometry: "step_geometry", blending: "step_blending", black_level: "check_black_level", sync: "check_sync", text: "check_text" }

    function choosePattern(pattern: ProjectionPatternId) {
        if (pattern === onAir) return setPattern(outputId, null)
        projectionView.update((a) => ({ ...a, check: checkFor(pattern) }))
        setPattern(outputId, pattern)
    }

    function chooseCheck(check: CheckId) {
        projectionView.update((a) => ({ ...a, check }))
        setPattern(outputId, patternOfCheck(check))
    }

    function pass() {
        projectionView.update(passCheck)
        setPattern(outputId, patternOfCheck($projectionView.check))
    }
</script>

<Title label="projection.test_pattern" icon="grid" />

{#if !inUse}
    <p class="off">{translateText("projection.pattern_needs_projectors")}</p>
{/if}

<div class="tiles">
    {#each PROJECTION_PATTERNS as pattern}
        <MaterialButton class="tile" style="flex-direction: column;align-items: stretch;gap: 6px;padding: 0;" aria-pressed={pattern === onAir} disabled={!inUse} on:click={() => choosePattern(pattern)}>
            <span class="picture {pattern}" class:active={pattern === onAir}>
                {#if pattern === "grid"}
                    <svg viewBox="0 0 118 66">
                        <path d="M15.5 0V66M30.5 0V66M45.5 0V66M60.5 0V66M75.5 0V66M90.5 0V66M105.5 0V66M0 17.5H118M0 33.5H118M0 49.5H118" />
                        <circle cx="59" cy="33" r="24" />
                    </svg>
                {/if}
            </span>
            <span class="name" class:active={pattern === onAir}><T id="projection.pattern_{pattern}" /></span>
        </MaterialButton>
    {/each}
</div>

<Title label="projection.check_on_wall" icon="check" />

<div class="checks">
    {#each CHECKS as { id }, i}
        {@const isCurrent = id === $projectionView.check}
        {@const isPassed = $projectionView.passed.includes(id)}
        <div class="check" class:current={isCurrent}>
            <MaterialButton style="flex: 1;justify-content: flex-start;gap: 12px;padding: 8px 12px;font-weight: normal;text-align: start;" aria-current={isCurrent ? "step" : undefined} disabled={!inUse} on:click={() => chooseCheck(id)}>
                <span class="number" class:isPassed>
                    {#if isPassed}<Icon id="check" size={0.9} white />{:else}{i + 1}{/if}
                </span>
                <span class="text">
                    <b><T id="projection.{checkNames[id]}" /></b>
                    <span class="hint"><T id="projection.check_{id}_hint" /></span>
                </span>
            </MaterialButton>

            {#if isCurrent}
                <MaterialButton variant="outlined" icon="check" style="margin: 0 12px;" small disabled={!inUse} on:click={pass}>
                    <T id="projection.checked" />
                </MaterialButton>
            {/if}
        </div>
    {/each}
</div>

<UnappliedNotice {outputId} {projection} />

<div class="buttons">
    <MaterialButton variant="outlined" icon="back" on:click={() => dispatch("blending")}>
        <T id="projection.back_to_blending" />
    </MaterialButton>
</div>

<style>
    .off {
        margin-bottom: 12px;
        font-size: 0.8em;
        opacity: 0.7;
        white-space: normal;
    }

    .tiles {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
        gap: 16px;
    }

    .picture {
        display: block;
        aspect-ratio: 118 / 66;
        border: 1px solid var(--primary-lighter);
        border-radius: 4px;
        background-color: black;
        overflow: hidden;
    }
    .picture.active {
        border: 2px solid var(--secondary);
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
    .motion {
        background-image: linear-gradient(to right, black 10%, #555555 45%, white 45%, white 54%, black 54%);
    }

    svg {
        display: block;
        width: 100%;
        height: 100%;
        fill: none;
    }
    path {
        stroke: #1fb6d9;
    }
    circle {
        stroke: white;
        stroke-width: 1.2px;
    }

    .name {
        font-size: 0.85em;
        font-weight: normal;
        text-align: start;
        opacity: 0.7;
    }
    .name.active {
        opacity: 1;
    }

    .check {
        display: flex;
        align-items: center;
        border-radius: 4px;
    }
    .check.current {
        background-color: var(--primary-darkest);
    }

    .number {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;

        width: 22px;
        height: 22px;
        border-radius: 50%;
        background-color: var(--primary-lighter);

        font-size: 0.85em;
        font-weight: bold;
    }
    .current .number {
        background-color: var(--secondary);
        color: var(--secondary-text);
    }
    .number.isPassed {
        background-color: var(--connected);
    }

    .text {
        display: flex;
        flex-direction: column;
        gap: 2px;
        white-space: normal;
    }
    .text b {
        font-weight: 500;
    }
    .check:not(.current) .number:not(.isPassed) + .text b {
        opacity: 0.7;
    }
    .hint {
        font-size: 0.85em;
        opacity: 0.7;
    }

    .buttons {
        display: flex;
        margin: 15px 0;
    }
</style>
