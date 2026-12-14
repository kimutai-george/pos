"""Create the schema and load demo data.

Idempotent: safe to re-run. Two tenants are seeded so multi-tenant isolation is
actually observable rather than theoretical.

    python seed.py            # create schema + seed
    python seed.py --reset    # drop everything first
"""

import asyncio
import random
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import func, select

from app.core.security import hash_password
from app.db.base import Base
from app.db.session import AsyncSessionLocal, engine
from app.models import (
    Category,
    Customer,
    MovementType,
    PaymentMethod,
    Permission,
    Product,
    ProductVariant,
    Register,
    RolePermission,
    Sale,
    SaleItem,
    Shift,
    ShiftStatus,
    Shop,
    ShopVariantStock,
    Tenant,
    User,
    UserRole,
)
from app.services.sales import calculate, record_movement

# Fixed, tenant-wide catalog: (code, name, module, description).
PERMISSIONS = [
    ("sales.refund", "Refund or void a sale", "sales", "Reverse a completed sale and restore its stock."),
    ("catalog.manage", "Manage products & stock", "catalog", "Create/edit products and variants, adjust stock, run categories."),
    ("reports.view", "View reports", "reports", "See revenue, best sellers, staff and payment breakdowns."),
    ("shifts.force_close", "Force-close a shift", "shifts", "Close another cashier's forgotten-open shift on a register."),
    ("settings.view", "View shop settings", "settings", "Read-only access to the Settings page: shop config, staff roster, registers."),
    ("settings.manage", "Manage shop settings", "settings", "Currency, tax, receipt and drawer-variance configuration."),
    ("staff.manage", "Manage staff", "staff", "Add staff, change roles, grant or revoke individual permissions."),
    ("registers.manage", "Manage registers", "registers", "Add the physical tills staff sell from."),
    ("shops.manage", "Manage shops", "shops", "Add new branches for the business."),
]

# Same defaults as the old hardcoded role checks: owner had every gate,
# manager had everything except settings/staff/registers/shops, cashier had none.
# Cashiers don't get settings.view either — a cashier's staff roster (names,
# emails, roles) and shop config aren't things they need to browse.
ROLE_DEFAULTS: dict[UserRole, list[str]] = {
    UserRole.OWNER: [code for code, *_ in PERMISSIONS],
    UserRole.MANAGER: ["sales.refund", "catalog.manage", "reports.view", "shifts.force_close", "settings.view"],
    UserRole.CASHIER: [],
}


async def seed_permissions(db) -> None:
    """Idempotent: safe to call on every run, including without --reset."""
    existing = {
        p.code: p for p in (await db.execute(select(Permission))).scalars().all()
    }
    for code, name, module, description in PERMISSIONS:
        if code not in existing:
            permission = Permission(code=code, name=name, module=module, description=description)
            db.add(permission)
            await db.flush()
            existing[code] = permission

    role_rows = {
        (rp.role, rp.permission_id)
        for rp in (await db.execute(select(RolePermission))).scalars().all()
    }
    for role, codes in ROLE_DEFAULTS.items():
        for code in codes:
            permission = existing[code]
            if (role, permission.id) not in role_rows:
                db.add(RolePermission(role=role, permission_id=permission.id))

    await db.flush()

# (label, price in major units, [(variant label, stock)])
LUNA_CATALOG = [
    ("Dresses", [
        ("Linen Midi Dress", 68.00, [("S / Sage", 12), ("M / Sage", 8), ("M / Ivory", 5), ("L / Ivory", 3)]),
        ("Wrap Floral Dress", 54.00, [("S / Blush", 6), ("M / Blush", 9), ("L / Blush", 4)]),
    ]),
    ("Denim", [
        ("High-Rise Straight Jeans", 89.00, [("26 / Mid", 7), ("28 / Mid", 11), ("30 / Mid", 6), ("28 / Black", 5)]),
        ("Cropped Denim Jacket", 72.00, [("S / Light", 4), ("M / Light", 3), ("M / Black", 0)]),
    ]),
    ("Accessories", [
        ("Woven Straw Tote", 42.00, [("Natural", 15), ("Black Trim", 9)]),
        ("Silk Blend Scarf", 26.00, [("Terracotta", 20), ("Navy Paisley", 14)]),
    ]),
]

