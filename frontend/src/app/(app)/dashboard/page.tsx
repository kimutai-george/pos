"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  BadgePercent,
  Package,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Wallet,
} from "lucide-react";
import { ApiError, get } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Report, SaleSummary, Shift } from "@/lib/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  CategoryChip,
  Empty,
  Gauge,
  RankCard,
  SeverityPanel,
  Spinner,
  StatTile,
} from "@/components/ui";

/** Backend dates are bare "YYYY-MM-DD" strings — `new Date(iso)` parses those
 * as UTC midnight, which can shift the displayed weekday by one in timezones
 * behind UTC. Build the Date from local parts instead. */
function localDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export default function DashboardPage() {
  const { money, can, activeShop } = useSession();
  const canViewReports = can("reports.view");
  const [today, setToday] = useState<Report | null>(null);
  const [trend, setTrend] = useState<Report | null>(null);
  const [trendDays, setTrendDays] = useState<7 | 30>(7);
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const [shift, setShift] = useState<Shift | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeShop) return;
    try {
      // Reports are manager/owner only — a cashier still gets a useful
      // landing page (shift status, recent sales), just not the analytics.
      // Every call is scoped to the active shop, so switching shops in the
      // sidebar never mixes another branch's figures into this page.
      const [s, sh, t, tr] = await Promise.all([
        get<SaleSummary[]>(`/sales?limit=6&shop_id=${activeShop.id}`),
        get<Shift | null>("/register/shift"),
        canViewReports ? get<Report>(`/reports?days=1&shop_id=${activeShop.id}`) : Promise.resolve(null),
        canViewReports ? get<Report>(`/reports?days=30&shop_id=${activeShop.id}`) : Promise.resolve(null),
      ]);
      setSales(s);
      setShift(sh);
      setToday(t);
      setTrend(tr);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, [canViewReports, activeShop]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <Spinner />;

  const days = trend ? trend.revenue_by_day.slice(-trendDays) : [];
  const peak = Math.max(1, ...days.map((d) => d.revenue_minor));

  // "Today vs a typical day" — the 30-day window's daily average as a
  // baseline, so the gauge means something even for a shop with no notion
  // of a sales target. Capped display at 100%; the number keeps counting.
  const avgDailyRevenue = trend && trend.revenue_by_day.length
    ? trend.revenue_by_day.reduce((sum, d) => sum + d.revenue_minor, 0) / trend.revenue_by_day.length
    : 0;
  const todayRevenue = today?.summary.revenue_minor ?? 0;
  const pace = avgDailyRevenue > 0 ? Math.round((todayRevenue / avgDailyRevenue) * 100) : 0;
  const paceTone = pace >= 100 ? "good" : pace >= 50 ? "warn" : "bad";

  const outOfStock = today?.low_stock.filter((r) => r.stock_qty <= 0).length ?? 0;
  const lowStock = today ? today.low_stock.length - outOfStock : 0;

  return (
    <>
      <div className="-mt-4 mb-2 flex justify-end">
        <Button variant="primary" size="sm" component={Link} href="/sell">
          <ShoppingCart className="size-4" />
          {shift ? "Continue selling" : "Open register"}
        </Button>
      </div>

      {error && (
        <div className="mb-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      )}

      {canViewReports && today && trend ? (
        <>
          <div className="grid gap-3 lg:grid-cols-3">
            <Card className="flex flex-col items-center justify-center p-4">
              <Gauge
                pct={pace}
                tone={paceTone}
                value={avgDailyRevenue > 0 ? `${pace}%` : "—"}
                label="Vs. a typical day"
              />
              <p className="mt-1 text-center text-xs text-ink-faint">
                {avgDailyRevenue > 0
                  ? `${money(todayRevenue)} today, ${money(Math.round(avgDailyRevenue))} average`
                  : "Not enough history yet."}
              </p>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader
                title="Revenue trend"
                description="By day."
                action={
                  <div className="flex gap-1.5">
                    <CategoryChip active={trendDays === 7} onClick={() => setTrendDays(7)}>
                      7 days
                    </CategoryChip>
                    <CategoryChip active={trendDays === 30} onClick={() => setTrendDays(30)}>
                      30 days
                    </CategoryChip>
                  </div>
                }
              />
              <div className="p-4">
                {trend.summary.sales_count === 0 ? (
                  <Empty title="No sales in this window yet." />
                ) : (
                  <>
                    <div className="flex h-32 items-end gap-1">
                      {days.map((d) => (
                        <div key={d.date} className="group relative h-full flex-1">
                          <div
                            className="absolute bottom-0 w-full rounded-t bg-brand transition group-hover:brightness-110"
                            style={{ height: `${Math.max(2, (d.revenue_minor / peak) * 100)}%` }}
                          />
                          <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border border-line bg-surface px-2 py-1 text-xs whitespace-nowrap shadow-sm group-hover:block">
                            <span className="font-medium">{money(d.revenue_minor)}</span>
                            <div className="text-ink-faint">{d.date}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="mt-1.5 flex gap-1">
                      {days.map((d, i) => {
                        const showEvery = trendDays === 7 ? 1 : 5;
                        const show = i % showEvery === 0 || i === days.length - 1;
                        return (
                          <div key={d.date} className="flex-1 text-center text-[10px] text-ink-faint">
                            {show
                              ? localDate(d.date).toLocaleDateString(
                                  undefined,
                                  trendDays === 7 ? { weekday: "short" } : { month: "numeric", day: "numeric" },
                                )
                              : ""}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </Card>
          </div>

          <Card className="mt-3">
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 p-4 sm:grid-cols-3">
              <StatTile icon={Wallet} tone="brand" label="Revenue" value={money(today.summary.revenue_minor)} />
              <StatTile icon={ShoppingBag} tone="good" label="Sales" value={today.summary.sales_count.toLocaleString()} />
              <StatTile icon={Package} tone="brand" label="Items sold" value={today.summary.items_sold.toLocaleString()} />
              <StatTile
                icon={BadgePercent}
                tone="brand"
                label="Average sale"
                value={money(today.summary.average_sale_minor)}
              />
              <StatTile icon={RotateCcw} tone="warn" label="Refunded" value={money(today.summary.refunded_minor)} />
              <StatTile
                icon={Package}
                tone={outOfStock + lowStock > 0 ? "bad" : "good"}
                label="Needs reorder"
                value={(outOfStock + lowStock).toLocaleString()}
              />
            </div>
          </Card>

          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <RankCard
              title="Collection by register"
              caption="Revenue per till today."
              rows={today.sales_by_register}
              unit="sales"
              emptyTitle="No sales at any register yet today."
            />
            <RankCard
              title="Payment methods"
              caption="How customers paid today."
              rows={today.payment_mix}
              unit="sales"
              emptyTitle="No payments recorded yet today."
            />
            <SeverityPanel
              title="Stock signals"
              caption="Against each variant's reorder point."
              rows={[
                { label: "Out of stock", count: outOfStock, tone: "bad" },
                { label: "Low stock", count: lowStock, tone: "warn" },
              ]}
              emptyTitle="Everything is above its reorder point."
            />
          </div>
        </>
      ) : (
        <Card>
          <CardHeader
            title="Shift"
            description={shift ? "Your register is open." : "No register open yet."}
          />
          <div className="space-y-3 p-4">
            {shift ? (
              <>
                <div className="flex justify-between text-sm">
                  <span className="text-ink-soft">Opening float</span>
                  <span className="tabular font-medium">{money(shift.opening_float_minor)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-ink-soft">Opened</span>
                  <span>
                    {new Date(shift.opened_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </>
            ) : (
              <p className="text-sm text-ink-soft">Open a register to start ringing up sales.</p>
            )}
            <Button variant="primary" className="w-full" component={Link} href="/sell">
              {shift ? "Go to register" : "Open register"}
            </Button>
          </div>
        </Card>
      )}

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader
            title="Recent sales"
            description="The latest transactions."
            action={
              <Button size="sm" variant="ghost" component={Link} href="/sales">
                View all
              </Button>
            }
          />
          {sales.length === 0 ? (
            <Empty title="No sales yet." hint="They'll show up here as soon as you ring one up." />
          ) : (
            <ul className="divide-y divide-line">
              {sales.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="tabular truncate text-sm font-medium">{s.receipt_number}</p>
                    <p className="text-xs text-ink-faint">{new Date(s.created_at).toLocaleString()}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={s.status === "completed" ? "good" : "bad"} dot>
                      {s.status}
                    </Badge>
                    <span className="tabular text-sm font-medium">{money(s.total_minor)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {canViewReports && today && (
          <Card>
            <CardHeader
              title="Needs restocking"
              description="At or below the reorder point."
              action={
                <Button size="sm" variant="ghost" component={Link} href="/reorder">
                  View all
                </Button>
              }
            />
            {today.low_stock.length === 0 ? (
              <Empty title="Everything is above its reorder point." />
            ) : (
              <ul className="divide-y divide-line">
                {today.low_stock.slice(0, 6).map((row) => (
                  <li key={row.variant_id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm">{row.product_name}</p>
                      <p className="truncate text-xs text-ink-faint">{row.variant_label}</p>
                    </div>
                    <Badge tone={row.stock_qty <= 0 ? "bad" : "warn"}>
                      {row.stock_qty <= 0 ? "Out of stock" : `${row.stock_qty} left`}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
