from calendar import monthrange
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from urllib.parse import urlencode

from django.contrib.auth import get_user_model
from django.db import connection
from django.db.models import Count, F, Q, Subquery, Sum
from django.db.models.functions import TruncDate
from django.urls import reverse
from django.utils import formats, timezone
from exams.models import ExamAttempt

from communication.models import Conference, ConferenceLessonSummary, UserBoard
from communication.stats import format_duration_label
from content.models import Course
from education.models import Enrollment
from progress.models import CodeSubmission, UserLessonTheoryRead
from subscriptions.models import PLAN_CODE_PRO, Entitlement

User = get_user_model()
DASHBOARD_PERIODS = (7, 30, 90)
ACTIVITY_MODELS = (
    (UserLessonTheoryRead, "read_at"),
    (CodeSubmission, "submitted_at"),
    (ExamAttempt, "submitted_at"),
)


def can_view(user, model):
    opts = model._meta
    return any(
        user.has_perm(f"{opts.app_label}.{action}_{opts.model_name}")
        for action in ("view", "change")
    )


def can_view_activity(user):
    return can_view(user, User) and all(
        can_view(user, model) for model, _ in ACTIVITY_MODELS
    )


def can_view_finance(user):
    return user.is_superuser or (
        user.role in {"admin", "mentor"}
        and user.has_perm("tutoring.view_ledgerentry")
    )


def admin_url(model, action="changelist", pk=None, **filters):
    opts = model._meta
    url = reverse(
        f"admin:{opts.app_label}_{opts.model_name}_{action}",
        args=[pk] if pk is not None else None,
    )
    return f"{url}?{urlencode(filters)}" if filters else url


def dashboard_nav(user):
    from school_platform.admin.operations import (
        can_grant_pro,
        can_view_analytics,
    )

    links = [
        {
            "key": "overview",
            "label": "Обзор",
            "icon": "space_dashboard",
            "url": reverse("admin:index"),
        },
    ]
    for key, label, icon, model in (
        ("students", "Ученики", "group", User),
        ("courses", "Курсы", "auto_stories", Course),
        ("calls", "Созвоны", "video_call", Conference),
        ("access", "Доступы", "verified", Entitlement),
    ):
        if can_view(user, model):
            url = (
                admin_url(User, role__exact="student")
                if model is User
                else admin_url(model)
            )
            links.append(
                {"key": key, "label": label, "icon": icon, "url": url}
            )
    if can_view_finance(user):
        links.insert(
            3,
            {
                "key": "finance",
                "label": "Финансы",
                "icon": "account_balance_wallet",
                "url": reverse("academy_admin_finance"),
            },
        )
    if can_view_analytics(user):
        links.insert(
            1,
            {
                "key": "analytics",
                "label": "Аналитика",
                "icon": "monitoring",
                "url": reverse("academy_admin_analytics"),
            },
        )
    if can_grant_pro(user):
        links.append(
            {
                "key": "grant",
                "label": "Выдать Pro",
                "icon": "bolt",
                "url": reverse("academy_admin_pro_grant"),
            }
        )
    return links


@dataclass(frozen=True)
class DashboardPeriod:
    days: int
    start: datetime
    previous_start: datetime
    end: datetime
    month: str = ""

    @classmethod
    def from_request(cls, request):
        raw = request.GET.get("days")
        days = next(
            (days for days in DASHBOARD_PERIODS if raw == str(days)), 30
        )
        tz = timezone.get_current_timezone()
        month = request.GET.get("period", "")
        if not raw and len(month) == 7:
            try:
                date_from = date.fromisoformat(f"{month}-01")
            except ValueError:
                pass
            else:
                if 2 <= date_from.year < 9999:
                    days = monthrange(date_from.year, date_from.month)[1]
                    start = datetime.combine(date_from, time.min, tz)
                    return cls(
                        days,
                        start,
                        start - timedelta(days=days),
                        start + timedelta(days=days),
                        month,
                    )
        tomorrow = timezone.localdate() + timedelta(days=1)
        return cls(
            days,
            datetime.combine(tomorrow - timedelta(days=days), time.min, tz),
            datetime.combine(
                tomorrow - timedelta(days=2 * days), time.min, tz
            ),
            datetime.combine(tomorrow, time.min, tz),
        )

    @property
    def query(self):
        return f"period={self.month}" if self.month else f"days={self.days}"

    @property
    def label(self):
        first_day = self.start.date()
        last_day = self.end.date() - timedelta(days=1)
        date_format = "j E" if first_day.year == last_day.year else "j E Y"
        first = formats.date_format(first_day, date_format)
        last = formats.date_format(last_day, date_format)
        return f"{first} — {last}"

    def filters(self, field):
        return {
            f"{field}__gte": self.start.isoformat(),
            f"{field}__lt": self.end.isoformat(),
        }


