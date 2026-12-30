import { describe, expect, it } from "vitest"
import { croppingStyle } from "./cropping"

const wide = { width: 16, height: 9 }
const sides = (style: string) => ["margin-inline-start", "margin-inline-end", "margin-top", "margin-bottom"].map((name) => Number(style.match(new RegExp(`${name}: ([-\\d.]+)px`))?.[1] || 0))

describe("área do slide na janela da saída", () => {
    it("uma janela larga deixa as mesmas margens dos dois lados, em pixels da janela", () => {
        // 1920 px in the middle of 3000: with the margins of a 1920 px wide window the picture would pass the bottom
        const style = croppingStyle(undefined, wide, { width: 3000, height: 1080 })
        expect(sides(style)).toEqual([540, 540, 0, 0])
        expect(style).toContain("width: calc(100% - 1080px);")
    })

    it("uma janela alta deixa margens em cima e embaixo", () => {
        expect(sides(croppingStyle(undefined, wide, { width: 3840, height: 2400 }))).toEqual([0, 0, 120, 120])
    })

    it("na proporção do slide não muda nada, também com a sobra de um arredondamento", () => {
        for (const size of [
            { width: 1920, height: 1080 },
            { width: 3840, height: 2160 },
            { width: 1366, height: 768 }
        ])
            expect(croppingStyle(undefined, wide, size)).toBe("")
    })

    it("o recorte conta em pixels da janela", () => {
        // 200 px less at the left of 4K: 3640 x 2160 is left, and the slide is centered there
        expect(sides(croppingStyle({ top: 0, right: 0, bottom: 0, left: 200 }, wide, { width: 3840, height: 2160 }))).toEqual([200, 0, 56.25, 56.25])
    })

    it("com a resolução da saída como proporção, só o recorte", () => {
        expect(croppingStyle({ top: 0, right: 0, bottom: 0, left: 0 }, { width: 3000, height: 1080 }, { width: 3000, height: 1080 }, true)).toBe("")
        expect(sides(croppingStyle({ top: 10, right: 20, bottom: 30, left: 40 }, { width: 2940, height: 1040 }, { width: 3000, height: 1080 }, true))).toEqual([40, 20, 10, 30])
    })
})
