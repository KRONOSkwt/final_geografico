"""Prepare official INE population-grid cells for the Phase 1 DSM/IDX1 pipeline."""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
import uuid
from typing import Any

INE_POPULATION_FILENAME = "ine_cpv2024_population_level7.geojson"
INE_PROVENANCE_FILENAME = "ine_cpv2024_population_level7.source.json"
INE_POPULATION_LAYER = (
    "CENSO_2024_E:Grilla Geoestadística Multiescalar - "
    "Población Censada 2024 (Nivel 7)"
)
INE_POPULATION_ATTRIBUTE = "tot_poblacion_total"
INE_SOURCE_POPULATION_PATH = "https://gsn.ine.gob.bo/geoserver/wfs"
POPULATION_OUTPUT_FILENAME = "population_raw_32720.gpkg"
TARGET_CRS = "EPSG:32720"


def normalize_ine_population(population_gdf: Any) -> tuple[Any, dict[str, Any]]:
    """Reproject full INE cells and calculate pre-clip area denominators."""
    import geopandas as gpd

    if population_gdf is None or len(population_gdf) == 0:
        raise ValueError("INE population source must contain at least one feature")
    if population_gdf.crs is None:
        raise ValueError("INE population source CRS is required")
    if INE_POPULATION_ATTRIBUTE not in population_gdf.columns:
        raise ValueError(f"INE population source is missing {INE_POPULATION_ATTRIBUTE}")
    if "id_numerico" not in population_gdf.columns:
        raise ValueError("INE population source is missing id_numerico")

    source_cell_ids = population_gdf["id_numerico"].tolist()
    if any(value is None for value in source_cell_ids) or len(set(source_cell_ids)) != len(
        source_cell_ids
    ):
        raise ValueError("INE population source cell IDs must be present and unique")

    populations: list[int] = []
    for value in population_gdf[INE_POPULATION_ATTRIBUTE].tolist():
        try:
            numeric = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError("INE population counts must be finite non-negative integers") from exc
        if not math.isfinite(numeric) or numeric < 0 or not numeric.is_integer():
            raise ValueError("INE population counts must be finite non-negative integers")
        populations.append(int(numeric))

    geometries = population_gdf.geometry
    if geometries.isna().any() or geometries.is_empty.any() or not geometries.is_valid.all():
        raise ValueError("INE population geometries must be non-empty and valid")
    if not geometries.geom_type.isin(("Polygon", "MultiPolygon")).all():
        raise ValueError("INE population geometries must be Polygon or MultiPolygon")

    projected = population_gdf.to_crs(TARGET_CRS)
    areas = projected.geometry.area.astype(float)
    if not areas.map(math.isfinite).all() or (areas <= 0.0).any():
        raise ValueError("INE population source geometries must have finite positive projected area")

    normalized = gpd.GeoDataFrame(
        {
            "source_cell_id": source_cell_ids,
            "population": populations,
            "area_m2_preclip": areas,
            "residential_area_m2_preclip": [0.0] * len(populations),
        },
        geometry=projected.geometry,
        crs=TARGET_CRS,
    )
    return normalized, {
        "source_provider": "Instituto Nacional de Estadistica de Bolivia (INE)",
        "source_title": "Censo de Poblacion y Vivienda 2024, multiscale population grid Level 7",
        "source_layer": INE_POPULATION_LAYER,
        "source_endpoint": INE_SOURCE_POPULATION_PATH,
        "source_population_attribute": INE_POPULATION_ATTRIBUTE,
        "source_feature_count": len(populations),
        "source_population_total": sum(populations),
        "source_crs": str(population_gdf.crs),
        "normalized_crs": TARGET_CRS,
        "area_denominator_method": (
            "Area of each full source geometry after reprojection to EPSG:32720, "
            "calculated before analysis-grid clipping"
        ),
        "residential_area_source_present": False,
        "attribution": "Instituto Nacional de Estadistica de Bolivia (INE), Censo de Poblacion y Vivienda 2024",
    }


