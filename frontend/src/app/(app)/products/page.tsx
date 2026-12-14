"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, MoreVertical, Package, Pencil, Plus, Store } from "lucide-react";
import { toast } from "@/lib/toast";
import { ApiError, del, get, imageSrc, patch, post, uploadImage } from "@/lib/api";
import { toMinor } from "@/lib/money";
import { useSession } from "@/lib/session";
import type { Category, Product, Variant } from "@/lib/types";
import {
  Badge,
  Banner,
  Button,
  Card,
  CategoryChip,
  Dialog,
  Empty,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  Spinner,
} from "@/components/ui";
import { ImageUploadField } from "@/components/image-upload-field";
import { Menu, Switch } from "@mantine/core";

export default function ProductsPage() {
  const { money, activeShop } = useSession();
  const decimals = activeShop!.currency_decimals;

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [busy, setBusy] = useState(false);
  // An id, not the object itself, so the dialog always renders whatever
  // `products` currently holds — otherwise saving a variant inside it would
  // patch the server but leave the dialog showing its original snapshot.
  const [editingId, setEditingId] = useState<number | null>(null);
  const editingProduct = products.find((p) => p.id === editingId) ?? null;

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<number | "all">("all");

  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [variantLabels, setVariantLabels] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeShop) return;
    try {
      const [p, c] = await Promise.all([
        get<Product[]>(`/products?include_inactive=false&shop_id=${activeShop.id}`),
        get<Category[]>("/categories"),
      ]);
      setProducts(p);
      setCategories(c);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load products.");
    } finally {
      setLoading(false);
    }
  }, [activeShop]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && p.category_id !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.variants.some((v) => (v.sku ?? "").toLowerCase().includes(q))
      );
    });
  }, [products, search, categoryFilter]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      // "S, M, L" becomes three variants; blank means one default variant.
      const labels = variantLabels
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      await post<Product>("/products", {
        name: name.trim(),
        price_minor: toMinor(price, decimals) ?? 0,
        category_id: categoryId ? Number(categoryId) : null,
        image_url: imageUrl,
        variants: (labels.length ? labels : ["Default"]).map((label) => ({ label })),
      });

      toast.success(`${name.trim()} created — add it to a shop's catalog to start selling it.`);
      setName("");
      setPrice("");
      setCategoryId("");
      setVariantLabels("");
      setImageUrl(null);
      setShowNew(false);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not create the product.");
    } finally {
      setBusy(false);
    }
  }

  async function archive(product: Product) {
    try {
      await del(`/products/${product.id}`);
      toast.success(`${product.name} archived.`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not archive that product.");
    }
  }

  async function addToShop(product: Product) {
    if (!activeShop) return;
    try {
      await post(`/shops/${activeShop.id}/catalog`, {
        variant_ids: product.variants.map((v) => v.id),
        stock_qty: 0,
        reorder_point: 5,
      });
      toast.success(`${product.name} added to ${activeShop.name}.`);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add that product to this shop.");
    }
  }

  if (loading) return <Spinner />;

  return (
    <>
      <PageHeader
        action={
          <Button variant="primary" onClick={() => setShowNew(true)}>
            <Plus className="size-4" />
            New product
          </Button>
        }
      />

      {error && (
        <div className="mb-3">
          <Banner tone="bad">{error}</Banner>
        </div>
      )}

      <Dialog
        opened={showNew}
        onClose={() => setShowNew(false)}
        title="New product"
        description="Each sellable option is a variant. This adds it to the shared catalog — add it to a shop's own catalog afterward to start selling it there."
        size="lg"
      >
          <form onSubmit={create} className="space-y-3">
            <ImageUploadField value={imageUrl} onChange={setImageUrl} upload={uploadImage} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  placeholder="Linen Midi Dress"
                />
              </Field>
              <Field label={`Price (${activeShop!.currency_code})`}>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                  placeholder="68.00"
                />
              </Field>
              <Field label="Category">
                <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">Uncategorized</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Variants" hint="Comma separated, e.g. S, M, L. Leave blank for one.">
                <Input
                  value={variantLabels}
                  onChange={(e) => setVariantLabels(e.target.value)}
                  placeholder="S, M, L"
                />
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setShowNew(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Creating…" : "Create product"}
              </Button>
            </div>
          </form>
      </Dialog>

      {editingProduct && (
        <EditProductDialog
          key={editingProduct.id}
          product={editingProduct}
          categories={categories}
          onOpenChange={(open) => !open && setEditingId(null)}
          onSaved={load}
        />
      )}

      <Card>
        <div className="space-y-3 border-b border-line p-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products or SKU…"
          />
          {categories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              <CategoryChip active={categoryFilter === "all"} onClick={() => setCategoryFilter("all")}>
                All
              </CategoryChip>
              {categories.map((c) => (
                <CategoryChip
                  key={c.id}
                  active={categoryFilter === c.id}
                  onClick={() => setCategoryFilter(c.id)}
                >
                  {c.name}
                </CategoryChip>
              ))}
            </div>
          )}
        </div>
        <div className="p-3">
          {filtered.length === 0 ? (
            <Empty
              title="No products match."
              hint={products.length === 0 ? "Create one to start selling." : "Try a different search or category."}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  category={categories.find((c) => c.id === product.category_id) ?? null}
                  money={money}
                  shopName={activeShop!.name}
                  onEdit={() => setEditingId(product.id)}
                  onArchive={() => archive(product)}
                  onAddToShop={() => addToShop(product)}
                />
              ))}
            </div>
          )}
        </div>
      </Card>
    </>
  );
}

