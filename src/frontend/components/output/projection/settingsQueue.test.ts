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
        expect(new SettingsQueue().pick(null, 0)).toBeNull()
    })

    it("sem quadro na tela, vale a mais nova", () => {
        const queue = createQueue()
        queue.add(wider, 10_000)
        expect(queue.pick(null, 10_000)).toBe(wider)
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
})
