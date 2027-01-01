import { describe, expect, it } from "vitest"
import { createProjection, setSeam, type Corners, type Point, type ProjectionConfig, type ProjectionMesh, type ProjectorConfig } from "./Projection"
import { MESH_SIZES, WARPED_CELLS, buildMesh, isWarped, lostAdjustments, meshPoints, meshTriangles, moveCorner, moveMeshPoint, positionRange, projectPoint, resetCorners, resizeMesh, setSmooth, solveHomography, toPixels, validGeometry, validProjection, warp } from "./projectionGeometry"

const plain = createProjection().projectors[1] // 1920 x 1080
const [WIDTH, HEIGHT] = [1920, 1080]
const px = ({ x, y }: Point): Point => ({ x: x * WIDTH, y: y * HEIGHT })
const at = (x: number, y: number): Point => ({ x: x / WIDTH, y: y / HEIGHT })

/** corners of the prototype */
const corners: Corners = [at(44, 37), at(1905, 7), at(1860, 1037), at(22, 1063)]
const cornered: ProjectorConfig = { ...plain, corners }

function meshOf(size: number, smooth: boolean, offset: (col: number, row: number) => Point = () => ({ x: 0, y: 0 })): ProjectionMesh {
    return { cols: size, rows: size, smooth, offsets: Array.from({ length: size * size }, (_, i) => offset(i % size, Math.floor(i / size))) }
}
const withMesh = (mesh: ProjectionMesh, projector = plain): ProjectorConfig => ({ ...projector, mesh })
const only = (col: number, row: number, offset: Point) => (c: number, r: number) => (c === col && r === row ? offset : { x: 0, y: 0 })
const KINDS = [true, false]

/** the largest distance in px between two shapes, all over the picture */
function difference(a: ProjectorConfig, b: ProjectorConfig): number {
    const [first, second] = [warp(a), warp(b)]
    let largest = 0
    for (let i = 0; i <= 80; i++)
        for (let j = 0; j <= 80; j++) {
            const [p, q] = [px(first(i / 80, j / 80)), px(second(i / 80, j / 80))]
            largest = Math.max(largest, Math.hypot(p.x - q.x, p.y - q.y))
        }
    return largest
}

/** the drawn cells that are turned over */
function foldedDrawn(projector: ProjectorConfig): Set<number> {
    const { cols, rows } = WARPED_CELLS
    const place = warp(projector)
    const folded = new Set<number>()
    for (let i = 0; i < cols * rows; i++) {
        const [col, row] = [i % cols, Math.floor(i / cols)]
        const cell = [place(col / cols, row / rows), place((col + 1) / cols, row / rows), place((col + 1) / cols, (row + 1) / rows), place(col / cols, (row + 1) / rows)]
        const turns = cell.map((a, j) => {
            const [b, c] = [cell[(j + 1) % 4], cell[(j + 2) % 4]]
            return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
        })
        if (Math.min(...turns) <= 0) folded.add(i)
    }
    return folded
}

describe("quatro cantos", () => {
    it("leva cada canto ao lugar exato", () => {
        const c: Corners = [
            { x: 0.1, y: 0 },
            { x: 0.9, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 }
        ]
        const h = solveHomography(c)!
        expect(projectPoint(h, 1, 0).x).toBeCloseTo(0.9, 9)
        // real perspective: the centre goes up; simple interpolation would give 0.5
        expect(projectPoint(h, 0.5, 0.5).y).toBeCloseTo(0.4444, 4)
    })

    it("também com os quatro fora do lugar", () => {
        const h = solveHomography(corners)!
        const picture = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1]
        ]
        picture.forEach(([u, v], i) => {
            expect(projectPoint(h, u, v).x).toBeCloseTo(corners[i].x, 12)
            expect(projectPoint(h, u, v).y).toBeCloseTo(corners[i].y, 12)
        })
    })

    it("linhas retas continuam retas", () => {
        const h = solveHomography(corners)!
        const [a, b, c] = [0, 0.3, 1].map((t) => projectPoint(h, t, 0.2 + 0.5 * t))
        expect((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)).toBeCloseTo(0, 12)
    })

    it("recusa cantos cruzados", () => {
        expect(
            solveHomography([
                { x: 1, y: 0 },
                { x: 0, y: 0 },
                { x: 1, y: 1 },
                { x: 0, y: 1 }
            ])
        ).toBeNull()
    })

    it("recusa também espelhados, um canto para dentro, e sem área", () => {
        const [tl, tr, br, bl] = plain.corners
        expect(solveHomography([tr, tl, bl, br])).toBeNull() // left and right
        expect(solveHomography([bl, br, tr, tl])).toBeNull() // top and bottom
        expect(solveHomography([tl, tr, { x: 0.4, y: 0.4 }, bl])).toBeNull()
        expect(solveHomography([tl, tr, { x: 0.5, y: 0.5 }, bl])).toBeNull() // on the line of the other two
        expect(solveHomography([tl, tr, tr, tl])).toBeNull()
        expect(solveHomography([tl, tl, tl, tl])).toBeNull()
    })
})

