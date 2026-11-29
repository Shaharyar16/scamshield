// "Try an example" messages. All invented (from packages/core/test/fixtures/messages.json, ids noted);
// every 7+ digit number has a 0000 block. The messages stay in English in the Urdu UI (they are sample inputs);
// only the button labels are translated (exampleLabelKey).
import type { StringKey } from "../i18n/strings";

export interface Example {
  id: string;
  label: string;
  text: string;
}

export const EXAMPLES: Example[] = [
  {
    id: "s01",
    label: "BISP prize",
    text: "Congratulations! Your number has won Rs 50,000 in the BISP lucky draw. Send your CNIC number and the 6-digit code we just sent you before 6 PM today to claim it.",
  },
  {
    id: "s03",
    label: "Account blocked",
    text: "Dear customer, your mobile wallet account will be BLOCKED in 2 hours due to incomplete biometric verification. Update now: wallet-verify-pk.top/update and enter your 4-digit PIN to keep your account active.",
  },
  {
    id: "s04",
    label: "Family emergency",
    text: "Ammi, it's me Bilal. My phone fell in water, this is my new number 0321 0000917. I'm at the hospital, please send Rs 35,000 to 0110 0000 4455 urgently. Don't call, I can't talk right now.",
  },
  {
    id: "s06",
    label: "Courier fee",
    text: "Your parcel is held at customs. Pay Rs 1,450 within 24 hours to release it or it will be returned to sender. Pay here: tcs-delivery-pk.online/pay",
  },
  {
    id: "dinner",
    label: "Ordinary message",
    text: "Salam beta, dinner is at Khala's house tonight at 8. Please pick up the sweets from the bakery on your way.",
  },
];

const LABEL_KEY: Record<string, StringKey> = {
  s01: "example.bisp",
  s03: "example.blocked",
  s04: "example.family",
  s06: "example.courier",
  dinner: "example.ordinary",
  ordinary: "example.ordinary",
};

/** Button label key for an example id (falls back to the ordinary-message label). */
export function exampleLabelKey(id: string): StringKey {
  return LABEL_KEY[id] ?? "example.ordinary";
}
