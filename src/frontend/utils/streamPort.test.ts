import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

const posted: any[] = []
let receive: (event: { data: any }) => void
let onStreamFrame: typeof import("./streamPort").onStreamFrame

beforeAll(async () => {
    vi.stubGlobal("window", { addEventListener: (_type: string, listener: typeof receive) => (receive = listener), postMessage: (message: any) => posted.push(message) })
    onStreamFrame = (await import("./streamPort")).onStreamFrame
})
beforeEach(() => void (posted.length = 0))

const sendFrame = () => receive({ data: { type: "STREAM_FRAME", ipcChannel: "PRESENT", target: "a", slot: 1, xres: 1, yres: 1, data: new ArrayBuffer(4) } })
const microtasks = () => new Promise((resolve) => setTimeout(resolve))

describe("devolução do buffer de um quadro", () => {
    it("sem hold, volta logo após a entrega", async () => {
        const stop = onStreamFrame("PRESENT", () => {})
        sendFrame()
        expect(posted).toEqual([]) // só depois do flush do Svelte
        await microtasks()
        expect(posted).toMatchObject([{ type: "STREAM_ACK", target: "a", slot: 1 }])
        stop()
    })

    it("com hold, volta uma vez, quando o último solta", async () => {
        const releases: (() => void)[] = []
        const stops = [1, 2].map(() => onStreamFrame("PRESENT", ({ hold }) => releases.push(hold!())))
        sendFrame()
        releases[0]()
        releases[0]()
        await microtasks()
        expect(posted).toEqual([])

        releases[1]()
        await microtasks()
        expect(posted).toHaveLength(1)
        stops.forEach((stop) => stop())
    })
})
