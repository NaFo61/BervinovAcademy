"""Serve the same ICE build and API under Academy's authenticated origin."""

import re
import time

from django.conf import settings
from django.http import Http404, HttpResponse
from django.views.decorators.clickjacking import xframe_options_sameorigin
from django.views.decorators.http import require_GET
import requests
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication

from notify.models import IceIdentity
from tutoring.ice.bridge import signature

APP = "http://pivovarov-ice-app-1:8000/api/"
STATIC = "http://pivovarov-ice-caddy-1/"


@require_GET
@xframe_options_sameorigin
def assets(request, path):
    if not settings.ICE_UNIFIED or (
        path
        and not re.fullmatch(
            r"(?:assets|fonts)/[\w.-]+\.(?:js|css|woff2?|ttf|webp|svg|png)",
            path,
        )
    ):
        raise Http404
    try:
        res = requests.get(STATIC + path, timeout=8, allow_redirects=False)
    except requests.RequestException:
        return HttpResponse(status=503)
    if res.status_code != 200 or (
        path and "text/html" in res.headers.get("Content-Type", "")
    ):
        raise Http404
    response = HttpResponse(
        res.content, content_type=res.headers["Content-Type"]
    )
    response["Cache-Control"] = "public, max-age=86400" if path else "no-store"
    return response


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
            ("superadmin", "health", "calendar/")
        ):
            raise Http404
        if path.startswith("admin/") and user.role not in ("admin", "mentor"):
            return Response(status=403)
        stamp = f"{user.telegram_id}:{int(time.time())}"
        token = stamp + ":" + signature(stamp.encode(), "academy-to-ice")
        try:
            result = requests.request(
                request.method,
                APP + path,
                params=list(request.GET.lists()),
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
