"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import { useLocalStorage } from "@mantine/hooks";
import { ApiError, login } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Banner, Button, Field, Input, PasswordInput } from "@/components/ui";
import { LoginScene, skyFor, useNight } from "@/components/login-scene";
import { Logo } from "@/components/logo";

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
  const night = useNight();
  const sky = skyFor(night);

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
    <main className="grid min-h-dvh grid-rows-[auto_1fr] bg-canvas lg:h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-1 lg:overflow-hidden">
      {/* On a phone the street folds into a band above the form. */}
      <div aria-hidden className="relative h-28 overflow-hidden lg:hidden" style={sky}>
        <LoginScene variant="band" night={night} className="absolute inset-0 size-full" />
      </div>

      <aside className="relative hidden min-w-0 overflow-hidden transition-[background] duration-1000 lg:block" style={sky}>
        <LoginScene night={night} className="pointer-events-none absolute inset-0 size-full" />
      </aside>

      <section className="flex min-w-0 flex-col items-center px-5 py-6 sm:px-8 lg:min-h-0 lg:overflow-y-auto lg:py-8">
        <div className="flex w-full max-w-md flex-1 flex-col justify-center gap-[clamp(1.25rem,4vh,2.5rem)]">
          <div className="grid justify-items-center gap-1 text-center">
            <Logo size={72} className="mb-2 drop-shadow-lg" />
            <p className="text-[1.75rem] leading-tight font-semibold tracking-tight text-ink">Boutique POS</p>
            <p className="text-base text-ink-soft">Sell, restock and close the day.</p>
          </div>

          <form onSubmit={submit} className="space-y-5" aria-labelledby="login-title">
            <h1 id="login-title" className="sr-only">
              Sign in
            </h1>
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
                leftSection={<Mail className="size-4.5 text-ink-faint" />}
                className="h-12 pl-11 text-base"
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
                leftSection={<LockKeyhole className="size-4.5 text-ink-faint" />}
                className="pl-11 text-base"
              />
            </Field>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              className="mt-2 w-full text-base"
              loading={busy}
              disabled={!email.trim() || !password}
              rightSection={<ArrowRight className="size-4.5" />}
            >
              Sign in
            </Button>
          </form>
        </div>

        <p className="pt-6 text-center text-xs text-ink-faint">© {new Date().getFullYear()} Boutique POS</p>
      </section>
    </main>
  );
}
