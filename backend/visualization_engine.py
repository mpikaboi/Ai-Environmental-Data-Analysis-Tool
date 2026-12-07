
"""Automatic scientific chart generation for GeoAnalysis.

Reads tabular uploads, calculates descriptive metadata and generates
PNG charts.

Default behaviour:
    Returns Base64 data URIs for immediate Next.js display.

Storage behaviour:
    When include_png_bytes=True, also returns the original PNG bytes
    for backend storage in Supabase.

PNG bytes must be removed before returning the response to the frontend.
"""

from __future__ import annotations

import base64
import io
import re
import warnings
from typing import Any

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns


# ---------------------------------------------------------
# GeoAnalysis chart theme
# ---------------------------------------------------------

FIG_BG = "#0e1b25"
AX_BG = "#132532"
TEXT = "#e6f0f3"
MUTED = "#9bb0bb"
GRID = "#29404c"
ACCENT = "#49d2bd"
BLUE = "#69b9e8"
VIOLET = "#a99af5"
AMBER = "#e9bd70"

sns.set_theme(
    style="darkgrid",
    rc={
        "axes.facecolor": AX_BG,
        "figure.facecolor": FIG_BG,
        "axes.edgecolor": GRID,
        "axes.labelcolor": TEXT,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "text.color": TEXT,
        "grid.color": GRID,
        "font.size": 9,
    },
)


# ---------------------------------------------------------
# Dataset helpers
# ---------------------------------------------------------

def _safe_name(name: str) -> str:
    """Create a safe dataset name."""

    return (
        re.sub(r"[^a-zA-Z0-9_.-]+", "_", name)
        .strip("_.")
        or "dataset"
    )


def _load_dataframe(filename: str, content: bytes, sheet: str | None = None) -> pd.DataFrame:
    """Load supported tabular file formats into pandas."""

    stream = io.BytesIO(content)

    suffix = (
        filename.lower().rsplit(".", 1)[-1]
        if "." in filename
        else ""
    )

    if suffix == "csv":
        try:
            return pd.read_csv(stream)
        except UnicodeDecodeError:
            stream.seek(0)
            return pd.read_csv(stream, encoding="latin-1")

    if suffix in {"xlsx", "xls"}:
        return pd.read_excel(stream, sheet_name=sheet if sheet is not None else 0)

    if suffix == "json":
        return pd.read_json(stream)

    raise ValueError(
        "Supported visualisation formats are CSV, XLSX, XLS and JSON."
    )


# ---------------------------------------------------------
# PNG generation and encoding
# ---------------------------------------------------------

def _fig_to_png_bytes(fig: plt.Figure) -> bytes:
    """Render a Matplotlib figure into actual PNG bytes."""

    buffer = io.BytesIO()

    try:
        fig.savefig(
            buffer,
            format="png",
            dpi=150,
            bbox_inches="tight",
            facecolor=FIG_BG,
        )

        return buffer.getvalue()

    finally:
        plt.close(fig)


def _fig_to_data_uri(png_bytes: bytes) -> str:
    """Convert PNG bytes into a Base64 data URI."""

    encoded = base64.b64encode(png_bytes).decode("ascii")

    return f"data:image/png;base64,{encoded}"


# ---------------------------------------------------------
# Chart styling
# ---------------------------------------------------------

def _finish_axes(
    ax: Any,
    title: str,
    xlabel: str | None = None,
    ylabel: str | None = None,
) -> None:
    """Apply consistent styling to chart axes."""

    ax.set_title(
        title,
        color=TEXT,
        fontsize=12,
        fontweight="semibold",
        pad=14,
    )

    if xlabel:
        ax.set_xlabel(xlabel, color=MUTED)

    if ylabel:
        ax.set_ylabel(ylabel, color=MUTED)

    ax.tick_params(colors=MUTED, labelsize=8)

    ax.grid(
        True,
        color=GRID,
        alpha=0.55,
        linewidth=0.7,
    )

    for spine in ax.spines.values():
        spine.set_color(GRID)


def _chart(
    title: str,
    chart_type: str,
    fig: plt.Figure,
    description: str,
    include_png_bytes: bool = False,
) -> dict[str, Any]:
    """Create a chart result with optional original PNG bytes."""

    png_bytes = _fig_to_png_bytes(fig)

    result: dict[str, Any] = {
        "title": title,
        "type": chart_type,
        "description": description,
        "image": _fig_to_data_uri(png_bytes),
    }

    if include_png_bytes:
        result["png_bytes"] = png_bytes

    return result


# ---------------------------------------------------------
# Column detection
# ---------------------------------------------------------

def _numeric_columns(df: pd.DataFrame) -> list[str]:
    """Identify numeric columns containing meaningful variation."""

    return [
        column
        for column in df.select_dtypes(include=[np.number]).columns
        if df[column].nunique(dropna=True) > 1
    ]


def _categorical_columns(df: pd.DataFrame) -> list[str]:
    """Identify categorical columns with useful group counts."""

    numeric = _numeric_columns(df)
    result = []

    for column in df.columns:

        if column in numeric:
            continue

        count = df[column].nunique(dropna=True)

        if 1 < count <= 18:
            result.append(column)

    return result


