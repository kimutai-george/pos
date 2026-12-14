from sqlalchemy import select, union
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Permission, RolePermission, User, UserPermission


async def get_user_permission_codes(db: AsyncSession, user: User) -> list[str]:
    """A user's effective permissions: their role's defaults, plus anything
    granted to them specifically."""
    role_codes = (
        select(Permission.code)
        .join(RolePermission, RolePermission.permission_id == Permission.id)
        .where(RolePermission.role == user.role)
    )
    user_codes = (
        select(Permission.code)
        .join(UserPermission, UserPermission.permission_id == Permission.id)
        .where(UserPermission.user_id == user.id)
    )
    rows = await db.execute(union(role_codes, user_codes))
    return [row[0] for row in rows.all()]
