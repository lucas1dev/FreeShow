import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { applyLayout, createProjection, type ProjectionConfig } from "../../../../types/Projection"
import { ProjectionRenderer } from "./ProjectionRenderer"

// WebGL only takes note of what each picture is drawn with

type Drawn = { frame: string; canvas: number; gamma: number }
type Uniforms = { [name: string]: number[] }
type FakeCanvas = ReturnType<typeof createCanvas>

let drawn: Drawn[] = []
let lastUniforms: Uniforms = {}
let canvases: FakeCanvas[] = []
let page: { append: (canvas: FakeCanvas) => void }
let onPage: FakeCanvas[] = []
let requests = 0

function createCanvas() {
    const listeners: { [type: string]: () => void } = {}
    const uniforms: Uniforms = {}
    const program = {}
    let isLost = false
    let frame = ""

    const fake: { [name: string]: any } = {
        createProgram: () => program,
        createShader: () => ({}),
        getProgramParameter: () => true,
        // as in Chromium: a lost context forgets its program, and refuses to look anything up without one
        getParameter: () => (isLost ? null : program),
        getUniformLocation: (of: object | null, name: string) => {
            if (!of) throw new TypeError("parameter 1 is not of type 'WebGLProgram'")
            return isLost ? null : name
        },
        uniform1f: (name: string | null, ...values: number[]) => name && (uniforms[name] = values),
        uniform2f: (name: string | null, ...values: number[]) => name && (uniforms[name] = values),
        texImage2D: (_target: number, _level: number, _format: number, width: number, height: number) => (frame = `${width}x${height}`),
        uniform3f: (name: string | null, ...values: number[]) => name && (uniforms[name] = values),
        drawArrays: () => {
            if (isLost) return
            drawn.push({ frame, canvas: uniforms.canvasAlong[0], gamma: uniforms.gamma[0] })
            lastUniforms = { ...uniforms }
        }
    }
    const canvas = {
        width: 0,
        height: 0,
        getContext: () => gl,
        addEventListener: (type: string, listener: () => void) => (listeners[type] = listener),
        remove: () => (onPage = onPage.filter((a) => a !== canvas)),
        lose: () => (isLost = true),
        tell: () => listeners.webglcontextlost()
    }
    const gl: any = new Proxy({ canvas, ...fake }, { get: (target: any, name) => target[name] ?? (String(name) === String(name).toUpperCase() ? 0 : () => null) })
    return canvas
}

beforeEach(() => {
    drawn = []
    canvases = []
    onPage = []
    requests = 0
    page = { append: (canvas) => onPage.push(canvas) }
    vi.stubGlobal("window", { innerWidth: 960, innerHeight: 540, devicePixelRatio: 2 })
    vi.stubGlobal("document", { createElement: () => canvases[canvases.push(createCanvas()) - 1] })
    vi.spyOn(performance, "now").mockImplementation(() => now)
})
afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

let now = 0
const first = createProjection() // 3552 x 1080
const wider = applyLayout(first, { overlap: 200 }) // 3640 x 1080
const frameOf = ({ canvas }: ProjectionConfig) => ({ xres: canvas.width, yres: canvas.height, format: "BGRA", data: new Uint8Array(0) }) as any

function createRenderer() {
    now = 10_000
    return new ProjectionRenderer(page as any, () => requests++)
}
/** already drawing `first` */
function createDrawing() {
    const renderer = createRenderer()
    renderer.configure({ projectorId: "p1", config: first })
    renderer.refresh(frameOf(first), now)
    now += 5_000
    drawn = []
    return renderer
}

describe("ProjectionRenderer", () => {
    it("uma tela virtual nova nunca é usada no quadro da anterior", () => {
        const renderer = createDrawing()
        renderer.configure({ projectorId: "p1", config: wider })
        renderer.refresh(null, (now += 16))
        renderer.refresh(frameOf(first), (now += 16))
        renderer.refresh(frameOf(wider), (now += 16))

        expect(drawn).toEqual([
            { frame: "3552x1080", canvas: 3552, gamma: 2.2 },
            { frame: "3640x1080", canvas: 3640, gamma: 2.2 }
        ])
    })

    it("o que não muda a tela virtual aparece na atualização seguinte, mesmo sem quadro novo", () => {
        const renderer = createDrawing()
        renderer.configure({ projectorId: "p1", config: { ...first, gamma: 1.8 } })
        renderer.refresh(null, (now += 16))
        renderer.refresh(null, (now += 16))

        expect(drawn).toEqual([{ frame: "3552x1080", canvas: 3552, gamma: 1.8 }])
    })

    it("aguenta um ajuste entre a perda do contexto e o aviso dela", () => {
        const renderer = createDrawing()
        canvases[0].lose()
        renderer.configure({ projectorId: "p1", config: { ...first, gamma: 1.8 } })
        renderer.refresh(frameOf(first), (now += 16))
        canvases[0].tell()
        expect(onPage).toEqual([])

        renderer.refresh(null, (now += 16))
        renderer.refresh(frameOf(first), (now += 16))
        expect(onPage).toEqual([canvases[1]])
        expect(drawn).toEqual([{ frame: "3552x1080", canvas: 3552, gamma: 1.8 }])
    })

    it("sem quadro nenhum, pede de novo uma vez por segundo, até chegar um", () => {
        const renderer = createRenderer()
        renderer.configure({ projectorId: "p1", config: first })
        const refreshFor = (ms: number) => {
            for (const end = now + ms; now < end; now += 16) renderer.refresh(null, now)
        }

        refreshFor(500)
        expect(requests).toBe(1)
        refreshFor(3_000)
        expect(requests).toBe(4)

        renderer.refresh(frameOf(first), now)
        refreshFor(3_000)
        expect(requests).toBe(4)
    })

    it("valores salvos fora da faixa não chegam à placa de vídeo", () => {
        const renderer = createDrawing()
        const [p1, p2] = first.projectors
        renderer.configure({ projectorId: "p1", config: { ...first, gamma: 0, blackLevel: null as any, seams: [{ start: 1700, end: 1700 }], projectors: [{ ...p1, brightness: undefined as any }, p2] } })
        renderer.refresh(null, (now += 16))
        expect(lastUniforms).toMatchObject({ gamma: [1], blackLevel: [0], fadeOut: [1700, 1708], gain: [1, 1, 1] })
    })

    it("sem mesclagem: peso 1 e sem levantar o preto, com o brilho; depois volta, com quadro parado", () => {
        const renderer = createDrawing()
        const [p1, p2] = first.projectors
        renderer.configure({ projectorId: "p1", config: { ...first, blackLevel: 0.03, projectors: [{ ...p1, brightness: 0.9 }, p2] } })
        renderer.refresh(null, (now += 16))
        const blended = lastUniforms
        expect(blended).toMatchObject({ fadeOut: [1632, 1920], overlapAfter: [1632, 1920], blackLevel: [0.03], gain: [0.9, 0.9, 0.9] })

        renderer.showUnblended(true)
        renderer.refresh(null, (now += 16))
        expect(lastUniforms.fadeOut[0]).toBeGreaterThan(3552)
        expect(lastUniforms.overlapAfter[0]).toBeGreaterThan(3552)
        expect(lastUniforms).toMatchObject({ blackLevel: [0], gain: [0.9, 0.9, 0.9] })

        renderer.showUnblended(false)
        renderer.refresh(null, (now += 16))
        expect(lastUniforms).toEqual(blended)
        expect(drawn).toHaveLength(3)
    })
})
