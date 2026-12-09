"""Render offline basemaps from the DEM and vector layers.

Produces `basemap_utm.webp` (texture aligned to the canonical UTM grid, for the 3D
terrain) and `basemap.webp` (north-up EPSG:3857 overlay cropped to the AOI
`bounds_wgs84`, for the Leaflet 2D view). No remote tiles are fetched at build or
runtime. The raster is a shaded-relief terrain with hypsometric tint plus rasterized
roads and hydrography, derived from FABDEM V1.2 and OpenStreetMap data.

Run:
    python etl/src/13_build_basemaps.py
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys
from typing import Any

import numpy as np

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from contracts import read_float32_grid, write_json_atomic  # noqa: E402
from grid import GridSpec  # noqa: E402

UTM_CRS = "EPSG:32720"
WEB_CRS = "EPSG:3857"
UTM_TEXTURE_SIZE = 2048
WEB_TEXTURE_WIDTH = 2048

# Hypsometric color stops (elevation fraction -> RGB).
_TINT_STOPS = np.array([0.0, 0.25, 0.5, 0.72, 0.88, 1.0])
_TINT_COLORS = np.array(
    [
        [92, 132, 88],    # low valley green
        [150, 168, 110],  # green-tan
        [196, 176, 126],  # tan
        [170, 132, 96],   # brown
        [150, 146, 140],  # grey rock
        [238, 238, 240],  # summit white
    ],
    dtype=float,
)


def _hillshade(dem2d: np.ndarray, pixel: float, azimuth_deg: float = 315.0, altitude_deg: float = 45.0) -> np.ndarray:
    dy, dx = np.gradient(dem2d, pixel)
    slope = np.pi / 2.0 - np.arctan(np.hypot(dx, dy))
    aspect = np.arctan2(-dx, dy)
    azimuth = math.radians(azimuth_deg)
    altitude = math.radians(altitude_deg)
    shaded = np.sin(altitude) * np.sin(slope) + np.cos(altitude) * np.cos(slope) * np.cos(azimuth - aspect)
    return np.clip(shaded, 0.0, 1.0)


def _hypsometric_tint(dem2d: np.ndarray) -> np.ndarray:
    lo = float(dem2d.min())
    hi = float(dem2d.max())
    span = (hi - lo) or 1.0
    norm = np.clip((dem2d - lo) / span, 0.0, 1.0)
    channels = [np.interp(norm, _TINT_STOPS, _TINT_COLORS[:, c]) for c in range(3)]
    return np.stack(channels, axis=-1)


def _render_utm_grid(processed_dir: Path, grid: GridSpec) -> np.ndarray:
    import geopandas as gpd
    from rasterio.features import rasterize
    from rasterio.transform import from_origin

    rows, cols = grid.grid_rows, grid.grid_cols
    dem = read_float32_grid(processed_dir / "dem.bin", expected_count=grid.cell_count)
    dem2d = np.asarray(dem, dtype=float).reshape(rows, cols)

    tint = _hypsometric_tint(dem2d)
    shaded = _hillshade(dem2d, grid.pixel_size_m)
    rgb = tint * (0.42 + 0.58 * shaded[..., None])
    rgb = np.clip(rgb, 0.0, 255.0)

    transform = from_origin(grid.utm_min_x, grid.utm_max_y, grid.pixel_size_m, grid.pixel_size_m)

    def _burn(path: Path, color: tuple[int, int, int], dtype: str) -> None:
        if not path.is_file():
            return
        layer = gpd.read_file(path)
        if len(layer) == 0:
            return
        layer = layer.to_crs(UTM_CRS)
        geom_types = set(layer.geometry.geom_type.dropna())
        burn = [(geom, 1) for geom in layer.geometry if geom is not None and not geom.is_empty]
        if not burn:
            return
        mask = rasterize(burn, out_shape=(rows, cols), transform=transform, fill=0, dtype="uint8")
        rgb[mask == 1] = color

    _burn(processed_dir / "hydrography.geojson", (44, 110, 168), "uint8")
    _burn(processed_dir / "roads.geojson", (52, 52, 58), "uint8")
    return rgb.astype(np.uint8)


def _to_web_mercator(
    rgb_utm: np.ndarray, grid: GridSpec, bounds_wgs84: list[float]
) -> tuple[np.ndarray, list[float]]:
    from rasterio.transform import from_origin
    from rasterio.warp import reproject, transform_bounds

    left, bottom, right, top = transform_bounds("EPSG:4326", WEB_CRS, *bounds_wgs84)
    width = WEB_TEXTURE_WIDTH
    scale = (right - left) / width
    height = max(1, int(round((top - bottom) / scale)))

    dst = np.zeros((height, width, 3), dtype=np.uint8)
    dst_transform = from_origin(left, top, scale, scale)
    src_transform = from_origin(grid.utm_min_x, grid.utm_max_y, grid.pixel_size_m, grid.pixel_size_m)
    for band in range(3):
        reproject(
            source=rgb_utm[:, :, band].astype(np.uint8),
            destination=dst[:, :, band],
            src_transform=src_transform,
            src_crs=UTM_CRS,
            dst_transform=dst_transform,
            dst_crs=WEB_CRS,
            resampling=1,  # bilinear
        )
    return dst, [left, bottom, right, top]


def run(processed_dir: Path) -> dict[str, Any]:
    """Render and save both basemaps plus their provenance record."""
    from PIL import Image

    cfg = json.loads((processed_dir / "spatial_config.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_spatial_config(cfg)
    bounds_wgs84 = list(cfg["bounds_wgs84"])

    rgb_utm = _render_utm_grid(processed_dir, grid)
    utm_img = Image.fromarray(rgb_utm, mode="RGB").resize(
        (UTM_TEXTURE_SIZE, UTM_TEXTURE_SIZE), Image.BILINEAR
    )
    utm_img.save(processed_dir / "basemap_utm.webp", format="WEBP", quality=85, method=6)

    web_rgb, web_bounds = _to_web_mercator(rgb_utm, grid, bounds_wgs84)
    web_img = Image.fromarray(web_rgb, mode="RGB")
    web_img.save(processed_dir / "basemap.webp", format="WEBP", quality=85, method=6)

    provenance = {
        "tier": "demo",
        "analytical_acceptance": False,
        "products": {
            "basemap_utm.webp": {
                "crs": UTM_CRS,
                "size_px": [UTM_TEXTURE_SIZE, UTM_TEXTURE_SIZE],
                "purpose": "3D terrain texture aligned to the canonical grid",
            },
            "basemap.webp": {
                "crs": WEB_CRS,
                "size_px": [web_img.width, web_img.height],
                "bounds_web_mercator": [round(v, 3) for v in web_bounds],
                "bounds_wgs84": bounds_wgs84,
                "purpose": "Leaflet 2D image overlay",
            },
        },
        "sources": [
            {"name": "FABDEM V1.2", "license": "CC BY-NC-SA 4.0 (non-commercial)", "use": "terrain relief"},
            {"name": "OpenStreetMap contributors", "license": "ODbL 1.0", "use": "roads, hydrography"},
        ],
        "note": "Offline cartographic raster derived from DEM + vectors; not satellite imagery.",
    }
    write_json_atomic(processed_dir / "basemap_provenance.json", provenance)
    return {"basemap_utm_px": [UTM_TEXTURE_SIZE, UTM_TEXTURE_SIZE], "basemap_web_px": [web_img.width, web_img.height]}


def main() -> None:
    parser = argparse.ArgumentParser(description="Render offline UTM and Web-Mercator basemaps")
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    print(json.dumps({"stage": "13_build_basemaps", **run(args.processed_dir)}))


if __name__ == "__main__":
    main()
