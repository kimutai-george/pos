from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.models.enums import (
    DiscountType,
    MovementType,
    PaymentMethod,
    SaleStatus,
    ShiftStatus,
    UserRole,
)


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth ------------------------------------------------------------------


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class StatusOut(BaseModel):
    status: str = "ok"


class UserOut(ORMModel):
    id: int
    email: EmailStr
    full_name: str
    role: UserRole
    is_active: bool
    shop_id: int | None


class UserCreate(BaseModel):
    email: EmailStr
    full_name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: UserRole = UserRole.CASHIER
    shop_id: int | None = None


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    password: str | None = Field(default=None, min_length=8, max_length=128)
    role: UserRole | None = None
    is_active: bool | None = None
    shop_id: int | None = None


# --- Tenant / shops ---------------------------------------------------------


class TenantOut(ORMModel):
    id: int
    name: str
    slug: str
    is_active: bool


HEX_COLOR = r"^#[0-9a-fA-F]{6}$"


class ShopOut(ORMModel):
    id: int
    name: str
    slug: str
    is_active: bool
    currency_code: str
    currency_symbol: str
    currency_decimals: int
    tax_rate_bp: int
    tax_inclusive: bool
    receipt_prefix: str
    receipt_footer: str | None
    timezone: str
    variance_approval_minor: int
    logo_url: str | None
    brand_color: str | None


class ShopIn(BaseModel):
    """Only the name is required up front; everything else defaults sensibly
    and can be adjusted afterward from the shop's own settings."""

    name: str = Field(min_length=1, max_length=120)
    currency_code: str = Field(default="USD", min_length=3, max_length=3)
    currency_symbol: str = Field(default="$", min_length=1, max_length=8)
    currency_decimals: int = Field(default=2, ge=0, le=4)
    tax_rate_bp: int = Field(default=0, ge=0, le=10000)
    tax_inclusive: bool = False
    receipt_prefix: str = Field(default="INV", min_length=1, max_length=16)
    receipt_footer: str | None = Field(default=None, max_length=500)
    timezone: str = Field(default="UTC", max_length=64)
    variance_approval_minor: int = Field(default=2000, ge=0)


class ShopUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    is_active: bool | None = None
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    currency_symbol: str | None = Field(default=None, min_length=1, max_length=8)
    currency_decimals: int | None = Field(default=None, ge=0, le=4)
    tax_rate_bp: int | None = Field(default=None, ge=0, le=10000)
    tax_inclusive: bool | None = None
    receipt_prefix: str | None = Field(default=None, min_length=1, max_length=16)
    receipt_footer: str | None = Field(default=None, max_length=500)
    timezone: str | None = Field(default=None, max_length=64)
    variance_approval_minor: int | None = Field(default=None, ge=0)
    logo_url: str | None = Field(default=None, max_length=500)
    brand_color: str | None = Field(default=None, pattern=HEX_COLOR)


class SessionOut(BaseModel):
    """Everything a client needs on boot: who am I, how do I render money, and
    what am I allowed to do."""

    user: UserOut
    tenant: TenantOut
    shops: list[ShopOut]
    permissions: list[str]


# --- Permissions -------------------------------------------------------------


class PermissionOut(ORMModel):
    code: str
    name: str
    module: str
    description: str | None


class UserPermissionsOut(BaseModel):
    """A staff member's permissions, split by where they came from — the
    settings UI needs this to show role defaults as locked-in and only let
    the extras be revoked."""

    role_permissions: list[str]
    granted_permissions: list[str]
    all_permissions: list[str]


class GrantPermissionIn(BaseModel):
    permission_code: str
    reason: str | None = Field(default=None, max_length=255)


# --- Catalog ---------------------------------------------------------------


class CategoryOut(ORMModel):
    id: int
    name: str
    sort_order: int


class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    sort_order: int = 0


class ShopStockOut(BaseModel):
    """A variant's stock at one specific shop. Only present when the caller
    asked for a shop's-eye view (`GET /products?shop_id=`); `None` means that
    shop doesn't carry this variant at all."""

    stock_qty: int
    reorder_point: int


class VariantOut(ORMModel):
    id: int
    label: str
    sku: str | None
    price_minor: int | None
    is_active: bool
    shop_stock: ShopStockOut | None = None


class VariantIn(BaseModel):
    label: str = Field(default="Default", min_length=1, max_length=120)
    sku: str | None = Field(default=None, max_length=64)
    price_minor: int | None = Field(default=None, ge=0)
    cost_minor: int | None = Field(default=None, ge=0)
    is_active: bool = True


class ProductOut(ORMModel):
    id: int
    name: str
    description: str | None
    price_minor: int
    is_active: bool
    category_id: int | None
    image_url: str | None
    variants: list[VariantOut] = []


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    price_minor: int = Field(ge=0)
    category_id: int | None = None
    is_active: bool = True
    image_url: str | None = Field(default=None, max_length=500)
    # Optional inline variants; when omitted a single "Default" variant is created.
    variants: list[VariantIn] | None = None


class ImageUploadOut(BaseModel):
    url: str


