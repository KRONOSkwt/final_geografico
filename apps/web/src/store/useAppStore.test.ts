import { beforeEach, describe, expect, it } from 'vitest'
import type { TowerInput } from '../api/client'
import type { ViewshedMetrics } from '../api/protocol'
import { useAppStore } from './useAppStore'

const metrics: ViewshedMetrics = {
  area_covered_km2: 1,
  blind_area_km2: 143,
  coverage_pct: 0.7,
  redundancy_counts: { level_0: 0, level_1: 0, level_2: 0, level_3_plus: 0 },
  buildings_covered: 0,
  buildings_total: 0,
  buildings_pct: null,
  population_covered: 0,
  population_total: 0,
  population_pct: null,
  timing_ms: { compute: 0, metrics: 0 },
}

const tower: TowerInput = {
  id: 'tower-1', name: 'T', utm_x: 1, utm_y: 2, height_mast_m: 30, radius_max_m: 3500, height_rx_m: 2, active: true,
}

describe('useAppStore coverage ordering', () => {
  beforeEach(() => {
    useAppStore.setState({
      towers: [],
      coverage: { status: 'idle', mask: null, metrics: null, appliedRequestId: 0, error: null },
    })
  })

  it('only recolors with the latest accepted request', () => {
    const store = useAppStore.getState()
    store.applyCoverage(2, { metrics, mask: new Uint8Array([2]) })
    store.applyCoverage(1, { metrics, mask: new Uint8Array([1]) })
    expect(useAppStore.getState().coverage.appliedRequestId).toBe(2)
    expect(Array.from(useAppStore.getState().coverage.mask ?? [])).toEqual([2])
  })

  it('drops the previous mask when a new request starts', () => {
    const store = useAppStore.getState()
    store.applyCoverage(1, { metrics, mask: new Uint8Array([1]) })
    store.beginCoverageRequest()
    const coverage = useAppStore.getState().coverage
    expect(coverage.status).toBe('pending')
    expect(coverage.mask).toBeNull()
    expect(coverage.metrics).toBeNull()
  })

  it('upserts and removes towers', () => {
    const store = useAppStore.getState()
    store.upsertTower(tower)
    store.upsertTower({ ...tower, utm_x: 99 })
    expect(useAppStore.getState().towers).toHaveLength(1)
    expect(useAppStore.getState().towers[0].utm_x).toBe(99)
    store.removeTower('tower-1')
    expect(useAppStore.getState().towers).toHaveLength(0)
  })
})
