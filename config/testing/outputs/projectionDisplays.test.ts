// A projector whose display is disconnected while the others are on.
// The displays are made up: Electron is told that two parts of the real one are displays of their own, and that one of them goes away.
// What macOS does with the windows when a cable is pulled is only seen with a real projector.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import { createProjection, setScreen, type ProjectionConfig } from "../../../src/types/Projection"
import { waitFor, type App } from "./app"
import { blended, closeApp, gray, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, settingsControls, styles, windowCount } from "./projectionApp"

test.afterEach(closeApp)

const LEFT = "9001"
const RIGHT = "9002"

/** from now on Electron has these displays, besides the real ones */
function connect(app: App, ...ids: string[]) {
    return app.app.evaluate(
        ({ screen }, { ids, all }) => {
            const known = globalThis as any
            known.realDisplays ||= screen.getAllDisplays()
            const primary = screen.getPrimaryDisplay()
            const { workArea, scaleFactor } = primary
            const [width, height] = [Math.round(1920 / scaleFactor), Math.round(1080 / scaleFactor)]
            const made = ids.map((id) => {
                const bounds = { x: id === all[0] ? workArea.x : workArea.x + workArea.width - width, y: workArea.y + workArea.height - height, width, height }
                return { ...primary, id: Number(id), label: `Projector ${id}`, internal: false, bounds, workArea: bounds }
            })
            const before = screen.getAllDisplays().length
            screen.getAllDisplays = () => [...known.realDisplays, ...made]
            screen.emit(made.length + known.realDisplays.length < before ? "display-removed" : "display-added")
        },
        { ids, all: [LEFT, RIGHT] }
    )
}

test("a projector without its display does not hold back the other one, and nothing is lost when it returns", async () => {
    test.setTimeout(150_000)
    const display = (id: string) => ({ id, label: `Projector ${id}`, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, frequency: 60 })
    const projection = setScreen(setScreen(createProjection(), "p1", display(LEFT)), "p2", display(RIGHT))
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "white", fields: { omt: false, projection } }], styles)
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    const { button, step, input, type } = settingsControls(main)
    const popup = main.locator(".popup")
    const notice = main.locator(".unapplied")
    const slider = (name: string) => main.getByRole("slider", { name })

    /** the light in the middle of the seam says which settings each projector that is on has */
    const show = (what: string, config: ProjectionConfig, projectors: number[], x = 1776) => {
        const expected = projectors.map((index): [[number, number], number[]][] => {
            const at = x - config.projectors[index].region.x
            return [[[at, 540], blended(config, index, at, gray(255))]]
        })
        return waitFor(
            what,
            10_000,
            () => projectorsMatch(4, expected),
            async () => ({ expected, read: await readProjectors(expected.flat().map(([point]) => point)) })
        )
    }
    const withGamma = (gamma: number): ProjectionConfig => ({ ...projection, gamma })

    await connect(app, LEFT, RIGHT)
    await main.locator('button[data-title^="Settings"]').click()
    await button("Outputs").first().click()
    await main.waitForTimeout(1_500) // a new display is only looked at after a second
    await button("Turn on projectors").click()
    await waitFor("both projectors", 20_000, async () => (await readProjectors([]).catch(() => [])).length === 2)
    await popup.getByText("Keep").click()
    await step("Blending").click()
    await show("the picture on both", projection, [0, 1])
    await expect(notice).toHaveCount(0)
    const windowsWhenOn = await windowCount()

    await test.step("its display goes away: the notice says why, and has no button that cannot work", async () => {
        await connect(app, LEFT)
        for (const name of ["Screens", "Geometry", "Blending", "Verification"]) {
            await step(name).click()
            await expect(notice).toHaveText("P2 has no picture: its screen is not connected.")
            await expect(notice.getByRole("button")).toHaveCount(0)
        }
        expect(await windowCount()).toBe(windowsWhenOn - 1)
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
        const seams = [{ start: 1632, end }]
        await show("the new seam on P1", { ...withGamma(1.6), seams }, [0])
        await expect(notice).toHaveText("P2 has no picture: its screen is not connected.")

        await step("Screens").click()
        await type("Overlap", 400)
        await expect(main.getByText("Virtual screen: 3440 × 1080 px")).toBeVisible()
        await expect(popup).toHaveCount(0)
        await expect(notice).toHaveText("P2 has no picture: its screen is not connected.")
        await type("Overlap", 288)
        await expect(main.getByText("Virtual screen: 3552 × 1080 px")).toBeVisible()
        await show("the whole seam again on P1", withGamma(1.6), [0])
        expect(await windowCount()).toBe(windowsWhenOn - 1)
    })

    await test.step("its display is back: it waits for Apply, and the other one still follows", async () => {
        await connect(app, LEFT, RIGHT)
        await expect(notice).toContainText("P2 has no picture. Click Apply to turn it on again.")
        await expect(notice.getByRole("button", { name: "Apply" })).toBeEnabled()
        await step("Blending").click()
        await type("Gamma", 1.9)
        await show("the next gamma on P1", withGamma(1.9), [0])
        await expect(popup).toHaveCount(0)
        expect(await windowCount()).toBe(windowsWhenOn - 1)
    })

    await test.step("Apply asks, and without an answer nothing that was adjusted is lost", async () => {
        await notice.getByRole("button", { name: "Apply" }).click()
        await expect(popup).toContainText("Did the image appear?")
        await show("the picture on both again", withGamma(1.9), [0, 1])
        await expect(popup).toHaveCount(0, { timeout: 20_000 })
        await expect(input("Gamma")).toHaveValue("1.9")
        await main.waitForTimeout(500)
        await show("the same gamma on P1", withGamma(1.9), [0, 1])
        await expect(notice).toHaveCount(0)
    })
})
