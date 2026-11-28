import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: string;
  /** One or two plain sentences under the title (design `.sub`). */
  children?: ReactNode;
  /** Small line above the title, e.g. a "Back to the verdict" link. */
  eyebrow?: ReactNode;
  /** Right-aligned actions. */
  actions?: ReactNode;
}

/** Page title block used by every inner page (h1 Bitter 800 + grey sub line), as in 07-community / 08-privacy. */
export function PageHeader({ title, children, eyebrow, actions }: PageHeaderProps) {
  return (
    <header className="page-head">
      <div>
        {eyebrow && <div className="page-eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {children && <p className="sub">{children}</p>}
      </div>
      {actions && <div className="page-head-acts">{actions}</div>}
    </header>
  );
}
