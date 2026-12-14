"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Anchor, AppShell, Breadcrumbs, Tooltip, UnstyledButton } from "@mantine/core";
import { useDisclosure, useHotkeys, useLocalStorage } from "@mantine/hooks";
import { toast } from "@/lib/toast";
import { useSession } from "@/lib/session";
import { imageSrc } from "@/lib/api";
import { cn } from "@/lib/utils";
import { IconButton, Select, Spinner } from "@/components/ui";
import {
  BarChart3,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Package,
  PackageSearch,
  PanelLeft,
  Settings as SettingsIcon,
  ShoppingBag,
  ShoppingCart,
  Store,
  X,
} from "lucide-react";

interface NavItem {
  href: string;
  label: string;
  icon: typeof ShoppingCart;
  /** Hidden unless the user holds at least one of these permissions. */
  requires?: string[];
}

const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/sell", label: "Sell", icon: ShoppingCart },
  { href: "/products", label: "Products", icon: Package, requires: ["catalog.manage"] },
  { href: "/sales", label: "Sales", icon: ShoppingBag },
  { href: "/reports", label: "Reports", icon: BarChart3, requires: ["reports.view"] },
  { href: "/reorder", label: "Reorder", icon: PackageSearch, requires: ["catalog.manage"] },
  {
    href: "/settings",
    label: "Settings",
    icon: SettingsIcon,
    requires: ["settings.view", "settings.manage", "staff.manage", "registers.manage", "shops.manage"],
  },
];

