/**
 * Coverage mask overlay following the terrain.
 * Texture rules (docs/04 section 1.1): RedFormat, UnsignedByteType, flipY=false,
 * NearestFilter both ways, no mipmaps. The shader rounds red*255 and maps classes
 * 0, 1, 2 and 3-5, discarding class 0.
 */

import { useMemo } from 'react'
import * as THREE from 'three'
import type { GridTransform } from '../geo/grid'
import type { TerrainGeometryData } from './terrainGeometry'

const vertexShader = /* glsl */ `
  attribute vec2 uvMask;
  varying vec2 vMaskUv;
  void main() {
    vMaskUv = uvMask;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform sampler2D uMask;
  uniform float uOpacity;
  varying vec2 vMaskUv;
  void main() {
    float red = texture2D(uMask, vMaskUv).r;
    float byte = floor(red * 255.0 + 0.5);
    if (byte < 0.5) discard;
    vec3 color = byte < 1.5
      ? vec3(0.25, 0.60, 1.00)
      : byte < 2.5
        ? vec3(0.20, 0.90, 0.45)
        : vec3(1.00, 0.75, 0.10);
    gl_FragColor = vec4(color, uOpacity);
  }
`

export function CoverageOverlay({
  geometryData,
  mask,
  grid,
  visible,
  opacity = 0.55,
}: {
  geometryData: TerrainGeometryData
  mask: Uint8Array | null
  grid: GridTransform
  visible: boolean
  opacity?: number
}) {
  const texture = useMemo(() => {
    const data = mask ?? new Uint8Array(grid.cellCount)
    const texture = new THREE.DataTexture(data, grid.cols, grid.rows, THREE.RedFormat, THREE.UnsignedByteType)
    texture.flipY = false
    texture.magFilter = THREE.NearestFilter
    texture.minFilter = THREE.NearestFilter
    texture.generateMipmaps = false
    texture.needsUpdate = true
    return texture
  }, [mask, grid])

  const geometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(geometryData.positions, 3))
    geometry.setAttribute('uvMask', new THREE.BufferAttribute(geometryData.maskUvs, 2))
    geometry.setIndex(new THREE.BufferAttribute(geometryData.indices, 1))
    return geometry
  }, [geometryData])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uMask: { value: texture }, uOpacity: { value: opacity } },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [texture, opacity],
  )

  if (!visible) return null
  return <mesh geometry={geometry} material={material} renderOrder={1} />
}
