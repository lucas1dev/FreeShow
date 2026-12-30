// Panoramic projection test, run manually with the output tests: npm run build && npm run test:outputs
// One output drawn by two projector windows. FS_PROJECTION_WINDOWED simulates the projectors, so one display is enough.

import { expect, test } from "@playwright/test"
import type { Page } from "playwright"
import { createProjection, setRegion, type ProjectionConfig } from "../../../src/types/Projection"
import { App, waitFor } from "./app"

type Rgb = number[]
const RED = [255, 0, 0]
const GREEN = [0, 255, 0]
const BLUE = [0, 0, 255]
const BLACK = [0, 0, 0]

const wideStyle = (name: string, background: string) => ({ name, background, aspectRatio: { width: 16, height: 9, outputResolutionAsRatio: true } })
const styles = {
    halves: wideStyle("Halves", "linear-gradient(90deg, #ff0000 50%, #00ff00 50%)"),
    blue: wideStyle("Blue", "#0000ff")
}

let app: App | null = null
test.afterEach(async () => {
    await app?.close()
    app = null
})

test("a panoramic output is drawn by two projectors", async () => {
    test.setTimeout(180_000)
    const projection = createProjection()
    app = await App.launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    const button = main.locator("#output_window_button")
    const turnOff = async () => {
        await button.click()
        await button.click() // the first click only asks
    }
    const showsHalves = () => projectorsShow([[[100, 540], RED]], [[[1800, 540], GREEN]])
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    const windowsWhenOff = await windowCount()

    await test.step("the on/off button opens one window per projector, each with its region", async () => {
        await button.click()
        await waitFor("the picture on both projectors", 20_000, showsHalves, () =>
            readProjectors([
                [100, 540],
                [1800, 540]
            ])
        )
        // P1 covers 0 to 1920 of the canvas and P2 1632 to 3552, so the middle (1776) falls inside both
        expect(
            await projectorsShow(
                [
                    [[1770, 540], RED],
                    [[1782, 540], GREEN]
                ],
                [
                    [[138, 540], RED],
                    [[150, 540], GREEN]
                ]
            )
        ).toBe(true)
        await expect(button).toHaveClass(/\bon\b/)
    })

    await test.step("new settings redraw a still picture, black past the canvas", async () => {
        const larger = setRegion(setRegion(projection, "p1", { start: 0, size: 2000 }), "p2", { start: 1712, size: 1840 })
        expect(larger.projectors[0].region).toEqual({ x: 0, y: -46, width: 2000, height: 1125 })
        await sendProjection(main, larger)
        await waitFor(
            "P1 with its new region",
            5_000,
            () =>
                projectorsShow(
                    [
                        [[100, 10], BLACK],
                        [[100, 540], RED],
                        [[1850, 540], GREEN]
                    ],
                    [[[1800, 540], GREEN]]
                ),
            () =>
                readProjectors([
                    [100, 10],
                    [100, 540],
                    [1850, 540]
                ])
        )
        await sendProjection(main, projection)
        await waitFor("the first settings again", 5_000, () => projectorsShow([[[100, 10], RED]], [[[1800, 10], GREEN]]))
    })

    await test.step("recreating the output keeps the projectors on", async () => {
        const before = await offscreenWindow()
        await app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.webContents.send("OUTPUT", { channel: "RESTART", data: { id: "pano" } })))
        await waitFor("a new output window", 10_000, async () => {
            const now = await offscreenWindow()
            return !!now && now !== before
        })
        expect(await readProjectors([])).toHaveLength(2)
        await app!.rest("change_output_style", { outputId: "pano", styleId: "blue" })
        await waitFor("the new output on both projectors", 10_000, () => projectorsShow([[[100, 540], BLUE]], [[[1800, 540], BLUE]]))
        await expect(button).toHaveClass(/\bon\b/)
        await app!.rest("change_output_style", { outputId: "pano", styleId: "halves" })
        await waitFor("the first picture again", 10_000, showsHalves)
    })

    await test.step("off closes the windows, and on brings the same picture back", async () => {
        await turnOff()
        await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
        await expect(button).toHaveClass(/\boff\b/)
        await button.click()
        await waitFor("the picture on both projectors", 20_000, showsHalves)
        await turnOff()
        await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
    })

    await test.step("projectors without a display stay off, and the app says so", async () => {
        await app!.app.evaluate(() => void delete process.env.FS_PROJECTION_WINDOWED)
        await button.click()
        await expect(main.getByText("Could not turn on the projectors.")).toBeVisible()
        await expect(button).toHaveClass(/\boff\b/)
        expect(await windowCount()).toBe(windowsWhenOff)
    })
})

test("a panoramic output is created and turned on from the settings", async () => {
    test.setTimeout(120_000)
    app = await App.launch([{ id: "main", name: "Main", width: 1920, height: 1080, fps: 30, style: "halves", fields: { omt: false, invisible: false } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    const popup = main.locator(".popup")
    const button = (text: string) => main.getByRole("button", { name: text })

    await main.locator('button[data-title^="Settings"]').click()
    await button("Outputs").first().click()
    await button("New output").click()
    await popup.getByText("Halves").click()
    await popup.getByText("Panoramic").click()
    await popup.getByText("Confirm").click()
    await expect(main.getByText("Virtual screen: 3552 × 1080 px")).toBeVisible()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    const windowsWhenOff = await windowCount()

    await button("Turn on projectors").click()
    await expect(popup).toContainText("Did the image appear?")
    await waitFor("the picture on both projectors", 20_000, () => projectorsShow([[[100, 540], RED]], [[[1800, 540], GREEN]]))
    await popup.getByText("Keep").click()
    await expect(popup).toHaveCount(0)

    await button("Turn off projectors").click()
    await expect(button("Turn on projectors")).toBeVisible()
    await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
})

async function mainPage(): Promise<Page> {
    let page: Page | undefined
    await waitFor("the main window", 30_000, async () => {
        for (const candidate of app!.app.windows()) if (await candidate.locator("#output_window_button").count()) page = candidate
        return !!page
    })
    return page!
}

function sendProjection(main: Page, projection: ProjectionConfig) {
    return main.evaluate((value) => (window as any).api.send("OUTPUT", { channel: "SET_VALUE", data: { id: "pano", key: "projection", value } }), projection)
}

/** id of the window that renders the whole canvas */
function offscreenWindow(): Promise<number | undefined> {
    return app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.isOffscreen())?.id)
}

/** all windows, also a hidden one that was left behind */
function windowCount(): Promise<number> {
    return app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
}

/** colors at points of each projector window, from left to right; points are in pixels of a 1920 x 1080 projector */
function readProjectors(points: [number, number][]): Promise<Rgb[][]> {
    return app!.app.evaluate(async ({ BrowserWindow }, points) => {
        const windows = BrowserWindow.getAllWindows().filter((window) => window.isVisible() && window.isAlwaysOnTop())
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

async function projectorsShow(...expected: [[number, number], Rgb][][]): Promise<boolean> {
    const near = (a: Rgb, b: Rgb) => a.every((v, i) => Math.abs(v - b[i]) <= 40)
    const read = await readProjectors(expected.flat().map(([point]) => point))
    if (read.length !== expected.length) return false

    let index = 0
    return expected.every((points, projector) => points.every(([, color]) => near(read[projector][index++], color)))
}
