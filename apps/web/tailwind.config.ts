import type { Config } from "tailwindcss";

/**
 * Tailwind configuration for the accessible (WCAG 2.1 AA) web shell.
 *
 * Design tokens are exposed as CSS custom properties in `globals.css` and
 * referenced here via `hsl(var(--token))`. Keeping colours in CSS variables
 * lets us swap palettes (e.g. a forced high-contrast theme) without rebuilding
 * the utility classes, and keeps a single source of truth for contrast ratios.
 */
const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Semantic tokens (foreground/background pairs are AA-contrast checked).
        background: "hsl(var(--color-background) / <alpha-value>)",
        foreground: "hsl(var(--color-foreground) / <alpha-value>)",
        muted: "hsl(var(--color-muted) / <alpha-value>)",
        "muted-foreground": "hsl(var(--color-muted-foreground) / <alpha-value>)",
        surface: "hsl(var(--color-surface) / <alpha-value>)",
        border: "hsl(var(--color-border) / <alpha-value>)",
        primary: "hsl(var(--color-primary) / <alpha-value>)",
        "primary-foreground": "hsl(var(--color-primary-foreground) / <alpha-value>)",
        danger: "hsl(var(--color-danger) / <alpha-value>)",
        "danger-foreground": "hsl(var(--color-danger-foreground) / <alpha-value>)",
        // Dedicated focus ring colour — never relies on colour alone.
        ring: "hsl(var(--color-ring) / <alpha-value>)",
      },
      borderRadius: {
        DEFAULT: "var(--radius)",
      },
      fontFamily: {
        // Thai-first font stack; system fonts keep scaling/zoom predictable.
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      // rem-based spacing keeps layouts responsive to user font-size settings.
      outlineWidth: {
        3: "3px",
      },
    },
  },
  plugins: [],
};

export default config;
