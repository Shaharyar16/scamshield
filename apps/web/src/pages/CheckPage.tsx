import { InboxIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Built in Phase 2 per docs/features/check-message.md.
export default function CheckPage() {
  return (
    <PlaceholderPage
      title="Check a message"
      sub="Paste a message you got and see if it’s a scam. It’s checked on this laptop first."
      icon={<InboxIcon />}
      emptyTitle="Your result will appear here"
      emptyBody="Paste a message and ScamShield will underline the words that look wrong, number each warning sign and tell you one thing to do next."
    />
  );
}
