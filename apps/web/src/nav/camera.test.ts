import { describe, expect, it } from 'vitest'
import { GridTransform, type SpatialConfig } from '../geo/grid'
import {
  MAX_PITCH_RAD,
  checkStep,
  clampPitch,
  normalizeYaw,
  streetEyeHeight,
  towerTopHeight,
} from './camera'

const config: SpatialConfig = {
  grid_rows: 40,
  grid_cols: 40,
  pixel_size_m: 10,
  utm_min_x: 1000,
  utm_max_x: 1400,
  utm_min_y: 1000,
  utm_max_y: 1400,
  origin_utm_x: 1200,
  origin_utm_y: 1200,
  z_base_msnm: 1750,
  bounds_wgs84: [-64.782, -21.588, -64.666, -21.48],
}
const grid = new GridTransform(config)

function flatDem(value = 1900): Float32Array {
  return new Float32Array(grid.cellCount).fill(value)
}

describe('camera heights', () => {
  it('computes the street eye height from the interpolated DEM', () => {
    expect(streetEyeHeight(flatDem(), grid, 1205, 1205)).toBeCloseTo(1900 - 1750 + 1.7, 6)
    expect(streetEyeHeight(flatDem(), grid, 0, 0)).toBeNull()
  })

  it('computes the tower-top antenna height from the DSM cell', () => {
    const dsm = flatDem(1900)
    dsm[grid.cellToIndex(7, 9)] = 1930
    expect(towerTopHeight(dsm, grid, 7, 9, 30)).toBeCloseTo(1930 - 1750 + 30, 6)
  })

  it('clamps pitch and wraps yaw', () => {
    expect(clampPitch(10)).toBe(MAX_PITCH_RAD)
    expect(clampPitch(-10)).toBe(-MAX_PITCH_RAD)
    const wrapped = normalizeYaw((3 * Math.PI) / 2)
    expect(wrapped).toBeCloseTo(-Math.PI / 2, 9)
    expect(normalizeYaw(-((3 * Math.PI) / 2))).toBeCloseTo(Math.PI / 2, 9)
  })
})

describe('checkStep', () => {
  it('accepts flat ground', () => {
    expect(checkStep(flatDem(), grid, 1205, 1205, 1215, 1205)).toEqual({ rejected: false, reason: null })
  })

  it('rejects a sustained steep slope', () => {
    // 10 m rise per 10 m cell -> 45 degrees.
    const dem = new Float32Array(grid.cellCount)
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) dem[grid.cellToIndex(row, col)] = 1900 + col * 10
    }
    const result = checkStep(dem, grid, grid.cellCenter(20, 10).x, grid.cellCenter(20, 10).y, grid.cellCenter(20, 12).x, grid.cellCenter(20, 12).y)
    expect(result.reason).toBe('slope')
  })

  it('rejects a discontinuity even when the endpoints are level', () => {
    const dem = flatDem()
    dem[grid.cellToIndex(20, 15)] = 1910 // a spike in the middle of the path
    const result = checkStep(dem, grid, grid.cellCenter(20, 10).x, grid.cellCenter(20, 10).y, grid.cellCenter(20, 20).x, grid.cellCenter(20, 20).y)
    expect(result.reason).toBe('jump')
  })

  it('rejects points outside the DEM domain', () => {
    expect(checkStep(flatDem(), grid, 1205, 1205, 0, 0).reason).toBe('outside')
  })
})
