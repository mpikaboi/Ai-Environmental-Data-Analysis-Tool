/**
 * Choosing which points of a chart are shown. Hidden points are removed from the data,
 * so Plotly never draws them. Each point has a key that stays the same while the chart is open.
 */

export type PointGroup = { prefix: string; name: string; data: unknown[] };

export type PointEntry = { key: string; label: string; x: number; y: number; group: string };

function list(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

/** True for point-marker traces. Line traces and the "Major" contour lines are not points. */
export function isMarkerTrace(trace: unknown): boolean {
  const item = trace as { type?: string; mode?: string; name?: string };

  return (
    item.type === "scatter" &&
    typeof item.mode === "string" &&
    item.mode.includes("markers") &&
    !item.mode.includes("lines") &&
    !(item.name ?? "").toLowerCase().includes("major")
  );
}

/** Every point in the marker traces of the given groups. */
export function listPoints(groups: PointGroup[]): PointEntry[] {
  const entries: PointEntry[] = [];

  for (const group of groups) {
    group.data.forEach((trace, traceIndex) => {
      if (!isMarkerTrace(trace)) return;

      const item = trace as Record<string, unknown>;
      const xs = list(item.x) ?? [];
      const ys = list(item.y) ?? [];
      const labels = list(item.text) ?? [];

      xs.forEach((x, pointIndex) => {
        const text = labels[pointIndex];

        entries.push({
          key: `${group.prefix}:${traceIndex}:${pointIndex}`,
          label: text === undefined || text === null || text === "" ? `Point ${pointIndex + 1}` : String(text),
          x: Number(x),
          y: Number(ys[pointIndex]),
          group: group.name,
        });
      });
    });
  }

  return entries;
}

/** The traces with the hidden points removed. Arrays that line up with the points are filtered too. */
export function applyHidden(data: unknown[], prefix: string, hidden: Set<string>): unknown[] {
  return data.map((trace, traceIndex) => {
    if (!isMarkerTrace(trace)) return trace;

    const item = trace as Record<string, unknown>;
    const xs = list(item.x) ?? [];
    const keep = xs.map((_, pointIndex) => !hidden.has(`${prefix}:${traceIndex}:${pointIndex}`));

    if (keep.every(Boolean)) return trace;

    const pick = (value: unknown) => {
      const values = list(value);
      return values && values.length === keep.length ? values.filter((_, index) => keep[index]) : value;
    };

    const marker = item.marker as Record<string, unknown> | undefined;

    return {
      ...item,
      x: pick(item.x),
      y: pick(item.y),
      text: pick(item.text),
      customdata: pick(item.customdata),
      marker: marker
        ? { ...marker, size: pick(marker.size), color: pick(marker.color), opacity: pick(marker.opacity) }
        : marker,
    };
  });
}