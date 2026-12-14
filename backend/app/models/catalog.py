from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, IntPK, TimestampMixin


class Category(Base, IntPK, TimestampMixin):
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("tenant_id", "name", name="uq_categories_tenant_name"),)

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    products: Mapped[list["Product"]] = relationship(back_populates="category")


class Product(Base, IntPK, TimestampMixin):
    __tablename__ = "products"

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    category_id: Mapped[int | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    price_minor: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Path under /uploads, e.g. "/uploads/3f2a....jpg". Optional — a product
    # with no photo just falls back to a placeholder in the UI.
    image_url: Mapped[str | None] = mapped_column(String(500), nullable=True)

    category: Mapped[Category | None] = relationship(back_populates="products")
    variants: Mapped[list["ProductVariant"]] = relationship(
        back_populates="product", cascade="all, delete-orphan", lazy="selectin"
    )


class ProductVariant(Base, IntPK, TimestampMixin):
    """The actual sellable, stockable unit.

    Every product has at least one variant — a product with no real options gets
    a single default one — so sales and stock movements always point at one
    consistent kind of thing. Stock itself is tracked per shop, not here — see
    `ShopVariantStock`.
    """

    __tablename__ = "product_variants"
    __table_args__ = (UniqueConstraint("tenant_id", "sku", name="uq_variants_tenant_sku"),)

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    label: Mapped[str] = mapped_column(String(120), default="Default", nullable=False)
    sku: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Null means "inherit the product price".
    price_minor: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cost_minor: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    product: Mapped[Product] = relationship(back_populates="variants")

    @property
    def effective_price_minor(self) -> int:
        return self.price_minor if self.price_minor is not None else self.product.price_minor


class ShopVariantStock(Base, IntPK, TimestampMixin):
    """A shop's stock of one variant. The row's existence *is* "this shop
    carries this variant" — the tenant's product catalog is shared, but a
    shop only sells what's been explicitly added to it here."""

    __tablename__ = "shop_variant_stock"
    __table_args__ = (
        UniqueConstraint("shop_id", "variant_id", name="uq_shop_variant"),
        # A race-safe backstop behind the app-level stock check in
        # complete_sale() — two concurrent checkouts can't both push this
        # negative even if both pass the pre-check.
        CheckConstraint("stock_qty >= 0", name="ck_shop_variant_stock_nonneg"),
    )

    shop_id: Mapped[int] = mapped_column(
        ForeignKey("shops.id", ondelete="CASCADE"), nullable=False, index=True
    )
    variant_id: Mapped[int] = mapped_column(
        ForeignKey("product_variants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    stock_qty: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    reorder_point: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
