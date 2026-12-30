import { afterEach, beforeEach, describe, expect, it } from "vitest"
import type { Output } from "../../../types/Output"
import { RenderGroups } from "./RenderGroups"

const output = { name: "Pano", enabled: true, active: true, color: "", screen: null, invisible: true, style: "wide", bounds: { x: 0, y: 0, width: 3552, height: 1080 } } as Output

/** the page of an output is still, and shows this */
const shows = (id: string, content: string) => RenderGroups.setPageState(id, false, content, RenderGroups.stamp(id))

beforeEach(() => {
    for (const id of ["first", "second"]) {
        RenderGroups.register(id, output)
        RenderGroups.setRenderable(id, true)
    }
    RenderGroups.setSignatures({ first: "same", second: "same" })
    for (const id of ["first", "second"]) shows(id, "slide")
})
afterEach(() => ["first", "second"].forEach((id) => (RenderGroups.setAlone(id, false), RenderGroups.remove(id))))

describe("saída com algo só dela, como um padrão de teste", () => {
    it("deixa de dividir a página com uma saída igual, seja qual das duas desenha", () => {
        expect(RenderGroups.members("first")).toEqual(["first", "second"])
        for (const id of ["first", "second"]) {
            RenderGroups.setAlone(id, true)
            expect([RenderGroups.rendererOf("first"), RenderGroups.rendererOf("second")]).toEqual(["first", "second"])
            RenderGroups.setAlone(id, false)
            shows(id, "slide")
            expect(RenderGroups.rendererOf("second")).toBe(RenderGroups.rendererOf("first"))
        }
    })

    it("só volta a dividir quando a página dela não mostra mais o padrão", () => {
        RenderGroups.setAlone("second", true)
        shows("second", "slide and pattern")
        RenderGroups.setAlone("second", false)
        expect(RenderGroups.rendererOf("second")).toBe("second")
        shows("second", "slide")
        expect(RenderGroups.rendererOf("second")).toBe("first")
    })

    it("continua sozinha quando a página é feita de novo", () => {
        RenderGroups.setAlone("second", true)
        RenderGroups.remove("second")
        RenderGroups.register("second", output)
        RenderGroups.setRenderable("second", true)
        RenderGroups.setSignatures({ first: "same", second: "same" })
        shows("first", "slide")
        shows("second", "slide")
        expect(RenderGroups.rendererOf("second")).toBe("second")
    })
})
