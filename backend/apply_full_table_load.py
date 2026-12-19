"""
Adds contour controls to chart_builder3d.py: a fixed interval, minimum and maximum, fill between
contours, labels, and major lines every Nth level. Invalid settings are refused with a clear message.
Run once from the backend folder:  python contour_controls_backend.py
"""

from pathlib import Path
import sys

path = Path(__file__).resolve().parent / "chart_builder3d.py"

if not path.exists():
    sys.exit("chart_builder3d.py was not found in the backend folder.")

text = path.read_text(encoding="utf-8")

if "def contour_range(" in text:
    sys.exit("Contour controls are already applied. Nothing was written.")


def replace_once(source: str, old: str, new: str, label: str) -> str:
    count = source.count(old)

    if count != 1:
        sys.exit(f"{label}: found {count} times (needs 1). Nothing was written. Send chart_builder3d.py to the assistant.")

    return source.replace(old, new)


SETTINGS_FUNCTIONS = '''MAX_LEVELS = 200


def contour_settings(spec: dict) -> dict:
    """The contour choices the user made. Blank values mean automatic."""
    major = int(_number(spec, "major_every", 5))

    if not 0 <= major <= 50:
        raise ValueError("Major line every must be between 0 and 50 (0 turns major lines off).")

    return {
        "interval": _number(spec, "contour_interval", None),
        "min": _number(spec, "contour_min", None),
        "max": _number(spec, "contour_max", None),
        "fill": spec.get("contour_fill", True) is not False,
        "labels": spec.get("contour_labels", True) is not False,
        "major_every": major,
    }


def contour_range(data: pd.DataFrame, settings: dict) -> dict:
    """The first level, last level and step. Automatic levels stay on round numbers."""
    low, high = float(data["z"].min()), float(data["z"].max())
    vmin = settings["min"] if settings["min"] is not None else low
    vmax = settings["max"] if settings["max"] is not None else high

    if vmin >= vmax:
        raise ValueError("The contour minimum must be below the maximum.")

    interval = settings["interval"]

    if interval is None:
        return contour_levels(vmin, vmax)

    if interval <= 0:
        raise ValueError("The contour interval must be greater than zero.")

    start = math.floor(vmin / interval) * interval
    end = math.ceil(vmax / interval) * interval
    count = round((end - start) / interval)

    if count > MAX_LEVELS:
        raise ValueError(
            f"This interval would make {count} contour lines. Choose a larger interval (at most {MAX_LEVELS})."
        )

    return dict(start=round(start, 10), end=round(end, 10), size=interval)


'''

CONTOUR_BLOCK = '''    elif chart == "contour":
        xs, ys, surface, checks = interpolate_grid(data, options)
        levels = contour_range(data, settings)
        dark_lines = settings["fill"]

        if settings["fill"]:
            fig.add_contour(
                x=xs, y=ys, z=surface, name="Fill",
                colorscale=scale,
                colorbar=dict(title=zname),
                contours=dict(coloring="heatmap", showlines=False, showlabels=False, **levels),
                line=dict(width=0),
                connectgaps=False,
            )

        minor_line = dict(width=1)

        if dark_lines:
            minor_line["color"] = "rgba(15, 29, 36, 0.55)"

        major_every = settings["major_every"]

        fig.add_contour(
            x=xs, y=ys, z=surface, name="Contours",
            colorscale=scale,
            showscale=not settings["fill"],
            colorbar=dict(title=zname),
            contours=dict(
                coloring="lines",
                showlabels=settings["labels"] and major_every == 0,
                labelfont=dict(size=10),
                **levels,
            ),
            line=minor_line,
            connectgaps=False,
        )

        if major_every:
            major_step = levels["size"] * major_every
            major_start = math.ceil(levels["start"] / major_step) * major_step
            major_line = dict(width=2.4)

            if dark_lines:
                major_line["color"] = "#0f1d24"

            fig.add_contour(
                x=xs, y=ys, z=surface, name="Major contours",
                colorscale=scale,
                showscale=False,
                contours=dict(
                    coloring="lines",
                    showlabels=settings["labels"],
                    labelfont=dict(size=11),
                    start=major_start,
                    end=levels["end"],
                    size=major_step,
                ),
                line=major_line,
                connectgaps=False,
            )

'''

text = replace_once(text, "TARGET_LEVELS = 12\n", "TARGET_LEVELS = 12\n", "levels constant anchor")
text = replace_once(text, "def _sample_hover(name: str) -> str:\n", SETTINGS_FUNCTIONS + "def _sample_hover(name: str) -> str:\n", "settings functions")
text = replace_once(
    text,
    "def _figure(chart, data, colour_values, colour_title, scale, zname, show_points, options, warnings):\n",
    "def _figure(chart, data, colour_values, colour_title, scale, zname, show_points, options, settings, warnings):\n",
    "figure signature",
)
text = replace_once(
    text,
    "    fig, checks = _figure(chart, data, colour_values, colour_title, scale, str(z), show_points, options, warnings)\n",
    "    settings = contour_settings(spec)\n"
    "    fig, checks = _figure(chart, data, colour_values, colour_title, scale, str(z), show_points, options, settings, warnings)\n",
    "figure call",
)

start_marker = '    elif chart == "contour":\n'
end_marker = "        if show_points:\n            fig.add_scatter(\n"

if text.count(start_marker) != 1 or text.count(end_marker) != 1:
    sys.exit("The contour block could not be located once. Nothing was written. Send chart_builder3d.py to the assistant.")

start = text.index(start_marker)
end = text.index(end_marker)

if end < start:
    sys.exit("The contour block boundaries are out of order. Nothing was written. Send chart_builder3d.py to the assistant.")

text = text[:start] + CONTOUR_BLOCK + text[end:]

path.write_text(text, encoding="utf-8")
print("chart_builder3d.py updated: contour interval, range, fill, labels and major lines. Restart the backend.")