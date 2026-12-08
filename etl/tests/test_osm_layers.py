"""Tests for converting Overpass road and hydrography extracts."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import geopandas as gpd
from pyproj import Transformer

from grid import GridSpec
from osm_layers import export_osm_layers, normalize_overpass_layer


class OsmLayerTests(unittest.TestCase):
    def setUp(self) -> None:
        to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32720", always_xy=True)
        to_wgs84 = Transformer.from_crs("EPSG:32720", "EPSG:4326", always_xy=True)
        self.center_x, self.center_y = to_utm.transform(-64.7343, -21.5339)
        self.to_wgs84 = to_wgs84
        self.grid = GridSpec(
            utm_min_x=self.center_x - 1000,
            utm_max_x=self.center_x + 1000,
            utm_min_y=self.center_y - 1000,
            utm_max_y=self.center_y + 1000,
            origin_utm_x=self.center_x,
            origin_utm_y=self.center_y,
            z_base_msnm=0.0,
            grid_cols=20,
            grid_rows=20,
            pixel_size_m=100.0,
        )

    def coords(self, points: list[tuple[float, float]]) -> list[dict[str, float]]:
        return [
            {"lon": lon, "lat": lat}
            for lon, lat in (self.to_wgs84.transform(x, y) for x, y in points)
        ]

    def write_overpass(self, path: Path, elements: list[dict[str, object]]) -> None:
        path.write_text(
            json.dumps({"version": 0.6, "elements": elements}),
            encoding="utf-8",
        )

    def test_roads_are_clipped_and_normalized_to_wgs84_schema(self) -> None:
        with tempfile.TemporaryDirectory(prefix="osm-layers-") as temp:
            source = Path(temp) / "roads.json"
            self.write_overpass(
                source,
                [
                    {
                        "type": "way",
                        "id": 101,
                        "tags": {"highway": "primary", "name": "Main Road"},
                        "geometry": self.coords(
                            [
                                (self.center_x - 1500, self.center_y),
                                (self.center_x + 1500, self.center_y),
                            ]
                        ),
                    }
                ],
            )

            roads = normalize_overpass_layer(source, self.grid, "roads")

            self.assertEqual(roads.crs.to_epsg(), 4326)
            self.assertEqual(roads["id"].tolist(), [101])
            self.assertEqual(roads["name"].tolist(), ["Main Road"])
            self.assertEqual(roads["road_class"].tolist(), ["primary"])
            self.assertEqual(roads["source"].tolist(), ["OpenStreetMap contributors"])
            projected = roads.to_crs("EPSG:32720")
            minx, miny, maxx, maxy = projected.geometry.iloc[0].bounds
            self.assertGreaterEqual(minx, self.grid.utm_min_x - 0.01)
            self.assertLessEqual(maxx, self.grid.utm_max_x + 0.01)
            self.assertAlmostEqual(miny, self.center_y, places=2)
            self.assertAlmostEqual(maxy, self.center_y, places=2)

    def test_hydrography_preserves_water_polygons_and_river_lines(self) -> None:
        with tempfile.TemporaryDirectory(prefix="osm-layers-") as temp:
            source = Path(temp) / "hydrography.json"
            self.write_overpass(
                source,
                [
                    {
                        "type": "way",
                        "id": 201,
                        "tags": {"natural": "water", "name": "Pond"},
                        "geometry": self.coords(
                            [
                                (self.center_x - 100, self.center_y - 100),
                                (self.center_x + 100, self.center_y - 100),
                                (self.center_x + 100, self.center_y + 100),
                                (self.center_x - 100, self.center_y + 100),
                                (self.center_x - 100, self.center_y - 100),
                            ]
                        ),
                    },
                    {
                        "type": "way",
                        "id": 202,
                        "tags": {"waterway": "river", "name": "River"},
                        "geometry": self.coords(
                            [
                                (self.center_x - 100, self.center_y),
                                (self.center_x + 100, self.center_y),
                            ]
                        ),
                    },
                ],
            )

            hydro = normalize_overpass_layer(source, self.grid, "hydrography")

            self.assertEqual(hydro["id"].tolist(), [201, 202])
            self.assertEqual(
                hydro.geometry.geom_type.tolist(),
                ["Polygon", "LineString"],
            )
            self.assertEqual(
                hydro["waterway_type"].tolist(),
                ["water", "river"],
            )

    def test_rejects_unhandled_osm_relations_instead_of_silently_dropping_them(self) -> None:
        with tempfile.TemporaryDirectory(prefix="osm-layers-") as temp:
            source = Path(temp) / "hydrography.json"
            self.write_overpass(source, [{"type": "relation", "id": 301, "members": []}])

            with self.assertRaisesRegex(ValueError, "relations are not supported"):
                normalize_overpass_layer(source, self.grid, "hydrography")

    def test_exports_road_and_hydrography_geojson_files(self) -> None:
        with tempfile.TemporaryDirectory(prefix="osm-layers-") as temp:
            root = Path(temp)
            raw = root / "raw"
            processed = root / "processed"
            raw.mkdir()
            self.write_overpass(
                raw / "osm_roads.json",
                [
                    {
                        "type": "way",
                        "id": 401,
                        "tags": {"highway": "residential"},
                        "geometry": self.coords(
                            [
                                (self.center_x - 100, self.center_y),
                                (self.center_x + 100, self.center_y),
                            ]
                        ),
                    }
                ],
            )
            self.write_overpass(
                raw / "osm_hydrography.json",
                [
                    {
                        "type": "way",
                        "id": 402,
                        "tags": {"waterway": "stream"},
                        "geometry": self.coords(
                            [
                                (self.center_x - 100, self.center_y + 10),
                                (self.center_x + 100, self.center_y + 10),
                            ]
                        ),
                    }
                ],
            )

            summary = export_osm_layers(raw, processed, self.grid)

            roads = gpd.read_file(processed / "roads.geojson")
            hydro = gpd.read_file(processed / "hydrography.geojson")
            self.assertEqual(summary, {"roads_count": 1, "hydrography_count": 1})
            self.assertEqual(roads.crs.to_epsg(), 4326)
            self.assertEqual(hydro.crs.to_epsg(), 4326)
            self.assertEqual(roads["source"].iloc[0], "OpenStreetMap contributors")


if __name__ == "__main__":
    unittest.main()
