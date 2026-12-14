from sqlalchemy import Boolean, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, IntPK, TimestampMixin


class Shop(Base, IntPK, TimestampMixin):
    """A branch. A Tenant (the business account) can own several; every
    register belongs to exactly one. Money/receipt parameters live here, not
    on Tenant, since two branches of the same business can run different
    currencies, tax rates, and receipt footers."""

    __tablename__ = "shops"
    __table_args__ = (UniqueConstraint("tenant_id", "slug", name="uq_shops_tenant_slug"),)

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    currency_code: Mapped[str] = mapped_column(String(3), default="USD", nullable=False)
    currency_symbol: Mapped[str] = mapped_column(String(8), default="$", nullable=False)
    currency_decimals: Mapped[int] = mapped_column(Integer, default=2, nullable=False)

    tax_rate_bp: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tax_inclusive: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    receipt_prefix: Mapped[str] = mapped_column(String(16), default="INV", nullable=False)
    receipt_footer: Mapped[str | None] = mapped_column(String(500), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)

    # Cash drawer variance above this needs a manager to approve the close.
    variance_approval_minor: Mapped[int] = mapped_column(Integer, default=2000, nullable=False)

    # Branding — applied at runtime as a CSS variable, so every button and
    # chart on screen picks it up without a rebuild. Per-shop rather than
    # per-tenant: different branches can look different.
    logo_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    brand_color: Mapped[str | None] = mapped_column(String(7), nullable=True)  # "#1f6feb"

    tenant: Mapped["Tenant"] = relationship(back_populates="shops")  # noqa: F821
