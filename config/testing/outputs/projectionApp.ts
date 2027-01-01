// The panoramic output that the projection tests drive and read.
// Run manually with the output tests: npm run build && npm run test:outputs
// FS_PROJECTION_WINDOWED simulates the projectors with windows, so one display is enough.

import type { Page } from "playwright"
import type { ProjectionConfig } from "../../../src/types/Projection"
import { outputLevel, projectorBlack, projectorWeight } from "../../../src/types/projectionMath"
import { App, waitFor } from "./app"

export type Rgb = number[]
export const RED = [255, 0, 0]
export const GREEN = [0, 255, 0]
export const BLUE = [0, 0, 255]
export const BLACK = [0, 0, 0]
export const gray = (level: number): Rgb => [level, level, level]

const wideStyle = (name: string, background: string) => ({ name, background, aspectRatio: { width: 16, height: 9, outputResolutionAsRatio: true } })
export const styles = {
    thirds: wideStyle("Thirds", "linear-gradient(90deg, #ff0000 33.33%, #00ff00 33.33% 66.67%, #0000ff 66.67%)"),
    stacked: wideStyle("Stacked", "linear-gradient(180deg, #ff0000 50%, #00ff00 50%)"),
    halves: wideStyle("Halves", "linear-gradient(90deg, #ff0000 50%, #00ff00 50%)"),
    red: wideStyle("Red", "#ff0000"),
    blue: wideStyle("Blue", "#0000ff"),
    white: wideStyle("White", "#ffffff"),
    black: wideStyle("Black", "#000000")
}

let app: App | null = null

export async function launch(...options: Parameters<typeof App.launch>): Promise<App> {
    return (app = await App.launch(...options))
}

/** after each test */
export async function closeApp() {
    await app?.close()
    app = null
}

export async function mainPage(): Promise<Page> {
    let page: Page | undefined
    await waitFor("the main window", 30_000, async () => {
        for (const candidate of app!.app.windows()) if (await candidate.locator("#output_window_button").count()) page = candidate
        return !!page
    })
    return page!
}

export function sendProjection(main: Page, projection: ProjectionConfig) {
    return main.evaluate((value) => (window as any).api.send("OUTPUT", { channel: "SET_VALUE", data: { id: "pano", key: "projection", value } }), projection)
}

export function settingsControls(main: Page) {
    const field = (label: string) => main.locator(".textfield").filter({ has: main.locator("label", { hasText: label }) })
    const input = (label: string) => field(label).locator("input[type=text]")
    return {
        button: (text: string) => main.getByRole("button", { name: text }),
        step: (name: string) => main.locator(".steps button", { hasText: name }),
        field,
        input,
        type: async (label: string, value: number) => {
            await input(label).fill(String(value))
            await input(label).press("Enter")
        },
        /** key by key: Enter is what applies it, as for a person */
        typeByHand: async (label: string, value: number) => {
            await input(label).click({ position: { x: 30, y: 40 } }) // the slider is over the rest of it
            await main.keyboard.press("ControlOrMeta+a")
            await main.keyboard.type(String(value))
            await main.keyboard.press("Enter")
        }
    }
}

/** what projector `index` makes of a color at `at` of its own picture: a pixel column, or a row when one is above the other */
export function blended(projection: ProjectionConfig, index: number, at: number, color: Rgb): Rgb {
    const { region, output } = projection.projectors[index]
    const isRow = projection.arrangement === "row"
    const position = isRow ? region.x + ((at + 0.5) / output.width) * region.width : region.y + ((at + 0.5) / output.height) * region.height
    const signal = projectorWeight(projection, index, position) ** (1 / projection.gamma)
    return color.map((value) => outputLevel((value / 255) * signal, projectorBlack(projection, index, position)) * 255)
}

/** runs code in the page of the projector on the left */
export function inFirstProjector(code: string): Promise<any> {
    return app!.app.evaluate(({ BrowserWindow }, code) => {
        const windows = BrowserWindow.getAllWindows().filter((window) => window.isVisible() && window.isAlwaysOnTop() && window.getTitle() !== "Primary")
        windows.sort((a, b) => a.getBounds().x - b.getBounds().x)
        return windows[0].webContents.executeJavaScript(code)
    }, code)
}

