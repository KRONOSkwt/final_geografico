/** Pure helpers to compare two saved scenarios by their metrics. */

import type { ViewshedMetrics } from '../api/protocol'

export type CompareRow = { label: string; a: string; b: string; delta: string }

const km = (value: number) => `${value.toFixed(3)} km²`
const pct = (value: number | null) => (value === null ? 'n/d' : `${value.toFixed(2)}%`)
const count = (value: number) => value.toFixed(0)

function delta(a: number, b: number, format: (value: number) => string): string {
  const difference = b - a
  return `${difference >= 0 ? '+' : ''}${format(difference)}`
}

export function compareMetrics(a: ViewshedMetrics, b: ViewshedMetrics): CompareRow[] {
  return [
    { label: 'Área', a: km(a.area_covered_km2), b: km(b.area_covered_km2), delta: delta(a.area_covered_km2, b.area_covered_km2, km) },
    { label: 'Cobertura', a: pct(a.coverage_pct), b: pct(b.coverage_pct), delta: '—' },
    { label: 'Edificios', a: count(a.buildings_covered), b: count(b.buildings_covered), delta: delta(a.buildings_covered, b.buildings_covered, count) },
    { label: 'Población', a: count(a.population_covered), b: count(b.population_covered), delta: delta(a.population_covered, b.population_covered, count) },
  ]
}
