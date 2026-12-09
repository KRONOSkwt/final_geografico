"""Write the DEMO-tier DEM qualification record.

This does NOT claim analytical qualification. It runs the real
`DemSourceMetadata.validate()` with zero independent terrain/building/slope samples,
which makes the record `qualified: false` with explicit validation errors, then tags
it `tier: "demo"` and links the demo plausibility evidence. The strict analytical
gate (`validate_manifest_candidate`) therefore still refuses this record, as intended.

Run:
    python etl/src/14_write_demo_qualification.py
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

SRC_DIR = Path(__file__).resolve().parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from contracts import write_json_atomic  # noqa: E402
from qualification import DemSourceMetadata  # noqa: E402

DEMO_REPORT = "data/processed/demo_qualification_report.json"


def run(processed_dir: Path) -> dict[str, object]:
    metadata = DemSourceMetadata(
        source_name="FABDEM V1.2",
        is_bare_earth=True,
        license_name="CC BY-NC-SA 4.0 (non-commercial)",
        provenance="FABDEM V1.2 tile S22W065, reprojected to the canonical EPSG:32720 grid",
        version_or_date="V1.2 (2023-12)",
        native_spacing_m=30.0,
        vertical_datum="EGM2008 (EPSG:3855)",
        vertical_datum_converted=True,  # FABDEM is already EGM2008 msnm (offset 0.0)
        terrain_samples_checked=0,
        building_samples_checked=0,
        slope_samples_checked=0,
        nodata_count=0,
        nonfinite_count=0,
    )
    record = metadata.to_manifest_dict()
    record["tier"] = "demo"
    record["analytical_acceptance"] = False
    record["demo_evidence"] = {
        "report": DEMO_REPORT,
        "reference_points": "data/raw/qualification_reference_points.json",
        "method": "OSM measured elevations + published aerodrome elevation",
        "note": "Demo plausibility only. Independent terrain/building/slope samples are still missing.",
    }
    write_json_atomic(processed_dir / "dem_qualification.json", record)
    return {
        "qualified": bool(record.get("qualified")),
        "tier": record["tier"],
        "validation_errors": len(record.get("validation_errors", [])),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Write the DEMO-tier DEM qualification record")
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    print(json.dumps({"stage": "14_write_demo_qualification", **run(args.processed_dir)}))


if __name__ == "__main__":
    main()