type Place = "left" | "right"

/**
 * From now on Electron has these displays, besides the real ones: the place of each one, and the id that the system gave to it.
 * They are parts of the real one, so what is on them can be seen
 */
export function connectDisplays(app: App, displays: { [place in Place]?: number }, label = "ZH521") {
    return app.app.evaluate(
        ({ screen }, { displays, label }) => {
            const known = globalThis as any
            known.realDisplays ||= screen.getAllDisplays()
            const primary = screen.getPrimaryDisplay()
            const { workArea, scaleFactor } = primary
            const [width, height] = [Math.round(1920 / scaleFactor), Math.round(1080 / scaleFactor)]
            const made = Object.entries(displays).map(([place, id]) => {
                const bounds = { x: place === "left" ? workArea.x : workArea.x + workArea.width - width, y: workArea.y + workArea.height - height, width, height }
                return { ...primary, id, label, internal: false, bounds, workArea: bounds }
            })
            const before = screen.getAllDisplays().length
            screen.getAllDisplays = () => [...known.realDisplays, ...made] as any
            screen.emit(made.length + known.realDisplays.length < before ? "display-removed" : "display-added")
        },
        { displays, label }
    )
}

/** id of the window that renders the whole canvas */
export function offscreenWindow(): Promise<number | undefined> {
    return app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.isOffscreen())?.id)
}

/** a still page sends no other frame */
export function repaint() {
    return app!.app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
            .find((window) => window.webContents.isOffscreen())!
            .webContents.send("OUTPUT", { channel: "REPAINT" })
    )
}

/** all windows, also a hidden one that was left behind */
export function windowCount(): Promise<number> {
    return app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
}

/** size of the page that renders the output, then of the next frame that each projector page receives */
export function pictureSizes(): Promise<string[]> {
    return app!.app.evaluate(async ({ BrowserWindow }) => {
        const windows = BrowserWindow.getAllWindows()
        const output = windows.find((window) => window.webContents.isOffscreen())!
        const nextFrame = `new Promise((resolve) => {
            addEventListener("message", ({ data }) => data?.type === "STREAM_FRAME" && resolve(data.xres + "x" + data.yres))
            setTimeout(() => resolve("no frame"), 1000)
        })`
        const frames = windows.filter((window) => window.isVisible() && window.isAlwaysOnTop()).map((window) => window.webContents.executeJavaScript(nextFrame))
        output.webContents.send("OUTPUT", { channel: "REPAINT" }) // a still page sends no other frame
        return [output.getContentSize().join("x"), ...(await Promise.all(frames))]
    })
}

/** colors at points of each projector window, from left to right; points are in pixels of a 1920 x 1080 projector */
export function readProjectors(points: [number, number][]): Promise<Rgb[][]> {
    return app!.app.evaluate(async ({ BrowserWindow }, points) => {
        const windows = BrowserWindow.getAllWindows().filter((window) => window.isVisible() && window.isAlwaysOnTop() && window.getTitle() !== "Primary")
        windows.sort((a, b) => a.getBounds().x - b.getBounds().x)
        return Promise.all(
            windows.map(async (window) => {
                const image = await window.webContents.capturePage()
                const scaleFactor = Math.max(...image.getScaleFactors())
                const { width, height } = image.getSize(scaleFactor)
                const pixels = image.toBitmap({ scaleFactor })
                const rowBytes = pixels.length / height
                return points.map(([x, y]) => {
                    const i = Math.floor((y / 1080) * height) * rowBytes + Math.floor((x / 1920) * width) * 4
                    return [pixels[i + 2], pixels[i + 1], pixels[i]]
                })
            })
        )
    }, points)
}

export function projectorsShow(...expected: [[number, number], Rgb][][]): Promise<boolean> {
    return projectorsMatch(40, expected)
}

export async function projectorsMatch(tolerance: number, expected: [[number, number], Rgb][][]): Promise<boolean> {
    const near = (a: Rgb, b: Rgb) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance)
    const read = await readProjectors(expected.flat().map(([point]) => point))
    if (read.length !== expected.length) return false

    let index = 0
    return expected.every((points, projector) => points.every(([, color]) => near(read[projector][index++], color)))
}
