export type Health = {
  status: 'ok' | 'degraded'
  db_connected: boolean
  dsm_loaded: boolean
}

function isHealth(value: unknown): value is Health {
  if (typeof value !== 'object' || value === null) return false
  const fields = value as Record<string, unknown>

  return (
    (fields.status === 'ok' || fields.status === 'degraded') &&
    typeof fields.db_connected === 'boolean' &&
    typeof fields.dsm_loaded === 'boolean'
  )
}

export async function fetchHealth(fetcher = fetch, signal?: AbortSignal): Promise<Health> {
  const response = await fetcher('/api/health', { signal })
  if (!response.ok) throw new Error(`Health request returned HTTP ${response.status}.`)
  const value: unknown = await response.json()
  if (!isHealth(value)) throw new Error('Invalid health response.')
  return value
}
