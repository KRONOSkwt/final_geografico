/** A->B profile: analytical ray, DSM and DEM with the first blocked sample marked. */

import { fetchProfile } from '../api/client'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { buildProfilePlot, plotX } from '../lib/profilePlot'
import { useAppStore } from '../store/useAppStore'

const LAYOUT = { width: 320, height: 140, padding: 10 }

export function ProfilePanel({ generation }: { generation: LoadedGeneration }) {
  const towers = useAppStore((state) => state.towers)
  const curvature = useAppStore((state) => state.curvature)
  const places = useAppStore((state) => state.places)
  const selectedPlaceId = useAppStore((state) => state.selectedPlaceId)
  const profile = useAppStore((state) => state.profile)
  const beginProfile = useAppStore((state) => state.beginProfile)
  const applyProfile = useAppStore((state) => state.applyProfile)
  const failProfile = useAppStore((state) => state.failProfile)

  const tower = towers[0]
  const place = places.find((entry) => entry.id === selectedPlaceId)
  const center = generation.grid.cellCenter(720, 720)
  const destination = place ? { utm_x: place.utm_x, utm_y: place.utm_y } : { utm_x: center.x, utm_y: center.y }

  const compute = async () => {
    if (!tower) return
    beginProfile()
    try {
      const result = await fetchProfile({
        from: { utm_x: tower.utm_x, utm_y: tower.utm_y },
        height_tx_m: tower.height_mast_m,
        radius_max_m: tower.radius_max_m,
        to: destination,
        height_rx_m: tower.height_rx_m,
        earth_curvature: curvature,
        samples: 128,
      })
      applyProfile(result)
    } catch (error) {
      failProfile(error instanceof Error ? error.message : 'La solicitud de perfil falló.')
    }
  }

  const plot = profile.result ? buildProfilePlot(profile.result.samples, LAYOUT) : null
  const obstructionX =
    plot && profile.result?.obstruction_point
      ? plotX(profile.result.obstruction_point.distance_m, plot.distMax, LAYOUT)
      : null

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Perfil">
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Perfil</h2>
        <button
          type="button"
          onClick={() => void compute()}
          disabled={!tower}
          className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700 disabled:text-slate-500"
        >
          Calcular
        </button>
      </div>
      <p className="mt-1 text-[11px] text-slate-400">
        {tower ? `desde la torre → ${place ? place.name : 'centro de la grilla (720,720)'}` : 'Primero agrega una torre.'}
      </p>

      {profile.status === 'pending' && <p className="mt-2 text-xs text-slate-400">Calculando…</p>}
      {profile.status === 'error' && <p className="mt-2 text-xs text-red-400">{profile.error}</p>}

      {plot && profile.result && (
        <>
          <svg viewBox={`0 0 ${LAYOUT.width} ${LAYOUT.height}`} className="mt-2 w-full rounded bg-slate-900">
            <polyline points={plot.dem} fill="none" stroke="#94a3b8" strokeWidth={1} />
            <polyline points={plot.dsm} fill="none" stroke="#38bdf8" strokeWidth={1} />
            <polyline points={plot.ray} fill="none" stroke="#f97316" strokeWidth={1.5} />
            {obstructionX !== null && (
              <line x1={obstructionX} y1={LAYOUT.padding} x2={obstructionX} y2={LAYOUT.height - LAYOUT.padding} stroke="#ef4444" strokeDasharray="3 2" />
            )}
          </svg>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
            <span className="text-orange-400">rayo (LOS analítico)</span>
            <span className="text-sky-400">DSM (analítico)</span>
            <span className="text-slate-400">DEM (terreno)</span>
          </div>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-[11px]">
            <dt className="text-slate-400">Distancia</dt>
            <dd>{profile.result.distance_m.toFixed(1)} m</dd>
            <dt className="text-slate-400">Obstruido</dt>
            <dd>{profile.result.obstructed ? 'sí' : 'no'}</dd>
            <dt className="text-slate-400">Holgura mínima</dt>
            <dd>{profile.result.min_clearance_m === null ? 'n/d' : `${profile.result.min_clearance_m.toFixed(2)} m`}</dd>
            <dt className="text-slate-400">Primer bloqueo</dt>
            <dd>
              {profile.result.obstruction_point
                ? `celda (${profile.result.obstruction_point.row},${profile.result.obstruction_point.col}) a ${profile.result.obstruction_point.distance_m.toFixed(0)} m`
                : 'ninguno'}
            </dd>
          </dl>
        </>
      )}
    </section>
  )
}
