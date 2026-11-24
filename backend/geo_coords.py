"""Coordinate conversion (WGS 84 and Arc 1950) and place-name lookup.

Datums
- WGS 84 (EPSG:4326): the global GPS datum.
- Arc 1950 (EPSG:4209): the datum used for much Zambian and southern African
  mapping and survey work.

Conversions use pyproj with the standard EPSG transformation. Where no
national grid file is installed, the result can differ from a survey-grade
transformation by several metres. For survey work, use the transformation
supplied by the national mapping agency.

Place names are looked up with OpenStreetMap Nominatim. Its usage policy
asks for a descriptive User-Agent and no more than about one request per
second, so keep lookups manual rather than automatic.
"""
from __future__ import annotations

import math
from functools import lru_cache
from typing import Any, Literal

import httpx
from pyproj import Transformer

WGS84 = "EPSG:4326"
ARC1950 = "EPSG:4209"

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "InsightAI/1.0 (geology app; contact: admin@example.com)"

Datum = Literal["wgs84", "arc1950"]

_WGS_TO_ARC = Transformer.from_crs(WGS84, ARC1950, always_xy=True)
_ARC_TO_WGS = Transformer.from_crs(ARC1950, WGS84, always_xy=True)


def _check_lat_lon(lat: float, lon: float) -> None:
    if not (math.isfinite(lat) and math.isfinite(lon)):
        raise ValueError("Latitude and longitude must be numbers.")
    if not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
        raise ValueError(
            "Latitude must be between -90 and 90, and longitude between -180 and 180."
        )


