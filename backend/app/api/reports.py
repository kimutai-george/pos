from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from app.core.deps import CurrentShop, DbSession, require_permission
from app.models import (
    Register,
    Sale,
    SaleItem,
    SaleStatus,
    Shift,
    User,
)
from app.schemas import (
    DayPoint,
    NamedTotal,
    ReportOut,
    ReportSummary,
)
from app.services.inventory import low_stock_rows

router = APIRouter(tags=["reports"], dependencies=[Depends(require_permission("reports.view"))])


@router.get("/reports", response_model=ReportOut)
async def reports(
    shop: CurrentShop,
    db: DbSession,
    days: int = Query(default=30, ge=1, le=90),
):
    """All figures aggregated server-side so any client just renders them.
    Scoped to one shop at a time — `Sale.shop_id` is snapshotted at checkout,
    so this never mixes revenue across branches."""
    since = (datetime.now(UTC) - timedelta(days=days - 1)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )

    completed = (
        Sale.shop_id == shop.id,
        Sale.status == SaleStatus.COMPLETED,
        Sale.created_at >= since,
    )

    revenue = int(
        await db.scalar(select(func.coalesce(func.sum(Sale.total_minor), 0)).where(*completed)) or 0
    )
    count = int(await db.scalar(select(func.count(Sale.id)).where(*completed)) or 0)
    refunded = int(
        await db.scalar(
            select(func.coalesce(func.sum(Sale.total_minor), 0)).where(
                Sale.shop_id == shop.id,
                Sale.status == SaleStatus.REFUNDED,
                Sale.created_at >= since,
            )
        )
        or 0
    )
    items_sold = int(
        await db.scalar(
            select(func.coalesce(func.sum(SaleItem.quantity), 0))
            .select_from(SaleItem)
            .join(Sale, Sale.id == SaleItem.sale_id)
            .where(*completed)
        )
        or 0
    )

    summary = ReportSummary(
        revenue_minor=revenue,
        sales_count=count,
        items_sold=items_sold,
        average_sale_minor=round(revenue / count) if count else 0,
        refunded_minor=refunded,
    )

    # --- revenue by day, zero-filled so the chart has no gaps ---------------
    day_rows = await db.execute(
        select(
            func.date(Sale.created_at).label("d"),
            func.coalesce(func.sum(Sale.total_minor), 0),
            func.count(Sale.id),
        )
        .where(*completed)
        .group_by(func.date(Sale.created_at))
    )
    by_day = {str(d): (int(rev), int(cnt)) for d, rev, cnt in day_rows.all()}

    today = datetime.now(UTC).date()
    revenue_by_day = []
    for offset in range(days):
        day = today - timedelta(days=days - 1 - offset)
        rev, cnt = by_day.get(str(day), (0, 0))
        revenue_by_day.append(DayPoint(date=str(day), revenue_minor=rev, sales_count=cnt))

    # --- top products (uses the snapshot name, so archived items still report) --
    top_rows = await db.execute(
        select(
            SaleItem.product_name,
            func.sum(SaleItem.quantity),
            func.sum(SaleItem.line_total_minor),
        )
        .select_from(SaleItem)
        .join(Sale, Sale.id == SaleItem.sale_id)
        .where(*completed)
        .group_by(SaleItem.product_name)
        .order_by(func.sum(SaleItem.quantity).desc())
        .limit(8)
    )
    top_products = [
        NamedTotal(name=name, quantity=int(qty), revenue_minor=int(rev))
        for name, qty, rev in top_rows.all()
    ]

    # --- per staff ----------------------------------------------------------
    staff_rows = await db.execute(
        select(User.full_name, func.count(Sale.id), func.sum(Sale.total_minor))
        .select_from(Sale)
        .join(User, User.id == Sale.user_id)
        .where(*completed)
        .group_by(User.full_name)
        .order_by(func.sum(Sale.total_minor).desc())
    )
    sales_by_staff = [
        NamedTotal(name=name, quantity=int(cnt), revenue_minor=int(rev or 0))
        for name, cnt, rev in staff_rows.all()
    ]

    # --- collection by register ---------------------------------------------
    register_rows = await db.execute(
        select(Register.name, func.count(Sale.id), func.sum(Sale.total_minor))
        .select_from(Sale)
        .join(Shift, Shift.id == Sale.shift_id)
        .join(Register, Register.id == Shift.register_id)
        .where(*completed)
        .group_by(Register.name)
        .order_by(func.sum(Sale.total_minor).desc())
    )
    sales_by_register = [
        NamedTotal(name=name, quantity=int(cnt), revenue_minor=int(rev or 0))
        for name, cnt, rev in register_rows.all()
    ]

    # --- payment mix --------------------------------------------------------
    pay_rows = await db.execute(
        select(Sale.payment_method, func.count(Sale.id), func.sum(Sale.total_minor))
        .where(*completed)
        .group_by(Sale.payment_method)
    )
    payment_mix = [
        NamedTotal(name=str(method), quantity=int(cnt), revenue_minor=int(rev or 0))
        for method, cnt, rev in pay_rows.all()
    ]

    low_stock = await low_stock_rows(db, shop.id, limit=15)

    return ReportOut(
        days=days,
        summary=summary,
        revenue_by_day=revenue_by_day,
        top_products=top_products,
        sales_by_staff=sales_by_staff,
        sales_by_register=sales_by_register,
        payment_mix=payment_mix,
        low_stock=low_stock,
    )
