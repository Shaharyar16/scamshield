import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Link, type LinkProps } from "react-router";

export type ButtonVariant = "primary" | "ghost" | "text";

interface Common {
  variant?: ButtonVariant;
  size?: "md" | "sm";
  /** Icon before the label (an element from ./Icons). */
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

type AsButton = Common &
  ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement>; to?: undefined; href?: undefined };
type AsRouterLink = Common & Omit<LinkProps, "className" | "children"> & { to: LinkProps["to"]; href?: undefined };
type AsAnchor = Common & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; to?: undefined };

export type ButtonProps = AsButton | AsRouterLink | AsAnchor;

export function buttonClass(variant: ButtonVariant = "primary", size: "md" | "sm" = "md", extra?: string) {
  return ["btn", variant === "ghost" ? "ghost" : variant === "text" ? "ghost text" : "", size === "sm" ? "sm" : "", extra ?? ""]
    .filter(Boolean)
    .join(" ");
}

/**
 * The design's `.btn`. Renders a <button>, a router <Link> (`to`) or a plain <a> (`href`).
 * Labels say exactly what the button does. Never add "→".
 */
export function Button(props: ButtonProps) {
  const { variant, size, icon, children, className, ...rest } = props;
  const cls = buttonClass(variant, size, className);
  const content = (
    <>
      {icon}
      {children}
    </>
  );
  if ("to" in rest && rest.to !== undefined) {
    return (
      <Link className={cls} {...(rest as Omit<AsRouterLink, keyof Common>)}>
        {content}
      </Link>
    );
  }
  if ("href" in rest && rest.href !== undefined) {
    return (
      <a className={cls} {...(rest as Omit<AsAnchor, keyof Common>)}>
        {content}
      </a>
    );
  }
  const { type = "button", ...buttonRest } = rest as Omit<AsButton, keyof Common>;
  return (
    <button type={type} className={cls} {...buttonRest}>
      {content}
    </button>
  );
}
