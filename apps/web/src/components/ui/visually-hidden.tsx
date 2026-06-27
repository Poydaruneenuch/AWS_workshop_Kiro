import { VisuallyHidden as RadixVisuallyHidden } from "@radix-ui/react-visually-hidden";
import type { ReactNode } from "react";

interface VisuallyHiddenProps {
  readonly children: ReactNode;
  /** Render as a different element (defaults to <span>). */
  readonly asChild?: boolean;
}

/**
 * Hides content visually while keeping it available to assistive technology
 * (WCAG 1.3.1 / 4.1.2). Use for labels that are obvious sighted-side but still
 * needed by screen readers.
 */
export function VisuallyHidden({ children, asChild }: VisuallyHiddenProps) {
  return <RadixVisuallyHidden asChild={asChild}>{children}</RadixVisuallyHidden>;
}
