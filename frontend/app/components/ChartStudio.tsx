"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { listFiles, type StoredFile } from "../../lib/db";
import { isTableFile } from "../../lib/dataExplorer";
import { setActiveDataset, useActiveDataset } from "../../lib/datasetStore";
import { tidyLayout } from "../../lib/chartLayout";
import { figureExtent, payloadFromFigure, type LoadedLayer } from "../../lib/chartStore";
import { useLayerTraces } from "../../lib/useLayerTraces";
import { SavedLayers } from "./SavedLayers";
import { OpenedChartModal } from "./OpenedChartModal";
import { ExportChartBar } from "./ExportChartBar";
import { Cesium3DModal, type SurfaceGrid } from "./Cesium3DModal";
import { SavedModelModal } from "./SavedModelModal";

import {
  buildChart,
  fetchSchema,
  renderScientific,
  type Aggregate,
  type Camera,
  type ChartResult,
  type ChartSpec,
  type ChartType,
  type FilterSpec,
  type ScientificRender,
  type SchemaField,
} from "../../lib/charts";
import { inputStyle, messageOf, muted, useLoad } from "./viewKit";
import { ColumnChecklist } from "./ColumnChecklist";
import { VizAssistant } from "./VizAssistant";
import { DatasetDrawer } from "./DatasetDrawer";
import { ChartActions } from "./ChartActions";

// The Plotly engine is loaded only when a chart is shown.
const Plot = dynamic(
  async () => {
    // @ts-ignore - plotly.js-dist-min ships without type declarations
    const Plotly = (await import("plotly.js-dist-min")).default;
    // @ts-ignore - the factory has no type declarations in this setup
    const factory = (await import("react-plotly.js/factory")).default;
    return factory(Plotly);
  },
  { ssr: false, loading: () => <small style={muted}>Loading the chart engine…</small> },
) as unknown as ComponentType<Record<string, unknown>>;

const ALL_2D: ChartType[] = ["histogram", "box", "scatter", "line", "bar", "heatmap", "contour"];
const ALL_3D: ChartType[] = ["scatter3d", "surface", "mesh"];
const ALL_4D: ChartType[] = ["animated_scatter", "animated_3d", "animated_surface"];
const NUMERIC_X: ChartType[] = [
  "histogram",
  "scatter",
  "scatter3d",
  "surface",
  "mesh",
  "contour",
  "animated_scatter",
  "animated_3d",
  "animated_surface",
];

const COLOUR_SCALES = [
  "Viridis",
  "Plasma",
  "Cividis",
  "Inferno",
  "Magma",
  "Turbo",
  "RdBu",
  "Earth",
  "Blues",
  "Greens",
  "Jet",
  "Hot",
  "Grayscale",
];

const CAMERAS: { value: Camera; label: string }[] = [
  { value: "isometric", label: "Isometric" },
  { value: "top", label: "Top" },
  { value: "front", label: "Front" },
  { value: "side", label: "Side" },
];

type Category = { id: string; label: string; icon: string; charts: ChartType[] };

const CATEGORIES: Category[] = [
  { id: "2d", label: "2D Charts", icon: "▦", charts: ALL_2D },
  { id: "3d", label: "3D Charts", icon: "◈", charts: ALL_3D },
  { id: "4d", label: "4D Models", icon: "◷", charts: ALL_4D },
  { id: "stats", label: "Statistics", icon: "∑", charts: ["histogram", "box"] },
  { id: "custom", label: "Custom", icon: "⚙", charts: [...ALL_2D, ...ALL_3D, ...ALL_4D] },
];

type Needs = {
  x?: string;
  y?: string;
  z?: string;
  time?: string;
  colour?: string;
  size?: boolean;
  aggregate?: boolean;
  bins?: boolean;
  trendline?: boolean;
  colourscale?: boolean;
  camera?: boolean;
  frames?: boolean;
};

