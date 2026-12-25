"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { API_URL } from "../../lib/config";
import { SectionProfile, type SectionResult } from "./SectionProfile";
import { authFetch, formatApiError } from "../../lib/authFetch";
import { exportLayer } from "../../lib/chartStore";
import { messageOf, muted } from "./viewKit";
import { TerrainRenderPanel } from "./TerrainRenderPanel";

export type SurfaceGrid = { xs: number[]; ys: number[]; z: (number | null)[][] };

type SurfaceResult = {
  crs: string;
  interval: number;
  levels: number;
  grid: { lon: (number | null)[][]; lat: (number | null)[][]; height: (number | null)[][] };
  contours: { level: number; points: number[][] }[];
};

type Rgb = [number, number, number];

/** Terrain colours from low to high: green lowlands, brown uplands, white peaks. */
const RAMP: { at: number; colour: Rgb }[] = [
  { at: 0, colour: [26, 122, 74] },
  { at: 0.3, colour: [127, 191, 90] },
  { at: 0.55, colour: [230, 210, 122] },
  { at: 0.8, colour: [176, 122, 60] },
  { at: 1, colour: [255, 255, 255] },
];

const CSS_ID = "cesium-widgets-css";

/** The colour for a position along the elevation range (0 = lowest, 1 = highest). */
function rampColour(fraction: number): Rgb {
  const t = Math.min(1, Math.max(0, fraction));

  for (let i = 1; i < RAMP.length; i++) {
    const upper = RAMP[i];
    const lower = RAMP[i - 1];

    if (t <= upper.at) {
      const f = (t - lower.at) / (upper.at - lower.at);
      return [0, 1, 2].map((k) => lower.colour[k] + (upper.colour[k] - lower.colour[k]) * f) as Rgb;
    }
  }

  return RAMP[RAMP.length - 1].colour;
}

function rampCss(): string {
  return `linear-gradient(to right, ${RAMP.map((stop) => `rgb(${stop.colour.join(",")}) ${stop.at * 100}%`).join(", ")})`;
}

/** Where a height sits in the range. A flat surface gets the middle colour. */
function fractionOf(value: number, low: number, high: number) {
  return high > low ? (value - low) / (high - low) : 0.5;
}

function ensureCesiumStyles() {
  if (document.getElementById(CSS_ID)) return;

  const link = document.createElement("link");
  link.id = CSS_ID;
  link.rel = "stylesheet";
  link.href = "/cesium/Widgets/widgets.css";
  document.head.appendChild(link);
}

/** Flies the camera to frame a bounding sphere from an angle. */
function flyToView(Cesium: any, viewer: any, sphere: any, duration: number) {
  viewer.camera.flyToBoundingSphere(sphere, {
    duration,
    offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-45), sphere.radius * 2.6),
  });
}

/**
 * The elevation model as a triangle mesh. Each vertex is coloured by its height,
 * so the relief reads at a glance. Cells with a missing value are left out.
 */
