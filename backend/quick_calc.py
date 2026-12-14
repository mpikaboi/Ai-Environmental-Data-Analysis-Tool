"""
Quick arithmetic on selected cells: the right-click menu and the R.A.D. display.
Python does the calculation. Nothing is stored.

To add an operation: add its key to OPERATIONS, add a line to the if-chain below, and add
the same key to QUICK_OPERATIONS in frontend/lib/quickCalc.ts.
"""

from __future__ import annotations

import math

OPERATIONS = {"sum", "product", "average", "subtract", "count", "min", "max", "median", "range", "stdev"}
MAX_VALUES = 5000


def _as_number(value):
    """A number from a cell value, or None for blanks, text and anything else."""
    if value is None or isinstance(value, bool):
        return None

    if isinstance(value, (int, float)):
        number = float(value)
        return number if math.isfinite(number) else None

    if isinstance(value, str):
        text = value.strip().replace(",", "")

        if not text:
            return None

        try:
            number = float(text)
        except ValueError:
            return None

        return number if math.isfinite(number) else None

    return None


def quick_calculation(values: list, operation: str) -> dict:
    if operation not in OPERATIONS:
        raise ValueError(f"Unknown operation: {operation}")

    if len(values) > MAX_VALUES:
        raise ValueError(f"Too many cells ({len(values)}). Select up to {MAX_VALUES}.")

    numbers: list[float] = []
    ignored = 0

    for value in values:
        number = _as_number(value)

        if number is None:
            ignored += 1
        else:
            numbers.append(number)

    if not numbers:
        raise ValueError("None of the selected cells hold numbers.")

    if operation == "sum":
        result = sum(numbers)
    elif operation == "product":
        result = math.prod(numbers)
    elif operation == "average":
        result = sum(numbers) / len(numbers)
    elif operation == "subtract":
        result = numbers[0] - sum(numbers[1:])
    elif operation == "count":
        result = float(len(numbers))
    elif operation == "min":
        result = min(numbers)
    elif operation == "max":
        result = max(numbers)
    elif operation == "median":
        ordered = sorted(numbers)
        middle = len(ordered) // 2
        result = ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2
    elif operation == "range":
        result = max(numbers) - min(numbers)
    else:  # stdev (sample standard deviation)
        if len(numbers) < 2:
            raise ValueError("Standard deviation needs at least two numbers.")

        mean = sum(numbers) / len(numbers)
        result = math.sqrt(sum((x - mean) ** 2 for x in numbers) / (len(numbers) - 1))

    return {
        "operation": operation,
        "result": round(result, 10),
        "count": len(numbers),
        "ignored": ignored,
    }