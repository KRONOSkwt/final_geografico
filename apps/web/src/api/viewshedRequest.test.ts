import { describe, expect, it } from 'vitest'
import type { TowerInput } from './client'
import { ApiError, type Vsh1Result } from './protocol'
import { ViewshedCoordinator, createViewshedTransport, type ViewshedTransport, type ViewshedTransportInput } from './viewshedRequest'

const tower: TowerInput = {
  id: 'tower-1',
  name: 'Torre',
  utm_x: 320384.8,
  utm_y: 7617764.3,
  height_mast_m: 30,
  radius_max_m: 3500,
  height_rx_m: 2,
  active: true,
}

function result(tag: number): Vsh1Result {
  return {
    metrics: {
      area_covered_km2: tag,
      blind_area_km2: 0,
      coverage_pct: 0,
      redundancy_counts: { level_0: 0, level_1: 0, level_2: 0, level_3_plus: 0 },
      buildings_covered: 0,
      buildings_total: 0,
      buildings_pct: null,
      population_covered: 0,
      population_total: 0,
      population_pct: null,
      timing_ms: { compute: 0, metrics: 0 },
    },
    mask: new Uint8Array(921600),
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('ViewshedCoordinator', () => {
  it('accepts only the latest request and discards out-of-order responses', async () => {
    const pending: Array<{ input: ViewshedTransportInput; deferred: ReturnType<typeof deferred<Vsh1Result>> }> = []
    const transport: ViewshedTransport = (input) => {
      const d = deferred<Vsh1Result>()
      pending.push({ input, deferred: d })
      return d.promise
    }
    const coordinator = new ViewshedCoordinator(transport)

    const first = coordinator.request([tower], true)
    const second = coordinator.request([{ ...tower, utm_x: tower.utm_x + 50 }], true)

    expect(pending).toHaveLength(2)
    expect(pending[0].input.signal.aborted).toBe(true)
    expect(pending[1].input.signal.aborted).toBe(false)

    // The second response arrives first and is accepted...
    pending[1].deferred.resolve(result(2))
    await expect(second).resolves.toMatchObject({ requestId: 2 })

    // ...then the late first response arrives and is discarded.
    pending[0].deferred.resolve(result(1))
    await expect(first).resolves.toBeNull()

    // The transport snapshot carries the latest position.
    expect(pending[1].input.towers[0].utm_x).toBe(tower.utm_x + 50)
  })

  it('propagates errors only for the latest request', async () => {
    const pending: Array<ReturnType<typeof deferred<Vsh1Result>>> = []
    const coordinator = new ViewshedCoordinator(() => {
      const d = deferred<Vsh1Result>()
      pending.push(d)
      return d.promise
    })

    const first = coordinator.request([tower], true)
    const second = coordinator.request([tower], true)

    pending[0].reject(new Error('stale failure'))
    await expect(first).resolves.toBeNull()

    pending[1].reject(new ApiError(503, 'dataset_unavailable', 'no dataset'))
    await expect(second).rejects.toMatchObject({ code: 'dataset_unavailable' })
  })

  it('keeps a tower snapshot per request', async () => {
    let captured: TowerInput[] = []
    const coordinator = new ViewshedCoordinator(async ({ towers }) => {
      captured = towers
      return result(1)
    })
    const mutable = [{ ...tower }]
    await coordinator.request(mutable, false)
    mutable[0].utm_x = 0
    expect(captured[0].utm_x).toBe(tower.utm_x)
  })
})

describe('createViewshedTransport', () => {
  it('returns parsed VSH1 on success and an ApiError on failure', async () => {
    const mask = new Uint8Array(921600)
    const metrics = JSON.stringify({
      area_covered_km2: 1,
      blind_area_km2: 1,
      coverage_pct: 1,
      redundancy_counts: { level_0: 0, level_1: 1, level_2: 0, level_3_plus: 0 },
      buildings_covered: 0,
      buildings_total: 0,
      buildings_pct: null,
      population_covered: 0,
      population_total: 0,
      population_pct: null,
      timing_ms: { compute: 1, metrics: 1 },
    })
    const jsonBytes = new TextEncoder().encode(metrics)
    const body = new Uint8Array(8 + jsonBytes.length + mask.length)
    const view = new DataView(body.buffer)
    body.set(new TextEncoder().encode('VSH1'), 0)
    view.setUint32(4, jsonBytes.length, true)
    body.set(jsonBytes, 8)
    body.set(mask, 8 + jsonBytes.length)

    const okFetch = (async () => new Response(body, { status: 200 })) as unknown as typeof fetch
    const parsed = await createViewshedTransport(okFetch)({ towers: [tower], curvature: true, signal: new AbortController().signal })
    expect(parsed.mask.length).toBe(921600)

    const failingFetch = (async () =>
      new Response(JSON.stringify({ error: { code: 'invalid_request', message: 'bad tower' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch
    await expect(createViewshedTransport(failingFetch)({ towers: [tower], curvature: true, signal: new AbortController().signal })).rejects.toMatchObject({
      code: 'invalid_request',
      status: 400,
    })
  })
})
