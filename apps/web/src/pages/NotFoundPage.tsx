import { Button } from "../components/Button";
import { AlertIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";

export default function NotFoundPage() {
  return (
    <PlaceholderPage
      title="We couldn’t find that page"
      icon={<AlertIcon />}
      emptyTitle="This link doesn’t go anywhere"
      emptyBody="It may be old or mistyped. You can start again from the home page or check a message straight away."
      actions={
        <>
          <Button to="/check" size="sm">Check a message</Button>
          <Button to="/" variant="ghost" size="sm">Go to the home page</Button>
        </>
      }
    />
  );
}