function buildDem(Cesium: any, result: SurfaceResult, low: number, high: number) {
  const rows = result.grid.height.length;
  const cols = result.grid.height[0]?.length ?? 0;
  const count = rows * cols;

  const degrees: number[] = [];
  const colours = new Uint8Array(count * 4);
  const hasValue = new Array<boolean>(count).fill(false);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const index = r * cols + c;
      const lon = result.grid.lon[r][c];
      const lat = result.grid.lat[r][c];
      const height = result.grid.height[r][c];
      const usable = lon !== null && lat !== null && height !== null;

      degrees.push(lon ?? 0, lat ?? 0, height ?? 0);
      hasValue[index] = usable;

      if (usable) {
        const [red, green, blue] = rampColour(fractionOf(height as number, low, high));
        colours.set([red, green, blue, 255], index * 4);
      }
    }
  }

  const cartesians = Cesium.Cartesian3.fromDegreesArrayHeights(degrees);
  const values = new Float64Array(count * 3);
  const usablePoints: any[] = [];

  cartesians.forEach((point: any, index: number) => {
    values[index * 3] = point.x;
    values[index * 3 + 1] = point.y;
    values[index * 3 + 2] = point.z;
    if (hasValue[index]) usablePoints.push(point);
  });

  const triangles: number[] = [];

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;

      if (hasValue[a] && hasValue[b] && hasValue[d] && hasValue[e]) {
        triangles.push(a, d, b, b, d, e);
      }
    }
  }

  if (triangles.length === 0) {
    throw new Error("The grid has no complete cells to draw. Check the X, Y and Z values.");
  }

  const geometry = new Cesium.Geometry({
    attributes: {
      position: new Cesium.GeometryAttribute({
        componentDatatype: Cesium.ComponentDatatype.DOUBLE,
        componentsPerAttribute: 3,
        values,
      }),
      color: new Cesium.GeometryAttribute({
        componentDatatype: Cesium.ComponentDatatype.UNSIGNED_BYTE,
        componentsPerAttribute: 4,
        normalize: true,
        values: colours,
      }),
    },
    indices: new Uint32Array(triangles),
    primitiveType: Cesium.PrimitiveType.TRIANGLES,
    boundingSphere: Cesium.BoundingSphere.fromPoints(usablePoints),
  });

  const primitive = new Cesium.Primitive({
    geometryInstances: new Cesium.GeometryInstance({ geometry }),
    appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: false }),
    asynchronous: false,
  });

  return { primitive, boundingSphere: geometry.boundingSphere };
}

/**
 * A 3D view of the contours and the elevation model over a satellite basemap.
 * The modal scrolls, so the high-resolution terrain panel below the viewer is always reachable.
 */