describe("malha desenhada", () => {
    it("malha sem ajuste é a identidade", () => {
        const m = buildMesh(createProjection().projectors[0])
        expect(m).toHaveLength((WARPED_CELLS.cols + 1) * (WARPED_CELLS.rows + 1) * 4)
        expect([...m.slice(0, 2)]).toEqual([0, 0])
        expect([...m.slice(-4, -2)]).toEqual([1, 1])
        for (let i = 0; i < m.length; i += 4) expect([m[i], m[i + 1]]).toEqual([m[i + 2], m[i + 3]])
    })

    it("um ponto da malha move só a vizinhança", () => {
        for (const smooth of KINDS) {
            const mesh = buildMesh(withMesh(meshOf(5, smooth, only(3, 1, { x: 0, y: 0.02 }))))
            const { cols, rows } = WARPED_CELLS
            const vertex = (u: number, v: number) => [...mesh.slice((v * rows * (cols + 1) + u * cols) * 4, (v * rows * (cols + 1) + u * cols) * 4 + 2)]
            expect(vertex(0.75, 0.25)[0]).toBeCloseTo(0.75, 7)
            expect(vertex(0.75, 0.25)[1]).toBeCloseTo(0.27, 7)

            // two points away at most when smooth, one otherwise
            const reach = smooth ? 2 : 1
            for (let i = 0; i < mesh.length; i += 4) {
                const [x, y, u, v] = mesh.slice(i, i + 4)
                if (Math.abs(u - 0.75) * 4 >= reach || Math.abs(v - 0.25) * 4 >= reach) expect([x, y]).toEqual([u, v])
            }
            expect(vertex(0, 1)).toEqual([0, 1])
        }
    })

    it("fica a menos de um décimo de pixel da perspectiva exata", () => {
        const { cols, rows } = WARPED_CELLS
        const m = buildMesh(cornered)
        expect(m).toHaveLength((cols + 1) * (rows + 1) * 4)

        const exact = warp(cornered)
        const vertex = (col: number, row: number) => m.slice((row * (cols + 1) + col) * 4, (row * (cols + 1) + col) * 4 + 2)
        for (let col = 0; col < cols; col++)
            for (let row = 0; row < rows; row++) {
                // the middle of a cell, between its vertices
                const middle = px(exact((col + 0.5) / cols, (row + 0.5) / rows))
                for (const [a, b] of [
                    [vertex(col, row), vertex(col + 1, row + 1)],
                    [vertex(col + 1, row), vertex(col, row + 1)]
                ])
                    expect(Math.hypot(((a[0] + b[0]) / 2) * WIDTH - middle.x, ((a[1] + b[1]) / 2) * HEIGHT - middle.y)).toBeLessThan(0.1)
            }
    })

    it("cada ponto de uma malha de 3, 5 ou 9 cai em um vértice", () => {
        for (const size of MESH_SIZES) expect([WARPED_CELLS.cols % (size - 1), WARPED_CELLS.rows % (size - 1)]).toEqual([0, 0])
    })
})

