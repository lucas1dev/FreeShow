<script lang="ts">
    import { MAX_CANVAS, MAX_PROJECTORS, MIN_PROJECTORS, MIN_REGION, MIN_SEAM, applyLayout, axis, blockingIssues, isAutoLayout, physicalOverlap, projectionIssues, setRegion, setScreen, type ProjectionConfig, type ProjectorConfig } from "../../../../types/Projection"
    import { outputs, outputState, projectionDisplays } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { confirmCustom } from "../../../utils/popup"
    import { toggleOutputs } from "../../helpers/output"
    import { applyProjection, displayDetails, hasUnappliedChanges, identifyDisplays, issueText, projectionInUse, projectorLabel, saveProjection, sharedDisplayWarnings, sizeLabel, startProjection, visibleSeams } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import InputRow from "../../input/InputRow.svelte"
    import Title from "../../input/Title.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import ProjectionPreview from "./ProjectionPreview.svelte"

    export let outputId: string
    export let projection: ProjectionConfig

    $: enabled = !!$outputs[outputId]?.enabled
    $: inUse = enabled ? projectionInUse(outputId, $outputState) : null

    $: displays = $projectionDisplays?.displays || []
    $: issues = $projectionDisplays ? projectionIssues(projection, $projectionDisplays) : []
    $: isReady = !!$projectionDisplays && !blockingIssues(issues).length

    $: ({ start, size, cross, crossSize } = axis(projection))
    $: isManual = projection.layout === "manual"
    $: projectorLength = projection.projectors[0].output[size]
    $: overlaps = projection.seams.map((_, i) => physicalOverlap(projection, i))

    // HINT

    $: hint = getHint(projection)
    function getHint(projection: ProjectionConfig): string {
        const { canvas, projectors } = projection
        // the canvas can be 1 px smaller, because its size is even
        const larger = projectors.filter((a) => a.region[crossSize] > canvas[crossSize] + 1).map((a) => a.name)
        if (larger.length) return translateText(cross === "y" ? "projection.unused_height" : "projection.unused_width", null, [larger.join(", ")])

        const center = canvas[size] / 2
        return visibleSeams(projection).some((a) => a.start <= center && a.end >= center) ? translateText("projection.seam_at_center") : ""
    }

    // LAYOUT

    const arrangements = [
        { value: "row", label: translateText("projection.row") },
        { value: "column", label: translateText("projection.column") }
    ]

    // shows the inputs again with the values in use, when a change is given up
    let resetInputs = 0

    /** an empty patch goes back to the automatic layout */
    async function changeLayout(patch: Parameters<typeof applyLayout>[1]) {
        const current = { arrangement: projection.arrangement, overlap: projection.overlap, count: projection.projectors.length }
        const keys = Object.keys(patch)
        if (keys.length && keys.every((key) => patch[key] === current[key])) return

        if (isManual && !isAutoLayout(projection) && !(await confirmCustom(translateText("projection.reset_layout")))) {
            resetInputs++
            return
        }
        saveProjection(outputId, applyLayout(projection, patch))
    }

    function adjustEach(state: boolean) {
        if (state) saveProjection(outputId, { ...projection, layout: "manual" })
        else changeLayout({})
    }

    function changeRegion({ id, region }: ProjectorConfig, value: { start?: number; size?: number }) {
        saveProjection(outputId, setRegion(projection, id, { start: region[start], size: region[size], ...value }))
    }

    // DISPLAYS

    function displayOptions({ screen }: ProjectorConfig, connected: typeof displays) {
        const options = connected.map((a, i) => ({ value: a.id, label: displayDetails(a, i, "name") }))
        if (screen && !connected.some((a) => a.id === screen.id)) options.push({ value: screen.id, label: `${screen.label} · ${translateText("projection.not_connected")}` })
        return options
    }

    function changeDisplay({ id, screen }: ProjectorConfig, displayId: string) {
        const display = displays.find((a) => a.id === displayId)
        if (display && display.id !== screen?.id) saveProjection(outputId, setScreen(projection, id, display))
    }
</script>

<ProjectionPreview {outputId} {projection} />

<div class="info">
    <b>{translateText("projection.canvas", null, [sizeLabel(projection.canvas)])}</b>
    <span>{hint}</span>
</div>

