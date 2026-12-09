import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/protocol'
import { placeErrorMessage, validatePlace } from './placeForm'

const bounds: [number, number, number, number] = [-64.782, -21.588, -64.666, -21.48]
const valid = { name: 'Plaza', category_id: 1, description: 'Centro', useful_data: 'Abierta', lon: '-64.73', lat: '-21.53' }

describe('validatePlace', () => {
  it('accepts a complete place inside the bounds', () => {
    expect(validatePlace(valid, bounds)).toBeNull()
  })

  it('requires the name', () => {
    expect(validatePlace({ ...valid, name: '  ' }, bounds)).toBe('El nombre es obligatorio.')
  })

  it('requires description and useful data like the API', () => {
    expect(validatePlace({ ...valid, description: '' }, bounds)).toBe('La descripción es obligatoria.')
    expect(validatePlace({ ...valid, useful_data: '' }, bounds)).toBe('El dato útil es obligatorio.')
  })

  it('rejects non numeric coordinates', () => {
    expect(validatePlace({ ...valid, lon: 'x' }, bounds)).toBe('Longitud y latitud deben ser números válidos.')
  })

  it('rejects a point outside the study area', () => {
    expect(validatePlace({ ...valid, lon: '-64.9' }, bounds)).toBe('El punto está fuera del área de estudio.')
  })
})

describe('placeErrorMessage', () => {
  it('translates the known server messages', () => {
    const error = new ApiError(400, 'invalid_request', 'The point is outside the DEM domain or has no interpolation support.')
    expect(placeErrorMessage(error)).toBe('El punto está fuera del dominio del DEM o no tiene soporte de interpolación.')
  })

  it('falls back by code and then generically', () => {
    expect(placeErrorMessage(new ApiError(503, 'database_unavailable', 'Could not create the place.'))).toBe(
      'La base de datos no está disponible.',
    )
    expect(placeErrorMessage(new Error('network'))).toBe('No se pudo guardar el lugar.')
  })
})
