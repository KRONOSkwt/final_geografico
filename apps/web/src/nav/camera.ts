/**
 * Local camera rules (docs/02 section 6.1). All values are in the metric local
 * grid space: X = x - origin_utm_x, Y = elevation - z_base_msnm, Z = origin_utm_y - y.
 */

import type { GridTransform } from '../geo/grid'

/** Street eye height above the interpolated DEM. */
export const EYE_HEIGHT_M = 1.7
/** Maximum walkable slope. */
export const MAX_SLOPE_DEG = 35
/** Maximum instantaneous DEM jump. */
export const MAX_STEP_JUMP_M = 0.3
/** Pitch clamp for first-person look. */
export const MAX_PITCH_RAD = (85 * Math.PI) / 180

const toRad = (deg: number) => (deg * Math.PI) / 180

/** Street eye Y from the interpolated DEM, or null outside the domain. */
export function streetEyeHeight(dem: ArrayLike<number>, grid: GridTransform, utmX: number, utmY: number): number | null {
  const elevation = grid.interpolate(dem, utmX, utmY)
  return elevation === null ? null : elevation - grid.zBase + EYE_HEIGHT_M
}

/** Tower-top antenna Y from the DSM cell plus the mast height. */
export function towerTopHeight(dsm: ArrayLike<number>, grid: GridTransform, row: number, col: number, mastM: number): number {
  return dsm[grid.cellToIndex(row, col)] - grid.zBase + mastM
}

/** Clamps pitch to the look limits. */
export function clampPitch(pitch: number): number {
  return Math.min(MAX_PITCH_RAD, Math.max(-MAX_PITCH_RAD, pitch))
}

/** Wraps yaw into [-PI, PI). */
export function normalizeYaw(yaw: number): number {
  const twoPi = Math.PI * 2
  let value = yaw % twoPi
  if (value >= Math.PI) value -= twoPi
  if (value < -Math.PI) value += twoPi
  return value
}

export type StepCheck = { rejected: boolean; reason: 'slope' | 'jump' | 'outside' | null }

/**
 * Checks one walking step against the DEM: rejects out-of-domain points, DEM
 * jumps above 0.30 m and slopes above 35 degrees. The step is sub-sampled at
 * <= 0.5 m so a jump means a real discontinuity, not a long ramp.
 */
export function checkStep(dem: ArrayLike<number>, grid: GridTransform, fromX: number, fromY: number, toX: number, toY: number): StepCheck {
  const distance = Math.hypot(toX - fromX, toY - fromY)
  if (distance === 0) return { rejected: false, reason: null }

  const startZ = grid.interpolate(dem, fromX, fromY)
  const endZ = grid.interpolate(dem, toX, toY)
  if (startZ === null || endZ === null) return { rejected: true, reason: 'outside' }

  // Sustained slope over the whole requested step.
  if (Math.atan2(Math.abs(endZ - startZ), distance) > toRad(MAX_SLOPE_DEG)) {
    return { rejected: true, reason: 'slope' }
  }

  // Discontinuities: sub-sample at <= 0.5 m and reject any jump above 0.30 m.
  const segments = Math.max(1, Math.ceil(distance / 0.5))
  let prevZ = startZ
  for (let i = 1; i <= segments; i++) {
    const t = i / segments
    const z = grid.interpolate(dem, fromX + (toX - fromX) * t, fromY + (toY - fromY) * t)
    if (z === null) return { rejected: true, reason: 'outside' }
    if (Math.abs(z - prevZ) > MAX_STEP_JUMP_M) return { rejected: true, reason: 'jump' }
    prevZ = z
  }
  return { rejected: false, reason: null }
}
