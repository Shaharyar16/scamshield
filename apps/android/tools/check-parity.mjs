// Fails (exit 1) if any Kotlin parity golden in apps/android/core/src/test/resources/parity/ is stale, i.e.
// packages/core or the fixtures changed without regenerating it. Run from anywhere:  node apps/android/tools/check-parity.mjs
// Then run the Kotlin side:  apps/android/gradlew.bat :core:test  (ParityTest, ScreenshotParityTest,
// CommunityParityTest, I18nParityTest, SpokenParityTest, AskFamilyParityTest, ScamWaveParityTest and LearnedParityTest replay the goldens;
// learned-golden.ts also checks the copy of the learned model the phone loads).
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
let status = 0;
for (const script of ["parity-golden.ts", "screenshot-golden.ts", "community-golden.ts", "i18n-golden.ts", "spoken-golden.ts", "askfamily-golden.ts", "scamwave-golden.ts", "learned-golden.ts"]) {
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--no-warnings", resolve(here, script), "--check"], { stdio: "inherit" });
  if (r.status !== 0) status = r.status ?? 1;
}
process.exit(status);
