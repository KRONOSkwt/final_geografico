import { describe, expect, it } from 'vitest'
import { resolveClickIntent } from './clickIntent'

describe('resolveClickIntent', () => {
  it('registers a place when place picking is active, without tower coordinates', () => {
    expect(resolveClickIntent(true, -64.73, -21.53, 100, 200)).toEqual({ kind: 'place', lon: -64.73, lat: -21.53 })
  })

  it('moves the active tower when no place is being picked', () => {
    expect(resolveClickIntent(false, -64.73, -21.53, 100, 200)).toEqual({ kind: 'tower', utmX: 100, utmY: 200 })
  })
})
