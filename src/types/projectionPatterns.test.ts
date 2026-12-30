import { describe, expect, it } from "vitest"
import { applyLayout, createProjection, setRegion, setSeam, type ProjectionConfig } from "./Projection"
import { gridLight, gridLines, gridSquare } from "./projectionPatterns"

const CYAN = [0, 1, 1]
const RED = [1, 0, 0]
const WHITE = [1, 1, 1]
const BLACK = [0, 0, 0]

const row = createProjection() // 3552 x 1080, overlap 1632..1920

/** light of all projectors that reach this point, as it adds up on the wall */
const wall = (config: ProjectionConfig, x: number, y: number) => config.projectors.map(({ region }, i) => (x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height ? gridLight(config, i, { x, y }) : BLACK)).reduce((sum, light) => sum.map((a, i) => a + light[i]))

describe("grade de teste", () => {
    it("quadrados de 1/9 do lado menor, centrados na tela virtual", () => {
        expect(gridSquare(row.canvas)).toBe(120)
        const { x, y } = gridLines(row.canvas)
        expect(y).toEqual([0, 120, 240, 360, 480, 600, 720, 840, 960, 1080])
        // the middle of the canvas is the middle of a square
        expect(x.filter((a) => Math.abs(a - 1776) < 100)).toEqual([1716, 1836])
        expect(x[0]).toBe(36)
        expect(x[x.length - 1]).toBe(3516)
    })

    it("em coluna também", () => {
        const { canvas } = applyLayout(row, { arrangement: "column" }) // 1920 x 1872
        const { x, y } = gridLines(canvas)
        expect(gridSquare(canvas)).toBe(208)
        expect([y[0], y[y.length - 1]]).toEqual([0, 1872])
        expect(x.map((a) => a - 960)).toEqual(x.map((a) => 960 - a).reverse())
    })

    it("linhas de 3 px, pretas em volta", () => {
        const acrossLine = [1712.5, 1713.5, 1714.5, 1715.5, 1716.5, 1717.5, 1718.5].map((x) => Number(gridLight(row, 1, { x, y: 60 })[0].toFixed(9)))
        expect(acrossLine).toEqual([0, 0, 0.5, 1, 1, 0.5, 0])
        expect(gridLight(row, 0, { x: 1776, y: 60 })).toEqual(BLACK)
    })

    it("cada linha listada é uma linha desenhada", () => {
        const { x, y } = gridLines(row.canvas)
        for (const at of x) expect(gridLight(row, 0, { x: at, y: 60 })).toEqual(CYAN)
        for (const at of y) expect(gridLight(row, 1, { x: 1776, y: at })).toEqual(RED)
    })

    it("onde dois projetores se encontram, a soma é branca, com qualquer quantidade deles", () => {
        for (const count of [2, 3, 4]) {
            const config = applyLayout(row, { count })
            const { x } = gridLines(config.canvas)
            for (let i = 1; i < count; i++) {
                const { start, end } = config.seams[i - 1]
                const shared = x.filter((a) => a > start && a < end)
                expect(shared.length).toBeGreaterThan(0)
                for (const at of shared) expect(wall(config, at, 60)).toEqual(WHITE)
            }
        }
    })

    it("um círculo branco por projetor, no centro da região dele", () => {
        // radius: 0.35 of 1080
        for (const [index, center] of [
            [0, 960],
            [1, 2592]
        ]) {
            expect(gridLight(row, index, { x: center, y: 540 - 378 })).toEqual(WHITE)
            expect(gridLight(row, index, { x: center + 378 * Math.SQRT1_2, y: 540 + 378 * Math.SQRT1_2 })).toEqual(WHITE)
            expect(gridLight(row, 1 - index, { x: center, y: 540 - 378 })).toEqual(BLACK)
        }

        const placed = setRegion(row, "p2", { start: 1700, size: 1600 }) // 1600 x 900
        const { region } = placed.projectors[1]
        expect(gridLight(placed, 1, { x: region.x + 800 + 315, y: region.y + 450 })).toEqual(WHITE)
    })

    it("a mesclagem e o brilho não mudam nada", () => {
        const [p1, p2] = row.projectors
        const adjusted = { ...setSeam(row, 0, { start: 1700, end: 1720 }), blackLevel: 0.1, gamma: 1.8, projectors: [{ ...p1, brightness: 0.5, gain: [0.5, 1, 1] as any }, p2] }
        for (const x of [100, 1700, 1716, 1836]) for (const index of [0, 1]) expect(gridLight(adjusted, index, { x, y: 60 })).toEqual(gridLight(row, index, { x, y: 60 }))
    })
})
