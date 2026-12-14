from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.deps import CurrentTenant, CurrentUser, DbSession, require_permission
from app.models import Customer, Sale, SaleStatus
from app.schemas import (
    CustomerIn,
    CustomerOut,
    ReverseSaleIn,
    SaleOut,
    SaleSummaryOut,
)
from app.services.sales import reverse_sale

router = APIRouter(tags=["sales"])


@router.get("/sales", response_model=list[SaleSummaryOut])
async def list_sales(
    tenant: CurrentTenant,
    db: DbSession,
    _: CurrentUser,
    shop_id: int | None = None,
    limit: int = Query(default=50, le=200),
    offset: int = Query(default=0, ge=0),
):
    stmt = select(Sale).where(Sale.tenant_id == tenant.id)
    if shop_id is not None:
        stmt = stmt.where(Sale.shop_id == shop_id)
    result = await db.execute(stmt.order_by(Sale.created_at.desc()).limit(limit).offset(offset))
    return list(result.scalars().all())


@router.get("/sales/{sale_id}", response_model=SaleOut)
async def get_sale(sale_id: int, tenant: CurrentTenant, db: DbSession, _: CurrentUser):
    sale = await db.scalar(
        select(Sale)
        .where(Sale.id == sale_id, Sale.tenant_id == tenant.id)
        .options(selectinload(Sale.items))
    )
    if sale is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return sale


@router.post(
    "/sales/{sale_id}/void", response_model=SaleOut, dependencies=[Depends(require_permission("sales.refund"))]
)
async def void_sale(
    sale_id: int,
    payload: ReverseSaleIn,
    tenant: CurrentTenant,
    user: CurrentUser,
    db: DbSession,
):
    """Cancel a sale and put its stock back. Manager or owner only."""
    sale = await db.scalar(
        select(Sale)
        .where(Sale.id == sale_id, Sale.tenant_id == tenant.id)
        .options(selectinload(Sale.items))
    )
    if sale is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return await reverse_sale(
        db, sale=sale, user=user, new_status=SaleStatus.VOIDED, reason=payload.reason
    )


@router.post(
    "/sales/{sale_id}/refund", response_model=SaleOut, dependencies=[Depends(require_permission("sales.refund"))]
)
async def refund_sale(
    sale_id: int,
    payload: ReverseSaleIn,
    tenant: CurrentTenant,
    user: CurrentUser,
    db: DbSession,
):
    """Refund a sale in full and put its stock back. Manager or owner only."""
    sale = await db.scalar(
        select(Sale)
        .where(Sale.id == sale_id, Sale.tenant_id == tenant.id)
        .options(selectinload(Sale.items))
    )
    if sale is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return await reverse_sale(
        db, sale=sale, user=user, new_status=SaleStatus.REFUNDED, reason=payload.reason
    )


# --- Customers -------------------------------------------------------------


@router.get("/customers", response_model=list[CustomerOut])
async def list_customers(tenant: CurrentTenant, db: DbSession, _: CurrentUser):
    result = await db.execute(
        select(Customer).where(Customer.tenant_id == tenant.id).order_by(Customer.name)
    )
    return list(result.scalars().all())


@router.post(
    "/customers", response_model=CustomerOut, status_code=status.HTTP_201_CREATED
)
async def create_customer(
    payload: CustomerIn, tenant: CurrentTenant, db: DbSession, _: CurrentUser
):
    customer = Customer(tenant_id=tenant.id, **payload.model_dump())
    db.add(customer)
    await db.commit()
    await db.refresh(customer)
    return customer
