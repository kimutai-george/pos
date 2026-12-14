"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, ChevronDown, PackageSearch, ShoppingCart, Store } from "lucide-react";
import { useLocalStorage } from "@mantine/hooks";
import { ApiError, login } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Banner, Button, Field, Input, PasswordInput } from "@/components/ui";

const POINTS = [
  { icon: ShoppingCart, text: "Ring up sales and take cash, card or mobile money." },
  { icon: PackageSearch, text: "Track stock per shop and see what needs reordering." },
  { icon: BarChart3, text: "Close shifts and review the day's numbers." },
];

const DEMO = [
  { label: "Owner", email: "owner@lunaboutique.com", shop: "Luna Boutique · USD" },
  { label: "Manager", email: "manager@lunaboutique.com", shop: "Luna Boutique · USD" },
  { label: "Cashier", email: "cashier@lunaboutique.com", shop: "Luna Boutique · USD" },
  { label: "Owner", email: "owner@nairobithreads.com", shop: "Nairobi Threads · KES" },
  { label: "Cashier", email: "cashier@nairobithreads.com", shop: "Nairobi Threads · KES" },
];

/** Where to land after signing in — wherever the user was trying to reach
 * before being bounced here, or /dashboard by default. Read directly from
 * the URL (not useSearchParams) so this stays safe during SSR and never
 * needs a Suspense boundary. Only ever a same-site path: a `next` starting
 * with "//" is protocol-relative and would send someone off-site, so that's
 * rejected same as any non-"/" value. */
function resolveNext(): string {
  if (typeof window === "undefined") return "/dashboard";
  const next = new URLSearchParams(window.location.search).get("next");
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export default function LoginPage() {
  const router = useRouter();
  const { session, reload, loading } = useSession();
  // Only the email is remembered between visits, never the password.
  const [lastEmail, setLastEmail] = useLocalStorage({ key: "pos.lastEmail", defaultValue: "" });
  const [typedEmail, setEmail] = useState<string | null>(null);
  const email = typedEmail ?? lastEmail;
  const [capsLock, setCapsLock] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nextPath] = useState(resolveNext);

  useEffect(() => {
    if (!loading && session) router.replace(nextPath);
  }, [session, loading, router, nextPath]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const address = email.trim().toLowerCase();
      await login(address, password);
      setLastEmail(address);
      await reload();
      router.replace(nextPath);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Brand panel: desktop only. On smaller screens the form is the page. */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-brand p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-white/15">
            <Store className="size-5" />
          </div>
          <span className="text-lg font-semibold tracking-tight">Boutique POS</span>
        </div>

        <div>
          <h2 className="max-w-md text-4xl leading-tight font-semibold tracking-tight text-balance">
            The till, the stockroom and the day&apos;s numbers in one place.
          </h2>
          <ul className="mt-8 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-white/85">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-xs text-white/60">Point of sale for small retail.</p>
      </aside>

      <section className="flex items-center justify-center bg-canvas px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 lg:hidden">
            <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-brand text-white shadow-md shadow-brand/30">
              <Store className="size-6" />
            </div>
            <p className="text-sm font-medium text-ink-soft">Boutique POS</p>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-ink">Sign in</h1>
          <p className="mt-1 mb-6 text-sm text-ink-soft">Use your work email to open your register.</p>

          <form onSubmit={submit} className="space-y-4">
            {error && <Banner tone="bad">{error}</Banner>}

            <Field label="Email">
              <Input
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@shop.com"
                className="h-11 text-base sm:text-sm"
              />
            </Field>

            <Field label="Password" hint={capsLock ? "Caps Lock is on." : undefined}>
              <PasswordInput
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                onBlur={() => setCapsLock(false)}
                className="text-base sm:text-sm"
              />
            </Field>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="w-full"
              loading={busy}
              disabled={!email.trim() || !password}
            >
              Sign in
            </Button>
          </form>

          <details className="group mt-6 rounded-[var(--radius-card)] border border-line bg-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-sm text-ink-soft [&::-webkit-details-marker]:hidden">
              Demo accounts
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-line p-2">
              <p className="px-2 pb-1 text-xs text-ink-faint">
                Pick one to fill the form. Password: <span className="font-mono">password123</span>
              </p>
              <ul>
                {DEMO.map((d) => (
                  <li key={d.email}>
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(d.email);
                        setPassword("password123");
                        setError(null);
                      }}
                      className="flex min-h-10 w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-canvas"
                    >
                      <span className="text-sm text-ink">{d.label}</span>
                      <span className="truncate text-xs text-ink-faint">{d.shop}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      </section>
    </main>
  );
}
