import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

interface SkipLinkProps {
  /** Target element id (without the leading #). Defaults to "main-content". */
  readonly targetId?: string;
  readonly className?: string;
  readonly children: ReactNode;
}

/**
 * "Skip to content" link — the first focusable element on the page. It stays
 * visually hidden until focused, letting keyboard and screen-reader users
 * bypass repeated navigation and jump to the main landmark (WCAG 2.4.1).
 */
export function SkipLink({ targetId = "main-content", className, children }: SkipLinkProps) {
  return (
    <a href={`#${targetId}`} className={cn("skip-link", className)}>
      {children}
    </a>
  );
}
