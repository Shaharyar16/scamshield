import { describe, expect, it } from "vitest";
import { ALERT_DOC_KEYS, buildFamilyAlert, generateJoinCode, normalizeJoinCode, type CheckResult } from "@scamshield/core";
import fixtures from "../../../../packages/core/test/fixtures/messages.json";
import {
  CODE_TTL_MS,
  alertDoc,
  alertFrom,
  checkCode,
  familyFrom,
  familyView,
  joinCodeDoc,
  joinUpdate,
  linkedLaptops,
  newFamilyDoc,
  removeMemberUpdate,
  type FamilyDoc,
} from "./familyDocs";

// Fake field values that the simulator below understands, applied the way Firestore applies them.
type FV = { op: "union" | "remove" | "delete" | "ts"; v?: unknown[] };
const fv = {
  arrayUnion: (...v: unknown[]): FV => ({ op: "union", v }),
  arrayRemove: (...v: unknown[]): FV => ({ op: "remove", v }),
  deleteField: (): FV => ({ op: "delete" }),
  serverTimestamp: (): FV => ({ op: "ts" }),
};
const ts = (ms: number) => ({ ms });

interface Fam {
  name: string;
  ownerUid: string;
  members: string[];
  labels: Record<string, string>;
  createdAt: unknown;
  lastJoinCode?: string;
}

/** Apply an updateDoc() payload (dotted paths + field values) to a doc. */
function apply(before: Fam, update: Record<string, unknown>): Fam {
  const after: Fam = structuredClone(before);
  for (const [path, val] of Object.entries(update)) {
    const v = val as FV;
    if (path.startsWith("labels.")) {
      const k = path.slice(7);
      if (v && typeof v === "object" && v.op === "delete") delete after.labels[k];
      else after.labels[k] = val as string;
    } else if (path === "members" && v?.op === "union") {
      for (const x of v.v ?? []) if (!after.members.includes(x as string)) after.members.push(x as string);
    } else if (path === "members" && v?.op === "remove") {
      after.members = after.members.filter((m) => !(v.v ?? []).includes(m));
    } else (after as unknown as Record<string, unknown>)[path] = val;
  }
  return after;
}

const changed = (a: Fam, b: Fam) =>
  (["name", "ownerUid", "members", "labels", "createdAt", "lastJoinCode"] as const).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

// The deployed rules' transitions, transcribed (firestore.rules: isSelfJoin, isSelfLeave, isOwnerEdit).
function rulesSelfJoin(before: Fam, after: Fam, uid: string, code: { familyId: string; expiresAt: number; createdBy: string }, fid: string, now: number) {
  const added = Object.keys(after.labels).filter((k) => !(k in before.labels));
  const changedLabels = Object.keys(before.labels).filter((k) => k in after.labels && after.labels[k] !== before.labels[k]);
  const removed = Object.keys(before.labels).filter((k) => !(k in after.labels));
  return (
    !before.members.includes(uid) &&
    changed(before, after).every((k) => ["members", "labels", "lastJoinCode"].includes(k)) &&
    JSON.stringify(after.members) === JSON.stringify([...before.members, uid]) &&
    JSON.stringify(added) === JSON.stringify([uid]) &&
    changedLabels.length === 0 &&
    removed.length === 0 &&
    !!after.lastJoinCode &&
    /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(after.lastJoinCode) &&
    code.familyId === fid &&
    code.expiresAt > now &&
    before.members.includes(code.createdBy)
  );
}
function rulesOwnerEdit(before: Fam, after: Fam, uid: string) {
  const removedMembers = before.members.filter((m) => !after.members.includes(m));
  const removedLabels = Object.keys(before.labels).filter((k) => !(k in after.labels));
  return (
    uid === before.ownerUid &&
    changed(before, after).every((k) => ["name", "members", "labels"].includes(k)) &&
    after.members.every((m) => before.members.includes(m)) &&
    after.members.includes(before.ownerUid) &&
    removedLabels.every((k) => removedMembers.includes(k))
  );
}
function rulesSelfLeave(before: Fam, after: Fam, uid: string) {
  return (
    before.members.includes(uid) &&
    uid !== before.ownerUid &&
    changed(before, after).every((k) => ["members", "labels"].includes(k)) &&
    after.members.length === before.members.length - 1 &&
    !after.members.includes(uid) &&
    Object.keys(before.labels).filter((k) => !(k in after.labels)).every((k) => k === uid)
  );
}

