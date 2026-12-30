// Draws one projector's region of the virtual canvas with WebGL, at the display's own pixel count.

import type { ProjectionConfig, ProjectorConfig } from "../../../../types/Projection"
import type { StreamFrame } from "../../drawer/live/streamCanvas"

// `region`: the projector's part of the frame, in fractions of it (x, y, width, height)
const VERTEX_SHADER = "attribute vec2 a;uniform vec4 region;varying vec2 v;void main(){v=region.xy+vec2(a.x+1.0,1.0-a.y)*0.5*region.zw;gl_Position=vec4(a,0.0,1.0);}"
const FRAGMENT_SHADER = [
    "precision highp float;varying vec2 v;uniform sampler2D frame;",
    "void main(){",
    // no light past the edge of the canvas
    " vec2 inside=step(vec2(0.0),v)*step(v,vec2(1.0));",
    // presented frames are always BGRA (senderWorker.ts)
    " gl_FragColor=vec4(texture2D(frame,v).bgr*inside.x*inside.y,1.0);}"
].join("")

export class ProjectionRenderer {
    private gl: WebGLRenderingContext | null = null
    private regionUniform: WebGLUniformLocation | null = null
    private region = [0, 0, 1, 1]
    private frameSize = "" // of the last frame, which stays in the texture

    configure(projector: ProjectorConfig, config: ProjectionConfig) {
        const { region } = projector
        const { width, height } = config.canvas
        this.region = [region.x / width, region.y / height, region.width / width, region.height / height]

        // a still picture sends no new frame
        if (this.gl && this.frameSize) this.render(this.gl)
    }

    /** false: no WebGL. The frame's buffer can be reused once this returns */
    draw(canvas: HTMLCanvasElement, frame: StreamFrame): boolean {
        if (!this.gl) this.gl = this.createContext(canvas)
        const gl = this.gl
        if (!gl) return false

        const { xres, yres } = frame
        const data = frame.data instanceof Uint8Array ? frame.data : new Uint8Array(frame.data)
        const size = `${xres}x${yres}`
        if (this.frameSize === size) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, xres, yres, gl.RGBA, gl.UNSIGNED_BYTE, data)
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, xres, yres, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
        this.frameSize = size

        this.render(gl)
        return true
    }

    destroy() {
        this.gl?.getExtension("WEBGL_lose_context")?.loseContext()
        this.gl = null
        this.frameSize = ""
    }

    private render(gl: WebGLRenderingContext) {
        const { canvas } = gl
        const width = Math.round(window.innerWidth * window.devicePixelRatio)
        const height = Math.round(window.innerHeight * window.devicePixelRatio)
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width
            canvas.height = height
        }

        gl.viewport(0, 0, width, height)
        gl.uniform4fv(this.regionUniform, this.region)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    private createContext(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
        const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false })
        const program = gl?.createProgram()
        if (!gl || !program) return null

        for (const [type, source] of [
            [gl.VERTEX_SHADER, VERTEX_SHADER],
            [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]
        ] as const) {
            const shader = gl.createShader(type)
            if (!shader) return null
            gl.shaderSource(shader, source)
            gl.compileShader(shader)
            gl.attachShader(program, shader)
        }
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
        gl.useProgram(program)
        this.regionUniform = gl.getUniformLocation(program, "region")

        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
        const position = gl.getAttribLocation(program, "a")
        gl.enableVertexAttribArray(position)
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
        // linear: the region is scaled when the projector's size differs from its part of the canvas
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

        return gl
    }
}
