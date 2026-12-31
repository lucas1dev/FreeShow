// The two buttons of the top bar: "Stop presentation" leaves only the background on the screens, and "Turn off projection" shows the desktop.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import fs from "fs"
import path from "path"
import type { Page } from "playwright"
import tmp from "tmp"
import { createProjection } from "../../../src/types/Projection"
import { waitFor, type App } from "./app"
import { BLUE, GREEN, RED, closeApp, launch, mainPage, offscreenWindow, projectorsShow, styles, windowCount } from "./projectionApp"

const WHITE = [255, 255, 255]
const ONE_WHITE_PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGP4DwABAQEAsTj2FAAAAABJRU5ErkJggg=="

const files = tmp.dirSync({ unsafeCleanup: true })
const picture = path.join(files.name, "white.png")
test.beforeAll(() => fs.writeFileSync(picture, Buffer.from(ONE_WHITE_PIXEL, "base64")))
test.afterAll(() => files.removeCallback())
test.afterEach(closeApp)

const projection = createProjection()
const bounds = { x: 100, y: 100, width: 320, height: 180 }
const primary = { id: "primary", name: "Primary", ...bounds, fps: 30, style: "blue", fields: { omt: false, invisible: false, forcedResolution: undefined, bounds, boundsLocked: true } }
const panoramic = { id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, ndi: true, projection } } // with NDI, its preview is the picture of the output itself

async function start() {
    const app = await launch([panoramic, primary], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the outputs", 20_000, async () => !!(await offscreenWindow()) && (await middleOfPrimary(app)) !== null)
    await app.app.evaluate(({ BrowserWindow }) => {
        const windows = BrowserWindow.getAllWindows()
        windows.find((window) => window.isVisible() && !window.webContents.isOffscreen())!.setBounds({ x: 0, y: 0, width: 1000, height: 700 })
        // on macOS it only counts as covering the main window after it was shown once
        windows.find((window) => window.getTitle() === "Primary")!.setAlwaysOnTop(true)
    })

    const present = main.locator("#output_window_button")
    const turnOff = main.locator("#output_off_button")
    const twice = async (button: typeof present) => {
        await button.click()
        await button.click() // the first click only asks
    }
    // the picture is a square in the middle, over the background of each style
    const shows = (what: string, left: number[], right: number[], ordinary: number[]) =>
        waitFor(what, 20_000, async () => {
            const color = await middleOfPrimary(app)
            return Array.isArray(color) && color.every((a, i) => Math.abs(a - ordinary[i]) <= 40) && (await projectorsShow([[[1500, 540], left]], [[[500, 540], right]]))
        })
    const showContent = () => shows("the picture", WHITE, WHITE, WHITE)
    const showBackground = () => shows("only the backgrounds", RED, GREEN, BLUE)

    return { app, main, present, turnOff, twice, shows, showContent, showBackground, windowsWhenOff: await windowCount() }
}

test("stopping leaves the background on every screen, and only the other button shows the desktop", async () => {
    test.setTimeout(120_000)
    const { app, main, present, turnOff, twice, shows, showContent, showBackground, windowsWhenOff } = await start()

    await test.step("off, with something to present", async () => {
        await app.rest("play_media", { path: picture })
        await present.click()
        await showContent()
        await expect(present).toHaveClass(/\bon\b/)
    })

    await test.step("stopped: the backgrounds, with the content kept in the preview", async () => {
        await present.click()
        await main.waitForTimeout(300)
        await showContent() // the first click only asks
        await present.click()
        await showBackground()
        await expect(present).toHaveClass(/\boff\b/)
        await expect(turnOff).toBeEnabled()
        await main.waitForTimeout(1000) // a preview is a little behind the screens
        await previewsShowPicture(main)
    })

    await test.step("a window that is made again while stopped does not show the content", async () => {
        const before = await offscreenWindow()
        await app.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.webContents.send("OUTPUT", { channel: "RESTART", data: { id: "pano" } })))
        await waitFor("a new output window", 10_000, async () => ![undefined, before].includes(await offscreenWindow()))
        await main.waitForTimeout(4000) // until its page has everything; the projectors keep the last picture meanwhile
        await app.rest("change_output_style", { outputId: "pano", styleId: "blue" }) // so this is a picture of the new page
        await shows("only the backgrounds, in the new page too", BLUE, BLUE, BLUE)
        await main.waitForTimeout(1000)
        await shows("nothing else after that", BLUE, BLUE, BLUE)
        await app.rest("change_output_style", { outputId: "pano", styleId: "halves" })
        await showBackground()
        await expect(present).toHaveClass(/\boff\b/)
    })

    await test.step("one click presents again", async () => {
        await present.click()
        await showContent()
        await expect(present).toHaveClass(/\bon\b/)
    })

    await test.step("presenting again also turns on an output that was hidden while the others stayed on", async () => {
        await twice(present)
        await showBackground()
        await app.app.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()
                .find((window) => window.getTitle() === "Primary")!
                .hide()
        )
        await present.click()
        await showContent()
    })

    await test.step("the other button shows the desktop, also while presenting, and then it starts with the content", async () => {
        for (const stopFirst of [true, false]) {
            if (stopFirst) {
                await twice(present)
                await showBackground()
            }
            await turnOff.click()
            await main.waitForTimeout(300)
            expect(await middleOfPrimary(app)).not.toBe("hidden") // the first click only asks
            await turnOff.click()
            await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
            expect(await middleOfPrimary(app)).toBe("hidden")

            await expect(present).toHaveClass(/\boff\b/)
            await present.click()
            await showContent()
        }
    })
})

