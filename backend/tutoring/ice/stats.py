"""Статистика репетитора из ICE — та же логика, что FinanceScreen в боте."""

from __future__ import annotations

from calendar import monthrange
from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.utils import timezone

from tutoring.ice.db import ice_cursor
from tutoring.services import TutoringError

CHARGE_KINDS = ("lesson_charge", "refund")


def _week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


def _month_start(day: date) -> date:
    return day.replace(day=1)


def _bucket_starts(date_from: date, date_to: date, group: str) -> list[date]:
    starts: list[date] = []
    if group in ("day", "week"):
        cursor = date_from if group == "day" else _week_start(date_from)
        step = timedelta(days=1 if group == "day" else 7)
        while cursor <= date_to:
            starts.append(cursor)
            if date_to - cursor < step:
                break
            cursor += step
    else:
        cursor = _month_start(date_from)
        while cursor <= date_to:
            starts.append(cursor)
            if cursor == _month_start(date_to):
                break
            year, month = cursor.year, cursor.month + 1
            if month > 12:
                year, month = year + 1, 1
            cursor = date(year, month, 1)
    return starts


def _parse_period(
    *,
    date_from: str,
    date_to: str,
    group: str,
    month: str,
    tz: ZoneInfo,
    allow_daily: bool = False,
) -> tuple[date, date, str]:
    group = (group or "week").strip().lower()
    if group not in ("week", "month") and not (allow_daily and group == "day"):
        raise TutoringError("group должен быть week или month.")

    if (date_from or "").strip() and (date_to or "").strip():
        try:
            start = date.fromisoformat(date_from.strip())
            end = date.fromisoformat(date_to.strip())
        except ValueError as exc:
            raise TutoringError("Даты в формате ГГГГ-ММ-ДД.") from exc
    else:
        text = (month or "").strip()
        local_now = timezone.now().astimezone(tz)
        if not text:
            year, mon = local_now.year, local_now.month
        else:
            try:
                year_text, mon_text = text.split("-", 1)
                year, mon = int(year_text), int(mon_text)
                if not 1 <= year <= date.max.year or not 1 <= mon <= 12:
                    raise ValueError
            except ValueError as exc:
                raise TutoringError("Месяц в формате ГГГГ-ММ.") from exc
        start = date(year, mon, 1)
        end = date(year, mon, monthrange(year, mon)[1])
        group = "week"

    if start > end or end == date.max or (end - start).days > 366:
        raise TutoringError("Выберите период не больше года.")
    return start, end, group


def ice_tutor_timezone(tutor_id: int) -> ZoneInfo:
    with ice_cursor(read_only=True) as cur:
        cur.execute("SELECT timezone FROM tutors WHERE id = %s", (tutor_id,))
        row = cur.fetchone()
    if row is None:
        raise TutoringError("Репетитор в боте не найден.", 404)
    name = (row.get("timezone") or "Europe/Moscow").strip()
    try:
        return ZoneInfo(name)
    except (ValueError, ZoneInfoNotFoundError):
        return ZoneInfo("Europe/Moscow")


def _supports_shares(cursor):
    cursor.execute(
        """
        SELECT EXISTS (
            SELECT 1 FROM pg_attribute
            WHERE attrelid = to_regclass('students')
              AND attname = 'tutor_share_pct' AND NOT attisdropped
        ) AS present
        """
    )
    return cursor.fetchone()["present"]


