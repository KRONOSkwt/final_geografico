/**
 * Place markers anchored only where the DEM supports interpolation
 * (docs/02 section 6.1): out-of-domain places stay selectable from the list.
 */

import type { Place } from '../api/client'
import type { GridTransform } from '../geo/grid'
import { useAppStore } from '../store/useAppStore'

export function PlaceMarkers({ places, grid, dem }: { places: Place[]; grid: GridTransform; dem: Float32Array }) {
  const selectPlace = useAppStore((state) => state.selectPlace)
  const selectedPlaceId = useAppStore((state) => state.selectedPlaceId)

  return (
    <group>
      {places.map((place) => {
        const cell = grid.utmToCell(place.utm_x, place.utm_y)
        const elevation = cell ? grid.interpolate(dem, place.utm_x, place.utm_y) : null
        if (cell === null || elevation === null) return null
        const local = grid.utmToLocal(place.utm_x, place.utm_y, elevation)
        const selected = place.id === selectedPlaceId
        return (
          <mesh
            key={place.id}
            position={[local.x, local.y + (selected ? 40 : 25), local.z]}
            onClick={(event) => {
              event.stopPropagation()
              selectPlace(place.id)
            }}
          >
            <sphereGeometry args={[selected ? 22 : 14, 16, 16]} />
            <meshStandardMaterial color={place.color_hex} emissive={place.color_hex} emissiveIntensity={selected ? 0.9 : 0.35} />
          </mesh>
        )
      })}
    </group>
  )
}
