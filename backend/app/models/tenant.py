from sqlalchemy import Boolean, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, IntPK, TimestampMixin
from app.models.enums import UserRole


class Tenant(Base, IntPK, TimestampMixin):
    """The business account. Can own multiple Shops (branches); money/receipt
    parameters live on Shop, not here — see app.models.shop."""

    __tablename__ = "tenants"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(120), unique=True, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    users: Mapped[list["User"]] = relationship(back_populates="tenant", cascade="all, delete-orphan")
    shops: Mapped[list["Shop"]] = relationship(back_populates="tenant", cascade="all, delete-orphan")  # noqa: F821


class User(Base, IntPK, TimestampMixin):
    """A staff member. Authenticates with email + password and carries a role."""

    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("email", name="uq_users_email"),)

    tenant_id: Mapped[int] = mapped_column(
        ForeignKey("tenants.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Which branch this person is based at. Owners/managers work across every
    # shop in the tenant regardless of this value; it's only enforced for
    # cashiers, who are locked to the one shop they're assigned to. A manager
    # can reassign it at any time (e.g. moving someone to cover another branch).
    shop_id: Mapped[int | None] = mapped_column(
        ForeignKey("shops.id", ondelete="SET NULL"), nullable=True, index=True
    )
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(String(20), default=UserRole.CASHIER, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    tenant: Mapped[Tenant] = relationship(back_populates="users")

    @property
    def can_manage(self) -> bool:
        """Catalog, stock, staff, settings, refunds."""
        return self.role in (UserRole.OWNER, UserRole.MANAGER)
