/** One merged BUI1 BufferGeometry: a single draw call for the whole urban mesh. */

import type { ThreeEvent } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { Bui1Mesh } from '../geo/binary'

export function BuildingsBatchMesh({ mesh, onClick }: { mesh: Bui1Mesh; onClick?: (event: ThreeEvent<MouseEvent>) => void }) {
  const geometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
    geometry.setAttribute('uvGrid', new THREE.BufferAttribute(mesh.uvGrid, 2))
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1))
    return geometry
  }, [mesh])

  return (
    <mesh geometry={geometry} castShadow receiveShadow onClick={onClick}>
      <meshStandardMaterial color="#cbd5e1" roughness={0.82} metalness={0.02} />
    </mesh>
  )
}