def _try_datetime(
    df: pd.DataFrame,
) -> tuple[pd.DataFrame, str] | None:
    """Find a likely date/time column."""

    for column in df.columns:

        name = str(column).lower()

        if any(
            token in name
            for token in ("date", "time", "timestamp", "month", "year")
        ):

            parsed = pd.to_datetime(
                df[column],
                errors="coerce",
            )

            if parsed.notna().sum() >= max(
                3,
                int(len(df) * 0.5),
            ):

                copy = df.copy()
                copy["__geoanalysis_datetime"] = parsed

                return copy, str(column)

    return None


# ---------------------------------------------------------
# Automatic chart generation
# ---------------------------------------------------------

def _build_charts(
    df: pd.DataFrame,
    dataset_name: str,
    max_charts: int = 6,
    include_png_bytes: bool = False,
) -> list[dict[str, Any]]:
    """Build up to six automatic scientific charts."""

    charts: list[dict[str, Any]] = []

    numeric = _numeric_columns(df)
    categorical = _categorical_columns(df)

    # -----------------------------------------------------
    # 1. Distribution histogram
    # -----------------------------------------------------

    if numeric:

        column = numeric[0]

        values = (
            df[column]
            .replace([np.inf, -np.inf], np.nan)
            .dropna()
        )

        if len(values):

            fig, ax = plt.subplots(figsize=(8.2, 4.4))

            sns.histplot(
                values,
                bins="auto",
                kde=len(values) >= 8,
                color=ACCENT,
                ax=ax,
            )

            _finish_axes(
                ax,
                f"Distribution of {column}",
                column,
                "Frequency",
            )

            charts.append(
                _chart(
                    f"{column} distribution",
                    "histogram",
                    fig,
                    (
                        f"Shows the frequency distribution of {column} "
                        f"across {len(values):,} valid observations."
                    ),
                    include_png_bytes=include_png_bytes,
                )
            )

    # -----------------------------------------------------
    # 2. Numeric variable boxplots
    # -----------------------------------------------------

    if numeric and len(charts) < max_charts:

        selected = numeric[: min(6, len(numeric))]

        plot_data = (
            df[selected]
            .replace([np.inf, -np.inf], np.nan)
            .dropna(how="all")
        )

        if not plot_data.empty:

            fig, ax = plt.subplots(figsize=(8.2, 4.4))

            sns.boxplot(
                data=plot_data,
                orient="h",
                palette=[
                    ACCENT,
                    BLUE,
                    VIOLET,
                    AMBER,
                    "#7bc7a4",
                    "#d98eb5",
                ][:len(selected)],
                ax=ax,
            )

            _finish_axes(
                ax,
                "Numeric variable spread and potential outliers",
                "Measured value",
                "Variable",
            )

            charts.append(
                _chart(
                    "Variable spread",
                    "boxplot",
                    fig,
                    (
                        "Compares medians, interquartile ranges and "
                        "points beyond the whiskers. Investigate "
                        "flagged values against source records."
                    ),
                    include_png_bytes=include_png_bytes,
                )
            )

    # -----------------------------------------------------
    # 3. Correlation heatmap
    # -----------------------------------------------------

    if len(numeric) >= 2 and len(charts) < max_charts:

        corr = df[numeric[:12]].corr(numeric_only=True)

        if corr.shape[0] >= 2:

            fig, ax = plt.subplots(figsize=(8.2, 5.2))

            sns.heatmap(
                corr,
                cmap="vlag",
                center=0,
                annot=len(corr) <= 8,
                fmt=".2f",
                linewidths=0.5,
                linecolor=GRID,
                square=False,
                ax=ax,
                cbar_kws={"label": "Correlation"},
            )

            _finish_axes(
                ax,
                "Correlation between numeric variables",
            )

            ax.tick_params(axis="x", rotation=35)

            charts.append(
                _chart(
                    "Correlation heatmap",
                    "heatmap",
                    fig,
                    (
                        "Displays pairwise linear correlations. "
                        "Correlation does not establish causation."
                    ),
                    include_png_bytes=include_png_bytes,
                )
            )

    # -----------------------------------------------------
    # 4. Time-series chart
    # -----------------------------------------------------

    date_info = _try_datetime(df)

    if date_info and numeric and len(charts) < max_charts:

        dated, source_column = date_info
        measure = numeric[0]

        series = (
            dated[
                ["__geoanalysis_datetime", measure]
            ]
            .dropna()
            .sort_values("__geoanalysis_datetime")
        )

        if len(series) >= 3:

            series = (
                series
                .set_index("__geoanalysis_datetime")[measure]
                .resample("D")
                .mean()
                .dropna()
            )

            if len(series) >= 2:

                fig, ax = plt.subplots(figsize=(8.2, 4.4))

                ax.plot(
                    series.index,
                    series.values,
                    color=ACCENT,
                    linewidth=2,
                    marker="o",
                    markersize=3,
                )

                _finish_axes(
                    ax,
                    f"{measure} over time",
                    source_column,
                    measure,
                )

                fig.autofmt_xdate(rotation=25)

                charts.append(
                    _chart(
                        f"{measure} time trend",
                        "line",
                        fig,
                        (
                            f"Daily mean of {measure}, ordered by "
                            f"{source_column}. Missing dates are "
                            "not treated as zero."
                        ),
                        include_png_bytes=include_png_bytes,
                    )
                )

    # -----------------------------------------------------
    # 5. Categorical comparison chart
    # -----------------------------------------------------

    if categorical and numeric and len(charts) < max_charts:

        category = categorical[0]
        measure = numeric[0]

        grouped = (
            df[[category, measure]]
            .dropna()
            .groupby(category)[measure]
            .mean()
            .sort_values(ascending=False)
            .head(12)
            .sort_values()
        )

        if len(grouped):

            fig, ax = plt.subplots(figsize=(8.2, 4.6))

            grouped.plot(
                kind="barh",
                color=BLUE,
                ax=ax,
            )

            _finish_axes(
                ax,
                f"Mean {measure} by {category}",
                measure,
                category,
            )

            charts.append(
                _chart(
                    f"{measure} by {category}",
                    "bar",
                    fig,
                    (
                        f"Compares average {measure} across "
                        f"the largest {len(grouped)} category groups."
                    ),
                    include_png_bytes=include_png_bytes,
                )
            )

    # -----------------------------------------------------
    # 6. Scatterplot and linear trend
    # -----------------------------------------------------

    if len(numeric) >= 2 and len(charts) < max_charts:

        x_col, y_col = numeric[0], numeric[1]

        sample = (
            df[[x_col, y_col]]
            .replace([np.inf, -np.inf], np.nan)
            .dropna()
        )

        if len(sample) >= 3:

            if len(sample) > 5000:

                sample = sample.sample(
                    5000,
                    random_state=42,
                )

            fig, ax = plt.subplots(figsize=(8.2, 4.4))

            sns.regplot(
                data=sample,
                x=x_col,
                y=y_col,
                ax=ax,
                scatter_kws={
                    "alpha": 0.55,
                    "s": 22,
                    "color": BLUE,
                },
                line_kws={
                    "color": AMBER,
                    "linewidth": 2,
                },
                ci=None,
            )

            _finish_axes(
                ax,
                f"Relationship: {x_col} vs {y_col}",
                x_col,
                y_col,
            )

            charts.append(
                _chart(
                    f"{x_col} vs {y_col}",
                    "scatter",
                    fig,
                    (
                        "Shows the association and a fitted linear "
                        "trend for visual exploration; inspect "
                        "assumptions before inference."
                    ),
                    include_png_bytes=include_png_bytes,
                )
            )

    # -----------------------------------------------------
    # Fallback: categorical-only datasets
    # -----------------------------------------------------

    if not charts and categorical:

        column = categorical[0]

        counts = (
            df[column]
            .fillna("Missing")
            .astype(str)
            .value_counts()
            .head(12)
            .sort_values()
        )

        fig, ax = plt.subplots(figsize=(8.2, 4.4))

        counts.plot(
            kind="barh",
            color=VIOLET,
            ax=ax,
        )

        _finish_axes(
            ax,
            f"Record count by {column}",
            "Records",
            column,
        )

        charts.append(
            _chart(
                f"Counts by {column}",
                "bar",
                fig,
                (
                    f"Counts records in the most frequent "
                    f"categories of {column}."
                ),
                include_png_bytes=include_png_bytes,
            )
        )

    return charts[:max_charts]


