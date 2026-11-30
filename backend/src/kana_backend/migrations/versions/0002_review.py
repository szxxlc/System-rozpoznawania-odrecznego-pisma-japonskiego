"""review: samples.review column and the append-only review_events table

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("samples") as batch:
        batch.add_column(sa.Column("review", sa.JSON(none_as_null=True), nullable=True))
    op.create_table(
        "review_events",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("sample_id", sa.String(), sa.ForeignKey("samples.sample_id"), nullable=False),
        sa.Column("reviewer", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("review", sa.JSON(), nullable=False),
    )
    op.create_index("ix_review_events_sample_id", "review_events", ["sample_id"])


def downgrade() -> None:
    op.drop_table("review_events")
    with op.batch_alter_table("samples") as batch:
        batch.drop_column("review")
