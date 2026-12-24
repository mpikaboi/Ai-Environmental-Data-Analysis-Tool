"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { API_URL } from "../../lib/config";
import { authFetch, formatApiError } from "../../lib/authFetch";
import { inputStyle, messageOf, muted } from "./viewKit";

export type TerrainGrid = { xs: number[]; ys: number[]; z: (number | null)[][] };

// The Plotly engine is loaded only when the viewer opens.
const Plot = dynamic(
  async () => {
    // @ts-ignore - plotly.js-dist-min ships without type declarations
    const Plotly = (await import("plotly.js-dist-min")).default;
    // @ts-ignore - the factory has no type declarations in this setup
    const factory = (await import("react-plotly.js/factory")).default;
    return factory(Plotly);
  },
  { ssr: false, loading: () => <small style={muted}>Loading the 3D viewer…</small> },
) as unknown as ComponentType<Record<string, unknown>>;

/** Terrain colours from low to high, used for the interactive view. */
const RAMP: [number, string][] = [
  [0, "rgb(26,122,74)"],
  [0.3, "rgb(127,191,90)"],
  [0.55, "rgb(230,210,122)"],
  [0.8, "rgb(176,122,60)"],
  [1, "rgb(255,255,255)"],
];

const COLOURMAPS = ["gist_earth", "terrain", "viridis", "magma", "cividis", "turbo"];
const SIZES = ["1280x720", "1920x1080", "3840x2160"];
const ENGINES = [
  { value: "pyvista", label: "PyVista (OpenGL, best quality)" },
  { value: "matplotlib", label: "Matplotlib (works everywhere)" },
];

/** Degrees of image rotation per pixel of drag. Smaller is finer. */
const DRAG_DEGREES_PER_PIXEL = 0.4;

/** Waits this long after the last change before re-rendering, so dragging does not flood the server. */
const RERENDER_DELAY_MS = 500;

type StillOutput = { url: string; engine: string; note: string; seconds: number; size: string; azimuth: number };

function useDarkTheme() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const compute = () => {
      const attribute = document.documentElement.dataset.theme;
      setDark(attribute ? attribute === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
    };

    compute();
    const observer = new MutationObserver(compute);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  return dark;
}

/** Direction towards the light. Azimuth is clockwise from north, elevation is above the ground. */
function lightVector(azimuth: number, elevation: number): [number, number, number] {
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), Math.sin(el)];
}

