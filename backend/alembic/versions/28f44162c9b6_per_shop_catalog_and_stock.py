"""per shop catalog and stock

Revision ID: 28f44162c9b6
Revises: d2daef2adc09
Create Date: 2026-08-05 10:36:17.034373

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '28f44162c9b6'
down_revision: Union[str, Sequence[str], None] = 'd2daef2adc09'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'shop_variant_stock',
        sa.Column('shop_id', sa.Integer(), nullable=False),
        sa.Column('variant_id', sa.Integer(), nullable=False),
        sa.Column('stock_qty', sa.Integer(), nullable=False),
        sa.Column('reorder_point', sa.Integer(), nullable=False),
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('stock_qty >= 0', name='ck_shop_variant_stock_nonneg'),
        sa.ForeignKeyConstraint(['shop_id'], ['shops.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['variant_id'], ['product_variants.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('shop_id', 'variant_id', name='uq_shop_variant'),
    )
    op.create_index(op.f('ix_shop_variant_stock_shop_id'), 'shop_variant_stock', ['shop_id'], unique=False)
    op.create_index(op.f('ix_shop_variant_stock_variant_id'), 'shop_variant_stock', ['variant_id'], unique=False)

    # --- inventory_movements gains shop_id -----------------------------------
    op.add_column('inventory_movements', sa.Column('shop_id', sa.Integer(), nullable=True))

    # A movement tied to a sale inherits that sale's shop exactly. A movement
    # with no sale (a manual restock/adjustment) has no shop recorded
    # anywhere else, so it's attributed to the tenant's earliest shop — the
    # same "lowest id" heuristic already used in 3a106389bf56 for exactly this
    # kind of retroactive assignment. Low risk: at migration time the two
    # seeded tenants have 13 and 12 total stock units between them.
    op.execute(
        """
        UPDATE inventory_movements im
        SET shop_id = s.shop_id
        FROM sales s
        WHERE im.sale_id = s.id
        """
    )
    op.execute(
        """
        UPDATE inventory_movements im
        SET shop_id = (
            SELECT sh.id FROM shops sh
            WHERE sh.tenant_id = im.tenant_id
            ORDER BY sh.id
            LIMIT 1
        )
        WHERE im.sale_id IS NULL
        """
    )
    op.alter_column('inventory_movements', 'shop_id', nullable=False)
    op.create_index(op.f('ix_inventory_movements_shop_id'), 'inventory_movements', ['shop_id'], unique=False)
    op.create_foreign_key(None, 'inventory_movements', 'shops', ['shop_id'], ['id'], ondelete='RESTRICT')

    # --- backfill shop_variant_stock ------------------------------------------
    # Every tenant's earliest-created shop (the original Phase-2 "main" shop)
    # inherits its variants' current stock/reorder numbers exactly, so nothing
    # regresses for whichever shop was already using them. Every other
    # existing shop (e.g. one added later by hand) intentionally gets no rows
    # at all — carrying nothing is the new correct default; the tenant adds
    # products to it explicitly from here on.
    op.execute(
        """
        INSERT INTO shop_variant_stock (shop_id, variant_id, stock_qty, reorder_point, created_at, updated_at)
        SELECT
            (SELECT sh.id FROM shops sh WHERE sh.tenant_id = pv.tenant_id ORDER BY sh.id LIMIT 1),
            pv.id,
            pv.stock_qty,
            pv.reorder_point,
            now(),
            now()
        FROM product_variants pv
        """
    )

    op.drop_constraint('ck_variants_stock_nonneg', 'product_variants', type_='check')
    op.drop_column('product_variants', 'stock_qty')
    op.drop_column('product_variants', 'reorder_point')


def downgrade() -> None:
    # Lossy for any tenant with more than one shop carrying a variant: this
    # collapses per-shop stock back into one tenant-wide number by summing
    # quantity across every shop and taking the highest reorder point, which
    # cannot losslessly reconstruct numbers that have since diverged per shop.
    op.add_column('product_variants', sa.Column('stock_qty', sa.Integer(), nullable=True))
    op.add_column('product_variants', sa.Column('reorder_point', sa.Integer(), nullable=True))
    op.execute(
        """
        UPDATE product_variants pv
        SET stock_qty = COALESCE(
                (SELECT SUM(svs.stock_qty) FROM shop_variant_stock svs WHERE svs.variant_id = pv.id), 0
            ),
            reorder_point = COALESCE(
                (SELECT MAX(svs.reorder_point) FROM shop_variant_stock svs WHERE svs.variant_id = pv.id), 0
            )
        """
    )
    op.alter_column('product_variants', 'stock_qty', nullable=False)
    op.alter_column('product_variants', 'reorder_point', nullable=False)
    op.create_check_constraint('ck_variants_stock_nonneg', 'product_variants', 'stock_qty >= 0')

    op.drop_constraint(None, 'inventory_movements', type_='foreignkey')
    op.drop_index(op.f('ix_inventory_movements_shop_id'), table_name='inventory_movements')
    op.drop_column('inventory_movements', 'shop_id')

    op.drop_index(op.f('ix_shop_variant_stock_variant_id'), table_name='shop_variant_stock')
    op.drop_index(op.f('ix_shop_variant_stock_shop_id'), table_name='shop_variant_stock')
    op.drop_table('shop_variant_stock')
