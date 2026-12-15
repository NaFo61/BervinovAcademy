"""Private service calls from Pivovarov ICE. No browser-supplied actor IDs."""

from datetime import timedelta
import hashlib
import hmac
import json
import time

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import JsonResponse
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.views.decorators.csrf import csrf_exempt
from rest_framework.exceptions import APIException
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from mentoring.assignment import (
    assign_mentor_to_student,
    list_assignable_mentors,
)
from notify.models import IceChallenge, IceIdentity, TelegramLinkToken
from notify.telegram_link import apply_telegram_link
from progress.stats import get_user_progress_stats
from tutoring.ice.accounts import Conflict, provision
from tutoring.ice.entry import activate, launch
from tutoring.services import TutoringError

User = get_user_model()


def signature(body, purpose):
    key = hmac.digest(
        settings.TELEGRAM_BOT_TOKEN.encode(), purpose.encode(), "sha256"
    )
    return hmac.new(key, body, hashlib.sha256).hexdigest()


def pin(link, tg):
    digest = salted_hmac(
        "ice-link", f"{link.token}:{tg}", algorithm="sha256"
    ).hexdigest()
    return f"{int(digest, 16) % 1000000:06d}"


@transaction.atomic
def challenge(data, tg):
    link = (
        TelegramLinkToken.objects.select_for_update()
        .filter(
            token=data.get("token"),
            used_at=None,
            expires_at__gt=timezone.now(),
        )
        .first()
    )
    if not link or not link.user.is_active:
        return {"state": "expired"}
    if (
        IceIdentity.objects.filter(telegram_id=tg)
        .exclude(user=link.user)
        .exists()
        or IceIdentity.objects.filter(user=link.user)
        .exclude(telegram_id=tg)
        .exists()
    ):
        raise Conflict(
            "Уже есть другая привязка. Обратитесь к администратору."
        )
    pending, _ = IceChallenge.objects.get_or_create(
        link=link,
        defaults={
            "telegram_id": tg,
            "username": str(data.get("username") or "")[:64],
        },
    )
    if pending.telegram_id != tg:
        raise Conflict("Запрос уже открыт в другом Telegram.")
    return {"state": "confirm", "code": pin(link, tg)}


class ConfirmView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not settings.ICE_UNIFIED:
            return Response(status=404)
        try:
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=request.user.pk)
                link = (
                    TelegramLinkToken.objects.select_for_update()
                    .filter(
                        user=user, used_at=None, expires_at__gt=timezone.now()
                    )
                    .first()
                )
                pending = (
                    IceChallenge.objects.filter(link=link).first()
                    if link
                    else None
                )
                if not pending or pending.attempts >= 5:
                    return Response(
                        {"detail": "Запрос истёк. Откройте новую ссылку."},
                        status=410,
                    )
                code = str(request.data.get("code", "")).strip()
                if not hmac.compare_digest(
                    code.encode(), pin(link, pending.telegram_id).encode()
                ):
                    pending.attempts += 1
                    pending.save(update_fields=["attempts"])
                    return Response({"detail": "Неверный код."}, status=400)
                if user.telegram_id not in (
                    None,
                    pending.telegram_id,
                ) or not apply_telegram_link(
                    token_value=link.token,
                    telegram_user_id=pending.telegram_id,
                    chat_id=pending.telegram_id,
                    username=pending.username,
                ):
                    raise Conflict("Telegram уже связан с другим профилем.")
                user.refresh_from_db()
                provision(user)
        except IntegrityError:
            raise Conflict("Проверьте существующую привязку.")
        except TutoringError as exc:
            return Response({"detail": exc.detail}, status=exc.status_code)
        return Response({"linked": True})


def brief(user):
    return {
        "id": str(user.public_id),
        "name": user.get_full_name() or "Ученик",
    }


