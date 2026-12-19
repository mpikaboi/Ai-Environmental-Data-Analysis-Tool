"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";

export type PlaceResult = {
  label: string;
  lat: number;
  lon: number;
  bbox: [number, number, number, number] | null;
};

const COORDINATES = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/;
const MIN_CHARS = 3;
const DEBOUNCE_MS = 400;
const MAX_SUGGESTIONS = 5;

const label: CSSProperties = {
  color: "var(--muted)",
  fontSize: 9,
  letterSpacing: 1.3,
  textTransform: "uppercase",
  whiteSpace: "nowrap",
};

const field: CSSProperties = {
  width: 220,
  maxWidth: "100%",
  padding: "5px 9px",
  fontSize: 12,
  fontFamily: "inherit",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--field-bg)",
  color: "inherit",
};

const dropdown: CSSProperties = {
  position: "absolute",
  top: "calc(100% + 4px)",
  left: 0,
  zIndex: 40,
  width: 320,
  maxWidth: "min(320px, 80vw)",
  display: "grid",
  gap: 2,
  padding: 4,
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--surface)",
  boxShadow: "var(--modal-shadow)",
};

const option: CSSProperties = {
  display: "block",
  width: "100%",
  textAlign: "left",
  fontSize: 11,
  fontFamily: "inherit",
  padding: "4px 8px",
  background: "none",
  border: "none",
  borderRadius: 6,
  color: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const hint: CSSProperties = { color: "var(--muted)", fontSize: 11, whiteSpace: "nowrap" };

/** Turns a typed string into coordinates, or returns null if it isn't a coordinate pair. */
function parseCoordinates(text: string): { lat: number; lon: number } | null {
  const match = COORDINATES.exec(text);
  if (!match) return null;

  const lat = Number(match[1]);
  const lon = Number(match[2]);

  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;

  return { lat, lon };
}

export function LocationSearch({ onSelect }: { onSelect: (place: PlaceResult) => void }) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceResult[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const wrapRef = useRef<HTMLFormElement>(null);
  const pickedRef = useRef("");

  const trimmed = query.trim();
  const coordinates = parseCoordinates(trimmed);
  const coordinateLike = COORDINATES.test(trimmed);

  // As the user types: wait for a pause, then ask for suggestions. Coordinates are never searched.
  useEffect(() => {
    if (trimmed === pickedRef.current) return;

    if (coordinateLike || trimmed.length < MIN_CHARS) {
      setSuggestions([]);
      setBusy(false);
      return;
    }

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setBusy(true);

      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${MAX_SUGGESTIONS}&q=${encodeURIComponent(trimmed)}`;
        const response = await fetch(url, {
          headers: { Accept: "application/json" },
          signal: controller.signal,
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const data = (await response.json()) as {
          display_name: string;
          lat: string;
          lon: string;
          boundingbox?: string[];
        }[];

        setSuggestions(
          data.map((item) => ({
            label: item.display_name,
            lat: Number(item.lat),
            lon: Number(item.lon),
            bbox:
              item.boundingbox && item.boundingbox.length === 4
                ? [
                    Number(item.boundingbox[0]),
                    Number(item.boundingbox[1]),
                    Number(item.boundingbox[2]),
                    Number(item.boundingbox[3]),
                  ]
                : null,
          })),
        );
        setMessage(data.length ? "" : `No places found for "${trimmed}".`);
        setOpen(true);
      } catch {
        if (controller.signal.aborted) return;
        setSuggestions([]);
        setMessage("Place search is unavailable. Enter coordinates instead.");
        setOpen(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, coordinateLike]);

  // Clicking anywhere outside the search closes the suggestions.
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };

    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  function choose(place: PlaceResult) {
    pickedRef.current = place.label;
    setQuery(place.label);
    setSuggestions([]);
    setMessage("");
    setOpen(false);
    onSelect(place);
  }

  function submit(event: FormEvent) {
    event.preventDefault();

    if (!trimmed) return;

    if (coordinates) {
      choose({ label: `${coordinates.lat}, ${coordinates.lon}`, lat: coordinates.lat, lon: coordinates.lon, bbox: null });
      return;
    }

    if (coordinateLike) {
      setMessage("Coordinates must be latitude (-90 to 90), then longitude (-180 to 180).");
      return;
    }

    if (suggestions.length) {
      choose(suggestions[0]);
      return;
    }

    setMessage(trimmed.length < MIN_CHARS ? `Type at least ${MIN_CHARS} letters.` : "No matching place yet.");
  }

  return (
    <form
      ref={wrapRef}
      onSubmit={submit}
      style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}
    >
      <span style={label}>Search</span>

      <div style={{ position: "relative" }}>
        <input
          aria-label="Search a place or coordinates"
          autoComplete="off"
          value={query}
          placeholder="Place, or lat, lon"
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setMessage("");
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
          style={field}
        />

        {open && !coordinateLike && suggestions.length > 0 && (
          <div role="listbox" style={dropdown}>
            {suggestions.map((place) => (
              <button
                key={`${place.lat}-${place.lon}-${place.label}`}
                type="button"
                role="option"
                aria-selected={false}
                title={place.label}
                style={option}
                onClick={() => choose(place)}
              >
                {place.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {busy && <span style={hint}>Searching…</span>}
      {coordinateLike && !coordinates && <span style={{ ...hint, color: "#ff8a8a" }}>Check the coordinates</span>}
      {coordinates && <span style={hint}>Press Enter to fly there</span>}
      {!busy && !coordinateLike && open && message && <span style={hint}>{message}</span>}
    </form>
  );
}