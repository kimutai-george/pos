from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Product, ProductVariant, ShopVariantStock
from app.schemas import LowStockRow


async def low_stock_rows(db: AsyncSession, shop_id: int, *, limit: int = 15) -> list[LowStockRow]:
    """Variants this shop carries that are active and at or below their
    reorder point, lowest stock first."""
    rows = await db.execute(
        select(ShopVariantStock, ProductVariant, Product)
        .join(ProductVariant, ProductVariant.id == ShopVariantStock.variant_id)
        .join(Product, Product.id == ProductVariant.product_id)
        .where(
            ShopVariantStock.shop_id == shop_id,
            ProductVariant.is_active.is_(True),
            Product.is_active.is_(True),
            ShopVariantStock.stock_qty <= ShopVariantStock.reorder_point,
        )
        .order_by(ShopVariantStock.stock_qty)
        .limit(limit)
    )
    return [
        LowStockRow(
            variant_id=v.id,
            product_name=p.name,
            variant_label=v.label,
            stock_qty=s.stock_qty,
            reorder_point=s.reorder_point,
        )
        for s, v, p in rows.all()
    ]
