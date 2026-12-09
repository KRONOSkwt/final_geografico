/**
 * Local collision index over the merged BUI1 mesh plus a swept horizontal move
 * test (docs/04 Fase 4). Buckets are uniform 2D cells in local X/Z; each bucket
 * stores the triangle indices whose 2D bounding box overlaps it, together with
 * their Y span, so a street-level body ignores roofs and a body above the roof
 * ignores the building.
 */

export type CollisionIndex = {
  cellSize: number
  minX: number
  minZ: number
  cols: number
  rows: number
  buckets: number[][]
  /** Triangle Y span (local meters). */
  triMinY: Float32Array
  triMaxY: Float32Array
  /** Triangle 2D bbox in local X/Z: minX, minZ, maxX, maxZ. */
  triBBox: Float32Array
}

/** Builds the index from BUI1 positions and indices. */
export function buildCollisionIndex(
  positions: Float32Array,
  indices: Uint32Array,
  cellSize = 50,
): CollisionIndex {
  const triangleCount = indices.length / 3
  const triMinY = new Float32Array(triangleCount)
  const triMaxY = new Float32Array(triangleCount)
  const triBBox = new Float32Array(triangleCount * 4)

  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (let tri = 0; tri < triangleCount; tri++) {
    let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity
    let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity
    for (let corner = 0; corner < 3; corner++) {
      const vertex = indices[tri * 3 + corner] * 3
      const x = positions[vertex]
      const y = positions[vertex + 1]
      const z = positions[vertex + 2]
      if (x < bMinX) bMinX = x
      if (x > bMaxX) bMaxX = x
      if (y < bMinY) bMinY = y
      if (y > bMaxY) bMaxY = y
      if (z < bMinZ) bMinZ = z
      if (z > bMaxZ) bMaxZ = z
    }
    triMinY[tri] = bMinY
    triMaxY[tri] = bMaxY
    triBBox[tri * 4] = bMinX
    triBBox[tri * 4 + 1] = bMinZ
    triBBox[tri * 4 + 2] = bMaxX
    triBBox[tri * 4 + 3] = bMaxZ
    if (bMinX < minX) minX = bMinX
    if (bMinZ < minZ) minZ = bMinZ
    if (bMaxX > maxX) maxX = bMaxX
    if (bMaxZ > maxZ) maxZ = bMaxZ
  }
  if (triangleCount === 0) {
    minX = 0
    minZ = 0
    maxX = 0
    maxZ = 0
  }


  const cols = Math.max(1, Math.ceil((maxX - minX) / cellSize) + 1)
  const rows = Math.max(1, Math.ceil((maxZ - minZ) / cellSize) + 1)
  const buckets: number[][] = Array.from({ length: cols * rows }, () => [])

  for (let tri = 0; tri < triangleCount; tri++) {
    const c0 = Math.max(0, Math.floor((triBBox[tri * 4] - minX) / cellSize))
    const c1 = Math.min(cols - 1, Math.floor((triBBox[tri * 4 + 2] - minX) / cellSize))
    const r0 = Math.max(0, Math.floor((triBBox[tri * 4 + 1] - minZ) / cellSize))
    const r1 = Math.min(rows - 1, Math.floor((triBBox[tri * 4 + 3] - minZ) / cellSize))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        buckets[r * cols + c].push(tri)
      }
    }
  }

  return { cellSize, minX, minZ, cols, rows, buckets, triMinY, triMaxY, triBBox }
}

/** Segment vs expanded AABB (slab method) in 2D. */
function segmentHitsAABB(x0: number, z0: number, x1: number, z1: number, minX: number, minZ: number, maxX: number, maxZ: number): boolean {
  const dx = x1 - x0
  const dz = z1 - z0
  let tMin = 0
  let tMax = 1
  for (const [origin, delta, lo, hi] of [
    [x0, dx, minX, maxX],
    [z0, dz, minZ, maxZ],
  ] as const) {
    if (Math.abs(delta) < 1e-12) {
      if (origin < lo || origin > hi) return false
      continue
    }
    let t1 = (lo - origin) / delta
    let t2 = (hi - origin) / delta
    if (t1 > t2) [t1, t2] = [t2, t1]
    if (t1 > tMin) tMin = t1
    if (t2 < tMax) tMax = t2
    if (tMin > tMax) return false
  }
  return true
}

export type MoveResult = { x: number; z: number; blocked: boolean }

/**
 * Moves horizontally from (fromX, fromZ) to (toX, toZ) for a body occupying
 * [bodyMinY, bodyMaxY], blocking on triangles whose Y span overlaps the body.
 * When blocked it tries single-axis sliding.
 */
export function moveWithCollision(
  index: CollisionIndex,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  bodyMinY: number,
  bodyMaxY: number,
  radius = 0.3,
): MoveResult {
  if (isClear(index, fromX, fromZ, toX, toZ, bodyMinY, bodyMaxY, radius)) {
    return { x: toX, z: toZ, blocked: false }
  }
  if (isClear(index, fromX, fromZ, toX, fromZ, bodyMinY, bodyMaxY, radius)) {
    return { x: toX, z: fromZ, blocked: true }
  }
  if (isClear(index, fromX, fromZ, fromX, toZ, bodyMinY, bodyMaxY, radius)) {
    return { x: fromX, z: toZ, blocked: true }
  }
  return { x: fromX, z: fromZ, blocked: true }
}

function isClear(
  index: CollisionIndex,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  bodyMinY: number,
  bodyMaxY: number,
  radius: number,
): boolean {
  const qMinX = Math.min(x0, x1) - radius
  const qMaxX = Math.max(x0, x1) + radius
  const qMinZ = Math.min(z0, z1) - radius
  const qMaxZ = Math.max(z0, z1) + radius
  const c0 = Math.max(0, Math.floor((qMinX - index.minX) / index.cellSize))
  const c1 = Math.min(index.cols - 1, Math.floor((qMaxX - index.minX) / index.cellSize))
  const r0 = Math.max(0, Math.floor((qMinZ - index.minZ) / index.cellSize))
  const r1 = Math.min(index.rows - 1, Math.floor((qMaxZ - index.minZ) / index.cellSize))
  if (c0 > c1 || r0 > r1) return true // outside the indexed mesh

  const checked = new Set<number>()
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      for (const tri of index.buckets[r * index.cols + c]) {
        if (checked.has(tri)) continue
        checked.add(tri)
        if (index.triMaxY[tri] < bodyMinY || index.triMinY[tri] > bodyMaxY) continue
        if (
          segmentHitsAABB(
            x0, z0, x1, z1,
            index.triBBox[tri * 4] - radius,
            index.triBBox[tri * 4 + 1] - radius,
            index.triBBox[tri * 4 + 2] + radius,
            index.triBBox[tri * 4 + 3] + radius,
          )
        ) {
          return false
        }
      }
    }
  }
  return true
}
