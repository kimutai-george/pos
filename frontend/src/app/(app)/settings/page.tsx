"use client";

import { useCallback, useEffect, useState } from "react";
import { Monitor, Plus, Settings2, Store, Users, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { ApiError, del, get, patch, post, uploadShopLogo } from "@/lib/api";
import { formatMoney } from "@/lib/money";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ImageUploadField } from "@/components/image-upload-field";
import type { Permission, Register, Shop, User, UserPermissions, UserRole } from "@/lib/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CardHeader,
  Empty,
  Field,
  Dialog,
  Input,
  Select,
  Spinner,
} from "@/components/ui";
import { Tabs } from "@mantine/core";
import { DataTable } from "@/components/data-table";

// A starting point; the code, symbol and decimals are all free-form so any
// currency works, including ones not listed here.
const PRESETS = [
  { code: "USD", symbol: "$", decimals: 2 },
  { code: "EUR", symbol: "€", decimals: 2 },
  { code: "GBP", symbol: "£", decimals: 2 },
  { code: "KES", symbol: "KSh", decimals: 2 },
  { code: "NGN", symbol: "₦", decimals: 2 },
  { code: "ZAR", symbol: "R", decimals: 2 },
  { code: "INR", symbol: "₹", decimals: 2 },
  { code: "JPY", symbol: "¥", decimals: 0 },
];

const EMPTY_STAFF = { full_name: "", email: "", password: "", role: "cashier" as UserRole };
const EMPTY_SHOP = { name: "", currency_code: "USD", currency_symbol: "$", currency_decimals: 2, tax_rate_bp: 0 };

const ROLE_TONE = { owner: "brand", manager: "good", cashier: "neutral" } as const;

function initials(name: string): string {
  return (
    name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((n) => n[0]!.toUpperCase())
      .join("") || "?"
  );
}

function StaffAvatar({ name, role }: { name: string; role: UserRole }) {
  const bg = role === "owner" ? "bg-brand" : role === "manager" ? "bg-good" : "bg-ink-faint";
  return (
    <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white", bg)}>
      {initials(name)}
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <p className="text-xs font-medium tracking-wide text-ink-faint uppercase">{label}</p>
      {children}
    </div>
  );
}