def activity(users):
    from django.db.models import Count

    from progress.models import (
        CodeSubmission,
        UserAnswerCheckBox,
        UserAnswerRadio,
        UserAnswerShort,
    )

    now = timezone.now()
    windows = {str(days): {"attempts": 0, "correct": 0} for days in (7, 30)}
    for model in (
        CodeSubmission,
        UserAnswerRadio,
        UserAnswerCheckBox,
        UserAnswerShort,
    ):
        coding = model == CodeSubmission
        date = "submitted_at" if coding else "created_at"
        success = (
            Q(status=CodeSubmission.STATUS_COMPLETED)
            if coding
            else Q(is_correct=True)
        )
        filters = {}
        for days in windows:
            recent = Q(**{date + "__gte": now - timedelta(days=int(days))})
            filters["all_" + days] = Count("pk", filter=recent)
            filters["ok_" + days] = Count("pk", filter=recent & success)
        counts = model.objects.filter(user__in=users).aggregate(**filters)
        for days, values in windows.items():
            values["attempts"] += counts["all_" + days]
            values["correct"] += counts["ok_" + days]
    return windows


def stats(user):
    return {**get_user_progress_stats(user), "activity": activity([user])}


def panel(actor, data):
    if actor.role == "student":
        mentor = getattr(
            getattr(actor, "student_profile", None), "assigned_mentor", None
        )
        return {
            "role": "student",
            "name": brief(actor)["name"],
            "mentor": brief(mentor) if mentor else None,
            "stats": stats(actor),
        }
    if actor.role not in ("admin", "mentor"):
        raise Conflict("Недостаточно прав.")
    students = User.objects.filter(
        role="student", is_active=True
    ).select_related("student_profile__assigned_mentor")
    if actor.role == "mentor":
        students = students.filter(
            Q(student_profile__assigned_mentor=None)
            | Q(student_profile__assigned_mentor=actor)
        )
    if data.get("student"):
        student = students.filter(public_id=data["student"]).first()
        if not student:
            raise Conflict("Ученик уже недоступен.")
        if data.get("action") == "stats":
            if (
                actor.role != "admin"
                and getattr(
                    getattr(student, "student_profile", None),
                    "assigned_mentor_id",
                    None,
                )
                != actor.pk
            ):
                raise Conflict("Сначала возьмите ученика.")
            return {"stats": stats(student)}
        if data.get("action") != "assign":
            raise Conflict("Неизвестное действие.")
        mentor = (
            list_assignable_mentors().filter(public_id=data["mentor"]).first()
            if data.get("mentor")
            else None
        )
        if data.get("mentor") and not mentor:
            raise Conflict("Ментор недоступен.")
        assign_mentor_to_student(
            student=student,
            mentor=mentor,
            actor=actor,
            expected=data.get("previous"),
        )
    rows = []
    for student in students.order_by("last_name", "first_name", "pk"):
        mentor = getattr(
            getattr(student, "student_profile", None), "assigned_mentor", None
        )
        rows.append(
            {**brief(student), "mentor": brief(mentor) if mentor else None}
        )
    return {
        "role": actor.role,
        "id": str(actor.public_id),
        "students": rows,
        "activity": activity(
            students
            if actor.role == "admin"
            else students.filter(student_profile__assigned_mentor=actor)
        ),
        "mentors": (
            [brief(m) for m in list_assignable_mentors()]
            if actor.role == "admin"
            else []
        ),
    }


@csrf_exempt
def internal(request):
    if (
        not settings.ICE_UNIFIED
        or request.method != "POST"
        or len(request.body) > 4096
    ):
        return JsonResponse({}, status=404)
    if not hmac.compare_digest(
        signature(request.body, "ice-to-academy").encode(),
        request.headers.get("X-ICE-Signature", "").encode(),
    ):
        return JsonResponse({}, status=403)
    data = json.loads(request.body)
    if abs(time.time() - data["time"]) > 30:
        return JsonResponse({}, status=403)
    tg = data["telegram_id"]
    try:
        if data["action"] == "link":
            return JsonResponse(challenge(data, tg))
        if data["action"] == "activate":
            identity = activate(tg)
            return JsonResponse(
                {"role": identity.user.role if identity else None}
            )
        if data["action"] == "launch":
            return JsonResponse(launch(tg))
        actor = User.objects.filter(
            telegram_id=tg, is_active=True, iceidentity__telegram_id=tg
        ).first()
        if not actor:
            return JsonResponse({"role": None})
        return JsonResponse(panel(actor, data))
    except (APIException, TutoringError) as exc:
        return JsonResponse(
            {"detail": str(exc.detail)}, status=exc.status_code
        )
