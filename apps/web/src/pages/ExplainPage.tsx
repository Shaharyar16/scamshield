import { Link } from "react-router";
import { Button } from "../components/Button";
import { BackIcon, CloudIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

// Placeholder. Built in Phase 2 per docs/features/second-opinion.md.
export default function ExplainPage() {
  return (
    <PlaceholderPage
      eyebrow={
        <Link to="/check" className="back-link">
          <BackIcon width={14} height={14} /> Back to the verdict
        </Link>
      }
      title="What we sent for a second opinion"
      sub="Your laptop removes everything that could identify you or the people in the message before asking Gemini in the cloud."
      icon={<CloudIcon />}
      emptyTitle="No message checked yet"
      emptyBody="After you check a message, this page shows what stayed on your laptop, the masked version Gemini saw, and its explanation with the real names put back in."
      actions={<Button to="/check" size="sm">Check a message</Button>}
    />
  );
}
