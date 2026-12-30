// The test patterns of a panoramic output and the last step of its settings, which uses them.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import fs from "fs"
import path from "path"
import type { Page } from "playwright"
import { createProjection, type ProjectionConfig } from "../../../src/types/Projection"
import { waitFor, type App } from "./app"
import { BLUE, RED, blended, closeApp, gray, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, sendProjection, settingsControls, styles, type Rgb } from "./projectionApp"

test.afterEach(closeApp)

const CYAN = [0, 255, 255]
const WHITE = gray(255)
const projection = createProjection() // 3552 x 1080: P2 starts at 1632, and they overlap until 1920

/** the output shows blue; `Second` is another output that is only sent by network */
async function open(): Promise<{ app: App; main: Page }> {
    const pano = { id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "blue", fields: { omt: false, projection } }
    const second = { id: "second", name: "Second", width: 1280, height: 720, fps: 30, style: "halves", fields: { omt: false } }
    const app = await launch([pano, second], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    return { app, main }
}

function controls(main: Page) {
    const { button, step, ...others } = settingsControls(main)
    return {
        ...others,
        button,
        step,
        tile: (name: string) => main.locator(".tiles button", { hasText: name }),
        check: (name: string) => main.locator(".check", { hasText: name }),
        notice: main.locator(".onAir"),
        openSettings: async () => {
            await main.locator('button[data-title^="Settings"]').click()
            await button("Outputs").first().click()
            await main.locator(".tabs").getByText("Panoramic").click()
        }
    }
}

// a window that just opened cannot be read yet
const bothProjectors = () => waitFor("both projectors", 20_000, async () => (await readProjectors([]).catch(() => [])).length === 2)

type Points = [[number, number], Rgb][]
/** colors of both projectors, in pixels of each one */
async function show(what: string, p1: Points, p2: Points, tolerance = 2) {
    await waitFor(
        what,
        5_000,
        () => projectorsMatch(tolerance, [p1, p2]),
        () => readProjectors([...p1, ...p2].map(([point]) => point))
    )
}
const away: [number, number] = [100, 540] // from the overlap, in P1
const away2: [number, number] = [1800, 540] // the same in P2
const showEverywhere = (what: string, color: Rgb) => show(what, [[away, color]], [[away2, color]])
const showContent = () => showEverywhere("the content", BLUE)
const showWhite = () => showEverywhere("white", WHITE)

/** px of the canvas, in the overlap: the lines at 1716 (vertical) and 120 (horizontal), and the cross, 9 px wide at 1776 and at 540 */
const GRID_LINES: [number, number][] = [[1716, 60], [1650, 120]] // prettier-ignore
const GRID_CROSS: [number, number][] = [[1776, 60], [1773, 60], [1779, 60], [1776, 1020], [1650, 540], [1650, 537], [1650, 543], [1900, 540]] // prettier-ignore
// a whole square away from the cross, and where its bar would be outside the overlap
const GRID_BLACK: [number, number][] = [[1656, 60], [1896, 60], [1656, 420], [1656, 660], [1796, 60]] // prettier-ignore
const inGrid = (color: Rgb, left: number): Points => [...[...GRID_LINES, ...GRID_CROSS].map(([x, y]): Points[number] => [[x - left, y], color]), ...GRID_BLACK.map(([x, y]): Points[number] => [[x - left, y], gray(0)])]

/** the lines and the cross of both projectors, at the same places, and the circle in the middle of each one */
const showGrid = () =>
    show(
        "the grid",
        [...inGrid(CYAN, 0), [[1600, 540], gray(0)], [[960, 540 - 378], WHITE]],
        [...inGrid(RED, 1632), [[1940 - 1632, 540], gray(0)], [[2592 - 1632, 540 - 378], WHITE]],
        30 // the picture of a window can be scaled
    )

test("a test pattern goes over the content, and ends in every visible way", async () => {
    test.setTimeout(150_000)
    const { app, main } = await open()
    const { button, step, tile, notice, input, type, openSettings } = controls(main)
    const topBar = main.locator("#output_window_button")

    await test.step("with the projectors off there is nothing to start, and the page says why", async () => {
        await openSettings()
        await step("Verification").click()
        for (const name of ["Grid", "White", "50% gray", "Black", "Ramp", "Motion"]) await expect(tile(name)).toBeDisabled()
        await expect(button("Checked")).toBeDisabled()
        await expect(button("Test pattern")).toBeDisabled()
        await expect(main.getByText("Turn on the projectors in the Screens step to use the test patterns.")).toHaveCount(2)
    })

    await topBar.click()
    await bothProjectors()

    await test.step("opening the steps starts nothing", async () => {
        await expect(tile("White")).toBeEnabled()
        for (const name of ["Screens", "Geometry", "Blending", "Verification"]) await step(name).click()
        await main.waitForTimeout(500)
        await showContent()
        await expect(notice).toHaveCount(0)
        await expect(main.getByText("Turn on the projectors in the Screens step to use the test patterns.")).toHaveCount(0)
    })

    await test.step("white, with the notice and in the preview, only of this output", async () => {
        await tile("White").click()
        await show("white", [[away, WHITE]], [[[960, 540], WHITE]])
        await expect(notice).toHaveText(/Test pattern on air\s*The audience is seeing the white screen\./)
        await expect(main.locator("#pano .pattern .white")).toHaveCount(1)
        await expect(main.locator("#second .pattern")).toHaveCount(0)
    })

    await test.step("the grid: the lines of both projectors are at the same place, each in its color, whatever the blending", async () => {
        await tile("Grid").click()
        await showGrid()
        await expect(notice).toContainText("The audience is seeing the grid.")
        await expect(main.locator("#pano .pattern .cross")).toHaveCount(2)
        // black under it, so that no content shows when another pattern follows
        expect(await inOutput(app, `!!document.querySelector(".onAir .black")`)).toBe(true)
        const [p1, p2] = projection.projectors
        const adjusted: ProjectionConfig = {
            ...projection,
            blackLevel: 0.1,
            projectors: [
                { ...p1, brightness: 0.5 },
                { ...p2, gain: [0.5, 1, 1] }
            ]
        }
        await sendProjection(main, adjusted)
        await main.waitForTimeout(500)
        await showGrid()
        await sendProjection(main, projection)
    })

    await test.step("the others are part of the picture, blended as any other", async () => {
        await tile("50% gray").click()
        await showEverywhere("gray", gray(128))
        await show("a blended gray", [[[1776, 540], blended(projection, 0, 1776, gray(128))]], [[[144, 540], blended(projection, 1, 144, gray(128))]])
        await tile("Black").click()
        await showEverywhere("black", gray(0))
        await tile("Ramp").click()
        const ramp = (x: number) => gray((255 * x) / projection.canvas.width)
        await show(
            "the ramp",
            [
                [[100, 540], ramp(100)],
                [[1600, 540], ramp(1600)]
            ],
            [[[1800, 540], ramp(3432)]]
        )
    })

    await test.step("motion: the bar goes from P1 to P2, and starts again", async () => {
        await tile("Motion").click()
        const columns = Array.from({ length: 60 }, (_, i): [number, number] => [i * 32 + 16, 540])
        const seen: number[] = []
        await waitFor(
            "the bar on both projectors, twice",
            20_000,
            async () => {
                const read = await readProjectors(columns)
                read.forEach((colors, projector) => {
                    if (colors.some(([level]) => level > 250) && seen[seen.length - 1] !== projector) seen.push(projector)
                })
                return seen.join("").includes("0101")
            },
            async () => seen
        )
    })

    await test.step("stops with the button of the panel, and with the same tile again", async () => {
        await button("Stop pattern").click()
        await showContent()
        await expect(notice).toHaveCount(0)
        await expect(main.locator("#pano .pattern")).toHaveCount(0)

        await tile("White").click()
        await showWhite()
        await tile("White").click()
        await showContent()
    })

    await test.step("stays while something is adjusted in another step", async () => {
        await tile("White").click()
        await step("Blending").click()
        await showWhite()
        await expect(notice).toBeVisible()
        await type("Gamma", 1.8)
        const middle = (gamma: number, x: number, index: number) => blended({ ...projection, gamma }, index, x, WHITE)
        await show("the new gamma on white", [[[1776, 540], middle(1.8, 1776, 0)]], [[[144, 540], middle(1.8, 144, 1)]])
        await type("Gamma", 2.2)
        await expect(input("Gamma")).toHaveValue("2.2")

        // without blending, only while the button is held
        const cut: [number, number] = [1910, 540]
        await button("View without blending").hover()
        await main.mouse.down()
        await show("white without blending", [[cut, WHITE]], [[[10, 540], WHITE]])
        await main.mouse.up()
        await show("white with blending", [[cut, blended(projection, 0, 1910, WHITE)]], [[away2, WHITE]])

        await button("Next: Verification").click()
        await expect(tile("White")).toBeVisible()
        await showWhite()
        await button("Stop pattern").click()
        await showContent()
    })

    await test.step("the button of the panel starts the one that fits the step, and stays in it", async () => {
        for (const [name, pattern] of [
            ["Screens", showGrid],
            ["Geometry", showGrid],
            ["Blending", showWhite]
        ] as const) {
            await step(name).click()
            await button("Test pattern").click()
            await pattern()
            await expect(button("Test pattern")).toHaveCount(0)
            await expect(step(name)).toHaveClass(/isActive/)
            await button("Stop pattern").click()
            await showContent()
        }
    })

    const leave: [string, () => Promise<void>][] = [
        ["another page", () => button("Show").first().click()],
        ["another tab of the settings", () => button("Styles").first().click()],
        ["another output", () => main.locator(".tabs").getByText("Second").click()],
        ["clearing everything", () => main.keyboard.press("Escape")],
        ["clearing everything from elsewhere", () => app.rest("clear_all")]
    ]
    for (const [name, go] of leave) {
        await test.step(`stops with ${name}`, async () => {
            await openSettings()
            await step("Verification").click()
            await tile("White").click()
            await showWhite()
            await go()
            await showContent()
            await openSettings()
            await expect(notice).toHaveCount(0)
        })
    }

    await test.step("clearing everything stops it also with the outputs locked, but not an Escape that closes a popup", async () => {
        await app.rest("lock_output", { value: true })
        await openSettings()
        await step("Verification").click()
        await tile("White").click()
        await showWhite()

        await main.keyboard.press("ControlOrMeta+?")
        await expect(main.locator(".popup")).toBeVisible()
        await main.waitForTimeout(500) // it opens with an animation
        await main.keyboard.press("Escape")
        await expect(main.locator(".popup")).toHaveCount(0)
        await main.waitForTimeout(300)
        await showWhite()

        await main.keyboard.press("Escape")
        await showContent()
        await tile("White").click()
        await showWhite()
        await app.rest("clear_all")
        await showContent()
        await app.rest("lock_output", { value: false })
    })

    await test.step("turning off and on shows the content again", async () => {
        await step("Verification").click()
        await tile("White").click()
        await showWhite()
        await main.locator("#output_off_button").click()
        await main.locator("#output_off_button").click() // the first click only asks
        await waitFor("the projectors to close", 5_000, async () => !(await readProjectors([])).length)
        await expect(notice).toHaveCount(0)
        await expect(tile("White")).toBeDisabled()
        await topBar.click()
        await bothProjectors()
        await showContent()
        await expect(notice).toHaveCount(0)
    })
})

/** runs code in the page that draws the panoramic output, the widest one */
function inOutput(app: App, code: string): Promise<any> {
    return app.app.evaluate(async ({ BrowserWindow }, code) => {
        const pages = BrowserWindow.getAllWindows().filter((window) => window.webContents.isOffscreen())
        pages.sort((a, b) => b.getContentSize()[0] - a.getContentSize()[0])
        return pages[0].webContents.executeJavaScript(code)
    }, code)
}

test("the checks go one after the other, each with its pattern, and nothing of it is saved", async () => {
    test.setTimeout(120_000)
    const { app, main } = await open()
    const { button, step, tile, check, notice, openSettings } = controls(main)
    await main.locator("#output_window_button").click()
    await bothProjectors()
    await openSettings()
    await step("Verification").click()

    const isCurrent = async (name: string) => {
        await expect(check(name)).toHaveClass(/current/)
        await expect(main.locator(".check.current")).toHaveCount(1)
        await expect(main.locator("[aria-current=step]")).toHaveCount(1)
        await expect(check(name).locator("[aria-current=step]")).toHaveCount(1)
        await expect(check(name).getByRole("button", { name: "Checked" })).toBeVisible()
    }
    const passed = (count: number) => expect(main.locator(".check .isPassed")).toHaveCount(count)
    const sees = (text: string) => expect(notice).toContainText(`The audience is seeing the ${text}.`)

    await test.step("a tile makes its check the current one", async () => {
        await isCurrent("Geometry")
        await tile("Ramp").click()
        await isCurrent("Blending")
        await sees("ramp")
        await expect(main.locator(".tiles [aria-pressed=true]")).toHaveText("Ramp")
        await expect(main.locator(".tiles [aria-pressed=false]")).toHaveCount(5)
        await tile("Black").click()
        await isCurrent("Black level")
    })

    await test.step("Checked goes through all of them, and the last one gives the content back", async () => {
        await check("Geometry").getByRole("button").first().click()
        await isCurrent("Geometry")
        await showGrid()
        for (const [next, seen] of [
            ["Blending", "white screen"],
            ["Black level", "black screen"],
            ["Sync", "moving bar"]
        ]) {
            await button("Checked").click()
            await isCurrent(next)
            await sees(seen)
        }
        await passed(3)
        await button("Checked").click()
        await isCurrent("Text")
        await showContent()

        // the button of the panel has nothing better than white for the text
        await button("Test pattern").click()
        await showWhite()
        await isCurrent("Text")
        await button("Checked").click()
        await showContent()
        await isCurrent("Text")
        await passed(5)
    })

    await test.step("the marks stay when changing steps, and a marked check can be repeated", async () => {
        await button("Back to Blending").click()
        await expect(step("Blending")).toHaveClass(/isActive/)
        await step("Verification").click()
        await passed(5)
        await check("Blending").getByRole("button").first().click()
        await isCurrent("Blending")
        await showWhite()
    })

    await test.step("the last check needs a slide of another page: coming back goes on from there, without the pattern", async () => {
        await main.locator(".tabs").getByText("Panoramic").click()
        const leave: [string, () => Promise<void>][] = [
            ["the page Show", () => button("Show").first().click()],
            ["More options", () => main.locator('button[data-title="More options"]').click()]
        ]
        for (const [name, go] of leave) {
            await go()
            await expect(step("Verification")).toHaveCount(0)
            if (name === "the page Show") {
                await showContent() // the pattern ended
                await main.locator('button[data-title^="Settings"]').click()
            } else await go()
            await expect(step("Verification")).toHaveClass(/isActive/)
            await isCurrent("Blending")
            await passed(5)
        }

        // another panoramic output, or this one after it, would start over: projectionPatterns.test.ts in src
        await check("Blending").getByRole("button").first().click()
        await showWhite()
    })

    await test.step("a page of the output that is made again, or loads again, gets the pattern back", async () => {
        const page = () => app.app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows().find((window) => window.webContents.isOffscreen() && window.getContentSize()[0] >= width)?.id, projection.canvas.width / 2)
        const hasPattern = () =>
            app.app.evaluate(async ({ BrowserWindow }, width) => {
                const window = BrowserWindow.getAllWindows().find((window) => window.webContents.isOffscreen() && window.getContentSize()[0] >= width)
                return !!window && (await window.webContents.executeJavaScript(`!!document.querySelector(".onAir .white")`).catch(() => false))
            }, projection.canvas.width / 2)
        expect(await hasPattern()).toBe(true)

        const before = await page()
        const output = JSON.parse(await main.evaluate((projection) => JSON.stringify({ id: "pano", name: "Panoramic", enabled: true, active: true, invisible: true, color: "", screen: null, style: "blue", bounds: { x: 0, y: 0, ...projection.canvas }, projection }), projection))
        await main.evaluate((output) => (window as any).api.send("OUTPUT", { channel: "CREATE", data: output }), output)
        await waitFor("another page with the pattern", 15_000, async () => (await page()) !== before && (await hasPattern()))
        await showWhite()
        await expect(notice).toBeVisible()

        await app.app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id!)!.webContents.executeJavaScript(`document.querySelector(".onAir").remove()`), await page())
        expect(await hasPattern()).toBe(false)
        await app.app.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id!)!.webContents.reload(), await page())
        await waitFor("the pattern after loading again", 15_000, hasPattern)
        await showWhite()
        await button("Stop pattern").click()
        await waitFor("no pattern in the page", 5_000, async () => !(await hasPattern()))
    })

    await test.step("nothing of it is in the settings file", async () => {
        await tile("White").click()
        await showWhite()
        const store = await app.app.evaluate(() => process.env.FS_MOCK_STORE_PATH!)
        const file = path.join(store, "settings.json")
        const before = fs.statSync(file).mtimeMs
        await main.keyboard.press("ControlOrMeta+s")
        await waitFor("the settings to be saved", 10_000, async () => fs.statSync(file).mtimeMs > before)
        await main.waitForTimeout(500)
        const saved = fs.readFileSync(file, "utf8")
        expect(JSON.parse(saved).outputs.pano.projection).toEqual(projection)
        for (const word of ['"pattern"', "projectionView", '"passed"']) expect(saved).not.toContain(word)
        await showWhite()
    })

    await test.step("it ends when the interface crashes, which leaves nobody to stop it", async () => {
        await app.app.evaluate(({ BrowserWindow }) => {
            const { webContents } = BrowserWindow.getAllWindows().find((window) => window.isVisible() && !window.isAlwaysOnTop())!
            webContents.reload = () => {} // what a new page does is not the point
            webContents.forcefullyCrashRenderer()
        })
        await showContent()
    })
})