class CatalogItem(BaseModel):
    """A flat, sellable row for the register screen."""

    variant_id: int
    product_id: int
    product_name: str
    variant_label: str
    sku: str | None
    unit_price_minor: int
    stock_qty: int
    category_id: int | None
    image_url: str | None


# --- Inventory -------------------------------------------------------------


class StockAdjustIn(BaseModel):
    type: MovementType = MovementType.ADJUSTMENT
    qty_delta: int = Field(description="Signed; negative removes stock.")
    note: str | None = Field(default=None, max_length=255)


class MovementOut(ORMModel):
    id: int
    variant_id: int | None
    type: MovementType
    qty_delta: int
    note: str | None
    created_at: datetime


# --- Shop catalog (per-shop stock) ------------------------------------------


class AddToShopCatalogIn(BaseModel):
    """Start carrying one or more variants at a shop. Covers both "add this
    whole product" (pass every one of its variant ids) and "add just this
    one variant" — variants already carried are silently skipped."""

    variant_ids: list[int] = Field(min_length=1)
    stock_qty: int = Field(default=0, ge=0)
    reorder_point: int = Field(default=0, ge=0)


class ShopCatalogReorderIn(BaseModel):
    reorder_point: int = Field(ge=0)


# --- Customers -------------------------------------------------------------


class CustomerOut(ORMModel):
    id: int
    name: str
    email: str | None
    phone: str | None
    total_spent_minor: int
    visit_count: int
    last_visit_at: datetime | None


class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    notes: str | None = Field(default=None, max_length=1000)


# --- Registers & shifts ----------------------------------------------------


class RegisterOccupant(BaseModel):
    staff_name: str
    opened_at: datetime


class RegisterOut(ORMModel):
    id: int
    shop_id: int
    name: str
    is_active: bool
    open_shift: RegisterOccupant | None = None


class RegisterIn(BaseModel):
    shop_id: int
    name: str = Field(min_length=1, max_length=120)
    is_active: bool = True


class ShiftOut(ORMModel):
    id: int
    shop_id: int
    register_id: int | None
    user_id: int | None
    opened_at: datetime
    closed_at: datetime | None
    opening_float_minor: int
    expected_cash_minor: int | None
    counted_cash_minor: int | None
    variance_minor: int | None
    status: ShiftStatus
    notes: str | None


class OpenShiftIn(BaseModel):
    register_id: int
    opening_float_minor: int = Field(default=0, ge=0)


class CloseShiftIn(BaseModel):
    counted_cash_minor: int = Field(ge=0)
    notes: str | None = Field(default=None, max_length=1000)


# --- Sales -----------------------------------------------------------------


class SaleLineIn(BaseModel):
    variant_id: int
    quantity: int = Field(gt=0)
    discount_type: DiscountType | None = None
    discount_value: int | None = Field(default=None, ge=0)


class SaleIn(BaseModel):
    items: list[SaleLineIn] = Field(min_length=1)
    payment_method: PaymentMethod = PaymentMethod.CASH
    amount_tendered_minor: int | None = Field(default=None, ge=0)
    customer_id: int | None = None
    sale_discount_type: DiscountType | None = None
    sale_discount_value: int | None = Field(default=None, ge=0)
    notes: str | None = Field(default=None, max_length=1000)


class SaleItemOut(ORMModel):
    id: int
    variant_id: int | None
    product_name: str
    variant_label: str | None
    sku: str | None
    unit_price_minor: int
    quantity: int
    discount_minor: int
    line_total_minor: int


class SaleOut(ORMModel):
    id: int
    receipt_number: str
    subtotal_minor: int
    line_discount_minor: int
    sale_discount_minor: int
    tax_rate_bp: int
    tax_minor: int
    total_minor: int
    payment_method: PaymentMethod
    amount_tendered_minor: int | None
    change_minor: int
    status: SaleStatus
    created_at: datetime
    items: list[SaleItemOut] = []


class SaleSummaryOut(ORMModel):
    """List view — no line items, so history pages stay light."""

    id: int
    receipt_number: str
    total_minor: int
    payment_method: PaymentMethod
    status: SaleStatus
    created_at: datetime


class ReverseSaleIn(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class QuoteOut(BaseModel):
    """Server-computed totals for a prospective cart, so the client never has to
    reimplement the money rules to show a preview."""

    subtotal_minor: int
    line_discount_minor: int
    sale_discount_minor: int
    tax_minor: int
    total_minor: int
    change_minor: int


# --- Reports ---------------------------------------------------------------


class ReportSummary(BaseModel):
    revenue_minor: int
    sales_count: int
    items_sold: int
    average_sale_minor: int
    refunded_minor: int


class DayPoint(BaseModel):
    date: str
    revenue_minor: int
    sales_count: int


class NamedTotal(BaseModel):
    name: str
    quantity: int
    revenue_minor: int


class LowStockRow(BaseModel):
    variant_id: int
    product_name: str
    variant_label: str
    stock_qty: int
    reorder_point: int


class ReportOut(BaseModel):
    days: int
    summary: ReportSummary
    revenue_by_day: list[DayPoint]
    top_products: list[NamedTotal]
    sales_by_staff: list[NamedTotal]
    sales_by_register: list[NamedTotal]
    payment_mix: list[NamedTotal]
    low_stock: list[LowStockRow]
