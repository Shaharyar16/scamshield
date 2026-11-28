import { Button } from "../components/Button";
import { InboxIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Tier 2: local-only (IndexedDB) list of past checks.
export default function HistoryPage() {
  return (
    <PlaceholderPage
      title="Your past checks"
      sub="Kept only in this browser. Nobody else can see them."
      icon={<InboxIcon />}
      emptyTitle="No checks yet"
      emptyBody="Every message you check is listed here with its verdict and where it was checked. You can delete them all at any time."
      actions={<Button to="/check" size="sm">Check a message</Button>}
    />
  );
}
