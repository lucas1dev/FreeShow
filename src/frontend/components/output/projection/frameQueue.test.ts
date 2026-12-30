import { describe, expect, it } from "vitest"
import { FrameQueue } from "./frameQueue"

function createQueue(max: number) {
    const dropped: string[] = []
    return { queue: new FrameQueue<string>(max, (frame) => dropped.push(frame)), dropped }
}

describe("FrameQueue", () => {
    it("devolve os quadros na ordem de chegada", () => {
        const { queue, dropped } = createQueue(2)
        queue.push("a")
        queue.push("b")

        expect(queue.next()).toBe("a")
        expect(queue.next()).toBe("b")
        expect(dropped).toEqual([])
    })

    it("cheia, descarta o mais antigo", () => {
        const { queue, dropped } = createQueue(2)
        queue.push("a")
        queue.push("b")
        queue.push("c")

        expect(dropped).toEqual(["a"])
        expect(queue.next()).toBe("b")
        expect(queue.next()).toBe("c")
    })

    it("vazia, devolve null", () => {
        const { queue } = createQueue(2)
        expect(queue.next()).toBeNull()

        queue.push("a")
        queue.next()
        expect(queue.next()).toBeNull()
    })
})
