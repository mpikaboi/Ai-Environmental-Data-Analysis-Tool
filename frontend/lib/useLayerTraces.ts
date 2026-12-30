"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadLayer, overlayTraces, type LoadedLayer } from "./chartStore";

/**
 * Loads the active layers once each and returns them ready to draw.
 * While a new layer loads, the layers already on the chart stay in place,
 * so adding or removing a chart never makes the others flicker.
 */
export function useLayerTraces(activeIds: string[], dark: boolean) {
  const cache = useRef<Record<string, LoadedLayer>>({});
  const [shown, setShown] = useState<LoadedLayer[]>([]);
  const [error, setError] = useState("");
  const key = activeIds.join("|");

  useEffect(() => {
    let current = true;
    const missing = activeIds.filter((id) => !cache.current[id]);

    const publish = () => {
      if (!current) return;

      setShown(
        activeIds
          .map((id) => cache.current[id])
          .filter((layer): layer is LoadedLayer => Boolean(layer)),
      );
    };

    if (missing.length === 0) {
      setError("");
      publish();
    } else {
      Promise.all(
        missing.map(async (id) => {
          cache.current[id] = await loadLayer(id);
        }),
      )
        .then(() => {
          setError("");
          publish();
        })
        .catch((failure) => {
          if (current) setError(failure instanceof Error ? failure.message : "A layer could not be loaded.");
        });
    }

    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const traces = useMemo(() => shown.flatMap((layer) => overlayTraces(layer, dark)), [shown, dark]);

  return { traces, loaded: shown, error };
}