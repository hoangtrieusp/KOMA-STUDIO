from __future__ import annotations

from collections.abc import Callable
from typing import Any


class _Transaction:
    async def __aenter__(self) -> None:
        return None

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: Any,
    ) -> bool:
        return False


class FakeConnection:
    def __init__(self, handler: Callable[[str, tuple[Any, ...]], Any]) -> None:
        self.handler = handler
        self.queries: list[tuple[str, tuple[Any, ...]]] = []

    def transaction(self) -> _Transaction:
        return _Transaction()

    async def fetch(self, query: str, *args: Any) -> list[Any]:
        normalized = tuple(args)
        self.queries.append((query, normalized))
        result = self.handler(query, normalized)
        if result is None:
            return []
        if isinstance(result, list):
            return result
        return [result]

    async def fetchrow(self, query: str, *args: Any) -> Any:
        normalized = tuple(args)
        self.queries.append((query, normalized))
        result = self.handler(query, normalized)
        if isinstance(result, list):
            return result[0] if result else None
        return result

    async def fetchval(self, query: str, *args: Any) -> Any:
        normalized = tuple(args)
        self.queries.append((query, normalized))
        return self.handler(query, normalized)

    async def execute(self, query: str, *args: Any) -> str:
        normalized = tuple(args)
        self.queries.append((query, normalized))
        self.handler(query, normalized)
        return "OK"


class _Acquire:
    def __init__(self, conn: FakeConnection) -> None:
        self.conn = conn

    async def __aenter__(self) -> FakeConnection:
        return self.conn

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: Any,
    ) -> bool:
        return False


class FakePool:
    def __init__(self, handler: Callable[[str, tuple[Any, ...]], Any]) -> None:
        self.user_row: dict[str, Any] | None = None
        self.conn = FakeConnection(self._handle)
        self.handler = handler

    def _handle(self, query: str, args: tuple[Any, ...]) -> Any:
        if "FROM public.users" in query and self.user_row is not None:
            return self.user_row
        return self.handler(query, args)

    def acquire(self) -> _Acquire:
        return _Acquire(self.conn)
