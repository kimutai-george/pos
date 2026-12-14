import re

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select

from app.core.deps import CurrentShop, CurrentTenant, CurrentUser, DbSession, require_permission
from app.core.security import hash_password
from app.core.session_store import session_store
from app.models import (
    Permission,
    Register,
    RolePermission,
    Shift,
    ShiftStatus,
    Shop,
    User,
    UserPermission,
)
from app.schemas import (
    GrantPermissionIn,
    ImageUploadOut,
    PermissionOut,
    RegisterIn,
    RegisterOccupant,
    RegisterOut,
    ShopIn,
    ShopOut,
    ShopUpdate,
    UserCreate,
    UserOut,
    UserPermissionsOut,
    UserUpdate,
)
from app.services.permissions import get_user_permission_codes
from app.services.uploads import save_uploaded_image

router = APIRouter(tags=["settings"])


# --- Shops -------------------------------------------------------------------


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "shop"


async def _unique_shop_slug(db: DbSession, tenant_id: int, name: str) -> str:
    base = _slugify(name)
    slug = base
    n = 2
    while await db.scalar(
        select(Shop).where(Shop.tenant_id == tenant_id, Shop.slug == slug)
    ):
        slug = f"{base}-{n}"
        n += 1
    return slug


@router.get("/shops", response_model=list[ShopOut])
async def list_shops(tenant: CurrentTenant, db: DbSession, _: CurrentUser) -> list[ShopOut]:
    result = await db.execute(
        select(Shop).where(Shop.tenant_id == tenant.id).order_by(Shop.name)
    )
    return list(result.scalars().all())  # type: ignore[return-value]


@router.post(
    "/shops",
    response_model=ShopOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("shops.manage"))],
)
async def create_shop(payload: ShopIn, tenant: CurrentTenant, db: DbSession) -> ShopOut:
    data = payload.model_dump()
    data["currency_code"] = data["currency_code"].upper()
    shop = Shop(
        tenant_id=tenant.id,
        slug=await _unique_shop_slug(db, tenant.id, payload.name),
        **data,
    )
    db.add(shop)
    await db.commit()
    await db.refresh(shop)
    return shop  # type: ignore[return-value]


@router.get("/shops/{shop_id}", response_model=ShopOut)
async def get_shop(shop: CurrentShop, _: CurrentUser) -> ShopOut:
    return shop  # type: ignore[return-value]


@router.patch(
    "/shops/{shop_id}",
    response_model=ShopOut,
    dependencies=[Depends(require_permission("settings.manage"))],
)
async def update_shop(payload: ShopUpdate, shop: CurrentShop, db: DbSession) -> ShopOut:
    """Currency, tax, receipts, timezone and branding are all shop-configurable."""
    for field, value in payload.model_dump(exclude_unset=True).items():
        if field == "currency_code" and value is not None:
            value = value.upper()
        setattr(shop, field, value)

    await db.commit()
    await db.refresh(shop)
    return shop  # type: ignore[return-value]


@router.post(
    "/shops/{shop_id}/logo",
    response_model=ImageUploadOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("settings.manage"))],
)
async def upload_shop_logo(shop: CurrentShop, file: UploadFile = File(...)) -> ImageUploadOut:
    """Uploaded first, then PATCHed onto the shop as `logo_url` — same
    two-step flow as a product photo."""
    return ImageUploadOut(url=await save_uploaded_image(file))


# --- Staff -----------------------------------------------------------------


@router.get(
    "/staff",
    response_model=list[UserOut],
    dependencies=[Depends(require_permission("settings.view", "staff.manage"))],
)
async def list_staff(tenant: CurrentTenant, db: DbSession, _: CurrentUser) -> list[UserOut]:
    result = await db.execute(
        select(User).where(User.tenant_id == tenant.id).order_by(User.full_name)
    )
    return list(result.scalars().all())  # type: ignore[return-value]


