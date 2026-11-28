import { PeopleIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Tier 3: family circle with masked alerts.
export default function FamilyPage() {
  return (
    <PlaceholderPage
      title="Family circle"
      sub="Link a parent’s laptop to yours. When ScamShield stops a scam there, you get a short alert here."
      icon={<PeopleIcon />}
      emptyTitle="No family members linked yet"
      emptyBody="Alerts show only the kind of scam, the time and a masked snippet. Never the chat itself."
    />
  );
}
