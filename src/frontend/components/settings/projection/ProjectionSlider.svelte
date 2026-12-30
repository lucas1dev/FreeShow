<script lang="ts">
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"

    // A number with its slider always visible, after the number. Takes everything that MaterialNumberInput does

    /** where the slider starts */
    export let indent = "50%"
</script>

<div class="slider" style="--indent: {indent};">
    <MaterialNumberInput {...$$restProps} label={$$restProps.label} on:change showSlider />
</div>

<style>
    .slider {
        width: 100%;
        min-width: 0;
    }
    :global(.row) > .slider:not(:first-child) {
        border-left: 1px solid var(--primary-lighter);
    }
    .slider :global(.slider-wrapper) {
        opacity: 1;
        padding-left: var(--indent);
    }
</style>
