/** Save, load, delete and compare scenarios (saving works while a query is pending). */

import { useCallback, useEffect, useState } from 'react'
import { createScenario, deleteScenario, fetchScenarios, type Scenario } from '../api/client'
import { useCoverageRequest } from '../hooks/useCoverageRequest'
import { compareMetrics } from '../lib/scenarios'
import { useAppStore } from '../store/useAppStore'

export function ScenarioPanel() {
  const towers = useAppStore((state) => state.towers)
  const curvature = useAppStore((state) => state.curvature)
  const scenarios = useAppStore((state) => state.scenarios)
  const setScenarios = useAppStore((state) => state.setScenarios)
  const compareIds = useAppStore((state) => state.compareIds)
  const setCompareId = useAppStore((state) => state.setCompareId)
  const requestCoverage = useCoverageRequest()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(
    async (signal?: AbortSignal) => {
      try {
        setScenarios(await fetchScenarios(signal))
      } catch {
        // The list is best effort; the next save retries.
      }
    },
    [setScenarios],
  )

  useEffect(() => {
    const controller = new AbortController()
    void reload(controller.signal)
    return () => controller.abort()
  }, [reload])

  const save = async () => {
    if (!name.trim() || towers.length === 0) return
    setBusy(true)
    setError(null)
    try {
      await createScenario({ name: name.trim(), description: '', earth_curvature: curvature, towers })
      setName('')
      await reload()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el escenario.')
    } finally {
      setBusy(false)
    }
  }

  const load = (scenario: Scenario) => {
    useAppStore.setState({
      towers: scenario.towers,
      curvature: scenario.earth_curvature,
      activeTowerId: scenario.towers[0]?.id ?? null,
    })
    void requestCoverage(scenario.towers, scenario.earth_curvature)
  }

  const remove = async (id: string) => {
    try {
      await deleteScenario(id)
      await reload()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo eliminar el escenario.')
    }
  }

  const pair = scenarios.filter((scenario) => compareIds.includes(scenario.id)).slice(0, 2)
  const comparison =
    pair.length === 2 && pair[0].metrics_summary && pair[1].metrics_summary
      ? compareMetrics(pair[0].metrics_summary, pair[1].metrics_summary)
      : null

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Escenarios">
      <h2 className="font-medium">Escenarios</h2>
      <div className="mt-2 flex gap-1">
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Nombre del escenario"
          className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || !name.trim() || towers.length === 0}
          className="rounded bg-orange-600 px-2 py-1 text-xs text-white hover:bg-orange-500 disabled:bg-slate-700 disabled:text-slate-400"
        >
          {busy ? '…' : 'Guardar'}
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}

      <ul className="mt-2 max-h-40 overflow-y-auto text-xs">
        {scenarios.map((scenario) => (
          <li key={scenario.id} className="flex items-center gap-1 py-0.5">
            <span className="min-w-0 flex-1 truncate" title={scenario.name}>{scenario.name}</span>
            <label className="flex items-center gap-0.5 text-[10px] text-slate-400">
              <input
                type="checkbox"
                checked={compareIds.includes(scenario.id)}
                onChange={(event) => {
                  if (event.target.checked) {
                    const free: 0 | 1 = compareIds[0] === null ? 0 : 1
                    setCompareId(free, scenario.id)
                  } else {
                    setCompareId(compareIds[0] === scenario.id ? 0 : 1, null)
                  }
                }}
              />
              cmp
            </label>
            <button type="button" onClick={() => load(scenario)} className="rounded bg-slate-800 px-1.5 py-0.5 hover:bg-slate-700">Cargar</button>
            <button type="button" onClick={() => void remove(scenario.id)} className="rounded bg-slate-800 px-1.5 py-0.5 hover:bg-red-900">✕</button>
          </li>
        ))}
        {scenarios.length === 0 && <li className="text-slate-400">No hay escenarios guardados.</li>}
      </ul>

      {comparison && (
        <table className="mt-2 w-full text-[11px]">
          <thead>
            <tr className="text-slate-400">
              <th className="text-left font-normal">Métrica</th>
              <th className="text-right font-normal">{pair[0].name}</th>
              <th className="text-right font-normal">{pair[1].name}</th>
              <th className="text-right font-normal">Δ</th>
            </tr>
          </thead>
          <tbody>
            {comparison.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                <td className="text-right">{row.a}</td>
                <td className="text-right">{row.b}</td>
                <td className="text-right">{row.delta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}