NAIROBI_CATALOG = [
    ("Kitenge", [
        ("Kitenge Wrap Skirt", 3500.00, [("S", 10), ("M", 12), ("L", 6)]),
        ("Ankara Shirt", 2800.00, [("M", 8), ("L", 5)]),
    ]),
    ("Bags", [
        ("Sisal Market Basket", 1800.00, [("Large", 14), ("Small", 20)]),
    ]),
]


async def reset_schema() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.exec_driver_sql("DROP TABLE IF EXISTS alembic_version")
    print("dropped all tables")


def create_schema() -> None:
    """Bring the schema up to date via Alembic migrations, not create_all —
    the migration history is the single source of truth for schema shape."""
    subprocess.run([sys.executable, "-m", "alembic", "upgrade", "head"], check=True, cwd=Path(__file__).parent)
    print("schema ready")


async def seed_tenant(
    db,
    *,
    name: str,
    slug: str,
    currency_code: str,
    currency_symbol: str,
    currency_decimals: int,
    tax_rate_bp: int,
    receipt_prefix: str,
    catalog: list,
    staff: list[tuple[str, str, UserRole]],
    minor_factor: int,
) -> tuple[Tenant, Shop]:
    """Creates the tenant plus its one default shop. Multiple shops per
    tenant are added later, from Settings — this just gives every demo
    tenant somewhere to sell from out of the box."""
    tenant = await db.scalar(select(Tenant).where(Tenant.slug == slug))
    if tenant is None:
        tenant = Tenant(name=name, slug=slug)
        db.add(tenant)
        await db.flush()
        print(f"created tenant {name}")

    shop = await db.scalar(select(Shop).where(Shop.tenant_id == tenant.id))
    if shop is None:
        shop = Shop(
            tenant_id=tenant.id,
            name=name,
            slug="main",
            currency_code=currency_code,
            currency_symbol=currency_symbol,
            currency_decimals=currency_decimals,
            tax_rate_bp=tax_rate_bp,
            receipt_prefix=receipt_prefix,
            receipt_footer="Thank you! Returns accepted within 14 days with receipt.",
            timezone="UTC",
        )
        db.add(shop)
        await db.flush()
        print(f"created shop {name} ({currency_code})")

    for full_name, email, role in staff:
        if not await db.scalar(select(User).where(User.email == email)):
            db.add(
                User(
                    tenant_id=tenant.id,
                    shop_id=shop.id,
                    email=email,
                    full_name=full_name,
                    password_hash=hash_password("password123"),
                    role=role,
                )
            )
    await db.flush()

    if not await db.scalar(select(Register).where(Register.shop_id == shop.id)):
        db.add(Register(tenant_id=tenant.id, shop_id=shop.id, name="Front Counter"))
        await db.flush()

    if await db.scalar(select(func.count(Product.id)).where(Product.tenant_id == tenant.id)):
        return tenant, shop  # catalog already seeded

    for cat_name, products in catalog:
        category = Category(tenant_id=tenant.id, name=cat_name)
        db.add(category)
        await db.flush()

        for prod_name, price, variants in products:
            product = Product(
                tenant_id=tenant.id,
                category_id=category.id,
                name=prod_name,
                price_minor=int(round(price * minor_factor)),
            )
            db.add(product)
            await db.flush()

            for label, stock in variants:
                sku = f"{prod_name[:3].upper()}-{label.replace(' / ', '').replace(' ', '')[:8].upper()}"
                variant = ProductVariant(
                    tenant_id=tenant.id,
                    product_id=product.id,
                    label=label,
                    sku=sku,
                )
                db.add(variant)
                await db.flush()
                # The seeded shop carries every seeded product from the start
                # (including intentionally 0-stock ones, to demo "out of
                # stock"/"needs reorder") — a second shop added later would not
                # get this, per the explicit-carry model.
                shop_stock = ShopVariantStock(
                    shop_id=shop.id, variant_id=variant.id, reorder_point=5, stock_qty=0
                )
                db.add(shop_stock)
                await db.flush()
                if stock:
                    await record_movement(
                        db,
                        stock=shop_stock,
                        tenant_id=tenant.id,
                        mtype=MovementType.RESTOCK,
                        qty_delta=stock,
                        note="Opening stock",
                    )
    await db.flush()
    return tenant, shop