def activity_events(start, end):
    return [
        model.objects.filter(
            user__role="student",
            **{f"{field}__gte": start, f"{field}__lt": end},
        ).order_by()
        for model, field in ACTIVITY_MODELS
    ]


def active_students(start, end):
    theory, code, exam = (
        events.values_list("user_id", flat=True)
        for events in activity_events(start, end)
    )
    return User.objects.filter(
        pk__in=Subquery(theory.union(code, exam, all=True))
    )


def _activity_by_day(period):
    theory, code, exam = (
        events.annotate(
            day=TruncDate(field, tzinfo=period.start.tzinfo)
        ).values_list("day", "user_id")
        for events, (_, field) in zip(
            activity_events(period.start, period.end), ACTIVITY_MODELS
        )
    )
    sql, params = theory.union(code, exam).query.sql_with_params()
    # UNION gives one row per student and day across all event sources.
    with connection.cursor() as cursor:
        cursor.execute(
            f"SELECT day, COUNT(*) FROM ({sql}) AS activity GROUP BY day",
            params,
        )
        return dict(cursor.fetchall())


def _chart(period, students, activity_available):
    registrations = dict(
        students.filter(**period.filters("date_joined"))
        .order_by()
        .annotate(day=TruncDate("date_joined", tzinfo=period.start.tzinfo))
        .values("day")
        .annotate(count=Count("pk"))
        .values_list("day", "count")
    )
    activity = _activity_by_day(period) if activity_available else {}
    labels = [
        (period.start.date() + timedelta(days=offset))
        for offset in range(period.days)
    ]
    series = []
    if activity_available:
        series.append(
            {
                "label": "Учились",
                "color": "primary",
                "values": [activity.get(day, 0) for day in labels],
            }
        )
    series.append(
        {
            "label": "Новые ученики",
            "color": "secondary",
            "values": [registrations.get(day, 0) for day in labels],
        }
    )
    labels = [formats.date_format(day, "j E") for day in labels]
    return {
        "labels": labels,
        "series": series,
        "rows": list(zip(labels, zip(*(item["values"] for item in series)))),
        "empty": not any(any(item["values"]) for item in series),
    }


def _comparison(query, field, period):
    result = query.filter(
        _range(field, period.previous_start, period.end)
    ).aggregate(
        current=Count("pk", filter=_range(field, period.start, period.end)),
        previous=Count(
            "pk", filter=_range(field, period.previous_start, period.start)
        ),
    )
    return result["current"], result["current"] - result["previous"]


def _range(field, start, end):
    return Q(**{f"{field}__gte": start, f"{field}__lt": end})


def _card(title, icon, value, url, *, delta=None, hint=""):
    return {
        "title": title,
        "icon": icon,
        "value": value,
        "url": url,
        "delta": f"{delta:+d}" if delta is not None else "",
        "hint": hint,
    }


def _attention(user, now, pro):
    items = []
    if can_view(user, Entitlement):
        deadline = now + timedelta(days=7)
        expiring = pro.filter(ends_at__lt=deadline)
        items.append(
            {
                "label": "Скоро истекает Pro",
                "note": "Доступы закончатся в ближайшие 7 дней.",
                "icon": "schedule",
                "tone": "amber",
                "count": expiring.count(),
                "url": admin_url(
                    Entitlement,
                    plan__code=PLAN_CODE_PRO,
                    plan__is_active=True,
                    starts_at__lte=now.isoformat(),
                    ends_at__gt=now.isoformat(),
                    ends_at__lt=deadline.isoformat(),
                    revoked_at__isnull=True,
                ),
                "rows": [
                    {
                        "label": str(row.user),
                        "detail": formats.date_format(
                            timezone.localtime(row.ends_at), "j E, H:i"
                        ),
                        "url": admin_url(Entitlement, "change", row.pk),
                    }
                    for row in expiring.select_related("user").order_by(
                        "ends_at"
                    )[:5]
                ],
            }
        )
    if can_view(user, ConferenceLessonSummary):
        failed = ConferenceLessonSummary.objects.filter(
            status=ConferenceLessonSummary.Status.FAILED
        )
        items.append(
            {
                "label": "Ошибки конспектов",
                "note": "Конспекты созвонов, которые не удалось подготовить.",
                "icon": "error",
                "tone": "rose",
                "count": failed.count(),
                "url": admin_url(
                    ConferenceLessonSummary, status__exact="failed"
                ),
                "rows": [
                    {
                        "label": f"Созвон · {formats.date_format(timezone.localtime(row.created_at), 'j E, H:i')}",
                        "detail": "Не удалось подготовить конспект",
                        "url": admin_url(
                            ConferenceLessonSummary, "change", row.pk
                        ),
                    }
                    for row in failed.order_by("-updated_at", "-pk")[:5]
                ],
            }
        )
    return items


