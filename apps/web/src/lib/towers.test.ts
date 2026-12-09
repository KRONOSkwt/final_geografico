import { describe, expect, it } from 'vitest'
import { MAX_TOWERS, activeTowers, addTower, newTower, nextTowerID, removeTower, upsertTower } from './towers'

describe('tower list', () => {
  it('caps the list at five towers', () => {
    let towers = [] as ReturnType<typeof newTower>[]
    for (let i = 1; i <= 7; i++) towers = addTower(towers, newTower(`tower-${i}`, 320000 + i, 7617000))
    expect(towers).toHaveLength(MAX_TOWERS)
    expect(nextTowerID(towers)).toBeNull()
  })

  it('upserts by id and ignores duplicates', () => {
    const a = newTower('tower-1', 1, 2)
    const b = newTower('tower-2', 3, 4)
    let towers = addTower([], a)
    towers = addTower(towers, a)
    expect(towers).toHaveLength(1)
    towers = upsertTower(towers, { ...a, utm_x: 99 })
    expect(towers[0].utm_x).toBe(99)
    towers = addTower(towers, b)
    expect(nextTowerID(towers)).toBe('tower-3')
  })

  it('removes by id and counts active towers (zero active is valid)', () => {
    const towers = [newTower('tower-1', 1, 2), { ...newTower('tower-2', 3, 4), active: false }]
    expect(activeTowers(towers)).toHaveLength(1)
    expect(activeTowers(towers.map((t) => ({ ...t, active: false })))).toHaveLength(0)
    expect(removeTower(towers, 'tower-1')).toHaveLength(1)
  })
})
