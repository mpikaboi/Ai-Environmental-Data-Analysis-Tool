"use client";

import type { CSSProperties } from "react";
import { WELCOME_BACKGROUND } from "../../lib/welcomeBackground";

type AuthMode = "signin" | "signup";

const LIME = "#d4f36a";
const GREEN = "#8fd14f";
const INK = "#eef5ea";

/**
 * Where South America sits in hero-earth.jpg, as "x y" percentages.
 * Increase the first number to move the view right, and the second to move it down.
 */
const SOUTH_AMERICA_POSITION = "34% 62%";

const features = [
  {
    title: "Bring your data",
    text: "Upload assay tables, survey files, KML and reports. Everything stays in your private library.",
  },
  {
    title: "Ask the AI Geologist",
    text: "Ask questions in plain language and follow up on the answers. Charts come from your own data.",
  },
  {
    title: "Calculate and map",
    text: "Run engineering formulas, convert between WGS 84 and Arc 1950, and plot results on a 3D globe.",
  },
  {
    title: "Reports you can check",
    text: "Calculated statistics are kept apart from AI interpretation, so every figure traces to its source.",
  },
];

const glass: CSSProperties = {
  border: "1px solid rgba(212,243,106,0.18)",
  background: "rgba(10,20,12,0.6)",
  borderRadius: 18,
  backdropFilter: "blur(4px)",
};

/**
 * A globe centred on South America, behind the hero content. It fades out at its edge.
 * The Earth image is enlarged and positioned on South America, then masked into a circle.
 */
function SouthAmericaGlobe() {
  const mask = "radial-gradient(circle at center, #000 40%, rgba(0,0,0,0.55) 58%, transparent 74%)";

  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        left: "50%",
        top: "58%",
        transform: "translate(-50%, -50%)",
        width: "min(860px, 130vw)",
        aspectRatio: "1 / 1",
        borderRadius: "50%",
        backgroundImage: "url(/welcome/hero-earth.jpg)",
        backgroundSize: "260% auto",
        backgroundPosition: SOUTH_AMERICA_POSITION,
        backgroundRepeat: "no-repeat",
        opacity: 0.95,
        WebkitMaskImage: mask,
        maskImage: mask,
        boxShadow: "0 0 90px rgba(212,243,106,0.22), inset 0 0 70px rgba(212,243,106,0.12)",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}

/** Trailing leaves along one edge, drawn in SVG. */
function Vine({ style }: { style?: CSSProperties }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 120 600" preserveAspectRatio="none" style={{ pointerEvents: "none", ...style }}>
      <defs>
        <linearGradient id="vine-light" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={LIME} stopOpacity="0.1" />
          <stop offset="50%" stopColor={GREEN} stopOpacity="0.55" />
          <stop offset="100%" stopColor={LIME} stopOpacity="0.1" />
        </linearGradient>
      </defs>
      <path d="M20 0 C 60 120, 0 240, 40 360 S 20 520, 60 600" fill="none" stroke="url(#vine-light)" strokeWidth="2" />
      <path d="M40 360 C 10 330, 0 300, 14 270 C 36 292, 46 326, 40 360 Z" fill="url(#vine-light)" />
      <path d="M50 120 C 84 100, 100 72, 96 40 C 72 58, 58 90, 50 120 Z" fill="url(#vine-light)" />
      <path d="M60 520 C 90 500, 104 470, 100 440 C 78 458, 64 490, 60 520 Z" fill="url(#vine-light)" />
    </svg>
  );
}

/** A sprig of leaves, drawn in SVG. */
function Sprig({ flip = false, style }: { flip?: boolean; style?: CSSProperties }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 200 320"
      style={{ pointerEvents: "none", transform: flip ? "scaleX(-1)" : undefined, ...style }}
    >
      <defs>
        <linearGradient id="leaf-light" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={LIME} />
          <stop offset="100%" stopColor={GREEN} />
        </linearGradient>
        <radialGradient id="sprig-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={LIME} stopOpacity="0.45" />
          <stop offset="100%" stopColor={LIME} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="110" cy="120" r="90" fill="url(#sprig-glow)" />
      <path d="M100 320 C 98 240, 110 180, 120 120" fill="none" stroke={GREEN} strokeWidth="3" strokeLinecap="round" />
      <path d="M118 210 C 90 200, 70 170, 62 150 C 90 150, 110 170, 118 210 Z" fill="url(#leaf-light)" opacity="0.9" />
      <path d="M116 180 C 140 170, 160 140, 168 118 C 140 120, 122 146, 116 180 Z" fill="url(#leaf-light)" opacity="0.85" />
      <path d="M120 120 C 110 92, 118 60, 132 40 C 140 70, 136 100, 120 120 Z" fill="url(#leaf-light)" />
      <path d="M120 120 C 98 110, 88 84, 92 60 C 112 74, 122 96, 120 120 Z" fill="url(#leaf-light)" opacity="0.92" />
      <circle cx="132" cy="40" r="3" fill={LIME} />
    </svg>
  );
}

function LeafIcon({ index }: { index: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 34,
        height: 34,
        display: "grid",
        placeItems: "center",
        borderRadius: 999,
        border: "1px solid rgba(212,243,106,0.4)",
        color: LIME,
        fontSize: 13,
        fontWeight: 600,
      }}
    >
      {index + 1}
    </span>
  );
}

