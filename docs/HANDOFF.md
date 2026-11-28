# Handoff

_Rewrite this whole file at the end of every session (and when context gets long). Keep it under 60 lines._

**Last updated:** 2026-11-29 02:50 PKT by: starter (claude.ai)

## Current task
Phase 0 — setup (see docs/PLAN.md).

## State
- Starter files in place: CLAUDE.md, PLAN, PROGRESS, design references, subagent definitions.
- `packages/core` engine written and passing its tests (heuristics, masking, router, privacy invariant test).
- `apps/web` and `apps/extension` are skeletons only. `apps/web/src/lib/firebase.ts` has an UNVERIFIED draft of the hybrid adapters.
- Not yet done: repo, install, Firebase project, module docs, feature specs.

## Half-done work
None.

## Next step
Paste docs/prompts/START.md into Claude Code: pre-flight check, setup, then the autonomous build (context docs first).

## Open problems / risks
- firebase/ai hybrid API names in firebase.ts must be verified against current docs.
- Prompt API availability inside the extension's offscreen document is unverified.
- Gemini Nano may not be downloaded in the Chrome instance the DevTools MCP controls.
