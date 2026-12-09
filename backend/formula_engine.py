"""
Excel-style formulas for the Data Explorer, calculated by Python.

Refer to columns in square brackets, as Excel and DAX do:
    [Collar elevation] - [Water level]
    ROUND([Pb ppm] / 1000, 3)
    IF([Depth] > 100, "Deep", "Shallow")
    [Pb ppm] / SUM([Pb ppm])        (a whole-column total, used on every row)

A bare capital letter refers to a column by its Excel letter (A, B, ... AA).
Lower-case words are not column names, so use square brackets for those.

Supported: + - * / ^, comparisons (= <> < <= > >=), & for text, and these functions:
  Maths & Trig   ABS, ROUND, SQRT, LN, LOG10, EXP, POWER, MOD
  Statistical    SUM, AVERAGE, MEDIAN, MIN, MAX, COUNT, STDEV
  Logical        IF, AND, OR, NOT, ISBLANK
  Text           LEN, UPPER, LOWER, TRIM, LEFT, RIGHT
  Date & Time    YEAR, MONTH, DAY, DAYS
  Financial      PMT

With one argument, SUM, AVERAGE, MEDIAN, MIN, MAX, COUNT and STDEV work over the whole
column, and the result is used on every row. With several arguments, they work row by row.
Nothing here can change the stored file. Python evaluates every row of the sheet.
"""

from __future__ import annotations

import re

import numpy as np
import pandas as pd

MAX_FORMULA_LENGTH = 500

_TOKEN = re.compile(
    r"""
    (?P<space>\s+)
  | (?P<number>\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)
  | (?P<text>"[^"]*")
  | (?P<ref>\[[^\]]+\])
  | (?P<word>[A-Za-z_][A-Za-z0-9_.]*)
  | (?P<op><>|<=|>=|[-+*/^&=<>(),])
    """,
    re.VERBOSE,
)

COMPARISONS = {"=", "<>", "<", "<=", ">", ">="}


# ----------------------------------------------------------------- helpers

def _tokenize(source: str) -> list:
    tokens = []
    position = 0

    while position < len(source):
        match = _TOKEN.match(source, position)

        if not match:
            raise ValueError(f'The formula has an unexpected character: "{source[position]}".')

        if match.lastgroup != "space":
            tokens.append((match.lastgroup, match.group()))

        position = match.end()

    return tokens


def _series(value, frame: pd.DataFrame) -> pd.Series:
    if isinstance(value, pd.Series):
        return value

    return pd.Series(value, index=frame.index)


def _numeric(value, frame: pd.DataFrame) -> pd.Series:
    return pd.to_numeric(_series(value, frame), errors="coerce")


def _text(value, frame: pd.DataFrame) -> pd.Series:
    return _series(value, frame).fillna("").astype(str)


def _plain(value, name: str) -> float:
    if isinstance(value, pd.Series):
        raise ValueError(f"{name} needs a plain number here, not a column.")

    return float(value)


def _need(args: list, count: int, name: str) -> None:
    if len(args) < count:
        raise ValueError(f"{name} needs {count} argument(s).")


def _blank(series: pd.Series) -> pd.Series:
    return series.isna() | (series.astype(str).str.strip() == "")


def _scalar(value) -> float:
    return float(value) if pd.notna(value) else np.nan


def _column_by_name(frame: pd.DataFrame, name: str) -> pd.Series:
    wanted = name.strip()

    for label in frame.columns:
        if str(label) == wanted:
            return frame[label]

    lowered = wanted.lower()

    for label in frame.columns:
        if str(label).strip().lower() == lowered:
            return frame[label]

    raise ValueError(f'There is no column called "{wanted}".')


def _column_by_letter(frame: pd.DataFrame, letters: str) -> pd.Series:
    position = 0

    for character in letters:
        position = position * 26 + (ord(character) - 64)

    position -= 1

    if position >= len(frame.columns):
        raise ValueError(f"There is no column {letters} in this sheet.")

    return frame.iloc[:, position]


def _arithmetic(operator: str, left, right, frame: pd.DataFrame) -> pd.Series:
    a = _numeric(left, frame)
    b = _numeric(right, frame)

    if operator == "+":
        return a + b
    if operator == "-":
        return a - b
    if operator == "*":
        return a * b
    if operator == "/":
        return a / b.replace(0, np.nan)
    if operator == "^":
        return a ** b

    raise ValueError(f"Unknown operator: {operator}")


def _compare(left, right, operator: str, frame: pd.DataFrame) -> pd.Series:
    a = _series(left, frame)
    b = _series(right, frame)
    an = pd.to_numeric(a, errors="coerce")
    bn = pd.to_numeric(b, errors="coerce")

    if an.notna().any() and bn.notna().any():
        x, y = an, bn
    else:
        x, y = a.astype(str), b.astype(str)

    results = {"=": x == y, "<>": x != y, "<": x < y, "<=": x <= y, ">": x > y, ">=": x >= y}
    return results[operator]


# --------------------------------------------------------------- functions

