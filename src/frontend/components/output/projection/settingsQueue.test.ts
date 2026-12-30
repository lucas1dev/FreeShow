import { describe, expect, it } from "vitest"
import { applyLayout, createProjection, type ProjectionConfig } from "../../../../types/Projection"
import { SettingsQueue } from "./settingsQueue"

const settings = (config: ProjectionConfig) => ({ projectorId: "p1", config })
const first = settings(createProjection()) // 3552 x 1080
const wider = settings(applyLayout(first.config, { overlap: 200 })) // 3640 x 1080
const widest = settings(applyLayout(first.config, { overlap: 100 })) // 3740 x 1080
const withGamma = ({ config }: typeof first, gamma: number) => settings({ ...config, gamma })
const sizeOf = ({ config }: typeof first) => ({ ...config.canvas })

/** already drawing `first` */
function createQueue() {
    const queue = new SettingsQueue()
    queue.add(first, 0)
    queue.pick(sizeOf(first), 5000)
    return queue
}

describe("SettingsQueue", () => {
    it("sem nada recebido, devolve null", () => {
        expect(new SettingsQueue().pick(sizeOf(first), 0)).toBeNull()
    })

    it("o que não muda a tela virtual vale na hora", () => {
        const queue = createQueue()
        const adjusted = withGamma(first, 1.8)
        queue.add(adjusted, 10_000)
        expect(queue.pick(sizeOf(first), 10_000)).toBe(adjusted)
    })

    it("uma tela virtual nova espera o primeiro quadro do tamanho dela", () => {
        const queue = createQueue()
        queue.add(wider, 10_000)
        expect(queue.pick(sizeOf(first), 10_000)).toBe(first)
        expect(queue.pick(sizeOf(first), 10_500)).toBe(first)
        expect(queue.pick(sizeOf(wider), 10_516)).toBe(wider)
        expect(queue.pick(sizeOf(wider), 60_000)).toBe(wider)
    })

    it("sem esse quadro em um segundo, vale assim mesmo", () => {
        const queue = createQueue()
        queue.add(wider, 10_000)
        expect(queue.pick(sizeOf(first), 10_999)).toBe(first)
        expect(queue.pick(sizeOf(first), 11_000)).toBe(wider)
        expect(queue.pick(sizeOf(first), 11_016)).toBe(wider)

        // and from there on, what does not change the canvas is immediate again
        const adjusted = withGamma(wider, 1.8)
        queue.add(adjusted, 20_000)
        expect(queue.pick(sizeOf(first), 20_000)).toBe(adjusted)
    })

    it("um ajuste feito durante a espera entra junto com a tela virtual nova", () => {
        const queue = createQueue()
        const adjusted = withGamma(wider, 1.8)
        queue.add(wider, 10_000)
        queue.add(adjusted, 10_100)
        expect(queue.pick(sizeOf(first), 10_100)).toBe(first)
        expect(queue.pick(sizeOf(wider), 10_200)).toBe(adjusted)
    })

    it("em mudanças seguidas, cada quadro usa as do tamanho dele", () => {
        const queue = createQueue()
        queue.add(wider, 10_000)
        queue.add(widest, 10_050)
        expect(queue.pick(sizeOf(first), 10_050)).toBe(first)
        expect(queue.pick(sizeOf(wider), 10_100)).toBe(wider)
        expect(queue.pick(sizeOf(widest), 10_150)).toBe(widest)
    })

    it("ir e voltar antes do quadro chegar também não desloca a imagem", () => {
        const queue = createQueue()
        const back = withGamma(first, 1.8)
        queue.add(wider, 10_000)
        queue.add(back, 10_050)
        expect(queue.pick(sizeOf(first), 10_050)).toBe(back)
        expect(queue.pick(sizeOf(wider), 10_100)).toBe(wider)
        expect(queue.pick(sizeOf(first), 10_150)).toBe(back)
    })

    it("quadros de outro tamanho, que nenhuma pediu, seguem com as que estão em uso", () => {
        const queue = createQueue()
        const other = { width: 1920, height: 1080 }
        queue.add(wider, 10_000)
        expect(queue.pick(other, 10_100)).toBe(first)
        expect(queue.pick(other, 11_000)).toBe(wider)
    })

    it("ajustes seguidos na tela virtual nova não adiam o limite dela", () => {
        const queue = createQueue()
        queue.add(wider, 10_000)
        let latest = wider
        for (let now = 10_100; now < 11_000; now += 100) {
            latest = withGamma(wider, now / 10_000)
            queue.add(latest, now)
            expect(queue.pick(sizeOf(first), now)).toBe(first)
        }
        expect(queue.pick(sizeOf(first), 11_000)).toBe(latest)
    })

    it("telas virtuais novas sem parar, sem nenhum quadro delas, esperam no máximo dois segundos", () => {
        const queue = createQueue()
        const sizes = [wider, widest]
        for (let now = 10_000, i = 0; now < 12_000; now += 100, i++) {
            queue.add(sizes[i % 2], now)
            expect(queue.pick(sizeOf(first), now)).toBe(first)
        }
        expect(queue.pick(sizeOf(first), 12_000)).toBe(widest)
    })

    it("enquanto os quadros acompanham as mudanças, mesmo atrasados, o máximo não corta a espera", () => {
        const queue = createQueue()
        const sizes = [wider, widest]
        queue.add(first, 10_000)
        for (let now = 10_100, i = 0; now < 20_000; now += 100, i++) {
            queue.add(sizes[i % 2], now)
            // the frame of the change before this one
            const late = i ? sizes[(i - 1) % 2] : first
            expect(queue.pick(sizeOf(late), now)).toBe(late)
        }
    })
})