{#key resetInputs}
    <InputRow>
        <MaterialDropdown label="projection.arrangement" value={projection.arrangement} options={arrangements} on:change={(e) => changeLayout({ arrangement: e.detail })} />
        <div class="slider">
            <MaterialNumberInput label="projection.projectors" value={projection.projectors.length} min={MIN_PROJECTORS} max={MAX_PROJECTORS} maxDecimals={0} on:change={(e) => changeLayout({ count: e.detail })} showSlider applyOnRelease />
        </div>
        {#if isManual}
            <MaterialTextInput label="projection.overlap_calculated" value="{overlaps.map((a) => Math.max(0, a.end - a.start)).join(' · ')} px" disabled />
        {:else}
            <div class="slider">
                <MaterialNumberInput label="projection.overlap (px)" value={projection.overlap} min={MIN_SEAM} max={Math.floor(projectorLength / 2)} maxDecimals={0} suffix={(value) => `· ${Math.round((100 * value) / projectorLength)}%`} on:change={(e) => changeLayout({ overlap: e.detail })} showSlider applyOnRelease />
            </div>
        {/if}
    </InputRow>

    <Title label="projection.projectors" icon="hdmi" />

    <MaterialToggleSwitch label="projection.adjust_each" checked={isManual} on:change={(e) => adjustEach(e.detail)} />
{/key}

<div class="projectors" class:manual={isManual}>
    {#each projection.projectors as projector, i (projector.id)}
        <div class="projector">
            <InputRow>
                <MaterialDropdown style={isManual ? "flex: 2.4;" : ""} label={projectorLabel(projection, i)} value={projector.screen?.id || ""} options={displayOptions(projector, displays)} on:change={(e) => changeDisplay(projector, e.detail)} />
                {#if isManual}
                    <MaterialNumberInput style="flex: 1;" label="projection.start (px)" value={projector.region[start]} max={MAX_CANVAS - projector.region[size]} maxDecimals={0} on:change={(e) => changeRegion(projector, { start: e.detail })} applyOnRelease />
                    <MaterialNumberInput style="flex: 1;" label="edit.{size} (px)" value={projector.region[size]} min={MIN_REGION} max={MAX_CANVAS - projector.region[start]} maxDecimals={0} on:change={(e) => changeRegion(projector, { size: e.detail })} applyOnRelease />
                {/if}
            </InputRow>

            {#each issues.filter((a) => a.projectorId === projector.id) as { code }}
                <p class="issue" class:warning={!blockingIssues([{ code, projectorId: projector.id }]).length}>{issueText(code)}</p>
            {/each}
            {#each sharedDisplayWarnings(outputId, projector, $outputs, displays) as warning}
                <p class="issue warning">{warning}</p>
            {/each}
        </div>
    {/each}
</div>

{#if hasUnappliedChanges(projection, inUse)}
    <div class="unapplied">
        <p>{translateText("projection.unapplied")}</p>
        <MaterialButton variant="outlined" icon="check" disabled={!isReady} on:click={() => applyProjection(outputId)}>
            <T id="projection.apply" />
        </MaterialButton>
    </div>
{/if}

<div class="buttons">
    <MaterialButton variant="outlined" icon="screen" on:click={identifyDisplays}>
        <T id="settings.identify_screens" />
    </MaterialButton>

    {#if inUse}
        <MaterialButton variant="contained" icon="stop" on:click={() => toggleOutputs([outputId], { state: false })}>
            <T id="projection.turn_off" />
        </MaterialButton>
    {:else}
        <MaterialButton variant="contained" icon="play" disabled={!enabled || !isReady} on:click={() => startProjection(outputId, projection)}>
            <T id="projection.turn_on" />
        </MaterialButton>
    {/if}
</div>

<style>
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

    /* the slider is always visible, after the number */
    .slider {
        width: 100%;
    }
    .slider:not(:first-child) {
        border-left: 1px solid var(--primary-lighter);
    }
    .slider :global(.slider-wrapper) {
        opacity: 1;
        padding-left: 50%;
    }

    .projectors {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;

        margin-top: 15px;
    }
    .projectors.manual {
        grid-auto-flow: row;
    }
    .projector {
        min-width: 0;
    }
    .projectors:not(.manual) .projector:not(:first-child) {
        border-left: 1px solid var(--primary-lighter);
    }

    .issue {
        padding: 6px 0.75rem;
        font-size: 0.8em;
        white-space: normal;
        color: #ff8080;
    }
    .issue.warning {
        color: #e0bc50;
    }

    .unapplied {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 20px;

        margin-top: 15px;
        padding: 8px 8px 8px 0.75rem;
        background-color: var(--primary-darkest);
        border-inline-start: 3px solid #e0bc50;
    }
    .unapplied p {
        font-size: 0.9em;
        white-space: normal;
    }

    .buttons {
        display: flex;
        justify-content: space-between;
        margin: 15px 0;
    }
</style>
