from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.deps import CurrentShop, CurrentTenant, CurrentUser, DbSession, OptionalShop, require_permission
from app.models import Category, InventoryMovement, Product, ProductVariant, ShopVariantStock
from app.schemas import (
    AddToShopCatalogIn,
    CatalogItem,
    CategoryIn,
    CategoryOut,
    ImageUploadOut,
    LowStockRow,
    MovementOut,
    ProductIn,
    ProductOut,
    ShopCatalogReorderIn,
    ShopStockOut,
    StockAdjustIn,
    VariantIn,
    VariantOut,
)
from app.services.inventory import low_stock_rows
from app.services.sales import record_movement
from app.services.uploads import save_uploaded_image

router = APIRouter(tags=["catalog"])


# --- Product images ----------------------------------------------------------


@router.post(
    "/products/image",
    response_model=ImageUploadOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def upload_product_image(file: UploadFile = File(...)):
    """Upload a product photo, independent of any specific product.

    Uploaded first, then its URL is attached when the product is created or
    updated — the same two-step flow as picking a file in any modern form.
    """
    return ImageUploadOut(url=await save_uploaded_image(file))


# --- Categories ------------------------------------------------------------


@router.get("/categories", response_model=list[CategoryOut])
async def list_categories(tenant: CurrentTenant, db: DbSession, _: CurrentUser):
    result = await db.execute(
        select(Category)
        .where(Category.tenant_id == tenant.id)
        .order_by(Category.sort_order, Category.name)
    )
    return list(result.scalars().all())


@router.post(
    "/categories",
    response_model=CategoryOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def create_category(payload: CategoryIn, tenant: CurrentTenant, db: DbSession):
    category = Category(tenant_id=tenant.id, **payload.model_dump())
    db.add(category)
    await db.commit()
    await db.refresh(category)
    return category


@router.delete(
    "/categories/{category_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def delete_category(category_id: int, tenant: CurrentTenant, db: DbSession):
    category = await db.scalar(
        select(Category).where(Category.id == category_id, Category.tenant_id == tenant.id)
    )
    if category is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    await db.delete(category)
    await db.commit()


# --- Products ----------------------------------------------------------------
#
# The catalog (Product/ProductVariant) is shared across every shop in a
# tenant. What varies per shop is which variants it actually carries and how
# much of each it has — that lives on ShopVariantStock, joined in below only
# when a shop is given.


async def _shop_stock_map(
    db: DbSession, shop_id: int, variant_ids: list[int]
) -> dict[int, ShopVariantStock]:
    if not variant_ids:
        return {}
    rows = await db.execute(
        select(ShopVariantStock).where(
            ShopVariantStock.shop_id == shop_id, ShopVariantStock.variant_id.in_(variant_ids)
        )
    )
    return {s.variant_id: s for s in rows.scalars().all()}


def _variant_out(variant: ProductVariant, stock: ShopVariantStock | None) -> VariantOut:
    return VariantOut(
        id=variant.id,
        label=variant.label,
        sku=variant.sku,
        price_minor=variant.price_minor,
        is_active=variant.is_active,
        shop_stock=ShopStockOut(stock_qty=stock.stock_qty, reorder_point=stock.reorder_point)
        if stock is not None
        else None,
    )


@router.get("/products", response_model=list[ProductOut])
async def list_products(
    tenant: CurrentTenant,
    db: DbSession,
    _: CurrentUser,
    shop: OptionalShop,
    include_inactive: bool = Query(default=False),
):
    """The tenant's full shared catalog. Pass `shop_id` to also see, per
    variant, whether that shop carries it and its stock there — used by the
    Products management page; omit it for a plain tenant-wide listing."""
    stmt = (
        select(Product)
        .where(Product.tenant_id == tenant.id)
        .options(selectinload(Product.variants))
        .order_by(Product.name)
    )
    if not include_inactive:
        stmt = stmt.where(Product.is_active.is_(True))

    products = (await db.execute(stmt)).scalars().unique().all()

    stock_map: dict[int, ShopVariantStock] = {}
    if shop is not None:
        variant_ids = [v.id for p in products for v in p.variants]
        stock_map = await _shop_stock_map(db, shop.id, variant_ids)

    return [
        ProductOut(
            id=p.id,
            name=p.name,
            description=p.description,
            price_minor=p.price_minor,
            is_active=p.is_active,
            category_id=p.category_id,
            image_url=p.image_url,
            variants=[_variant_out(v, stock_map.get(v.id)) for v in p.variants],
        )
        for p in products
    ]


@router.post(
    "/products",
    response_model=ProductOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def create_product(payload: ProductIn, tenant: CurrentTenant, db: DbSession):
    data = payload.model_dump(exclude={"variants"})
    product = Product(tenant_id=tenant.id, **data)
    db.add(product)
    await db.flush()

    # A product is only sellable through a variant, so guarantee at least one.
    variants = payload.variants or [VariantIn(label="Default")]
    for v in variants:
        db.add(ProductVariant(tenant_id=tenant.id, product_id=product.id, **v.model_dump()))

    await db.commit()
    await db.refresh(product, ["variants"])
    return product


@router.patch(
    "/products/{product_id}", response_model=ProductOut, dependencies=[Depends(require_permission("catalog.manage"))]
)
async def update_product(
    product_id: int, payload: ProductIn, tenant: CurrentTenant, db: DbSession
):
    product = await db.scalar(
        select(Product)
        .where(Product.id == product_id, Product.tenant_id == tenant.id)
        .options(selectinload(Product.variants))
    )
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    for field, value in payload.model_dump(exclude={"variants"}, exclude_unset=True).items():
        setattr(product, field, value)

    await db.commit()
    await db.refresh(product, ["variants"])
    return product


@router.delete(
    "/products/{product_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def archive_product(product_id: int, tenant: CurrentTenant, db: DbSession):
    """Archive rather than delete — historical sales must keep resolving."""
    product = await db.scalar(
        select(Product).where(Product.id == product_id, Product.tenant_id == tenant.id)
    )
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    product.is_active = False
    await db.commit()


# --- Variants --------------------------------------------------------------


@router.post(
    "/products/{product_id}/variants",
    response_model=VariantOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def add_variant(
    product_id: int, payload: VariantIn, tenant: CurrentTenant, db: DbSession
):
    product = await db.scalar(
        select(Product).where(Product.id == product_id, Product.tenant_id == tenant.id)
    )
    if product is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    variant = ProductVariant(tenant_id=tenant.id, product_id=product.id, **payload.model_dump())
    db.add(variant)
    await db.commit()
    await db.refresh(variant)
    return _variant_out(variant, None)


@router.patch(
    "/variants/{variant_id}", response_model=VariantOut, dependencies=[Depends(require_permission("catalog.manage"))]
)
async def update_variant(
    variant_id: int, payload: VariantIn, tenant: CurrentTenant, db: DbSession
):
    variant = await db.scalar(
        select(ProductVariant).where(
            ProductVariant.id == variant_id, ProductVariant.tenant_id == tenant.id
        )
    )
    if variant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(variant, field, value)

    await db.commit()
    await db.refresh(variant)
    return _variant_out(variant, None)


# --- Shop catalog (per-shop carry + stock) ----------------------------------


@router.post(
    "/shops/{shop_id}/catalog",
    response_model=list[VariantOut],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def add_to_shop_catalog(
    payload: AddToShopCatalogIn, shop: CurrentShop, tenant: CurrentTenant, db: DbSession
):
    """Start carrying one or more variants at this shop — pass every variant
    id of a product to add the whole thing, or just one to add a single
    variant. Already-carried variants are left untouched, so it's safe to
    call again with an overlapping set."""
    variants = (
        await db.execute(
            select(ProductVariant).where(
                ProductVariant.id.in_(payload.variant_ids),
                ProductVariant.tenant_id == tenant.id,
            )
        )
    ).scalars().all()
    found_ids = {v.id for v in variants}
    missing = set(payload.variant_ids) - found_ids
    if missing:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Unknown product variant(s): {sorted(missing)}",
        )

    stock_map = await _shop_stock_map(db, shop.id, list(found_ids))
    for variant_id in found_ids - stock_map.keys():
        db.add(
            ShopVariantStock(
                shop_id=shop.id,
                variant_id=variant_id,
                stock_qty=payload.stock_qty,
                reorder_point=payload.reorder_point,
            )
        )
    await db.commit()

    stock_map = await _shop_stock_map(db, shop.id, list(found_ids))
    return [_variant_out(v, stock_map.get(v.id)) for v in variants]


@router.delete(
    "/shops/{shop_id}/catalog/{variant_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def remove_from_shop_catalog(variant_id: int, shop: CurrentShop, db: DbSession):
    """Stop carrying a variant at this shop. Past sales already snapshot
    their own product/variant details, so nothing historical is affected."""
    stock = await db.scalar(
        select(ShopVariantStock).where(
            ShopVariantStock.shop_id == shop.id, ShopVariantStock.variant_id == variant_id
        )
    )
    if stock is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    await db.delete(stock)
    await db.commit()


@router.patch(
    "/shops/{shop_id}/catalog/{variant_id}",
    response_model=VariantOut,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def update_shop_catalog_entry(
    variant_id: int, payload: ShopCatalogReorderIn, shop: CurrentShop, db: DbSession
):
    stock = await db.scalar(
        select(ShopVariantStock).where(
            ShopVariantStock.shop_id == shop.id, ShopVariantStock.variant_id == variant_id
        )
    )
    if stock is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    stock.reorder_point = payload.reorder_point
    await db.commit()

    variant = await db.get(ProductVariant, variant_id)
    return _variant_out(variant, stock)


@router.post(
    "/shops/{shop_id}/catalog/{variant_id}/stock",
    response_model=VariantOut,
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def adjust_shop_stock(
    variant_id: int,
    payload: StockAdjustIn,
    shop: CurrentShop,
    tenant: CurrentTenant,
    user: CurrentUser,
    db: DbSession,
):
    if payload.qty_delta == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Quantity change cannot be zero.",
        )

    stock = await db.scalar(
        select(ShopVariantStock).where(
            ShopVariantStock.shop_id == shop.id, ShopVariantStock.variant_id == variant_id
        )
    )
    if stock is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="This shop doesn't carry that item yet — add it to the shop's catalog first.",
        )

    await record_movement(
        db,
        stock=stock,
        tenant_id=tenant.id,
        mtype=payload.type,
        qty_delta=payload.qty_delta,
        user_id=user.id,
        note=payload.note,
    )
    await db.commit()

    variant = await db.get(ProductVariant, variant_id)
    return _variant_out(variant, stock)


@router.get(
    "/inventory/low-stock",
    response_model=list[LowStockRow],
    dependencies=[Depends(require_permission("catalog.manage"))],
)
async def low_stock(
    shop: CurrentShop,
    db: DbSession,
    limit: int = Query(default=100, le=500),
) -> list[LowStockRow]:
    """This shop's variants at or below their reorder point — the full list,
    for the dedicated "Reorder" page. Gated on catalog.manage rather than
    reports.view, since restocking is a stock concern, not a financial one."""
    return await low_stock_rows(db, shop.id, limit=limit)


@router.get("/inventory/movements", response_model=list[MovementOut])
async def list_movements(
    tenant: CurrentTenant,
    db: DbSession,
    _: CurrentUser,
    limit: int = Query(default=100, le=500),
):
    result = await db.execute(
        select(InventoryMovement)
        .where(InventoryMovement.tenant_id == tenant.id)
        .order_by(InventoryMovement.created_at.desc())
        .limit(limit)
    )
    return list(result.scalars().all())


# --- The register's flat catalog -------------------------------------------


@router.get("/catalog", response_model=list[CatalogItem])
async def sellable_catalog(shop: CurrentShop, db: DbSession, _: CurrentUser):
    """Flat list of sellable variants for this shop — what the register
    screen renders. Only variants this shop actually carries appear."""
    result = await db.execute(
        select(ShopVariantStock, ProductVariant, Product)
        .join(ProductVariant, ProductVariant.id == ShopVariantStock.variant_id)
        .join(Product, Product.id == ProductVariant.product_id)
        .where(
            ShopVariantStock.shop_id == shop.id,
            ProductVariant.is_active.is_(True),
            Product.is_active.is_(True),
        )
        .order_by(Product.name, ProductVariant.label)
    )

    return [
        CatalogItem(
            variant_id=variant.id,
            product_id=product.id,
            product_name=product.name,
            variant_label=variant.label,
            sku=variant.sku,
            unit_price_minor=variant.price_minor
            if variant.price_minor is not None
            else product.price_minor,
            stock_qty=stock.stock_qty,
            category_id=product.category_id,
            image_url=product.image_url,
        )
        for stock, variant, product in result.all()
    ]
