"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { ApiError, get, post } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Sale, SaleSummary } from "@/lib/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  Dialog,
  Empty,
  Input,
  SearchInput,
  Select,
} from "@/components/ui";
import { DataTable, FROM_SM } from "@/components/data-table";
import { Download } from "lucide-react";
import { Skeleton } from "@mantine/core";

const STATUSES = ["completed", "refunded", "voided"] as const;
const PAYMENTS = ["cash", "card", "mobile", "other"] as const;

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function SalesPage() {
  const { money, can, activeShop } = useSession();
  const canRefund = can("sales.refund");
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Sale | null>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [payment, setPayment] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    // Date inputs give local calendar days; compare against local midnight
    // at each end so "to" includes the whole of that day.
    const fromTime = from ? new Date(`${from}T00:00:00`).getTime() : null;
    const toTime = to ? new Date(`${to}T23:59:59.999`).getTime() : null;
    return sales.filter((s) => {
      if (status && s.status !== status) return false;
      if (payment && s.payment_method !== payment) return false;
      const when = new Date(s.created_at).getTime();
      if (fromTime !== null && when < fromTime) return false;
      if (toTime !== null && when > toTime) return false;
      if (!q) return true;
      return (
        s.receipt_number.toLowerCase().includes(q) ||
        s.payment_method.toLowerCase().includes(q) ||
        s.status.toLowerCase().includes(q)
      );
    });
  }, [sales, search, status, payment, from, to]);

  const filtering = !!(search.trim() || status || payment || from || to);

  function clearFilters() {
    setSearch("");
    setStatus("");
    setPayment("");
    setFrom("");
    setTo("");
  }

  /** Downloads exactly the rows the filters leave on screen (all pages). */
  function exportCsv() {
    const decimals = activeShop?.currency_decimals ?? 2;
    const cell = (value: string) => {
      // A leading = + - @ would be run as a formula by a spreadsheet.
      const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const lines = [
      ["Receipt", "Date", "Payment", "Status", `Total (${activeShop?.currency_code ?? ""})`],
      ...filtered.map((s) => [
        s.receipt_number,
        new Date(s.created_at).toLocaleString(),
        s.payment_method,
        s.status,
        (s.total_minor / 10 ** decimals).toFixed(decimals),
      ]),
    ].map((row) => row.map(cell).join(","));
    // The BOM makes Excel read the file as UTF-8.
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sales-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const load = useCallback(async () => {
    try {
      setSales(await get<SaleSummary[]>("/sales?limit=200"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load sales.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function openDetail(id: number) {
    try {
      setDetail(await get<Sale>(`/sales/${id}`));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not load that sale.");
    }
  }

  async function reverse(sale: Sale, action: "void" | "refund") {
    setBusy(true);
    try {
      const updated = await post<Sale>(`/sales/${sale.id}/${action}`, { reason: null });
      setDetail(updated);
      toast.success(`Sale ${action === "refund" ? "refunded" : "voided"}.`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : `Could not ${action} the sale.`);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <CardHeader title="Recent sales" description="Loading…" />
        <div className="space-y-3 p-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      </Card>
    );
  }

  return (
    <>
      {error && (
        <div className="mb-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      )}

      <Card>
        <CardHeader
          title="Recent sales"
          description={`${filtered.length} of ${sales.length} shown`}
          action={
            sales.length > 0 && (
              <>
                <SearchInput
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search receipt, payment, status…"
                  className="w-full sm:w-64"
                />
                <Button onClick={exportCsv} disabled={filtered.length === 0} className="shrink-0">
                  <Download className="size-4" />
                  Export CSV
                </Button>
              </>
            )
          }
        />
        {sales.length > 0 && (
          <div className="flex flex-wrap items-end gap-2 border-b border-line px-4 py-3">
            <label className="grid gap-1 text-xs text-ink-soft max-sm:flex-1">
              From
              <Input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className="sm:w-40" />
            </label>
            <label className="grid gap-1 text-xs text-ink-soft max-sm:flex-1">
              To
              <Input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="sm:w-40" />
            </label>
            <label className="grid gap-1 text-xs text-ink-soft max-sm:flex-1 sm:w-40">
              Status
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">All statuses</option>
                {STATUSES.map((v) => (
                  <option key={v} value={v}>
                    {capitalize(v)}
                  </option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs text-ink-soft max-sm:flex-1 sm:w-40">
              Payment
              <Select value={payment} onChange={(e) => setPayment(e.target.value)}>
                <option value="">All payments</option>
                {PAYMENTS.map((v) => (
                  <option key={v} value={v}>
                    {capitalize(v)}
                  </option>
                ))}
              </Select>
            </label>
            {filtering && (
              <Button variant="ghost" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
          </div>
        )}
        {sales.length === 0 ? (
          <Empty title="No sales yet." />
        ) : filtered.length === 0 ? (
          <Empty title="No sales match these filters." hint="Widen the dates or clear a filter." />
        ) : (
          <DataTable
            key={`${search}|${status}|${payment}|${from}|${to}`}
            records={filtered}
            onRowClick={(s) => openDetail(s.id)}
            columns={[
              {
                accessor: "receipt_number",
                title: "Receipt",
                sortable: true,
                cellsClassName: "tabular",
                render: (s) => (
                  <>
                    {s.receipt_number}
                    {/* On a phone the When and Payment columns are hidden, so
                        they ride here. */}
                    <span className="block text-xs text-ink-faint sm:hidden">
                      {new Date(s.created_at).toLocaleString()} · {capitalize(s.payment_method)}
                    </span>
                  </>
                ),
              },
              {
                accessor: "created_at",
                title: "When",
                sortable: true,
                cellsClassName: "text-ink-soft",
                visibleMediaQuery: FROM_SM,
                render: (s) => new Date(s.created_at).toLocaleString(),
              },
              {
                accessor: "payment_method",
                title: "Payment",
                sortable: true,
                visibleMediaQuery: FROM_SM,
                render: (s) => <Badge tone="neutral">{capitalize(s.payment_method)}</Badge>,
              },
              {
                accessor: "status",
                title: "Status",
                sortable: true,
                render: (s) => (
                  <Badge tone={s.status === "completed" ? "good" : "bad"} dot>
                    {s.status}
                  </Badge>
                ),
              },
              {
                accessor: "total_minor",
                title: "Total",
                sortable: true,
                textAlign: "right",
                cellsClassName: "tabular font-medium",
                render: (s) => money(s.total_minor),
              },
            ]}
          />
        )}
      </Card>

      {detail && (
        <Dialog
          opened
          onClose={() => setDetail(null)}
          title={detail.receipt_number}
          description={new Date(detail.created_at).toLocaleString()}
          flush
        >
            <div className="p-4">
              <ul className="tabular mb-3 space-y-1 border-b border-line pb-3 text-sm">
                {detail.items.map((item) => (
                  <li key={item.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {item.quantity}× {item.product_name}
                      {item.variant_label ? ` · ${item.variant_label}` : ""}
                    </span>
                    <span>{money(item.line_total_minor)}</span>
                  </li>
                ))}
              </ul>

              <dl className="tabular space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-ink-soft">Subtotal</dt>
                  <dd>{money(detail.subtotal_minor)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-soft">Tax</dt>
                  <dd>{money(detail.tax_minor)}</dd>
                </div>
                <div className="flex justify-between text-base font-semibold">
                  <dt>Total</dt>
                  <dd>{money(detail.total_minor)}</dd>
                </div>
              </dl>

              <div className="mt-3 flex items-center gap-2">
                <Badge tone={detail.status === "completed" ? "good" : "bad"} dot>{detail.status}</Badge>
                <span className="text-xs text-ink-faint capitalize">{detail.payment_method}</span>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {canRefund && detail.status === "completed" && (
                  <>
                    <Button variant="danger" size="sm" disabled={busy} onClick={() => reverse(detail, "refund")}>
                      Refund
                    </Button>
                    <Button variant="danger" size="sm" disabled={busy} onClick={() => reverse(detail, "void")}>
                      Void
                    </Button>
                  </>
                )}
                <Button className="ml-auto" size="sm" onClick={() => setDetail(null)}>
                  Close
                </Button>
              </div>
            </div>
        </Dialog>
      )}
    </>
  );
}