def ice_period_stats(
    *,
    tutor_id: int,
    date_from: str = "",
    date_to: str = "",
    group: str = "week",
    month: str = "",
    include_tutor_share: bool = False,
    detail_limit: int | None = None,
    tz: ZoneInfo | None = None,
) -> dict:
    tz = tz or ice_tutor_timezone(tutor_id)
    start, end, group = _parse_period(
        date_from=date_from,
        date_to=date_to,
        group=group,
        month=month,
        tz=tz,
        allow_daily=include_tutor_share,
    )
    period_start = datetime.combine(start, datetime.min.time(), tz).astimezone(
        dt_timezone.utc
    )
    period_end = datetime.combine(
        end + timedelta(days=1), datetime.min.time(), tz
    ).astimezone(dt_timezone.utc)
    params = {
        "tutor": tutor_id,
        "start": period_start,
        "end": period_end,
        "forecast_start": max(period_start, timezone.now()),
        "group": group,
        "tz": str(tz),
        "charges": list(CHARGE_KINDS),
        "limit": detail_limit,
    }

    with ice_cursor(read_only=True) as cur:
        shares = include_tutor_share and _supports_shares(cur)
        # Match ICE's integer division on each ledger entry and lesson.
        signed = (
            "le.amount_kop::bigint * s.tutor_share_pct / 100"
            if shares
            else "0"
        )
        price = (
            "l.price_kop::bigint * s.tutor_share_pct / 100" if shares else "0"
        )
        student_join = (
            "JOIN students s ON s.id = l.student_id AND s.tutor_id = l.tutor_id"
            if shares
            else ""
        )
        money_totals = f"""
            COALESCE(SUM(-le.amount_kop) FILTER (
                WHERE le.kind::text = ANY(%(charges)s)), 0) AS charged_kop,
            COALESCE(SUM(le.amount_kop) FILTER (
                WHERE le.kind::text = 'payment'), 0) AS received_kop,
            COALESCE(SUM(-({signed})) FILTER (
                WHERE le.kind::text = ANY(%(charges)s)), 0) AS tutor_charged_kop,
            COALESCE(SUM({signed}) FILTER (
                WHERE le.kind::text = 'payment'), 0) AS tutor_received_kop
        """
        cur.execute(
            f"""
            SELECT date_trunc(%(group)s, timezone(%(tz)s, le.occurred_at))::date
                     AS bucket, {money_totals}
            FROM ledger_entries le JOIN students s ON s.id = le.student_id
            WHERE s.tutor_id = %(tutor)s
              AND le.occurred_at >= %(start)s AND le.occurred_at < %(end)s
            GROUP BY 1
            """,
            params,
        )
        money_by_bucket = {row["bucket"]: row for row in cur.fetchall()}
        cur.execute(
            f"""
            SELECT date_trunc(%(group)s, timezone(%(tz)s, l.starts_at))::date
                     AS bucket,
                   SUM(l.price_kop) AS forecast_kop,
                   SUM({price}) AS tutor_forecast_kop
            FROM lessons l {student_join}
            WHERE l.tutor_id = %(tutor)s AND l.status::text = 'confirmed'
              AND l.starts_at >= %(forecast_start)s AND l.starts_at < %(end)s
            GROUP BY 1
            """,
            params,
        )
        forecast_by_bucket = {row["bucket"]: row for row in cur.fetchall()}
        cur.execute(
            """
            SELECT COUNT(*) FILTER (
                       WHERE l.status::text = 'completed') AS completed_count,
                   COUNT(*) FILTER (
                       WHERE l.status::text = 'no_show') AS no_show_count,
                   COUNT(*) FILTER (
                       WHERE l.status::text = 'cancelled'
                         AND NOT EXISTS (
                           SELECT 1 FROM lessons replacement
                           WHERE replacement.tutor_id = l.tutor_id
                             AND replacement.rescheduled_from_id = l.id
                         )
                   ) AS cancelled_count
            FROM lessons l
            WHERE l.tutor_id = %(tutor)s
              AND l.starts_at >= %(start)s AND l.starts_at < %(end)s
            """,
            params,
        )
        counts = dict(cur.fetchone())
        cur.execute(
            """
            SELECT s.id AS student_id, s.display_name, SUM(le.amount_kop) AS balance_kop
            FROM students s JOIN ledger_entries le ON le.student_id = s.id
            WHERE s.tutor_id = %(tutor)s
            GROUP BY s.id, s.display_name
            HAVING SUM(le.amount_kop) < 0
            ORDER BY balance_kop ASC, s.id
            LIMIT %(limit)s
            """,
            params,
        )
        debtors = [
            {
                "student_id": row["student_id"],
                "display_name": row["display_name"],
                "balance_kop": int(row["balance_kop"]),
                "student": {
                    "public_id": str(row["student_id"]),
                    "name": row["display_name"],
                },
            }
            for row in cur.fetchall()
        ]
        rank = "tutor_charged_kop" if shares else "charged_kop"
        cur.execute(
            f"""
            SELECT * FROM (
                SELECT s.id AS student_id, s.display_name, {money_totals}
                FROM students s JOIN ledger_entries le ON le.student_id = s.id
                WHERE s.tutor_id = %(tutor)s
                  AND le.occurred_at >= %(start)s AND le.occurred_at < %(end)s
                GROUP BY s.id, s.display_name
            ) AS student_totals
            WHERE charged_kop <> 0 OR received_kop <> 0
            ORDER BY {rank} DESC, student_id
            LIMIT %(limit)s
            """,
            params,
        )
        money_keys = ("charged_kop", "received_kop")
        forecast_keys = ("forecast_kop",)
        if shares:
            money_keys += ("tutor_charged_kop", "tutor_received_kop")
            forecast_keys += ("tutor_forecast_kop",)
        by_student = [
            {
                "student_id": row["student_id"],
                "display_name": row["display_name"],
                **{key: int(row[key]) for key in money_keys},
            }
            for row in cur.fetchall()
        ]

    buckets = [
        {
            "period_start": bucket.isoformat(),
            **{
                key: int(money_by_bucket.get(bucket, {}).get(key) or 0)
                for key in money_keys
            },
            **{
                key: int(forecast_by_bucket.get(bucket, {}).get(key) or 0)
                for key in forecast_keys
            },
        }
        for bucket in _bucket_starts(start, end, group)
    ]
    return {
        "source": "ice",
        "from": start.isoformat(),
        "to": end.isoformat(),
        "group": group,
        "month": f"{start.year:04d}-{start.month:02d}",
        **{
            key: sum(row[key] for row in buckets)
            for key in money_keys + forecast_keys
        },
        **counts,
        "buckets": buckets,
        "by_student": by_student,
        "debtors": debtors,
    }