const OWNER = "googleOwnerUid1";
const DEVICE = "anonDeviceUid22";
const NOW = 1_800_000_000_000;

describe("family doc builders follow the deployed rules", () => {
  it("create: owner only, members == [uid], empty labels, server time", () => {
    const d = newFamilyDoc(OWNER, "  Khan   family ", fv);
    expect(d).toEqual({ name: "Khan family", ownerUid: OWNER, members: [OWNER], labels: {}, createdAt: { op: "ts" } });
    expect(Object.keys(d)).not.toContain("lastJoinCode");
    expect(() => newFamilyDoc(OWNER, "   ", fv)).toThrow();
    expect(() => newFamilyDoc(OWNER, "x".repeat(41), fv)).toThrow();
  });

  it("join code: exactly 4 keys, expires within 24 h", () => {
    const c = joinCodeDoc("fam1", "Khan family", OWNER, NOW, ts);
    expect(Object.keys(c).sort()).toEqual(["createdBy", "expiresAt", "familyId", "familyName"]);
    expect(c.expiresAt.ms).toBeGreaterThan(NOW);
    expect(c.expiresAt.ms).toBeLessThanOrEqual(NOW + 24 * 3_600_000);
    expect(CODE_TTL_MS).toBeLessThan(24 * 3_600_000);
    expect(normalizeJoinCode(generateJoinCode())).not.toBeNull();
  });

  const base: Fam = { name: "Khan family", ownerUid: OWNER, members: [OWNER], labels: {}, createdAt: "t0" };
  const code = { familyId: "fam1", expiresAt: NOW + 3_600_000, createdBy: OWNER };

  it("self-join is one update the rules accept", () => {
    const after = apply(base, joinUpdate(DEVICE, "Ammi's laptop", "k7q-4mp", fv));
    expect(after.members).toEqual([OWNER, DEVICE]);
    expect(after.labels).toEqual({ [DEVICE]: "Ammi's laptop" });
    expect(after.lastJoinCode).toBe("K7Q4MP");
    expect(rulesSelfJoin(base, after, DEVICE, code, "fam1", NOW)).toBe(true);
    // An expired or foreign code is refused by the same rule.
    expect(rulesSelfJoin(base, after, DEVICE, { ...code, expiresAt: NOW - 1 }, "fam1", NOW)).toBe(false);
    expect(rulesSelfJoin(base, after, DEVICE, { ...code, familyId: "other" }, "fam1", NOW)).toBe(false);
  });

  it("self-join refuses bad labels and codes before writing", () => {
    expect(() => joinUpdate(DEVICE, "", "K7Q4MP", fv)).toThrow();
    expect(() => joinUpdate(DEVICE, "Call 0321 0000917 laptop", "K7Q4MP", fv)).toThrow();
    expect(() => joinUpdate(DEVICE, "x".repeat(31), "K7Q4MP", fv)).toThrow();
    expect(() => joinUpdate(DEVICE, "Ammi", "K7Q4M0", fv)).toThrow();
    expect(() => joinUpdate("bad.uid", "Ammi", "K7Q4MP", fv)).toThrow();
  });

  it("owner removes a laptop; the laptop can leave by itself", () => {
    const joined = apply(base, joinUpdate(DEVICE, "Ammi's laptop", "K7Q4MP", fv));
    const removed = apply(joined, removeMemberUpdate(DEVICE, fv));
    expect(removed.members).toEqual([OWNER]);
    expect(removed.labels).toEqual({});
    expect(rulesOwnerEdit(joined, removed, OWNER)).toBe(true);
    expect(rulesSelfLeave(joined, removed, DEVICE)).toBe(true);
    // The owner can't leave this way, and a member can't remove someone else.
    expect(rulesSelfLeave(joined, apply(joined, removeMemberUpdate(OWNER, fv)), OWNER)).toBe(false);
    expect(rulesOwnerEdit(joined, removed, DEVICE)).toBe(false);
  });
});

