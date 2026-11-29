import { Button } from "../components/Button";
import { AlertIcon } from "../components/Icons";
import { PlaceholderPage } from "./PlaceholderPage";
import { useT } from "../i18n";

export default function NotFoundPage() {
  const t = useT();
  return (
    <PlaceholderPage
      title={t("notFound.title")}
      icon={<AlertIcon />}
      emptyTitle={t("notFound.emptyTitle")}
      emptyBody={t("notFound.emptyBody")}
      actions={
        <>
          <Button to="/check" size="sm">{t("nav.check")}</Button>
          <Button to="/" variant="ghost" size="sm">{t("shell.goHome")}</Button>
        </>
      }
    />
  );
}
