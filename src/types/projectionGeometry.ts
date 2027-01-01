// Where a projector shows each point of its picture, to fit it to the wall: four corners, and a mesh of points over them.
// Pure, as Projection.ts. (u, v) is a point of the picture and (x, y) one of the projector, both 0..1 from the top left

import { physicalOverlap, validBlending, type applyLayout, type Corners, type Point, type ProjectionConfig, type ProjectionMesh, type ProjectorConfig } from "./Projection"

export type Homography = [number, number, number, number, number, number, number, number]
type Geometry = Pick<ProjectorConfig, "corners" | "mesh">

/** points on each side of a mesh */
export const MESH_SIZES = [3, 5, 9]
const DEFAULT_MESH_SIZE = 5
/** how far outside the projector a corner or a point can go; the editor shows as much */
export const OUTSIDE = 0.05

/**
 * cells that a warped picture is drawn in. With these, every point of a mesh of 3, 5 or 9 points falls on a vertex:
 * between two, the projector would miss its exact place
 */
export const WARPED_CELLS = { cols: 64, rows: 40 }

// how much a corner has to turn, as the area of its two sides: with less, it is on the line of the two beside it
const MIN_TURN = 1e-4
// a curve can turn over between two points that did not
const CURVE_CHECKS = 4
const ROUNDING = 1e-9

/// SHAPE ///

/** the perspective that takes the picture to these corners. null: crossed corners (also mirrored or pointing inwards), or no area */
export function solveHomography(corners: Corners): Homography | null {
    if (smallestTurn(corners) < MIN_TURN) return null

    const [tl, tr, br, bl] = corners
    const right = { x: tr.x - br.x, y: tr.y - br.y }
    const bottom = { x: bl.x - br.x, y: bl.y - br.y }
    const rest = { x: tl.x - tr.x + br.x - bl.x, y: tl.y - tr.y + br.y - bl.y } // 0 in a parallelogram
    const area = right.x * bottom.y - bottom.x * right.y
    const g = (rest.x * bottom.y - bottom.x * rest.y) / area
    const h = (right.x * rest.y - rest.x * right.y) / area

    return [tr.x - tl.x + g * tr.x, bl.x - tl.x + h * bl.x, tl.x, tr.y - tl.y + g * tr.y, bl.y - tl.y + h * bl.y, tl.y, g, h]
}

export function projectPoint([a, b, c, d, e, f, g, h]: Homography, u: number, v: number): Point {
    const w = g * u + h * v + 1
    return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w }
}

/** the place of each point of the picture: the perspective of the corners, moved by the mesh */
export function warp({ corners, mesh }: Geometry): (u: number, v: number) => Point {
    const homography = solveHomography(corners) || solveHomography(rectangle())!
    if (!mesh) return (u, v) => projectPoint(homography, u, v)

    const offsetAt = meshOffset(mesh)
    return (u, v) => {
        const place = projectPoint(homography, u, v)
        const offset = offsetAt(u, v)
        return { x: place.x + offset.x, y: place.y + offset.y }
    }
}

/** whether the picture is anything else than the whole projector */
export function isWarped({ corners, mesh }: Geometry): boolean {
    const plain = rectangle()
    return corners.some(({ x, y }, i) => x !== plain[i].x || y !== plain[i].y) || !!mesh?.offsets.some(({ x, y }) => x || y)
}

/** what the graphics card draws: x, y, u, v for each vertex, row by row */
export function buildMesh(projector: ProjectorConfig, cols = WARPED_CELLS.cols, rows = WARPED_CELLS.rows): Float32Array {
    const place = warp(projector)
    const vertices = new Float32Array((cols + 1) * (rows + 1) * 4)

    let i = 0
    for (let row = 0; row <= rows; row++)
        for (let col = 0; col <= cols; col++) {
            const [u, v] = [col / cols, row / rows]
            const { x, y } = place(u, v)
            vertices[i++] = x
            vertices[i++] = y
            vertices[i++] = u
            vertices[i++] = v
        }

    return vertices
}

