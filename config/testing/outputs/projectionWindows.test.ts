// The windows of the projectors.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import { createProjection, setRegion } from "../../../src/types/Projection"
import { waitFor, type App } from "./app"
import { BLACK, BLUE, GREEN, RED, blended, closeApp, launch, mainPage, offscreenWindow, projectorsShow, readProjectors, sendProjection, styles, windowCount } from "./projectionApp"

test.afterEach(closeApp)

test("a panoramic output is drawn by two projectors", async () => {
    test.setTimeout(180_000)
    const projection = createProjection()
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    const button = main.locator("#output_window_button")
    const turnOff = async () => {
        await main.locator("#output_off_button").click()
        await main.locator("#output_off_button").click() // the first click only asks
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
                    [[1770, 540], blended(projection, 0, 1770, RED)],
                    [[1782, 540], blended(projection, 0, 1782, GREEN)]
                ],
                [
                    [[138, 540], blended(projection, 1, 138, RED)],
                    [[150, 540], blended(projection, 1, 150, GREEN)]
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
                        [[1850, 540], blended(larger, 0, 1850, GREEN)]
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
        await app.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.webContents.send("OUTPUT", { channel: "RESTART", data: { id: "pano" } })))
        await waitFor("a new output window", 10_000, async () => {
            const now = await offscreenWindow()
            return !!now && now !== before
        })
        expect(await readProjectors([])).toHaveLength(2)
        await app.rest("change_output_style", { outputId: "pano", styleId: "blue" })
        await waitFor("the new output on both projectors", 10_000, () => projectorsShow([[[100, 540], BLUE]], [[[1800, 540], BLUE]]))
        await expect(button).toHaveClass(/\bon\b/)
        await app.rest("change_output_style", { outputId: "pano", styleId: "halves" })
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
        await app.app.evaluate(() => void delete process.env.FS_PROJECTION_WINDOWED)
        await button.click()
        await expect(main.getByText("Could not turn on the projectors.")).toBeVisible()
        await expect(button).toHaveClass(/\boff\b/)
        expect(await windowCount()).toBe(windowsWhenOff)
    })
})

// FreeShow always starts with an ordinary output
const ordinary = {
    refused: { bounds: { x: 0, y: 0, width: 1000, height: 700 }, boundsLocked: false }, // it would cover the main window
    accepted: { bounds: { x: 100, y: 100, width: 320, height: 180 }, boundsLocked: true }
}
for (const [name, place] of Object.entries(ordinary)) {
    test(`the top bar button follows the projectors with an ordinary output that is ${name}`, async () => {
        test.setTimeout(120_000)
        const projection = createProjection()
        const primary = { id: "primary", name: "Primary", ...place.bounds, fps: 30, style: "halves", fields: { omt: false, invisible: false, forcedResolution: undefined, ...place } }
        const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, projection } }, primary], styles, { FS_PROJECTION_WINDOWED: "1" })
        const main = await mainPage()
        const popup = main.locator(".popup")
        const topBar = main.locator("#output_window_button")
        const isAccepted = name === "accepted"
        await waitFor("the outputs", 20_000, async () => !!(await offscreenWindow()) && (await primaryState(app)) !== null)
        await app.app.evaluate(({ BrowserWindow }) => {
            const windows = BrowserWindow.getAllWindows()
            windows.find((window) => window.isVisible() && !window.webContents.isOffscreen())!.setBounds({ x: 0, y: 0, width: 1000, height: 700 })
            // on macOS it only counts as covering the main window after it was shown once
            windows.find((window) => window.getTitle() === "Primary")!.setAlwaysOnTop(true)
        })
        const windowsWhenOff = await windowCount()

        const turnedOn = async () => {
            await waitFor("the picture on both projectors", 20_000, () => projectorsShow([[[100, 540], RED]], [[[1800, 540], GREEN]]))
            await expect(topBar).toHaveClass(/\bon\b/)
        }
        const turnOn = async () => {
            await topBar.click()
            if (!isAccepted) {
                // to choose a screen for the ordinary output, not for the panoramic one
                await expect(popup.locator(".screen.noClick").locator("..")).toHaveAttribute("style", /width: 1000px/)
                await main.keyboard.press("Escape")
                await expect(popup).toHaveCount(0)
            }
            await turnedOn()
            expect(await primaryState(app)).toBe(isAccepted)
        }
        const turnOff = async () => {
            await main.locator("#output_off_button").click()
            await main.locator("#output_off_button").click() // the first click only asks
            await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
            await expect(topBar).toHaveClass(/\boff\b/)
            expect(await primaryState(app)).toBe(false)
            await expect(topBar).toBeEnabled()
        }

        await test.step("on, off, on, off", async () => {
            await turnOn()
            await turnOff()
            await turnOn()
            await turnOff()
        })

        await test.step("on from the settings, then off from the top bar", async () => {
            await main.locator('button[data-title^="Settings"]').click()
            await main.getByRole("button", { name: "Outputs" }).first().click()
            await main.locator(".tabs").getByText("Panoramic").click()
            await main.getByRole("button", { name: "Turn on projectors" }).click()
            await turnedOn()
            await popup.getByText("Keep").click()
            await turnOff()
        })
    })
}

test("the projectors have a picture again after quitting was cancelled", async () => {
    test.setTimeout(120_000)
    const projection = createProjection()
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    const popup = main.locator(".popup")
    const button = (text: string) => main.getByRole("button", { name: text })
    const showsPicture = () => waitFor("the picture on both projectors", 20_000, () => projectorsShow([[[100, 540], RED]], [[[1800, 540], GREEN]]))
    const turnOn = async () => {
        await button("Turn on projectors").click()
        await showsPicture()
        await expect(main.locator("#output_window_button")).toHaveClass(/\bon\b/)
    }
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))

    await main.locator('button[data-title^="Settings"]').click()
    await button("Other").first().click()
    await main.getByRole("switch").filter({ hasText: "Enable close confirmation popup" }).click()
    await button("Outputs").first().click()
    await turnOn()
    await popup.getByText("Keep").click()

    // closes every other window, also the one that renders the output
    await app.app.evaluate(({ app }) => void setTimeout(() => app.quit()))
    await expect(popup).toContainText("Are you sure you want to quit?")
    await waitFor("only the main window", 5_000, async () => (await windowCount()) === 1)
    await popup.getByText("Cancel").click()

    await turnOn()
    await popup.getByText("Go back now").click()
    await waitFor("the projector windows to close", 5_000, async () => !(await readProjectors([])).length)
    await expect(main.locator("#output_window_button")).toHaveClass(/\boff\b/)
    await turnOn()
})

/** whether the ordinary output is on; null: no window yet */
function primaryState(app: App): Promise<boolean | null> {
    return app.app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find((window) => window.getTitle() === "Primary")
        return window ? window.isVisible() && !window.isMinimized() : null
    })
}
