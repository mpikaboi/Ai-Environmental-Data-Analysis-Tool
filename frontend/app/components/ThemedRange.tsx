"use client";

import type { CSSProperties } from "react";

const sliderCss = `
  :root {
    --rng-accent: #39b9b2;
    --rng-track: rgba(255, 255, 255, 0.16);
    --rng-thumb-edge: #0f1d24;
    --rng-glow: rgba(57, 185, 178, 0.28);
  }
  @media (prefers-color-scheme: light) {
    :root { --rng-accent: #1f8f89; --rng-track: rgba(0, 0, 0, 0.14); --rng-thumb-edge: #ffffff; --rng-glow: rgba(31, 143, 137, 0.25); }
  }
  :root[data-theme="light"] { --rng-accent: #1f8f89; --rng-track: rgba(0, 0, 0, 0.14); --rng-thumb-edge: #ffffff; --rng-glow: rgba(31, 143, 137, 0.25); }
  :root[data-theme="dark"] { --rng-accent: #39b9b2; --rng-track: rgba(255, 255, 255, 0.16); --rng-thumb-edge: #0f1d24; --rng-glow: rgba(57, 185, 178, 0.28); }

  input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 18px;
    margin: 0;
    background: transparent;
    cursor: pointer;
  }
  input[type="range"]:focus { outline: none; }

  /* Chrome, Edge, Safari */
  input[type="range"]::-webkit-slider-runnable-track {
    height: 6px;
    border-radius: 999px;
    background: linear-gradient(to right, var(--rng-accent) 0 var(--p, 0%), var(--rng-track) var(--p, 0%) 100%);
  }
  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 18px;
    height: 18px;
    margin-top: -6px;
    border-radius: 50%;
    background: var(--rng-accent);
    border: 2px solid var(--rng-thumb-edge);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
    transition: box-shadow 0.15s ease, transform 0.15s ease;
  }
  input[type="range"]:hover::-webkit-slider-thumb { transform: scale(1.08); }
  input[type="range"]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px var(--rng-glow); }

  /* Firefox */
  input[type="range"]::-moz-range-track {
    height: 6px;
    border-radius: 999px;
    background: var(--rng-track);
  }
  input[type="range"]::-moz-range-progress {
    height: 6px;
    border-radius: 999px;
    background: var(--rng-accent);
  }
  input[type="range"]::-moz-range-thumb {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--rng-accent);
    border: 2px solid var(--rng-thumb-edge);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
  }
  input[type="range"]:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 4px var(--rng-glow); }
`;

/** Put <SliderTheme /> once on any screen that has sliders. The style applies to every range input there. */
export function SliderTheme() {
  return <style>{sliderCss}</style>;
}

/**
 * A themed slider. Use it in place of <input type="range">. It fills the track up to the value.
 */
export function ThemedRange({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  label,
  disabled,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (next: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const percent = max > min ? ((value - min) / (max - min)) * 100 : 0;

  return (
    <input
      type="range"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
      style={{ ["--p" as string]: `${percent}%` } as CSSProperties}
    />
  );
}