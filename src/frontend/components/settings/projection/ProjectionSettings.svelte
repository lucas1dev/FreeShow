<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { requestMain } from "../../../IPC/main"
    import { outputs, outputState, projectionDisplays } from "../../../stores"
    import { isProjectionOn, saveProjection } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import ProjectionScreens from "./ProjectionScreens.svelte"

    export let outputId: string

    // only the first one exists so far
    const steps = ["screens", "geometry", "blending", "verification"]

    $: projection = $outputs[outputId]?.projection
    // projectors that are on keep the size of the last valid settings; once off, the output takes the chosen one
    $: if (projection && !isProjectionOn(outputId, $outputState)) saveProjection(outputId, projection)

    onMount(async () => {
        if ($projectionDisplays) return
        projectionDisplays.set((await requestMain(Main.PROJECTION_DISPLAYS)) || null)
    })
</script>

<div class="steps">
    {#each steps as step, i}
        <MaterialButton style="flex: 1;padding: 0.9rem 0.5rem;{i === 0 ? 'background-color: var(--primary-darkest);' : ''}" showHighlight isActive={i === 0} disabled={i > 0}>
            <span class="number" class:active={i === 0}>{i + 1}</span>
            <T id="projection.step_{step}" />
        </MaterialButton>
    {/each}
</div>

{#if projection}
    <ProjectionScreens {outputId} {projection} />
{/if}

<style>
    .steps {
        display: flex;
        margin: 15px 0;
    }

    .number {
        display: flex;
        align-items: center;
        justify-content: center;

        width: 20px;
        height: 20px;
        border-radius: 50%;
        background-color: var(--primary-lighter);

        font-size: 0.8em;
        font-weight: bold;
    }
    .number.active {
        background-color: var(--secondary);
        color: var(--secondary-text);
    }
</style>
