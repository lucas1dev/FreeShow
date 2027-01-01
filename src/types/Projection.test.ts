import { describe, expect, it } from "vitest"
import { applyLayout, blockingIssues, canChangeWhileOn, changesDisplay, createProjection, displayShortage, fontSizeRatioFor, isAutoLayout, moveSeamEdge, physicalOverlap, projectionIssues, projectorTargetId, seamCuts, setRegion, setScreen, setSeam, validateProjection, validBlending, withoutWindow, type DisplayInfo } from "./Projection"

function display(id: string, width = 1920, height = 1080, scaleFactor = 1, frequency = 60): DisplayInfo {
    return { id, label: `Display ${id}`, bounds: { x: 0, y: 0, width, height }, scaleFactor, frequency }
}

// each id goes to the projector in the same position
function withScreens(ids: string[], displays: DisplayInfo[]) {
    return ids.reduce(
        (config, id, i) =>
            setScreen(
                config,
                `p${i + 1}`,
                displays.find((a) => a.id === id)!
            ),
        createProjection(ids.length)
    )
}

describe("createProjection", () => {
    it("cria a tela virtual de referência", () => {
        const p = createProjection()
        expect(p.canvas).toEqual({ width: 3552, height: 1080 })
        expect(p.projectors.map((a) => a.region.x)).toEqual([0, 1632])
        expect(p.seams).toEqual([{ start: 1632, end: 1920 }])
    })

    it("começa com os valores padrão", () => {
        const p = createProjection()
        expect(p).toMatchObject({ enabled: true, arrangement: "row", layout: "auto", overlap: 288, curve: "cosine", gamma: 2.2, blackLevel: 0, onLost: "keep" })
        expect(p.projectors.map((a) => [a.id, a.name])).toEqual([
            ["p1", "P1"],
            ["p2", "P2"]
        ])
        expect(p.projectors[0]).toEqual({
            id: "p1",
            name: "P1",
            screen: null,
            output: { width: 1920, height: 1080 },
            region: { x: 0, y: 0, width: 1920, height: 1080 },
            corners: [
                { x: 0, y: 0 },
                { x: 1, y: 0 },
                { x: 1, y: 1 },
                { x: 0, y: 1 }
            ],
            mesh: null,
            brightness: 1,
            gain: [1, 1, 1]
        })
    })
})

describe("applyLayout", () => {
    it("aceita três projetores e coluna", () => {
        expect(applyLayout(createProjection(), { count: 3 }).canvas.width).toBe(5184)
        const column = applyLayout(createProjection(), { arrangement: "column", overlap: 162 })
        expect(column.canvas).toEqual({ width: 1920, height: 1998 })
        expect(column.projectors[1].region.y).toBe(918)
    })

    it("mantém pelo menos dois projetores", () => {
        expect(applyLayout(createProjection(3), { count: 1 }).projectors.map((a) => a.id)).toEqual(["p1", "p2"])
    })

    it("mudar o layout preserva tela, cantos e brilho de cada projetor", () => {
        const p = setScreen(createProjection(), "p1", display("2"))
        p.projectors[0].brightness = 0.94
        p.projectors[0].corners[0] = { x: 0.01, y: 0.02 }
        const changed = applyLayout(p, { overlap: 384 }).projectors[0]
        expect(changed.brightness).toBe(0.94)
        expect(changed.corners[0]).toEqual({ x: 0.01, y: 0.02 })
        expect(changed.screen?.id).toBe("2")
    })

    it("limita a sobreposição a metade do projetor", () => {
        expect(applyLayout(createProjection(), { overlap: 5000 }).overlap).toBe(960)
    })

    it("a tela virtual é par nos dois eixos, sem mexer nas regiões", () => {
        const row = applyLayout(createProjection(), { overlap: 289 })
        expect(row.canvas).toEqual({ width: 3550, height: 1080 })
        expect(row.projectors[1].region).toEqual({ x: 1631, y: 0, width: 1920, height: 1080 })
        expect(applyLayout(createProjection(), { arrangement: "column", overlap: 163 }).canvas).toEqual({ width: 1920, height: 1996 })
    })

    it("volta ao modo automático, com larguras iguais e emendas inteiras", () => {
        const manual = setSeam(setRegion(createProjection(), "p2", { start: 1712, size: 1840 }), 0, { start: 1750, end: 1800 })
        const auto = applyLayout(manual, {})
        expect(auto.layout).toBe("auto")
        expect(auto.projectors.map((a) => a.region.width)).toEqual([1920, 1920])
        expect(auto.seams).toEqual([{ start: 1632, end: 1920 }])
    })
})

