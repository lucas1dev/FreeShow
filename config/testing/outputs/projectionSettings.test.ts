// Creating and arranging a panoramic output in the settings.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import { waitFor } from "./app"
import { GREEN, RED, closeApp, launch, mainPage, offscreenWindow, pictureSizes, projectorsShow, readProjectors, styles, windowCount } from "./projectionApp"

test.afterEach(closeApp)

test("a panoramic output is created and turned on from the settings", async () => {
    test.setTimeout(120_000)
    await launch([{ id: "main", name: "Main", width: 1920, height: 1080, fps: 30, style: "halves", fields: { omt: false, invisible: false } }], styles, { FS_PROJECTION_WINDOWED: "1" })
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

    const field = (label: string) => main.locator(".textfield").filter({ has: main.locator("label", { hasText: label }) })
    const type = async (label: string, value: number, index = 0) => {
        await field(label).nth(index).locator("input[type=text]").fill(String(value))
        await field(label).nth(index).locator("input[type=text]").press("Enter")
    }
    const arrange = async (option: string) => {
        await field("Arrangement").locator("[role=button]").first().click()
        await main.locator("li[role=option]", { hasText: option }).click()
    }
    const adjustEach = () => main.getByRole("switch").filter({ hasText: "Adjust each projector" }).click()
    const showsCanvas = (width: number, height: number) => expect(main.getByText(`Virtual screen: ${width} × ${height} px`)).toBeVisible()
    // the picture is only sharp when the page, the frames and the canvas all have the same size
    const isSharp = async (width: number, height: number, projectors = 2) => {
        await showsCanvas(width, height)
        const expected = Array(projectors + 1)
            .fill(`${width}x${height}`)
            .join()
        await waitFor(`${projectors} projectors with ${width} x ${height}`, 10_000, async () => (await pictureSizes()).join() === expected, pictureSizes)
    }

    await test.step("the frames follow the canvas while the projectors are on", async () => {
        await isSharp(3552, 1080)
        await type("Overlap", 200)
        await isSharp(3640, 1080)
        await arrange("One above the other")
        await isSharp(1920, 1960)
        await arrange("Side by side")
        await type("Projectors", 3)
        await isSharp(5360, 1080, 3)
        await adjustEach()
        await type("Width", 1700, 2)
        await isSharp(5140, 956, 3)
    })

    await test.step("the same arrangement or number again keeps the sizes set by hand", async () => {
        await arrange("Side by side")
        await type("Projectors", 3)
        await main.waitForTimeout(500)
        await expect(popup).toHaveCount(0)
        await showsCanvas(5140, 956)
    })

    await test.step("and after changes made while they are off", async () => {
        await button("Turn off projectors").click()
        await expect(button("Turn on projectors")).toBeVisible()
        await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)

        await type("Projectors", 2)
        await popup.getByText("Yes").click()
        await showsCanvas(3640, 1080)
        await type("Overlap", 400)
        await showsCanvas(3440, 1080)
        await button("Turn on projectors").click()
        await waitFor("the projector windows", 20_000, async () => (await readProjectors([])).length === 2)
        await popup.getByText("Keep").click()
        await isSharp(3440, 1080)
        await button("Turn off projectors").click()
        await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
    })

    await test.step("deleting the output closes its projectors, and undoing brings it back turned off", async () => {
        const topBar = main.locator("#output_window_button")
        const turnOn = async () => {
            await button("Turn on projectors").click()
            await waitFor("the picture on both projectors", 20_000, () => projectorsShow([[[100, 540], RED]], [[[1800, 540], GREEN]]))
            await popup.getByText("Keep").click()
            await expect(popup).toHaveCount(0)
            await expect(topBar).toHaveClass(/\bon\b/)
        }

        await turnOn()
        await main.locator(".tabs").getByText("Panoramic").click({ button: "right" })
        await main.locator(".contextMenu").getByText("Delete").click()
        await waitFor("the projector windows to close", 5_000, async () => !(await readProjectors([])).length)
        await expect(topBar).toHaveClass(/\boff\b/)

        await main.keyboard.press("ControlOrMeta+z")
        await expect(button("Turn on projectors")).toBeVisible()
        await expect(topBar).toHaveClass(/\boff\b/)
        expect(await readProjectors([])).toHaveLength(0)
        await turnOn()
        await button("Turn off projectors").click()
        await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
    })

    await test.step("the seam hint needs a seam", async () => {
        const hint = main.getByText("The center of the picture falls on the seam.")
        await expect(hint).toBeVisible()
        await adjustEach()
        await type("Start", 1920, 1)
        await expect(main.getByText("It does not overlap the previous projector.")).toBeVisible()
        await expect(hint).toHaveCount(0)
    })
})

test("a new output can be panoramic, also on a slow computer, but not a stage output", async () => {
    test.setTimeout(120_000)
    const app = await launch([{ id: "main", name: "Main", width: 1920, height: 1080, fps: 30, style: "halves", fields: { omt: false, invisible: false } }], styles)
    const main = await mainPage()
    const popup = main.locator(".popup")
    const button = (text: string) => main.getByRole("button", { name: text })
    const close = async () => {
        await popup.locator(".headerContent button").click()
        await expect(popup).toHaveCount(0)
    }

    // little memory: FreeShow shortens its animations some seconds after the start
    await app.app.evaluate(() => void (process.mainModule!.require("os").totalmem = () => 4 * 1024 ** 3))
    await button("Stage").click()
    await button("New layout").first().click()
    await main.locator('button[data-title^="Settings"]').click()
    await button("Outputs").first().click()
    await waitFor("shorter animations", 30_000, async () => {
        await button("New output").click()
        await expect(popup).toBeVisible()
        const isOptimized = await popup.evaluate((element) => element.classList.contains("isOptimized"))
        await close()
        return isOptimized
    })
    // and the next popup is asked for later than the 50 ms of waitForPopupData, after the animation
    await main.evaluate(() => {
        const start = window.setTimeout
        window.setTimeout = ((run: () => void, ms?: number, ...args: any[]) => start(run, ms === 50 ? 120 : ms, ...args)) as typeof window.setTimeout
    })

    await button("New output").click()
    await popup.getByText("Normal").click()
    await expect(popup.getByText("Halves")).toBeVisible()
    await main.waitForTimeout(500) // as a person would: Popup.svelte holds changes in its first 250 ms
    await popup.getByText("Halves").click()
    await expect(popup.getByText("Blackmagic Design")).toBeVisible()
    await expect(popup.getByText("Panoramic")).toBeVisible()
    await close()

    await main.locator('button[data-title="New output"]').click() // an icon, beside two outputs
    await popup.getByText("Stage").click()
    await expect(popup.getByText("Blackmagic Design")).toBeVisible()
    await expect(popup.getByText("Panoramic")).toHaveCount(0)
})
