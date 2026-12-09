"""Binary contract readers, writers, and validators for DEM/DSM, BUI1, triangle IDs, IDX1, and manifest."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import math
import os
from pathlib import Path
import struct
from typing import Any, Iterable, Sequence

from grid import GRID_COLS_DEFAULT, GRID_ROWS_DEFAULT, GridSpec

BUI1_MAGIC = b"BUI1"
IDX1_MAGIC = b"IDX1"
MAX_BUILDING_CELLS = 65535
DEFAULT_CELL_COUNT = GRID_COLS_DEFAULT * GRID_ROWS_DEFAULT


class ContractError(ValueError):
    """Raised when a binary artifact or manifest violates the Phase 1 contract."""


@dataclass(frozen=True, slots=True)
class BuildingMeshData:
    """In-memory representation of a BUI1 merged building mesh."""

    building_count: int
    positions: list[float]  # len == vertex_count * 3
    normals: list[float]    # len == vertex_count * 3
    uv_grid: list[float]    # len == vertex_count * 2
    indices: list[int]      # len == index_count (multiple of 3)

    @property
    def vertex_count(self) -> int:
        """Number of vertices in the mesh."""
        return len(self.positions) // 3

    @property
    def index_count(self) -> int:
        """Number of triangle indices in the mesh."""
        return len(self.indices)

    @property
    def triangle_count(self) -> int:
        """Number of triangles in the mesh."""
        return len(self.indices) // 3


@dataclass(frozen=True, slots=True)
class BuildingCells:
    """IDX1 building entry: positive unique ID and sorted unique cell indices."""

    building_id: int
    cell_indices: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class PopGroup:
    """IDX1 population group: non-negative finite weight per cell and unique cell indices."""

    pop_per_cell: float
    cell_indices: tuple[int, ...]


@dataclass(frozen=True, slots=True)
class MetricsIndexData:
    """In-memory representation of metrics_index.bin (IDX1)."""

    buildings: tuple[BuildingCells, ...]
    pop_groups: tuple[PopGroup, ...]


def sha256_file(path: Path) -> str:
    """Compute lowercase hex SHA-256 digest of a file."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(65536):
            digest.update(chunk)
    return digest.hexdigest()


def validate_float_grid(
    values: Sequence[float],
    expected_count: int = DEFAULT_CELL_COUNT,
    *,
    min_val: float | None = None,
    max_val: float | None = None,
    label: str = "grid",
) -> None:
    """Validate length, finiteness, and optional range of a float32 raster array."""
    if len(values) != expected_count:
        raise ContractError(f"{label}: expected {expected_count} values, got {len(values)}")
    for idx, val in enumerate(values):
        if not math.isfinite(val):
            raise ContractError(f"{label}: non-finite value at index {idx}: {val!r}")
        if min_val is not None and val < min_val:
            raise ContractError(f"{label}: value {val} at index {idx} below minimum {min_val}")
        if max_val is not None and val > max_val:
            raise ContractError(f"{label}: value {val} at index {idx} above maximum {max_val}")


def write_float32_grid(path: Path, values: Sequence[float], expected_count: int = DEFAULT_CELL_COUNT) -> None:
    """Write a raw little-endian float32 raster without header after validation."""
    validate_float_grid(values, expected_count=expected_count, label=path.name)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = struct.pack(f"<{expected_count}f", *values)
    path.write_bytes(payload)


def read_float32_grid(
    path: Path,
    expected_count: int = DEFAULT_CELL_COUNT,
    *,
    min_val: float | None = None,
    max_val: float | None = None,
) -> tuple[float, ...]:
    """Read and validate a raw little-endian float32 raster."""
    raw = path.read_bytes()
    expected_bytes = expected_count * 4
    if len(raw) != expected_bytes:
        raise ContractError(f"{path.name}: expected {expected_bytes} bytes, got {len(raw)}")
    values = struct.unpack(f"<{expected_count}f", raw)
    validate_float_grid(values, expected_count=expected_count, min_val=min_val, max_val=max_val, label=path.name)
    return values


