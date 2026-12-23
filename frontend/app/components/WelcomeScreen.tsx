
"use client";

import { WelcomeScene } from "./WelcomeScene";

type AuthMode = "signin" | "signup";

const features = [
  {
    glyph: "▤",
    title: "Bring your data",
    text: "Upload assay tables, survey files, KML and reports. Everything stays in your private library.",
  },
  {
    glyph: "✳",
    title: "Ask the AI Geologist",
    text: "Ask questions in plain language and follow up on the answers. Charts come from your own data.",
  },
  {
    glyph: "◎",
    title: "Calculate and map",
    text: "Run engineering formulas, convert between WGS 84 and Arc 1950, and plot results on a 3D globe.",
  },
  {
    glyph: "▧",
    title: "Reports you can check",
    text: "Calculated statistics are kept apart from AI interpretation, so every figure traces to its source.",
  },
];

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
        isolation: "isolate",
        display: "grid",
        gridTemplateRows: "auto 1fr auto",
        color: "#eef6f8",

        // GeoAnalysis dark teal atmosphere.
        backgroundColor: "#05131c",
        backgroundImage: [
          "radial-gradient(ellipse at 50% 42%, rgba(17,55,48,0.32), transparent 58%)",
          "linear-gradient(180deg, rgba(5,17,26,0.34) 0%, rgba(5,17,26,0.62) 72%, #05111a 100%)",
        ].join(", "),

        overflow: "hidden",
      }}
    >
      <style>{`
        @keyframes welcome-rise {
          from {
            opacity: 0;
            transform: translateY(14px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .welcome-rise {
          animation: welcome-rise 0.7s ease-out both;
        }

        .welcome-rise-2 {
          animation: welcome-rise 0.7s 0.12s ease-out both;
        }

        .welcome-rise-3 {
          animation: welcome-rise 0.7s 0.24s ease-out both;
        }

        .welcome-rise-4 {
          animation: welcome-rise 0.7s 0.36s ease-out both;
        }

        @media (prefers-reduced-motion: reduce) {
          .welcome-rise,
          .welcome-rise-2,
          .welcome-rise-3,
          .welcome-rise-4 {
            animation: none;
          }
        }
      `}</style>

      {/* THREE.JS BACKGROUND */}
      <WelcomeScene />

      {/* TOP BAR */}
      <header
        style={{
          position: "relative",
          zIndex: 1,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          padding: "20px 32px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div className="geo-brand-mark">
            <span>G</span>
            <i />
          </div>

          <div className="geo-brand-copy">
            <strong>GeoAnalysis</strong>
            <small>GEOLOGICAL INTELLIGENCE</small>
          </div>
        </div>

        <nav aria-label="Account" style={{ display: "flex", gap: 10 }}>
          <button
            type="button"
            className="secondary-button"
            onClick={() => onStart("signin")}
            style={{ padding: "9px 18px" }}
          >
            Individual login
          </button>

          <button
            type="button"
            className="primary-button"
            onClick={onOrganization}
            style={{ padding: "9px 18px" }}
          >
            Organization login
          </button>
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
          padding: "24px 24px 8px",
          gap: 20,
        }}
      >
        <span
          className="welcome-rise"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            padding: "6px 14px",
            borderRadius: 999,
            border: "1px solid rgba(101,214,195,0.35)",
            background: "rgba(5,25,30,0.65)",
            color: "var(--accent-text, #65d6c3)",
            fontSize: 11,
            letterSpacing: 2,
            backdropFilter: "blur(8px)",
          }}
        >
          <i
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: "#65d6c3",
            }}
          />
          WELCOME TO GEOANALYSIS
        </span>

        <h1
          className="welcome-rise-2"
          style={{
            margin: 0,
            fontSize: "clamp(30px, 4.6vw, 54px)",
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            fontWeight: 700,
            maxWidth: 820,
            textShadow: "0 3px 24px rgba(0,0,0,0.55)",
          }}
        >
          Turn raw geological data into answers you can act on
        </h1>

        <p
          className="welcome-rise-3"
          style={{
            margin: 0,
            maxWidth: 640,
            fontSize: 16,
            lineHeight: 1.7,
            color: "rgba(238,246,248,0.88)",
            textShadow: "0 2px 12px rgba(0,0,0,0.65)",
          }}
        >
          Upload your assays, surveys and reports. Ask questions in plain
          language, calculate and plot results on the globe, and produce
          reports ready for professional review.
        </p>

        {/* ACCOUNT ACTIONS */}
        <div
          className="welcome-rise-4"
          style={{
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
            justifyContent: "center",
            marginTop: 4,
          }}
        >
          <button
            type="button"
            className="primary-button"
            onClick={() => onStart("signup")}
            style={{ padding: "13px 26px", fontSize: 14 }}
          >
            Get started (individual sign up)
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={() => onStart("signin")}
            style={{ padding: "13px 26px", fontSize: 14 }}
          >
            Individual login
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={onOrganization}
            style={{ padding: "13px 26px", fontSize: 14 }}
          >
            Organization login
          </button>
        </div>

        {/* FEATURES */}
        <div
          style={{
            width: "min(960px, 100%)",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 14,
            marginTop: 28,
            textAlign: "left",
          }}
        >
          {features.map((feature, index) => (
            <article
              key={feature.title}
              className={
                index === 0
                  ? "welcome-rise-2"
                  : index === 1
                    ? "welcome-rise-3"
                    : "welcome-rise-4"
              }
              style={{
                padding: 18,
                borderRadius: 14,
                border: "1px solid rgba(101,214,195,0.18)",
                background: "rgba(8,24,32,0.78)",
                backdropFilter: "blur(8px)",
                display: "grid",
                gap: 8,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 34,
                  height: 34,
                  display: "grid",
                  placeItems: "center",
                  borderRadius: 9,
                  background: "rgba(101,214,195,0.14)",
                  color: "#65d6c3",
                  fontSize: 16,
                }}
              >
                {feature.glyph}
              </span>

              <strong style={{ fontSize: 14 }}>
                {feature.title}
              </strong>

              <span
                style={{
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: "rgba(238,246,248,0.78)",
                }}
              >
                {feature.text}
              </span>
            </article>
          ))}
        </div>
      </section>

      {/* FOOTER */}
      <footer
        style={{
          position: "relative",
          zIndex: 1,
          padding: "18px 32px",
          fontSize: 11,
          color: "rgba(238,246,248,0.65)",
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