export default function SettingsPage() {
  const { session, reload, can, activeShop, setActiveShopId } = useSession();
  const canSettings = can("settings.manage");
  const canStaff = can("staff.manage");
  const canRegisters = can("registers.manage");
  const canShops = can("shops.manage");
  const [form, setForm] = useState<Shop | null>(activeShop);
  const [staff, setStaff] = useState<User[]>([]);
  const [registers, setRegisters] = useState<Register[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newStaff, setNewStaff] = useState(EMPTY_STAFF);
  const [showAddRegister, setShowAddRegister] = useState(false);
  const [newRegister, setNewRegister] = useState("");
  const [showAddShop, setShowAddShop] = useState(false);
  const [newShop, setNewShop] = useState(EMPTY_SHOP);

  const [permCatalog, setPermCatalog] = useState<Permission[]>([]);
  const [permTarget, setPermTarget] = useState<User | null>(null);
  const [permData, setPermData] = useState<UserPermissions | null>(null);
  const [permBusy, setPermBusy] = useState(false);
  const [grantCode, setGrantCode] = useState("");

  // The active shop can change from the sidebar switcher while this page is
  // open — keep the General tab's form in sync with whichever shop that is.
  useEffect(() => {
    setForm(activeShop);
  }, [activeShop]);

  const load = useCallback(async () => {
    if (!activeShop) return;
    try {
      const [s, r] = await Promise.all([
        get<User[]>("/staff"),
        get<Register[]>(`/registers?shop_id=${activeShop.id}`),
      ]);
      setStaff(s);
      setRegisters(r);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load settings.");
    } finally {
      setLoading(false);
    }
  }, [activeShop]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    try {
      await patch<Shop>(`/shops/${form.id}`, {
        name: form.name,
        currency_code: form.currency_code,
        currency_symbol: form.currency_symbol,
        currency_decimals: form.currency_decimals,
        tax_rate_bp: form.tax_rate_bp,
        tax_inclusive: form.tax_inclusive,
        receipt_prefix: form.receipt_prefix,
        receipt_footer: form.receipt_footer,
        variance_approval_minor: form.variance_approval_minor,
        logo_url: form.logo_url,
        brand_color: form.brand_color,
      });
      await reload();
      toast.success("Settings saved.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function addShop(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const shop = await post<Shop>("/shops", newShop);
      toast.success(`${shop.name} added.`);
      setNewShop(EMPTY_SHOP);
      setShowAddShop(false);
      await reload(shop.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add that shop.");
    } finally {
      setBusy(false);
    }
  }

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await post<User>("/staff", newStaff);
      toast.success(`${newStaff.full_name} added.`);
      setNewStaff(EMPTY_STAFF);
      setShowAddStaff(false);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add that person.");
    } finally {
      setBusy(false);
    }
  }

  async function reassignShop(user: User, shopId: number) {
    try {
      const updated = await patch<User>(`/staff/${user.id}`, { shop_id: shopId });
      setStaff((prev) => prev.map((u) => (u.id === user.id ? updated : u)));
      toast.success(`${user.full_name} moved to ${session?.shops.find((s) => s.id === shopId)?.name ?? "the new shop"}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not reassign that shop.");
    }
  }

  async function openPermissions(user: User) {
    setPermTarget(user);
    setPermBusy(true);
    try {
      const [catalog, data] = await Promise.all([
        permCatalog.length ? Promise.resolve(permCatalog) : get<Permission[]>("/permissions"),
        get<UserPermissions>(`/staff/${user.id}/permissions`),
      ]);
      setPermCatalog(catalog);
      setPermData(data);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not load their permissions.");
      setPermTarget(null);
    } finally {
      setPermBusy(false);
    }
  }

  function closePermissions() {
    setPermTarget(null);
    setPermData(null);
    setGrantCode("");
  }

  async function grantPermission(code: string) {
    if (!permTarget || !code) return;
    setPermBusy(true);
    try {
      setPermData(await post<UserPermissions>(`/staff/${permTarget.id}/permissions`, { permission_code: code }));
      setGrantCode("");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not grant that permission.");
    } finally {
      setPermBusy(false);
    }
  }

  async function revokePermission(code: string) {
    if (!permTarget) return;
    setPermBusy(true);
    try {
      setPermData(await del<UserPermissions>(`/staff/${permTarget.id}/permissions/${code}`));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not revoke that permission.");
    } finally {
      setPermBusy(false);
    }
  }

  async function addRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!activeShop) return;
    setBusy(true);
    try {
      await post<Register>("/registers", {
        shop_id: activeShop.id,
        name: newRegister.trim(),
        is_active: true,
      });
      toast.success(`${newRegister.trim()} added.`);
      setNewRegister("");
      setShowAddRegister(false);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add that register.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !form || !session) return <Spinner />;

  const preview = formatMoney(123456, form);

  return (
    <>
      {error && (
        <div className="mb-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      )}

      {!canSettings && (
        <div className="mb-3">
          <Banner tone="warn">You don&apos;t have permission to change shop settings. You can view them here.</Banner>
        </div>
      )}

      <Tabs
        defaultValue="general"
        unstyled
        classNames={{
          list: "inline-flex w-fit items-center rounded-lg bg-canvas p-[3px]",
          tab: "inline-flex h-[26px] cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-sm font-medium whitespace-nowrap text-ink/60 transition hover:text-ink data-[active]:bg-surface data-[active]:text-ink data-[active]:shadow-sm",
          tabSection: "flex items-center",
          tabLabel: "",
        }}
      >
        <Tabs.List>
          <Tabs.Tab value="general" leftSection={<Settings2 className="size-4" />}>
            General
          </Tabs.Tab>
          <Tabs.Tab value="shops" leftSection={<Store className="size-4" />}>
            Shops
          </Tabs.Tab>
          <Tabs.Tab value="staff" leftSection={<Users className="size-4" />}>
            Staff
          </Tabs.Tab>
          <Tabs.Tab value="registers" leftSection={<Monitor className="size-4" />}>
            Registers
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="general" className="mt-3">
          <Card>
            <CardHeader title="General" description={`Editing ${form.name}.`} />
            <form onSubmit={save} className="space-y-4 p-4">
              <Section label="Identity">
                <Field label="Shop name">
                  <Input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    disabled={!canSettings}
                  />
                </Field>
              </Section>

              <Section label="Branding">
                <Field label="Logo">
                  <ImageUploadField
                    value={form.logo_url}
                    onChange={(url) => setForm({ ...form, logo_url: url })}
                    upload={(file) => uploadShopLogo(form.id, file)}
                    hint="Shown in the sidebar and on printed receipts."
                  />
                </Field>
                <Field label="Accent color" hint="Used for buttons, charts and highlights across the app.">
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={form.brand_color ?? "#2563eb"}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, brand_color: e.target.value })}
                      className="size-9 shrink-0 cursor-pointer rounded-md border border-line bg-transparent p-1 disabled:cursor-not-allowed"
                    />
                    <Input
                      value={form.brand_color ?? ""}
                      placeholder="#2563eb"
                      maxLength={7}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, brand_color: e.target.value || null })}
                      className="w-32 font-mono"
                    />
                    {form.brand_color && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={!canSettings}
                        onClick={() => setForm({ ...form, brand_color: null })}
                      >
                        Reset
                      </Button>
                    )}
                  </div>
                </Field>
              </Section>

              <Section label="Currency">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Preset" hint="Or set the fields below by hand.">
                    <Select
                      value={form.currency_code}
                      disabled={!canSettings}
                      onChange={(e) => {
                        const p = PRESETS.find((x) => x.code === e.target.value);
                        if (p) {
                          setForm({
                            ...form,
                            currency_code: p.code,
                            currency_symbol: p.symbol,
                            currency_decimals: p.decimals,
                          });
                        }
                      }}
                    >
                      {!PRESETS.some((p) => p.code === form.currency_code) && (
                        <option value={form.currency_code}>{form.currency_code} (custom)</option>
                      )}
                      {PRESETS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.code} — {p.symbol}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <Field label="Decimal places" hint={`Preview: ${preview}`}>
                    <Input
                      type="number"
                      min={0}
                      max={4}
                      value={form.currency_decimals}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, currency_decimals: Number(e.target.value) })}
                    />
                  </Field>

                  <Field label="Currency code">
                    <Input
                      value={form.currency_code}
                      maxLength={3}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, currency_code: e.target.value.toUpperCase() })}
                    />
                  </Field>

                  <Field label="Symbol">
                    <Input
                      value={form.currency_symbol}
                      maxLength={8}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, currency_symbol: e.target.value })}
                    />
                  </Field>
                </div>
              </Section>

              <Section label="Tax">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Tax rate (%)" hint="Stored as basis points, so no rounding drift.">
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      max={100}
                      value={(form.tax_rate_bp / 100).toString()}
                      disabled={!canSettings}
                      onChange={(e) =>
                        setForm({ ...form, tax_rate_bp: Math.round(Number(e.target.value) * 100) })
                      }
                    />
                  </Field>

                  <Field label="Tax mode">
                    <Select
                      value={form.tax_inclusive ? "inclusive" : "exclusive"}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, tax_inclusive: e.target.value === "inclusive" })}
                    >
                      <option value="exclusive">Added at checkout</option>
                      <option value="inclusive">Already in the shelf price</option>
                    </Select>
                  </Field>
                </div>
              </Section>

              <Section label="Receipt">
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Prefix">
                    <Input
                      value={form.receipt_prefix}
                      maxLength={16}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, receipt_prefix: e.target.value.toUpperCase() })}
                    />
                  </Field>

                  <Field label="Footer" hint="Printed at the bottom of every receipt.">
                    <Input
                      value={form.receipt_footer ?? ""}
                      disabled={!canSettings}
                      onChange={(e) => setForm({ ...form, receipt_footer: e.target.value })}
                    />
                  </Field>
                </div>
              </Section>

              {canSettings && (
                <div className="border-t border-line pt-4">
                  <Button type="submit" variant="primary" disabled={busy}>
                    {busy ? "Saving…" : "Save settings"}
                  </Button>
                </div>
              )}
            </form>
          </Card>
        </Tabs.Panel>

        <Tabs.Panel value="shops" className="mt-3">
          <Card>
            <CardHeader
              title="Shops"
              description="The branches this business runs. Switch between them from the sidebar."
              action={
                canShops && (
                  <Button size="sm" variant="primary" onClick={() => setShowAddShop(true)}>
                    <Plus className="size-4" />
                    Add shop
                  </Button>
                )
              }
            />
            <DataTable
              records={session?.shops ?? []}
              columns={[
                {
                  accessor: "name",
                  title: "Shop",
                  sortable: true,
                  render: (s) => (
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                        <Store className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{s.name}</p>
                        <p className="truncate text-xs text-ink-faint">
                          {s.currency_code} · tax {(s.tax_rate_bp / 100).toFixed(2)}%
                        </p>
                      </div>
                    </div>
                  ),
                },
                {
                  accessor: "is_active",
                  title: "Status",
                  sortable: true,
                  render: (s) => (
                    <div className="flex items-center gap-2">
                      <Badge tone={s.is_active ? "good" : "neutral"} dot>
                        {s.is_active ? "Active" : "Inactive"}
                      </Badge>
                      {s.id === activeShop?.id && <Badge tone="brand">Viewing</Badge>}
                    </div>
                  ),
                },
                {
                  accessor: "actions",
                  title: "",
                  textAlign: "right",
                  render: (s) =>
                    s.id !== activeShop?.id && (
                      <Button size="sm" variant="ghost" onClick={() => setActiveShopId(s.id)}>
                        Switch to this shop
                      </Button>
                    ),
                },
              ]}
            />
          </Card>
        </Tabs.Panel>

        <Tabs.Panel value="staff" className="mt-3">
          <Card>
            <CardHeader
              title="Staff"
              description="Cashiers sell; managers also refund and see reports."
              action={
                canStaff && (
                  <Button size="sm" variant="primary" onClick={() => setShowAddStaff(true)}>
                    <Plus className="size-4" />
                    Add someone
                  </Button>
                )
              }
            />
            {staff.length === 0 ? (
              <Empty title="No staff yet." />
            ) : (
              <DataTable
                records={staff}
                columns={[
                  {
                    accessor: "full_name",
                    title: "Name",
                    sortable: true,
                    render: (u) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <StaffAvatar name={u.full_name} role={u.role} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{u.full_name}</p>
                          <p className="truncate text-xs text-ink-faint">{u.email}</p>
                        </div>
                      </div>
                    ),
                  },
                  {
                    accessor: "role",
                    title: "Role",
                    sortable: true,
                    render: (u) => <Badge tone={ROLE_TONE[u.role]}>{u.role}</Badge>,
                  },
                  {
                    accessor: "shop_id",
                    title: "Shop",
                    render: (u) =>
                      canStaff && u.role === "cashier" ? (
                        <Select
                          value={u.shop_id ?? ""}
                          onChange={(e) => reassignShop(u, Number(e.target.value))}
                          className="h-8 w-36 text-xs"
                        >
                          {session.shops.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </Select>
                      ) : null,
                  },
                  {
                    accessor: "actions",
                    title: "",
                    textAlign: "right",
                    hidden: !canStaff,
                    render: (u) => (
                      <Button size="sm" variant="ghost" onClick={() => openPermissions(u)}>
                        Permissions
                      </Button>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </Tabs.Panel>

        <Tabs.Panel value="registers" className="mt-3">
          <Card>
            <CardHeader
              title="Registers"
              description="The tills people sell from."
              action={
                canRegisters && (
                  <Button size="sm" variant="primary" onClick={() => setShowAddRegister(true)}>
                    <Plus className="size-4" />
                    Add register
                  </Button>
                )
              }
            />
            {registers.length === 0 ? (
              <Empty title="No registers yet." />
            ) : (
              <DataTable
                records={registers}
                columns={[
                  {
                    accessor: "name",
                    title: "Register",
                    sortable: true,
                    render: (r) => (
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-canvas text-ink-soft">
                          <Monitor className="size-4" />
                        </div>
                        <span className="text-sm">{r.name}</span>
                      </div>
                    ),
                  },
                  {
                    accessor: "is_active",
                    title: "Status",
                    sortable: true,
                    textAlign: "right",
                    render: (r) => (
                      <Badge tone={r.is_active ? "good" : "neutral"} dot>
                        {r.is_active ? "Active" : "Inactive"}
                      </Badge>
                    ),
                  },
                ]}
              />
            )}
          </Card>
        </Tabs.Panel>
      </Tabs>

      <Dialog
        opened={showAddStaff}
        onClose={() => setShowAddStaff(false)}
        title="Add someone"
        description={<>They&apos;ll be able to sign in with this email and password.</>}
      >
          <form onSubmit={addStaff} className="space-y-3">
            <Field label="Full name">
              <Input
                value={newStaff.full_name}
                onChange={(e) => setNewStaff({ ...newStaff, full_name: e.target.value })}
                required
              />
            </Field>
            <Field label="Email">
              <Input
                type="email"
                value={newStaff.email}
                onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                required
              />
            </Field>
            <Field label="Password" hint="Minimum 8 characters.">
              <Input
                type="password"
                value={newStaff.password}
                onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                minLength={8}
                required
              />
            </Field>
            <Field label="Role">
              <Select
                value={newStaff.role}
                onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value as UserRole })}
              >
                <option value="cashier">Cashier</option>
                <option value="manager">Manager</option>
                <option value="owner">Owner</option>
              </Select>
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setShowAddStaff(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Adding…" : "Add staff member"}
              </Button>
            </div>
          </form>
      </Dialog>

      <Dialog
        opened={showAddRegister}
        onClose={() => setShowAddRegister(false)}
        title="Add register"
      >
          <form onSubmit={addRegister} className="space-y-3">
            <Field label="Register name">
              <Input
                value={newRegister}
                onChange={(e) => setNewRegister(e.target.value)}
                placeholder="Back Counter"
                required
                autoFocus
              />
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setShowAddRegister(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Adding…" : "Add register"}
              </Button>
            </div>
          </form>
      </Dialog>

      <Dialog
        opened={showAddShop}
        onClose={() => setShowAddShop(false)}
        title="Add shop"
        description="A new branch. Its currency and tax rate can be changed later from its own General tab."
      >
          <form onSubmit={addShop} className="space-y-3">
            <Field label="Shop name">
              <Input
                value={newShop.name}
                onChange={(e) => setNewShop({ ...newShop, name: e.target.value })}
                placeholder="Downtown Branch"
                required
                autoFocus
              />
            </Field>
            <Field label="Currency preset">
              <Select
                value={newShop.currency_code}
                onChange={(e) => {
                  const p = PRESETS.find((x) => x.code === e.target.value);
                  if (p) {
                    setNewShop({
                      ...newShop,
                      currency_code: p.code,
                      currency_symbol: p.symbol,
                      currency_decimals: p.decimals,
                    });
                  }
                }}
              >
                {PRESETS.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.code} — {p.symbol}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Tax rate (%)">
              <Input
                type="number"
                step="0.01"
                min={0}
                max={100}
                value={(newShop.tax_rate_bp / 100).toString()}
                onChange={(e) =>
                  setNewShop({ ...newShop, tax_rate_bp: Math.round(Number(e.target.value) * 100) })
                }
              />
            </Field>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setShowAddShop(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Adding…" : "Add shop"}
              </Button>
            </div>
          </form>
      </Dialog>

      <Dialog
        opened={!!permTarget}
        onClose={closePermissions}
        title={<>{permTarget?.full_name}&apos;s permissions</>}
        description={<>Their {permTarget?.role} role grants the defaults below. Add extras on top, or take one back.</>}
        size="md"
      >

          {permBusy && !permData ? (
            <Spinner />
          ) : permData && permTarget ? (
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-xs font-medium tracking-wide text-ink-faint uppercase">
                  From the {permTarget.role} role
                </p>
                {permData.role_permissions.length === 0 ? (
                  <p className="text-sm text-ink-faint">No default permissions.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {permData.role_permissions.map((code) => (
                      <Badge key={code}>
                        {permCatalog.find((p) => p.code === code)?.name ?? code}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium tracking-wide text-ink-faint uppercase">
                  Granted individually
                </p>
                {permData.granted_permissions.length === 0 ? (
                  <p className="text-sm text-ink-faint">None yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {permData.granted_permissions.map((code) => (
                      <span
                        key={code}
                        className="inline-flex items-center gap-1 rounded-full border border-brand/20 bg-brand-soft py-0.5 pr-1 pl-2.5 text-xs font-medium text-brand"
                      >
                        {permCatalog.find((p) => p.code === code)?.name ?? code}
                        <button
                          type="button"
                          onClick={() => revokePermission(code)}
                          disabled={permBusy}
                          className="rounded-full p-0.5 hover:bg-brand/10 disabled:opacity-50"
                          aria-label={`Revoke ${code}`}
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {(() => {
                const grantable = permCatalog.filter((p) => !permData.all_permissions.includes(p.code));
                if (grantable.length === 0) return null;
                return (
                  <div className="flex items-end gap-2 border-t border-line pt-3">
                    <div className="flex-1">
                      <Field label="Grant a permission">
                        <Select value={grantCode} onChange={(e) => setGrantCode(e.target.value)}>
                          <option value="">Choose one…</option>
                          {grantable.map((p) => (
                            <option key={p.code} value={p.code}>
                              {p.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                    <Button
                      variant="primary"
                      disabled={!grantCode || permBusy}
                      onClick={() => grantPermission(grantCode)}
                    >
                      Grant
                    </Button>
                  </div>
                );
              })()}
            </div>
          ) : null}
      </Dialog>
    </>
  );
}
