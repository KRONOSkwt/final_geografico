import { describe, expect, it } from 'vitest'
import { forwardUtm, inverseUtm } from './utm'

describe('UTM 20S', () => {
  it('matches the published origin from spatial_config.json', () => {
    const { x, y } = forwardUtm(-64.7343, -21.5339)
    expect(Math.abs(x - 320384.8353)).toBeLessThan(0.5)
    expect(Math.abs(y - 7617764.3144)).toBeLessThan(0.5)
  })

  it('round-trips WGS84 points', () => {
    const points = [
      [-64.7343, -21.5339],
      [-64.782, -21.588],
      [-64.666, -21.48],
    ] as const
    for (const [lon, lat] of points) {
      const { x, y } = forwardUtm(lon, lat)
      const back = inverseUtm(x, y)
      expect(back.lon).toBeCloseTo(lon, 9)
      expect(back.lat).toBeCloseTo(lat, 9)
    }
  })
})
