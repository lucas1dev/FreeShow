<script lang="ts">
    import { outputs, showProjectionSeams } from "../../../stores"
    import { identifyDisplays, sizeLabel } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import ProjectorInfo from "./ProjectorInfo.svelte"

    export let outputId: string

    $: output = $outputs[outputId]
    $: projection = output?.projection
</script>

{#if projection}
    <div class="panel">
        <div class="name">
            <b>{output.name}</b>
            <span>{sizeLabel(projection.canvas)}</span>
        </div>

        {#each projection.projectors as projector, i (projector.id)}
            <div class="projector">
                <ProjectorInfo {outputId} {projection} index={i} />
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
        padding: 12px;
    }
</style>