async def seed_customers(db, tenant: Tenant, names: list[tuple[str, str]]) -> None:
    for name, phone in names:
        if not await db.scalar(
            select(Customer).where(Customer.tenant_id == tenant.id, Customer.name == name)
        ):
            db.add(Customer(tenant_id=tenant.id, name=name, phone=phone))
    await db.flush()


async def seed_sales_history(db, tenant: Tenant, shop: Shop, *, days: int = 28) -> None:
    """Backdated sales so reports have real shape on first load."""
    if await db.scalar(select(func.count(Sale.id)).where(Sale.tenant_id == tenant.id)):
        return

    register = await db.scalar(select(Register).where(Register.shop_id == shop.id))
    users = list(
        (await db.execute(select(User).where(User.tenant_id == tenant.id))).scalars().all()
    )
    shop_stocks = list(
        (
            await db.execute(
                select(ShopVariantStock).where(
                    ShopVariantStock.shop_id == shop.id, ShopVariantStock.stock_qty > 0
                )
            )
        )
        .scalars()
        .all()
    )
    stock_by_variant_id = {s.variant_id: s for s in shop_stocks}
    variants = list(
        (
            await db.execute(
                select(ProductVariant).where(ProductVariant.id.in_(stock_by_variant_id))
            )
        )
        .scalars()
        .all()
    )
    customers = list(
        (await db.execute(select(Customer).where(Customer.tenant_id == tenant.id)))
        .scalars()
        .all()
    )
    if not (register and users and variants):
        return

    prices: dict[int, int] = {}
    for v in variants:
        await db.refresh(v, ["product"])
        prices[v.id] = v.effective_price_minor

    sequence = 0
    rng = random.Random(1337)

    for days_ago in range(days, -1, -1):
        day = datetime.now(UTC) - timedelta(days=days_ago)
        # Kept modest relative to opening stock — since stock never goes
        # negative anymore, too high a volume would deplete every variant to
        # zero well before the window ends, leaving nothing left to demo.
        n_sales = rng.randint(1, 3) if day.weekday() >= 5 else rng.randint(0, 2)
        if not n_sales:
            continue

        shift = Shift(
            tenant_id=tenant.id,
            shop_id=shop.id,
            register_id=register.id,
            user_id=rng.choice(users).id,
            opened_at=day.replace(hour=9, minute=0),
            closed_at=day.replace(hour=18, minute=30),
            opening_float_minor=15000,
            status=ShiftStatus.CLOSED,
        )
        db.add(shift)
        await db.flush()

        for _ in range(n_sales):
            # Stock genuinely depletes as history accumulates — only sell
            # what's still on hand, same rule checkout itself now enforces.
            available = [v for v in variants if stock_by_variant_id[v.id].stock_qty > 0]
            if not available:
                break
            chosen = rng.sample(available, rng.randint(1, min(3, len(available))))
            lines = [
                (prices[v.id], min(rng.randint(1, 2), stock_by_variant_id[v.id].stock_qty), None, None)
                for v in chosen
            ]
            totals = calculate(priced_lines=lines, tax_rate_bp=shop.tax_rate_bp)

            method = PaymentMethod.CARD if rng.random() < 0.6 else PaymentMethod.CASH
            sequence += 1
            seller = rng.choice(users)

            sale = Sale(
                tenant_id=tenant.id,
                shop_id=shop.id,
                shift_id=shift.id,
                user_id=seller.id,
                customer_id=rng.choice(customers).id if customers and rng.random() < 0.35 else None,
                receipt_number=f"{shop.receipt_prefix}-{day.strftime('%Y%m%d')}-{sequence:04d}",
                subtotal_minor=totals.subtotal_minor,
                line_discount_minor=totals.line_discount_minor,
                sale_discount_minor=totals.sale_discount_minor,
                tax_rate_bp=shop.tax_rate_bp,
                tax_minor=totals.tax_minor,
                total_minor=totals.total_minor,
                payment_method=method,
                amount_tendered_minor=totals.total_minor if method == PaymentMethod.CASH else None,
                change_minor=0,
                created_at=day.replace(hour=rng.randint(10, 18), minute=rng.randint(0, 59)),
            )
            db.add(sale)
            await db.flush()

            for (variant, (unit_price, qty, _dt, _dv)), line in zip(
                zip(chosen, lines, strict=True), totals.lines, strict=True
            ):
                db.add(
                    SaleItem(
                        sale_id=sale.id,
                        variant_id=variant.id,
                        product_name=variant.product.name,
                        variant_label=variant.label,
                        sku=variant.sku,
                        unit_price_minor=unit_price,
                        quantity=qty,
                        discount_minor=line.discount_minor,
                        line_total_minor=line.line_total_minor,
                    )
                )
                await record_movement(
                    db,
                    stock=stock_by_variant_id[variant.id],
                    tenant_id=tenant.id,
                    mtype=MovementType.SALE,
                    qty_delta=-qty,
                    sale_id=sale.id,
                    user_id=seller.id,
                )
    await db.flush()


