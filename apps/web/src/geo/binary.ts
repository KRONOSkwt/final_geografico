/**
 * Validated binary loaders for the Phase 1/2 assets (docs/03 section 5).
 * Every parser checks shape, size and schema before the client adopts the data.
 */

const BUI1_MAGIC = 'BUI1'

/** Decodes a raw float32 little-endian grid (dem.bin / dsm.bin). */
export function parseFloat32Grid(buffer: ArrayBuffer, expectedCount: number, label = 'grid'): Float32Array {
  if (buffer.byteLength !== expectedCount * 4) {
    throw new Error(`${label}: expected ${expectedCount * 4} bytes, got ${buffer.byteLength}`)
  }
  const values = new Float32Array(buffer)
  for (let i = 0; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      throw new Error(`${label}: non-finite value at index ${i}`)
    }
  }
  return values
}

export type Bui1Mesh = {
  vertexCount: number
  indexCount: number
  buildingCount: number
  positions: Float32Array
  normals: Float32Array
  uvGrid: Float32Array
  indices: Uint32Array
}

/** Parses and validates buildings_mesh.bin (BUI1). */
export function parseBui1(buffer: ArrayBuffer): Bui1Mesh {
  if (buffer.byteLength < 16) {
    throw new Error(`BUI1: truncated header (${buffer.byteLength} bytes)`)
  }
  const view = new DataView(buffer)
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4))
  if (magic !== BUI1_MAGIC) {
    throw new Error(`BUI1: bad magic ${JSON.stringify(magic)}`)
  }
  const vertexCount = view.getUint32(4, true)
  const indexCount = view.getUint32(8, true)
  const buildingCount = view.getUint32(12, true)

  const expectedLength = 16 + 32 * vertexCount + 4 * indexCount
  if (buffer.byteLength !== expectedLength) {
    throw new Error(`BUI1: expected ${expectedLength} bytes, got ${buffer.byteLength}`)
  }
  if (indexCount % 3 !== 0) {
    throw new Error(`BUI1: indexCount ${indexCount} is not divisible by three`)
  }

  const positions = new Float32Array(buffer, 16, vertexCount * 3)
  const normals = new Float32Array(buffer, 16 + vertexCount * 12, vertexCount * 3)
  const uvGrid = new Float32Array(buffer, 16 + vertexCount * 24, vertexCount * 2)
  const indices = new Uint32Array(buffer, 16 + vertexCount * 32, indexCount)

  for (let i = 0; i < vertexCount * 3; i++) {
    if (!Number.isFinite(positions[i])) throw new Error(`BUI1: non-finite position at ${i}`)
    if (!Number.isFinite(normals[i])) throw new Error(`BUI1: non-finite normal at ${i}`)
  }
  for (let i = 0; i < vertexCount * 2; i++) {
    if (!(uvGrid[i] >= 0 && uvGrid[i] <= 1)) throw new Error(`BUI1: uvGrid[${i}] outside [0,1]`)
  }
  for (let i = 0; i < indexCount; i++) {
    if (indices[i] >= vertexCount) throw new Error(`BUI1: index ${indices[i]} outside [0,${vertexCount})`)
  }

  return { vertexCount, indexCount, buildingCount, positions, normals, uvGrid, indices }
}

/**
 * Triangle count of a BUI1 mesh. The header stores index VALUES, and
 * building_triangle_ids.bin carries one uint32 per TRIANGLE.
 */
export function triangleCount(mesh: Bui1Mesh): number {
  return mesh.indexCount / 3
}

/** Parses building_triangle_ids.bin (uint32 per triangle, in BUI1 order). */
export function parseTriangleIds(buffer: ArrayBuffer, expectedCount: number): Uint32Array {
  if (buffer.byteLength !== expectedCount * 4) {
    throw new Error(`triangle ids: expected ${expectedCount * 4} bytes, got ${buffer.byteLength}`)
  }
  const ids = new Uint32Array(buffer)
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === 0) throw new Error(`triangle ids: zero id at ${i}`)
  }
  return ids
}
