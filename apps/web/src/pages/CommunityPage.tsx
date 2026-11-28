import { ChartIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Tier 2: Firestore-backed board of masked reports (docs/design/07-community.html).
export default function CommunityPage() {
  return (
    <PlaceholderPage
      title="Scams going around this week"
      sub="Shared by ScamShield users with names, numbers and links masked. Show this to your parents."
      icon={<ChartIcon />}
      emptyTitle="No reports to show yet"
      emptyBody="This board lists the scams people report most, with a masked example of each, how often it was reported and where they arrive."
    />
  );
}
