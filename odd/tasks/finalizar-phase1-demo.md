# Finalize Phase 1 — demo-complete, analytically honest

Objective: finish Phase 1 acquisition → ETL → publication at DEMO grade for the university VR/AR demo. `analytical_ready` stays false; never fake analytical qualification. Branch: main. Delivery: local only (no push/PR unless asked). Test runner: `python -B -m unittest discover -s etl/tests`.

## Specs

S1. Buildings source: derive `data/raw/buildings_raw.geojson` from `data/raw/osm_buildings.json` (740 elements: 730 ways, 10 relations), EPSG:4326, preserving `external_id`, `name`, explicit `height` -> `height_m`, `building:levels` -> `levels`. A missing height stays null so Stage 2's documented area-based estimator `sanitize_building_height` fills it (policy already implemented; not a blocker).
S2. Stage 2: `02_fetch_vectors.py` produces `buildings_clipped_32720.gpkg` clipped to the canonical AOI, plus regenerated `roads.geojson` / `hydrography.geojson`.
S3. Stage 3: `03_build_dsm.py` produces `dsm.bin` (>= dem), `metrics_index.bin` (IDX1), `population_qualification.json` using the INE population source.
S4. Stage 4: `04_export_mesh.py` produces `buildings_mesh.bin` (BUI1) and `building_triangle_ids.bin`.
S5. Basemaps: offline `basemap.webp` (2D Leaflet overlay, EPSG:3857 cropped to `bounds_wgs84`) and `basemap_utm.webp` (3D texture aligned to the canonical UTM grid), rendered from DEM hillshade + vectors; provenance/license recorded. No remote tiles at build or runtime.
S6. Demo qualification record: `dem_qualification.json` with `qualified=false`, `tier="demo"`, demo evidence. NEVER `qualified=true` without independent terrain/building/slope reference samples (absent).
S7. Publication: Stage 5 demo path loads buildings + idempotent seed + dataset_state to PostGIS and writes `dataset_manifest.json` with `analytical_ready=false`, `qualified=false`, `tier=demo`. The strict analytical validator `validate_manifest_candidate` stays intact; a demo validator enforces `qualified=false` + `tier=demo`.
S8. Validation: `validate_processed_binaries` green; demo manifest self-consistent (hashes/sizes); tests green (37 existing + new).

## Tasks

T1 [S1] OSM buildings -> `buildings_raw.geojson` adapter. status: done (739 features: 729 ways + 10 relations; 1 skipped)
T2 [S2] Run Stage 2 clip. status: done (672 clipped buildings in AOI)
T3 [S3] Run Stage 3 DSM/IDX1/population. status: done (dsm>=dem, 672 indexed, 71622 pop groups)
T4 [S4] Run Stage 4 BUI1/triangle ids. status: done (20650 verts, 11046 tris)
T5 [S5] Render `basemap.webp` + `basemap_utm.webp`. status: done (2048x2048 UTM; 2048x2050 WebMercator; provenance recorded)
T6 [S6] Write demo `dem_qualification.json`. status: done (qualified=false, tier=demo, 1 validation error: missing samples)
T7 [S7] Add Stage 5 `--tier demo` path + demo manifest validator. status: done (additive; analytical validator untouched)
T8 [S7] Publish to PostGIS (buildings + seed) and write demo manifest. status: done (672 buildings, seed idempotent, dataset_id tarija-67dff7da0605)
T9 [S8] Run structural + demo-manifest validation and full tests. status: done (validate_processed_binaries green; demo manifest green; strict analytical REFUSES demo; 38 tests OK)

## Log

L1 (user, verbatim): "quiero que termines todo lo de la fase 1, plantea un objetivo que sea finalizar la fase 1"
L2 (progress): T1-T4 executed. buildings_raw.geojson 739 features (729 ways + 10 relations, 1 skipped); Stage 2 clipped 672 buildings; Stage 3 dsm>=dem, 672 buildings indexed, 71 622 pop groups (INE 223 015 total, analytical_ready true); Stage 4 BUI1 20 650 verts / 11 046 tris; validate_processed_binaries green.
L3 (progress): T5-T9 executed. Basemaps rendered offline (hillshade + tint + vectors). dem_qualification.json written with qualified=false and tier=demo via the real validator (not faked). Stage 5 gained `--tier demo`; demo manifest validator is STRICTER (requires qualified=false, tier=demo, analytical_ready=false). Published: 672 buildings (27 source / 645 estimated heights), seed idempotent (18 places / 18 registry), dataset_state set. Proof the gate is intact: strict analytical validation still fails with "Manifest DEM qualification missing or not qualified". 38 tests OK.
L4 (pending): Analytical qualification remains a human/decision gate (needs independent terrain/building/slope reference samples). The global RDD switch is ON and no review ran for these uncommitted changes; nothing was committed.
