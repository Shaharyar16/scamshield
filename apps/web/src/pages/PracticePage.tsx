import { PracticeIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Tier 3: on-device practice rounds (docs/features/practice.md).
export default function PracticePage() {
  return (
    <PlaceholderPage
      title="Spot the scam"
      sub="Practise with made-up messages. Gemini Nano writes them on this laptop, so it works offline."
      icon={<PracticeIcon />}
      emptyTitle="Practice rounds will appear here"
      emptyBody="You’ll see one message at a time, decide whether it’s a scam, and then see which words gave it away."
    />
  );
}