describe("triângulos da malha desenhada", () => {
    it("cobrem a imagem inteira, uma vez só", () => {
        const { cols, rows } = WARPED_CELLS
        const mesh = buildMesh(plain)
        const triangles = [...meshTriangles(cols, rows)]
        expect(triangles).toHaveLength(cols * rows * 6)

        const areas = Array.from({ length: triangles.length / 3 }, (_, i) => {
            const [a, b, c] = triangles.slice(i * 3, i * 3 + 3).map((vertex) => mesh.slice(vertex * 4, vertex * 4 + 2))
            return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2
        })
        for (const area of areas) expect(area).toBeCloseTo(1 / (cols * rows * 2), 7)
        expect(
            new Set(
                triangles.map((_, i) =>
                    i % 3
                        ? ""
                        : triangles
                              .slice(i, i + 3)
                              .sort()
                              .join()
                )
            ).size
        ).toBe(areas.length + 1)
    })
})

describe("posição = cantos + malha", () => {
    it("soma o deslocamento à perspectiva, e passa por cada ponto", () => {
        const h = solveHomography(corners)!
        for (const smooth of KINDS) {
            const offset = (col: number, row: number) => ({ x: (col - 2) * 0.004, y: (row * col) / 1000 })
            const place = warp(withMesh(meshOf(5, smooth, offset), cornered))
            for (let col = 0; col < 5; col++)
                for (let row = 0; row < 5; row++) {
                    const base = projectPoint(h, col / 4, row / 4)
                    expect(place(col / 4, row / 4).x).toBeCloseTo(base.x + offset(col, row).x, 12)
                    expect(place(col / 4, row / 4).y).toBeCloseTo(base.y + offset(col, row).y, 12)
                }
        }
    })

    it("entre dois pontos: suave é uma curva, sem suavizar é uma reta", () => {
        const middle = (smooth: boolean) => warp(withMesh(meshOf(5, smooth, only(2, 2, { x: 0, y: 0.04 }))))(0.625, 0.5).y - 0.5
        expect(middle(false)).toBeCloseTo(0.02, 12)
        expect(middle(true)).toBeCloseTo(0.04 * 0.5625, 12) // Catmull-Rom
    })

    it("depois da borda, a curva continua em linha reta", () => {
        const slope = (col: number, row: number) => ({ x: col * 0.01, y: row * -0.01 })
        for (const smooth of KINDS)
            for (const [u, v] of [
                [0.05, 0.1],
                [0.5, 0.4],
                [0.97, 1]
            ]) {
                const { x, y } = warp(withMesh(meshOf(5, smooth, slope)))(u, v)
                expect(x).toBeCloseTo(u + u * 0.04, 12)
                expect(y).toBeCloseTo(v - v * 0.04, 12)
            }
    })

    it("sabe quando não há nada a fazer", () => {
        expect(isWarped(plain)).toBe(false)
        expect(isWarped(withMesh(meshOf(5, true)))).toBe(false)
        expect(isWarped(cornered)).toBe(true)
        expect(isWarped(withMesh(meshOf(5, true, only(0, 0, { x: 0, y: 0.001 }))))).toBe(true)
    })
})

