"""Цифры главной админки из моделей академии.

Прогноз — сумма цен записанных занятий, не внешний бот.
Долю «сайт / бот» не считаем: связки нет.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from django.contrib.auth import get_user_model
from django.db.models import Count, Q, Sum
from django.urls import reverse
from django.utils import timezone

User = get_user_model()

MONTHS = (
    "",
    "январь",
    "февраль",
    "март",
    "апрель",
    "май",
    "июнь",
    "июль",
    "август",
    "сентябрь",
    "октябрь",
    "ноябрь",
    "декабрь",
)
MONTHS_GEN = (
    "",
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
)
MONTHS_TITLE = tuple(
    name[:1].upper() + name[1:] if name else "" for name in MONTHS
)
MONTHS_PREP = (
    "",
    "январе",
    "феврале",
    "марте",
    "апреле",
    "мае",
    "июне",
    "июле",
    "августе",
    "сентябре",
    "октябре",
    "ноябре",
    "декабре",
)


def display_name(user) -> str:
    if user is None:
        return "Без имени"
    name = f"{user.first_name} {user.last_name}".strip()
    return name or user.email or user.phone or "Без имени"


def initials(user) -> str:
    if user is None:
        return "—"
    parts = [user.first_name[:1], user.last_name[:1]]
    text = "".join(part for part in parts if part).upper()
    if text:
        return text
    source = user.email or user.phone or "?"
    return source[:2].upper()


def rubles(kop: int) -> str:
    whole = abs(int(kop or 0)) // 100
    text = f"{whole:,}".replace(",", " ")
    sign = "−" if int(kop or 0) < 0 else ""
    return f"{sign}{text} ₽"


def _month_start(year: int, month: int):
    tz = timezone.get_current_timezone()
    return timezone.make_aware(datetime(year, month, 1), tz)


def _next_month(start):
    if start.month == 12:
        return start.replace(year=start.year + 1, month=1)
    return start.replace(month=start.month + 1)


def _prev_month(start):
    if start.month == 1:
        return start.replace(year=start.year - 1, month=12)
    return start.replace(month=start.month - 1)


def resolve_period(raw: str | None, now=None):
    now = timezone.localtime(now or timezone.now())
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if raw and len(raw) == 7 and raw[4] == "-":
        year_text, month_text = raw.split("-", 1)
        if year_text.isdigit() and month_text.isdigit():
            year, month = int(year_text), int(month_text)
            if 2000 <= year <= 2100 and 1 <= month <= 12:
                start = _month_start(year, month)
    end = _next_month(start)
    prev = _prev_month(start)
    return start, end, prev, start


def _stamp(start) -> str:
    return f"{start.year:04d}-{start.month:02d}"


def _admin_url(view: str, start) -> str:
    return f"/admin/?view={view}&period={_stamp(start)}"


def _change_url(name: str, pk) -> str:
    return reverse(name, args=[pk])


def _weeks(start, end):
    cursor = start
    chunks = []
    while cursor < end:
        nxt = min(cursor + timedelta(days=7), end)
        chunks.append((cursor, nxt))
        cursor = nxt
    return chunks


def _week_label(start, end) -> str:
    last = timezone.localtime(end - timedelta(seconds=1))
    first = timezone.localtime(start)
    return f"{first.day}–{last.day}"


def _line(points):
    if not points:
        return ""
    head = f"M {points[0][0]:.1f} {points[0][1]:.1f}"
    if len(points) == 1:
        return head
    rest = " ".join(f"L {x:.1f} {y:.1f}" for x, y in points[1:])
    return f"{head} {rest}"


def _points(values, left, right, top, bottom):
    peak = max(values) if values else 0
    peak = peak or 1
    count = len(values)
    span = right - left
    height = bottom - top
    points = []
    for index, value in enumerate(values):
        if count == 1:
            x = (left + right) / 2
        else:
            x = left + span * index / (count - 1)
        y = bottom - (float(value) / peak) * height
        points.append((x, y))
    return points


def _chart(series, left=36, right=470, top=16, bottom=132):
    """series: list of (key, values) drawn on one vertical scale."""
    flat = [value for _, values in series for value in values]
    peak = max(flat) if flat else 0
    if peak <= 0:
        return {"show": False, "labels": [], "lines": []}
    lines = []
    ticks = []
    for key, values in series:
        count = len(values)
        span = right - left
        height = bottom - top
        shared = []
        for index, value in enumerate(values):
            if count == 1:
                x = (left + right) / 2
            else:
                x = left + span * index / (count - 1)
            y = bottom - (float(value) / peak) * height
            shared.append((x, y))
        lines.append(
            {
                "key": key,
                "d": _line(shared),
                "x": round(shared[-1][0], 1),
                "y": round(shared[-1][1], 1),
            }
        )
        if not ticks:
            ticks = [{"x": round(point[0], 1)} for point in shared]
    return {"show": True, "ticks": ticks, "lines": lines, "base": bottom}


def _dual_chart(left_values, right_values):
    """Two series, each on its own scale, so a small one stays visible."""
    if max(left_values or [0]) <= 0 and max(right_values or [0]) <= 0:
        return {"show": False, "labels": [], "lines": []}
    left_pts = _points(left_values, 28, 504, 18, 128)
    right_pts = _points(right_values, 28, 504, 18, 128)
    area = _line(left_pts) + (
        f" L {left_pts[-1][0]:.1f} 128 L {left_pts[0][0]:.1f} 128 Z"
        if left_pts
        else ""
    )
    return {
        "show": True,
        "labels": [],
        "activity": _line(left_pts),
        "area": area,
        "newcomers": _line(right_pts),
        "activity_dot": left_pts[-1] if left_pts else (0, 0),
        "new_dot": right_pts[-1] if right_pts else (0, 0),
        "xs": [round(point[0], 1) for point in left_pts],
    }


def _study_user_ids(start, end):
    from exams.models import ExamAttempt

    from communication.models import Conference
    from progress.models import (
        CodeSubmission,
        UserAnswerCheckBox,
        UserAnswerRadio,
        UserAnswerShort,
        UserLessonTheoryRead,
    )
    from tutoring.models import TutoringLesson

    ids = set()
    ids.update(
        UserLessonTheoryRead.objects.filter(
            read_at__gte=start, read_at__lt=end
        ).values_list("user_id", flat=True)
    )
    ids.update(
        UserAnswerRadio.objects.filter(
            created_at__gte=start, created_at__lt=end
        ).values_list("user_id", flat=True)
    )
    ids.update(
        UserAnswerCheckBox.objects.filter(
            created_at__gte=start, created_at__lt=end
        ).values_list("user_id", flat=True)
    )
    ids.update(
        UserAnswerShort.objects.filter(
            created_at__gte=start, created_at__lt=end
        ).values_list("user_id", flat=True)
    )
    ids.update(
        CodeSubmission.objects.filter(
            submitted_at__gte=start, submitted_at__lt=end
        ).values_list("user_id", flat=True)
    )
    ids.update(
        ExamAttempt.objects.filter(
            started_at__gte=start, started_at__lt=end
        ).values_list("user_id", flat=True)
    )
    ids.update(
        TutoringLesson.objects.filter(
            starts_at__gte=start,
            starts_at__lt=end,
            status=TutoringLesson.Status.DONE,
        ).values_list("student_id", flat=True)
    )
    ids.update(
        Conference.objects.filter(
            started_at__gte=start,
            started_at__lt=end,
            status__in=[
                Conference.Status.ACTIVE,
                Conference.Status.COMPLETED,
            ],
        ).values_list("guest_id", flat=True)
    )
    return ids


def _study_events(start, end) -> int:
    from exams.models import ExamAttempt

    from communication.models import Conference
    from progress.models import (
        CodeSubmission,
        UserAnswerCheckBox,
        UserAnswerRadio,
        UserAnswerShort,
        UserLessonTheoryRead,
    )
    from tutoring.models import TutoringLesson

    parts = [
        UserLessonTheoryRead.objects.filter(
            read_at__gte=start, read_at__lt=end
        ).count(),
        UserAnswerRadio.objects.filter(
            created_at__gte=start, created_at__lt=end
        ).count(),
        UserAnswerCheckBox.objects.filter(
            created_at__gte=start, created_at__lt=end
        ).count(),
        UserAnswerShort.objects.filter(
            created_at__gte=start, created_at__lt=end
        ).count(),
        CodeSubmission.objects.filter(
            submitted_at__gte=start, submitted_at__lt=end
        ).count(),
        ExamAttempt.objects.filter(
            started_at__gte=start, started_at__lt=end
        ).count(),
        TutoringLesson.objects.filter(
            starts_at__gte=start,
            starts_at__lt=end,
            status=TutoringLesson.Status.DONE,
        ).count(),
        Conference.objects.filter(
            started_at__gte=start,
            started_at__lt=end,
            status__in=[
                Conference.Status.ACTIVE,
                Conference.Status.COMPLETED,
            ],
        ).count(),
    ]
    return sum(parts)


def _new_students(start, end) -> int:
    return User.objects.filter(
        role="student", date_joined__gte=start, date_joined__lt=end
    ).count()


def _when(moment) -> str:
    local = timezone.localtime(moment)
    return f"{local.day} {MONTHS_GEN[local.month]}"


def _item(**kwargs):
    return kwargs


def _attention(start, end, now):
    from communication.models import ConferenceLessonSummary
    from progress.models import CodeSubmission
    from tutoring.models import LedgerEntry, PaymentClaim, TutoringLesson

    items = []

    summaries = (
        ConferenceLessonSummary.objects.select_related(
            "conference__guest", "conference__mentor"
        )
        .filter(
            status__in=[
                ConferenceLessonSummary.Status.FAILED,
                ConferenceLessonSummary.Status.PENDING,
            ]
        )
        .order_by("-updated_at")[:4]
    )
    for row in summaries:
        guest = row.conference.guest
        failed = row.status == ConferenceLessonSummary.Status.FAILED
        items.append(
            _item(
                id=f"summary-{row.pk}",
                reason=(
                    "Конспект не собрался"
                    if failed
                    else "Конспект ещё готовится"
                ),
                who=display_name(guest),
                when=_when(row.updated_at),
                status="amber",
                status_label="Ждёт",
                title=(
                    "Конспект не собрался"
                    if failed
                    else "Конспект ещё готовится"
                ),
                initials=initials(guest),
                sub="созвон",
                facts=[
                    ("Когда", _when(row.conference.created_at)),
                    ("Ученик", display_name(guest)),
                    ("Преподаватель", display_name(row.conference.mentor)),
                    (
                        "Статус",
                        "ошибка" if failed else "готовится",
                    ),
                ],
                note=(
                    row.error_message
                    or "Запись есть, короткий текст урока ещё не готов."
                ),
                action_label="К форме конспекта",
                action_url=_change_url(
                    "admin:communication_conferencelessonsummary_change",
                    row.pk,
                ),
                hint="Откроет уже существующую форму конспекта.",
            )
        )

    lessons = (
        TutoringLesson.objects.select_related("student", "mentor")
        .filter(status=TutoringLesson.Status.BOOKED, starts_at__lt=now)
        .order_by("starts_at")[:4]
    )
    for lesson in lessons:
        items.append(
            _item(
                id=f"lesson-{lesson.pk}",
                reason="Урок без отметки",
                who=display_name(lesson.student),
                when=_when(lesson.starts_at),
                status="amber",
                status_label="Ждёт",
                title="Урок без отметки",
                initials=initials(lesson.student),
                sub="занятие прошло, отметки нет",
                facts=[
                    ("Когда", _when(lesson.starts_at)),
                    ("Ученик", display_name(lesson.student)),
                    ("Преподаватель", display_name(lesson.mentor)),
                    ("Цена", rubles(lesson.price_kop)),
                ],
                note="Время занятия уже прошло, в журнале всё ещё «записан».",
                action_label="К форме занятия",
                action_url=_change_url(
                    "admin:tutoring_tutoringlesson_change", lesson.pk
                ),
                hint="Откроет уже существующую форму занятия.",
            )
        )

    claims = (
        PaymentClaim.objects.select_related("student", "mentor")
        .filter(status=PaymentClaim.Status.PENDING)
        .order_by("-created_at")[:4]
    )
    for claim in claims:
        items.append(
            _item(
                id=f"claim-{claim.pk}",
                reason=f"Заявка {rubles(claim.amount_kop)}",
                who=display_name(claim.student),
                when=_when(claim.created_at),
                status="amber",
                status_label="Ждёт",
                title="Заявка «я оплатил»",
                initials=initials(claim.student),
                sub="ждёт решения",
                facts=[
                    ("Сумма", rubles(claim.amount_kop)),
                    ("Ученик", display_name(claim.student)),
                    ("Преподаватель", display_name(claim.mentor)),
                    ("Когда", _when(claim.created_at)),
                ],
                note="Ученик написал, что оплатил. Решение ещё не отмечено.",
                action_label="К форме оплаты",
                action_url=_change_url(
                    "admin:tutoring_paymentclaim_change", claim.pk
                ),
                hint="Откроет уже существующую форму заявки.",
            )
        )

    debts = (
        LedgerEntry.objects.values("student_id")
        .annotate(balance=Sum("amount_kop"))
        .filter(balance__lt=0)
        .order_by("balance")[:4]
    )
    student_ids = [row["student_id"] for row in debts]
    people = {
        user.pk: user for user in User.objects.filter(pk__in=student_ids)
    }
    for row in debts:
        student = people.get(row["student_id"])
        amount = abs(int(row["balance"]))
        items.append(
            _item(
                id=f"debt-{row['student_id']}",
                reason=f"Долг {rubles(amount)}",
                who=display_name(student),
                when="журнал",
                status="amber",
                status_label="Долг",
                title="Долг по журналу",
                initials=initials(student),
                sub="начисления больше оплат",
                facts=[
                    ("Долг", rubles(amount)),
                    ("Ученик", display_name(student)),
                    ("Источник", "журнал академии"),
                ],
                note="Сумма из проводок сайта. Это не данные бота.",
                action_label="К проводкам",
                action_url=(
                    "/admin/tutoring/ledgerentry/"
                    f"?student__id__exact={row['student_id']}"
                ),
                hint="Откроет уже существующий список проводок ученика.",
            )
        )

    errors = (
        CodeSubmission.objects.select_related("user", "challenge")
        .filter(
            submitted_at__gte=start,
            submitted_at__lt=end,
            status__in=["error", "timeout", "memory_limit"],
        )
        .order_by("-submitted_at")[:4]
    )
    for submission in errors:
        items.append(
            _item(
                id=f"code-{submission.pk}",
                reason="Код не прошёл проверку",
                who=display_name(submission.user),
                when=_when(submission.submitted_at),
                status="amber",
                status_label="Ждёт",
                title="Код не прошёл проверку",
                initials=initials(submission.user),
                sub=(
                    submission.challenge.title
                    if submission.challenge_id
                    else "задача"
                ),
                facts=[
                    ("Когда", _when(submission.submitted_at)),
                    ("Ученик", display_name(submission.user)),
                    ("Задача", submission.challenge.title),
                    ("Статус", submission.get_status_display()),
                ],
                note="Проверка закончилась ошибкой. Новую задачу не заводим.",
                action_label="К форме отправки",
                action_url=_change_url(
                    "admin:progress_codesubmission_change", submission.pk
                ),
                hint="Откроет уже существующую форму отправки.",
            )
        )
    return items[:4]


def _courses(start, end):
    from exams.models import ExamAttempt

    from content.models import Course

    reached = {
        course_id: count
        for course_id, count in ExamAttempt.objects.filter(
            started_at__gte=start, started_at__lt=end
        )
        .values("exam__course_id")
        .annotate(count=Count("user_id", distinct=True))
        .values_list("exam__course_id", "count")
    }
    rows = []
    courses = (
        Course.objects.filter(is_active=True)
        .annotate(
            studying=Count(
                "enrollments",
                filter=Q(enrollments__status="active"),
                distinct=True,
            ),
            fresh=Count(
                "enrollments",
                filter=Q(
                    enrollments__started_at__gte=start,
                    enrollments__started_at__lt=end,
                ),
                distinct=True,
            ),
        )
        .order_by("title")
    )
    for course in courses:
        studying = course.studying or 0
        rows.append(
            {
                "title": course.title,
                "url": _change_url("admin:content_course_change", course.pk),
                "studying": studying,
                "fresh": course.fresh or 0,
                "reached": reached.get(course.pk, 0),
                "status": "sage" if studying else "amber",
                "status_label": "Идёт" if studying else "Тихо",
            }
        )
    return rows


def _delta(current, previous, prev_start):
    name = MONTHS_PREP[prev_start.month]
    diff = current - previous
    if diff > 0:
        tone = "sage"
        text = f"на {diff} больше, чем в {name}"
    elif diff < 0:
        tone = "amber"
        text = f"на {abs(diff)} меньше, чем в {name}"
    else:
        tone = "muted"
        text = f"как в {name}"
    return {"tone": tone, "text": text, "diff": diff}


def build_workspace(request) -> dict:
    now = timezone.now()
    start, end, prev, prev_end = resolve_period(request.GET.get("period"), now)
    view = request.GET.get("view")
    if view not in ("overview", "finance"):
        view = "overview"
    studied = len(_study_user_ids(start, end))
    studied_prev = len(_study_user_ids(prev, prev_end))
    weeks = _weeks(start, end)
    activity = [_study_events(left, right) for left, right in weeks]
    newcomers = [_new_students(left, right) for left, right in weeks]
    chart = _dual_chart(activity, newcomers)
    chart["ticks"] = [
        {"x": x, "text": text}
        for x, text in zip(
            chart.get("xs") or [],
            [_week_label(left, right) for left, right in weeks],
        )
    ]
    lessons_done = _done_lessons(start, end)
    summaries = _summary_counts(start, end)
    reached = _reached_count(start, end)
    attention = _attention(start, end, now)
    finance = _finance(start, end, weeks)
    return {
        "ba_view": view,
        "period_label": f"{MONTHS_TITLE[start.month]} {start.year}",
        "period_prev_url": _admin_url(view, prev),
        "period_next_url": _admin_url(view, end),
        "overview_url": _admin_url("overview", start),
        "finance_url": _admin_url("finance", start),
        "studied": studied,
        "studied_prev": studied_prev,
        "delta": _delta(studied, studied_prev, prev),
        "chart": chart,
        "lessons_done": lessons_done,
        "new_students": _new_students(start, end),
        "summaries_ready": summaries["ready"],
        "summaries_total": summaries["total"],
        "summaries_label": summaries["label"],
        "reached": reached,
        "attention": attention,
        "courses": _courses(start, end),
        "finance": finance,
        "title": ("Занятия и финансы" if view == "finance" else "Обзор"),
    }


def _done_lessons(start, end) -> int:
    from tutoring.models import TutoringLesson

    return TutoringLesson.objects.filter(
        starts_at__gte=start,
        starts_at__lt=end,
        status=TutoringLesson.Status.DONE,
    ).count()


def _summary_counts(start, end):
    from communication.models import ConferenceLessonSummary

    rows = ConferenceLessonSummary.objects.filter(
        created_at__gte=start, created_at__lt=end
    )
    total = rows.count()
    ready = rows.filter(status=ConferenceLessonSummary.Status.READY).count()
    if total == 0:
        label = "нет записей"
    else:
        label = f"{ready} из {total}"
    return {"ready": ready, "total": total, "label": label}


def _reached_count(start, end) -> int:
    from exams.models import ExamAttempt

    return (
        ExamAttempt.objects.filter(started_at__gte=start, started_at__lt=end)
        .values("user_id")
        .distinct()
        .count()
    )


def _sum_kop(qs) -> int:
    return int(qs.aggregate(total=Sum("amount_kop"))["total"] or 0)


def _finance(start, end, weeks):
    from tutoring.models import LedgerEntry, PaymentClaim, TutoringLesson

    payments = LedgerEntry.objects.filter(
        kind=LedgerEntry.Kind.PAYMENT,
        created_at__gte=start,
        created_at__lt=end,
    )
    charges = LedgerEntry.objects.filter(
        kind=LedgerEntry.Kind.CHARGE,
        created_at__gte=start,
        created_at__lt=end,
    )
    received = _sum_kop(payments)
    charged = -_sum_kop(charges)
    planned = int(
        TutoringLesson.objects.filter(
            starts_at__gte=start,
            starts_at__lt=end,
            status__in=[
                TutoringLesson.Status.BOOKED,
                TutoringLesson.Status.DONE,
            ],
        ).aggregate(total=Sum("price_kop"))["total"]
        or 0
    )
    has_plan = TutoringLesson.objects.filter(
        starts_at__gte=start,
        starts_at__lt=end,
        status__in=[
            TutoringLesson.Status.BOOKED,
            TutoringLesson.Status.DONE,
        ],
    ).exists()
    received_weeks = []
    charged_weeks = []
    planned_weeks = []
    for left, right in weeks:
        received_weeks.append(
            _sum_kop(
                payments.filter(created_at__gte=left, created_at__lt=right)
            )
        )
        charged_weeks.append(
            -_sum_kop(
                charges.filter(created_at__gte=left, created_at__lt=right)
            )
        )
        planned_weeks.append(
            int(
                TutoringLesson.objects.filter(
                    starts_at__gte=left,
                    starts_at__lt=right,
                    status__in=[
                        TutoringLesson.Status.BOOKED,
                        TutoringLesson.Status.DONE,
                    ],
                ).aggregate(total=Sum("price_kop"))["total"]
                or 0
            )
        )
    chart = _chart(
        [
            ("received", received_weeks),
            ("charged", charged_weeks),
            ("planned", planned_weeks),
        ]
    )
    texts = [_week_label(left, right) for left, right in weeks]
    for tick, text in zip(chart.get("ticks") or [], texts):
        tick["text"] = text
    mentors = (
        payments.values("mentor_id")
        .annotate(total=Sum("amount_kop"))
        .order_by("-total")
    )
    mentor_name = ""
    if mentors:
        top = User.objects.filter(pk=mentors[0]["mentor_id"]).first()
        mentor_name = display_name(top)
        if len(mentors) > 1:
            mentor_name = f"{mentor_name} и ещё {len(mentors) - 1}"
    actions = _payment_actions(start, end)
    first_claim = (
        PaymentClaim.objects.filter(status=PaymentClaim.Status.PENDING)
        .order_by("-created_at")
        .first()
    )
    if first_claim:
        primary_url = _change_url(
            "admin:tutoring_paymentclaim_change", first_claim.pk
        )
    else:
        primary_url = "/admin/tutoring/paymentclaim/"
    return {
        "received": received,
        "received_label": rubles(received),
        "charged_label": rubles(charged),
        "planned_label": rubles(planned) if has_plan else "",
        "has_plan": has_plan,
        "has_money": bool(received or charged or has_plan),
        "mentor_name": mentor_name,
        "chart": chart,
        "actions": actions,
        "primary_url": primary_url,
    }


def _payment_actions(start, end):
    from tutoring.models import LedgerEntry, PaymentClaim

    actions = []
    claims = (
        PaymentClaim.objects.select_related("student", "mentor")
        .filter(created_at__gte=start, created_at__lt=end)
        .exclude(status=PaymentClaim.Status.REJECTED)
        .order_by("-created_at")[:6]
    )
    for claim in claims:
        waiting = claim.status == PaymentClaim.Status.PENDING
        actions.append(
            {
                "amount": rubles(claim.amount_kop),
                "title": (
                    f"{display_name(claim.student)} · "
                    + ("принять оплату" if waiting else "заявка закрыта")
                ),
                "meta": (
                    f"{display_name(claim.mentor)} · "
                    f"{MONTHS[timezone.localtime(claim.created_at).month]} "
                    f"{claim.created_at.year} · журнал академии"
                ),
                "status": "amber" if waiting else "sage",
                "status_label": "Ждёт" if waiting else "Сходится",
                "url": _change_url(
                    "admin:tutoring_paymentclaim_change", claim.pk
                ),
            }
        )
    if len(actions) >= 6:
        return actions
    debts = (
        LedgerEntry.objects.values("student_id", "mentor_id")
        .annotate(balance=Sum("amount_kop"))
        .filter(balance__lt=0)
        .order_by("balance")[: 6 - len(actions)]
    )
    ids = {row["student_id"] for row in debts} | {
        row["mentor_id"] for row in debts
    }
    people = {user.pk: user for user in User.objects.filter(pk__in=ids)}
    for row in debts:
        student = people.get(row["student_id"])
        mentor = people.get(row["mentor_id"])
        actions.append(
            {
                "amount": rubles(abs(int(row["balance"]))),
                "title": f"{display_name(student)} · долг по журналу",
                "meta": (
                    f"{display_name(mentor)} · весь журнал · "
                    "журнал академии"
                ),
                "status": "amber",
                "status_label": "Долг",
                "url": (
                    "/admin/tutoring/ledgerentry/"
                    f"?student__id__exact={row['student_id']}"
                ),
            }
        )
    return actions
