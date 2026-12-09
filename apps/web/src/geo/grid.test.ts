import { describe, expect, it } from 'vitest'
import { GridTransform, coverageClass, coverageClassFromRed, isSpatialConfig, type SpatialConfig } from './grid'

// Same asymmetric reference grid as the ETL and Go contract tests.
const config: SpatialConfig = {
  grid_rows: 960,
  grid_cols: 960,
  pixel_size_m: 12.5,
  utm_min_x: 321234.5 - 6000,
  utm_max_x: 321234.5 + 6000,
  utm_min_y: 7654321.25 - 6000,
  utm_max_y: 7654321.25 + 6000,
  origin_utm_x: 321234.5,
  origin_utm_y: 7654321.25,
  z_base_msnm: 1800,
  bounds_wgs84: [-64.782, -21.588, -64.666, -21.48],
}

const grid = new GridTransform(config)

describe('GridTransform', () => {
  it('round-trips the four corners, the four edges and interior limits', () => {
    const points = [
      [0, 0],
      [0, 959],
      [959, 0],
      [959, 959],
      [0, 480],
      [959, 480],
      [480, 0],
      [480, 959],
      [480, 480],
      [2, 7],
    ] as const
    for (const [row, col] of points) {
      const { x, y } = grid.cellCenter(row, col)
      expect(grid.utmToCell(x, y)).toEqual({ row, col })
      expect(grid.indexToCell(grid.cellToIndex(row, col))).toEqual({ row, col })
    }
  })

  it('applies the half-open domain rules', () => {
    const { y } = grid.cellCenter(480, 480)
    const { x } = grid.cellCenter(480, 480)
    expect(grid.utmToCell(grid.maxX, y)).toBeNull()
    expect(grid.utmToCell(grid.maxX - 1e-6, y)).not.toBeNull()
    expect(grid.utmToCell(x, grid.minY)).toBeNull()
    expect(grid.utmToCell(x, grid.minY + 1e-6)).not.toBeNull()
    expect(grid.utmToCell(grid.minX, grid.maxY)).not.toBeNull()
    expect(grid.utmToCell(0, 0)).toBeNull()
  })

  it('maps scene local coordinates to UV from the grid limits', () => {
    const { x, y } = grid.cellCenter(123, 456)
    const local = grid.utmToLocal(x, y, 1900)
    expect(local.x).toBeCloseTo(x - config.origin_utm_x, 9)
    expect(local.y).toBeCloseTo(100, 9)
    expect(local.z).toBeCloseTo(config.origin_utm_y - y, 9)
    const { u, v } = grid.localToUv(local.x, local.z)
    expect(u).toBeCloseTo((456 + 0.5) / 960, 9)
    expect(v).toBeCloseTo((123 + 0.5) / 960, 9)
  })

  it('flips the mask UV against the image UV', () => {
    const mask = grid.maskUv(0, 0)
    const image = grid.imageUv(0, 0)
    expect(mask.v).toBeLessThan(0.5)
    expect(image.v).toBeGreaterThan(0.5)
    expect(mask.u).toBeCloseTo(image.u, 12)
  })

  it('interpolates a per-cell grid bilinearly and rejects outside points', () => {
    const values = new Float32Array(grid.cellCount).fill(10)
    values[grid.cellToIndex(480, 480)] = 20
    const { x, y } = grid.cellCenter(480, 480)
    expect(grid.interpolate(values, x, y)).toBeCloseTo(20, 6)
    expect(grid.interpolate(values, 0, 0)).toBeNull()
    expect(() => grid.interpolate(new Float32Array(4), x, y)).toThrow()
  })

  it('rejects an inconsistent spatial config', () => {
    expect(isSpatialConfig(config)).toBe(true)
    expect(isSpatialConfig({ ...config, grid_rows: 0 })).toBe(false)
    expect(isSpatialConfig({ ...config, pixel_size_m: Number.NaN })).toBe(false)
    expect(isSpatialConfig({ ...config, bounds_wgs84: [1, 2, 3] })).toBe(false)
    expect(() => new GridTransform({ ...config, utm_max_x: config.utm_max_x + 100 })).toThrow()
  })
})

describe('coverage classes', () => {
  it('maps every byte 0..5 and collapses 3-5', () => {
    expect([0, 1, 2, 3, 4, 5].map(coverageClass)).toEqual([0, 1, 2, 3, 3, 3])
  })

  it('rounds the normalized red channel exactly like the shader', () => {
    // Rounding frontier: 0.49/255 -> 0, 0.51/255 -> 1.
    expect(coverageClassFromRed(0.49 / 255)).toBe(0)
    expect(coverageClassFromRed(0.51 / 255)).toBe(1)
    // 0/5 frontier: the maximum class is reached and saturates.
    expect(coverageClassFromRed(4.5 / 255)).toBe(3)
    expect(coverageClassFromRed(5 / 255)).toBe(3)
    expect(coverageClassFromRed(1)).toBe(3)
  })
})
