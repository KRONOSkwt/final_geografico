import { describe, expect, it } from 'vitest'
import { ApiError, MASK_BYTES, parseApiError, parseVsh1, type ViewshedMetrics } from './protocol'

const metrics: ViewshedMetrics = {
  area_covered_km2: 1.5,
  blind_area_km2: 142.5,
  coverage_pct: 1.04,
  redundancy_counts: { level_0: 900000, level_1: 21600, level_2: 0, level_3_plus: 0 },
  buildings_covered: 10,
  buildings_total: 672,
  buildings_pct: 1.49,
  population_covered: 500,
  population_total: 216919.8,
  population_pct: 0.23,
  timing_ms: { compute: 12.5, metrics: 1.2 },
}

function buildVsh1(jsonBytes: Uint8Array, mask: Uint8Array, declaredJsonLength = jsonBytes.length): ArrayBuffer {
  const buffer = new ArrayBuffer(8 + declaredJsonLength + mask.length)
  const view = new DataView(buffer)
  new Uint8Array(buffer).set(new TextEncoder().encode('VSH1'), 0)
  view.setUint32(4, declaredJsonLength, true)
  new Uint8Array(buffer, 8, jsonBytes.length).set(jsonBytes)
  new Uint8Array(buffer, 8 + declaredJsonLength, mask.length).set(mask)
  return buffer
}

const validJson = new TextEncoder().encode(JSON.stringify(metrics))
const validMask = new Uint8Array(MASK_BYTES)
validMask[0] = 1
validMask[MASK_BYTES - 1] = 5

describe('parseVsh1', () => {
  it('parses a valid body, including multibyte UTF-8', () => {
    const withUnicode = new TextEncoder().encode(JSON.stringify({ ...metrics }))
    const result = parseVsh1(buildVsh1(withUnicode, validMask))
    expect(result.metrics.area_covered_km2).toBe(1.5)
    expect(result.mask.length).toBe(MASK_BYTES)
    expect(result.mask[0]).toBe(1)
  })

  it('rejects every malformed variant', () => {
    const badMagic = buildVsh1(validJson, validMask)
    new Uint8Array(badMagic)[0] = 0x58

    const badUtf8 = new Uint8Array([0x7b, 0xff, 0x7d]) // { <invalid utf8> }
    const badSchema = new TextEncoder().encode(JSON.stringify({ hello: 'world' }))
    const badMask = new Uint8Array(MASK_BYTES)
    badMask[123] = 6

    const cases: Array<[string, ArrayBuffer]> = [
      ['bad magic', badMagic],
      ['malformed JSON', buildVsh1(new TextEncoder().encode('{'), validMask)],
      ['invalid UTF-8', buildVsh1(badUtf8, validMask)],
      ['length mismatch', buildVsh1(validJson, validMask.slice(0, 100))],
      ['declared length mismatch', buildVsh1(validJson, validMask, validJson.length + 4)],
      ['byte outside 0-5', buildVsh1(validJson, badMask)],
      ['invalid schema', buildVsh1(badSchema, validMask)],
      ['trailing bytes', buildVsh1(validJson, validMask).slice(0, 8 + validJson.length + MASK_BYTES - 1)],
      ['truncated header', new ArrayBuffer(4)],
    ]
    for (const [name, buffer] of cases) {
      expect(() => parseVsh1(buffer), name).toThrow()
    }
  })
})

describe('parseApiError', () => {
  it('reads the shared error envelope', async () => {
    const response = new Response(JSON.stringify({ error: { code: 'invalid_request', message: 'bad tower' } }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })
    const error = await parseApiError(response)
    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(400)
    expect(error.code).toBe('invalid_request')
    expect(error.message).toBe('bad tower')
  })

  it('falls back for a non-JSON error body', async () => {
    const error = await parseApiError(new Response('boom', { status: 503 }))
    expect(error.code).toBe('invalid_response')
    expect(error.status).toBe(503)
  })
})
