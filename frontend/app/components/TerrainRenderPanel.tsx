"use client";

import { useEffect, useRef, useState } from "react";
import { API_URL } from "../../lib/config";
import { authFetch, formatApiError } from "../../lib/authFetch";
import { inputStyle, messageOf, muted } from "./viewKit";

export type TerrainGrid = { xs: number[]; ys: number[]; z: (number | null)[][] };

const COLOURMAPS = ["gist_earth", "terrain", "viridis", "magma", "cividis", "turbo"];
const SIZES = ["1280x720", "1920x1080", "3840x2160"];
const ENGINES = [
  { value: "pyvista", label: "PyVista (OpenGL, best quality)" },
  { value: "matplotlib", label: "Matplotlib (works everywhere)" },
  { value: "auto", label: "Automatic (Matplotlib)" },
];

type Output = {
  url: string;
  kind: "png" | "gif";
  engine: string;
  note: string;
  seconds: number;
  size: string;
};

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
}) {
  return (
    <label style={{ display: "grid", gap: 4, minWidth: 180 }}>
      <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
        {label}: {format ? format(value) : value}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

/**
 * Renders the terrain on the server (PyVista or Matplotlib) as a PNG, or as an animated GIF
 * that turns the model through a full rotation. The settings change how the image looks,
 * never the elevations.
 */
export function TerrainRenderPanel({ grid }: { grid: TerrainGrid }) {
  const [open, setOpen] = useState(false);
  const [engine, setEngine] = useState("pyvista");
  const [nodes, setNodes] = useState(300);
  const [exaggeration, setExaggeration] = useState(2);
  const [lightAzimuth, setLightAzimuth] = useState(315);
  const [lightElevation, setLightElevation] = useState(40);
  const [cameraAzimuth, setCameraAzimuth] = useState(0);
  const [cameraElevation, setCameraElevation] = useState(35);
  const [zoom, setZoom] = useState(1);
  const [frames, setFrames] = useState(24);
  const [colormap, setColormap] = useState("gist_earth");
  const [size, setSize] = useState("1920x1080");
  const [antiAlias, setAntiAlias] = useState(true);
  const [busy, setBusy] = useState<"" | "png" | "gif">("");
  const [error, setError] = useState("");
  const [output, setOutput] = useState<Output | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const urlRef = useRef<string | null>(null);

  // Cancel a running render and free the image when the panel closes.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  function apply4kPreset() {
    setSize("3840x2160");
    setEngine("pyvista");
    setNodes(300);
    setExaggeration(2);
    setAntiAlias(true);
  }

  function settingsBody() {
    return {
      ...grid,
      nodes,
      exaggeration,
      azimuth: lightAzimuth,
      light_elevation: lightElevation,
      camera_azimuth: cameraAzimuth,
      camera_elevation: cameraElevation,
      zoom,
      colormap,
      resolution: size,
      engine,
      anti_alias: antiAlias,
    };
  }

  async function run(kind: "png" | "gif") {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setBusy(kind);
    setError("");
    const started = performance.now();

    try {
      const path = kind === "png" ? "/geo3d/render" : "/geo3d/turntable";
      const body = kind === "png" ? settingsBody() : { ...settingsBody(), frames, duration_ms: 120 };

      const response = await authFetch(`${API_URL}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(formatApiError(data?.detail, "The terrain image could not be rendered."));
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;

      setOutput({
        url,
        kind,
        engine: response.headers.get("X-Terrain-Engine") ?? engine,
        note: response.headers.get("X-Terrain-Note") ?? "",
        seconds: (performance.now() - started) / 1000,
        size,
      });
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(messageOf(failure, "The terrain image could not be rendered."));
    } finally {
      if (!controller.signal.aborted) setBusy("");
    }
  }

  function download() {
    if (!output) return;

    const link = document.createElement("a");
    link.href = output.url;
    link.download = `terrain_${output.size}_${output.engine}.${output.kind}`;
    link.click();
  }

  const fourK = size === "3840x2160";

  return (
    <div style={{ display: "grid", gap: 10, padding: 12, borderRadius: 10, border: "1px solid var(--border)" }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button
          type="button"
          className="secondary-button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          style={{ fontSize: 12 }}
        >
          {open ? "▾" : "▸"} High-resolution terrain
        </button>
        <small style={muted}>Rendered on the server, downloadable as PNG or animated GIF.</small>
      </div>

      {open && (
        <>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="secondary-button" onClick={apply4kPreset} style={{ fontSize: 12 }}>
              4K preset
            </button>
            {fourK && (
              <small style={muted}>
                4K needs PyVista. Matplotlib at 4K is slow, and a turntable at 4K can take several minutes.
              </small>
            )}
          </div>

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "end" }}>
            <Slider label="Grid nodes per side" value={nodes} min={100} max={400} step={10} onChange={setNodes} />
            <Slider
              label="Vertical exaggeration"
              value={exaggeration}
              min={0.5}
              max={5}
              step={0.1}
              format={(value) => `${value.toFixed(1)}×`}
              onChange={setExaggeration}
            />
            <Slider
              label="Light direction"
              value={lightAzimuth}
              min={0}
              max={360}
              step={5}
              format={(value) => `${value}°`}
              onChange={setLightAzimuth}
            />
            <Slider
              label="Light height"
              value={lightElevation}
              min={10}
              max={80}
              step={5}
              format={(value) => `${value}°`}
              onChange={setLightElevation}
            />
          </div>

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "end" }}>
            <Slider
              label="Rotate model"
              value={cameraAzimuth}
              min={0}
              max={360}
              step={5}
              format={(value) => `${value}°`}
              onChange={setCameraAzimuth}
            />
            <Slider
              label="Camera tilt"
              value={cameraElevation}
              min={5}
              max={85}
              step={1}
              format={(value) => `${value}°`}
              onChange={setCameraElevation}
            />
            <Slider
              label="Zoom"
              value={zoom}
              min={0.5}
              max={3}
              step={0.1}
              format={(value) => `${value.toFixed(1)}×`}
              onChange={setZoom}
            />
            <Slider label="Turntable frames" value={frames} min={4} max={36} step={1} onChange={setFrames} />
          </div>

          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
            <label style={{ display: "grid", gap: 4 }}>
              <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>Engine</span>
              <select value={engine} onChange={(event) => setEngine(event.target.value)} style={inputStyle}>
                {ENGINES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "grid", gap: 4 }}>
              <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>Colour ramp</span>
              <select value={colormap} onChange={(event) => setColormap(event.target.value)} style={inputStyle}>
                {COLOURMAPS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "grid", gap: 4 }}>
              <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>Output size</span>
              <select value={size} onChange={(event) => setSize(event.target.value)} style={inputStyle}>
                {SIZES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              <input type="checkbox" checked={antiAlias} onChange={(event) => setAntiAlias(event.target.checked)} />
              Smooth edges (anti-aliasing)
            </label>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="primary-button"
              onClick={() => run("png")}
              disabled={busy !== ""}
              style={{ fontSize: 12 }}
            >
              {busy === "png" ? "Rendering…" : "Render image"}
            </button>

            <button
              type="button"
              className="primary-button"
              onClick={() => run("gif")}
              disabled={busy !== ""}
              style={{ fontSize: 12 }}
            >
              {busy === "gif" ? "Rendering turntable…" : "Make rotating turntable (GIF)"}
            </button>

            {output && (
              <button type="button" className="secondary-button" onClick={download} style={{ fontSize: 12 }}>
                Download {output.kind.toUpperCase()}
              </button>
            )}
          </div>

          {busy !== "" && <small style={muted}>This can take a while, especially with PyVista at 4K.</small>}

          {error && (
            <small role="alert" style={{ color: "#ff8a8a" }}>
              {error}
            </small>
          )}

          {output && (
            <small role="status" style={muted}>
              {output.kind === "png" ? "Image" : "Turntable"} drawn with {output.engine} in{" "}
              {output.seconds.toFixed(1)} s · {output.size}
              {output.note ? ` · ${output.note}` : ""}
            </small>
          )}

          {output && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={output.url}
              alt={output.kind === "png" ? "High-resolution terrain" : "Rotating terrain"}
              style={{ width: "100%", borderRadius: 10, border: "1px solid var(--border)" }}
            />
          )}
        </>
      )}
    </div>
  );
}