export function WelcomeScreen({
  onStart,
  onOrganization,
}: {
  onStart: (mode: AuthMode) => void;
  onOrganization: () => void;
}) {
  return (
    <main
      style={{
        minHeight: "100dvh",
        position: "relative",
        display: "grid",
        gridTemplateRows: "auto 1fr auto",
        color: INK,
        ...WELCOME_BACKGROUND,
        overflow: "hidden",
      }}
    >
      {/* Globe centred on South America, behind the hero content */}

      <SouthAmericaGlobe />

      {/* Organic framing */}

      <Vine style={{ position: "absolute", left: 0, top: "10%", width: 120, height: "70%", opacity: 0.9, zIndex: 1 }} />
      <Sprig
        style={{ position: "absolute", right: "7%", bottom: "8%", width: "min(260px, 24vw)", height: "auto", zIndex: 1 }}
      />
      <Sprig
        flip
        style={{
          position: "absolute",
          right: "14%",
          bottom: "18%",
          width: "min(140px, 14vw)",
          height: "auto",
          opacity: 0.7,
          zIndex: 1,
        }}
      />

      {/* FLOATING NAV */}

      <header style={{ position: "relative", zIndex: 2, padding: "18px 0", display: "flex", justifyContent: "center" }}>
        <nav
          aria-label="Account"
          style={{
            ...glass,
            width: "min(1080px, 94%)",
            borderRadius: 999,
            padding: "10px 12px 10px 20px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              aria-hidden="true"
              style={{
                width: 32,
                height: 32,
                display: "grid",
                placeItems: "center",
                borderRadius: 9,
                background: LIME,
                color: "#0b1409",
                fontWeight: 800,
              }}
            >
              G
            </div>
            <div style={{ display: "grid", lineHeight: 1.1 }}>
              <strong style={{ fontSize: 15 }}>GeoAnalysis</strong>
              <small style={{ fontSize: 9, letterSpacing: 2, opacity: 0.6 }}>GEOLOGICAL INTELLIGENCE</small>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              onClick={() => onStart("signin")}
              style={{
                padding: "9px 16px",
                borderRadius: 999,
                border: "1px solid rgba(212,243,106,0.35)",
                background: "transparent",
                color: LIME,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Individual login
            </button>
            <button
              type="button"
              onClick={onOrganization}
              style={{
                padding: "9px 16px",
                borderRadius: 999,
                border: "none",
                background: LIME,
                color: "#0b1409",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Organization login
            </button>
          </div>
        </nav>
      </header>

      {/* HERO */}

      <section
        style={{
          position: "relative",
          zIndex: 1,
          display: "grid",
          alignContent: "center",
          justifyItems: "center",
          textAlign: "center",
          padding: "8px 24px 16px",
          gap: 18,
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 14px",
            borderRadius: 999,
            border: "1px solid rgba(212,243,106,0.35)",
            background: "rgba(10,20,12,0.55)",
            color: LIME,
            fontSize: 11,
            letterSpacing: 2,
          }}
        >
          <i style={{ width: 6, height: 6, borderRadius: "50%", background: LIME }} />
          WELCOME TO GEOANALYSIS
        </span>

        <h1
          style={{
            margin: 0,
            fontSize: "clamp(32px, 5vw, 60px)",
            lineHeight: 1.06,
            letterSpacing: "-0.035em",
            fontWeight: 700,
            maxWidth: 880,
            textShadow: "0 2px 24px rgba(0,0,0,0.6)",
          }}
        >
          Turn raw geological data into <span style={{ color: LIME }}>answers</span> you can act on
        </h1>

        <p
          style={{
            margin: 0,
            maxWidth: 640,
            fontSize: 16,
            lineHeight: 1.7,
            opacity: 0.88,
            textShadow: "0 1px 12px rgba(0,0,0,0.7)",
          }}
        >
          Upload your assays, surveys and reports. Ask questions in plain language, calculate and plot results on the
          globe, and produce reports ready for professional review.
        </p>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center", marginTop: 6 }}>
          <button
            type="button"
            onClick={() => onStart("signup")}
            style={{
              padding: "14px 28px",
              borderRadius: 999,
              border: "none",
              background: LIME,
              color: "#0b1409",
              fontWeight: 700,
              fontSize: 14,
              cursor: "pointer",
              boxShadow: "0 0 28px rgba(212,243,106,0.35)",
            }}
          >
            Get started (individual sign up)
          </button>
          <button
            type="button"
            onClick={() => onStart("signin")}
            style={{
              padding: "14px 26px",
              borderRadius: 999,
              border: "1px solid rgba(212,243,106,0.4)",
              background: "rgba(10,20,12,0.55)",
              color: LIME,
              fontWeight: 600,
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            Individual login ›
          </button>
          <button
            type="button"
            onClick={onOrganization}
            style={{
              padding: "14px 26px",
              borderRadius: 999,
              border: "1px solid rgba(212,243,106,0.4)",
              background: "rgba(10,20,12,0.55)",
              color: LIME,
              fontWeight: 600,
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            Organization login ›
          </button>
        </div>

        {/* FEATURE CARDS */}

        <div
          style={{
            width: "min(1000px, 100%)",
            marginTop: 28,
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 14,
            textAlign: "left",
          }}
        >
          {features.map((feature, index) => (
            <article key={feature.title} style={{ ...glass, padding: 18, display: "grid", gap: 10 }}>
              <LeafIcon index={index} />
              <strong style={{ fontSize: 15 }}>{feature.title}</strong>
              <span style={{ fontSize: 12, lineHeight: 1.6, opacity: 0.78 }}>{feature.text}</span>
            </article>
          ))}
        </div>
      </section>

      <footer
        style={{
          position: "relative",
          zIndex: 1,
          padding: "16px 32px",
          fontSize: 11,
          opacity: 0.5,
          display: "flex",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <span>© 2026 GeoAnalysis</span>
        <span>Built for exploration, understanding and discovery.</span>
      </footer>
    </main>
  );
}