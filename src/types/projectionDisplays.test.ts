import { describe, expect, it } from "vitest"
import { createProjection, setScreen, type DisplayInfo, type ProjectionConfig } from "./Projection"
import { chooseDisplay, connectedDisplay, pictureFor, rebindDisplays } from "./projectionDisplays"

const display = (id: number, x: number, label = "ZH521", size = { width: 1920, height: 1080 }): DisplayInfo => ({ id: String(id), label, scaleFactor: 1, frequency: 60, bounds: { x, y: 0, ...size } })
const operator = display(1, 0, "DELL")
const left = display(2, 1920)
const right = display(3, 3840)
const config = setScreen(setScreen(createProjection(), "p1", left), "p2", right)

/** ids of the displays that the projectors get; null: not connected */
function found(displays: DisplayInfo[], previous: DisplayInfo[] = [], saved: ProjectionConfig = config) {
    const rebound = rebindDisplays(saved, displays, operator.id, previous)
    return rebound.projectors.map(({ screen }) => connectedDisplay(screen, displays)?.id ?? null)
}

describe("achar de novo a tela de cada projetor", () => {
    it("as mesmas telas: nada muda", () => {
        expect(rebindDisplays(config, [operator, left, right], "1")).toBe(config)
    })

    it("id novo, mesmo nome: cada um volta para o seu lugar", () => {
        expect(found([operator, display(7, 3840), display(8, 1920)])).toEqual(["8", "7"])
    })

    it("o macOS numera telas de mesmo nome só enquanto as duas estão ligadas", () => {
        expect(found([operator, display(7, 1920, "ZH521 (1)"), display(8, 3840, "ZH521 (2)")])).toEqual(["7", "8"])
        expect(found([operator, display(8, 3840, "ZH521")])).toEqual([null, "8"])
    })

    it("os ids andaram uma posição: o lugar vale mais que o id", () => {
        expect(found([operator, display(3, 1920), display(4, 3840)])).toEqual(["3", "4"])
    })

    it("as posições também mudaram: da esquerda para a direita, e nunca a mesma tela para os dois", () => {
        expect(found([operator, display(8, 9000), display(7, 5000)])).toEqual(["7", "8"])
        expect(found([operator, display(7, 5000)])).toEqual(["7", null])
    })

    it("um sobre o outro: de cima para baixo", () => {
        const column: ProjectionConfig = { ...config, arrangement: "column" }
        const at = (id: number, y: number) => ({ ...display(id, 0), bounds: { x: 0, y, width: 1920, height: 1080 } })
        expect(found([at(8, 3000), at(7, 2000)], [], column)).toEqual(["7", "8"])
    })

    it("a tela do operador ficou com o id de um projetor: nenhuma janela vai para ela", () => {
        const swapped = [{ ...operator, id: "2" }, display(1, 1920), right]
        const rebound = rebindDisplays(config, swapped, "2")
        expect(rebound.projectors.map((a) => a.screen?.id)).toEqual(["1", "3"])
        // sem o projetor, o id antigo não serve para a tela do operador
        expect(found([{ ...operator, id: "2" }, right])).toEqual([null, "3"])
    })

    it("uma tela igual às dos projetores, mas onde está o FreeShow, não é usada no lugar da que falta", () => {
        const twin = display(1, 0)
        const rebound = rebindDisplays(config, [twin, right], "1")
        expect(rebound.projectors.map((a) => a.screen?.id)).toEqual(["2", "3"])
    })

    it("o FreeShow está na tela do próprio projetor: continua sendo a dele, com o aviso de sempre", () => {
        expect(rebindDisplays(config, [left, right], "2")).toBe(config)
    })

    it("enquanto estão ligadas, mudar o arranjo no sistema não troca os projetores", () => {
        const before = [operator, left, right]
        const after = [operator, display(2, 3840), display(3, 1920)]
        expect(found(after, before)).toEqual(["2", "3"])
        // e o lugar novo passa a valer
        const rebound = rebindDisplays(config, after, "1", before)
        expect(rebound.projectors.map((a) => a.screen?.x)).toEqual([3840, 1920])
    })

    it("com o FreeShow aberto, só uma tela que acabou de chegar pode ser a que faltava", () => {
        const spare = display(9, 5760)
        expect(found([operator, left, spare], [operator, left, right, spare])).toEqual(["2", null])
        expect(found([operator, left, spare, display(7, 9000)], [operator, left, spare])).toEqual(["2", "7"])
    })

    it("com o FreeShow aberto, a que volta com o mesmo id é a mesma, também no lugar da outra", () => {
        expect(found([operator, display(3, 1920)], [operator])).toEqual([null, "3"])
    })

    it("o que sobrou tem o id de um e o lugar do outro: é de um só", () => {
        const rebound = rebindDisplays(config, [operator, display(2, 3840)], "1")
        expect(rebound.projectors.map((a) => a.screen?.id)).toEqual(["", "2"])
        expect(found([operator, display(2, 3840)])).toEqual([null, "2"])
        expect(found([operator, display(2, 3840), display(5, 1920)], [], rebound)).toEqual(["5", "2"])
    })

    it("voltou em outra resolução: ainda é a tela dele, e a calibração não muda", () => {
        const small = display(9, 3840, "ZH521", { width: 1280, height: 720 })
        const rebound = rebindDisplays(config, [operator, left, small], "1")
        expect(rebound.projectors[1]).toEqual({ ...config.projectors[1], screen: { ...config.projectors[1].screen, id: "9" } })
    })

    it("entre duas com o nome dele, a que tem a resolução certa", () => {
        const other = display(8, 5760, "ZH521", { width: 1280, height: 720 })
        expect(found([operator, other, left, display(9, 9000)])).toEqual(["2", "9"])
    })

    it("uma tela com outro nome não serve, mesmo com o id ou a resolução dele", () => {
        expect(found([operator, left, display(3, 3840, "Retorno do palco")])).toEqual(["2", null])
    })

    it("sem nome, só o id ou o lugar servem", () => {
        const unnamed = setScreen(setScreen(createProjection(), "p1", { ...left, label: "" }), "p2", { ...right, label: "" })
        expect(found([operator, { ...left, label: "" }, { ...display(9, 3840), label: "" }], [], unnamed)).toEqual(["2", "9"])
        expect(found([operator, { ...left, label: "" }, { ...display(9, 7000), label: "" }], [], unnamed)).toEqual(["2", null])
    })

    it("uma calibração antiga, sem o lugar salvo, vale pelo id e pelo nome, e ganha o lugar", () => {
        const old: ProjectionConfig = JSON.parse(JSON.stringify(config))
        old.projectors.forEach((a) => {
            delete a.screen!.x
            delete a.screen!.y
        })
        const rebound = rebindDisplays(old, [operator, left, right], "1")
        expect(rebound).toEqual(config)
        expect(found([operator, display(3, 1920), display(2, 3840)], [], old)).toEqual(["2", "3"])
    })

    it("um projetor sem tela escolhida, ou simulado, continua sem", () => {
        const partly = setScreen(config, "p2", null)
        expect(rebindDisplays(partly, [operator, left, right], "1")).toBe(partly)
    })
})

