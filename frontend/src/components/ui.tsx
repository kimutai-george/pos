"use client";

import { Children, isValidElement } from "react";
import type { InputHTMLAttributes, ReactElement, ReactNode } from "react";
import {
  ActionIcon,
  Alert,
  Badge as MantineBadge,
  Button as MantineButton,
  Input as MantineInput,
  Loader,
  Modal,
  Paper,
  PasswordInput as MantinePasswordInput,
  Select as MantineSelect,
  createPolymorphicComponent,
} from "@mantine/core";
import type { ActionIconProps, ButtonProps as MantineButtonProps } from "@mantine/core";
import type { LucideIcon } from "lucide-react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/session";
import type { NamedTotal } from "@/lib/types";

// --- Button ------------------------------------------------------------

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANT_PROPS: Record<Variant, { variant: string; color?: string }> = {
  primary: { variant: "filled" },
  secondary: { variant: "default" },
  ghost: { variant: "subtle", color: "gray" },
  danger: { variant: "light", color: "bad" },
};

// A till screen wants generous tap targets, so heights are set here rather
// than taken from Mantine's more compact defaults.
const SIZES: Record<Size, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-5 text-base",
};

// The primary action (charge, save, create) gets a lift so it reads as
// "the" button on the screen, not just another rectangle.
const VARIANT_CLASS: Partial<Record<Variant, string>> = {
  primary: "shadow-sm shadow-brand/25 hover:shadow-md hover:shadow-brand/25",
  ghost: "text-ink hover:bg-canvas",
};

// Icons sit beside the label with a gap, and default to 16px unless the
// call site sizes them itself.
const LABEL_CLASS = "gap-1.5 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

type ButtonProps = Omit<MantineButtonProps, "variant" | "size" | "color"> & {
  variant?: Variant;
  size?: Size;
};

function ButtonBase({ variant = "secondary", size = "md", className, ...props }: ButtonProps) {
  return (
    <MantineButton
      {...VARIANT_PROPS[variant]}
      className={cn("font-medium transition-shadow", SIZES[size], VARIANT_CLASS[variant], className)}
      classNames={{ label: LABEL_CLASS }}
      {...props}
    />
  );
}

/**
 * Polymorphic like Mantine's own Button, so one that navigates is written
 * `<Button component={Link} href="/sell">` and renders a real <a>, never a
 * <button> nested inside one.
 */
export const Button = createPolymorphicComponent<"button", ButtonProps>(ButtonBase);

type IconButtonProps = Omit<ActionIconProps, "variant" | "color"> & { "aria-label": string };

function IconButtonBase({ className, ...props }: IconButtonProps) {
  return (
    <ActionIcon
      variant="subtle"
      color="gray"
      className={cn("text-ink-soft hover:bg-canvas hover:text-ink", className)}
      {...props}
    />
  );
}

/** A square, icon-only button (row menus, sign out, sidebar toggle). The
 * label is required because there is no visible text to name it. */
export const IconButton = createPolymorphicComponent<"button", IconButtonProps>(IconButtonBase);

// --- Inputs ----------------------------------------------------------------

// A Mantine input is a wrapper <div> around the <input>. Callers pass one
// className as they would to a plain <input>, so sizing-in-the-layout classes
// (width, flex, margin) go to the wrapper and everything else to the input.
const OUTER_CLASS = /^(w-|min-w-|max-w-|flex-|grow|shrink|basis-|m[trblxy]?-|-m[trblxy]?-|col-span-|self-|justify-self-)/;

function splitClasses(className?: string): [outer: string, inner: string] {
  const outer: string[] = [];
  const inner: string[] = [];
  for (const token of (className ?? "").split(/\s+/).filter(Boolean)) {
    // Strip any variant prefix ("sm:w-40") before testing the utility itself.
    (OUTER_CLASS.test(token.slice(token.lastIndexOf(":") + 1)) ? outer : inner).push(token);
  }
  return [outer.join(" "), inner.join(" ")];
}

const INPUT_CLASS = "h-10 min-h-0 bg-surface px-3 text-sm focus:ring-3 focus:ring-brand/50";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & {
  /** A decorative icon at the start of the field; pair it with a `pl-*` class. */
  leftSection?: ReactNode;
};

