import { Slot } from "@radix-ui/react-slot";
import { forwardRef, type ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  /** Render the child element as the button (Radix Slot) for links etc. */
  readonly asChild?: boolean;
  /** Marks the control as busy; sets `aria-busy` and disables interaction. */
  readonly isLoading?: boolean;
}

const baseClasses =
  "inline-flex items-center justify-center gap-2 rounded font-semibold " +
  // Min target size 44x44 (WCAG 2.5.5 / 2.5.8 target size).
  "min-h-[2.75rem] " +
  "transition-colors disabled:pointer-events-none disabled:opacity-50 " +
  // Focus indicator is provided globally via :focus-visible; reinforce here.
  "focus-visible:outline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring";

const variantClasses: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  secondary: "bg-surface text-foreground border border-border hover:bg-muted",
  danger: "bg-danger text-danger-foreground hover:bg-danger/90",
  ghost: "bg-transparent text-foreground hover:bg-muted",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "px-3 text-sm",
  md: "px-4 text-base",
  lg: "px-6 text-lg",
};

/**
 * Accessible button primitive. Native <button> semantics by default (keyboard
 * operable, correct role). Use `asChild` to apply button styling to a link
 * while preserving the link's semantics.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    asChild = false,
    isLoading = false,
    className,
    disabled,
    children,
    type,
    ...props
  },
  ref,
) {
  const Component = asChild ? Slot : "button";
  return (
    <Component
      ref={ref}
      // Default to type="button" to avoid accidental form submits.
      type={asChild ? undefined : (type ?? "button")}
      className={cn(baseClasses, variantClasses[variant], sizeClasses[size], className)}
      aria-busy={isLoading || undefined}
      disabled={asChild ? undefined : disabled || isLoading}
      {...props}
    >
      {children}
    </Component>
  );
});
