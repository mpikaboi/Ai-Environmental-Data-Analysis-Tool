/**
 * Sends a chart from Analytics to the AI chat: a PNG image plus a summary in the question box.
 * Listeners receive the chart straight away, so it is never missed because of page timing.
 */

export type ChatHandoff = { file: File; prompt: string };

type PlotlyLike = {
  toImage: (
    figure: { data: unknown[]; layout: Record<string, unknown>; frames?: unknown[] },
    options: { format: string; width: number; height: number },
  ) => Promise<string>;
};

type Listener = (handoff: ChatHandoff) => void;

const listeners = new Set<Listener>();
let waiting: ChatHandoff | null = null;

/** Renders the chart on screen as a PNG file. */
export async function chartToPngFile(
  data: unknown[],
  layout: Record<string, unknown>,
  frames: unknown[],
  name: string,
): Promise<File> {
  const { default: Plotly } = (await import("plotly.js-dist-min")) as unknown as { default: PlotlyLike };

  const dataUrl = await Plotly.toImage(
    { data, layout: { ...layout, width: 1200, height: 800 }, frames },
    { format: "png", width: 1200, height: 800 },
  );

  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], `${name}.png`, { type: "image/png" });
}

/** A short text description of the chart, so the AI knows what it is looking at. */
export function chartSummary(title: string, data: unknown[], layerTitles: string[]): string {
  const traces = data as Array<{ type?: string; x?: unknown }>;
  const types = Array.from(new Set(traces.map((trace) => trace.type ?? "unknown")));

  const points = traces
    .filter((trace) => (trace.type === "scatter" || trace.type === "scatter3d") && Array.isArray(trace.x))
    .reduce((sum, trace) => sum + (trace.x as unknown[]).length, 0);

  return [
    `Chart: ${title}`,
    `Chart types: ${types.join(", ") || "none"}`,
    `Points shown: ${points.toLocaleString()}`,
    layerTitles.length ? `Layers added: ${layerTitles.join(", ")}` : "No layers added.",
  ].join("\n");
}

/**
 * Sends a chart to the chat. If the chat is not listening yet, the chart waits
 * and is delivered as soon as a listener subscribes.
 */
export function sendChartToChat(handoff: ChatHandoff) {
  if (listeners.size === 0) {
    waiting = handoff;
    return;
  }

  listeners.forEach((listener) => listener(handoff));
}

/** The chat subscribes once. Any chart that was waiting is delivered immediately. */
export function listenForChartsForChat(listener: Listener): () => void {
  listeners.add(listener);

  if (waiting) {
    const pending = waiting;
    waiting = null;
    listener(pending);
  }

  return () => {
    listeners.delete(listener);
  };
}