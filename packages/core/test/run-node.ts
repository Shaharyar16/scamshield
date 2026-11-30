// Plain-Node runner: node --experimental-strip-types --no-warnings test/run-node.ts
// Imports every test file (which queue their cases), then runs them. Vitest uses the same files directly.
import { runQueued } from "./harness.ts";
import "./heuristics.test.ts";
import "./spoken.test.ts";
import "./names.test.ts";
import "./redact.test.ts";
import "./prompts.test.ts";
import "./router.test.ts";
import "./privacy.test.ts";
import "./accuracy.test.ts";
import "./labels.test.ts";
import "./links.test.ts";
import "./screenshot.test.ts";
import "./practice.test.ts";
import "./family.test.ts";
import "./report.test.ts";
import "./fixes.test.ts";
import "./qa2.test.ts";
import "./qa3.test.ts";
import "./qa4.test.ts";
import "./speed.test.ts";
import "./i18n.test.ts";
import "./practice.ur.test.ts";
import "./redteam.test.ts";
import "./learned.test.ts";
import "./askFamily.test.ts";
import "./scamWave.test.ts";
import "./urduReply.test.ts";
import "./weakSignals.test.ts";

const failed = await runQueued();
if (failed) process.exitCode = 1;
