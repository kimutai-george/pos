export type UserRole = "owner" | "manager" | "cashier";
export type PaymentMethod = "cash" | "card" | "mobile" | "other";
export type SaleStatus = "completed" | "refunded" | "voided";
export type DiscountType = "percentage" | "fixed";

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  shop_id: number | null;
}

/** The business account. Can own multiple shops (branches). */
export interface Tenant {
  id: number;
  name: string;
  slug: string;
  is_active: boolean;
}

/** A branch, including every money/formatting parameter the UI needs. */
export interface Shop {
  id: number;
  name: string;
  slug: string;
  is_active: boolean;
  currency_code: string;
  currency_symbol: string;
  currency_decimals: number;
  tax_rate_bp: number;
  tax_inclusive: boolean;
  receipt_prefix: string;
  receipt_footer: string | null;
  timezone: string;
  variance_approval_minor: number;
  logo_url: string | null;
  brand_color: string | null;
}

export interface Session {
  user: User;
  tenant: Tenant;
  shops: Shop[];
  permissions: string[];
}

/** The fixed, tenant-wide permission catalog. */
export interface Permission {
  code: string;
  name: string;
  module: string;
  description: string | null;
}

export interface UserPermissions {
  role_permissions: string[];
  granted_permissions: string[];
  all_permissions: string[];
}

export interface CatalogItem {
  variant_id: number;
  product_id: number;
  product_name: string;
  variant_label: string;
  sku: string | null;
  unit_price_minor: number;
  stock_qty: number;
  category_id: number | null;
  image_url: string | null;
}

export interface Category {
  id: number;
  name: string;
  sort_order: number;
}

/** A variant's stock at one specific shop. `null` on `Variant.shop_stock`
 * means that shop doesn't carry the variant at all — only present when the
 * catalog was fetched with a shop in view. */
export interface ShopStock {
  stock_qty: number;
  reorder_point: number;
}

export interface Variant {
  id: number;
  label: string;
  sku: string | null;
  price_minor: number | null;
  is_active: boolean;
  shop_stock: ShopStock | null;
}

export interface Product {
  id: number;
  name: string;
  description: string | null;
  price_minor: number;
  is_active: boolean;
  category_id: number | null;
  image_url: string | null;
  variants: Variant[];
}

export interface Customer {
  id: number;
  name: string;
  email: string | null;
  phone: string | null;
  total_spent_minor: number;
  visit_count: number;
  last_visit_at: string | null;
}

export interface RegisterOccupant {
  staff_name: string;
  opened_at: string;
}

export interface Register {
  id: number;
  shop_id: number;
  name: string;
  is_active: boolean;
  open_shift: RegisterOccupant | null;
}

export interface Shift {
  id: number;
  shop_id: number;
  register_id: number | null;
  user_id: number | null;
  opened_at: string;
  closed_at: string | null;
  opening_float_minor: number;
  expected_cash_minor: number | null;
  counted_cash_minor: number | null;
  variance_minor: number | null;
  status: "open" | "closed";
}

export interface SaleItem {
  id: number;
  variant_id: number | null;
  product_name: string;
  variant_label: string | null;
  sku: string | null;
  unit_price_minor: number;
  quantity: number;
  discount_minor: number;
  line_total_minor: number;
}

export interface Sale {
  id: number;
  receipt_number: string;
  subtotal_minor: number;
  line_discount_minor: number;
  sale_discount_minor: number;
  tax_rate_bp: number;
  tax_minor: number;
  total_minor: number;
  payment_method: PaymentMethod;
  amount_tendered_minor: number | null;
  change_minor: number;
  status: SaleStatus;
  created_at: string;
  items: SaleItem[];
}

export interface SaleSummary {
  id: number;
  receipt_number: string;
  total_minor: number;
  payment_method: PaymentMethod;
  status: SaleStatus;
  created_at: string;
}

export interface Quote {
  subtotal_minor: number;
  line_discount_minor: number;
  sale_discount_minor: number;
  tax_minor: number;
  total_minor: number;
  change_minor: number;
}

export interface NamedTotal {
  name: string;
  quantity: number;
  revenue_minor: number;
}

export interface LowStockRow {
  variant_id: number;
  product_name: string;
  variant_label: string;
  stock_qty: number;
  reorder_point: number;
}

export interface Report {
  days: number;
  summary: {
    revenue_minor: number;
    sales_count: number;
    items_sold: number;
    average_sale_minor: number;
    refunded_minor: number;
  };
  revenue_by_day: { date: string; revenue_minor: number; sales_count: number }[];
  top_products: NamedTotal[];
  sales_by_staff: NamedTotal[];
  sales_by_register: NamedTotal[];
  payment_mix: NamedTotal[];
  low_stock: LowStockRow[];
}

/** A line in the cart, before the sale is submitted. */
export interface CartLine {
  variant_id: number;
  product_name: string;
  variant_label: string;
  unit_price_minor: number;
  quantity: number;
  stock_qty: number;
}