describe("emendas", () => {
    it("cortes desiguais saem de um único início e fim", () => {
        const p = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
        expect(physicalOverlap(p, 0)).toEqual({ start: 1632, end: 1920 })
        expect(seamCuts(p, 0)).toEqual({ before: 80, after: 48 })
    })

    it("a mesclagem não sai da sobreposição física", () => {
        expect(setSeam(createProjection(), 0, { start: 1500, end: 2000 }).seams[0]).toEqual({ start: 1632, end: 1920 })
    })

    it("a mesclagem tem pelo menos 8 px", () => {
        expect(setSeam(createProjection(), 0, { start: 1700, end: 1700 }).seams[0]).toEqual({ start: 1700, end: 1708 })
        expect(setSeam(createProjection(), 0, { start: 1919, end: 1920 }).seams[0]).toEqual({ start: 1912, end: 1920 })
    })

    it("sem sobreposição, não há o que ajustar nem cortar", () => {
        const apart = setRegion(createProjection(), "p2", { start: 2100, size: 1920 })
        const overlap = physicalOverlap(apart, 0)
        expect(overlap.start).toBeGreaterThanOrEqual(overlap.end)
        expect(setSeam(apart, 0, { start: 2100, end: 2200 })).toEqual(apart)
        expect(seamCuts(apart, 0)).toEqual({ before: 0, after: 0 })
    })
})

describe("setRegion", () => {
    it("projetores com larguras diferentes", () => {
        let p = setRegion(createProjection(), "p1", { start: 0, size: 2000 })
        p = setRegion(p, "p2", { start: 1712, size: 1840 })
        expect(p.layout).toBe("manual")
        expect(p.canvas).toEqual({ width: 3552, height: 1034 })
        expect(p.projectors[0].region).toEqual({ x: 0, y: -46, width: 2000, height: 1125 })
        expect(p.projectors[1].region).toEqual({ x: 1712, y: -1, width: 1840, height: 1035 })
        expect(p.seams[0]).toEqual({ start: 1712, end: 2000 })
    })

    it("o menor início vira 0, e regiões e emendas andam juntas", () => {
        const adjusted = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
        const p = setRegion(adjusted, "p1", { start: -100, size: 1920 })
        expect(p.projectors.map((a) => a.region.x)).toEqual([0, 1732])
        expect(p.canvas.width).toBe(3652)
        // P1 moved away from P2 by 100 px, and both regions plus the seam shifted by 100 px
        expect(physicalOverlap(p, 0)).toEqual({ start: 1732, end: 1920 })
        expect(p.seams[0]).toEqual({ start: 1780, end: 1920 })
    })

    it("limita a emenda ajustada à mão à nova sobreposição", () => {
        const adjusted = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
        expect(setRegion(adjusted, "p2", { start: 1700, size: 1920 }).seams[0]).toEqual({ start: 1700, end: 1840 })
        expect(setRegion(adjusted, "p2", { start: 1600, size: 1920 }).seams[0]).toEqual({ start: 1680, end: 1840 })
    })

    it("em coluna, início e tamanho são verticais", () => {
        const column = applyLayout(createProjection(), { arrangement: "column", overlap: 162 })
        const p = setRegion(column, "p2", { start: 900, size: 1125 })
        expect(p.projectors[1].region).toEqual({ x: -40, y: 900, width: 2000, height: 1125 })
        expect(p.canvas).toEqual({ width: 1920, height: 2024 })
        expect(p.seams[0]).toEqual({ start: 900, end: 1080 })
    })
})

