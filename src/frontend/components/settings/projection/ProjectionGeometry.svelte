<script lang="ts">
    import { createEventDispatcher } from "svelte"
    import type { Point, ProjectionConfig, ProjectorConfig } from "../../../../types/Projection"
    import { MESH_SIZES, isWarped, meshOf, meshPoints, moveCorner, moveMeshPoint, positionRange, resetCorners, resetMesh, resizeMesh, setSmooth, toPixels, validProjection } from "../../../../types/projectionGeometry"
    import { translateText } from "../../../utils/language"
    import { confirmCustom } from "../../../utils/popup"
    import { PROJECTOR_COLORS, adjustProjection, inAdjustFrame, saveProjection } from "../../helpers/projection"
    import T from "../../helpers/T.svelte"
    import MaterialButton from "../../inputs/MaterialButton.svelte"
    import MaterialDropdown from "../../inputs/MaterialDropdown.svelte"
    import MaterialNumberInput from "../../inputs/MaterialNumberInput.svelte"
    import MaterialToggleSwitch from "../../inputs/MaterialToggleSwitch.svelte"
    import Tabs from "../../main/Tabs.svelte"
    import Tip from "../../main/Tip.svelte"
    import GeometryEditor from "./GeometryEditor.svelte"
    import ProjectorInfo from "./ProjectorInfo.svelte"
    import UnappliedNotice from "./UnappliedNotice.svelte"

    export let outputId: string
    export let projection: ProjectionConfig

    const dispatch = createEventDispatcher<{ blending: null }>()

    let mode: "corners" | "mesh" = "corners"
    const modes = {
        corners: { name: "projection.four_corners", icon: "screen" },
        mesh: { name: "projection.mesh", icon: "grid" }
    }

    $: config = validProjection(projection)

    let selected = 0
    $: index = Math.min(selected, config.projectors.length - 1)
    // while a corner is dragged and the projectors wait, only the editor has it in its new place
    let draft: ProjectorConfig | null = null
    $: projector = draft || config.projectors[index]

    // CORNER OR POINT

    const cornerNames = ["top_left", "top_right", "bottom_right", "bottom_left"].map((id) => translateText(`projection.${id}`))
    const cornerOptions = cornerNames.map((label, i) => ({ value: String(i), label }))
    const meshOptions = MESH_SIZES.map((size) => ({ value: String(size), label: translateText("projection.mesh_points", null, [`${size} × ${size}`]) }))

    let corner = 0
    // 0..1 of the picture: another size of the mesh keeps the nearest one
    let point: Point = { x: 0, y: 0 }

    $: mesh = meshOf(projector)
    $: positions = mode === "corners" ? projector.corners : meshPoints(projector)
    $: names = mode === "corners" ? cornerNames : positions.map((_, i) => translateText("projection.point", null, [`${(i % mesh.cols) + 1}-${Math.floor(i / mesh.cols) + 1}`]))
    $: chosen = mode === "corners" ? corner : Math.round(point.y * (mesh.rows - 1)) * mesh.cols + Math.round(point.x * (mesh.cols - 1))

    function choose(i: number) {
        if (mode === "corners") corner = i
        else point = { x: (i % mesh.cols) / (mesh.cols - 1), y: Math.floor(i / mesh.cols) / (mesh.rows - 1) }
    }

    $: position = toPixels(positions[chosen], projector)
    $: range = positionRange(projector)
    $: fieldName = mode === "corners" ? "" : `${names[chosen]} · `

    // CHANGES

    type Change = (a: ProjectorConfig) => ProjectorConfig

    function forProjector(change: Change) {
        const { id } = projector
        return (config: ProjectionConfig): ProjectionConfig => ({ ...config, projectors: config.projectors.map((a) => (a.id === id ? change(a) : a)) })
    }

    /** at once: the fields show the value in use right after it */
    const save = (change: Change) => saveProjection(outputId, forProjector(change)(config), false)

    function adjust(change: Change) {
        const apply = forProjector(change)
        adjustProjection(outputId, (saved) => apply(validProjection(saved)))
    }

    async function reset() {
        const [apply, before] = [mode === "corners" ? resetCorners : resetMesh, projector]
        const isAdjusted = isWarped(mode === "corners" ? { corners: before.corners, mesh: null } : { ...resetCorners(before), mesh: before.mesh })
        if (isAdjusted && !(await confirmCustom(translateText(`projection.confirm_reset_${mode}`, null, [before.name])))) return
        save(apply)
    }

    function move(to: (a: ProjectorConfig) => Partial<Point>): Change {
        const [i, moveOne] = [chosen, mode === "corners" ? moveCorner : moveMeshPoint]
        return (a) => moveOne(a, i, to(a))
    }

    function moveBy({ x, y }: Point) {
        const [i, pointsOf] = [chosen, mode === "corners" ? (a: ProjectorConfig) => a.corners : meshPoints]
        adjust(
            move((a) => {
                const from = toPixels(pointsOf(a)[i], a)
                return { x: from.x + x, y: from.y + y }
            })
        )
    }

    // DRAGGING

    let isLive = true
    let target: Point | null = null // of the draft

    function dragTo(to: Point) {
        if (isLive || mode === "mesh") return adjust(move(() => to))

        if (!target) inAdjustFrame(updateDraft)
        target = to
    }

    function updateDraft() {
        if (!target) return // already released
        draft = moveCorner(draft || projector, corner, target)
        target = null
    }

    function release() {
        updateDraft()
        if (!draft) return
        const { corners } = draft
        save((a) => ({ ...a, corners }))
        draft = null
    }
