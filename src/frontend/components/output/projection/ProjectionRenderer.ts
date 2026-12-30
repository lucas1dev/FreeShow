// Draws one projector's part of the virtual canvas with WebGL, at the display's own pixel count.

import { BLEND_CURVES, validBlending, type ProjectorConfig, type Size } from "../../../../types/Projection"
import { WARPED_CELLS, buildMesh, isWarped, meshTriangles, validGeometry } from "../../../../types/projectionGeometry"
import { projectorEdges, withoutBlending } from "../../../../types/projectionMath"
import { gridCircle, gridColor, gridCrosses, gridSquare } from "../../../../types/projectionPatterns"
import type { StreamFrame } from "../../drawer/live/streamCanvas"
import { SettingsQueue, isSameSize, type ProjectorSettings } from "./settingsQueue"

// `place`: where the projector shows this point of its picture (projectionGeometry.ts), both 0..1 from the top left.
// `region`: the projector's part of the canvas (x, y, width, height). It and `point` are fractions of the canvas
const VERTEX_SHADER = `
attribute vec2 place;
attribute vec2 picture;
uniform vec4 region;
varying vec2 point;

void main() {
    point = region.xy + picture * region.zw;
    gl_Position = vec4(place.x * 2.0 - 1.0, 1.0 - place.y * 2.0, 0.0, 1.0);
}`

// The formulas of projectionMath.ts and projectionPatterns.ts, under the same names: change both together.
// Ranges are (start, end) in canvas px, along the arrangement axis
const FRAGMENT_SHADER = `
precision highp float;

varying vec2 point;
uniform sampler2D frame;
uniform vec2 canvasAlong; // canvas size along the arrangement axis, 0 across it
uniform vec2 fadeIn;
uniform vec2 fadeOut;
uniform vec2 overlapBefore;
uniform vec2 overlapAfter;
uniform int curve; // index in BLEND_CURVES
uniform float gamma;
uniform vec3 gain; // with the brightness
uniform float blackLevel;
// the test pattern "grid", in canvas px
uniform float gridSquare; // 0: the picture is shown
uniform vec2 canvasSize;
uniform vec3 gridColor;
uniform vec3 gridCircle; // x, y, radius
uniform vec2 gridAlong; // (1, 0) or (0, 1): the arrangement axis
uniform vec2 firstCross; // the overlap it is in, empty when there is none
uniform vec2 secondCross;
const float GRID_LINE = 3.0;
const float GRID_CROSS = 9.0;

float blendWeight(float t) {
    float x = clamp(t, 0.0, 1.0);

    if (curve == 1) return x;
    if (curve == 2) return x * x * (3.0 - 2.0 * x);
    return 0.5 - 0.5 * cos(3.14159265 * x);
}

float projectorWeight(float position) {
    float before = blendWeight((position - fadeIn.x) / (fadeIn.y - fadeIn.x));
    float after = blendWeight((fadeOut.y - position) / (fadeOut.y - fadeOut.x));
    return before * after;
}

bool isWithin(vec2 range, float position) {
    return position >= range.x && position < range.y;
}

float projectorBlack(float position) {
    return isWithin(overlapBefore, position) || isWithin(overlapAfter, position) ? 0.0 : blackLevel;
}

vec3 outputLevel(vec3 signal, float black) {
    return black + (1.0 - black) * signal;
}

vec3 picture() {
    float position = dot(point, canvasAlong);

    // presented frames are always BGRA (senderWorker.ts)
    // cos(0) can be a bit above 1, and a negative number has no power
    float weight = clamp(projectorWeight(position), 0.0, 1.0);
    vec3 signal = texture2D(frame, point).bgr * pow(weight, 1.0 / gamma) * gain;
    return outputLevel(signal, projectorBlack(position));
}

float lineCoverage(float away, float width) {
    return clamp(width * 0.5 + 0.5 - away, 0.0, 1.0);
}

float gridCross(vec2 overlap, vec2 position) {
    if (overlap.x >= overlap.y) return 0.0;

    float along = dot(position, gridAlong);
    float toLine = abs(along - (overlap.x + overlap.y) * 0.5);
    float toBar = abs(dot(position - canvasSize * 0.5, gridAlong.yx));
    return lineCoverage(isWithin(overlap, along) ? min(toLine, toBar) : toLine, GRID_CROSS);
}

vec3 gridLight(vec2 position) {
    vec2 toLine = abs(fract((position - canvasSize * 0.5) / gridSquare) - 0.5) * gridSquare;
    float line = lineCoverage(min(toLine.x, toLine.y), GRID_LINE);
    float crosses = max(gridCross(firstCross, position), gridCross(secondCross, position));
    float circle = lineCoverage(abs(distance(position, gridCircle.xy) - gridCircle.z), GRID_LINE);
    return max(gridColor * max(line, crosses), circle);
}

void main() {
    vec3 color = gridSquare > 0.0 ? gridLight(point * canvasSize) : picture();

    // no light past the edge of the canvas
    vec2 inside = step(vec2(0.0), point) * step(point, vec2(1.0));
    gl_FragColor = vec4(color * inside.x * inside.y, 1.0);
}`

