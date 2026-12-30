<script lang="ts">
    import { onMount } from "svelte"
    import { Main } from "../../../../types/IPC/Main"
    import { blockingIssues, projectionIssues } from "../../../../types/Projection"
    import { requestMain } from "../../../IPC/main"
    import { outputs, projectionDisplays } from "../../../stores"
    import { projectionView, startView, type ProjectionStep } from "../../helpers/projectionPatterns"
    import Icon from "../../helpers/Icon.svelte"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import ProjectionBlend from "./ProjectionBlend.svelte"
    import ProjectionGeometry from "./ProjectionGeometry.svelte"
    import ProjectionScreens from "./ProjectionScreens.svelte"
    import ProjectionVerify from "./ProjectionVerify.svelte"

    export let outputId: string

    const steps: ProjectionStep[] = ["screens", "geometry", "blending", "verification"]

    $: startOver(outputId)
    function startOver(_outputId: string) {
        projectionView.set(startView())
    }

    $: current = $projectionView.step
    const goTo = (step: ProjectionStep) => projectionView.update((a) => ({ ...a, step }))

    $: projection = $outputs[outputId]?.projection

    // the steps before the current one, if the screens have nothing left to solve
    $: hasScreens = !!projection && !!$projectionDisplays && !blockingIssues(projectionIssues(projection, $projectionDisplays)).length
    $: done = steps.slice(0, steps.indexOf(current)).filter((step) => step !== "screens" || hasScreens)

    onMount(async () => {
        if ($projectionDisplays) return
        projectionDisplays.set((await requestMain(Main.PROJECTION_DISPLAYS)) || null)
    })
</script>

<div class="steps">
    {#each steps as step, i}
        <MaterialButton style="flex: 1;padding: 0.9rem 0.5rem;{step === current ? 'background-color: var(--primary-darkest);' : ''}" showHighlight isActive={step === current} on:click={() => goTo(step)}>
            <span class="number" class:active={step === current}>
                {#if done.includes(step)}<Icon id="check" size={0.8} white />{:else}{i + 1}{/if}
            </span>
            <T id="projection.step_{step}" />
        </MaterialButton>
    {/each}
</div>

{#if projection && current === "geometry"}
    <ProjectionGeometry {outputId} {projection} on:blending={() => goTo("blending")} />
{:else if projection && current === "blending"}
    <ProjectionBlend {outputId} {projection} on:screens={() => goTo("screens")} on:verification={() => goTo("verification")} />
{:else if projection && current === "verification"}
    <ProjectionVerify {outputId} {projection} on:blending={() => goTo("blending")} />
{:else if projection}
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
