"""Fetch raw OSM layers (roads, hydrography, POIs, buildings) for Tarija bbox + 500 m margin."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import time
import urllib.parse
import urllib.request

DEFAULT_BBOX = "-21.593,-64.795,-21.475,-64.669"
OVERPASS_MIRRORS = (
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass-api.de/api/interpreter",
)


def fetch_overpass(raw_dir: Path, bbox: str = DEFAULT_BBOX) -> None:
    """Download OSM JSON extracts for Tarija into raw_dir, skipping existing files and retrying transient errors."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    queries = {
        "osm_roads.json": f'[out:json][timeout:60];(way["highway"]({bbox}););out geom;',
        "osm_hydrography.json": (
            f'[out:json][timeout:60];(way["waterway"]({bbox});'
            f'relation["waterway"]({bbox});way["natural"="water"]({bbox}););out geom;'
        ),
        "osm_pois.json": (
            f'[out:json][timeout:60];(node["amenity"]({bbox});node["aeroway"]({bbox});'
            f'node["leisure"]({bbox});node["place"]({bbox});'
            f'way["amenity"]({bbox});way["aeroway"]({bbox}););out center;'
        ),
        "osm_buildings.json": f'[out:json][timeout:90];(way["building"]({bbox});relation["building"]({bbox}););out geom;',
    }
    for name, query in queries.items():
        out_path = raw_dir / name
        if out_path.is_file() and out_path.stat().st_size > 0:
            print(f"{name}: already exists ({out_path.stat().st_size} bytes), skipping")
            continue

        data = urllib.parse.urlencode({"data": query}).encode("utf-8")
        last_err: Exception | None = None
        for idx in range(4):
            url = OVERPASS_MIRRORS[idx % len(OVERPASS_MIRRORS)]
            req = urllib.request.Request(
                url,
                data=data,
                headers={"User-Agent": "OjoDelValle-ETL/0.1"},
            )
            try:
                with urllib.request.urlopen(req, timeout=100) as resp:
                    body = resp.read()
                parsed = json.loads(body.decode("utf-8"))
                if "elements" not in parsed:
                    raise ValueError(f"Overpass response missing 'elements' key: {str(body[:200])}")
                out_path.write_bytes(body)
                print(f"{name}: HTTP {resp.status} ({url}), {len(body)} bytes, {len(parsed['elements'])} elements")
                last_err = None
                break
            except Exception as exc:
                last_err = exc
                print(f"{name}: attempt {idx + 1} via {url} failed: {exc}")
                time.sleep(3 * (idx + 1))

        if last_err is not None:
            raise last_err
        time.sleep(2)


def main() -> None:
    parser = argparse.ArgumentParser(description="Fetch raw OSM layers for Tarija")
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--bbox", default=DEFAULT_BBOX)
    args = parser.parse_args()
    fetch_overpass(args.raw_dir, bbox=args.bbox)


if __name__ == "__main__":
    main()
