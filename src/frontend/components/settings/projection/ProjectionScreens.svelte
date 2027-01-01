<script lang="ts">
    import { MAX_CANVAS, MAX_PROJECTORS, MIN_PROJECTORS, MIN_REGION, MIN_SEAM, applyLayout, axis, blockingIssues, displayShortage, isAutoLayout, physicalOverlap, projectionIssues, setRegion, type ProjectionConfig, type ProjectorConfig } from "../../../../types/Projection"
    import { chooseDisplay, connectedDisplay, reconnects } from "../../../../types/projectionDisplays"
    import { lostAdjustments } from "../../../../types/projectionGeometry"
    import { os, outputs, outputState, projectionDisplays } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { confirmCustom } from "../../../utils/popup"
    import { toggleOutputs } from "../../helpers/output"
    import { displayDetails, identifyDisplays, issueText, projectionInUse, projectorLabel, saveProjection, sharedDisplayWarnings, sizeLabel, startProjection, visibleSeams } from "../../helpers/projection"
    import { canTurnOn, lostProjectors, retryProjectors } from "../../helpers/projectionRecovery"
    import T from "../../helpers/T.svelte"
    import InputRow from "../../input/InputRow.svelte"
    import Title from "../../input/Title.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialTextInput from "../../inputs/MaterialTextInput.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import ProjectionNotice from "./ProjectionNotice.svelte"
    import ProjectionPreview from "./ProjectionPreview.svelte"
    import ProjectionSlider from "./ProjectionSlider.svelte"
    import UnappliedNotice from "./UnappliedNotice.svelte"

    export let outputId: string
    export let projection: ProjectionConfig

    $: enabled = !!$outputs[outputId]?.enabled
    $: state = enabled ? $outputState.find((a) => a.id === outputId) : null
    $: isOn = !!state && (!!projectionInUse(outputId, $outputState) || !!state.waiting)
    // while it waits for the first one, there is nothing to try
    $: canRetry = isOn && !state?.waiting && lostProjectors(projection, state, $projectionDisplays).length > 0

    $: displays = $projectionDisplays?.displays || []
    $: issues = $projectionDisplays ? projectionIssues(projection, $projectionDisplays) : []
    $: isReady = canTurnOn(projection, $projectionDisplays)
    $: cannotDraw = $projectionDisplays?.cannotDraw
    $: shortage = getShortage(projection, $projectionDisplays)

    $: ({ start, size, cross, crossSize } = axis(projection))
    $: isManual = projection.layout === "manual"
    $: projectorLength = projection.projectors[0].output[size]
    $: overlaps = projection.seams.map((_, i) => physicalOverlap(projection, i))
    $: overlapShare = (overlap: number) => ` · ${Math.round((100 * overlap) / projectorLength)}%`

    // THIS COMPUTER

    function getShortage(projection: ProjectionConfig, environment: typeof $projectionDisplays): { title: string; text: string } | null {
        const shortage = environment && displayShortage(projection, environment)
        if (!shortage) return null

        const { needed, connected } = shortage
        const limit = environment.maxDisplays
        // no cable or adapter would help
        const isPastLimit = !!limit && needed > limit
        const counts = [projection.projectors.length, needed, connected].map(String)
        return {
            title: isPastLimit ? translateText("projection.display_limit", null, [String(limit)]) : translateText("projection.not_enough_displays"), //
            text: translateText(`projection.${isPastLimit ? "display_limit" : "not_enough_displays"}_tip`, null, counts)
        }
    }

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

        const losses = lossesOf(patch)
        if (losses.length && !(await confirmCustom([...losses, translateText("projection.confirm_loss")].join("<br>")))) {
            resetInputs++
            return
        }
        saveProjection(outputId, applyLayout(projection, patch))
    }

    function lossesOf(patch: Parameters<typeof applyLayout>[1]): string[] {
        const { seams, projectors } = lostAdjustments(projection, patch)
        return [
            isManual && !isAutoLayout(projection) ? translateText("projection.reset_layout") : "", //
            seams ? translateText("projection.lose_seams") : "",
            projectors.length ? translateText("projection.lose_projectors", null, [projectors.join(", ")]) : ""
        ].filter(Boolean)
    }

    function adjustEach(state: boolean) {
        if (state) saveProjection(outputId, { ...projection, layout: "manual" })
        else changeLayout({})
    }

    function changeRegion({ id, region }: ProjectorConfig, value: { start?: number; size?: number }) {
        saveProjection(outputId, setRegion(projection, id, { start: region[start], size: region[size], ...value }))
    }

    // DISPLAYS

    // its id may belong to another display now
    const NOT_CONNECTED = "not_connected"

    function displayOptions({ screen }: ProjectorConfig, connected: typeof displays) {
        const options = connected.map((a, i) => ({ value: a.id, label: displayDetails(a, i, "name") }))
        if (screen && !connectedDisplay(screen, connected)) options.push({ value: NOT_CONNECTED, label: `${screen.label} · ${translateText("projection.not_connected")}` })
        return options
    }

    function selectedDisplay({ screen }: ProjectorConfig, connected: typeof displays): string {
        return connectedDisplay(screen, connected)?.id || (screen ? NOT_CONNECTED : "")
    }

    function changeDisplay({ id, screen }: ProjectorConfig, displayId: string) {
        const display = displays.find((a) => a.id === displayId)
        if (display && display.id !== connectedDisplay(screen, displays)?.id) saveProjection(outputId, chooseDisplay(projection, id, display, displays))
    }

    // LOST

    $: count = projection.projectors.length > 2 ? "_many" : ""
    $: lossOptions = (["keep", "fit"] as const).map((value) => ({ value, label: translateText(`projection.on_lost_${value}${count}`) }))
