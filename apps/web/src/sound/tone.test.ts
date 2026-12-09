import { describe, expect, it } from 'vitest'
import { shouldPlayTone } from './tone'

describe('tone mute decision', () => {
  it('respects the mute switch', () => {
    expect(shouldPlayTone(false)).toBe(true)
    expect(shouldPlayTone(true)).toBe(false)
  })
})
