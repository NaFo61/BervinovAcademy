"""Expose ICE scheduling operations through Academy authentication."""

import logging
import re
import time

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import F
from django.http import Http404, HttpResponse
import requests
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication

from notify.models import IceIdentity
from tutoring.ice.bridge import signature
from tutoring.ice.db import ice_cursor
from tutoring.services import TutoringError

APP = "http://pivovarov-ice-app-1:8000/api/"
logger = logging.getLogger(__name__)


class SessionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        return Response(
            {
                "enabled": settings.ICE_UNIFIED,
                "linked": bool(
                    user.telegram_id
                    and IceIdentity.objects.filter(
                        user=user, telegram_id=user.telegram_id
                    ).exists()
                ),
            }
        )


def active_tutor_telegram_ids():
    with ice_cursor(read_only=True) as cur:
        cur.execute(
            """SELECT u.tg_id FROM users u JOIN tutors t ON t.user_id=u.id
               WHERE t.status='active'"""
        )
        return [row["tg_id"] for row in cur.fetchall()]


class TutorsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not settings.ICE_UNIFIED or request.user.role != "admin":
            return Response(status=403)
        try:
            ids = active_tutor_telegram_ids()
        except TutoringError as exc:
            return Response({"detail": exc.detail}, status=exc.status_code)
        users = (
            get_user_model()
            .objects.filter(
                is_active=True,
                role__in=("admin", "mentor"),
                telegram_id__in=ids,
                iceidentity__telegram_id=F("telegram_id"),
            )
            .order_by("first_name", "last_name")
        )
        return Response(
            {
                "results": [
                    {
                        "id": str(user.public_id),
                        "name": user.get_full_name() or "Наставник",
                    }
                    for user in users
                ]
            }
        )


# Scoped admin requests use the same tutor-level ICE operations as the bot.
STAFF_PATHS = re.compile(
    r"admin/(?:lessons(?:/[0-9]+(?:/(?:confirm|complete|cancel|no-show|revert-status))?)?"
    r"|stats|today|profile|students(?:/[0-9]+/(?:tariffs|ledger|packages))?"
    r"|payment-claims(?:/[0-9]+/(?:confirm|reject))?"
    r"|availability-(?:rules|overrides)(?:/[0-9]+)?|day-windows/[0-9-]+|weeks/[0-9-]+(?:/(?:publish|unpublish))?)"
)


class IceProxy(APIView):
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def forward(self, request, path):
        user = request.user
        if (
            not settings.ICE_UNIFIED
            or not user.telegram_id
            or not IceIdentity.objects.filter(
                user=user, telegram_id=user.telegram_id
            ).exists()
        ):
            return Response(
                {"detail": "Сначала привяжите Pivovarov ICE."}, status=403
            )
        if not re.fullmatch(r"[a-zA-Z0-9_/-]+", path) or path.startswith(
            ("superadmin", "health", "calendar/", "academy/launch")
        ):
            raise Http404
        if path.startswith("admin/") and user.role not in ("admin", "mentor"):
            return Response(status=403)
        tutor_uuid = request.GET.get("academy_tutor_id")
        telegram_id = user.telegram_id
        if tutor_uuid:
            if user.role != "admin" or not STAFF_PATHS.fullmatch(path):
                return Response(status=403)
            try:
                from uuid import UUID

                target = (
                    get_user_model()
                    .objects.filter(
                        public_id=UUID(tutor_uuid),
                        is_active=True,
                        role__in=("mentor", "admin"),
                        iceidentity__telegram_id=F("telegram_id"),
                    )
                    .first()
                )
                if (
                    not target
                    or target.telegram_id not in active_tutor_telegram_ids()
                ):
                    raise Http404
            except ValueError:
                raise Http404 from None
            except TutoringError as exc:
                return Response({"detail": exc.detail}, status=exc.status_code)
            telegram_id = target.telegram_id
            if request.method not in ("GET", "OPTIONS", "HEAD"):
                logger.info(
                    "ICE admin action actor=%s tutor=%s path=%s method=%s",
                    user.public_id,
                    target.public_id,
                    path,
                    request.method,
                )
        stamp = f"{telegram_id}:{int(time.time())}"
        token = stamp + ":" + signature(stamp.encode(), "academy-to-ice")
        try:
            result = requests.request(
                request.method,
                APP + path,
                params=[
                    (key, values)
                    for key, values in request.GET.lists()
                    if key != "academy_tutor_id"
                ],
                data=request.body,
                headers={
                    "Authorization": "Academy " + token,
                    "Content-Type": "application/json",
                },
                timeout=(3, 18),
                allow_redirects=False,
            )
        except requests.RequestException:
            return Response(
                {"detail": "Расписание временно недоступно."}, status=503
            )
        response = HttpResponse(
            result.content,
            status=result.status_code,
            content_type="application/json",
        )
        response["Cache-Control"] = "private, no-store"
        return response

    get = post = put = patch = delete = forward
