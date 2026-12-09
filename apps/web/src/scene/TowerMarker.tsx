/** Tower mast, antenna and radius ring, snapped to the cell center like the server. */

import * as THREE from 'three'
import type { TowerInput } from '../api/client'
import type { GridTransform } from '../geo/grid'

export function TowerMarker({ tower, grid, dem }: { tower: TowerInput; grid: GridTransform; dem: Float32Array }) {
  const cell = grid.utmToCell(tower.utm_x, tower.utm_y)
  if (!cell) return null
  const { x, y } = grid.cellCenter(cell.row, cell.col)
  const elevation = grid.interpolate(dem, x, y) ?? grid.zBase
  const local = grid.utmToLocal(x, y, elevation)

  return (
    <group position={[local.x, local.y, local.z]}>
      <mesh position={[0, tower.height_mast_m / 2, 0]} castShadow>
        <cylinderGeometry args={[4, 6, tower.height_mast_m, 8]} />
        <meshStandardMaterial color="#f97316" roughness={0.6} />
      </mesh>
      <mesh position={[0, tower.height_mast_m, 0]}>
        <sphereGeometry args={[12, 12, 12]} />
        <meshStandardMaterial color="#fb923c" emissive="#f97316" emissiveIntensity={0.6} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 2, 0]}>
        <ringGeometry args={[Math.max(tower.radius_max_m - 10, 1), tower.radius_max_m, 96]} />
        <meshBasicMaterial color="#f97316" transparent opacity={0.35} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}
