/**
 * Deterministic helpers for the floating place markers and the selected pulse
 * ring (docs/05 section 3.2). Pure so the animation stays unit-tested.
 */

export const BOB_AMPLITUDE_M = 4
export const BOB_SPEED = 1.6
export const PULSE_SPEED = 3
export const PULSE_SCALE_AMPLITUDE = 0.15
export const PULSE_OPACITY_MIN = 0.2
export const PULSE_OPACITY_MAX = 0.5

/** Vertical offset in metres: smooth, small, and bounded by BOB_AMPLITUDE_M. */
export function bobOffset(timeSeconds: number, phase = 0): number {
  return Math.sin(timeSeconds * BOB_SPEED + phase) * BOB_AMPLITUDE_M
}

/** Scale multiplier for the selected marker ring, between 1 and 1.15. */
export function pulseScale(timeSeconds: number): number {
  return 1 + PULSE_SCALE_AMPLITUDE * (0.5 + 0.5 * Math.sin(timeSeconds * PULSE_SPEED))
}

/** Opacity for the selected marker ring, between PULSE_OPACITY_MIN and MAX. */
export function pulseOpacity(timeSeconds: number): number {
  return PULSE_OPACITY_MIN + (PULSE_OPACITY_MAX - PULSE_OPACITY_MIN) * (0.5 + 0.5 * Math.sin(timeSeconds * PULSE_SPEED))
}