const NAV_WIDTH = 256;
const NAV_WIDTH_COLLAPSED = 48;

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, loading, signOut, can, activeShop, setActiveShopId } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  // Two independent states: on a phone the navbar is an overlay that is
  // either open or not; on a wider screen it is always there and collapses
  // to an icon rail, which is remembered between visits.
  const [mobileOpen, mobile] = useDisclosure(false);
  const [collapsed, setCollapsed] = useLocalStorage({ key: "pos.sidebar.collapsed", defaultValue: false });
  useHotkeys([["mod+B", () => setCollapsed((c) => !c)]]);

  // A tap on a nav link would otherwise leave the overlay covering the page
  // it just navigated to.
  useEffect(() => {
    mobile.close();
    // Only pathname changes should trigger this, not the handler's identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Checked against the full NAV, not just the filtered `items` below —
  // that list only controls what the sidebar shows, it doesn't stop someone
  // typing a URL or following a bookmark straight to a page they can't use.
  const fullMatch = NAV.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const forbidden = !!fullMatch?.requires && !can(...fullMatch.requires);

  useEffect(() => {
    if (!loading && !session) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [session, loading, router, pathname]);

  useEffect(() => {
    if (!loading && session && forbidden) {
      toast.error("You don't have access to that page.");
      router.replace("/dashboard");
    }
  }, [loading, session, forbidden, router]);

  // Set on the document root, not a nested element: the Mantine color scales
  // (--brand-0…9 in globals.css) are declared on :root and resolve
  // `var(--color-brand)` there, so overriding it further down the tree would
  // only reach elements that reference --color-brand directly.
  useEffect(() => {
    const root = document.documentElement;
    if (activeShop?.brand_color) {
      root.style.setProperty("--color-brand", activeShop.brand_color);
    } else {
      root.style.removeProperty("--color-brand");
    }
    return () => {
      root.style.removeProperty("--color-brand");
    };
  }, [activeShop?.brand_color]);

  if (loading || !session || !activeShop || forbidden) return <Spinner />;

  const items = NAV.filter((i) => !i.requires || can(...i.requires));
  const active = items.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));

  // Labels disappear in the icon rail, but only from `sm` up: the phone
  // overlay is always full width and always shows them.
  const railHidden = collapsed && "sm:hidden";

  return (
    <AppShell
      layout="alt"
      padding={0}
      header={{ height: 56 }}
      navbar={{
        width: collapsed ? NAV_WIDTH_COLLAPSED : NAV_WIDTH,
        breakpoint: "sm",
        collapsed: { mobile: !mobileOpen },
      }}
      transitionDuration={150}
    >
      <AppShell.Navbar className="no-print border-r border-line bg-surface" withBorder={false}>
        <AppShell.Section className="p-2">
          <div className="flex items-center gap-2">
            <Link href="/dashboard" className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1">
              <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand text-white shadow-sm shadow-brand/30">
                {activeShop.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={imageSrc(activeShop.logo_url)} alt="" className="size-full object-cover" />
                ) : (
                  <Store className="size-4" />
                )}
              </div>
              <div className={cn("min-w-0", railHidden)}>
                {/* The shop, not the tenant, is what a cashier actually needs to
                    confirm at a glance — especially since they never see the
                    switcher below when they're locked to just one. */}
                <p className="truncate text-sm font-semibold leading-tight text-ink">
                  {activeShop.name}
                </p>
                <p className="truncate text-xs text-ink-faint">
                  {session.tenant.name} · {activeShop.currency_code}
                </p>
              </div>
            </Link>
            <IconButton hiddenFrom="sm" onClick={mobile.close} aria-label="Close menu">
              <X className="size-4" />
            </IconButton>
          </div>
          {session.shops.length > 1 && (
            <div className={cn("mt-3.5 px-1", railHidden)}>
              <Select
                value={activeShop.id}
                onChange={(e) => setActiveShopId(Number(e.target.value))}
                className="h-8 text-xs"
              >
                {session.shops.map((shop) => (
                  <option key={shop.id} value={shop.id}>
                    {shop.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </AppShell.Section>

        <AppShell.Section grow component="nav" className="flex flex-col gap-1 overflow-y-auto p-2">
          {items.map((item) => {
            const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <Tooltip key={item.href} label={item.label} position="right" disabled={!collapsed} visibleFrom="sm">
                <UnstyledButton
                  component={Link}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "flex h-8 items-center gap-2 overflow-hidden rounded-md p-2 text-sm transition-colors max-sm:h-11 max-sm:text-base",
                    isActive
                      ? "bg-brand-soft font-medium text-brand"
                      : "text-ink hover:bg-brand-soft hover:text-brand",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  <span className={cn("truncate", railHidden)}>{item.label}</span>
                </UnstyledButton>
              </Tooltip>
            );
          })}
        </AppShell.Section>

        <AppShell.Section className="p-2">
          <div className={cn("flex items-center gap-2 px-1 py-1", collapsed && "sm:justify-center sm:px-0")}>
            <div className={cn("min-w-0 flex-1", railHidden)}>
              <p className="truncate text-sm font-medium text-ink">{session.user.full_name}</p>
              <p className="truncate text-xs text-ink-faint capitalize">{session.user.role}</p>
            </div>
            <IconButton onClick={signOut} aria-label="Sign out" className="shrink-0">
              <LogOut className="size-4" />
            </IconButton>
          </div>
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Header
        withBorder={false}
        className="no-print flex items-center gap-3 border-b border-line bg-surface px-3"
      >
        <IconButton hiddenFrom="sm" onClick={mobile.open} aria-label="Open menu">
          <PanelLeft className="size-4" />
        </IconButton>
        <IconButton
          visibleFrom="sm"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <PanelLeft className="size-4" />
        </IconButton>
        <div className="h-4 w-px bg-line" />
        <Breadcrumbs
          separator={<ChevronRight className="size-3.5" />}
          separatorMargin={6}
          classNames={{ root: "text-sm text-ink-soft", separator: "text-ink-soft" }}
        >
          {!active || active.href === "/dashboard" ? (
            <span className="text-ink">Dashboard</span>
          ) : (
            <Anchor component={Link} href="/dashboard" underline="never" className="text-sm text-ink-soft hover:text-ink">
              Dashboard
            </Anchor>
          )}
          {active && active.href !== "/dashboard" && <span className="text-ink">{active.label}</span>}
        </Breadcrumbs>
      </AppShell.Header>

      <AppShell.Main>
        <div className="mx-auto w-full max-w-7xl px-3 py-4">{children}</div>
      </AppShell.Main>
    </AppShell>
  );
}