def _validate_bui1_data(mesh: BuildingMeshData) -> None:
    if mesh.building_count < 0:
        raise ContractError("BUI1: building_count cannot be negative")
    if len(mesh.positions) % 3 != 0:
        raise ContractError("BUI1: positions length must be a multiple of 3")
    vertex_count = len(mesh.positions) // 3
    if len(mesh.normals) != vertex_count * 3:
        raise ContractError("BUI1: normals length mismatch")
    if len(mesh.uv_grid) != vertex_count * 2:
        raise ContractError("BUI1: uvGrid length mismatch")
    if len(mesh.indices) % 3 != 0:
        raise ContractError("BUI1: indexCount must be divisible by 3")

    for name, arr in (("positions", mesh.positions), ("normals", mesh.normals)):
        for i, val in enumerate(arr):
            if not math.isfinite(val):
                raise ContractError(f"BUI1: non-finite {name} value at {i}")

    for i, uv in enumerate(mesh.uv_grid):
        if not math.isfinite(uv) or uv < 0.0 or uv > 1.0:
            raise ContractError(f"BUI1: uvGrid[{i}]={uv!r} outside [0, 1]")

    for i, idx in enumerate(mesh.indices):
        if idx < 0 or idx >= vertex_count:
            raise ContractError(f"BUI1: index[{i}]={idx} out of vertex range [0, {vertex_count})")


def write_bui1(path: Path, mesh: BuildingMeshData) -> None:
    """Serialize and write a validated BUI1 binary mesh."""
    _validate_bui1_data(mesh)
    v_count = mesh.vertex_count
    i_count = mesh.index_count
    header = struct.pack("<4sIII", BUI1_MAGIC, v_count, i_count, mesh.building_count)
    pos_bytes = struct.pack(f"<{v_count * 3}f", *mesh.positions) if v_count else b""
    norm_bytes = struct.pack(f"<{v_count * 3}f", *mesh.normals) if v_count else b""
    uv_bytes = struct.pack(f"<{v_count * 2}f", *mesh.uv_grid) if v_count else b""
    idx_bytes = struct.pack(f"<{i_count}I", *mesh.indices) if i_count else b""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + pos_bytes + norm_bytes + uv_bytes + idx_bytes)


def read_bui1(path: Path) -> BuildingMeshData:
    """Read and strictly validate a BUI1 binary mesh."""
    raw = path.read_bytes()
    if len(raw) < 16:
        raise ContractError("BUI1: file shorter than 16-byte header")
    magic, v_count, i_count, b_count = struct.unpack_from("<4sIII", raw, 0)
    if magic != BUI1_MAGIC:
        raise ContractError(f"BUI1: invalid magic {magic!r}")
    expected_len = 16 + 32 * v_count + 4 * i_count
    if len(raw) != expected_len:
        raise ContractError(f"BUI1: expected {expected_len} bytes, got {len(raw)}")
    if i_count % 3 != 0:
        raise ContractError("BUI1: indexCount must be divisible by 3")

    offset = 16
    pos_count = v_count * 3
    uv_count = v_count * 2
    positions = list(struct.unpack_from(f"<{pos_count}f", raw, offset)) if v_count else []
    offset += pos_count * 4
    normals = list(struct.unpack_from(f"<{pos_count}f", raw, offset)) if v_count else []
    offset += pos_count * 4
    uv_grid = list(struct.unpack_from(f"<{uv_count}f", raw, offset)) if v_count else []
    offset += uv_count * 4
    indices = list(struct.unpack_from(f"<{i_count}I", raw, offset)) if i_count else []

    mesh = BuildingMeshData(
        building_count=b_count,
        positions=positions,
        normals=normals,
        uv_grid=uv_grid,
        indices=indices,
    )
    _validate_bui1_data(mesh)
    return mesh


def write_building_triangle_ids(path: Path, triangle_ids: Sequence[int]) -> None:
    """Write headerless uint32 LE triangle-to-building IDs."""
    for i, bid in enumerate(triangle_ids):
        if bid <= 0:
            raise ContractError(f"triangle_ids[{i}] must be positive, got {bid}")
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = struct.pack(f"<{len(triangle_ids)}I", *triangle_ids) if triangle_ids else b""
    path.write_bytes(payload)