def _reduce(name: str, args: list, frame: pd.DataFrame, column_fn, row_fn):
    """One argument: a whole-column result. Several arguments: a result for each row."""
    if not args:
        raise ValueError(f"{name} needs at least one argument.")

    if len(args) == 1:
        return _scalar(column_fn(_numeric(args[0], frame)))

    table = pd.concat([_numeric(arg, frame) for arg in args], axis=1)
    return row_fn(table)


def _sum(args, frame):
    return _reduce("SUM", args, frame, lambda s: s.sum(min_count=1), lambda t: t.sum(axis=1, min_count=1))


def _average(args, frame):
    return _reduce("AVERAGE", args, frame, lambda s: s.mean(), lambda t: t.mean(axis=1))


def _median(args, frame):
    return _reduce("MEDIAN", args, frame, lambda s: s.median(), lambda t: t.median(axis=1))


def _min(args, frame):
    return _reduce("MIN", args, frame, lambda s: s.min(), lambda t: t.min(axis=1))


def _max(args, frame):
    return _reduce("MAX", args, frame, lambda s: s.max(), lambda t: t.max(axis=1))


def _stdev(args, frame):
    return _reduce("STDEV", args, frame, lambda s: s.std(), lambda t: t.std(axis=1))


def _count(args, frame):
    return _reduce("COUNT", args, frame, lambda s: float(s.notna().sum()), lambda t: t.notna().sum(axis=1))


def _round(args, frame):
    _need(args, 1, "ROUND")
    digits = int(_plain(args[1], "ROUND")) if len(args) > 1 else 0
    return _numeric(args[0], frame).round(digits)


def _abs(args, frame):
    _need(args, 1, "ABS")
    return _numeric(args[0], frame).abs()


def _sqrt(args, frame):
    _need(args, 1, "SQRT")
    value = _numeric(args[0], frame)
    return value.where(value >= 0) ** 0.5


def _ln(args, frame):
    _need(args, 1, "LN")
    value = _numeric(args[0], frame)
    return np.log(value.where(value > 0))


def _log10(args, frame):
    _need(args, 1, "LOG10")
    value = _numeric(args[0], frame)
    return np.log10(value.where(value > 0))


def _exp(args, frame):
    _need(args, 1, "EXP")
    return np.exp(_numeric(args[0], frame))


def _power(args, frame):
    _need(args, 2, "POWER")
    return _numeric(args[0], frame) ** _numeric(args[1], frame)


def _mod(args, frame):
    _need(args, 2, "MOD")
    return _numeric(args[0], frame) % _numeric(args[1], frame).replace(0, np.nan)


def _if(args, frame):
    _need(args, 2, "IF")
    condition = _series(args[0], frame).fillna(False).astype(bool).to_numpy()
    yes = _series(args[1], frame).to_numpy()
    no = _series(args[2], frame).to_numpy() if len(args) > 2 else np.full(len(frame), False, dtype=object)
    return pd.Series(np.where(condition, yes, no), index=frame.index)


def _and(args, frame):
    _need(args, 1, "AND")
    flags = pd.concat([_series(arg, frame).fillna(False).astype(bool) for arg in args], axis=1)
    return flags.all(axis=1)


def _or(args, frame):
    _need(args, 1, "OR")
    flags = pd.concat([_series(arg, frame).fillna(False).astype(bool) for arg in args], axis=1)
    return flags.any(axis=1)


def _not(args, frame):
    _need(args, 1, "NOT")
    return ~_series(args[0], frame).fillna(False).astype(bool)


def _isblank(args, frame):
    _need(args, 1, "ISBLANK")
    return _blank(_series(args[0], frame))


def _len(args, frame):
    _need(args, 1, "LEN")
    return _text(args[0], frame).str.len()


def _upper(args, frame):
    _need(args, 1, "UPPER")
    return _text(args[0], frame).str.upper()


def _lower(args, frame):
    _need(args, 1, "LOWER")
    return _text(args[0], frame).str.lower()


def _trim(args, frame):
    _need(args, 1, "TRIM")
    return _text(args[0], frame).str.strip()


def _left(args, frame):
    _need(args, 1, "LEFT")
    count = int(_plain(args[1], "LEFT")) if len(args) > 1 else 1
    return _text(args[0], frame).str.slice(0, count)


def _right(args, frame):
    _need(args, 1, "RIGHT")
    count = int(_plain(args[1], "RIGHT")) if len(args) > 1 else 1
    text = _text(args[0], frame)
    return text.str.slice(-count) if count > 0 else text.str.slice(0, 0)


def _year(args, frame):
    _need(args, 1, "YEAR")
    return pd.to_datetime(_series(args[0], frame), errors="coerce").dt.year


def _month(args, frame):
    _need(args, 1, "MONTH")
    return pd.to_datetime(_series(args[0], frame), errors="coerce").dt.month


def _day(args, frame):
    _need(args, 1, "DAY")
    return pd.to_datetime(_series(args[0], frame), errors="coerce").dt.day


def _days(args, frame):
    _need(args, 2, "DAYS")
    end = pd.to_datetime(_series(args[0], frame), errors="coerce")
    start = pd.to_datetime(_series(args[1], frame), errors="coerce")
    return (end - start).dt.total_seconds() / 86400


