# /// script
# requires-python = ">=3.12"
# ///
"""Rebuild the department borders the base map draws while zoomed out.

    frontend/geo/departments.json    one GeoJSON MultiLineString, ~40 KB compressed

    uv run scripts/build_departments.py

OpenFreeMap's tiles only carry department borders from Leaflet zoom 10. The source is
data.gouv.fr's "Contours administratifs" (from IGN Admin Express, ODbL), at its coarsest
resolution. Only the lines shared by two departments are kept: each is drawn once, and
the coast and the national border already come from the tiles.
"""

import json
import urllib.request
from collections import defaultdict
from itertools import pairwise
from pathlib import Path

YEAR = 2026  # also in basemap.js's credit
URL = (
    "https://contours-administratifs.s3.rbx.io.cloud.ovh.net/"
    f"{YEAR}/geojson/departements-1000m.geojson"
)
OUT = Path(__file__).resolve().parent.parent / "frontend" / "geo" / "departments.json"


def segment(a, b):
    return (a, b) if a < b else (b, a)


def shared_segments(features):
    owners = defaultdict(set)
    for feature in features:
        code, shape = feature["properties"]["code"], feature["geometry"]
        polygons = shape["coordinates"]
        if shape["type"] == "Polygon":
            polygons = [polygons]
        for ring in (ring for polygon in polygons for ring in polygon):
            for a, b in pairwise(ring):
                owners[segment(tuple(a), tuple(b))].add(code)
    return {seg for seg, codes in owners.items() if len(codes) == 2}


def join(segments):
    """Chain segments into lines that only stop where three borders meet."""
    near = defaultdict(set)
    for a, b in segments:
        near[a].add(b)
        near[b].add(a)
    left, lines = set(segments), []
    # Junctions and loose ends first; what remains after them is closed loops.
    for start in sorted(near, key=lambda p: (len(near[p]) == 2, p)):
        for step in sorted(near[start]):
            if segment(start, step) not in left:
                continue
            left.discard(segment(start, step))
            line = [start, step]
            while len(near[line[-1]]) == 2:
                ahead = [p for p in near[line[-1]] if segment(line[-1], p) in left]
                if not ahead:
                    break
                left.discard(segment(line[-1], ahead[0]))
                line.append(ahead[0])
            lines.append(line)
    return lines


def main():
    with urllib.request.urlopen(URL, timeout=60) as response:
        features = json.load(response)["features"]
    # Overseas codes have three digits, and the map stops at mainland France and Corsica.
    mainland = [f for f in features if len(f["properties"]["code"]) == 2]
    lines = join(shared_segments(mainland))
    shape = {"type": "MultiLineString", "coordinates": lines}
    data = {"type": "Feature", "properties": {}, "geometry": shape}
    OUT.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(mainland)} departments, {len(lines)} lines, {OUT.stat().st_size} bytes")


if __name__ == "__main__":
    main()
