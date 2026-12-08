"""Independent Phase 1 contract validator for all processed binaries, metadata, and manifest."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from contracts import validate_manifest, validate_processed_binaries


def validate_processed_bundle(processed_dir: Path) -> dict[str, Any]:
    """
    Independently verify spatial_config.json, dem.bin, dsm.bin, BUI1, building_triangle_ids.bin,
    IDX1, and dataset_manifest.json hashes/lengths.
    """
    manifest = validate_manifest(processed_dir)
    return {
        "dataset_id": manifest["dataset_id"],
        **validate_processed_binaries(processed_dir),
        "analytical_ready": manifest.get("analytical_ready", False),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate Phase 1 processed artifacts and manifest")
    parser.add_argument("--processed-dir", type=Path, default=Path("data/processed"))
    args = parser.parse_args()
    summary = validate_processed_bundle(args.processed_dir)
    print(json.dumps({"status": "ok", **summary}))


if __name__ == "__main__":
    main()
