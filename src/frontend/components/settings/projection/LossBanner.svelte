<script lang="ts">
    import type { ProjectionConfig } from "../../../../types/Projection"
    import { outputs, outputState, projectionDisplays } from "../../../stores"
    import { lossNotices } from "../../helpers/projectionRecovery"
    import Icon from "../../helpers/Icon.svelte"

    // Says which projectors should have a picture and do not

    export let outputId: string
    export let projection: ProjectionConfig
    export let small = false

    $: state = $outputs[outputId]?.enabled ? $outputState.find((a) => a.id === outputId) : null
</script>

{#each lossNotices(projection, state, $projectionDisplays) as { title, text, help }}
    <div class="loss" class:small role="alert">
        <Icon id="warning" size={1.2} gradient gradientColor="#FFA500" />
        <div>
            <p>{title}</p>
            <p class="details">{text}{small || !help ? "" : ` ${help}`}</p>
        </div>
    </div>
{/each}

<style>
    .loss {
        display: flex;
        align-items: center;
        gap: 10px;

        margin-bottom: 15px;
        padding: 10px 12px;
        border-radius: 4px;
        background-color: rgb(205 30 40 / 0.35);
    }
    .loss.small {
        margin: 0 12px 10px;
        font-size: 0.9em;
    }

    p {
        white-space: normal;
    }
    .details {
        font-size: 0.85em;
        opacity: 0.8;
    }
</style>
