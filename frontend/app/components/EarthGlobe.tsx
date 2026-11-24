"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { geoFetch, type EvalResult, type Formula } from "../../lib/geoApi";

// CesiumJS is loaded from a pinned CDN version, so no npm build setup or
// asset copying is needed. Change the version here if you upgrade.
const CESIUM_VERSION = "1.124.0";
const CESIUM_BASE = `https://cdn.jsdelivr.net/npm/cesium@${CESIUM_VERSION}/Build/Cesium/`;

type Datum = "wgs84" | "arc1950";
type Bbox = [number, number, number, number];

type UtmCoords = {
  zone: number;
  hemisphere: string;
  easting: number;
  northing: number;
  epsg: string;
};

type ConvertResult = {
  wgs84: { lat: number; lon: number; dms: { lat: string; lon: string } };
  arc1950: { lat: number; lon: number; dms: { lat: string; lon: string } };
  utm: { wgs84: UtmCoords; arc1950: UtmCoords | null };
  notes: string[];
};

type PlaceResult = {
  name: string;
  type: string;
  lat: number;
  lon: number;
  bbox: Bbox;
};

type PlottedPoint = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  label: string;
  details: string[];
};

type Selected = { lat: number; lon: number; label: string };

let cesiumPromise: Promise<any> | null = null;

function loadCesium(): Promise<any> {
  const w = window as any;
  if (w.Cesium) return Promise.resolve(w.Cesium);
  if (cesiumPromise) return cesiumPromise;

  cesiumPromise = new Promise((resolve, reject) => {
    w.CESIUM_BASE_URL = CESIUM_BASE;

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `${CESIUM_BASE}Widgets/widgets.css`;
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src = `${CESIUM_BASE}Cesium.js`;
    script.async = true;
    script.onload = () => resolve(w.Cesium);
    script.onerror = () => {
      cesiumPromise = null;
      reject(new Error("Could not load the 3D globe library. Check your internet connection."));
    };
    document.head.appendChild(script);
  });

  return cesiumPromise;
}

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

function coordinateLines(c: ConvertResult): string[] {
  const lines = [
    `WGS 84: ${c.wgs84.lat.toFixed(6)}, ${c.wgs84.lon.toFixed(6)}`,
    `WGS 84 (DMS): ${c.wgs84.dms.lat}, ${c.wgs84.dms.lon}`,
    `Arc 1950: ${c.arc1950.lat.toFixed(6)}, ${c.arc1950.lon.toFixed(6)}`,
    `Arc 1950 (DMS): ${c.arc1950.dms.lat}, ${c.arc1950.dms.lon}`,
    `UTM WGS 84 zone ${c.utm.wgs84.zone}${c.utm.wgs84.hemisphere}: E ${c.utm.wgs84.easting}, N ${c.utm.wgs84.northing}`,
  ];
  if (c.utm.arc1950) {
    lines.push(
      `UTM Arc 1950 zone ${c.utm.arc1950.zone}${c.utm.arc1950.hemisphere}: E ${c.utm.arc1950.easting}, N ${c.utm.arc1950.northing}`,
    );
  }
  return lines;
}

const field = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--surface-raised)",
  color: "inherit",
  fontSize: 13,
} as const;

const card = {
  border: "1px solid var(--border)",
  borderRadius: 12,
  background: "var(--surface)",
  padding: 16,
} as const;

const button = {
  padding: "9px 14px",
  borderRadius: 9,
  border: "1px solid var(--border)",
  cursor: "pointer",
  background: "transparent",
  color: "inherit",
  fontSize: 13,
} as const;

const primaryButton = {
  ...button,
  border: "none",
  background: "var(--accent-text)",
  color: "#0a1822",
  fontWeight: 700,
} as const;

