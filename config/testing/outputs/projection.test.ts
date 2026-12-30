// Panoramic projection test, run manually with the output tests: npm run build && npm run test:outputs
// One output drawn by two projector windows. FS_PROJECTION_WINDOWED simulates the projectors, so one display is enough.

import { expect, test } from "@playwright/test"
import type { Locator, Page } from "playwright"
import { applyLayout, createProjection, setRegion, setSeam, type ProjectionConfig } from "../../../src/types/Projection"
import { outputLevel, projectorBlack, projectorWeight } from "../../../src/types/projectionMath"
import { App, waitFor } from "./app"

type Rgb = number[]
const RED = [255, 0, 0]
const GREEN = [0, 255, 0]
const BLUE = [0, 0, 255]
const BLACK = [0, 0, 0]
const gray = (level: number): Rgb => [level, level, level]

const wideStyle = (name: string, background: string) => ({ name, background, aspectRatio: { width: 16, height: 9, outputResolutionAsRatio: true } })
const styles = {
    halves: wideStyle("Halves", "linear-gradient(90deg, #ff0000 50%, #00ff00 50%)"),
    blue: wideStyle("Blue", "#0000ff"),
    white: wideStyle("White", "#ffffff"),
    black: wideStyle("Black", "#000000")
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

test("the seam is blended, and a projector that loses WebGL gets it back", async () => {
    test.setTimeout(120_000)
    const projection = createProjection()
    app = await App.launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    const along = (levels: [number, number][], isColumn = false) => levels.map(([at, level]): [[number, number], Rgb] => [isColumn ? [960, at] : [at, 540], gray(level)])
    /** changed settings may wait a second for a frame of their canvas size, which never comes here */
    const showsLevels = (what: string, expected: [[number, number], Rgb][][], limit = 5_000) =>
        waitFor(
            what,
            limit,
            () => projectorsMatch(2, expected),
            () => readProjectors(expected.flat().map(([point]) => point))
        )

    await test.step("half the light of each projector in the middle of the seam", async () => {
        const p1 = along([
            [100, 255],
            [1632 + 72, 237],
            [1632 + 144, 186],
            [1632 + 216, 106]
        ])
        const p2 = along([
            [72, 106],
            [144, 186],
            [216, 237],
            [1800, 255]
        ])
        await showsLevels("the default seam", [p1, p2], 20_000)
    })

    await test.step("a narrower seam leaves each projector off past its cut", async () => {
        await sendProjection(main, setSeam(projection, 0, { start: 1680, end: 1840 }))
        const p1 = along([
            [1660, 255],
            [1760, 186],
            [1860, 0]
        ])
        const p2 = along([
            [28, 0],
            [128, 186],
            [228, 255]
        ])
        await showsLevels("the narrower seam", [p1, p2])
    })

    await test.step("a projector in the middle has two seams, and one above the other fades along the height", async () => {
        await sendProjection(main, applyLayout(projection, { count: 3 }))
        const middle = along([
            [72, 106],
            [960, 255],
            [1632 + 216, 106]
        ])
        await showsLevels("three projectors", [along([[1632 + 72, 237]]), middle, along([[144, 186]])], 10_000)

        await sendProjection(main, applyLayout(projection, { arrangement: "column" }))
        const above = along(
            [
                [100, 255],
                [792 + 72, 237],
                [792 + 216, 106]
            ],
            true
        )
        await showsLevels("a column", [above, along([[72, 106]], true)])
    })

    await test.step("curve, gamma, brightness and gain, then black over all of them", async () => {
        await sendProjection(main, { ...projection, curve: "linear", gamma: 1.8 })
        await showsLevels("a linear curve", [along([[1632 + 72, 217]]), along([[72, 118]])])
        await sendProjection(main, { ...projection, curve: "smooth" })
        await showsLevels("a smooth curve", [along([[1632 + 72, 236]]), along([[72, 110]])])

        const [p1, p2] = projection.projectors
        await sendProjection(main, { ...projection, blackLevel: 0.1, projectors: [{ ...p1, brightness: 0.5, gain: [1, 0.8, 0.6] }, p2] })
        const expected: [[number, number], Rgb][] = [
            [
                [100, 540],
                [140, 117, 94]
            ],
            [
                [1776, 540],
                [93, 74, 56]
            ]
        ]
        await showsLevels("a corrected projector", [expected, along([[1800, 255]])])
    })

    await test.step("black is lifted where a projector is alone, never in the overlap or past the canvas", async () => {
        await app!.rest("change_output_style", { outputId: "pano", styleId: "black" })
        await sendProjection(main, { ...setSeam(projection, 0, { start: 1680, end: 1840 }), blackLevel: 0.03 })
        const p1 = along([
            [100, 8],
            [1660, 0],
            [1860, 0]
        ])
        const p2 = along([
            [28, 0],
            [1800, 8]
        ])
        await showsLevels("lifted black", [p1, p2])

        const larger = setRegion(setRegion(projection, "p1", { start: 0, size: 2000 }), "p2", { start: 1712, size: 1840 })
        await sendProjection(main, { ...larger, blackLevel: 0.03 })
        const pastCanvas: [[number, number], Rgb][] = [
            [[100, 10], BLACK],
            [[100, 540], gray(8)]
        ]
        await showsLevels("nothing past the canvas", [pastCanvas, along([[1800, 8]])])
        await sendProjection(main, projection)
        await app!.rest("change_output_style", { outputId: "pano", styleId: "white" })
    })

    const showsWhite = (what: string, limit?: number) => showsLevels(what, [along([[100, 255]]), along([[1800, 255]])], limit)
    const loseContext = `document.querySelector("canvas").getContext("webgl").getExtension("WEBGL_lose_context").loseContext()`

    await test.step("a lost context comes back with the picture, also when it is still", async () => {
        await showsWhite("white")
        const nextFrame = `new Promise((resolve) => {
            addEventListener("message", ({ data }) => data?.type === "STREAM_FRAME" && resolve(true))
            setTimeout(() => resolve(false), 1000)
        })`
        await waitFor("no more frames", 10_000, async () => !(await inFirstProjector(nextFrame)))
        await inFirstProjector(loseContext)
        await waitFor("another context", 1_000, () => inFirstProjector(`document.querySelector("canvas")?.getContext("webgl").isContextLost() === false`))
        await showsWhite("white again", 1_000)
    })

    await test.step("without WebGL it keeps trying now and then, until it works", async () => {
        await inFirstProjector(`{
            ${loseContext}
            window.attempts = 0
            window.realGetContext = HTMLCanvasElement.prototype.getContext
            HTMLCanvasElement.prototype.getContext = () => void window.attempts++
            null
        }`)
        await main.waitForTimeout(3_000)
        const attempts = await inFirstProjector("window.attempts")
        expect(attempts).toBeGreaterThanOrEqual(2)
        expect(attempts).toBeLessThanOrEqual(4)
        // Chromium paints a canvas that was refused WebGL all white
        expect(await inFirstProjector(`document.querySelector("canvas")`)).toBeNull()
        await showsLevels("only P1 black", [along([[100, 0]]), along([[1800, 255]])])

        await inFirstProjector("void (HTMLCanvasElement.prototype.getContext = window.realGetContext)")
        await showsWhite("white again", 3_000)
    })
})

test("the seam is adjusted in the settings while the projectors show it", async () => {
    test.setTimeout(120_000)
    const projection = createProjection()
    app = await App.launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    const { button, step, field, input, type, handle } = blendingControls(main)
    const openBlending = async () => {
        await main.locator('button[data-title^="Settings"]').click()
        await button("Outputs").first().click()
        // always starts at the first step
        await expect(main.getByText("Virtual screen: 3552 × 1080 px")).toBeVisible()
        await expect(step("Geometry")).toBeDisabled()
        await step("Blending").click()
    }

    /** the fields, the handles and the light on both projectors say the same */
    const showsSeam = async (start: number, end: number, gamma = projection.gamma) => {
        await expect(input("Start (px)")).toHaveValue(String(start))
        await expect(input("End (px)")).toHaveValue(String(end))
        await expect(handle("Start")).toHaveAttribute("aria-valuenow", String(start))
        await expect(handle("End")).toHaveAttribute("aria-valuenow", String(end))

        const config = { ...setSeam(projection, 0, { start, end }), gamma }
        const middle = Math.round((start + end) / 2)
        const points = (index: number) => [start + 20, middle, end - 20].map((x) => x - projection.projectors[index].region.x).map((x): [[number, number], Rgb] => [[x, 540], blended(config, index, x, [255, 255, 255])])
        const expected = [points(0), points(1)]
        // the picture of a window can be half the size, and one pixel beside is another level
        await waitFor(
            `the seam from ${start} to ${end}`,
            5_000,
            () => projectorsMatch(4, expected),
            async () => ({ expected, read: await readProjectors(expected.flat().map(([point]) => point)) })
        )
    }

    // what the interface sends, and answers that take longer than usual, as on a busy computer
    await app.app.evaluate(({ BrowserWindow, ipcMain }) => {
        const values: any[] = ((globalThis as any).sentValues = [])
        ;(globalThis as any).sentLists = 0
        ipcMain.on("OUTPUT", (_e, message) => {
            if (message.channel === "SET_VALUE" && message.data.key === "projection") values.push(message.data.value)
            if (message.channel === "OUTPUTS") (globalThis as any).sentLists++
        })
        const { webContents } = BrowserWindow.getAllWindows().find((window) => window.isVisible() && !window.isAlwaysOnTop())!
        const send = webContents.send.bind(webContents)
        webContents.send = (channel: string, message: any) => (message?.channel === "OUTPUT_STATE" ? void setTimeout(() => send(channel, message), 150) : send(channel, message))
    })
    const sentValues = () => app!.app.evaluate((): any[] => (globalThis as any).sentValues)
    const sentLists = () => app!.app.evaluate((): number => (globalThis as any).sentLists)
    await main.evaluate((notice) => {
        ;(window as any).notices = 0
        new MutationObserver((changes) => {
            if (changes.some((change) => [...change.addedNodes].some((node) => node.textContent?.includes(notice)))) (window as any).notices++
        }).observe(document.body, { childList: true, subtree: true })
    }, "These changes are not on the projectors yet.")
    const windowIds = () => app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.id))

    await openBlending()
    const windows = await windowIds()
    await showsSeam(1632, 1920)

    await test.step("in the fields, which a start or an end cannot leave", async () => {
        await type("Start (px)", 1680)
        await type("End (px)", 1840)
        await showsSeam(1680, 1840)
        await expect(main.getByText("P1 turns off 80 px at the end. P2 turns off 48 px at the start.")).toBeVisible()
        await type("Start (px)", 1900)
        await showsSeam(1832, 1840)
        await type("Start (px)", 1680)
        await showsSeam(1680, 1840)
    })

    await test.step("a field shows what is typed, never the old number again, and only sends the whole number", async () => {
        const before = (await sentValues()).length
        const seen = await watchValues(input("Start (px)"))
        await input("Start (px)").selectText()
        await main.keyboard.type("1660", { delay: 60 })
        expect(await sentValues()).toHaveLength(before)
        await main.keyboard.press("Enter")
        await showsSeam(1660, 1840)
        const typed = await seen()
        expect(["1680", "1", "16", "166", "1660"]).toEqual(expect.arrayContaining(typed))
        expect(typed.lastIndexOf("1680")).toBe(0)

        // held: every repetition counts
        for (let i = 0; i < 20; i++) await main.keyboard.down("ArrowUp")
        await main.keyboard.up("ArrowUp")
        await showsSeam(1680, 1840)
        const held = (await seen()).slice((await seen()).indexOf("1660")).map(Number)
        expect(held).toEqual([...held].sort((a, b) => a - b))
    })

    await test.step("with the arrow keys", async () => {
        await handle("Start").focus()
        await main.keyboard.press("ArrowRight")
        await main.keyboard.press("Shift+ArrowRight")
        await showsSeam(1691, 1840)
        await handle("End").focus()
        await main.keyboard.press("ArrowLeft")
        await main.keyboard.press("Shift+ArrowLeft")
        await main.keyboard.press("Shift+ArrowLeft")
        await showsSeam(1691, 1819)
    })

    await test.step("by dragging, live, up to the last position", async () => {
        const before = (await sentValues()).length
        const listsBefore = await sentLists()
        const { x, y, width, height } = (await handle("End").locator(".knob").boundingBox())!
        await main.mouse.move(x + width / 2, y + height / 2)
        await main.mouse.down()
        await main.mouse.move(x + width / 2 - 60, y + height / 2, { steps: 15 })
        await main.mouse.move(x + width / 2 + 40, y + height / 2, { steps: 25 })
        // the picture is the overlap of 288 px with as much on each side
        const { width: viewWidth } = (await main.locator(".view").boundingBox())!
        const last = Math.round(1819 + (40 * 3 * 288) / viewWidth)
        await showsSeam(1691, last)
        await main.mouse.up()
        await main.mouse.move(x, y + 200)

        const sent = (await sentValues()).slice(before)
        expect(sent.length).toBeGreaterThan(3) // about 30 a second
        expect(sent[sent.length - 1].seams).toEqual([{ start: 1691, end: last }])
        expect(last).toBeGreaterThan(1840)
        expect(await sentLists()).toBe(listsBefore) // they would take frames from the page of the output
        await showsSeam(1691, last)
        await main.waitForTimeout(300) // the last answers
        expect(await main.evaluate(() => (window as any).notices)).toBe(0)
        expect(await windowIds()).toEqual(windows)
        await type("Start (px)", 1680)
        await type("End (px)", 1840)
        await type("Gamma", 1.8)
        await showsSeam(1680, 1840, 1.8)
    })

    await test.step("without blending only while the button is held, and never saved", async () => {
        const before = (await sentValues()).length
        const unblended = button("View without blending")
        const levels = (p1: number, p2: number) => projectorsMatch(2, [[[[1860, 540], gray(p1)]], [[[28, 540], gray(p2)]]])
        const isPlain = () => waitFor("no blending", 3_000, () => levels(255, 255))
        const isBlended = () => waitFor("blending again", 3_000, () => levels(0, 0))

        await unblended.hover()
        await main.mouse.down()
        await isPlain()
        await main.waitForTimeout(500)
        expect(await levels(255, 255)).toBe(true)
        await main.mouse.up()
        await isBlended()

        await unblended.focus()
        await main.keyboard.down("Space")
        await isPlain()
        await main.keyboard.up("Space")
        await isBlended()

        await main.keyboard.down("Enter") // still focused
        await isPlain()
        await main.evaluate(() => window.dispatchEvent(new Event("blur")))
        await isBlended()
        await main.keyboard.up("Enter")

        // the page goes away under the pointer
        await main.mouse.down()
        await isPlain()
        await step("Screens").focus()
        await main.keyboard.press("Enter")
        await expect(unblended).toHaveCount(0)
        await isBlended()
        await main.mouse.up()
        await step("Blending").click()

        expect(await sentValues()).toHaveLength(before)
        expect(await main.evaluate(() => (window as any).notices)).toBe(0)
    })

    await test.step("it is all still there after closing the settings", async () => {
        await button("Show").first().click()
        await openBlending()
        await showsSeam(1680, 1840, 1.8)
    })

    await test.step("Reset only gives the seam its whole overlap back", async () => {
        await button("Reset").click()
        await showsSeam(1632, 1920, 1.8)
        await expect(input("Gamma")).toHaveValue("1.8")
    })

    await test.step("projectors that are off have nothing to compare", async () => {
        await main.locator("#output_window_button").click()
        await main.locator("#output_window_button").click() // the first click only asks
        await expect(button("View without blending")).toBeDisabled()
        await main.locator("#output_window_button").click()
        await expect(button("View without blending")).toBeEnabled()
    })

    await test.step("projectors that do not overlap have no seam to adjust, and those that are on do not take it", async () => {
        await step("Screens").click()
        await main.getByRole("switch").filter({ hasText: "Adjust each projector" }).click()
        await field("Start (px)").nth(1).locator("input[type=text]").fill("1920")
        await field("Start (px)").nth(1).locator("input[type=text]").press("Enter")
        await step("Blending").click()
        await expect(main.getByText("P1 and P2 do not overlap, so there is no seam to adjust.")).toBeVisible()
        await expect(main.getByText("These changes are not on the projectors yet.")).toBeVisible()
        await expect(input("Gamma")).toHaveCount(0)
        await button("Go to Screens").click()
        await expect(main.getByText("It does not overlap the previous projector.")).toBeVisible()
    })
})

