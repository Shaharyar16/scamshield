// Minimal welcome tab (opened on install). The designed 3-step onboarding comes in its own task.
// Its job right now: give the user a click that starts the Gemini Nano download (needs user activation).

import "../lib/base.css";
import { onDeviceStatus, startModelDownload } from "../lib/model.ts";

const root = document.getElementById("root") as HTMLElement;
root.innerHTML = `
  <main style="max-width:560px;margin:48px auto;padding:0 16px;display:grid;gap:14px">
    <h1>ScamShield is ready to help</h1>
    <p>It checks new WhatsApp Web and Gmail messages for scams on this laptop with Gemini Nano.</p>
    <p id="status" role="status">Checking the on-device model...</p>
    <p><button id="download" type="button" hidden>Download Gemini Nano</button></p>
  </main>`;

const status = document.getElementById("status") as HTMLElement;
const btn = document.getElementById("download") as HTMLButtonElement;

async function show() {
  const s = await onDeviceStatus();
  status.textContent =
    s === "available" ? "The on-device model is ready." : s === "unavailable" ? "Gemini Nano isn't available on this laptop. Checks will use the cloud with personal details masked." : "The on-device model isn't downloaded yet.";
  btn.hidden = s !== "downloadable" && s !== "downloading";
}

btn.addEventListener("click", async () => {
  btn.disabled = true;
  try {
    await startModelDownload((p) => (status.textContent = `Downloading: ${Math.round(p * 100)}%`));
  } catch (e) {
    status.textContent = `Download didn't start: ${e instanceof Error ? e.message : String(e)}`;
  }
  btn.disabled = false;
  await show();
});

void show();
