from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select

from app.core.config import settings
from app.core.deps import CurrentTenant, CurrentUser, DbSession
from app.core.security import create_token, decode_token, verify_password
from app.core.session_store import session_store
from app.models import Shop, Tenant, User
from app.models.enums import UserRole
from app.schemas import LoginRequest, SessionOut, ShopOut, StatusOut, TenantOut, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])

ACCESS_COOKIE = "access_token"
REFRESH_COOKIE = "refresh_token"
# The refresh token only needs to travel to the couple of routes that use it,
# not on every API call the way the access token does.
REFRESH_COOKIE_PATH = f"{settings.api_v1_prefix}/auth"


def _set_auth_cookies(response: Response, *, access_token: str, refresh_token: str | None) -> None:
    response.set_cookie(
        ACCESS_COOKIE,
        access_token,
        max_age=settings.access_token_expire_minutes * 60,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    if refresh_token is not None:
        response.set_cookie(
            REFRESH_COOKIE,
            refresh_token,
            max_age=settings.refresh_token_expire_days * 24 * 60 * 60,
            httponly=True,
            secure=settings.cookie_secure,
            samesite="lax",
            path=REFRESH_COOKIE_PATH,
        )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE, path="/")
    response.delete_cookie(REFRESH_COOKIE, path=REFRESH_COOKIE_PATH)


async def _session_body(user: User, tenant, db) -> SessionOut:
    permissions = await session_store.get_user_permissions(user, db)

    if user.role == UserRole.CASHIER:
        # Locked to their one assigned branch — no switcher, nothing else
        # reachable even if they guess another shop's id (deps.py enforces
        # this too; this just keeps the UI from offering it in the first place).
        shop = await db.get(Shop, user.shop_id) if user.shop_id is not None else None
        shops = [shop] if shop is not None else []
    else:
        shops = (
            await db.execute(select(Shop).where(Shop.tenant_id == tenant.id).order_by(Shop.name))
        ).scalars().all()

    return SessionOut(
        user=UserOut.model_validate(user),
        tenant=TenantOut.model_validate(tenant),
        shops=[ShopOut.model_validate(s) for s in shops],
        permissions=sorted(permissions),
    )


@router.post("/login", response_model=SessionOut)
async def login(payload: LoginRequest, request: Request, response: Response, db: DbSession):
    user = await db.scalar(select(User).where(User.email == payload.email.lower()))

    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        # Deliberately identical for "no such user" and "wrong password".
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
        )

    access_token = create_token(
        subject=user.id, tenant_id=user.tenant_id, role=user.role, token_type="access"
    )
    refresh_token = create_token(
        subject=user.id, tenant_id=user.tenant_id, role=user.role, token_type="refresh"
    )
    await session_store.add_session(
        user=user,
        refresh_token=refresh_token,
        access_token=access_token,
        user_agent=request.headers.get("user-agent"),
        ip_address=request.client.host if request.client else None,
    )
    _set_auth_cookies(response, access_token=access_token, refresh_token=refresh_token)

    tenant = await db.get(Tenant, user.tenant_id)
    return await _session_body(user, tenant, db)


@router.post("/refresh", response_model=StatusOut)
async def refresh(request: Request, response: Response, db: DbSession):
    refresh_token = request.cookies.get(REFRESH_COOKIE)
    if refresh_token is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    claims = decode_token(refresh_token, expected_type="refresh")
    if claims is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    session = await session_store.get_session(refresh_token)
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session no longer active.")

    user = await db.get(User, int(claims["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    new_access_token = create_token(
        subject=user.id, tenant_id=user.tenant_id, role=user.role, token_type="access"
    )
    await session_store.update_access_token(refresh_token, new_access_token)
    _set_auth_cookies(response, access_token=new_access_token, refresh_token=None)
    return StatusOut()


@router.post("/logout", response_model=StatusOut)
async def logout(request: Request, response: Response, user: CurrentUser):
    access_token = request.cookies.get(ACCESS_COOKIE)
    if access_token:
        refresh_token = await session_store.get_refresh_token_by_access_token(user.id, access_token)
        if refresh_token:
            await session_store.revoke_session(user.id, refresh_token)
    _clear_auth_cookies(response)
    return StatusOut()


@router.get("/session", response_model=SessionOut)
async def session(user: CurrentUser, tenant: CurrentTenant, db: DbSession):
    """Bootstrap call: identity, money/formatting parameters, and what the
    caller is allowed to do."""
    return await _session_body(user, tenant, db)
