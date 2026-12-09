/** 3D / WebVR scene: terrain, merged buildings, coverage overlay and markers. */

import { Canvas } from '@react-three/fiber'
import { XR, createXRStore } from '@react-three/xr'
import { Suspense, useMemo } from 'react'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { useAppStore } from '../store/useAppStore'
import { BuildingsBatchMesh } from './BuildingsBatchMesh'
import { CameraRig } from './CameraRig'
import { CoverageOverlay } from './CoverageOverlay'
import { PlaceMarkers } from './PlaceMarkers'
import { TerrainMesh } from './TerrainMesh'
import { TowerMarker } from './TowerMarker'
import { buildTerrainGeometry } from './terrainGeometry'
import { useBuildingSelection } from './useBuildingSelection'

const xrStore = createXRStore()

export function WebVRView({ generation }: { generation: LoadedGeneration }) {
  const terrain = useMemo(() => buildTerrainGeometry(generation.grid, generation.dem), [generation])
  const mask = useAppStore((state) => state.coverage.mask)
  const coverageVisible = useAppStore((state) => state.layers.coverage)
  const towers = useAppStore((state) => state.towers)
  const places = useAppStore((state) => state.places)
  const selection = useBuildingSelection(generation)

  return (
    <div className="relative h-full w-full">
      <button
        type="button"
        onClick={() => void xrStore.enterVR()}
        className="absolute right-3 top-3 z-10 rounded bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-500"
      >
        Enter VR
      </button>
      <Canvas shadows dpr={[1, 2]} camera={{ position: [6000, 5200, 9000], fov: 55, near: 1, far: 60000 }}>
        <XR store={xrStore}>
          <color attach="background" args={['#0b1220']} />
          <ambientLight intensity={0.75} />
          <directionalLight position={[3000, 8000, -4000]} intensity={2.2} castShadow />
          <CameraRig generation={generation} />
          <Suspense fallback={null}>
            <TerrainMesh geometryData={terrain} />
            <BuildingsBatchMesh mesh={generation.bui1} onClick={selection.onClick} />
            {selection.highlight && (
              <mesh geometry={selection.highlight} renderOrder={2}>
                <meshStandardMaterial color="#f97316" emissive="#f97316" emissiveIntensity={0.9} transparent opacity={0.85} depthTest={false} />
              </mesh>
            )}
            <CoverageOverlay geometryData={terrain} mask={mask} grid={generation.grid} visible={coverageVisible} />
            {towers.map((tower) => (
              <TowerMarker key={tower.id} tower={tower} grid={generation.grid} dem={generation.dem} />
            ))}
            <PlaceMarkers places={places} grid={generation.grid} dem={generation.dem} />
          </Suspense>
        </XR>
      </Canvas>
    </div>
  )
}
