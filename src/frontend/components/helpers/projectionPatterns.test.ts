import { get } from "svelte/store"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { OutputState } from "../../../types/Output"
import type { ProjectionPatternId } from "../../../types/projectionPatterns"

const h = vi.hoisted(() => ({ sent: [] as { channel: string; data: any }[] }))

vi.mock("../../stores", async () => {
    const { writable } = await import("svelte/store")
    return { activePage: writable("settings"), currentOutputSettings: writable("pano"), outputState: writable([]), settingsTab: writable("display_settings") }
})
vi.mock("../../utils/request", () => ({ send: (_id: string, [channel]: string[], data: any) => h.sent.push({ channel, data }) }))

import { activePage, currentOutputSettings, outputState, settingsTab } from "../../stores"
import { CHECKS, checkFor, keepPatternInSettings, openView, passCheck, patternFor, projectionView, startView, stopPatterns } from "./projectionPatterns"

const on = (id: string, pattern?: ProjectionPatternId): OutputState => ({ id, active: true, ...(pattern && { pattern }) })
const stops = (...ids: string[]) => ids.map((id) => ({ channel: "PROJECTION_PATTERN", data: { id, pattern: null } }))

beforeEach(() => {
    outputState.set([])
    activePage.set("settings")
    settingsTab.set("display_settings")
    currentOutputSettings.set("pano")
    h.sent.length = 0
})

describe("padrão de cada etapa e de cada item da lista", () => {
    it("cada item tem o seu; as letras pedem um slide de verdade", () => {
        expect(CHECKS.map((a) => [a.id, a.pattern])).toEqual([
            ["geometry", "grid"],
            ["blending", "white"],
            ["black_level", "black"],
            ["sync", "motion"],
            ["text", null]
        ])
    })

    it("cada padrão pertence a um item: cinza e rampa são da mesclagem", () => {
        const patterns: ProjectionPatternId[] = ["grid", "white", "gray", "black", "ramp", "motion"]
        expect(patterns.map(checkFor)).toEqual(["geometry", "blending", "blending", "black_level", "blending", "sync"])
    })

    it("o botão do painel usa o que serve para a etapa, e na Verificação o do item atual", () => {
        const at = (step: any, check: any = "geometry") => patternFor({ ...startView("pano"), step, check })
        expect([at("screens"), at("geometry"), at("blending")]).toEqual(["grid", "grid", "white"])
        expect(CHECKS.map((a) => at("verification", a.id))).toEqual(["grid", "white", "black", "motion", "white"])
        // the check only counts in its own step
        expect(at("geometry", "sync")).toBe("grid")
    })
})

describe("Conferido", () => {
    it("marca o item, passa para o próximo e, no último, fica nele", () => {
        let view = { ...startView("pano"), step: "verification" as const }
        const visited = CHECKS.map(() => {
            view = passCheck(view) as typeof view
            return view.check
        })
        expect(visited).toEqual(["blending", "black_level", "sync", "text", "text"])
        expect(view.passed).toEqual(CHECKS.map((a) => a.id))
        expect(view.step).toBe("verification")
    })

    it("repetir um item já marcado não o marca duas vezes", () => {
        const again = passCheck({ ...passCheck(startView("pano")), check: "geometry" })
        expect(again).toMatchObject({ check: "blending", passed: ["geometry"] })
    })

    it("começa sem nenhuma marca, também depois de usar", () => {
        passCheck(startView("pano"))
        expect(startView("pano")).toEqual({ outputId: "pano", step: "screens", check: "geometry", passed: [] })
    })
})

describe("onde o operador parou", () => {
    it("a etapa e as marcas ficam ao abrir de novo a mesma saída, e outra começa do início", () => {
        openView("pano")
        projectionView.update((a) => ({ ...passCheck(a), step: "verification" }))
        const left = get(projectionView)

        openView("pano")
        expect(get(projectionView)).toEqual(left)
        expect(left).toEqual({ outputId: "pano", step: "verification", check: "blending", passed: ["geometry"] })

        openView("second")
        expect(get(projectionView)).toEqual(startView("second"))
        openView("pano")
        expect(get(projectionView)).toEqual(startView("pano"))
    })
})

describe("Limpar tudo", () => {
    it("para o padrão de cada saída que tem um", () => {
        outputState.set([on("primary"), on("pano", "white"), on("second", "grid")])
        stopPatterns()
        expect(h.sent).toEqual(stops("pano", "second"))
    })

    it("sem padrão no ar, não envia nada", () => {
        outputState.set([on("primary"), on("pano"), { id: "net", active: "invisible" }])
        stopPatterns()
        expect(h.sent).toEqual([])
    })
})

describe("o padrão só fica no ar com as configurações da saída abertas", () => {
    let isKept = false
    beforeEach(() => {
        if (!isKept) keepPatternInSettings()
        isKept = true
        outputState.set([on("primary"), on("pano", "white")])
        h.sent.length = 0
    })

    it("mudar de etapa ou de ajuste não o para", () => {
        outputState.update((a) => [...a])
        activePage.set(get(activePage))
        expect(h.sent).toEqual([])
    })

    const leave = {
        "outra página": () => activePage.set("show"),
        "outra aba das configurações": () => settingsTab.set("styles"),
        "outra saída": () => currentOutputSettings.set("primary")
    }
    for (const [name, go] of Object.entries(leave)) {
        it(`${name} o para`, () => {
            go()
            expect(h.sent).toEqual(stops("pano"))
        })
    }

    it("também um que só entrou no ar depois de sair", () => {
        outputState.set([on("pano")])
        activePage.set("show")
        expect(h.sent).toEqual([])
        outputState.set([on("pano", "grid")])
        expect(h.sent).toEqual(stops("pano"))
    })

    it("sem padrão no ar, não envia nada", () => {
        outputState.set([on("primary"), on("pano")])
        for (const go of Object.values(leave)) go()
        expect(h.sent).toEqual([])
    })
})
