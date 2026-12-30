<script lang="ts">
    import { onDestroy } from "svelte"
    import { showUnblended } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"

    // The projectors show the picture without blending while this is held, by pointer or keyboard

    export let outputId: string
    export let disabled = false

    let heldFor = "" // the output

    function hold() {
        if (disabled || heldFor) return
        heldFor = outputId
        showUnblended(heldFor, true)
    }

    function release() {
        if (!heldFor) return
        showUnblended(heldFor, false)
        heldFor = ""
    }

    $: if (disabled) release()
    onDestroy(release)

    function pointerdown(e: PointerEvent & { currentTarget: HTMLElement }) {
        if (e.button || e.ctrlKey || disabled) return
        e.currentTarget.setPointerCapture(e.pointerId)
        hold()
    }

    const isPress = (e: KeyboardEvent) => e.key === " " || e.key === "Enter"
    // before the button, which would click and lose the focus
    function keydown(e: KeyboardEvent) {
        if (!isPress(e)) return
        e.preventDefault()
        e.stopPropagation()
        hold()
    }
    function keyup(e: KeyboardEvent) {
        if (isPress(e)) release()
    }
</script>

<svelte:window on:blur={release} on:keyup={keyup} />

<div class:held={heldFor} role="presentation" on:pointerdown={pointerdown} on:lostpointercapture={release} on:keydown|capture={keydown}>
    <MaterialButton variant="outlined" icon="gradient" {disabled}>
        <T id="projection.show_unblended" />
    </MaterialButton>
</div>

<style>
    .held :global(button) {
        border-color: var(--secondary) !important;
    }
</style>
