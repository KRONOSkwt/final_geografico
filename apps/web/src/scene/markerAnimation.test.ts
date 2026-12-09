import { describe, expect, it } from 'vitest'
import { BOB_AMPLITUDE_M, bobOffset, pulseOpacity, pulseScale } from './markerAnimation'

describe('marker animation helpers', () => {
  it('bobs each marker within the configured amplitude', () => {
    for (let t = 0; t <= 4; t += 0.13) {
      expect(Math.abs(bobOffset(t))).toBeLessThanOrEqual(BOB_AMPLITUDE_M)
    }
    expect(bobOffset(0)).toBeCloseTo(0)
  })

  it('keeps the selected scale above the resting size and bounded', () => {
    for (let t = 0; t <= 4; t += 0.07) {
      const scale = pulseScale(t)
      expect(scale).toBeGreaterThanOrEqual(1)
      expect(scale).toBeLessThanOrEqual(1.15)
    }
  })

  it('keeps the pulse opacity inside the ring range', () => {
    for (let t = 0; t <= 4; t += 0.09) {
      const opacity = pulseOpacity(t)
      expect(opacity).toBeGreaterThanOrEqual(0.2)
      expect(opacity).toBeLessThanOrEqual(0.5)
    }
  })
})
