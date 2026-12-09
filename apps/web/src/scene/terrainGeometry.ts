/** Terrain geometry for the VR scene, built from the canonical grid and dem.bin. */

import type { GridTransform } from '../geo/grid'

export type TerrainGeometryData = {
  positions: Float32Array
  indices: Uint32Array
  /** UV for the regular image basemap (north = largest v). */
  uvs: Float32Array
  /** UV for the flipY=false coverage mask (north = smallest v). */
  maskUvs: Float32Array
}

export function buildTerrainGeometry(grid: GridTransform, dem: Float32Array): TerrainGeometryData {
  if (dem.length !== grid.cellCount) {
    throw new Error(`terrain: expected ${grid.cellCount} DEM values, got ${dem.length}`)
  }
  const vertexCount = grid.cellCount
  const positions = new Float32Array(vertexCount * 3)
  const uvs = new Float32Array(vertexCount * 2)
  const maskUvs = new Float32Array(vertexCount * 2)

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const index = grid.cellToIndex(row, col)
      const { x, y } = grid.cellCenter(row, col)
      const local = grid.utmToLocal(x, y, dem[index])
      positions[index * 3] = local.x
      positions[index * 3 + 1] = local.y
      positions[index * 3 + 2] = local.z
      uvs[index * 2] = (col + 0.5) / grid.cols
      uvs[index * 2 + 1] = 1 - (row + 0.5) / grid.rows
      maskUvs[index * 2] = (col + 0.5) / grid.cols
      maskUvs[index * 2 + 1] = (row + 0.5) / grid.rows
    }
  }

  const quads = (grid.rows - 1) * (grid.cols - 1)
  const indices = new Uint32Array(quads * 6)
  let offset = 0
  for (let row = 0; row < grid.rows - 1; row++) {
    for (let col = 0; col < grid.cols - 1; col++) {
      const a = grid.cellToIndex(row, col)
      const b = a + 1
      const c = a + grid.cols
      const d = c + 1
      indices[offset++] = a
      indices[offset++] = c
      indices[offset++] = b
      indices[offset++] = b
      indices[offset++] = c
      indices[offset++] = d
    }
  }
  return { positions, indices, uvs, maskUvs }
}
