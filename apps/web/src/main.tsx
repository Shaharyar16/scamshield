import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
// Self-hosted fonts (Bitter 700/800/900, Fira Sans 400/500/600), latin + latin-ext only. See styles/fonts.css.
import "./styles/fonts.css";
import "./styles/tokens.css";
import "./styles/components.css";
import "./styles/app.css";
import "./styles/urdu.css";
import { router } from "./router";
import { applyTextParam, applyTextSize, readSettings } from "./lib/settings";
import { applyLangParam } from "./i18n/lang";
import { registerServiceWorker } from "./lib/pwa";

// Large text (privacy settings): index.html sets it before paint; this keeps it in sync and applies ?text=.
applyTextSize(readSettings().largeText);
applyTextParam();
// UI language (English default, Urdu = RTL): ?lang=ur|en once, else the saved choice.
applyLangParam();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);

// PWA (PLAN 9.5): production only, after load, never blocks or breaks the app. Dev has no service worker.
if (import.meta.env.PROD) registerServiceWorker();
