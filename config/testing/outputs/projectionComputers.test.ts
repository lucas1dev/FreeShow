// More projectors, and computers that are not the one it was made for.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import type { Page } from "playwright"
import { applyLayout, createProjection, setSeam, type ProjectionConfig } from "../../../src/types/Projection"
import { waitFor, type App } from "./app"
import { BLACK, BLUE, GREEN, RED, closeApp, connectDisplays, gray, launch, mainPage, offscreenWindow, pictureSizes, projectorsMatch, projectorsShow, readProjectors, settingsControls, styles, windowCount, type Rgb } from "./projectionApp"

test.afterEach(closeApp)

const WHITE = gray(255)
const windowed = { FS_PROJECTION_WINDOWED: "1" }
const seed = (projection: ProjectionConfig, style: string, id = "pano", fields = {}) => ({ id, name: id === "pano" ? "Panoramic" : id, ...projection.canvas, fps: 60, style, fields: { omt: false, projection, ...fields } })

type Points = [[number, number], Rgb][]
const show = (what: string, expected: Points[], limit = 20_000) =>
    waitFor(
        what,
        limit,
        () => projectorsMatch(2, expected),
        () => readProjectors(expected.flat().map(([point]) => point))
    )

async function openOutputs(main: Page, tab?: string) {
    await main.locator('button[data-title^="Settings"]').click()
    await main.getByRole("button", { name: "Outputs" }).first().click()
    if (tab) await main.locator(".tabs").getByText(tab).click() // none with a single output
}

test("three projectors side by side: the one in the middle has a seam on each side, each with its own start and end", async () => {
    test.setTimeout(120_000)
    // P1 0 to 1920, P2 1632 to 3552, P3 3264 to 5184
    const projection = setSeam(setSeam(createProjection(3), 0, { start: 1680, end: 1840 }), 1, { start: 3300, end: 3500 })
    expect(projection.canvas).toEqual({ width: 5184, height: 1080 })
    const app = await launch([seed(projection, "thirds")], styles, windowed)
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    const at = (x: number, color: Rgb): Points[number] => [[x, 540], color]
    await show("the three parts of the picture", [
        [at(100, RED), at(1670, RED), at(1850, BLACK)],
        [at(40, BLACK), at(216, GREEN), at(960, GREEN), at(1660, GREEN), at(1880, BLACK)],
        [at(28, BLACK), at(244, BLUE), at(1800, BLUE)]
    ])
    expect(await pictureSizes()).toEqual(Array(4).fill("5184x1080"))

    await app.rest("change_output_style", { outputId: "pano", styleId: "white" })
    const light = (...levels: [number, number][]): Points => levels.map(([x, level]) => at(x, gray(level)))
    await show("half the light of each projector in the middle of both seams", [
        light([100, 255], [1760, 186], [1850, 0]), //
        light([40, 0], [128, 186], [960, 255], [1768, 186], [1880, 0]),
        light([28, 0], [136, 186], [1800, 255])
    ])
})

test("one projector above the other, with a picture that is taller than wide", async () => {
    test.setTimeout(120_000)
    const projection = applyLayout(createProjection(), { arrangement: "column", overlap: 162 }) // P2 starts at 918
    expect(projection.canvas).toEqual({ width: 1920, height: 1998 })
    const app = await launch([seed(projection, "stacked")], styles, windowed)
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    const at = (y: number, color: Rgb): Points[number] => [[960, y], color]
    await show("the two halves of the picture", [
        [at(100, RED), at(900, RED)],
        [at(180, GREEN), at(1000, GREEN)]
    ])
    expect(await pictureSizes()).toEqual(Array(3).fill("1920x1998"))

    await app.rest("change_output_style", { outputId: "pano", styleId: "white" })
    await show("half the light of each one in the middle of the seam", [
        [at(100, WHITE), at(918 + 81, gray(186))],
        [at(81, gray(186)), at(1000, WHITE)]
    ])
})

test("a test pattern stays on its output when another one shows the same", async () => {
    test.setTimeout(120_000)
    const projection = createProjection()
    // sent by network too: that is what lets equal outputs be drawn only once
    const network = (name: string) => ({ omt: true, omtData: { name: `FreeShow Test ${name}`, framerate: "60" } })
    const app = await launch([seed(projection, "red", "pano", network("Panoramic")), seed(projection, "red", "twin", network("Twin"))], styles, windowed)
    const main = await mainPage()
    const { button, step } = settingsControls(main)
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    // both outputs have a window at each place, in no certain order
    const point: [number, number] = [960, 200]
    const read = () => readProjectors([point]).catch(() => [])
    const names: { [color: string]: string } = { [`${RED}`]: "red", [`${BLUE}`]: "blue", [`${WHITE}`]: "white" }
    const shows = async (...expected: string[]) => {
        const colors = (await read()).map(([color]) => names[`${color}`])
        return [...colors.slice(0, 2).sort(), ...colors.slice(2).sort()].join() === expected.join()
    }
    const areDrawnOnce = () =>
        app.app.evaluate(() => {
            const { RenderGroups } = (process as any).mainModule.require(`${process.cwd()}/build/electron/output/helpers/RenderGroups.js`)
            return RenderGroups.rendererOf("pano") === RenderGroups.rendererOf("twin")
        })

    await waitFor("the picture on all four", 20_000, () => shows("red", "red", "red", "red"), read)
    for (const outputId of ["pano", "twin"]) await app.rest("change_output_style", { outputId, styleId: "blue" })
    await waitFor("one render for both outputs", 20_000, areDrawnOnce)
    await waitFor("the new picture on all four", 5_000, () => shows("blue", "blue", "blue", "blue"), read)

    await openOutputs(main, "twin")
    await step("Verification").click()
    await main.locator(".tiles button", { hasText: "White" }).click()
    await waitFor("white on two of them", 5_000, () => shows("blue", "white", "blue", "white"), read)
    await main.waitForTimeout(1_500)
    expect(await shows("blue", "white", "blue", "white")).toBe(true)
    await button("Stop pattern").first().click()
    await waitFor("one render again", 10_000, areDrawnOnce)
    await waitFor("the same picture on all four again", 5_000, () => shows("blue", "blue", "blue", "blue"), read)
})

