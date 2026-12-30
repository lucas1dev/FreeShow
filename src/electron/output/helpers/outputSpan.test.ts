import { describe, expect, it } from "vitest"
import { blockingIssues, projectionIssues, type DisplayInfo } from "../../../types/Projection"
import { spanDisplays } from "./outputSpan"

const display = (id: string, x: number, y: number, width: number, height: number, scaleFactor = 1): DisplayInfo => ({ id, label: id, bounds: { x, y, width, height }, scaleFactor, frequency: 60 })
// a laptop with the interface, a monitor and a tablet that starts lower
const laptop = display("1", 0, 0, 1710, 1112, 2)
const monitor = display("3", 1710, 0, 1920, 1080)
const tablet = display("5", 3630, 111, 1080, 810, 2)
const environment = { displays: [laptop, monitor, tablet], operatorDisplayId: "1", windowed: false }
const parts = (bounds: { x: number; y: number; width: number; height: number }, where = environment) => spanDisplays(bounds, where)?.projectors.map((a) => [a.screen?.id, a.area, a.region])

describe("saída comum sobre várias telas (macOS)", () => {
    it("cada tela mostra a parte que cobre, na posição e no tamanho escolhidos", () => {
        expect(parts({ x: 1710, y: 0, width: 3000, height: 1080 })).toEqual([
            ["3", { x: 1710, y: 0, width: 1920, height: 1080 }, { x: 0, y: 0, width: 1920, height: 1080 }],
            ["5", { x: 3630, y: 111, width: 1080, height: 810 }, { x: 1920, y: 111, width: 1080, height: 810 }]
        ])
    })

    it("uma saída menor que as telas não as cobre inteiras", () => {
        expect(parts({ x: 2710, y: 200, width: 1500, height: 500 })).toEqual([
            ["3", { x: 2710, y: 200, width: 920, height: 500 }, { x: 0, y: 0, width: 920, height: 500 }],
            ["5", { x: 3630, y: 200, width: 580, height: 500 }, { x: 920, y: 0, width: 580, height: 500 }]
        ])
    })

    it("em uma tela só, continua uma janela comum, também passando um pouco da borda", () => {
        expect(spanDisplays(monitor.bounds, environment)).toBe(null)
        expect(spanDisplays({ x: 1710, y: 0, width: 1960, height: 1080 }, environment)).toBe(null)
        expect(spanDisplays({ x: 9000, y: 0, width: 1920, height: 1080 }, environment)).toBe(null)
    })

    it("nunca cobre a tela do operador", () => {
        expect(parts({ x: 0, y: 0, width: 4710, height: 1080 })?.map(([id]) => id)).toEqual(["3", "5"])
        expect(spanDisplays({ x: 0, y: 0, width: 3630, height: 1080 }, environment)).toBe(null)
    })

    it("nada nela impede de ligar: não é uma panorâmica com falta de sobreposição", () => {
        const stacked = { ...environment, displays: [laptop, monitor, display("4", 1710, 1080, 1920, 1080), display("5", 3630, 0, 1920, 1080)] }
        const config = spanDisplays({ x: 1710, y: 0, width: 3840, height: 2160 }, stacked)!
        expect(config.projectors).toHaveLength(3)
        expect(config.canvas).toEqual({ width: 3840, height: 2160 })
        expect(blockingIssues(projectionIssues(config, stacked))).toEqual([])
    })
})
