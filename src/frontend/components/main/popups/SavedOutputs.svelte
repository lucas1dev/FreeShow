<script lang="ts">
    import type { SavedOutput } from "../../../../types/savedOutputs"
    import { activePopup, currentOutputSettings, outputs, projectionDisplays, savedOutputs, special } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { confirmCustom, promptCustom } from "../../../utils/popup"
    import { deleteSavedOutput, duplicateSavedOutput, openIdOf, openingWarnings, openSavedOutput, saveAndCloseOutput, savedDetails, savedState, saveOutput } from "../../helpers/savedOutputs"
    import HRule from "../../input/HRule.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"

    $: outputId = $currentOutputSettings || ""
    $: output = $outputs[outputId]
    $: current = savedState(output, $savedOutputs, $projectionDisplays)
    $: hasVenues = $savedOutputs.some((a) => a.setup.projection?.enabled)

    // only one popup is open at a time
    const comeBack = () => activePopup.set("saved_outputs")

    async function open(entry: SavedOutput) {
        const warnings = openIdOf(entry) ? [] : openingWarnings(entry, outputId)
        if (warnings.length && !(await confirmCustom([...warnings, translateText("saved_outputs.confirm_open", null, [entry.setup.name])].join("<br>")))) return comeBack()

        activePopup.set(null)
        openSavedOutput(entry, outputId)
    }

    async function remove(entry: SavedOutput) {
        await deleteSavedOutput(entry)
        comeBack()
    }

    async function saveAsNew() {
        const name = (await promptCustom(translateText("saved_outputs.name"))).trim()
        if (name) saveOutput(outputId, name)
        comeBack()
    }

    async function saveAndClose() {
        activePopup.set(null)
        if (!(await saveAndCloseOutput(outputId))) comeBack()
    }
</script>

{#if $savedOutputs.length}
    <div class="list">
        {#each $savedOutputs as entry (entry.id)}
            {@const isOpen = !!openIdOf(entry, $outputs)}
            <div class="entry" class:isOpen>
                <MaterialButton style="flex: 1;justify-content: start;text-align: start;padding: 10px 14px;" title={isOpen ? "" : "saved_outputs.open"} on:click={() => open(entry)}>
                    <div class="text">
                        <p>{entry.setup.name}</p>
                        <p class="details">{savedDetails(entry)}</p>
                    </div>
                    {#if isOpen}<span class="open">{translateText("saved_outputs.is_open")}</span>{/if}
                </MaterialButton>
                <MaterialButton icon="duplicate" title="saved_outputs.duplicate" on:click={() => duplicateSavedOutput(entry)} />
                <MaterialButton icon="delete" title="saved_outputs.delete" on:click={() => remove(entry)} />
            </div>
        {/each}
    </div>
{:else}
    <p class="empty">{translateText("saved_outputs.empty")}</p>
{/if}

{#if hasVenues}
    <HRule />
    <MaterialToggleSwitch label="saved_outputs.recognize" checked={$special.recognizeVenue !== false} defaultValue={true} on:change={(e) => special.update((a) => ({ ...a, recognizeVenue: e.detail }))} />
    <p class="help">{translateText("saved_outputs.recognize_hint")}</p>
{/if}

{#if output}
    <div class="buttons">
        {#if current.entry}
            <MaterialButton variant="outlined" icon="add" on:click={saveAsNew}>{translateText("saved_outputs.save_as")}</MaterialButton>
        {/if}
        <MaterialButton variant="outlined" on:click={saveAndClose}>{translateText("saved_outputs.save_close")}</MaterialButton>
        <MaterialButton variant="contained" icon="save" disabled={!!current.entry && !current.isChanged} on:click={() => saveOutput(outputId)}>{translateText("saved_outputs.save", null, [output.name])}</MaterialButton>
    </div>
{/if}

<style>
    .list {
        display: flex;
        flex-direction: column;
        gap: 5px;
    }
    .entry {
        display: flex;
        border-radius: 4px;
        background-color: var(--primary-darker);
        border: 1px solid transparent;
    }
    .entry.isOpen {
        border-color: var(--secondary);
    }

    .text {
        flex: 1;
        min-width: 0;
    }
    .details,
    .help {
        font-size: 0.75em;
        opacity: 0.7;
    }
    .help,
    .empty {
        white-space: normal;
    }
    .help {
        margin-top: 5px;
    }
    .empty {
        opacity: 0.7;
    }
    .open {
        font-size: 0.75em;
        color: #7ce09a;
    }

    .buttons {
        display: flex;
        justify-content: flex-end;
        flex-wrap: wrap;
        gap: 8px;
        margin-top: 20px;
    }
</style>
