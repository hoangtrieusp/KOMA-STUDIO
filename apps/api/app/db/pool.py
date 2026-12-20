import asyncio
import logging

import asyncpg

logger = logging.getLogger(__name__)


async def init_pool(dsn: str) -> tuple[asyncpg.Pool | None, str | None]:
    try:
        pool = await asyncio.wait_for(
            asyncpg.create_pool(
                dsn=dsn,
                min_size=1,
                max_size=8,
                statement_cache_size=0,
                command_timeout=15,
                max_queries=50000,
                max_inactive_connection_lifetime=300,
                server_settings={
                    "application_name": "koma-api",
                    "timezone": "UTC",
                    "statement_timeout": "10000",
                    "lock_timeout": "3000",
                },
            ),
            timeout=5.0,
        )
        return pool, None
    except Exception as exc:
        logger.warning("DB pool init deferred/failed: %s", exc)
        return None, str(exc)
