/** 3D / WebVR scene: terrain, merged buildings, coverage overlay and markers. */

import { Canvas } from '@react-three/fiber'
import { XR, createXRStore } from '@react-three/xr'
import { Suspense, useCallback, useMemo, useRef } from 'react'
import SunCalc from 'suncalc'
import type { LoadedGeneration } from '../hooks/useGeneration'
import { useAppStore } from '../store/useAppStore'
import { BuildingsBatchMesh } from './BuildingsBatchMesh'
import { CameraRig } from './CameraRig'
import { CoverageOverlay } from './CoverageOverlay'
import { PlaceMarkers } from './PlaceMarkers'
import { TerrainMesh } from './TerrainMesh'
import { TowerMarker } from './TowerMarker'
import { TowerPlacement } from './TowerPlacement'
import { buildTerrainGeometry } from './terrainGeometry'
import { useBuildingSelection } from './useBuildingSelection'

const xrStore = createXRStore()

export function WebVRView({ generation }: { generation: LoadedGeneration }) {
  const terrain = useMemo(() => buildTerrainGeometry(generation.grid, generation.dem), [generation])
  const mask = useAppStore((state) => state.coverage.mask)
  const coverageVisible = useAppStore((state) => state.layers.coverage)
  const cameraMode = useAppStore((state) => state.cameraMode)
  const towers = useAppStore((state) => state.towers)
  const places = useAppStore((state) => state.places)
  const solarMinutes = useAppStore((state) => state.solarMinutes)
  const coverageOpacity = useAppStore((state) => state.coverageOpacity)
  const selection = useBuildingSelection(generation)
  const missedRef = useRef<((event: MouseEvent) => void) | null>(null)
  const setPlacement = useCallback((handler: ((event: MouseEvent) => void) | null) => {
    missedRef.current = handler
  }, [])

  // Solar light for Tarija at the selected solar hour (fixed reference date).
  const sun = useMemo(() => {
    const reference = generation.spatialConfig.solar_reference ?? { lat: -21.5339, lon: -64.7343 }
    const date = new Date(Date.UTC(2026, 11, 8))
    date.setUTCMinutes(solarMinutes)
    const { azimuth, altitude } = SunCalc.getPosition(date, reference.lat, reference.lon)
    const horizontal = Math.cos(altitude)
    return {
      position: [
        Math.sin(azimuth) * horizontal * 8000,
        Math.max(Math.sin(altitude), 0.08) * 8000,
        Math.cos(azimuth) * horizontal * 8000,
      ] as [number, number, number],
      intensity: Math.max(0.15, Math.min(2.2, Math.sin(altitude) * 2.4)),
    }
  }, [solarMinutes, generation.spatialConfig])

  return (
    <div className="relative h-full w-full">
      <button
        type="button"
        onClick={() => void xrStore.enterVR()}
        className="absolute right-3 top-3 z-10 rounded bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-500"
      >
        Entrar en VR
      </button>
      <Canvas
        dpr={[1, 1.5]}
        frameloop={cameraMode === 'street' ? 'always' : 'demand'}
        onPointerMissed={(event) => missedRef.current?.(event)}
        camera={{ position: [6000, 5200, 9000], fov: 55, near: 1, far: 60000 }}
      >
        <XR store={xrStore}>
          <color attach="background" args={['#0b1220']} />
          <ambientLight intensity={0.5} />
          <directionalLight position={sun.position} intensity={sun.intensity} />
          <CameraRig generation={generation} />
          <Suspense fallback={null}>
            <TerrainMesh geometryData={terrain} />
            <BuildingsBatchMesh mesh={generation.bui1} onClick={selection.onClick} />
            {selection.highlight && (
              <mesh geometry={selection.highlight} renderOrder={2}>
                <meshStandardMaterial color="#f97316" emissive="#f97316" emissiveIntensity={0.9} transparent opacity={0.85} depthTest={false} />
              </mesh>
            )}
            <CoverageOverlay geometryData={terrain} mask={mask} grid={generation.grid} visible={coverageVisible} opacity={coverageOpacity} />
            {towers.map((tower) => (
              <TowerMarker key={tower.id} tower={tower} grid={generation.grid} dem={generation.dem} />
            ))}
            <PlaceMarkers places={places} grid={generation.grid} dem={generation.dem} />
            <TowerPlacement generation={generation} terrain={terrain} onReady={setPlacement} />
          </Suspense>
        </XR>
      </Canvas>
    </div>
  )
}
