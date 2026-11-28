// Placeholder entry. Claude Code builds the real app (routes, pages, components) per CLAUDE.md and docs/PLAN.md.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/bitter/700.css";
import "@fontsource/bitter/800.css";
import "@fontsource/bitter/900.css";
import "@fontsource/fira-sans/400.css";
import "@fontsource/fira-sans/500.css";
import "@fontsource/fira-sans/600.css";
import "./styles/tokens.css";

function App() {
  return (
    <main style={{ padding: 48 }}>
      <h1>ScamShield</h1>
      <p>Starter is running. Build the pages from docs/design.</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
