import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { applyLayout, createProjection, setRegion, setSeam, type ProjectionConfig, type ProjectorConfig } from "../../../../types/Projection"
import type { ProjectionPatternId } from "../../../../types/projectionPatterns"
import { WARPED_CELLS, buildMesh, moveCorner, moveMeshPoint } from "../../../../types/projectionGeometry"
import { ProjectionRenderer } from "./ProjectionRenderer"

// WebGL only takes note of what each picture is drawn with

type Drawn = { frame: string; canvas: number; gamma: number }
type Uniforms = { [name: string]: number[] }
type FakeCanvas = ReturnType<typeof createCanvas>

let drawn: Drawn[] = []
let lastUniforms: Uniforms = {}
let lastPicture: { vertices: number[]; triangles: number; isSmoothed: boolean } | null = null
let uploads = 0 // of vertices
let cleared = false // since the last picture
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
    let vertices: number[] = []
    let isSmoothed = false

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
        ARRAY_BUFFER: "vertices",
        LINEAR: "linear",
        NEAREST: "nearest",
        bufferData: (target: any, data: Float32Array) => {
            if (target !== "vertices") return
            vertices = [...data]
            uploads++
        },
        texParameteri: (_target: number, _name: number, value: any) => {
            if (value === "linear" || value === "nearest") isSmoothed = value === "linear"
        },
        clear: () => (cleared = true),
        drawElements: (_mode: number, count: number) => {
            if (isLost) return
            expect(cleared).toBe(true)
            cleared = false
            drawn.push({ frame, canvas: uniforms.canvasAlong[0], gamma: uniforms.gamma[0] })
            lastUniforms = { ...uniforms }
            lastPicture = { vertices, triangles: count / 3, isSmoothed }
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
    lastPicture = null
    uploads = 0
    cleared = false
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

    it("a grade é desenhada aqui, na cor de cada projetor; os outros padrões vêm no quadro", () => {
        const renderer = createDrawing()
        const show = (projectorId: string, pattern?: ProjectionPatternId) => {
            renderer.configure({ projectorId, config: first, pattern })
            renderer.refresh(null, (now += 16))
            return lastUniforms
        }

        expect(lastUniforms.gridSquare).toEqual([0])
        expect(show("p1", "grid")).toMatchObject({ canvasSize: [3552, 1080], gridSquare: [120], gridColor: [0, 1, 1], gridCircle: [960, 540, 378] })
        expect(show("p2", "grid")).toMatchObject({ gridSquare: [120], gridColor: [1, 0, 0], gridCircle: [2592, 540, 378] })
        expect(show("p1", "white").gridSquare).toEqual([0])
        show("p1", "grid")
        expect(show("p1").gridSquare).toEqual([0])
        expect(drawn).toHaveLength(5)
    })

    it("a cruz da grade fica na sobreposição de verdade, também sem mesclagem; sem vizinho, não há", () => {
        const renderer = createDrawing()
        const three = setSeam(applyLayout(first, { count: 3 }), 0, { start: 1700, end: 1800 })
        const show = (projectorId: string, config: ProjectionConfig) => {
            renderer.configure({ projectorId, config, pattern: "grid" })
            renderer.refresh(frameOf(config), (now += 16))
            return lastUniforms
        }

        const both = { firstCross: [1632, 1920], secondCross: [3264, 3552] }
        const none = [-1, -1]
        expect(show("p2", three)).toMatchObject({ ...both, gridAlong: [1, 0] })
        renderer.showUnblended(true)
        renderer.refresh(null, (now += 16))
        expect(lastUniforms).toMatchObject(both)
        renderer.showUnblended(false)

        expect(show("p1", three)).toMatchObject({ firstCross: [1632, 1920], secondCross: none })
        const apart = setRegion(first, "p2", { start: 2000, size: 1920 })
        expect(show("p1", apart)).toMatchObject({ firstCross: none, secondCross: none })
        expect(show("p2", applyLayout(first, { arrangement: "column" }))).toMatchObject({ firstCross: [792, 1080], secondCross: none, gridAlong: [0, 1] })
    })

    it("um projetor que troca de tela virtual com a grade no ar continua com ela", () => {
        const renderer = createDrawing()
        renderer.configure({ projectorId: "p1", config: first, pattern: "grid" })
        renderer.configure({ projectorId: "p1", config: wider, pattern: "grid" })
        renderer.refresh(null, (now += 16))
        renderer.refresh(frameOf(wider), (now += 16))
        expect(lastUniforms).toMatchObject({ canvasSize: [3640, 1080], gridSquare: [120] })
    })

    describe("geometria", () => {
        const [p1] = first.projectors
        const warped = moveMeshPoint(moveCorner(p1, 1, { x: 1905, y: 7 }), 8, { x: 1430, y: 298 })
        const show = (renderer: ProjectionRenderer, projector: Partial<ProjectorConfig>, config = first) => {
            renderer.configure({ projectorId: "p1", config: structuredClone({ ...config, projectors: [{ ...config.projectors[0], ...projector }, config.projectors[1]] }) })
            renderer.refresh(null, (now += 16))
        }

        it("sem ajuste, desenha um retângulo só, com a borda exata de cada pixel", () => {
            createDrawing()
            expect(lastPicture).toEqual({ vertices: [0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1], triangles: 2, isSmoothed: false })
        })

        it("com ajuste, desenha a malha, com um vértice em cada ponto dela, e suaviza", () => {
            const renderer = createDrawing()
            show(renderer, warped)
            expect(lastPicture).toEqual({ vertices: [...buildMesh(warped)], triangles: WARPED_CELLS.cols * WARPED_CELLS.rows * 2, isSmoothed: true })

            show(renderer, { corners: p1.corners, mesh: null })
            expect(lastPicture).toMatchObject({ triangles: 2, isSmoothed: false })
        })

        it("só calcula de novo quando a geometria muda", () => {
            const renderer = createDrawing()
            show(renderer, warped)
            const before = uploads
            show(renderer, warped, { ...first, gamma: 1.8 })
            renderer.refresh(frameOf(first), (now += 16))
            renderer.showUnblended(true)
            renderer.refresh(null, (now += 16))
            expect(uploads).toBe(before)
            show(renderer, moveCorner(warped, 0, { x: 5 }))
            expect(uploads).toBe(before + 1)
            expect(drawn).toHaveLength(5)
        })

        it("uma região ampliada, ou uma janela de outro tamanho, também suaviza", () => {
            const renderer = createDrawing()
            const larger = setRegion(first, "p2", { start: 1632, size: 1900 })
            renderer.configure({ projectorId: "p2", config: larger })
            renderer.refresh(frameOf(larger), (now += 16))
            expect(lastPicture?.isSmoothed).toBe(true)

            renderer.configure({ projectorId: "p1", config: first })
            renderer.refresh(frameOf(first), (now += 16))
            expect(lastPicture?.isSmoothed).toBe(false)
            vi.stubGlobal("window", { innerWidth: 961, innerHeight: 540, devicePixelRatio: 2 })
            renderer.resized()
            renderer.refresh(null, (now += 16))
            expect(lastPicture?.isSmoothed).toBe(true)
        })

        it("quando só a densidade de pixels muda, sem aviso da janela, também", () => {
            const renderer = createDrawing()
            expect(lastPicture?.isSmoothed).toBe(false)
            vi.stubGlobal("window", { innerWidth: 960, innerHeight: 540, devicePixelRatio: 1 })
            renderer.refresh(frameOf(first), (now += 16))
            expect(lastPicture?.isSmoothed).toBe(true)
            vi.stubGlobal("window", { innerWidth: 960, innerHeight: 540, devicePixelRatio: 2 })
            renderer.refresh(frameOf(first), (now += 16))
            expect(lastPicture?.isSmoothed).toBe(false)
        })

        it("um quadro de outro tamanho que a tela virtual também", () => {
            const renderer = createDrawing()
            renderer.refresh(frameOf({ ...first, canvas: { width: 1776, height: 540 } }), (now += 16))
            expect(lastPicture?.isSmoothed).toBe(true)
            renderer.refresh(frameOf(first), (now += 16))
            expect(lastPicture?.isSmoothed).toBe(false)
        })

        it("volta inteira depois de perder o contexto", () => {
            const renderer = createDrawing()
            show(renderer, warped)
            const before = lastPicture
            expect(before?.triangles).toBeGreaterThan(2)
            canvases[0].lose()
            canvases[0].tell()
            lastPicture = null
            renderer.refresh(frameOf(first), (now += 16))
            expect(lastPicture).toEqual(before)
        })

        it("cantos cruzados e malha quebrada não chegam à placa de vídeo", () => {
            const renderer = createDrawing()
            const [tl, tr, br, bl] = p1.corners
            show(renderer, { corners: [tr, tl, br, bl], mesh: { cols: 5, rows: 5, offsets: [], smooth: true } })
            expect(lastPicture).toMatchObject({ triangles: 2, isSmoothed: false })
        })
    })
})
