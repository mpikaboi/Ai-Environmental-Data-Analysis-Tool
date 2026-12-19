"use client";

import { useEffect, useState, type CSSProperties } from "react";

const TYPE_MS = 55;
const ERASE_MS = 30;
const HOLD_MS = 2200;
const PAUSE_MS = 500;

const caret: CSSProperties = {
  display: "inline-block",
  width: 2,
  height: "0.95em",
  marginLeft: 3,
  verticalAlign: "-0.12em",
  background: "#39b9b2",
  animation: "typing-caret 1s steps(1) infinite",
};

const srOnly: CSSProperties = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
};

/**
 * Types each statement in turn: type, hold, erase, then the next statement, looping forever.
 * A hidden copy of the longest statement reserves the width, so the heading never shifts.
 */
export function TypingText({ phrases }: { phrases: string[] }) {
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);
  const [phase, setPhase] = useState<"typing" | "erasing">("typing");

  const phrase = phrases[index] ?? "";
  const longest = phrases.reduce((widest, item) => (item.length > widest.length ? item : widest), "");

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCount(phrase.length);
      return;
    }

    let delay = TYPE_MS;
    let next: () => void;

    if (phase === "typing") {
      if (count < phrase.length) {
        next = () => setCount(count + 1);
      } else {
        delay = HOLD_MS;
        next = () => setPhase("erasing");
      }
    } else if (count > 0) {
      delay = ERASE_MS;
      next = () => setCount(count - 1);
    } else {
      delay = PAUSE_MS;
      next = () => {
        setIndex((index + 1) % phrases.length);
        setPhase("typing");
      };
    }

    const timer = window.setTimeout(next, delay);
    return () => window.clearTimeout(timer);
  }, [count, phase, index, phrase, phrases.length]);

  return (
    <span style={{ position: "relative", display: "inline-block" }}>
      <style>{`@keyframes typing-caret { 0%, 50% { opacity: 1; } 50.01%, 100% { opacity: 0; } }`}</style>

      <span style={srOnly}>{phrase}</span>

      <span aria-hidden="true" style={{ visibility: "hidden", whiteSpace: "pre" }}>
        {longest}
      </span>

      <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, whiteSpace: "pre" }}>
        {phrase.slice(0, count)}
        <span style={caret} />
      </span>
    </span>
  );
}
