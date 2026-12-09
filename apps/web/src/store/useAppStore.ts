/** Shared application state (docs/02 section 6.1). */

import { create } from 'zustand'
import type { Category, Place, ProfileResult, Scenario, TowerInput } from '../api/client'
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
  activeTowerId: string | null
  setActiveTower: (id: string | null) => void
  /** True while a 2D map click should register a new place instead of moving a tower. */
  placePick: boolean
  startPlacePick: () => void
  cancelPlacePick: () => void
  /** Coordinates captured by the next 2D click, consumed by the place form. */
  placeDraft: { lon: number; lat: number } | null
  /** Last picked point, kept on the map as a pulsing marker until the form closes. */
  placePreview: { lon: number; lat: number } | null
  pickPlace: (lon: number, lat: number) => void
  clearPlaceDraft: () => void
  activeCategories: Record<string, boolean>
  toggleCategory: (slug: string) => void
  panelsCollapsed: boolean
  togglePanels: () => void
  solarMinutes: number
  setSolarMinutes: (minutes: number) => void
  coverageOpacity: number
  setCoverageOpacity: (opacity: number) => void
  scenarios: Scenario[]
  setScenarios: (scenarios: Scenario[]) => void
  compareIds: [string | null, string | null]
  setCompareId: (slot: 0 | 1, id: string | null) => void
  profile: { status: 'idle' | 'pending' | 'ready' | 'error'; result: ProfileResult | null; error: string | null }
  beginProfile: () => void
  applyProfile: (result: ProfileResult) => void
  failProfile: (message: string) => void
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
  activeTowerId: null,
  setActiveTower: (activeTowerId) => set({ activeTowerId }),
  placePick: false,
  startPlacePick: () => set({ placePick: true }),
  cancelPlacePick: () => set({ placePick: false, placePreview: null, placeDraft: null }),
  placeDraft: null,
  placePreview: null,
  pickPlace: (lon, lat) => set({ placePick: false, placeDraft: { lon, lat }, placePreview: { lon, lat } }),
  clearPlaceDraft: () => set({ placeDraft: null }),
  activeCategories: {},
  toggleCategory: (slug) =>
    set((state) => ({
      activeCategories: { ...state.activeCategories, [slug]: state.activeCategories[slug] === false },
    })),
  panelsCollapsed: false,
  togglePanels: () => set((state) => ({ panelsCollapsed: !state.panelsCollapsed })),
  solarMinutes: 10 * 60,
  setSolarMinutes: (solarMinutes) => set({ solarMinutes }),
  coverageOpacity: 0.55,
  setCoverageOpacity: (coverageOpacity) => set({ coverageOpacity }),
  scenarios: [],
  setScenarios: (scenarios) => set({ scenarios }),
  compareIds: [null, null],
  setCompareId: (slot, id) =>
    set((state) => {
      const compareIds: [string | null, string | null] = [state.compareIds[0], state.compareIds[1]]
      compareIds[slot] = id
      return { compareIds }
    }),
  profile: { status: 'idle', result: null, error: null },
  beginProfile: () => set((state) => ({ profile: { ...state.profile, status: 'pending', error: null } })),
  applyProfile: (result) => set({ profile: { status: 'ready', result, error: null } }),
  failProfile: (error) => set((state) => ({ profile: { ...state.profile, status: 'error', error } })),
}))
