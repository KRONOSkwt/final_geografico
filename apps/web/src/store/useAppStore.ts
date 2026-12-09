/** Shared application state (docs/02 section 6.1). */

import { create } from 'zustand'
import type { Category, Place, TowerInput } from '../api/client'
import type { ViewshedMetrics } from '../api/protocol'

export type ViewMode = '2d' | 'vr'
export type CoverageStatus = 'idle' | 'pending' | 'ready' | 'error'
export type CameraMode = 'orbit' | 'street' | 'tower'

/** GET /api/buildings/:id payload plus its IDX1 cell indices. */
export type SelectedBuilding = {
  id: number
  name: string | null
  height_m: number
  levels: number | null
  height_source: string
  area_m2: number
  centroid_x: number
  centroid_y: number
  cell_indices: number[]
}

/** Place action target consumed by the CameraRig. */
export type FocusTarget = { utm_x: number; utm_y: number; mode: 'explore' | 'teleport' }

export type CoverageState = {
  status: CoverageStatus
  mask: Uint8Array | null
  metrics: ViewshedMetrics | null
  /** Highest request id already applied; older responses are ignored. */
  appliedRequestId: number
  error: string | null
}

export type AppState = {
  view: ViewMode
  setView: (view: ViewMode) => void
  curvature: boolean
  setCurvature: (value: boolean) => void
  towers: TowerInput[]
  upsertTower: (tower: TowerInput) => void
  removeTower: (id: string) => void
  layers: { coverage: boolean; population: boolean }
  toggleLayer: (layer: 'coverage' | 'population') => void
  coverage: CoverageState
  beginCoverageRequest: () => void
  applyCoverage: (requestId: number, result: { metrics: ViewshedMetrics; mask: Uint8Array }) => void
  failCoverage: (message: string) => void
  places: Place[]
  categories: Category[]
  setPlaces: (places: Place[]) => void
  setCategories: (categories: Category[]) => void
  search: string
  setSearch: (value: string) => void
  categoryFilter: string | null
  setCategoryFilter: (slug: string | null) => void
  selectedPlaceId: number | null
  selectPlace: (id: number | null) => void
  cameraMode: CameraMode
  setCameraMode: (mode: CameraMode) => void
  muted: boolean
  toggleMuted: () => void
  selectedBuilding: SelectedBuilding | null
  setSelectedBuilding: (building: SelectedBuilding | null) => void
  focusTarget: FocusTarget | null
  setFocusTarget: (target: FocusTarget | null) => void
}

const initialCoverage: CoverageState = {
  status: 'idle',
  mask: null,
  metrics: null,
  appliedRequestId: 0,
  error: null,
}

export const useAppStore = create<AppState>((set) => ({
  view: 'vr',
  setView: (view) => set({ view }),
  curvature: true,
  setCurvature: (curvature) => set({ curvature }),
  towers: [],
  upsertTower: (tower) =>
    set((state) => {
      const existing = state.towers.findIndex((entry) => entry.id === tower.id)
      if (existing === -1) return { towers: [...state.towers, tower] }
      const towers = state.towers.slice()
      towers[existing] = tower
      return { towers }
    }),
  removeTower: (id) => set((state) => ({ towers: state.towers.filter((tower) => tower.id !== id) })),
  layers: { coverage: true, population: true },
  toggleLayer: (layer) =>
    set((state) => ({ layers: { ...state.layers, [layer]: !state.layers[layer] } })),
  coverage: initialCoverage,
  // A new request invalidates the previous mask: never reuse another state's mask as current.
  beginCoverageRequest: () =>
    set((state) => ({ coverage: { ...state.coverage, status: 'pending', mask: null, metrics: null, error: null } })),
  applyCoverage: (requestId, result) =>
    set((state) =>
      requestId <= state.coverage.appliedRequestId
        ? {}
        : {
            coverage: {
              status: 'ready',
              mask: result.mask,
              metrics: result.metrics,
              appliedRequestId: requestId,
              error: null,
            },
          },
    ),
  failCoverage: (message) =>
    set((state) => ({ coverage: { ...state.coverage, status: 'error', error: message } })),
  places: [],
  categories: [],
  setPlaces: (places) => set({ places }),
  setCategories: (categories) => set({ categories }),
  search: '',
  setSearch: (search) => set({ search }),
  categoryFilter: null,
  setCategoryFilter: (categoryFilter) => set({ categoryFilter }),
  selectedPlaceId: null,
  selectPlace: (selectedPlaceId) => set({ selectedPlaceId }),
  cameraMode: 'orbit',
  setCameraMode: (cameraMode) => set({ cameraMode }),
  muted: false,
  toggleMuted: () => set((state) => ({ muted: !state.muted })),
  selectedBuilding: null,
  setSelectedBuilding: (selectedBuilding) => set({ selectedBuilding }),
  focusTarget: null,
  setFocusTarget: (focusTarget) => set({ focusTarget }),
}))
