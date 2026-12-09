import { describe, expect, it } from 'vitest'
import { buildCollisionIndex, moveWithCollision } from './collision'

/** Builds a vertical wall quad (two triangles) between two XZ points, spanning [yMin, yMax]. */
function wall(x0: number, z0: number, x1: number, z1: number, yMin: number, yMax: number) {
  const positions = new Float32Array([
    x0, yMin, z0,
    x1, yMin, z1,
    x1, yMax, z1,
    x0, yMax, z0,
  ])
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3])
  return { positions, indices }
}

function indexOf(...walls: Array<{ positions: Float32Array; indices: Uint32Array }>) {
  const positionParts: Float32Array[] = []
  const indexParts: Uint32Array[] = []
  let vertexOffset = 0
  for (const w of walls) {
    positionParts.push(w.positions)
    indexParts.push(w.indices.map((i) => i + vertexOffset))
    vertexOffset += w.positions.length / 3
  }
  const positions = new Float32Array(positionParts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of positionParts) {
    positions.set(p, offset)
    offset += p.length
  }
  const indices = new Uint32Array(indexParts.reduce((n, p) => n + p.length, 0))
  offset = 0
  for (const p of indexParts) {
    indices.set(p, offset)
    offset += p.length
  }
  return buildCollisionIndex(positions, indices, 20)
}

describe('collision', () => {
  it('stops a street-level body at a wall but lets it pass above the roof', () => {
    const index = indexOf(wall(10, 0, 10, 20, 0, 5))
    const blocked = moveWithCollision(index, 5, 10, 15, 10, 0, 2)
    expect(blocked.blocked).toBe(true)
    expect(blocked.x).toBeLessThanOrEqual(5)
    const above = moveWithCollision(index, 5, 10, 15, 10, 6, 8)
    expect(above.blocked).toBe(false)
    expect(above.x).toBe(15)
  })

  it('walks through an alley between two walls', () => {
    const index = indexOf(wall(0, 0, 20, 0, 0, 6), wall(0, 6, 20, 6, 0, 6))
    const result = moveWithCollision(index, 2, 3, 18, 3, 0, 2)
    expect(result.blocked).toBe(false)
    expect(result.x).toBe(18)
  })

  it('slides along the wall when one axis is blocked', () => {
    const index = indexOf(wall(10, 0, 10, 20, 0, 5))
    const result = moveWithCollision(index, 9, 10, 12, 12, 0, 2)
    expect(result.blocked).toBe(true)
    expect(result.x).toBe(9) // X blocked
    expect(result.z).toBe(12) // Z slides
  })

  it('ignores the mesh when the move stays outside its buckets', () => {
    const index = indexOf(wall(10, 0, 10, 20, 0, 5))
    expect(moveWithCollision(index, 100, 100, 110, 110, 0, 2).blocked).toBe(false)
  })
})