describe("mover um canto", () => {
    it("em px inteiros do projetor, um eixo de cada vez ou os dois", () => {
        const moved = moveCorner(plain, 1, { x: 1905.3, y: 7 })
        expect(toPixels(moved.corners[1], moved)).toEqual({ x: 1905, y: 7 })
        expect(moved.corners.filter((_, i) => i !== 1)).toEqual(plain.corners.filter((_, i) => i !== 1))
        expect(moveCorner(moved, 1, { y: 9 }).corners[1]).toEqual({ x: moved.corners[1].x, y: 9 / HEIGHT })
        expect(plain.corners[1]).toEqual({ x: 1, y: 0 }) // the one given stays
    })

    it("até 5% para fora do projetor", () => {
        expect(positionRange(plain)).toEqual({ x: { min: -96, max: 2016 }, y: { min: -54, max: 1134 } })
        expect(moveCorner(plain, 1, { x: 9999, y: -9999 }).corners[1]).toEqual({ x: 1.05, y: -0.05 })
        expect(moveCorner(plain, 3, { x: -97, y: 1135 }).corners[3]).toEqual({ x: -0.05, y: 1.05 })
    })

    it("recusado, nada muda; e volta a seguir quando a posição serve", () => {
        // past the line between the two beside it, or across the opposite side
        for (const to of [
            { x: 300, y: 900 },
            { x: -50, y: 1100 },
            { x: -20, y: 0 }
        ])
            expect(moveCorner(cornered, 1, to)).toBe(cornered)
        expect(moveCorner(cornered, 1, { x: 1500, y: 200 })).not.toBe(cornered)
    })

    it("mantém a malha", () => {
        const mesh = meshOf(5, true, only(3, 1, { x: 0.01, y: 0.02 }))
        expect(moveCorner(withMesh(mesh), 0, { x: 40, y: 30 })).toMatchObject({ mesh, corners: [at(40, 30), {}, {}, {}] })
    })

    it("também não dobra a malha, nem leva um ponto dela para longe demais", () => {
        // the second point is close to the first
        const tight = withMesh(meshOf(5, false, only(1, 0, { x: -0.2, y: 0 })))
        expect(moveCorner(tight, 1, { x: 900 })).toBe(tight)
        const outside = withMesh(meshOf(5, true, only(4, 0, { x: 0.03, y: 0 })))
        expect(moveCorner(outside, 1, { x: 1930 })).not.toBe(outside)
        expect(moveCorner(outside, 1, { x: 1990 })).toBe(outside)
    })
})

describe("mover um ponto da malha", () => {
    const point = (col: number, row: number) => row * 5 + col

    it("a primeira mudança cria a malha, suave, de 5 × 5", () => {
        const moved = moveMeshPoint(cornered, point(3, 1), { x: 1430, y: 298 })
        expect(moved.mesh).toMatchObject({ cols: 5, rows: 5, smooth: true })
        expect(moved.mesh!.offsets).toHaveLength(25)
        expect(px(meshPoints(moved)[point(3, 1)]).x).toBeCloseTo(1430, 9)
        expect(px(meshPoints(moved)[point(3, 1)]).y).toBeCloseTo(298, 9)
        expect(moved.mesh!.offsets.filter((a) => a.x || a.y)).toHaveLength(1)
    })

    it("nunca move os cantos, nem com o ponto do canto", () => {
        const moved = moveMeshPoint(cornered, 0, { x: 50 })
        expect(moved.corners).toEqual(cornered.corners)
        expect(px(meshPoints(moved)[0]).x).toBeCloseTo(50, 9)
        expect(px(meshPoints(moved)[0]).y).toBeCloseTo(37, 9)
    })

    it("a posição que já tem não muda nada, também a que não é inteira", () => {
        const { x, y } = px(meshPoints(cornered)[point(3, 1)])
        expect(x % 1).not.toBeCloseTo(0, 2)
        expect(moveMeshPoint(cornered, point(3, 1), { x: Math.round(x), y: Math.round(y) })).toBe(cornered)
    })

    it("até 5% para fora do projetor", () => {
        const moved = moveMeshPoint(cornered, point(4, 2), { x: 9999 })
        expect(px(meshPoints(moved)[point(4, 2)]).x).toBeCloseTo(2016, 9)
    })

    it("recusa dobrar uma célula ao lado", () => {
        for (const smooth of KINDS) {
            const projector = withMesh(meshOf(5, smooth))
            expect(moveMeshPoint(projector, point(2, 2), { x: 1450 })).toBe(projector) // past the next one, at 1440
            expect(moveMeshPoint(projector, point(2, 2), { y: 200 })).toBe(projector)
            expect(moveMeshPoint(projector, point(0, 0), { x: 700, y: 400 })).toBe(projector)
            expect(moveMeshPoint(projector, point(2, 2), { x: 1150, y: 600 })).not.toBe(projector)
        }
    })

    it("a curva pode dobrar antes dos pontos: também recusa", () => {
        const near = { x: 1400 } // 40 px before the next one
        expect(moveMeshPoint(withMesh(meshOf(5, false)), point(2, 2), near).mesh!.offsets[12].x).toBeCloseTo(440 / WIDTH, 12)
        const smooth = withMesh(meshOf(5, true))
        expect(moveMeshPoint(smooth, point(2, 2), near)).toBe(smooth)
    })

    it("uma malha que já veio dobrada pode ser desdobrada aos poucos", () => {
        const folded = withMesh(meshOf(5, false, only(2, 2, { x: 0.3, y: 0 })))
        const moved = moveMeshPoint(folded, point(2, 2), { x: 1530 })
        expect(px(meshPoints(moved)[12]).x).toBeCloseTo(1530, 9)
        // but still not further than the limit
        const outside = withMesh(meshOf(5, false, (col, row) => (row === 2 && col === 2 ? { x: 0.3, y: 0 } : { x: col === 4 ? 0.04 : 0, y: 0 })))
        expect(moveCorner(outside, 1, { x: 1990 })).toBe(outside)
        expect(moveCorner(outside, 1, { x: 1930 })).not.toBe(outside)
    })
})