describe("volta da sobreposição e limites da região", () => {
    it("sem sobreposição guarda a última emenda, e ao voltar ela ocupa a sobreposição inteira", () => {
        const apart = setRegion(createProjection(), "p2", { start: 2100, size: 1920 })
        expect(apart.seams).toEqual([{ start: 1632, end: 1920 }])
        expect(setRegion(apart, "p1", { start: 0, size: 2500 }).seams).toEqual([{ start: 2100, end: 2500 }])
    })

    it("arredonda início e tamanho para px inteiros", () => {
        const p = setRegion(createProjection(), "p2", { start: 1700.4, size: 1839.6 })
        expect(p.projectors[1].region).toMatchObject({ x: 1700, width: 1840 })
    })

    it("não deixa a região com menos de 100 px", () => {
        expect(setRegion(createProjection(), "p2", { start: 1632, size: 0 }).projectors[1].region.width).toBe(100)
        expect(setRegion(createProjection(), "p2", { start: 1632, size: -500 }).projectors[1].region.width).toBe(100)
    })
})

describe("validateProjection", () => {
    const displays = [display("1"), display("2"), display("3"), display("4")]
    const codes = (issues: ReturnType<typeof validateProjection>) => issues.map((a) => [a.code, a.projectorId])

    it("aceita uma configuração completa", () => {
        expect(validateProjection(withScreens(["2", "3"], displays), displays, "1")).toEqual([])
    })

    it("acusa projetores sem sobreposição e mantém a última emenda", () => {
        const apart = setRegion(withScreens(["2", "3"], displays), "p2", { start: 2100, size: 1920 })
        expect(codes(validateProjection(apart, displays, "1"))).toEqual([["no_overlap", "p2"]])
        expect(apart.seams).toEqual([{ start: 1632, end: 1920 }])
    })

    it("acusa projetor à esquerda do anterior", () => {
        const reversed = setRegion(withScreens(["2", "3"], displays), "p2", { start: -500, size: 1920 })
        expect(codes(validateProjection(reversed, displays, "1"))).toEqual([["no_overlap", "p2"]])
    })

    it("acusa projetor contido no anterior", () => {
        const contained = setRegion(withScreens(["2", "3"], displays), "p2", { start: 100, size: 1000 })
        expect(codes(validateProjection(contained, displays, "1"))).toEqual([["no_overlap", "p2"]])
    })

    it("acusa três projetores no mesmo ponto", () => {
        const three = setRegion(withScreens(["2", "3", "4"], displays), "p3", { start: 1800, size: 1920 })
        expect(codes(validateProjection(three, displays, "1"))).toEqual([["triple_overlap", "p3"]])
    })

    it("avisa quando as taxas diferem", () => {
        const mixed = [display("2"), display("3", 1920, 1080, 1, 144)]
        const issues = validateProjection(withScreens(["2", "3"], mixed), mixed, "1")
        expect(codes(issues)).toEqual([["mixed_refresh", "p2"]])
        expect(blockingIssues(issues)).toEqual([])
    })

    it("59,94 e 60 Hz contam como iguais", () => {
        const similar = [display("2", 1920, 1080, 1, 59.94), display("3")]
        expect(validateProjection(withScreens(["2", "3"], similar), similar, "1")).toEqual([])
    })

    it("recusa a tela do operador e tela ausente", () => {
        const config = withScreens(["1", "9"], [display("1"), display("9")])
        const issues = validateProjection(config, [display("1"), display("2")], "1")
        expect(codes(issues)).toEqual([
            ["operator_display", "p1"],
            ["missing_display", "p2"]
        ])
        expect(blockingIssues(issues)).toEqual(issues)
    })

    it("recusa tela repetida", () => {
        expect(codes(validateProjection(withScreens(["2", "2"], displays), displays, "1"))).toEqual([["duplicate_display", "p2"]])
    })

    it("recusa projetor sem tela", () => {
        expect(codes(validateProjection(createProjection(), displays, "1"))).toEqual([
            ["no_display", "p1"],
            ["no_display", "p2"]
        ])
    })
})

