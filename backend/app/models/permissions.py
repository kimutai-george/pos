from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, IntPK, TimestampMixin
from app.models.enums import UserRole


class Permission(Base, IntPK):
    """One gated capability, e.g. "sales.refund". Fixed by the app, not
    per-tenant — every shop draws from the same catalog."""

    __tablename__ = "permissions"

    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    module: Mapped[str] = mapped_column(String(40), nullable=False)
    description: Mapped[str | None] = mapped_column(String(255), nullable=True)


class RolePermission(Base, IntPK):
    """Default permissions for a role. Global — the catalog is fixed, not
    tenant-customizable, so this has no tenant_id."""

    __tablename__ = "role_permissions"
    __table_args__ = (UniqueConstraint("role", "permission_id", name="uq_role_permissions"),)

    role: Mapped[UserRole] = mapped_column(String(20), nullable=False, index=True)
    permission_id: Mapped[int] = mapped_column(
        ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False
    )

    permission: Mapped[Permission] = relationship()


class UserPermission(Base, IntPK, TimestampMixin):
    """A permission granted to one specific user on top of their role's
    defaults. Scoped to a tenant transitively through the user — a user
    belongs to exactly one tenant, so there's nothing extra to isolate here."""

    __tablename__ = "user_permissions"
    __table_args__ = (UniqueConstraint("user_id", "permission_id", name="uq_user_permissions"),)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    permission_id: Mapped[int] = mapped_column(
        ForeignKey("permissions.id", ondelete="CASCADE"), nullable=False
    )
    granted_by_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    permission: Mapped[Permission] = relationship()
