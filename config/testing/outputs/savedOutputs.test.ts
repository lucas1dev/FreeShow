// The setup of an output is kept when it is closed, and a panoramic one follows the place the computer is in.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import type { Page } from "playwright"
import { createProjection, setScreen, type ProjectionConfig } from "../../../src/types/Projection"
import { setupOf, type SavedOutput } from "../../../src/types/savedOutputs"
import { waitFor, type App } from "./app"
import { blended, closeApp, connectDisplays, gray, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, settingsControls, styles } from "./projectionApp"

test.afterEach(closeApp)

function savedControls(main: Page) {
    const { button } = settingsControls(main)
    const popup = main.locator(".popup")
    return {
        popup,
        tabs: main.locator(".tabs .tab"),
        /** in the title of the settings */
        open: () => main.locator(".title button", { hasText: /Saved outputs|Saved:|Venue:/ }).click(),
        label: main.locator(".title button", { hasText: /Saved outputs|Saved:|Venue:/ }),
        entry: (name: string) => popup.locator(".entry").filter({ has: main.locator("p", { hasText: new RegExp(`^${name}$`) }) }),
        close: () => popup.locator(".popup-close").click(),
        goToOutputs: async () => {
            await main.locator('button[data-title^="Settings"]').click()
            await button("Outputs").first().click()
        }
    }
}

/** the outputs that are open, as the app will find them the next time */
function outputsAre(app: App, expected: { [id: string]: string }) {
    const names = () => Object.fromEntries(Object.entries<any>(app.settings().outputs).map(([id, { name }]) => [id, name]))
    return expect.poll(names, { timeout: 5_000 }).toEqual(expected)
}

test("an output is saved, closed, opened again as it was, and deleted", async () => {
    test.setTimeout(120_000)
    const app = await launch([{ id: "hall", name: "Hall", width: 1280, height: 720, fps: 30, style: "white" }], styles)
    let main = await mainPage()
    let { popup, tabs, open, label, entry, close, goToOutputs } = savedControls(main)

    await test.step("closed: the setup stays, and another output takes its place", async () => {
        await goToOutputs()
        await expect(label).toHaveText("Saved outputs")
        await open()
        await expect(popup).toContainText("Nothing saved yet")
        await popup.getByRole("button", { name: "Save and close" }).click()
        await expect(popup).toHaveCount(0)
        await outputsAre(app, { default: "Primary" })
    })

    await test.step("still there after closing the app", async () => {
        await app.reopen("close button")
        main = await mainPage()
        ;({ popup, tabs, open, label, entry, close, goToOutputs } = savedControls(main))
        await goToOutputs()
        await open()
        await expect(entry("Hall")).toContainText("OMT · 1280 × 720")
    })

    await test.step("opened again: the same output, also for what is bound to it, and the other one is not needed anymore", async () => {
        await entry("Hall").locator("button").first().click()
        await expect(popup).toHaveCount(0)
        await expect(label).toHaveText("Saved: Hall")
        await main.keyboard.press("ControlOrMeta+s")
        await outputsAre(app, { hall: "Hall" })
        await waitFor("its picture", 20_000, async () => !!(await offscreenWindow()))
    })

    await test.step("another one from it: each one with its own name and settings", async () => {
        await open()
        await expect(popup.getByRole("button", { name: "Save Hall" })).toBeDisabled()
        await popup.getByRole("button", { name: "Save as new" }).click()
        await main.locator(".popup input").fill("Chapel")
        await popup.getByRole("button", { name: "Submit" }).click()
        await expect(entry("Chapel")).toContainText("Open now")
        await expect(entry("Hall")).not.toContainText("Open now")
        await close()
        await expect(label).toHaveText("Saved: Chapel")
        await outputsAre(app, { hall: "Chapel" })

        await main
            .getByRole("switch", { name: /Transparent/ })
            .first()
            .click()
        await expect(label).toHaveText("Saved: Chapel (changed)")
        await open()
        await popup.getByRole("button", { name: "Save Chapel" }).click()
        await close()
        await expect(label).toHaveText("Saved: Chapel")
    })

    await test.step("both at the same time, and going to one that is open", async () => {
        await open()
        await entry("Hall").locator("button").first().click()
        await expect(tabs).toHaveCount(2)
        await expect(label).toHaveText("Saved: Hall")
        await open()
        await entry("Chapel").locator("button").first().click()
        await expect(tabs).toHaveCount(2)
        await expect(label).toHaveText("Saved: Chapel")
    })

    await test.step("deleted only after the answer, and the open output stays", async () => {
        await open()
        await entry("Chapel").locator("button").last().click()
        await expect(popup.getByText("The output that is open stays open.")).toBeVisible()
        await popup.getByRole("button", { name: "No", exact: true }).click()
        await expect(entry("Chapel")).toHaveCount(1)
        await entry("Chapel").locator("button").last().click()
        await popup.getByRole("button", { name: "Yes" }).click()
        await expect(popup.locator(".entry")).toHaveCount(1)
        await close()
        await expect(tabs).toHaveCount(2)
        await expect(label).toHaveText("Saved outputs")
    })
})

