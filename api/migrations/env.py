from alembic import context

from wanger import models  # noqa: F401  (registers the tables)
from wanger.db import Base, get_engine

target = Base.metadata

if context.is_offline_mode():
    context.configure(url=str(get_engine().url), target_metadata=target, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    with get_engine().connect() as conn:
        context.configure(
            connection=conn,
            target_metadata=target,
            compare_type=True,
            render_as_batch=conn.dialect.name == "sqlite",
        )
        with context.begin_transaction():
            context.run_migrations()
