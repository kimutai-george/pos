from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decode_token
from app.core.session_store import session_store
from app.db.session import get_db
from app.models import Shop, Tenant, User
from app.models.enums import UserRole

CREDENTIALS_ERROR = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Not authenticated",
)

DbSession = Annotated[AsyncSession, Depends(get_db)]


async def get_current_user(
    db: DbSession,
    access_token: Annotated[str | None, Cookie()] = None,
) -> User:
    """Resolve the caller from the access-token cookie.

    Beyond the usual signature/expiry check, the token must also match the
    *latest* token on some active session in Redis — that's what lets a
    logout (or an admin revoking someone) take effect immediately instead of
    waiting out the token's natural expiry, which a bare JWT can't do alone.
    """
    if access_token is None:
        raise CREDENTIALS_ERROR

    payload = decode_token(access_token, expected_type="access")
    if payload is None:
        raise CREDENTIALS_ERROR

    user_id = int(payload["sub"])
    if not await session_store.is_access_token_valid(user_id, access_token):
        raise CREDENTIALS_ERROR

    user = await db.get(User, user_id)
    if user is None or not user.is_active:
        raise CREDENTIALS_ERROR

    # The tenant is taken from the *database record*, never from the token
    # claim, so a tampered token can't move a user into another shop.
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


async def get_current_tenant(user: CurrentUser, db: DbSession) -> Tenant:
    tenant = await db.get(Tenant, user.tenant_id)
    if tenant is None:
        raise CREDENTIALS_ERROR
    return tenant


CurrentTenant = Annotated[Tenant, Depends(get_current_tenant)]


def require_permission(*codes: str):
    """Route guard: the caller must hold at least one of the given
    permission codes (their role's defaults, or a grant specific to them)."""

    async def _guard(user: CurrentUser, db: DbSession) -> User:
        granted = await session_store.get_user_permissions(user, db)
        if not any(code in granted for code in codes):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to do that.",
            )
        return user

    return _guard


def require_all_permissions(*codes: str):
    """Route guard: the caller must hold every one of the given permission
    codes. Only needed where a single action spans more than one capability."""

    async def _guard(user: CurrentUser, db: DbSession) -> User:
        granted = await session_store.get_user_permissions(user, db)
        missing = [code for code in codes if code not in granted]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to do that.",
            )
        return user

    return _guard


async def require_shop_access(
    shop_id: int, tenant: CurrentTenant, user: CurrentUser, db: DbSession
) -> Shop:
    """Fetch a shop by id, but only if it belongs to the caller's tenant —
    and, for a cashier, only if it's the one shop they're assigned to.

    Owners and managers work across every shop in the tenant; a cashier is
    locked to their assigned branch (a manager can reassign it at any time).
    """
    shop = await db.get(Shop, shop_id)
    if shop is None or shop.tenant_id != tenant.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    if user.role == UserRole.CASHIER and user.shop_id != shop.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return shop


CurrentShop = Annotated[Shop, Depends(require_shop_access)]


async def optional_shop_access(
    tenant: CurrentTenant, user: CurrentUser, db: DbSession, shop_id: int | None = None
) -> Shop | None:
    """Same checks as `require_shop_access`, but for endpoints where a shop
    is an optional lens on tenant-wide data (e.g. the product catalog) rather
    than a required scope."""
    if shop_id is None:
        return None
    return await require_shop_access(shop_id, tenant, user, db)


OptionalShop = Annotated[Shop | None, Depends(optional_shop_access)]


async def tenant_scoped(model, db: AsyncSession, tenant_id: int, obj_id: int):
    """Fetch a row by id, but only if it belongs to this tenant.

    Central helper so no endpoint can accidentally leak across tenants.
    """
    result = await db.execute(
        select(model).where(model.id == obj_id, model.tenant_id == tenant_id)
    )
    obj = result.scalar_one_or_none()
    if obj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    return obj
