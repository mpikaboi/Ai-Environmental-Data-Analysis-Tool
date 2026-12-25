"use client";

import { useEffect, useMemo, useRef } from "react";

export type SectionPoint = {
  distance: number | null;
  elevation: number | null;
  x?: number | null;
  y?: number | null;
};

export type SectionStats = {
  length: number | null;
  min_elevation: number | null;
  max_elevation: number | null;
  relief: number | null;
  start_elevation: number | null;
  end_elevation: number | null;
  max_slope_deg: number | null;
  mean_slope_deg: number | null;
  samples: number;
  missing_samples: number;
};

export type SectionResult = {
  crs: string;
  stats: SectionStats;
  points: SectionPoint[];
  /** Server-rendered PNG of the section, base64-encoded. Null if the server could not draw it. */
  image_png?: string | null;
};

const WIDTH = 900;
const HEIGHT = 260;
const PAD = { top: 16, right: 20, bottom: 36, left: 64 };

function fmt(value: number | null | undefined, digits = 1) {
  return value === null || value === undefined ? "–" : value.toFixed(digits);
}

/** Starts a browser download of a text or binary payload. */
function download(filename: string, href: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * The section view: the terrain profile along the drawn line, the summary numbers,
 * and buttons to save the image, the data (CSV) or the chart (SVG).
 */
export function SectionProfile({ result, onClose }: { result: SectionResult; onClose: () => void }) {
  const chartRef = useRef<SVGSVGElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Bring the section view into sight when it is generated.
  useEffect(() => {
    rootRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [result]);

  const { path, low, high, maxDistance, ticksY, ticksX } = useMemo(() => {
    const valid = result.points.filter(
      (point): point is SectionPoint & { distance: number; elevation: number } =>
        point.distance !== null && point.elevation !== null,
    );

    const elevations = valid.map((point) => point.elevation);
    const low = elevations.length ? Math.min(...elevations) : 0;
    const high = elevations.length ? Math.max(...elevations) : 1;
    const span = high - low || 1;
    const maxDistance = valid.length ? valid[valid.length - 1].distance || 1 : 1;

    const x = (distance: number) => PAD.left + (distance / maxDistance) * (WIDTH - PAD.left - PAD.right);
    const y = (elevation: number) => PAD.top + (1 - (elevation - low) / span) * (HEIGHT - PAD.top - PAD.bottom);

    const path = valid.map((point) => `${x(point.distance).toFixed(1)},${y(point.elevation).toFixed(1)}`).join(" ");

    const ticksY = [0, 0.25, 0.5, 0.75, 1].map((f) => ({ value: low + span * f, y: y(low + span * f) }));
    const ticksX = [0, 0.25, 0.5, 0.75, 1].map((f) => ({ value: maxDistance * f, x: x(maxDistance * f) }));

    return { path, low, high, maxDistance, ticksY, ticksX };
  }, [result]);

  const stats = result.stats;
  const baseName = `section_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;

  function saveImage() {
    if (!result.image_png) return;
    download(`${baseName}.png`, `data:image/png;base64,${result.image_png}`);
  }

  function saveData() {
    const header = "distance,elevation,x,y";
    const rows = result.points.map((point) =>
      [point.distance, point.elevation, point.x ?? "", point.y ?? ""].map((value) => (value === null ? "" : value)).join(","),
    );
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    download(`${baseName}.csv`, url);
    URL.revokeObjectURL(url);
  }

  function saveChart() {
    if (!chartRef.current) return;
    const markup = new XMLSerializer().serializeToString(chartRef.current);
    const blob = new Blob([markup], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    download(`${baseName}.svg`, url);
    URL.revokeObjectURL(url);
  }

  const buttonStyle = { fontSize: 12 };

  return (
    <div
      ref={rootRef}
      role="region"
      aria-label="Section view"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 10,
        padding: 12,
        borderRadius: 10,
        border: "1px solid var(--border)",
        background: "var(--surface)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 14 }}>Section view</strong>
        <small style={{ color: "var(--muted, #8a9aa6)" }}>
          Length {fmt(stats.length, 0)} · Relief {fmt(stats.relief, 1)} m · Max slope {fmt(stats.max_slope_deg)}° · Mean slope{" "}
          {fmt(stats.mean_slope_deg)}°
        </small>
        <div style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button type="button" className="primary-button" onClick={saveImage} disabled={!result.image_png} style={buttonStyle}>
            Save image (PNG)
          </button>
          <button type="button" className="secondary-button" onClick={saveData} style={buttonStyle}>
            Save data (CSV)
          </button>
          <button type="button" className="secondary-button" onClick={saveChart} style={buttonStyle}>
            Save chart (SVG)
          </button>
          <button type="button" className="secondary-button" onClick={onClose} style={buttonStyle}>
            Close
          </button>
        </div>
      </div>

      {result.image_png ? (
        <img
          src={`data:image/png;base64,${result.image_png}`}
          alt="Terrain section"
          style={{ display: "block", width: "100%", maxWidth: 720, margin: "0 auto", borderRadius: 8, background: "#fff" }}
        />
      ) : (
        <small style={{ color: "var(--muted, #8a9aa6)" }}>
          The section image needs matplotlib on the server. The chart below still shows the profile.
        </small>
      )}

      <svg
        ref={chartRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        width="100%"
        style={{ maxWidth: 720, margin: "0 auto", display: "block" }}
        role="img"
        aria-label="Elevation along the section"
        xmlns="http://www.w3.org/2000/svg"
      >
        {ticksY.map((tick) => (
          <g key={`y${tick.value}`}>
            <line x1={PAD.left} x2={WIDTH - PAD.right} y1={tick.y} y2={tick.y} stroke="currentColor" opacity={0.12} />
            <text x={PAD.left - 8} y={tick.y + 4} textAnchor="end" fontSize={11} fill="currentColor" opacity={0.7}>
              {tick.value.toFixed(0)}
            </text>
          </g>
        ))}
        {ticksX.map((tick) => (
          <text key={`x${tick.value}`} x={tick.x} y={HEIGHT - 12} textAnchor="middle" fontSize={11} fill="currentColor" opacity={0.7}>
            {tick.value.toFixed(0)}
          </text>
        ))}
        <text x={WIDTH / 2} y={HEIGHT} textAnchor="middle" fontSize={11} fill="currentColor" opacity={0.7}>
          Distance (m)
        </text>
        <text
          x={14}
          y={HEIGHT / 2}
          textAnchor="middle"
          fontSize={11}
          fill="currentColor"
          opacity={0.7}
          transform={`rotate(-90 14 ${HEIGHT / 2})`}
        >
          Elevation (m)
        </text>
        {path && (
          <polygon
            points={`${PAD.left},${HEIGHT - PAD.bottom} ${path} ${WIDTH - PAD.right},${HEIGHT - PAD.bottom}`}
            fill="#39b9b2"
            opacity={0.12}
          />
        )}
        {path && <polyline points={path} fill="none" stroke="#39b9b2" strokeWidth={2} />}
      </svg>

      <small style={{ color: "var(--muted, #8a9aa6)" }}>
        Elevation {fmt(low, 0)} to {fmt(high, 0)} m · Start {fmt(stats.start_elevation, 1)} m · End{" "}
        {fmt(stats.end_elevation, 1)} m · Samples {stats.samples}
        {stats.missing_samples > 0 ? ` · ${stats.missing_samples} samples had no data` : ""}
      </small>
    </div>
  );
}