import { describe, expect, it, vi } from 'vitest'
import { fetchHealth } from './health'

const healthy = { status: 'ok', db_connected: true, dsm_loaded: false }

describe('fetchHealth', () => {
  it('reads the running API and returns database status', async () => {
    const fetcher = vi.fn(async () => Response.json(healthy))
    await expect(fetchHealth(fetcher)).resolves.toEqual(healthy)
    expect(fetcher).toHaveBeenCalledWith('/api/health', { signal: undefined })
  })

  it('reports an unhealthy database separately from the HTTP connection', async () => {
    const degraded = { status: 'degraded', db_connected: false, dsm_loaded: false }

    await expect(fetchHealth(async () => Response.json(degraded))).resolves.toEqual(degraded)
  })

  it('rejects an unsuccessful HTTP response', async () => {
    await expect(fetchHealth(async () => new Response(null, { status: 503 })))
      .rejects.toThrow('Health request returned HTTP 503.')
  })

  it('rejects an invalid health payload', async () => {
    await expect(fetchHealth(async () => Response.json({ ...healthy, db_connected: 'yes' })))
      .rejects.toThrow('Invalid health response.')
  })
})
