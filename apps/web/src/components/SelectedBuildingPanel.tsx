/** Building card for the clicked mesh triangle; coverage uses the accepted mask. */

import { useAppStore } from '../store/useAppStore'

export function SelectedBuildingPanel() {
  const building = useAppStore((state) => state.selectedBuilding)
  const mask = useAppStore((state) => state.coverage.mask)
  const status = useAppStore((state) => state.coverage.status)
  const setSelectedBuilding = useAppStore((state) => state.setSelectedBuilding)
  if (!building) return null

  const levels = building.cell_indices.map((cell) => (mask ? mask[cell] : 0))
  const worst = levels.length > 0 ? Math.max(...levels) : 0
  const coverage = !mask
    ? status === 'pending'
      ? 'Cobertura pendiente'
      : 'Cobertura no disponible'
    : worst > 0
      ? `Cubierto por ${worst} torre(s)`
      : 'Zona ciega'

  return (
    <section className="rounded border border-orange-700 p-3 text-sm" aria-label="Edificio seleccionado">
      <div className="flex items-center justify-between">
        <h2 className="font-medium text-orange-300">Edificio #{building.id}</h2>
        <button type="button" onClick={() => setSelectedBuilding(null)} className="rounded px-1 text-slate-400 hover:bg-slate-800">
          ✕
        </button>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="text-slate-400">Nombre</dt>
        <dd>{building.name ?? 'sin nombre'}</dd>
        <dt className="text-slate-400">Altura</dt>
        <dd>
          {building.height_m.toFixed(1)} m ({building.height_source})
        </dd>
        <dt className="text-slate-400">Niveles</dt>
        <dd>{building.levels ?? 'n/d'}</dd>
        <dt className="text-slate-400">Área</dt>
        <dd>{building.area_m2.toFixed(0)} m²</dd>
        <dt className="text-slate-400">Celdas</dt>
        <dd>{building.cell_indices.length}</dd>
        <dt className="text-slate-400">Cobertura</dt>
        <dd>{coverage}</dd>
      </dl>
    </section>
  )
}