/** the two triangles of each cell of `buildMesh`, as numbers of its vertices */
export function meshTriangles(cols: number, rows: number): Uint16Array {
    const triangles: number[] = []
    for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
            const topLeft = row * (cols + 1) + col
            const bottomLeft = topLeft + cols + 1
            triangles.push(bottomLeft, bottomLeft + 1, topLeft, bottomLeft + 1, topLeft, topLeft + 1)
        }

    return new Uint16Array(triangles)
}

// CHANGES: a position that is refused returns the same projector. Positions are in whole px of the projector, on one axis or both

export function moveCorner(projector: ProjectorConfig, index: number, to: Partial<Point>): ProjectorConfig {
    const from = projector.corners[index]
    const target = targetOf(projector, from, to)
    if (isSame(from, target)) return projector

    const corners = projector.corners.map((a, i) => (i === index ? target : a)) as Corners
    if (!solveHomography(corners)) return projector
    return acceptIfSound(projector, { ...projector, corners })
}

/** moves only the offset of that point, never a corner; `index`: in `meshPoints`. The first change creates the mesh */
export function moveMeshPoint(projector: ProjectorConfig, index: number, to: Partial<Point>): ProjectorConfig {
    const from = meshPoints(projector)[index]
    const target = targetOf(projector, from, to)
    if (isSame(from, target)) return projector

    const mesh = meshOf(projector)
    const offsets = mesh.offsets.map((a, i) => (i === index ? { x: a.x + target.x - from.x, y: a.y + target.y - from.y } : a))
    return acceptIfSound(projector, { ...projector, mesh: { ...mesh, offsets } })
}

/** the same shape with another number of points on each side, as far as they can follow it */
export function resizeMesh(projector: ProjectorConfig, size: number): ProjectorConfig {
    const { mesh } = projector
    if (mesh?.cols === size) return projector
    if (!mesh) return { ...projector, mesh: createMesh(size) }

    const offsetAt = meshOffset(mesh)
    const offsets = positionsOf(size, size).map(({ x: u, y: v }) => offsetAt(u, v))
    return withinReach({ ...projector, mesh: { ...mesh, cols: size, rows: size, offsets } })
}

export function setSmooth(projector: ProjectorConfig, smooth: boolean): ProjectorConfig {
    return { ...projector, mesh: { ...meshOf(projector), smooth } }
}

export function resetCorners(projector: ProjectorConfig): ProjectorConfig {
    return { ...projector, corners: rectangle() }
}

export function resetMesh(projector: ProjectorConfig): ProjectorConfig {
    return { ...projector, mesh: null }
}

/** the same settings, with every corner and mesh usable: a saved file can have anything */
export function validGeometry(config: ProjectionConfig): ProjectionConfig {
    return {
        ...config,
        projectors: config.projectors.map((projector) => {
            const corners = isPoints(projector.corners, 4) ? (projector.corners.map(limit) as Corners) : rectangle()
            const mesh = validMesh(projector.mesh)
            return withinReach({ ...projector, corners: solveHomography(corners) ? corners : rectangle(), mesh })
        })
    }
}

/** the same settings, with every value usable: a saved file can have anything */
export function validProjection(config: ProjectionConfig): ProjectionConfig {
    const { projectors, ...valid } = validGeometry(validBlending(config))
    const channel = (value: number | undefined) => (Number.isFinite(value) ? Math.max(0, Math.min(value!, 1)) : 1)
    return { ...valid, projectors: projectors.map((a) => ({ ...a, gain: [channel(a.gain?.[0]), channel(a.gain?.[1]), channel(a.gain?.[2])] })) }
}

/** what `applyLayout` takes away: where the blending was cut, and everything about a projector that leaves (by name) */
export function lostAdjustments(config: ProjectionConfig, patch: Parameters<typeof applyLayout>[1]): { seams: boolean; projectors: string[] } {
    const isCut = ({ start, end }: { start: number; end: number }, index: number) => {
        const overlap = physicalOverlap(config, index)
        return start !== overlap.start || end !== overlap.end
    }
    const leaving = config.projectors.slice(patch.count ?? config.projectors.length)
    return { seams: config.seams.some(isCut), projectors: leaving.filter((a) => isWarped(a) || a.brightness !== 1).map((a) => a.name) }
}