export function EarthGlobe() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);
  const cesiumRef = useRef<any>(null);

  const [ready, setReady] = useState(false);
  const [viewError, setViewError] = useState("");
  const [points, setPoints] = useState<PlottedPoint[]>([]);

  // Place search
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<PlaceResult[]>([]);
  const [placeMessage, setPlaceMessage] = useState("");
  const [searching, setSearching] = useState(false);

  // Manual or clicked coordinates
  const [name, setName] = useState("");
  const [inputLat, setInputLat] = useState("");
  const [inputLon, setInputLon] = useState("");
  const [datum, setDatum] = useState<Datum>("wgs84");

  const [selected, setSelected] = useState<Selected | null>(null);
  const [coords, setCoords] = useState<ConvertResult | null>(null);

  // Calculator
  const [formulas, setFormulas] = useState<Formula[]>([]);
  const [formulaId, setFormulaId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  // Create the globe once.
  useEffect(() => {
    let cancelled = false;
    let handler: any = null;

    loadCesium()
      .then((Cesium) => {
        if (cancelled || !containerRef.current) return;

        cesiumRef.current = Cesium;

        const viewer = new Cesium.Viewer(containerRef.current, {
          baseLayer: false,
          terrainProvider: new Cesium.EllipsoidTerrainProvider(),
          animation: false,
          timeline: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: true,
          sceneModePicker: false,
          navigationHelpButton: false,
          fullscreenButton: true,
          selectionIndicator: false,
          infoBox: true,
        });

        // Esri World Imagery: free satellite imagery, no API key needed.
        viewer.imageryLayers.addImageryProvider(
          new Cesium.UrlTemplateImageryProvider({
            url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
            maximumLevel: 19,
            credit: "Tiles © Esri",
          }),
        );

        viewer.scene.globe.enableLighting = false;
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(20, 10, 22000000),
        });

        // Click the globe to locate a point.
        handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        handler.setInputAction((click: any) => {
          const cartesian = viewer.camera.pickEllipsoid(
            click.position,
            viewer.scene.globe.ellipsoid,
          );
          if (!cartesian) return;

          const carto = Cesium.Cartographic.fromCartesian(cartesian);
          const lat = Cesium.Math.toDegrees(carto.latitude);
          const lon = Cesium.Math.toDegrees(carto.longitude);

          setInputLat(lat.toFixed(6));
          setInputLon(lon.toFixed(6));
          setDatum("wgs84");
          void locate(lat, lon, "wgs84", "Clicked location");
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

        viewerRef.current = viewer;
        setReady(true);
      })
      .catch((e) => {
        if (!cancelled) setViewError(e instanceof Error ? e.message : "Could not start the globe.");
      });

    return () => {
      cancelled = true;
      handler?.destroy();
      viewerRef.current?.destroy();
      viewerRef.current = null;
    };
  }, []);

  // Load the calculator formulas for the "calculate and plot" option.
  useEffect(() => {
    geoFetch<{ formulas: Formula[] }>("/calc/formulas")
      .then(({ formulas }) => {
        setFormulas(formulas);
        if (formulas[0]) selectFormula(formulas[0]);
      })
      .catch(() => {
        /* the calculator option stays empty; plotting still works */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw the selected location and every plotted point.
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium) return;

    viewer.entities.removeAll();

    if (selected) {
      viewer.entities.add({
        id: "selected-location",
        name: selected.label,
        position: Cesium.Cartesian3.fromDegrees(selected.lon, selected.lat, 0),
        point: {
          pixelSize: 14,
          color: Cesium.Color.fromCssColorString("#ffb84d"),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: selected.label,
          font: "13px sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -22),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }

    for (const p of points) {
      viewer.entities.add({
        id: p.id,
        name: p.name,
        position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 0),
        point: {
          pixelSize: 11,
          color: Cesium.Color.fromCssColorString("#65d6c3"),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: p.label,
          font: "13px sans-serif",
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(0, -22),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        description: `<ul>${p.details.map((d) => `<li>${escapeHtml(d)}</li>`).join("")}</ul>`,
      });
    }
  }, [points, selected, ready]);

  function flyTo(lon: number, lat: number, bbox?: Bbox) {
    const Cesium = cesiumRef.current;
    const viewer = viewerRef.current;
    if (!Cesium || !viewer) return;

    const isArea = bbox && bbox[0] !== bbox[2] && bbox[1] !== bbox[3];

    if (isArea) {
      const [west, south, east, north] = bbox;
      viewer.camera.flyTo({
        destination: Cesium.Rectangle.fromDegrees(west, south, east, north),
        duration: 1.8,
      });
    } else {
      viewer.camera.flyTo({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, 250000),
        duration: 1.8,
      });
    }
  }

  /**
   * Convert a location to both datums through the backend, mark it on the
   * globe, and fly to it. Returns null if the conversion failed.
   */
  async function locate(
    lat: number,
    lon: number,
    source: Datum,
    label?: string,
    bbox?: Bbox,
  ): Promise<ConvertResult | null> {
    setMessage("");

    try {
      const result = await geoFetch<ConvertResult>("/geo/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat, lon, datum: source }),
      });

      setCoords(result);
      setSelected({
        lat: result.wgs84.lat,
        lon: result.wgs84.lon,
        label: label || `${result.wgs84.lat.toFixed(4)}, ${result.wgs84.lon.toFixed(4)}`,
      });
      flyTo(result.wgs84.lon, result.wgs84.lat, bbox);

      return result;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not convert the coordinates.");
      return null;
    }
  }

  async function handleSearch(event: FormEvent) {
    event.preventDefault();

    const query = placeQuery.trim();
    if (query.length < 2) {
      setPlaceMessage("Type at least two letters.");
      return;
    }

    setSearching(true);
    setPlaceMessage("");
    setPlaceResults([]);

    try {
      const { results } = await geoFetch<{ results: PlaceResult[] }>(
        `/geo/geocode?q=${encodeURIComponent(query)}`,
      );

      if (results.length === 0) {
        setPlaceMessage("No place found with that name. Try adding a country, for example Lusaka, Zambia.");
      } else {
        setPlaceResults(results);
        await choosePlace(results[0]);
      }
    } catch (e) {
      setPlaceMessage(e instanceof Error ? e.message : "Place search failed.");
    } finally {
      setSearching(false);
    }
  }

  async function choosePlace(place: PlaceResult) {
    const shortName = place.name.split(",")[0].trim();

    setName(shortName);
    setInputLat(place.lat.toFixed(6));
    setInputLon(place.lon.toFixed(6));
    setDatum("wgs84");

    await locate(place.lat, place.lon, "wgs84", shortName, place.bbox);
  }

  function selectFormula(formula: Formula) {
    setFormulaId(formula.id);
    setValues(
      Object.fromEntries(
        formula.inputs.map((i) => [i.name, i.default === null ? "" : String(i.default)]),
      ),
    );
  }

  /** Converts the coordinates typed into the form (in the chosen datum). */
  async function resolveInput(): Promise<ConvertResult | null> {
    if (inputLat.trim() === "" || inputLon.trim() === "") {
      setMessage("Search a place, type coordinates, or click the globe.");
      return null;
    }

    const lat = Number(inputLat);
    const lon = Number(inputLon);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setMessage("Coordinates must be numbers.");
      return null;
    }

    return locate(lat, lon, datum, name.trim() || undefined);
  }

  function addPoint(point: Omit<PlottedPoint, "id">) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setPoints((previous) => [...previous, { ...point, id }]);
  }

  async function plotPoint() {
    const result = await resolveInput();
    if (!result) return;

    addPoint({
      name: name.trim() || "Point",
      lat: result.wgs84.lat,
      lon: result.wgs84.lon,
      label: name.trim() || `${result.wgs84.lat.toFixed(3)}, ${result.wgs84.lon.toFixed(3)}`,
      details: coordinateLines(result),
    });
  }

  async function calculateAndPlot() {
    const formula = formulas.find((f) => f.id === formulaId);
    if (!formula) {
      setMessage("Choose a formula first.");
      return;
    }

    const location = await resolveInput();
    if (!location) return;

    setBusy(true);
    setMessage("");

    try {
      const numeric: Record<string, number> = {};
      for (const [key, raw] of Object.entries(values)) {
        if (raw.trim() !== "") numeric[key] = Number(raw);
      }

      const res = await geoFetch<EvalResult>("/calc/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formula_id: formula.id, values: numeric }),
      });

      addPoint({
        name: name.trim() || formula.name,
        lat: location.wgs84.lat,
        lon: location.wgs84.lon,
        label: `${res.result.toPrecision(4)} ${res.output_unit}`.trim(),
        details: [
          formula.name,
          `${res.output_name}: ${res.result.toPrecision(6)} ${res.output_unit}`,
          ...Object.entries(res.inputs).map(([k, v]) => `${k} = ${v}`),
          ...coordinateLines(location),
        ],
      });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Calculation failed.");
    } finally {
      setBusy(false);
    }
  }

  function removePoint(id: string) {
    setPoints((previous) => previous.filter((p) => p.id !== id));
  }

  const currentFormula = formulas.find((f) => f.id === formulaId);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div
        style={{
          position: "relative",
          height: 520,
          borderRadius: 12,
          overflow: "hidden",
          border: "1px solid var(--border)",
          background: "#05111a",
        }}
      >
        <div ref={containerRef} style={{ position: "absolute", inset: 0 }} />

        {!ready && !viewError && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              color: "var(--muted)",
              fontSize: 13,
            }}
          >
            Loading globe…
          </div>
        )}

        {viewError && (
          <div
            role="alert"
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              color: "#ff8a8a",
              fontSize: 13,
              padding: 20,
              textAlign: "center",
            }}
          >
            {viewError}
          </div>
        )}
      </div>

      {/* PLACE SEARCH */}
      <div style={{ ...card, display: "grid", gap: 10 }}>
        <form onSubmit={handleSearch} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            value={placeQuery}
            onChange={(e) => setPlaceQuery(e.target.value)}
            placeholder="Search a place, for example Lusaka, Zambia"
            aria-label="Search a place"
            style={{ ...field, flex: "1 1 320px", width: "auto" }}
          />
          <button type="submit" disabled={searching} style={primaryButton}>
            {searching ? "Searching…" : "Go to place"}
          </button>
        </form>

        {placeMessage && (
          <p role="alert" style={{ margin: 0, fontSize: 13, color: "#ff8a8a" }}>
            {placeMessage}
          </p>
        )}

        {placeResults.length > 1 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {placeResults.map((place) => (
              <button
                key={`${place.lat}-${place.lon}-${place.name}`}
                type="button"
                onClick={() => choosePlace(place)}
                style={{ ...button, fontSize: 12, padding: "6px 10px" }}
              >
                {place.name.length > 60 ? `${place.name.slice(0, 60)}…` : place.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 14 }}>
        {/* COORDINATES AND CALCULATIONS */}
        <div style={{ ...card, display: "grid", gap: 12 }}>
          <p style={{ margin: 0, fontSize: 12, opacity: 0.7 }}>
            Click the globe, search a place, or type coordinates. Choose the datum your coordinates use.
          </p>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} style={field} />
            </label>
            <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
              Datum
              <select value={datum} onChange={(e) => setDatum(e.target.value as Datum)} style={field}>
                <option value="wgs84">WGS 84 (GPS)</option>
                <option value="arc1950">Arc 1950 (Zambia survey)</option>
              </select>
            </label>
            <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
              {datum === "wgs84" ? "Latitude" : "Arc 1950 latitude"}
              <input value={inputLat} onChange={(e) => setInputLat(e.target.value)} style={field} />
            </label>
            <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
              {datum === "wgs84" ? "Longitude" : "Arc 1950 longitude"}
              <input value={inputLon} onChange={(e) => setInputLon(e.target.value)} style={field} />
            </label>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" onClick={() => void resolveInput()} style={button}>
              Locate
            </button>
            <button type="button" onClick={plotPoint} style={button}>
              Plot point
            </button>
          </div>

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12, display: "grid", gap: 10 }}>
            <label style={{ fontSize: 12, display: "grid", gap: 4 }}>
              Calculate and plot with a formula
              <select
                value={formulaId}
                onChange={(e) => {
                  const f = formulas.find((item) => item.id === e.target.value);
                  if (f) selectFormula(f);
                }}
                style={field}
              >
                {formulas.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.category}: {f.name}
                  </option>
                ))}
              </select>
            </label>

            {currentFormula && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {currentFormula.inputs.map((input) => (
                  <label key={input.name} style={{ fontSize: 12, display: "grid", gap: 4 }}>
                    {input.label} ({input.unit})
                    <input
                      type="number"
                      step="any"
                      value={values[input.name] ?? ""}
                      onChange={(e) => setValues({ ...values, [input.name]: e.target.value })}
                      style={field}
                    />
                  </label>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={calculateAndPlot}
              disabled={busy || !currentFormula}
              style={{ ...primaryButton, cursor: busy ? "wait" : "pointer", justifySelf: "start" }}
            >
              {busy ? "Calculating…" : "Calculate and plot"}
            </button>
          </div>

          {message && (
            <p role="alert" style={{ margin: 0, fontSize: 13, color: "#ff8a8a" }}>
              {message}
            </p>
          )}
        </div>

        <div style={{ display: "grid", gap: 14, alignContent: "start" }}>
          {/* LOCATION DETAILS */}
          <div style={{ ...card, display: "grid", gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Location</strong>

            {!coords ? (
              <p style={{ margin: 0, fontSize: 13, opacity: 0.6 }}>
                Search a place or pick a point to see its coordinates in WGS 84 and Arc 1950.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 8, fontSize: 13 }}>
                {selected && <div style={{ fontWeight: 600 }}>{selected.label}</div>}

                <div>
                  <div style={{ opacity: 0.6, fontSize: 11, letterSpacing: 1 }}>WGS 84</div>
                  <div>
                    {coords.wgs84.lat.toFixed(6)}, {coords.wgs84.lon.toFixed(6)}
                  </div>
                  <div style={{ opacity: 0.8 }}>
                    {coords.wgs84.dms.lat}, {coords.wgs84.dms.lon}
                  </div>
                </div>

                <div>
                  <div style={{ opacity: 0.6, fontSize: 11, letterSpacing: 1 }}>ARC 1950</div>
                  <div>
                    {coords.arc1950.lat.toFixed(6)}, {coords.arc1950.lon.toFixed(6)}
                  </div>
                  <div style={{ opacity: 0.8 }}>
                    {coords.arc1950.dms.lat}, {coords.arc1950.dms.lon}
                  </div>
                </div>

                <div>
                  <div style={{ opacity: 0.6, fontSize: 11, letterSpacing: 1 }}>UTM</div>
                  <div>
                    WGS 84 zone {coords.utm.wgs84.zone}
                    {coords.utm.wgs84.hemisphere}: E {coords.utm.wgs84.easting}, N {coords.utm.wgs84.northing}
                  </div>
                  <div>
                    {coords.utm.arc1950
                      ? `Arc 1950 zone ${coords.utm.arc1950.zone}${coords.utm.arc1950.hemisphere}: E ${coords.utm.arc1950.easting}, N ${coords.utm.arc1950.northing}`
                      : "Arc 1950 UTM is shown for southern-hemisphere locations only."}
                  </div>
                </div>

                {coords.notes.map((note) => (
                  <p key={note} style={{ margin: 0, fontSize: 11, opacity: 0.6 }}>
                    {note}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* PLOTTED POINTS */}
          <div style={{ ...card, display: "grid", gap: 10, alignContent: "start" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 14 }}>Plotted points ({points.length})</strong>
              {points.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPoints([])}
                  style={{ ...button, fontSize: 12, padding: "5px 10px" }}
                >
                  Clear all
                </button>
              )}
            </div>

            {points.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, opacity: 0.6 }}>
                Points you plot appear on the globe and in this list.
              </p>
            ) : (
              <div style={{ display: "grid", gap: 8, maxHeight: 300, overflowY: "auto" }}>
                {points.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "1px solid var(--border)",
                      fontSize: 13,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>
                        {p.name}
                      </div>
                      <div style={{ opacity: 0.7, fontSize: 12 }}>
                        {p.label} · {p.lat.toFixed(4)}, {p.lon.toFixed(4)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePoint(p.id)}
                      aria-label={`Remove ${p.name}`}
                      style={{ background: "none", border: 0, cursor: "pointer", color: "inherit", fontSize: 16 }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
