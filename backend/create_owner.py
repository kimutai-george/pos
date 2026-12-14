"""Create a real business and its owner account.

For a fresh database that should hold real data rather than the demo shops
from seed.py. Creates the permission catalog (if missing), one business with
one shop and one register, and the owner who signs in to run it. The schema
must already exist (alembic upgrade head).

    python create_owner.py --business "My Shop" --name "Jane Doe" \
        --email jane@example.com --currency-code KES --currency-symbol KSh

The password is never taken on the command line, where it would land in
shell history: it is read from the OWNER_PASSWORD environment variable, or
prompted for without echo when that is not set.
"""

import argparse
import asyncio
import getpass
import os
import re
import sys

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import AsyncSessionLocal
from app.models import Register, Shop, Tenant, User, UserRole
from seed import seed_permissions

MIN_PASSWORD_LENGTH = 10


def read_password() -> str:
    password = os.environ.get("OWNER_PASSWORD")
    if password is None:
        password = getpass.getpass("Owner password: ")
        if getpass.getpass("Repeat password: ") != password:
            sys.exit("Passwords do not match.")
    if len(password) < MIN_PASSWORD_LENGTH:
        sys.exit(f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    return password


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "business"


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--business", required=True, help="Business name; also names its first shop.")
    parser.add_argument("--name", required=True, help="The owner's full name.")
    parser.add_argument("--email", required=True, help="The email the owner signs in with.")
    parser.add_argument("--currency-code", default="USD")
    parser.add_argument("--currency-symbol", default="$")
    parser.add_argument("--currency-decimals", type=int, default=2)
    parser.add_argument("--tax-rate-bp", type=int, default=0, help="Tax in basis points (825 = 8.25%%).")
    parser.add_argument("--receipt-prefix", default="INV")
    args = parser.parse_args()

    email = args.email.strip().lower()
    slug = slugify(args.business)

    async with AsyncSessionLocal() as db:
        if await db.scalar(select(User).where(User.email == email)):
            sys.exit(f"An account with the email {email} already exists.")
        if await db.scalar(select(Tenant).where(Tenant.slug == slug)):
            sys.exit(f'A business called "{args.business}" already exists.')

        password = read_password()

        await seed_permissions(db)

        tenant = Tenant(name=args.business, slug=slug)
        db.add(tenant)
        await db.flush()

        shop = Shop(
            tenant_id=tenant.id,
            name=args.business,
            slug="main",
            currency_code=args.currency_code.upper(),
            currency_symbol=args.currency_symbol,
            currency_decimals=args.currency_decimals,
            tax_rate_bp=args.tax_rate_bp,
            receipt_prefix=args.receipt_prefix,
            timezone="UTC",
        )
        db.add(shop)
        await db.flush()

        db.add(
            User(
                tenant_id=tenant.id,
                shop_id=shop.id,
                email=email,
                full_name=args.name,
                password_hash=hash_password(password),
                role=UserRole.OWNER,
            )
        )
        db.add(Register(tenant_id=tenant.id, shop_id=shop.id, name="Front Counter"))
        await db.commit()

    print(f"Created {args.business} with owner {email}. Sign in with that email and the password you chose.")


if __name__ == "__main__":
    asyncio.run(main())
