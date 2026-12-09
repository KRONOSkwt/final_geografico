/**
 * Canonical grid transforms (docs/04 section 1.1) for the web client.
 *
 * Scene local space: X = x - origin_utm_x (east), Y = elevation - z_base_msnm,
 * Z = origin_utm_y - y (south), so -Z points north.
 */

export type SpatialConfig = {
  grid_rows: number
  grid_cols: number
  pixel_size_m: number
  utm_min_x: number
  utm_max_x: number
  utm_min_y: number
  utm_max_y: number
  origin_utm_x: number
  origin_utm_y: number
  z_base_msnm: number
  bounds_wgs84: [number, number, number, number]
  solar_reference?: { lat: number; lon: number }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Validates the shape of `spatial_config.json` before it is trusted. */
export function isSpatialConfig(value: unknown): value is SpatialConfig {
  if (typeof value !== 'object' || value === null) return false
  const fields = value as Record<string, unknown>
  if (!Number.isInteger(fields.grid_rows) || !Number.isInteger(fields.grid_cols)) return false
  if ((fields.grid_rows as number) <= 0 || (fields.grid_cols as number) <= 0) return false
  for (const key of ['pixel_size_m', 'utm_min_x', 'utm_max_x', 'utm_min_y', 'utm_max_y', 'origin_utm_x', 'origin_utm_y', 'z_base_msnm']) {
    if (!isFiniteNumber(fields[key])) return false
  }
  const bounds = fields.bounds_wgs84
  return Array.isArray(bounds) && bounds.length === 4 && bounds.every(isFiniteNumber)
}

export type Cell = { row: number; col: number }

/** GridTransform converts between UTM, grid cells, scene local space and UV. */
export class GridTransform {
  readonly rows: number
  readonly cols: number
  readonly pixel: number
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
  readonly originX: number
  readonly originY: number
  readonly zBase: number

  constructor(config: SpatialConfig) {
    this.rows = config.grid_rows
    this.cols = config.grid_cols
    this.pixel = config.pixel_size_m
    this.minX = config.utm_min_x
    this.maxX = config.utm_max_x
    this.minY = config.utm_min_y
    this.maxY = config.utm_max_y
    this.originX = config.origin_utm_x
    this.originY = config.origin_utm_y
    this.zBase = config.z_base_msnm
    const tolerance = 1e-3
    if (Math.abs(this.maxX - (this.minX + this.cols * this.pixel)) > tolerance) {
      throw new Error('spatial_config: utm_max_x is inconsistent with the grid')
    }
    if (Math.abs(this.maxY - (this.minY + this.rows * this.pixel)) > tolerance) {
      throw new Error('spatial_config: utm_max_y is inconsistent with the grid')
    }
  }

  get cellCount(): number {
    return this.rows * this.cols
  }

  /** UTM center of a cell. */
  cellCenter(row: number, col: number): { x: number; y: number } {
    return { x: this.minX + (col + 0.5) * this.pixel, y: this.maxY - (row + 0.5) * this.pixel }
  }

  /** Maps UTM to a cell using the half-open domain rules; null when outside. */
  utmToCell(x: number, y: number): Cell | null {
    if (x < this.minX || x >= this.maxX || y <= this.minY || y > this.maxY) return null
    const col = Math.floor((x - this.minX) / this.pixel)
    const row = Math.floor((this.maxY - y) / this.pixel)
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return null
    return { row, col }
  }

  /** Row-major linear index. */
  cellToIndex(row: number, col: number): number {
    return row * this.cols + col
  }

  /** Inverse of cellToIndex. */
  indexToCell(index: number): Cell {
    if (!Number.isInteger(index) || index < 0 || index >= this.cellCount) {
      throw new RangeError(`cell index ${index} outside [0,${this.cellCount})`)
    }
    return { row: Math.floor(index / this.cols), col: index % this.cols }
  }

  /** Scene local coordinates for a UTM point at a given elevation. */
  utmToLocal(x: number, y: number, elevationMsnm: number): { x: number; y: number; z: number } {
    return { x: x - this.originX, y: elevationMsnm - this.zBase, z: this.originY - y }
  }

  /** Continuous UV over the grid from scene local X/Z. */
  localToUv(x: number, z: number): { u: number; v: number } {
    const widthM = this.cols * this.pixel
    const heightM = this.rows * this.pixel
    return { u: (x - (this.minX - this.originX)) / widthM, v: (z - (this.originY - this.maxY)) / heightM }
  }

  /** Texel-center UV of a cell for a flipY=false data texture (north = smallest v). */
  maskUv(row: number, col: number): { u: number; v: number } {
    return { u: (col + 0.5) / this.cols, v: (row + 0.5) / this.rows }
  }

  /** Texel-center UV of a cell for a regular image texture (north = largest v). */
  imageUv(row: number, col: number): { u: number; v: number } {
    return { u: (col + 0.5) / this.cols, v: 1 - (row + 0.5) / this.rows }
  }

  /** Bilinear sample of a per-cell grid at a UTM point; null outside the domain. */
  interpolate(values: ArrayLike<number>, x: number, y: number): number | null {
    if (values.length !== this.cellCount) throw new Error('interpolate: value count does not match the grid')
    if (!this.utmToCell(x, y)) return null
    const u = (x - this.minX) / this.pixel - 0.5
    const v = (this.maxY - y) / this.pixel - 0.5
    const c0 = Math.floor(u)
    const r0 = Math.floor(v)
    const fx = u - c0
    const fy = v - r0
    const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max)
    const r1 = clamp(r0 + 1, this.rows - 1)
    const c1 = clamp(c0 + 1, this.cols - 1)
    const rr0 = clamp(r0, this.rows - 1)
    const cc0 = clamp(c0, this.cols - 1)
    const z00 = values[this.cellToIndex(rr0, cc0)]
    const z01 = values[this.cellToIndex(rr0, c1)]
    const z10 = values[this.cellToIndex(r1, cc0)]
    const z11 = values[this.cellToIndex(r1, c1)]
    const top = z00 * (1 - fx) + z01 * fx
    const bottom = z10 * (1 - fx) + z11 * fx
    return top * (1 - fy) + bottom * fy
  }
}

/**
 * Shader parity: the mask shader multiplies the normalized red channel by 255
 * and rounds it. Classes collapse 3-5 into one bucket.
 */
export function coverageClass(byte: number): 0 | 1 | 2 | 3 {
  if (byte <= 0) return 0
  if (byte === 1) return 1
  if (byte === 2) return 2
  return 3
}

/** Coverage class from a sampled normalized red channel (0..1). */
export function coverageClassFromRed(red: number): 0 | 1 | 2 | 3 {
  const byte = Math.round(red * 255)
  return coverageClass(byte)
}
