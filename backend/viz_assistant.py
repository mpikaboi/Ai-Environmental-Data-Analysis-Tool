"""
Phase 4: the AI visualization assistant.

The model PROPOSES a chart: the type and which columns go where. Python checks every proposed
column against the real schema, fills any missing choices, and builds the chart. Explanations are
written from statistics Python calculated, and any number in an explanation that is not in those
statistics causes the explanation to be replaced with a plain summary. With no OpenRouter key,
rules choose the chart from the words in the request.
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request

# The kind of column each role needs: numeric, time (dates or numbers), or any column.
CHART_ROLES = {
    "histogram": {"x": "numeric", "colour": "any"},
    "box": {"y": "numeric", "x": "any"},
    "scatter": {"x": "numeric", "y": "numeric", "colour": "any", "size": "numeric"},
    "line": {"x": "any", "y": "numeric", "colour": "any"},
    "bar": {"x": "any", "y": "numeric", "colour": "any"},
    "heatmap": {"x": "any", "y": "any", "colour": "numeric"},
    "contour": {"x": "numeric", "y": "numeric", "z": "numeric"},
    "scatter3d": {"x": "numeric", "y": "numeric", "z": "numeric", "colour": "numeric"},
    "surface": {"x": "numeric", "y": "numeric", "z": "numeric"},
    "mesh": {"x": "numeric", "y": "numeric", "z": "numeric"},
    "animated_scatter": {"x": "numeric", "y": "numeric", "colour": "numeric", "time": "time"},
    "animated_3d": {"x": "numeric", "y": "numeric", "z": "numeric", "colour": "numeric", "time": "time"},
    "animated_surface": {"x": "numeric", "y": "numeric", "z": "numeric", "time": "time"},
}

# The roles each chart must have before it can be drawn.
REQUIRED = {
    "histogram": ["x"],
    "box": ["y"],
    "scatter": ["x", "y"],
    "line": ["x", "y"],
    "bar": ["x", "y"],
    "heatmap": ["x", "y", "colour"],
    "contour": ["x", "y", "z"],
    "scatter3d": ["x", "y", "z"],
    "surface": ["x", "y", "z"],
    "mesh": ["x", "y", "z"],
    "animated_scatter": ["x", "y", "time"],
    "animated_3d": ["x", "y", "z", "time"],
    "animated_surface": ["x", "y", "z", "time"],
}

# Which column kinds satisfy each role kind.
ROLE_KINDS = {
    "numeric": {"numeric"},
    "time": {"datetime", "numeric"},
    "any": {"categorical", "datetime", "numeric", "text"},
}

# When a role is filled automatically, this is the order of preference.
PREFERENCE = {
    "numeric": ["numeric"],
    "time": ["datetime", "numeric"],
    "any": ["categorical", "datetime", "numeric", "text"],
}

ROLE_ORDER = ["x", "y", "z", "time", "colour", "size"]
AGGREGATES = {"mean", "median", "sum", "count", "min", "max"}
MODEL_TIMEOUT = 60

SYSTEM_PROMPT = (
    "You are the visualization assistant for a geological and environmental data tool. "
    "Choose one chart that answers the user's request and assign dataset columns to its roles. "
    "Reply with a single JSON object and nothing else, using this form: "
    '{"chart": <chart name>, "x": <column or "">, "y": <column or "">, "z": <column or "">, '
    '"time": <column or "">, "colour": <column or "">, "size": <column or "">, '
    '"aggregate": <mean, median, sum, count, min or max>, "reason": <one short sentence>}. '
    "Use only chart names and column names from the lists you are given. "
    "Leave a role as an empty string when the chart does not need it."
)


# ----------------------------------------------------------------- helpers

def _schema_lines(fields: list) -> str:
    lines = []

    for field in fields:
        sample = ", ".join(field.get("sample") or []) or "none"
        lines.append(f'- "{field["name"]}" ({field["kind"]}; examples: {sample})')

    return "\n".join(lines)


def _chart_lines() -> str:
    return "\n".join(
        f"- {name}: " + ", ".join(f"{role} ({kind})" for role, kind in roles.items())
        for name, roles in CHART_ROLES.items()
    )


def _user_prompt(fields: list, question: str) -> str:
    return (
        "Columns in the dataset (name, kind, examples):\n"
        + _schema_lines(fields)
        + "\n\nCharts, and the column each role needs (role: kind):\n"
        + _chart_lines()
        + f"\n\nRequest: {question.strip()}"
    )


def _ask_model(system: str, user: str) -> str:
    key = os.environ.get("OPENROUTER_API_KEY", "").strip()

    if not key:
        raise RuntimeError("no OpenRouter key is set")

    model = os.environ.get("OPENROUTER_MODEL", "").strip() or "openrouter/free"

    body = json.dumps(
        {
            "model": model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": 0.2,
            "max_tokens": 1500,
            "reasoning": {"effort": "low"},
        }
    ).encode("utf-8")

    request = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=body,
        method="POST",
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )

    try:
        with urllib.request.urlopen(request, timeout=MODEL_TIMEOUT) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except urllib.error.URLError as error:
        raise RuntimeError(f"the AI service could not be reached: {error}") from error

    choice = (payload.get("choices") or [{}])[0]
    content = (choice.get("message") or {}).get("content") or ""

    if not content.strip():
        raise RuntimeError("the AI model returned no answer")

    return content


def _json_from(text: str) -> dict:
    match = re.search(r"\{.*\}", text, re.S)

    if not match:
        raise ValueError("the reply did not contain a JSON object")

    return json.loads(match.group(0))


def _find(fields: list, name) -> dict | None:
    wanted = str(name or "").strip().lower()

    if not wanted:
        return None

    for field in fields:
        if field["name"].strip().lower() == wanted:
            return field

    return None


def _pick(fields: list, role_kind: str, used: set) -> str:
    for kind in PREFERENCE[role_kind]:
        for field in fields:
            if field["name"] not in used and field["kind"] == kind:
                return field["name"]

    return ""


def _complete(chart: str, assigned: dict, fields: list, notes: list) -> dict:
    """Keeps the assigned columns and fills every required role that is still empty."""
    spec: dict = {"chart": chart}
    used: set[str] = set()

    for role in ROLE_ORDER:
        if role in CHART_ROLES[chart] and assigned.get(role):
            spec[role] = assigned[role]
            used.add(assigned[role])

    for role in REQUIRED[chart]:
        if spec.get(role):
            continue

        name = _pick(fields, CHART_ROLES[chart][role], used)

        if not name:
            raise ValueError(f"No column in this data suits the {role} axis for a {chart.replace('_', ' ')} chart.")

        spec[role] = name
        used.add(name)
        notes.append(f'{role} was set to "{name}" automatically.')

    return spec


def _validate_model(raw: dict, fields: list, notes: list) -> dict:
    chart = str(raw.get("chart", "")).strip().lower()

    if chart not in CHART_ROLES:
        raise ValueError(f'the AI suggested an unknown chart: "{chart}"')

    assigned: dict[str, str] = {}

    for role in ROLE_ORDER:
        if role not in CHART_ROLES[chart]:
            continue

        wanted = raw.get(role)

        if not wanted:
            continue

        field = _find(fields, wanted)

        if field is None:
            notes.append(f'"{wanted}" is not a column in this data, so the {role} axis was chosen automatically.')
            continue

        if field["kind"] not in ROLE_KINDS[CHART_ROLES[chart][role]]:
            notes.append(f'"{field["name"]}" is {field["kind"]}, which does not suit the {role} axis. It was not used.')
            continue

        assigned[role] = field["name"]

    spec = _complete(chart, assigned, fields, notes)

    aggregate = str(raw.get("aggregate") or "").strip().lower()

    if aggregate in AGGREGATES:
        spec["aggregate"] = aggregate

    return spec


def _rules(question: str, fields: list, notes: list) -> dict:
    """Chooses a chart from the words in the request, and uses the columns the request names."""
    q = question.lower()
    numeric_count = sum(1 for field in fields if field["kind"] == "numeric")
    three_d = any(word in q for word in ("3d", "three-dimensional", "surface", "mesh", "volume"))
    timed = any(word in q for word in ("over time", "through time", "time", "animat", "monthly", "daily", "yearly", "season"))

    if timed:
        chart = "animated_surface" if "surface" in q else ("animated_3d" if three_d else "animated_scatter")
    elif three_d:
        chart = "surface" if "surface" in q else ("mesh" if "mesh" in q else "scatter3d")
    elif "contour" in q:
        chart = "contour"
    elif "heatmap" in q or "matrix" in q:
        chart = "heatmap"
    elif "box" in q or "outlier" in q:
        chart = "box"
    elif any(word in q for word in ("histogram", "distribution", "spread", "frequency", "how many")):
        chart = "histogram"
    elif any(word in q for word in ("average", "mean", "per ", "by ", "compare", "each", "total", "highest", "lowest")):
        chart = "bar"
    elif any(word in q for word in ("trend", "line")):
        chart = "line"
    elif any(word in q for word in ("against", "versus", " vs", "relationship", "correlat", "with")) or numeric_count >= 2:
        chart = "scatter"
    else:
        chart = "histogram"

    named = []

    for field in fields:
        name = field["name"].strip().lower()
        position = q.find(name) if len(name) >= 2 else -1

        if position >= 0:
            named.append((position, field))

    named.sort(key=lambda item: item[0])

    assigned: dict[str, str] = {}
    used: set[str] = set()

    for role in ROLE_ORDER:
        role_kind = CHART_ROLES[chart].get(role)

        if not role_kind:
            continue

        for _, field in named:
            if field["name"] in used or field["kind"] not in ROLE_KINDS[role_kind]:
                continue

            assigned[role] = field["name"]
            used.add(field["name"])
            break

    notes.append("Chosen from the words in your request, because the AI model was not used.")
    return _complete(chart, assigned, fields, notes)


# -------------------------------------------------------------- public

def propose(fields: list, question: str) -> dict:
    """A suggested chart for the request. Returns the spec, a reason, notes and the method used."""
    if not question.strip():
        raise ValueError("Describe the chart you want, for example: scatter of nitrate against depth.")

    notes: list[str] = []

    try:
        raw = _json_from(_ask_model(SYSTEM_PROMPT, _user_prompt(fields, question)))
        spec = _validate_model(raw, fields, notes)
        return {
            "spec": spec,
            "reason": str(raw.get("reason") or "").strip(),
            "notes": notes,
            "source": "ai",
        }
    except Exception as error:
        notes.append(f"The AI model was not used ({error}).")

    spec = _rules(question, fields, notes)
    return {"spec": spec, "reason": "Chosen from the words in your request.", "notes": notes, "source": "rules"}


def _numbers(text: str) -> list[float]:
    return [float(value) for value in re.findall(r"-?\d+(?:\.\d+)?", text)]


def _grounded(answer: str, facts: str) -> bool:
    """True when every number in the answer appears in the facts (small whole numbers are allowed)."""
    available = _numbers(facts) + [float(i) for i in range(0, 21)]

    for value in _numbers(answer):
        if not any(abs(value - known) <= max(0.01, abs(known) * 0.01) for known in available):
            return False

    return True


def _facts(spec: dict, stats: list, warnings: list, rows_used: int, rows_total: int) -> str:
    lines = [f"Chart: {str(spec.get('chart', '')).replace('_', ' ')}", f"Rows used: {rows_used} of {rows_total}"]

    for key in ("x", "y", "z", "time", "colour", "size"):
        if spec.get(key):
            lines.append(f"{key} axis: {spec[key]}")

    for row in stats[:12]:
        parts = [f"{key}={value}" for key, value in row.items() if value not in (None, "")]
        lines.append("Statistics: " + ", ".join(parts))

    for note in warnings:
        lines.append(f"Note: {note}")

    return "\n".join(lines)


def _plain_summary(spec: dict, stats: list, warnings: list, rows_used: int, rows_total: int) -> str:
    parts = [f"This {str(spec.get('chart', '')).replace('_', ' ')} uses {rows_used:,} of {rows_total:,} rows."]
    first = next((row for row in stats if row.get("mean") is not None), None)

    if first:
        parts.append(
            f"{first.get('variable')} averages {first.get('mean')}, with a median of {first.get('median')} "
            f"and a range from {first.get('min')} to {first.get('max')} across {first.get('count')} values."
        )

    parts.extend(warnings[:2])
    return " ".join(parts)


def interpret(spec: dict, stats: list, warnings: list, rows_used: int, rows_total: int, question: str = "") -> dict:
    """A short explanation of a built chart, written from its statistics and checked against them."""
    facts = _facts(spec, stats, warnings, rows_used, rows_total)

    try:
        text = _ask_model(
            "You explain a verified chart to a geologist or environmental scientist. Use ONLY the numbers "
            "given in the facts. Do not invent values, causes or locations. Mention the limitations that "
            "apply (blank cells, grouping, sampling, few points). Write three to five sentences of plain "
            "prose, with no headings and no lists.",
            f"Facts:\n{facts}\n\nThe user asked: {question.strip() or 'to understand this chart'}",
        ).strip()

        if not _grounded(text, facts):
            raise ValueError("the explanation used numbers that are not in the statistics")

        return {"text": text, "source": "ai"}
    except Exception as error:
        return {
            "text": _plain_summary(spec, stats, warnings, rows_used, rows_total),
            "source": "rules",
            "note": str(error),
        }


def recommendations(fields: list, rows_total: int) -> list[dict]:
    """Checks on the data that help the user choose a chart. Calculated by Python from the schema."""
    out: list[dict] = []
    numeric = [field for field in fields if field["kind"] == "numeric"]
    dates = [field for field in fields if field["kind"] == "datetime"]

    for field in fields:
        name = field["name"]

        if field["kind"] == "empty":
            out.append({"level": "warning", "text": f'"{name}" is empty. Leave it out of charts.'})
            continue

        percent = round(100 * field["missing"] / rows_total, 1) if rows_total else 0

        if percent >= 20:
            out.append({
                "level": "warning",
                "text": f'"{name}" is {percent}% blank. Charts skip those rows, so check it before drawing conclusions.',
            })

        if field["kind"] == "categorical" and field["unique"] >= 25:
            out.append({
                "level": "info",
                "text": f'"{name}" has {field["unique"]} categories. Bar and heatmap charts group the rarest as Other.',
            })

        if field["kind"] == "text":
            out.append({"level": "info", "text": f'"{name}" is free text. Use it for filters rather than axes.'})

    if len(numeric) < 2:
        out.append({
            "level": "warning",
            "text": f"Only {len(numeric)} numeric column(s). Scatter and 3D charts need at least two or three.",
        })

    if dates:
        out.append({
            "level": "info",
            "text": f'{len(dates)} date column(s) found. Animated charts can use "{dates[0]["name"]}" as the time axis.',
        })
    else:
        out.append({"level": "info", "text": "No date column found. Animated charts need a date or numeric time column."})

    if rows_total < 30:
        out.append({
            "level": "warning",
            "text": f"Only {rows_total} rows. Statistics and trendlines are unreliable with few points.",
        })

    return out