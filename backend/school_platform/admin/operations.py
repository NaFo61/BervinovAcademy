from datetime import timedelta

from django import forms
from django.contrib import admin, messages
from django.contrib.admin.widgets import AutocompleteSelect
from django.core.exceptions import PermissionDenied
from django.db.models import Count, Subquery
from django.db.models.functions import TruncDate
from django.shortcuts import redirect
from django.urls import reverse
from django.utils import formats, timezone
from exams.models import ExamAttempt
from school_platform.admin.dashboard import (
    DASHBOARD_PERIODS,
    DashboardPeriod,
    User,
    _card,
    _comparison,
    active_students,
    admin_url,
    can_view,
    can_view_activity,
)
from school_platform.admin.views import _page

from communication.models import ChatMessage
from education.models import Enrollment
from progress.models import CodeSubmission
from subscriptions.models import Entitlement
from subscriptions.services import grant_pro


def can_view_analytics(user):
    return can_view_activity(user) and can_view(user, Enrollment)


def can_grant_pro(user):
    return can_view(user, User) and user.has_perm(
        "subscriptions.add_entitlement"
    )


def _course_chart(enrollments, period):
    days = [
        period.start.date() + timedelta(days=index)
        for index in range(period.days)
    ]
    labels = [formats.date_format(day, "j E") for day in days]
    series = []
    for field, title, color in (
        ("started_at", "Записи на курсы", "primary"),
        ("completed_at", "Завершения", "secondary"),
    ):
        query = enrollments.filter(**period.filters(field))
        if field == "completed_at":
            query = query.filter(status=Enrollment.Status.COMPLETED)
        counts = dict(
            query.order_by()
            .annotate(day=TruncDate(field, tzinfo=period.start.tzinfo))
            .values("day")
            .annotate(total=Count("pk"))
            .values_list("day", "total")
        )
        series.append(
            {
                "label": title,
                "color": color,
                "values": [counts.get(day, 0) for day in days],
            }
        )
    return {
        "labels": labels,
        "series": series,
        "rows": list(zip(labels, zip(*(item["values"] for item in series)))),
        "empty": not any(any(item["values"]) for item in series),
    }


def analytics_view(request):
    if not can_view_analytics(request.user):
        raise PermissionDenied
    period = DashboardPeriod.from_request(request)
    students = User.objects.filter(role="student")
    enrollments = Enrollment.objects.filter(user__role="student")
    cohort = students.filter(**period.filters("date_joined"))
    active = active_students(period.start, period.end)
    registered = cohort.count()
    activated = cohort.filter(pk__in=Subquery(active.values("pk"))).count()
    cards = []
    for model, query, field, title, icon in (
        (
            Enrollment,
            enrollments,
            "started_at",
            "Записи на курсы",
            "auto_stories",
        ),
        (
            CodeSubmission,
            CodeSubmission.objects.all(),
            "submitted_at",
            "Отправки кода",
            "code",
        ),
        (
            ExamAttempt,
            ExamAttempt.objects.all(),
            "submitted_at",
            "Сданные контрольные",
            "assignment",
        ),
        (
            ChatMessage,
            ChatMessage.objects.filter(is_deleted=False, sender__isnull=False),
            "created_at",
            "Сообщения в чатах",
            "send",
        ),
    ):
        if can_view(request.user, model):
            value, delta = _comparison(query, field, period)
            filters = period.filters(field)
            if model is Enrollment:
                filters["user__role"] = "student"
            if model is ChatMessage:
                filters.update(is_deleted=False, sender__isnull=False)
            cards.append(
                _card(
                    title,
                    icon,
                    value,
                    admin_url(model, **filters),
                    delta=delta,
                )
            )
    return _page(
        request,
        "admin/academy/analytics.html",
        "analytics",
        "Аналитика школы",
        period=period,
        period_choices=DASHBOARD_PERIODS,
        registered=registered,
        activated=activated,
        activation_percent=(
            round(100 * activated / registered) if registered else None
        ),
        cards=cards,
        chart=_course_chart(enrollments, period),
        activity_url=f"{reverse('academy_admin_activity')}?{period.query}",
    )


class ProGrantForm(forms.Form):
    recipient = forms.ModelChoiceField(
        label="Получатель",
        queryset=User.objects.all(),
        widget=AutocompleteSelect(
            Entitlement._meta.get_field("user"),
            admin.site,
            attrs={"data-placeholder": "Имя, почта или телефон"},
        ),
    )
    duration = forms.TypedChoiceField(
        label="На сколько дней",
        choices=[(days, f"{days} дней") for days in (7, 30, 90, 365)],
        coerce=int,
        initial=30,
    )
    note = forms.CharField(label="Заметка", max_length=255, required=False)


def pro_grant_view(request):
    if not can_grant_pro(request.user):
        raise PermissionDenied
    form = ProGrantForm(request.POST if request.method == "POST" else None)
    if request.method == "POST" and form.is_valid():
        recipient = form.cleaned_data["recipient"]
        entitlement = grant_pro(
            user=recipient,
            granted_by=request.user,
            duration_days=form.cleaned_data["duration"],
            note=form.cleaned_data["note"],
        )
        expiration = formats.date_format(
            timezone.localtime(entitlement.ends_at), "j E Y"
        )
        messages.success(
            request, f"Pro выдан. Получатель: {recipient}. До {expiration}."
        )
        return redirect("academy_admin_pro_grant")
    return _page(
        request,
        "admin/academy/pro_grant.html",
        "grant",
        "Выдать Pro",
        form=form,
        access_url=(
            admin_url(Entitlement)
            if can_view(request.user, Entitlement)
            else ""
        ),
    )
