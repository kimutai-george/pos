"""user shop assignment

Revision ID: 3a106389bf56
Revises: 2f432e1ab468
Create Date: 2026-08-04 10:29:09.163564

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '3a106389bf56'
down_revision: Union[str, Sequence[str], None] = '2f432e1ab468'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('users', sa.Column('shop_id', sa.Integer(), nullable=True))
    op.create_index(op.f('ix_users_shop_id'), 'users', ['shop_id'], unique=False)
    op.create_foreign_key(None, 'users', 'shops', ['shop_id'], ['id'], ondelete='SET NULL')

    # Backfill every existing user onto their tenant's lowest-id shop, so no
    # already-seeded cashier is left unassigned the moment this starts being
    # enforced. New tenants/shops created after this point assign explicitly.
    op.execute(
        """
        UPDATE users SET shop_id = (
            SELECT s.id FROM shops s
            WHERE s.tenant_id = users.tenant_id
            ORDER BY s.id
            LIMIT 1
        )
        """
    )


def downgrade() -> None:
    op.drop_constraint(None, 'users', type_='foreignkey')
    op.drop_index(op.f('ix_users_shop_id'), table_name='users')
    op.drop_column('users', 'shop_id')
