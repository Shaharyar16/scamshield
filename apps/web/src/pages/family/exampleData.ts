// Invented sample data for the clearly labelled example dashboard (shipped, QA1-P1-11) and the dev previews.
// No real people, numbers or messages: snippets are already masked, codes are not real join codes.
import type { FamilyAlert, FamilyDoc, JoinCodeInfo } from "../../lib/familyDocs";

export const EXAMPLE_OWNER = "example-owner";
const AMMI = "example-ammi";
const ABBU = "example-abbu";
const MIN = 60_000;

export const EXAMPLE_FAMILY: FamilyDoc = {
  name: "Khan family",
  ownerUid: EXAMPLE_OWNER,
  members: [EXAMPLE_OWNER, AMMI, ABBU],
  labels: { [AMMI]: "Ammi’s laptop", [ABBU]: "Abbu’s laptop" },
  createdAtMs: 0,
};

export function exampleAlerts(now: number): FamilyAlert[] {
  const a = (id: string, mins: number, x: Partial<FamilyAlert>): FamilyAlert => ({
    id,
    category: "fake_prize",
    maskedSnippet: "",
    deviceLabel: "Ammi’s laptop",
    site: "whatsapp",
    action: "blocked",
    source: "on-device",
    uid: AMMI,
    caughtAtMs: now - mins * MIN,
    createdAtMs: now - mins * MIN,
    ...x,
  });
  return [
    a("ex1", 18, { maskedSnippet: "Mubarak ho! Aap ka number BISP qurandazi mein Rs 50,000 jeet gaya hai. CNIC aur 6-digit code reply karein…" }),
    a("ex2", 26 * 60, {
      category: "family_emergency",
      maskedSnippet: "Abbu main [PERSON_1], mera naya number hai ye. Accident ho gaya hai, foran Rs 40,000 bhej dein [PHONE_1]…",
      deviceLabel: "Abbu’s laptop",
      uid: ABBU,
      source: "cloud",
    }),
    a("ex3", 3 * 24 * 60, {
      category: "account_blocked",
      maskedSnippet: "Dear customer, your mobile wallet account will be BLOCKED in 2 hours. Update now: [link: wallet-verify-pk.top/…]",
      site: "gmail",
    }),
  ];
}

/** Shown as the example code. It is not a real join code (one that exists would only work for 24 h anyway). */
export const EXAMPLE_CODE = "K7Q4MP";

export const EXAMPLE_CODE_INFO: JoinCodeInfo = {
  familyId: "example",
  familyName: "Khan family",
  createdBy: EXAMPLE_OWNER,
  expiresAtMs: Date.now() + 20 * 3_600_000,
};
