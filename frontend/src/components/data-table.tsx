"use client";

import { useMemo, useState } from "react";
import {
  DataTable as MantineDataTable,
  type DataTableColumn,
  type DataTableSortStatus,
} from "mantine-datatable";

export type Column<T> = DataTableColumn<T>;

const PAGE_SIZE = 10;

/** For a column's `visibleMediaQuery`: show it from the `sm` breakpoint up,
 * i.e. hide it on a phone. */
export const FROM_SM = "(min-width: 48em)";

function compare(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/**
 * The app's one data table: hand it every row and it pages them ten at a
 * time and sorts by any column marked `sortable` (on that column's
 * `accessor` field). Filtering stays with the page, which passes in the
 * already-filtered rows; give the table a `key` tied to the filter to send
 * it back to page one when the filter changes.
 */
export function DataTable<T extends Record<string, unknown> | object>({
  records,
  columns,
  idAccessor = "id",
  onRowClick,
  pageSize = PAGE_SIZE,
}: {
  records: T[];
  columns: Column<T>[];
  idAccessor?: string;
  onRowClick?: (record: T) => void;
  pageSize?: number;
}) {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<DataTableSortStatus<T> | null>(null);

  const sorted = useMemo(() => {
    if (!sort) return records;
    const key = sort.columnAccessor as keyof T;
    const dir = sort.direction === "asc" ? 1 : -1;
    return [...records].sort((a, b) => dir * compare(a[key], b[key]));
  }, [records, sort]);

  // Clamp rather than trust `page`: the rows can shrink underneath it.
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pageCount);
  const paged = sorted.slice((current - 1) * pageSize, current * pageSize);

  return (
    <MantineDataTable<T>
      records={paged}
      columns={columns.map((c) => ({
        titleClassName: "text-xs font-medium tracking-wide whitespace-nowrap text-ink-faint uppercase",
        ...c,
      }))}
      idAccessor={idAccessor}
      totalRecords={sorted.length}
      recordsPerPage={pageSize}
      page={current}
      onPageChange={setPage}
      sortStatus={sort ?? ({ columnAccessor: "", direction: "asc" } as DataTableSortStatus<T>)}
      onSortStatusChange={setSort}
      onRowClick={onRowClick ? ({ record }) => onRowClick(record) : undefined}
      highlightOnHover
      withTableBorder={false}
      borderColor="var(--color-line)"
      rowBorderColor="var(--color-line)"
      backgroundColor="var(--color-surface)"
      highlightOnHoverColor="color-mix(in oklab, var(--color-canvas) 60%, var(--color-surface))"
      horizontalSpacing={16}
      verticalSpacing={8}
      paginationSize="sm"
      paginationText={({ from, to, totalRecords }) => `${from}–${to} of ${totalRecords}`}
      className="text-sm"
    />
  );
}
