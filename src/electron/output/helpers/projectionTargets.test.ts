import { describe, expect, it } from "vitest"
import { displayLimitOf, lowestRefresh, outputIdOf, presentTargetsFor, windowedBounds } from "./projectionTargets"

describe("presentTargetsFor", () => {
    it("sem projetores, a própria saída desenha", () => {
        expect(presentTargetsFor("abc", [])).toEqual(["abc"])
    })

    it("com projetores, só as janelas deles desenham", () => {
        expect(presentTargetsFor("abc", ["p1", "p2"])).toEqual(["abc#p1", "abc#p2"])
    })
})

describe("lowestRefresh", () => {
    it("usa a menor taxa, arredondada", () => {
        expect(lowestRefresh([60, 144], 60)).toBe(60)
        expect(lowestRefresh([59.94, 60], 60)).toBe(60)
    })

    it("sem taxa conhecida, usa o valor padrão", () => {
        expect(lowestRefresh([], 60)).toBe(60)
        // Electron reports 0 when the system does not tell the rate
        expect(lowestRefresh([0], 60)).toBe(60)
        expect(lowestRefresh([0, 50], 60)).toBe(50)
    })
})

describe("displayLimitOf", () => {
    it("só o que se sabe: o M4 básico aceita três; os outros não têm limite conhecido", () => {
        expect(displayLimitOf("Apple M4")).toBe(3)
        for (const other of ["Apple M4 Pro", "Apple M4 Max", "Apple M1", "13th Gen Intel(R) Core(TM) i7", undefined]) expect(displayLimitOf(other)).toBeUndefined()
    })
})

describe("outputIdOf", () => {
    it("tira o projetor do id da janela", () => {
        expect(outputIdOf("abc#p1")).toBe("abc")
        expect(outputIdOf("abc")).toBe("abc")
    })
})

describe("windowedBounds", () => {
    // Retina display of 1710 x 1073 points: 960 x 540 points per window
    const output = { width: 1920, height: 1080 }
    const workArea = { x: 0, y: 34, width: 1710, height: 1039 }

    it("P1 à esquerda e P2 à direita, embaixo, em pixels físicos", () => {
        expect(windowedBounds(0, 2, output, workArea, 2)).toEqual({ x: 0, y: 533, width: 960, height: 540 })
        expect(windowedBounds(1, 2, output, workArea, 2)).toEqual({ x: 750, y: 533, width: 960, height: 540 })
    })

    it("espalha três janelas por igual", () => {
        expect([0, 1, 2].map((i) => windowedBounds(i, 3, output, workArea, 2).x)).toEqual([0, 375, 750])
    })
})
