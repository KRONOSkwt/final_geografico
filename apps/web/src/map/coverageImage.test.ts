import { describe, expect, it } from 'vitest'
import { GridTransform, type SpatialConfig } from '../geo/grid'
import { inverseUtm } from '../geo/utm'
import { renderCoverageImage } from './coverageImage'

const config: SpatialConfig = {
  grid_rows: 10,
  grid_cols: 10,
  pixel_size_m: 100,
  utm_min_x: 320000,
  utm_max_x: 321000,
  utm_min_y: 7617000,
  utm_max_y: 7618000,
  origin_utm_x: 320500,
  origin_utm_y: 7617500,
  z_base_msnm: 1750,
  bounds_wgs84: [-64.782, -21.588, -64.666, -21.48],
}
const grid = new GridTransform(config)
const southWest = inverseUtm(config.utm_min_x, config.utm_min_y)
const northEast = inverseUtm(config.utm_max_x, config.utm_max_y)
const bounds = [southWest.lon, southWest.lat, northEast.lon, northEast.lat] as const

describe('renderCoverageImage', () => {
  it('samples the mask by cell and keeps zero coverage transparent', () => {
    const mask = new Uint8Array(grid.cellCount)
    mask[grid.cellToIndex(1, 1)] = 2 // north-west corner cell

    const image = renderCoverageImage(grid, bounds, mask, 16)
    expect(image.width).toBe(16)
    const colored: Array<{ row: number; col: number; rgba: number[] }> = []
    for (let row = 0; row < 16; row++) {
      for (let col = 0; col < 16; col++) {
        const offset = (row * 16 + col) * 4
        if (image.data[offset + 3] > 0) colored.push({ row, col, rgba: Array.from(image.data.slice(offset, offset + 4)) })
      }
    }
    expect(colored.length).toBeGreaterThan(0)
    // North-west cell -> upper-left region of the image.
    for (const pixel of colored) {
      expect(pixel.row).toBeLessThan(8)
      expect(pixel.col).toBeLessThan(8)
      expect(pixel.rgba.slice(0, 3)).toEqual([51, 230, 115])
    }

    const empty = renderCoverageImage(grid, bounds, new Uint8Array(grid.cellCount), 16)
    expect(empty.data.every((value) => value === 0)).toBe(true)
  })

  it('rejects a mask of the wrong size', () => {
    expect(() => renderCoverageImage(grid, bounds, new Uint8Array(4), 8)).toThrow()
  })
})
