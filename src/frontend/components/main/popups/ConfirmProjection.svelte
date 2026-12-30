<script lang="ts">
    import { onDestroy } from "svelte"
    import { OUTPUT } from "../../../../types/Channels"
    import { PROJECTION_CONFIRM_MS } from "../../../../types/Projection"
    import { activePopup, outputState, popupData } from "../../../stores"
    import { translateText } from "../../../utils/language"
    import { send } from "../../../utils/request"
    import { projectionInUse } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    // Enter does not answer (no registerPopupSubmit): the user may still be pressing the key that opened this

    const outputId: string = $popupData.outputId || ""

    let answered = false
    function answer(channel: "PROJECTION_CONFIRM" | "PROJECTION_REVERT" | null) {
        if (answered) return
        answered = true

        if (channel) send(OUTPUT, [channel], { id: outputId })
        if ($activePopup === "confirm_projection") activePopup.set(null)
    }

    // closing it, or opening another popup, means that the image was not confirmed
    $: if ($activePopup !== "confirm_projection") answer("PROJECTION_REVERT")

    // turned off some other way: nothing left to confirm
    let wasOn = false
    $: isOn = !!projectionInUse(outputId, $outputState)
    $: if (isOn) wasOn = true
    $: if (wasOn && !isOn) answer(null)

    // only a drawing of the time the main process counts
    const endsAt = Date.now() + PROJECTION_CONFIRM_MS
    let remaining = PROJECTION_CONFIRM_MS
    const interval = setInterval(() => (remaining = Math.max(0, endsAt - Date.now())), 100)

    onDestroy(() => {
        clearInterval(interval)
        // the title would stay for the next popup
        if ($popupData.popupTitle && $popupData.outputId === outputId) popupData.set({})
    })
</script>

<p>{translateText("projection.confirm_info")}</p>

<b>{translateText("projection.going_back", null, [String(Math.ceil(remaining / 1000))])}</b>
<div class="bar">
    <div style="width: {(100 * remaining) / PROJECTION_CONFIRM_MS}%;"></div>
</div>

<div class="buttons">
    <MaterialButton variant="outlined" style="flex: 1;" on:click={() => answer("PROJECTION_REVERT")}>
        <T id="projection.go_back" />
    </MaterialButton>
    <MaterialButton variant="contained" icon="check" style="flex: 1;" on:click={() => answer("PROJECTION_CONFIRM")}>
        <T id="projection.keep" />
    </MaterialButton>
</div>

<style>
    p {
        white-space: initial;
    }

    b {
        margin: 15px 0 8px;
        font-size: 0.7em;
    }

    .bar {
        height: 4px;
        border-radius: 2px;
        overflow: hidden;
        background-color: var(--primary-lighter);
    }
    .bar div {
        height: 100%;
        background-color: var(--secondary);
    }

    .buttons {
        display: flex;
        gap: 8px;
        margin-top: 15px;
    }
</style>
