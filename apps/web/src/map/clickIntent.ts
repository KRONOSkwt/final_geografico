/**
 * Decides what a 2D map click means (docs/05 section 3.1): while the user is
 * registering a new place the click captures coordinates; otherwise it moves
 * the active tower, exactly as before.
 */

export type ClickIntent =
  | { kind: 'place'; lon: number; lat: number }
  | { kind: 'tower'; utmX: number; utmY: number }

export function resolveClickIntent(
  pickingPlace: boolean,
  lon: number,
  lat: number,
  utmX: number,
  utmY: number,
): ClickIntent {
  return pickingPlace ? { kind: 'place', lon, lat } : { kind: 'tower', utmX, utmY }
}
