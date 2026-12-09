/**
 * Click-to-place in the 3D scene: a pointer click that misses every interactive
 * object raycasts the terrain and moves the active tower to that ground point.
 * While a new place is being picked, the same click sets the place coordinates
 * instead (keeping the pick mode consistent with the 2D map). Building clicks
 * keep selecting buildings (they are interactive, so the click is never
 * "missed"). Orbit drags are ignored via a small movement threshold.
 */

import { useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { inverseUtm } from '../geo/utm'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { useCoverageRequest } from '../hooks/useCoverageRequest'
import { newTower } from '../lib/towers'
import { useAppStore } from '../store/useAppStore'
import type { TerrainGeometryData } from './terrainGeometry'

const DRAG_THRESHOLD_PX = 5

export function TowerPlacement({
  generation,
  terrain,
  onReady,
}: {
  generation: LoadedGeneration
  terrain: TerrainGeometryData
  onReady: (handler: ((event: MouseEvent) => void) | null) => void
}) {
  const gl = useThree((state) => state.gl)
  const camera = useThree((state) => state.camera)
  const raycaster = useThree((state) => state.raycaster)
  const requestCoverage = useCoverageRequest()
  const downRef = useRef<{ x: number; y: number } | null>(null)

  // CPU-only pick mesh sharing the terrain typed arrays (never uploaded to the GPU).
  // A material is required: THREE.Mesh.raycast() returns early when material is
  // undefined (three.js Mesh.js), which would make every click miss silently.
  const pickMesh = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(terrain.positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(terrain.indices, 1))
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial())
  }, [terrain])

  useEffect(
    () => () => {
      pickMesh.geometry.dispose()
      ;(pickMesh.material as THREE.Material).dispose()
    },
    [pickMesh],
  )

  useEffect(() => {
    const element = gl.domElement
    const onDown = (event: PointerEvent) => {
      downRef.current = { x: event.clientX, y: event.clientY }
    }
    element.addEventListener('pointerdown', onDown)
    return () => element.removeEventListener('pointerdown', onDown)
  }, [gl])

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      const down = downRef.current
      if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > DRAG_THRESHOLD_PX) return
      const rect = gl.domElement.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(ndc, camera)
      const hit = raycaster.intersectObject(pickMesh, false)[0]
      if (!hit) return
      const grid = generation.grid
      const utmX = hit.point.x + grid.originX
      const utmY = grid.originY - hit.point.z
      if (!grid.utmToCell(utmX, utmY)) return
      const state = useAppStore.getState()
      if (state.placePick) {
        const { lon, lat } = inverseUtm(utmX, utmY)
        state.pickPlace(lon, lat)
        return
      }
      const current = state.towers.find((tower) => tower.id === state.activeTowerId) ?? state.towers[0]
      const tower = current ? { ...current, utm_x: utmX, utm_y: utmY } : newTower('tower-1', utmX, utmY)
      state.upsertTower(tower)
      void requestCoverage(useAppStore.getState().towers, state.curvature)
    }
    onReady(handler)
    return () => onReady(null)
  }, [gl, camera, raycaster, pickMesh, generation, requestCoverage, onReady])

  return null
}
