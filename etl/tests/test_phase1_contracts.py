"""Phase 1 contract and unit tests for grid, IDX1, BUI1, DEM qualification, and manifest."""

from __future__ import annotations

import json
import math
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import contract_reader as oracle

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from contracts import (  # noqa: E402
    BuildingCells,
    BuildingMeshData,
    ContractError,
    MetricsIndexData,
    PopGroup,
    build_asset_record,
    compute_coverage_from_idx1,
    read_building_triangle_ids,
    read_bui1,
    read_float32_grid,
    read_idx1,
    write_building_triangle_ids,
    write_bui1,
    write_float32_grid,
    write_idx1,
    write_json_atomic,
)
from grid import GridSpec  # noqa: E402
from qualification import (  # noqa: E402
    DemSourceMetadata,
    compute_dasymetric_cell_weights,
    sanitize_building_height,
)
from validate_all import validate_processed_bundle  # noqa: E402


class AsymmetricGridContractTests(unittest.TestCase):
    """Verify north-up semi-open domain, asymmetric origin, corners, edges, and UV/local transforms."""

    def setUp(self) -> None:
        # Asymmetric grid: 5 cols x 4 rows, d=10.0, origin offset inside/asymmetric
        self.grid = GridSpec(
            utm_min_x=1000.0,
            utm_max_x=1050.0,
            utm_min_y=2000.0,
            utm_max_y=2040.0,
            origin_utm_x=1015.0,
            origin_utm_y=2025.0,
            z_base_msnm=1750.0,
            grid_cols=5,
            grid_rows=4,
            pixel_size_m=10.0,
        )

    def test_corners_and_centers(self) -> None:
        self.assertEqual(self.grid.cell_center_utm(0, 0), (1005.0, 2035.0))
        self.assertEqual(self.grid.cell_center_utm(0, 4), (1045.0, 2035.0))
        self.assertEqual(self.grid.cell_center_utm(3, 0), (1005.0, 2005.0))
        self.assertEqual(self.grid.cell_center_utm(3, 4), (1045.0, 2005.0))

        self.assertEqual(self.grid.utm_to_cell(1005.0, 2035.0), (0, 0))
        self.assertEqual(self.grid.utm_to_cell(1045.0, 2005.0), (3, 4))

    def test_semi_open_edges_and_out_of_domain(self) -> None:
        # West (min_x) and North (max_y) are inclusive
        self.assertEqual(self.grid.utm_to_cell(1000.0, 2040.0), (0, 0))
        self.assertEqual(self.grid.utm_to_cell(1000.0, 2000.0001), (3, 0))
        # East (max_x) and South (min_y) are exclusive
        self.assertIsNone(self.grid.utm_to_cell(1050.0, 2035.0))
        self.assertIsNone(self.grid.utm_to_cell(1005.0, 2000.0))
        # Outside domain
        self.assertIsNone(self.grid.utm_to_cell(999.9, 2020.0))
        self.assertIsNone(self.grid.utm_to_cell(1020.0, 2040.1))
        self.assertIsNone(self.grid.utm_to_cell(float("nan"), 2020.0))

    def test_negative_local_offsets_and_uv_north_smallest_v(self) -> None:
        # Point west and south of origin -> negative X, positive Z
        lx, ly, lz = self.grid.utm_to_local(1005.0, 2005.0, 1740.0)
        self.assertEqual((lx, ly, lz), (-10.0, -10.0, 20.0))
        self.assertEqual(self.grid.local_to_utm(lx, ly, lz), (1005.0, 2005.0, 1740.0))

        # North row (r=0) has smallest V
        _, v_north = self.grid.texel_uv(0, 2)
        _, v_south = self.grid.texel_uv(3, 2)
        self.assertLess(v_north, v_south)
        self.assertAlmostEqual(v_north, 0.5 / 4.0)
        self.assertAlmostEqual(v_south, 3.5 / 4.0)

        # Continuous local_to_uv matches texel_uv at cell center
        cx, cy = self.grid.cell_center_utm(1, 3)
        clx, _, clz = self.grid.utm_to_local(cx, cy, 1750.0)
        self.assertEqual(self.grid.local_to_uv(clx, clz), self.grid.texel_uv(1, 3))


