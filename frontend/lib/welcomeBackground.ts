import type { CSSProperties } from "react";

/**
 * The background shared by the landing page and the sign-in, sign-up and login screens.
 * Change it here and every screen updates together.
 */
export const WELCOME_BACKGROUND: CSSProperties = {
  backgroundColor: "#050b07",
  backgroundImage: [
    // Lime light behind the sprout
    "radial-gradient(ellipse at 78% 62%, rgba(212,243,106,0.18) 0%, rgba(212,243,106,0) 45%)",
    // Darkens the edges so text stays readable
    "linear-gradient(180deg, rgba(5,11,7,0.4) 0%, rgba(5,11,7,0.6) 55%, rgba(5,11,7,0.96) 100%)",
    // Soil and Earth composite, then the moss photo as a fallback
    "url(/welcome/hero-composite.jpg)",
    "url(/welcome/hero-moss.jpg)",
  ].join(", "),
  backgroundSize: "cover",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
};