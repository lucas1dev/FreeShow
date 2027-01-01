// A projector whose display is disconnected while the others are on.
// The displays are made up: Electron is told that two parts of the real one are displays of their own, and that one of them goes away.
// What macOS does with the windows when a cable is pulled is only seen with a real projector.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import { createProjection, setScreen, type ProjectionConfig } from "../../../src/types/Projection"
import { waitFor } from "./app"
import { blended, closeApp, connectDisplays, gray, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, settingsControls, styles, windowCount } from "./projectionApp"

test.afterEach(closeApp)

// as saved on another day: the system gives other ids now, and the places are not known
function savedElsewhere(): ProjectionConfig {
    const display = (id: number) => ({ id: String(id), label: "ZH521", bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, frequency: 60 })
    const projection = setScreen(setScreen(createProjection(), "p1", display(11)), "p2", display(12))
    projection.projectors.forEach(({ screen }) => {
        delete screen!.x
        delete screen!.y
    })
    return projection
}

const seed = (projection: ProjectionConfig) => ({ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } })

const showAt = (what: string, expected: Parameters<typeof projectorsMatch>[1]) =>
    waitFor(
        what,
        10_000,
        () => projectorsMatch(4, expected),
        async () => ({ expected, read: await readProjectors(expected.flat().map(([point]) => point)).catch(String) })
    )

/** the light in the middle of the seam says which settings, and which part, each projector that is on has. From left to right */
const show = (what: string, config: ProjectionConfig, projectors: number[], x = 1776) =>
    showAt(
        what,
        projectors.map((index) => {
            const at = x - config.projectors[index].region.x
            return [[[at, 540], blended(config, index, at, gray(255))]]
        })
    )

test("identical projectors turned on one after the other, when the system exchanged their ids since the last time", async () => {
    test.setTimeout(120_000)
    const projection = savedElsewhere()
    const app = await launch([seed(projection)], styles)
    let main = await mainPage()
    const goToOutputs = async () => {
        await main.locator('button[data-title^="Settings"]').click()
        await settingsControls(main).button("Outputs").first().click()
    }

    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await goToOutputs()
    await connectDisplays(app, { left: 21, right: 22 })
    await expect(settingsControls(main).button("Turn on projectors")).toBeEnabled()
    await main.waitForTimeout(1_500) // a new display is only looked at after a second
    await main.keyboard.press("ControlOrMeta+s")
    const savedIds = () => app.settings().outputs.pano.projection.projectors.map((a: any) => a.screen.id)
    await expect.poll(savedIds).toEqual(["21", "22"])

    await app.reopen("close button")
    main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await goToOutputs()
    await connectDisplays(app, { left: 22 })
    await settingsControls(main).button("Turn on projectors").click()
    await main.locator(".popup").getByText("Keep").click({ timeout: 20_000 })
    await show("the left half on the left one", projection, [0], 1700)

    await test.step("with one on, only the operator can tell which one it is: saying so changes the wall", async () => {
        const { button } = settingsControls(main)
        for (const index of [1, 0]) {
            const projector = ["P1 · Left", "P2 · Right"][index]
            await main.locator(".textfield").filter({ hasText: projector }).first().click()
            await main.getByRole("option", { name: /Screen \d+ · ZH521/ }).click()
            await main.locator(".popup").getByText("Keep").click({ timeout: 20_000 })
            await show(`the part of ${projector}`, projection, [index], 1700)
            await expect(main.locator(".unapplied")).toHaveCount(0)
            await expect(button("Turn off projectors")).toBeVisible()
        }
    })

    await connectDisplays(app, { left: 22, right: 21 })
    await show("each half on its own", projection, [0, 1], 1700)
    await expect(main.locator(".popup")).toHaveCount(0)
})

