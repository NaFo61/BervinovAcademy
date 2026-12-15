from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from rest_framework.exceptions import APIException

from notify.models import IceIdentity
from tutoring.ice.db import ice_cursor
from tutoring.ice.entry import activate


class Command(BaseCommand):
    help = "Check or create Academy profiles for current active ICE students."

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true")

    def handle(self, *args, **options):
        with ice_cursor(read_only=True) as cur:
            cur.execute(
                """SELECT DISTINCT u.id, u.tg_id FROM users u
                   JOIN students s ON s.user_id = u.id
                   JOIN tutors t ON t.id = s.tutor_id
                   WHERE s.status = 'active' AND t.status = 'active'"""
            )
            rows = cur.fetchall()

        User = get_user_model()
        counts = {"created": 0, "matched": 0, "conflict": 0}
        for row in rows:
            user = User.objects.filter(telegram_id=row["tg_id"]).first()
            identity = IceIdentity.objects.filter(
                telegram_id=row["tg_id"]
            ).first()
            if (
                (
                    identity
                    and (
                        identity.user_id != getattr(user, "pk", None)
                        or identity.ice_user_id != row["id"]
                    )
                )
                or (
                    user
                    and (
                        not user.is_active
                        or IceIdentity.objects.filter(user=user)
                        .exclude(ice_user_id=row["id"])
                        .exists()
                    )
                )
                or IceIdentity.objects.filter(ice_user_id=row["id"])
                .exclude(telegram_id=row["tg_id"])
                .exists()
            ):
                counts["conflict"] += 1
                continue
            if options["apply"]:
                try:
                    if not activate(row["tg_id"]):
                        continue
                except APIException:
                    counts["conflict"] += 1
                    continue
            counts["matched" if user else "created"] += 1
        self.stdout.write(str(counts))
