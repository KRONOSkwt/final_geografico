/** Coverage metrics of the latest accepted VSH1 response. */

import { useAppStore } from '../store/useAppStore'

export function MetricsPanel() {
  const coverage = useAppStore((state) => state.coverage)
  const metrics = coverage.metrics

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Métricas de cobertura">
      <h2 className="font-medium">Cobertura</h2>
      {coverage.status === 'idle' && <p className="mt-1 text-slate-400">Aún no se calculó la cobertura.</p>}
      {coverage.status === 'pending' && <p className="mt-1 text-slate-400">Cobertura pendiente…</p>}
      {coverage.status === 'error' && <p className="mt-1 text-red-400">{coverage.error}</p>}
      {metrics && (
        <>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-slate-400">Área</dt>
            <dd>{metrics.area_covered_km2.toFixed(3)} km²</dd>
            <dt className="text-slate-400">Cobertura</dt>
            <dd>{metrics.coverage_pct === null ? 'n/d' : `${metrics.coverage_pct.toFixed(2)}%`}</dd>
            <dt className="text-slate-400">Edificios</dt>
            <dd>
              {metrics.buildings_covered}/{metrics.buildings_total}
              {metrics.buildings_pct !== null && ` (${metrics.buildings_pct.toFixed(1)}%)`}
            </dd>
            <dt className="text-slate-400">Población</dt>
            <dd>
              {metrics.population_covered.toFixed(0)}/{metrics.population_total.toFixed(0)}
            </dd>
            <dt className="text-slate-400">Redundancia</dt>
            <dd>
              1:{metrics.redundancy_counts.level_1} · 2:{metrics.redundancy_counts.level_2} · 3+:{metrics.redundancy_counts.level_3_plus}
            </dd>
            <dt className="text-slate-400">Cómputo</dt>
            <dd>{metrics.timing_ms.compute.toFixed(0)} ms</dd>
          </dl>
          <div className="mt-2 flex flex-wrap gap-3 text-xs">
            <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#4099ff]" />1 torre</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#33e673]" />2 torres</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-[#ffbf1a]" />3-5 torres</span>
          </div>
        </>
      )}
    </section>
  )
}
