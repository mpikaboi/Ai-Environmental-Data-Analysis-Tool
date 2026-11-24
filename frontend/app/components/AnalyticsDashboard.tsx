"use client";

import { useState } from "react";
import type { CSSProperties } from "react";

import { authFetch, formatApiError } from "../../lib/authFetch";

type Chart = {
  title: string;
  type: string;
  description: string;
  image: string;
};

type DatasetResult = {
  dataset: string;
  rows: number;
  columns: number;
  numeric_columns: string[];
  missing_values: number;
  charts: Chart[];
};

type VisualizeResponse = {
  success: boolean;
  datasets: DatasetResult[];
  errors?: { filename: string; error: string }[];
  chart_count: number;
};

type Props = {
  files: File[];
  apiUrl: string;
  onAddFiles: () => void;
};

const panelStyle: CSSProperties = {
  background: "var(--surface, #101f2b)",
  border: "1px solid var(--border)",
  borderRadius: 16,
  minWidth: 0,
};

export function AnalyticsDashboard({ files, apiUrl, onAddFiles }: Props) {
  const [results, setResults] = useState<DatasetResult[]>([]);
  const [errors, setErrors] = useState<{ filename: string; error: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function generateCharts() {
    if (!files.length || loading) return;
    setLoading(true);
    setError("");
    setErrors([]);

    const body = new FormData();
    files.forEach((file) => body.append("files", file));

    try {
      const response = await authFetch(`${apiUrl}/visualize`, {
        method: "POST",
        body,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(formatApiError(payload.detail ?? payload.message, `Visualisation failed (${response.status}).`));
      }
      const data = payload as VisualizeResponse;
      setResults(data.datasets || []);
      setErrors(data.errors || []);
      if (!data.datasets?.length) setError("No charts were returned for the selected files.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate visualisations.");
    } finally {
      setLoading(false);
    }
  }

  const chartCount = results.reduce((total, dataset) => total + dataset.charts.length, 0);
  const rowCount = results.reduce((total, dataset) => total + dataset.rows, 0);

  return (
    <section style={{ gridColumn: "1 / -1", gridRow: 1, minWidth: 0, display: "grid", gap: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: "var(--accent-text, #65d6c3)", fontSize: 10, fontWeight: 800, letterSpacing: "1.5px", marginBottom: 8 }}>
            DATA VISUALISATION ENGINE
          </div>
          <h1 style={{ color: "var(--foreground)", fontSize: "clamp(24px, 3vw, 34px)", letterSpacing: "-.8px", margin: 0 }}>
            Analytics & visual insights
          </h1>
          <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.7, maxWidth: 720, margin: "9px 0 0" }}>
            Generate scientific charts from your uploaded datasets. GeoAnalysis selects visualisations based on the actual columns and values in your files.
          </p>
        </div>
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          <button type="button" className="secondary-button" onClick={onAddFiles}>＋ Add dataset</button>
          <button
            type="button"
            className="primary-button"
            onClick={generateCharts}
            disabled={!files.length || loading}
            style={{ minWidth: 164 }}
          >
            {loading ? "Generating charts…" : "✳ Generate visuals"}
          </button>
        </div>
      </div>

      <div style={{ ...panelStyle, padding: 17, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
        <div>
          <div style={{ color: "var(--muted)", fontSize: 10, letterSpacing: 1 }}>SELECTED DATASETS</div>
          <strong style={{ display: "block", fontSize: 25, color: "var(--foreground)", marginTop: 6 }}>{files.length.toString().padStart(2, "0")}</strong>
          <small style={{ color: "var(--muted)" }}>Current session</small>
        </div>
        <div>
          <div style={{ color: "var(--muted)", fontSize: 10, letterSpacing: 1 }}>CHARTS GENERATED</div>
          <strong style={{ display: "block", fontSize: 25, color: "var(--accent-text, #65d6c3)", marginTop: 6 }}>{chartCount.toString().padStart(2, "0")}</strong>
          <small style={{ color: "var(--muted)" }}>From analysed files</small>
        </div>
        <div>
          <div style={{ color: "var(--muted)", fontSize: 10, letterSpacing: 1 }}>ROWS VISUALISED</div>
          <strong style={{ display: "block", fontSize: 25, color: "var(--foreground)", marginTop: 6 }}>{rowCount.toLocaleString()}</strong>
          <small style={{ color: "var(--muted)" }}>Across successful datasets</small>
        </div>
      </div>

      <div style={{ ...panelStyle, padding: 17 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <strong style={{ color: "var(--foreground)", fontSize: 13 }}>Datasets ready for visualisation</strong>
          <span style={{ color: "var(--muted)", fontSize: 11 }}>{files.length} selected</span>
        </div>
        {files.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 9 }}>
            {files.map((file, index) => (
              <div key={`${file.name}-${file.lastModified}-${index}`} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: 11, minWidth: 0 }}>
                <div style={{ color: "var(--accent-text, #65d6c3)", fontSize: 10, marginBottom: 5 }}>DATA FILE {String(index + 1).padStart(2, "0")}</div>
                <div title={file.name} style={{ color: "var(--foreground)", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</div>
                <small style={{ color: "var(--muted)" }}>{(file.size / 1024).toFixed(1)} KB</small>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: "24px 12px", textAlign: "center", color: "var(--muted)" }}>
            <div style={{ fontSize: 26, marginBottom: 8 }}>▤</div>
            <strong style={{ display: "block", color: "var(--foreground)", fontSize: 13 }}>No datasets selected</strong>
            <p style={{ fontSize: 12, margin: "6px 0 13px" }}>Add a CSV, Excel or JSON dataset to start generating graphs.</p>
            <button type="button" className="secondary-button" onClick={onAddFiles}>＋ Choose datasets</button>
          </div>
        )}
      </div>

      {error && <div role="alert" style={{ padding: 12, borderRadius: 10, color: "#ffb5b5", background: "rgba(180,60,60,.12)", border: "1px solid rgba(220,100,100,.25)", fontSize: 12 }}>{error}</div>}
      {errors.length > 0 && (
        <div style={{ ...panelStyle, padding: 14 }}>
          <strong style={{ color: "var(--foreground)", fontSize: 12 }}>Some files could not be visualised</strong>
          {errors.map((item) => <p key={item.filename} style={{ color: "var(--muted)", fontSize: 11, margin: "8px 0 0" }}><b>{item.filename}:</b> {item.error}</p>)}
        </div>
      )}

      {loading && <div style={{ ...panelStyle, padding: 20, color: "var(--muted)", fontSize: 12 }}>Reading the datasets, calculating summaries and rendering charts with Python…</div>}

      {results.map((dataset) => (
        <div key={dataset.dataset} style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ color: "var(--accent-text, #65d6c3)", fontSize: 9, letterSpacing: 1.3, fontWeight: 800 }}>VISUAL ANALYSIS</div>
              <h2 style={{ color: "var(--foreground)", fontSize: 17, margin: "5px 0 0" }}>{dataset.dataset}</h2>
            </div>
            <div style={{ color: "var(--muted)", fontSize: 11 }}>{dataset.rows.toLocaleString()} rows · {dataset.columns} columns · {dataset.missing_values.toLocaleString()} missing values</div>
          </div>
          {dataset.numeric_columns.length > 0 && (
            <div style={{ color: "var(--muted)", fontSize: 11 }}>Numeric variables: {dataset.numeric_columns.join(" · ")}</div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 390px), 1fr))", gap: 14 }}>
            {dataset.charts.map((chart, index) => (
              <article key={`${dataset.dataset}-${chart.title}-${index}`} style={{ ...panelStyle, overflow: "hidden" }}>
                <div style={{ padding: "14px 15px 0" }}>
                  <div style={{ color: "var(--accent-text, #65d6c3)", fontSize: 9, letterSpacing: 1, textTransform: "uppercase" }}>{chart.type}</div>
                  <h3 style={{ color: "var(--foreground)", fontSize: 14, margin: "5px 0 0" }}>{chart.title}</h3>
                </div>
                <img src={chart.image} alt={`${chart.title} chart`} style={{ display: "block", width: "100%", height: "auto", padding: "8px 10px 0" }} />
                <p style={{ color: "var(--muted)", fontSize: 11, lineHeight: 1.6, padding: "0 15px 14px", margin: 0 }}>{chart.description}</p>
                <div style={{ borderTop: "1px solid var(--border)", padding: "9px 15px", display: "flex", justifyContent: "flex-end" }}>
                  <a
                    href={chart.image}
                    download={`${dataset.dataset}-${chart.type}-${index + 1}.png`}
                    style={{ color: "var(--accent-text, #65d6c3)", fontSize: 11, textDecoration: "none" }}
                  >Download PNG ↗</a>
                </div>
              </article>
            ))}
          </div>
        </div>
      ))}

      {results.length === 0 && !loading && (
        <div style={{ border: "1px dashed var(--border)", borderRadius: 14, padding: "30px 18px", textAlign: "center", color: "var(--muted)" }}>
          <div style={{ fontSize: 25, marginBottom: 8 }}>⌁</div>
          <strong style={{ color: "var(--foreground)", fontSize: 13 }}>Your visual reports will appear here</strong>
          <p style={{ fontSize: 11, margin: "7px 0 0" }}>Generate visuals to create distributions, box plots, correlation heatmaps, trends and comparisons.</p>
        </div>
      )}

      <p style={{ color: "var(--muted)", fontSize: 10, lineHeight: 1.6, margin: 0 }}>
        Charts are calculated from the uploaded values. Outliers and correlations are visual indicators, not automatic proof of an error or causal relationship.
      </p>
    </section>
  );
}
