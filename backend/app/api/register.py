from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select

from app.core.deps import CurrentTenant, CurrentUser, DbSession, require_permission
from app.models import PaymentMethod, Register, Sale, SaleStatus, Shift, ShiftStatus, Shop, User
from app.schemas import CloseShiftIn, OpenShiftIn, QuoteOut, SaleIn, SaleOut, ShiftOut
from app.services.sales import calculate, complete_sale, load_priced_lines

router = APIRouter(prefix="/register", tags=["register"])


async def _open_shift_for(db: DbSession, tenant_id: int, user_id: int) -> Shift | None:
    return await db.scalar(
        select(Shift).where(
            Shift.tenant_id == tenant_id,
            Shift.user_id == user_id,
            Shift.status == ShiftStatus.OPEN,
        )
    )


@router.get("/shift", response_model=ShiftOut | None)
async def current_shift(tenant: CurrentTenant, user: CurrentUser, db: DbSession):
    """The caller's open shift, if any. Drives what the register screen shows."""
    return await _open_shift_for(db, tenant.id, user.id)


@router.post("/shift/open", response_model=ShiftOut, status_code=status.HTTP_201_CREATED)
async def open_shift(
    payload: OpenShiftIn, tenant: CurrentTenant, user: CurrentUser, db: DbSession
):
    if await _open_shift_for(db, tenant.id, user.id):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="You already have an open shift."
        )

    register = await db.scalar(
        select(Register).where(
            Register.id == payload.register_id, Register.tenant_id == tenant.id
        )
    )
    if register is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown register.")

    # One open shift per register, whoever opened it.
    if await db.scalar(
        select(Shift).where(
            Shift.register_id == register.id, Shift.status == ShiftStatus.OPEN
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That register already has an open shift.",
        )

    shift = Shift(
        tenant_id=tenant.id,
        shop_id=register.shop_id,
        register_id=register.id,
        user_id=user.id,
        opened_at=datetime.now(UTC),
        opening_float_minor=payload.opening_float_minor,
        status=ShiftStatus.OPEN,
    )
    db.add(shift)
    await db.commit()
    await db.refresh(shift)
    return shift


async def _expected_cash(db: DbSession, shift: Shift) -> int:
    """Expected drawer = opening float + cash sales that still stand.

    Card sales never touch the drawer. A sale from this shift that was later
    refunded or voided took cash in and handed the same cash straight back, so
    it nets to zero — excluding it *is* the correction. Subtracting it as well
    would double-count the reversal and leave the drawer looking short.
    """
    cash_in = await db.scalar(
        select(func.coalesce(func.sum(Sale.total_minor), 0)).where(
            Sale.shift_id == shift.id,
            Sale.payment_method == PaymentMethod.CASH,
            Sale.status == SaleStatus.COMPLETED,
        )
    )
    return shift.opening_float_minor + int(cash_in or 0)


def _apply_close(shift: Shift, expected: int, counted_cash_minor: int, notes: str | None) -> int:
    variance = counted_cash_minor - expected
    shift.closed_at = datetime.now(UTC)
    shift.expected_cash_minor = expected
    shift.counted_cash_minor = counted_cash_minor
    shift.variance_minor = variance
    shift.status = ShiftStatus.CLOSED
    shift.notes = notes
    return variance


@router.post("/shift/close", response_model=ShiftOut)
async def close_shift(
    payload: CloseShiftIn, tenant: CurrentTenant, user: CurrentUser, db: DbSession
):
    shift = await _open_shift_for(db, tenant.id, user.id)
    if shift is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="You have no open shift."
        )

    expected = await _expected_cash(db, shift)
    variance = payload.counted_cash_minor - expected

    shop = await db.get(Shop, shift.shop_id)
    if abs(variance) > shop.variance_approval_minor and not user.can_manage:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A manager must close a drawer with this large a variance.",
        )

    _apply_close(shift, expected, payload.counted_cash_minor, payload.notes)
    await db.commit()
    await db.refresh(shift)
    return shift


@router.post("/shift/{register_id}/force-close", response_model=ShiftOut)
async def force_close_shift(
    register_id: int,
    payload: CloseShiftIn,
    tenant: CurrentTenant,
    user: Annotated[User, Depends(require_permission("shifts.force_close"))],
    db: DbSession,
):
    """A manager reclaiming a register whose previous cashier never clocked out.

    One open shift per register is enforced deliberately, so two people's sales
    are never commingled in one drawer count. When that shift was simply
    forgotten, a manager counts the drawer and closes it out here instead of the
    till being stuck until the original cashier comes back.
    """
    register = await db.scalar(
        select(Register).where(Register.id == register_id, Register.tenant_id == tenant.id)
    )
    if register is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown register.")

    shift = await db.scalar(
        select(Shift).where(Shift.register_id == register.id, Shift.status == ShiftStatus.OPEN)
    )
    if shift is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="That register has no open shift."
        )

    expected = await _expected_cash(db, shift)
    note = f"Force-closed by {user.full_name}."
    if payload.notes:
        note = f"{note} {payload.notes}"
    _apply_close(shift, expected, payload.counted_cash_minor, note)

    await db.commit()
    await db.refresh(shift)
    return shift


@router.post("/quote", response_model=QuoteOut)
async def quote(payload: SaleIn, tenant: CurrentTenant, user: CurrentUser, db: DbSession):
    """Price a cart without saving it.

    The server owns the money rules; clients (web and mobile alike) call this
    for a live preview instead of reimplementing them. Tax comes from the
    shop tied to the caller's open shift, never a client-supplied value.
    """
    shift = await _open_shift_for(db, tenant.id, user.id)
    if shift is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Open a shift before pricing a sale.",
        )
    shop = await db.get(Shop, shift.shop_id)

    priced = await load_priced_lines(db, tenant.id, payload.items)
    totals = calculate(
        priced_lines=[
            (price, item.quantity, item.discount_type, item.discount_value)
            for _v, item, price in priced
        ],
        tax_rate_bp=shop.tax_rate_bp,
        tax_inclusive=shop.tax_inclusive,
        sale_discount_type=payload.sale_discount_type,
        sale_discount_value=payload.sale_discount_value,
        amount_tendered_minor=payload.amount_tendered_minor,
    )
    return QuoteOut(
        subtotal_minor=totals.subtotal_minor,
        line_discount_minor=totals.line_discount_minor,
        sale_discount_minor=totals.sale_discount_minor,
        tax_minor=totals.tax_minor,
        total_minor=totals.total_minor,
        change_minor=totals.change_minor,
    )


@router.post("/sales", response_model=SaleOut, status_code=status.HTTP_201_CREATED)
async def checkout(
    payload: SaleIn, tenant: CurrentTenant, user: CurrentUser, db: DbSession
):
    shift = await _open_shift_for(db, tenant.id, user.id)
    if shift is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Open a shift before ringing up a sale.",
        )
    shop = await db.get(Shop, shift.shop_id)
    return await complete_sale(db, tenant=tenant, shop=shop, user=user, shift=shift, payload=payload)
