/**
 * Place markers anchored only where the DEM supports interpolation
 * (docs/02 section 6.1): out-of-domain places stay selectable from the list.
 *
 * Markers float gently and the selected one adds a pulsing ring plus a larger
 * sphere (docs/05 section 3.2). The animation asks for the next frame, so it
 * also runs under the demand frameloop while the VR view is mounted.
 */

import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import type { Place } from '../api/client'
import type { GridTransform } from '../geo/grid'
import { useAppStore } from '../store/useAppStore'
import { bobOffset, pulseOpacity, pulseScale } from './markerAnimation'

type MarkerProps = {
  place: Place
  position: { x: number; y: number; z: number }
  selected: boolean
  onSelect: (id: number) => void
}

function PlaceMarker({ place, position, selected, onSelect }: MarkerProps) {
  const group = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const baseY = position.y + (selected ? 40 : 25)
  const phase = (place.id % 7) * 0.9

  useFrame((state) => {
    const time = state.clock.elapsedTime
    const node = group.current
    if (!node) return
    node.position.y = baseY + bobOffset(time, phase)
    if (selected && ring.current) {
      ring.current.scale.setScalar(pulseScale(time))
      const material = ring.current.material as THREE.MeshBasicMaterial
      material.opacity = pulseOpacity(time)
    }
    // Keep the animation alive under frameloop="demand".
    state.invalidate()
  })

  return (
    <group
      ref={group}
      position={[position.x, baseY, position.z]}
      onClick={(event) => {
        event.stopPropagation()
        onSelect(place.id)
      }}
    >
      <mesh>
        <sphereGeometry args={[selected ? 22 : 14, 16, 16]} />
        <meshStandardMaterial color={place.color_hex} emissive={place.color_hex} emissiveIntensity={selected ? 0.9 : 0.35} />
      </mesh>
      {selected && (
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, -26, 0]}>
          <ringGeometry args={[26, 34, 48]} />
          <meshBasicMaterial
            color={place.color_hex}
            transparent
            opacity={0.35}
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  )
}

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
        return (
          <PlaceMarker
            key={place.id}
            place={place}
            position={local}
            selected={place.id === selectedPlaceId}
            onSelect={selectPlace}
          />
        )
      })}
    </group>
  )
}
