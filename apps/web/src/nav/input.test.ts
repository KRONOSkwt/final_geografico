import { describe, expect, it } from 'vitest'
import { aggregateInput, applyKey, emptyKeys, keyField, type PadLike } from './input'

describe('input', () => {
  it('maps keyboard codes', () => {
    expect(keyField('KeyW')).toBe('forward')
    expect(keyField('ArrowLeft')).toBe('left')
    expect(keyField('ShiftRight')).toBe('sprint')
    expect(keyField('KeyQ')).toBeNull()
  })

  it('aggregates keyboard state', () => {
    const keys = emptyKeys()
    applyKey(keys, 'KeyW', true)
    applyKey(keys, 'KeyD', true)
    applyKey(keys, 'ShiftLeft', true)
    const input = aggregateInput(keys, null)
    expect(input).toEqual({ forward: 1, strafe: 1, sprint: true, lookX: 0, lookY: 0 })
    applyKey(keys, 'KeyW', false)
    expect(aggregateInput(keys, null).forward).toBe(0)
  })

  it('applies the gamepad dead zone and clamps the result', () => {
    const pad: PadLike = {
      axes: [0.1, -0.8, 0.5, 0.05],
      buttons: [{ pressed: true }],
    }
    const input = aggregateInput(emptyKeys(), pad)
    expect(input.strafe).toBe(0) // 0.1 is inside the dead zone
    expect(input.forward).toBeCloseTo(0.8, 6) // -axisY
    expect(input.lookX).toBe(0.5)
    expect(input.lookY).toBe(0) // inside the dead zone
    expect(input.sprint).toBe(true)

    const extreme: PadLike = { axes: [-1, 1, 0, 0], buttons: [] }
    const clamped = aggregateInput(emptyKeys(), extreme)
    expect(clamped.strafe).toBe(-1)
    expect(clamped.forward).toBe(-1)
  })
})
