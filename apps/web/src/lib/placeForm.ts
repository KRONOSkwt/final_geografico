/**
 * Client-side validation of the place form (docs/05 section 3.1): the same
 * rules the API enforces, with Spanish messages shown before the request.
 */

import { ApiError } from '../api/protocol'

export type PlaceFormValues = {
  name: string
  category_id: number
  description: string
  useful_data: string
  lon: string
  lat: string
}

export type Bounds = [number, number, number, number]

export function validatePlace(values: PlaceFormValues, bounds: Bounds): string | null {
  if (values.name.trim() === '') return 'El nombre es obligatorio.'
  if (!Number.isInteger(values.category_id) || values.category_id <= 0) return 'Elegí una categoría.'
  if (values.description.trim() === '') return 'La descripción es obligatoria.'
  if (values.useful_data.trim() === '') return 'El dato útil es obligatorio.'
  const lon = Number(values.lon)
  const lat = Number(values.lat)
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return 'Longitud y latitud deben ser números válidos.'
  const [west, south, east, north] = bounds
  if (lon < west || lon > east || lat < south || lat > north) return 'El punto está fuera del área de estudio.'
  return null
}

// The API keeps its English contract; the UI translates the messages it knows.
const SERVER_MESSAGES: Record<string, string> = {
  'lon and lat must be finite.': 'Longitud y latitud deben ser números válidos.',
  'The point is outside the study bounding box.': 'El punto está fuera del área de estudio.',
  'The point is outside the DEM domain or has no interpolation support.':
    'El punto está fuera del dominio del DEM o no tiene soporte de interpolación.',
  'name, category_id, description and useful_data are required.': 'Nombre, categoría, descripción y dato útil son obligatorios.',
  'The category does not exist.': 'La categoría no existe.',
}

const ERROR_CODES: Record<string, string> = {
  dataset_unavailable: 'El dataset no está disponible.',
  database_unavailable: 'La base de datos no está disponible.',
  not_found: 'El lugar no existe.',
}

export function placeErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (SERVER_MESSAGES[error.message]) return SERVER_MESSAGES[error.message]
    if (ERROR_CODES[error.code]) return ERROR_CODES[error.code]
  }
  return 'No se pudo guardar el lugar.'
}
