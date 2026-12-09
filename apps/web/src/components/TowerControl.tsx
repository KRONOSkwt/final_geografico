/**
 * Multi-tower editor (up to five). Every change goes through the real API with
 * latest-request-wins; zero active towers is a valid state.
 */

import { useEffect, useState } from 'react'
import type { TowerInput } from '../api/client'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { useCoverageRequest } from '../hooks/useCoverageRequest'
import { forwardUtm, inverseUtm } from '../geo/utm'
import { MAX_TOWERS, activeTowers, addTower, newTower, nextTowerID, removeTower, upsertTower } from '../lib/towers'
import { playFeedback } from '../sound/feedback'
import { useAppStore } from '../store/useAppStore'

const STEP_M = 12.5

export function TowerControl({ generation }: { generation: LoadedGeneration }) {
  const towers = useAppStore((state) => state.towers)
  const activeTowerId = useAppStore((state) => state.activeTowerId)
  const setActiveTower = useAppStore((state) => state.setActiveTower)
  const curvature = useAppStore((state) => state.curvature)
  const setCurvature = useAppStore((state) => state.setCurvature)
  const requestCoverage = useCoverageRequest()
  const selected = towers.find((tower) => tower.id === activeTowerId) ?? towers[0] ?? null
  const [latText, setLatText] = useState('')
  const [lonText, setLonText] = useState('')

  // Keep the coordinate inputs in sync when the tower moves by any other means.
  useEffect(() => {
    if (!selected) return
    const { lat, lon } = inverseUtm(selected.utm_x, selected.utm_y)
    setLatText(lat.toFixed(6))
    setLonText(lon.toFixed(6))
  }, [selected?.id, selected?.utm_x, selected?.utm_y])

  const apply = (next: TowerInput[]) => {
    useAppStore.setState({ towers: next })
    playFeedback(useAppStore.getState().muted, 480)
    void requestCoverage(next, curvature)
  }

  const update = (tower: TowerInput) => apply(upsertTower(towers, tower))

  const commitCoords = () => {
    if (!selected) return
    const lat = Number(latText)
    const lon = Number(lonText)
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return
    const { x, y } = forwardUtm(lon, lat)
    if (!generation.grid.utmToCell(x, y)) return
    update({ ...selected, utm_x: x, utm_y: y })
  }

  const add = () => {
    const id = nextTowerID(towers)
    if (id === null) return
    const { x, y } = generation.grid.cellCenter(Math.floor(generation.grid.rows / 2), Math.floor(generation.grid.cols / 2))
    apply(addTower(towers, newTower(id, x, y, `Torre ${towers.length + 1}`)))
    setActiveTower(id)
  }

  const remove = (id: string) => {
    const next = removeTower(towers, id)
    setActiveTower(next[0]?.id ?? null)
    apply(next)
  }

  const move = (dx: number, dy: number) => {
    if (!selected) return
    const x = selected.utm_x + dx
    const y = selected.utm_y + dy
    if (!generation.grid.utmToCell(x, y)) return
    update({ ...selected, utm_x: x, utm_y: y })
  }

  const numberField = (label: string, key: 'height_mast_m' | 'radius_max_m' | 'height_rx_m', minimum: number) => (
    <label className="flex flex-col gap-0.5 text-xs">
      <span className="text-slate-400">{label}</span>
      <input
        type="number"
        min={minimum}
        step={key === 'radius_max_m' ? 100 : 0.5}
        value={selected?.[key] ?? 0}
        onChange={(event) => {
          if (!selected) return
          const value = Number(event.target.value)
          if (!Number.isFinite(value) || value < minimum) return
          update({ ...selected, [key]: value })
        }}
        className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1"
      />
    </label>
  )

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Editor de torres">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">
          Torres <span className="text-xs text-slate-400">({activeTowers(towers).length}/{towers.length} activas)</span>
        </h2>
        <button
          type="button"
          onClick={add}
          disabled={towers.length >= MAX_TOWERS}
          className="rounded bg-orange-600 px-2 py-1 text-xs text-white hover:bg-orange-500 disabled:bg-slate-700 disabled:text-slate-400"
        >
          + Agregar
        </button>
      </div>

      <div className="mt-2 flex flex-wrap gap-1">
        {towers.map((tower) => (
          <button
            key={tower.id}
            type="button"
            onClick={() => setActiveTower(tower.id)}
            className={`flex items-center gap-1.5 rounded px-2 py-1 text-xs ${selected?.id === tower.id ? 'bg-slate-700' : 'bg-slate-800 hover:bg-slate-700'}`}
          >
            <span className={`inline-block h-2 w-2 rounded-full ${tower.active ? 'bg-orange-400' : 'bg-slate-500'}`} />
            <span className="max-w-24 truncate">{tower.name}</span>
          </button>
        ))}
        {towers.length === 0 && <p className="text-xs text-slate-400">No hay torres. Agrega una para calcular la cobertura.</p>}
      </div>

      {selected && (
        <div className="mt-2 flex flex-col gap-2">
          <label className="flex flex-col gap-0.5 text-xs">
            <span className="text-slate-400">Nombre</span>
            <input
              value={selected.name}
              onChange={(event) => update({ ...selected, name: event.target.value })}
              className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1"
            />
          </label>
          <div className="grid grid-cols-3 gap-1.5">
            {numberField('Mástil (m)', 'height_mast_m', 0)}
            {numberField('Radio (m)', 'radius_max_m', 1)}
            {numberField('Rx (m)', 'height_rx_m', 0)}
          </div>
          <div className="flex items-center justify-between text-xs">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={selected.active} onChange={() => update({ ...selected, active: !selected.active })} />
              Activa
            </label>
            <button type="button" onClick={() => remove(selected.id)} className="rounded bg-slate-800 px-2 py-1 hover:bg-red-900">
              Eliminar
            </button>
          </div>
          <div className="grid w-max grid-cols-3 gap-1 text-xs">
            <span />
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(0, STEP_M)}>↑</button>
            <span />
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(-STEP_M, 0)}>←</button>
            <span className="px-2 py-1 text-center text-slate-500">1 celda</span>
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(STEP_M, 0)}>→</button>
            <span />
            <button type="button" className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700" onClick={() => move(0, -STEP_M)}>↓</button>
            <span />
          </div>
          <p className="font-mono text-[11px] text-slate-400">
            {selected.utm_x.toFixed(1)}, {selected.utm_y.toFixed(1)} UTM
          </p>
          <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-1.5 text-xs">
            <label className="flex flex-col gap-0.5">
              <span className="text-slate-400">Lat</span>
              <input
                value={latText}
                onChange={(event) => setLatText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commitCoords()
                }}
                inputMode="decimal"
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-slate-400">Lon</span>
              <input
                value={lonText}
                onChange={(event) => setLonText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') commitCoords()
                }}
                inputMode="decimal"
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono"
              />
            </label>
            <button type="button" onClick={commitCoords} className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700">
              Mover
            </button>
          </div>
        </div>
      )}

      <label className="mt-2 flex items-center gap-2 text-xs">
        <input type="checkbox" checked={curvature} onChange={(event) => setCurvature(event.target.checked)} />
        Curvatura terrestre
      </label>
    </section>
  )
}
