"""Source qualification rules for bare-earth DEMs, building heights, and population."""

from __future__ import annotations

from dataclasses import asdict, dataclass
import math
from typing import Any

EXCLUDED_SOURCES = ("alos_sar_rtc", "alos_aux_dem", "copernicus_glo30_raw_analytical")
MIN_BUILDING_HEIGHT_M = 0.0
MAX_BUILDING_HEIGHT_M = 120.0


@dataclass(frozen=True, slots=True)
class DemSourceMetadata:
    """Provenance and qualification metadata required before publishing an analytical DEM."""

    source_name: str
    is_bare_earth: bool
    license_name: str
    provenance: str
    version_or_date: str
    native_spacing_m: float
    vertical_datum: str
    vertical_datum_converted: bool
    terrain_samples_checked: int = 0
    building_samples_checked: int = 0
    slope_samples_checked: int = 0
    nodata_count: int = 0
    nonfinite_count: int = 0

    def validate(self) -> tuple[bool, list[str]]:
        """Verify all Phase 1 bare-earth DEM qualification requirements."""
        errors: list[str] = []
        norm_name = self.source_name.strip().lower()
        if any(ex in norm_name for ex in EXCLUDED_SOURCES):
            errors.append(f"Source {self.source_name!r} is excluded as direct analytical DEM")
        if not self.is_bare_earth:
            errors.append("Analytical DEM must be bare-earth terrain")
        if not self.license_name.strip():
            errors.append("DEM license_name is required")
        if not self.provenance.strip():
            errors.append("DEM provenance is required")
        if not self.version_or_date.strip():
            errors.append("DEM version_or_date is required")
        if self.native_spacing_m <= 0 or not math.isfinite(self.native_spacing_m):
            errors.append("DEM native_spacing_m must be finite and positive")
        if not self.vertical_datum.strip():
            errors.append("DEM vertical_datum is required")
        if not self.vertical_datum_converted:
            errors.append("DEM must be converted to the documented vertical datum in meters above sea level")
        if self.terrain_samples_checked <= 0 or self.building_samples_checked <= 0 or self.slope_samples_checked <= 0:
            errors.append("Terrain, building, and slope qualification samples must all be checked")
        if self.nodata_count != 0 or self.nonfinite_count != 0:
            errors.append("Qualified analytical DEM must have zero NoData and zero non-finite values")
        return (len(errors) == 0, errors)

    def to_manifest_dict(self) -> dict[str, Any]:
        """Serialize qualification record for dataset_manifest.json."""
        ok, errors = self.validate()
        data = asdict(self)
        data["qualified"] = ok
        data["validation_errors"] = errors
        return data


def sanitize_building_height(height_m: float | None, area_m2: float) -> tuple[float, str]:
    """Validate or deterministically estimate building height within (0, 120] m."""
    if height_m is not None and math.isfinite(height_m):
        if MIN_BUILDING_HEIGHT_M < height_m <= MAX_BUILDING_HEIGHT_M:
            return (float(height_m), "source")
    if area_m2 < 80.0:
        return (3.5, "estimated")
    if area_m2 < 250.0:
        return (4.5, "estimated")
    return (6.0, "estimated")


def compute_dasymetric_cell_weights(
    unit_population: float,
    unit_total_area_m2: float,
    unit_residential_area_m2: float,
    cell_intersections_m2: dict[int, float],
) -> tuple[float, dict[int, float], str]:
    """
    Compute population contribution per cell using pre-clipping denominator.

    Uses residential area before clipping when positive; otherwise falls back to
    total unit area before clipping and records the reason.
    """
    if unit_population < 0 or not math.isfinite(unit_population):
        raise ValueError("unit_population must be finite and non-negative")
    if unit_total_area_m2 <= 0 or not math.isfinite(unit_total_area_m2):
        raise ValueError("unit_total_area_m2 must be finite and positive")

    if unit_residential_area_m2 > 0:
        denom = unit_residential_area_m2
        mode = "residential_area_preclip"
    else:
        denom = unit_total_area_m2
        mode = "total_area_preclip_fallback_no_residential"

    contributions: dict[int, float] = {}
    for cell_idx, inter_area in cell_intersections_m2.items():
        if inter_area > 0:
            contributions[cell_idx] = unit_population * (inter_area / denom)
    return (denom, contributions, mode)
