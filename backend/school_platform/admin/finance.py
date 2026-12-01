from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from urllib.parse import urlencode

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncWeek
from django.urls import reverse
from django.utils import formats, timezone
from school_platform.admin.dashboard import admin_url

from tutoring.ice.money import ice_pending_claims
from tutoring.ice.stats import ice_period_stats
from tutoring.models import LedgerEntry, PaymentClaim, TutoringLesson

DETAIL_LIMIT = 12
MODES = {"week": "Неделя", "month": "Месяц", "year": "Год"}


@dataclass(frozen=True)
class FinancePeriod:
    mode: str
    offset: int
    start: date
    end: date
    group: str

    @classmethod
    def from_query(cls, query, today, *, ice):
        mode = query.get("period", "month")
        if not ice or mode not in MODES:
            mode = "month"
        try:
            offset = max(-120, min(0, int(query.get("offset", "0"))))
        except (TypeError, ValueError):
            offset = 0
        legacy_month = query.get("month", "")
        if (
            mode == "month"
            and len(legacy_month) == 7
            and "offset" not in query
        ):
            try:
                legacy_start = date.fromisoformat(f"{legacy_month}-01")
            except ValueError:
                pass
            else:
                month_difference = (
                    (legacy_start.year - today.year) * 12
                    + legacy_start.month
                    - today.month
                )
                offset = max(-120, min(0, month_difference))

        if mode == "week":
            monday = today - timedelta(days=today.weekday())
            start = monday + timedelta(weeks=offset)
            return cls(mode, offset, start, start + timedelta(days=7), "day")
        if mode == "year":
            year = today.year + offset
            return cls(
                mode, offset, date(year, 1, 1), date(year + 1, 1, 1), "month"
            )

        year, month = divmod(today.year * 12 + today.month - 1 + offset, 12)
        start = date(year, month + 1, 1)
        end = date(year + 1, 1, 1) if month == 11 else date(year, month + 2, 1)
        return cls(mode, offset, start, end, "week")

    @property
    def label(self):
        if self.mode == "year":
            return str(self.start.year)
        if self.mode == "month":
            return formats.date_format(self.start, "F Y").capitalize()
        last = self.end - timedelta(days=1)
        return f"{formats.date_format(self.start, 'j E')} — {formats.date_format(last, 'j E Y')}"

    def controls(self, mentor_param, *, ice):
        def url(mode, offset):
            query = {"period": mode, "offset": offset}
            if mentor_param:
                query["mentor"] = mentor_param
            return f"{reverse('academy_admin_finance')}?{urlencode(query)}"

        modes = [
            {
                "label": label,
                "url": url(mode, 0),
                "selected": self.mode == mode,
            }
            for mode, label in MODES.items()
            if ice or mode == "month"
        ]
        return {
            "mode": self.mode,
            "offset": self.offset,
            "label": self.label,
            "modes": modes,
            "previous": (
                url(self.mode, self.offset - 1) if self.offset > -120 else None
            ),
            "next": (
                url(self.mode, self.offset + 1) if self.offset < 0 else None
            ),
        }


def _amount(value):
    rubles, kopecks = divmod(abs(value), 100)
    whole = f"{rubles:,}".replace(",", "\u202f")
    precise = f"{whole},{kopecks:02d}" if kopecks else whole
    return f"{'−' if value < 0 else ''}{precise}\u00a0₽"


