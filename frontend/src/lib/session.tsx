"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { get, logout as apiLogout } from "./api";
import { formatMoney } from "./money";
import type { Session, Shop } from "./types";

const ACTIVE_SHOP_KEY = "active_shop_id";

interface SessionState {
  session: Session | null;
  loading: boolean;
  /** Refetches the session. Pass a shop id (e.g. right after creating one)
   * to make it the active shop — resolved against the freshly-fetched shop
   * list, not the stale `session` a caller's closure may still be holding. */
  reload: (preferredShopId?: number) => Promise<void>;
  signOut: () => Promise<void>;
  /** Format minor units using the active shop's currency settings. */
  money: (minor: number) => string;
  /** Permission-based check — this is what route/action gating should use. */
  can: (...codes: string[]) => boolean;
  /** Role-derived, for display only ("Owner"-only settings hint, etc). */
  canManage: boolean;
  isOwner: boolean;
  /** The shop the current screen operates on — persisted across reloads. */
  activeShop: Shop | null;
  setActiveShopId: (id: number) => void;
}

const Ctx = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeShop, setActiveShop] = useState<Shop | null>(null);
  const router = useRouter();

  const reload = useCallback(async (preferredShopId?: number) => {
    // Auth is an httpOnly cookie, invisible to JS, so there's no local check
    // to short-circuit this — every boot asks the server whether it's valid.
    try {
      const s = await get<Session>("/auth/session");
      setSession(s);

      const wantId = preferredShopId ?? Number(localStorage.getItem(ACTIVE_SHOP_KEY));
      const shop = s.shops.find((sh) => sh.id === wantId) ?? s.shops[0] ?? null;
      setActiveShop(shop);
      if (shop) localStorage.setItem(ACTIVE_SHOP_KEY, String(shop.id));
    } catch {
      setSession(null);
      setActiveShop(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const signOut = useCallback(async () => {
    await apiLogout();
    setSession(null);
    setActiveShop(null);
    router.push("/login");
  }, [router]);

  const setActiveShopId = useCallback(
    (id: number) => {
      const shop = session?.shops.find((s) => s.id === id);
      if (!shop) return;
      setActiveShop(shop);
      localStorage.setItem(ACTIVE_SHOP_KEY, String(id));
    },
    [session],
  );

  const money = useCallback(
    (minor: number) => (activeShop ? formatMoney(minor, activeShop) : String(minor)),
    [activeShop],
  );

  const can = useCallback(
    (...codes: string[]) => !!session && codes.some((code) => session.permissions.includes(code)),
    [session],
  );

  return (
    <Ctx.Provider
      value={{
        session,
        loading,
        reload,
        signOut,
        money,
        can,
        canManage: session ? session.user.role !== "cashier" : false,
        isOwner: session?.user.role === "owner",
        activeShop,
        setActiveShopId,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useSession() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}