/// POINTS ///

/** the mesh in use, or the one that the first change creates */
export function meshOf({ mesh }: Geometry): ProjectionMesh {
    return mesh || createMesh(DEFAULT_MESH_SIZE)
}

/** where each point of the mesh is, row by row */
export function meshPoints(projector: ProjectorConfig): Point[] {
    const { cols, rows } = meshOf(projector)
    const place = warp(projector)
    return positionsOf(cols, rows).map(({ x: u, y: v }) => place(u, v))
}

export function toPixels({ x, y }: Point, { output }: ProjectorConfig): Point {
    return { x: Math.round(x * output.width), y: Math.round(y * output.height) }
}

/** px of the projector that a corner or a point can have */
export function positionRange({ output }: ProjectorConfig) {
    const range = (length: number) => {
        const outside = Math.floor(length * OUTSIDE)
        return { min: -outside, max: length + outside }
    }
    return { x: range(output.width), y: range(output.height) }
}

/// HELPERS ///

function rectangle(): Corners {
    return [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 }
    ]
}

function createMesh(size: number): ProjectionMesh {
    return { cols: size, rows: size, offsets: positionsOf(size, size).map(() => ({ x: 0, y: 0 })), smooth: true }
}

/** the points of a mesh in the picture, row by row */
function positionsOf(cols: number, rows: number): Point[] {
    return Array.from({ length: cols * rows }, (_, i) => ({ x: (i % cols) / (cols - 1), y: Math.floor(i / cols) / (rows - 1) }))
}

/** how far the mesh moves each point of the picture: first between its rows, then along the row that gives */
function meshOffset({ cols, rows, offsets, smooth }: ProjectionMesh): (u: number, v: number) => Point {
    const add = (shares: Share[], offsetAt: (index: number) => Point): Point => {
        const sum = { x: 0, y: 0 }
        for (const [index, share] of shares) {
            const offset = offsetAt(index)
            sum.x += offset.x * share
            sum.y += offset.y * share
        }
        return sum
    }

    // it is asked for along lines, many times in each frame of a drag
    const rowAt = remember((v) => {
        const shares = sharesAt(v, rows, smooth)
        return Array.from({ length: cols }, (_, col) => add(shares, (row) => offsets[row * cols + col]))
    })
    const columnsAt = remember((u) => sharesAt(u, cols, smooth))

    return (u, v) => {
        const row = rowAt(v)
        return add(columnsAt(u), (col) => row[col])
    }
}

function remember<T>(calculate: (at: number) => T): (at: number) => T {
    const known = new Map<number, T>()
    return (at) => {
        const result = known.get(at) ?? calculate(at)
        known.set(at, result)
        return result
    }
}

type Share = [index: number, share: number]

/** the points that count at `t`, 0..1 along a side of the mesh, and how much each one does */
function sharesAt(t: number, count: number, smooth: boolean): Share[] {
    const position = t * (count - 1)
    const first = Math.min(Math.floor(position), count - 2)
    const x = position - first
    if (!smooth)
        return [
            [first, 1 - x],
            [first + 1, x]
        ]

    // Catmull-Rom: a curve through all the points, where each one only reaches the second next
    const [before, start, end, after] = [(x * (x * (2 - x) - 1)) / 2, (x * x * (3 * x - 5) + 2) / 2, (x * (x * (4 - 3 * x) + 1)) / 2, (x * x * (x - 1)) / 2]
    const shares: Share[] = [
        [first, start],
        [first + 1, end]
    ]

    // past the edge there is no point: there, the line through the last two goes on
    if (first > 0) shares.push([first - 1, before])
    else {
        shares[0][1] += 2 * before
        shares[1][1] -= before
    }
    if (first + 2 < count) shares.push([first + 2, after])
    else {
        shares[1][1] += 2 * after
        shares[0][1] -= after
    }

    return shares
}

