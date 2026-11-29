// Fails (exit 1) if apps/android/core/src/test/resources/parity/golden.json is stale, i.e. packages/core or the
// fixtures changed without regenerating the golden. Run from anywhere:  node apps/android/tools/check-parity.mjs
// Then run the Kotlin side:  apps/android/gradlew.bat :core:test  (ParityTest replays the golden).
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", resolve(here, "parity-golden.ts"), "--check"], { stdio: "inherit" });
process.exit(r.status ?? 1);
