"use client";

import type { ReactNode } from "react";
import { MantineProvider, type CSSVariablesResolver } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { SessionProvider } from "@/lib/session";
import { theme } from "@/theme";

// Points Mantine's own surface/text/border variables at the shop palette, so
// its components sit on the same calm canvas as everything styled by hand.
const resolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    "--mantine-color-body": "var(--color-canvas)",
    "--mantine-color-text": "var(--color-ink)",
    "--mantine-color-dimmed": "var(--color-ink-soft)",
    "--mantine-color-placeholder": "var(--color-ink-faint)",
    "--mantine-color-error": "var(--color-bad)",
    "--mantine-color-default": "var(--color-surface)",
    "--mantine-color-default-color": "var(--color-ink)",
    "--mantine-color-default-border": "var(--color-line)",
    "--mantine-color-default-hover": "var(--color-canvas)",
  },
  dark: {},
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    <MantineProvider theme={theme} forceColorScheme="light" cssVariablesResolver={resolver}>
      <Notifications position="top-right" autoClose={4000} />
      <SessionProvider>{children}</SessionProvider>
    </MantineProvider>
  );
}
