from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    Customer,
    InventoryMovement,
    MovementType,
    PaymentMethod,
    ProductVariant,
    Sale,
    SaleItem,
    SaleStatus,
    Shift,
    Shop,
    ShopVariantStock,
    Tenant,
    User,
)
from app.models.enums import DiscountType
from app.schemas import SaleIn, SaleLineIn


def apply_discount(base_minor: int, dtype: DiscountType | None, value: int | None) -> int:
    """Discount amount for a base, clamped so it can never exceed the base.

    A percentage is capped at 100; a fixed amount is capped at the base itself.
    """
    if dtype is None or value is None or value <= 0 or base_minor <= 0:
        return 0
    if dtype == DiscountType.PERCENTAGE:
        return round(base_minor * min(value, 100) / 100)
    return min(value, base_minor)


@dataclass(slots=True)
class LineTotals:
    discount_minor: int
    line_total_minor: int


@dataclass(slots=True)
class CartTotals:
    lines: list[LineTotals]
    subtotal_minor: int
    line_discount_minor: int
    sale_discount_minor: int
    tax_minor: int
    total_minor: int
    change_minor: int


def calculate(
    *,
    priced_lines: list[tuple[int, int, DiscountType | None, int | None]],
    tax_rate_bp: int,
    tax_inclusive: bool = False,
    sale_discount_type: DiscountType | None = None,
    sale_discount_value: int | None = None,
    amount_tendered_minor: int | None = None,
) -> CartTotals:
    """Pure money maths. The order is fixed and is the whole contract:

        line discounts -> subtotal -> sale discount -> tax -> total -> change

    `priced_lines` is (unit_price_minor, quantity, discount_type, discount_value).
    """
    lines: list[LineTotals] = []
    subtotal = 0
    line_discount_total = 0

    for unit_price, quantity, dtype, dvalue in priced_lines:
        gross = unit_price * quantity
        discount = apply_discount(gross, dtype, dvalue)
        line_total = gross - discount
        lines.append(LineTotals(discount_minor=discount, line_total_minor=line_total))
        line_discount_total += discount
        subtotal += line_total

    sale_discount = apply_discount(subtotal, sale_discount_type, sale_discount_value)
    taxable = subtotal - sale_discount

    if tax_inclusive:
        # The shelf price already contains the tax; split it back out.
        tax = round(taxable * tax_rate_bp / (10_000 + tax_rate_bp))
        total = taxable
    else:
        tax = round(taxable * tax_rate_bp / 10_000)
        total = taxable + tax

    change = max(0, amount_tendered_minor - total) if amount_tendered_minor is not None else 0

    return CartTotals(
        lines=lines,
        subtotal_minor=subtotal,
        line_discount_minor=line_discount_total,
        sale_discount_minor=sale_discount,
        tax_minor=tax,
        total_minor=total,
        change_minor=change,
    )


async def load_priced_lines(
    db: AsyncSession, tenant_id: int, items: list[SaleLineIn]
) -> list[tuple[ProductVariant, SaleLineIn, int]]:
    """Resolve variants for a cart, scoped to the tenant, with their effective price."""
    variant_ids = [i.variant_id for i in items]
    result = await db.execute(
        select(ProductVariant)
        .where(ProductVariant.id.in_(variant_ids), ProductVariant.tenant_id == tenant_id)
        # `effective_price_minor` needs `product`; load it in this one query
        # instead of a refresh() round-trip per line, which is what a full
        # cart used to cost on every keystroke-driven /register/quote call.
        .options(selectinload(ProductVariant.product))
    )
    variants = {v.id: v for v in result.scalars().all()}

    missing = set(variant_ids) - set(variants)
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unknown product variant(s): {sorted(missing)}",
        )

    return [(variants[item.variant_id], item, variants[item.variant_id].effective_price_minor) for item in items]


