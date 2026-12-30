<script lang="ts">
    import { blockingIssues, projectionIssues, type ProjectionConfig } from "../../../../types/Projection"
    import { outputs, outputState, projectionDisplays } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { applyProjection, hasUnappliedChanges, projectionInUse } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    // Says when projectors that are on ignore the saved settings

    export let outputId: string
    export let projection: ProjectionConfig

    $: inUse = $outputs[outputId]?.enabled ? projectionInUse(outputId, $outputState) : null
    $: isReady = !!$projectionDisplays && !blockingIssues(projectionIssues(projection, $projectionDisplays)).length
</script>

{#if hasUnappliedChanges(projection, inUse)}
    <div class="unapplied">
        <p>{translateText("projection.unapplied")}</p>
        <MaterialButton variant="outlined" icon="check" disabled={!isReady} on:click={() => applyProjection(outputId)}>
            <T id="projection.apply" />
        </MaterialButton>
    </div>
{/if}

<style>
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
    p {
        font-size: 0.9em;
        white-space: normal;
    }
</style>
