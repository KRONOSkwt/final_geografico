import { describe, expect, it } from 'vitest'
import type { ViewshedMetrics } from '../api/protocol'
import { compareMetrics } from './scenarios'

const base: ViewshedMetrics = {
  area_covered_km2: 10,
  blind_area_km2: 134,
  coverage_pct: 6.94,
  redundancy_counts: { level_0: 0, level_1: 0, level_2: 0, level_3_plus: 0 },
  buildings_covered: 100,
  buildings_total: 672,
  buildings_pct: 14.88,
  population_covered: 1000,
  population_total: 216919.8,
  population_pct: 0.46,
  timing_ms: { compute: 1, metrics: 1 },
}

describe('compareMetrics', () => {
  it('reports both scenarios and the signed delta', () => {
    const rows = compareMetrics(base, { ...base, area_covered_km2: 12.5, buildings_covered: 90 })
    const area = rows.find((row) => row.label === 'Área')!
    expect(area.a).toBe('10.000 km²')
    expect(area.b).toBe('12.500 km²')
    expect(area.delta).toBe('+2.500 km²')
    const buildings = rows.find((row) => row.label === 'Edificios')!
    expect(buildings.delta).toBe('-10')
  })

  it('shows n/a for a null percentage', () => {
    const rows = compareMetrics({ ...base, coverage_pct: null }, base)
    expect(rows.find((row) => row.label === 'Cobertura')!.a).toBe('n/d')
  })
})
