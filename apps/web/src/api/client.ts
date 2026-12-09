/** HTTP client for the local API (docs/02 section 7). */

import type { SpatialConfig } from '../geo/grid'
import { parseApiError, type ViewshedMetrics } from './protocol'

export type TowerInput = {
  id: string
  name: string
  utm_x: number
  utm_y: number
  height_mast_m: number
  radius_max_m: number
  height_rx_m: number
  active: boolean
}

export type Bootstrap = {
  dataset_id: string
  spatial_config: SpatialConfig
  scenarios: unknown[]
}

export type Category = {
  id: number
  slug: string
  name: string
  color_hex: string
  icon_name: string
  place_count: number
}

export type Place = {
  id: number
  name: string
  category_id: number
  category_slug: string
  category_name: string
  color_hex: string
  icon_name: string
  description: string
  useful_data: string
  lon: number
  lat: number
  utm_x: number
  utm_y: number
  elev_msnm: number
  updated_at: string
}

export async function fetchJSON<T>(path: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<T> {
  const response = await fetcher(path, { signal })
  if (!response.ok) throw await parseApiError(response)
  return (await response.json()) as T
}

export function fetchBootstrap(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Bootstrap> {
  return fetchJSON<Bootstrap>('/api/bootstrap', signal, fetcher)
}

export function fetchCategories(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Category[]> {
  return fetchJSON<Category[]>('/api/categories', signal, fetcher)
}

export function fetchPlaces(params: { category?: string; query?: string } = {}, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Place[]> {
  const search = new URLSearchParams()
  if (params.category) search.set('category', params.category)
  if (params.query) search.set('q', params.query)
  const suffix = search.size > 0 ? `?${search.toString()}` : ''
  return fetchJSON<Place[]>(`/api/places${suffix}`, signal, fetcher)
}

/** Fetches a public asset of the published generation as raw bytes. */
export async function fetchAsset(name: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<ArrayBuffer> {
  const response = await fetcher(`/api/assets/${encodeURIComponent(name)}`, { signal })
  if (!response.ok) throw await parseApiError(response)
  return response.arrayBuffer()
}

async function sendJSON<T>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  body: unknown,
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const response = await fetcher(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
  if (!response.ok) throw await parseApiError(response)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export type ProfileSample = { dist_m: number; dem_z: number; dsm_z: number; ray_z: number }
export type ProfileEndpoint = { utm_x: number; utm_y: number; elevation_msnm: number }
export type ProfileObstruction = { row: number; col: number; utm_x: number; utm_y: number; distance_m: number }
export type ProfileResult = {
  effective_from: ProfileEndpoint
  effective_to: ProfileEndpoint
  distance_m: number
  within_radius: boolean
  obstructed: boolean
  obstruction_point: ProfileObstruction | null
  min_clearance_m: number | null
  samples: ProfileSample[]
}
export type ProfileRequestInput = {
  from: { utm_x: number; utm_y: number }
  height_tx_m: number
  radius_max_m: number
  to: { utm_x: number; utm_y: number }
  height_rx_m: number
  earth_curvature: boolean
  samples: number
}

/** POST /api/profile: LOS profile between two UTM points. */
export function fetchProfile(request: ProfileRequestInput, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<ProfileResult> {
  return sendJSON<ProfileResult>('/api/profile', 'POST', request, signal, fetcher)
}

export type Scenario = {
  id: string
  name: string
  description: string | null
  earth_curvature: boolean
  metrics_summary: ViewshedMetrics | null
  created_at: string
  towers: TowerInput[]
}
export type ScenarioCreateResult = { scenario: Scenario; metrics: ViewshedMetrics }

export function fetchScenarios(signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Scenario[]> {
  return fetchJSON<Scenario[]>('/api/scenarios', signal, fetcher)
}

/** Saves the current tower state; allowed while a viewshed query is still pending. */
export function createScenario(
  input: { name: string; description: string; earth_curvature: boolean; towers: TowerInput[] },
  signal?: AbortSignal,
  fetcher: typeof fetch = fetch,
): Promise<ScenarioCreateResult> {
  return sendJSON<ScenarioCreateResult>('/api/scenarios', 'POST', input, signal, fetcher)
}

export async function deleteScenario(id: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<void> {
  await sendJSON<void>(`/api/scenarios/${id}`, 'DELETE', undefined, signal, fetcher)
}

export type PlaceInput = { name: string; category_id: number; description: string; useful_data: string; lon: number; lat: number }
export type PlaceUpdateInput = Partial<Pick<PlaceInput, 'lon' | 'lat'>> & Omit<PlaceInput, 'lon' | 'lat'>

/** POST /api/places: validates the point and interpolates its elevation server-side. */
export function createPlace(input: PlaceInput, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Place> {
  return sendJSON<Place>('/api/places', 'POST', input, signal, fetcher)
}

/** PUT /api/places/:id: lon and lat are optional independently. */
export function updatePlace(id: number, input: PlaceUpdateInput, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<Place> {
  return sendJSON<Place>(`/api/places/${id}`, 'PUT', input, signal, fetcher)
}
