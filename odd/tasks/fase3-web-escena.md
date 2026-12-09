# Phase 3 - 2D map, scene and shared transport

Objective: implement in `apps/web` the coordinate transforms, validated binary loaders, terrain/buildings/coverage scene, Leaflet 2D map, WebVR view with a permanent toggle, shared Zustand store, places exclusively from the API and a minimal tower control with latest-request-wins transport. Demo-grade visuals; contracts and validation exact. Branch: feat/phase3-web. Test runner: `pnpm --filter web test` and `pnpm --filter web typecheck`.

## Specs

S1. Coordinate transforms: UTM -> scene local -> grid cell and UV, WGS84 -> UTM (and inverse), matching the asymmetric reference grid (four corners, interior limits, four edges, out-of-domain points, negative offsets).
S2. Binary loaders validate shape, size, schema and identity before adopting: DEM/DSM float32 921600 finite; BUI1 exact length `16 + 32*v + 4*i`, finite floats, uv in [0,1], indices in range, indexCount % 3 == 0; triangle ids; VSH1 magic, length, UTF-8 JSON, schema, mask bytes 0-5.
S3. Coverage texture: `RedFormat`, `UnsignedByteType`, `flipY=false`, `NearestFilter` both ways, no mipmaps; shader parity `round(red*255)` mapping classes 0, 1, 2, 3-5 including the 0/5 frontier.
S4. Scene: TerrainMesh from `dem.bin` + `basemap_utm.webp`, one merged BUI1 BufferGeometry (never one mesh per building), coverage overlay, places markers, WebVR view via `@react-three/xr`.
S5. Map2DView: Leaflet offline (no remote tiles), `basemap.webp` overlay with `bounds_wgs84`, local roads/hydrography GeoJSON, place markers by category color, tower marker.
S6. Shared Zustand store (`useAppStore`) with a permanent 2D/VR toggle.
S7. Minimal tower control through the real API: place and move a tower; always send the last position; abort stale requests; discard out-of-order responses; only the latest accepted state recolors.
S8. Tests: transforms, valid/corrupt BUI1 and VSH1 (UTF-8 invalid, malformed JSON, length mismatch, byte outside 0-5, JSON error response), latest-wins coordination.
S9. Checks: `pnpm --filter web typecheck` and `pnpm --filter web test` pass.

## Tasks

T1 [S1] geo transforms (grid + UTM) with tests. status: done (asymmetric grid corners/edges/half-open, UV flip, classes 0-5 frontier, UTM origin <0.5 m)
T2 [S2][S3] binary loaders (DEM, BUI1, VSH1) + coverage class mapping with tests. status: done (BUI1 6 corrupt cases; VSH1 UTF-8/JSON/length/byte>5/schema/trailing)
T3 [S7] API client + latest-wins viewshed coordinator with tests. status: done (out-of-order discarded, stale aborted, only latest errors propagate)
T4 [S6][S7] Zustand store + request wiring. status: done (older request ids never recolor; mask dropped on new request)
T5 [S4] scene: TerrainMesh, BuildingsBatchMesh, coverage overlay, WebVR view. status: done (typecheck + build pass; visual rendering not verifiable in this environment)
T6 [S5] Map2DView with Leaflet. status: done (offline, no tiles; mask reprojected per pixel, tested)
T7 [S6][S7] app shell: permanent toggle, tower control, metrics HUD, places. status: done
T8 [S9] typecheck + tests + demo check. status: done (typecheck clean, 33 vitest tests, vite build ok). Pending: real browser measurement per §3 (initial scene), 2D pan/zoom visual alignment with Leaflet at several zoom levels - requires a browser.

## Log

L1 (user, verbatim): "perfecto, fija el objetivo de la fase 3"
L2 (user, earlier standing criterion, verbatim): "lo importante es que el corazon del sistema sea funcional, la precision total no es nuestro objetivo"
L3 (progress): leaflet + @types/leaflet added to apps/web (pnpm 10.12.1). Toolchain: node v24.12.0 local (declared 22.14.0), vite/vitest/tsc available under apps/web/node_modules/.bin.
