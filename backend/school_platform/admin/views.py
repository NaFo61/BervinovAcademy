import logging
from uuid import UUID

from django.conf import settings
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.exceptions import PermissionDenied
from django.core.paginator import Paginator
from django.db import DatabaseError
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.template.response import TemplateResponse
from django.urls import reverse
from django.utils import timezone
from psycopg2 import Error as IceDatabaseError
from school_platform.admin.dashboard import (
    DASHBOARD_PERIODS,
    DashboardPeriod,
    active_students,
    admin_url,
    build_overview,
    can_view_activity,
    can_view_finance,
)
from school_platform.admin.finance import FinancePeriod, build_finance

from tutoring.ice.db import ice_configured
from tutoring.ice.stats import ice_tutor_timezone
from tutoring.models import PaymentClaim, TutoringIceLink
from tutoring.services import TutoringError
from tutoring.slots import mentor_timezone

logger = logging.getLogger(__name__)
User = get_user_model()


def _shell(section, title):
    return {
        "title": title,
        "dashboard_section": section,
    }


def _page(request, template, section, title, **context):
    request.current_app = admin.site.name
    return TemplateResponse(
        request,
        template,
        {
            **admin.site.each_context(request),
            **_shell(section, title),
            **context,
        },
    )


def dashboard_callback(request, context):
    from school_platform.admin.operations import (
        can_grant_pro,
        can_view_analytics,
    )

    period = DashboardPeriod.from_request(request)
    context.update(_shell("overview", "Обзор школы"))
    context.update(
        period=period,
        period_choices=DASHBOARD_PERIODS,
        pro_grant_url=(
            reverse("academy_admin_pro_grant")
            if can_grant_pro(request.user)
            else ""
        ),
        analytics_url=(
            reverse("academy_admin_analytics")
            if can_view_analytics(request.user)
            else ""
        ),
        finance_url=(
            reverse("academy_admin_finance")
            if can_view_finance(request.user)
            else ""
        ),
    )
    try:
        context.update(build_overview(request.user, period))
    except DatabaseError:
        logger.exception("Could not load academy admin overview")
        context["overview_unavailable"] = True
    return context


def activity_view(request):
    if not can_view_activity(request.user):
        raise PermissionDenied
    period = DashboardPeriod.from_request(request)
    people = active_students(period.start, period.end).order_by(
        "last_name", "first_name", "pk"
    )
    page = Paginator(people, 30).get_page(request.GET.get("page"))
    rows = [
        {"person": person, "url": admin_url(User, "change", person.pk)}
        for person in page
    ]
    return _page(
        request,
        "admin/academy/activity.html",
        "overview",
        "Учебная активность",
        period=period,
        period_choices=DASHBOARD_PERIODS,
        students=rows,
        page=page,
    )


def _finance_teacher(request):
    if not can_view_finance(request.user):
        raise PermissionDenied
    selected = request.GET.get("mentor", "")
    if not request.user.is_superuser:
        if selected and selected != str(request.user.public_id):
            raise PermissionDenied
        return request.user, "", []
    teachers = User.objects.filter(
        role__in=("admin", "mentor"), is_active=True
    ).order_by("first_name", "last_name", "email")
    if not selected:
        return request.user, "", teachers
    try:
        mentor_id = UUID(selected)
    except ValueError as exc:
        raise Http404 from exc
    return (
        get_object_or_404(teachers, public_id=mentor_id),
        str(mentor_id),
        teachers,
    )


def finance_view(request):
    teacher, mentor_param, teachers = _finance_teacher(request)
    tutor_id = None
    if ice_configured():
        tutor_id = (
            TutoringIceLink.objects.filter(user=teacher)
            .values_list("ice_tutor_id", flat=True)
            .first()
        )
    use_ice = tutor_id is not None
    tz = mentor_timezone(teacher)
    failure = None
    finance = None
    try:
        if use_ice:
            tz = ice_tutor_timezone(tutor_id)
        period = FinancePeriod.from_query(
            request.GET, timezone.localdate(timezone=tz), ice=use_ice
        )
        finance = build_finance(teacher, period, tz, tutor_id=tutor_id)
    except (TutoringError, IceDatabaseError, DatabaseError) as exc:
        logger.warning(
            "Academy admin finance load failed (%s)", type(exc).__name__
        )
        failure = (
            "Связь с Pivovarov ICE временно недоступна."
            if use_ice
            else "Касса Academy временно недоступна."
        )
        period = FinancePeriod.from_query(
            request.GET, timezone.localdate(timezone=tz), ice=use_ice
        )
    action_url = ""
    if use_ice:
        bot = settings.ICE_BOT_USERNAME.lstrip("@")
        if bot:
            action_url = f"https://t.me/{bot}"
    elif request.user.has_perm(
        "tutoring.view_paymentclaim"
    ) or request.user.has_perm("tutoring.change_paymentclaim"):
        action_url = admin_url(
            PaymentClaim, mentor__id__exact=teacher.pk, status__exact="pending"
        )
    if finance and not use_ice and not action_url:
        for claim in finance["claims"]:
            claim.pop("url", None)
    return _page(
        request,
        "admin/academy/finance.html",
        "finance",
        "Занятия и финансы",
        finance=finance,
        failure=failure,
        use_ice=use_ice,
        teacher=teacher,
        teachers=teachers,
        teacher_param=mentor_param,
        finance_period=period.controls(mentor_param, ice=use_ice),
        finance_timezone=str(tz),
        finance_action_url=action_url,
    )