describe("malha que já tem uma dobra", () => {
    // sound with straight lines; "Smooth" folds two cells to the right of the centre
    const folded = setSmooth(moveMeshPoint(setSmooth(plain, false), 12, { x: 1400 }), true)
    const before = foldedDrawn(folded)

    it("o ponto de células sãs não pode dobrar mais nada", () => {
        expect(before.size).toBeGreaterThan(0)
        expect(moveMeshPoint(folded, 6, { x: 1900, y: 900 })).toBe(folded)
        // nor one beside the fold, which would make it larger
        expect(moveMeshPoint(folded, 13, { x: 1000 })).toBe(folded)
    })

    it("mas continua livre enquanto não dobra", () => {
        const moved = moveMeshPoint(folded, 6, { x: 500, y: 290 })
        expect(toPixels(meshPoints(moved)[6], moved)).toEqual({ x: 500, y: 290 })
        expect([...foldedDrawn(moved)].filter((cell) => !before.has(cell))).toEqual([])
    })

    it("um canto também: recusado quando dobra outra célula, livre quando não", () => {
        // the second point of the first row is far to the left, so a corner that comes closer passes it
        const near = moveMeshPoint(folded, 1, { x: 200 })
        expect(near).not.toBe(folded)
        expect(solveHomography([at(700, 300), ...(plain.corners.slice(1) as [Point, Point, Point])])).not.toBeNull()
        expect(moveCorner(near, 0, { x: 700, y: 300 })).toBe(near)

        const moved = moveCorner(near, 0, { x: 20, y: 10 })
        expect(toPixels(moved.corners[0], moved)).toEqual({ x: 20, y: 10 })
    })

    it("desfaz em vários passos, cada um com menos dobras", () => {
        let projector = folded
        const left = [before.size]
        for (let x = 1350; x >= 950; x -= 50) {
            const next = moveMeshPoint(projector, 12, { x })
            expect(next).not.toBe(projector)
            projector = next
            left.push(foldedDrawn(projector).size)
        }
        expect(left).toEqual([...left].sort((a, b) => b - a))
        expect(left.pop()).toBe(0)

        // sound again: from here a fold is refused as in any other mesh
        expect(moveMeshPoint(projector, 12, { x: 1400 })).toBe(projector)
    })
})

