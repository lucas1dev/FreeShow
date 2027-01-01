// The step of the settings that fits the picture of each projector to the wall: corners and mesh.
// Run manually with the output tests: npm run build && npm run test:outputs

import { expect, test } from "@playwright/test"
import { createProjection, type Point, type ProjectionConfig, type ProjectorConfig } from "../../../src/types/Projection"
import { OUTSIDE, meshPoints, moveCorner, moveMeshPoint, resetCorners, resetMesh, resizeMesh, setSmooth, solveHomography, toPixels, warp } from "../../../src/types/projectionGeometry"
import { outputLevel, projectorBlack, projectorWeight } from "../../../src/types/projectionMath"
import { waitFor } from "./app"
import { closeApp, launch, mainPage, offscreenWindow, projectorsMatch, readProjectors, settingsControls, type Rgb } from "./projectionApp"

test.afterEach(closeApp)

// every place of this picture has its own color: red goes up and down along the width, and green along the height, 2 levels a pixel
const WAVE = 128
const wave = (position: number) => 1 - Math.abs((position % (2 * WAVE)) / WAVE - 1)
const waves = {
    name: "Waves",
    background: `repeating-linear-gradient(180deg, rgb(0 255 0 / 0), rgb(0 255 0 / 0.5) ${WAVE}px, rgb(0 255 0 / 0) ${2 * WAVE}px), repeating-linear-gradient(90deg, #000000, #ff0000 ${WAVE}px, #000000 ${2 * WAVE}px)`,
    aspectRatio: { width: 16, height: 9, outputResolutionAsRatio: true }
}
const TOLERANCE = 10

type PicturePoint = [u: number, v: number]
// also in the seam, which goes from 0 to 0.15 in P2
const PICTURE: PicturePoint[] = [0.03, 0.11, 0.3, 0.48, 0.63, 0.77, 0.96].flatMap((u) => [0.04, 0.27, 0.49, 0.71, 0.95].map((v): PicturePoint => [u, v]))

/** where projector `index` shows these points of its picture, and in which color; not the ones that are outside it now */
function shownBy(config: ProjectionConfig, index: number, points = PICTURE): [[number, number], Rgb][] {
    const projector = config.projectors[index]
    const place = warp(projector)
    const isVisible = ([u, v]: PicturePoint) => Object.values(place(u, v)).every((a) => a > 0 && a < 1)
    return points.filter(isVisible).map(([u, v]) => {
        const { x, y } = place(u, v)
        const canvas = { x: projector.region.x + u * projector.region.width, y: projector.region.y + v * projector.region.height }
        const green = 0.5 * wave(canvas.y)
        const signal = projectorWeight(config, index, canvas.x) ** (1 / config.gamma)
        const color = [wave(canvas.x) * (1 - green), green, 0].map((a) => 255 * outputLevel(a * signal, projectorBlack(config, index, canvas.x)))
        return [[x * 1920, y * 1080], color]
    })
}

