"use client";

import { Delete } from "lucide-react";
import { UnstyledButton } from "@mantine/core";
import { cn } from "@/lib/utils";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"] as const;

/** A large-target on-screen keypad for cash amounts, so a POS tablet without
 * a physical keyboard isn't stuck relying on the native soft keyboard. */
export function NumericKeypad({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  function press(key: (typeof KEYS)[number]) {
    if (key === "back") {
      onChange(value.slice(0, -1));
      return;
    }
    if (key === "." && value.includes(".")) return;
    onChange(value + key);
  }

  return (
    <div className={cn("grid grid-cols-3 gap-1.5", className)}>
      {KEYS.map((key) => (
        <UnstyledButton
          key={key}
          onClick={() => press(key)}
          aria-label={key === "back" ? "Backspace" : key}
          className="flex h-12 items-center justify-center rounded-lg border border-line bg-surface text-base font-medium text-ink transition hover:border-brand hover:bg-brand-soft active:bg-brand-soft"
        >
          {key === "back" ? <Delete className="size-4" /> : key}
        </UnstyledButton>
      ))}
    </div>
  );
}
