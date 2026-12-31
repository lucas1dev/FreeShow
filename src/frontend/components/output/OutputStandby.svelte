<script lang="ts">
    import { fade } from "svelte/transition"
    import { outputs, standbyOutputs } from "../../stores"
    import { STANDBY_FADE } from "../helpers/presentation"
    import Output from "./Output.svelte"

    // Over everything else in the page of an output while the presentation is stopped: only the background of its style, never the desktop.
    // The content goes on underneath, so it is at the right place when it comes back

    export let outputId: string
    export let style: string // of the slide area
</script>

{#if $standbyOutputs[outputId]}
    <div class="standby" transition:fade={{ duration: STANDBY_FADE }}>
        {#if !$outputs[outputId]?.stageOutput}
            <Output {outputId} {style} outOverride={{}} mirror />
        {/if}
    </div>
{/if}

<style>
    .standby {
        position: absolute;
        inset: 0;
        z-index: 50; /* under the test patterns */
        overflow: hidden;

        background-color: black;
    }

    /* a transparent output has no background, and the pattern for that is only for the operator */
    .standby :global(.checkered) {
        background-image: none;
    }
</style>