describe("escolher a tela de um projetor", () => {
    const screens = (config: ProjectionConfig) => config.projectors.map((a) => a.screen?.id)
    const all = [operator, left, right]

    it("a do outro projetor: os dois trocam, cada um com o tamanho da sua, e a calibração fica", () => {
        const small = display(3, 3840, "ZH521", { width: 1280, height: 720 })
        const mixed = setScreen(config, "p2", small)
        const swapped = chooseDisplay(mixed, "p1", small, [operator, left, small])
        expect(screens(swapped)).toEqual(["3", "2"])
        expect(swapped.projectors.map((a) => a.output.width)).toEqual([1280, 1920])
        expect(chooseDisplay(swapped, "p1", left, [operator, left, small])).toEqual(mixed)

        const same = chooseDisplay(config, "p2", left, all)
        expect(screens(same)).toEqual(["3", "2"])
        expect(same.projectors.map((a) => [a.region, a.corners])).toEqual(config.projectors.map((a) => [a.region, a.corners]))
    })

    it("uma livre, ou ainda sem nenhuma: só muda a dele", () => {
        expect(screens(chooseDisplay(config, "p1", display(5, 9000), all))).toEqual(["5", "3"])
        expect(screens(chooseDisplay(setScreen(config, "p1", null), "p1", right, all))).toEqual(["3", "3"])
    })
})

describe("o que mostrar quando um projetor cai", () => {
    const fit: ProjectionConfig = { ...config, onLost: "fit", blackLevel: 0.1 }

    it("manter: cada um segue com a parte dele", () => {
        expect(pictureFor(config, ["p1"])).toBe(config)
    })

    it("imagem inteira: o que sobrou mostra toda a tela virtual, sem emenda e sem deformar", () => {
        const picture = pictureFor(fit, ["p1"])
        expect(picture.projectors.map((a) => a.id)).toEqual(["p1"])
        expect(picture.projectors[0].region).toEqual({ x: 0, y: -459, width: 3552, height: 1998 })
        expect(picture.seams).toEqual([])
        expect(picture.blackLevel).toBe(0)
        expect(picture.canvas).toEqual(fit.canvas)
        expect(picture.projectors[0].corners).toEqual(fit.projectors[0].corners)
    })

    it("imagem inteira, um sobre o outro: sobra preto dos lados", () => {
        const column: ProjectionConfig = { ...createProjection(), onLost: "fit", arrangement: "column", canvas: { width: 1920, height: 1872 } }
        expect(pictureFor(column, ["p2"]).projectors[0].region).toEqual({ x: -704, y: 0, width: 3328, height: 1872 })
    })

    it("imagem inteira: com todos ligados, ou com mais de um ainda ligado, nada muda", () => {
        const three: ProjectionConfig = { ...createProjection(3), onLost: "fit" }
        expect(pictureFor(fit, ["p1", "p2"])).toBe(fit)
        expect(pictureFor(three, ["p1", "p3"])).toBe(three)
        expect(pictureFor(three, ["p3"]).projectors[0].region.width).toBe(three.canvas.width)
    })
})
