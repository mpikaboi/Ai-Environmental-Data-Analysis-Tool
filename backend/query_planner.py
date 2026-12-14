"""Turns a question about a table into Python queries, so the AI is given real rows.

The AI is only asked to write a small query plan from the column names. Python then runs the
plan over every row (data_engine.run_query) and the result goes into the evidence. The AI
never sees the whole dataset and never calculates the figures itself. If anything fails here,
the normal analysis carries on without query results.
"""

from __future__ import annotations

import json
import os
import re

import data_engine

ENABLED = os.getenv("DATA_QUERY_PLANNING", "on").lower() != "off"
MAX_QUERIES = 3
ROWS_PER_QUERY = 50
MAX_RESULT_CHARS = 12000
MAX_COLUMNS_SHOWN = 80

# Questions that ask about particular rows, rankings, thresholds or groups.
DATA_QUESTION = re.compile(
    r"\b(top|highest|lowest|largest|smallest|maximum|minimum|max|min|above|below|over|under|"
    r"greater|less|more than|exceed\w*|list|which|how many|count|average|mean|median|total|sum|"
    r"per|by|group|rank\w*|between|where|filter|sort|each|compare|outlier\w*|rows?|records?|samples?)\b",
    re.IGNORECASE,
)

SYSTEM_PROMPT = """You turn a question about a table into a small query plan. Reply with JSON only.

Format:
{"queries": [{"sheet": "<sheet name>", "why": "<short reason>",
  "filters": [{"column": "<column>", "op": "<op>", "value": <value>}],
  "group_by": ["<column>"],
  "aggregate": [{"column": "<column>", "function": "<function>"}],
  "columns": ["<column>"],
  "sort": {"column": "<column>", "desc": true},
  "limit": 20}]}

Rules:
- op is one of: =, !=, >, >=, <, <=, contains, not_contains, is_empty, not_empty.
- function is one of: count, sum, mean, median, min, max. Use {"function": "count"} with no column to count rows.
- Use ONLY the sheet and column names given. Every key except "sheet" is optional.
- At most 3 queries. If the question does not need particular rows or grouped figures, reply {"queries": []}.
- Never invent columns or values. No explanations, no markdown, JSON only."""


def looks_like_data_question(question: str) -> bool:
    return bool(DATA_QUESTION.search(question or ""))


def _schema(tables: dict) -> str:
    lines = []

    for name, frame in tables.items():
        columns = ", ".join(f"{column} ({frame[column].dtype})" for column in list(frame.columns)[:MAX_COLUMNS_SHOWN])
        lines.append(f'Sheet "{name}" ({len(frame)} rows): {columns}')

    return "\n".join(lines)


def _parse(text: str) -> list:
    match = re.search(r"\{.*\}", text or "", re.DOTALL)

    if not match:
        return []

    try:
        queries = json.loads(match.group(0)).get("queries", [])
    except ValueError:
        return []

    return [item for item in queries if isinstance(item, dict)][:MAX_QUERIES] if isinstance(queries, list) else []


async def answer_with_queries(ask, question: str, tables: dict) -> list:
    """
    ask(system_prompt, messages) is the app's OpenRouter call.
    Returns a list of {sheet, why, plan, result} for the queries that ran. Never raises.
    """
    if not ENABLED or not tables or not looks_like_data_question(question):
        return []

    try:
        reply = await ask(SYSTEM_PROMPT, [{"role": "user", "content": f"TABLES:\n{_schema(tables)}\n\nQUESTION:\n{question}"}])
        plans = _parse(reply["answer"])
    except Exception:
        return []

    results = []
    used = 0

    for plan in plans:
        sheet = plan.get("sheet") if plan.get("sheet") in tables else next(iter(tables))

        try:
            result = data_engine.run_query(tables[sheet], plan, max_rows=ROWS_PER_QUERY)
        except Exception as error:
            results.append({"sheet": sheet, "why": plan.get("why", ""), "error": f"This query could not run: {error}"})
            continue

        item = {
            "sheet": sheet,
            "why": str(plan.get("why", ""))[:200],
            "plan": {key: plan[key] for key in ("filters", "group_by", "aggregate", "columns", "sort") if plan.get(key)},
            **result,
        }

        used += len(json.dumps(item, default=str))

        if used > MAX_RESULT_CHARS:
            item["rows"] = item["rows"][:5]
            item["returned_rows"] = len(item["rows"])
            item["note"] = "Only the first rows are shown to save space."

        results.append(item)

    return results