test("the projection turns on with only the background, before anything is presented", async () => {
    test.setTimeout(120_000)
    const { app, main, present, turnOff: power, twice, showContent, showBackground, windowsWhenOff } = await start()
    await app.rest("play_media", { path: picture })
    await main.waitForTimeout(1500) // the pages have the picture, although nothing is on a screen

    for (const round of ["first", "after it was presented and turned off"]) {
        await test.step(round, async () => {
            await expect(power).toBeEnabled()
            await expect(power).toHaveAttribute("data-title", "Turn on projection (background only)")
            const seen = firstPictures(app)
            await power.click()
            await showBackground()
            expect(await seen, "the picture before the background").toEqual([])
            await expect(present).toHaveClass(/\boff\b/)
            await expect(power).toHaveAttribute("data-title", "Turn off projection")
            await previewsShowPicture(main)

            await present.click()
            await showContent()
            await twice(power)
            await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
            await main.waitForTimeout(1000) // the button rests after the second click
        })
    }
})

test("an output that is deleted while it is on leaves the screen", async () => {
    test.setTimeout(120_000)
    const { app, main, present, turnOff, twice, windowsWhenOff } = await start()
    await present.click()
    await waitFor("both outputs", 20_000, async () => Array.isArray(await middleOfPrimary(app)) && (await projectorsShow([[[100, 540], RED]], [[[1800, 540], GREEN]])))

    await main.locator('button[data-title^="Settings"]').click()
    await main.getByRole("button", { name: "Outputs" }).first().click()
    await main.locator(".tabs").getByText("Primary").click({ button: "right" })
    await main.locator(".contextMenu").getByText("Delete").click()
    await waitFor("its window to close", 5_000, async () => (await middleOfPrimary(app)) === null)
    await expect(present).toHaveClass(/\bon\b/)

    await twice(turnOff)
    await waitFor("the other windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff - 1)
    await expect(present).toHaveClass(/\boff\b/)
})

/** white in the middle of each preview, where the background of the panoramic output changes from red to green, and the other is blue */
async function previewsShowPicture(main: Page) {
    const previews = main.locator(".previewOutput")
    await expect(previews).toHaveCount(2)
    for (const preview of await previews.all()) {
        await waitFor("the picture in the preview", 1_000, async () => {
            const png = (await preview.screenshot()).toString("base64")
            const color = await main.evaluate(async (png) => {
                const image = new Image()
                image.src = `data:image/png;base64,${png}`
                await image.decode()
                const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
                const context = canvas.getContext("2d")!
                context.drawImage(image, 0, 0)
                return [...context.getImageData(image.width * 0.55, image.height / 2, 1, 1).data]
            }, png)
            return color.every((value) => value > 215)
        })
    }
}

/** for 3 s, what is on a screen and is white in the middle, as the picture is: "window at x, after ms" */
function firstPictures(app: App): Promise<string[]> {
    return app.app.evaluate(async ({ BrowserWindow }) => {
        const seen: string[] = []
        for (const start = Date.now(); Date.now() - start < 3000; await new Promise((resolve) => setTimeout(resolve, 5))) {
            const windows = BrowserWindow.getAllWindows().filter((window) => window.isVisible() && (window.getTitle() === "Primary" || window.isAlwaysOnTop()))
            for (const window of windows) {
                const at = Date.now() - start
                const image = await window.webContents.capturePage().catch(() => null)
                if (!image || image.isEmpty()) continue
                const scaleFactor = Math.max(...image.getScaleFactors())
                const { width, height } = image.getSize(scaleFactor)
                const pixels = image.toBitmap({ scaleFactor })
                // the middle of the canvas is at the inner side of each projector
                for (const x of [0.25, 0.5, 0.75]) {
                    const i = Math.floor(height / 2) * (pixels.length / height) + Math.floor(width * x) * 4
                    if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 60) seen.push(`${window.getTitle()} at ${window.getBounds().x}, after ${at} ms: ${[pixels[i + 2], pixels[i + 1], pixels[i]]}`)
                }
            }
        }
        return seen
    })
}

/** the color in the middle of the ordinary output; null: no window */
function middleOfPrimary(app: App): Promise<number[] | "hidden" | null> {
    return app.app.evaluate(async ({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find((window) => window.getTitle() === "Primary")
        if (!window) return null
        if (!window.isVisible() || window.isMinimized()) return "hidden"

        const image = await window.webContents.capturePage()
        const scaleFactor = Math.max(...image.getScaleFactors())
        const { width, height } = image.getSize(scaleFactor)
        const pixels = image.toBitmap({ scaleFactor })
        const i = Math.floor(height / 2) * (pixels.length / height) + Math.floor(width / 2) * 4
        return [pixels[i + 2], pixels[i + 1], pixels[i]]
    })
}
