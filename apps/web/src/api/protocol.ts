/**
 * Wire protocol for the API: VSH1 parsing (docs/02 section 5.3) and the JSON
 * error envelope. Nothing is adopted until magic, length, UTF-8, schema and
 * mask range are verified.
 */

export const MASK_BYTES = 921600
export const MAX_COVERAGE_LEVEL = 5

export type RedundancyCounts = {
  level_0: number
  level_1: number
  level_2: number
  level_3_plus: number
}

export type ViewshedMetrics = {
  area_covered_km2: number
  blind_area_km2: number
  coverage_pct: number | null
  redundancy_counts: RedundancyCounts
  buildings_covered: number
  buildings_total: number
  buildings_pct: number | null
  population_covered: number
  population_total: number
  population_pct: number | null
  timing_ms: { compute: number; metrics: number }
}

export type Vsh1Result = { metrics: ViewshedMetrics; mask: Uint8Array }

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value)
}

/** Validates the metrics JSON schema of a VSH1 payload. */
export function isViewshedMetrics(value: unknown): value is ViewshedMetrics {
  if (typeof value !== 'object' || value === null) return false
  const fields = value as Record<string, unknown>
  const redundancy = fields.redundancy_counts as Record<string, unknown> | undefined
  const timing = fields.timing_ms as Record<string, unknown> | undefined
  return (
    isFiniteNumber(fields.area_covered_km2) &&
    isFiniteNumber(fields.blind_area_km2) &&
    isNullableNumber(fields.coverage_pct) &&
    typeof redundancy === 'object' && redundancy !== null &&
    Number.isInteger(redundancy.level_0) && Number.isInteger(redundancy.level_1) &&
    Number.isInteger(redundancy.level_2) && Number.isInteger(redundancy.level_3_plus) &&
    Number.isInteger(fields.buildings_covered) && Number.isInteger(fields.buildings_total) &&
    isNullableNumber(fields.buildings_pct) &&
    isFiniteNumber(fields.population_covered) && isFiniteNumber(fields.population_total) &&
    isNullableNumber(fields.population_pct) &&
    typeof timing === 'object' && timing !== null &&
    isFiniteNumber(timing.compute) && isFiniteNumber(timing.metrics)
  )
}

/** Parses a VSH1 body, rejecting every malformed variant before adoption. */
export function parseVsh1(buffer: ArrayBuffer): Vsh1Result {
  if (buffer.byteLength < 8) {
    throw new Error(`VSH1: truncated header (${buffer.byteLength} bytes)`)
  }
  const view = new DataView(buffer)
  const magic = new TextDecoder().decode(new Uint8Array(buffer, 0, 4))
  if (magic !== 'VSH1') {
    throw new Error(`VSH1: bad magic ${JSON.stringify(magic)}`)
  }
  const jsonLength = view.getUint32(4, true)
  const expectedLength = 8 + jsonLength + MASK_BYTES
  if (buffer.byteLength !== expectedLength) {
    throw new Error(`VSH1: expected ${expectedLength} bytes, got ${buffer.byteLength}`)
  }

  const jsonBytes = new Uint8Array(buffer, 8, jsonLength)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes)
  } catch {
    throw new Error('VSH1: metrics payload is not valid UTF-8')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('VSH1: metrics payload is not valid JSON')
  }
  if (!isViewshedMetrics(parsed)) {
    throw new Error('VSH1: metrics payload has an invalid schema')
  }

  const mask = new Uint8Array(buffer, 8 + jsonLength, MASK_BYTES)
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] > MAX_COVERAGE_LEVEL) {
      throw new Error(`VSH1: mask value ${mask[i]} at index ${i} outside 0-${MAX_COVERAGE_LEVEL}`)
    }
  }
  return { metrics: parsed, mask }
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Parses the shared JSON error envelope `{error:{code,message}}`. */
export async function parseApiError(response: Response): Promise<ApiError> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    return new ApiError(response.status, 'invalid_response', `HTTP ${response.status}`)
  }
  const envelope = body as { error?: { code?: unknown; message?: unknown } }
  const code = typeof envelope?.error?.code === 'string' ? envelope.error.code : 'unknown_error'
  const message = typeof envelope?.error?.message === 'string' ? envelope.error.message : `HTTP ${response.status}`
  return new ApiError(response.status, code, message)
}
