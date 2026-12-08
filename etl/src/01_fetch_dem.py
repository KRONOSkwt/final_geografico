"""Stage 1: Acquire, qualify, reproject, and export bare-earth DEM (dem.bin) and spatial_config.json."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from contracts import write_float32_grid, write_json_atomic
from grid import (
    ACQUISITION_MARGIN_M,
    GRID_COLS_DEFAULT,
    GRID_ROWS_DEFAULT,
    PIXEL_SIZE_M_DEFAULT,
    SOLAR_REF_LAT,
    SOLAR_REF_LON,
    Z_BASE_MSNM_DEFAULT,
    GridSpec,
)
from qualification import DemSourceMetadata


def compute_canonical_grid(z_base_msnm: float = Z_BASE_MSNM_DEFAULT) -> GridSpec:
    """Project Tarija reference (lon, lat) from EPSG:4326 to EPSG:32720 and build canonical 960x960 grid."""
    from pyproj import Transformer

    transformer = Transformer.from_crs("EPSG:4326", "EPSG:32720", always_xy=True)
    origin_x, origin_y = transformer.transform(SOLAR_REF_LON, SOLAR_REF_LAT)
    return GridSpec.centered_from_origin(
        origin_utm_x=float(origin_x),
        origin_utm_y=float(origin_y),
        z_base_msnm=z_base_msnm,
        grid_cols=GRID_COLS_DEFAULT,
        grid_rows=GRID_ROWS_DEFAULT,
        pixel_size_m=PIXEL_SIZE_M_DEFAULT,
    )


def reproject_dem_to_grid(
    input_geotiff: Path,
    grid: GridSpec,
    *,
    vertical_offset_m: float = 0.0,
) -> list[float]:
    """Reproject and resample a qualified bare-earth GeoTIFF onto the canonical 960x960 EPSG:32720 grid."""
    import numpy as np
    import rasterio
    from rasterio.transform import from_bounds
    from rasterio.warp import Resampling, reproject

    dst = np.full((grid.grid_rows, grid.grid_cols), np.nan, dtype=np.float32)
    dst_transform = from_bounds(
        grid.utm_min_x,
        grid.utm_min_y,
        grid.utm_max_x,
        grid.utm_max_y,
        grid.grid_cols,
        grid.grid_rows,
    )

    with rasterio.open(input_geotiff) as src:
        reproject(
            source=rasterio.band(src, 1),
            destination=dst,
            src_transform=src.transform,
            src_crs=src.crs,
            dst_transform=dst_transform,
            dst_crs="EPSG:32720",
            resampling=Resampling.bilinear,
            dst_nodata=np.nan,
        )

    if vertical_offset_m != 0.0:
        dst = dst + np.float32(vertical_offset_m)

    if not np.all(np.isfinite(dst)):
        bad = int(np.size(dst) - np.count_nonzero(np.isfinite(dst)))
        raise ValueError(f"Reprojected DEM contains {bad} non-finite/NoData cells")

    return dst.astype(np.float32).ravel().tolist()


def run(
    raw_dir: Path,
    processed_dir: Path,
    input_dem: Path | None = None,
    metadata: DemSourceMetadata | None = None,
    vertical_offset_m: float = 0.0,
) -> dict[str, Any]:
    """Execute Stage 1 DEM qualification, reprojection, and export."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    processed_dir.mkdir(parents=True, exist_ok=True)

    grid = compute_canonical_grid()
    write_json_atomic(processed_dir / "spatial_config.json", grid.to_spatial_config())

    dem_path = input_dem or (raw_dir / "fabdem_tarija.tif")
    if not dem_path.is_file():
        raise FileNotFoundError(
            f"Bare-earth DEM GeoTIFF not found at {dem_path}. "
            f"Acquire FABDEM (with +{ACQUISITION_MARGIN_M} m margin) before running Stage 1."
        )

    if metadata is None:
        raise ValueError("DemSourceMetadata must be explicitly provided and validated before exporting dem.bin")

    ok, errors = metadata.validate()
    if not ok:
        raise ValueError("DEM failed bare-earth qualification: " + "; ".join(errors))

    dem_values = reproject_dem_to_grid(dem_path, grid, vertical_offset_m=vertical_offset_m)
    write_float32_grid(processed_dir / "dem.bin", dem_values, expected_count=grid.cell_count)
    write_json_atomic(processed_dir / "dem_qualification.json", metadata.to_manifest_dict())
    return {"grid": grid.to_spatial_config(), "dem_cells": len(dem_values)}


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 1: Qualify and export Tarija bare-earth DEM")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    parser.add_argument("--input-dem", type=Path, default=None)
    parser.add_argument("--metadata-json", type=Path, required=True)
    parser.add_argument("--vertical-offset-m", type=float, default=0.0)
    args = parser.parse_args()

    meta_raw = json.loads(args.metadata_json.read_text(encoding="utf-8"))
    meta = DemSourceMetadata(**meta_raw)
    result = run(
        args.raw_dir,
        args.processed_dir,
        input_dem=args.input_dem,
        metadata=meta,
        vertical_offset_m=args.vertical_offset_m,
    )
    print(json.dumps({"stage": "01_fetch_dem", "dem_cells": result["dem_cells"]}))


if __name__ == "__main__":
    main()
