<script lang="ts">
    import { outputs, outputState, showProjectionSeams } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { identifyDisplays, projectionInUse, sizeLabel } from "../../helpers/projection"
    import { patternFor, projectionView, setPattern } from "../../helpers/projectionPatterns"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import LossBanner from "./LossBanner.svelte"
    import ProjectorInfo from "./ProjectorInfo.svelte"

    export let outputId: string

    $: output = $outputs[outputId]
    $: projection = output?.projection
    $: inUse = output?.enabled ? projectionInUse(outputId, $outputState) : null
</script>

{#if projection}
    <div class="panel">
        <div class="name">
            <b>{output.name}</b>
            <span>{sizeLabel(projection.canvas)}</span>
        </div>

        {#if inUse?.pattern}
            <div class="onAir" role="status">
                <Icon id="warning" size={1.2} gradient gradientColor="#FFA500" />
                <div>
                    <p>{translateText("projection.on_air")}</p>
                    <p class="details">{translateText(`projection.on_air_${inUse.pattern}`)}</p>
                </div>
            </div>
        {/if}

        <LossBanner {outputId} {projection} small />

        {#each projection.projectors as projector, i (projector.id)}
            <div class="projector">
                <ProjectorInfo {outputId} {projection} index={i} />
            </div>
        {/each}

        <div class="buttons">
            {#if inUse?.pattern}
                <MaterialButton variant="contained" icon="close" on:click={() => setPattern(outputId, null)}>
                    <T id="projection.stop_pattern" />
                </MaterialButton>
            {:else}
                <MaterialButton variant="outlined" icon="grid" disabled={!inUse} on:click={() => setPattern(outputId, patternFor($projectionView))}>
                    <T id="projection.test_pattern" />
                </MaterialButton>
                {#if !inUse}
                    <p class="off">{translateText("projection.pattern_needs_projectors")}</p>
                {/if}
            {/if}

            <MaterialButton variant="outlined" icon="screen" on:click={identifyDisplays}>
                <T id="settings.identify_screens" />
            </MaterialButton>
        </div>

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

    .onAir {
        display: flex;
        align-items: center;
        gap: 10px;

        margin: 0 12px 10px;
        padding: 10px 12px;
        border-radius: 4px;
        background-color: rgb(255 165 0 / 0.2);

        font-size: 0.9em;
    }
    .onAir p {
        white-space: normal;
    }
    .onAir .details {
        font-size: 0.85em;
        opacity: 0.8;
    }

    .projector {
        padding: 12px;
    }

    .buttons {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 12px;
    }
    .off {
        font-size: 0.75em;
        opacity: 0.7;
        white-space: normal;
        text-align: center;
    }
</style>
