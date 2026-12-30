<script lang="ts">
    import type { ProjectionConfig } from "../../../../types/Projection"
    import { outputs, outputState, projectionDisplays } from "../../../stores"
    import { applyProjection, projectionInUse, unappliedNotice } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    // Says when projectors that are on do not show the saved settings, and why

    export let outputId: string
    export let projection: ProjectionConfig

    $: inUse = $outputs[outputId]?.enabled ? projectionInUse(outputId, $outputState) : null
    $: notice = unappliedNotice(projection, inUse, $projectionDisplays)
</script>

{#if notice}
    <div class="unapplied">
        <div>
            {#each notice.texts as text}
                <p>{text}</p>
            {/each}
        </div>
        {#if notice.apply}
            <MaterialButton variant="outlined" icon="check" disabled={notice.apply === "blocked"} on:click={() => applyProjection(outputId)}>
                <T id="projection.apply" />
            </MaterialButton>
        {/if}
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
