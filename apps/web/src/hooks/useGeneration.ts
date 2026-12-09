/** Loads and validates the published generation before the scene adopts it. */

import { useEffect, useState } from 'react'
import { fetchAsset, fetchBootstrap } from '../api/client'
import { parseBui1, parseFloat32Grid, parseTriangleIds, triangleCount, type Bui1Mesh } from '../geo/binary'
import { GridTransform, type SpatialConfig } from '../geo/grid'

export type LoadedGeneration = {
  datasetId: string
  spatialConfig: SpatialConfig
  grid: GridTransform
  dem: Float32Array
  dsm: Float32Array
  bui1: Bui1Mesh
  triangleIds: Uint32Array
}

export type GenerationState =
  | { kind: 'loading' }
  | { kind: 'ready'; generation: LoadedGeneration }
  | { kind: 'failed'; message: string }

export function useGeneration(): GenerationState {
  const [state, setState] = useState<GenerationState>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let alive = true

    async function load() {
      const bootstrap = await fetchBootstrap(signal)
      const grid = new GridTransform(bootstrap.spatial_config)
      const [demRaw, dsmRaw, bui1Raw, triangleRaw] = await Promise.all([
        fetchAsset('dem.bin', signal),
        fetchAsset('dsm.bin', signal),
        fetchAsset('buildings_mesh.bin', signal),
        fetchAsset('building_triangle_ids.bin', signal),
      ])
      const dem = parseFloat32Grid(demRaw, grid.cellCount, 'dem.bin')
      const dsm = parseFloat32Grid(dsmRaw, grid.cellCount, 'dsm.bin')
      const bui1 = parseBui1(bui1Raw)
      const triangleIds = parseTriangleIds(triangleRaw, triangleCount(bui1))
      if (!alive) return
      setState({
        kind: 'ready',
        generation: { datasetId: bootstrap.dataset_id, spatialConfig: bootstrap.spatial_config, grid, dem, dsm, bui1, triangleIds },
      })
    }

    load().catch((error: unknown) => {
      if (!signal.aborted && alive) {
        setState({ kind: 'failed', message: error instanceof Error ? error.message : 'Generation load failed.' })
      }
    })
    return () => {
      alive = false
      controller.abort()
    }
  }, [])

  return state
}
