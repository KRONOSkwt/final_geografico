import { beforeEach, describe, expect, it } from 'vitest'
import { newTower } from '../lib/towers'
import { useAppStore } from './useAppStore'

describe('place picking', () => {
  beforeEach(() => {
    useAppStore.setState({ towers: [], placePick: false, placeDraft: null, placePreview: null })
  })

  it('starts picking and stores coordinates without touching towers', () => {
    useAppStore.getState().upsertTower(newTower('tower-1', 100, 200))
    const before = useAppStore.getState().towers
    useAppStore.getState().startPlacePick()
    expect(useAppStore.getState().placePick).toBe(true)

    useAppStore.getState().pickPlace(-64.73, -21.53)
    const state = useAppStore.getState()
    expect(state.placePick).toBe(false)
    expect(state.placeDraft).toEqual({ lon: -64.73, lat: -21.53 })
    expect(state.towers).toBe(before)
  })

  it('keeps a map preview after the draft is consumed and clears it on cancel', () => {
    useAppStore.getState().startPlacePick()
    useAppStore.getState().pickPlace(-64.73, -21.53)
    expect(useAppStore.getState().placePreview).toEqual({ lon: -64.73, lat: -21.53 })

    // The form consumes the draft; the pulsing preview stays on the map.
    useAppStore.getState().clearPlaceDraft()
    expect(useAppStore.getState().placeDraft).toBeNull()
    expect(useAppStore.getState().placePreview).toEqual({ lon: -64.73, lat: -21.53 })

    useAppStore.getState().cancelPlacePick()
    expect(useAppStore.getState().placePreview).toBeNull()
  })

  it('cancels picking and clears the draft', () => {
    useAppStore.getState().startPlacePick()
    useAppStore.getState().cancelPlacePick()
    expect(useAppStore.getState().placePick).toBe(false)

    useAppStore.getState().pickPlace(-64.73, -21.53)
    useAppStore.getState().cancelPlacePick()
    expect(useAppStore.getState().placeDraft).toBeNull()
    expect(useAppStore.getState().placePreview).toBeNull()
  })
})
