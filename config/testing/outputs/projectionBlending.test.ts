// The seams between projectors: the light of each one, and the step of the settings that adjusts it.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import type { Locator, Page } from "playwright"
import { applyLayout, createProjection, setRegion, setSeam } from "../../../src/types/Projection"
import { waitFor } from "./app"
import { BLACK, blended, closeApp, gray, inFirstProjector, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, repaint, sendProjection, settingsControls, styles, type Rgb } from "./projectionApp"

test.afterEach(closeApp)

test("the seam is blended, and a projector that loses WebGL gets it back", async () => {
    test.setTimeout(120_000)
    const projection = createProjection()
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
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
        await app.rest("change_output_style", { outputId: "pano", styleId: "black" })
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
        await app.rest("change_output_style", { outputId: "pano", styleId: "white" })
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

    await test.step("a frame that cannot be drawn gives its buffer back, so the next ones still come", async () => {
        await inFirstProjector(`{
            const { texImage2D, texSubImage2D } = WebGLRenderingContext.prototype
            window.failures = 0
            window.realUploads = { texImage2D, texSubImage2D }
            const fail = () => {
                window.failures++
                throw new Error("failure of the test")
            }
            Object.assign(WebGLRenderingContext.prototype, { texImage2D: fail, texSubImage2D: fail })
            null
        }`)
        // the sender has 3 buffers, and only takes one back by itself after some seconds
        await waitFor("more frames than buffers", 2_000, async () => {
            await repaint()
            return (await inFirstProjector("window.failures")) > 6
        })
        await inFirstProjector("void Object.assign(WebGLRenderingContext.prototype, window.realUploads)")
        await repaint()
        await showsWhite("white again", 1_000)
    })
})

test("the seam is adjusted in the settings while the projectors show it", async () => {
    test.setTimeout(120_000)
    const projection = createProjection()
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    const { button, step, field, input, type, handle } = blendingControls(main)
    const openOutputs = async () => {
        await main.locator('button[data-title^="Settings"]').click()
        await button("Outputs").first().click()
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
    const sentValues = () => app.app.evaluate((): any[] => (globalThis as any).sentValues)
    const sentLists = () => app.app.evaluate((): number => (globalThis as any).sentLists)
    await main.evaluate((notice) => {
        ;(window as any).notices = 0
        new MutationObserver((changes) => {
            if (changes.some((change) => [...change.addedNodes].some((node) => node.textContent?.includes(notice)))) (window as any).notices++
        }).observe(document.body, { childList: true, subtree: true })
    }, "These changes are not on the projectors yet.")
    const windowIds = () => app.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.id))

    await openOutputs()
    await expect(main.getByText("Virtual screen: 3552 × 1080 px")).toBeVisible() // starts at the first step
    await expect(step("Verification")).toBeEnabled()
    await step("Blending").click()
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
        await openOutputs()
        await expect(step("Blending")).toHaveClass(/isActive/) // where it was left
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
        for (const name of ["Reset", "View without blending"]) await expect(button(name)).toHaveCount(0)
        await button("Next: Verification").click()
        await expect(step("Verification")).toHaveClass(/isActive/)
        await step("Blending").click()
        await button("Go to Screens").click()
        await expect(main.getByText("It does not overlap the previous projector.")).toBeVisible()
    })
})

test("the second seam of a column is adjusted up and down, on its two projectors", async () => {
    test.setTimeout(120_000)
    const projection = applyLayout(createProjection(), { count: 3, arrangement: "column" })
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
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
        await app.app.evaluate(({ BrowserWindow }) => {
            const { webContents } = BrowserWindow.getAllWindows().find((window) => window.isVisible() && !window.isAlwaysOnTop())!
            webContents.reload = () => {} // what a new page does is not the point
            webContents.forcefullyCrashRenderer()
        })
        await waitFor("blending again", 3_000, () => cutShows(0))
    })
})

function blendingControls(main: Page) {
    return { ...settingsControls(main), handle: (edge: "Start" | "End") => main.getByRole("slider", { name: `${edge} of the seam` }) }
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