test("a panoramic output opens what was saved for the displays that are connected", async () => {
    test.setTimeout(150_000)
    const display = (id: number, label: string) => ({ id: String(id), label, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1, frequency: 60 })
    const on = (label: string, gamma: number): ProjectionConfig => ({ ...setScreen(setScreen(createProjection(), "p1", display(1, label)), "p2", display(2, label)), gamma })
    const venues = { Temple: on("ZH521", 2.2), Chapel: on("EB-L200", 1.6) }
    const seed = { id: "pano", name: "Temple", ...venues.Temple.canvas, fps: 60, style: "white" }
    const output = { enabled: true, active: true, color: "#F0008C", bounds: { x: 0, y: 0, ...venues.Temple.canvas }, forcedResolution: venues.Temple.canvas, screen: null, invisible: true, omt: false, style: "white", show: {} }
    const savedOutputs: SavedOutput[] = Object.entries(venues).map(([name, projection]) => ({ id: name, updatedAt: 0, setup: setupOf({ ...output, name, projection }) }))
    const app = await launch([{ ...seed, fields: { ...output, name: "Temple", projection: venues.Temple, omtData: undefined, savedId: "Temple" } }], styles, {}, { savedOutputs })
    const main = await mainPage()
    const { button, step, type } = settingsControls(main)
    const { popup, label, open, entry, close, goToOutputs } = savedControls(main)
    /** one comes after the other */
    const toastSays = (text: string) => expect(main.locator(".toast")).toContainText(text, { timeout: 20_000 })

    /** the light in the middle of the seam says which settings the projectors have */
    const show = (config: ProjectionConfig) => {
        const at = (index: number) => 1776 - config.projectors[index].region.x
        const expected: Parameters<typeof projectorsMatch>[1] = [0, 1].map((index) => [[[at(index), 540], blended(config, index, at(index), gray(255))]])
        return waitFor(
            `the picture with gamma ${config.gamma}`,
            10_000,
            () => projectorsMatch(4, expected),
            () => readProjectors([[at(0), 540]]).catch(String)
        )
    }
    const turnOn = async () => {
        await button("Turn on projectors").click()
        await popup.getByText("Keep").click({ timeout: 20_000 })
    }

    await test.step("in the other place: its settings are there, and they are what the projectors get", async () => {
        await goToOutputs()
        await expect(label).toHaveText("Venue: Temple")
        await connectDisplays(app, { left: 31, right: 32 }, "EB-L200")
        await toastSays("Venue recognized by the screens: Chapel.")
        await expect(label).toHaveText("Venue: Chapel")
        await turnOn()
        await show(venues.Chapel)
    })

    await test.step("on, and then the displays are the ones of the other place: it opens, and is on there", async () => {
        await connectDisplays(app, { left: 41, right: 42 })
        await toastSays("Venue recognized by the screens: Temple.")
        await expect(label).toHaveText("Venue: Temple")
        await show(venues.Temple)
        await expect(popup).toHaveCount(0)
        await expect(button("Turn off projectors")).toBeVisible()
    })

    await test.step("changing one that is on asks first, and the other one does not turn on by itself", async () => {
        await open()
        await expect(entry("Chapel")).toContainText("2 projectors · 3552 × 1080 · 4 corners")
        await entry("Chapel").locator("button").first().click()
        await popup.getByText("Temple is on and will turn off.").waitFor()
        await popup.getByRole("button", { name: "No", exact: true }).click()
        await popup.getByRole("button", { name: "Save and close" }).click()
        await popup.getByText("Save and close Temple anyway?").waitFor()
        await popup.getByRole("button", { name: "No", exact: true }).click()
        await close()
        await show(venues.Temple)

        await button("Turn off projectors").click()
        await expect.poll(() => readProjectors([]).then((a) => a.length)).toBe(0)
    })

    await test.step("identical projectors that change places are a change to save", async () => {
        const screenOf = (projector: string) => main.locator(".dropdown, .textfield").filter({ hasText: projector }).first()
        const number = /Screen \d+ · ZH521/
        const other = (await screenOf("P2 · Right").innerText()).match(number)![0]
        await screenOf("P1 · Left").click()
        await main.getByRole("option", { name: other }).click()
        await expect(screenOf("P1 · Left")).toContainText(other)
        await expect(label).toHaveText("Venue: Temple (changed)")
        await open()
        await popup.getByRole("button", { name: "Save Temple" }).click()
        await close()
        await expect(label).toHaveText("Venue: Temple")
    })

    await test.step("changes that were not saved are not taken away", async () => {
        await step("Blending").click()
        await type("Gamma", 1.9)
        await expect(label).toHaveText("Venue: Temple (changed)")
        await connectDisplays(app, { left: 51, right: 52 }, "EB-L200")
        await toastSays("Chapel was saved for the screens that are connected.")
        await expect(label).toHaveText("Venue: Temple (changed)")

        await open()
        await entry("Chapel").locator("button").first().click()
        await popup.getByText("The changes in Temple were not saved and will be lost.").waitFor()
        await popup.getByRole("button", { name: "No", exact: true }).click()
        await popup.getByRole("button", { name: "Save Temple" }).click()
        await close()
        await expect(label).toHaveText("Venue: Temple")
    })

    await test.step("not when it is turned off", async () => {
        await open()
        await main.getByRole("switch", { name: "Recognize the venue by the screens" }).click()
        await close()
        await connectDisplays(app, {})
        await connectDisplays(app, { left: 61, right: 62 }, "EB-L200")
        await main.waitForTimeout(3_000)
        await expect(label).toHaveText("Venue: Temple")
    })
})
