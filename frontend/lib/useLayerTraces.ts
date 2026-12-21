"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadLayer, overlayTraces, type LoadedLayer } from "./chartStore";

/**
 * Loads each active layer once, and returns their traces ready to draw over a chart.
 * Layers are cached, so adding or removing one never reloads the others.
 */
export function useLayerTraces(activeIds: string[], dark: boolean) {
  const cache = useRef<Record<string, LoadedLayer>>({});
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const key = activeIds.join("|");

  useEffect(() => {
    const missing = activeIds.filter((id) => !cache.current[id]);

    if (missing.length === 0) return;

    Promise.all(
      missing.map(async (id) => {
        cache.current[id] = await loadLayer(id);
      }),
    )
      .then(() => {
        setError("");
        setVersion((value) => value + 1);
      })
      .catch((failure) => setError(failure instanceof Error ? failure.message : "A layer could not be loaded."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const loaded = useMemo(
    () => activeIds.map((id) => cache.current[id]).filter((layer): layer is LoadedLayer => Boolean(layer)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, version],
  );

  const traces = useMemo(
    () => loaded.flatMap((layer) => overlayTraces(layer, dark)),
    [loaded, dark],
  );

  return { traces, loaded, error };
}