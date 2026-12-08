"""Normalize local Overpass road and hydrography extracts for Phase 1 outputs."""

from __future__ import annotations

import json
import math
import os
from pathlib import Path
import uuid
from typing import Any

import geopandas as gpd
from shapely.geometry import (
    GeometryCollection,
    LineString,
    MultiLineString,
    MultiPolygon,
    Polygon,
    box,
)
from shapely.ops import unary_union

from contracts import write_json_atomic
from grid import GridSpec

_OSM_SOURCE = "OpenStreetMap contributors"
_OSM_LICENSE = "ODbL-1.0"


def _linear_parts(geometry: Any) -> list[Any]:
    if geometry.geom_type == "LineString":
        return [geometry]
    if geometry.geom_type == "MultiLineString":
        return list(geometry.geoms)
    if geometry.geom_type == "GeometryCollection":
        return [part for child in geometry.geoms for part in _linear_parts(child)]
    return []


def _polygon_parts(geometry: Any) -> list[Any]:
    if geometry.geom_type == "Polygon":
        return [geometry]
    if geometry.geom_type == "MultiPolygon":
        return list(geometry.geoms)
    if geometry.geom_type == "GeometryCollection":
        return [part for child in geometry.geoms for part in _polygon_parts(child)]
    return []


def _read_overpass(path: Path) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"Unable to read Overpass extract {path}: {exc}") from exc
    elements = document.get("elements")
    if not isinstance(elements, list):
        raise ValueError(f"Overpass extract {path} is missing an elements array")
    return document, elements


def normalize_overpass_layer(
    source_path: Path,
    grid: GridSpec,
    layer: str,
) -> gpd.GeoDataFrame:
    """Clip Overpass ways to the canonical AOI and return WGS84 GeoJSON-ready features."""
    if layer not in {"roads", "hydrography"}:
        raise ValueError(f"Unsupported OSM layer: {layer}")

    _, elements = _read_overpass(source_path)
    records: list[dict[str, Any]] = []
    for element in elements:
        if element.get("type") != "way":
            raise ValueError(
                f"OSM {layer} relation {element.get('id')} is not supported; "
                "relations are not supported and will not be silently omitted"
            )

        tags = element.get("tags") or {}
        if layer == "roads" and not tags.get("highway"):
            continue
        if layer == "hydrography" and not (
            tags.get("waterway") or tags.get("natural") == "water" or tags.get("water")
        ):
            continue

        geometry = element.get("geometry")
        if not isinstance(geometry, list) or len(geometry) < 2:
            raise ValueError(f"OSM {layer} way {element.get('id')} has no usable geometry")
        coordinates: list[tuple[float, float]] = []
        for point in geometry:
            try:
                lon, lat = float(point["lon"]), float(point["lat"])
            except (KeyError, TypeError, ValueError) as exc:
                raise ValueError(
                    f"OSM {layer} way {element.get('id')} has invalid coordinates"
                ) from exc
            if not math.isfinite(lon) or not math.isfinite(lat):
                raise ValueError(f"OSM {layer} way {element.get('id')} has non-finite coordinates")
            coordinates.append((lon, lat))

        closed = len(coordinates) >= 4 and coordinates[0] == coordinates[-1]
        is_water_polygon = layer == "hydrography" and closed and (
            tags.get("natural") == "water" or tags.get("water") or tags.get("landuse") == "reservoir"
        )
        shape = Polygon(coordinates) if is_water_polygon else LineString(coordinates)
        if shape.is_empty or not shape.is_valid:
            raise ValueError(f"OSM {layer} way {element.get('id')} has invalid geometry")

        if layer == "roads":
            record = {
                "id": int(element["id"]),
                "name": tags.get("name"),
                "road_class": tags["highway"],
                "source": _OSM_SOURCE,
                "geometry": shape,
            }
        else:
            record = {
                "id": int(element["id"]),
                "name": tags.get("name"),
                "waterway_type": (
                    tags.get("waterway") or tags.get("water") or tags.get("natural")
                ),
                "source": _OSM_SOURCE,
                "geometry": shape,
            }
        records.append(record)

    if not records:
        raise ValueError(f"Overpass extract {source_path} has no supported {layer} ways")

    source_gdf = gpd.GeoDataFrame(records, geometry="geometry", crs="EPSG:4326")
    projected = source_gdf.to_crs("EPSG:32720")
    aoi = box(grid.utm_min_x, grid.utm_min_y, grid.utm_max_x, grid.utm_max_y)
    clipped = projected.copy()
    clipped["geometry"] = clipped.geometry.intersection(aoi)
    clipped = clipped[~clipped.geometry.is_empty].copy()

    normalized_geometries = []
    keep_indices = []
    for index, geometry in clipped.geometry.items():
        parts = _polygon_parts(geometry) if layer == "hydrography" else []
        if layer == "hydrography" and not parts:
            parts = _linear_parts(geometry)
        elif layer == "roads":
            parts = _linear_parts(geometry)
        if not parts:
            continue
        normalized = unary_union(parts)
        if normalized.is_empty or not normalized.is_valid:
            continue
        if layer == "roads":
            if normalized.geom_type not in {"LineString", "MultiLineString"}:
                continue
            if normalized.length <= 0:
                continue
        elif normalized.geom_type in {"Polygon", "MultiPolygon"}:
            if normalized.area <= 0:
                continue
        elif normalized.geom_type in {"LineString", "MultiLineString"}:
            if normalized.length <= 0:
                continue
        else:
            continue
        keep_indices.append(index)
        normalized_geometries.append(normalized)

    clipped = clipped.loc[keep_indices].copy()
    clipped["geometry"] = normalized_geometries
    if clipped.empty:
        raise ValueError(f"No {layer} geometry intersects the canonical AOI")
    return clipped.to_crs("EPSG:4326").reset_index(drop=True)