describe("setScreen", () => {
    it.each([
        ["100%", 1920, 1080, 1],
        ["125%", 1536, 864, 1.25],
        ["150%", 1280, 720, 1.5],
        ["200%", 960, 540, 2],
        ["300%", 640, 360, 3]
    ])("usa os pixels do projetor com a escala do sistema em %s", (_name, width, height, scaleFactor) => {
        const p = setScreen(createProjection(), "p1", display("2", width, height, scaleFactor))
        expect(p.projectors[0].output).toEqual({ width: 1920, height: 1080 })
        expect(p.canvas).toEqual({ width: 3552, height: 1080 })
    })

    it("usa o tamanho físico da tela, sem mexer no layout nem nas emendas", () => {
        const before = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
        const p = setScreen(before, "p1", display("2", 960, 540, 2))
        expect(p.projectors[0].screen).toEqual({ id: "2", label: "Display 2", width: 1920, height: 1080, x: 0, y: 0 })
        expect(p.projectors[0].output).toEqual({ width: 1920, height: 1080 })
        expect(p.layout).toBe("auto")
        expect(p.canvas).toEqual(before.canvas)
        expect(p.projectors[0].region).toEqual(before.projectors[0].region)
        expect(p.seams).toEqual(before.seams)
    })

    it("ajusta a região à proporção da tela", () => {
        const p = setScreen(createProjection(), "p2", display("3", 1280, 800))
        expect(p.projectors[1].output).toEqual({ width: 1280, height: 800 })
        expect(p.projectors[1].region).toEqual({ x: 1632, y: -60, width: 1920, height: 1200 })
        expect(p.canvas).toEqual({ width: 3552, height: 1080 })
    })

    it("no modo manual, mantém início e largura e recalcula a altura", () => {
        const manual = setRegion(createProjection(), "p2", { start: 1712, size: 1840 })
        const p = setScreen(manual, "p2", display("3", 1280, 800))
        expect(p.layout).toBe("manual")
        expect(p.projectors[1].region).toEqual({ x: 1712, y: -35, width: 1840, height: 1150 })
        expect(p.projectors[0].region).toEqual({ x: 0, y: 0, width: 1920, height: 1080 })
        expect(p.canvas).toEqual({ width: 3552, height: 1080 })
        expect(p.seams).toEqual([{ start: 1712, end: 1920 }])
    })

    it("sem tela, mantém o tamanho de saída", () => {
        const p = setScreen(setScreen(createProjection(), "p2", display("3", 1280, 800)), "p2", null)
        expect(p.projectors[1].screen).toBeNull()
        expect(p.projectors[1].output).toEqual({ width: 1280, height: 800 })
    })
})

describe("cópias e ids", () => {
    it("não muda o objeto recebido", () => {
        const p = createProjection()
        const snapshot = JSON.parse(JSON.stringify(p))
        const results = [applyLayout(p, { count: 3, overlap: 100 }), setRegion(p, "p1", { start: -50, size: 2000 }), setSeam(p, 0, { start: 1700, end: 1800 }), setScreen(p, "p2", display("3", 1280, 800))]
        expect(p).toEqual(snapshot)

        // changing a result must not reach the original either
        results.forEach((result) => {
            expect(result).not.toBe(p)
            result.projectors[0].corners[0].x = 0.5
            result.projectors[0].gain[0] = 0.5
            result.seams[0].start = 1
        })
        expect(p).toEqual(snapshot)
    })

    it("monta o id da janela do projetor", () => {
        expect(projectorTargetId("abc", "p1")).toBe("abc#p1")
    })
})

