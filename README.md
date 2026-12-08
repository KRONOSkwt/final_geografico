# Ojo del Valle

GIS-backed visibility and coverage analysis for the Tarija valley (Bolivia), shared by a
2D map and a WebVR client over one PostGIS + API backend.

> **Status: early scaffold.** The data layer (PostGIS schema, ETL pipeline, verified place
> seed) is the mature part of this repository. The API and web app currently ship health
> and readiness scaffolding only; the production map and VR scenes are still being built.

## What this is

The project turns open geodata for the Tarija valley into a single analytical dataset that
answers questions about *what is visible from where* and *what is covered by infrastructure*:

- **One canonical grid** in UTM zone 20S (`EPSG:32720`), 960×960 cells at 12.5 m, spanning
  a ±6000 m square around `-64.7343, -21.5339`.
- **A PostGIS database** (`postgis/postgis:17-3.7-alpine`) holding the analytical rasters,
  building footprints and a curated catalog of places.
- **A Go API** and a **React/WebGL client** that will consume the same shared spatial config,
  so the 2D Leaflet map and the WebVR view agree cell-for-cell.

## Repository layout

```
apps/
  api/            Go HTTP API (chi + pgx): health and readiness probes
  web/            React 19 + Vite + three.js / react-three-fiber + Tailwind 4
etl/
  src/            Python GIS pipeline (5 stages + helpers + seed builder)
  tests/          unittest suite for the pipeline contracts
infra/
  docker-compose.yml       PostGIS 17-3.7 service
  init.sql                 schema (categories, places, place_seed_registry, rasters, buildings)
  seed_places.sql          generated, idempotent seed (18 places / 5 categories)
  seed_places_evidence.json  per-place OSM provenance
data/
  raw/seed_evidence/       persisted OSM API snapshots backing every seed row (tracked)
```

`data/raw/`, `data/processed/`, `bin/`, `node_modules/` and `docs/` are intentionally not
tracked.

## Stack

| Layer      | Toolchain                                                        |
| ---------- | ---------------------------------------------------------------- |
| Runtime    | Node `22.14.0`, pnpm `10.12.1`, Go `1.26` toolchain, Python `3.12–3.13` |
| Database   | PostGIS `17-3.7-alpine`, `EPSG:32720` (UTM 20S), vertical datum EGM2008 (`EPSG:3855`) |
| Frontend   | React `19`, Vite `6`, three.js `0.186`, `@react-three/xr`, Tailwind `4`, zustand |
| Backend    | Go `1.25` module, chi `v5`, pgx `v5`                              |
| Data       | GDAL/rasterio, geopandas, pyproj, duckdb, Overture Maps, FABDEM   |

## Prerequisites

- Node `22.14.0` (see `.nvmrc`) and pnpm `10.12.1`.
- Go `1.26` toolchain (matches `apps/api/go.mod`).
- Python `3.12`/`3.13` with [uv](https://docs.astral.sh/uv/) for the ETL (`etl/uv.lock`).
- Docker with the Compose plugin, for PostGIS.

## Quick start

```bash
pnpm install
cp .env.example .env          # local defaults, safe for development
pnpm db:up                    # start PostGIS and wait for the healthcheck
pnpm dev                      # run the API and the web app together
```

- API: http://127.0.0.1:8080 (`GET /api/health`, `GET /api/ready`)
- Web: http://localhost:5173

### Workspace commands

| Command          | What it does                                                  |
| ---------------- | ------------------------------------------------------------ |
| `pnpm db:up`     | Start PostGIS via Compose and wait until healthy             |
| `pnpm db:down`   | Stop the database (keeps the data volume)                    |
| `pnpm dev`       | Run API and web together with `concurrently`                 |
| `pnpm api:dev`   | Run the Go API alone                                          |
| `pnpm web:dev`   | Run the Vite dev server alone                                 |
| `pnpm build`     | Build the Go binary into `bin/` and the web bundle           |
| `pnpm test`      | Go tests plus the web test suite                              |
| `pnpm typecheck` | TypeScript `tsc --noEmit`                                     |
| `pnpm lint`      | `go vet` plus TypeScript typecheck                            |

## API

| Endpoint      | Method | Behavior                                                      |
| ------------- | ------ | ------------------------------------------------------------- |
| `/api/health` | GET    | `200` with `{status, db_connected, dsm_loaded}`; probes PostGIS and the `EPSG:32720` SRID. `degraded` when the DB is unreachable. |
| `/api/ready`  | GET    | `503 dataset_unavailable` until an analytical dataset is published. |

Both are CORS-restricted to `WEB_ORIGIN` (default `http://localhost:5173`).

## ETL pipeline

The pipeline runs offline and produces the canonical dataset. Stages in `etl/src/`:

| Stage                  | Responsibility                                             |
| ---------------------- | ---------------------------------------------------------- |
| `01_fetch_dem.py`      | Load FABDEM / DSM, reproject to the canonical grid          |
| `02_fetch_vectors.py`  | Overture Maps + OSM building footprints                     |
| `03_build_dsm.py`      | Build the digital surface model from surface + buildings    |
| `04_export_mesh.py`    | Export the mesh / raster assets for the clients             |
| `05_load_postgis.py`   | Publish rasters, buildings and the place seed in one transaction |
| `build_seed_places.py` | Generate `infra/seed_places.sql` from persisted OSM evidence |

Run the suite from the repository root:

```bash
cd etl
uv sync
uv run python -m unittest discover -s tests -v
```

### Place seed

`infra/seed_places.sql` is generated, never hand-edited. `build_seed_places.py` resolves each
place's coordinates from the OSM API snapshots in `data/raw/seed_evidence/` (member-node
bbox centre for ways, the node coordinate for nodes), reprojects to `EPSG:32720`, samples
elevation, and writes both the idempotent SQL and `seed_places_evidence.json`.

- **18 places across 5 categories**: `espacios_publicos`, `salud`, `educacion`, `transporte`, `telecom`.
- **Idempotent** via `place_seed_registry` (`seed_key = osm:{type}/{id}`): re-running never
  duplicates rows, admin edits survive, and a deleted place is not resurrected (`place_id`
  becomes `NULL`).
- Seed elevations are **provisional** until the vertical-datum qualification decision gate is
  approved; they are labeled `provisional_unqualified` in the evidence file.

`05_load_postgis.py` applies the seed inside the same publication transaction after buildings
are loaded.

## Configuration

Copy `.env.example` to `.env`. Key variables:

| Variable            | Default                                                              |
| ------------------- | ------------------------------------------------------------------- |
| `POSTGRES_DB`       | `ojo_del_valle`                                                     |
| `POSTGRES_USER`     | `ojo_del_valle`                                                     |
| `POSTGRES_PASSWORD` | `ojo_del_valle_local`                                              |
| `POSTGRES_PORT`     | `5432`                                                              |
| `DATABASE_URL`      | `postgres://…@127.0.0.1:5432/ojo_del_valle?sslmode=disable`         |
| `API_ADDR`          | `127.0.0.1:8080`                                                    |
| `WEB_ORIGIN`        | `http://localhost:5173`                                             |

## Data and provenance

Large inputs and generated outputs (`data/raw/`, `data/processed/`) are not committed. The
small OSM API snapshots under `data/raw/seed_evidence/` **are** tracked, because they are the
authoritative provenance needed to rebuild `infra/seed_places.sql` deterministically.

## Conventions

- Conventional Commits, no AI attribution.
- `pnpm` only for the JavaScript workspace.
- Line endings are normalized by Git on checkout (`core.autocrlf` on Windows).
