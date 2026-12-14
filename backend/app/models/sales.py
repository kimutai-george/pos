from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, IntPK, TimestampMixin
from app.models.enums import DiscountType, MovementType, PaymentMethod, SaleStatus, ShiftStatus


class Customer(Base, IntPK, TimestampMixin):
    __tablename__ = "customers"

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    total_spent_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    visit_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_visit_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Register(Base, IntPK, TimestampMixin):
    __tablename__ = "registers"
    __table_args__ = (UniqueConstraint("shop_id", "name", name="uq_registers_shop_name"),)

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    shop_id: Mapped[int] = mapped_column(
        ForeignKey("shops.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Shift(Base, IntPK, TimestampMixin):
    """One till session: who opened it, the float, and the cash count at close."""

    __tablename__ = "shifts"

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Snapshotted once from register.shop_id when the shift is opened, so it
    # survives even if the register is later deleted (register_id -> NULL).
    shop_id: Mapped[int] = mapped_column(
        ForeignKey("shops.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    register_id: Mapped[int | None] = mapped_column(
        ForeignKey("registers.id", ondelete="SET NULL"), nullable=True
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    opening_float_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    expected_cash_minor: Mapped[int | None] = mapped_column(Integer, nullable=True)
    counted_cash_minor: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Signed: negative means the drawer is short.
    variance_minor: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[ShiftStatus] = mapped_column(String(20), default=ShiftStatus.OPEN, nullable=False)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)

    register: Mapped[Register | None] = relationship(lazy="joined")
    sales: Mapped[list["Sale"]] = relationship(back_populates="shift")


class Sale(Base, IntPK, TimestampMixin):
    __tablename__ = "sales"
    __table_args__ = (
        UniqueConstraint("tenant_id", "receipt_number", name="uq_sales_tenant_receipt"),
        # Every hot query (sales list, reports, receipt numbering) filters by
        # tenant and a created_at range/order, so index the pair together.
        Index("ix_sales_tenant_created", "tenant_id", "created_at"),
        Index("ix_sales_shop_created", "shop_id", "created_at"),
    )

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Snapshotted from shift.shop_id at checkout — sales history must never
    # move or vanish just because a shop record changes, hence RESTRICT.
    shop_id: Mapped[int] = mapped_column(
        ForeignKey("shops.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    shift_id: Mapped[int | None] = mapped_column(
        ForeignKey("shifts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    customer_id: Mapped[int | None] = mapped_column(
        ForeignKey("customers.id", ondelete="SET NULL"), nullable=True
    )

    receipt_number: Mapped[str] = mapped_column(String(40), nullable=False)

    subtotal_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    line_discount_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sale_discount_type: Mapped[DiscountType | None] = mapped_column(String(20), nullable=True)
    sale_discount_value: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sale_discount_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    # Snapshot, so changing the shop's rate never rewrites old receipts.
    tax_rate_bp: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tax_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    payment_method: Mapped[PaymentMethod] = mapped_column(String(20), nullable=False)
    amount_tendered_minor: Mapped[int | None] = mapped_column(Integer, nullable=True)
    change_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    status: Mapped[SaleStatus] = mapped_column(
        String(20), default=SaleStatus.COMPLETED, nullable=False, index=True
    )
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    notes: Mapped[str | None] = mapped_column(String(1000), nullable=True)

    shift: Mapped[Shift | None] = relationship(back_populates="sales")
    items: Mapped[list["SaleItem"]] = relationship(
        back_populates="sale", cascade="all, delete-orphan", lazy="selectin"
    )
    customer: Mapped[Customer | None] = relationship(lazy="joined")


class SaleItem(Base, IntPK, TimestampMixin):
    """A line on a sale.

    Product name / variant label / SKU are snapshotted so an old receipt stays
    accurate even if the product is later renamed or archived.
    """

    __tablename__ = "sale_items"

    sale_id: Mapped[int] = mapped_column(
        ForeignKey("sales.id", ondelete="CASCADE"), nullable=False, index=True
    )
    variant_id: Mapped[int | None] = mapped_column(
        ForeignKey("product_variants.id", ondelete="SET NULL"), nullable=True
    )
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    variant_label: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sku: Mapped[str | None] = mapped_column(String(64), nullable=True)

    unit_price_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    discount_type: Mapped[DiscountType | None] = mapped_column(String(20), nullable=True)
    discount_value: Mapped[int | None] = mapped_column(Integer, nullable=True)
    discount_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    line_total_minor: Mapped[int] = mapped_column(Integer, nullable=False)

    sale: Mapped[Sale] = relationship(back_populates="items")


class InventoryMovement(Base, IntPK, TimestampMixin):
    """Append-only stock ledger. `variants.stock_qty` is a cache of this."""

    __tablename__ = "inventory_movements"

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    shop_id: Mapped[int] = mapped_column(
        ForeignKey("shops.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    variant_id: Mapped[int | None] = mapped_column(
        ForeignKey("product_variants.id", ondelete="SET NULL"), nullable=True, index=True
    )
    type: Mapped[MovementType] = mapped_column(String(20), nullable=False)
    qty_delta: Mapped[int] = mapped_column(Integer, nullable=False)
    sale_id: Mapped[int | None] = mapped_column(
        ForeignKey("sales.id", ondelete="SET NULL"), nullable=True
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    note: Mapped[str | None] = mapped_column(String(255), nullable=True)
