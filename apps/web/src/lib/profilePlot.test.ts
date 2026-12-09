import { describe, expect, it } from 'vitest'
import { buildProfilePlot } from './profilePlot'

const samples = [
  { dist_m: 0, dem_z: 100, dsm_z: 110, ray_z: 130 },
  { dist_m: 50, dem_z: 102, dsm_z: 112, ray_z: 128 },
  { dist_m: 100, dem_z: 104, dsm_z: 114, ray_z: 126 },
]

describe('buildProfilePlot', () => {
  it('normalizes every series into the plot box', () => {
    const plot = buildProfilePlot(samples, { width: 320, height: 140, padding: 10 })
    expect(plot).not.toBeNull()
    expect(plot!.distMax).toBe(100)
    expect(plot!.zMin).toBe(100)
    expect(plot!.zMax).toBe(130)
    const rays = plot!.ray.split(' ')
    expect(rays).toHaveLength(3)
    // First ray point starts at the left padding and the highest z is at the top.
    expect(rays[0]).toBe('10.00,10.00')
    // Last ray point ends at the right padding.
    const last = rays[2].split(',').map(Number)
    expect(last[0]).toBeCloseTo(310, 6)
    // The ray goes down while the DEM goes up.
    expect(Number(rays[2].split(',')[1])).toBeGreaterThan(Number(rays[0].split(',')[1]))
    expect(Number(plot!.dem.split(' ')[2].split(',')[1])).toBeLessThan(Number(plot!.dem.split(' ')[0].split(',')[1]))
  })

  it('returns null for an empty sample list', () => {
    expect(buildProfilePlot([], { width: 10, height: 10, padding: 1 })).toBeNull()
  })
})