export function Cesium3DModal({
  grid,
  epsg,
  interval,
  onClose,
}: {
  grid: SurfaceGrid;
  epsg: number;
  interval?: number;
  onClose: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handles = useRef<{ viewer?: any; dem?: any; contours?: any; view?: any; Cesium?: any }>({});
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const [result, setResult] = useState<SurfaceResult | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState("Calculating the contours and elevation model…");
  const [showDem, setShowDem] = useState(true);
  const [showContours, setShowContours] = useState(true);
  const [terrainOn, setTerrainOn] = useState(false);
  const [terrainNote, setTerrainNote] = useState("");
  const [exportFormat, setExportFormat] = useState<"asc" | "grd">("asc");
  const [exportMessage, setExportMessage] = useState("");

  // Cross-section (slice): right-click the model to set the start and end of a line.
  type Pin = { lon: number; lat: number; height: number };
  const [menu, setMenu] = useState<{ x: number; y: number; pin: Pin | null } | null>(null);
  const [sectionStart, setSectionStart] = useState<Pin | null>(null);
  const [sectionEnd, setSectionEnd] = useState<Pin | null>(null);
  const [section, setSection] = useState<SectionResult | null>(null);
  const [sectionBusy, setSectionBusy] = useState(false);
  const [sectionError, setSectionError] = useState("");

  // Close with Escape, and stop the page behind from scrolling while the view is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // 1. Ask the backend for the contours and the grid heights (once, when the view opens).
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const response = await authFetch(`${API_URL}/geo3d/surface`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...grid, epsg, interval }),
        });

        const body = await response.json().catch(() => null);

        if (!response.ok) throw new Error(formatApiError(body?.detail, "The 3D surface could not be calculated."));

        if (!cancelled) setResult(body as SurfaceResult);
      } catch (failure) {
        if (!cancelled) {
          setStatus("error");
          setMessage(messageOf(failure, "The 3D surface could not be calculated."));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Build the Cesium scene once the results arrive.
  useEffect(() => {
    if (!result || !hostRef.current) return;

    let cancelled = false;
    ensureCesiumStyles();

    const heights = result.grid.height.flat().filter((value): value is number => typeof value === "number");
    const low = heights.length ? Math.min(...heights) : 0;
    const high = heights.length ? Math.max(...heights) : 1;

    (async () => {
      (window as any).CESIUM_BASE_URL = "/cesium";
      const Cesium: any = await import("cesium");

      if (cancelled || !hostRef.current) return;

      Cesium.Ion.defaultAccessToken = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN ?? "";

      // Ellipsoid terrain keeps the elevation model as the only surface until topography is switched on.
      const viewer = new Cesium.Viewer(hostRef.current, {
        terrainProvider: new Cesium.EllipsoidTerrainProvider(),
        timeline: false,
        animation: false,
        geocoder: false,
        infoBox: false,
        selectionIndicator: false,
        navigationHelpButton: false,
        sceneModePicker: true,
        baseLayerPicker: true,
        homeButton: true,
      });

      const dem = buildDem(Cesium, result, low, high);
      viewer.scene.primitives.add(dem.primitive);
      dem.primitive.show = showDem;

      const contours = new Cesium.CustomDataSource("Contours");

      // Lift the contour lines a little above the surface so they never sit inside the mesh.
      // Without this, the lines and the DEM fight for the same pixels and flicker while rotating.
      const lift = Math.max((high - low) * 0.002, 0.5);

      for (const line of result.contours) {
        const [red, green, blue] = rampColour(fractionOf(line.level, low, high));
        const colour = Cesium.Color.fromBytes(red, green, blue, 255);
        const lifted = line.points.flatMap(([lon, lat, height]) => [lon, lat, height + lift]);

        contours.entities.add({
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArrayHeights(lifted),
            width: 1.6,
            arcType: Cesium.ArcType.NONE,
            material: colour,
            // Keep the lines visible when they are behind the surface from the current angle.
            depthFailMaterial: colour,
          },
        });
      }

      await viewer.dataSources.add(contours);
      contours.show = showContours;

      // The Cesium module is kept so the other controls can use it without importing it again.
      handles.current = { viewer, dem: dem.primitive, contours, view: dem.boundingSphere, Cesium };
      flyToView(Cesium, viewer, dem.boundingSphere, 1.5);

      setStatus("ready");
      setMessage("");
    })().catch((failure) => {
      if (!cancelled) {
        setStatus("error");
        setMessage(messageOf(failure, "The 3D viewer could not start. Check the Cesium token in .env.local."));
      }
    });

    return () => {
      cancelled = true;
      handles.current.viewer?.destroy();
      handles.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  // 3. Layer switches apply straight away once the scene exists.
  useEffect(() => {
    if (handles.current.dem) handles.current.dem.show = showDem;
  }, [showDem]);

  useEffect(() => {
    if (handles.current.contours) handles.current.contours.show = showContours;
  }, [showContours]);

  // 4. Switch the ground between the plain ellipsoid and Cesium's world topography.
  useEffect(() => {
    const { viewer, Cesium } = handles.current;
    if (!viewer || !Cesium) return;

    let cancelled = false;
    setTerrainNote("");

    (async () => {
      const provider = terrainOn
        ? await Cesium.createWorldTerrainAsync({ requestVertexNormals: true })
        : new Cesium.EllipsoidTerrainProvider();

      if (!cancelled) viewer.terrainProvider = provider;
    })().catch((failure) => {
      if (cancelled) return;

      setTerrainOn(false);
      setTerrainNote(
        messageOf(
          failure,
          "World topography could not be loaded. Check your Cesium ion token and its access to World Terrain.",
        ),
      );
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrainOn, status]);

  /** Where on the model the user right-clicked, as longitude, latitude and height. */
  function pickAt(clientX: number, clientY: number): Pin | null {
    const { viewer, Cesium } = handles.current;
    const host = hostRef.current;
    if (!viewer || !Cesium || !host) return null;

    const rect = host.getBoundingClientRect();
    const screenPoint = new Cesium.Cartesian2(clientX - rect.left, clientY - rect.top);
    const cartesian = viewer.scene.pickPosition(screenPoint);
    if (!cartesian) return null;

    const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
    return {
      lon: Cesium.Math.toDegrees(cartographic.longitude),
      lat: Cesium.Math.toDegrees(cartographic.latitude),
      height: cartographic.height,
    };
  }

  function drawSectionLine(start: Pin | null, end: Pin | null) {
    const { viewer, Cesium } = handles.current;
    if (!viewer || !Cesium) return;

    viewer.entities.removeAll();
    if (start) {
      viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(start.lon, start.lat, start.height),
        point: { pixelSize: 10, color: Cesium.Color.fromCssColorString("#39b9b2"), disableDepthTestDistance: Infinity },
        label: { text: "A", font: "14px sans-serif", pixelOffset: new Cesium.Cartesian2(0, -18), disableDepthTestDistance: Infinity },
      });
    }
    if (end) {
      viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(end.lon, end.lat, end.height),
        point: { pixelSize: 10, color: Cesium.Color.fromCssColorString("#ff8a8a"), disableDepthTestDistance: Infinity },
        label: { text: "B", font: "14px sans-serif", pixelOffset: new Cesium.Cartesian2(0, -18), disableDepthTestDistance: Infinity },
      });
    }
    if (start && end) {
      viewer.entities.add({
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArrayHeights([start.lon, start.lat, start.height, end.lon, end.lat, end.height]),
          width: 3,
          material: Cesium.Color.fromCssColorString("#ffd166"),
          depthFailMaterial: Cesium.Color.fromCssColorString("#ffd166"),
        },
      });
    }
  }

  async function computeSection(start: Pin, end: Pin) {
    setSectionBusy(true);
    setSectionError("");
    try {
      const response = await authFetch(`${API_URL}/geo3d/section`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...grid,
          epsg,
          start: [start.lon, start.lat],
          end: [end.lon, end.lat],
          samples: 200,
        }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(formatApiError(body?.detail, "The section could not be calculated."));
      setSection(body as SectionResult);
    } catch (failure) {
      setSection(null);
      setSectionError(messageOf(failure, "The section could not be calculated."));
    } finally {
      setSectionBusy(false);
    }
  }

  function handleContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    event.preventDefault();
    const host = hostRef.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    setMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top, pin: pickAt(event.clientX, event.clientY) });
  }

  function startSectionHere(pin: Pin) {
    setMenu(null);
    setSectionStart(pin);
    setSectionEnd(null);
    setSection(null);
    setSectionError("");
    drawSectionLine(pin, null);
  }

  function endSectionHere(pin: Pin) {
    if (!sectionStart) return;
    setMenu(null);
    setSectionEnd(pin);
    drawSectionLine(sectionStart, pin);
    computeSection(sectionStart, pin);
  }

  function clearSection() {
    setMenu(null);
    setSectionStart(null);
    setSectionEnd(null);
    setSection(null);
    setSectionError("");
    drawSectionLine(null, null);
  }

  function resetView() {
    const { viewer, view, Cesium } = handles.current;
    if (!viewer || !view || !Cesium) return;

    flyToView(Cesium, viewer, view, 1);
  }

  async function exportDem() {
    setExportMessage("");

    try {
      await exportLayer({ title: "DEM", format: exportFormat, grid }, `dem.${exportFormat}`);
      setExportMessage(`Saved dem.${exportFormat}.`);
    } catch (failure) {
      setExportMessage(messageOf(failure, "The DEM could not be exported."));
    }
  }

  const heights = result ? result.grid.height.flat().filter((value): value is number => typeof value === "number") : [];
  const low = heights.length ? Math.min(...heights) : null;
  const high = heights.length ? Math.max(...heights) : null;

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeRef.current();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        background: "rgba(4, 12, 18, 0.6)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="3D contours and elevation model"
        style={{
          width: "min(1200px, 100%)",
          maxHeight: "92vh",
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: 16,
          borderRadius: 16,
          border: "1px solid var(--border)",
          background: "var(--surface)",
          boxShadow: "var(--modal-shadow)",
        }}
      >
        {/* HEADER: layers, topography, export, reset, close */}

        <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
          <strong style={{ fontSize: 15 }}>3D contours and elevation model</strong>

          {result && (
            <small style={muted}>
              {result.levels} levels · {result.interval} per line · {result.crs}
            </small>
          )}

          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
            <input type="checkbox" checked={showDem} onChange={(event) => setShowDem(event.target.checked)} />
            Elevation model
          </label>

          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
            <input type="checkbox" checked={showContours} onChange={(event) => setShowContours(event.target.checked)} />
            Contours
          </label>

          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
            <input
              type="checkbox"
              checked={terrainOn}
              disabled={status !== "ready"}
              onChange={(event) => setTerrainOn(event.target.checked)}
            />
            Ion topography
          </label>

          <button
            type="button"
            className="secondary-button"
            onClick={resetView}
            disabled={status !== "ready"}
            style={{ fontSize: 12 }}
          >
            Reset view
          </button>

          <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
            <select
              value={exportFormat}
              onChange={(event) => setExportFormat(event.target.value as "asc" | "grd")}
              style={{
                fontSize: 12,
                padding: "5px 8px",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--field-bg)",
                color: "inherit",
              }}
            >
              <option value="asc">ESRI grid (.asc)</option>
              <option value="grd">Surfer grid (.grd)</option>
            </select>

            <button
              type="button"
              className="primary-button"
              onClick={exportDem}
              disabled={!result}
              style={{ fontSize: 12 }}
            >
              Export DEM
            </button>

            <button
              type="button"
              aria-label="Close 3D view"
              onClick={onClose}
              style={{
                width: 34,
                height: 34,
                display: "grid",
                placeItems: "center",
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "transparent",
                color: "inherit",
                fontSize: 20,
                lineHeight: 1,
                cursor: "pointer",
              }}
            >
              ×
            </button>
          </div>
        </div>

        {/* LEGEND */}

        {low !== null && high !== null && (
          <div style={{ display: "grid", gap: 4 }}>
            <div style={{ height: 10, borderRadius: 5, background: rampCss(), border: "1px solid var(--border)" }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--muted)" }}>
              <span>{low.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
              <span>Elevation (Z units)</span>
              <span>{high.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
            </div>
          </div>
        )}

        {/* NOTES */}

        {terrainNote && (
          <small role="alert" style={{ color: "#ff8a8a" }}>
            {terrainNote}
          </small>
        )}

        {exportMessage && (
          <small role="status" style={{ color: exportMessage.startsWith("Saved") ? "#39b9b2" : "#ff8a8a" }}>
            {exportMessage}
          </small>
        )}

        {/* THE 3D VIEW: fixed height, so the panel below stays reachable by scrolling */}

        <div style={{ position: "relative", flex: "0 0 auto" }}>
          <div
            ref={hostRef}
            onContextMenu={handleContextMenu}
            onClick={() => setMenu(null)}
            style={{ height: "min(60vh, 540px)", borderRadius: 10, overflow: "hidden" }}
          />

          {menu && (
            <div
              role="menu"
              aria-label="Section options"
              onClick={(event) => event.stopPropagation()}
              style={{
                position: "absolute",
                left: menu.x,
                top: menu.y,
                zIndex: 5,
                minWidth: 220,
                padding: 6,
                borderRadius: 8,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                boxShadow: "var(--modal-shadow)",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              {!menu.pin && <small style={muted}>No model surface under the cursor.</small>}

              {menu.pin && !sectionStart && (
                <button type="button" className="secondary-button" onClick={() => startSectionHere(menu.pin!)}>
                  Slice: start section here
                </button>
              )}

              {menu.pin && sectionStart && !sectionEnd && (
                <>
                  <button type="button" className="secondary-button" onClick={() => endSectionHere(menu.pin!)}>
                    Slice: end section here
                  </button>
                  <button type="button" className="secondary-button" onClick={() => startSectionHere(menu.pin!)}>
                    Restart section here
                  </button>
                </>
              )}

              {menu.pin && sectionEnd && (
                <button type="button" className="secondary-button" onClick={() => startSectionHere(menu.pin!)}>
                  New section from here
                </button>
              )}

              {sectionStart && (
                <button type="button" className="secondary-button" onClick={clearSection}>
                  Clear section
                </button>
              )}
            </div>
          )}
        </div>

        {(sectionStart && !sectionEnd) && (
          <small style={muted}>Section started at A. Right-click another point on the model to finish the line.</small>
        )}
        {sectionBusy && <small style={muted}>Calculating the section…</small>}
        {sectionError && <small role="alert" style={{ color: "#ff8a8a" }}>{sectionError}</small>}
        {section && <SectionProfile result={section} onClose={clearSection} />}

        {status !== "ready" && (
          <small role={status === "error" ? "alert" : "status"} style={status === "error" ? { color: "#ff8a8a" } : muted}>
            {message}
          </small>
        )}

        {/* HIGH-RESOLUTION TERRAIN PANEL (server render) */}

        <TerrainRenderPanel grid={grid} />
      </section>
    </div>,
    document.body,
  );
}