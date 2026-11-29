import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
// Self-hosted fonts (Bitter 700/800/900, Fira Sans 400/500/600), latin + latin-ext only. See styles/fonts.css.
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/app.css";
import { router } from "./router";
import { applyTextParam, applyTextSize, readSettings } from "./lib/settings";

// Large text (privacy settings): index.html sets it before paint; this keeps it in sync and applies ?text=.
applyTextSize(readSettings().largeText);
applyTextParam();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
