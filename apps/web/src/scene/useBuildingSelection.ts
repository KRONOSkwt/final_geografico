/** Raycast face index -> building id -> API card, plus the highlight geometry. */

import type { ThreeEvent } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { buildingIDForTriangle, indicesForBuilding } from '../selection/buildings'
import { playFeedback } from '../sound/feedback'
import { useAppStore } from '../store/useAppStore'

export function useBuildingSelection(generation: LoadedGeneration) {
  const selectedBuilding = useAppStore((state) => state.selectedBuilding)
  const setSelectedBuilding = useAppStore((state) => state.setSelectedBuilding)

  const onClick = async (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation()
    const buildingID = buildingIDForTriangle(generation.triangleIds, event.faceIndex ?? undefined)
    if (buildingID === null) return
    try {
      const response = await fetch(`/api/buildings/${buildingID}`)
      if (!response.ok) return
      const payload = await response.json()
      setSelectedBuilding(payload)
      playFeedback(useAppStore.getState().muted)
    } catch {
      // Selection is best effort; the next click retries.
    }
  }

  const highlight = useMemo(() => {
    if (!selectedBuilding) return null
    const indices = indicesForBuilding(generation.bui1.indices, generation.triangleIds, selectedBuilding.id)
    if (indices.length === 0) return null
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(generation.bui1.positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    return geometry
  }, [selectedBuilding, generation])

  return { onClick, highlight }
}