test("a projector that loses its display does not hold back the other one, and is on again when it is back", async () => {
    test.setTimeout(170_000)
    const projection = savedElsewhere()
    const app = await launch([seed(projection)], styles)
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    const { button, step, input, type, typeByHand } = settingsControls(main)
    const popup = main.locator(".popup")
    const unapplied = main.locator(".unapplied")
    const banner = main.getByRole("alert")
    const toast = main.locator(".toast")
    const slider = (name: string) => main.getByRole("slider", { name })

    const withGamma = (gamma: number): ProjectionConfig => ({ ...projection, gamma })
    const rightHalf = "P2 disconnected The right half has no picture."

    await connectDisplays(app, { left: 21, right: 22 })
    await main.locator('button[data-title^="Settings"]').click()
    await button("Outputs").first().click()
    await main.waitForTimeout(1_500) // a new display is only looked at after a second
    await button("Turn on projectors").click()
    await waitFor("both projectors", 20_000, async () => (await readProjectors([]).catch(() => [])).length === 2)
    await popup.getByText("Keep").click()
    await show("the picture on both, found with other ids", projection, [0, 1])
    await expect(banner).toHaveCount(0)
    await expect(unapplied).toHaveCount(0)
    const windowsWhenOn = await windowCount()

    await test.step("its display goes away: every step and the panel say so, and the preview shows what is dark", async () => {
        await connectDisplays(app, { left: 21 })
        await expect(toast).toContainText("P2 disconnected. The right half has no picture.")
        for (const name of ["Geometry", "Blending", "Verification", "Screens"]) {
            await step(name).click()
            await expect(banner).toHaveText([`${rightHalf} Check the cable and the USB-C adapter. The calibration is saved.`, rightHalf], { useInnerText: false })
            await expect(unapplied).toHaveCount(0)
        }
        await expect(main.locator(".view .dark")).toHaveCount(1)
        expect(await windowCount()).toBe(windowsWhenOn - 1)

        await button("Try again").click()
        await expect(toast).toContainText("P2 disconnected. Check the cable and the USB-C adapter. The calibration is saved.")
        await expect(popup).toHaveCount(0)
    })

    await test.step("the other one follows every change: a field, a drag, and one of the first step", async () => {
        await step("Blending").click()
        await type("Gamma", 1.6)
        await show("the new gamma on P1", withGamma(1.6), [0])

        const knob = (await slider("End of the seam").boundingBox())!
        await main.mouse.move(knob.x + knob.width / 2, knob.y + 20)
        await main.mouse.down()
        await main.mouse.move(knob.x + knob.width / 2 - 40, knob.y + 20, { steps: 10 })
        await main.mouse.up()
        await main.waitForTimeout(200)
        const end = Number(await slider("End of the seam").getAttribute("aria-valuenow"))
        expect(end).toBeLessThan(1900)
        await show("the new seam on P1", { ...withGamma(1.6), seams: [{ start: 1632, end }] }, [0])

        await step("Screens").click()
        await typeByHand("Overlap", 400)
        await popup.getByText("The blending cuts that you adjusted will be lost.").waitFor()
        await popup.getByText("No", { exact: true }).click()
        await expect(input("Overlap")).toHaveValue(/^288/)
        await expect(popup).toHaveCount(0)
        await typeByHand("Overlap", 400)
        await popup.getByText("Yes").click()
        await expect(main.getByText("Virtual screen: 3440 × 1080 px")).toBeVisible()
        await expect(popup).toHaveCount(0)
        await type("Overlap", 288)
        await expect(main.getByText("Virtual screen: 3552 × 1080 px")).toBeVisible()
        await show("the whole seam again on P1", withGamma(1.6), [0])
        await expect(unapplied).toHaveCount(0)
        expect(await windowCount()).toBe(windowsWhenOn - 1)
    })

    await test.step("the whole picture on the one that is left, and each one with its part again when the display is back with another id", async () => {
        await main.locator(".dropdown, .textfield").filter({ hasText: "If a projector disconnects" }).first().click()
        await main.getByText("Show the whole picture on the other one").click()
        await expect(banner.first()).toContainText("P1 is showing the whole picture.")
        await expect(main.locator(".view .dark")).toHaveCount(0)
        // 3552 x 1080 in 1920 x 1080: black above and below, and no seam
        await showAt("the whole canvas on P1", [
            [
                [[960, 540], gray(255)],
                [[1900, 540], gray(255)],
                [[960, 200], gray(0)],
                [[960, 880], gray(0)]
            ]
        ])

        await connectDisplays(app, { left: 21, right: 23 })
        await show("the picture on both again, with the settings from the meantime", withGamma(1.6), [0, 1])
        await expect(toast).toContainText("P2 is on again.")
        await expect(banner).toHaveCount(0)
        await expect(popup).toHaveCount(0)
        await expect(unapplied).toHaveCount(0)
        expect(await windowCount()).toBe(windowsWhenOn)
    })

    await test.step("both go away: it stays on, and waits", async () => {
        await connectDisplays(app, {})
        await expect(banner.first()).toContainText("No projector connected They turn on by themselves when they are back.")
        await expect(button("Turn off projectors")).toBeVisible()
        expect(await windowCount()).toBe(windowsWhenOn - 2)
        await connectDisplays(app, { left: 21, right: 23 })
        await show("the picture on both", withGamma(1.6), [0, 1])
        await expect(popup).toHaveCount(0)
    })

    await test.step("without reconnecting by itself: Try again asks, and without an answer it is off again", async () => {
        await main.getByRole("switch", { name: "Reconnect by itself" }).click()
        await connectDisplays(app, { left: 21 })
        await expect(banner.first()).toContainText("P2 disconnected")
        await connectDisplays(app, { left: 21, right: 23 })
        await expect(banner.first()).toContainText("P2 has no picture Its screen is connected. Click Try again in the Screens step.")
        expect(await windowCount()).toBe(windowsWhenOn - 1)

        await button("Try again").click()
        await expect(popup).toContainText("Did the image appear?")
        await show("the picture on both", withGamma(1.6), [0, 1])
        await expect(popup).toHaveCount(0, { timeout: 20_000 })
        await waitFor("P2 off again", 5_000, async () => (await windowCount()) === windowsWhenOn - 1)
        await expect(banner.first()).toContainText("P2 has no picture")

        await button("Try again").click()
        await popup.getByText("Keep").click()
        await expect(banner).toHaveCount(0)
        await step("Blending").click()
        await expect(input("Gamma")).toHaveValue("1.6")
    })

    await test.step("turned off while it waits, it does not come back", async () => {
        await step("Screens").click()
        await main.getByRole("switch", { name: "Reconnect by itself" }).click()
        await connectDisplays(app, {})
        await expect(banner.first()).toContainText("No projector connected")
        await button("Turn off projectors").click()
        await expect(banner).toHaveCount(0)
        await expect(button("Turn on projectors")).toBeDisabled()
        await connectDisplays(app, { left: 21, right: 23 })
        await main.waitForTimeout(2_000)
        expect(await windowCount()).toBe(windowsWhenOn - 2)
        await expect(button("Turn on projectors")).toBeEnabled()
    })
})