def _pmt(args, frame):
    """Payment per period, with Excel's sign convention (a positive loan gives a negative payment)."""
    _need(args, 3, "PMT")
    rate = _numeric(args[0], frame)
    periods = _numeric(args[1], frame)
    present = _numeric(args[2], frame)

    with np.errstate(divide="ignore", invalid="ignore"):
        payment = -present * rate / (1 - (1 + rate) ** (-periods))

    return payment.where(rate != 0, -present / periods)


FUNCTIONS = {
    "SUM": _sum, "AVERAGE": _average, "MEDIAN": _median, "MIN": _min, "MAX": _max,
    "STDEV": _stdev, "COUNT": _count,
    "ROUND": _round, "ABS": _abs, "SQRT": _sqrt, "LN": _ln, "LOG10": _log10,
    "EXP": _exp, "POWER": _power, "MOD": _mod,
    "IF": _if, "AND": _and, "OR": _or, "NOT": _not, "ISBLANK": _isblank,
    "LEN": _len, "UPPER": _upper, "LOWER": _lower, "TRIM": _trim, "LEFT": _left, "RIGHT": _right,
    "YEAR": _year, "MONTH": _month, "DAY": _day, "DAYS": _days,
    "PMT": _pmt,
}


# ---------------------------------------------------------------- parser

class _Evaluator:
    """Reads the formula with a small recursive-descent parser and evaluates it as it goes."""

    def __init__(self, frame: pd.DataFrame, tokens: list):
        self.frame = frame
        self.tokens = tokens
        self.position = 0

    def _peek(self):
        if self.position < len(self.tokens):
            return self.tokens[self.position]

        return (None, None)

    def _next(self, expected: str | None = None):
        kind, value = self._peek()

        if kind is None:
            raise ValueError("The formula is incomplete.")

        if expected is not None and value != expected:
            raise ValueError(f'The formula needs "{expected}" here.')

        self.position += 1
        return kind, value

    def run(self):
        value = self._comparison()

        if self.position != len(self.tokens):
            raise ValueError(f'The formula has an unexpected "{self._peek()[1]}".')

        return value

    def _comparison(self):
        left = self._concat()

        while self._peek()[1] in COMPARISONS:
            operator = self._next()[1]
            left = _compare(left, self._concat(), operator, self.frame)

        return left

    def _concat(self):
        value = self._additive()

        while self._peek()[1] == "&":
            self._next()
            right = self._additive()
            value = _text(value, self.frame) + _text(right, self.frame)

        return value

    def _additive(self):
        value = self._term()

        while self._peek()[1] in ("+", "-"):
            operator = self._next()[1]
            value = _arithmetic(operator, value, self._term(), self.frame)

        return value

    def _term(self):
        value = self._power()

        while self._peek()[1] in ("*", "/"):
            operator = self._next()[1]
            value = _arithmetic(operator, value, self._power(), self.frame)

        return value

    def _power(self):
        value = self._unary()

        while self._peek()[1] == "^":
            self._next()
            value = _arithmetic("^", value, self._unary(), self.frame)

        return value

    def _unary(self):
        if self._peek()[1] == "-":
            self._next()
            return _arithmetic("*", -1.0, self._unary(), self.frame)

        if self._peek()[1] == "+":
            self._next()
            return self._unary()

        return self._primary()

    def _primary(self):
        kind, value = self._next()

        if kind == "number":
            return float(value)

        if kind == "text":
            return value[1:-1]

        if kind == "ref":
            return _column_by_name(self.frame, value[1:-1])

        if kind == "word":
            upper = value.upper()

            if self._peek()[1] == "(":
                return self._call(upper)

            if upper in ("TRUE", "FALSE"):
                return upper == "TRUE"

            if re.fullmatch(r"[A-Z]{1,3}", value):
                return _column_by_letter(self.frame, value)

            raise ValueError(
                f'"{value}" is not a column or a function. Write column names in [square brackets], '
                "or use an Excel letter such as B."
            )

        if value == "(":
            inner = self._comparison()
            self._next(")")
            return inner

        raise ValueError(f'The formula has an unexpected "{value}".')

    def _call(self, name: str):
        self._next("(")
        args = []

        if self._peek()[1] != ")":
            args.append(self._comparison())

            while self._peek()[1] == ",":
                self._next(",")
                args.append(self._comparison())

        self._next(")")

        if name not in FUNCTIONS:
            raise ValueError(f"{name} is not a supported function. See the Function Library list.")

        return FUNCTIONS[name](args, self.frame)


# ------------------------------------------------------------------ public

def evaluate(frame: pd.DataFrame, expression: str) -> pd.Series:
    """Calculates one formula for every row of the sheet and returns the result as a column."""
    text = str(expression or "").strip()

    if text.startswith("="):
        text = text[1:].strip()

    if not text:
        raise ValueError("The formula is empty.")

    if len(text) > MAX_FORMULA_LENGTH:
        raise ValueError(f"The formula is too long (limit {MAX_FORMULA_LENGTH} characters).")

    value = _Evaluator(frame, _tokenize(text)).run()
    return _series(value, frame).replace([np.inf, -np.inf], np.nan)