class Idx1ContractTests(unittest.TestCase):
    """Verify IDX1 serialization, coverage logic on non-first cells, and malformed input rejection."""

    def test_two_buildings_non_first_cell_coverage_and_pop_group(self) -> None:
        idx1 = MetricsIndexData(
            buildings=(
                BuildingCells(building_id=10, cell_indices=(1, 4, 9)),
                BuildingCells(building_id=20, cell_indices=(12, 15)),
            ),
            pop_groups=(
                PopGroup(pop_per_cell=2.5, cell_indices=(4, 5)),
            ),
        )
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "metrics_index.bin"
            write_idx1(path, idx1, cell_count=20)
            loaded = read_idx1(path, cell_count=20)
            self.assertEqual(loaded, idx1)

        # Cover only cell 9 (not first cell of building 10) and cell 5 (in pop group)
        mask = [0] * 20
        mask[9] = 1
        mask[5] = 2
        metrics = compute_coverage_from_idx1(loaded, mask)
        self.assertEqual(metrics["buildings_covered"], 1)
        self.assertEqual(metrics["buildings_total"], 2)
        self.assertAlmostEqual(metrics["buildings_pct"], 50.0)
        self.assertAlmostEqual(metrics["population_covered"], 2.5)
        self.assertAlmostEqual(metrics["population_total"], 5.0)
        self.assertAlmostEqual(metrics["population_pct"], 50.0)

    def test_rejects_legacy_fixed_width_invalid_counts_and_truncated(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)

            # Old fixed-width / wrong magic
            bad_magic = tmp_path / "bad_magic.bin"
            bad_magic.write_bytes(b"OLD0" + b"\x00" * 32)
            with self.assertRaises(ContractError):
                read_idx1(bad_magic, cell_count=20)

            # Invalid header counts exceeding file size
            bad_counts = tmp_path / "bad_counts.bin"
            bad_counts.write_bytes(struct.pack("<4sII", b"IDX1", 100, 0) + b"\x00" * 16)
            with self.assertRaises(ContractError):
                read_idx1(bad_counts, cell_count=20)

            # Truncated building payload
            trunc = tmp_path / "trunc.bin"
            trunc.write_bytes(struct.pack("<4sII", b"IDX1", 1, 0) + struct.pack("<IH", 1, 2) + struct.pack("<I", 0))
            with self.assertRaises(ContractError):
                read_idx1(trunc, cell_count=20)

            # Trailing bytes
            valid = tmp_path / "valid.bin"
            write_idx1(
                valid,
                MetricsIndexData(
                    buildings=(BuildingCells(1, (0,)),),
                    pop_groups=(PopGroup(1.0, (0,)),),
                ),
                cell_count=20,
            )
            trailing = tmp_path / "trailing.bin"
            trailing.write_bytes(valid.read_bytes() + b"\x00")
            with self.assertRaises(ContractError):
                read_idx1(trailing, cell_count=20)


