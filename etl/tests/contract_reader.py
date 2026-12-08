"""Independent byte-level oracle for docs 02 §3.1, 03 §6.2 and 04 §1.3."""

from collections.abc import Mapping
from dataclasses import dataclass
from hashlib import sha256
from itertools import pairwise
from math import floor, isfinite
from struct import unpack, unpack_from

CELL_COUNT = 921_600
SIDE = 960
STEP = 12.5
HALF_SPAN = 6000


@dataclass(frozen=True)
class GridReference:
    """North-up Phase 1 grid oracle (docs 04 §1.1)."""

    origin_x: float
    origin_y: float

    def index(self, row: int, col: int) -> int:
        if not (0 <= row < SIDE and 0 <= col < SIDE):
            raise ValueError("cell outside grid")
        return row * SIDE + col

    def center(self, row: int, col: int) -> tuple[float, float]:
        self.index(row, col)
        return (self.origin_x - HALF_SPAN + (col + 0.5) * STEP,
                self.origin_y + HALF_SPAN - (row + 0.5) * STEP)

    def cell(self, x: float, y: float) -> tuple[int, int] | None:
        west = self.origin_x - HALF_SPAN
        north = self.origin_y + HALF_SPAN
        if not (west <= x < self.origin_x + HALF_SPAN
                and self.origin_y - HALF_SPAN < y <= north):
            return None
        return floor((north - y) / STEP), floor((x - west) / STEP)

    def local(self, x: float, y: float, elevation: float, base: float) -> tuple[float, float, float]:
        return x - self.origin_x, elevation - base, self.origin_y - y

    def uv(self, x: float, y: float) -> tuple[float, float]:
        span = 2 * HALF_SPAN
        return ((x - (self.origin_x - HALF_SPAN)) / span,
                ((self.origin_y + HALF_SPAN) - y) / span)


def verify_manifest_assets(manifest: Mapping, blobs: Mapping[str, bytes]) -> None:
    """Verify listed assets by declared path; callers supply bytes, not filesystem access."""
    assets = manifest.get("assets")
    if not isinstance(assets, Mapping) or "spatial_config.json" not in assets:
        raise ValueError("manifest must list spatial_config.json")
    for name, entry in assets.items():
        if not isinstance(entry, Mapping):
            raise ValueError(f"{name}: invalid asset record")
        path = entry.get("path")
        if not isinstance(path, str) or not path or path not in blobs:
            raise ValueError(f"{name}: missing asset at declared path")
        data = blobs[path]
        size = entry.get("size_bytes")
        if type(size) is not int or size != len(data):
            raise ValueError(f"{name}: invalid size or size mismatch")
        digest = entry.get("sha256")
        if not isinstance(digest, str) or digest.lower() != sha256(data).hexdigest():
            raise ValueError(f"{name}: invalid SHA-256 or SHA-256 mismatch")


@dataclass(frozen=True)
class Mesh:
    building_count: int
    positions: tuple[float, ...]
    normals: tuple[float, ...]
    uv_grid: tuple[float, ...]
    indices: tuple[int, ...]


@dataclass(frozen=True)
class MetricsIndex:
    buildings: dict[int, tuple[int, ...]]
    population_groups: tuple[tuple[float, tuple[int, ...]], ...]


def read_elevations(data: bytes, *, nodata: float | None = None) -> tuple[float, ...]:
    """Decode raw row-major DEM or DSM; a finite sentinel requires external metadata."""
    if len(data) != CELL_COUNT * 4:
        raise ValueError("incorrect elevation byte length")
    values = unpack(f"<{CELL_COUNT}f", data)
    if not all(map(isfinite, values)):
        raise ValueError("nonfinite elevation")
    if nodata is not None and nodata in values:
        raise ValueError("NoData elevation")
    return values


def read_bui1(data: bytes) -> Mesh:
    if len(data) < 16 or data[:4] != b"BUI1":
        raise ValueError("invalid BUI1 header")
    vertices, count, buildings = unpack_from("<III", data, 4)
    if count % 3 or len(data) != 16 + 32 * vertices + 4 * count:
        raise ValueError("invalid BUI1 index count or byte length")
    positions = unpack_from(f"<{3 * vertices}f", data, 16)
    normals = unpack_from(f"<{3 * vertices}f", data, 16 + 12 * vertices)
    uv = unpack_from(f"<{2 * vertices}f", data, 16 + 24 * vertices)
    indices = unpack_from(f"<{count}I", data, 16 + 32 * vertices)
    if not all(map(isfinite, positions)) or not all(map(isfinite, normals)):
        raise ValueError("nonfinite BUI1 position or normal")
    if any(not 0 <= v <= 1 for v in uv):
        raise ValueError("invalid BUI1 UV")
    if any(i >= vertices for i in indices):
        raise ValueError("BUI1 vertex index out of range")
    return Mesh(buildings, positions, normals, uv, indices)


def read_triangle_ids(data: bytes, mesh: Mesh, idx: MetricsIndex) -> tuple[int, ...]:
    triangles = len(mesh.indices) // 3
    if len(data) != 4 * triangles:
        raise ValueError("incorrect triangle ID byte length")
    ids = unpack(f"<{triangles}I", data)
    if any(i == 0 or i not in idx.buildings for i in ids):
        raise ValueError("invalid triangle building ID")
    return ids


def read_idx1(data: bytes) -> MetricsIndex:
    if len(data) < 12 or data[:4] != b"IDX1":
        raise ValueError("invalid IDX1 header")
    building_count, group_count = unpack_from("<II", data, 4)
    offset = 12
    # Each record needs its prefix and at least one cell.
    if 10 * building_count + 12 * group_count > len(data) - offset:
        raise ValueError("IDX1 record counts exceed available bytes")

    def read_cells(count: int, reserved: int) -> tuple[int, ...]:
        nonlocal offset
        size = count * 4
        if not 1 <= count <= CELL_COUNT or size + reserved > len(data) - offset:
            raise ValueError("invalid IDX1 cell count")
        cells = unpack_from(f"<{count}I", data, offset)
        offset += size
        if any(cell >= CELL_COUNT for cell in cells):
            raise ValueError("IDX1 cell out of range")
        return cells

    buildings = {}
    for remaining in range(building_count - 1, -1, -1):
        building_id, count = unpack_from("<IH", data, offset)
        offset += 6
        if building_id == 0 or building_id in buildings:
            raise ValueError("invalid or duplicate IDX1 building ID")
        cells = read_cells(count, 10 * remaining + 12 * group_count)
        if any(a >= b for a, b in pairwise(cells)):
            raise ValueError("IDX1 building cells must be strictly ascending")
        buildings[building_id] = cells

    groups = []
    for remaining in range(group_count - 1, -1, -1):
        weight, count = unpack_from("<fI", data, offset)
        offset += 8
        if not isfinite(weight) or weight < 0:
            raise ValueError("invalid IDX1 population weight")
        cells = read_cells(count, 12 * remaining)
        if len(set(cells)) != count:
            raise ValueError("duplicate IDX1 population cell within group")
        groups.append((weight, cells))

    if offset != len(data):
        raise ValueError("trailing IDX1 bytes")
    return MetricsIndex(buildings, tuple(groups))
