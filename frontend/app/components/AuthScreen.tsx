"use client";

import { useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import { getSupabase } from "../../lib/supabase";
import { ThemeToggle } from "./ThemeToggle";
import { WELCOME_BACKGROUND } from "../../lib/welcomeBackground";

type Tab = "signin" | "signup" | "forgot";

type Props = {
  loading?: boolean;
  setupError?: string;
  recovery?: boolean;
  onRecoveryDone?: () => void;
  initialTab?: "signin" | "signup";
  onBack?: () => void;
};

const inputStyle: CSSProperties = {
  width: "100%",
  background: "var(--field-bg)",
  border: "1px solid var(--border)",
  borderRadius: 9,
  color: "var(--foreground)",
  padding: "12px 13px",
  fontSize: 13,
  outline: "none",
  transition: "border-color .2s, box-shadow .2s",
};

const labelStyle: CSSProperties = {
  display: "grid",
  gap: 7,
  fontSize: 10,
  letterSpacing: 1.2,
  color: "var(--muted)",
};

const linkButton: CSSProperties = {
  background: "none",
  border: 0,
  padding: 0,
  color: "var(--accent-text)",
  fontSize: 11,
  fontWeight: 600,
  cursor: "pointer",
};

function friendly(message: string) {
  const text = message.toLowerCase();

  if (text.includes("invalid login credentials")) {
    return "Incorrect email or password.";
  }
  if (text.includes("email not confirmed")) {
    return "Please confirm your email first. Check your inbox for the link.";
  }
  if (text.includes("rate limit") || text.includes("too many")) {
    return "Too many attempts. Please wait a minute and try again.";
  }
  if (text.includes("provider is not enabled") || text.includes("unsupported provider")) {
    return "Google sign-in isn't switched on yet. In Supabase open Authentication -> Sign In / Providers -> Google and enable it.";
  }
  if (text.includes("anonymous")) {
    return "Guest access is turned off for this project. Please create an account.";
  }

  return message;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main
      style={{
        ...WELCOME_BACKGROUND,
        position: "fixed",
        inset: 0,
        overflowY: "auto",
        display: "flex",
        padding: 20,
      }}
    >
      <style>{`
        .auth-input:focus {
          border-color: var(--focus-ring) !important;
          box-shadow: 0 0 0 3px var(--focus-glow);
        }
        .auth-link:hover { color: var(--accent-hover) !important; }
        .auth-card { animation: authIn .35s cubic-bezier(.2, .8, .2, 1); }
        @keyframes authIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: none; }
        }
      `}</style>

      <ThemeToggle floating />

      <div
        className="surface auth-card"
        style={{
          margin: "auto",
          width: "min(420px, 100%)",
          padding: "32px 30px 28px",
          boxShadow: "var(--card-shadow)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 26 }}>
          <div className="geo-brand-mark">
            <span>G</span>
            <i />
          </div>

          <div className="geo-brand-copy">
            <strong>GeoAnalysis</strong>
            <small>GEOLOGICAL INTELLIGENCE</small>
          </div>
        </div>

        {children}
      </div>
    </main>
  );
}

export function AuthScreen({
  loading,
  setupError,
  recovery,
  onRecoveryDone,
  initialTab,
  onBack,
}: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  if (loading) {
    return (
      <Shell>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 12 }}>Loading…</p>
      </Shell>
    );
  }

  if (setupError) {
    return (
      <Shell>
        <div className="inline-error" role="alert" style={{ padding: 14, borderRadius: 9, fontSize: 12, lineHeight: 1.5 }}>
          {setupError}
        </div>
      </Shell>
    );
  }

  const mode: Tab | "recovery" = recovery ? "recovery" : tab;
  const needsConfirm = mode === "signup" || mode === "recovery";

  function switchTab(next: Tab) {
    setTab(next);
    setError("");
    setInfo("");
    setPassword("");
    setConfirm("");
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setInfo("");

    try {
      await action();
    } catch (failure) {
      setError(
        friendly(
          failure instanceof Error
            ? failure.message
            : "Something went wrong. Please try again."
        )
      );
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;

    void run(async () => {
      const supabase = getSupabase();
      const cleanEmail = email.trim();

      if (mode === "recovery") {
        if (password.length < 8) throw new Error("Use at least 8 characters.");
        if (password !== confirm) throw new Error("The passwords don't match.");

        const { error: updateError } = await supabase.auth.updateUser({ password });
        if (updateError) throw updateError;

        onRecoveryDone?.();
        return;
      }

      if (mode === "forgot") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(
          cleanEmail,
          { redirectTo: window.location.origin }
        );
        if (resetError) throw resetError;

        setInfo("If an account exists for that email, a reset link is on its way.");
        return;
      }

      if (mode === "signup") {
        if (password.length < 8) throw new Error("Use at least 8 characters.");
        if (password !== confirm) throw new Error("The passwords don't match.");

        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (signUpError) throw signUpError;

        if (data.user && data.user.identities?.length === 0) {
          throw new Error("An account with this email already exists. Try signing in.");
        }

        if (!data.session) {
          setInfo("Account created. Click the confirmation link we emailed you, then sign in.");
        }
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (signInError) throw signInError;
    });
  }

  function handleGuest() {
    void run(async () => {
      const { error: guestError } = await getSupabase().auth.signInAnonymously();
      if (guestError) throw guestError;
    });
  }

  function handleGoogle() {
    void run(async () => {
      const { error: googleError } = await getSupabase().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin },
      });
      if (googleError) throw googleError;
    });
  }

  const titles: Record<Tab | "recovery", [string, string]> = {
    signin: ["Welcome back", "Sign in to continue to your workspace."],
    signup: ["Create your account", "Save your projects, files and analyses."],
    forgot: ["Reset your password", "Enter your email and we'll send you a link."],
    recovery: ["Set a new password", "Choose a new password for your account."],
  };

  const submitLabel = {
    signin: "Sign in",
    signup: "Create account",
    forgot: "Send reset link",
    recovery: "Update password",
  }[mode];

  return (
    <Shell>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          style={{
            background: "none",
            border: 0,
            padding: 0,
            marginBottom: 14,
            color: "var(--muted)",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          ← Back to welcome
        </button>
      )}
      <h1 style={{ margin: 0, fontSize: 23, fontWeight: 700, color: "#eef6f8" }}>
        {titles[mode][0]}
      </h1>
      <p style={{ margin: "7px 0 22px", fontSize: 12, color: "var(--muted)" }}>
        {titles[mode][1]}
      </p>

      {(mode === "signin" || mode === "signup") && (
        <div
          role="tablist"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 4,
            padding: 4,
            marginBottom: 20,
            borderRadius: 10,
            border: "1px solid var(--border)",
            background: "rgba(255,255,255,.025)",
          }}
        >
          {(["signin", "signup"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={tab === item}
              onClick={() => switchTab(item)}
              style={{
                border: 0,
                borderRadius: 7,
                padding: "9px 0",
                fontSize: 11,
                fontWeight: 700,
                cursor: "pointer",
                color: tab === item ? "#06221f" : "var(--muted)",
                background:
                  tab === item
                    ? "linear-gradient(135deg, #73e3ce, #39b9b2)"
                    : "transparent",
              }}
            >
              {item === "signin" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: "grid", gap: 15 }}>
        {mode !== "recovery" && (
          <label style={labelStyle}>
            EMAIL
            <input
              className="auth-input"
              style={inputStyle}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              required
            />
          </label>
        )}

        {mode !== "forgot" && (
          <label style={labelStyle}>
            {mode === "recovery" ? "NEW PASSWORD" : "PASSWORD"}
            <span style={{ position: "relative", display: "block" }}>
              <input
                className="auth-input"
                style={{ ...inputStyle, paddingRight: 58 }}
                type={showPassword ? "text" : "password"}
                autoComplete={needsConfirm ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={needsConfirm ? "At least 8 characters" : "Your password"}
                required
              />
              <button
                type="button"
                className="auth-link"
                onClick={() => setShowPassword((value) => !value)}
                style={{ ...linkButton, position: "absolute", right: 13, top: 14, fontSize: 10 }}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </span>
          </label>
        )}

        {needsConfirm && (
          <label style={labelStyle}>
            CONFIRM PASSWORD
            <input
              className="auth-input"
              style={inputStyle}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repeat your password"
              required
            />
          </label>
        )}

        {mode === "signin" && (
          <div style={{ textAlign: "right", marginTop: -4 }}>
            <button
              type="button"
              className="auth-link"
              style={linkButton}
              onClick={() => switchTab("forgot")}
            >
              Forgot password?
            </button>
          </div>
        )}

        {error && (
          <div className="inline-error" role="alert" style={{ padding: "10px 12px", borderRadius: 8, fontSize: 11.5, lineHeight: 1.45 }}>
            {error}
          </div>
        )}

        {info && (
          <div
            role="status"
            style={{
              padding: "10px 12px",
              borderRadius: 8,
              fontSize: 11.5,
              lineHeight: 1.45,
              color: "#9ee7d9",
              background: "rgba(59,171,157,.1)",
              border: "1px solid rgba(100,205,189,.28)",
            }}
          >
            {info}
          </div>
        )}

        <button
          className="primary-button"
          type="submit"
          disabled={busy}
          style={{ width: "100%", padding: "13px 15px", fontSize: 12, opacity: busy ? 0.7 : 1 }}
        >
          {busy ? "Please wait…" : submitLabel}
        </button>
      </form>

      {mode === "forgot" && (
        <div style={{ textAlign: "center", marginTop: 18 }}>
          <button type="button" className="auth-link" style={linkButton} onClick={() => switchTab("signin")}>
            ← Back to sign in
          </button>
        </div>
      )}

      {(mode === "signin" || mode === "signup") && (
        <>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              margin: "22px 0 16px",
              color: "var(--muted)",
              fontSize: 10,
              letterSpacing: 1.4,
            }}
          >
            <span style={{ flex: 1, height: 1, background: "var(--border)" }} />
            OR
            <span style={{ flex: 1, height: 1, background: "var(--border)" }} />
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 10,
              marginBottom: 10,
              padding: "12px 12px",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--foreground)",
              background: "rgba(255,255,255,.05)",
              border: "1px solid var(--border)",
              borderRadius: 9,
              cursor: busy ? "default" : "pointer",
              opacity: busy ? 0.7 : 1,
            }}
          >
            <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
              <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
              <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
            </svg>
            Continue with Google
          </button>

          <button
            type="button"
            className="secondary-button"
            onClick={handleGuest}
            disabled={busy}
            style={{ width: "100%", padding: "11px 12px", fontSize: 11 }}
          >
            Continue as guest
          </button>

          <p style={{ margin: "12px 0 0", textAlign: "center", fontSize: 10, color: "var(--muted)", lineHeight: 1.5 }}>
            Guest data stays in this browser only. Create an account to keep it safe.
          </p>
        </>
      )}
    </Shell>
  );
}