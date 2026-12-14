"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Minus, Package, Plus, Printer, ShoppingCart } from "lucide-react";
import { Drawer, Kbd, Modal } from "@mantine/core";
import { useElementSize, useMediaQuery } from "@mantine/hooks";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { ApiError, get, imageSrc, post } from "@/lib/api";
import { toMinor } from "@/lib/money";
import { useSession } from "@/lib/session";
import type {
  CartLine,
  CatalogItem,
  Category,
  Customer,
  PaymentMethod,
  Quote,
  Register,
  Sale,
  Shift,
} from "@/lib/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  CategoryChip,
  Dialog,
  Empty,
  Field,
  Input,
  Select,
  Spinner,
} from "@/components/ui";
import { NumericKeypad } from "@/components/numeric-keypad";

const PAYMENTS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile", label: "Mobile money" },
  { value: "other", label: "Other" },
];

export default function SellPage() {
  const { money, can, activeShop, session, setActiveShopId, reload } = useSession();
  const canForceClose = can("shifts.force_close");
  const decimals = activeShop!.currency_decimals;
  // If the active shop turns out to be stale (e.g. it was reassigned or
  // recreated server-side since this tab last loaded the session), a single
  // self-heal attempt refetches the session instead of leaving the page
  // stuck on a confusing "Not found".
  const triedReloadRef = useRef(false);

  const [shift, setShift] = useState<Shift | null>(null);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState<number | "all">("all");
  const [customerId, setCustomerId] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("cash");
  const [tendered, setTendered] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [closingElsewhere, setClosingElsewhere] = useState(false);
  const [countedElsewhere, setCountedElsewhere] = useState("");
  const [cartOpen, setCartOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  // The line the +/- keys act on: whichever was added or changed last.
  const [lastVariantId, setLastVariantId] = useState<number | null>(null);
  // Laid out by the room this page actually has, not the window: with the
  // sidebar open a tablet leaves far less than its viewport width.
  const { ref: layoutRef, width: layoutWidth } = useElementSize();
  const compact = layoutWidth > 0 && layoutWidth < 760;

  const refresh = useCallback(async () => {
    try {
      const [s, c, cats, cust, regs] = await Promise.all([
        get<Shift | null>("/register/shift"),
        get<CatalogItem[]>(`/catalog?shop_id=${activeShop!.id}`),
        get<Category[]>("/categories"),
        get<Customer[]>("/customers"),
        get<Register[]>(`/registers?shop_id=${activeShop!.id}`),
      ]);
      setShift(s);
      setCatalog(c);
      setCategories(cats);
      setCustomers(cust);
      setRegisters(regs);
      setError(null);
    } catch (err) {
      // A 404 here almost always means this tab's idea of the active shop
      // is stale (reassigned/recreated server-side since the session last
      // loaded) rather than a real "no such shop" — refetch the session
      // once and let it self-correct instead of showing a bare "Not found".
      if (err instanceof ApiError && err.status === 404 && !triedReloadRef.current) {
        triedReloadRef.current = true;
        await reload();
        return;
      }
      setError(err instanceof ApiError ? err.message : "Could not load the register.");
    } finally {
      setLoading(false);
    }
  }, [activeShop, reload]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The server owns the money rules; ask it for the totals rather than
  // reimplementing rounding and tax here.
  useEffect(() => {
    if (cart.length === 0) {
      setQuote(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const q = await post<Quote>("/register/quote", {
          items: cart.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity })),
          payment_method: payment,
          amount_tendered_minor: payment === "cash" ? toMinor(tendered, decimals) : null,
        });
        if (!controller.signal.aborted) setQuote(q);
      } catch {
        /* a stale quote is harmless; checkout re-validates server-side */
      }
    }, 150);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [cart, payment, tendered, decimals]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((c) => {
      if (categoryId !== "all" && c.category_id !== categoryId) return false;
      if (!q) return true;
      return (
        c.product_name.toLowerCase().includes(q) ||
        c.variant_label.toLowerCase().includes(q) ||
        (c.sku ?? "").toLowerCase().includes(q)
      );
    });
  }, [catalog, search, categoryId]);

  function addItem(item: CatalogItem) {
    setLastVariantId(item.variant_id);
    setCart((cur) => {
      const found = cur.find((l) => l.variant_id === item.variant_id);
      if (found) {
        return cur.map((l) =>
          l.variant_id === item.variant_id ? { ...l, quantity: l.quantity + 1 } : l,
        );
      }
      return [
        ...cur,
        {
          variant_id: item.variant_id,
          product_name: item.product_name,
          variant_label: item.variant_label,
          unit_price_minor: item.unit_price_minor,
          quantity: 1,
          stock_qty: item.stock_qty,
        },
      ];
    });
  }

  const changeQty = useCallback((variantId: number, delta: number) => {
    setLastVariantId(variantId);
    setCart((cur) =>
      cur
        .map((l) => (l.variant_id === variantId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  }, []);

  /** Enter in the search box: a scanned or typed SKU that matches exactly
   * wins (and clears the box for the next scan); otherwise the first
   * in-stock result is added. */
  function addFromSearch() {
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = catalog.find((c) => (c.sku ?? "").toLowerCase() === q);
    const pick = exact ?? filtered.find((c) => c.stock_qty > 0);
    if (!pick) {
      toast.error(filtered.length === 0 ? "No product matches that." : "Nothing in stock matches that.");
      return;
    }
    if (pick.stock_qty <= 0) {
      toast.error(`${pick.product_name} is out of stock.`);
      return;
    }
    addItem(pick);
    if (exact) setSearch("");
  }

  // Keyboard shortcuts for a till with a keyboard: "/" jumps to search,
  // "+" and "-" change the quantity of the last line touched. Ignored while
  // typing in a field or while any dialog is open.
  const dialogOpen = showCheckout || cartOpen || confirmClear;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (dialogOpen || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === "/") {
        e.preventDefault();
        document.getElementById("sell-search")?.focus();
        return;
      }
      const delta = e.key === "+" || e.key === "=" ? 1 : e.key === "-" ? -1 : 0;
      if (delta === 0 || cart.length === 0) return;
      const target = cart.find((l) => l.variant_id === lastVariantId) ?? cart[cart.length - 1];
      e.preventDefault();
      changeQty(target.variant_id, delta);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dialogOpen, cart, lastVariantId, changeQty]);

  function resetSale() {
    setCart([]);
    setTendered("");
    setCustomerId("");
    setPayment("cash");
    setQuote(null);
    setConfirmClear(false);
    setCartOpen(false);
  }

  async function openShift(registerId: number, floatInput: string) {
    setBusy(true);
    try {
      const s = await post<Shift>("/register/shift/open", {
        register_id: registerId,
        opening_float_minor: toMinor(floatInput, decimals) ?? 0,
      });
      setShift(s);
      toast.success("Shift opened.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not open the shift.");
    } finally {
      setBusy(false);
    }
  }

  async function closeShiftElsewhere(countedInput: string) {
    setBusy(true);
    try {
      await post<Shift>("/register/shift/close", {
        counted_cash_minor: toMinor(countedInput, decimals) ?? 0,
      });
      toast.success("Shift closed.");
      setShift(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not close that shift.");
    } finally {
      setBusy(false);
    }
  }

  async function forceCloseShift(registerId: number, countedInput: string) {
    setBusy(true);
    try {
      await post<Shift>(`/register/shift/${registerId}/force-close`, {
        counted_cash_minor: toMinor(countedInput, decimals) ?? 0,
      });
      toast.success("Shift closed.");
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not close that shift.");
    } finally {
      setBusy(false);
    }
  }

  async function checkout() {
    setBusy(true);
    setError(null);
    try {
      const sale = await post<Sale>("/register/sales", {
        items: cart.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity })),
        payment_method: payment,
        amount_tendered_minor: payment === "cash" ? toMinor(tendered, decimals) : null,
        customer_id: customerId ? Number(customerId) : null,
      });
      // The modal stays open — it switches to the success view, which reads
      // from this snapshot, so resetting the live cart underneath is safe.
      setReceipt(sale);
      resetSale();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not complete the sale.");
    } finally {
      setBusy(false);
    }
  }

  function closeCheckout() {
    setShowCheckout(false);
    setReceipt(null);
    setError(null);
  }

  if (loading) return <Spinner />;

  // --- No shift open: the only thing to do is start one -------------------
  if (!shift) {
    return (
      <OpenShift
        registers={registers}
        onOpen={openShift}
        onForceClose={forceCloseShift}
        canForceClose={canForceClose}
        busy={busy}
        error={error}
      />
    );
  }

  // --- Open shift belongs to a different shop than the one selected in the
  // sidebar: selling here would silently attribute the sale to that other
  // shop, not the one on screen, so block it and make the mismatch explicit
  // instead of letting it happen quietly. -----------------------------------
  if (shift.shop_id !== activeShop!.id) {
    const shiftShopName = session?.shops.find((s) => s.id === shift.shop_id)?.name ?? "another shop";
    return (
      <div className="mx-auto max-w-md">
        <Card>
          <CardHeader
            title="Shift open elsewhere"
            description={`Your open shift belongs to ${shiftShopName}, not ${activeShop!.name}.`}
          />
          <div className="space-y-3 p-4">
            <Banner tone="warn">
              You can only have one open shift at a time — it's tied to whichever till you're
              actually behind. Selling here would still be recorded against {shiftShopName}.
            </Banner>

            <Button
              variant="primary"
              size="lg"
              className="w-full"
              onClick={() => setActiveShopId(shift.shop_id)}
            >
              Switch to {shiftShopName}
            </Button>

            {!closingElsewhere ? (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => setClosingElsewhere(true)}
              >
                Or close it and open a shift for {activeShop!.name} instead
              </Button>
            ) : (
              <div className="space-y-3 rounded-lg border border-line p-3">
                <Field
                  label={`Counted cash at ${shiftShopName}`}
                  hint="What is physically in that drawer right now."
                >
                  <Input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={countedElsewhere}
                    onChange={(e) => setCountedElsewhere(e.target.value)}
                    placeholder="0.00"
                    autoFocus
                  />
                </Field>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => setClosingElsewhere(false)}
                    disabled={busy}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    className="flex-1"
                    disabled={busy}
                    onClick={() => closeShiftElsewhere(countedElsewhere)}
                  >
                    {busy ? "Closing…" : "Close & continue here"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    );
  }

  const tenderedMinor = toMinor(tendered, decimals);
  const shortfall =
    payment === "cash" && quote !== null && (tenderedMinor === null || tenderedMinor < quote.total_minor);

  return (
    <>
      {showCheckout && (
        <CheckoutModal
          cart={cart}
          quote={quote}
          customerId={customerId}
          customers={customers}
          payment={payment}
          tendered={tendered}
          shortfall={shortfall}
          busy={busy}
          error={error}
          receipt={receipt}
          onCustomerChange={setCustomerId}
          onPaymentChange={setPayment}
          onTenderedChange={setTendered}
          onComplete={checkout}
          onClose={closeCheckout}
        />
      )}

      {/* The cart's contents, shown in the side column when there is room
          and in a bottom drawer when there is not. */}
      {(() => {
        const cartBody = (
          <>
              {error && !showCheckout && (
                <div className="mb-3">
                  <Banner tone="bad">{error}</Banner>
                </div>
              )}

              {cart.length === 0 ? (
                <Empty title="Tap a product to add it." />
              ) : (
                <>
                  <ul className="mb-3 max-h-[50vh] space-y-2 overflow-y-auto overscroll-contain pr-1">
                    {cart.map((line) => (
                      <li
                        key={line.variant_id}
                        className="flex items-center gap-2 rounded-lg border border-line p-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{line.product_name}</p>
                          <p className="truncate text-xs text-ink-faint">
                            {line.variant_label} · {money(line.unit_price_minor)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="secondary"
                            className="size-9 p-0"
                            onClick={() => changeQty(line.variant_id, -1)}
                            aria-label="Decrease"
                          >
                            <Minus className="size-4" />
                          </Button>
                          <span className="tabular w-6 text-center text-sm">{line.quantity}</span>
                          <Button
                            variant="secondary"
                            className="size-9 p-0"
                            onClick={() => changeQty(line.variant_id, 1)}
                            aria-label="Increase"
                          >
                            <Plus className="size-4" />
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="space-y-3 border-t border-line pt-3">
                    {quote && (
                      <div className="tabular flex items-center justify-between text-base font-semibold">
                        <span>Total</span>
                        <span>{money(quote.total_minor)}</span>
                      </div>
                    )}

                    <Button
                      variant="primary"
                      size="lg"
                      className="w-full"
                      onClick={() => {
                        setCartOpen(false);
                        setShowCheckout(true);
                      }}
                      disabled={!quote}
                    >
                      Checkout
                    </Button>
                  </div>
                </>
              )}
          </>
        );
        const catalogCard = (
        <Card className={cn("flex flex-col overflow-hidden", !compact && "h-full min-h-0")}>
          <div className="shrink-0 space-y-3 border-b border-line p-3">
            <div className="flex items-center gap-3">
              <Input
                id="sell-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFromSearch();
                  }
                }}
                placeholder="Search products or scan a SKU…"
                className="flex-1"
                autoFocus
              />
              {!compact && (
                <p className="hidden shrink-0 items-center gap-1 text-xs text-ink-faint lg:flex">
                  <Kbd size="xs">/</Kbd> search <Kbd size="xs">Enter</Kbd> add <Kbd size="xs">+</Kbd>
                  <Kbd size="xs">-</Kbd> quantity
                </p>
              )}
            </div>
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <CategoryChip active={categoryId === "all"} onClick={() => setCategoryId("all")}>
                  All
                </CategoryChip>
                {categories.map((c) => (
                  <CategoryChip
                    key={c.id}
                    active={categoryId === c.id}
                    onClick={() => setCategoryId(c.id)}
                  >
                    {c.name}
                  </CategoryChip>
                ))}
              </div>
            )}
          </div>
          <div className={cn("p-3", !compact && "min-h-0 flex-1 overflow-y-auto")}>
            {filtered.length === 0 ? (
              <Empty
                title="No products match."
                hint={
                  categoryId !== "all"
                    ? "Try a different category or clear the search."
                    : "Try a different search."
                }
              />
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
                {filtered.map((item) => {
                  const outOfStock = item.stock_qty <= 0;
                  return (
                    <button
                      key={item.variant_id}
                      onClick={() => !outOfStock && addItem(item)}
                      disabled={outOfStock}
                      aria-disabled={outOfStock}
                      title={outOfStock ? "Out of stock" : undefined}
                      className={
                        outOfStock
                          ? "flex cursor-not-allowed gap-3 rounded-lg border border-line p-3 text-left opacity-50 grayscale"
                          : "flex gap-3 rounded-lg border border-line p-3 text-left transition hover:border-brand hover:bg-brand-soft"
                      }
                    >
                      <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-canvas">
                        {item.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={imageSrc(item.image_url)}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : (
                          <Package className="size-5 text-ink-faint" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-ink">
                          {item.product_name}
                        </span>
                        <span className="block truncate text-xs text-ink-faint">
                          {item.variant_label}
                        </span>
                        <div className="mt-2 flex items-center justify-between">
                          <span className="tabular text-sm font-semibold">
                            {money(item.unit_price_minor)}
                          </span>
                          <Badge tone={outOfStock ? "bad" : "neutral"}>
                            {outOfStock ? "Out of stock" : item.stock_qty}
                          </Badge>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
        );
        const clearButton =
          cart.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setConfirmClear(true)}>
              Clear
            </Button>
          ) : undefined;

        return (
          <div ref={layoutRef}>
            {compact ? (
              <div className="space-y-3">
                {catalogCard}
                <CloseShiftCard shift={shift} onClosed={refresh} />

                {/* Always within reach: the running total, one tap from the cart. */}
                <div className="no-print sticky bottom-3 z-10">
                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full shadow-lg shadow-ink/20"
                    onClick={() => setCartOpen(true)}
                    disabled={cart.length === 0}
                  >
                    <ShoppingCart className="size-5" />
                    {cart.length === 0
                      ? "No items yet"
                      : `View sale · ${cart.reduce((n, l) => n + l.quantity, 0)} ${cart.reduce((n, l) => n + l.quantity, 0) === 1 ? "item" : "items"}${quote ? ` · ${money(quote.total_minor)}` : ""}`}
                  </Button>
                </div>

                <Drawer
                  opened={cartOpen}
                  onClose={() => setCartOpen(false)}
                  position="bottom"
                  size="85%"
                  radius="1.05rem 1.05rem 0 0"
                  title={<span className="text-base font-medium text-ink">Current sale</span>}
                  overlayProps={{ backgroundOpacity: 0.3 }}
                >
                  {clearButton && <div className="mb-2 flex justify-end">{clearButton}</div>}
                  {cartBody}
                </Drawer>
              </div>
            ) : (
              <div className="grid h-[calc(100dvh-5.5rem)] grid-cols-[minmax(0,1fr)_340px] gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
                {/* Catalog — its own scroll region, independent of the cart */}
                {catalogCard}

                {/* Cart — its own scroll region. The "Current sale" header
                    stays pinned; only the body below it scrolls. */}
                <div className="flex h-full min-h-0 flex-col gap-3">
                  <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <div className="shrink-0">
                      <CardHeader title="Current sale" action={clearButton} />
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto p-3">{cartBody}</div>
                  </Card>
                  <CloseShiftCard shift={shift} onClosed={refresh} />
                </div>
              </div>
            )}
          </div>
        );
      })()}

      <Dialog
        opened={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear this sale?"
        description="Every item in the current sale will be removed."
      >
        <div className="flex justify-end gap-2">
          <Button onClick={() => setConfirmClear(false)}>Keep it</Button>
          <Button variant="danger" onClick={resetSale}>
            Clear sale
          </Button>
        </div>
      </Dialog>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-ink-soft">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

// --- Open shift ------------------------------------------------------------

function OpenShift({
  registers,
  onOpen,
  onForceClose,
  canForceClose,
  busy,
  error,
}: {
  registers: Register[];
  onOpen: (registerId: number, float: string) => void;
  onForceClose: (registerId: number, counted: string) => void;
  canForceClose: boolean;
  busy: boolean;
  error: string | null;
}) {
  const [registerId, setRegisterId] = useState<number | null>(registers[0]?.id ?? null);
  const [float, setFloat] = useState("");
  const [forcing, setForcing] = useState(false);
  const [counted, setCounted] = useState("");

  const selected = registers.find((r) => r.id === registerId) ?? null;

  return (
    <div className="mx-auto max-w-md">
      <Card>
        <CardHeader
          title="Open your shift"
          description="Count the cash already in the drawer and enter it as your starting float."
        />
        <div className="space-y-3 p-4">
          {error && <Banner tone="bad">{error}</Banner>}

          {registers.length === 0 ? (
            <Empty title="No registers yet." hint="Someone with register permissions can add one under Settings." />
          ) : (
            <>
              <Field label="Register">
                <div className="space-y-2">
                  {registers.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        setRegisterId(r.id);
                        setForcing(false);
                      }}
                      className={`w-full rounded-lg border p-3 text-left transition ${
                        registerId === r.id
                          ? "border-brand bg-brand-soft"
                          : "border-line hover:border-brand"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{r.name}</span>
                        <Badge tone={r.open_shift ? "warn" : "good"} dot>
                          {r.open_shift ? "In use" : "Free"}
                        </Badge>
                      </div>
                      {r.open_shift && (
                        <p className="mt-1 text-xs text-ink-faint">
                          {r.open_shift.staff_name} since{" "}
                          {new Date(r.open_shift.opened_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      )}
                    </button>
                  ))}
                </div>
              </Field>

              {selected?.open_shift && !forcing && (
                <Banner tone="warn">
                  {canForceClose
                    ? `${selected.open_shift.staff_name} still has this register open. Close their shift out below, or pick a free register.`
                    : `${selected.open_shift.staff_name} still has this register open. Ask someone who can force-close a shift, or pick a free register.`}
                </Banner>
              )}

              {selected?.open_shift && canForceClose && !forcing && (
                <Button variant="secondary" className="w-full" onClick={() => setForcing(true)}>
                  Close their shift and take over
                </Button>
              )}

              {selected?.open_shift && canForceClose && forcing && (
                <div className="space-y-3 rounded-lg border border-line p-3">
                  <Field label="Counted cash" hint="What is physically in the drawer right now.">
                    <Input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      value={counted}
                      onChange={(e) => setCounted(e.target.value)}
                      placeholder="0.00"
                    />
                  </Field>
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={busy}
                    onClick={() => onForceClose(selected.id, counted)}
                  >
                    {busy ? "Closing…" : "Close their shift"}
                  </Button>
                </div>
              )}

              <Field label="Opening cash">
                <Input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={float}
                  onChange={(e) => setFloat(e.target.value)}
                  placeholder="150.00"
                />
              </Field>

              <Button
                variant="primary"
                size="lg"
                className="w-full"
                disabled={busy || !registerId || !!selected?.open_shift}
                onClick={() => registerId && onOpen(registerId, float)}
              >
                {busy ? "Opening…" : "Open shift"}
              </Button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}

// --- Close shift -----------------------------------------------------------

function CloseShiftCard({ shift, onClosed }: { shift: Shift; onClosed: () => Promise<void> }) {
  const { money, activeShop } = useSession();
  const decimals = activeShop!.currency_decimals;
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState("");
  const [busy, setBusy] = useState(false);

  async function close() {
    setBusy(true);
    try {
      await post<Shift>("/register/shift/close", {
        counted_cash_minor: toMinor(counted, decimals) ?? 0,
      });
      toast.success("Shift closed.");
      setOpen(false);
      setCounted("");
      await onClosed();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not close the shift.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between p-3">
        <div>
          <p className="text-sm font-medium">Shift open</p>
          <p className="tabular text-xs text-ink-faint">
            Float {money(shift.opening_float_minor)}
          </p>
        </div>
        <Button size="sm" onClick={() => setOpen((v) => !v)}>
          {open ? "Cancel" : "Close shift"}
        </Button>
      </div>

      {open && (
        <div className="space-y-3 border-t border-line p-3">
          <Field label="Counted cash" hint="What is physically in the drawer now.">
            <Input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              value={counted}
              onChange={(e) => setCounted(e.target.value)}
              placeholder="0.00"
            />
          </Field>
          <Button variant="primary" className="w-full" onClick={close} disabled={busy}>
            {busy ? "Closing…" : "Close shift"}
          </Button>
        </div>
      )}
    </Card>
  );
}

// --- Checkout (full screen) -------------------------------------------------

function CheckoutModal({
  cart,
  quote,
  customerId,
  customers,
  payment,
  tendered,
  shortfall,
  busy,
  error,
  receipt,
  onCustomerChange,
  onPaymentChange,
  onTenderedChange,
  onComplete,
  onClose,
}: {
  cart: CartLine[];
  quote: Quote | null;
  customerId: string;
  customers: Customer[];
  payment: PaymentMethod;
  tendered: string;
  shortfall: boolean;
  busy: boolean;
  error: string | null;
  receipt: Sale | null;
  onCustomerChange: (id: string) => void;
  onPaymentChange: (p: PaymentMethod) => void;
  onTenderedChange: (v: string) => void;
  onComplete: () => void;
  onClose: () => void;
}) {
  const { money, activeShop } = useSession();
  const decimals = activeShop!.currency_decimals;
  const tenderedMinor = toMinor(tendered, decimals);

  // Edge to edge on a phone, a centered panel on anything wider.
  const fullScreen = useMediaQuery("(max-width: 40em)");

  return (
    <Modal
      opened
      onClose={onClose}
      title={receipt ? "Sale complete" : "Checkout"}
      fullScreen={fullScreen}
      centered
      size="56rem"
      yOffset="4vh"
      padding={0}
      radius={fullScreen ? 0 : "1.35rem"}
      overlayProps={{ backgroundOpacity: 0.5, blur: 2, color: "var(--color-ink)" }}
      closeButtonProps={{ "aria-label": "Close checkout" }}
      classNames={{
        content: "flex flex-col overflow-hidden bg-canvas shadow-2xl sm:h-[min(92vh,56rem)] sm:ring-1 sm:ring-ink/10",
        header: "no-print h-14 min-h-14 shrink-0 border-b border-line bg-surface px-3 py-0 sm:px-4",
        title: "text-sm font-semibold text-ink",
        body: "flex min-h-0 flex-1 flex-col",
      }}
    >
        <div className="w-full flex-1 overflow-y-auto p-3 sm:p-6">
            {receipt ? (
              <SuccessView sale={receipt} onNewSale={onClose} />
            ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {/* Order summary */}
              <div>
                <h2 className="mb-3 text-lg font-semibold text-ink">Order summary</h2>
                <Card>
                  <ul className="divide-y divide-line">
                    {cart.map((line) => (
                      <li key={line.variant_id} className="flex items-center justify-between gap-3 px-3 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{line.product_name}</p>
                          <p className="truncate text-xs text-ink-faint">
                            {line.variant_label} · {line.quantity} × {money(line.unit_price_minor)}
                          </p>
                        </div>
                        <span className="tabular shrink-0 text-sm font-medium">
                          {money(line.unit_price_minor * line.quantity)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {quote && (
                    <dl className="tabular space-y-1.5 border-t border-line p-3 text-sm">
                      <Row label="Subtotal" value={money(quote.subtotal_minor)} />
                      {quote.sale_discount_minor > 0 && (
                        <Row label="Discount" value={`−${money(quote.sale_discount_minor)}`} />
                      )}
                      <Row
                        label={`Tax (${(activeShop!.tax_rate_bp / 100).toFixed(2)}%)`}
                        value={money(quote.tax_minor)}
                      />
                      <div className="flex justify-between border-t border-line pt-2 text-base font-semibold text-ink">
                        <dt>Total</dt>
                        <dd>{money(quote.total_minor)}</dd>
                      </div>
                    </dl>
                  )}
                </Card>
              </div>

              {/* Payment */}
              <div>
                <h2 className="mb-3 text-lg font-semibold text-ink">Payment</h2>
                <Card className="space-y-3 p-3">
                  {error && <Banner tone="bad">{error}</Banner>}

                  <Field label="Customer">
                    <Select value={customerId} onChange={(e) => onCustomerChange(e.target.value)}>
                      <option value="">Walk-in customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <Field label="Payment method">
                    <Select value={payment} onChange={(e) => onPaymentChange(e.target.value as PaymentMethod)}>
                      {PAYMENTS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  {payment === "cash" && (
                    <>
                      <Field label="Amount tendered">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          value={tendered}
                          onChange={(e) => onTenderedChange(e.target.value)}
                          placeholder="0.00"
                          autoFocus
                        />
                      </Field>
                      <NumericKeypad value={tendered} onChange={onTenderedChange} className="max-w-64" />
                      {quote && !shortfall && tenderedMinor !== null && (
                        <div className="tabular flex justify-between rounded-lg bg-good-soft px-3 py-2 text-sm font-medium text-good">
                          <span>Change</span>
                          <span>{money(quote.change_minor)}</span>
                        </div>
                      )}
                    </>
                  )}

                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full"
                    onClick={onComplete}
                    disabled={busy || shortfall || !quote}
                  >
                    {busy ? "Completing…" : quote ? `Complete sale · ${money(quote.total_minor)}` : "Complete sale"}
                  </Button>
                </Card>
              </div>
            </div>
          )}
        </div>
    </Modal>
  );
}

function SuccessView({ sale, onNewSale }: { sale: Sale; onNewSale: () => void }) {
  return (
    <div className="mx-auto max-w-sm">
      <div className="mb-4 text-center">
        <div className="mx-auto mb-3 flex size-14 items-center justify-center rounded-full bg-good-soft text-good">
          <Check className="size-7" />
        </div>
        <h2 className="text-xl font-semibold text-ink">Sale complete</h2>
        <p className="tabular mt-1 text-sm text-ink-faint">{sale.receipt_number}</p>
      </div>

      <ReceiptView sale={sale} />

      <div className="no-print mt-4 flex gap-2">
        <Button className="flex-1" onClick={() => window.print()}>
          <Printer className="size-4" />
          Print receipt
        </Button>
        <Button variant="primary" className="flex-1" onClick={onNewSale} autoFocus>
          New sale
        </Button>
      </div>
    </div>
  );
}

/** The `print-receipt` class is the sole target of the print stylesheet
 * (globals.css) — when printing, everything else on the page is hidden and
 * this is positioned to fill the page on its own. */
function ReceiptView({ sale }: { sale: Sale }) {
  const { money, activeShop } = useSession();

  return (
    <div className="print-receipt mx-auto max-w-xs rounded-lg border border-line bg-surface p-4 font-mono text-xs text-ink shadow-sm">
      <div className="mb-3 text-center">
        <p className="text-sm font-semibold tracking-wide uppercase">{activeShop?.name}</p>
        <p className="mt-0.5 text-ink-faint">{sale.receipt_number}</p>
        <p className="text-ink-faint">{new Date(sale.created_at).toLocaleString()}</p>
      </div>

      <div className="border-t border-dashed border-line" />

      <ul className="tabular my-3 space-y-1.5">
        {sale.items.map((item) => (
          <li key={item.id}>
            <div className="flex justify-between gap-2">
              <span className="min-w-0 truncate">{item.product_name}</span>
              <span className="shrink-0">{money(item.line_total_minor)}</span>
            </div>
            <div className="text-ink-faint">
              {item.quantity} × {money(item.unit_price_minor)}
              {item.variant_label ? ` · ${item.variant_label}` : ""}
            </div>
          </li>
        ))}
      </ul>

      <div className="border-t border-dashed border-line" />

      <dl className="tabular my-3 space-y-1">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd>{money(sale.subtotal_minor)}</dd>
        </div>
        {sale.sale_discount_minor > 0 && (
          <div className="flex justify-between">
            <dt>Discount</dt>
            <dd>−{money(sale.sale_discount_minor)}</dd>
          </div>
        )}
        <div className="flex justify-between">
          <dt>Tax</dt>
          <dd>{money(sale.tax_minor)}</dd>
        </div>
        <div className="flex justify-between border-t border-dashed border-line pt-1.5 text-sm font-semibold">
          <dt>TOTAL</dt>
          <dd>{money(sale.total_minor)}</dd>
        </div>
        <div className="flex justify-between pt-1.5">
          <dt className="capitalize">{sale.amount_tendered_minor !== null ? sale.payment_method : `Paid by ${sale.payment_method}`}</dt>
          {sale.amount_tendered_minor !== null && <dd>{money(sale.amount_tendered_minor)}</dd>}
        </div>
        {sale.amount_tendered_minor !== null && (
          <div className="flex justify-between">
            <dt>Change</dt>
            <dd>{money(sale.change_minor)}</dd>
          </div>
        )}
      </dl>

      {activeShop?.receipt_footer && (
        <>
          <div className="border-t border-dashed border-line" />
          <p className="mt-3 text-center text-ink-faint">{activeShop.receipt_footer}</p>
        </>
      )}
    </div>
  );
}
