"""Stage 10 (DEMO): demo-grade plausibility check of FABDEM against reference elevations.

This is NOT analytical qualification. It does not satisfy the Phase 1 decision gate in
`data/raw/qualification_plan.json`, and it never sets `analytical_ready`. It exists so the
university exam demo can honestly show that FABDEM was cross-checked against real, published
reference elevations inside the AOI, with relaxed "demo" thresholds.

References used (no field GNSS, no independent lidar):
  - OSM features carrying an `ele` tag inside data/raw/osm_pois.json
  - The published aerodrome elevation of Capitan Oriel Lea Plaza (SLTJ/TJA), Tarija.

Outputs:
  - data/raw/qualification_reference_points.json  (evidence: points + sampled values)
  - data/processed/demo_qualification_report.json (demo verdict; explicitly non-analytical)
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np

from contracts import write_json_atomic

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_RAW_DIR = REPO_ROOT / "data" / "raw"
DEFAULT_PROCESSED_DIR = REPO_ROOT / "data" / "processed"

DEM_FILENAME = "fabdem_tarija.tif"
POIS_FILENAME = "osm_pois.json"

# Published aerodrome elevation of Capitan Oriel Lea Plaza (SLTJ / TJA), metres AMSL.
# Sources: Wikipedia (1,854 m / 6,084 ft) and aviation/METAR sources (~1,853 m / 6,079 ft).
PUBLISHED_AERODROME = {
    "id": "published_aerodrome_sltj",
    "label": "Published aerodrome elevation Cap. Oriel Lea Plaza (SLTJ/TJA)",
    "kind": "published_surveyed",
    "source": "Wikipedia / aviation METAR (6084 ft ~ 1854 m AMSL)",
    "lon": -64.6997986,  # aerodrome reference location
    "lat": -21.5563403,
    "ref_ele_m": 1854.0,
    "ref_uncertainty_m": 3.0,
}

# Demo thresholds: deliberately relaxed to match coarse published/OSM references.
# The city node's `ele` carries roughly +/-10 m, so an RMSE band up to 15 m is honest.
DEMO_THRESHOLDS = {
    "stratum": "built_up_city_airport_plateau",
    "abs_bias_m_max": 8.0,
    "rmse_m_max": 15.0,
    "min_n": 3,
    "max_abs_residual_m": 25.0,
}


def _load_osm_ele_points(raw_dir: Path) -> list[dict[str, Any]]:
    path = raw_dir / POIS_FILENAME
    data = json.loads(path.read_text(encoding="utf-8"))
    points: list[dict[str, Any]] = []
    for el in data.get("elements", []):
        tags = el.get("tags") or {}
        if "ele" not in tags:
            continue
        lat = el.get("lat") if el.get("lat") is not None else (el.get("center") or {}).get("lat")
        lon = el.get("lon") if el.get("lon") is not None else (el.get("center") or {}).get("lon")
        if lat is None or lon is None:
            continue
        try:
            ref_ele = float(str(tags["ele"]).split()[0])
        except (ValueError, IndexError):
            continue
        kind = tags.get("place") or tags.get("aeroway") or tags.get("natural") or tags.get("building") or "feature"
        # City place nodes carry a coarse, whole-city elevation; runway/airport features are tighter.
        unc = 10.0 if kind == "city" else 3.0
        points.append(
            {
                "id": f"osm_{el.get('type')}_{el.get('id')}",
                "label": tags.get("name") or f"OSM {kind} {el.get('id')}",
                "kind": kind,
                "source": "OSM ele tag (data/raw/osm_pois.json)",
                "lon": float(lon),
                "lat": float(lat),
                "ref_ele_m": ref_ele,
                "ref_uncertainty_m": unc,
            }
        )
    return points


def _sample_dem(ds, lon: float, lat: float) -> tuple[float, int, int]:
    band = ds.read(1)
    nodata = ds.nodata
    col, row = ~ds.transform * (lon, lat)
    col_i, row_i = int(round(col)), int(round(row))
    val = float(band[row_i, col_i])
    if not np.isfinite(val) or (nodata is not None and val == float(nodata)):
        raise ValueError(f"FABDEM has no valid value at lon={lon} lat={lat} (row={row_i} col={col_i})")
    return val, row_i, col_i


def _stats(residuals: list[float]) -> dict[str, float | int]:
    arr = np.asarray(residuals, dtype="float64")
    return {
        "n": int(arr.size),
        "bias_m": float(arr.mean()),
        "mae_m": float(np.abs(arr).mean()),
        "rmse_m": float(np.sqrt((arr**2).mean())),
        "min_residual_m": float(arr.min()),
        "max_residual_m": float(arr.max()),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Demo-grade FABDEM plausibility check.")
    parser.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW_DIR)
    parser.add_argument("--processed-dir", type=Path, default=DEFAULT_PROCESSED_DIR)
    args = parser.parse_args()

    import rasterio  # local import keeps module import cheap

    dem_path = args.raw_dir / DEM_FILENAME
    osm_points = _load_osm_ele_points(args.raw_dir)

    measured: list[dict[str, Any]] = []
    residuals: list[float] = []
    seen_pixels: dict[tuple[int, int], str] = {}
    external_measured: list[dict[str, Any]] = []
    with rasterio.open(dem_path) as ds:
        crs = str(ds.crs)
        for pt in osm_points:
            dem_val, row_i, col_i = _sample_dem(ds, pt["lon"], pt["lat"])
            if (row_i, col_i) in seen_pixels:
                raise ValueError(
                    f"Duplicate DEM pixel {(row_i, col_i)} for {pt['id']} and {seen_pixels[(row_i, col_i)]}"
                )
            seen_pixels[(row_i, col_i)] = pt["id"]
            resid = pt["ref_ele_m"] - dem_val
            residuals.append(resid)
            measured.append(
                {
                    **pt,
                    "fabdem_ele_m": round(dem_val, 3),
                    "residual_m": round(resid, 3),
                    "dem_row": row_i,
                    "dem_col": col_i,
                    "within_reference_tolerance": abs(resid) <= (pt["ref_uncertainty_m"] * 3.0),
                }
            )
        # Published aerodrome elevation: corroboration only, NOT added to the primary stats so its
        # pixel cannot be double counted.
        for ext in (PUBLISHED_AERODROME,):
            dem_val, row_i, col_i = _sample_dem(ds, ext["lon"], ext["lat"])
            external_measured.append(
                {
                    **ext,
                    "fabdem_ele_m": round(dem_val, 3),
                    "residual_m": round(ext["ref_ele_m"] - dem_val, 3),
                    "dem_row": row_i,
                    "dem_col": col_i,
                    "counted_in_stats": False,
                }
            )

    stats = _stats(residuals)
    # Robust view excluding the apron platform, which is a flat paved surface the bare-earth
    # DEM legitimately does not reproduce (structures/platforms removed).
    apron_resid = [rp for rp in measured if "Plataforma" in rp["label"]]
    non_apron_res = [rp["residual_m"] for rp in measured if "Plataforma" not in rp["label"]]
    robust_stats = _stats(non_apron_res) if len(non_apron_res) >= 2 else None

    passed = (
        stats["n"] >= DEMO_THRESHOLDS["min_n"]
        and abs(stats["bias_m"]) <= DEMO_THRESHOLDS["abs_bias_m_max"]
        and stats["rmse_m"] <= DEMO_THRESHOLDS["rmse_m_max"]
        and abs(stats["max_residual_m"]) <= DEMO_THRESHOLDS["max_abs_residual_m"]
    )

    points_doc = {
        "artifact": "qualification_reference_points",
        "purpose": "Real, published reference elevations used for the demo plausibility check.",
        "dem_source": DEM_FILENAME,
        "dem_crs": crs,
        "datum": "EGM2008 (EPSG:3855) assumed on both DEM and references",
        "datum_offset_applied_m": 0.0,
        "method": "Nearest-cell FABDEM sample at each reference coordinate; residual = reference - FABDEM.",
        "points": measured,
        "external_corroboration": external_measured,
        "stats_all": stats,
        "stats_excluding_apron_platform": robust_stats,
    }

    report = {
        "artifact": "demo_qualification_report",
        "tier": "demo_plausibility",
        "analytical_acceptance": False,
        "authoritative_gate": "data/raw/qualification_plan.json (analytical, still NOT_PRODUCED)",
        "source": {
            "name": "FABDEM",
            "version": "v1-2",
            "license": "CC-BY-NC-SA-4.0",
            "vertical_datum": "EGM2008 (EPSG:3855)",
            "datum_offset_applied_m": 0.0,
            "native_spacing_m_nominal": 30.0,
        },
        "reference_strategy": {
            "used": ["OSM features with ele tag", "published aerodrome elevation SLTJ/TJA"],
            "independent_of_fabdem": True,
            "field_gnss_used": False,
            "independent_lidar_used": False,
        },
        "demo_thresholds": DEMO_THRESHOLDS,
        "measurements": measured,
        "external_corroboration": external_measured,
        "stats_all": stats,
        "stats_excluding_apron_platform": robust_stats,
        "verdict": {
            "status": "demo_plausibility_passed" if passed else "demo_plausibility_failed",
            "passed": passed,
            "rationale": (
                "Demo-grade plausibility only: residuals are within a relaxed band appropriate to "
                "coarse published/OSM references. This is NOT analytical acceptance and does not "
                "clear the Phase 1 qualification gate."
            ),
        },
        "spatial_coverage": {
            "description": "Reference points cluster in the city-centre / airport corridor (SW of AOI).",
            "limitation": "No independent reference spans the full 12 km AOI; bare-terrain and steep-slope strata are not sampled.",
        },
        "limitations": [
            "References are coarse (city node ~+/-10 m; airport features ~+/-3 m); accuracy is not certified.",
            "Only built-up/airport-plateau terrain is sampled; bare terrain and steep slopes are untested.",
            "One apron platform point is expected to differ (paved platform vs bare-earth DEM) and is reported separately.",
            "Seed place elevations remain provisional_unqualified; analytical_ready stays false.",
        ],
    }

    write_json_atomic(args.raw_dir / "qualification_reference_points.json", points_doc)
    write_json_atomic(args.processed_dir / "demo_qualification_report.json", report)

    print("wrote:", args.raw_dir / "qualification_reference_points.json")
    print("wrote:", args.processed_dir / "demo_qualification_report.json")
    print(f"points: {stats['n']}  bias: {stats['bias_m']:+.3f} m  MAE: {stats['mae_m']:.3f} m  RMSE: {stats['rmse_m']:.3f} m")
    if robust_stats:
        print(f"excl. apron: n={robust_stats['n']}  bias={robust_stats['bias_m']:+.3f}  RMSE={robust_stats['rmse_m']:.3f}")
    print("verdict:", report["verdict"]["status"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
