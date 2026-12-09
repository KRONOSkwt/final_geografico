import { describe, expect, it } from 'vitest'
import { parseBui1, parseFloat32Grid, parseTriangleIds, triangleCount } from './binary'

type Bui1Parts = {
  positions: number[]
  normals: number[]
  uvGrid: number[]
  indices: number[]
  buildingCount?: number
}

function buildBui1(parts: Bui1Parts): ArrayBuffer {
  const vertexCount = parts.positions.length / 3
  const indexCount = parts.indices.length
  const buffer = new ArrayBuffer(16 + 32 * vertexCount + 4 * indexCount)
  const view = new DataView(buffer)
  new Uint8Array(buffer).set(new TextEncoder().encode('BUI1'), 0)
  view.setUint32(4, vertexCount, true)
  view.setUint32(8, indexCount, true)
  view.setUint32(12, parts.buildingCount ?? 1, true)
  new Float32Array(buffer, 16, vertexCount * 3).set(parts.positions)
  new Float32Array(buffer, 16 + vertexCount * 12, vertexCount * 3).set(parts.normals)
  new Float32Array(buffer, 16 + vertexCount * 24, vertexCount * 2).set(parts.uvGrid)
  new Uint32Array(buffer, 16 + vertexCount * 32, indexCount).set(parts.indices)
  return buffer
}

const validParts: Bui1Parts = {
  positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
  normals: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  uvGrid: [0, 0, 1, 0, 1, 1, 0, 1],
  indices: [0, 1, 2, 0, 2, 3],
}

describe('parseBui1', () => {
  it('parses a valid mesh', () => {
    const mesh = parseBui1(buildBui1({ ...validParts, buildingCount: 7 }))
    expect(mesh.vertexCount).toBe(4)
    expect(mesh.indexCount).toBe(6)
    expect(mesh.buildingCount).toBe(7)
    expect(Array.from(mesh.indices)).toEqual([0, 1, 2, 0, 2, 3])
    expect(mesh.uvGrid[3]).toBe(0)
  })

  it('rejects corrupt meshes', () => {
    const badMagic = buildBui1(validParts)
    new Uint8Array(badMagic)[0] = 0x58
    const truncated = buildBui1(validParts).slice(0, 40)
    const cases: Array<[string, ArrayBuffer]> = [
      ['bad magic', badMagic],
      ['truncated', truncated],
      ['index count not divisible by 3', buildBui1({ ...validParts, indices: [0, 1, 2, 0] })],
      ['uv out of range', buildBui1({ ...validParts, uvGrid: [0, 0, 1.5, 0, 1, 1, 0, 1] })],
      ['index out of range', buildBui1({ ...validParts, indices: [0, 1, 9, 0, 2, 3] })],
      ['non-finite position', buildBui1({ ...validParts, positions: [0, 0, 0, Number.NaN, 0, 0, 1, 1, 0, 0, 1, 0] })],
    ]
    for (const [name, buffer] of cases) {
      expect(() => parseBui1(buffer), name).toThrow()
    }
  })
})

describe('parseFloat32Grid', () => {
  it('accepts a valid grid and rejects wrong sizes or non-finite values', () => {
    const valid = new Float32Array([1, 2, 3, 4]).buffer
    expect(Array.from(parseFloat32Grid(valid, 4, 'dem.bin'))).toEqual([1, 2, 3, 4])
    expect(() => parseFloat32Grid(valid, 5, 'dem.bin')).toThrow(/expected 20 bytes/)
    expect(() => parseFloat32Grid(new Float32Array([1, Number.NaN]).buffer, 2, 'dem.bin')).toThrow(/non-finite/)
  })
})

describe('triangleCount', () => {
  it('converts header index values to triangles for the triangle-id file', () => {
    // 6 index values describe 2 triangles; building_triangle_ids.bin has one id per triangle.
    const mesh = parseBui1(buildBui1(validParts))
    expect(mesh.indexCount).toBe(6)
    expect(triangleCount(mesh)).toBe(2)
    expect(Array.from(parseTriangleIds(new Uint32Array([1, 2]).buffer, triangleCount(mesh)))).toEqual([1, 2])
    expect(() => parseTriangleIds(new Uint32Array([1, 2]).buffer, mesh.indexCount)).toThrow()
  })
})

describe('parseTriangleIds', () => {
  it('validates length and positive ids', () => {
    expect(Array.from(parseTriangleIds(new Uint32Array([1, 2]).buffer, 2))).toEqual([1, 2])
    expect(() => parseTriangleIds(new Uint32Array([1]).buffer, 2)).toThrow()
    expect(() => parseTriangleIds(new Uint32Array([1, 0]).buffer, 2)).toThrow(/zero id/)
  })
})
