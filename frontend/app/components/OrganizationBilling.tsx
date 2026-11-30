"use client";

import { useState } from "react";
import type { CSSProperties, FormEvent } from "react";
import { ThemeToggle } from "./ThemeToggle";

/**
 * DEMO organization billing page.
 *
 * Nothing here is sent to a server or stored: the card fields live only in
 * component state and are cleared after the demo "payment". It exists so the
 * organization flow can be shown now; the real organization accounts, database
 * tables and payment provider will be built later.
 */

const plans = [
  { id: "team", name: "Team", price: 49, seats: "Up to 10 seats", note: "Shared projects and reports" },
  { id: "business", name: "Business", price: 149, seats: "Up to 50 seats", note: "Roles, audit trail, priority support" },
  { id: "enterprise", name: "Enterprise", price: 399, seats: "Unlimited seats", note: "SSO, dedicated onboarding" },
] as const;

const inputStyle: CSSProperties = {
  width: "100%",
  background: "var(--field-bg)",
  border: "1px solid var(--border)",
  borderRadius: 9,
  color: "var(--foreground)",
  padding: "12px 13px",
  fontSize: 13,
  outline: "none",
};

const labelStyle: CSSProperties = {
  display: "grid",
  gap: 7,
  fontSize: 10,
  letterSpacing: 1.2,
  color: "var(--muted)",
};

function formatCardNumber(value: string) {
  return value
    .replace(/\D/g, "")
    .slice(0, 16)
    .replace(/(.{4})/g, "$1 ")
    .trim();
}

function formatExpiry(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
}

function luhnValid(digits: string) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

function expiryValid(value: string) {
  const match = /^(\d{2})\/(\d{2})$/.exec(value);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  const now = new Date();
  return year > now.getFullYear() || (year === now.getFullYear() && month >= now.getMonth() + 1);
}

