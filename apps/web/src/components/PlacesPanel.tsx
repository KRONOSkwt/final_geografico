/**
 * Places list, filter and ficha with coverage.
 * Ficha coverage rules (docs/02 section 6.1): a positive byte is covered, a valid
 * zero is a blind zone, pending while computing, unavailable outside the DEM.
 */

import type { Place } from '../api/client'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { playFeedback } from '../sound/feedback'
import { useAppStore } from '../store/useAppStore'

export function PlacesPanel({ generation }: { generation: LoadedGeneration }) {
  const places = useAppStore((state) => state.places)
  const categories = useAppStore((state) => state.categories)
  const search = useAppStore((state) => state.search)
  const setSearch = useAppStore((state) => state.setSearch)
  const categoryFilter = useAppStore((state) => state.categoryFilter)
  const setCategoryFilter = useAppStore((state) => state.setCategoryFilter)
  const selectedPlaceId = useAppStore((state) => state.selectedPlaceId)
  const selectPlace = useAppStore((state) => state.selectPlace)
  const mask = useAppStore((state) => state.coverage.mask)
  const status = useAppStore((state) => state.coverage.status)
  const setView = useAppStore((state) => state.setView)
  const setCameraMode = useAppStore((state) => state.setCameraMode)
  const setFocusTarget = useAppStore((state) => state.setFocusTarget)
  const muted = useAppStore((state) => state.muted)

  const filtered = places.filter(
    (place) =>
      (!categoryFilter || place.category_slug === categoryFilter) &&
      (!search || place.name.toLowerCase().includes(search.toLowerCase())),
  )
  const selected = places.find((place) => place.id === selectedPlaceId) ?? null

  const coverageLabel = (place: Place): string => {
    if (!mask) return status === 'pending' ? 'Coverage pending' : 'Coverage unavailable'
    const cell = generation.grid.utmToCell(place.utm_x, place.utm_y)
    if (!cell) return 'Coverage unavailable (outside the DEM)'
    const level = mask[generation.grid.cellToIndex(cell.row, cell.col)]
    return level > 0 ? `Covered by ${level} tower(s)` : 'Blind zone'
  }

  return (
    <section className="rounded border border-slate-700 p-3 text-sm" aria-label="Places">
      <h2 className="font-medium">Places</h2>
      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search places"
        className="mt-2 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1"
      />
      <select
        value={categoryFilter ?? ''}
        onChange={(event) => setCategoryFilter(event.target.value || null)}
        className="mt-2 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1"
      >
        <option value="">All categories ({places.length})</option>
        {categories.map((category) => (
          <option key={category.id} value={category.slug}>
            {category.name} ({category.place_count})
          </option>
        ))}
      </select>

      <ul className="mt-2 max-h-48 overflow-y-auto">
        {filtered.map((place) => (
          <li key={place.id}>
            <button
              type="button"
              onClick={() => {
                selectPlace(place.id)
                playFeedback(muted, 740)
              }}
              className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-slate-800 ${place.id === selectedPlaceId ? 'bg-slate-800' : ''}`}
            >
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: place.color_hex }} />
              <span className="truncate">{place.name}</span>
            </button>
          </li>
        ))}
        {filtered.length === 0 && <li className="px-1.5 py-1 text-slate-400">No places match.</li>}
      </ul>

      {selected && (
        <article className="mt-2 rounded border border-slate-700 p-2">
          <h3 className="font-medium" style={{ color: selected.color_hex }}>
            {selected.name}
          </h3>
          <p className="text-xs text-slate-400">{selected.category_name}</p>
          <p className="mt-1">{selected.description}</p>
          <p className="mt-1 text-xs text-slate-300">{selected.useful_data}</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
            <dt className="text-slate-400">Elevation</dt>
            <dd>{selected.elev_msnm.toFixed(1)} m</dd>
            <dt className="text-slate-400">Coverage</dt>
            <dd>{coverageLabel(selected)}</dd>
          </dl>
          <div className="mt-2 flex flex-wrap gap-1 text-xs">
            <button type="button" onClick={() => setView('vr')} className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700">
              View in VR
            </button>
            <button
              type="button"
              onClick={() => {
                setView('vr')
                setFocusTarget({ utm_x: selected.utm_x, utm_y: selected.utm_y, mode: 'explore' })
              }}
              className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
            >
              Explore in VR
            </button>
            <button
              type="button"
              onClick={() => {
                setView('vr')
                setCameraMode('street')
                setFocusTarget({ utm_x: selected.utm_x, utm_y: selected.utm_y, mode: 'teleport' })
              }}
              className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
            >
              Teleport here (1:1)
            </button>
          </div>
        </article>
      )}
    </section>
  )
}
