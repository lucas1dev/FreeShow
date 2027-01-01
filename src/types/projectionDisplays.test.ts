import { describe, expect, it } from "vitest"
import { createProjection, setScreen, type DisplayInfo, type ProjectionConfig } from "./Projection"
import { chooseDisplay, connectedDisplay, pictureFor, rebindDisplays, withSeen } from "./projectionDisplays"

const display = (id: number, x: number, label = "ZH521", size = { width: 1920, height: 1080 }): DisplayInfo => ({ id: String(id), label, scaleFactor: 1, frequency: 60, bounds: { x, y: 0, ...size } })
const operator = display(1, 0, "DELL")
const left = display(2, 1920)
const right = display(3, 3840)
const config = setScreen(setScreen(createProjection(), "p1", left), "p2", right)

/** ids of the displays that the projectors get; null: not connected */
function found(displays: DisplayInfo[], seen: DisplayInfo[] = [], saved: ProjectionConfig = config) {
    return idsIn(rebindDisplays(saved, displays, operator.id, seen), displays)
}

function idsIn({ projectors }: ProjectionConfig, displays: DisplayInfo[]) {
    return projectors.map(({ screen }) => connectedDisplay(screen, displays)?.id ?? null)
}

/** FreeShow stays open while the displays change: the last settings, and the ids after each change */
function follow(saved: ProjectionConfig, ...changes: DisplayInfo[][]) {
    let config = saved
    let seen: DisplayInfo[] = []
    const ids = changes.map((displays) => {
        config = rebindDisplays(config, displays, operator.id, seen)
        seen = withSeen(seen, displays)
        return idsIn(config, displays)
    })
    return { config, ids }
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
        expect(follow(config, [operator, left, right, spare], [operator, left, spare], [operator, left, spare, display(7, 9000)]).ids).toEqual([
            ["2", "3"],
            ["2", null],
            ["2", "7"]
        ])
    })

    it("com o FreeShow aberto, a que volta com o mesmo id é a mesma, também no lugar da outra", () => {
        const alone = display(3, 1920)
        expect(follow(config, [operator, left, right], [operator], [operator, alone], [operator, left, right]).ids).toEqual([
            ["2", "3"],
            [null, null],
            [null, "3"],
            ["2", "3"]
        ])
        // sem nenhuma tela por um instante
        expect(follow(config, [operator, left, right], [], [operator, alone]).ids[2]).toEqual([null, "3"])
    })

    it("os projetores ligam depois do FreeShow, um de cada vez, e os ids trocaram desde ontem", () => {
        const wasRight = display(2, 3840)
        const wasLeft = display(3, 1920)
        expect(follow(config, [operator], [operator, wasLeft], [operator, wasLeft, wasRight]).ids).toEqual([
            [null, null],
            ["3", null],
            ["3", "2"]
        ])
        expect(follow(config, [operator], [operator, wasRight], [operator, wasLeft, wasRight]).ids[2]).toEqual(["3", "2"])
        // sozinha, a da direita fica onde a outra estava, com o id que era dela
        expect(follow(config, [operator], [operator, display(2, 1920)], [operator, wasLeft, wasRight]).ids[2]).toEqual(["3", "2"])
    })

    it("sozinha, a da direita fica no lugar da esquerda: quando a outra liga, cada um tem a sua", () => {
        expect(follow(config, [operator], [operator, display(3, 1920)], [operator, left, right]).ids[2]).toEqual(["2", "3"])
    })

    it("as duas voltam com ids novos, uma de cada vez: idem", () => {
        expect(follow(config, [operator, left, right], [operator], [operator, display(7, 1920)], [operator, display(8, 1920), display(7, 3840)]).ids[3]).toEqual(["8", "7"])
    })

    it("o lugar salvo só muda com todos ligados: amanhã é ele que diz qual é qual", () => {
        const today = follow(config, [operator, left, right], [operator], [operator, display(3, 1920)]).config
        expect(today.projectors.map((a) => a.screen?.x)).toEqual([1920, 3840])
        expect(found([operator, display(3, 1920), display(2, 3840)], [], today)).toEqual(["3", "2"])
    })

    it("cada um ligou sozinho, no lugar do outro: dois palpites não são uma certeza", () => {
        const both = [operator, display(2, -1920), display(3, 1920)]
        const around = setScreen(setScreen(createProjection(), "p1", both[1]), "p2", both[2])
        const day = follow(around, [operator], [operator, display(2, 1920)], [operator], [operator, display(3, -1920)], both, [operator, display(2, 1920)])
        expect(day.ids[4]).toEqual(["2", "3"])
        // daí em diante é certeza
        expect(day.ids[5]).toEqual(["2", null])
        expect(day.config.projectors.map((a) => a.screen?.x)).toEqual([-1920, 1920])
    })

    it("idem, com os ids trocados e em um lugar que não é de nenhum", () => {
        const at = (id: number, x: number, y: number) => ({ ...display(id, x), bounds: { ...display(id, x).bounds, y } })
        const above = setScreen(setScreen(createProjection(), "p1", at(2, 1920, -180)), "p2", at(3, 3840, -180))
        expect(follow(above, [operator], [operator, at(3, 1920, 0)], [operator], [operator, at(2, 1920, 0)], [operator, at(3, 1920, -180), at(2, 3840, -180)]).ids[4]).toEqual(["3", "2"])
    })

    it("todos os iguais estão ligados, em outros lugares: a ordem em que estavam vale mais que o id", () => {
        expect(found([operator, display(3, 2560), display(2, 4480)])).toEqual(["3", "2"])
        // um deles caiu bem no lugar do outro
        expect(found([operator, display(3, 3840), display(2, 5760)])).toEqual(["3", "2"])
        // o da esquerda na parede é o da direita no sistema
        const crossed = setScreen(setScreen(createProjection(), "p1", right), "p2", left)
        expect(found([operator, display(7, 2560), display(8, 4480)], [], crossed)).toEqual(["8", "7"])
    })

    it("enquanto falta um, outra tela que chega não troca o que está ligado", () => {
        const moved = display(2, 3840)
        expect(follow(config, [operator, left], [operator, moved, display(5, 1920, "TV")], [operator, moved]).ids).toEqual([
            ["2", null],
            ["2", null],
            ["2", null]
        ])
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

describe("quaisquer que sejam os ids, os lugares e a ordem de ligar", () => {
    // the same numbers every time
    let seed = 11
    const random = (below: number) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff
        return (seed >> 8) % below
    }
    const shuffled = <T>(list: T[]): T[] => {
        const left = [...list]
        return list.map(() => left.splice(random(left.length), 1)[0])
    }

    for (const count of [2, 3, 4]) {
        it(`${count} iguais: depois de todos ligados uma vez, cada um tem sempre a sua`, () => {
            const all = [0, 1, 2, 3].slice(0, count)
            for (let run = 0; run < 500; run++) {
                let current = all.reduce((a, i) => setScreen(a, `p${i + 1}`, display(i + 2, 1920 * (i + 1))), createProjection(count))
                for (const day of [1, 2]) {
                    const ids = shuffled(all.map((i) => i + 2))
                    const shift = 640 * random(6)
                    let seen: DisplayInfo[] = []
                    let wereAllOn = false
                    const log = [`day ${day}: ${ids}`]
                    for (let change = 0; change < 6; change++) {
                        const on = all.filter(() => random(2))
                        const anywhere = shuffled([-1920, 1920, 2560, 3840, 5760, 7680])
                        const connected = on.map((i, n) => display(ids[i], on.length === count ? 1920 * (i + 1) + shift : anywhere[n]))
                        current = rebindDisplays(current, [operator, ...connected], operator.id, seen)
                        seen = withSeen(seen, [operator, ...connected])
                        wereAllOn ||= on.length === count
                        log.push(connected.map((a) => `${a.id}@${a.bounds.x}`).join(" "))
                        if (wereAllOn) expect(idsIn(current, connected), log.join(" | ")).toEqual(all.map((i) => (on.includes(i) ? String(ids[i]) : null)))
                    }
                }
            }
        })
    }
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

    it("com só um ligado, tomado pelo outro: o que o operador disse vale quando o outro liga", () => {
        const alone = [operator, display(3, 1920)]
        const seen = withSeen([operator], alone)
        const guess = rebindDisplays(config, alone, operator.id, [operator])
        expect(idsIn(guess, alone)).toEqual(["3", null])

        const corrected = chooseDisplay(guess, "p2", alone[1], alone)
        expect(idsIn(rebindDisplays(corrected, alone, operator.id, seen), alone)).toEqual([null, "3"])
        const both = rebindDisplays(corrected, all, operator.id, seen)
        expect(idsIn(both, all)).toEqual(["2", "3"])
        expect(both.projectors.map((a) => a.screen?.x)).toEqual([1920, 3840])
    })

    it("idem no dia seguinte, com os ids trocados: o lugar de cada projetor continua o de antes", () => {
        const alone = [operator, display(3, 1920)]
        const corrected = chooseDisplay(rebindDisplays(config, alone, operator.id, [operator]), "p2", alone[1], alone)
        expect(corrected.projectors.map((a) => a.screen?.x)).toEqual([1920, 3840])
        expect(found([operator, display(3, 1920), display(2, 3840)], [], corrected)).toEqual(["3", "2"])
    })

    it("três iguais, o da esquerda desligado: as duas correções valem quando ele liga, em qualquer ordem", () => {
        const three = [left, right, display(4, 5760)].reduce((a, b, i) => setScreen(a, `p${i + 1}`, b), createProjection(3))
        const without = [operator, display(3, 1920), display(4, 3840)]
        const every = [operator, left, right, display(4, 5760)]
        const corrections = [
            ["p2", without[1]],
            ["p3", without[2]]
        ] as const
        for (const order of [corrections, [...corrections].reverse()]) {
            let current = rebindDisplays(three, without, operator.id, [operator])
            expect(idsIn(current, without)).toEqual(["3", "4", null])
            for (const [projector, chosen] of order) current = chooseDisplay(current, projector, chosen, without)
            expect(idsIn(current, without)).toEqual([null, "3", "4"])
            current = rebindDisplays(current, every, operator.id, withSeen([operator], without))
            expect(idsIn(current, every)).toEqual(["2", "3", "4"])
            expect(current.projectors.map((a) => a.screen)).toEqual(three.projectors.map((a) => a.screen))
        }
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
