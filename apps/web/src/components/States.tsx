import type { CSSProperties, ReactNode } from "react";
import { AlertIcon, RetryIcon } from "./Icons";
import { Button } from "./Button";
import { useT } from "../i18n";

export interface EmptyStateProps {
  /** Icon element from ./Icons. */
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  /** "card" (default) sits on a white surface; "plain" sits on the page. */
  tone?: "card" | "plain";
  className?: string;
}

/** Calm empty state: icon, one line heading, one or two sentences, optional actions. */
export function EmptyState({ icon, title, children, actions, tone = "card", className }: EmptyStateProps) {
  return (
    <div className={`state-box ${tone}${className ? ` ${className}` : ""}`}>
      {icon && <span className="state-icon">{icon}</span>}
      <h2>{title}</h2>
      {children && <div className="state-body">{children}</div>}
      {actions && <div className="state-acts">{actions}</div>}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  children?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  /** Extra buttons next to "Try again". */
  actions?: ReactNode;
  tone?: "card" | "plain";
  className?: string;
}

/** Error with a plain explanation and a retry. Announced to screen readers. */
export function ErrorState({ title: titleProp, children, onRetry, retryLabel: retryProp, actions, tone = "card", className }: ErrorStateProps) {
  const t = useT();
  const title = titleProp ?? t("state.errorTitle");
  const retryLabel = retryProp ?? t("state.tryAgain");
  return (
    <div className={`state-box error ${tone}${className ? ` ${className}` : ""}`} role="alert">
      <span className="state-icon">
        <AlertIcon />
      </span>
      <h2>{title}</h2>
      {children && <div className="state-body">{children}</div>}
      {(onRetry || actions) && (
        <div className="state-acts">
          {onRetry && (
            <Button size="sm" icon={<RetryIcon />} onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}

export interface SkeletonProps {
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  shape?: "line" | "block" | "pill" | "circle";
  className?: string;
}

/** Grey placeholder block. Pulses gently (off under reduced motion). Hidden from screen readers. */
export function Skeleton({ width, height, shape = "line", className }: SkeletonProps) {
  return <span className={`skel ${shape}${className ? ` ${className}` : ""}`} style={{ width, height }} aria-hidden="true" />;
}

/** A loading version of <VerdictSlip>, with a status line ("Checking on this laptop with Gemini Nano…"). */
export function SkeletonSlip({ status, tag }: { status: ReactNode; tag?: ReactNode }) {
  return (
    <div className="slip skel-slip" aria-busy="true">
      <div className="slip-top">
        <Skeleton shape="block" width={150} height={70} />
        {tag}
      </div>
      <p className="skel-status" role="status">
        {status}
      </p>
      <Skeleton width="40%" />
      <Skeleton width="85%" height={26} />
      <Skeleton width="60%" height={26} />
      <div className="skel-rows">
        <Skeleton width="100%" />
        <Skeleton width="92%" />
        <Skeleton width="96%" />
      </div>
      <Skeleton shape="block" width="100%" height={76} />
    </div>
  );
}