async def main() -> None:
    if "--reset" in sys.argv:
        await reset_schema()
    create_schema()

    async with AsyncSessionLocal() as db:
        await seed_permissions(db)
        await db.commit()

    async with AsyncSessionLocal() as db:
        luna, luna_shop = await seed_tenant(
            db,
            name="Luna Boutique",
            slug="luna",
            currency_code="USD",
            currency_symbol="$",
            currency_decimals=2,
            tax_rate_bp=825,
            receipt_prefix="LUNA",
            catalog=LUNA_CATALOG,
            staff=[
                ("Ava Owner", "owner@lunaboutique.com", UserRole.OWNER),
                ("Mike Manager", "manager@lunaboutique.com", UserRole.MANAGER),
                ("Sarah Cashier", "cashier@lunaboutique.com", UserRole.CASHIER),
            ],
            minor_factor=100,
        )
        await seed_customers(
            db, luna, [("Priya Patel", "555-0101"), ("Jordan Lee", "555-0102"), ("Sam Rivera", "555-0103")]
        )
        await seed_sales_history(db, luna, luna_shop)

        # A second tenant, different currency — proves tenant isolation and
        # that currency really is a per-shop parameter.
        nairobi, nairobi_shop = await seed_tenant(
            db,
            name="Nairobi Threads",
            slug="nairobi",
            currency_code="KES",
            currency_symbol="KSh",
            currency_decimals=2,
            tax_rate_bp=1600,
            receipt_prefix="NRB",
            catalog=NAIROBI_CATALOG,
            staff=[
                ("Wanjiku Owner", "owner@nairobithreads.com", UserRole.OWNER),
                ("Otieno Cashier", "cashier@nairobithreads.com", UserRole.CASHIER),
            ],
            minor_factor=100,
        )
        await seed_customers(db, nairobi, [("Achieng A.", "0700-000001")])
        await seed_sales_history(db, nairobi, nairobi_shop, days=14)

        await db.commit()

    async with AsyncSessionLocal() as db:
        for slug in ("luna", "nairobi"):
            t = await db.scalar(select(Tenant).where(Tenant.slug == slug))
            s = await db.scalar(select(Shop).where(Shop.tenant_id == t.id))
            sales = await db.scalar(select(func.count(Sale.id)).where(Sale.tenant_id == t.id))
            products = await db.scalar(
                select(func.count(Product.id)).where(Product.tenant_id == t.id)
            )
            revenue = await db.scalar(
                select(func.coalesce(func.sum(Sale.total_minor), 0)).where(Sale.tenant_id == t.id)
            )
            print(
                f"  {t.name:18} {s.currency_code}  products={products:3}  sales={sales:3}  "
                f"revenue={s.currency_symbol}{revenue / 10 ** s.currency_decimals:,.2f}"
            )

    print("\nLogins (password123):")
    print("  owner@lunaboutique.com / manager@lunaboutique.com / cashier@lunaboutique.com   -> Luna Boutique (USD)")
    print("  owner@nairobithreads.com / cashier@nairobithreads.com                 -> Nairobi Threads (KES)")

    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
