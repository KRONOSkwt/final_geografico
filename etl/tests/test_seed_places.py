"""Contract tests for the verified place seed builder (docs/02 §3.1.7)."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import build_seed_places as seed


def _write(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


class SeedInventoryTests(unittest.TestCase):
    def test_seed_meets_contract_minimums_and_is_unique(self):
        self.assertGreaterEqual(len(seed.SEED_PLACES), 15)
        self.assertEqual(len(seed.CATEGORIES), 5)

        keys = [p.seed_key for p in seed.SEED_PLACES]
        names = [p.name.casefold() for p in seed.SEED_PLACES]
        self.assertEqual(len(keys), len(set(keys)), "seed keys must be unique")
        self.assertEqual(len(names), len(set(names)), "seed names must be unique")

        covered = {p.category_slug for p in seed.SEED_PLACES}
        self.assertEqual(covered, {slug for slug, *_ in seed.CATEGORIES})
        for place in seed.SEED_PLACES:
            with self.subTest(seed_key=place.seed_key):
                self.assertEqual(place.seed_key, f"osm:{place.osm_type}/{place.osm_id}")


class ElementResolutionTests(unittest.TestCase):
    def _raw(self, tmp: str) -> Path:
        raw = Path(tmp) / "raw"
        (raw / "seed_evidence").mkdir(parents=True)
        return raw

    def test_node_uses_its_own_coordinates(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = self._raw(tmp)
            _write(
                raw / "osm_pois.json",
                {"elements": [{"type": "node", "id": 7, "lon": -64.73, "lat": -21.53, "tags": {"name": "N"}}]},
            )
            point = seed.resolve_element_point(raw, "node", 7)
            self.assertEqual(point["method"], "node_coordinate")
            self.assertAlmostEqual(point["lon"], -64.73)
            self.assertAlmostEqual(point["lat"], -21.53)
            self.assertFalse(point["meta_available"], "Overpass extracts carry no element version")
            self.assertTrue(point["artifact"].endswith("osm_pois.json"))

    def test_node_falls_back_to_api_snapshot_with_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = self._raw(tmp)
            _write(
                raw / "seed_evidence" / "osm_api_node_10222712917.json",
                {"elements": [{"type": "node", "id": 10222712917, "lon": -64.7379091,
                               "lat": -21.5287968, "version": 1, "tags": {"tourism": "viewpoint"}}]},
            )
            point = seed.resolve_element_point(raw, "node", 10222712917)
            self.assertTrue(point["meta_available"])
            self.assertEqual(point["element_version"], 1)
            self.assertAlmostEqual(point["lon"], -64.7379091)

    def test_way_prefers_member_node_bbox_center(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = self._raw(tmp)
            _write(
                raw / "seed_evidence" / "osm_api_way_10_full.json",
                {
                    "elements": [
                        {"type": "way", "id": 10, "version": 5, "nodes": [100, 101, 102], "tags": {}},
                        {"type": "node", "id": 100, "lon": -64.80, "lat": -21.60},
                        {"type": "node", "id": 101, "lon": -64.70, "lat": -21.60},
                        {"type": "node", "id": 102, "lon": -64.70, "lat": -21.50},
                    ]
                },
            )
            point = seed.resolve_element_point(raw, "way", 10)
            self.assertEqual(point["method"], "bbox_center_from_member_nodes")
            self.assertAlmostEqual(point["lon"], -64.75)
            self.assertAlmostEqual(point["lat"], -21.55)
            self.assertEqual(point["member_nodes"], 3)
            self.assertEqual(point["element_version"], 5)

    def test_way_falls_back_to_overpass_center(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = self._raw(tmp)
            _write(
                raw / "osm_pois.json",
                {"elements": [{"type": "way", "id": 20, "center": {"lon": -64.71, "lat": -21.54},
                               "tags": {"amenity": "hospital"}}]},
            )
            point = seed.resolve_element_point(raw, "way", 20)
            self.assertEqual(point["method"], "overpass_out_center")
            self.assertAlmostEqual(point["lon"], -64.71)
            self.assertAlmostEqual(point["lat"], -21.54)

    def test_missing_sources_raise_instead_of_inventing_a_point(self):
        with tempfile.TemporaryDirectory() as tmp:
            raw = self._raw(tmp)
            _write(raw / "osm_pois.json", {"elements": []})
            with self.assertRaises(FileNotFoundError):
                seed.resolve_element_point(raw, "node", 999)
            with self.assertRaises(FileNotFoundError):
                seed.resolve_element_point(raw, "way", 999)


class RenderSqlTests(unittest.TestCase):
    ROWS = [
        {
            "seed_key": "osm:way/1",
            "name": "Lugar",
            "category_slug": "salud",
            "description": "d",
            "useful_data": "u",
            "lon": -64.7,
            "lat": -21.5,
            "elev_msnm": 1860.0,
        }
    ]

    def test_script_is_transaction_neutral_and_idempotent(self):
        sql = seed.render_sql(self.ROWS, generated_from="unit-test")
        self.assertNotIn("\nBEGIN;", sql)
        self.assertNotIn("COMMIT;", sql)
        self.assertIn("CREATE TABLE IF NOT EXISTS place_seed_registry", sql)
        self.assertIn("ON CONFLICT (slug) DO NOTHING", sql)
        self.assertIn("CONTINUE WHEN EXISTS", sql)
        self.assertIn("ON CONFLICT", sql)
        # Explicit float casts keep ST_MakePoint unambiguous regardless of VALUES inference.
        self.assertIn("ST_MakePoint(item.lon::float8, item.lat::float8)", sql)
        self.assertIn("'osm:way/1'", sql)

    def test_quotes_are_escaped(self):
        row = dict(self.ROWS[0], name="O'Higgins", description="d'obra")
        sql = seed.render_sql([row], generated_from="unit-test")
        self.assertIn("'O''Higgins'", sql)
        self.assertIn("'d''obra'", sql)


if __name__ == "__main__":
    unittest.main()
