/** Wires the latest-wins viewshed transport to the shared store. */

import { useCallback, useRef } from 'react'
import type { TowerInput } from '../api/client'
import { ViewshedCoordinator, createViewshedTransport } from '../api/viewshedRequest'
import { useAppStore } from '../store/useAppStore'

export function useCoverageRequest(): (towers: TowerInput[], curvature: boolean) => Promise<void> {
  const coordinatorRef = useRef<ViewshedCoordinator | null>(null)
  if (coordinatorRef.current === null) {
    coordinatorRef.current = new ViewshedCoordinator(createViewshedTransport())
  }
  const begin = useAppStore((state) => state.beginCoverageRequest)
  const apply = useAppStore((state) => state.applyCoverage)
  const fail = useAppStore((state) => state.failCoverage)

  return useCallback(
    async (towers: TowerInput[], curvature: boolean) => {
      begin()
      try {
        const accepted = await coordinatorRef.current?.request(towers, curvature)
        if (accepted) apply(accepted.requestId, accepted.result)
      } catch (error) {
        fail(error instanceof Error ? error.message : 'Coverage request failed.')
      }
    },
    [begin, apply, fail],
  )
}