async def next_receipt_number(db: AsyncSession, tenant: Tenant, shop: Shop) -> str:
    now = datetime.now(UTC)
    start_of_day = now.replace(hour=0, minute=0, second=0, microsecond=0)
    count = await db.scalar(
        select(func.count(Sale.id)).where(
            Sale.tenant_id == tenant.id,
            # A range on the raw column is sargable against the tenant_id
            # index; func.date(Sale.created_at) forced a full scan of every
            # sale the tenant has ever made, on every single checkout.
            Sale.created_at >= start_of_day,
            Sale.created_at < start_of_day + timedelta(days=1),
        )
    )
    # The counter is per-tenant (shared across a tenant's shops), the prefix
    # is per-shop — receipts stay globally unique per tenant either way.
    return f"{shop.receipt_prefix}-{now.strftime('%Y%m%d')}-{(count or 0) + 1:04d}"


async def record_movement(
    db: AsyncSession,
    *,
    stock: ShopVariantStock,
    tenant_id: int,
    mtype: MovementType,
    qty_delta: int,
    sale_id: int | None = None,
    user_id: int | None = None,
    note: str | None = None,
) -> InventoryMovement:
    """Write a ledger row and move the cached per-shop stock count with it."""
    movement = InventoryMovement(
        tenant_id=tenant_id,
        shop_id=stock.shop_id,
        variant_id=stock.variant_id,
        type=mtype,
        qty_delta=qty_delta,
        sale_id=sale_id,
        user_id=user_id,
        note=note,
    )
    db.add(movement)
    stock.stock_qty += qty_delta
    return movement


async def complete_sale(
    db: AsyncSession,
    *,
    tenant: Tenant,
    shop: Shop,
    user: User,
    shift: Shift,
    payload: SaleIn,
) -> Sale:
    """Persist a sale, its lines, the stock movements, and the customer cache
    in one transaction."""
    priced = await load_priced_lines(db, tenant.id, payload.items)

    # Aggregate per variant first — a cart can list the same variant on more
    # than one line, and only the total matters for whether stock covers it.
    variants_by_id: dict[int, ProductVariant] = {}
    requested_qty: dict[int, int] = {}
    for variant, item, _price in priced:
        variants_by_id[variant.id] = variant
        requested_qty[variant.id] = requested_qty.get(variant.id, 0) + item.quantity

    stock_by_variant_id: dict[int, ShopVariantStock] = {
        s.variant_id: s
        for s in (
            await db.execute(
                select(ShopVariantStock).where(
                    ShopVariantStock.shop_id == shop.id,
                    ShopVariantStock.variant_id.in_(variants_by_id),
                )
            )
        )
        .scalars()
        .all()
    }

    shortages = []
    for variant_id, variant in variants_by_id.items():
        stock = stock_by_variant_id.get(variant_id)
        if stock is None:
            shortages.append(f"{variant.product.name} ({variant.label}) isn't stocked at this shop")
        elif stock.stock_qty < requested_qty[variant_id]:
            shortages.append(
                f"{variant.product.name} ({variant.label}) has {stock.stock_qty} left, "
                f"{requested_qty[variant_id]} requested"
            )
    if shortages:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Not enough stock: " + "; ".join(shortages),
        )

    totals = calculate(
        priced_lines=[
            (price, item.quantity, item.discount_type, item.discount_value)
            for _variant, item, price in priced
        ],
        tax_rate_bp=shop.tax_rate_bp,
        tax_inclusive=shop.tax_inclusive,
        sale_discount_type=payload.sale_discount_type,
        sale_discount_value=payload.sale_discount_value,
        amount_tendered_minor=payload.amount_tendered_minor,
    )

    if payload.payment_method == PaymentMethod.CASH:
        if (
            payload.amount_tendered_minor is None
            or payload.amount_tendered_minor < totals.total_minor
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Amount tendered must cover the total.",
            )

    customer: Customer | None = None
    if payload.customer_id is not None:
        customer = await db.scalar(
            select(Customer).where(
                Customer.id == payload.customer_id, Customer.tenant_id == tenant.id
            )
        )
        if customer is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Unknown customer."
            )

    is_cash = payload.payment_method == PaymentMethod.CASH
    sale = Sale(
        tenant_id=tenant.id,
        shop_id=shop.id,
        shift_id=shift.id,
        user_id=user.id,
        customer_id=customer.id if customer else None,
        receipt_number=await next_receipt_number(db, tenant, shop),
        subtotal_minor=totals.subtotal_minor,
        line_discount_minor=totals.line_discount_minor,
        sale_discount_type=payload.sale_discount_type,
        sale_discount_value=payload.sale_discount_value,
        sale_discount_minor=totals.sale_discount_minor,
        tax_rate_bp=shop.tax_rate_bp,
        tax_minor=totals.tax_minor,
        total_minor=totals.total_minor,
        payment_method=payload.payment_method,
        amount_tendered_minor=payload.amount_tendered_minor if is_cash else None,
        change_minor=totals.change_minor if is_cash else 0,
        status=SaleStatus.COMPLETED,
        notes=payload.notes,
    )
    db.add(sale)
    await db.flush()

    for (variant, item, unit_price), line in zip(priced, totals.lines, strict=True):
        db.add(
            SaleItem(
                sale_id=sale.id,
                variant_id=variant.id,
                product_name=variant.product.name,
                variant_label=variant.label,
                sku=variant.sku,
                unit_price_minor=unit_price,
                quantity=item.quantity,
                discount_type=item.discount_type,
                discount_value=item.discount_value,
                discount_minor=line.discount_minor,
                line_total_minor=line.line_total_minor,
            )
        )
        await record_movement(
            db,
            stock=stock_by_variant_id[variant.id],
            tenant_id=tenant.id,
            mtype=MovementType.SALE,
            qty_delta=-item.quantity,
            sale_id=sale.id,
            user_id=user.id,
        )

    if customer is not None:
        customer.total_spent_minor += totals.total_minor
        customer.visit_count += 1
        customer.last_visit_at = datetime.now(UTC)

    try:
        await db.commit()
    except IntegrityError:
        # The check above is racy against a second concurrent checkout on the
        # same variant; the DB-level CHECK constraint is the real backstop.
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Stock changed while this sale was being completed. Please try again.",
        ) from None
    await db.refresh(sale, ["items"])
    return sale