/** Camera position for a given rotation, tilt and zoom. */
function eyePosition(azimuth: number, elevation: number, zoom: number) {
  const az = (azimuth * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  const radius = 1.9 / zoom;

  return {
    x: radius * Math.cos(el) * Math.sin(az),
    y: radius * Math.cos(el) * Math.cos(az),
    z: radius * Math.sin(el),
  };
}

/**
 * Converts the grid into plot coordinates. X and Y are scaled to 0–1 so the surface fits the view,
 * and heights keep their true proportions to X and Y, multiplied by the vertical exaggeration.
 */
function prepareSurface(grid: TerrainGrid, exaggeration: number) {
  const x0 = Math.min(...grid.xs);
  const x1 = Math.max(...grid.xs);
  const y0 = Math.min(...grid.ys);
  const y1 = Math.max(...grid.ys);
  const span = Math.max(x1 - x0, y1 - y0) || 1;

  const heights = grid.z.flat().filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const low = heights.length ? Math.min(...heights) : 0;
  const high = heights.length ? Math.max(...heights) : 1;

  const scaledHeight = (value: number) => ((value - low) / span) * exaggeration;

  return {
    x: grid.xs.map((value) => (value - x0) / span),
    y: grid.ys.map((value) => (value - y0) / span),
    z: grid.z.map((row) =>
      row.map((value) => (typeof value === "number" && Number.isFinite(value) ? scaledHeight(value) : null)),
    ),
    real: grid.z,
    low,
    high,
    top: scaledHeight(high),
  };
}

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
    <label style={{ display: "grid", gap: 4, minWidth: 170 }}>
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
 * The terrain as an interactive 3D view (drag to rotate, scroll to zoom), plus a high-resolution
 * PyVista image rendered on the server. Dragging the image rotates the model and re-renders it.
 */
export function TerrainRenderPanel({ grid }: { grid: TerrainGrid }) {
  const dark = useDarkTheme();

  const [open, setOpen] = useState(false);

  // Shared appearance (used by the interactive view and the still image)
  const [exaggeration, setExaggeration] = useState(2);
  const [lightAzimuth, setLightAzimuth] = useState(315);
  const [lightElevation, setLightElevation] = useState(40);
  const [colormap, setColormap] = useState("gist_earth");

  // Interactive camera (drag in the viewer; the sliders set the starting angle)
  const [cameraAzimuth, setCameraAzimuth] = useState(0);
  const [cameraElevation, setCameraElevation] = useState(35);
  const [zoom, setZoom] = useState(1);

  const [showContours, setShowContours] = useState(true);

  // High-resolution image: its own rotation and tilt, changed by dragging the image or the sliders
  const [imageAzimuth, setImageAzimuth] = useState(0);
  const [imageTilt, setImageTilt] = useState(35);
  const [engine, setEngine] = useState("pyvista");
  const [nodes, setNodes] = useState(300);
  const [size, setSize] = useState("1920x1080");
  const [antiAlias, setAntiAlias] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [still, setStill] = useState<StillOutput | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const urlRef = useRef<string | null>(null);
  const dragRef = useRef<{ startX: number; startAzimuth: number } | null>(null);
  const timerRef = useRef<number | null>(null);
  const renderedOnceRef = useRef(false);

  // Cancel a running render, the re-render timer, and free the image when the panel closes.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const surface = useMemo(() => prepareSurface(grid, exaggeration), [grid, exaggeration]);

  // The interactive plot. The light and exaggeration update the picture; the camera is kept while
  // you drag, and only changes when the camera sliders change (uirevision).
  const plotData = useMemo(() => {
    const [lx, ly, lz] = lightVector(lightAzimuth, lightElevation);
    const tickValues = [0, 0.25, 0.5, 0.75, 1];

    return [
      {
        type: "surface",
        x: surface.x,
        y: surface.y,
        z: surface.z,
        customdata: surface.real,
        colorscale: RAMP,
        cmin: 0,
        cmax: surface.top || 1,
        showscale: true,
        colorbar: {
          title: { text: "Elevation" },
          tickvals: tickValues.map((t) => t * (surface.top || 1)),
          ticktext: tickValues.map((t) => (surface.low + t * (surface.high - surface.low)).toFixed(1)),
          thickness: 14,
          len: 0.7,
        },
        lighting: { ambient: 0.45, diffuse: 0.85, specular: 0.25, roughness: 0.5, fresnel: 0.2 },
        lightposition: { x: lx * 50000, y: ly * 50000, z: lz * 50000 },
        contours: {
          z: {
            show: showContours,
            usecolormap: false,
            color: dark ? "#ffffff" : "#1f2d35",
            width: 1,
            highlight: false,
            project: { z: false },
          },
        },
        hovertemplate: "Elevation: %{customdata:.2f}<extra></extra>",
      },
    ];
  }, [surface, lightAzimuth, lightElevation, showContours, dark]);

  const axisHidden = { showgrid: false, showticklabels: false, zeroline: false, showbackground: false, title: "" };

  const plotLayout = useMemo(
    () => ({
      height: 560,
      margin: { l: 0, r: 0, t: 0, b: 0 },
      paper_bgcolor: "rgba(0,0,0,0)",
      font: { color: dark ? "#e6eef1" : "#22313a" },
      scene: {
        aspectmode: "data",
        xaxis: axisHidden,
        yaxis: axisHidden,
        zaxis: axisHidden,
        bgcolor: "rgba(0,0,0,0)",
        camera: { eye: eyePosition(cameraAzimuth, cameraElevation, zoom) },
      },
      // Changing the camera sliders resets the view. Everything else keeps the view you dragged to.
      uirevision: `${cameraAzimuth}|${cameraElevation}|${zoom}`,
    }),
    [cameraAzimuth, cameraElevation, zoom, dark],
  );

  function apply4kPreset() {
    setSize("3840x2160");
    setEngine("pyvista");
    setNodes(300);
    setExaggeration(2);
    setAntiAlias(true);
  }

  function resetInteractiveView() {
    setCameraAzimuth(0);
    setCameraElevation(35);
    setZoom(1);
  }

  function resetImageAngle() {
    setImageAzimuth(0);
    setImageTilt(35);
  }

  /** Renders the PyVista image at the current image rotation and tilt. */
  async function renderStill() {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setBusy(true);
    setError("");
    const started = performance.now();
    const azimuthAtStart = imageAzimuth;

    try {
      const response = await authFetch(`${API_URL}/geo3d/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...grid,
          nodes,
          exaggeration,
          azimuth: lightAzimuth,
          light_elevation: lightElevation,
          camera_azimuth: imageAzimuth,
          camera_elevation: imageTilt,
          zoom,
          colormap,
          resolution: size,
          engine,
          anti_alias: antiAlias,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(formatApiError(data?.detail, "The terrain image could not be rendered."));
      }

      const url = URL.createObjectURL(await response.blob());

      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      renderedOnceRef.current = true;

      setStill({
        url,
        engine: response.headers.get("X-Terrain-Engine") ?? engine,
        note: response.headers.get("X-Terrain-Note") ?? "",
        seconds: (performance.now() - started) / 1000,
        size,
        azimuth: azimuthAtStart,
      });
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(messageOf(failure, "The terrain image could not be rendered."));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  // Once an image exists, changing its rotation or tilt re-renders it after a short pause.
  // The first render is always started by the button, so this never runs on open.
  useEffect(() => {
    if (!renderedOnceRef.current) return;

    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      renderStill();
    }, RERENDER_DELAY_MS);

    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageAzimuth, imageTilt]);

  function onImagePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!still) return;
    dragRef.current = { startX: event.clientX, startAzimuth: imageAzimuth };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onImagePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag) return;

    const degrees = drag.startAzimuth + (event.clientX - drag.startX) * DRAG_DEGREES_PER_PIXEL;
    setImageAzimuth(Math.round(((degrees % 360) + 360) % 360));
  }

  function onImagePointerUp() {
    dragRef.current = null;
  }

  function downloadStill() {
    if (!still) return;

    const link = document.createElement("a");
    link.href = still.url;
    link.download = `terrain_${still.size}_${still.engine}_${Math.round(still.azimuth)}deg.png`;
    link.click();
  }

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
          {open ? "▾" : "▸"} 3D terrain viewer
        </button>
        <small style={muted}>Drag to rotate, scroll to zoom. High-resolution image below.</small>
      </div>

      {open && (
        <>
          {/* INTERACTIVE VIEW */}

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "end" }}>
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
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              <input type="checkbox" checked={showContours} onChange={(event) => setShowContours(event.target.checked)} />
              Contour lines
            </label>
          </div>

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "end" }}>
            <Slider
              label="Starting rotation"
              value={cameraAzimuth}
              min={0}
              max={360}
              step={5}
              format={(value) => `${value}°`}
              onChange={setCameraAzimuth}
            />
            <Slider
              label="Starting tilt"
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
            <button type="button" className="secondary-button" onClick={resetInteractiveView} style={{ fontSize: 12 }}>
              Reset view
            </button>
          </div>

          <Plot
            data={plotData}
            layout={plotLayout}
            config={{ responsive: true, displaylogo: false, scrollZoom: true }}
            useResizeHandler
            style={{ width: "100%" }}
          />

          {/* HIGH-RESOLUTION IMAGE (server render, rotatable) */}

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 10 }}>
            <strong style={{ fontSize: 13 }}>High-resolution image (PyVista)</strong>
            <small style={muted}>
              Render the image, then drag it left or right to rotate the model. It re-renders when you let go.
            </small>

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "end" }}>
              <button type="button" className="secondary-button" onClick={apply4kPreset} style={{ fontSize: 12 }}>
                4K preset
              </button>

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
                <span style={{ fontSize: 11, color: "var(--muted)", textTransform: "uppercase" }}>Output size</span>
                <select value={size} onChange={(event) => setSize(event.target.value)} style={inputStyle}>
                  {SIZES.map((item) => (
                    <option key={item} value={item}>
                      {item}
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

              <Slider label="Grid nodes per side" value={nodes} min={100} max={400} step={10} onChange={setNodes} />

              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
                <input type="checkbox" checked={antiAlias} onChange={(event) => setAntiAlias(event.target.checked)} />
                Smooth edges
              </label>

              <button type="button" className="primary-button" onClick={renderStill} disabled={busy} style={{ fontSize: 12 }}>
                {busy && !still ? "Rendering…" : still ? "Render again" : "Render image"}
              </button>

              {still && (
                <button type="button" className="secondary-button" onClick={downloadStill} style={{ fontSize: 12 }}>
                  Download PNG
                </button>
              )}
            </div>

            {still && (
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "end" }}>
                <Slider
                  label="Rotate model"
                  value={imageAzimuth}
                  min={0}
                  max={360}
                  step={1}
                  format={(value) => `${value}°`}
                  onChange={setImageAzimuth}
                />
                <Slider
                  label="Image tilt"
                  value={imageTilt}
                  min={5}
                  max={85}
                  step={1}
                  format={(value) => `${value}°`}
                  onChange={setImageTilt}
                />
                <button type="button" className="secondary-button" onClick={resetImageAngle} style={{ fontSize: 12 }}>
                  Reset angle
                </button>
              </div>
            )}

            {busy && <small style={muted}>Rendering at {imageAzimuth}°. PyVista at 4K can take several seconds.</small>}

            {error && (
              <small role="alert" style={{ color: "#ff8a8a" }}>
                {error}
              </small>
            )}

            {still && (
              <small role="status" style={muted}>
                Drawn with {still.engine} in {still.seconds.toFixed(1)} s · {still.size} · {still.azimuth}°
                {still.note ? ` · ${still.note}` : ""}
              </small>
            )}

            {still && (
              <div
                onPointerDown={onImagePointerDown}
                onPointerMove={onImagePointerMove}
                onPointerUp={onImagePointerUp}
                onPointerCancel={onImagePointerUp}
                style={{
                  position: "relative",
                  borderRadius: 10,
                  border: "1px solid var(--border)",
                  overflow: "hidden",
                  cursor: dragRef.current ? "grabbing" : "grab",
                  touchAction: "none",
                  userSelect: "none",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={still.url}
                  alt="High-resolution terrain"
                  draggable={false}
                  style={{
                    display: "block",
                    width: "100%",
                    opacity: busy ? 0.55 : 1,
                    transition: "opacity 0.2s ease",
                    pointerEvents: "none",
                  }}
                />

                {busy && (
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "grid",
                      placeItems: "center",
                      fontSize: 13,
                      color: "#fff",
                      textShadow: "0 1px 6px rgba(0,0,0,0.8)",
                    }}
                  >
                    Rendering at {imageAzimuth}°…
                  </div>
                )}

                <div
                  style={{
                    position: "absolute",
                    left: 10,
                    bottom: 10,
                    padding: "4px 10px",
                    borderRadius: 999,
                    background: "rgba(0,0,0,0.55)",
                    color: "#fff",
                    fontSize: 11,
                    pointerEvents: "none",
                  }}
                >
                  ⟷ Drag to rotate
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}