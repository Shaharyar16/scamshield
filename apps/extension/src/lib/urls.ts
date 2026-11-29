// Links from extension pages to the hosted web app. VITE_WEB_URL overrides; dev builds use the local dev server.

const DEV = import.meta.env.MODE === "development";
export const WEB_BASE = ((import.meta.env.VITE_WEB_URL as string | undefined) ?? (DEV ? "http://localhost:5173" : "https://scamshield-drgth.web.app")).replace(/\/$/, "");
export const WEB_CHECK_URL = `${WEB_BASE}/check`;
export const WEB_PRIVACY_URL = `${WEB_BASE}/privacy`;
/** Practice chat with invented messages (QA2-P1-06): try the extension without WhatsApp. */
export const PRACTICE_CHAT_URL = `${WEB_BASE}/try/chat.html`;
export const WHATSAPP_URL = "https://web.whatsapp.com/";
export const WELCOME_PATH = "src/welcome/index.html";
/** "Scams this week" board (scam-wave.md: the popup banner's link). */
export const WEB_COMMUNITY_URL = `${WEB_BASE}/community`;