describe("tamanho da malha", () => {
    const bulge = (size: number) => (col: number, row: number) => ({ x: 0, y: 0.03 * Math.sin((Math.PI * col) / (size - 1)) * (1 - (2 * row) / (size - 1)) })

    it("são 3, 5 e 9 pontos de cada lado", () => {
        expect(MESH_SIZES).toEqual([3, 5, 9])
        for (const size of MESH_SIZES) expect(resizeMesh(cornered, size).mesh).toEqual(meshOf(size, true))
    })

    it("aumentar mantém a forma: exata sem suavizar, a cerca de 1 px numa curva de 32 px", () => {
        for (const [from, to] of [
            [3, 5],
            [5, 9],
            [3, 9]
        ]) {
            const straight = withMesh(meshOf(from, false, bulge(from)), cornered)
            expect(difference(straight, resizeMesh(straight, to))).toBeLessThan(1e-6)
            const curved = withMesh(meshOf(from, true, bulge(from)), cornered)
            const resized = resizeMesh(curved, to)
            expect(resized.mesh).toMatchObject({ cols: to, rows: to, smooth: true })
            expect(difference(curved, resized)).toBeLessThan(1.1)
        }
    })

    it("diminuir passa pelos mesmos lugares nos pontos que ficam", () => {
        for (const smooth of KINDS) {
            const fine = withMesh(meshOf(9, smooth, bulge(9)), cornered)
            const coarse = resizeMesh(fine, 5)
            meshPoints(coarse).forEach((a, i) => {
                const b = meshPoints(fine)[Math.floor(i / 5) * 2 * 9 + (i % 5) * 2]
                expect(a.x).toBeCloseTo(b.x, 12)
                expect(a.y).toBeCloseTo(b.y, 12)
            })
            expect(difference(fine, coarse)).toBeLessThan(smooth ? 1 : 5)
        }
    })

    it("nenhum ponto novo passa do limite", () => {
        // between two points at the limit, the curve goes a bit further
        const edge = withMesh(meshOf(5, true, (col, row) => (row === 0 && (col === 1 || col === 2) ? { x: 0, y: -0.05 } : { x: 0, y: 0 })))
        expect(warp(edge)(0.375, 0).y).toBeLessThan(-0.05)
        expect(Math.min(...meshPoints(resizeMesh(edge, 9)).map((a) => a.y))).toBeCloseTo(-0.05, 12)
    })

    it("o mesmo tamanho não muda nada", () => {
        const projector = withMesh(meshOf(5, true, bulge(5)))
        expect(resizeMesh(projector, 5)).toBe(projector)
    })

    it("suavizar só troca o tipo de curva, e também cria a malha", () => {
        const projector = withMesh(meshOf(5, true, bulge(5)))
        expect(setSmooth(projector, false)).toEqual(withMesh({ ...projector.mesh!, smooth: false }))
        expect(setSmooth(plain, false).mesh).toEqual(meshOf(5, false))
    })
})

describe("voltar os cantos", () => {
    it("ao retângulo, com a malha", () => {
        const mesh = meshOf(5, true, only(3, 1, { x: 0.01, y: 0.02 }))
        expect(resetCorners(withMesh(mesh, cornered))).toEqual(withMesh(mesh))
    })
})