@router.post(
    "/staff",
    response_model=UserOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("staff.manage"))],
)
async def create_staff(payload: UserCreate, tenant: CurrentTenant, db: DbSession) -> UserOut:
    email = payload.email.lower()
    if await db.scalar(select(User).where(User.email == email)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="That email is already in use."
        )

    if payload.shop_id is not None and not await db.scalar(
        select(Shop).where(Shop.id == payload.shop_id, Shop.tenant_id == tenant.id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown shop.")

    user = User(
        tenant_id=tenant.id,
        email=email,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        role=payload.role,
        shop_id=payload.shop_id,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user  # type: ignore[return-value]


@router.patch(
    "/staff/{user_id}",
    response_model=UserOut,
    dependencies=[Depends(require_permission("staff.manage"))],
)
async def update_staff(
    user_id: int, payload: UserUpdate, tenant: CurrentTenant, db: DbSession
) -> UserOut:
    user = await db.scalar(
        select(User).where(User.id == user_id, User.tenant_id == tenant.id)
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    data = payload.model_dump(exclude_unset=True)
    if data.get("shop_id") is not None and not await db.scalar(
        select(Shop).where(Shop.id == data["shop_id"], Shop.tenant_id == tenant.id)
    ):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown shop.")
    if "password" in data and data["password"]:
        user.password_hash = hash_password(data.pop("password"))
    else:
        data.pop("password", None)

    role_or_status_changed = "role" in data or "is_active" in data
    for field, value in data.items():
        setattr(user, field, value)

    await db.commit()
    await db.refresh(user)

    if role_or_status_changed:
        # Their cached permission set (role-derived) is now stale, and a
        # deactivated user shouldn't get to keep using an existing session.
        await session_store.invalidate_user_permissions(user.id)
        if not user.is_active:
            await session_store.revoke_all_sessions(user.id)

    return user  # type: ignore[return-value]


# --- Permissions -------------------------------------------------------------


@router.get(
    "/permissions",
    response_model=list[PermissionOut],
    dependencies=[Depends(require_permission("staff.manage"))],
)
async def list_permissions(db: DbSession) -> list[PermissionOut]:
    """The fixed, tenant-wide catalog — every shop grants from the same list."""
    result = await db.execute(select(Permission).order_by(Permission.module, Permission.code))
    return list(result.scalars().all())  # type: ignore[return-value]


@router.get(
    "/staff/{user_id}/permissions",
    response_model=UserPermissionsOut,
    dependencies=[Depends(require_permission("staff.manage"))],
)
async def get_staff_permissions(
    user_id: int, tenant: CurrentTenant, db: DbSession
) -> UserPermissionsOut:
    user = await db.scalar(
        select(User).where(User.id == user_id, User.tenant_id == tenant.id)
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    all_codes = set(await get_user_permission_codes(db, user))
    role_only = set(
        (
            await db.execute(
                select(Permission.code)
                .join(RolePermission, RolePermission.permission_id == Permission.id)
                .where(RolePermission.role == user.role)
            )
        ).scalars()
    )

    return UserPermissionsOut(
        role_permissions=sorted(role_only),
        granted_permissions=sorted(all_codes - role_only),
        all_permissions=sorted(all_codes),
    )


@router.post(
    "/staff/{user_id}/permissions",
    response_model=UserPermissionsOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("staff.manage"))],
)
async def grant_staff_permission(
    user_id: int,
    payload: GrantPermissionIn,
    tenant: CurrentTenant,
    granter: CurrentUser,
    db: DbSession,
) -> UserPermissionsOut:
    user = await db.scalar(
        select(User).where(User.id == user_id, User.tenant_id == tenant.id)
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    permission = await db.scalar(
        select(Permission).where(Permission.code == payload.permission_code)
    )
    if permission is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown permission.")

    existing = await db.scalar(
        select(UserPermission).where(
            UserPermission.user_id == user.id, UserPermission.permission_id == permission.id
        )
    )
    if existing is None:
        db.add(
            UserPermission(
                user_id=user.id,
                permission_id=permission.id,
                granted_by_id=granter.id,
                reason=payload.reason,
            )
        )
        await db.commit()
        await session_store.invalidate_user_permissions(user.id)

    return await get_staff_permissions(user_id, tenant, db)


@router.delete(
    "/staff/{user_id}/permissions/{permission_code}",
    response_model=UserPermissionsOut,
    dependencies=[Depends(require_permission("staff.manage"))],
)
async def revoke_staff_permission(
    user_id: int,
    permission_code: str,
    tenant: CurrentTenant,
    db: DbSession,
) -> UserPermissionsOut:
    user = await db.scalar(
        select(User).where(User.id == user_id, User.tenant_id == tenant.id)
    )
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    grant = await db.scalar(
        select(UserPermission)
        .join(Permission, Permission.id == UserPermission.permission_id)
        .where(UserPermission.user_id == user.id, Permission.code == permission_code)
    )
    if grant is not None:
        await db.delete(grant)
        await db.commit()
        await session_store.invalidate_user_permissions(user.id)

    return await get_staff_permissions(user_id, tenant, db)


# --- Registers -------------------------------------------------------------


@router.get("/registers", response_model=list[RegisterOut])
async def list_registers(
    tenant: CurrentTenant,
    db: DbSession,
    _: CurrentUser,
    shop_id: int | None = None,
) -> list[RegisterOut]:
    stmt = select(Register).where(Register.tenant_id == tenant.id).order_by(Register.name)
    if shop_id is not None:
        stmt = stmt.where(Register.shop_id == shop_id)
    registers = (await db.execute(stmt)).scalars().all()

    open_shifts = (
        await db.execute(
            select(Shift.register_id, User.full_name, Shift.opened_at)
            .join(User, User.id == Shift.user_id)
            .where(Shift.tenant_id == tenant.id, Shift.status == ShiftStatus.OPEN)
        )
    ).all()
    occupants = {
        register_id: RegisterOccupant(staff_name=staff_name, opened_at=opened_at)
        for register_id, staff_name, opened_at in open_shifts
    }

    return [
        RegisterOut(
            id=r.id,
            shop_id=r.shop_id,
            name=r.name,
            is_active=r.is_active,
            open_shift=occupants.get(r.id),
        )
        for r in registers
    ]


@router.post(
    "/registers",
    response_model=RegisterOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permission("registers.manage"))],
)
async def create_register(
    payload: RegisterIn, tenant: CurrentTenant, db: DbSession
) -> RegisterOut:
    shop = await db.scalar(
        select(Shop).where(Shop.id == payload.shop_id, Shop.tenant_id == tenant.id)
    )
    if shop is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unknown shop.")

    register = Register(tenant_id=tenant.id, **payload.model_dump())
    db.add(register)
    await db.commit()
    await db.refresh(register)
    return register  # type: ignore[return-value]