describe("projectionIssues", () => {
    it("com projetores simulados, só não exige tela", () => {
        const environment = { displays: [display("1"), display("2")], operatorDisplayId: "1", windowed: false }
        const p = setScreen(createProjection(), "p1", display("1"))
        expect(projectionIssues(p, environment).map((a) => a.code)).toEqual(["operator_display", "no_display"])
        expect(projectionIssues(p, { ...environment, windowed: true }).map((a) => a.code)).toEqual(["operator_display"])
    })
})

describe("displayShortage", () => {
    const connected = ["1", "2", "3"].map((id) => display(id))
    const environment = { displays: connected, operatorDisplayId: "1", windowed: false }

    it("conta os projetores e a tela do operador", () => {
        expect(displayShortage(createProjection(2), environment)).toBeNull()
        expect(displayShortage(createProjection(3), environment)).toEqual({ needed: 4, connected: 3 })
        expect(displayShortage(createProjection(2), { ...environment, displays: connected.slice(0, 1) })).toEqual({ needed: 3, connected: 1 })
    })

    it("um projetor desconectado já tem o seu aviso, e não conta como tela que falta", () => {
        const both = withScreens(["2", "3"], connected)
        expect(displayShortage(both, { ...environment, displays: connected.slice(0, 2) })).toBeNull()
        expect(displayShortage(both, { ...environment, displays: connected.slice(0, 1) })).toBeNull()
        // mas falta uma para o terceiro
        const three = applyLayout(both, { count: 3 })
        expect(displayShortage(three, { ...environment, displays: connected.slice(0, 2) })).toEqual({ needed: 4, connected: 2 })
    })

    it("projetores simulados não precisam de tela", () => {
        expect(displayShortage(createProjection(4), { ...environment, windowed: true })).toBeNull()
    })
})

describe("canChangeWhileOn", () => {
    const displays = [display("1"), display("2"), display("3")]
    const p = withScreens(["2", "3"], displays)
    const canChange = (config: typeof p, operatorDisplayId = "1", connected = displays, inUse: { [id: string]: string | null } = { p1: "2", p2: "3" }) => canChangeWhileOn(config, projectionIssues(config, { displays: connected, operatorDisplayId, windowed: false }), inUse)

    it("aceita uma configuração válida, mesmo com um projetor ainda sem tela", () => {
        expect(canChange(applyLayout(p, { overlap: 200 }))).toBe(true)
        expect(canChange(applyLayout(p, { count: 3 }))).toBe(true)
    })

    it("aceita taxas diferentes, que são só um aviso", () => {
        const mixed = [display("1"), display("2"), display("3", 1920, 1080, 1, 50)]
        expect(canChange(withScreens(["2", "3"], mixed), "1", mixed)).toBe(true)
    })

    it("recusa tela repetida, desligada ou emenda sem sobreposição", () => {
        expect(canChange(setScreen(p, "p2", display("2")))).toBe(false)
        expect(canChange(p, "1", displays.slice(0, 2))).toBe(false)
        expect(canChange(setRegion(p, "p2", { start: 3000, size: 1920 }))).toBe(false)
    })

    it("aceita dar a outro projetor a tela de um que fica sem", () => {
        const connected = displays.slice(0, 2)
        const corrected = withScreens(["3", "2"], displays)
        expect(canChange(corrected, "1", connected, { p1: "2" })).toBe(true)
        expect(canChange(corrected, "1", connected, { p1: "1" })).toBe(false)
        expect(canChange(corrected, "1", connected, { p1: null })).toBe(false)
    })

    it("um projetor sem janela, com a tela desligada, não segura os outros; os outros problemas, sim", () => {
        const connected = displays.slice(0, 2)
        const lost = { p1: "2" }
        expect(canChange(p, "1", connected, lost)).toBe(true)
        expect(canChange(applyLayout(p, { overlap: 200 }), "1", connected, lost)).toBe(true)
        // P1 has a window, and nothing to show it on
        expect(canChange(setScreen(p, "p1", display("4")), "1", connected, lost)).toBe(false)
        expect(canChange(setRegion(p, "p2", { start: 3000, size: 1920 }), "1", connected, lost)).toBe(false)
        expect(canChange(setScreen(p, "p2", display("2")), "1", connected, lost)).toBe(false)
        expect(canChange(setScreen(p, "p2", display("1")), "1", connected, lost)).toBe(false)
    })

    it("recusa a tela do operador, menos quando o projetor já está nela", () => {
        expect(canChange(setScreen(p, "p2", display("1")))).toBe(false)
        // the operator moved the main window to the display P2 is using
        expect(canChange(p, "3")).toBe(true)
        // chosen, but ignored: P2 is still somewhere else
        expect(canChange(p, "3", displays, { p1: "2", p2: "1" })).toBe(false)
        expect(canChange(p, "3", displays, {})).toBe(false)
    })
})

