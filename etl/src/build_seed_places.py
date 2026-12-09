"""Build the verified Tarija place seed (`infra/seed_places.sql`) and its evidence record.

Every coordinate is resolved from a persisted OpenStreetMap snapshot under
`data/raw/seed_evidence/`; nothing is transcribed by hand. Elevations are sampled
from FABDEM V1.2 and are labelled provisional until the Phase 1 qualification
decision gate approves vertical thresholds (see `egm_lite_checklist.md`).

Run:
    python etl/src/build_seed_places.py
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass
import importlib
import json
import math
from pathlib import Path
import sys
from typing import Any, Callable

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from grid import BOUNDS_WGS84_DEFAULT, GridSpec  # noqa: E402

CATEGORIES: tuple[tuple[str, str, str, str], ...] = (
    ("telecom", "Infraestructura Telecom", "#06B6D4", "radio-tower"),
    ("salud", "Centros de Salud", "#EF4444", "hospital"),
    ("educacion", "Educación Superior y Escolar", "#3B82F6", "graduation-cap"),
    ("transporte", "Transporte y Conectividad", "#F59E0B", "bus"),
    ("espacios_publicos", "Plazas, Miradores y Cultura", "#10B981", "map-pin"),
)

ELEVATION_PROVISIONAL = "provisional_unqualified"
ELEVATION_DEMO_QUALIFIED = "demo_qualified"
ELEVATION_SOURCE_GRID = "fabdem_v1_2_canonical_grid"
ELEVATION_SOURCE_RASTER = "fabdem_v1_2_source_raster"

DEMO_QUALIFICATION_REPORT = "data/processed/demo_qualification_report.json"
DEMO_REFERENCE_POINTS = "data/raw/qualification_reference_points.json"


@dataclass(frozen=True, slots=True)
class SeedPlace:
    """One verified place. The seed key is the stable identity required by docs/02 §3.1.7."""

    seed_key: str
    name: str
    category_slug: str
    osm_type: str
    osm_id: int
    description: str
    useful_data: str


SEED_PLACES: tuple[SeedPlace, ...] = (
    SeedPlace(
        "osm:way/163307682", "Plaza Luis de Fuentes y Vargas", "espacios_publicos", "way", 163307682,
        "Plaza principal de Tarija, en el centro histórico, junto a la Catedral y la Casa de la Cultura.",
        "Kilómetro 0 histórico y centro cívico de la ciudad (OSM leisure=park, place=square, start_date=1771).",
    ),
    SeedPlace(
        "osm:node/10222712917", "Mirador de la Loma de San Juan", "espacios_publicos", "node", 10222712917,
        "Mirador urbano en la Loma de San Juan, con vista panorámica sobre la ciudad de Tarija.",
        "Punto panorámico elevado (OSM tourism=viewpoint), apto como referencia de línea de vista.",
    ),
    SeedPlace(
        "osm:way/403736446", "Parque Integral Los Chiquis", "espacios_publicos", "way", 403736446,
        "Parque recreativo al norte de Tarija, en la ribera del río Guadalquivir. La adenda lo nombra "
        "\"Parque Temático Tarija (Los Chiquis)\"; la entidad OSM vigente es este parque.",
        "Área recreativa de uso público (OSM leisure=park) al norte de la mancha urbana.",
    ),
    SeedPlace(
        "osm:way/403736415", "Estadio IV Centenario", "espacios_publicos", "way", 403736415,
        "Estadio principal de Tarija, usado para fútbol y eventos masivos.",
        "Recinto deportivo de alta concentración poblacional (OSM leisure=stadium, wikidata Q3058801).",
    ),
    SeedPlace(
        "osm:way/402924357", "Mercado Campesino", "espacios_publicos", "way", 402924357,
        "Principal centro de abastecimiento del norte de Tarija.",
        "Mercado de abastecimiento con alta densidad comercial (OSM amenity=marketplace).",
    ),
    SeedPlace(
        "osm:way/203166558", "Hospital Regional San Juan de Dios", "salud", "way", 203166558,
        "Hospital regional de tercer nivel de Tarija, en Calle Santa Cruz.",
        "Hospital de referencia regional (OSM amenity=hospital); Calle Santa Cruz.",
    ),
    SeedPlace(
        "osm:way/733437793", "Hospital Obrero", "salud", "way", 733437793,
        "Hospital de la Caja Nacional de Salud en Tarija.",
        "Hospital de la Caja Nacional de Salud (OSM amenity=hospital, operator=CNS).",
    ),
    SeedPlace(
        "osm:way/1086626300", "Hospital Materno Infantil Doctor Juan Manuel Jijena Durán", "salud", "way", 1086626300,
        "Hospital materno infantil de referencia en Tarija.",
        "Atención materno-infantil (OSM amenity=hospital); Calle Sisalima.",
    ),
    SeedPlace(
        "osm:way/753838577", "Hospital COSSMIL", "salud", "way", 753838577,
        "Hospital de la Corporación del Seguro Social Militar (COSSMIL) en Tarija.",
        "Hospital del seguro social militar (OSM amenity=hospital).",
    ),
    SeedPlace(
        "osm:way/94707526", "Campus Universitario UAJMS (El Tejar)", "educacion", "way", 94707526,
        "Campus central de la Universidad Autónoma Juan Misael Saracho, en la zona El Tejar.",
        "Campus universitario principal (OSM amenity=university, start_date=1946-06-06, operador público).",
    ),
    SeedPlace(
        "osm:node/2128610118", "Colegio San Bernardo", "educacion", "node", 2128610118,
        "Unidad educativa en el centro de Tarija.",
        "Unidad educativa (OSM amenity=school); Calle Corrado.",
    ),
    SeedPlace(
        "osm:way/505685919", "Postgrado UAJMS", "educacion", "way", 505685919,
        "Edificio de postgrado de la Universidad Autónoma Juan Misael Saracho.",
        "Sede de postgrado universitario (OSM amenity=university).",
    ),
    SeedPlace(
        "osm:way/458208038", "Terminal de Buses de Tarija", "transporte", "way", 458208038,
        "Terminal interdepartamental de buses de Tarija, en la Avenida Panamericana (zona Portillo).",
        "Terminal interdepartamental (OSM building=transportation, building:levels=2; "
        "amenity=bus_station en la relación OSM 19924161).",
    ),
    SeedPlace(
        "osm:way/103507980", "Terminal Aeropuerto Capitán Oriel Lea Plaza", "transporte", "way", 103507980,
        "Terminal de pasajeros del Aeropuerto Capitán Oriel Lea Plaza (IATA: TJA).",
        "Terminal aérea (OSM aeroway=terminal); operada por NAABOL; 2 niveles.",
    ),
    SeedPlace(
        "osm:node/7127548970", "Antena", "telecom", "node", 7127548970,
        "Mástil de comunicaciones móviles de 30 m con estructura de celosía de acero.",
        "Infraestructura de telecomunicaciones real (OSM man_made=mast, tower:type=communication, height=30).",
    ),
    SeedPlace(
        "osm:node/11328520504", "Torre de comunicaciones OSM 11328520504", "telecom", "node", 11328520504,
        "Torre de comunicaciones en el sector noroeste periurbano de Tarija. OSM no registra un nombre propio.",
        "Torre de telecomunicaciones real de 30 m (OSM man_made=tower, tower:type=communication, height=30).",
    ),
    SeedPlace(
        "osm:node/13356763127", "Torre de comunicaciones OSM 13356763127", "telecom", "node", 13356763127,
        "Torre de comunicaciones junto a la Terminal de Buses de Tarija. OSM no registra un nombre propio.",
        "Torre de telecomunicaciones real (OSM man_made=tower, tower:type=communication); altura no registrada.",
    ),
    SeedPlace(
        "osm:node/14143486268", "Torre de comunicaciones OSM 14143486268", "telecom", "node", 14143486268,
        "Torre de comunicaciones en el sector del aeropuerto. OSM no registra un nombre propio.",
        "Torre de telecomunicaciones real (OSM man_made=tower, tower:type=communication); altura no registrada.",
    ),
)


def _evidence_dir(raw_dir: Path) -> Path:
    return raw_dir / "seed_evidence"


def resolve_element_point(raw_dir: Path, osm_type: str, osm_id: int) -> dict[str, Any]:
    """Resolve a persisted OSM element to a WGS84 representative point.

    Nodes use their own coordinates. Ways prefer the bounding-box centre of their
    member nodes from an `/api/0.6/way/{id}/full.json` snapshot (same representative
    point as Overpass `out center`); when no full snapshot exists they fall back to
    the `center` recorded by the Overpass extract. Every branch records the artifact
    it used so the evidence file never claims provenance it does not have.
    """
    ev = _evidence_dir(raw_dir)

    if osm_type == "node":
        candidates = (
            raw_dir / "osm_pois.json",
            ev / "osm_telecom.json",
            ev / "osm_bus_stations.json",
            ev / f"osm_api_node_{osm_id}.json",
        )
        found_any = False
        matches: list[tuple[Path, dict[str, Any]]] = []
        for candidate in candidates:
            if not candidate.is_file():
                continue
            found_any = True
            payload = json.loads(candidate.read_text(encoding="utf-8"))
            for element in payload.get("elements", ()):
                if element.get("type") == "node" and element.get("id") == osm_id:
                    matches.append((candidate, element))
        if not found_any:
            raise FileNotFoundError(f"No persisted OSM extract found for node {osm_id} under {raw_dir}")
        if not matches:
            raise FileNotFoundError(f"Node {osm_id} not found in persisted OSM extracts under {raw_dir}")
        # Prefer a snapshot carrying element metadata (version/timestamp); Overpass
        # extracts built with plain `out` have none.
        candidate, element = next(
            ((c, e) for c, e in matches if e.get("version") is not None),
            matches[0],
        )
        return {
            "lon": float(element["lon"]),
            "lat": float(element["lat"]),
            "method": "node_coordinate",
            "artifact": candidate.relative_to(raw_dir.parent).as_posix(),
            "element_version": element.get("version"),
            "element_timestamp": element.get("timestamp"),
            "meta_available": element.get("version") is not None,
            "tags": element.get("tags") or {},
        }

    if osm_type == "way":
        artifact = ev / f"osm_api_way_{osm_id}_full.json"
        if artifact.is_file():
            payload = json.loads(artifact.read_text(encoding="utf-8"))
            way = next(
                (e for e in payload["elements"] if e.get("type") == "way" and e.get("id") == osm_id),
                None,
            )
            if way is None:
                raise ValueError(f"{artifact} does not contain way {osm_id}")
            coords = {
                e["id"]: (float(e["lon"]), float(e["lat"]))
                for e in payload["elements"]
                if e.get("type") == "node"
            }
            ids = [n["ref"] if isinstance(n, dict) else n for n in way.get("nodes", ())]
            points = [coords[i] for i in ids if i in coords]
            if not points:
                raise ValueError(f"Way {osm_id} has no resolvable member node coordinates")
            lons = [p[0] for p in points]
            lats = [p[1] for p in points]
            return {
                "lon": (min(lons) + max(lons)) / 2.0,
                "lat": (min(lats) + max(lats)) / 2.0,
                "method": "bbox_center_from_member_nodes",
                "artifact": artifact.relative_to(raw_dir.parent).as_posix(),
                "element_version": way.get("version"),
                "element_timestamp": way.get("timestamp"),
                "meta_available": way.get("version") is not None,
                "tags": way.get("tags") or {},
                "member_nodes": len(points),
            }

        pois = raw_dir / "osm_pois.json"
        if pois.is_file():
            payload = json.loads(pois.read_text(encoding="utf-8"))
            way = next(
                (e for e in payload.get("elements", ()) if e.get("type") == "way" and e.get("id") == osm_id),
                None,
            )
            if way is not None and isinstance(way.get("center"), dict):
                return {
                    "lon": float(way["center"]["lon"]),
                    "lat": float(way["center"]["lat"]),
                    "method": "overpass_out_center",
                    "artifact": pois.relative_to(raw_dir.parent).as_posix(),
                    "element_version": way.get("version"),
                    "element_timestamp": way.get("timestamp"),
                    "meta_available": way.get("version") is not None,
                    "tags": way.get("tags") or {},
                }

        raise FileNotFoundError(
            f"No persisted snapshot resolves way {osm_id}. Expected "
            f"{artifact} or a `center` in {pois}."
        )

    raise ValueError(f"Unsupported OSM element type {osm_type!r}")


def _bilinear(grid_values: list[float], grid: GridSpec, x: float, y: float) -> float:
    n = grid.grid_cols
    col = (x - grid.utm_min_x) / grid.pixel_size_m - 0.5
    row = (grid.utm_max_y - y) / grid.pixel_size_m - 0.5
    col = min(max(col, 0.0), grid.grid_cols - 1.0)
    row = min(max(row, 0.0), grid.grid_rows - 1.0)
    c0 = min(int(math.floor(col)), grid.grid_cols - 2)
    r0 = min(int(math.floor(row)), grid.grid_rows - 2)
    tx = col - c0
    ty = row - r0
    v00 = grid_values[r0 * n + c0]
    v01 = grid_values[r0 * n + c0 + 1]
    v10 = grid_values[(r0 + 1) * n + c0]
    v11 = grid_values[(r0 + 1) * n + c0 + 1]
    return (
        v00 * (1 - tx) * (1 - ty)
        + v01 * tx * (1 - ty)
        + v10 * (1 - tx) * ty
        + v11 * tx * ty
    )


def build_elevation_sampler(
    raw_dir: Path, grid: GridSpec
) -> Callable[[float, float, float, float], tuple[float, str]]:
    """Return a sampler that reads FABDEM V1.2 for a WGS84 point.

    Inside the canonical grid it reuses the Stage 1 reprojection code path, so the
    value is what `dem.bin` will contain. Outside the grid it samples the source
    raster directly and reports a different provenance.
    """
    stage1 = importlib.import_module("01_fetch_dem")
    dem_cells: list[float] | None = None

    def sample(lon: float, lat: float, utm_x: float, utm_y: float) -> tuple[float, str]:
        nonlocal dem_cells
        if grid.contains_utm(utm_x, utm_y):
            if dem_cells is None:
                dem_cells = stage1.reproject_dem_to_grid(raw_dir / "fabdem_tarija.tif", grid)
            return _bilinear(dem_cells, grid, utm_x, utm_y), ELEVATION_SOURCE_GRID

        import rasterio
        from pyproj import Transformer

        with rasterio.open(raw_dir / "fabdem_tarija.tif") as src:
            transformer = Transformer.from_crs("EPSG:4326", src.crs, always_xy=True)
            src_x, src_y = transformer.transform(lon, lat)
            bounds = src.bounds
            if not (bounds.left <= src_x <= bounds.right and bounds.bottom <= src_y <= bounds.top):
                raise ValueError(f"Point {lon},{lat} lies outside the FABDEM source raster")
            col_f, row_f = (~src.transform) * (src_x, src_y)
            col = col_f - 0.5
            row = row_f - 0.5
            c0 = min(max(int(math.floor(col)), 0), src.width - 2)
            r0 = min(max(int(math.floor(row)), 0), src.height - 2)
            tx = col - c0
            ty = row - r0
            window = src.read(1, window=((r0, r0 + 2), (c0, c0 + 2))).astype(float)
            nodata = src.nodata
            if nodata is not None and (window == nodata).any():
                raise ValueError(f"NoData in the FABDEM source raster around {lon},{lat}")
            value = (
                window[0, 0] * (1 - tx) * (1 - ty)
                + window[0, 1] * tx * (1 - ty)
                + window[1, 0] * (1 - tx) * ty
                + window[1, 1] * tx * ty
            )
            return float(value), ELEVATION_SOURCE_RASTER

    return sample


def _sql_literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _sql_number(value: float) -> str:
    return repr(float(value))


def render_sql(
    rows: list[dict[str, Any]],
    *,
    generated_from: str,
    elevation_status: str = ELEVATION_PROVISIONAL,
) -> str:
    """Render the idempotent seed script."""
    if elevation_status == ELEVATION_DEMO_QUALIFIED:
        elev_comment = (
            "-- `elev_msnm` values are FABDEM V1.2 samples validated to DEMO grade against real\n"
            "-- published/OSM reference elevations (see data/processed/demo_qualification_report.json).\n"
            "-- This is NOT analytical qualification; the Phase 1 analytical gate remains open."
        )
    else:
        elev_comment = (
            "-- `elev_msnm` values are FABDEM V1.2 samples and remain provisional until the\n"
            "-- Phase 1 qualification decision gate approves vertical thresholds."
        )
    category_rows = ",\n".join(
        f"    ({_sql_literal(slug)}, {_sql_literal(name)}, {_sql_literal(color)}, {_sql_literal(icon)})"
        for slug, name, color, icon in CATEGORIES
    )
    value_rows = ",\n".join(
        "    ({key}, {name}, {category}, {description}, {useful}, {lon}, {lat}, {elev})".format(
            key=_sql_literal(row["seed_key"]),
            name=_sql_literal(row["name"]),
            category=_sql_literal(row["category_slug"]),
            description=_sql_literal(row["description"]),
            useful=_sql_literal(row["useful_data"]),
            lon=_sql_number(row["lon"]),
            lat=_sql_number(row["lat"]),
            elev=_sql_number(row["elev_msnm"]),
        )
        for row in rows
    )

    return f"""-- Verified place seed: {len(CATEGORIES)} categories and {len(rows)} real Tarija places.
