"""Project Academy membership onto ICE cards without changing historical lessons."""

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import APIException

from notify.models import IceIdentity
from tutoring.ice.db import ice_cursor
from tutoring.models import TutoringIceLink
from users.models import Student


class Conflict(APIException):
    status_code = 409


def tutor_id(cur, mentor):
    if not mentor or not mentor.telegram_id:
        return None
    cur.execute(
        """SELECT t.id, t.status FROM tutors t JOIN users u ON u.id=t.user_id
                   WHERE u.tg_id=%s FOR UPDATE OF t""",
        (mentor.telegram_id,),
    )
    row = cur.fetchone()
    if not row:
        return None
    if row["status"] != "active":
        raise Conflict("Кабинет наставника не активен.")
    return row["id"]


def sync_card(cur, student, previous, mentor):
    identity = IceIdentity.objects.filter(user=student).first()
    if not identity:
        return
    old = tutor_id(cur, previous)
    new = tutor_id(cur, mentor)
    if old and old != new:
        cur.execute(
            """SELECT id FROM students WHERE tutor_id=%s AND user_id=%s
                        AND status='active' FOR UPDATE""",
            (old, identity.ice_user_id),
        )
        card = cur.fetchone()
        if card:
            cur.execute(
                """SELECT 1 FROM lessons WHERE student_id=%s AND ends_at>now()
                            AND status IN ('pending','confirmed')
                            UNION ALL SELECT 1 FROM recurring_series WHERE student_id=%s
                            AND status='active' LIMIT 1""",
                (card["id"], card["id"]),
            )
            if cur.fetchone():
                raise Conflict(
                    "Сначала перенесите или отмените будущие занятия и остановите активные серии в расписании."
                )
            cur.execute(
                "UPDATE students SET status='archived' WHERE id=%s",
                (card["id"],),
            )
    if not new:
        return
    cur.execute(
        "SELECT id,status FROM students WHERE tutor_id=%s AND user_id=%s FOR UPDATE",
        (new, identity.ice_user_id),
    )
    row = cur.fetchone()
    if row:
        if row["status"] == "blocked":
            raise Conflict("Доступ к наставнику заблокирован.")
        cur.execute(
            "UPDATE students SET status='active' WHERE id=%s", (row["id"],)
        )
        return
    cur.execute(
        """INSERT INTO students (user_id,tutor_id,display_name,status)
                   VALUES (%s,%s,%s,'active') RETURNING id""",
        (identity.ice_user_id, new, student.get_full_name() or "Ученик"),
    )
    card_id = cur.fetchone()["id"]
    cur.execute(
        """INSERT INTO student_tariffs(student_id,label,duration_min,price_kop,is_active)
                   SELECT %s,label,duration_min,price_kop,true FROM tariff_presets WHERE tutor_id=%s""",
        (card_id, new),
    )


@transaction.atomic
def provision(user):
    with ice_cursor() as cur:
        cur.execute(
            """INSERT INTO users (tg_id,first_name,last_name,username,role,allows_write_to_pm)
                       VALUES (%s,%s,%s,%s,'student',true)
                       ON CONFLICT (tg_id) DO UPDATE SET allows_write_to_pm=true RETURNING id""",
            (
                user.telegram_id,
                user.first_name or "Академия",
                user.last_name,
                user.telegram_username,
            ),
        )
        uid = cur.fetchone()["id"]
        identity, _ = IceIdentity.objects.get_or_create(
            user=user,
            defaults={"telegram_id": user.telegram_id, "ice_user_id": uid},
        )
        if (
            identity.telegram_id != user.telegram_id
            or identity.ice_user_id != uid
        ):
            raise Conflict(
                "Этот кабинет уже связан с другим Telegram. Обратитесь к администратору."
            )
        if user.role in ("mentor", "admin"):
            tid = tutor_id(cur, user)
            if not tid:
                cur.execute(
                    """INSERT INTO tutors (user_id,display_name,first_name,last_name,status)
                               VALUES (%s,%s,%s,%s,'active') RETURNING id""",
                    (
                        uid,
                        user.get_full_name(),
                        user.first_name,
                        user.last_name,
                    ),
                )
                tid = cur.fetchone()["id"]
            TutoringIceLink.objects.update_or_create(
                user=user,
                defaults={
                    "ice_tutor_id": tid,
                    "telegram_id": user.telegram_id,
                    "display_name": user.get_full_name()[:255],
                    "linked_at": timezone.now(),
                },
            )
            for profile in (
                Student.objects.select_for_update()
                .filter(assigned_mentor=user)
                .order_by("pk")
            ):
                sync_card(cur, profile.user, None, user)
        elif user.role == "student":
            Student.objects.get_or_create(user=user)
            profile = Student.objects.select_for_update().get(user=user)
            sync_card(cur, user, None, profile.assigned_mentor)