describe("valores salvos quebrados", () => {
    const config = createProjection()
    const saved = (geometry: object): ProjectionConfig => ({ ...config, projectors: [config.projectors[0], { ...config.projectors[1], ...geometry }] })
    const valid = (geometry: object) => {
        const { corners, mesh } = validGeometry(saved(geometry)).projectors[1]
        return { corners, mesh }
    }
    const rectangle = plain.corners
    const good = meshOf(5, true, only(3, 1, { x: 0.01, y: 0.02 }))

    it("os que servem ficam iguais, na mesma ordem", () => {
        for (const geometry of [{}, { corners }, { corners, mesh: good }, { mesh: meshOf(9, false) }]) expect(JSON.stringify(validGeometry(saved(geometry)))).toBe(JSON.stringify(saved(geometry)))
        const edge = moveMeshPoint(moveCorner(moveCorner(plain, 1, { x: 9999, y: -9999 }), 0, { x: -9999 }), 4, { x: 1980, y: 9 })
        expect(validGeometry(saved(edge))).toEqual(saved(edge))
    })

    it("cantos: cruzados, espelhados, com NaN ou faltando viram o retângulo", () => {
        const [tl, tr, br, bl] = corners
        for (const broken of [[tr, tl, br, bl], [bl, br, tr, tl], [tl, { x: NaN, y: 0 }, br, bl], [tl, { x: null, y: 0 }, br, bl], [tl, tr, br], [tl, tr, br, bl, tl], [tl, tr, br, null], [], null, undefined, "x"]) expect(valid({ corners: broken, mesh: good })).toEqual({ corners: rectangle, mesh: good })
    })

    it("longe demais: ficam no limite", () => {
        const [tl, tr, br, bl] = corners
        expect(valid({ corners: [tl, { x: 1.4, y: -0.3 }, br, bl] }).corners).toEqual([tl, { x: 1.05, y: -0.05 }, br, bl])
        const { mesh } = valid({ mesh: meshOf(5, true, only(4, 2, { x: 0.2, y: 0.01 })) })
        expect(mesh!.offsets[14].x).toBeCloseTo(0.05, 12)
        expect(mesh!.offsets[14].y).toBe(0.01)
    })

    it("malha: tamanho que não existe, número errado de pontos ou NaN vira nenhuma", () => {
        const offsets = good.offsets
        for (const broken of [
            { ...good, offsets: offsets.slice(1) },
            { ...good, offsets: [...offsets, { x: 0, y: 0 }] },
            { ...good, offsets: [{ x: NaN, y: 0 }, ...offsets.slice(1)] },
            { ...good, offsets: [{ x: 0 }, ...offsets.slice(1)] },
            { ...good, offsets: [null, ...offsets.slice(1)] },
            { ...good, offsets: null },
            { ...good, cols: 4, rows: 4, offsets: offsets.slice(0, 16) },
            { ...good, cols: 3, rows: 5, offsets: offsets.slice(0, 15) },
            { ...good, cols: 1, rows: 1, offsets: offsets.slice(0, 1) },
            {},
            [],
            "x",
            undefined
        ])
            expect(valid({ corners, mesh: broken })).toEqual({ corners, mesh: null })
    })

    it("suavizar que falta conta como ligado", () => {
        expect(valid({ mesh: { ...good, smooth: undefined } }).mesh).toEqual(good)
    })

    it("só mexe na geometria", () => {
        const broken = { ...saved({ corners: null, mesh: {} }), gamma: 99 }
        expect(validGeometry(broken)).toEqual({ ...config, gamma: 99 })
    })
})

describe("o que uma mudança do arranjo apaga", () => {
    const config = createProjection(3)
    const cut = setSeam(config, 0, { start: 1700, end: 1800 })
    const withCorner = (index: number) => ({ ...config, projectors: config.projectors.map((a, i) => (i === index ? moveCorner(a, 0, { x: 30, y: 20 }) : a)) })

    it("nada, sem ajustes", () => {
        expect(lostAdjustments(config, { overlap: 200, count: 2 })).toEqual({ seams: false, projectors: [] })
    })

    it("o corte ajustado de uma emenda, seja qual for a mudança", () => {
        for (const patch of [{ overlap: 200 }, { count: 2 }, { arrangement: "column" as const }, {}]) expect(lostAdjustments(cut, patch).seams).toBe(true)
    })

    it("cantos, malha e brilho só do projetor que sai", () => {
        expect(lostAdjustments(withCorner(2), { count: 2 }).projectors).toEqual(["P3"])
        expect(lostAdjustments(withCorner(0), { count: 2 }).projectors).toEqual([])
        expect(lostAdjustments(withCorner(2), { overlap: 200 }).projectors).toEqual([])
        const dimmed = { ...config, projectors: config.projectors.map((a) => ({ ...a, brightness: 0.8 })) }
        expect(lostAdjustments(dimmed, { count: 2 }).projectors).toEqual(["P3"])
    })
})

describe("validProjection", () => {
    it("deixa como está o que já vale", () => {
        const config = setSeam(createProjection(), 0, { start: 1700, end: 1800 })
        expect(validProjection(config)).toEqual(config)
    })

    it("conserta mesclagem, geometria e cor de um arquivo estragado", () => {
        const config: any = createProjection()
        Object.assign(config, { gamma: "x", seams: null })
        Object.assign(config.projectors[0], { corners: [], gain: [0.5, NaN, 7] })
        delete config.projectors[1].gain
        const { gamma, seams, projectors } = validProjection(config)
        expect({ gamma, seams }).toEqual({ gamma: 2.2, seams: createProjection().seams })
        expect(projectors.map((a) => a.gain)).toEqual([
            [0.5, 1, 1],
            [1, 1, 1]
        ])
        expect(projectors[0].corners).toEqual(createProjection().projectors[0].corners)
    })
})
