import { describe, expect, it } from "vitest"
import { applyLayout, createProjection, setRegion, setSeam } from "./Projection"
import { blendSignal, blendWeight, outputLevel, projectorBlack, projectorWeight, withoutBlending } from "./projectionMath"

const CURVES = ["cosine", "linear", "smooth"] as const

describe("curva da mesclagem", () => {
    it("as duas metades somam 100% de luz em qualquer ponto", () => {
        for (const curve of CURVES)
            for (const gamma of [1.8, 2.2, 2.6])
                for (let i = 0; i <= 100; i++) {
                    const t = i / 100
                    const light = blendSignal(curve, t, gamma) ** gamma + blendSignal(curve, 1 - t, gamma) ** gamma
                    expect(light).toBeCloseTo(1, 6)
                }
    })

    it("valores de referência com gama 2,2", () => {
        expect(blendSignal("cosine", 0.25, 2.2)).toBeCloseTo(0.4176, 4)
        expect(blendSignal("cosine", 0.5, 2.2)).toBeCloseTo(0.7297, 4)
    })

    it("cada curva tem a sua forma", () => {
        expect(blendWeight("cosine", 0.25)).toBeCloseTo(0.1464, 4)
        expect(blendWeight("linear", 0.25)).toBe(0.25)
        expect(blendWeight("smooth", 0.25)).toBeCloseTo(0.15625, 9)
    })

    it("fora da emenda, limita", () => {
        for (const curve of CURVES) {
            expect(blendWeight(curve, -3)).toBe(0)
            expect(blendWeight(curve, 4)).toBe(1)
        }
    })
})

describe("peso de cada projetor", () => {
    it("cortes desiguais também somam 100%", () => {
        const p = setSeam(createProjection(), 0, { start: 1680, end: 1840 })
        for (let x = 1632; x <= 1920; x++) expect(projectorWeight(p, 0, x) + projectorWeight(p, 1, x)).toBeCloseTo(1, 9)
        expect(projectorWeight(p, 0, 1840)).toBe(0)
        expect(projectorWeight(p, 1, 1680)).toBe(0)
    })

    it("sem vizinho, a borda da imagem fica inteira", () => {
        const p = createProjection()
        expect(projectorWeight(p, 0, 0)).toBe(1)
        expect(projectorWeight(p, 1, 3552)).toBe(1)
    })

    it("o projetor do meio tem uma emenda de cada lado", () => {
        const p = createProjection(3)
        expect(p.seams).toEqual([
            { start: 1632, end: 1920 },
            { start: 3264, end: 3552 }
        ])
        expect([1632, 1776, 1920, 2500, 3264, 3408, 3552].map((x) => +projectorWeight(p, 1, x).toFixed(9))).toEqual([0, 0.5, 1, 1, 1, 0.5, 0])
        for (let x = 0; x <= p.canvas.width; x += 4) expect([0, 1, 2].reduce((sum, i) => sum + projectorWeight(p, i, x), 0)).toBeCloseTo(1, 9)
    })

    it("em coluna, a posição é a altura na tela virtual", () => {
        const p = applyLayout(createProjection(), { arrangement: "column" })
        expect(p.seams).toEqual([{ start: 792, end: 1080 }])
        expect(projectorWeight(p, 0, 792)).toBe(1)
        expect(projectorWeight(p, 0, 936)).toBeCloseTo(0.5, 9)
        expect(projectorWeight(p, 1, 936)).toBeCloseTo(0.5, 9)
        expect(projectorWeight(p, 1, p.canvas.height)).toBe(1)
    })

    it("sem sobreposição não há o que apagar", () => {
        for (const start of [1920, 2500]) {
            const p = setRegion(createProjection(), "p2", { start, size: 1920 })
            for (const x of [0, 1700, 1800, 1920, 2600]) expect([projectorWeight(p, 0, x), projectorWeight(p, 1, x)]).toEqual([1, 1])
        }
    })
})

describe("compensação de preto", () => {
    it("preto só levanta o piso", () => {
        expect(outputLevel(0, 0.03)).toBeCloseTo(0.03)
        expect(outputLevel(1, 0.03)).toBe(1)
    })

    it("vale fora da sobreposição física, mesmo com a emenda mais estreita", () => {
        const p = { ...setSeam(createProjection(3), 0, { start: 1680, end: 1840 }), blackLevel: 0.03 }
        const at = (index: number, positions: number[]) => positions.map((x) => projectorBlack(p, index, x))
        expect(at(0, [0, 1631, 1632, 1660, 1860, 1919])).toEqual([0.03, 0.03, 0, 0, 0, 0])
        expect(at(1, [1632, 1900, 1920, 3263, 3264, 3551])).toEqual([0, 0, 0.03, 0.03, 0, 0])
        expect(at(2, [3264, 3551, 3552, 5000])).toEqual([0, 0, 0.03, 0.03])
    })
})

it("sem mesclagem, cada projetor dá toda a luz em toda parte, sem levantar o preto, e o resto fica", () => {
    const p = { ...setSeam(createProjection(3), 0, { start: 1680, end: 1840 }), blackLevel: 0.03 }
    p.projectors[1].brightness = 0.9
    const plain = withoutBlending(p)
    for (let x = 0; x <= p.canvas.width; x += 24) for (const i of [0, 1, 2]) expect([projectorWeight(plain, i, x), projectorBlack(plain, i, x)]).toEqual([1, 0])
    expect(plain.projectors).toEqual(p.projectors)
    expect(p.seams).toHaveLength(2)
})