--
-- Source: OpenStreetMap contributors, ODbL 1.0. Per-place OSM element, snapshot
-- version/date and elevation provenance are recorded in infra/seed_places_evidence.json.
-- Generated by etl/src/build_seed_places.py from {generated_from}.
--
-- Idempotent by design: `place_seed_registry` stores the stable seed key of every
-- applied place. Re-running this file never duplicates rows, never overwrites edits
-- and never restores a place deleted through the API (see docs/02 §3.1.7).
--
{elev_comment}
--
-- Safe to run with `psql -f` or inside an existing transaction: no BEGIN/COMMIT here.

CREATE TABLE IF NOT EXISTS place_seed_registry (
    seed_key   TEXT PRIMARY KEY,
    place_id   INT UNIQUE REFERENCES places (id) ON DELETE SET NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO categories (slug, name, color_hex, icon_name) VALUES
{category_rows}
ON CONFLICT (slug) DO NOTHING;

DO $seed$
DECLARE
    item RECORD;
    v_category_id INT;
    v_place_id INT;
BEGIN
    FOR item IN
        SELECT * FROM (VALUES
{value_rows}
        ) AS s(seed_key, name, category_slug, description, useful_data, lon, lat, elev_msnm)
    LOOP
        CONTINUE WHEN EXISTS (
            SELECT 1 FROM place_seed_registry r WHERE r.seed_key = item.seed_key
        );

        SELECT id INTO v_category_id FROM categories c WHERE c.slug = item.category_slug;
        IF v_category_id IS NULL THEN
            RAISE EXCEPTION 'Seed category % is missing', item.category_slug;
        END IF;

        INSERT INTO places (name, category_id, description, useful_data, lon, lat, elev_msnm, geom)
        VALUES (
            item.name,
            v_category_id,
            item.description,
            item.useful_data,
            item.lon::float8,
            item.lat::float8,
            item.elev_msnm::real,
            ST_Transform(
                ST_SetSRID(ST_MakePoint(item.lon::float8, item.lat::float8), 4326),
                32720
            )
        )
        RETURNING id INTO v_place_id;

        INSERT INTO place_seed_registry (seed_key, place_id)
        VALUES (item.seed_key, v_place_id);
    END LOOP;
END
$seed$;
"""


def build(
    raw_dir: Path,
    out_sql: Path,
    out_evidence: Path,
    *,
    elevation_status: str = ELEVATION_PROVISIONAL,
) -> dict[str, Any]:
    """Resolve every seed place, sample elevations, and write the SQL and evidence files."""
    from pyproj import Transformer

    if elevation_status == ELEVATION_DEMO_QUALIFIED:
        elev_note = (
            "FABDEM V1.2 sample, rounded to 0.1 m. Demo-qualified against real published/OSM "
            "reference elevations (see data/processed/demo_qualification_report.json). "
            "NOT analytical qualification; the Phase 1 analytical gate remains open."
        )
    else:
        elev_note = (
            "FABDEM V1.2 sample, rounded to 0.1 m. Provisional: the Phase 1 "
            "qualification decision gate has not approved vertical thresholds."
        )

    stage1 = importlib.import_module("01_fetch_dem")
    grid = stage1.compute_canonical_grid()
    transformer = Transformer.from_crs("EPSG:4326", "EPSG:32720", always_xy=True)
    sampler = build_elevation_sampler(raw_dir, grid)

    lon_min, lat_min, lon_max, lat_max = (float(v) for v in BOUNDS_WGS84_DEFAULT)
    half_extent_m = (grid.utm_max_x - grid.utm_min_x) / 2.0
    rows: list[dict[str, Any]] = []
    evidence_places: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    seen_names: set[str] = set()

    for place in SEED_PLACES:
        if place.seed_key in seen_keys:
            raise ValueError(f"Duplicate seed key {place.seed_key}")
        if place.name.casefold() in seen_names:
            raise ValueError(f"Duplicate seed name {place.name}")
        seen_keys.add(place.seed_key)
        seen_names.add(place.name.casefold())

        point = resolve_element_point(raw_dir, place.osm_type, place.osm_id)
        lon, lat = point["lon"], point["lat"]
        inside_bbox = lon_min <= lon <= lon_max and lat_min <= lat <= lat_max
        if not inside_bbox:
            raise ValueError(
                f"{place.name} ({lon}, {lat}) falls outside bounds_wgs84 "
                f"{[lon_min, lat_min, lon_max, lat_max]}"
            )

        utm_x, utm_y = transformer.transform(lon, lat)
        inside_grid = grid.contains_utm(utm_x, utm_y)
        elevation, source = sampler(lon, lat, utm_x, utm_y)
        elev_msnm = round(elevation, 1)
        if not math.isfinite(elev_msnm) or not (1000.0 <= elev_msnm <= 3000.0):
            raise ValueError(f"{place.name} produced implausible elevation {elev_msnm}")

        rows.append(
            {
                "seed_key": place.seed_key,
                "name": place.name,
                "category_slug": place.category_slug,
                "description": place.description,
                "useful_data": place.useful_data,
                "lon": lon,
                "lat": lat,
                "elev_msnm": elev_msnm,
            }
        )
        evidence_places.append(
            {
                "seed_key": place.seed_key,
                "name": place.name,
                "category_slug": place.category_slug,
                "osm": {
                    "type": place.osm_type,
                    "id": place.osm_id,
                    "url": f"https://www.openstreetmap.org/{place.osm_type}/{place.osm_id}",
                    "version": point["element_version"],
                    "timestamp": point["element_timestamp"],
                    "meta_available": point["meta_available"],
                    "tags": point["tags"],
                },
                "point_method": point["method"],
                "evidence_artifact": point["artifact"],
                "lon": lon,
                "lat": lat,
                "utm": {"x": round(utm_x, 3), "y": round(utm_y, 3), "crs": "EPSG:32720"},
                "inside_bbox_wgs84": inside_bbox,
                "inside_analytical_grid": inside_grid,
                "cartographic_check": {
                    "bbox_wgs84": [lon_min, lat_min, lon_max, lat_max],
                    "inside_bbox_wgs84": inside_bbox,
                    "inside_analytical_grid": inside_grid,
                    "reprojection": "pyproj Transformer EPSG:4326 -> EPSG:32720 (always_xy)",
                    "grid_test": "GridSpec.contains_utm on the canonical 960x960 grid (12.5 m, 6000 m half-extent)",
                },
                "elev_msnm": elev_msnm,
                "elevation": {
                    "value_msnm": elev_msnm,
                    "source": source,
                    "status": elevation_status,
                    "vertical_datum": "EGM2008 (EPSG:3855)",
                    "note": elev_note,
                },
                "description": place.description,
                "useful_data": place.useful_data,
            }
        )

    category_counts: dict[str, int] = {}
    for row in rows:
        category_counts[row["category_slug"]] = category_counts.get(row["category_slug"], 0) + 1
    missing_categories = sorted({slug for slug, *_ in CATEGORIES} - set(category_counts))
    if missing_categories:
        raise ValueError(f"Seed does not cover categories {missing_categories}")
    if len(rows) < 15:
        raise ValueError(f"Seed has {len(rows)} places; the contract requires at least 15")

    if elevation_status == ELEVATION_DEMO_QUALIFIED:
        qualification_gate = {
            "status": "analytical_pending_demo_passed",
            "applies_to": "DEM vertical qualification thresholds and independent references",
            "reference": "egm_lite_checklist.md line 12 (qualification_plan.json decision gate)",
            "demo_tier": {
                "status": "demo_plausibility_passed",
                "report": DEMO_QUALIFICATION_REPORT,
                "reference_points": DEMO_REFERENCE_POINTS,
            },
            "effect": (
                "Seed elevations are demo_qualified for the university demo; analytical "
                "qualification remains pending and the analytical gate is still open."
            ),
        }
    else:
        qualification_gate = {
            "status": "pending_human_decision",
            "applies_to": "DEM vertical qualification thresholds and independent references",
            "reference": "egm_lite_checklist.md line 12 (qualification_plan.json decision gate)",
            "effect": "Seed elevations are provisional until the gate is approved.",
        }

    evidence = {
        "generated_by": "etl/src/build_seed_places.py",
        "source": "OpenStreetMap contributors",
        "license": "ODbL-1.0",
        "attribution": "© OpenStreetMap contributors",
        "bbox_wgs84": [lon_min, lat_min, lon_max, lat_max],
        "analytical_grid": {
            "crs": "EPSG:32720",
            "origin_utm": {"x": grid.origin_utm_x, "y": grid.origin_utm_y},
            "half_extent_m": half_extent_m,
            "pixel_size_m": grid.pixel_size_m,
            "grid_cols": grid.grid_cols,
            "grid_rows": grid.grid_rows,
        },
        "qualification_gate": qualification_gate,
        "place_count": len(rows),
        "category_counts": category_counts,
        "places": evidence_places,
    }

    out_sql.write_text(
        render_sql(rows, generated_from="data/raw/seed_evidence snapshots", elevation_status=elevation_status),
        encoding="utf-8",
    )
    out_evidence.parent.mkdir(parents=True, exist_ok=True)
    out_evidence.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    return {
        "places": len(rows),
        "categories": len(CATEGORIES),
        "category_counts": category_counts,
        "outside_analytical_grid": [r["name"] for r in evidence_places if not r["inside_analytical_grid"]],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build infra/seed_places.sql and its evidence record")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--out-sql", type=Path, default=Path("infra/seed_places.sql"))
    parser.add_argument("--out-evidence", type=Path, default=Path("infra/seed_places_evidence.json"))
    parser.add_argument(
        "--elevation-status",
        choices=[ELEVATION_PROVISIONAL, ELEVATION_DEMO_QUALIFIED],
        default=ELEVATION_PROVISIONAL,
        help="Elevation qualification label written into the seed evidence and SQL comments.",
    )
    args = parser.parse_args()
    summary = build(
        args.raw_dir,
        args.out_sql,
        args.out_evidence,
        elevation_status=args.elevation_status,
    )
    print(json.dumps({"stage": "build_seed_places", **summary}, ensure_ascii=True))


if __name__ == "__main__":
    main()
