<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import { BLEND_CURVES, BLEND_RANGES, moveSeamEdge, overlapsInOrder, physicalOverlap, seamCuts, seamEdgeRange, setSeam, type ProjectionConfig } from "../../../../types/Projection"
    import { validProjection } from "../../../../types/projectionGeometry"
    import { outputs, outputState } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { adjustProjection, projectionInUse, projectorLabel } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import InputRow from "../../input/InputRow.svelte"
    import Title from "../../input/Title.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import Tip from "../../main/Tip.svelte"
    import BlendChart from "./BlendChart.svelte"
    import ProjectionSlider from "./ProjectionSlider.svelte"
    import SeamEditor from "./SeamEditor.svelte"
    import UnappliedNotice from "./UnappliedNotice.svelte"
    import UnblendedButton from "./UnblendedButton.svelte"

    export let outputId: string
    export let projection: ProjectionConfig

    const dispatch = createEventDispatcher<{ screens: null; verification: null }>()

    $: config = validProjection(projection)
    $: isOn = !!$outputs[outputId]?.enabled && !!projectionInUse(outputId, $outputState)

    // SEAM

    let selected = 0
    $: index = Math.min(selected, config.seams.length - 1)
    $: seam = config.seams[index]
    $: hasSeam = overlapsInOrder(config, index, index + 1)
    $: cuts = seamCuts(config, index)
    $: names = config.projectors.map((a) => a.name)
    $: seamOptions = config.seams.map((_, i) => ({ value: String(i), label: translateText("projection.seam_between", null, names.slice(i, i + 2)) }))

    // CHANGES

    // everything here is seen on the wall while it changes
    function adjust(change: (config: ProjectionConfig) => ProjectionConfig) {
        adjustProjection(outputId, (saved) => change(validProjection(saved)))
    }

    const moveTo = (edge: "start" | "end", position: number) => adjust((a) => moveSeamEdge(a, index, edge, position))
    const moveBy = (edge: "start" | "end", pixels: number) => adjust((a) => moveSeamEdge(a, index, edge, a.seams[index][edge] + pixels))

    function setBrightness(id: string, brightness: number) {
        adjust((a) => ({ ...a, projectors: a.projectors.map((projector) => (projector.id === id ? { ...projector, brightness } : projector)) }))
    }

    const curves = BLEND_CURVES.map((value) => ({ value, label: translateText(`projection.curve_${value}`) }))
    const { gamma, blackLevel, brightness } = BLEND_RANGES
    const percent = () => "%"
</script>

{#if config.seams.length > 1}
    <div class="seams">
        <MaterialDropdown label="projection.seam" value={String(index)} options={seamOptions} on:change={(e) => (selected = Number(e.detail))} />
    </div>
{/if}

{#if hasSeam}
    <SeamEditor {outputId} {config} {index} on:move={(e) => moveTo(e.detail.edge, e.detail.to)} on:step={(e) => moveBy(e.detail.edge, e.detail.by)} />

    <div class="info">
        <b>{translateText("projection.cuts", null, [names[index], String(cuts.before), names[index + 1], String(cuts.after)])}</b>
        <span>{translateText("projection.drag_handles")}</span>
    </div>

    <div class="columns">
        <BlendChart {config} {index} />

        <div>
            <InputRow>
                <MaterialNumberInput label="projection.start (px)" value={seam.start} {...seamEdgeRange(config, index, "start")} maxDecimals={0} on:change={(e) => moveTo("start", e.detail)} />
                <MaterialNumberInput label="projection.end (px)" value={seam.end} {...seamEdgeRange(config, index, "end")} maxDecimals={0} on:change={(e) => moveTo("end", e.detail)} />
            </InputRow>
            <MaterialDropdown label="projection.curve" value={config.curve} options={curves} on:change={(e) => adjust((a) => ({ ...a, curve: e.detail }))} />
            <ProjectionSlider indent="33%" label="projection.gamma" value={config.gamma} {...gamma} step={0.05} on:change={(e) => adjust((a) => ({ ...a, gamma: e.detail }))} />
            <ProjectionSlider indent="33%" label="projection.black_level" value={config.blackLevel * 100} min={blackLevel.min * 100} max={blackLevel.max * 100} maxDecimals={1} suffix={percent} on:change={(e) => adjust((a) => ({ ...a, blackLevel: e.detail / 100 }))} />
        </div>
    </div>

    <Title label="projection.brightness" icon="gradient" />
    <div class="projectors">
        {#each config.projectors as projector, i (projector.id)}
            <ProjectionSlider indent="33%" label={projectorLabel(config, i)} value={projector.brightness * 100} min={brightness.min * 100} max={brightness.max * 100} maxDecimals={0} suffix={percent} on:change={(e) => setBrightness(projector.id, e.detail / 100)} />
        {/each}
    </div>

    <div class="tip">
        <Tip value="projection.blend_tip" />
    </div>
{:else}
    <div class="noSeam">
        <p>{translateText("projection.no_seam", null, names.slice(index, index + 2))}</p>
        <MaterialButton variant="outlined" icon="back" on:click={() => dispatch("screens")}>
            <T id="projection.go_to_screens" />
        </MaterialButton>
    </div>
{/if}

<UnappliedNotice {outputId} {projection} />

<div class="buttons">
    {#if hasSeam}
        <MaterialButton variant="outlined" icon="reset" on:click={() => adjust((a) => setSeam(a, index, physicalOverlap(a, index)))}>
            <T id="actions.reset" />
        </MaterialButton>
        <UnblendedButton {outputId} disabled={!isOn} />
    {/if}
    <MaterialButton variant="contained" style="margin-inline-start: auto;" on:click={() => dispatch("verification")}>
        <T id="projection.next_verification" />
    </MaterialButton>
</div>

<style>
    .seams {
        margin-bottom: 15px;
    }

    .info {
        display: flex;
        justify-content: space-between;
        gap: 20px;

        margin: 15px 0;
        font-size: 0.8em;
    }
    .info span {
        opacity: 0.7;
        text-align: end;
    }

    .columns {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
    }

    .projectors {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    }
    .projectors > :global(:not(:first-child)) {
        border-left: 1px solid var(--primary-lighter);
    }

    .tip {
        display: flex;
        margin-top: 15px;
    }

    .buttons {
        display: flex;
        gap: 8px;
        margin: 15px 0;
    }

    .noSeam {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 15px;

        padding: 15px;
        background-color: var(--primary-darkest);
        border-inline-start: 3px solid #e0bc50;
    }
    .noSeam p {
        font-size: 0.9em;
        white-space: normal;
    }
</style>
