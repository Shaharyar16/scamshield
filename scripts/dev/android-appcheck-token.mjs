// Registers an App Check debug token for the ScamShield Android app and writes it to
// apps/android/appcheck-debug.properties (gitignored). Uses the local Firebase CLI login.
// Usage: node scripts/dev/android-appcheck-token.mjs [displayName]
//        node scripts/dev/android-appcheck-token.mjs --app <androidAppId> [displayName]
//          (registers the EXISTING token from appcheck-debug.properties for another app id, e.g. the lite flavor)
// Never commit the token. Revoke it after judging (console → App Check → Android app → Manage debug tokens).
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { homedir } from "node:os";

const PROJECT = "scamshield-drgth";
const argv = process.argv.slice(2);
const appIdx = argv.indexOf("--app");
const APP_ID = appIdx >= 0 ? argv.splice(appIdx, 2)[1] : "1:329928957735:android:59fa62f0b40d8f9bc7d302";
const reuse = appIdx >= 0;
const OUT = "apps/android/appcheck-debug.properties";
const displayName = argv[0] ?? "android-sideload-judging (revoke after judging)";

if (existsSync(OUT) && !reuse) {
  console.log(`${OUT} already exists; not creating another token. Use --app <id> to register it for another app.`);
  process.exit(0);
}
if (reuse && !existsSync(OUT)) throw new Error(`--app needs ${OUT} (run without --app first).`);

// The Firebase CLI's public OAuth client (same one `firebase login` uses).
const npmRoot = join(process.env.APPDATA ?? "", "npm", "node_modules");
const require = createRequire(join(npmRoot, "firebase-tools", "package.json"));
const api = require("./lib/api.js");
const clientId = typeof api.clientId === "function" ? api.clientId() : api.clientId;
const clientSecret = typeof api.clientSecret === "function" ? api.clientSecret() : api.clientSecret;

const store = JSON.parse(readFileSync(join(homedir(), ".config", "configstore", "firebase-tools.json"), "utf8"));
const refreshToken = store.tokens?.refresh_token;
if (!refreshToken) throw new Error("Not logged in to the Firebase CLI (firebase login).");

const tok = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret }),
}).then((r) => r.json());
if (!tok.access_token) throw new Error("Token exchange failed: " + JSON.stringify(tok.error ?? tok));

const token = reuse ? /APPCHECK_DEBUG_TOKEN=(\S+)/.exec(readFileSync(OUT, "utf8"))[1] : randomUUID();
const res = await fetch(`https://firebaseappcheck.googleapis.com/v1/projects/${PROJECT}/apps/${APP_ID}/debugTokens`, {
  method: "POST",
  headers: { authorization: `Bearer ${tok.access_token}`, "content-type": "application/json", "x-goog-user-project": PROJECT },
  body: JSON.stringify({ displayName, token }),
});
const body = await res.json();
if (!res.ok) throw new Error(`App Check API ${res.status}: ${JSON.stringify(body.error ?? body)}`);

writeFileSync(OUT, `# Gitignored. App Check debug token for sideloaded/emulator builds.\nAPPCHECK_DEBUG_TOKEN=${token}\n`);
console.log(`Registered debug token "${body.displayName}" (${body.name.split("/").pop()}) and wrote ${OUT}.`);
