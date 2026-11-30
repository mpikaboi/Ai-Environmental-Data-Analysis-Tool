"""KML and KMZ parsing: GeoJSON output, geodesic measurements and attribute stats.

Lengths and areas use the WGS84 ellipsoid via pyproj, so they are accurate for
regional tenements and survey lines. Altitude values are read and then ignored.
"""
from __future__ import annotations

import io
import zipfile
from typing import Any

import pandas as pd
from pyproj import Geod

try:  # safer XML parsing if defusedxml is installed (recommended)
    from defusedxml import ElementTree as ET
except ImportError:  # pragma: no cover
    import xml.etree.ElementTree as ET

MAX_BYTES = 30 * 1024 * 1024
MAX_FEATURES = 5000
PREVIEW_ROWS = 50
_GEOD = Geod(ellps="WGS84")


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _text(node: Any, child_name: str) -> str:
    for child in node:
        if _local(child.tag) == child_name and child.text:
            return child.text.strip()
    return ""


def _read_kml_bytes(content: bytes, filename: str) -> bytes:
    if content[:2] == b"PK" or filename.lower().endswith(".kmz"):
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            names = [n for n in archive.namelist() if n.lower().endswith(".kml")]
            if not names:
                raise ValueError("The KMZ file contains no .kml document.")
            preferred = [n for n in names if n.lower().endswith("doc.kml")]
            return archive.read((preferred or names)[0])
    return content


def _coords(text: str | None) -> list[list[float]]:
    points: list[list[float]] = []
    for chunk in (text or "").split():
        parts = chunk.split(",")
        if len(parts) < 2:
            continue
        try:
            lon, lat = float(parts[0]), float(parts[1])
        except ValueError:
            continue
        if -180 <= lon <= 180 and -90 <= lat <= 90:
            points.append([lon, lat])
    return points


def _track_coords(node: Any) -> list[list[float]]:
    """Google gx:Track: one <gx:coord>lon lat alt</gx:coord> per point."""
    points: list[list[float]] = []
    for el in node.iter():
        if _local(el.tag) == "coord" and el.text:
            parts = el.text.split()
            if len(parts) < 2:
                continue
            try:
                lon, lat = float(parts[0]), float(parts[1])
            except ValueError:
                continue
            if -180 <= lon <= 180 and -90 <= lat <= 90:
                points.append([lon, lat])
    return points


def _geometries(node: Any) -> list[dict[str, Any]]:
    """Return GeoJSON geometries found under a KML node.

    Accepts a Placemark (its geometry children are read) or a geometry element
    directly. MultiGeometry and MultiTrack are flattened.
    """
    kind = _local(node.tag)

    if kind == "Placemark":
        found: list[dict[str, Any]] = []
        for child in node:
            found.extend(_geometries(child))
        return found

    if kind == "Track":
        pts = _track_coords(node)
        return [{"type": "LineString", "coordinates": pts}] if len(pts) >= 2 else []

    if kind == "Point":
        pts = _coords(_text_of(node, "coordinates"))
        return [{"type": "Point", "coordinates": pts[0]}] if pts else []
    if kind in ("LineString", "LinearRing"):
        pts = _coords(_text_of(node, "coordinates"))
        return [{"type": "LineString", "coordinates": pts}] if len(pts) >= 2 else []
    if kind == "Polygon":
        rings = [
            pts for pts in (
                _coords(el.text) for el in node.iter() if _local(el.tag) == "coordinates"
            ) if len(pts) >= 4
        ]
        return [{"type": "Polygon", "coordinates": rings}] if rings else []
    if kind in ("MultiGeometry", "MultiTrack"):
        found = []
        for child in node:
            found.extend(_geometries(child))
        return found
    return []


def _text_of(node: Any, child_name: str) -> str:
    for el in node.iter():
        if _local(el.tag) == child_name and el.text:
            return el.text
    return ""


def _placemark_properties(pm: Any) -> dict[str, str]:
    props: dict[str, str] = {
        "name": _text(pm, "name"),
        "description": _text(pm, "description"),
    }
    for el in pm.iter():
        if _local(el.tag) == "SimpleData" and el.get("name"):
            props[el.get("name")] = (el.text or "").strip()
        elif _local(el.tag) == "Data" and el.get("name"):
            value = _text(el, "value")
            props[el.get("name")] = value
    return props


def _length_m(coords: list[list[float]]) -> float:
    if len(coords) < 2:
        return 0.0
    lons = [p[0] for p in coords]
    lats = [p[1] for p in coords]
    _, _, dist = _GEOD.inv(lons[:-1], lats[:-1], lons[1:], lats[1:])
    return float(sum(dist))


def _ring_area_m2(ring: list[list[float]]) -> float:
    lons = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    area, _ = _GEOD.polygon_area_perimeter(lons, lats)
    return abs(float(area))


def _polygon_area_m2(rings: list[list[list[float]]]) -> float:
    if not rings:
        return 0.0
    outer = _ring_area_m2(rings[0])
    holes = sum(_ring_area_m2(r) for r in rings[1:])
    return max(outer - holes, 0.0)


def _all_points(geom: dict[str, Any]) -> list[list[float]]:
    if geom["type"] == "Point":
        return [geom["coordinates"]]
    if geom["type"] == "LineString":
        return geom["coordinates"]
    return [p for ring in geom["coordinates"] for p in ring]


