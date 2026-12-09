import { describe, expect, it } from 'vitest'
import { GridTransform, type SpatialConfig } from '../geo/grid'
import { buildTerrainGeometry } from './terrainGeometry'

const config: SpatialConfig = {
  grid_rows: 2,
  grid_cols: 3,
  pixel_size_m: 10,
  utm_min_x: 1000,
  utm_max_x: 1030,
  utm_min_y: 1000,
  utm_max_y: 1020,
  origin_utm_x: 1015,
  origin_utm_y: 1010,
  z_base_msnm: 1750,
  bounds_wgs84: [-64.782, -21.588, -64.666, -21.48],
}

describe('buildTerrainGeometry', () => {
  it('builds one vertex per cell with local positions and both UV sets', () => {
    const grid = new GridTransform(config)
    const dem = new Float32Array([1750, 1751, 1752, 1760, 1761, 1762])
    const data = buildTerrainGeometry(grid, dem)

    expect(data.positions.length).toBe(6 * 3)
    expect(data.indices.length).toBe(2 * 1 * 6)

    // First vertex: north-west cell center at (1005, 1015) -> local (-10, 0, -5).
    expect(data.positions[0]).toBeCloseTo(-10, 6)
    expect(data.positions[1]).toBeCloseTo(0, 6)
    expect(data.positions[2]).toBeCloseTo(-5, 6)
    // Last vertex: south-east -> local (+10, 12, +5).
    const last = 5 * 3
    expect(data.positions[last]).toBeCloseTo(10, 6)
    expect(data.positions[last + 1]).toBeCloseTo(12, 6)
    expect(data.positions[last + 2]).toBeCloseTo(5, 6)

    // Image UV v decreases southward; mask UV v increases southward.
    expect(data.uvs[1]).toBeGreaterThan(data.uvs[2 * 3 + 1])
    expect(data.maskUvs[1]).toBeLessThan(data.maskUvs[2 * 3 + 1])
    for (const value of [...data.uvs, ...data.maskUvs]) {
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThanOrEqual(1)
    }
    for (const index of data.indices) expect(index).toBeLessThan(6)
  })

  it('rejects a DEM with the wrong cell count', () => {
    const grid = new GridTransform(config)
    expect(() => buildTerrainGeometry(grid, new Float32Array(5))).toThrow(/expected 6/)
  })
})
