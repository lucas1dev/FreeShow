// What is adjusted on the wall is still there after the app was closed.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import { createProjection, type ProjectionConfig } from "../../../src/types/Projection"
import { moveCorner } from "../../../src/types/projectionGeometry"
import { waitFor } from "./app"
import { BLACK, blended, closeApp, gray, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, settingsControls, styles } from "./projectionApp"

test.afterEach(closeApp)

test("a corner and the gamma are there again after closing the app, whichever way and moment", async () => {
    test.setTimeout(180_000)
    const projection = createProjection()
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles, { FS_PROJECTION_WINDOWED: "1" })
    let main = await mainPage()
    const controls = () => settingsControls(main)
    const corner = () => main.getByRole("slider", { name: "Top left" })
    const unsavedMark = () => main.locator(".top .unsaved")

    const openStep = async (name: string) => {
        const { button, step } = controls()
        if (!(await step(name).count())) {
            await main.locator('button[data-title^="Settings"]').click()
            await button("Outputs").first().click()
        }
        await step(name).click()
    }
    const setGamma = async (gamma: number) => {
        await openStep("Blending")
        await controls().type("Gamma", gamma)
        await expect(controls().input("Gamma")).toHaveValue(String(gamma))
    }
    /** drags the top left corner of P1, and returns where it is now, in px of the projector */
    const dragCorner = async (dx: number, dy: number) => {
        await openStep("Geometry")
        const { x, y, width, height } = (await corner().boundingBox())!
        await main.mouse.move(x + width / 2, y + height / 2)
        await main.mouse.down()
        await main.mouse.move(x + width / 2 + dx, y + height / 2 + dy, { steps: 10 })
        await main.mouse.up()
        await main.waitForTimeout(200) // the last change comes in the next frames
        const [left, top] = (await corner().getAttribute("aria-valuetext"))!.match(/\d+/g)!.map(Number)
        expect(Math.min(left, top)).toBeGreaterThan(40)
        return { x: left, y: top }
    }

    /** in the settings, then on both projectors */
    const isAll = async (at: { x: number; y: number }, gamma: number) => {
        await openStep("Geometry")
        await expect(corner()).toHaveAttribute("aria-valuetext", `X ${at.x} px, Y ${at.y} px`)
        await openStep("Blending")
        await expect(controls().input("Gamma")).toHaveValue(String(gamma))

        await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
        await main.locator("#output_window_button").click()
        const [p1, p2] = projection.projectors
        const config: ProjectionConfig = { ...projection, gamma, projectors: [moveCorner(p1, 0, at), p2] }
        const points: Parameters<typeof projectorsMatch>[1] = [
            [
                [[at.x - 30, at.y - 30], BLACK],
                [[at.x + 30, at.y + 30], gray(255)]
            ],
            [[[144, 1000], blended(config, 1, 144, gray(255))]]
        ]
        await waitFor(
            "the adjusted picture on both projectors",
            20_000,
            () => projectorsMatch(4, points),
            () => readProjectors(points.flat().map(([point]) => point))
        )
    }

    let at = { x: 0, y: 0 }
    await test.step("adjusted as soon as the app opens, and closed with the button of the window", async () => {
        await expect(unsavedMark()).toHaveCount(0)
        at = await dragCorner(40, 30)
        await setGamma(1.8)
        await expect(unsavedMark()).toHaveCount(1)
        await app.reopen("close button")
        main = await mainPage()
        await isAll(at, 1.8)
    })

    await test.step("adjusted while the app is saving something older, then closed with Cmd+Q", async () => {
        await main.waitForTimeout(6_000) // the app starts with a backup, which also saves
        await setGamma(2)
        await expect(unsavedMark()).toHaveCount(1)
        await main.keyboard.press("ControlOrMeta+s")
        await expect(unsavedMark()).toHaveCount(0)

        // the answer takes longer, as with many shows
        await app.app.evaluate(({ webContents }) => {
            for (const contents of webContents.getAllWebContents()) {
                const send = contents.send.bind(contents)
                contents.send = (id: string, message: any) => void setTimeout(() => send(id, message), message?.channel === "SAVE2" ? 1_500 : 0)
            }
        })
        await setGamma(2.1)
        await main.keyboard.press("ControlOrMeta+s")
        await main.waitForTimeout(200)
        await setGamma(1.6)
        await main.waitForTimeout(2_500)
        await expect(unsavedMark()).toHaveCount(1)
        await app.reopen("quit")
        main = await mainPage()
        await isAll(at, 1.6)
    })
})