test("corners and mesh are adjusted in the settings while the projector shows it", async () => {
    test.setTimeout(180_000)
    const projection = { ...createProjection(), blackLevel: 0.05 }
    const app = await launch([{ id: "pano", name: "Panoramic", ...projection.canvas, fps: 60, style: "waves", fields: { omt: false, projection } }], { waves }, { FS_PROJECTION_WINDOWED: "1" })
    const main = await mainPage()
    await waitFor("the output", 20_000, async () => !!(await offscreenWindow()))
    await main.locator("#output_window_button").click()

    const { button, step, input, field, type } = settingsControls(main)
    const handle = (name: string) => main.getByRole("slider", { name, exact: true })
    const choose = async (label: string, option: string) => {
        await field(label).locator("[role=button]").first().click()
        await main.locator("li[role=option]", { hasText: option }).click()
    }

    await app.app.evaluate(({ ipcMain }) => {
        const values: any[] = ((globalThis as any).sentValues = [])
        ipcMain.on("OUTPUT", (_e, message) => message.channel === "SET_VALUE" && message.data.key === "projection" && values.push(message.data.value))
    })
    const sentValues = () => app.app.evaluate((): ProjectionConfig[] => (globalThis as any).sentValues)

    // what the settings should be by now; only P2 is adjusted
    let config: ProjectionConfig = projection
    const p2 = () => config.projectors[1]
    const change = (run: (projector: ProjectorConfig) => ProjectorConfig) => {
        const changed = run(p2())
        expect(changed).not.toEqual(p2()) // a test that changes nothing would always pass
        config = { ...config, projectors: [config.projectors[0], changed] }
    }

    /** on the wall, and in the fields and the handle of the chosen corner or point */
    const shows = async (what: string, name: string, { x, y }: Point) => {
        const expected = [shownBy(config, 0), shownBy(config, 1)]
        await waitFor(
            what,
            5_000,
            () => projectorsMatch(TOLERANCE, expected),
            async () => ({ expected, read: await readProjectors(expected.flat().map(([point]) => point)) })
        )
        await expect(handle(name)).toHaveAttribute("aria-valuetext", `X ${x} px, Y ${y} px`)
        await expect(handle(name)).toHaveClass(/chosen/)
        await expect(input("X (px)")).toHaveValue(String(x))
        await expect(input("Y (px)")).toHaveValue(String(y))
    }
    const showsCorner = (what: string, name: string, index: number) => shows(what, name, toPixels(p2().corners[index], p2()))
    const showsPoint = (what: string, name: string) => {
        const [col, row] = name.split(" ")[1].split("-").map(Number)
        return shows(what, name, toPixels(meshPoints(p2())[(row - 1) * (p2().mesh?.cols || 5) + col - 1], p2()))
    }

    /** px of the projector for each px of the editor */
    const editorScale = async () => (1920 * (1 + 2 * OUTSIDE)) / (await main.locator(".view").boundingBox())!.width
    const grab = async (name: string) => {
        const { x, y, width, height } = (await handle(name).boundingBox())!
        const start = { x: x + width / 2, y: y + height / 2 }
        await main.mouse.move(start.x, start.y)
        await main.mouse.down()
        return (dx: number, dy: number) => main.mouse.move(start.x + dx, start.y + dy, { steps: 10 })
    }

    const openGeometry = async () => {
        await main.locator('button[data-title^="Settings"]').click()
        await button("Outputs").first().click()
        await expect(step("Verification")).toBeEnabled()
        await step("Geometry").click()
        await expect(main.getByRole("slider")).toHaveCount(4) // the corners come first
        await main.locator(".columns").getByRole("button", { name: "P2" }).click()
    }
    await openGeometry()
    await showsCorner("the plain picture", "Top left", 0)

    await test.step("a corner, in the fields", async () => {
        await choose("Corner", "Top right")
        await type("X (px)", 1780)
        await type("Y (px)", 90)
        const plain = shownBy(config, 1)
        change((a) => moveCorner(a, 1, { x: 1780, y: 90 }))
        await showsCorner("the top right corner", "Top right", 1)
        expect(await projectorsMatch(TOLERANCE, [shownBy(projection, 0), plain])).toBe(false)
        expect(await isBlack([1850, 540], [1900, 20], [1000, 20])).toBe(true) // not even the black level
    })

    await test.step("with the arrow keys", async () => {
        await handle("Top left").focus()
        for (const key of ["ArrowRight", "Shift+ArrowRight", "Shift+ArrowDown", "Shift+ArrowDown", "ArrowUp"]) await main.keyboard.press(key)
        change((a) => moveCorner(a, 0, { x: 11, y: 19 }))
        await showsCorner("the top left corner", "Top left", 0)
    })

    await test.step("by dragging, live, and never crossed or mirrored", async () => {
        const scale = await editorScale()
        const moveTo = await grab("Top left")
        await moveTo(30, 20)
        change((a) => moveCorner(a, 0, { x: 11 + 30 * scale, y: 19 + 20 * scale }))
        await showsCorner("the dragged corner", "Top left", 0)

        // past the opposite corner: it waits where it still was convex, and follows again on the way back
        await moveTo(600, 330)
        await main.waitForTimeout(200)
        const { corners } = (await sentValues()).pop()!.projectors[1]
        const [x, y] = (await handle("Top left").getAttribute("aria-valuetext"))!.match(/\d+/g)!.map(Number)
        expect(toPixels(corners[0], p2())).toEqual({ x, y })
        expect(x).toBeGreaterThan(11 + 30 * scale)
        expect(x).toBeLessThan(1000)

        await moveTo(50, 10)
        change((a) => moveCorner(a, 0, { x: 11 + 50 * scale, y: 19 + 10 * scale }))
        await showsCorner("the corner that came back", "Top left", 0)
        await main.mouse.up()
        for (const { projectors } of await sentValues()) expect(solveHomography(projectors[1].corners)).not.toBeNull()
    })

    await test.step("a crossed corner is refused in the fields too, which show the last valid number", async () => {
        const before = (await sentValues()).length
        await choose("Corner", "Top right")
        await type("X (px)", 60)
        await showsCorner("nothing new", "Top right", 1)
        expect(await sentValues()).toHaveLength(before)
    })

    await test.step("up to 5% outside", async () => {
        const moveTo = await grab("Bottom right")
        await moveTo(200, 200)
        change((a) => moveCorner(a, 2, { x: 2016, y: 1134 }))
        await showsCorner("the limit", "Bottom right", 2)
        await main.mouse.up()
        change((a) => moveCorner(a, 2, { x: 1860, y: 1037 }))
        await type("X (px)", 1860)
        await type("Y (px)", 1037)
        await showsCorner("the bottom right corner", "Bottom right", 2)
    })

    await test.step("without Live, the wall changes when the pointer is released", async () => {
        await main.getByRole("switch").filter({ hasText: "Live" }).click()
        const before = (await sentValues()).length
        const wall = shownBy(config, 1)
        const scale = await editorScale()
        const moveTo = await grab("Bottom left")
        await moveTo(40, -30)
        change((a) => moveCorner(a, 3, { x: 40 * scale, y: 1080 - 30 * scale }))
        const { x, y } = toPixels(p2().corners[3], p2())
        await expect(handle("Bottom left")).toHaveAttribute("aria-valuetext", `X ${x} px, Y ${y} px`)
        await expect(input("X (px)")).toHaveValue(String(x))
        await main.waitForTimeout(300)
        expect(await sentValues()).toHaveLength(before)
        expect(await projectorsMatch(TOLERANCE, [shownBy(config, 0), wall])).toBe(true)

        await main.mouse.up()
        await showsCorner("the released corner", "Bottom left", 3)
        expect(await sentValues()).toHaveLength(before + 1)

        await main.keyboard.press("ArrowRight") // keys do not wait
        change((a) => moveCorner(a, 3, { x: x + 1 }))
        await showsCorner("the pressed key", "Bottom left", 3)
    })

    await test.step("a point of the mesh moves only what is near it, never the corners", async () => {
        const before = (await sentValues()).length
        await button("Mesh").click()
        await expect(main.getByRole("slider")).toHaveCount(25)
        await handle("Point 4-2").click()
        await showsPoint("the same picture", "Point 4-2")
        expect(await sentValues()).toHaveLength(before)

        const far = shownBy(config, 1, [[0.1, 0.1], [0.2, 0.9], [0.5, 0.8], [0.95, 0.95], [0.9, 0.8]]) // prettier-ignore
        const farBefore = await readProjectors(far.map(([point]) => point))
        const near = shownBy(config, 1, [[0.75, 0.25], [0.65, 0.3]]) // prettier-ignore
        const { x, y } = toPixels(meshPoints(p2())[8], p2())
        await type("X (px)", x - 40)
        await type("Y (px)", y + 30)
        change((a) => moveMeshPoint(a, 8, { x: x - 40, y: y + 30 }))
        await showsPoint("the point", "Point 4-2")
        expect((await readProjectors(far.map(([point]) => point)))[1]).toEqual(farBefore[1])
        expect(await projectorsMatch(TOLERANCE, [[], near])).toBe(false)
    })

    await test.step("by dragging, always live, and with the arrow keys", async () => {
        const scale = await editorScale()
        const from = p2()
        const start = toPixels(meshPoints(from)[0], from)
        const exact = meshPoints(from)[0]
        const moveTo = await grab("Point 1-1")
        await moveTo(25, 15)
        change((a) => moveMeshPoint(a, 0, { x: exact.x * 1920 + 25 * scale, y: exact.y * 1080 + 15 * scale }))
        expect(toPixels(meshPoints(p2())[0], p2()).x).toBeGreaterThan(start.x + 50)
        await showsPoint("the dragged point", "Point 1-1")
        expect(p2().corners).toEqual(from.corners)

        // over the next points, which would turn a cell over
        await moveTo(300, 200)
        await main.waitForTimeout(200)
        const [x] = (await handle("Point 1-1").getAttribute("aria-valuetext"))!.match(/\d+/g)!.map(Number)
        expect(x).toBeLessThan(toPixels(meshPoints(p2())[1], p2()).x)
        await moveTo(25, 15)
        await showsPoint("the point that came back", "Point 1-1")
        await main.mouse.up()

        await main.keyboard.press("Shift+ArrowUp")
        const { y } = toPixels(meshPoints(p2())[0], p2())
        change((a) => moveMeshPoint(a, 0, { y: y - 10 }))
        await showsPoint("the pressed key", "Point 1-1")
    })

    await test.step("another size keeps the shape, and Smooth only changes what is between the points", async () => {
        await handle("Point 4-2").click()
        await choose("Mesh", "9 × 9")
        await expect(main.getByRole("slider")).toHaveCount(81)
        const curved = shownBy(config, 1)
        change((a) => resizeMesh(a, 9))
        await showsPoint("the finer mesh", "Point 7-3") // the same place
        expect(await projectorsMatch(TOLERANCE, [shownBy(config, 0), curved])).toBe(true)

        await main.getByRole("switch").filter({ hasText: "Smooth" }).click()
        change((a) => setSmooth(a, false))
        await showsPoint("straight lines between the points", "Point 7-3")
    })

    await test.step("it is all still there after closing the settings", async () => {
        await button("Show").first().click()
        await openGeometry()
        await showsCorner("the same corners", "Top left", 0)
        await button("Mesh").click()
        await expect(main.getByRole("slider")).toHaveCount(81)
        await expect(main.getByRole("switch").filter({ hasText: "Smooth" })).toHaveAttribute("aria-checked", "false")
        await showsPoint("the same mesh", "Point 1-1")
    })

    await test.step("each reset leaves the other one, and P1 never changed", async () => {
        await button("4 corners").click()
        await button("Reset corners").click()
        await main.getByText("Reset the corners of P2? Their adjustment will be lost.").waitFor()
        await main.locator(".popup").getByText("No", { exact: true }).click()
        await showsCorner("the corners that were kept", "Top left", 0)
        await button("Reset corners").click()
        await main.locator(".popup").getByText("Yes").click()
        change(resetCorners)
        expect(p2().mesh).not.toBeNull()
        await showsCorner("the mesh alone", "Top left", 0)

        await type("X (px)", 40)
        change((a) => moveCorner(a, 0, { x: 40 }))
        await button("Mesh").click()
        await button("Reset mesh").click()
        await main.locator(".popup").getByText("Yes").click()
        change(resetMesh)
        await expect(main.getByRole("slider")).toHaveCount(25)
        await showsPoint("the corner alone", "Point 1-1")
        for (const { projectors } of await sentValues()) expect(projectors[0]).toEqual(projection.projectors[0])
    })

    await test.step("with the projectors off, it is kept for when they are on", async () => {
        await main.locator("#output_off_button").click()
        await main.locator("#output_off_button").click() // the first click only asks
        await waitFor("the projectors to turn off", 5_000, async () => !(await readProjectors([])).length)
        await handle("Point 5-5").click()
        await type("Y (px)", 1000)
        change((a) => moveMeshPoint(a, 24, { y: 1000 }))
        await main.locator("#output_window_button").click()
        await waitFor("both projectors", 20_000, async () => (await readProjectors([])).length === 2)
        await showsPoint("the point moved while off", "Point 5-5")
    })

    await test.step("the next step, and what the projectors do not take is said here too", async () => {
        await button("Next: Blending").click()
        await expect(main.getByText("Drag the handles to change the start and the end.")).toBeVisible()
        await step("Screens").click()
        await main.getByRole("switch").filter({ hasText: "Adjust each projector" }).click()
        await field("Start (px)").nth(1).locator("input[type=text]").fill("1920")
        await field("Start (px)").nth(1).locator("input[type=text]").press("Enter")
        await step("Geometry").click()
        await expect(main.getByText("These changes are not on the projectors yet.")).toBeVisible()
    })
})

/** whether P2 gives no light at all at these px */
async function isBlack(...points: [number, number][]): Promise<boolean> {
    return (await readProjectors(points))[1].flat().every((level) => level === 0)
}