def _attribute_stats(rows: list[dict[str, str]]) -> dict[str, Any]:
    if not rows:
        return {"columns": [], "row_count": 0, "numeric_summary": [], "rows_preview": []}
    df = pd.DataFrame(rows).fillna("")
    numeric_summary = []
    for col in df.columns:
        numbers = pd.to_numeric(df[col], errors="coerce")
        if numbers.notna().sum() >= max(2, int(0.5 * len(df))):
            d = numbers.describe()
            numeric_summary.append({
                "column": col,
                "count": int(d["count"]),
                "mean": round(float(d["mean"]), 4),
                "std": round(float(d["std"]), 4) if pd.notna(d["std"]) else None,
                "min": round(float(d["min"]), 4),
                "max": round(float(d["max"]), 4),
            })
    return {
        "columns": list(df.columns),
        "row_count": int(len(df)),
        "numeric_summary": numeric_summary,
        "rows_preview": df.head(PREVIEW_ROWS).to_dict(orient="records"),
    }


def analyze_kml(content: bytes, filename: str = "upload.kml") -> dict[str, Any]:
    if len(content) > MAX_BYTES:
        raise ValueError("The file is larger than 30 MB.")

    xml_bytes = _read_kml_bytes(content, filename)
    try:
        root = ET.fromstring(xml_bytes)
    except Exception as exc:
        raise ValueError(f"This is not a valid KML file: {exc}") from exc

    doc_name = next(
        (el.text.strip() for el in root.iter() if _local(el.tag) == "name" and el.text),
        filename,
    )

    features: list[dict[str, Any]] = []
    rows: list[dict[str, str]] = []
    counts: dict[str, int] = {}
    warnings: list[str] = []
    total_length = 0.0
    total_area = 0.0
    lons: list[float] = []
    lats: list[float] = []
    placemarks = 0
    without_geometry = 0

    for pm in (el for el in root.iter() if _local(el.tag) == "Placemark"):
        placemarks += 1
        props = _placemark_properties(pm)
        rows.append(props)
        geoms = _geometries(pm)
        if not geoms:
            without_geometry += 1
        for geom in geoms:
            gtype = geom["type"]
            counts[gtype] = counts.get(gtype, 0) + 1
            if gtype == "LineString":
                total_length += _length_m(geom["coordinates"])
            elif gtype == "Polygon":
                total_area += _polygon_area_m2(geom["coordinates"])
            for x, y in _all_points(geom):
                lons.append(x)
                lats.append(y)
            if len(features) < MAX_FEATURES:
                features.append({
                    "type": "Feature",
                    "geometry": geom,
                    "properties": {**props, "geometry_type": gtype},
                })

    if not features:
        seen = sorted({_local(el.tag) for el in root.iter()})
        if placemarks == 0:
            warnings.append(
                "No Placemark elements were found. Tags in this file: "
                + ", ".join(seen[:40])
            )
        else:
            warnings.append(
                "Placemarks were found, but none had supported geometry "
                "(Point, LineString, Polygon, Track). Tags in this file: "
                + ", ".join(seen[:40])
            )
    if without_geometry:
        warnings.append(f"{without_geometry} placemark(s) had no geometry and are only in the attribute table.")
    if sum(counts.values()) > MAX_FEATURES:
        warnings.append(f"Map shows the first {MAX_FEATURES} features only. Statistics cover all of them.")

    bbox = [min(lons), min(lats), max(lons), max(lats)] if lons else None
    attributes = _attribute_stats(rows)

    result = {
        "name": doc_name,
        "filename": filename,
        "placemark_count": placemarks,
        "feature_counts": counts,
        "bbox": bbox,
        "total_line_length_m": round(total_length, 2),
        "total_polygon_area_m2": round(total_area, 2),
        "geojson": {"type": "FeatureCollection", "features": features},
        "attributes": attributes,
        "warnings": warnings,
    }
    result["text_summary"] = summarize_text(result)
    return result


def summarize_text(result: dict[str, Any]) -> str:
    lines = [f"KML analysis: {result['name']} ({result['filename']})"]
    lines.append(f"Placemarks: {result['placemark_count']}")
    if result["feature_counts"]:
        parts = ", ".join(f"{k}: {v}" for k, v in result["feature_counts"].items())
        lines.append(f"Geometry: {parts}")
    if result["total_line_length_m"]:
        lines.append(f"Total line length: {result['total_line_length_m'] / 1000:.3f} km")
    if result["total_polygon_area_m2"]:
        area = result["total_polygon_area_m2"]
        lines.append(f"Total polygon area: {area / 10000:.2f} ha ({area / 1e6:.4f} kmÂ²)")
    if result["bbox"]:
        w, s, e, n = result["bbox"]
        lines.append(f"Bounding box: lon {w:.5f} to {e:.5f}, lat {s:.5f} to {n:.5f}")
    for stat in result["attributes"]["numeric_summary"]:
        lines.append(
            f"{stat['column']}: n={stat['count']}, mean={stat['mean']}, "
            f"min={stat['min']}, max={stat['max']}"
        )
    for warning in result["warnings"]:
        lines.append(f"Note: {warning}")
    return "\n".join(lines)


def summarize_for_ai(content: bytes, filename: str) -> str:
    """Text version of a KML/KMZ file for the AI chat context."""
    result = analyze_kml(content, filename)
    text = result["text_summary"]
    preview = result["attributes"]["rows_preview"][:30]
    if preview:
        table = pd.DataFrame(preview).to_csv(index=False)
        text += f"\n\nAttribute table (first {len(preview)} rows):\n{table}"
    return text

