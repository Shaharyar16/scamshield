import { ShieldIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Tier 2: docs/design/08-privacy.html.
export default function PrivacyPage() {
  return (
    <PlaceholderPage
      title="Your chats stay on your laptop. Here’s exactly what doesn’t."
      sub="ScamShield is built so the private part happens on your device. The cloud only sees what you allow, and never anything that identifies a person."
      icon={<ShieldIcon />}
      emptyTitle="Your privacy choices"
      emptyBody="This page lists what stays on your laptop, what is sent only when needed, and what is never sent, with switches to change how ScamShield uses the cloud."
    />
  );
}