const PLAIN_CELLS = { cols: 1, rows: 1 }
const NO_CROSS = { start: -1, end: -1 }

// between attempts to get WebGL, which the system can refuse for a while after the graphics card restarted,
// and between requests for a first frame
const RETRY_MS = 1000

export class ProjectionRenderer {
    private gl: WebGLRenderingContext | null = null
    private program: WebGLProgram | null = null
    private nextAttempt = 0
    private nextRequest = 0
    private reportedFailure = false

    private settings = new SettingsQueue()
    private isUnblended = false
    private frameSize: Size | null = null // of the last frame, which stays in the texture
    private drawn: ProjectorSettings | null = null // null: draw again, even without a new frame
    private geometry = "" // in the graphics card
    private isWarped = false
    private triangles = 0

    /** `page`: gets the canvas while there is something to draw with; `requestFrame`: a still picture sends no frame by itself */
    constructor(
        private page: HTMLElement,
        private requestFrame: () => void
    ) {}

    configure({ projectorId, config, pattern }: ProjectorSettings) {
        this.settings.add({ projectorId, config: validGeometry(validBlending(config)), pattern }, performance.now())
    }

    showUnblended(isUnblended: boolean) {
        this.isUnblended = isUnblended
        this.drawn = null
    }

    /** the window has another size */
    resized() {
        this.drawn = null
    }

    /** call on every display refresh, with the next frame if there is one. Its buffer can be reused once this returns */
    refresh(frame: StreamFrame | null, now: number) {
        const gl = this.gl || this.restart(now)
        if (!gl) return
        if (frame) this.upload(gl, frame)
        if (!this.frameSize) return this.askForFrame(now)

        const settings = this.settings.pick(this.frameSize, now)
        if (settings && (frame || settings !== this.drawn)) this.draw(gl, settings)
    }

    // a request can get lost, as while the output is being made again
    private askForFrame(now: number) {
        if (now < this.nextRequest) return
        this.nextRequest = now + RETRY_MS
        this.requestFrame()
    }

