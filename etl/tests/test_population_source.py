"""Tests for preparing INE CPV 2024 population cells for the ETL."""

from __future__ import annotations

import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import geopandas as gpd
from pyproj import Transformer
from shapely.geometry import box

from grid import GridSpec
from population import (
    export_population_grid,
    normalize_ine_population,
    prepare_ine_population,
)


class InePopulationPreparationTests(unittest.TestCase):
    def source_frame(self, populations: list[int]) -> gpd.GeoDataFrame:
        return gpd.GeoDataFrame(
            {
                "tot_poblacion_total": populations,
                "id_numerico": list(range(1, len(populations) + 1)),
                # The source reports area too; the pipeline must derive a full projected area.
                "area": [1.0] * len(populations),
            },
            geometry=[
                box(-64.74 + index * 0.01, -21.54, -64.73 + index * 0.01, -21.53)
                for index in range(len(populations))
            ],
            crs="EPSG:4326",
        )

    def test_normalizes_population_and_uses_full_projected_geometry_area(self) -> None:
        source = self.source_frame([3, 0])

        normalized, summary = normalize_ine_population(source)

        self.assertEqual(normalized.crs.to_epsg(), 32720)
        self.assertEqual(normalized["population"].tolist(), [3, 0])
        self.assertEqual(normalized["residential_area_m2_preclip"].tolist(), [0.0, 0.0])
        self.assertEqual(
            normalized["area_m2_preclip"].tolist(),
            normalized.geometry.area.tolist(),
        )
        self.assertTrue((normalized["area_m2_preclip"] > 0).all())
        self.assertEqual(summary["source_feature_count"], 2)
        self.assertEqual(summary["source_population_total"], 3)
        self.assertEqual(summary["source_population_attribute"], "tot_poblacion_total")
        self.assertEqual(normalized["source_cell_id"].tolist(), [1, 2])

    def test_exports_clipped_population_geojson_using_preclip_denominator(self) -> None:
        to_utm = Transformer.from_crs("EPSG:4326", "EPSG:32720", always_xy=True)
        to_wgs84 = Transformer.from_crs("EPSG:32720", "EPSG:4326", always_xy=True)
        center_x, center_y = to_utm.transform(-64.7343, -21.5339)
        grid = GridSpec(
            utm_min_x=center_x,
            utm_max_x=center_x + 100,
            utm_min_y=center_y - 50,
            utm_max_y=center_y + 50,
            origin_utm_x=center_x + 50,
            origin_utm_y=center_y,
            z_base_msnm=0.0,
            grid_cols=1,
            grid_rows=1,
            pixel_size_m=100.0,
        )
        source_polygon = box(
            center_x - 100,
            center_y - 50,
            center_x + 100,
            center_y + 50,
        )
        wgs84_polygon = gpd.GeoSeries([source_polygon], crs="EPSG:32720").to_crs(
            "EPSG:4326"
        ).iloc[0]
        source = gpd.GeoDataFrame(
            {"tot_poblacion_total": [80], "id_numerico": [77], "area": [1.0]},
            geometry=[wgs84_polygon],
            crs="EPSG:4326",
        )
        normalized, _ = normalize_ine_population(source)

        with tempfile.TemporaryDirectory(prefix="ine-population-grid-") as temp:
            output = Path(temp) / "population_grid.geojson"
            summary = export_population_grid(normalized, grid, output)
            result = gpd.read_file(output)

        self.assertEqual(result.crs.to_epsg(), 4326)
        self.assertEqual(result["cell_id"].tolist(), [77])
        self.assertAlmostEqual(float(result["population"].iloc[0]), 40.0, places=3)
        self.assertEqual(result["source"].iloc[0], "INE CPV 2024")
        self.assertEqual(summary["population_grid_features"], 1)
        self.assertAlmostEqual(summary["population_in_aoi"], 40.0, places=3)

    def test_rejects_missing_population_attribute(self) -> None:
        source = self.source_frame([3]).drop(columns=["tot_poblacion_total"])

        with self.assertRaisesRegex(ValueError, "tot_poblacion_total"):
            normalize_ine_population(source)

    def test_rejects_invalid_population_counts(self) -> None:
        for value in (-1, None, 1.5):
            with self.subTest(value=value):
                source = self.source_frame([value])
                with self.assertRaisesRegex(ValueError, "finite non-negative integers"):
                    normalize_ine_population(source)

    def test_prepares_gpkg_only_with_matching_source_provenance(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ine-population-") as temp:
            raw_dir = Path(temp)
            source_path = raw_dir / "ine_cpv2024_population_level7.geojson"
            metadata_path = raw_dir / "ine_cpv2024_population_level7.source.json"
            source = self.source_frame([7, 0])
            source.to_file(source_path, driver="GeoJSON")
            metadata_path.write_text(
                json.dumps(
                    {
                        "feature_type": (
                            "CENSO_2024_E:Grilla Geoestadística Multiescalar - "
                            "Población Censada 2024 (Nivel 7)"
                        ),
                        "population_attribute": "tot_poblacion_total",
                        "crs": "EPSG:4326",
                        "feature_count": 2,
                        "population_sum_in_response": 7,
                    }
                ),
                encoding="utf-8",
            )

            prepared, summary = prepare_ine_population(raw_dir)

            output_path = raw_dir / "population_raw_32720.gpkg"
            self.assertTrue(output_path.is_file())
            persisted = gpd.read_file(output_path)
            self.assertEqual(persisted.crs.to_epsg(), 32720)
            self.assertEqual(persisted["population"].tolist(), [7, 0])
            self.assertEqual(summary["source_population_total"], 7)
            self.assertEqual(len(prepared), 2)

    def test_refuses_missing_source_provenance(self) -> None:
        with tempfile.TemporaryDirectory(prefix="ine-population-") as temp:
            raw_dir = Path(temp)
            self.source_frame([1]).to_file(
                raw_dir / "ine_cpv2024_population_level7.geojson",
                driver="GeoJSON",
            )

            with self.assertRaisesRegex(ValueError, "source provenance"):
                prepare_ine_population(raw_dir)


if __name__ == "__main__":
    unittest.main()
