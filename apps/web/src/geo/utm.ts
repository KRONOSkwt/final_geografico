/**
 * WGS84 <-> UTM zone 20S (EPSG:32720) conversions, mirroring the Go engine.
 */

const SEMI_MAJOR = 6378137.0
const FLATTENING = 1 / 298.257223563
const CENTRAL_MERIDIAN_DEG = -63.0
const SCALE = 0.9996
const FALSE_EASTING = 500000.0
const FALSE_NORTHING = 10000000.0

const E2 = FLATTENING * (2 - FLATTENING)
const EP2 = E2 / (1 - E2)

const rad = (deg: number) => (deg * Math.PI) / 180
const deg = (radians: number) => (radians * 180) / Math.PI

/** Projects WGS84 longitude/latitude (degrees) to UTM 20S. */
export function forwardUtm(lonDeg: number, latDeg: number): { x: number; y: number } {
  const lon = rad(lonDeg)
  const lat = rad(latDeg)
  const lon0 = rad(CENTRAL_MERIDIAN_DEG)

  const sinLat = Math.sin(lat)
  const n = SEMI_MAJOR / Math.sqrt(1 - E2 * sinLat * sinLat)
  const t = Math.tan(lat) * Math.tan(lat)
  const c = EP2 * Math.cos(lat) * Math.cos(lat)
  const a = (lon - lon0) * Math.cos(lat)

  const m =
    SEMI_MAJOR *
    ((1 - E2 / 4 - (3 * E2 * E2) / 64 - (5 * E2 * E2 * E2) / 256) * lat -
      ((3 * E2) / 8 + (3 * E2 * E2) / 32 + (45 * E2 * E2 * E2) / 1024) * Math.sin(2 * lat) +
      ((15 * E2 * E2) / 256 + (45 * E2 * E2 * E2) / 1024) * Math.sin(4 * lat) -
      ((35 * E2 * E2 * E2) / 3072) * Math.sin(6 * lat))

  const x =
    SCALE * n * (a + ((1 - t + c) * a ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * EP2) * a ** 5) / 120) +
    FALSE_EASTING
  let y =
    SCALE *
    (m +
      n * Math.tan(lat) * ((a * a) / 2 + ((5 - t + 9 * c + 4 * c * c) * a ** 4) / 24 + ((61 - 58 * t + t * t + 600 * c - 330 * EP2) * a ** 6) / 720))
  if (lat < 0) y += FALSE_NORTHING
  return { x, y }
}

/** Projects UTM 20S easting/northing back to WGS84 longitude/latitude (degrees). */
export function inverseUtm(x: number, y: number): { lon: number; lat: number } {
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2))
  const xx = x - FALSE_EASTING
  const yy = y - FALSE_NORTHING

  const m = yy / SCALE
  const mu = m / (SEMI_MAJOR * (1 - E2 / 4 - (3 * E2 * E2) / 64 - (5 * E2 * E2 * E2) / 256))

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu)

  const sinPhi1 = Math.sin(phi1)
  const c1 = EP2 * Math.cos(phi1) * Math.cos(phi1)
  const t1 = Math.tan(phi1) * Math.tan(phi1)
  const n1 = SEMI_MAJOR / Math.sqrt(1 - E2 * sinPhi1 * sinPhi1)
  const r1 = (SEMI_MAJOR * (1 - E2)) / (1 - E2 * sinPhi1 * sinPhi1) ** 1.5
  const d = xx / (n1 * SCALE)

  const lat =
    phi1 -
    ((n1 * Math.tan(phi1)) / r1) *
      (d * d / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * EP2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * EP2 - 3 * c1 * c1) * d ** 6) / 720)
  const lon =
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * EP2 + 24 * t1 * t1) * d ** 5) / 120) /
    Math.cos(phi1)

  return { lon: deg(rad(CENTRAL_MERIDIAN_DEG) + lon), lat: deg(lat) }
}