def build_overview(user, period):
    now = timezone.now()
    students = User.objects.filter(role="student")
    activity_available = can_view_activity(user)
    user_visible = can_view(user, User)
    enrollments_visible = can_view(user, Enrollment)
    cards = []
    hero = None
    if activity_available:
        value = active_students(period.start, period.end).count()
        previous = active_students(period.previous_start, period.start).count()
        url = f"{reverse('academy_admin_activity')}?{period.query}"
        hero = _card(
            "Учились за период", "insights", value, url, delta=value - previous
        )
    if user_visible:
        value, delta = _comparison(students, "date_joined", period)
        cards.append(
            _card(
                "Новые ученики",
                "person_add",
                value,
                admin_url(
                    User,
                    role__exact="student",
                    **period.filters("date_joined"),
                ),
                delta=delta,
            )
        )

    enrollments = Enrollment.objects.filter(user__role="student")
    if enrollments_visible:
        completed = enrollments.filter(status=Enrollment.Status.COMPLETED)
        value, delta = _comparison(completed, "completed_at", period)
        cards.append(
            _card(
                "Завершения курсов",
                "task_alt",
                value,
                admin_url(
                    Enrollment,
                    status__exact=Enrollment.Status.COMPLETED,
                    user__role="student",
                    **period.filters("completed_at"),
                ),
                delta=delta,
            )
        )

    pro = Entitlement.objects.filter(
        plan__code=PLAN_CODE_PRO,
        plan__is_active=True,
        revoked_at__isnull=True,
        starts_at__lte=now,
        ends_at__gt=now,
    )
    if can_view(user, Entitlement):
        cards.append(
            _card(
                "Активные Pro",
                "verified",
                pro.values("user_id").distinct().count(),
                admin_url(
                    Entitlement,
                    plan__code=PLAN_CODE_PRO,
                    plan__is_active=True,
                    revoked_at__isnull=True,
                    starts_at__lte=now.isoformat(),
                    ends_at__gt=now.isoformat(),
                ),
                hint="Уникальные пользователи сейчас",
            )
        )
    if can_view(user, Conference):
        calls = Conference.objects.filter(**period.filters("created_at"))
        ended = Q(status=Conference.Status.COMPLETED)
        call_stats = calls.aggregate(
            total=Count("pk"),
            completed=Count("pk", filter=ended),
            duration=Sum(
                F("ended_at") - F("started_at"),
                filter=ended & Q(ended_at__gte=F("started_at")),
            ),
        )
        duration = call_stats["duration"]
        duration_label = format_duration_label(
            int(duration.total_seconds()) if duration else 0
        )
        cards.append(
            _card(
                "Созвоны",
                "video_call",
                call_stats["total"],
                admin_url(Conference, **period.filters("created_at")),
                hint=f"{call_stats['completed']} завершено · {duration_label}",
            )
        )

    courses = []
    if enrollments_visible and can_view(user, Course):
        courses = list(
            enrollments.filter(**period.filters("started_at"))
            .order_by()
            .values("course_id", "course__title")
            .annotate(count=Count("pk"))
            .order_by("-count", "course__title", "course_id")[:5]
        )
        for course in courses:
            course["url"] = admin_url(
                Enrollment,
                course__id__exact=course["course_id"],
                user__role="student",
                **period.filters("started_at"),
            )
            course["width"] = round(
                100 * course["count"] / courses[0]["count"]
            )

    quick = []
    for model, title, icon in (
        (Enrollment, "Записи на курсы", "how_to_reg"),
        (ExamAttempt, "Попытки контрольных", "assignment"),
        (CodeSubmission, "Отправки кода", "code"),
        (UserBoard, "Личные доски", "draw"),
    ):
        if can_view(user, model):
            quick.append(
                {"title": title, "icon": icon, "url": admin_url(model)}
            )

    return {
        "hero": hero,
        "cards": cards,
        "courses": courses,
        "quick": quick,
        "attention": _attention(user, now, pro),
        "show_courses": enrollments_visible and can_view(user, Course),
        "chart": (
            _chart(period, students, activity_available)
            if user_visible
            else None
        ),
    }
