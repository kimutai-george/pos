import { Table, createTheme, type MantineColorsTuple } from "@mantine/core";

// Every shade is a CSS variable (defined in globals.css), not a hex. That is
// what lets a shop's runtime `--color-brand` override re-tint every Mantine
// component: the variables are resolved by the browser, so nothing here has
// to be recomputed in JS when the active shop changes.
function scale(name: string): MantineColorsTuple {
  return Array.from({ length: 10 }, (_, i) => `var(--${name}-${i})`) as unknown as MantineColorsTuple;
}

export const theme = createTheme({
  primaryColor: "brand",
  primaryShade: 6,
  colors: {
    brand: scale("brand"),
    good: scale("good"),
    warn: scale("warn"),
    bad: scale("bad"),
  },
  black: "#16161a",
  fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
  headings: { fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif" },
  // Matches Tailwind's default so text set by either system lines up.
  lineHeights: { md: "1.5" },
  // Same scale as the --radius-* tokens in globals.css.
  radius: { xs: "0.3rem", sm: "0.45rem", md: "0.6rem", lg: "0.75rem", xl: "1.05rem" },
  defaultRadius: "lg",
  cursorType: "pointer",
  components: {
    // Data tables: quiet rules between rows, a faint hover, cells that never
    // wrap (the card scrolls sideways instead).
    Table: Table.extend({
      defaultProps: {
        highlightOnHover: true,
        borderColor: "var(--color-line)",
        highlightOnHoverColor: "color-mix(in oklab, var(--color-canvas) 60%, transparent)",
      },
      classNames: {
        table: "text-sm",
        th: "font-medium whitespace-nowrap",
        td: "whitespace-nowrap",
      },
    }),
  },
});
