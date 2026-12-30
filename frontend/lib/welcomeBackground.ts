import type { CSSProperties } from "react";

/**
 * The background shared by the landing page and the sign-in, sign-up and login screens.
 * Teal throughout. Change it here and every screen updates together.
 */
export const WELCOME_BACKGROUND: CSSProperties = {
  backgroundColor: "#04141c",
  backgroundImage: [
    // Teal light behind the globe
    "radial-gradient(ellipse at 50% 45%, rgba(63,224,208,0.16) 0%, rgba(63,224,208,0) 50%)",
    // Darkens the edges so text stays readable
    "linear-gradient(180deg, rgba(4,20,28,0.35) 0%, rgba(4,20,28,0.6) 55%, rgba(4,20,28,0.96) 100%)",
    "url(/welcome/hero-composite.jpg)",
    "url(/welcome/hero-moss.jpg)",
  ].join(", "),
  backgroundSize: "cover",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
};