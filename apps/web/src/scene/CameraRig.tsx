/**
 * Camera modes (docs/02 section 6.1): orbit (tactical maqueta), first-person
 * street (DEM-driven Y, collision, slope/jump rejection) and tower top.
 * All per-frame work mutates refs and the camera; no React state per frame.
 */

import { OrbitControls, PointerLockControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { EYE_HEIGHT_M, checkStep, clampPitch, streetEyeHeight, towerTopHeight } from '../nav/camera'
import { buildCollisionIndex, moveWithCollision } from '../nav/collision'
import { aggregateInput, applyKey, emptyKeys } from '../nav/input'
import { useAppStore } from '../store/useAppStore'

const WALK_SPEED_MPS = 18
const SPRINT_FACTOR = 3
const LOOK_SPEED = 1.8

function localOf(originX: number, originY: number, utmX: number, utmY: number): { x: number; z: number } {
  return { x: utmX - originX, z: originY - utmY }
}

export function CameraRig({ generation }: { generation: LoadedGeneration }) {
  const { camera, gl, invalidate } = useThree()
  const cameraMode = useAppStore((state) => state.cameraMode)
  const focusTarget = useAppStore((state) => state.focusTarget)
  const setFocusTarget = useAppStore((state) => state.setFocusTarget)
  const keys = useRef(emptyKeys())
  const scratch = useRef({ direction: new THREE.Vector3(), right: new THREE.Vector3(), step: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) })
  const collision = useMemo(
    () => buildCollisionIndex(generation.bui1.positions, generation.bui1.indices),
    [generation],
  )

  useEffect(() => {
    const down = (event: KeyboardEvent) => applyKey(keys.current, event.code, true)
    const up = (event: KeyboardEvent) => applyKey(keys.current, event.code, false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // Re-place the camera when the mode changes.
  useEffect(() => {
    const tower = useAppStore.getState().towers[0]
    if (!tower) return
    const cell = generation.grid.utmToCell(tower.utm_x, tower.utm_y)
    if (!cell) return
    const local = localOf(generation.grid.originX, generation.grid.originY, tower.utm_x, tower.utm_y)
    if (cameraMode === 'tower') {
      const height = towerTopHeight(generation.dsm, generation.grid, cell.row, cell.col, tower.height_mast_m)
      camera.position.set(local.x, height, local.z)
      camera.lookAt(0, height, 0)
    } else if (cameraMode === 'street') {
      const eye = streetEyeHeight(generation.dem, generation.grid, tower.utm_x, tower.utm_y)
      if (eye !== null) {
        camera.position.set(local.x, eye, local.z)
        camera.lookAt(0, eye, 0)
      }
    }
    invalidate()
  }, [cameraMode, camera, generation, invalidate])

  // Place actions: explore / teleport arrive as a focus target.
  useEffect(() => {
    if (!focusTarget) return
    const eye = streetEyeHeight(generation.dem, generation.grid, focusTarget.utm_x, focusTarget.utm_y)
    if (eye !== null) {
      const local = localOf(generation.grid.originX, generation.grid.originY, focusTarget.utm_x, focusTarget.utm_y)
      camera.position.set(local.x, eye, local.z)
      camera.lookAt(0, eye, 0)
    }
    invalidate()
    setFocusTarget(null)
  }, [focusTarget, camera, generation, setFocusTarget, invalidate])

  useFrame((_, delta) => {
    if (useAppStore.getState().cameraMode !== 'street') return
    if (gl.xr.isPresenting) return // the headset owns the camera while presenting

    const pad = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads()[0] : null
    const input = aggregateInput(keys.current, pad)

    if (input.lookX !== 0 || input.lookY !== 0) {
      const yaw = camera.rotation.y - input.lookX * delta * LOOK_SPEED
      const pitch = clampPitch(camera.rotation.x - input.lookY * delta * LOOK_SPEED)
      camera.rotation.set(pitch, yaw, 0, 'YXZ')
    }
    if (input.forward === 0 && input.strafe === 0) return

    const { direction, right, step, up } = scratch.current
    camera.getWorldDirection(direction)
    direction.y = 0
    if (direction.lengthSq() === 0) return
    direction.normalize()
    right.crossVectors(direction, up).normalize()
    step.set(0, 0, 0).addScaledVector(direction, input.forward).addScaledVector(right, input.strafe)
    if (step.lengthSq() === 0) return
    step.normalize().multiplyScalar(WALK_SPEED_MPS * (input.sprint ? SPRINT_FACTOR : 1) * delta)

    const from = camera.position
    const toX = from.x + step.x
    const toZ = from.z + step.z
    const grid = generation.grid
    const utmFromX = from.x + grid.originX
    const utmFromY = grid.originY - from.z
    const utmToX = toX + grid.originX
    const utmToY = grid.originY - toZ
    if (checkStep(generation.dem, grid, utmFromX, utmFromY, utmToX, utmToY).rejected) return

    const moved = moveWithCollision(collision, from.x, from.z, toX, toZ, from.y - EYE_HEIGHT_M, from.y + 0.2)
    const eye = streetEyeHeight(generation.dem, grid, moved.x + grid.originX, grid.originY - moved.z)
    if (eye === null) return
    camera.position.set(moved.x, eye, moved.z)
  })

  return (
    <>
      {cameraMode === 'orbit' && (
        <OrbitControls
          makeDefault
          target={[0, 0, 0]}
          maxDistance={30000}
          // Keep the camera above the horizon plane so the map is never seen
          // from underneath (polar > 90° would put the camera below the target).
          maxPolarAngle={Math.PI / 2 - 0.05}
        />
      )}
      {cameraMode === 'street' && <PointerLockControls />}
    </>
  )
}