    private upload(gl: WebGLRenderingContext, { xres, yres, data }: StreamFrame) {
        const pixels = data instanceof Uint8Array ? data : new Uint8Array(data)
        if (this.frameSize?.width === xres && this.frameSize.height === yres) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, xres, yres, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
            return
        }

        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, xres, yres, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        this.frameSize = { width: xres, height: yres }
        this.drawn = null // the filter depends on it
    }

    private draw(gl: WebGLRenderingContext, settings: ProjectorSettings) {
        const { canvas } = gl
        const width = Math.round(window.innerWidth * window.devicePixelRatio)
        const height = Math.round(window.innerHeight * window.devicePixelRatio)
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width
            canvas.height = height
            gl.viewport(0, 0, width, height)
            this.drawn = null // the filter depends on it
        }

        if (settings !== this.drawn) this.prepareSettings(gl, settings)
        this.drawn = settings
        gl.clear(gl.COLOR_BUFFER_BIT) // no light around a warped picture
        gl.drawElements(gl.TRIANGLES, this.triangles * 3, gl.UNSIGNED_SHORT, 0)
    }

    private prepareSettings(gl: WebGLRenderingContext, settings: ProjectorSettings) {
        const projector = settings.config.projectors.find((a) => a.id === settings.projectorId)!
        this.setGeometry(gl, projector)
        this.setFilter(gl, projector, settings.config.canvas)
        this.setUniforms(gl, settings)
    }

    private setGeometry(gl: WebGLRenderingContext, projector: ProjectorConfig) {
        const geometry = JSON.stringify([projector.corners, projector.mesh])
        if (geometry === this.geometry) return
        this.geometry = geometry

        this.isWarped = isWarped(projector)
        const { cols, rows } = this.isWarped ? WARPED_CELLS : PLAIN_CELLS
        gl.bufferData(gl.ARRAY_BUFFER, buildMesh(projector, cols, rows), gl.DYNAMIC_DRAW)
        if (this.triangles === cols * rows * 2) return

        this.triangles = cols * rows * 2
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, meshTriangles(cols, rows), gl.DYNAMIC_DRAW)
    }

    // a picture that is neither warped nor scaled keeps its exact pixels
    private setFilter(gl: WebGLRenderingContext, { region }: ProjectorConfig, canvas: Size) {
        const isExact = !this.isWarped && isSameSize(region, gl.canvas) && isSameSize(canvas, this.frameSize!)
        const filter = isExact ? gl.NEAREST : gl.LINEAR
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    }

    private setUniforms(gl: WebGLRenderingContext, settings: ProjectorSettings) {
        const { projectorId } = settings
        const config = this.isUnblended ? withoutBlending(settings.config) : settings.config
        const { canvas, arrangement, projectors, curve, gamma, blackLevel } = config
        const index = projectors.findIndex((a) => a.id === projectorId)
        const { region, gain, brightness } = projectors[index]
        const { fadeIn, fadeOut, overlapBefore, overlapAfter } = projectorEdges(config, index)

        // null once the context is lost, which every call here ignores
        const uniform = (name: string) => gl.getUniformLocation(this.program!, name)

        gl.uniform4f(uniform("region"), region.x / canvas.width, region.y / canvas.height, region.width / canvas.width, region.height / canvas.height)
        gl.uniform2f(uniform("canvasAlong"), arrangement === "row" ? canvas.width : 0, arrangement === "row" ? 0 : canvas.height)
        gl.uniform2f(uniform("fadeIn"), fadeIn.start, fadeIn.end)
        gl.uniform2f(uniform("fadeOut"), fadeOut.start, fadeOut.end)
        gl.uniform2f(uniform("overlapBefore"), overlapBefore.start, overlapBefore.end)
        gl.uniform2f(uniform("overlapAfter"), overlapAfter.start, overlapAfter.end)
        gl.uniform1i(uniform("curve"), BLEND_CURVES.indexOf(curve))
        gl.uniform1f(uniform("gamma"), gamma)
        gl.uniform3f(uniform("gain"), gain[0] * brightness, gain[1] * brightness, gain[2] * brightness)
        gl.uniform1f(uniform("blackLevel"), blackLevel)

        // the other patterns are in the picture
        gl.uniform1f(uniform("gridSquare"), settings.pattern === "grid" ? gridSquare(canvas) : 0)
        if (settings.pattern !== "grid") return
        const { x, y, radius } = gridCircle(config, index)
        gl.uniform2f(uniform("canvasSize"), canvas.width, canvas.height)
        gl.uniform3f(uniform("gridColor"), ...gridColor(index))
        gl.uniform3f(uniform("gridCircle"), x, y, radius)
        const [first = NO_CROSS, second = NO_CROSS] = gridCrosses(config, index)
        gl.uniform2f(uniform("gridAlong"), arrangement === "row" ? 1 : 0, arrangement === "row" ? 0 : 1)
        gl.uniform2f(uniform("firstCross"), first.start, first.end)
        gl.uniform2f(uniform("secondCross"), second.start, second.end)
    }

    /// CONTEXT ///

    // The first context, or another one after it was lost, always with a canvas of its own.
    // Chromium paints a canvas that lost its context, or was refused one, all white: it must not be on the page
    private restart(now: number): WebGLRenderingContext | null {
        if (now < this.nextAttempt) return null
        this.nextAttempt = now + RETRY_MS

        const canvas = document.createElement("canvas")
        const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false })
        if (!gl || !this.prepare(gl)) {
            gl?.getExtension("WEBGL_lose_context")?.loseContext() // a page can only have a few
            if (!this.reportedFailure) console.error("[projection] WebGL is not available, so this projector stays black until it is")
            this.reportedFailure = true
            return null
        }

        // as when the graphics card restarts
        canvas.addEventListener("webglcontextlost", () => {
            canvas.remove()
            this.gl = null
            this.frameSize = null
            this.drawn = null
            this.geometry = ""
            this.triangles = 0
        })
        this.page.append(canvas)
        this.gl = gl
        this.reportedFailure = false
        this.nextRequest = 0
        return gl
    }

    private prepare(gl: WebGLRenderingContext): boolean {
        const program = gl.createProgram()
        if (!program) return false

        for (const [type, source] of [
            [gl.VERTEX_SHADER, VERTEX_SHADER],
            [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]
        ] as const) {
            const shader = gl.createShader(type)
            if (!shader) return false
            gl.shaderSource(shader, source)
            gl.compileShader(shader)
            gl.attachShader(program, shader)
        }
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false
        gl.useProgram(program)
        this.program = program

        // as buildMesh writes them
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
        ;["place", "picture"].forEach((name, i) => {
            const attribute = gl.getAttribLocation(program, name)
            gl.enableVertexAttribArray(attribute)
            gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 16, i * 8)
        })
        gl.clearColor(0, 0, 0, 1)

        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

        return true
    }
}
