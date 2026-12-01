"""Подключение к Postgres ICE (read/write одной кассы с ботом)."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator
from urllib.parse import urlparse

from django.conf import settings

from tutoring.services import TutoringError


def ice_configured() -> bool:
    return bool((getattr(settings, "ICE_DATABASE_URL", "") or "").strip())


def _dsn() -> str:
    raw = (getattr(settings, "ICE_DATABASE_URL", "") or "").strip()
    if not raw:
        raise TutoringError(
            "Кабинет бота не подключён (ICE_DATABASE_URL).", 503
        )
    # Django/psycopg2 не понимают sqlalchemy async-схему.
    return raw.replace("postgresql+asyncpg://", "postgresql://").replace(
        "postgres+asyncpg://", "postgresql://"
    )


@contextmanager
def ice_cursor(*, read_only: bool = False) -> Iterator:
    import psycopg2
    import psycopg2.extras

    try:
        options = {"connect_timeout": 3} if read_only else {}
        conn = psycopg2.connect(_dsn(), **options)
    except Exception as exc:  # noqa: BLE001 — сеть/DSN
        raise TutoringError(
            "Не удалось подключиться к базе бота.", 503
        ) from exc
    try:
        if read_only:
            conn.set_session(readonly=True, isolation_level="REPEATABLE READ")
        with conn:
            with conn.cursor(
                cursor_factory=psycopg2.extras.RealDictCursor
            ) as cur:
                if read_only:
                    cur.execute("SET LOCAL statement_timeout = '3s'")
                yield cur
    finally:
        conn.close()


def ice_host_hint() -> str:
    raw = (getattr(settings, "ICE_DATABASE_URL", "") or "").strip()
    if not raw:
        return ""
    try:
        return urlparse(_dsn()).hostname or ""
    except Exception:  # noqa: BLE001
        return ""
