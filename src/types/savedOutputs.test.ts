import { describe, expect, it } from "vitest"
import type { Output } from "./Output"
import { createProjection, setScreen, type DisplayInfo, type ProjectionConfig } from "./Projection"
import { isSameSetup, setupOf, venueFor, type SavedOutput } from "./savedOutputs"

const display = (id: number, x: number, label = "ZH521", size = { width: 1920, height: 1080 }): DisplayInfo => ({ id: String(id), label, scaleFactor: 1, frequency: 60, bounds: { x, y: 0, ...size } })
const projectionOn = (...displays: DisplayInfo[]) => displays.reduce((config, a, i) => setScreen(config, `p${i + 1}`, a), createProjection(displays.length))

const output = (extra: Partial<Output> = {}): Output => ({ enabled: true, active: true, name: "Pano", color: "#f00", bounds: { x: 0, y: 0, width: 1920, height: 1080 }, screen: null, style: "a", ...extra })
const saved = (id: string, projection?: ProjectionConfig): SavedOutput => ({ id, updatedAt: 0, setup: setupOf(output({ name: id, projection })) })

describe("o que é guardado de uma saída", () => {
    it("a configuração dela, e não o que está acontecendo agora", () => {
        const now = { id: "x", savedId: "y", hideFromPreview: true, out: { slide: null } as any, webrtcData: { url: "u", streaming: true, startedAt: 5 } }
        expect(setupOf(output(now))).toEqual({ name: "Pano", color: "#f00", bounds: { x: 0, y: 0, width: 1920, height: 1080 }, screen: null, style: "a", webrtcData: { url: "u" } })
    })

    it("é uma cópia: a saída aberta muda sem mexer na guardada", () => {
        const open = output({ projection: projectionOn(display(2, 0), display(3, 1920)) })
        const setup = setupOf(open)
        open.projection!.gamma = 1
        expect(setup.projection!.gamma).not.toBe(1)
    })
})

describe("mudou desde que foi guardada?", () => {
    const projection = projectionOn(display(2, 1920), display(3, 3840))
    const setup = setupOf(output({ projection }))

    it("não: o que está acontecendo, uma opção que nunca foi usada, e a ordem dos valores não contam", () => {
        const { name, ...rest } = output({ projection })
        expect(isSameSetup(setup, setupOf({ ...rest, name, out: {} as any, active: false, ndi: false, transparent: undefined }))).toBe(true)
    })

    it("não: as mesmas telas com outro id, ou em outro lugar do sistema", () => {
        expect(isSameSetup(setup, setupOf(output({ projection: projectionOn(display(7, 0), display(8, 1920)) })))).toBe(true)
    })

    it("o que já vem ligado conta quando é desligado, e a tela vem da posição", () => {
        const before = setupOf(output())
        expect(isSameSetup(before, setupOf(output({ alwaysOnTop: true, screen: "2" })))).toBe(true)
        expect(isSameSetup(before, setupOf(output({ alwaysOnTop: false })))).toBe(false)
    })

    it("sim: qualquer ajuste, outro estilo, outra tela", () => {
        for (const changed of [{ name: "B" }, { style: "b" }, { ndi: true }, { projection: { ...projection, gamma: 1.5 } }, { projection: { ...projection, reconnect: false } }, { projection: projectionOn(display(2, 1920), display(3, 3840, "EB-L200")) }]) {
            expect(isSameSetup(setup, setupOf(output({ projection, ...changed })))).toBe(false)
        }
    })
})

describe("o local pelas telas", () => {
    const operator = display(1, 0, "DELL")
    const temple = projectionOn(display(2, 1920), display(3, 3840))
    const chapel = projectionOn(display(4, 1920, "EB-L200"), display(5, 3840, "EB-L200"))
    const hall = projectionOn(display(4, 1920, "EB-L200"), display(5, 3840, "EB-L200"), display(6, 5760, "EB-L200"))
    const at = (current: ProjectionConfig, entries: SavedOutput[], ...displays: DisplayInfo[]) => venueFor(current, entries, { displays: [operator, ...displays], operatorDisplayId: "1", windowed: false })?.id ?? null
    const entries = [saved("temple", temple), saved("chapel", chapel), saved("window")]

    it("as telas de outro local: é ele, também com outros ids", () => {
        expect(at(temple, entries, display(7, 1920, "EB-L200"), display(8, 3840, "EB-L200"))).toBe("chapel")
    })

    it("o atual ainda serve: fica", () => {
        expect(at(temple, entries, display(2, 1920), display(3, 3840), display(7, 5760, "EB-L200"), display(8, 7680, "EB-L200"))).toBe(null)
    })

    it("falta uma tela, ou a resolução é outra: não é ele", () => {
        expect(at(temple, entries, display(7, 1920, "EB-L200"))).toBe(null)
        expect(at(temple, entries, display(7, 1920, "EB-L200"), display(8, 3840, "EB-L200", { width: 1280, height: 720 }))).toBe(null)
        expect(at(temple, entries)).toBe(null)
    })

    it("dois servem: o que usa mais projetores; empatados, ninguém decide por você", () => {
        const three = [display(7, 1920, "EB-L200"), display(8, 3840, "EB-L200"), display(9, 5760, "EB-L200")]
        expect(at(temple, [...entries, saved("hall", hall)], ...three)).toBe("hall")
        expect(at(temple, [...entries, saved("chapel 2", chapel)], ...three)).toBe(null)
    })

    it("o atual foi aberto sozinho: dá lugar a um com mais projetores, e só a um assim", () => {
        const two = [display(7, 1920, "EB-L200"), display(8, 3840, "EB-L200")]
        const grow = (displays: DisplayInfo[], list: SavedOutput[]) => venueFor(chapel, list, { displays: [operator, ...displays], operatorDisplayId: "1", windowed: false }, true)?.id ?? null
        expect(grow([...two, display(9, 5760, "EB-L200")], [...entries, saved("hall", hall)])).toBe("hall")
        expect(grow(two, [...entries, saved("hall", hall), saved("chapel 2", chapel)])).toBe(null)
    })

    it("a tela do operador não conta como projetor", () => {
        const environment = { displays: [display(1, 0, "EB-L200"), display(8, 1920, "EB-L200")], operatorDisplayId: "1", windowed: false }
        expect(venueFor(temple, entries, environment)).toBe(null)
    })
})
