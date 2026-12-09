/** Resolves a raycast face index to its building id through building_triangle_ids.bin. */

export function buildingIDForTriangle(triangleIDs: ArrayLike<number>, faceIndex: number | undefined): number | null {
  if (faceIndex === undefined || !Number.isInteger(faceIndex) || faceIndex < 0 || faceIndex >= triangleIDs.length) {
    return null
  }
  const id = triangleIDs[faceIndex]
  return id > 0 ? id : null
}

/** Subset of BUI1 indices belonging to one building, for the highlight mesh. */
export function indicesForBuilding(indices: Uint32Array, triangleIDs: ArrayLike<number>, buildingID: number): Uint32Array {
  const out: number[] = []
  const triangleCount = indices.length / 3
  for (let tri = 0; tri < triangleCount; tri++) {
    if (triangleIDs[tri] !== buildingID) continue
    out.push(indices[tri * 3], indices[tri * 3 + 1], indices[tri * 3 + 2])
  }
  return Uint32Array.from(out)
}