</script>

{#if cannotDraw}
    <ProjectionNotice type="warning" title={translateText("projection.cannot_draw")} text={translateText(`projection.cannot_draw_${cannotDraw}`)} />
{/if}

<ProjectionPreview {outputId} {projection} />

<div class="info">
    <b>{translateText("projection.canvas", null, [sizeLabel(projection.canvas)])}</b>
    <span>{hint}</span>
</div>

{#key resetInputs}
    <InputRow>
        <MaterialDropdown label="projection.arrangement" value={projection.arrangement} options={arrangements} on:change={(e) => changeLayout({ arrangement: e.detail })} />
        <ProjectionSlider label="projection.projectors" value={projection.projectors.length} min={MIN_PROJECTORS} max={MAX_PROJECTORS} maxDecimals={0} on:change={(e) => changeLayout({ count: e.detail })} applyOnRelease />
        {#if isManual}
            <MaterialTextInput label="projection.overlap_calculated" value="{overlaps.map((a) => Math.max(0, a.end - a.start)).join(' · ')} px" disabled />
        {:else}
            <ProjectionSlider label="projection.overlap (px)" value={projection.overlap} min={MIN_SEAM} max={Math.floor(projectorLength / 2)} maxDecimals={0} suffix={overlapShare} on:change={(e) => changeLayout({ overlap: e.detail })} applyOnRelease />
        {/if}
    </InputRow>

    <Title label="projection.projectors" icon="hdmi" />

    <MaterialToggleSwitch label="projection.adjust_each" checked={isManual} on:change={(e) => adjustEach(e.detail)} />
{/key}

<div class="projectors" class:manual={isManual}>
    {#each projection.projectors as projector, i (projector.id)}
        <div class="projector">
            <InputRow>
                <MaterialDropdown style={isManual ? "flex: 2.4;" : ""} label={projectorLabel(projection, i)} value={selectedDisplay(projector, displays)} options={displayOptions(projector, displays)} on:change={(e) => changeDisplay(projector, e.detail)} />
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

{#if shortage}
    <ProjectionNotice {...shortage} />
{/if}
{#if $os.wayland}
    <ProjectionNotice type="warning" title={translateText("projection.wayland")} text={translateText("projection.wayland_tip")} />
{/if}

<InputRow style="margin-top: 15px;">
    <MaterialDropdown label="projection.on_lost" value={projection.onLost} options={lossOptions} on:change={(e) => saveProjection(outputId, { ...projection, onLost: e.detail })} />
    <MaterialToggleSwitch label="projection.reconnect" checked={reconnects(projection)} on:change={(e) => saveProjection(outputId, { ...projection, reconnect: e.detail ? undefined : false })} />
</InputRow>

<UnappliedNotice {outputId} {projection} />

<div class="buttons">
    <MaterialButton variant="outlined" icon="screen" on:click={identifyDisplays}>
        <T id="settings.identify_screens" />
    </MaterialButton>

    {#if isOn}
        <div>
            <MaterialButton variant={canRetry ? "outlined" : "contained"} icon="stop" on:click={() => toggleOutputs([outputId], { state: false })}>
                <T id="projection.turn_off" />
            </MaterialButton>
            {#if canRetry}
                <MaterialButton variant="contained" icon="refresh" on:click={() => retryProjectors(outputId)}>
                    <T id="projection.try_again" />
                </MaterialButton>
            {/if}
        </div>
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

    .buttons {
        display: flex;
        justify-content: space-between;
        margin: 15px 0;
    }
    .buttons > div {
        display: flex;
        gap: 10px;
    }
</style>