# ---------------------------------------------------------
# Public engine function
# ---------------------------------------------------------

def generate_visualizations(
    filename: str,
    content: bytes,
    include_png_bytes: bool = False,
    sheet: str | None = None,
    label: str | None = None,
) -> dict[str, Any]:
    """
    Generate charts and descriptive metadata for one dataset.

    include_png_bytes=False:
        Existing frontend-compatible response.

    include_png_bytes=True:
        Also returns original PNG bytes inside each chart.
        Intended for backend storage operations only.
    """

    with warnings.catch_warnings():

        warnings.simplefilter("ignore")

        df = _load_dataframe(
            filename,
            content,
            sheet,
        )

    if df.empty or len(df.columns) == 0:

        raise ValueError(
            "The uploaded file contains no tabular data."
        )

    df.columns = [
        str(column).strip() or f"column_{index + 1}"
        for index, column in enumerate(df.columns)
    ]

    df = df.dropna(
        axis=1,
        how="all",
    )

    if df.empty or len(df.columns) == 0:

        raise ValueError(
            "The uploaded file contains no usable columns."
        )

    numeric = _numeric_columns(df)

    missing_total = int(
        df.isna().sum().sum()
    )

    charts = _build_charts(
        df,
        label or filename,
        include_png_bytes=include_png_bytes,
    )

    if not charts:

        raise ValueError(
            "No suitable charts could be generated. "
            "Include numeric values or a categorical column "
            "with repeated values."
        )

    return {
        "dataset": _safe_name(label or filename),
        "rows": int(len(df)),
        "columns": int(len(df.columns)),
        "numeric_columns": numeric,
        "missing_values": missing_total,
        "charts": charts,
    }
