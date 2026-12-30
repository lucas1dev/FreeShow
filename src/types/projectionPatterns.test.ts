import { describe, expect, it } from "vitest"
import { applyLayout, createProjection, setRegion, setSeam, type ProjectionConfig } from "./Projection"
import { gridCrosses, gridLight, gridLines, gridSquare } from "./projectionPatterns"

const CYAN = [0, 1, 1]
const RED = [1, 0, 0]
const WHITE = [1, 1, 1]
const BLACK = [0, 0, 0]

const row = createProjection() // 3552 x 1080, overlap 1632..1920

/** light of all projectors that reach this point, as it adds up on the wall. `moved`: how far the second one is from its place there */
const wall = (config: ProjectionConfig, x: number, y: number, moved = { x: 0, y: 0 }) =>
    config.projectors
        .map(({ region }, i) => {
            const at = i === 1 ? { x: x - moved.x, y: y - moved.y } : { x, y }
            const isLit = at.x >= region.x && at.x < region.x + region.width && at.y >= region.y && at.y < region.y + region.height
            return isLit ? gridLight(config, i, at) : BLACK
        })
        .reduce((sum, light) => sum.map((a, i) => a + light[i]))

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
        expect(gridLight(row, 0, { x: 1656, y: 60 })).toEqual(BLACK)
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

    describe("a cruz no meio de cada sobreposição", () => {
        const column = applyLayout(row, { arrangement: "column" }) // 1920 x 1872, overlap 792..1080

        it("uma linha de 9 px por toda a tela virtual, e uma barra de um lado ao outro da sobreposição", () => {
            const levels = (at: (away: number) => { x: number; y: number }) => [-5, -4.5, -4, -2, 0, 2, 4, 4.5, 5].map((away) => gridLight(row, 1, at(away))[0])
            const nine = [0, 0.5, 1, 1, 1, 1, 1, 0.5, 0]
            expect(levels((away) => ({ x: 1776 + away, y: 60 }))).toEqual(nine)
            expect(levels((away) => ({ x: 1700, y: 540 + away }))).toEqual(nine)
            for (const y of [1, 60, 500, 900, 1079]) {
                expect(gridLight(row, 0, { x: 1776, y })).toEqual(CYAN)
                expect(gridLight(row, 1, { x: 1776, y })).toEqual(RED)
            }
            for (const x of [1633, 1700, 1919]) {
                expect(gridLight(row, 0, { x, y: 540 })).toEqual(CYAN)
                expect(gridLight(row, 1, { x, y: 540 })).toEqual(RED)
            }
            // the bar ends with the overlap
            expect(gridLight(row, 0, { x: 1620, y: 540 })).toEqual(BLACK)
            expect(gridLight(row, 1, { x: 1932, y: 540 })).toEqual(BLACK)
        })

        it("em coluna, a linha é horizontal e a barra vertical", () => {
            for (const x of [1, 500, 1919]) expect(wall(column, x, 936)).toEqual(WHITE)
            for (const y of [793, 850, 1079]) expect(wall(column, 960, y)).toEqual(WHITE)
            expect(gridLight(column, 0, { x: 960, y: 780 })).toEqual(BLACK)
            expect(gridLight(column, 1, { x: 960, y: 1092 })).toEqual(BLACK)
        })

        it("um projetor no meio tem duas, e vale a sobreposição, não a emenda", () => {
            const three = applyLayout(row, { count: 3 })
            expect(gridCrosses(three, 0)).toEqual([{ start: 1632, end: 1920 }])
            expect(gridCrosses(three, 1)).toEqual([
                { start: 1632, end: 1920 },
                { start: 3264, end: 3552 }
            ])
            const seam = setSeam(three, 0, { start: 1640, end: 1660 })
            expect(gridCrosses(seam, 1)).toEqual(gridCrosses(three, 1))
            for (const x of [1776, 3408]) expect(wall(seam, x, 60)).toEqual(WHITE)
        })

        it("sem sobreposição não há cruz", () => {
            const apart = setRegion(row, "p2", { start: 2000, size: 1920 })
            expect([gridCrosses(apart, 0), gridCrosses(apart, 1)]).toEqual([[], []])
            // the middle of a square, which only a cross would light
            expect(wall(apart, 1960, 540)).toEqual(BLACK)
        })

        // `line` and `bar`: on the two arms of the cross. `alike`: on ordinary lines, which both projectors still reach when one is moved
        const cases = [
            { name: "em linha", config: row, square: 120, line: { x: 1776, y: 420 }, bar: { x: 1876, y: 540 }, alike: [{ x: 1836, y: 420 }, { x: 1800, y: 360 }] }, // prettier-ignore
            { name: "em coluna", config: column, square: 208, line: { x: 752, y: 936 }, bar: { x: 960, y: 980 }, alike: [{ x: 1168, y: 1040 }, { x: 1064, y: 1010 }] } // prettier-ignore
        ]
        it.each(cases)("um quadrado inteiro fora do lugar, $name: as linhas ainda se encontram, as cruzes não", ({ config, square, line, bar, alike }) => {
            for (const { x, y } of [line, bar, ...alike]) expect(wall(config, x, y)).toEqual(WHITE)

            const isRow = config === row
            for (const by of [square, -square]) {
                for (const isX of [true, false]) {
                    const moved = isX ? { x: by, y: 0 } : { x: 0, y: by }
                    for (const { x, y } of alike) expect(wall(config, x, y, moved)).toEqual(WHITE)

                    // the arm that crosses the movement: once in each colour, and never white
                    const arm = isX === isRow ? line : bar
                    expect(wall(config, arm.x, arm.y, moved)).toEqual(CYAN)
                    expect(wall(config, arm.x + moved.x, arm.y + moved.y, moved)).toEqual(RED)
                }
            }
        })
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
