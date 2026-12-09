/** HTTP client for the local API (docs/02 section 7). */

import type { SpatialConfig } from '../geo/grid'
import { parseApiError } from './protocol'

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