export function Input({ className, ...props }: InputProps) {
  const [outer, inner] = splitClasses(className);
  return (
    <MantineInput
      className={outer}
      classNames={{ input: cn(INPUT_CLASS, inner) }}
      leftSectionPointerEvents="none"
      leftSectionWidth={44}
      {...props}
    />
  );
}

/** A password field with a show/hide toggle. */
export function PasswordInput({ className, ...props }: InputProps) {
  const [outer, inner] = splitClasses(className);
  return (
    <MantinePasswordInput
      className={outer}
      classNames={{
        input: "h-12 min-h-0 bg-surface text-sm focus-within:ring-3 focus-within:ring-brand/50",
        innerInput: cn("h-full px-3 text-sm", inner),
      }}
      leftSectionPointerEvents="none"
      leftSectionWidth={44}
      {...props}
    />
  );
}

/** An Input with a leading search icon — the standard filter box atop any
 * searchable data table. */
export function SearchInput({ className, ...props }: InputProps) {
  const [outer, inner] = splitClasses(className);
  return (
    <MantineInput
      className={outer}
      classNames={{ input: cn(INPUT_CLASS, "pl-9", inner) }}
      leftSection={<Search className="size-4 text-ink-faint" />}
      leftSectionPointerEvents="none"
      {...props}
    />
  );
}

type OptionEl = ReactElement<{
  value?: string | number;
  children?: ReactNode;
  disabled?: boolean;
}>;

/** The plain text of an <option>'s children ("{name} · {code}" arrives as
 * several nodes; Mantine wants one string label). */
function textOf(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") return String(child);
      if (isValidElement(child)) return textOf((child.props as { children?: ReactNode }).children);
      return "";
    })
    .join("");
}

/**
 * Takes plain `<option>` children exactly like a native `<select>` so no page
 * has to change, but renders Mantine's Select underneath. `onChange` gets a
 * `{ target: { value } }` shape so `e.target.value` call sites keep working.
 */
export function Select({
  value,
  onChange,
  children,
  className,
  disabled,
}: {
  value: string | number;
  onChange: (e: { target: { value: string } }) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const options = Children.toArray(children).filter(isValidElement) as OptionEl[];

  // Mantine reads a "" value as "nothing selected", which several pages rely
  // on for a default/placeholder option (e.g. "Walk-in customer"). Swap it
  // for an internal sentinel so it still matches an item and shows its
  // label, translating back at the boundary.
  const NONE = "__none__";
  const toInternal = (v: string) => (v === "" ? NONE : v);
  const toExternal = (v: string) => (v === NONE ? "" : v);

  const [outer, inner] = splitClasses(className);

  return (
    <MantineSelect
      value={toInternal(String(value))}
      onChange={(v) => {
        if (v !== null) onChange({ target: { value: toExternal(v) } });
      }}
      data={options.map((o) => ({
        value: toInternal(String(o.props.value ?? "")),
        label: textOf(o.props.children),
        disabled: o.props.disabled,
      }))}
      disabled={disabled}
      allowDeselect={false}
      checkIconPosition="right"
      rightSection={<ChevronDown className="size-4 text-ink-soft" />}
      rightSectionPointerEvents="none"
      className={cn("w-full", outer)}
      classNames={{ input: cn(INPUT_CLASS, "pr-8", inner), option: "text-sm" }}
      comboboxProps={{ shadow: "md" }}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <MantineInput.Wrapper
      label={label}
      description={error ? undefined : hint}
      error={error}
      inputWrapperOrder={["label", "input", "description", "error"]}
      classNames={{
        label: "mb-1.5 text-sm leading-none font-medium text-ink",
        description: "mt-1.5 text-xs text-ink-faint",
        error: "mt-1.5 text-xs text-bad",
      }}
    >
      {children}
    </MantineInput.Wrapper>
  );
}

// --- Surfaces --------------------------------------------------------------

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Paper
      className={cn(
        "flex flex-col overflow-hidden rounded-xl bg-surface text-sm text-ink ring-1 ring-ink/10",
        className,
      )}
    >
      {children}
    </Paper>
  );
}

export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    // Title and action share a row while there is room; on a narrow card the
    // action drops to its own full-width line instead of squeezing the title.
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3">
      <div className="min-w-0">
        <div className="text-base leading-snug font-medium text-ink">{title}</div>
        {description && <div className="mt-1 text-sm text-ink-soft">{description}</div>}
      </div>
      {action && <div className="flex items-center gap-2 max-sm:w-full">{action}</div>}
    </div>
  );
}


