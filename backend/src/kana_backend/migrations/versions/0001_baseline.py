"""baseline: the samples table as created before migrations were introduced

Revision ID: 0001
Revises:
"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "samples",
        sa.Column("sample_id", sa.String(), primary_key=True),
        sa.Column("writer_id", sa.String(), nullable=False),
        sa.Column("session_id", sa.String(), nullable=False),
        sa.Column("expected_class_id", sa.Integer(), nullable=False),
        sa.Column("mode", sa.String(), nullable=False),
        sa.Column("pointer_type", sa.String(), nullable=False),
        sa.Column("client_created_at", sa.String(), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("submission", sa.JSON(), nullable=False),
        sa.Column("inference", sa.JSON(none_as_null=True), nullable=True),
        sa.Column("feedback", sa.JSON(none_as_null=True), nullable=True),
    )
    op.create_index("ix_samples_writer_id", "samples", ["writer_id"])
    op.create_index("ix_samples_session_id", "samples", ["session_id"])
    op.create_index("ix_samples_expected_class_id", "samples", ["expected_class_id"])


def downgrade() -> None:
    op.drop_table("samples")