def export_osm_layers(
    raw_dir: Path,
    processed_dir: Path,
    grid: GridSpec,
) -> dict[str, int]:
    """Write clipped roads and hydrography GeoJSON plus their OSM attribution record."""
    roads_path = raw_dir / "osm_roads.json"
    hydro_path = raw_dir / "osm_hydrography.json"
    roads = normalize_overpass_layer(roads_path, grid, "roads")
    hydrography = normalize_overpass_layer(hydro_path, grid, "hydrography")
    processed_dir.mkdir(parents=True, exist_ok=True)

    outputs = (
        (roads, processed_dir / "roads.geojson"),
        (hydrography, processed_dir / "hydrography.geojson"),
    )
    staged: list[tuple[Path, Path]] = []
    try:
        for frame, target in outputs:
            temp = processed_dir / f".{target.stem}-{uuid.uuid4().hex}.tmp.geojson"
            frame.to_file(temp, driver="GeoJSON", index=False)
            staged.append((temp, target))
        for temp, target in staged:
            os.replace(temp, target)
    finally:
        for temp, _ in staged:
            if temp.exists():
                temp.unlink()

    source_docs = {}
    for layer, source_path in (("roads", roads_path), ("hydrography", hydro_path)):
        document, _ = _read_overpass(source_path)
        osm3s = document.get("osm3s") or {}
        source_docs[layer] = {
            "raw_file": source_path.name,
            "generator": document.get("generator"),
            "snapshot_timestamp": osm3s.get("timestamp_osm_base"),
            "element_count": len(document["elements"]),
        }
    write_json_atomic(
        processed_dir / "osm_vector_qualification.json",
        {
            "source": _OSM_SOURCE,
            "license": _OSM_LICENSE,
            "attribution": "© OpenStreetMap contributors",
            "layers": source_docs,
            "outputs": {
                "roads.geojson": len(roads),
                "hydrography.geojson": len(hydrography),
            },
        },
    )
    return {"roads_count": len(roads), "hydrography_count": len(hydrography)}
