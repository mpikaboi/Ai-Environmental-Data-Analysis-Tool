"use client";

import { useEffect, useState, type CSSProperties } from "react";
import {
  assistChart,
  fetchRecommendations,
  interpretChart,
  type ChartResult,
  type ChartSpec,
  type Interpretation,
  type Proposal,
  type Recommendation,
} from "../../lib/charts";
import { inputStyle, messageOf, muted } from "./viewKit";

const EXAMPLES = [
  "Show how copper varies with depth and location",
  "Compare the average nitrate level for each site",
  "Histogram of pH values",
  "3D surface of water level across the survey area",
  "Show nitrate changing over time as animated points",
];

const ROLE_LABEL: Record<string, string> = {
  x: "X axis",
  y: "Y axis",
  z: "Z axis",
  time: "Time",
  colour: "Colour",
  size: "Size",
  aggregate: "Summarise with",
};

const sectionLabel: CSSProperties = {
  fontSize: 11,
  color: "var(--muted)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
};

/** The parts of a suggested spec, in a fixed order, for display. */
function describeSpec(spec: ChartSpec): { role: string; value: string }[] {
  const record = spec as unknown as Record<string, unknown>;

  return Object.keys(ROLE_LABEL)
    .filter((key) => record[key])
    .map((key) => ({ role: ROLE_LABEL[key], value: String(record[key]) }));
}

/**
 * The visualization assistant. It suggests a chart from a plain-language request, lists the
 * data checks, and explains the built chart. Nothing is drawn here; the suggestion is applied
 * to the studio, and the chart is built only when Build chart is pressed.
 */
export function VizAssistant({
  datasetId,
  sheet,
  result,
  currentSpec,
  onApply,
}: {
  datasetId: string;
  sheet: string;
  result: ChartResult | null;
  currentSpec: () => ChartSpec;
  onApply: (spec: ChartSpec) => void;
}) {
  const [open, setOpen] = useState(true);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [error, setError] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [interpretation, setInterpretation] = useState<Interpretation | null>(null);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);

  // A new dataset clears the last suggestion and loads its data checks.
  useEffect(() => {
    let current = true;

    setProposal(null);
    setInterpretation(null);
    setError("");

    fetchRecommendations(datasetId, sheet)
      .then((data) => {
        if (current) setRecommendations(data.recommendations);
      })
      .catch(() => {
        if (current) setRecommendations([]);
      });

    return () => {
      current = false;
    };
  }, [datasetId, sheet]);

  async function suggest() {
    if (!question.trim()) {
      setError("Describe the chart you want first.");
      return;
    }

    setBusy(true);
    setError("");
    setInterpretation(null);

    try {
      setProposal(await assistChart(datasetId, sheet, question.trim()));
    } catch (failure) {
      setProposal(null);
      setError(messageOf(failure, "The assistant could not suggest a chart."));
    } finally {
      setBusy(false);
    }
  }

  async function explain() {
    setExplaining(true);
    setError("");

    try {
      setInterpretation(await interpretChart(datasetId, sheet, currentSpec(), question.trim()));
    } catch (failure) {
      setError(messageOf(failure, "The chart could not be explained."));
    } finally {
      setExplaining(false);
    }
  }

  return (
    <section className="surface" style={{ padding: 22, display: "grid", gap: 14, minWidth: 0 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: 14 }}>Visualization assistant</strong>
          <small style={{ ...muted, display: "block", marginTop: 4 }}>
            Describe the chart in plain words. The assistant suggests the type and the columns. Nothing is drawn until you apply
            the suggestion and press Build chart.
          </small>
        </div>

        <button type="button" className="secondary-button" onClick={() => setOpen((value) => !value)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>

      {open && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "stretch" }}>
            <textarea
              aria-label="Describe the chart"
              rows={2}
              value={question}
              placeholder="e.g. Show how nitrate changes with depth at each site"
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  suggest();
                }
              }}
              style={{ ...inputStyle, flex: 1, resize: "none", minHeight: 52 }}
            />

            <button className="primary-button" type="button" onClick={suggest} disabled={busy}>
              {busy ? "Thinking…" : "Suggest chart"}
            </button>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className="secondary-button"
                onClick={() => setQuestion(example)}
                style={{ padding: "3px 9px", fontSize: 11 }}
              >
                {example}
              </button>
            ))}
          </div>

          {error && (
            <div className="inline-error" role="alert">
              {error}
            </div>
          )}

          {proposal && (
            <div style={{ display: "grid", gap: 10, padding: 14, borderRadius: 10, border: "1px solid #39b9b2" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 13 }}>Suggested: {proposal.spec.chart.replace(/_/g, " ")}</strong>
                <small style={muted}>
                  {proposal.source === "ai" ? "Chosen by the AI model" : "Chosen by rules (the AI model was not used)"}
                </small>
              </div>

              {proposal.reason && <small>{proposal.reason}</small>}

              <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
                {describeSpec(proposal.spec).map((item) => (
                  <div key={item.role}>
                    <span style={{ color: "var(--muted)" }}>{item.role}: </span>
                    {item.value}
                  </div>
                ))}
              </div>

              {proposal.notes.map((note, index) => (
                <small key={index} style={{ color: "#d6a536" }}>
                  {note}
                </small>
              ))}

              <div>
                <button className="primary-button" type="button" onClick={() => onApply(proposal.spec)}>
                  Apply to studio
                </button>
              </div>
            </div>
          )}

          {recommendations.length > 0 && (
            <div style={{ display: "grid", gap: 6 }}>
              <span style={sectionLabel}>Data checks</span>
              {recommendations.map((item, index) => (
                <small key={index} style={{ color: item.level === "warning" ? "#d6a536" : "var(--muted)" }}>
                  {item.level === "warning" ? "⚠ " : "• "}
                  {item.text}
                </small>
              ))}
            </div>
          )}

          <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <strong style={{ fontSize: 13 }}>Explain the chart</strong>
              <button className="secondary-button" type="button" onClick={explain} disabled={!result || explaining}>
                {explaining ? "Explaining…" : "Explain this chart"}
              </button>
              {!result && <small style={muted}>Build a chart first.</small>}
            </div>

            {interpretation && (
              <div style={{ display: "grid", gap: 6 }}>
                <p style={{ margin: 0, lineHeight: 1.7, fontSize: 13 }}>{interpretation.text}</p>
                <small style={muted}>
                  {interpretation.source === "ai"
                    ? "Written by the AI model from the statistics Python calculated, and checked against them."
                    : "Written from the statistics Python calculated (the AI model was not used)."}
                </small>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}