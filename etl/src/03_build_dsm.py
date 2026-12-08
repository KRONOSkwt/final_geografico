"""Stage 3: Build dsm.bin, IDX1 (metrics_index.bin), and WGS84 population GeoJSON exports."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from contracts import (
    MAX_BUILDING_CELLS,
    BuildingCells,
    MetricsIndexData,
    PopGroup,
    read_float32_grid,
    write_float32_grid,
    write_idx1,
    write_json_atomic,
)
from grid import GridSpec
from population import (
    INE_POPULATION_FILENAME,
    INE_PROVENANCE_FILENAME,
    export_population_grid,
    prepare_ine_population,
)
from qualification import compute_dasymetric_cell_weights


def build_dsm_and_building_cells(
    dem_values: list[float] | tuple[float, ...],
    buildings_gdf: Any,
    grid: GridSpec,
) -> tuple[list[float], list[BuildingCells]]:
    """
    Compute DSM = DEM + max(building height) for cells with positive intersection area,
    and return sorted unique cell indices per building for IDX1.
    """
    from shapely.geometry import box

    dsm_heights = [0.0] * grid.cell_count
    building_cells: list[BuildingCells] = []

    for row in buildings_gdf.itertuples():
        bid = int(row.id)
        height_m = float(row.height_m)
        geom = row.geometry
        minx, miny, maxx, maxy = geom.bounds

        c_start = max(0, int((minx - grid.utm_min_x) // grid.pixel_size_m))
        c_end = min(grid.grid_cols - 1, int((maxx - grid.utm_min_x) // grid.pixel_size_m))
        r_start = max(0, int((grid.utm_max_y - maxy) // grid.pixel_size_m))
        r_end = min(grid.grid_rows - 1, int((grid.utm_max_y - miny) // grid.pixel_size_m))

        cells: list[int] = []
        for r in range(r_start, r_end + 1):
            cy_max = grid.utm_max_y - r * grid.pixel_size_m
            cy_min = cy_max - grid.pixel_size_m
            for c in range(c_start, c_end + 1):
                cx_min = grid.utm_min_x + c * grid.pixel_size_m
                cx_max = cx_min + grid.pixel_size_m
                cell_box = box(cx_min, cy_min, cx_max, cy_max)
                if geom.intersection(cell_box).area > 0.0:
                    idx = grid.cell_to_index(r, c)
                    cells.append(idx)
                    if height_m > dsm_heights[idx]:
                        dsm_heights[idx] = height_m

        if not cells:
            continue
        if len(cells) > MAX_BUILDING_CELLS:
            raise ValueError(f"Building {bid} intersects {len(cells)} cells (> {MAX_BUILDING_CELLS})")
        cells.sort()
        building_cells.append(BuildingCells(building_id=bid, cell_indices=tuple(cells)))

    dsm_values = [float(dem_values[i]) + dsm_heights[i] for i in range(grid.cell_count)]
    return dsm_values, building_cells


def build_population_groups(pop_gdf: Any, grid: GridSpec) -> tuple[list[PopGroup], dict[str, Any]]:
    """
    Build IDX1 PopGroups using pre-clipping area denominators (residential or total fallback).
    Returns (pop_groups, population_qualification_summary).
    """
    from shapely.geometry import box

    if pop_gdf is None or len(pop_gdf) == 0:
        return [], {"official_totals_present": False, "analytical_ready": False}

    groups: list[PopGroup] = []
    fallback_units = 0
    for row in pop_gdf.itertuples():
        unit_pop = float(row.population)
        total_area = float(row.area_m2_preclip)
        res_area = float(getattr(row, "residential_area_m2_preclip", 0.0) or 0.0)
        geom = row.geometry
        minx, miny, maxx, maxy = geom.bounds

        c_start = max(0, int((minx - grid.utm_min_x) // grid.pixel_size_m))
        c_end = min(grid.grid_cols - 1, int((maxx - grid.utm_min_x) // grid.pixel_size_m))
        r_start = max(0, int((grid.utm_max_y - maxy) // grid.pixel_size_m))
        r_end = min(grid.grid_rows - 1, int((grid.utm_max_y - miny) // grid.pixel_size_m))

        intersections: dict[int, float] = {}
        for r in range(r_start, r_end + 1):
            cy_max = grid.utm_max_y - r * grid.pixel_size_m
            cy_min = cy_max - grid.pixel_size_m
            for c in range(c_start, c_end + 1):
                cx_min = grid.utm_min_x + c * grid.pixel_size_m
                cx_max = cx_min + grid.pixel_size_m
                inter_area = geom.intersection(box(cx_min, cy_min, cx_max, cy_max)).area
                if inter_area > 0.0:
                    intersections[grid.cell_to_index(r, c)] = float(inter_area)

        if not intersections:
            continue

        _, contribs, mode = compute_dasymetric_cell_weights(unit_pop, total_area, res_area, intersections)
        if mode != "residential_area_preclip":
            fallback_units += 1

        # Group cells within this unit that share the same float32 weight.
        by_weight: dict[float, list[int]] = {}
        for idx, weight in contribs.items():
            by_weight.setdefault(float(weight), []).append(idx)
        for weight, cells in by_weight.items():
            cells.sort()
            groups.append(PopGroup(pop_per_cell=weight, cell_indices=tuple(cells)))

    return groups, {
        "official_totals_present": True,
        "analytical_ready": True,
        "fallback_total_area_units": fallback_units,
    }


def run(raw_dir: Path, processed_dir: Path) -> dict[str, Any]:
    """Execute Stage 3: generate dsm.bin, metrics_index.bin, and population GeoJSON exports."""
    import geopandas as gpd

    cfg = json.loads((processed_dir / "spatial_config.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_spatial_config(cfg)
    dem_values = read_float32_grid(processed_dir / "dem.bin", expected_count=grid.cell_count)

    buildings = gpd.read_file(raw_dir / "buildings_clipped_32720.gpkg")
    dsm_values, building_cells = build_dsm_and_building_cells(dem_values, buildings, grid)

    pop_path = raw_dir / "population_raw_32720.gpkg"
    ine_source_path = raw_dir / INE_POPULATION_FILENAME
    ine_provenance_path = raw_dir / INE_PROVENANCE_FILENAME
    population_source_summary: dict[str, Any] = {}
    if ine_source_path.is_file() or ine_provenance_path.is_file():
        pop_gdf, population_source_summary = prepare_ine_population(raw_dir)
    else:
        pop_gdf = gpd.read_file(pop_path) if pop_path.is_file() else None
    pop_groups, pop_qual = build_population_groups(pop_gdf, grid)
    pop_qual.update(population_source_summary)
    if pop_gdf is not None:
        pop_qual.update(
            export_population_grid(
                pop_gdf,
                grid,
                processed_dir / "population_grid.geojson",
            )
        )

    write_float32_grid(processed_dir / "dsm.bin", dsm_values, expected_count=grid.cell_count)
    write_idx1(
        processed_dir / "metrics_index.bin",
        MetricsIndexData(buildings=tuple(building_cells), pop_groups=tuple(pop_groups)),
        cell_count=grid.cell_count,
    )
    write_json_atomic(processed_dir / "population_qualification.json", pop_qual)
    return {"buildings_indexed": len(building_cells), "pop_groups": len(pop_groups)}


def main() -> None:
    parser = argparse.ArgumentParser(description="Stage 3: Build DSM and IDX1 metrics index")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    print(json.dumps({"stage": "03_build_dsm", **run(args.raw_dir, args.processed_dir)}))


if __name__ == "__main__":
    main()
