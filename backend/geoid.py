"""Convert ellipsoidal heights (WGS84, used by Cesium) to sea-level heights (EGM96)."""
from __future__ import annotations

from functools import lru_cache

from pyproj import Transformer
from pyproj.exceptions import ProjError

SOURCE_CRS = "EPSG:4979"        # WGS84 3D: longitude, latitude, ellipsoidal height
TARGET_CRS = "EPSG:4326+5773"   # WGS84 horizontal + EGM96 height (sea level)
PROBE = (0.0, 0.0, 100.0)       # EGM96 undulation here is about +17 m
GEOID_HELP = (
    "The EGM96 geoid grid is missing. From backend\\.venv run: "
    "pyproj sync --file us_nga_egm96_15.tif"
)


@lru_cache(maxsize=1)
def _transformer() -> Transformer:
    """Builds the transformer once and checks that the geoid grid is really applied."""
    try:
        transformer = Transformer.from_crs(
            SOURCE_CRS, TARGET_CRS, always_xy=True, allow_ballpark=False
        )
        _, _, probe_out = transformer.transform(*PROBE)
    except ProjError as error:
        raise RuntimeError(GEOID_HELP) from error

    # If the grid is absent, PROJ can return the height unchanged. Treat that as an error.
    if probe_out != probe_out or abs(probe_out - PROBE[2]) < 1.0:
        raise RuntimeError(GEOID_HELP)
    return transformer


def to_sea_level(points: list[tuple[float, float, float]]) -> list[float]:
    """Takes (lon, lat, ellipsoidal_height) and returns sea-level heights in the same order."""
    if not points:
        return []
    transformer = _transformer()
    lons = [p[0] for p in points]
    lats = [p[1] for p in points]
    heights = [p[2] for p in points]
    _, _, out = transformer.transform(lons, lats, heights)
    return [round(float(h), 2) for h in out]