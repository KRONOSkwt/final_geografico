/**
 * Reprojects the accepted UTM coverage mask into the Leaflet overlay raster with
 * nearest-neighbour categorical sampling (docs/02 section 6.1): each image pixel
 * is converted from Web Mercator to WGS84 to UTM and samples its grid cell. The
 * matrix is never stretched onto the bbox.
 */

import { coverageClass, type GridTransform } from '../geo/grid'
import { forwardUtm } from '../geo/utm'

export type CoverageImage = { width: number; height: number; data: Uint8ClampedArray }

const EARTH_RADIUS = 6378137

function mercator(lon: number, lat: number): { x: number; y: number } {
  const lonRad = (lon * Math.PI) / 180
  const latRad = (lat * Math.PI) / 180
  return { x: EARTH_RADIUS * lonRad, y: EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + latRad / 2)) }
}

function unmercator(x: number, y: number): { lon: number; lat: number } {
  return {
    lon: ((x / EARTH_RADIUS) * 180) / Math.PI,
    lat: ((2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) * 180) / Math.PI,
  }
}

const CLASS_RGBA: Record<number, readonly [number, number, number, number]> = {
  1: [64, 153, 255, 170],
  2: [51, 230, 115, 170],
  3: [255, 191, 26, 170],
}

export function renderCoverageImage(
  grid: GridTransform,
  bounds: readonly [number, number, number, number],
  mask: Uint8Array,
  size = 512,
): CoverageImage {
  if (mask.length !== grid.cellCount) {
    throw new Error(`coverage: expected ${grid.cellCount} mask bytes, got ${mask.length}`)
  }
  const [minLon, minLat, maxLon, maxLat] = bounds
  const southWest = mercator(minLon, minLat)
  const northEast = mercator(maxLon, maxLat)
  const data = new Uint8ClampedArray(size * size * 4)

  for (let py = 0; py < size; py++) {
    // Image row 0 is the north edge (Leaflet imageOverlay orientation).
    const mercY = northEast.y - ((py + 0.5) / size) * (northEast.y - southWest.y)
    for (let px = 0; px < size; px++) {
      const mercX = southWest.x + ((px + 0.5) / size) * (northEast.x - southWest.x)
      const { lon, lat } = unmercator(mercX, mercY)
      const { x, y } = forwardUtm(lon, lat)
      const cell = grid.utmToCell(x, y)
      if (!cell) continue
      const rgba = CLASS_RGBA[coverageClass(mask[grid.cellToIndex(cell.row, cell.col)])]
      if (!rgba) continue
      data.set(rgba, (py * size + px) * 4)
    }
  }
  return { width: size, height: size, data }
}