describe("changesDisplay", () => {
    const p = withScreens(["2", "3"], [display("2"), display("3")])

    it("compara cada projetor com a tela em uso", () => {
        expect(changesDisplay(p, { p1: "2", p2: "3" })).toBe(false)
        expect(changesDisplay(applyLayout(p, { overlap: 200 }), { p1: "2", p2: "3" })).toBe(false)
        expect(changesDisplay(setScreen(p, "p2", display("4")), { p1: "2", p2: "3" })).toBe(true)
    })

    it("não conta o projetor que perdeu a janela, que não segura os ajustes dos outros", () => {
        expect(changesDisplay(p, { p1: "2" })).toBe(false)
        expect(changesDisplay(setScreen(p, "p2", display("4")), { p1: "2" })).toBe(false)
        expect(changesDisplay(setScreen(p, "p1", display("4")), { p1: "2" })).toBe(true)
        expect(changesDisplay(setScreen(p, "p1", null), { p1: "2" })).toBe(true)
    })

    it("não conta um projetor ainda sem tela, nem um simulado", () => {
        expect(changesDisplay(applyLayout(p, { count: 3 }), { p1: "2", p2: "3" })).toBe(false)
        expect(changesDisplay(createProjection(), { p1: null, p2: null })).toBe(false)
    })
})

describe("withoutWindow", () => {
    const p = withScreens(["2", "3"], [display("2"), display("3")])
    const ids = (config: typeof p, inUse: { [id: string]: string | null }) => withoutWindow(config, inUse).map((a) => a.id)

    it("só os que têm uma tela escolhida e nenhuma janela", () => {
        expect(ids(p, { p1: "2", p2: "3" })).toEqual([])
        expect(ids(p, { p1: "2" })).toEqual(["p2"])
        expect(ids(setScreen(p, "p2", display("4")), { p1: "2", p2: "3" })).toEqual([])
        // no display chosen, or simulated
        expect(ids(applyLayout(p, { count: 3 }), { p1: "2", p2: "3" })).toEqual([])
        expect(ids(createProjection(), { p1: null })).toEqual([])
    })
})

describe("isAutoLayout", () => {
    it("compara início e tamanho com o arranjo automático", () => {
        const p = createProjection()
        expect(isAutoLayout(p)).toBe(true)
        expect(isAutoLayout({ ...p, layout: "manual" })).toBe(true)
        expect(isAutoLayout(setRegion(p, "p2", { start: 1632, size: 1920 }))).toBe(true)
        expect(isAutoLayout(setRegion(p, "p2", { start: 1700, size: 1920 }))).toBe(false)
        expect(isAutoLayout(setRegion(p, "p1", { start: 0, size: 2000 }))).toBe(false)
    })
})

