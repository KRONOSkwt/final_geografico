/** Terrain surface: DEM geometry + the UTM-aligned basemap texture. */

import { useTexture } from '@react-three/drei'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { TerrainGeometryData } from './terrainGeometry'

export function buildPositionGeometry(data: TerrainGeometryData, withUv: boolean): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
  if (withUv) geometry.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2))
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1))
  geometry.computeVertexNormals()
  return geometry
}

export function TerrainMesh({ geometryData }: { geometryData: TerrainGeometryData }) {
  const geometry = useMemo(() => buildPositionGeometry(geometryData, true), [geometryData])
  const basemap = useTexture('/api/assets/basemap_utm.webp')

  useEffect(() => {
    basemap.colorSpace = THREE.SRGBColorSpace
    basemap.anisotropy = 4
    basemap.needsUpdate = true
  }, [basemap])

  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial map={basemap} side={THREE.DoubleSide} roughness={0.95} metalness={0} />
    </mesh>
  )
}