function targetOf(projector: ProjectorConfig, from: Point, to: Partial<Point>): Point {
    const now = toPixels(from, projector)
    const range = positionRange(projector)
    const target = { ...from }
    for (const [axis, size] of [
        ["x", "width"],
        ["y", "height"]
    ] as const) {
        const { min, max } = range[axis]
        const pixels = Math.max(min, Math.min(Math.round(to[axis] ?? now[axis]), max))
        // one that is between two px, as corners can leave a point of the mesh, only changes when it really moves
        if (pixels !== now[axis]) target[axis] = pixels / projector.output[size]
    }
    return target
}

function isSame(a: Point, b: Point): boolean {
    return a.x === b.x && a.y === b.y
}

/** refuses what goes too far, or turns over a part of the mesh that was not */
function acceptIfSound(before: ProjectorConfig, after: ProjectorConfig): ProjectorConfig {
    if (!isWithinReach(after)) return before

    const folds = findFolds(after)
    if (!folds.length) return after
    // "Smooth" or another size can leave some, which have to be free to move until they are gone
    const known = new Set(findFolds(before))
    return folds.every((fold) => known.has(fold)) ? after : before
}

function isWithinReach(projector: ProjectorConfig): boolean {
    const isNear = (value: number) => value >= -OUTSIDE - ROUNDING && value <= 1 + OUTSIDE + ROUNDING
    return !projector.mesh || meshPoints(projector).every(({ x, y }) => isNear(x) && isNear(y))
}

/** the parts of the mesh that are turned over, by number: its cells, or pieces of them when they are curved */
function findFolds(projector: ProjectorConfig): number[] {
    const { mesh } = projector
    if (!mesh) return []

    const checks = mesh.smooth ? CURVE_CHECKS : 1
    const cols = (mesh.cols - 1) * checks + 1
    const place = warp(projector)
    const points = positionsOf(cols, (mesh.rows - 1) * checks + 1).map(({ x: u, y: v }) => place(u, v))
    return [...points.keys()].filter((i) => {
        const below = points[i + cols]
        if (!below || i % cols === cols - 1) return false // the last ones start no cell
        return smallestTurn([points[i], points[i + 1], points[i + cols + 1], below]) <= 0
    })
}

/** the sharpest corner, as the area of its two sides. Not above 0: crossed, mirrored or pointing inwards */
function smallestTurn(corners: Corners): number {
    return Math.min(
        ...corners.map((a, i) => {
            const [b, c] = [corners[(i + 1) % 4], corners[(i + 2) % 4]]
            return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
        })
    )
}

function limit({ x, y }: Point): Point {
    const within = (value: number) => Math.max(-OUTSIDE, Math.min(value, 1 + OUTSIDE))
    return { x: within(x), y: within(y) }
}

/** the points of the mesh that are too far stop at the limit */
function withinReach(projector: ProjectorConfig): ProjectorConfig {
    const { mesh } = projector
    if (!mesh) return projector

    const points = meshPoints(projector)
    const offsets = mesh.offsets.map((offset, i) => {
        const nearest = limit(points[i])
        const [x, y] = [nearest.x - points[i].x, nearest.y - points[i].y]
        return Math.abs(x) > ROUNDING || Math.abs(y) > ROUNDING ? { x: offset.x + x, y: offset.y + y } : offset
    })
    return { ...projector, mesh: { ...mesh, offsets } }
}

function validMesh(mesh: ProjectionMesh | null): ProjectionMesh | null {
    if (!mesh || !MESH_SIZES.includes(mesh.cols) || mesh.rows !== mesh.cols || !isPoints(mesh.offsets, mesh.cols * mesh.rows)) return null
    return { ...mesh, smooth: mesh.smooth !== false }
}

function isPoints(points: Point[], count: number): boolean {
    return Array.isArray(points) && points.length === count && points.every((a) => Number.isFinite(a?.x) && Number.isFinite(a?.y))
}
