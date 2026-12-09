/** Application shell: permanent 2D/VR toggle, shared store, tower control. */

import { Component, useEffect, type ReactNode } from 'react'
import { fetchCategories, fetchPlaces } from './api/client'
import { CameraPanel } from './components/CameraPanel'
import { LayersPanel } from './components/LayersPanel'
import { MetricsPanel } from './components/MetricsPanel'
import { PlacesPanel } from './components/PlacesPanel'
import { ProfilePanel } from './components/ProfilePanel'
import { ScenarioPanel } from './components/ScenarioPanel'
import { SelectedBuildingPanel } from './components/SelectedBuildingPanel'
import { TowerControl } from './components/TowerControl'
import { useCoverageRequest } from './hooks/useCoverageRequest'
import { useGeneration } from './hooks/useGeneration'
import { Map2DView } from './map/Map2DView'
import { WebVRView } from './scene/WebVRView'
import { useAppStore } from './store/useAppStore'

class ViewBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? <p className="p-4 text-slate-300">Esta vista no está disponible en este navegador.</p> : this.props.children
  }
}

export function App() {
  const view = useAppStore((state) => state.view)
  const setView = useAppStore((state) => state.setView)
  const setPlaces = useAppStore((state) => state.setPlaces)
  const setCategories = useAppStore((state) => state.setCategories)
  const generation = useGeneration()
  const requestCoverage = useCoverageRequest()
  const panelsCollapsed = useAppStore((state) => state.panelsCollapsed)
  const placePick = useAppStore((state) => state.placePick)
  const placePreview = useAppStore((state) => state.placePreview)
  // While the new-place form is open (picking or with a picked point), the
  // sidebar shows only that form so the user can focus on registering the place.
  const placeFocused = placePick || placePreview !== null

  // H collapses the HUD panels (docs/04 Fase 5), except while typing in a field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'KeyH') return
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
      useAppStore.getState().togglePanels()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Places and categories load from the API only.
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([fetchCategories(controller.signal), fetchPlaces({}, controller.signal)])
      .then(([categories, places]) => {
        if (controller.signal.aborted) return
        setCategories(categories)
        setPlaces(places)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [setCategories, setPlaces])

  // First tower at the grid center, then the first real coverage request.
  useEffect(() => {
    if (generation.kind !== 'ready') return
    if (useAppStore.getState().towers.length > 0) return
    const grid = generation.generation.grid
    const { x, y } = grid.cellCenter(Math.floor(grid.rows / 2), Math.floor(grid.cols / 2))
    useAppStore.getState().upsertTower({
      id: 'tower-1',
      name: 'Torre central',
      utm_x: x,
      utm_y: y,
      height_mast_m: 30,
      radius_max_m: 1500,
      height_rx_m: 2,
      active: true,
    })
    void requestCoverage(useAppStore.getState().towers, useAppStore.getState().curvature)
  }, [generation, requestCoverage])

  const toggleClass = (active: boolean) =>
    `px-3 py-1.5 text-sm font-medium ${active ? 'bg-orange-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-2">
        <div>
          <h1 className="text-lg font-semibold">Ojo del Valle</h1>
          <p className="text-xs text-slate-400">Análisis de visibilidad y cobertura de Tarija · H oculta los paneles</p>
        </div>
        <div role="group" aria-label="Modo de vista" className="flex overflow-hidden rounded border border-slate-700">
          <button type="button" onClick={() => setView('2d')} className={toggleClass(view === '2d')}>
            Mapa 2D
          </button>
          <button type="button" onClick={() => setView('vr')} className={toggleClass(view === 'vr')}>
            3D / VR
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {!panelsCollapsed && (
          <aside className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-r border-slate-800 bg-slate-950 p-3 xl:w-96">
            {/* Hidden (not unmounted) while the new-place form is focused, so the form keeps its state. */}
            <div className={placeFocused ? 'hidden' : 'contents'}>
              {generation.kind === 'ready' && <CameraPanel />}
              {generation.kind === 'ready' && <TowerControl generation={generation.generation} />}
              {generation.kind === 'ready' && <LayersPanel />}
              <MetricsPanel />
              {generation.kind === 'ready' && <ProfilePanel generation={generation.generation} />}
              <ScenarioPanel />
              <SelectedBuildingPanel />
            </div>
            {generation.kind === 'ready' && <PlacesPanel generation={generation.generation} />}
          </aside>
        )}
        <main className="min-w-0 flex-1">
          <ViewBoundary>
            {generation.kind === 'loading' && <p className="p-4">Cargando la generación publicada…</p>}
            {generation.kind === 'failed' && <p className="p-4 text-red-400">Generación no disponible: {generation.message}</p>}
            {generation.kind === 'ready' &&
              (view === '2d' ? <Map2DView generation={generation.generation} /> : <WebVRView generation={generation.generation} />)}
          </ViewBoundary>
        </main>
      </div>
    </div>
  )
}