def read_building_triangle_ids(
    path: Path,
    expected_triangle_count: int,
    valid_building_ids: set[int] | None = None,
) -> tuple[int, ...]:
    """Read and validate headerless uint32 LE triangle IDs against expected count and building set."""
    raw = path.read_bytes()
    expected_bytes = expected_triangle_count * 4
    if len(raw) != expected_bytes:
        raise ContractError(
            f"building_triangle_ids: expected {expected_bytes} bytes for {expected_triangle_count} triangles, got {len(raw)}"
        )
    ids = struct.unpack(f"<{expected_triangle_count}I", raw) if expected_triangle_count else ()
    for i, bid in enumerate(ids):
        if bid <= 0:
            raise ContractError(f"building_triangle_ids[{i}] must be positive, got {bid}")
        if valid_building_ids is not None and bid not in valid_building_ids:
            raise ContractError(f"building_triangle_ids[{i}]={bid} missing from valid building IDs")
    return ids


def _validate_idx1_data(data: MetricsIndexData, cell_count: int = DEFAULT_CELL_COUNT) -> None:
    seen_ids: set[int] = set()
    for b in data.buildings:
        if b.building_id <= 0:
            raise ContractError(f"IDX1: building_id must be positive, got {b.building_id}")
        if b.building_id in seen_ids:
            raise ContractError(f"IDX1: duplicate building_id {b.building_id}")
        seen_ids.add(b.building_id)
        k = len(b.cell_indices)
        if k < 1 or k > MAX_BUILDING_CELLS:
            raise ContractError(f"IDX1: building {b.building_id} cell count {k} outside [1, {MAX_BUILDING_CELLS}]")
        prev = -1
        for cell in b.cell_indices:
            if cell < 0 or cell >= cell_count:
                raise ContractError(f"IDX1: building {b.building_id} cell {cell} out of range [0, {cell_count - 1}]")
            if cell <= prev:
                raise ContractError(f"IDX1: building {b.building_id} cells must be strictly ascending and unique")
            prev = cell

    for g_idx, g in enumerate(data.pop_groups):
        if not math.isfinite(g.pop_per_cell) or g.pop_per_cell < 0.0:
            raise ContractError(f"IDX1: popGroup[{g_idx}] invalid weight {g.pop_per_cell!r}")
        m = len(g.cell_indices)
        if m < 1:
            raise ContractError(f"IDX1: popGroup[{g_idx}] must have m >= 1")
        seen_group_cells: set[int] = set()
        for cell in g.cell_indices:
            if cell < 0 or cell >= cell_count:
                raise ContractError(f"IDX1: popGroup[{g_idx}] cell {cell} out of range [0, {cell_count - 1}]")
            if cell in seen_group_cells:
                raise ContractError(f"IDX1: popGroup[{g_idx}] duplicate cell {cell}")
            seen_group_cells.add(cell)


def write_idx1(path: Path, data: MetricsIndexData, cell_count: int = DEFAULT_CELL_COUNT) -> None:
    """Serialize and write a validated IDX1 metrics index."""
    _validate_idx1_data(data, cell_count=cell_count)
    chunks = [struct.pack("<4sII", IDX1_MAGIC, len(data.buildings), len(data.pop_groups))]
    for b in data.buildings:
        k = len(b.cell_indices)
        chunks.append(struct.pack(f"<IH{k}I", b.building_id, k, *b.cell_indices))
    for g in data.pop_groups:
        m = len(g.cell_indices)
        chunks.append(struct.pack(f"<fI{m}I", g.pop_per_cell, m, *g.cell_indices))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"".join(chunks))


