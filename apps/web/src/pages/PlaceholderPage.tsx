import type { ReactNode } from "react";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/States";

export interface PlaceholderPageProps {
  title: string;
  sub?: ReactNode;
  eyebrow?: ReactNode;
  icon: ReactNode;
  emptyTitle: string;
  emptyBody: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

/** Shared frame for pages not built yet: real header + a calm empty state saying what the page will show. */
export function PlaceholderPage({ title, sub, eyebrow, icon, emptyTitle, emptyBody, actions, children }: PlaceholderPageProps) {
  return (
    <div className="page">
      <PageHeader title={title} eyebrow={eyebrow}>
        {sub}
      </PageHeader>
      <EmptyState icon={icon} title={emptyTitle} actions={actions}>
        <p>{emptyBody}</p>
      </EmptyState>
      {children}
    </div>
  );
}
