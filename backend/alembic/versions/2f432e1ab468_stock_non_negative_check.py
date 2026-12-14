"""stock non-negative check

Revision ID: 2f432e1ab468
Revises: 9ff14c80268c
Create Date: 2026-08-04 08:58:48.696223

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '2f432e1ab468'
down_revision: Union[str, Sequence[str], None] = '9ff14c80268c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_check_constraint(
        "ck_variants_stock_nonneg", "product_variants", "stock_qty >= 0"
    )


def downgrade() -> None:
    op.drop_constraint("ck_variants_stock_nonneg", "product_variants", type_="check")