def utm_zone(lon: float) -> int:
    """Standard UTM zone number for a longitude (1 to 60)."""
    return int((lon + 180) // 6) + 1


@lru_cache(maxsize=None)
def _transformer(source: str, target: str) -> Transformer:
    return Transformer.from_crs(source, target, always_xy=True)


def _utm_wgs84_epsg(zone: int, lat: float) -> str:
    base = 32600 if lat >= 0 else 32700
    return f"EPSG:{base + zone}"


def _utm_arc1950_epsg(zone: int, lat: float) -> str | None:
    # Arc 1950 UTM projections are defined for the southern hemisphere
    # (EPSG:20935 is zone 35S, EPSG:20936 is zone 36S).
    if lat >= 0:
        return None
    return f"EPSG:{20900 + zone}"


def to_dms(value: float, positive: str, negative: str) -> str:
    """Decimal degrees to a string such as 28° 16' 48.00\" E."""
    hemisphere = positive if value >= 0 else negative
    absolute = abs(value)
    degrees = int(absolute)
    minutes_full = (absolute - degrees) * 60
    minutes = int(minutes_full)
    seconds = (minutes_full - minutes) * 60

    if round(seconds, 2) >= 60:
        seconds = 0.0
        minutes += 1
    if minutes >= 60:
        minutes -= 60
        degrees += 1

    return f"{degrees}° {minutes:02d}' {seconds:05.2f}\" {hemisphere}"


def _geographic(lat: float, lon: float) -> dict[str, Any]:
    return {
        "lat": round(lat, 7),
        "lon": round(lon, 7),
        "dms": {
            "lat": to_dms(lat, "N", "S"),
            "lon": to_dms(lon, "E", "W"),
        },
    }


def convert_location(lat: float, lon: float, datum: Datum = "wgs84") -> dict[str, Any]:
    """Return one location in WGS 84 and Arc 1950, plus UTM for both datums."""
    _check_lat_lon(lat, lon)

    if datum == "wgs84":
        wgs_lat, wgs_lon = lat, lon
        arc_lon, arc_lat = _WGS_TO_ARC.transform(lon, lat)
    elif datum == "arc1950":
        arc_lat, arc_lon = lat, lon
        wgs_lon, wgs_lat = _ARC_TO_WGS.transform(lon, lat)
    else:
        raise ValueError("Datum must be 'wgs84' or 'arc1950'.")

    zone = utm_zone(wgs_lon)

    wgs_utm_code = _utm_wgs84_epsg(zone, wgs_lat)
    e_wgs, n_wgs = _transformer(WGS84, wgs_utm_code).transform(wgs_lon, wgs_lat)

    arc_utm_code = _utm_arc1950_epsg(zone, wgs_lat)
    arc_utm: dict[str, Any] | None = None
    if arc_utm_code:
        e_arc, n_arc = _transformer(ARC1950, arc_utm_code).transform(arc_lon, arc_lat)
        arc_utm = {
            "zone": zone,
            "hemisphere": "S",
            "easting": round(e_arc, 2),
            "northing": round(n_arc, 2),
            "epsg": arc_utm_code,
        }

    notes = [
        "Arc 1950 to WGS 84 uses the standard EPSG transformation. "
        "For survey-grade work, use the national transformation supplied by the mapping agency.",
    ]
    if arc_utm is None:
        notes.append("Arc 1950 UTM is only shown for southern-hemisphere locations.")

    return {
        "input": {"lat": lat, "lon": lon, "datum": datum},
        "wgs84": _geographic(wgs_lat, wgs_lon),
        "arc1950": _geographic(arc_lat, arc_lon),
        "utm": {
            "wgs84": {
                "zone": zone,
                "hemisphere": "S" if wgs_lat < 0 else "N",
                "easting": round(e_wgs, 2),
                "northing": round(n_wgs, 2),
                "epsg": wgs_utm_code,
            },
            "arc1950": arc_utm,
        },
        "notes": notes,
    }


# Approximate town centres for Zambia, used before the online lookup so
# that common towns always resolve. Coordinates are WGS 84 and approximate
# to a few kilometres. Verify with the convert tool before survey use.
ZAMBIA_TOWNS: list[tuple[str, float, float]] = [
    ("Lusaka", -15.4167, 28.2833),
    ("Kitwe", -12.8024, 28.2132),
    ("Ndola", -12.9587, 28.6366),
    ("Kabwe", -14.4469, 28.4464),
    ("Livingstone", -17.8419, 25.8544),
    ("Chipata", -13.6333, 32.6500),
    ("Kasama", -10.2130, 31.1800),
    ("Mansa", -11.1994, 28.8956),
    ("Solwezi", -12.1833, 26.4000),
    ("Mufulira", -12.5500, 28.2400),
    ("Chingola", -12.5300, 27.8500),
    ("Kalulushi", -12.8333, 28.0833),
    ("Luanshya", -13.1333, 28.4000),
    ("Kapiri Mposhi", -13.9700, 28.6700),
    ("Mongu", -15.2500, 23.1500),
    ("Choma", -16.8000, 26.9667),
    ("Monze", -16.2833, 27.4833),
    ("Mazabuka", -15.8500, 27.7500),
    ("Kafue", -15.7667, 28.1833),
    ("Chirundu", -16.0333, 28.8500),
    ("Mbala", -8.8467, 31.3869),
    ("Mpika", -11.8333, 31.4500),
    ("Serenje", -13.2333, 30.2333),
    ("Petauke", -14.2417, 31.3250),
]


def search_zambia_towns(query: str) -> list[dict[str, Any]]:
    """Match a town name from the built-in Zambian list (no network needed)."""
    term = query.split(",")[0].strip().lower()
    if not term:
        return []

    matches = []
    for name, lat, lon in ZAMBIA_TOWNS:
        key = name.lower()
        if key == term or key.startswith(term) or term in key:
            matches.append({
                "name": f"{name}, Zambia",
                "type": "town (approximate centre)",
                "lat": lat,
                "lon": lon,
                # A degenerate box tells the globe to fly to the point.
                "bbox": [lon, lat, lon, lat],
                "source": "zambia_towns",
            })

    matches.sort(key=lambda item: (not item["name"].lower().startswith(term), item["name"]))
    return matches


async def search_places(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Built-in Zambian towns first, then OpenStreetMap for everything else."""
    local = search_zambia_towns(query)
    if local:
        return local

    results = await geocode(query, limit)
    for item in results:
        item["source"] = "openstreetmap"
    return results


async def geocode(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Look up place names. Returns WGS 84 coordinates and a bounding box."""
    headers = {"User-Agent": USER_AGENT, "Accept-Language": "en"}

    try:
        async with httpx.AsyncClient(timeout=15.0, headers=headers) as client:
            response = await client.get(
                NOMINATIM_URL,
                params={"q": query, "format": "json", "limit": limit},
            )
    except httpx.HTTPError as exc:
        raise ValueError("The place search service could not be reached.") from exc

    if response.status_code != 200:
        raise ValueError(
            f"The place search service returned HTTP {response.status_code}. Try again later."
        )

    results = []

    for item in response.json():
        try:
            lat = float(item["lat"])
            lon = float(item["lon"])
            south, north, west, east = (float(v) for v in item["boundingbox"])
        except (KeyError, TypeError, ValueError):
            continue

        results.append({
            "name": item.get("display_name", query),
            "type": item.get("type", ""),
            "lat": lat,
            "lon": lon,
            "bbox": [west, south, east, north],
            "source": "openstreetmap",
        })

    return results
