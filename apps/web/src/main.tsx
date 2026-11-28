import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
// Self-hosted fonts (Bitter 700/800/900, Fira Sans 400/500/600), latin + latin-ext only. See styles/fonts.css.
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/app.css";
import { router } from "./router";
import { applyTextSize, readSettings } from "./lib/settings";

// Larger text (privacy settings) applies before first paint.
applyTextSize(readSettings().largeText);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