test("the picture comes back when the graphics card fails twice in a row", async () => {
    test.setTimeout(120_000)
    const app = await launch([seed(createProjection(), "blue")], styles, windowed)
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()
    const showsBlue = (what: string) => show(what, [[[[100, 540], BLUE]], [[[1800, 540], BLUE]]])
    await showsBlue("the picture")

    const failures = () => app.app.evaluate(({ app }) => app.getAppMetrics().find((a) => a.type === "GPU")?.pid)
    for (const time of ["first", "second"]) {
        const pid = await failures()
        await app.app.evaluate((_, pid) => void process.kill(pid!, "SIGKILL"), pid)
        await waitFor("another process for the graphics card", 10_000, async () => ![undefined, pid].includes(await failures()))
        await main.waitForTimeout(1_000) // what was on the windows before the failure
        await app.rest("change_output_style", { outputId: "pano", styleId: time === "first" ? "white" : "blue" })
        if (time === "first") await show("a new picture after the first time", [[[[100, 540], WHITE]], [[[1800, 540], WHITE]]])
        else await showsBlue("a new picture after the second time")
    }
})

test("without hardware acceleration the projectors stay off, and the app says why", async () => {
    test.setTimeout(120_000)
    await launch([seed(createProjection(), "blue")], styles, windowed, {}, { disableHardwareAcceleration: true })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    const windowsWhenOff = await windowCount()

    await main.locator("#output_window_button").click()
    await expect(main.locator(".popup")).toContainText("They need hardware acceleration.")
    await expect(main.locator("#output_window_button")).toHaveClass(/\boff\b/)
    expect(await windowCount()).toBe(windowsWhenOff)
    await main.keyboard.press("Escape")

    await openOutputs(main)
    await expect(main.locator(".notice.warning")).toHaveText(/This computer cannot turn on the projectors\s*They need hardware acceleration\. Turn off “Disable hardware acceleration” in Settings > Other, then restart FreeShow\./)
    await expect(settingsControls(main).button("Turn on projectors")).toBeDisabled()
})

test("the app follows the graphics card: ready only later, and lost while projecting", async () => {
    test.setTimeout(120_000)
    const app: App = await launch([seed(createProjection(), "blue")], styles, windowed)
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    const setCard = (works: boolean) =>
        app.app.evaluate(({ app }, works) => {
            const original = ((globalThis as any).originalStatus ||= app.getGPUFeatureStatus)
            app.getGPUFeatureStatus = works ? original : () => ({ ...original.call(app), gpu_compositing: "disabled_software" })
            app.emit("gpu-info-update")
        }, works)
    const notice = main.locator(".notice.warning", { hasText: "FreeShow cannot use the graphics card" })
    const turnOn = settingsControls(main).button("Turn on projectors")

    await setCard(false)
    await openOutputs(main)
    await expect(notice).toBeVisible()
    await expect(turnOn).toBeDisabled()
    await setCard(true)
    await expect(notice).toHaveCount(0)
    await expect(turnOn).toBeEnabled()

    await main.locator("#output_window_button").click()
    await waitFor("the picture", 20_000, () => projectorsShow([[[960, 540], BLUE]], [[[960, 540], BLUE]]))
    const windowsWhenOn = await windowCount()
    await setCard(false)
    await expect(main.locator(".popup")).toContainText("The graphics card stopped responding, and the projectors have no picture. Restart FreeShow.")
    await main.waitForTimeout(1_500)
    expect(await windowCount()).toBe(windowsWhenOn) // the desktop stays covered
    await expect(main.locator("#output_window_button")).not.toHaveClass(/\boff\b/)
})

test("the app says when there are not enough screens for the projectors", async () => {
    test.setTimeout(120_000)
    const app: App = await launch([seed(createProjection(), "blue")], styles)
    const main = await mainPage()
    const notice = main.locator(".notice", { hasText: "the operator's screen" })
    const { type } = settingsControls(main)
    const real = await app.app.evaluate(({ screen }) => screen.getAllDisplays().length)
    await connectDisplays(app, { left: 101, right: 102 })
    await openOutputs(main)
    await expect(main.getByText("Virtual screen: 3552 × 1080 px")).toBeVisible()
    await expect(notice).toHaveCount(0)

    const count = Math.max(3, real + 2) // one more than the displays that the operator leaves free
    test.skip(count > 4, "this computer has too many displays")
    await type("Projectors", count)
    await expect(notice).toContainText(`${count} projectors and the operator's screen are ${count + 1} screens.`)
    await type("Projectors", count - 1)
    await expect(notice).toHaveCount(0)
})