describe("alerts", () => {
  const S04 = (fixtures as Array<{ id: string; text: string; pii?: string[] }>).find((f) => f.id === "s04")!;
  const result: Pick<CheckResult, "verdict" | "category" | "source"> = { verdict: "scam", category: "family_emergency", source: "on-device" };

  it("alert doc has exactly the rule keys and no PII", () => {
    const fields = buildFamilyAlert(S04.text, result, ["Bilal"], { site: "web", deviceLabel: "Ammi's laptop" })!;
    const d = alertDoc(fields, DEVICE, NOW - 2000, fv, ts);
    expect(Object.keys(d).sort()).toEqual([...ALERT_DOC_KEYS].sort());
    const json = JSON.stringify(d).replace(/[\s-]/g, "");
    for (const p of S04.pii ?? []) expect(json).not.toContain(p.replace(/[\s-]/g, ""));
    expect(d.action).toBe("flagged");
    expect(d.uid).toBe(DEVICE);
  });

  it("refuses an unmasked snippet", () => {
    expect(() =>
      alertDoc({ category: "fake_prize", maskedSnippet: "call 0321 0000917", deviceLabel: "A", site: "web", action: "flagged", source: "rules" }, DEVICE, NOW, fv, ts),
    ).toThrow();
  });

  it("safe verdicts make no alert", () => {
    expect(buildFamilyAlert("ok see you at 5", { verdict: "safe", category: "none", source: "rules" }, [], { site: "web", deviceLabel: "A" })).toBeNull();
  });

  it("reads alert docs tolerantly", () => {
    const a = alertFrom("a1", { category: "fake_prize", maskedSnippet: "x", deviceLabel: "Ammi", site: "whatsapp", action: "blocked", source: "on-device", uid: "u", text: "ignored" }, 5, 6);
    expect(a).toMatchObject({ id: "a1", caughtAtMs: 5, createdAtMs: 6, site: "whatsapp" });
    expect(alertFrom("a2", { category: "nope", maskedSnippet: "x", deviceLabel: "A" }, 1, 1)).toBeNull();
  });
});

describe("view logic", () => {
  const fam: FamilyDoc = { name: "Khan family", ownerUid: OWNER, members: [OWNER, DEVICE], labels: { [DEVICE]: "Ammi's laptop" }, createdAtMs: 0 };
  const v = (o: Partial<Parameters<typeof familyView>[0]>) =>
    familyView({ authReady: true, isGoogle: false, uid: DEVICE, family: null, familyLoaded: true, error: false, ...o });

  it("picks the right screen", () => {
    expect(v({ authReady: false })).toBe("loading");
    expect(v({ familyLoaded: false })).toBe("loading");
    expect(v({})).toBe("signed-out");
    expect(v({ isGoogle: true, uid: OWNER })).toBe("create");
    expect(v({ isGoogle: true, uid: OWNER, family: fam })).toBe("guardian");
    expect(v({ family: fam })).toBe("device");
    expect(v({ error: true })).toBe("error");
  });

  it("lists linked laptops without the owner", () => {
    expect(linkedLaptops(fam)).toEqual([{ uid: DEVICE, label: "Ammi's laptop" }]);
    expect(familyFrom({ name: "X", ownerUid: OWNER, members: [OWNER], labels: { a: 1 } }, 0)?.labels).toEqual({});
  });

  it("checks codes before consent", () => {
    expect(checkCode(null, NOW)).toBe("bad_code");
    expect(checkCode({ familyId: "f", familyName: "n", createdBy: OWNER, expiresAtMs: NOW - 1 }, NOW)).toBe("expired");
    expect(checkCode({ familyId: "f", familyName: "n", createdBy: OWNER, expiresAtMs: NOW + 1 }, NOW)).toBeNull();
  });
});
