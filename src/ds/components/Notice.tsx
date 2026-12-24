import type { ReactNode } from "react";

interface Props {
  tone?: "error" | "success" | "warning" | "neutral";
  /** A question the person must answer. Draws a box and moves up in priority for screen readers */
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  label?: string;
  className?: string;
}

/**
 * One line of feedback beside the thing it is about, or with a title, a boxed
 * question. For a message about the whole panel, use Banner.
 */
export function Notice({ tone = "neutral", title, children, actions, label, className = "" }: Props) {
  const role = title ? "alertdialog" : tone === "error" ? "alert" : tone === "neutral" ? undefined : "status";
  return (
    <div className={`ds-notice ds-notice--${tone} ${title ? "ds-notice--boxed" : ""} ${className}`} role={role} aria-label={title ? label ?? (typeof title === "string" ? title : undefined) : undefined}>
      {title && <strong className="ds-notice__title">{title}</strong>}
      {children && <div className="ds-notice__body">{children}</div>}
      {actions && <div className="ds-notice__actions">{actions}</div>}
    </div>
  );
}
