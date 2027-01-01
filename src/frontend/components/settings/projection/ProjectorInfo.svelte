<script lang="ts">
    import { blockingIssues, projectionIssues, type ProjectionConfig, type ProjectionIssue, type ProjectorConfig } from "../../../../types/Projection"
    import { outputs, projectionDisplays } from "../../../stores"
    import { connectedDisplay } from "../../../../types/projectionDisplays"
    import { translateText } from "../../../utils/language"
    import { PROJECTOR_COLORS, displayDetails, issueText, projectorSide, sharedDisplayWarnings } from "../../helpers/projection"

    // One projector: its name, its display, and whether it can be used

    export let outputId: string
    export let projection: ProjectionConfig
    export let index: number

    $: projector = projection.projectors[index]
    $: displays = $projectionDisplays?.displays || []
    $: issues = $projectionDisplays ? projectionIssues(projection, $projectionDisplays) : []
    $: ({ state, title } = status(projector, issues, sharedDisplayWarnings(outputId, projector, $outputs, displays)))

    $: display = connectedDisplay(projector.screen, displays)
    $: isMissing = !!projector.screen && !!$projectionDisplays && !display

    function status({ id, screen }: ProjectorConfig, issues: ProjectionIssue[], shared: string[]): { state: "none" | "ok" | "warning" | "error"; title: string } {
        const own = issues.filter((a) => a.projectorId === id)
        const blocking = blockingIssues(own)
        if (blocking.length) return { state: "error", title: issueText(blocking[0].code) }
        const warnings = [...own.map((a) => issueText(a.code)), ...shared]
        if (warnings.length) return { state: "warning", title: warnings[0] }
        return screen ? { state: "ok", title: translateText("projection.connected") } : { state: "none", title: "" }
    }
</script>

<div class="projector">
    <b class="tag" style="background-color: {PROJECTOR_COLORS[index]};">{projector.name}</b>
    <div class="text">
        <p>{projectorSide(projection, index) || translateText("projection.projector_number", null, [String(index + 1)])}</p>
        <p class="details" class:missing={isMissing}>
            {#if isMissing}{translateText("projection.disconnected")}{:else if display}{displayDetails(display, displays.indexOf(display), "size")}{:else if !projector.screen}{translateText("projection.no_display")}{/if}
        </p>
    </div>
    <div class="dot {state}" data-title={title}></div>
</div>

<style>
    .projector {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        min-width: 0;
        text-align: start;
    }
    .tag {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;

        width: 26px;
        height: 26px;
        border-radius: 4px;
        color: black;
        font-size: 0.75em;
    }
    .text {
        flex: 1;
        min-width: 0;
        font-size: 0.9em;
    }
    .details {
        font-size: 0.85em;
        opacity: 0.7;
    }
    .details.missing {
        color: #ffa500;
        opacity: 1;
    }

    .dot {
        flex-shrink: 0;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: #897f7f;
    }
    .dot.ok {
        background-color: #6dff85;
    }
    .dot.warning {
        background-color: #e0bc50;
    }
    .dot.error {
        background-color: #ce3535;
    }
</style>
