"""Convert the local OSM buildings extract into `buildings_raw.geojson` for Stage 2.

Reads `data/raw/osm_buildings.json` (Overpass `out geom` for ways and relations) and
writes EPSG:4326 Polygon/MultiPolygon features preserving the attributes Stage 2 and
Stage 5 consume: `external_id`, `name`, explicit `height` -> `height_m`, and
`building:levels` -> `levels`. A missing height stays null so Stage 2's documented
area-based estimator (`sanitize_building_height`) fills it.

Relations are assembled from their member way rings (outer rings unioned); interior
holes are not reconstructed, which is acceptable for the small number of relation
buildings present and is recorded in the run summary.

Run:
    python etl/src/12_osm_buildings_geojson.py
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
from typing import Any


def _parse_height_m(value: str | None) -> float | None:
    """Extract a positive height in meters from an OSM `height` tag."""
    if not value:
        return None
    match = re.search(r"\d+(?:\.\d+)?", value)
    if not match:
        return None
    height = float(match.group(0))
    return height if height > 0.0 else None


def _parse_levels(value: str | None) -> int | None:
    """Extract a non-negative level count from an OSM `building:levels` tag."""
    if not value:
        return None
    match = re.search(r"\d+", value)
    return int(match.group(0)) if match else None


def _ring_from_geometry(geometry: list[dict[str, float]] | None) -> list[tuple[float, float]] | None:
    """Return a closed (lon, lat) ring from an Overpass geometry list, or None."""
    if not geometry or len(geometry) < 3:
        return None
    coords = [(float(pt["lon"]), float(pt["lat"])) for pt in geometry]
    if coords[0] != coords[-1]:
        coords.append(coords[0])
    if len(set(coords)) < 4:
        return None
    return coords


def _polygon_from_ring(ring: list[tuple[float, float]] | None) -> Any | None:
    if ring is None:
        return None
    from shapely.geometry import Polygon

    poly = Polygon(ring)
    if not poly.is_valid:
        poly = poly.buffer(0)
    return poly if (not poly.is_empty and poly.area > 0.0) else None


def _coerce_polygonal(geom: Any) -> Any | None:
    """Normalize any shapely geometry to Polygon/MultiPolygon (or None)."""
    if geom is None or geom.is_empty:
        return None
    from shapely.geometry import GeometryCollection, MultiPolygon, Polygon
    from shapely.ops import unary_union

    if isinstance(geom, (Polygon, MultiPolygon)):
        return geom
    if isinstance(geom, GeometryCollection):
        parts = [g for g in geom.geoms if isinstance(g, (Polygon, MultiPolygon))]
        if not parts:
            return None
        merged = unary_union(parts)
        return merged if isinstance(merged, (Polygon, MultiPolygon)) else None
    buffered = geom.buffer(0)
    return buffered if isinstance(buffered, (Polygon, MultiPolygon)) and not buffered.is_empty else None


def _way_geometry(element: dict[str, Any]) -> Any | None:
    return _coerce_polygonal(_polygon_from_ring(_ring_from_geometry(element.get("geometry"))))


def _relation_geometry(element: dict[str, Any]) -> Any | None:
    from shapely.ops import unary_union

    parts: list[Any] = []
    for member in element.get("members") or []:
        if member.get("type") != "way":
            continue
        poly = _polygon_from_ring(_ring_from_geometry(member.get("geometry")))
        if poly is not None:
            parts.append(poly)
    if not parts:
        return None
    return _coerce_polygonal(unary_union(parts))


def convert(osm_path: Path, out_path: Path) -> dict[str, int]:
    """Build `buildings_raw.geojson` from the OSM extract and return a run summary."""
    import geopandas as gpd

    document = json.loads(osm_path.read_text(encoding="utf-8"))
    elements = document.get("elements", [])

    rows: list[dict[str, Any]] = []
    ways_ok = 0
    relations_ok = 0
    skipped = 0
    for element in elements:
        element_type = element.get("type")
        if element_type == "way":
            geometry = _way_geometry(element)
            if geometry is None:
                skipped += 1
                continue
            ways_ok += 1
        elif element_type == "relation":
            geometry = _relation_geometry(element)
            if geometry is None:
                skipped += 1
                continue
            relations_ok += 1
        else:
            skipped += 1
            continue

        tags = element.get("tags") or {}
        rows.append(
            {
                "external_id": f"osm:{element_type}/{element.get('id')}",
                "name": tags.get("name"),
                "height_m": _parse_height_m(tags.get("height")),
                "levels": _parse_levels(tags.get("building:levels")),
                "building": tags.get("building"),
                "geometry": geometry,
            }
        )

    if not rows:
        raise ValueError(f"No usable building geometries found in {osm_path}")

    gdf = gpd.GeoDataFrame(rows, geometry="geometry", crs="EPSG:4326")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    gdf.to_file(out_path, driver="GeoJSON")

    return {
        "features": len(gdf),
        "ways": ways_ok,
        "relations": relations_ok,
        "skipped": skipped,
        "with_height": int(gdf["height_m"].notna().sum()),
        "with_levels": int(gdf["levels"].notna().sum()),
        "relation_holes_reconstructed": 0,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Convert local OSM buildings extract to buildings_raw.geojson")
    parser.add_argument("--osm-buildings", type=Path, default=Path("data/raw/osm_buildings.json"))
    parser.add_argument("--out", type=Path, default=Path("data/raw/buildings_raw.geojson"))
    args = parser.parse_args()
    summary = convert(args.osm_buildings, args.out)
    print(json.dumps({"stage": "12_osm_buildings_geojson", **summary}))


if __name__ == "__main__":
    main()