test("the second seam of a column is adjusted up and down, on its two projectors", async () => {
    test.setTimeout(120_000)
    const projection = applyLayout(createProjection(), { count: 3, arrangement: "column" })
    app = await App.launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()
    const { button, step, field, input, handle } = blendingControls(main)

    const [first, second] = projection.seams
    /** the first seam stays, whatever happens to the second */
    const showsSecond = async (start: number, end: number) => {
        await expect(input("Start (px)")).toHaveValue(String(start))
        await expect(input("End (px)")).toHaveValue(String(end))
        const config = setSeam(projection, 1, { start, end })
        const pointsOf = (index: number, seams: { start: number; end: number }[]) =>
            seams
                .flatMap((seam) => [seam.start + 20, Math.round((seam.start + seam.end) / 2), seam.end - 20])
                .map((y): [[number, number], Rgb] => {
                    const at = y - projection.projectors[index].region.y
                    return [[960, at], blended(config, index, at, [255, 255, 255])]
                })
        const expected = [pointsOf(0, [first]), pointsOf(1, [first, { start, end }]), pointsOf(2, [{ start, end }])]
        await waitFor(
            `the second seam from ${start} to ${end}`,
            10_000,
            () => projectorsMatch(4, expected),
            async () => ({ expected, read: await readProjectors(expected.flat().map(([point]) => point)) })
        )
    }

    await main.locator('button[data-title^="Settings"]').click()
    await button("Outputs").first().click()
    await step("Blending").click()
    await expect(input("Start (px)")).toHaveValue(String(first.start))
    await field("Seam").locator("[role=button]").first().click()
    await main.locator("li[role=option]", { hasText: "P2 and P3" }).click()
    await showsSecond(second.start, second.end)

    let start = second.start
    await test.step("by dragging", async () => {
        await handle("Start").scrollIntoViewIfNeeded()
        const { x, y, width, height } = (await handle("Start").locator(".knob").boundingBox())!
        await main.mouse.move(x + width / 2, y + height / 2)
        await main.mouse.down()
        await main.mouse.move(x + width / 2 + 80, y + height / 2, { steps: 5 })
        await showsSecond(start, second.end) // sideways is not a direction here
        await main.mouse.move(x + width / 2 + 80, y + height / 2 + 40, { steps: 10 })
        // the picture is the overlap of 288 px with half as much on each side
        const { height: viewHeight } = (await main.locator(".view").boundingBox())!
        start = Math.round(start + (40 * 2 * 288) / viewHeight)
        expect(start).toBeGreaterThan(second.start + 50)
        await showsSecond(start, second.end)
        await main.mouse.up()
    })

    await test.step("with the arrow keys", async () => {
        await handle("Start").focus()
        await main.keyboard.press("ArrowDown")
        await main.keyboard.press("Shift+ArrowUp")
        await showsSecond(start - 9, second.end)
        await handle("End").focus()
        await main.keyboard.press("Shift+ArrowUp")
        await showsSecond(start - 9, second.end - 10)
    })

    await test.step("blending comes back when the interface crashes with the button held", async () => {
        const cut: [number, number] = [960, start - 20 - projection.projectors[2].region.y]
        const cutShows = async (level: number) => (await readProjectors([cut]))[2]?.[0]?.[0] === level
        await waitFor("the cut of P3", 3_000, () => cutShows(0))
        await button("View without blending").hover()
        await main.mouse.down()
        await waitFor("no blending", 3_000, () => cutShows(255))
        await app!.app.evaluate(({ BrowserWindow }) => {
            const { webContents } = BrowserWindow.getAllWindows().find((window) => window.isVisible() && !window.isAlwaysOnTop())!
            webContents.reload = () => {} // what a new page does is not the point
            webContents.forcefullyCrashRenderer()
        })
        await waitFor("blending again", 3_000, () => cutShows(0))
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
        app = await App.launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, projection } }, primary], styles, { FS_PROJECTION_WINDOWED: "1" })
        const main = await mainPage()
        const popup = main.locator(".popup")
        const topBar = main.locator("#output_window_button")
        const isAccepted = name === "accepted"
        await waitFor("the outputs", 20_000, async () => !!(await offscreenWindow()) && (await primaryState()) !== null)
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
            expect(await primaryState()).toBe(isAccepted)
        }
        const turnOff = async () => {
            await topBar.click()
            await topBar.click() // the first click only asks
            await waitFor("the projector windows to close", 5_000, async () => (await windowCount()) === windowsWhenOff)
            await expect(topBar).toHaveClass(/\boff\b/)
            expect(await primaryState()).toBe(false)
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
    app = await App.launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "halves", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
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

test("a new output can be panoramic, also on a slow computer, but not a stage output", async () => {
    test.setTimeout(120_000)
    app = await App.launch([{ id: "main", name: "Main", width: 1920, height: 1080, fps: 30, style: "halves", fields: { omt: false, invisible: false } }], styles)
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

function blendingControls(main: Page) {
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
        handle: (edge: "Start" | "End") => main.getByRole("slider", { name: `${edge} of the seam` })
    }
}

/** from now on, every value that the field shows in a display frame */
async function watchValues(input: Locator): Promise<() => Promise<string[]>> {
    await input.evaluate((element: any) => {
        element.seen = [element.value]
        const note = () => {
            if (element.value !== element.seen[element.seen.length - 1]) element.seen.push(element.value)
            requestAnimationFrame(note)
        }
        note()
    })
    return () => input.evaluate((element: any) => element.seen)
}

/** what projector `index` makes of a color at `at` of its own picture: a pixel column, or a row when one is above the other */
function blended(projection: ProjectionConfig, index: number, at: number, color: Rgb): Rgb {
    const { region, output } = projection.projectors[index]
    const isRow = projection.arrangement === "row"
    const position = isRow ? region.x + ((at + 0.5) / output.width) * region.width : region.y + ((at + 0.5) / output.height) * region.height
    const signal = projectorWeight(projection, index, position) ** (1 / projection.gamma)
    return color.map((value) => outputLevel((value / 255) * signal, projectorBlack(projection, index, position)) * 255)
}

/** runs code in the page of the projector on the left */
function inFirstProjector(code: string): Promise<any> {
    return app!.app.evaluate(({ BrowserWindow }, code) => {
        const windows = BrowserWindow.getAllWindows().filter((window) => window.isVisible() && window.isAlwaysOnTop() && window.getTitle() !== "Primary")
        windows.sort((a, b) => a.getBounds().x - b.getBounds().x)
        return windows[0].webContents.executeJavaScript(code)
    }, code)
}

/** id of the window that renders the whole canvas */
function offscreenWindow(): Promise<number | undefined> {
    return app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.isOffscreen())?.id)
}

/** all windows, also a hidden one that was left behind */
function windowCount(): Promise<number> {
    return app!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
}

/** whether the ordinary output is on; null: no window yet */
function primaryState(): Promise<boolean | null> {
    return app!.app.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find((window) => window.getTitle() === "Primary")
        return window ? window.isVisible() && !window.isMinimized() : null
    })
}

/** size of the page that renders the output, then of the next frame that each projector page receives */
function pictureSizes(): Promise<string[]> {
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
function readProjectors(points: [number, number][]): Promise<Rgb[][]> {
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

function projectorsShow(...expected: [[number, number], Rgb][][]): Promise<boolean> {
    return projectorsMatch(40, expected)
}

async function projectorsMatch(tolerance: number, expected: [[number, number], Rgb][][]): Promise<boolean> {
    const near = (a: Rgb, b: Rgb) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance)
    const read = await readProjectors(expected.flat().map(([point]) => point))
    if (read.length !== expected.length) return false

    let index = 0
    return expected.every((points, projector) => points.every(([, color]) => near(read[projector][index++], color)))
}
