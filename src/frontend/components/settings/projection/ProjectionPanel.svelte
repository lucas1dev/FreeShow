<script lang="ts">
    import { blockingIssues, projectionIssues, type ProjectionIssue, type ProjectorConfig } from "../../../../types/Projection"
    import { outputs, projectionDisplays, showProjectionSeams } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { PROJECTOR_COLORS, displayDetails, identifyDisplays, issueText, projectorSide, sharedDisplayWarnings, sizeLabel } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"

    export let outputId: string

    $: output = $outputs[outputId]
    $: projection = output?.projection
    $: displays = $projectionDisplays?.displays || []
    $: issues = projection && $projectionDisplays ? projectionIssues(projection, $projectionDisplays) : []

    function details({ screen }: ProjectorConfig, connected: typeof displays): string {
        if (!screen) return translateText("projection.no_display")
        const index = connected.findIndex((a) => a.id === screen.id)
        return index < 0 ? `${screen.label} · ${translateText("projection.not_connected")}` : displayDetails(connected[index], index, "size")
    }

    function status({ id, screen }: ProjectorConfig, issues: ProjectionIssue[], shared: string[]): { state: "none" | "ok" | "warning" | "error"; title: string } {
        const own = issues.filter((a) => a.projectorId === id)
        const blocking = blockingIssues(own)
        if (blocking.length) return { state: "error", title: issueText(blocking[0].code) }
        const warnings = [...own.map((a) => issueText(a.code)), ...shared]
        if (warnings.length) return { state: "warning", title: warnings[0] }
        return screen ? { state: "ok", title: translateText("projection.connected") } : { state: "none", title: "" }
    }
</script>

{#if projection}
    <div class="panel">
        <div class="name">
            <b>{output.name}</b>
            <span>{sizeLabel(projection.canvas)}</span>
        </div>

        {#each projection.projectors as projector, i (projector.id)}
            {@const { state, title } = status(projector, issues, sharedDisplayWarnings(outputId, projector, $outputs, displays))}

            <div class="projector">
                <b class="tag" style="background-color: {PROJECTOR_COLORS[i]};">{projector.name}</b>
                <div class="text">
                    <p>{projectorSide(projection, i) || translateText("projection.projector_number", null, [String(i + 1)])}</p>
                    <p class="details">{details(projector, displays)}</p>
                </div>
                <div class="dot {state}" data-title={title}></div>
            </div>
        {/each}

        <MaterialButton variant="outlined" icon="screen" style="margin: 10px 12px;" on:click={identifyDisplays}>
            <T id="settings.identify_screens" />
        </MaterialButton>

        <MaterialToggleSwitch label="projection.show_seam" checked={$showProjectionSeams} on:change={(e) => showProjectionSeams.set(e.detail)} />
    </div>
{/if}

<style>
    .panel {
        display: flex;
        flex-direction: column;
        flex: 100; /* the preview above also grows, but only needs its own height */
        overflow-y: auto;
    }

    .name {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;

        padding: 8px 12px;
        margin-bottom: 10px;
        background-color: var(--primary-darkest);
        font-size: 0.8em;
    }
    .name span {
        opacity: 0.7;
        white-space: nowrap;
    }

    .projector {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 12px;
    }
    .tag {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;

        width: 26px;
        height: 26px;
        border-radius: 4px;
        color: black;
        font-size: 0.75em;
    }
    .text {
        flex: 1;
        min-width: 0;
        font-size: 0.9em;
    }
    .details {
        font-size: 0.85em;
        opacity: 0.7;
    }

    .dot {
        flex-shrink: 0;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: #897f7f;
    }
    .dot.ok {
        background-color: #6dff85;
    }
    .dot.warning {
        background-color: #e0bc50;
    }
    .dot.error {
        background-color: #ce3535;
    }
</style>
