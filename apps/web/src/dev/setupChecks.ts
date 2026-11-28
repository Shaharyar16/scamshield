// Dev-only setup checks (Phase 0 verification). Run from the browser console / DevTools MCP:
//   (await import('/src/dev/setupChecks.ts')).runSetupChecks()
// Every text sent here is invented and already masked.
import { getFirestore, addDoc, collection, serverTimestamp } from "firebase/firestore";
import { app, auth, ready, adapters, onDeviceStatus, CLOUD_MODEL_DEEP } from "../lib/firebase";
import { secondOpinionSchema, parseJson } from "@scamshield/core";

export async function runSetupChecks() {
  const out: Record<string, unknown> = {};
  await ready;
  out.auth = auth.currentUser ? { uid: auth.currentUser.uid, anonymous: auth.currentUser.isAnonymous } : "not signed in";
  out.onDevice = await onDeviceStatus();

  const t0 = performance.now();
  try {
    const res = await adapters.runCloud(
      "Masked message: 'Congratulations [PERSON_1]! You won Rs 50,000 in the BISP lucky draw. Send Rs 500 fee to [PHONE_1] to claim.' Explain in one sentence why this is a scam. Reply as JSON.",
      secondOpinionSchema,
    );
    out.cloud = { ok: true, model: CLOUD_MODEL_DEEP, ms: Math.round(performance.now() - t0), json: parseJson(res.text) };
  } catch (e) {
    out.cloud = { ok: false, error: String((e as Error).message ?? e) };
  }

  const db = getFirestore(app);
  const base = { category: "fake_prize", site: "web", language: "en", createdAt: serverTimestamp(), uid: auth.currentUser?.uid };
  try {
    const ref = await addDoc(collection(db, "reports"), { ...base, maskedText: "You won Rs 50,000. Send fee to [PHONE_1]." });
    out.rulesValidWrite = { ok: true, id: ref.id };
  } catch (e) {
    out.rulesValidWrite = { ok: false, error: String((e as Error).message ?? e) };
  }
  try {
    await addDoc(collection(db, "reports"), { ...base, maskedText: "Send fee to 03110000482 now" });
    out.rulesUnmaskedRejected = false;
  } catch {
    out.rulesUnmaskedRejected = true;
  }
  return out;
}