async def reverse_sale(
    db: AsyncSession,
    *,
    sale: Sale,
    user: User,
    new_status: SaleStatus,
    reason: str | None,
) -> Sale:
    """Void or refund a completed sale in full, returning its stock."""
    if sale.status != SaleStatus.COMPLETED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only a completed sale can be voided or refunded.",
        )

    for item in sale.items:
        if item.variant_id is None:
            continue
        stock = await db.scalar(
            select(ShopVariantStock).where(
                ShopVariantStock.shop_id == sale.shop_id,
                ShopVariantStock.variant_id == item.variant_id,
            )
        )
        if stock is None:
            # The shop stopped carrying this variant since the sale — nothing
            # to return it to; the void/refund itself still goes through.
            continue
        await record_movement(
            db,
            stock=stock,
            tenant_id=sale.tenant_id,
            mtype=MovementType.RETURN,
            qty_delta=item.quantity,
            sale_id=sale.id,
            user_id=user.id,
            note=reason,
        )

    if sale.customer_id is not None:
        customer = await db.get(Customer, sale.customer_id)
        if customer is not None:
            customer.total_spent_minor = max(0, customer.total_spent_minor - sale.total_minor)
            customer.visit_count = max(0, customer.visit_count - 1)

    sale.status = new_status
    sale.reason = reason
    now = datetime.now(UTC)
    if new_status == SaleStatus.VOIDED:
        sale.voided_at = now
    else:
        sale.refunded_at = now

    await db.commit()
    await db.refresh(sale, ["items"])
    return sale
