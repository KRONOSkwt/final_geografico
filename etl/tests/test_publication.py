import contextlib
import importlib
import io
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
stage = importlib.import_module("05_load_postgis")
import contracts
from grid import GridSpec


class PublicationTests(unittest.TestCase):
    def test_correctly_hashed_truncated_dem_does_not_reach_sql(self):
        with tempfile.TemporaryDirectory(prefix="auditoria-publication-") as tmp:
            processed = Path(tmp)
            grid = GridSpec.centered_from_origin(320000.0, 7618000.0, grid_cols=2, grid_rows=2)
            for name in stage.PUBLISHED_ASSETS:
                (processed / name).write_bytes(b"\0" * 4)
            contracts.write_json_atomic(processed / "spatial_config.json", grid.to_spatial_config())
            contracts.write_json_atomic(processed / "dem_qualification.json", {"qualified": True})
            old_manifest = processed / "dataset_manifest.json"
            old_manifest.write_text("not JSON", encoding="utf-8")
            candidate = stage.build_manifest_candidate(processed, "synthetic")
            self.assertEqual(candidate["assets"]["dem.bin"]["size_bytes"], 4)
            contracts.validate_manifest_candidate(processed, candidate)

            with (
                patch.object(sys, "argv", ["stage", "--processed-dir", tmp,
                                          "--dataset-id", "synthetic", "--database-url", "mock"]),
                patch.object(stage, "load_postgis_transaction", return_value={}) as load,
                patch.object(stage, "write_json_atomic") as publish,
                contextlib.redirect_stdout(io.StringIO()) as stdout,
                contextlib.redirect_stderr(io.StringIO()) as stderr,
            ):
                with self.assertRaisesRegex(contracts.ContractError, r"dem\.bin"):
                    stage.main()
                load.assert_not_called()
                publish.assert_not_called()
                self.assertEqual(stdout.getvalue(), "")
                self.assertEqual(stderr.getvalue(), "")
            self.assertEqual(old_manifest.read_text(encoding="utf-8"), "not JSON")

    def test_preflight_and_publication_order(self):
        for failure in ("asset", "invalid", "database", None):
            with self.subTest(failure=failure):
                calls = []
                stdout, stderr = io.StringIO(), io.StringIO()

                def asset(directory, name):
                    calls.append(name)
                    if failure == "asset" and name == stage.PUBLISHED_ASSETS[-1]:
                        raise OSError("asset unavailable")
                    return {"path": name, "size_bytes": 1, "sha256": "a" * 64}

                def load(*args):
                    calls.append("load")
                    if failure == "database":
                        raise RuntimeError("commit failed")
                    return {"buildings_loaded": 2}

                def publish(path, manifest):
                    calls.append("publish")
                    self.assertEqual(path, Path("processed/dataset_manifest.json"))
                    self.assertEqual(manifest["dataset_id"], "synthetic")
                    self.assertFalse(manifest["analytical_ready"])
                    self.assertEqual(tuple(manifest["assets"]), stage.PUBLISHED_ASSETS)
                    self.assertTrue(all(record["sha256"] == "a" * 64 for record in manifest["assets"].values()))

                with (
                    patch.object(sys, "argv", ["stage", "--processed-dir", "processed", "--dataset-id",
                                              "synthetic", "--database-url", "mock"]),
                    patch.object(Path, "read_text", return_value=(
                        '{"qualified": false}' if failure == "invalid" else '{"qualified": true}'
                    )),
                    patch.object(Path, "is_file", lambda path: path.name in stage.PUBLISHED_ASSETS),
                    patch.object(Path, "stat", return_value=SimpleNamespace(st_size=1)),
                    patch.object(contracts, "sha256_file", return_value="a" * 64),
                    patch.object(stage, "build_asset_record", side_effect=asset),
                    patch.object(stage, "validate_processed_binaries", side_effect=lambda _: calls.append("binaries")),
                    patch.object(stage, "load_postgis_transaction", side_effect=load),
                    patch.object(stage, "write_json_atomic", side_effect=publish),
                    contextlib.redirect_stdout(stdout),
                    contextlib.redirect_stderr(stderr),
                ):
                    if failure == "asset":
                        with self.assertRaisesRegex(OSError, "^asset unavailable$"):
                            stage.main()
                    elif failure == "invalid":
                        with self.assertRaisesRegex(
                            contracts.ContractError, "^Manifest DEM qualification missing or not qualified$"
                        ):
                            stage.main()
                    elif failure == "database":
                        with self.assertRaisesRegex(RuntimeError, "^commit failed$"):
                            stage.main()
                    else:
                        stage.main()

                expected = list(stage.PUBLISHED_ASSETS)
                if failure not in ("asset", "invalid"):
                    expected.extend(("binaries", "load"))
                if failure is None:
                    expected.append("publish")
                self.assertEqual(calls, expected)
                self.assertEqual(stderr.getvalue(), "")
                self.assertEqual(
                    stdout.getvalue(),
                    "" if failure else '{"stage": "05_load_postgis", "dataset_id": "synthetic", "tier": "analytical", "buildings_loaded": 2}\n',
                )