const CHART_INFO: Record<ChartType, { label: string; help: string; needs: Needs }> = {
  histogram: {
    label: "Histogram",
    help: "How values are spread. The X axis is a number. Colour splits the values into groups.",
    needs: { x: "X axis · number", colour: "Colour · group", bins: true },
  },
  box: {
    label: "Box plot",
    help: "Median, spread and outliers. The Y axis is a number. The X axis splits it into groups.",
    needs: { y: "Y axis · number", x: "X axis · group" },
  },
  scatter: {
    label: "Scatter",
    help: "The relationship between two numbers. Colour and Size are optional.",
    needs: { x: "X axis · number", y: "Y axis · number", colour: "Colour", size: true, trendline: true },
  },
  line: {
    label: "Line",
    help: "A trend along the X axis. Each Colour value is drawn as its own line.",
    needs: { x: "X axis · number, date or category", y: "Y axis · number", colour: "Colour · series", aggregate: true },
  },
  bar: {
    label: "Bar",
    help: "Compare categories. The Y axis is summarised for each category.",
    needs: { x: "X axis · category", y: "Y axis · number", colour: "Colour · series", aggregate: true },
  },
  heatmap: {
    label: "Heatmap",
    help: "A value across two categories. Colour is the number to summarise.",
    needs: { x: "X axis · category", y: "Y axis · category", colour: "Colour · number", aggregate: true },
  },
  contour: {
    label: "Contour",
    help: "Lines of equal Z value across X and Y, interpolated from your points.",
    needs: { x: "X axis · number", y: "Y axis · number", z: "Z value · number", colourscale: true },
  },
  scatter3d: {
    label: "3D scatter",
    help: "Points in three dimensions. Drag to rotate and scroll to zoom.",
    needs: {
      x: "X axis · number",
      y: "Y axis · number",
      z: "Z axis · number",
      colour: "Colour · number",
      colourscale: true,
      camera: true,
    },
  },
  surface: {
    label: "3D surface",
    help: "A smooth surface through your points, interpolated onto a grid.",
    needs: { x: "X axis · number", y: "Y axis · number", z: "Z axis · number", colourscale: true, camera: true },
  },
  mesh: {
    label: "3D mesh",
    help: "A triangulated surface that connects your points.",
    needs: { x: "X axis · number", y: "Y axis · number", z: "Z axis · number", colourscale: true, camera: true },
  },
  animated_scatter: {
    label: "Animated scatter",
    help: "Points that move over time. Press Play, or drag the timeline slider.",
    needs: {
      x: "X axis · number",
      y: "Y axis · number",
      colour: "Colour · number",
      time: "Time · date or number",
      frames: true,
    },
  },
  animated_3d: {
    label: "Animated 3D",
    help: "3D points that change over time. Drag to rotate, and use Play or the slider.",
    needs: {
      x: "X axis · number",
      y: "Y axis · number",
      z: "Z axis · number",
      colour: "Colour · number",
      time: "Time · date or number",
      colourscale: true,
      camera: true,
      frames: true,
    },
  },
  animated_surface: {
    label: "Animated surface",
    help: "A 3D surface that reshapes over time, interpolated at each time step.",
    needs: {
      x: "X axis · number",
      y: "Y axis · number",
      z: "Z axis · number",
      time: "Time · date or number",
      colourscale: true,
      camera: true,
      frames: true,
    },
  },
};

/** Charts that plot individual points, so their points can be named (for example by borehole ID). */
const POINT_CHARTS = new Set<ChartType>([
  "scatter",
  "scatter3d",
  "contour",
  "surface",
  "animated_scatter",
  "animated_3d",
  "animated_surface",
]);

const AGGREGATES: Aggregate[] = ["mean", "median", "sum", "count", "min", "max"];

const FILTER_OPERATORS = [
  { value: "=", label: "equals" },
  { value: "!=", label: "does not equal" },
  { value: ">", label: "is greater than" },
  { value: "<", label: "is less than" },
  { value: ">=", label: "is at least" },
  { value: "<=", label: "is at most" },
  { value: "contains", label: "contains" },
];

const sectionLabel = {
  fontSize: 11,
  color: "var(--muted)",
  letterSpacing: "0.06em",
  textTransform: "uppercase" as const,
};

/** Point markers: the samples, and any points from a layer. The eye button shows or hides these. */
function isSampleTrace(trace: unknown): boolean {
  const item = trace as { type?: string; mode?: string; name?: string };

  return (
    item.type === "scatter" &&
    typeof item.mode === "string" &&
    item.mode.includes("markers") &&
    !item.mode.includes("lines") &&
    !(item.name ?? "").toLowerCase().includes("major")
  );
}

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <div style={{ display: "grid", gap: 12, paddingTop: 16, borderTop: "1px solid var(--border)" }}>
      <strong style={{ fontSize: 13 }}>
        {number}. {title}
      </strong>
      {children}
    </div>
  );
}

function tileStyle(active: boolean) {
  return {
    display: "grid",
    justifyItems: "center",
    gap: 6,
    padding: "12px 10px",
    minWidth: 120,
    borderRadius: 10,
    border: `1px solid ${active ? "#39b9b2" : "var(--border)"}`,
    background: active ? "rgba(57, 185, 178, 0.12)" : "transparent",
    color: "inherit",
    font: "inherit",
    fontSize: 12,
    cursor: "pointer",
  };
}

