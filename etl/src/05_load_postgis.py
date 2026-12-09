"""Stage 5: Build the manifest, commit the PostGIS load, then replace the manifest file."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
from typing import Any
import uuid

from contracts import (
    build_asset_record,
    validate_manifest_candidate,
    validate_manifest_candidate_demo,
    validate_processed_binaries,
    write_json_atomic,
)
from grid import GridSpec

PUBLISHED_ASSETS = (
    "spatial_config.json",
    "dem.bin",
    "dsm.bin",
    "buildings_mesh.bin",
    "building_triangle_ids.bin",
    "metrics_index.bin",
    "basemap.webp",
    "roads.geojson",
    "hydrography.geojson",
    "population_grid.geojson",
)


def build_manifest_candidate(
    processed_dir: Path,
    dataset_id: str,
    *,
    vertical_datum: str = "EGM2008_msnm",
    tier: str = "analytical",
) -> dict[str, Any]:
    """Read qualification inputs and hash all required assets without publishing."""
    dem_qual = json.loads((processed_dir / "dem_qualification.json").read_text(encoding="utf-8"))
    pop_qual_path = processed_dir / "population_qualification.json"
    pop_qual = json.loads(pop_qual_path.read_text(encoding="utf-8")) if pop_qual_path.is_file() else {
        "official_totals_present": False,
        "analytical_ready": False,
    }

    assets = {name: build_asset_record(processed_dir, name) for name in PUBLISHED_ASSETS}

    return {
        "dataset_id": dataset_id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "vertical_datum": vertical_datum,
        "tier": tier,
        "analytical_ready": bool(dem_qual.get("qualified") and pop_qual.get("analytical_ready")),
        "dem_qualification": dem_qual,
        "population_qualification": pop_qual,
        "assets": assets,
    }


def publish_manifest(
    processed_dir: Path,
    dataset_id: str,
    *,
    vertical_datum: str = "EGM2008_msnm",
) -> dict[str, Any]:
    """Build and publish a manifest for standalone callers."""
    manifest = build_manifest_candidate(processed_dir, dataset_id, vertical_datum=vertical_datum)
    write_json_atomic(processed_dir / "dataset_manifest.json", manifest)
    return manifest


def seed_sql_path_default() -> Path | None:
    """Locate `infra/seed_places.sql` relative to the repository root, if present."""
    candidate = Path(__file__).resolve().parents[2] / "infra" / "seed_places.sql"
    return candidate if candidate.is_file() else None


def _clean(value: Any) -> Any:
    """Return None for NaN values so Postgres stores NULL instead of 'nan'."""
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    return value


def load_postgis_transaction(
    raw_dir: Path,
    processed_dir: Path,
    database_url: str,
    dataset_id: str,
    seed_sql: Path | None = None,
) -> dict[str, int | bool]:
    """Load buildings, apply the idempotent place seed, and update dataset_state atomically."""
    import geopandas as gpd
    import psycopg

    cfg = json.loads((processed_dir / "spatial_config.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_spatial_config(cfg)
    buildings = gpd.read_file(raw_dir / "buildings_clipped_32720.gpkg")
    seed_path = seed_sql if seed_sql is not None else seed_sql_path_default()

    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("TRUNCATE TABLE buildings RESTART IDENTITY")
            for row in buildings.itertuples():
                centroid = row.geometry.centroid
                cell = grid.utm_to_cell(float(centroid.x), float(centroid.y)) or (0, 0)
                wkt_geom = row.geometry.wkt
                wkt_cent = centroid.wkt
                levels_raw = _clean(getattr(row, "levels", None))
                levels = int(levels_raw) if levels_raw is not None else None
                cur.execute(
                    """
                    INSERT INTO buildings (
                        id, external_id, name, height_m, levels, height_source,
                        area_m2, grid_row, grid_col, geom, centroid
                    ) VALUES (
                        %s, %s, %s, %s, %s, %s, %s, %s, %s,
                        ST_Multi(ST_GeomFromText(%s, 32720)),
                        ST_GeomFromText(%s, 32720)
                    )
                    """,
                    (
                        int(row.id),
                        _clean(getattr(row, "external_id", None)),
                        _clean(getattr(row, "name", None)),
                        float(row.height_m),
                        levels,
                        str(row.height_source),
                        float(row.area_m2),
                        int(cell[0]),
                        int(cell[1]),
                        wkt_geom,
                        wkt_cent,
                    ),
                )

            # Seed the place catalog in the same transaction (docs/02 §3.1.7). The script
            # is idempotent: `place_seed_registry` prevents duplicates and restores.
            seed_applied = False
            if seed_path is not None and seed_path.is_file():
                cur.execute(seed_path.read_text(encoding="utf-8"))
                seed_applied = True

            cur.execute(
                """
                INSERT INTO dataset_state (singleton, dataset_id)
                VALUES (TRUE, %s)
                ON CONFLICT (singleton) DO UPDATE
                SET dataset_id = EXCLUDED.dataset_id
                """,
                (dataset_id,),
            )

            cur.execute("SELECT COUNT(*) FROM places")
            places_total = int(cur.fetchone()[0])
            cur.execute("SELECT COUNT(*) FROM place_seed_registry")
            seed_registry_total = int(cur.fetchone()[0])
        conn.commit()

    return {
        "buildings_loaded": len(buildings),
        "seed_applied": seed_applied,
        "places_total": places_total,
        "seed_registry_total": seed_registry_total,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 5: Load PostGIS and publish dataset_manifest.json")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    parser.add_argument(
        "--database-url",
        default=os.environ.get(
            "DATABASE_URL",
            "postgres://ojo_del_valle:ojo_del_valle_local@127.0.0.1:5432/ojo_del_valle?sslmode=disable",
        ),
    )
    parser.add_argument("--dataset-id", default=f"tarija-{uuid.uuid4().hex[:12]}")
    parser.add_argument("--tier", choices=["analytical", "demo"], default="analytical")
    args = parser.parse_args()

    manifest = build_manifest_candidate(args.processed_dir, args.dataset_id, tier=args.tier)
    if args.tier == "demo":
        validate_manifest_candidate_demo(args.processed_dir, manifest)
    else:
        validate_manifest_candidate(args.processed_dir, manifest)
    validate_processed_binaries(args.processed_dir)
    counts = load_postgis_transaction(args.raw_dir, args.processed_dir, args.database_url, args.dataset_id)
    # A failed file replacement cannot roll back the committed database transaction.
    write_json_atomic(args.processed_dir / "dataset_manifest.json", manifest)
    print(json.dumps({"stage": "05_load_postgis", "dataset_id": manifest["dataset_id"], "tier": args.tier, **counts}))


if __name__ == "__main__":
    main()