export function OrganizationBilling({ onBack }: { onBack: () => void }) {
  const [planId, setPlanId] = useState<(typeof plans)[number]["id"]>("team");
  const [orgName, setOrgName] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [cardName, setCardName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [error, setError] = useState("");
  const [paid, setPaid] = useState(false);

  const plan = plans.find((item) => item.id === planId) ?? plans[0];
  const digits = cardNumber.replace(/\D/g, "");

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (!orgName.trim()) return setError("Enter your organization name.");
    if (!/^\S+@\S+\.\S+$/.test(billingEmail.trim())) return setError("Enter a valid billing email.");
    if (!cardName.trim()) return setError("Enter the name on the card.");
    if (!digits.startsWith("4") || digits.length !== 16 || !luhnValid(digits)) {
      return setError("Enter a valid 16-digit Visa card number (it starts with 4).");
    }
    if (!expiryValid(expiry)) return setError("Enter a valid expiry date (MM/YY).");
    if (!/^\d{3}$/.test(cvc)) return setError("Enter the 3-digit security code.");

    // Demo only: nothing is sent anywhere. Clear the sensitive fields.
    setCardNumber("");
    setExpiry("");
    setCvc("");
    setPaid(true);
  }

  return (
    <main style={{ position: "fixed", inset: 0, overflowY: "auto", display: "flex", padding: 20 }}>
      <style>{`
        .auth-input:focus {
          border-color: var(--focus-ring) !important;
          box-shadow: 0 0 0 3px var(--focus-glow);
        }
      `}</style>
      <ThemeToggle floating />

      <div
        className="surface"
        style={{
          margin: "auto",
          width: "min(760px, 100%)",
          padding: "30px 30px 26px",
          boxShadow: "var(--card-shadow)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 22 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="geo-brand-mark">
              <span>G</span>
              <i />
            </div>
            <div className="geo-brand-copy">
              <strong>GeoAnalysis</strong>
              <small>ORGANIZATIONS</small>
            </div>
          </div>
          <button type="button" className="secondary-button" onClick={onBack} style={{ padding: "9px 16px", fontSize: 11 }}>
            ← Return to landing page
          </button>
        </div>

        <div
          role="note"
          style={{
            padding: "9px 12px",
            marginBottom: 20,
            borderRadius: 8,
            fontSize: 11.5,
            lineHeight: 1.5,
            color: "#f1d9a0",
            background: "rgba(214,165,54,.1)",
            border: "1px solid rgba(214,165,54,.32)",
          }}
        >
          <strong>Demo billing page.</strong> No payment is taken and no card details are sent or
          stored. Organization accounts are coming soon.
        </div>

        {paid ? (
          <div style={{ display: "grid", gap: 14, justifyItems: "start" }} role="status">
            <h1 style={{ margin: 0, fontSize: 23, fontWeight: 700, color: "#eef6f8" }}>Demo payment complete</h1>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: "var(--muted)" }}>
              {orgName.trim()} would now be on the <strong>{plan.name}</strong> plan at ${plan.price}/month.
              Receipts would go to {billingEmail.trim()}. Nothing was charged.
            </p>
            <button type="button" className="primary-button" onClick={onBack} style={{ padding: "12px 22px", fontSize: 12 }}>
              Return to landing page
            </button>
          </div>
        ) : (
          <>
            <h1 style={{ margin: 0, fontSize: 23, fontWeight: 700, color: "#eef6f8" }}>Organization billing</h1>
            <p style={{ margin: "7px 0 20px", fontSize: 12, color: "var(--muted)" }}>
              Choose a plan and pay by Visa to set up your organization workspace.
            </p>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10, marginBottom: 22 }}>
              {plans.map((item) => {
                const active = item.id === planId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPlanId(item.id)}
                    style={{
                      textAlign: "left",
                      display: "grid",
                      gap: 4,
                      padding: 14,
                      borderRadius: 11,
                      cursor: "pointer",
                      color: "var(--foreground)",
                      background: active ? "rgba(59,171,157,.14)" : "rgba(255,255,255,.03)",
                      border: active ? "1px solid #39b9b2" : "1px solid var(--border)",
                    }}
                  >
                    <strong style={{ fontSize: 13 }}>{item.name}</strong>
                    <span style={{ fontSize: 20, fontWeight: 700 }}>
                      ${item.price}
                      <small style={{ fontSize: 11, fontWeight: 400, color: "var(--muted)" }}> /month</small>
                    </span>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>{item.seats}</span>
                    <span style={{ fontSize: 11, color: "var(--muted)" }}>{item.note}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} noValidate style={{ display: "grid", gap: 14 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
                <label style={labelStyle}>
                  ORGANIZATION NAME
                  <input className="auth-input" style={inputStyle} value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Acme Mining Ltd" autoComplete="organization" />
                </label>
                <label style={labelStyle}>
                  BILLING EMAIL
                  <input className="auth-input" style={inputStyle} type="email" value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} placeholder="billing@company.com" autoComplete="email" />
                </label>
              </div>

              <label style={labelStyle}>
                NAME ON CARD
                <input className="auth-input" style={inputStyle} value={cardName} onChange={(e) => setCardName(e.target.value)} placeholder="Full name" autoComplete="cc-name" />
              </label>

              <label style={labelStyle}>
                <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  CARD NUMBER
                  <span
                    aria-label="Visa"
                    style={{
                      padding: "2px 9px",
                      borderRadius: 5,
                      fontSize: 12,
                      fontWeight: 800,
                      fontStyle: "italic",
                      letterSpacing: 0.5,
                      color: "#fff",
                      background: "#1a3fa8",
                      opacity: digits.startsWith("4") || digits === "" ? 1 : 0.4,
                    }}
                  >
                    VISA
                  </span>
                </span>
                <input
                  className="auth-input"
                  style={inputStyle}
                  inputMode="numeric"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                  placeholder="4242 4242 4242 4242"
                  autoComplete="cc-number"
                />
              </label>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <label style={labelStyle}>
                  EXPIRY
                  <input className="auth-input" style={inputStyle} inputMode="numeric" value={expiry} onChange={(e) => setExpiry(formatExpiry(e.target.value))} placeholder="MM/YY" autoComplete="cc-exp" />
                </label>
                <label style={labelStyle}>
                  SECURITY CODE
                  <input className="auth-input" style={inputStyle} inputMode="numeric" value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, "").slice(0, 3))} placeholder="123" autoComplete="cc-csc" />
                </label>
              </div>

              <p style={{ margin: 0, fontSize: 10.5, color: "var(--muted)" }}>
                For the demo, use the test number 4242 4242 4242 4242 with any future date.
              </p>

              {error && (
                <div className="inline-error" role="alert" style={{ padding: "10px 12px", borderRadius: 8, fontSize: 11.5, lineHeight: 1.45 }}>
                  {error}
                </div>
              )}

              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <button className="primary-button" type="submit" style={{ padding: "13px 22px", fontSize: 12 }}>
                  Pay ${plan.price} (demo)
                </button>
                <button type="button" className="secondary-button" onClick={onBack} style={{ padding: "12px 18px", fontSize: 11 }}>
                  Return to landing page
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
