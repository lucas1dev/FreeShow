<script lang="ts">
    import Icon from "../../helpers/Icon.svelte"

    // Something about this computer, and not about the settings of the projection

    export let type: "info" | "warning" = "info"
    export let title: string
    export let text: string
</script>

<div class="notice {type}">
    <Icon id={type} size={1.2} gradient gradientColor={type === "info" ? "#00BFFF" : "#FFA500"} />
    <div>
        <p>{title}</p>
        <p class="details">{text}</p>
    </div>
</div>

<style>
    .notice {
        display: flex;
        align-items: center;
        gap: 10px;

        margin: 15px 0;
        padding: 10px 12px;
        border-radius: 4px;
        background-color: rgb(0 191 255 / 0.15);
    }
    .notice.warning {
        background-color: rgb(255 165 0 / 0.15);
    }

    p {
        white-space: normal;
    }
    .details {
        font-size: 0.85em;
        opacity: 0.8;
    }
</style>
