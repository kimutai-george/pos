"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgePercent, Package, RotateCcw, ShoppingBag, Wallet } from "lucide-react";
import { ApiError, get } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Report } from "@/lib/types";
import {
  Badge,
  Banner,
  Card,
  CardHeader,
  Empty,
  PageHeader,
  RankCard,
  Select,
  Spinner,
  StatTile,
} from "@/components/ui";

export default function ReportsPage() {
  const { money, activeShop } = useSession();
  const [days, setDays] = useState(30);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (d: number) => {
      if (!activeShop) return;
      setLoading(true);
      try {
        setReport(await get<Report>(`/reports?days=${d}&shop_id=${activeShop.id}`));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load reports.");
      } finally {
        setLoading(false);
      }
    },
    [activeShop],
  );

  useEffect(() => {
    void load(days);
  }, [days, load]);

  if (loading && !report) return <Spinner />;
  if (error) return <Banner tone="bad">{error}</Banner>;
  if (!report) return null;

  const s = report.summary;
  const peak = Math.max(1, ...report.revenue_by_day.map((d) => d.revenue_minor));

  return (
    <>
      <PageHeader
        action={
          <Select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="w-40"
          >
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </Select>
        }
      />

      {/* Headline figures — one grouped card, not five competing boxes. */}
      <Card className="mb-3">
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 p-4 sm:grid-cols-3">
          <StatTile icon={Wallet} tone="brand" label="Revenue" value={money(s.revenue_minor)} />
          <StatTile icon={ShoppingBag} tone="good" label="Sales" value={s.sales_count.toLocaleString()} />
          <StatTile icon={Package} tone="warn" label="Items sold" value={s.items_sold.toLocaleString()} />
          <StatTile icon={BadgePercent} tone="brand" label="Average sale" value={money(s.average_sale_minor)} />
          <StatTile icon={RotateCcw} tone="bad" label="Refunded" value={money(s.refunded_minor)} />
        </div>
      </Card>

      {/* Revenue over time — a single series, so no legend is needed. */}
      <Card className="mb-3">
        <CardHeader title="Revenue over time" description="Completed sales, by day." />
        <div className="p-4">
          {s.sales_count === 0 ? (
            <Empty title="No sales in this period yet." />
          ) : (
            <div className="flex h-48 items-end gap-1">
              {report.revenue_by_day.map((d) => (
                <div key={d.date} className="group relative h-full flex-1">
                  <div
                    className="absolute bottom-0 w-full rounded-t bg-brand transition group-hover:brightness-110"
                    style={{ height: `${Math.max(2, (d.revenue_minor / peak) * 100)}%` }}
                  />
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border border-line bg-surface px-2 py-1 text-xs whitespace-nowrap shadow-sm group-hover:block">
                    <span className="font-medium">{money(d.revenue_minor)}</span>
                    <span className="text-ink-faint"> · {d.sales_count} sales</span>
                    <div className="text-ink-faint">{d.date}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <RankCard title="Best sellers" caption="By units sold." rows={report.top_products} unit="sold" />
        <RankCard title="Sales by staff" caption="Revenue per person." rows={report.sales_by_staff} unit="sales" />
        <RankCard
          title="Collection by register"
          caption="Revenue per till."
          rows={report.sales_by_register}
          unit="sales"
        />
        <RankCard title="How customers paid" rows={report.payment_mix} unit="sales" />

        <Card>
          <CardHeader title="Needs restocking" description="At or below the reorder point." />
          {report.low_stock.length === 0 ? (
            <Empty title="Everything is above its reorder point." />
          ) : (
            <ul className="divide-y divide-line">
              {report.low_stock.map((row) => (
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
      </div>
    </>
  );
}
