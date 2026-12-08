"""Stage 4: Extrude clipped buildings into merged BUI1 mesh and building_triangle_ids.bin."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
from typing import Any

from contracts import (
    BuildingMeshData,
    read_float32_grid,
    write_building_triangle_ids,
    write_bui1,
)
from grid import GridSpec


def _dem_at_utm(dem_values: list[float] | tuple[float, ...], grid: GridSpec, x: float, y: float) -> float:
    cell = grid.utm_to_cell(x, y)
    if cell is None:
        # Clamp to nearest valid border cell for polygon vertices lying on utm_max_x / utm_min_y
        clamped_x = min(max(x, grid.utm_min_x), grid.utm_max_x - 1e-6)
        clamped_y = max(min(y, grid.utm_max_y), grid.utm_min_y + 1e-6)
        cell = grid.utm_to_cell(clamped_x, clamped_y)
        assert cell is not None
    return float(dem_values[grid.cell_to_index(cell[0], cell[1])])


def _clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def _extrude_polygon(
    poly: Any,
    building_id: int,
    height_m: float,
    dem_values: list[float] | tuple[float, ...],
    grid: GridSpec,
    positions: list[float],
    normals: list[float],
    uv_grid: list[float],
    indices: list[int],
    triangle_ids: list[int],
) -> None:
    import mapbox_earcut as earcut
    import numpy as np

    centroid = poly.centroid
    centroid_dem = _dem_at_utm(dem_values, grid, float(centroid.x), float(centroid.y))
    y_roof = centroid_dem + height_m - grid.z_base_msnm

    ext_coords = list(poly.exterior.coords)[:-1]
    if len(ext_coords) < 3:
        return

    rings_2d: list[list[tuple[float, float]]] = [ext_coords]
    for interior in poly.interiors:
        icoords = list(interior.coords)[:-1]
        if len(icoords) >= 3:
            rings_2d.append(icoords)

    min_dem = min(
        _dem_at_utm(dem_values, grid, float(x), float(y))
        for ring in rings_2d
        for x, y in ring
    )
    y_base = (min_dem - 2.0) - grid.z_base_msnm

    flat_2d: list[list[float]] = []
    ring_ends: list[int] = []
    roof_base_idx = len(positions) // 3

    for ring in rings_2d:
        for ux, uy in ring:
            lx, _, lz = grid.utm_to_local(float(ux), float(uy), grid.z_base_msnm)
            u, v = grid.local_to_uv(lx, lz)
            positions.extend((lx, y_roof, lz))
            normals.extend((0.0, 1.0, 0.0))
            uv_grid.extend((_clamp01(u), _clamp01(v)))
            flat_2d.append([lx, lz])
        ring_ends.append(len(flat_2d))

    tri_idx = earcut.triangulate_float64(
        np.array(flat_2d, dtype=np.float64),
        np.array(ring_ends, dtype=np.uint32),
    )
    for i in range(0, len(tri_idx), 3):
        a, b, c = int(tri_idx[i]), int(tri_idx[i + 1]), int(tri_idx[i + 2])
        indices.extend((roof_base_idx + a, roof_base_idx + c, roof_base_idx + b))
        triangle_ids.append(building_id)

    # Side walls for each ring
    for ring in rings_2d:
        n = len(ring)
        for i in range(n):
            x0, y0 = ring[i]
            x1, y1 = ring[(i + 1) % n]
            lx0, _, lz0 = grid.utm_to_local(float(x0), float(y0), grid.z_base_msnm)
            lx1, _, lz1 = grid.utm_to_local(float(x1), float(y1), grid.z_base_msnm)
            dx = lx1 - lx0
            dz = lz1 - lz0
            length = math.hypot(dx, dz)
            if length <= 1e-7:
                continue
            nx, nz = dz / length, -dx / length
            u0, v0 = _clamp01(grid.local_to_uv(lx0, lz0)[0]), _clamp01(grid.local_to_uv(lx0, lz0)[1])
            u1, v1 = _clamp01(grid.local_to_uv(lx1, lz1)[0]), _clamp01(grid.local_to_uv(lx1, lz1)[1])

            v_start = len(positions) // 3
            positions.extend(
                (
                    lx0, y_base, lz0,
                    lx1, y_base, lz1,
                    lx1, y_roof, lz1,
                    lx0, y_roof, lz0,
                )
            )
            normals.extend((nx, 0.0, nz) * 4)
            uv_grid.extend((u0, v0, u1, v1, u1, v1, u0, v0))
            indices.extend((v_start, v_start + 1, v_start + 2, v_start, v_start + 2, v_start + 3))
            triangle_ids.extend((building_id, building_id))


def build_bui1_from_geodataframe(
    buildings_gdf: Any,
    dem_values: list[float] | tuple[float, ...],
    grid: GridSpec,
) -> tuple[BuildingMeshData, list[int]]:
    """Extrude all polygons/multipolygons in buildings_gdf into a single BUI1 mesh."""
    positions: list[float] = []
    normals: list[float] = []
    uv_grid: list[float] = []
    indices: list[int] = []
    triangle_ids: list[int] = []

    for row in buildings_gdf.itertuples():
        bid = int(row.id)
        height_m = float(row.height_m)
        geom = row.geometry
        polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
        for poly in polys:
            if poly.geom_type == "Polygon" and poly.area > 0.0:
                _extrude_polygon(
                    poly,
                    bid,
                    height_m,
                    dem_values,
                    grid,
                    positions,
                    normals,
                    uv_grid,
                    indices,
                    triangle_ids,
                )

    mesh = BuildingMeshData(
        building_count=len(buildings_gdf),
        positions=positions,
        normals=normals,
        uv_grid=uv_grid,
        indices=indices,
    )
    return mesh, triangle_ids


def run(raw_dir: Path, processed_dir: Path) -> dict[str, Any]:
    """Execute Stage 4: export buildings_mesh.bin (BUI1) and building_triangle_ids.bin."""
    import geopandas as gpd

    cfg = json.loads((processed_dir / "spatial_config.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_spatial_config(cfg)
    dem_values = read_float32_grid(processed_dir / "dem.bin", expected_count=grid.cell_count)
    buildings = gpd.read_file(raw_dir / "buildings_clipped_32720.gpkg")

    mesh, tri_ids = build_bui1_from_geodataframe(buildings, dem_values, grid)
    write_bui1(processed_dir / "buildings_mesh.bin", mesh)
    write_building_triangle_ids(processed_dir / "building_triangle_ids.bin", tri_ids)
    return {
        "buildings": mesh.building_count,
        "vertices": mesh.vertex_count,
        "triangles": mesh.triangle_count,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 4: Export BUI1 mesh and triangle IDs")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    print(json.dumps({"stage": "04_export_mesh", **run(args.raw_dir, args.processed_dir)}))


if __name__ == "__main__":
    main()