def read_idx1(path: Path, cell_count: int = DEFAULT_CELL_COUNT) -> MetricsIndexData:
    """Read and strictly validate an IDX1 metrics index with pre-read bounds checks."""
    raw = path.read_bytes()
    total_len = len(raw)
    if total_len < 12:
        raise ContractError("IDX1: file shorter than 12-byte header")
    magic, building_count, pop_group_count = struct.unpack_from("<4sII", raw, 0)
    if magic != IDX1_MAGIC:
        raise ContractError(f"IDX1: invalid magic {magic!r}")

    # Minimum possible bytes: each building >= 6+4=10 bytes, each pop group >= 8+4=12 bytes.
    if building_count * 10 + pop_group_count * 12 > total_len - 12:
        raise ContractError("IDX1: file size incompatible with header counts")

    offset = 12
    buildings: list[BuildingCells] = []
    for i in range(building_count):
        if offset + 6 > total_len:
            raise ContractError(f"IDX1: truncated building header at {i}")
        bid, k = struct.unpack_from("<IH", raw, offset)
        offset += 6
        if k < 1:
            raise ContractError(f"IDX1: building {bid} has k={k} < 1")
        needed = k * 4
        if offset + needed > total_len:
            raise ContractError(f"IDX1: truncated building cells for id={bid}")
        cells = struct.unpack_from(f"<{k}I", raw, offset)
        offset += needed
        buildings.append(BuildingCells(building_id=bid, cell_indices=cells))

    pop_groups: list[PopGroup] = []
    for i in range(pop_group_count):
        if offset + 8 > total_len:
            raise ContractError(f"IDX1: truncated popGroup header at {i}")
        weight, m = struct.unpack_from("<fI", raw, offset)
        offset += 8
        if m < 1:
            raise ContractError(f"IDX1: popGroup {i} has m={m} < 1")
        needed = m * 4
        if offset + needed > total_len:
            raise ContractError(f"IDX1: truncated popGroup cells at {i}")
        cells = struct.unpack_from(f"<{m}I", raw, offset)
        offset += needed
        pop_groups.append(PopGroup(pop_per_cell=weight, cell_indices=cells))

    if offset != total_len:
        raise ContractError(f"IDX1: trailing bytes after expected EOF ({total_len - offset} bytes)")

    data = MetricsIndexData(buildings=tuple(buildings), pop_groups=tuple(pop_groups))
    _validate_idx1_data(data, cell_count=cell_count)
    return data


def build_asset_record(processed_dir: Path, rel_path: str) -> dict[str, Any]:
    """Build manifest asset entry with path, size_bytes, and sha256."""
    full_path = processed_dir / rel_path
    if not full_path.is_file():
        raise ContractError(f"Missing asset for manifest: {full_path}")
    return {
        "path": rel_path,
        "size_bytes": full_path.stat().st_size,
        "sha256": sha256_file(full_path),
    }


