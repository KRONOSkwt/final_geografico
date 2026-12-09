/**
 * Places: category menu with counters and independent activation, search, full
 * card with coverage, and edit/new forms through the API. F5 keeps the same
 * cards, counts and filters because everything reloads from PostGIS.
 */

import { useEffect, useState } from 'react'
import { createPlace, fetchCategories, fetchPlaces, updatePlace, type Place } from '../api/client'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { placeErrorMessage, validatePlace } from '../lib/placeForm'
import { playFeedback } from '../sound/feedback'
import { useAppStore } from '../store/useAppStore'

type FormState = {
  mode: 'new' | 'edit'
  name: string
  category_id: number
  description: string
  useful_data: string
  lon: string
  lat: string
}

export function PlacesPanel({ generation }: { generation: LoadedGeneration }) {
  const places = useAppStore((state) => state.places)
  const categories = useAppStore((state) => state.categories)
  const setPlaces = useAppStore((state) => state.setPlaces)
  const setCategories = useAppStore((state) => state.setCategories)
  const search = useAppStore((state) => state.search)
  const setSearch = useAppStore((state) => state.setSearch)
  const activeCategories = useAppStore((state) => state.activeCategories)
  const toggleCategory = useAppStore((state) => state.toggleCategory)
  const selectedPlaceId = useAppStore((state) => state.selectedPlaceId)
  const selectPlace = useAppStore((state) => state.selectPlace)
  const mask = useAppStore((state) => state.coverage.mask)
  const status = useAppStore((state) => state.coverage.status)
  const muted = useAppStore((state) => state.muted)
  const placePick = useAppStore((state) => state.placePick)
  const placeDraft = useAppStore((state) => state.placeDraft)
  const placePreview = useAppStore((state) => state.placePreview)
  const startPlacePick = useAppStore((state) => state.startPlacePick)
  const cancelPlacePick = useAppStore((state) => state.cancelPlacePick)
  const clearPlaceDraft = useAppStore((state) => state.clearPlaceDraft)

  const [form, setForm] = useState<FormState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [justPicked, setJustPicked] = useState(false)

  // A 2D map click while "New place" is active fills the form coordinates.
  useEffect(() => {
    if (!placeDraft) return
    if (form?.mode === 'new') {
      setForm({ ...form, lon: placeDraft.lon.toFixed(6), lat: placeDraft.lat.toFixed(6) })
      setJustPicked(true)
    }
    clearPlaceDraft()
  }, [placeDraft, form, clearPlaceDraft])

  // Brief highlight on the coordinates that the map click just filled.
  useEffect(() => {
    if (!justPicked) return
    const timer = window.setTimeout(() => setJustPicked(false), 1400)
    return () => window.clearTimeout(timer)
  }, [justPicked])

  const filtered = places.filter(
    (place) =>
      activeCategories[place.category_slug] !== false &&
      (!search || place.name.toLowerCase().includes(search.toLowerCase())),
  )
  const selected = places.find((place) => place.id === selectedPlaceId) ?? null
  // Focused mode: only the new-place form, nothing else in this panel.
  const focusedForm = form?.mode === 'new' && (placePick || placePreview !== null)

  const coverageLabel = (place: Place): string => {
    if (!mask) return status === 'pending' ? 'Cobertura pendiente' : 'Cobertura no disponible'
    const cell = generation.grid.utmToCell(place.utm_x, place.utm_y)
    // Outside the DEM the place stays consultable and is never called blind.
    if (!cell) return 'Fuera del DEM (cobertura no disponible)'
    const level = mask[generation.grid.cellToIndex(cell.row, cell.col)]
    return level > 0 ? `Cubierto por ${level} torre(s)` : 'Zona ciega'
  }

  const refresh = async () => {
    try {
      const [nextCategories, nextPlaces] = await Promise.all([fetchCategories(), fetchPlaces()])
      setCategories(nextCategories)
      setPlaces(nextPlaces)
    } catch {
      // The next write retries.
    }
  }

  const startEdit = (place: Place) => {
    setError(null)
    setForm({
      mode: 'edit',
      name: place.name,
      category_id: place.category_id,
      description: place.description,
      useful_data: place.useful_data,
      lon: place.lon.toFixed(6),
      lat: place.lat.toFixed(6),
    })
  }

  const startNew = () => {
    setError(null)
    startPlacePick()
    const bounds = generation.spatialConfig.bounds_wgs84
    const reference = selected ?? places[0]
    setForm({
      mode: 'new',
      name: '',
      category_id: categories[0]?.id ?? 1,
      description: '',
      useful_data: '',
      lon: (reference?.lon ?? (bounds[0] + bounds[2]) / 2).toFixed(6),
      lat: (reference?.lat ?? (bounds[1] + bounds[3]) / 2).toFixed(6),
    })
  }

  const submit = async () => {
    if (!form) return
    setError(null)
    const invalid = validatePlace(form, generation.spatialConfig.bounds_wgs84)
    if (invalid) {
      setError(invalid)
      return
    }
    const lon = Number(form.lon)
    const lat = Number(form.lat)
    try {
      if (form.mode === 'edit' && selected) {
        await updatePlace(selected.id, {
          name: form.name,
          category_id: form.category_id,
          description: form.description,
          useful_data: form.useful_data,
          lon,
          lat,
        })
      } else {
        await createPlace({
          name: form.name,
          category_id: form.category_id,
          description: form.description,
          useful_data: form.useful_data,
          lon,
          lat,
        })
      }
      cancelPlacePick()
      clearPlaceDraft()
      setForm(null)
      await refresh()
    } catch (failure) {
      setError(placeErrorMessage(failure))
    }
  }

  const field = (label: string, value: string, onChange: (value: string) => void, inputClass = '') => (
    <label className="flex flex-col gap-0.5 text-xs">
      <span className="text-slate-400">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`rounded border border-slate-700 bg-slate-900 px-1.5 py-1 transition ${inputClass}`}
      />
    </label>
  )

  return (
    <section className={`rounded border p-3 text-sm ${focusedForm ? 'border-orange-700 bg-slate-950' : 'border-slate-700'}`} aria-label="Lugares">
      <div className={focusedForm ? 'hidden' : undefined}>
      <div className="flex items-center justify-between">
        <h2 className="font-medium">Lugares</h2>
        <button type="button" onClick={startNew} className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700">
          + Nuevo lugar
        </button>
      </div>

      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Buscar lugares"
        className="mt-2 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1"
      />

      <ul className="mt-2 text-xs">
        {categories.map((category) => (
          <li key={category.id}>
            <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-slate-800">
              <input
                type="checkbox"
                checked={activeCategories[category.slug] !== false}
                onChange={() => toggleCategory(category.slug)}
              />
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: category.color_hex }} />
              <span className="flex-1 truncate">{category.name}</span>
              <span className="text-slate-400">{category.place_count}</span>
            </label>
          </li>
        ))}
      </ul>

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
        {filtered.length === 0 && <li className="px-1.5 py-1 text-slate-400">Ningún lugar coincide.</li>}
      </ul>

      {selected && (
        <article className="mt-2 rounded border border-slate-700 p-2">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-medium" style={{ color: selected.color_hex }}>
              {selected.name}
            </h3>
            <button type="button" onClick={() => startEdit(selected)} className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700">
              Editar
            </button>
          </div>
          <p className="text-xs text-slate-400">{selected.category_name}</p>
          <p className="mt-1">{selected.description}</p>
          <p className="mt-1 text-xs text-slate-300">{selected.useful_data}</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs">
            <dt className="text-slate-400">Coordenadas</dt>
            <dd className="font-mono">{selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}</dd>
            <dt className="text-slate-400">Elevación</dt>
            <dd>{selected.elev_msnm.toFixed(1)} m</dd>
            <dt className="text-slate-400">Cobertura</dt>
            <dd>{coverageLabel(selected)}</dd>
          </dl>
          <div className="mt-2 flex flex-wrap gap-1 text-xs">
            <PlaceVRButtons place={selected} />
          </div>
        </article>
      )}
      </div>

      {form && (
        <div className={`rounded border border-orange-700 p-2 ${focusedForm ? 'bg-slate-900' : 'mt-2'}`}>
          <h3 className="text-xs font-medium text-orange-300">{form.mode === 'edit' ? 'Editar lugar' : 'Nuevo lugar'}</h3>
          {form.mode === 'new' && placePick && (
            <p className="text-xs text-slate-400">Haz clic en el mapa 2D para fijar las coordenadas, o escríbelas abajo.</p>
          )}
          {form.mode === 'new' && !placePick && placePreview && (
            <p className="flex items-center gap-2 text-xs text-slate-400">
              Punto elegido en el mapa.
              <button type="button" onClick={startPlacePick} className="rounded bg-slate-800 px-1.5 py-0.5 hover:bg-slate-700">
                Elegir otro punto
              </button>
            </p>
          )}
          <div className="mt-1 flex flex-col gap-1.5">
            {field('Nombre', form.name, (value) => setForm({ ...form, name: value }))}
            <label className="flex flex-col gap-0.5 text-xs">
              <span className="text-slate-400">Categoría</span>
              <select
                value={form.category_id}
                onChange={(event) => setForm({ ...form, category_id: Number(event.target.value) })}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1"
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            {field('Descripción', form.description, (value) => setForm({ ...form, description: value }))}
            {field('Dato útil', form.useful_data, (value) => setForm({ ...form, useful_data: value }))}
            <div className="grid grid-cols-2 gap-1.5">
              {field('Longitud', form.lon, (value) => setForm({ ...form, lon: value }), justPicked ? 'ring-2 ring-orange-500' : '')}
              {field('Latitud', form.lat, (value) => setForm({ ...form, lat: value }), justPicked ? 'ring-2 ring-orange-500' : '')}
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex gap-1">
              <button type="button" onClick={() => void submit()} className="rounded bg-orange-600 px-2 py-1 text-xs text-white hover:bg-orange-500">
                Guardar
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelPlacePick()
                  setForm(null)
                }}
                className="rounded bg-slate-800 px-2 py-1 text-xs hover:bg-slate-700"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function PlaceVRButtons({ place }: { place: Place }) {
  const setView = useAppStore((state) => state.setView)
  const setCameraMode = useAppStore((state) => state.setCameraMode)
  const setFocusTarget = useAppStore((state) => state.setFocusTarget)
  return (
    <>
      <button type="button" onClick={() => setView('vr')} className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700">
        Ver en VR
      </button>
      <button
        type="button"
        onClick={() => {
          setView('vr')
          setFocusTarget({ utm_x: place.utm_x, utm_y: place.utm_y, mode: 'explore' })
        }}
        className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
      >
        Explorar en VR
      </button>
      <button
        type="button"
        onClick={() => {
          setView('vr')
          setCameraMode('street')
          setFocusTarget({ utm_x: place.utm_x, utm_y: place.utm_y, mode: 'teleport' })
        }}
        className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700"
      >
        Teletransportar aquí (1:1)
      </button>
    </>
  )
}