class QualificationAndBundleTests(unittest.TestCase):
    """Verify population conservation, height bounds, DEM qualification, BUI1, and manifest validation."""

    def test_population_conservation_half_clipped_unit(self) -> None:
        # Unit has population 100, total pre-clip area 400 m2, residential pre-clip area 200 m2.
        # Half of the residential area (100 m2) falls inside AOI across two cells (60 m2 and 40 m2).
        denom, contribs, mode = compute_dasymetric_cell_weights(
            unit_population=100.0,
            unit_total_area_m2=400.0,
            unit_residential_area_m2=200.0,
            cell_intersections_m2={0: 60.0, 1: 40.0},
        )
        self.assertEqual(denom, 200.0)
        self.assertEqual(mode, "residential_area_preclip")
        self.assertAlmostEqual(sum(contribs.values()), 50.0)

        # Zero residential area falls back to total pre-clip area
        denom2, contribs2, mode2 = compute_dasymetric_cell_weights(
            unit_population=100.0,
            unit_total_area_m2=400.0,
            unit_residential_area_m2=0.0,
            cell_intersections_m2={0: 100.0, 1: 100.0},
        )
        self.assertEqual(denom2, 400.0)
        self.assertEqual(mode2, "total_area_preclip_fallback_no_residential")
        self.assertAlmostEqual(sum(contribs2.values()), 50.0)

    def test_building_height_limits(self) -> None:
        self.assertEqual(sanitize_building_height(15.0, 100.0), (15.0, "source"))
        self.assertEqual(sanitize_building_height(0.0, 50.0), (3.5, "estimated"))
        self.assertEqual(sanitize_building_height(-5.0, 120.0), (4.5, "estimated"))
        self.assertEqual(sanitize_building_height(125.0, 300.0), (6.0, "estimated"))

    def test_dem_qualification_rules(self) -> None:
        bad_alos = DemSourceMetadata(
            source_name="ALOS_SAR_RTC_AUX",
            is_bare_earth=True,
            license_name="JAXA",
            provenance="ALOS",
            version_or_date="2024",
            native_spacing_m=12.5,
            vertical_datum="EGM2008",
            vertical_datum_converted=True,
            terrain_samples_checked=10,
            building_samples_checked=10,
            slope_samples_checked=10,
        )
        ok, errs = bad_alos.validate()
        self.assertFalse(ok)
        self.assertTrue(any("excluded" in e for e in errs))

        good_fabdem = DemSourceMetadata(
            source_name="FABDEM_v1-2",
            is_bare_earth=True,
            license_name="CC-BY-4.0",
            provenance="University of Bristol",
            version_or_date="v1-2",
            native_spacing_m=30.0,
            vertical_datum="EGM2008_msnm",
            vertical_datum_converted=True,
            terrain_samples_checked=25,
            building_samples_checked=25,
            slope_samples_checked=25,
        )
        ok, errs = good_fabdem.validate()
        self.assertTrue(ok, errs)

    def test_end_to_end_synthetic_bundle_validation(self) -> None:
        grid = GridSpec.centered_from_origin(321_234.5, 7_654_321.25, z_base_msnm=1800)
        with tempfile.TemporaryDirectory() as tmp:
            pdir = Path(tmp)
            write_json_atomic(pdir / "spatial_config.json", grid.to_spatial_config())
            dem = [1800.0] * grid.cell_count
            dsm = [1800.0] * grid.cell_count
            dsm[1927] = 1812.0
            write_float32_grid(pdir / "dem.bin", dem, expected_count=grid.cell_count)
            write_float32_grid(pdir / "dsm.bin", dsm, expected_count=grid.cell_count)

            mesh = BuildingMeshData(
                building_count=1,
                positions=[0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 12.0, 0.0],
                normals=[0.0, 1.0, 0.0] * 3,
                uv_grid=[0.5, 0.5, 0.6, 0.5, 0.5, 0.6],
                indices=[0, 1, 2],
            )
            write_bui1(pdir / "buildings_mesh.bin", mesh)
            write_building_triangle_ids(pdir / "building_triangle_ids.bin", [1])
            write_idx1(
                pdir / "metrics_index.bin",
                MetricsIndexData(
                    buildings=(BuildingCells(1, (5, 1927)),),
                    pop_groups=(PopGroup(10.0, (1927, 1928)),),
                ),
                cell_count=grid.cell_count,
            )

            dem_qual = DemSourceMetadata(
                source_name="FABDEM_v1-2",
                is_bare_earth=True,
                license_name="CC-BY-4.0",
                provenance="University of Bristol",
                version_or_date="v1-2",
                native_spacing_m=30.0,
                vertical_datum="EGM2008_msnm",
                vertical_datum_converted=True,
                terrain_samples_checked=5,
                building_samples_checked=5,
                slope_samples_checked=5,
            ).to_manifest_dict()

            asset_names = (
                "spatial_config.json",
                "dem.bin",
                "dsm.bin",
                "buildings_mesh.bin",
                "building_triangle_ids.bin",
                "metrics_index.bin",
            )
            manifest = {
                "dataset_id": "synthetic-test-001",
                "vertical_datum": "EGM2008_msnm",
                "analytical_ready": True,
                "dem_qualification": dem_qual,
                "assets": {name: build_asset_record(pdir, name) for name in asset_names},
            }
            write_json_atomic(pdir / "dataset_manifest.json", manifest)

            summary = validate_processed_bundle(pdir)
            self.assertEqual(summary["dataset_id"], "synthetic-test-001")
            self.assertEqual(summary["bui1_triangles"], 1)
            self.assertEqual(summary["idx1_buildings"], 1)

            published = json.loads((pdir / "dataset_manifest.json").read_bytes())
            blobs = {name: (pdir / name).read_bytes() for name in asset_names}
            oracle.verify_manifest_assets(published, blobs)
            damaged = {**blobs, "dem.bin": bytes(len(blobs["dem.bin"]))}
            with self.assertRaisesRegex(ValueError, "dem.bin:.*SHA-256"):
                oracle.verify_manifest_assets(published, damaged)
            with self.assertRaises(ValueError):
                oracle.read_idx1(blobs["metrics_index.bin"][:-1])

            actual = GridSpec.from_spatial_config(json.loads(blobs["spatial_config.json"]))
            reference = oracle.GridReference(321_234.5, 7_654_321.25)
            for row, col in ((0, 0), (0, 959), (959, 0), (959, 959), (2, 7)):
                with self.subTest(row=row, col=col):
                    x, y = reference.center(row, col)
                    self.assertEqual(actual.cell_center_utm(row, col), (x, y))
                    self.assertEqual(actual.utm_to_cell(x, y), (row, col))
                    self.assertEqual(actual.cell_to_index(row, col), reference.index(row, col))
                    local = actual.utm_to_local(x, y, 1790)
                    self.assertEqual(local, reference.local(x, y, 1790, 1800))
                    self.assertEqual(actual.texel_uv(row, col), reference.uv(x, y))
                    self.assertEqual(actual.local_to_uv(local[0], local[2]), reference.uv(x, y))
            for x, y in ((315_234.5, 7_654_321.25), (321_234.5, 7_660_321.25),
                         (327_234.5, 7_654_321.25), (321_234.5, 7_648_321.25),
                         (315_247.0, 7_660_308.75), (315_234.49, 7_654_321.25)):
                with self.subTest(x=x, y=y):
                    self.assertEqual(actual.utm_to_cell(x, y), reference.cell(x, y))
            dem_cells = oracle.read_elevations(blobs["dem.bin"])
            dsm_cells = oracle.read_elevations(blobs["dsm.bin"])
            self.assertEqual((dem_cells[1927], dsm_cells[1927], dsm_cells[1928]),
                             (1800.0, 1812.0, 1800.0))
            mesh = oracle.read_bui1(blobs["buildings_mesh.bin"])
            self.assertEqual(mesh.positions, (0, 0, 0, 1, 0, 0, 0, 12, 0))
            self.assertEqual(mesh.indices, (0, 1, 2))
            idx = oracle.read_idx1(blobs["metrics_index.bin"])
            self.assertEqual(idx.buildings, {1: (5, 1927)})
            self.assertEqual(idx.population_groups, ((10.0, (1927, 1928)),))
            self.assertEqual(oracle.read_triangle_ids(blobs["building_triangle_ids.bin"], mesh, idx), (1,))

            # Tampering with dem.bin must fail SHA-256 check
            (pdir / "dem.bin").write_bytes(b"\x00" * (grid.cell_count * 4))
            with self.assertRaises(ContractError):
                validate_processed_bundle(pdir)