// The app shell's breadcrumb already names the page, so this is just a slot
// for a page-level action (a button, a date-range select) — no title, no
// repeated icon.
export function PageHeader({
  action,
}: {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  if (!action) return null;
  return <div className="mb-4 flex justify-end">{action}</div>;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-sm font-medium text-ink-soft">{title}</p>
      {hint && <p className="mt-1 text-sm text-ink-faint">{hint}</p>}
    </div>
  );
}

/** Width presets for Dialog, as the max width of the panel. */
const DIALOG_SIZES = { sm: "24rem", md: "28rem", lg: "32rem", xl: "42rem" } as const;

/**
 * A centered modal with a title, an optional line of description under it,
 * and its children stacked with even gaps. Tall content scrolls inside the
 * panel. `flush` drops the body padding and rules off the header, for
 * content that brings its own layout (a receipt, a list).
 */
export function Dialog({
  opened,
  onClose,
  title,
  description,
  size = "sm",
  flush = false,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  size?: keyof typeof DIALOG_SIZES;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      centered
      size={DIALOG_SIZES[size]}
      radius="xl"
      overlayProps={{ backgroundOpacity: 0.15, blur: 1 }}
      closeButtonProps={{ "aria-label": "Close" }}
      title={
        <>
          <span className="block text-base leading-snug font-medium text-ink">{title}</span>
          {description && (
            <span className="mt-1 block text-sm font-normal text-ink-soft">{description}</span>
          )}
        </>
      }
      classNames={{
        content: "ring-1 ring-ink/10",
        header: cn("items-start", flush ? "border-b border-line px-4 py-3" : "px-3 pt-3 pb-0"),
        body: flush ? "p-0" : "p-3",
      }}
    >
      {flush ? children : <div className="grid gap-3 text-sm">{children}</div>}
    </Modal>
  );
}

// --- Status ----------------------------------------------------------------

type Tone = "neutral" | "good" | "warn" | "bad" | "brand";

const TONES: Record<Tone, string> = {
  neutral: "bg-canvas text-ink-soft border-line",
  good: "bg-good-soft text-good border-good/20",
  warn: "bg-warn-soft text-warn border-warn/20",
  bad: "bg-bad-soft text-bad border-bad/20",
  brand: "bg-brand-soft text-brand border-brand/20",
};

const CHIP_TONES: Record<Tone, string> = {
  neutral: "bg-canvas text-ink-soft",
  good: "bg-good-soft text-good",
  warn: "bg-warn-soft text-warn",
  bad: "bg-bad-soft text-bad",
  brand: "bg-brand-soft text-brand",
};

/** A labeled number with a colored icon chip — the shared building block for
 * the dashboard and reports headline figures. */
export function StatTile({
  icon: Icon,
  tone = "brand",
  label,
  value,
}: {
  icon: LucideIcon;
  tone?: Tone;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", CHIP_TONES[tone])}>
        <Icon className="size-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs tracking-wide text-ink-faint uppercase">{label}</p>
        <p className="tabular mt-0.5 text-2xl font-semibold text-ink">{value}</p>
      </div>
    </div>
  );
}

