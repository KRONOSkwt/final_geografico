/** Minimal tower control: every change goes through the real API (latest wins). */

import type { TowerInput } from '../api/client'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { useCoverageRequest } from '../hooks/useCoverageRequest'
import { playFeedback } from '../sound/feedback'
import { useAppStore } from '../store/useAppStore'

export function TowerControl({ generation }: { generation: LoadedGeneration }) {
  const towers = useAppStore((state) => state.towers)
  const curvature = useAppStore((state) => state.curvature)
  const setCurvature = useAppStore((state) => state.setCurvature)
  const requestCoverage = useCoverageRequest()
  const tower = towers[0]

  const commit = (next: TowerInput) => {
    useAppStore.getState().upsertTower(next)
    playFeedback(useAppStore.getState().muted, 480)
    void requestCoverage(useAppStore.getState().towers, curvature)
  }

  const move = (dx: number, dy: number) => {
    if (!tower) return
    const x = tower.utm_x + dx
    const y = tower.utm_y + dy
    if (!generation.grid.utmToCell(x, y)) return
    commit({ ...tower, utm_x: x, utm_y: y })
  }

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Tower control">
      <h2 className="font-medium">Tower</h2>
      {!tower && <p className="mt-1 text-slate-400">Click the map or move the tower to place it.</p>}
      {tower && (
        <>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {tower.utm_x.toFixed(1)}, {tower.utm_y.toFixed(1)} UTM
          </p>
          <div className="mt-2 grid w-max grid-cols-3 gap-1">
            <span />
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(0, 12.5)}>↑</button>
            <span />
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(-12.5, 0)}>←</button>
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => commit(tower)}>•</button>
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(12.5, 0)}>→</button>
            <span />
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(0, -12.5)}>↓</button>
            <span />
          </div>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={tower.active} onChange={() => commit({ ...tower, active: !tower.active })} />
            Active
          </label>
        </>
      )}
      <label className="mt-2 flex items-center gap-2">
        <input type="checkbox" checked={curvature} onChange={(event) => setCurvature(event.target.checked)} />
        Earth curvature
      </label>
    </section>
  )
}
