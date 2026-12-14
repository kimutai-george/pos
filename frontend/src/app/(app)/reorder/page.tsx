"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, get, post } from "@/lib/api";
import { toast } from "@/lib/toast";
import { useSession } from "@/lib/session";
import type { LowStockRow } from "@/lib/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  Dialog,
  Empty,
  Field,
  Input,
  SearchInput,
} from "@/components/ui";
import { DataTable, FROM_SM } from "@/components/data-table";
import { Skeleton } from "@mantine/core";

export default function ReorderPage() {
  const { activeShop } = useSession();
  const [rows, setRows] = useState<LowStockRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [restocking, setRestocking] = useState<LowStockRow | null>(null);
  const [qty, setQty] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!activeShop) return;
    try {
      setRows(await get<LowStockRow[]>(`/inventory/low-stock?shop_id=${activeShop.id}`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load stock levels.");
    } finally {
      setLoading(false);
    }
  }, [activeShop]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.product_name.toLowerCase().includes(q) || r.variant_label.toLowerCase().includes(q),
    );
  }, [rows, search]);

  function openRestock(row: LowStockRow) {
    // Suggest enough to climb back above the reorder point; the user can
    // type any amount over it.
    setQty(String(Math.max(1, row.reorder_point - row.stock_qty + 1)));
    setRestocking(row);
  }

  async function restock(e: React.FormEvent) {
    e.preventDefault();
    const amount = Math.floor(Number(qty));
    if (!restocking || !activeShop || !Number.isFinite(amount) || amount <= 0) return;
    setBusy(true);
    try {
      await post(`/shops/${activeShop.id}/catalog/${restocking.variant_id}/stock`, {
        type: "restock",
        qty_delta: amount,
        note: "Restocked from the reorder list",
      });
      toast.success(`Added ${amount} to ${restocking.product_name} · ${restocking.variant_label}.`);
      setRestocking(null);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not adjust stock.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <Card>
        <CardHeader title="Reorder" description="Loading…" />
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
          title="Reorder"
          description={`${filtered.length} of ${rows.length} · active products at or below their reorder point, lowest stock first`}
          action={
            rows.length > 0 && (
              <SearchInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search product or variant…"
                className="w-full sm:w-64"
              />
            )
          }
        />
        {rows.length === 0 ? (
          <Empty title="Everything is above its reorder point." />
        ) : filtered.length === 0 ? (
          <Empty title="No items match your search." />
        ) : (
          <DataTable
            key={search}
            records={filtered}
            idAccessor="variant_id"
            columns={[
              {
                accessor: "product_name",
                title: "Product",
                sortable: true,
                render: (row) => (
                  <>
                    <span className="font-medium">{row.product_name}</span>
                    {/* On a phone the Variant column is hidden, so it rides here. */}
                    <span className="block text-xs text-ink-faint sm:hidden">{row.variant_label}</span>
                  </>
                ),
              },
              {
                accessor: "variant_label",
                title: "Variant",
                sortable: true,
                cellsClassName: "text-ink-soft",
                visibleMediaQuery: FROM_SM,
              },
              {
                accessor: "reorder_point",
                title: "Reorder at",
                sortable: true,
                textAlign: "right",
                cellsClassName: "tabular text-ink-soft",
                visibleMediaQuery: FROM_SM,
              },
              {
                accessor: "stock_qty",
                title: "Stock",
                sortable: true,
                textAlign: "right",
                render: (row) => (
                  <Badge tone={row.stock_qty <= 0 ? "bad" : "warn"}>
                    {row.stock_qty <= 0 ? "Out of stock" : `${row.stock_qty} left`}
                  </Badge>
                ),
              },
              {
                accessor: "actions",
                title: "Action",
                textAlign: "right",
                render: (row) => (
                  <Button size="sm" variant="secondary" onClick={() => openRestock(row)}>
                    Restock
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>

      <Dialog
        opened={!!restocking}
        onClose={() => setRestocking(null)}
        title="Restock"
        description={
          restocking &&
          `${restocking.product_name} · ${restocking.variant_label}. ${restocking.stock_qty} in stock, reorder at ${restocking.reorder_point}.`
        }
      >
        <form onSubmit={restock} className="space-y-3">
          <Field label="Quantity received" hint="Added on top of what is in stock now.">
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              autoFocus
            />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <Button onClick={() => setRestocking(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Adding…" : "Add to stock"}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
