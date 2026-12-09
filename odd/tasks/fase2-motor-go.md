# Phase 2 - Go engine, service contracts and VSH1

Objective: make `apps/api` the functional heart: load the published generation, compute the PRD 4.2 LOS oracle for viewshed and profile, reduce masks 0-5, compute metrics from IDX1, emit VSH1, and serve the Phase 2 API contracts. Demo grade for numeric precision; formats and contracts exact. Branch: feat/phase2-go-engine. Delivery: local. Test runner: `cd apps/api && go vet ./... && go test ./...`.

## Specs

S1. Generation loader: `spatial_config.json` + `dem.bin` + `dsm.bin` + `metrics_index.bin` (IDX1) + `dataset_manifest.json`; validates sizes, finiteness, `dsm >= dem`, IDX1 rules (magic, counts, cell range ascending unique, k>=1, m>=1, positive unique building IDs, finite non-negative weights, exact EOF, size checks before allocation) and manifest asset hashes; exposes `dataset_id`, `tier`, `analytical_ready`.
S2. Availability: `/api/ready` returns 200 `{dataset_id, tier, analytical_ready}` only when the files validate and the PostGIS `dataset_state` identity matches; analysis routes respond 503 otherwise. A `demo` tier serves analysis honestly with `analytical_ready=false`; the `analytical` tier requires analytical readiness.
S3. LOS oracle per PRD 4.2 between cell centers: curvature `C(s)=s^2/(2*(4/3)*R)`, comparison line, obstacle `DSM-C(s)`, equality blocks, exclude endpoint cells and corner-only contacts, origin included, radius by center distance.
S4. Multi-tower: up to 5 towers validated including inactive ones; active masks summed to 0..5.
S5. VSH1: magic `VSH1` + uint32 LE JSON length + metrics JSON + 921600 coverage bytes.
S6. Metrics: area/blind/pct over 144 km2, redundancy levels 0/1/2/3+, buildings from IDX1, population from IDX1 groups, timing.
S7. Profile: effective cell-center extremes with elevations, distance, within_radius, obstruction point, min clearance, optional graph samples where `ray_z` includes `+C(s)`.
S8. API contracts: health, ready, bootstrap (no pois or place lists), assets whitelist, viewshed compute, profile, buildings/:id, scenarios GET/POST/DELETE, categories/places five contracts with DEM interpolation and atomic updates.
S9. Checks: `go vet ./...` and `go test ./...` pass.

## Tasks

T1 [S1] grid + geodesy (UTM 20S) packages. status: done (origin ground truth within 0.5 m; round trip 1e-9)
T2 [S1] generation loader + IDX1 parser + tests. status: done (12 invalid IDX1 cases rejected; synthetic load + hash tamper rejected)
T3 [S3][S7] LOS oracle + crossings + profile + tests (8 km link case). status: done (documented 8 km/130 m/129.5 m@2 km case blocks with curvature, visible without)
T4 [S4][S5][S6] tower masks, reduction, metrics, VSH1 + tests. status: done (saturation at 5; VSH1 round trip; nil pct on zero denominators)
T5 [S2][S8] store (PostGIS) + HTTP handlers + tests. status: done (fake-store contract tests; real PostGIS exercised end to end)
T6 [S9] wiring main, go vet, go test, integration with the real generation. status: done (go vet clean; go test ./... green; real server: 1x3500 0.40 s, 5x3500 1.96 s, 1x8000 3.35 s, profile 256 samples, places/scenarios roundtrip)

## Log

L1 (user, verbatim): "perfecto vamos con la fase 2, de nuevo plantea el objetivo de terminar toda la fase 2, ya sabes lo importante es que el corazon del sistema sea funcional, la precision total no es nuestro objetivo"

L2 (evidence, real generation tarija-67dff7da0605, demo tier): viewshed 1 tower r=3500 m -> 0.40 s, 23.97 km2, 357/672 buildings, 100 121/216 920 population; 5 towers -> 1.96 s, max level 3, 66.52 km2, 550 buildings; 1 tower r=8000 m -> 3.35 s. Profile (480,480)->(720,720): 4242.64 m, within radius, not obstructed, min clearance 1.336 m, 256 samples. Place create interpolated 1869.74 m from the DEM and delete returned 204; scenario create+delete roundtrip OK. /api/ready -> 200 {tier: demo, analytical_ready: false}; /api/bootstrap has no pois/place lists; /api/assets/dem.bin served 3 686 400 bytes.

L3 (decision): the analytical `validate_manifest_candidate` contract was NOT relaxed. The demo tier in the API is explicit: `tier=demo` is served with `analytical_ready=false`, and `tier=analytical` still requires `analytical_ready=true` for /api/ready. Remaining: RDD review of the branch, push/PR (user-owned).