function FieldSelect({
  label,
  value,
  onChange,
  options,
  disabledNote,
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  options: SchemaField[];
  disabledNote?: string;
}) {
  return (
    <label style={{ display: "grid", gap: 6, minWidth: 0 }}>
      <span style={sectionLabel}>{label}</span>
      <select
        value={value}
        disabled={!onChange}
        onChange={(event) => onChange?.(event.target.value)}
        style={inputStyle}
      >
        <option value="">{disabledNote ?? "Choose a column…"}</option>
        {options.map((field) => (
          <option key={field.name} value={field.name}>
            {field.name} · {field.kind}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The Analytics Studio. It uses the shared dataset (the same one the Data Explorer works on),
 * and every choice is made explicitly. Nothing is drawn until Build chart is pressed.
 */
export function ChartStudio({
  chatFileIds,
  loadChatFiles,
  onAttachToChat,
  onMaximize,
  onSendToChat,
}: {
  chatFileIds: string[];
  loadChatFiles: () => Promise<string[]>;
  onAttachToChat: (file: StoredFile) => void;
  onMaximize: (fileId: string) => void;
  onSendToChat: () => void;
}) {
  const stored = useLoad(listFiles, true, 0);
  const datasets = (stored.data ?? []).filter((item) => isTableFile(item.name));
  const shared = useActiveDataset();

  const [linkedIds, setLinkedIds] = useState<string[]>(chatFileIds);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [modelLayer, setModelLayer] = useState<LoadedLayer | null>(null);

  const [datasetId, setDatasetId] = useState(shared?.fileId ?? "");
  const [sheet, setSheet] = useState(shared?.sheet ?? "");
  const [fields, setFields] = useState<SchemaField[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [schemaError, setSchemaError] = useState("");

  const [categoryId, setCategoryId] = useState("2d");
  const [chart, setChart] = useState<ChartType>("histogram");
  const [assign, setAssign] = useState({ x: "", y: "", z: "", time: "", colour: "", size: "" });
  const [columns, setColumns] = useState<string[]>([]);
  const [rowStart, setRowStart] = useState("");
  const [rowEnd, setRowEnd] = useState("");
  const [filters, setFilters] = useState<FilterSpec[]>([]);
  const [aggregate, setAggregate] = useState<Aggregate>("mean");
  const [bins, setBins] = useState("");
  const [framesCount, setFramesCount] = useState("60");
  const [trendline, setTrendline] = useState(false);
  const [legend, setLegend] = useState(true);
  const [colourscale, setColourscale] = useState("Viridis");
  const [contourInterval, setContourInterval] = useState("");
  const [contourMin, setContourMin] = useState("");
  const [contourMax, setContourMax] = useState("");
  const [majorEvery, setMajorEvery] = useState("5");
  const [contourFill, setContourFill] = useState(false);
  const [contourLabels, setContourLabels] = useState(true);
  const [camera, setCamera] = useState<Camera>("isometric");
  const [pointLabel, setPointLabel] = useState("");
  const [showSamples, setShowSamples] = useState(true);
  const [dark, setDark] = useState(false);

  // Saved charts: the chart opened in the modal, the layers added to the chart, and a counter
  // that tells the saved list to reload after a save.
  const [openedChart, setOpenedChart] = useState<LoadedLayer | null>(null);
  const [activeLayerIds, setActiveLayerIds] = useState<string[]>([]);
  const [savedVersion, setSavedVersion] = useState(0);
  const layers = useLayerTraces(activeLayerIds, dark);
  const layerTraces = layers.traces;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ChartResult | null>(null);

  const [renderMode, setRenderMode] = useState<"points" | "surface">("points");
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState("");
  const [rendered, setRendered] = useState<ScientificRender | null>(null);

  // The side panel opened from "Load chat files": it opens on hover, and stays open when pinned.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pinnedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const category = CATEGORIES.find((item) => item.id === categoryId) ?? CATEGORIES[0];
  const needs = CHART_INFO[chart].needs;
  const usable = fields.filter((field) => field.kind !== "empty");
  const numeric = fields.filter((field) => field.kind === "numeric");
  const selectedFile = datasets.find((item) => item.id === datasetId);
  const inChat = linkedIds.includes(datasetId);
  const [threeD, setThreeD] = useState(false);

  function refreshLinks() {
    setLinking(true);
    setLinkError("");

    loadChatFiles()
      .then(setLinkedIds)
      .catch((failure) => setLinkError(messageOf(failure, "Could not load the files attached to this chat.")))
      .finally(() => setLinking(false));
  }

  function clearTimer() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  /** Opens the panel after a short pause, so passing over the button does not flash it open. */
  function hoverOpen() {
    clearTimer();
    timerRef.current = window.setTimeout(() => setDrawerOpen(true), 250);
  }

  /** Closes the panel shortly after the pointer leaves, unless it is pinned or the pointer is back in it. */
  function hoverClose() {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      if (!pinnedRef.current) setDrawerOpen(false);
    }, 200);
  }

  /** A click pins the panel open and refreshes the files attached to this chat. */
  function pinDrawer() {
    clearTimer();
    pinnedRef.current = true;
    setDrawerOpen(true);
    refreshLinks();
  }

  function closeDrawer() {
    clearTimer();
    pinnedRef.current = false;
    setDrawerOpen(false);
  }

  useEffect(() => () => clearTimer(), []);

  // On opening: load the files attached to the chat (saving any that are not yet stored).
  useEffect(() => {
    refreshLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Choose a dataset: the shared one first, otherwise a file attached to the chat, otherwise the first table file.
  useEffect(() => {
    if (datasetId || datasets.length === 0) return;

    const fromChat = datasets.find((item) => linkedIds.includes(item.id));
    setDatasetId((fromChat ?? datasets[0]).id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasets.length, linkedIds.join("|")]);

  // The shared memory is the source of truth: a dataset or sheet loaded elsewhere is picked up here.
  useEffect(() => {
    if (!shared) return;
    if (shared.fileId !== datasetId) setDatasetId(shared.fileId);
    if (shared.sheet !== sheet) setSheet(shared.sheet);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared?.fileId, shared?.sheet]);

  // Changes made here are shared back, so the Data Explorer opens the same dataset.
  useEffect(() => {
    if (datasetId && selectedFile) setActiveDataset({ fileId: datasetId, fileName: selectedFile.name, sheet });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId, sheet, selectedFile?.name]);

  // Read the columns and rows of the chosen dataset and sheet, and reset the choices made for the last one.
  useEffect(() => {
    if (!datasetId) return;

    let current = true;
    setSchemaError("");
    setResult(null);

    fetchSchema(datasetId, sheet)
      .then((info) => {
        if (!current) return;

        setFields(info.fields);
        setTotalRows(info.rows);

        const numbers = info.fields.filter((field) => field.kind === "numeric").map((field) => field.name);
        const all = info.fields.filter((field) => field.kind !== "empty").map((field) => field.name);
        const dates = info.fields.filter((field) => field.kind === "datetime").map((field) => field.name);

        setAssign({
          x: numbers[0] ?? all[0] ?? "",
          y: numbers[1] ?? numbers[0] ?? "",
          z: numbers[2] ?? numbers[0] ?? "",
          time: dates[0] ?? "",
          colour: "",
          size: "",
        });
        setColumns([]);
        setRowStart("");
        setRowEnd("");
        setFilters([]);
        setPointLabel("");
      })
      .catch((failure) => {
        if (current) setSchemaError(messageOf(failure, "Could not read this dataset."));
      });

    return () => {
      current = false;
    };
  }, [datasetId, sheet]);

  // A new dataset, sheet or chart clears the last scientific render.
  useEffect(() => {
    setRendered(null);
    setRenderError("");
  }, [datasetId, sheet, chart]);

  // Follow the app's light or dark theme, including changes made while the page is open.
  useEffect(() => {
    const compute = () => {
      const attribute = document.documentElement.dataset.theme;
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      setDark(attribute ? attribute === "dark" : prefersDark);
    };

    compute();

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const observer = new MutationObserver(compute);

    media.addEventListener("change", compute);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      media.removeEventListener("change", compute);
      observer.disconnect();
    };
  }, []);

  /** Puts a suggested chart into the studio. Nothing is drawn until Build chart is pressed. */
  function applySuggestion(spec: ChartSpec) {
    const owner = CATEGORIES.find((item) => item.charts.includes(spec.chart)) ?? CATEGORIES[0];

    setCategoryId(owner.id);
    setChart(spec.chart);
    setAssign({
      x: spec.x ?? "",
      y: spec.y ?? "",
      z: spec.z ?? "",
      time: spec.time ?? "",
      colour: spec.colour ?? "",
      size: spec.size ?? "",
    });

    if (spec.aggregate) setAggregate(spec.aggregate);
    setTrendline(false);
    setResult(null);
  }

  function chooseCategory(next: Category) {
    setCategoryId(next.id);
    setResult(null);

    if (!next.charts.includes(chart)) setChart(next.charts[0]);
  }

  function addLayer(id: string) {
    setActiveLayerIds((previous) => (previous.includes(id) ? previous : [...previous, id]));
  }

  function toggleLayer(id: string) {
    setActiveLayerIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  }

  /** The columns offered for each role, by what the chart needs. */
  function optionsFor(role: "x" | "y" | "z" | "colour" | "size" | "time"): SchemaField[] {
    if (role === "time") return fields.filter((field) => field.kind === "datetime" || field.kind === "numeric");
    if (role === "size" || role === "z") return numeric;
    if (chart === "heatmap") return role === "colour" ? numeric : usable;
    if (role === "y") return numeric;
    if (role === "x") return NUMERIC_X.includes(chart) ? numeric : usable;
    return usable;
  }

  function addFilter() {
    setFilters((previous) => [...previous, { column: usable[0]?.name ?? "", op: "=", value: "" }]);
  }

  function updateFilter(index: number, next: Partial<FilterSpec>) {
    setFilters((previous) =>
      previous.map((item, position) => (position === index ? { ...item, ...next } : item)),
    );
  }

  /** The settings the user chose, in the form the backend reads. */
  function currentSpec(): ChartSpec {
    return {
      chart,
      theme: dark ? "dark" : "light",
      x: needs.x && assign.x ? assign.x : undefined,
      y: needs.y && assign.y ? assign.y : undefined,
      z: needs.z && assign.z ? assign.z : undefined,
      time: needs.time && assign.time ? assign.time : undefined,
      colour: needs.colour && assign.colour ? assign.colour : undefined,
      size: needs.size && assign.size ? assign.size : undefined,
      aggregate: needs.aggregate ? aggregate : undefined,
      bins: needs.bins && bins ? Number(bins) : undefined,
      frames: needs.frames && framesCount ? Number(framesCount) : undefined,
      trendline: needs.trendline ? trendline : undefined,
      camera: needs.camera ? camera : undefined,
      colourscale: needs.colourscale ? colourscale : undefined,
      contour_interval: chart === "contour" && contourInterval ? Number(contourInterval) : undefined,
      contour_min: chart === "contour" && contourMin ? Number(contourMin) : undefined,
      contour_max: chart === "contour" && contourMax ? Number(contourMax) : undefined,
      contour_fill: chart === "contour" ? contourFill : undefined,
      contour_labels: chart === "contour" ? contourLabels : undefined,
      major_every: chart === "contour" && majorEvery !== "" ? Number(majorEvery) : undefined,
      point_label: POINT_CHARTS.has(chart) && pointLabel ? pointLabel : undefined,
      columns: columns.length
        ? POINT_CHARTS.has(chart) && pointLabel && !columns.includes(pointLabel)
          ? [...columns, pointLabel]
          : columns
        : undefined,
      row_start: rowStart ? Number(rowStart) : undefined,
      row_end: rowEnd ? Number(rowEnd) : undefined,
      filters: filters
        .filter((item) => item.column && (item.op === "contains" || item.value.trim() !== ""))
        .map((item) => ({ column: item.column, op: item.op, value: item.value.trim() })),
    };
  }

  async function build() {
    setOpenedChart(null);
    if (!datasetId) return;

    setBusy(true);
    setError("");

    try {
      setResult(await buildChart(datasetId, sheet, currentSpec()));
    } catch (failure) {
      setResult(null);
      setError(messageOf(failure, "The chart could not be built."));
    } finally {
      setBusy(false);
    }
  }

  async function renderNow() {
    if (!datasetId) return;

    setRendering(true);
    setRenderError("");

    try {
      setRendered(await renderScientific(datasetId, sheet, { ...currentSpec(), render_mode: renderMode }));
    } catch (failure) {
      setRendered(null);
      setRenderError(messageOf(failure, "The scientific render failed."));
    } finally {
      setRendering(false);
    }
  }

    // The contour grid for the 3D view (contour charts only).
  let surfaceGrid: SurfaceGrid | null = null;

  if (result && chart === "contour") {
    try {
      surfaceGrid = payloadFromFigure(result.figure.data, result.figure.layout, "surface", "grd").grid ?? null;
    } catch {
      surfaceGrid = null;
    }
  }

  const statColumns = result ? Array.from(new Set(result.stats.flatMap((row) => Object.keys(row)))) : [];

  return (
    <section className="surface" style={{ padding: 22, display: "grid", gap: 16, minWidth: 0 }}>
      {/* HEADER AND DATASET */}

      <div>
        <strong style={{ fontSize: 15 }}>GeoAnalysis / Analytics Studio</strong>
        <small style={{ ...muted, display: "block", marginTop: 4 }}>
          Choose the data and the chart yourself. Nothing is drawn until you press Build chart.
        </small>
      </div>

      <div style={{ display: "grid", gap: 10, padding: 14, borderRadius: 10, border: "1px solid var(--border)" }}>
        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span style={sectionLabel}>Loaded dataset</span>

          {stored.data && datasets.length === 0 ? (
            <small style={muted}>Upload a CSV or Excel file with + Add dataset first.</small>
          ) : (
            <select
              value={datasetId}
              onChange={(event) => {
                setDatasetId(event.target.value);
                setSheet("");
              }}
              style={{ ...inputStyle, minWidth: 280 }}
            >
              {datasets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                  {linkedIds.includes(item.id) ? " · in this chat" : ""}
                </option>
              ))}
            </select>
          )}

          {selectedFile && (
            <small style={muted}>
              {totalRows.toLocaleString()} rows · {fields.length} columns
              {sheet ? ` · sheet ${sheet}` : ""}
            </small>
          )}

          <button
            type="button"
            className="secondary-button"
            onClick={pinDrawer}
            onMouseEnter={hoverOpen}
            onMouseLeave={hoverClose}
            disabled={linking}
          >
            {linking ? "Loading chat files…" : "Load chat files"}
          </button>

          <button
            type="button"
            className="secondary-button"
            disabled={!selectedFile || inChat}
            onClick={() => selectedFile && onAttachToChat(selectedFile)}
            style={{ marginLeft: "auto" }}
          >
            {inChat ? "In this chat" : "Use this dataset in chat"}
          </button>
        </div>

        {linkError && (
          <small role="alert" style={{ color: "#ff8a8a" }}>
            {linkError}
          </small>
        )}

        {schemaError && (
          <small role="alert" style={{ color: "#ff8a8a" }}>
            {schemaError}
          </small>
        )}
      </div>

      {datasetId && fields.length > 0 && (
        <VizAssistant
          datasetId={datasetId}
          sheet={sheet}
          result={result}
          currentSpec={currentSpec}
          onApply={applySuggestion}
        />
      )}

      {fields.length > 0 && (
        <>
          {/* 1. SELECT VISUALIZATION */}

          <Step number={1} title="Select visualization">
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => chooseCategory(item)}
                  style={tileStyle(item.id === categoryId)}
                >
                  <span style={{ fontSize: 18 }}>{item.icon}</span>
                  {item.label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {category.charts.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setChart(type);
                    setResult(null);
                  }}
                  className={type === chart ? "primary-button" : "secondary-button"}
                  style={{ padding: "6px 12px", fontSize: 12 }}
                >
                  {CHART_INFO[type].label}
                </button>
              ))}
            </div>

            <small style={muted}>{CHART_INFO[chart].help}</small>
          </Step>

          {/* 2. ASSIGN DATASET VARIABLES */}

          <Step number={2} title="Assign dataset variables">
            <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              {needs.x && (
                <FieldSelect
                  label={needs.x}
                  value={assign.x}
                  onChange={(value) => setAssign({ ...assign, x: value })}
                  options={optionsFor("x")}
                />
              )}
              {needs.y && (
                <FieldSelect
                  label={needs.y}
                  value={assign.y}
                  onChange={(value) => setAssign({ ...assign, y: value })}
                  options={optionsFor("y")}
                />
              )}
              {needs.z && (
                <FieldSelect
                  label={needs.z}
                  value={assign.z}
                  onChange={(value) => setAssign({ ...assign, z: value })}
                  options={optionsFor("z")}
                />
              )}
              {needs.time && (
                <FieldSelect
                  label={needs.time}
                  value={assign.time}
                  onChange={(value) => setAssign({ ...assign, time: value })}
                  options={optionsFor("time")}
                />
              )}
              {needs.colour && (
                <FieldSelect
                  label={needs.colour}
                  value={assign.colour}
                  onChange={(value) => setAssign({ ...assign, colour: value })}
                  options={optionsFor("colour")}
                  disabledNote="None"
                />
              )}
              {needs.size && (
                <FieldSelect
                  label="Size · number"
                  value={assign.size}
                  onChange={(value) => setAssign({ ...assign, size: value })}
                  options={optionsFor("size")}
                  disabledNote="None"
                />
              )}
            </div>
          </Step>

          {/* 3. CHOOSE DATA */}

          <Step number={3} title="Choose data">
            <ColumnChecklist
              columns={fields.map((field) => field.name)}
              selected={columns}
              onChange={setColumns}
            />
            <small style={muted}>
              {columns.length
                ? `Using ${columns.length} column(s).`
                : "No columns ticked: every column is available to the chart."}
            </small>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={sectionLabel}>From row</span>
                <input
                  type="number"
                  min={1}
                  max={totalRows}
                  value={rowStart}
                  placeholder="1"
                  onChange={(event) => setRowStart(event.target.value)}
                  style={{ ...inputStyle, width: 120 }}
                />
              </label>
              <label style={{ display: "grid", gap: 6 }}>
                <span style={sectionLabel}>To row</span>
                <input
                  type="number"
                  min={1}
                  max={totalRows}
                  value={rowEnd}
                  placeholder={totalRows ? String(totalRows) : "last"}
                  onChange={(event) => setRowEnd(event.target.value)}
                  style={{ ...inputStyle, width: 120 }}
                />
              </label>
              <small style={muted}>Row numbers follow the sheet order, starting at 1.</small>
            </div>

            <div style={{ display: "grid", gap: 8 }}>
              <span style={sectionLabel}>Only include rows where</span>

              {filters.map((item, index) => (
                <div key={index} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    value={item.column}
                    onChange={(event) => updateFilter(index, { column: event.target.value })}
                    style={{ ...inputStyle, minWidth: 180 }}
                  >
                    {fields.map((field) => (
                      <option key={field.name} value={field.name}>
                        {field.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={item.op}
                    onChange={(event) => updateFilter(index, { op: event.target.value })}
                    style={inputStyle}
                  >
                    {FILTER_OPERATORS.map((operator) => (
                      <option key={operator.value} value={operator.value}>
                        {operator.label}
                      </option>
                    ))}
                  </select>

                  <input
                    value={item.value}
                    placeholder="Value"
                    onChange={(event) => updateFilter(index, { value: event.target.value })}
                    style={{ ...inputStyle, minWidth: 160 }}
                  />

                  <button
                    type="button"
                    aria-label="Remove filter"
                    onClick={() => setFilters((previous) => previous.filter((_, position) => position !== index))}
                    style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 16 }}
                  >
                    ×
                  </button>
                </div>
              ))}

              <div>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={addFilter}
                  style={{ padding: "5px 12px", fontSize: 12 }}
                >
                  + Add filter
                </button>
              </div>
            </div>
          </Step>

          {/* 4. VISUALIZATION SETTINGS */}

          <Step number={4} title="Visualization settings">
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                <input type="checkbox" checked={legend} onChange={(event) => setLegend(event.target.checked)} />
                Show colour legend
              </label>

              {needs.trendline && (
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={trendline}
                    onChange={(event) => setTrendline(event.target.checked)}
                  />
                  Show trendline
                </label>
              )}

              {needs.frames && (
                <label style={{ display: "grid", gap: 6 }}>
                  <span style={sectionLabel}>Time steps (2–120)</span>
                  <input
                    type="number"
                    min={2}
                    max={120}
                    value={framesCount}
                    onChange={(event) => setFramesCount(event.target.value)}
                    style={{ ...inputStyle, width: 140 }}
                  />
                </label>
              )}

              {needs.colourscale && (
                <label style={{ display: "grid", gap: 6 }}>
                  <span style={sectionLabel}>Colour scale</span>
                  <select
                    value={colourscale}
                    onChange={(event) => setColourscale(event.target.value)}
                    style={inputStyle}
                  >
                    {COLOUR_SCALES.map((scale) => (
                      <option key={scale} value={scale}>
                        {scale}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {chart === "contour" && (
                <>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={sectionLabel}>Interval between lines</span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={contourInterval}
                      placeholder="Auto"
                      onChange={(event) => setContourInterval(event.target.value)}
                      style={{ ...inputStyle, width: 120 }}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={sectionLabel}>Minimum</span>
                    <input
                      type="number"
                      step="any"
                      value={contourMin}
                      placeholder="Data minimum"
                      onChange={(event) => setContourMin(event.target.value)}
                      style={{ ...inputStyle, width: 130 }}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={sectionLabel}>Maximum</span>
                    <input
                      type="number"
                      step="any"
                      value={contourMax}
                      placeholder="Data maximum"
                      onChange={(event) => setContourMax(event.target.value)}
                      style={{ ...inputStyle, width: 130 }}
                    />
                  </label>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span style={sectionLabel}>Major line every</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={majorEvery}
                      placeholder="0 = off"
                      onChange={(event) => setMajorEvery(event.target.value)}
                      style={{ ...inputStyle, width: 110 }}
                    />
                  </label>
                  <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={contourFill}
                      onChange={(event) => setContourFill(event.target.checked)}
                    />
                    Fill between contours
                  </label>
                  <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={contourLabels}
                      onChange={(event) => setContourLabels(event.target.checked)}
                    />
                    Label contours
                  </label>
                </>
              )}

              {needs.camera && (
                <label style={{ display: "grid", gap: 6 }}>
                  <span style={sectionLabel}>Camera view</span>
                  <select
                    value={camera}
                    onChange={(event) => setCamera(event.target.value as Camera)}
                    style={inputStyle}
                  >
                    {CAMERAS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {needs.aggregate && (
                <label style={{ display: "grid", gap: 6 }}>
                  <span style={sectionLabel}>Summarise with</span>
                  <select
                    value={aggregate}
                    onChange={(event) => setAggregate(event.target.value as Aggregate)}
                    style={inputStyle}
                  >
                    {AGGREGATES.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {POINT_CHARTS.has(chart) && (
                <label style={{ display: "grid", gap: 6 }}>
                  <span style={sectionLabel}>Label points with</span>
                  <select
                    value={pointLabel}
                    onChange={(event) => setPointLabel(event.target.value)}
                    style={inputStyle}
                  >
                    <option value="">No labels</option>
                    {fields.map((field) => (
                      <option key={field.name} value={field.name}>
                        {field.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {needs.bins && (
                <label style={{ display: "grid", gap: 6 }}>
                  <span style={sectionLabel}>Number of bins</span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={bins}
                    placeholder="Automatic"
                    onChange={(event) => setBins(event.target.value)}
                    style={{ ...inputStyle, width: 140 }}
                  />
                </label>
              )}
            </div>
          </Step>

          {/* BUILD */}

          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", paddingTop: 4 }}>
            <button
              className="primary-button"
              type="button"
              onClick={build}
              disabled={busy || !datasetId}
            >
              {busy ? "Building…" : "Build chart"}
            </button>

            {result && (() => {
              const shownFigure = result.figure;
              const allTraces = [...shownFigure.data, ...layerTraces];
              const baseLayout = tidyLayout(shownFigure.layout, legend, dark);

              // With layers on the chart, both axes stay at the base chart's range, so nothing shrinks.
              const extent =
                layerTraces.length > 0 && !("scene" in shownFigure.layout)
                  ? figureExtent(shownFigure.data)
                  : null;

              const layout = extent
                ? {
                    ...baseLayout,
                    xaxis: { ...(baseLayout.xaxis as object), range: extent.x, autorange: false },
                    yaxis: { ...(baseLayout.yaxis as object), range: extent.y, autorange: false },
                  }
                : baseLayout;

              // The points that are drawn: the samples follow the eye button, and layers follow it too.
              const drawn = allTraces.map((trace) =>
                isSampleTrace(trace) ? { ...(trace as object), visible: showSamples } : trace,
              );

              return (
                <div style={{ display: "grid", gap: 12, minWidth: 0, width: "100%", flexBasis: "100%" }}>
                  <ChartActions
                    result={result}
                    label={CHART_INFO[chart].label}
                    fileName={selectedFile?.name ?? ""}
                    sheet={sheet}
                    spec={currentSpec()}
                    onSendToChat={onSendToChat}
                  />

                  {result.warnings.map((note, index) => (
                    <small key={index} style={{ color: "#d6a536" }}>
                      {note}
                    </small>
                  ))}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <small style={muted}>{showSamples ? "Samples shown" : "Samples hidden"}</small>
                    <button
                      type="button"
                      onClick={() => setShowSamples((previous) => !previous)}
                      aria-pressed={showSamples}
                      title={showSamples ? "Hide sample points" : "Show sample points"}
                      aria-label={showSamples ? "Hide sample points" : "Show sample points"}
                      className="secondary-button"
                      style={{
                        width: 34,
                        height: 30,
                        display: "grid",
                        placeItems: "center",
                        padding: 0,
                        fontSize: 16,
                      }}
                    >
                      {showSamples ? "👁" : "🚫"}
                    </button>
                  </div>

                  <div style={{ width: "100%", minWidth: 0 }}>
                    <Plot
                      key="built"
                      data={drawn}
                      frames={shownFigure.frames ?? []}
                      layout={layout}
                      config={{
                        responsive: true,
                        displaylogo: false,
                        displayModeBar: true,
                        modeBarButtonsToRemove: ["lasso2d", "select2d"],
                      }}
                      useResizeHandler
                      style={{ width: "100%" }}
                    />
                  </div>

                  <ExportChartBar
                    data={drawn}
                    layout={layout}
                    frames={shownFigure.frames ?? []}
                    defaultName={`${CHART_INFO[chart].label} chart`}
                    layerTitles={layers.loaded.map((item) => item.title)}
                    onSaved={() => setSavedVersion((value) => value + 1)}
                    onSendToChat={onSendToChat}
                  />
                                    {surfaceGrid && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setThreeD(true)}
                      style={{ padding: "6px 10px", fontSize: 12, justifySelf: "start" }}
                    >
                      3D view (Cesium)
                    </button>
                  )}

                  {result.stats.length > 0 && (
                    <div
                      style={{
                        overflow: "auto",
                        maxHeight: 320,
                        border: "1px solid var(--border)",
                        borderRadius: 10,
                      }}
                    >
                      <table style={{ borderCollapse: "collapse", fontSize: 12, minWidth: "100%" }}>
                        <thead>
                          <tr>
                            {statColumns.map((column) => (
                              <th
                                key={column}
                                style={{
                                  padding: "6px 10px",
                                  textAlign: "left",
                                  borderBottom: "1px solid var(--border)",
                                  whiteSpace: "nowrap",
                                  position: "sticky",
                                  top: 0,
                                  background: "var(--surface)",
                                }}
                              >
                                {column}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {result.stats.map((row, index) => (
                            <tr key={index}>
                              {statColumns.map((column) => (
                                <td
                                  key={column}
                                  style={{
                                    padding: "6px 10px",
                                    borderBottom: "1px solid var(--border)",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  {row[column] ?? ""}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </>
      )}

      {/* SCIENTIFIC RENDER (3D) */}

      {category.id === "3d" && fields.length > 0 && (
        <div style={{ display: "grid", gap: 10, padding: 14, borderRadius: 10, border: "1px solid var(--border)" }}>
          <strong style={{ fontSize: 13 }}>Scientific render (PyVista)</strong>
          <small style={muted}>
            A high-quality off-screen render of the same X, Y and Z choices, colour scale and camera. Needs PyVista on
            the backend.
          </small>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <select
              value={renderMode}
              onChange={(event) => setRenderMode(event.target.value as "points" | "surface")}
              style={inputStyle}
            >
              <option value="points">Points</option>
              <option value="surface">Surface</option>
            </select>

            <button
              type="button"
              className="secondary-button"
              onClick={renderNow}
              disabled={rendering || !assign.x || !assign.y || !assign.z}
            >
              {rendering ? "Rendering…" : "Render scientific view"}
            </button>
          </div>

          {renderError && (
            <div className="inline-error" role="alert">
              {renderError}
            </div>
          )}

          {rendered && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`data:image/png;base64,${rendered.png}`}
                alt="Scientific render"
                style={{ maxWidth: "100%", borderRadius: 10, border: "1px solid var(--border)" }}
              />
              <small style={muted}>
                {rendered.points.toLocaleString()} points · {rendered.mode} · drawn with{" "}
                {rendered.renderer ?? "pyvista"}
              </small>
              {rendered.note && <small style={{ color: "#d6a536" }}>{rendered.note}</small>}
            </>
          )}
        </div>
      )}

      {/* OPENED SAVED CHART (modal, whatever chart is on screen) */}

     
      {openedChart?.kind === "figure" && (
              <SavedLayers
        figureData={result?.figure.data ?? []}
        figureLayout={result?.figure.layout ?? {}}
        figureFrames={result?.figure.frames}
        chartType={chart}
        savedVersion={savedVersion}
        onOpen={(layer) => {
          if (layer.kind === "figure") setOpenedChart(layer);
        }}
        onModel={(layer) => setModelLayer(layer)}
        onDeleted={(id) => setActiveLayerIds((previous) => previous.filter((item) => item !== id))}
      />
      )}
      {threeD && surfaceGrid && (
        <Cesium3DModal
          grid={surfaceGrid}
          epsg={32735}
          interval={contourInterval ? Number(contourInterval) : undefined}
          onClose={() => setThreeD(false)}
        />
      )}
      {/* SAVED CHARTS (always visible, whatever chart is on screen) */}

            <SavedLayers
        figureData={result?.figure.data ?? []}
        figureLayout={result?.figure.layout ?? {}}
        figureFrames={result?.figure.frames}
        chartType={chart}
        savedVersion={savedVersion}
        onOpen={(layer) => {
          if (layer.kind === "figure") setOpenedChart(layer);
        }}
        onModel={(layer) => setModelLayer(layer)}
        onDeleted={(id) => setActiveLayerIds((previous) => previous.filter((item) => item !== id))}
      />

      {/* DATA EXPLORER SIDE PANEL (hover over Load chat files, or click to pin) */}

      {drawerOpen && datasetId && (
        <DatasetDrawer
          fileId={datasetId}
          onClose={closeDrawer}
          onHoverChange={(inside) => (inside ? clearTimer() : hoverClose())}
          onMaximize={onMaximize}
        />
      )}
    </section>
  );
}