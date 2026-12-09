/** Pure SVG plot builder for the A->B profile. */

import type { ProfileSample } from '../api/client'

export type PlotLayout = { width: number; height: number; padding: number }

export type ProfilePlot = {
  dem: string
  dsm: string
  ray: string
  distMax: number
  zMin: number
  zMax: number
}

const fmt = (value: number) => value.toFixed(2)

/** X coordinate of a distance inside the plot box. */
export function plotX(dist: number, distMax: number, layout: PlotLayout): number {
  return layout.padding + (dist / (distMax || 1)) * (layout.width - 2 * layout.padding)
}

export function buildProfilePlot(samples: ProfileSample[], layout: PlotLayout): ProfilePlot | null {
  if (samples.length === 0) return null
  const { width, height, padding } = layout
  const distMax = samples[samples.length - 1].dist_m || 1
  let zMin = Infinity
  let zMax = -Infinity
  for (const sample of samples) {
    for (const value of [sample.dem_z, sample.dsm_z, sample.ray_z]) {
      if (value < zMin) zMin = value
      if (value > zMax) zMax = value
    }
  }
  const zSpan = zMax - zMin || 1
  const x = (dist: number) => padding + (dist / distMax) * (width - 2 * padding)
  const y = (z: number) => height - padding - ((z - zMin) / zSpan) * (height - 2 * padding)
  const line = (pick: (sample: ProfileSample) => number) =>
    samples.map((sample) => `${fmt(x(sample.dist_m))},${fmt(y(pick(sample)))}`).join(' ')
  return {
    dem: line((s) => s.dem_z),
    dsm: line((s) => s.dsm_z),
    ray: line((s) => s.ray_z),
    distMax,
    zMin,
    zMax,
  }
}
