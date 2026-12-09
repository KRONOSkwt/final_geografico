import { describe, expect, it } from 'vitest'
import { buildingIDForTriangle, indicesForBuilding } from './buildings'

describe('building selection', () => {
  it('maps each face index to its own building even with overlapping triangles', () => {
    // Two overlapping triangles that belong to different buildings.
    const triangleIDs = [7, 9]
    expect(buildingIDForTriangle(triangleIDs, 0)).toBe(7)
    expect(buildingIDForTriangle(triangleIDs, 1)).toBe(9)
    expect(buildingIDForTriangle(triangleIDs, 2)).toBeNull()
    expect(buildingIDForTriangle(triangleIDs, undefined)).toBeNull()
    expect(buildingIDForTriangle(triangleIDs, -1)).toBeNull()
  })

  it('extracts the highlight indices of one building', () => {
    // Triangle 0 -> building 7, triangle 1 -> building 9.
    const indices = new Uint32Array([0, 1, 2, 3, 4, 5])
    const triangleIDs = [7, 9]
    expect(Array.from(indicesForBuilding(indices, triangleIDs, 7))).toEqual([0, 1, 2])
    expect(Array.from(indicesForBuilding(indices, triangleIDs, 9))).toEqual([3, 4, 5])
    expect(indicesForBuilding(indices, triangleIDs, 5).length).toBe(0)
  })
})