</script>

<div class="columns">
    <div class="projectors">
        {#each config.projectors as { id }, i (id)}
            <MaterialButton tab isActive={i === index} style="padding: 0.5rem 0.75rem;font-size: 1em;font-weight: normal;" on:click={() => (selected = i)}>
                <ProjectorInfo {outputId} projection={config} index={i} />
            </MaterialButton>
        {/each}
    </div>
    <Tabs tabs={modes} bind:active={mode} labels style="height: 100%;background-color: var(--primary);" />

    <GeometryEditor {projector} color={PROJECTOR_COLORS[index]} {mode} {positions} {names} {chosen} on:choose={(e) => choose(e.detail)} on:move={(e) => dragTo(e.detail)} on:step={(e) => moveBy(e.detail)} on:release={release} />

    <div>
        {#if mode === "corners"}
            <MaterialDropdown label="projection.corner" value={String(corner)} options={cornerOptions} on:change={(e) => choose(Number(e.detail))} />
        {:else}
            <MaterialDropdown label="projection.mesh" value={String(mesh.cols)} options={meshOptions} on:change={(e) => save((a) => resizeMesh(a, Number(e.detail)))} />
        {/if}

        <MaterialNumberInput label="{fieldName}X (px)" value={position.x} {...range.x} maxDecimals={0} on:change={(e) => save(move(() => ({ x: e.detail })))} applyOnRelease />
        <MaterialNumberInput label="{fieldName}Y (px)" value={position.y} {...range.y} maxDecimals={0} on:change={(e) => save(move(() => ({ y: e.detail })))} applyOnRelease />

        {#if mode === "corners"}
            <MaterialToggleSwitch label="items.live" checked={isLive} on:change={(e) => (isLive = e.detail)} />
        {:else}
            <MaterialToggleSwitch label="projection.smooth" checked={mesh.smooth} on:change={(e) => save((a) => setSmooth(a, e.detail))} />
        {/if}

        <p class="hint">{translateText(mode === "corners" ? "projection.corners_hint" : "projection.mesh_hint")}</p>
    </div>
</div>

<div class="keystone">
    <Tip value="projection.keystone_warning" type="warning" />
</div>

<UnappliedNotice {outputId} {projection} />

<div class="buttons">
    <MaterialButton variant="outlined" icon="reset" on:click={reset}>
        <T id="projection.{mode === 'corners' ? 'reset_corners' : 'reset_mesh'}" />
    </MaterialButton>
    <MaterialButton variant="contained" on:click={() => dispatch("blending")}>
        <T id="projection.next_blending" />
    </MaterialButton>
</div>

<style>
    .columns {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 212px;
        gap: 14px 12px;
    }

    .projectors {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 4px;
    }

    .hint {
        margin-top: 15px;
        font-size: 0.75em;
        white-space: normal;
        opacity: 0.7;
    }

    .keystone {
        display: flex;
        margin-top: 15px;
    }

    .buttons {
        display: flex;
        justify-content: space-between;
        margin: 15px 0;
    }
</style>