/** Ranked magnitude bars — one hue, because these compare size, not identity. */
export function RankCard({
  title,
  caption,
  rows,
  unit,
  emptyTitle = "No sales in this period yet.",
}: {
  title: string;
  caption?: string;
  rows: NamedTotal[];
  unit: string;
  emptyTitle?: string;
}) {
  const { money } = useSession();
  const peak = Math.max(1, ...rows.map((r) => r.revenue_minor));

  return (
    <Card>
      <CardHeader title={title} description={caption} />
      {rows.length === 0 ? (
        <Empty title={emptyTitle} />
      ) : (
        <div className="space-y-3 p-4">
          {rows.map((row) => (
            <div key={row.name} className="space-y-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate capitalize">{row.name}</span>
                <span className="tabular shrink-0 text-ink-soft">
                  {row.quantity} {unit} · {money(row.revenue_minor)}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-canvas">
                <div
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${Math.max(2, (row.revenue_minor / peak) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function polarPoint(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
}

/** A half-circle progress arc: 0% at the left, 100% at the right, sweeping
 * over the top. Used for a single "how are we doing" headline metric — the
 * center number can exceed 100 (e.g. a day beating its usual average), in
 * which case the arc itself just stays full while the number keeps counting. */
export function Gauge({
  pct,
  tone = "brand",
  label,
  value,
}: {
  /** 0-100+; the drawn arc clamps to 100, the label doesn't have to. */
  pct: number;
  tone?: Tone;
  label: string;
  value: string;
}) {
  const cx = 100;
  const cy = 92;
  const r = 78;
  const clamped = Math.max(0, Math.min(100, pct));
  const start = polarPoint(cx, cy, r, 180);
  const end = polarPoint(cx, cy, r, 180 - clamped * 1.8);
  const trackEnd = polarPoint(cx, cy, r, 0);
  const largeArc = clamped > 50 ? 1 : 0;
  const strokeTone: Record<Tone, string> = {
    neutral: "stroke-ink-faint",
    good: "stroke-good",
    warn: "stroke-warn",
    bad: "stroke-bad",
    brand: "stroke-brand",
  };

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 104" className="w-full max-w-56">
        <path
          d={`M ${start.x} ${start.y} A ${r} ${r} 0 1 1 ${trackEnd.x} ${trackEnd.y}`}
          fill="none"
          className="stroke-canvas"
          strokeWidth={14}
          strokeLinecap="round"
        />
        {clamped > 0 && (
          <path
            d={`M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y}`}
            fill="none"
            className={strokeTone[tone]}
            strokeWidth={14}
            strokeLinecap="round"
          />
        )}
      </svg>
      <div className="-mt-8 text-center">
        <p className="tabular text-3xl font-semibold text-ink">{value}</p>
        <p className="mt-0.5 text-xs tracking-wide text-ink-faint uppercase">{label}</p>
      </div>
    </div>
  );
}

/** Severity-style rows — a colored dot, a label, a count, and a bar sized to
 * that row's share of the total. Unlike RankCard's single hue, each row
 * carries its own tone (e.g. "Out of stock" reads worse than "Low stock"). */
export function SeverityPanel({
  title,
  caption,
  rows,
  emptyTitle = "Nothing to flag.",
}: {
  title: string;
  caption?: string;
  rows: { label: string; count: number; tone: Tone }[];
  emptyTitle?: string;
}) {
  const total = Math.max(1, rows.reduce((sum, r) => sum + r.count, 0));
  const nonZero = rows.filter((r) => r.count > 0);

  return (
    <Card>
      <CardHeader title={title} description={caption} />
      {nonZero.length === 0 ? (
        <Empty title={emptyTitle} />
      ) : (
        <div className="space-y-3 p-4">
          {rows.map((row) => (
            <div key={row.label} className="space-y-1">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={cn("size-2 shrink-0 rounded-full", DOT_TONES[row.tone])} />
                  <span className="truncate">{row.label}</span>
                </span>
                <span className="tabular shrink-0 font-medium text-ink">{row.count}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-canvas">
                <div
                  className={cn("h-full rounded-full", DOT_TONES[row.tone])}
                  style={{ width: row.count === 0 ? "0%" : `${Math.max(4, (row.count / total) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** A tappable filter pill — used for category quick-filters on the register
 * and products screens. */
export function CategoryChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition",
        active
          ? "border-brand bg-brand text-white shadow-sm shadow-brand/25"
          : "border-line bg-surface text-ink-soft hover:border-brand hover:text-brand",
      )}
    >
      {children}
    </button>
  );
}

const DOT_TONES: Record<Tone, string> = {
  neutral: "bg-ink-faint",
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  brand: "bg-brand",
};

export function Badge({
  tone = "neutral",
  dot = false,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <MantineBadge
      variant="outline"
      className={cn(
        "h-5 shrink-0 overflow-visible rounded-full border px-2 text-xs font-medium tracking-normal normal-case",
        TONES[tone],
      )}
      classNames={{ label: "flex items-center gap-1 overflow-visible" }}
    >
      {dot && <span className={cn("size-1.5 shrink-0 rounded-full", DOT_TONES[tone])} />}
      {children}
    </MantineBadge>
  );
}

export function Banner({ tone = "bad", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <Alert
      variant="outline"
      classNames={{
        root: cn("rounded-lg border px-2.5 py-2", TONES[tone]),
        message: "text-sm text-current",
      }}
    >
      {children}
    </Alert>
  );
}

export function Spinner({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-sm text-ink-soft">
      <Loader size={16} />
      {label}
    </div>
  );
}
