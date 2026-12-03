"""Keep finished manuscript analysis batches across restarts."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "20261203_0014"
down_revision = "20261120_0013"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "import_checkpoints",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "owner_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("completed", sa.Integer(), nullable=False),
        sa.Column("progress", sa.JSON().with_variant(JSONB, "postgresql"), nullable=False),
    )


def downgrade():
    op.drop_table("import_checkpoints")
