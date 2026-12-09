/**
 * Viewshed transport with latest-request-wins semantics (docs/02 section 5.2):
 * always send the last position, abort the previous request, and discard any
 * response that is no longer the latest, even if it arrives out of order.
 */

import type { TowerInput } from './client'
import { parseApiError, parseVsh1, type Vsh1Result } from './protocol'

export type ViewshedTransportInput = {
  towers: TowerInput[]
  curvature: boolean
  signal: AbortSignal
}

export type ViewshedTransport = (input: ViewshedTransportInput) => Promise<Vsh1Result>

/** Real transport against POST /api/viewshed/compute. */
export function createViewshedTransport(fetcher: typeof fetch = fetch): ViewshedTransport {
  return async ({ towers, curvature, signal }) => {
    const response = await fetcher('/api/viewshed/compute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ earth_curvature: curvature, towers }),
      signal,
    })
    if (!response.ok) throw await parseApiError(response)
    return parseVsh1(await response.arrayBuffer())
  }
}

export type AcceptedViewshed = { requestId: number; result: Vsh1Result }

export class ViewshedCoordinator {
  private latest = 0
  private controller: AbortController | null = null

  constructor(private readonly transport: ViewshedTransport) {}

  get latestRequestId(): number {
    return this.latest
  }

  /** Requests coverage for the given tower state; resolves null when superseded. */
  async request(towers: TowerInput[], curvature: boolean): Promise<AcceptedViewshed | null> {
    const requestId = ++this.latest
    this.controller?.abort()
    const controller = new AbortController()
    this.controller = controller
    const snapshot = towers.map((tower) => ({ ...tower }))
    try {
      const result = await this.transport({ towers: snapshot, curvature, signal: controller.signal })
      if (requestId !== this.latest || controller.signal.aborted) return null
      return { requestId, result }
    } catch (error) {
      if (controller.signal.aborted || requestId !== this.latest) return null
      throw error
    }
  }
}
