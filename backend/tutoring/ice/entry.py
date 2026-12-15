"""Create Academy student profiles and exchange single-use ICE launch codes."""

from datetime import timedelta
import hashlib
import secrets

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.http import Http404, HttpResponse
from django.utils import timezone
from django.views.decorators.http import require_GET
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from notify.models import IceIdentity, IceLaunch
from tutoring.ice.accounts import Conflict
from tutoring.ice.db import ice_cursor
from users.models import Student
from users.viewsets import _issue_token_pair


def active_ice_student(telegram_id):
    with ice_cursor(read_only=True) as cur:
        cur.execute(
            """SELECT u.id, u.first_name, u.last_name, u.username
               FROM users u WHERE u.tg_id = %s AND EXISTS (
                 SELECT 1 FROM students s JOIN tutors t ON t.id = s.tutor_id
                 WHERE s.user_id = u.id AND s.status = 'active' AND t.status = 'active'
               )""",
            (telegram_id,),
        )
        return cur.fetchone()


def activate(telegram_id):
    member = active_ice_student(telegram_id)
    if not member:
        return None
    User = get_user_model()
    try:
        with transaction.atomic():
            user = (
                User.objects.select_for_update()
                .filter(telegram_id=telegram_id)
                .first()
            )
            if user is None:
                if IceIdentity.objects.filter(
                    telegram_id=telegram_id
                ).exists():
                    raise Conflict(
                        "Восстановите привязку Telegram через существующий профиль Академии."
                    )
                user = User(
                    telegram_id=telegram_id,
                    telegram_chat_id=telegram_id,
                    telegram_username=(member["username"] or "")[:64],
                    telegram_linked_at=timezone.now(),
                    first_name=(member["first_name"] or "")[:150],
                    last_name=(member["last_name"] or "")[:150],
                    role="student",
                )
                user.set_unusable_password()
                user.save()
            if not user.is_active:
                raise Conflict("Профиль Академии недоступен.")
            identity, _ = IceIdentity.objects.get_or_create(
                user=user,
                defaults={
                    "telegram_id": telegram_id,
                    "ice_user_id": member["id"],
                },
            )
            if (
                identity.telegram_id != telegram_id
                or identity.ice_user_id != member["id"]
            ):
                raise Conflict("Эта учётная запись уже привязана.")
            if user.role == "student":
                Student.objects.get_or_create(user=user)
            return identity
    except IntegrityError:
        # A concurrent activation can win the unique Telegram ID constraint.
        identity = IceIdentity.objects.filter(
            telegram_id=telegram_id,
            ice_user_id=member["id"],
            user__telegram_id=telegram_id,
            user__is_active=True,
        ).first()
        if identity:
            return identity
        raise Conflict("Проверьте существующую привязку.") from None


def digest(code):
    return hashlib.sha256(code.encode()).hexdigest()


def launch(telegram_id):
    if not settings.FRONTEND_URL.startswith("https://"):
        raise Conflict("Адрес Академии для входа из ICE не настроен.")
    identity = activate(telegram_id)
    if not identity:
        raise Conflict("Для входа нужен активный доступ к занятиям.")
    code = secrets.token_urlsafe(32)
    IceLaunch.objects.update_or_create(
        identity=identity,
        defaults={
            "digest": digest(code),
            "expires_at": timezone.now() + timedelta(minutes=2),
        },
    )
    return {
        "url": settings.FRONTEND_URL.rstrip("/") + "/api/ice/entry/#" + code
    }


@require_GET
def entry_page(request):
    if not settings.ICE_UNIFIED:
        raise Http404
    nonce = secrets.token_urlsafe(18)
    response = HttpResponse(
        f"""<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Вход в Академию</title></head><body>
<p id="status" role="status">Открываем профиль Академии…</p>
<script nonce="{nonce}">
const code = location.hash.slice(1);
history.replaceState(null, "", location.pathname);
(async () => {{
    if (!/^[A-Za-z0-9_-]{{43}}$/.test(code)) throw new Error();
    const response = await fetch("./exchange/", {{
        method: "POST", headers: {{"Content-Type": "application/json"}},
        body: JSON.stringify({{code}})
    }});
    if (!response.ok) throw new Error();
    const {{access, refresh}} = await response.json();
    for (const key of ["access_token", "refresh_token"]) localStorage.removeItem(key);
    sessionStorage.setItem("access_token", access);
    sessionStorage.setItem("refresh_token", refresh);
    location.replace("../../../profile");
}})().catch(() => {{
    document.getElementById("status").textContent =
        "Не удалось войти. Откройте свежую ссылку «Академия» в профиле ICE.";
}});
</script></body></html>"""
    )
    response["Content-Security-Policy"] = (
        f"default-src 'none'; script-src 'nonce-{nonce}'; connect-src 'self'; frame-ancestors 'none'"
    )
    response["Cache-Control"] = "no-store"
    response["Referrer-Policy"] = "no-referrer"
    return response


class ExchangeView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    @transaction.atomic
    def post(self, request):
        if not settings.ICE_UNIFIED:
            raise Http404
        code = request.data.get("code")
        if not isinstance(code, str) or len(code) != 43:
            return Response(status=400)
        ticket = (
            IceLaunch.objects.select_for_update()
            .filter(
                digest=digest(code),
                expires_at__gt=timezone.now(),
            )
            .first()
        )
        if not ticket:
            return Response(status=410)
        identity = ticket.identity
        user = identity.user
        if not user.is_active or user.telegram_id != identity.telegram_id:
            return Response(status=403)
        if not active_ice_student(identity.telegram_id):
            return Response(status=403)
        ticket.delete()
        response = Response(_issue_token_pair(user))
        response["Cache-Control"] = "no-store"
        return response