describe("fontSizeRatioFor", () => {
    it("mantém a letra do tamanho que teria em 1920 × 1080", () => {
        expect(fontSizeRatioFor({ width: 3552, height: 1080 })).toBe(54)
        expect(fontSizeRatioFor({ width: 1920, height: 1080 })).toBe(100)
    })
})

describe("moveSeamEdge", () => {
    const seam = (config = createProjection(), ...moves: ["start" | "end", number][]) => moves.reduce((a, [edge, position]) => moveSeamEdge(a, 0, edge, position), config).seams[0]
    const narrow = setSeam(createProjection(), 0, { start: 1680, end: 1840 })

    it("move uma borda e deixa a outra onde está", () => {
        expect(seam(narrow, ["start", 1700])).toEqual({ start: 1700, end: 1840 })
        expect(seam(narrow, ["end", 1800])).toEqual({ start: 1680, end: 1800 })
    })

    it("para na outra borda, sem empurrá-la, e na sobreposição", () => {
        expect(seam(narrow, ["start", 5000])).toEqual({ start: 1832, end: 1840 })
        expect(seam(narrow, ["end", 0])).toEqual({ start: 1680, end: 1688 })
        expect(seam(narrow, ["start", 0])).toEqual({ start: 1632, end: 1840 })
        expect(seam(narrow, ["end", 5000])).toEqual({ start: 1680, end: 1920 })
    })

    it("fica em pixels inteiros", () => {
        expect(seam(narrow, ["start", 1700.4], ["end", 1799.6])).toEqual({ start: 1700, end: 1800 })
    })

    it("numa sobreposição menor que o mínimo não há o que mover", () => {
        const tiny = applyLayout(createProjection(), { overlap: 4 })
        expect(seam(tiny, ["start", 1918], ["end", 1917])).toEqual(tiny.seams[0])
    })

    it("sem sobreposição, nada muda", () => {
        const apart = setRegion(createProjection(), "p2", { start: 2500, size: 1920 })
        expect(moveSeamEdge(apart, 0, "start", 1000)).toEqual(apart)
    })
})

describe("validBlending", () => {
    const withValues = (values: object, brightness?: any) => {
        const p = createProjection()
        p.projectors[0].brightness = brightness ?? 1
        return validBlending({ ...p, ...values })
    }

    it("não muda valores dentro das faixas", () => {
        const p = { ...setSeam(createProjection(3), 1, { start: 3300, end: 3400 }), gamma: 1.85, blackLevel: 0.03, curve: "smooth" as const }
        p.projectors[2].brightness = 0.94
        expect(validBlending(p)).toEqual(p)
    })

    it("fora da faixa, vale o limite mais próximo", () => {
        expect(withValues({ gamma: 0, blackLevel: -1 }, 0.1)).toMatchObject({ gamma: 1, blackLevel: 0, projectors: [{ brightness: 0.5 }, { brightness: 1 }] })
        expect(withValues({ gamma: 9, blackLevel: 3 }, 94)).toMatchObject({ gamma: 3, blackLevel: 0.2, projectors: [{ brightness: 1 }, { brightness: 1 }] })
    })

    it("o que não é um número nem uma curva vira o padrão", () => {
        for (const value of [undefined, null, NaN, "2"]) expect(withValues({ gamma: value, blackLevel: value, curve: value }, value ?? "")).toEqual(createProjection())
    })

    it("uma emenda impossível cabe na sobreposição, e uma que falta a ocupa inteira", () => {
        expect(withValues({ seams: [{ start: 1700, end: 1700 }] }).seams).toEqual([{ start: 1700, end: 1708 }])
        expect(withValues({ seams: [{ start: 0, end: 9000 }] }).seams).toEqual([{ start: 1632, end: 1920 }])
        expect(withValues({ seams: [] }).seams).toEqual([{ start: 1632, end: 1920 }])
        expect(withValues({ seams: [{ start: null, end: 1700 }] }).seams).toEqual([{ start: 1632, end: 1920 }])
    })
})