def write_json_atomic(path: Path, payload: dict[str, Any]) -> None:
    """Write JSON atomically via temp file + os.replace so readers never see partial writes."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp_path, path)


def validate_manifest(processed_dir: Path, manifest_path: Path | None = None) -> dict[str, Any]:
    """Validate dataset_manifest.json structure, required metadata, and asset hashes/lengths."""
    mpath = manifest_path or (processed_dir / "dataset_manifest.json")
    if not mpath.is_file():
        raise ContractError(f"Manifest not found: {mpath}")
    return validate_manifest_candidate(processed_dir, json.loads(mpath.read_text(encoding="utf-8")))


def _validate_manifest_assets(processed_dir: Path, assets: Any) -> None:
    """Verify every declared manifest asset exists on disk with matching size and hash."""
    if not isinstance(assets, dict) or "spatial_config.json" not in assets:
        raise ContractError("Manifest assets must include spatial_config.json")

    for name, entry in assets.items():
        rel_path = entry.get("path")
        expected_size = entry.get("size_bytes")
        expected_hash = entry.get("sha256")
        if not rel_path or not isinstance(expected_size, int) or not expected_hash:
            raise ContractError(f"Manifest asset {name!r} has incomplete metadata")
        full = processed_dir / rel_path
        if not full.is_file():
            raise ContractError(f"Manifest asset {name!r} missing on disk: {full}")
        actual_size = full.stat().st_size
        if actual_size != expected_size:
            raise ContractError(f"Asset {name!r} size mismatch: expected {expected_size}, got {actual_size}")
        actual_hash = sha256_file(full)
        if actual_hash != expected_hash:
            raise ContractError(f"Asset {name!r} sha256 mismatch: expected {expected_hash}, got {actual_hash}")


def validate_manifest_candidate(processed_dir: Path, manifest: dict[str, Any]) -> dict[str, Any]:
    """Apply the analytical manifest contract to an in-memory payload and its on-disk assets."""
    if not manifest.get("dataset_id"):
        raise ContractError("Manifest missing non-empty dataset_id")
    if not manifest.get("vertical_datum"):
        raise ContractError("Manifest missing vertical_datum")

    dem_qual = manifest.get("dem_qualification")
    if not isinstance(dem_qual, dict) or not dem_qual.get("qualified"):
        raise ContractError("Manifest DEM qualification missing or not qualified")

    _validate_manifest_assets(processed_dir, manifest.get("assets"))
    return manifest


def validate_manifest_candidate_demo(processed_dir: Path, manifest: dict[str, Any]) -> dict[str, Any]:
    """Validate a DEMO-tier manifest; refuse any analytical qualification claim.

    Stricter than the analytical path: a demo manifest MUST be explicitly unqualified
    (``qualified: false``, ``tier: demo``, ``analytical_ready: false``). It can never
    pass while claiming analytical readiness, so an unqualified DEM cannot be smuggled
    into the analytical contract through the demo path.
    """
    if not manifest.get("dataset_id"):
        raise ContractError("Manifest missing non-empty dataset_id")
    if not manifest.get("vertical_datum"):
        raise ContractError("Manifest missing vertical_datum")
    if manifest.get("tier") != "demo":
        raise ContractError("Demo manifest must set tier='demo'")
    if manifest.get("analytical_ready") is not False:
        raise ContractError("Demo manifest must set analytical_ready=false")

    dem_qual = manifest.get("dem_qualification")
    if not isinstance(dem_qual, dict):
        raise ContractError("Demo manifest missing dem_qualification")
    if dem_qual.get("qualified"):
        raise ContractError("Demo manifest must NOT claim analytical DEM qualification")
    if dem_qual.get("tier") != "demo":
        raise ContractError("Demo dem_qualification must set tier='demo'")

    _validate_manifest_assets(processed_dir, manifest.get("assets"))
    return manifest


def validate_processed_binaries(processed_dir: Path) -> dict[str, int]:
    """Check processed binary formats against the grid and each other."""
    cfg = json.loads((processed_dir / "spatial_config.json").read_text(encoding="utf-8"))
    grid = GridSpec.from_spatial_config(cfg)

    dem = read_float32_grid(processed_dir / "dem.bin", expected_count=grid.cell_count)
    dsm = read_float32_grid(processed_dir / "dsm.bin", expected_count=grid.cell_count)
    for idx in range(grid.cell_count):
        if dsm[idx] < dem[idx]:
            raise ContractError(f"DSM[{idx}]={dsm[idx]} < DEM[{idx}]={dem[idx]}")

    mesh = read_bui1(processed_dir / "buildings_mesh.bin")
    idx1 = read_idx1(processed_dir / "metrics_index.bin", cell_count=grid.cell_count)
    valid_ids = {b.building_id for b in idx1.buildings}
    tri_ids = read_building_triangle_ids(
        processed_dir / "building_triangle_ids.bin",
        expected_triangle_count=mesh.triangle_count,
        valid_building_ids=valid_ids,
    )
    return {
        "grid_cells": grid.cell_count,
        "bui1_vertices": mesh.vertex_count,
        "bui1_triangles": len(tri_ids),
        "idx1_buildings": len(idx1.buildings),
        "idx1_pop_groups": len(idx1.pop_groups),
    }


def compute_coverage_from_idx1(
    idx1: MetricsIndexData,
    coverage_mask: Sequence[int],
    cell_area_m2: float = 156.25,
) -> dict[str, Any]:
    """Compute territorial metrics from an IDX1 index and a 0..5 coverage mask (for Phase 1/2 verification)."""
    covered_cells = sum(1 for v in coverage_mask if v >= 1)
    buildings_covered = sum(1 for b in idx1.buildings if any(coverage_mask[c] >= 1 for c in b.cell_indices))
    buildings_total = len(idx1.buildings)

    pop_total = 0.0
    pop_covered = 0.0
    for g in idx1.pop_groups:
        pop_total += g.pop_per_cell * len(g.cell_indices)
        pop_covered += g.pop_per_cell * sum(1 for c in g.cell_indices if coverage_mask[c] >= 1)

    return {
        "area_covered_km2": (covered_cells * cell_area_m2) / 1_000_000.0,
        "buildings_covered": buildings_covered,
        "buildings_total": buildings_total,
        "buildings_pct": (buildings_covered / buildings_total * 100.0) if buildings_total > 0 else None,
        "population_covered": pop_covered,
        "population_total": pop_total,
        "population_pct": (pop_covered / pop_total * 100.0) if pop_total > 0.0 else None,
    }
