"""Canonical EPSG:32720 grid, semi-open domain, and local 3D/UV coordinate transforms."""

from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any

SOLAR_REF_LON = -64.7343
SOLAR_REF_LAT = -21.5339
BOUNDS_WGS84_DEFAULT = [-64.7820, -21.5880, -64.6660, -21.4800]
GRID_COLS_DEFAULT = 960
GRID_ROWS_DEFAULT = 960
PIXEL_SIZE_M_DEFAULT = 12.5
HALF_EXTENT_M_DEFAULT = 6000.0
Z_BASE_MSNM_DEFAULT = 1750.0
ACQUISITION_MARGIN_M = 500.0


@dataclass(frozen=True, slots=True)
class GridSpec:
    """Immutable specification of a north-up metric raster grid in EPSG:32720."""

    utm_min_x: float
    utm_max_x: float
    utm_min_y: float
    utm_max_y: float
    origin_utm_x: float
    origin_utm_y: float
    z_base_msnm: float = Z_BASE_MSNM_DEFAULT
    grid_cols: int = GRID_COLS_DEFAULT
    grid_rows: int = GRID_ROWS_DEFAULT
    pixel_size_m: float = PIXEL_SIZE_M_DEFAULT

    def __post_init__(self) -> None:
        if self.grid_cols <= 0 or self.grid_rows <= 0:
            raise ValueError("grid_cols and grid_rows must be positive")
        if self.pixel_size_m <= 0 or not math.isfinite(self.pixel_size_m):
            raise ValueError("pixel_size_m must be finite and positive")
        expected_w = self.grid_cols * self.pixel_size_m
        expected_h = self.grid_rows * self.pixel_size_m
        if not math.isclose(self.utm_max_x - self.utm_min_x, expected_w, rel_tol=0.0, abs_tol=1e-6):
            raise ValueError("utm_max_x - utm_min_x does not match grid_cols * pixel_size_m")
        if not math.isclose(self.utm_max_y - self.utm_min_y, expected_h, rel_tol=0.0, abs_tol=1e-6):
            raise ValueError("utm_max_y - utm_min_y does not match grid_rows * pixel_size_m")

    @property
    def cell_count(self) -> int:
        """Total number of cells in the grid."""
        return self.grid_cols * self.grid_rows

    @classmethod
    def centered_from_origin(
        cls,
        origin_utm_x: float,
        origin_utm_y: float,
        z_base_msnm: float = Z_BASE_MSNM_DEFAULT,
        grid_cols: int = GRID_COLS_DEFAULT,
        grid_rows: int = GRID_ROWS_DEFAULT,
        pixel_size_m: float = PIXEL_SIZE_M_DEFAULT,
    ) -> GridSpec:
        """Build a canonical grid centered at (origin_utm_x, origin_utm_y)."""
        half_w = (grid_cols * pixel_size_m) / 2.0
        half_h = (grid_rows * pixel_size_m) / 2.0
        return cls(
            utm_min_x=origin_utm_x - half_w,
            utm_max_x=origin_utm_x + half_w,
            utm_min_y=origin_utm_y - half_h,
            utm_max_y=origin_utm_y + half_h,
            origin_utm_x=origin_utm_x,
            origin_utm_y=origin_utm_y,
            z_base_msnm=z_base_msnm,
            grid_cols=grid_cols,
            grid_rows=grid_rows,
            pixel_size_m=pixel_size_m,
        )

    @classmethod
    def from_spatial_config(cls, cfg: dict[str, Any]) -> GridSpec:
        """Construct a GridSpec from a parsed spatial_config.json dictionary."""
        return cls(
            utm_min_x=float(cfg["utm_min_x"]),
            utm_max_x=float(cfg["utm_max_x"]),
            utm_min_y=float(cfg["utm_min_y"]),
            utm_max_y=float(cfg["utm_max_y"]),
            origin_utm_x=float(cfg["origin_utm_x"]),
            origin_utm_y=float(cfg["origin_utm_y"]),
            z_base_msnm=float(cfg["z_base_msnm"]),
            grid_cols=int(cfg["grid_cols"]),
            grid_rows=int(cfg["grid_rows"]),
            pixel_size_m=float(cfg["pixel_size_m"]),
        )

    def to_spatial_config(self, bounds_wgs84: list[float] | None = None) -> dict[str, Any]:
        """Serialize to the canonical spatial_config.json schema."""
        return {
            "crs_metric": "EPSG:32720",
            "crs_geographic": "EPSG:4326",
            "grid_cols": self.grid_cols,
            "grid_rows": self.grid_rows,
            "pixel_size_m": self.pixel_size_m,
            "utm_min_x": self.utm_min_x,
            "utm_max_x": self.utm_max_x,
            "utm_min_y": self.utm_min_y,
            "utm_max_y": self.utm_max_y,
            "origin_utm_x": self.origin_utm_x,
            "origin_utm_y": self.origin_utm_y,
            "z_base_msnm": self.z_base_msnm,
            "bounds_wgs84": list(bounds_wgs84 or BOUNDS_WGS84_DEFAULT),
            "solar_reference": {"lat": SOLAR_REF_LAT, "lon": SOLAR_REF_LON},
        }

    def contains_utm(self, x: float, y: float) -> bool:
        """Check semi-open analytical domain: min_x <= x < max_x and min_y < y <= max_y."""
        if not (math.isfinite(x) and math.isfinite(y)):
            return False
        return (self.utm_min_x <= x < self.utm_max_x) and (self.utm_min_y < y <= self.utm_max_y)

    def utm_to_cell(self, x: float, y: float) -> tuple[int, int] | None:
        """Convert UTM (x, y) to (row, col), or None if outside the semi-open domain."""
        if not self.contains_utm(x, y):
            return None
        col = math.floor((x - self.utm_min_x) / self.pixel_size_m)
        row = math.floor((self.utm_max_y - y) / self.pixel_size_m)
        if row < 0 or row >= self.grid_rows or col < 0 or col >= self.grid_cols:
            return None
        return (row, col)

    def cell_center_utm(self, row: int, col: int) -> tuple[float, float]:
        """Return UTM (x, y) center of cell (row, col)."""
        if row < 0 or row >= self.grid_rows or col < 0 or col >= self.grid_cols:
            raise IndexError(f"cell ({row}, {col}) out of grid bounds")
        x = self.utm_min_x + (col + 0.5) * self.pixel_size_m
        y = self.utm_max_y - (row + 0.5) * self.pixel_size_m
        return (x, y)

    def cell_to_index(self, row: int, col: int) -> int:
        """Convert (row, col) to row-major linear index."""
        if row < 0 or row >= self.grid_rows or col < 0 or col >= self.grid_cols:
            raise IndexError(f"cell ({row}, {col}) out of grid bounds")
        return row * self.grid_cols + col

    def index_to_cell(self, idx: int) -> tuple[int, int]:
        """Convert linear index to (row, col)."""
        if idx < 0 or idx >= self.cell_count:
            raise IndexError(f"index {idx} out of range [0, {self.cell_count - 1}]")
        return (idx // self.grid_cols, idx % self.grid_cols)

    def utm_to_local(self, x: float, y: float, elev_msnm: float) -> tuple[float, float, float]:
        """Convert UTM + elevation (msnm) to anti-jitter local 3D (X, Y, Z) coordinates."""
        return (
            x - self.origin_utm_x,
            elev_msnm - self.z_base_msnm,
            self.origin_utm_y - y,
        )

    def local_to_utm(self, local_x: float, local_y: float, local_z: float) -> tuple[float, float, float]:
        """Convert local 3D (X, Y, Z) coordinates back to UTM (x, y, elev_msnm)."""
        return (
            local_x + self.origin_utm_x,
            self.origin_utm_y - local_z,
            local_y + self.z_base_msnm,
        )

    def texel_uv(self, row: int, col: int) -> tuple[float, float]:
        """Return texel-center UV for cell (row, col) with flipY=false (north at smallest V)."""
        if row < 0 or row >= self.grid_rows or col < 0 or col >= self.grid_cols:
            raise IndexError(f"cell ({row}, {col}) out of grid bounds")
        return ((col + 0.5) / self.grid_cols, (row + 0.5) / self.grid_rows)

    def local_to_uv(self, local_x: float, local_z: float) -> tuple[float, float]:
        """Compute continuous grid UV from local (X, Z) coordinates, clamped only by caller if needed."""
        min_local_x = self.utm_min_x - self.origin_utm_x
        span_x = self.utm_max_x - self.utm_min_x
        min_local_z = self.origin_utm_y - self.utm_max_y
        span_z = self.utm_max_y - self.utm_min_y
        return ((local_x - min_local_x) / span_x, (local_z - min_local_z) / span_z)