def _local_data(teacher, period, tz):
    start = datetime.combine(period.start, time.min, tz)
    end = datetime.combine(period.end, time.min, tz)
    ledger = LedgerEntry.objects.filter(mentor=teacher)
    entries = ledger.filter(created_at__gte=start, created_at__lt=end)
    lessons = TutoringLesson.objects.filter(
        mentor=teacher, starts_at__gte=start, starts_at__lt=end
    )
    forecast = lessons.filter(
        status=TutoringLesson.Status.BOOKED, starts_at__gte=timezone.now()
    )
    totals = {
        "charged": Sum(
            "amount_kop", filter=Q(kind=LedgerEntry.Kind.CHARGE), default=0
        ),
        "received": Sum(
            "amount_kop", filter=Q(kind=LedgerEntry.Kind.PAYMENT), default=0
        ),
    }
    money_by_week = {
        row["week"].date(): row
        for row in entries.order_by()
        .annotate(week=TruncWeek("created_at", tzinfo=tz))
        .values("week")
        .annotate(**totals)
    }
    forecast_by_week = {
        label.date(): value
        for label, value in forecast.order_by()
        .annotate(week=TruncWeek("starts_at", tzinfo=tz))
        .values("week")
        .annotate(total=Sum("price_kop"))
        .values_list("week", "total")
    }
    buckets = []
    monday = period.start - timedelta(days=period.start.weekday())
    while monday < period.end:
        amounts = money_by_week.get(monday, {})
        buckets.append(
            {
                "period_start": monday.isoformat(),
                "charged_kop": -amounts.get("charged", 0),
                "received_kop": amounts.get("received", 0),
                "forecast_kop": forecast_by_week.get(monday, 0),
            }
        )
        monday += timedelta(weeks=1)
    counts = lessons.aggregate(
        completed_count=Count(
            "pk", filter=Q(status=TutoringLesson.Status.DONE)
        ),
        cancelled_count=Count(
            "pk", filter=Q(status=TutoringLesson.Status.CANCELLED)
        ),
        no_show_count=Count(
            "pk", filter=Q(status=TutoringLesson.Status.MISSED)
        ),
    )
    students = (
        entries.order_by()
        .values(
            "student_id",
            "student__first_name",
            "student__last_name",
            "student__email",
        )
        .annotate(**totals)
        .exclude(charged=0, received=0)
        .order_by("charged", "student_id")[:DETAIL_LIMIT]
    )
    debts = (
        ledger.order_by()
        .values(
            "student_id",
            "student__first_name",
            "student__last_name",
            "student__email",
        )
        .annotate(balance=Sum("amount_kop"))
        .filter(balance__lt=0)
        .order_by("balance", "student_id")[:DETAIL_LIMIT]
    )

    def name(row):
        return (
            " ".join(
                part
                for part in (
                    row["student__first_name"],
                    row["student__last_name"],
                )
                if part
            )
            or row["student__email"]
            or "Ученик"
        )

    keys = ("charged_kop", "received_kop", "forecast_kop")
    return {
        **counts,
        **{key: sum(bucket[key] for bucket in buckets) for key in keys},
        "buckets": buckets,
        "by_student": [
            {
                "display_name": name(row),
                "charged_kop": -row["charged"],
                "received_kop": row["received"],
            }
            for row in students
        ],
        "debtors": [
            {"display_name": name(row), "balance_kop": row["balance"]}
            for row in debts
        ],
    }


def _local_claims(teacher):
    claims = (
        PaymentClaim.objects.filter(
            mentor=teacher, status=PaymentClaim.Status.PENDING
        )
        .select_related("student")
        .order_by("-created_at", "-pk")
    )
    return [
        {
            "name": str(row.student),
            "amount": _amount(row.amount_kop),
            "url": admin_url(PaymentClaim, "change", row.pk),
        }
        for row in claims[:DETAIL_LIMIT]
    ]


def _chart(period, buckets, keys):
    labels = []
    for row in buckets:
        day = date.fromisoformat(row["period_start"])
        if period.group == "month":
            labels.append(formats.date_format(day, "b"))
        elif period.group == "day":
            labels.append(formats.date_format(day, "j E"))
        else:
            labels.append(formats.date_format(max(day, period.start), "j E"))
    series = [
        {
            "label": label,
            "color": color,
            "dashed": index == 2,
            "values": [row.get(key, 0) for row in buckets],
        }
        for index, (key, label, color) in enumerate(
            zip(
                keys,
                ("Начислено", "Получено", "Прогноз"),
                ("secondary", "primary", "forecast"),
            )
        )
    ]
    return {
        "labels": labels,
        "series": series,
        "rows": [
            (label, [_amount(row.get(key, 0)) for key in keys])
            for label, row in zip(labels, buckets)
        ],
        "money": True,
        "empty": not any(any(item["values"]) for item in series),
    }


def build_finance(teacher, period, tz, *, tutor_id=None):
    if tutor_id is None:
        stats = _local_data(teacher, period, tz)
        claims = _local_claims(teacher)
    else:
        stats = ice_period_stats(
            tutor_id=tutor_id,
            date_from=period.start.isoformat(),
            date_to=(period.end - timedelta(days=1)).isoformat(),
            group=period.group,
            include_tutor_share=True,
            detail_limit=DETAIL_LIMIT,
            tz=tz,
        )
        claims = [
            {
                "name": row["student"]["name"],
                "amount": _amount(row["amount_kop"]),
            }
            for row in ice_pending_claims(
                tutor_id=tutor_id, limit=DETAIL_LIMIT
            )
        ]

    gross_keys = ("charged_kop", "received_kop", "forecast_kop")
    has_share = "tutor_charged_kop" in stats
    keys = (
        tuple(f"tutor_{key}" for key in gross_keys)
        if has_share
        else gross_keys
    )
    charged, received, forecast = keys
    students = [
        {
            "name": row["display_name"],
            "charged": _amount(row[charged]),
            "received": _amount(row[received]),
        }
        for row in stats["by_student"]
    ]
    debts = [
        {
            "name": row["display_name"],
            "amount": _amount(abs(row["balance_kop"])),
        }
        for row in stats["debtors"]
    ]
    return {
        "has_share": has_share,
        "charged": _amount(stats[charged]),
        "received": _amount(stats[received]),
        "forecast": _amount(stats[forecast]),
        "gross_charged": _amount(stats["charged_kop"]),
        "gross_received": _amount(stats["received_kop"]),
        "completed": stats["completed_count"],
        "cancelled": stats["cancelled_count"],
        "no_show": stats["no_show_count"],
        "students": students,
        "debts": debts,
        "claims": claims,
        "chart": _chart(period, stats["buckets"], keys),
    }