// --- Product card ------------------------------------------------------------
//
// Read-only for stock — carrying/restocking/reorder-point live in the Edit
// dialog's variant rows, the one place that already does per-variant editing.

function ProductCard({
  product,
  category,
  money,
  shopName,
  onEdit,
  onArchive,
  onAddToShop,
}: {
  product: Product;
  category: Category | null;
  money: (minor: number) => string;
  shopName: string;
  onEdit: () => void;
  onArchive: () => void;
  onAddToShop: () => void;
}) {
  const carried = product.variants.filter((v) => v.shop_stock !== null);

  return (
    <Card className="overflow-hidden">
      <div className="relative aspect-4/3 w-full bg-canvas">
        {product.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageSrc(product.image_url)} alt="" className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center">
            <Package className="size-8 text-ink-faint" />
          </div>
        )}
        <Menu position="bottom-end" shadow="md" width={200}>
          <Menu.Target>
            <IconButton
              className="absolute top-2 right-2 border border-line bg-surface/90 text-ink shadow-sm backdrop-blur-sm hover:bg-surface"
              aria-label="Product actions"
            >
              <MoreVertical className="size-4" />
            </IconButton>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<Pencil className="size-4" />} onClick={onEdit}>
              Edit
            </Menu.Item>
            <Menu.Item leftSection={<Store className="size-4" />} onClick={onAddToShop}>
              Add to {shopName}
            </Menu.Item>
            <Menu.Item color="bad" leftSection={<Archive className="size-4" />} onClick={onArchive}>
              Archive
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>

      <div className="p-3">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{product.name}</span>
          <span className="tabular shrink-0 text-sm text-ink-soft">{money(product.price_minor)}</span>
        </div>
        <div className="mb-3 flex items-center gap-2">
          {category && <Badge tone="neutral">{category.name}</Badge>}
          <span className="text-xs text-ink-faint">
            {product.variants.length} variant{product.variants.length === 1 ? "" : "s"}
          </span>
        </div>

        {carried.length === 0 ? (
          <Badge tone="neutral">Not carried at {shopName}</Badge>
        ) : (
          <div className="flex flex-wrap gap-2">
            {product.variants.map((v) => (
              <div key={v.id} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5">
                <span className="text-sm">{v.label}</span>
                {v.shop_stock ? (
                  <Badge tone={v.shop_stock.stock_qty <= v.shop_stock.reorder_point ? "warn" : "neutral"}>
                    {v.shop_stock.stock_qty}
                  </Badge>
                ) : (
                  <Badge tone="neutral">Not carried</Badge>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

// --- Edit product dialog -----------------------------------------------------

function EditProductDialog({
  product,
  categories,
  onOpenChange,
  onSaved,
}: {
  product: Product;
  categories: Category[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const { activeShop } = useSession();
  const decimals = activeShop!.currency_decimals;

  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState((product.price_minor / 10 ** decimals).toString());
  const [categoryId, setCategoryId] = useState(product.category_id ? String(product.category_id) : "");
  const [imageUrl, setImageUrl] = useState<string | null>(product.image_url);
  const carriedHere = product.variants.filter((v) => v.shop_stock !== null);
  const [reorderPoint, setReorderPoint] = useState(
    (carriedHere[0]?.shop_stock?.reorder_point ?? 5).toString(),
  );
  const [busy, setBusy] = useState(false);

  const [newLabel, setNewLabel] = useState("");
  const [newSku, setNewSku] = useState("");
  const [addingVariant, setAddingVariant] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await patch<Product>(`/products/${product.id}`, {
        name: name.trim(),
        price_minor: toMinor(price, decimals) ?? 0,
        category_id: categoryId ? Number(categoryId) : null,
        image_url: imageUrl,
      });
      // A quick way to set the same threshold across every variant this shop
      // carries at once; the rows below still let you fine-tune one at a time.
      const reorder = Number(reorderPoint) || 0;
      await Promise.all(
        carriedHere
          .filter((v) => v.shop_stock!.reorder_point !== reorder)
          .map((v) => patch(`/shops/${activeShop!.id}/catalog/${v.id}`, { reorder_point: reorder })),
      );
      toast.success("Product saved.");
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save the product.");
    } finally {
      setBusy(false);
    }
  }

  async function addVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setAddingVariant(true);
    try {
      await post(`/products/${product.id}/variants`, {
        label: newLabel.trim(),
        sku: newSku.trim() || null,
      });
      toast.success(`${newLabel.trim()} added.`);
      setNewLabel("");
      setNewSku("");
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add that variant.");
    } finally {
      setAddingVariant(false);
    }
  }

  return (
    <Dialog
      opened
      onClose={() => onOpenChange(false)}
      title={<>Edit {product.name}</>}
      size="xl"
    >

        <form onSubmit={save} className="space-y-3">
          <ImageUploadField value={imageUrl} onChange={setImageUrl} upload={uploadImage} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label={`Price (${activeShop!.currency_code})`}>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
            </Field>
            <Field label="Category">
              <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={`Reorder threshold at ${activeShop!.name}`}
              hint={
                carriedHere.length === 0
                  ? "Not carried here yet — add a variant below first."
                  : "Applies to every variant this shop carries, unless you override one below."
              }
            >
              <Input
                type="number"
                min="0"
                value={reorderPoint}
                onChange={(e) => setReorderPoint(e.target.value)}
                disabled={carriedHere.length === 0}
              />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Saving…" : "Save product"}
            </Button>
          </div>
        </form>

        <div className="border-t border-line pt-3">
          <p className="mb-3 text-sm font-medium text-ink">
            Variants <span className="font-normal text-ink-faint">— carry/stock at {activeShop!.name}</span>
          </p>
          <div className="space-y-2">
            {product.variants.map((v) => (
              <VariantRow key={v.id} variant={v} shopId={activeShop!.id} decimals={decimals} onSaved={onSaved} />
            ))}
          </div>

          <form onSubmit={addVariant} className="mt-3 flex flex-wrap items-end gap-2 border-t border-line pt-3">
            <Field label="New variant">
              <Input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Label, e.g. XL"
                className="w-36"
              />
            </Field>
            <Field label="SKU (optional)">
              <Input
                value={newSku}
                onChange={(e) => setNewSku(e.target.value)}
                placeholder="SKU"
                className="w-32"
              />
            </Field>
            <Button type="submit" variant="secondary" disabled={addingVariant || !newLabel.trim()}>
              <Plus className="size-4" />
              Add variant
            </Button>
          </form>
        </div>
    </Dialog>
  );
}

function VariantRow({
  variant,
  shopId,
  decimals,
  onSaved,
}: {
  variant: Variant;
  shopId: number;
  decimals: number;
  onSaved: () => Promise<void>;
}) {
  const [label, setLabel] = useState(variant.label);
  const [sku, setSku] = useState(variant.sku ?? "");
  const [priceOverride, setPriceOverride] = useState(
    variant.price_minor !== null ? (variant.price_minor / 10 ** decimals).toString() : "",
  );
  const [active, setActive] = useState(variant.is_active);
  const [busy, setBusy] = useState(false);

  const [restocking, setRestocking] = useState(false);
  const [restockQty, setRestockQty] = useState("");

  async function save() {
    setBusy(true);
    try {
      await patch(`/variants/${variant.id}`, {
        label: label.trim(),
        sku: sku.trim() || null,
        price_minor: priceOverride.trim() ? toMinor(priceOverride, decimals) : null,
        is_active: active,
      });
      toast.success("Variant saved.");
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save that variant.");
    } finally {
      setBusy(false);
    }
  }

  async function addToShop() {
    setBusy(true);
    try {
      await post(`/shops/${shopId}/catalog`, { variant_ids: [variant.id], stock_qty: 0, reorder_point: 5 });
      toast.success(`${variant.label} added to this shop.`);
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not add that variant here.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFromShop() {
    setBusy(true);
    try {
      await del(`/shops/${shopId}/catalog/${variant.id}`);
      toast.success(`${variant.label} removed from this shop.`);
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not remove that variant here.");
    } finally {
      setBusy(false);
    }
  }

  async function restock() {
    const qty = Number(restockQty);
    if (!Number.isFinite(qty) || qty === 0) return;
    setBusy(true);
    try {
      await post(`/shops/${shopId}/catalog/${variant.id}/stock`, {
        type: "restock",
        qty_delta: Math.abs(qty),
        note: "Manual restock",
      });
      toast.success(`Added ${Math.abs(qty)} to stock.`);
      setRestocking(false);
      setRestockQty("");
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not adjust stock.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-line p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label" className="h-8 text-sm" />
        <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU" className="h-8 text-sm" />
        <Input
          value={priceOverride}
          onChange={(e) => setPriceOverride(e.target.value)}
          placeholder="Price override"
          type="number"
          step="0.01"
          min="0"
          className="h-8 text-sm"
        />
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <label className="flex items-center gap-1.5 text-xs text-ink-soft">
            <Switch checked={active} onChange={(e) => setActive(e.currentTarget.checked)} size="xs" />
            Active
          </label>
          <Button size="sm" variant="secondary" onClick={save} disabled={busy}>
            Save
          </Button>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        {variant.shop_stock ? (
          <>
            <Badge tone={variant.shop_stock.stock_qty <= variant.shop_stock.reorder_point ? "warn" : "neutral"}>
              {variant.shop_stock.stock_qty} in stock
            </Badge>
            {restocking ? (
              <span className="flex items-center gap-1">
                <Input
                  type="number"
                  min="1"
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="h-7 w-20 px-2 py-0 text-xs"
                  placeholder="Qty"
                  autoFocus
                />
                <Button size="sm" variant="primary" onClick={restock} disabled={busy}>
                  Add
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setRestocking(false)}>
                  ✕
                </Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setRestocking(true)}>
                Restock
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={removeFromShop} disabled={busy}>
              Remove from shop
            </Button>
          </>
        ) : (
          <>
            <Badge tone="neutral">Not carried here</Badge>
            <Button size="sm" variant="secondary" onClick={addToShop} disabled={busy}>
              <Store className="size-4" />
              Add to shop
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
