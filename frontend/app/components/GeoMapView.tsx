"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import { geoFetch, type KmlResult } from "../../lib/geoApi";

const card = {
  border: "1px solid var(--border)",
  borderRadius: 12,
  background: "var(--surface)",
  padding: 16,
} as const;

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

function popupHtml(props: Record<string, unknown>): string {
  const rows = Object.entries(props)
    .filter(([key]) => key !== "geometry_type")
    .slice(0, 20)
    .map(([k, v]) => `<tr><td><b>${escapeHtml(k)}</b></td><td>${escapeHtml(v)}</td></tr>`)
    .join("");
  return `<table style="font-size:12px">${rows}</table>`;
}

function formatArea(m2: number) {
  return m2 >= 1e6 ? `${(m2 / 1e6).toFixed(3)} km²` : `${(m2 / 1e4).toFixed(2)} ha`;
}

export function GeoMapView({ onSendToChat }: { onSendToChat?: (file: File) => void }) {
  const [result, setResult] = useState<KmlResult | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!result || !mapRef.current) return;
    let map: import("leaflet").Map | undefined;
    let cancelled = false;

    (async () => {
      const Leaflet = (await import("leaflet")).default;
      if (cancelled || !mapRef.current) return;

      map = Leaflet.map(mapRef.current);
      const satellite = Leaflet.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { attribution: "Tiles © Esri", maxZoom: 19 },
      );
      const streets = Leaflet.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap contributors",
        maxZoom: 19,
      });
      satellite.addTo(map);

      Leaflet.geoJSON(result.geojson as never, {
        style: () => ({ color: "#65d6c3", weight: 2, fillOpacity: 0.2 }),
        pointToLayer: (_feature, latlng) =>
          Leaflet.circleMarker(latlng, {
            radius: 6,
            color: "#65d6c3",
            fillColor: "#65d6c3",
            fillOpacity: 0.85,
          }),
        onEachFeature: (feature, layer) => {
          layer.bindPopup(popupHtml((feature as { properties: Record<string, unknown> }).properties));
        },
      }).addTo(map);

      Leaflet.control.layers({ Satellite: satellite, Streets: streets }).addTo(map);

      if (result.bbox) {
        const [w, s, e, n] = result.bbox;
        map.fitBounds(
          [[s, w], [n, e]],
          { padding: [28, 28], maxZoom: 16 },
        );
      } else {
        map.setView([0, 0], 2);
      }
    })();

    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [result]);

  async function handleFile(selected: File) {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", selected, selected.name);
      const data = await geoFetch<KmlResult>("/kml/analyze", { method: "POST", body: form });
      setFile(selected);
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not analyse this file.");
    } finally {
      setBusy(false);
    }
  }

  function downloadOriginal() {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ ...card, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <label
          style={{
            padding: "9px 16px",
            borderRadius: 9,
            cursor: busy ? "wait" : "pointer",
            background: "var(--accent-text)",
            color: "#0a1822",
            fontWeight: 700,
            fontSize: 13,
          }}
        >
          {busy ? "Analysing…" : "Upload KML / KMZ"}
          <input
            type="file"
            accept=".kml,.kmz"
            hidden
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = "";
            }}
          />
        </label>
        {file && (
          <>
            <button type="button" onClick={downloadOriginal} style={{ fontSize: 13, padding: "8px 12px" }}>
              Download KML
            </button>
            {onSendToChat && (
              <button
                type="button"
                onClick={() => onSendToChat(file)}
                style={{ fontSize: 13, padding: "8px 12px" }}
              >
                Send to AI Geologist
              </button>
            )}
            <a
              href="https://earth.google.com/web/"
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: 13, color: "var(--accent-text)" }}
            >
              Open Google Earth ↗
            </a>
          </>
        )}
        {error && <span role="alert" style={{ color: "#ff8a8a", fontSize: 13 }}>{error}</span>}
      </div>

      {result && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
            <div style={card}>
              <p style={{ margin: 0, fontSize: 12, opacity: 0.6 }}>Placemarks</p>
              <p style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}>{result.placemark_count}</p>
            </div>
            <div style={card}>
              <p style={{ margin: 0, fontSize: 12, opacity: 0.6 }}>Line length</p>
              <p style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}>
                {(result.total_line_length_m / 1000).toFixed(2)} km
              </p>
            </div>
            <div style={card}>
              <p style={{ margin: 0, fontSize: 12, opacity: 0.6 }}>Polygon area</p>
              <p style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}>
                {formatArea(result.total_polygon_area_m2)}
              </p>
            </div>
            <div style={card}>
              <p style={{ margin: 0, fontSize: 12, opacity: 0.6 }}>Geometry</p>
              <p style={{ margin: "4px 0 0", fontSize: 13 }}>
                {Object.entries(result.feature_counts).map(([k, v]) => `${k} ${v}`).join(" · ") || "none"}
              </p>
            </div>
          </div>

          {result.warnings.map((w) => (
            <p key={w} style={{ margin: 0, fontSize: 13, color: "#f5c96b" }}>
              {w}
            </p>
          ))}

          <div ref={mapRef} style={{ height: 480, borderRadius: 12, border: "1px solid var(--border)" }} />

          {result.attributes.numeric_summary.length > 0 && (
            <div style={{ ...card, overflowX: "auto" }}>
              <h4 style={{ margin: "0 0 10px", fontSize: 14 }}>Calculated attribute statistics</h4>
              <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", opacity: 0.6 }}>
                    <th>Column</th><th>Count</th><th>Mean</th><th>Min</th><th>Max</th><th>Std</th>
                  </tr>
                </thead>
                <tbody>
                  {result.attributes.numeric_summary.map((s) => (
                    <tr key={s.column}>
                      <td>{s.column}</td><td>{s.count}</td><td>{s.mean}</td>
                      <td>{s.min}</td><td>{s.max}</td><td>{s.std ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {result.attributes.rows_preview.length > 0 && (
            <div style={{ ...card, overflowX: "auto" }}>
              <h4 style={{ margin: "0 0 10px", fontSize: 14 }}>
                Attribute table ({result.attributes.row_count} rows)
              </h4>
              <table style={{ width: "100%", fontSize: 12, borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", opacity: 0.6 }}>
                    {result.attributes.columns.map((c) => <th key={c}>{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {result.attributes.rows_preview.slice(0, 50).map((row, i) => (
                    <tr key={i}>
                      {result.attributes.columns.map((c) => <td key={c}>{row[c]}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