class DemoManifestContractTests(unittest.TestCase):
    def _demo_manifest(self, pdir: Path, **overrides: object) -> dict:
        write_json_atomic(pdir / "spatial_config.json", {"grid_rows": 1})
        manifest = {
            "dataset_id": "demo-001",
            "vertical_datum": "EGM2008_msnm",
            "tier": "demo",
            "analytical_ready": False,
            "dem_qualification": {"qualified": False, "tier": "demo"},
            "assets": {"spatial_config.json": build_asset_record(pdir, "spatial_config.json")},
        }
        manifest.update(overrides)
        return manifest

    def test_demo_manifest_accepts_honest_demo_and_rejects_qualified_claims(self) -> None:
        from contracts import validate_manifest_candidate_demo

        with tempfile.TemporaryDirectory() as tmp:
            pdir = Path(tmp)
            validate_manifest_candidate_demo(pdir, self._demo_manifest(pdir))

            # A demo manifest must never claim analytical qualification.
            with self.assertRaisesRegex(ContractError, "must NOT claim analytical DEM qualification"):
                validate_manifest_candidate_demo(
                    pdir, self._demo_manifest(pdir, dem_qualification={"qualified": True, "tier": "demo"})
                )
            with self.assertRaisesRegex(ContractError, "analytical_ready=false"):
                validate_manifest_candidate_demo(pdir, self._demo_manifest(pdir, analytical_ready=True))
            with self.assertRaisesRegex(ContractError, "tier='demo'"):
                validate_manifest_candidate_demo(pdir, self._demo_manifest(pdir, tier="analytical"))

            # The strict analytical path still refuses an unqualified demo manifest.
            from contracts import validate_manifest_candidate

            with self.assertRaisesRegex(ContractError, "missing or not qualified"):
                validate_manifest_candidate(pdir, self._demo_manifest(pdir))


if __name__ == "__main__":
    unittest.main()
