import { GaugeIcon } from "../components/Icons";
import { ModelStatusChip } from "../components/ModelStatusChip";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Tier 2: live log of recent checks for judges.
export default function UnderTheHoodPage() {
  return (
    <PlaceholderPage
      title="Under the hood"
      sub="How each check ran: which stage it reached, on this laptop or in the cloud, how long it took, and exactly what was sent."
      icon={<GaugeIcon />}
      emptyTitle="No checks in this session yet"
      emptyBody="Check a message and each step will show up here, with the masked text that left the laptop, if any."
    >
      <div className="uth-status">
        <span>On-device model on this browser</span>
        <ModelStatusChip />
      </div>
    </PlaceholderPage>
  );
}
