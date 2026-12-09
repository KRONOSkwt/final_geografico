/** Tower list rules: at most five towers, stable identity, zero active is valid. */

import type { TowerInput } from '../api/client'

export const MAX_TOWERS = 5

export function newTower(id: string, utmX: number, utmY: number, name = 'Torre'): TowerInput {
  return {
    id,
    name,
    utm_x: utmX,
    utm_y: utmY,
    height_mast_m: 30,
    radius_max_m: 1500,
    height_rx_m: 2,
    active: true,
  }
}

/** Adds a tower unless the five-tower limit is reached (returns the same list). */
export function addTower(towers: TowerInput[], tower: TowerInput): TowerInput[] {
  if (towers.length >= MAX_TOWERS) return towers
  if (towers.some((entry) => entry.id === tower.id)) return towers
  return [...towers, tower]
}

/** Replaces a tower by id or appends it (within the limit). */
export function upsertTower(towers: TowerInput[], tower: TowerInput): TowerInput[] {
  const position = towers.findIndex((entry) => entry.id === tower.id)
  if (position === -1) return addTower(towers, tower)
  const next = towers.slice()
  next[position] = tower
  return next
}

export function removeTower(towers: TowerInput[], id: string): TowerInput[] {
  return towers.filter((entry) => entry.id !== id)
}

export function activeTowers(towers: TowerInput[]): TowerInput[] {
  return towers.filter((entry) => entry.active)
}

/** Next free tower id (`tower-N`), or null at the limit. */
export function nextTowerID(towers: TowerInput[]): string | null {
  if (towers.length >= MAX_TOWERS) return null
  for (let n = 1; n <= MAX_TOWERS; n++) {
    const id = `tower-${n}`
    if (!towers.some((entry) => entry.id === id)) return id
  }
  return null
}
