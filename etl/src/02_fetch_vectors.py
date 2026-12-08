"""Stage 2: Fetch and normalize vector layers (buildings, roads, hydrography, population, POIs) and basemap."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from grid import ACQUISITION_MARGIN_M, GridSpec
from osm_layers import export_osm_layers
from qualification import sanitize_building_height


def acquisition_bbox_utm(grid: GridSpec, margin_m: float = ACQUISITION_MARGIN_M) -> tuple[float, float, float, float]:
    """Return (min_x, min_y, max_x, max_y) in EPSG:32720 expanded by the 500 m acquisition margin."""
    return (
        grid.utm_min_x - margin_m,
        grid.utm_min_y - margin_m,
        grid.utm_max_x + margin_m,
        grid.utm_max_y + margin_m,
    )


def clip_and_normalize_buildings(buildings_gdf: Any, grid: GridSpec) -> Any:
    """Reproject to EPSG:32720, clip to canonical AOI, drop empty/zero-area, and sanitize heights."""
    from shapely.geometry import box

    aoi = box(grid.utm_min_x, grid.utm_min_y, grid.utm_max_x, grid.utm_max_y)
    gdf = buildings_gdf.to_crs("EPSG:32720").copy()
    gdf["geometry"] = gdf.geometry.make_valid().intersection(aoi)
    gdf = gdf[~gdf.geometry.is_empty & (gdf.geometry.area > 0.0)].copy()
    gdf = gdf.reset_index(drop=True)
    gdf["id"] = range(1, len(gdf) + 1)
    gdf["area_m2"] = gdf.geometry.area.astype(float)

    heights: list[float] = []
    sources: list[str] = []
    for row in gdf.itertuples():
        raw_h = getattr(row, "height_m", None)
        h, src = sanitize_building_height(raw_h, float(row.area_m2))
        heights.append(h)
        sources.append(getattr(row, "height_source", None) or src)

    gdf["height_m"] = heights
    gdf["height_source"] = sources
    return gdf


def run(raw_dir: Path, processed_dir: Path) -> dict[str, Any]:
    """Normalize staged raw vector/basemap inputs into EPSG:32720 intermediate files."""
    import geopandas as gpd

    cfg = json.loads((processed_dir / "spatial_config.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_spatial_config(cfg)

    buildings_src = raw_dir / "buildings_raw.geojson"
    if not buildings_src.is_file():
        raise FileNotFoundError(
            f"Raw buildings file not found at {buildings_src}. "
            f"Acquire Overture/OSM/OpenBuildings within UTM bbox {acquisition_bbox_utm(grid)} first."
        )

    buildings = clip_and_normalize_buildings(gpd.read_file(buildings_src), grid)
    buildings_out = raw_dir / "buildings_clipped_32720.gpkg"
    buildings.to_file(buildings_out, driver="GPKG")
    osm_summary = export_osm_layers(raw_dir, processed_dir, grid)

    return {
        "buildings_count": len(buildings),
        "output": str(buildings_out),
        **osm_summary,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 2: Fetch and normalize Tarija vector layers")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    print(json.dumps({"stage": "02_fetch_vectors", **run(args.raw_dir, args.processed_dir)}))


if __name__ == "__main__":
    main()