def export_population_grid(
    population_gdf: Any,
    grid: GridSpec,
    output_path: Path,
) -> dict[str, Any]:
    """Write AOI-clipped population cells in WGS84 using the ETL's area denominator."""
    import geopandas as gpd
    from shapely.geometry import box

    required = {
        "source_cell_id",
        "population",
        "area_m2_preclip",
        "residential_area_m2_preclip",
    }
    missing = required.difference(population_gdf.columns)
    if missing:
        raise ValueError(f"Prepared population cells are missing columns: {sorted(missing)}")
    if population_gdf.crs is None or population_gdf.crs.to_epsg() != 32720:
        raise ValueError("Prepared population cells must use EPSG:32720")

    aoi = box(grid.utm_min_x, grid.utm_min_y, grid.utm_max_x, grid.utm_max_y)
    records: list[dict[str, Any]] = []
    population_in_aoi = 0.0
    for row in population_gdf.itertuples():
        geometry = row.geometry
        clipped = geometry.intersection(aoi)
        clipped_area = float(clipped.area)
        if clipped.is_empty or clipped_area <= 0.0:
            continue

        total_area = float(row.area_m2_preclip)
        residential_area = float(row.residential_area_m2_preclip or 0.0)
        denominator = residential_area if residential_area > 0.0 else total_area
        if not math.isfinite(denominator) or denominator <= 0.0:
            raise ValueError("Population source cell must have a finite positive pre-clip denominator")
        population = float(row.population) * clipped_area / denominator
        if not math.isfinite(population) or population < 0.0:
            raise ValueError("AOI population estimate must be finite and non-negative")

        records.append(
            {
                "cell_id": int(row.source_cell_id),
                "population": population,
                "area_m2": clipped_area,
                "source": "INE CPV 2024",
                "geometry": clipped,
            }
        )
        population_in_aoi += population

    if not records:
        raise ValueError("No INE population cells intersect the canonical AOI")

    output = gpd.GeoDataFrame(records, geometry="geometry", crs="EPSG:32720").to_crs(
        "EPSG:4326"
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = output_path.with_name(
        f".{output_path.stem}.{uuid.uuid4().hex}.tmp.geojson"
    )
    try:
        output.to_file(temp_path, driver="GeoJSON", index=False)
        os.replace(temp_path, output_path)
    finally:
        if temp_path.exists():
            temp_path.unlink()

    return {
        "population_grid_features": len(output),
        "population_in_aoi": population_in_aoi,
        "population_grid_crs": "EPSG:4326",
    }


def prepare_ine_population(raw_dir: Path) -> tuple[Any, dict[str, Any]]:
    """Validate the downloaded source and write the normalized full-cell GeoPackage."""
    import geopandas as gpd

    source_path = raw_dir / INE_POPULATION_FILENAME
    provenance_path = raw_dir / INE_PROVENANCE_FILENAME
    output_path = raw_dir / POPULATION_OUTPUT_FILENAME
    if not source_path.is_file() or not provenance_path.is_file():
        raise ValueError("INE population source provenance and GeoJSON are both required")

    try:
        provenance = json.loads(provenance_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Unable to read INE population source provenance: {exc}") from exc
    if (
        provenance.get("feature_type") != INE_POPULATION_LAYER
        or provenance.get("population_attribute") != INE_POPULATION_ATTRIBUTE
        or provenance.get("crs") != "EPSG:4326"
    ):
        raise ValueError("INE population source provenance does not match the expected layer contract")

    source_gdf = gpd.read_file(source_path)
    normalized, summary = normalize_ine_population(source_gdf)
    expected_count = provenance.get("feature_count")
    expected_total = provenance.get("population_sum_in_response")
    if expected_count != summary["source_feature_count"]:
        raise ValueError("INE population feature count does not match its provenance record")
    if expected_total != summary["source_population_total"]:
        raise ValueError("INE population total does not match its provenance record")

    temp_path = raw_dir / f".population_raw_32720.{uuid.uuid4().hex}.tmp.gpkg"
    try:
        normalized.to_file(temp_path, driver="GPKG", layer="population_raw_32720")
        os.replace(temp_path, output_path)
    finally:
        if temp_path.exists():
            temp_path.unlink()

    return normalized, summary
