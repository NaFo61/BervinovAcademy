from common.models import UUIDPublicIdMixin
from django.conf import settings
from django.db import models
from django.utils.translation import gettext_lazy as _

User = settings.AUTH_USER_MODEL


class Conference(UUIDPublicIdMixin, models.Model):
    """Видеоконференция ментор ↔ участник (1-на-1)."""

    class Status(models.TextChoices):
        WAITING = "waiting", _("Ожидание")
        ACTIVE = "active", _("Идёт")
        COMPLETED = "completed", _("Завершена")
        DECLINED = "declined", _("Отклонена")
        CANCELLED = "cancelled", _("Отменена")
        EXPIRED = "expired", _("Истекла")

    mentor = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="mentor_conferences",
        verbose_name=_("Ментор"),
    )
    guest = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="guest_conferences",
        verbose_name=_("Участник"),
    )
    room_name = models.CharField(
        max_length=128,
        unique=True,
        verbose_name=_("Комната LiveKit"),
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.WAITING,
        db_index=True,
        verbose_name=_("Статус"),
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    started_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    mentor_in_room = models.BooleanField(default=False, db_index=True)
    guest_in_room = models.BooleanField(default=False, db_index=True)
    mentor_joined_at = models.DateTimeField(null=True, blank=True)
    guest_joined_at = models.DateTimeField(null=True, blank=True)
    last_mentor_left_at = models.DateTimeField(null=True, blank=True)
    last_guest_left_at = models.DateTimeField(null=True, blank=True)
    ended_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="ended_conferences",
        verbose_name=_("Завершил"),
    )

    class Meta:
        verbose_name = _("Конференция")
        verbose_name_plural = _("Конференции")
        ordering = ("-created_at",)
        indexes = [
            models.Index(
                fields=["mentor", "-created_at"],
                name="communicati_mentor__a8e4c2_idx",
            ),
            models.Index(
                fields=["guest", "-created_at"],
                name="communicati_guest_i_91f0ab_idx",
            ),
            models.Index(
                fields=["status", "-created_at"],
                name="communicati_status_4b2f11_idx",
            ),
            models.Index(
                fields=["mentor_in_room", "last_mentor_left_at"],
                name="communicati_mentor__0bc8c3_idx",
            ),
        ]

    def __str__(self):
        return f"{self.mentor} → {self.guest} ({self.status})"


class ConferenceWhiteboard(models.Model):
    """Снимок доски после созвона (PNG), не путать с AI-конспектом."""

    conference = models.OneToOneField(
        Conference,
        on_delete=models.CASCADE,
        related_name="whiteboard",
        verbose_name=_("Конференция"),
    )
    image = models.ImageField(
        upload_to="whiteboards/%Y/%m/",
        verbose_name=_("Изображение"),
    )
    snapshot_json = models.JSONField(
        null=True,
        blank=True,
        verbose_name=_("Snapshot JSON"),
    )
    exported_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="exported_whiteboards",
        verbose_name=_("Экспортировал"),
    )
    exported_at = models.DateTimeField(auto_now=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = _("Снимок доски конференции")
        verbose_name_plural = _("Снимки досок конференций")

    def __str__(self):
        return f"Whiteboard {self.conference_id}"


def lesson_summary_audio_upload_to(instance, filename):
    from pathlib import Path
    import uuid

    from django.utils import timezone

    ext = Path(filename).suffix.lower()
    if ext not in {".webm", ".ogg", ".mp3", ".wav", ".m4a", ".mp4"}:
        ext = ".webm"
    return f"lesson_summaries/{timezone.now():%Y/%m}/{uuid.uuid4().hex}{ext}"


class ConferenceLessonSummary(models.Model):
    """AI-конспект урока: аудио → расшифровка → короткий текст."""

    class Status(models.TextChoices):
        PENDING = "pending", _("Готовится")
        READY = "ready", _("Готов")
        FAILED = "failed", _("Ошибка")

    conference = models.OneToOneField(
        Conference,
        on_delete=models.CASCADE,
        related_name="lesson_summary",
        verbose_name=_("Конференция"),
    )
    audio = models.FileField(
        upload_to=lesson_summary_audio_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Аудио"),
    )
    transcript = models.TextField(
        blank=True,
        default="",
        verbose_name=_("Расшифровка"),
    )
    summary_md = models.TextField(
        blank=True,
        default="",
        verbose_name=_("Конспект"),
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
        db_index=True,
        verbose_name=_("Статус"),
    )
    error_message = models.CharField(
        max_length=500,
        blank=True,
        default="",
        verbose_name=_("Ошибка"),
    )
    created_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_lesson_summaries",
        verbose_name=_("Запросил"),
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = _("Конспект урока")
        verbose_name_plural = _("Конспекты уроков")

    def __str__(self):
        return f"LessonSummary {self.conference_id} ({self.status})"


def board_asset_upload_to(instance, filename):
    from pathlib import Path
    import uuid

    from django.utils import timezone

    ext = Path(filename).suffix.lower() or ".bin"
    return f"board_assets/{timezone.now():%Y/%m}/{uuid.uuid4().hex}{ext}"


class UserBoard(models.Model):
    """Личная доска пользователя. Не привязана к созвону и не удаляется."""

    owner = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="personal_board",
        verbose_name=_("Владелец"),
    )
    snapshot_json = models.JSONField(
        null=True,
        blank=True,
        verbose_name=_("Сохранённый рисунок"),
    )
    updated_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="updated_user_boards",
        verbose_name=_("Последний правил"),
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = _("Личная доска")
        verbose_name_plural = _("Личные доски")

    def __str__(self):
        return f"Доска {self.owner}"


class BoardAsset(UUIDPublicIdMixin, models.Model):
    """Файл для доски: хранится в академии, на доске — URL/превью."""

    uploaded_by = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="board_assets",
        verbose_name=_("Загрузил"),
    )
    file = models.FileField(
        upload_to=board_asset_upload_to,
        verbose_name=_("Файл"),
    )
    original_name = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name=_("Имя файла"),
    )
    content_type = models.CharField(
        max_length=128,
        blank=True,
        default="",
        verbose_name=_("MIME"),
    )
    size = models.PositiveIntegerField(
        default=0,
        verbose_name=_("Размер"),
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = _("Ассет доски")
        verbose_name_plural = _("Ассеты доски")
        ordering = ("-created_at",)

    def __str__(self):
        return self.original_name or str(self.public_id)


class UserNotification(UUIDPublicIdMixin, models.Model):
    """In-app уведомление пользователя."""

    class Kind(models.TextChoices):
        CONFERENCE_INVITE = "conference_invite", _("Приглашение на созвон")
        SUBSCRIPTION_EXPIRING = (
            "subscription_expiring",
            _("Скоро закончится тариф"),
        )
        MENTOR_MESSAGE = "mentor_message", _("Сообщение от ментора")
        STUDY_REMINDER = "study_reminder", _("Напоминание об учёбе")
        STREAK_REMINDER = "streak_reminder", _("Streak под угрозой")
        TASK_ASSIGNED = "task_assigned", _("Задание от преподавателя")

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="notifications",
        verbose_name=_("Пользователь"),
    )
    kind = models.CharField(
        max_length=32,
        choices=Kind.choices,
        verbose_name=_("Тип"),
    )
    title = models.CharField(max_length=255, verbose_name=_("Заголовок"))
    body = models.TextField(blank=True, verbose_name=_("Текст"))
    action_path = models.CharField(
        max_length=255,
        blank=True,
        verbose_name=_("Куда открыть на сайте"),
    )
    conference = models.ForeignKey(
        Conference,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="notifications",
        verbose_name=_("Конференция"),
    )
    read_at = models.DateTimeField(null=True, blank=True)
    dismissed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = _("Уведомление")
        verbose_name_plural = _("Уведомления")
        ordering = ("-created_at",)
        indexes = [
            models.Index(
                fields=["user", "-created_at"],
                name="communicati_user_id_6d8e21_idx",
            ),
            models.Index(
                fields=["user", "dismissed_at", "-created_at"],
                name="communicati_user_id_2c7a55_idx",
            ),
        ]

    def __str__(self):
        return f"{self.user}: {self.title}"


class DirectThread(UUIDPublicIdMixin, models.Model):
    """Единый диалог ментор ↔ студент."""

    mentor = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="mentor_chat_threads",
        verbose_name=_("Ментор"),
    )
    student = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="student_chat_threads",
        verbose_name=_("Студент"),
    )
    last_message_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        verbose_name=_("Последнее сообщение"),
    )
    mentor_last_read_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name=_("Ментор прочитал до"),
    )
    student_last_read_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name=_("Студент прочитал до"),
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = _("Диалог")
        verbose_name_plural = _("Диалоги")
        ordering = ("-last_message_at", "-created_at")
        constraints = [
            models.UniqueConstraint(
                fields=("mentor", "student"),
                name="communicati_mentor__chat_uniq",
            ),
        ]
        indexes = [
            models.Index(
                fields=["mentor", "-last_message_at"],
                name="communicati_mentor__chat_idx",
            ),
            models.Index(
                fields=["student", "-last_message_at"],
                name="communicati_student_chat_idx",
            ),
        ]

    def __str__(self):
        return f"{self.mentor} ↔ {self.student}"


def chat_attachment_upload_to(instance, filename):
    from pathlib import Path
    import uuid

    from django.utils import timezone

    allowed = {
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".gif",
        ".mp4",
        ".webm",
        ".mov",
    }
    ext = Path(filename).suffix.lower()
    if ext not in allowed:
        ext = ".bin"
    return f"chat/{timezone.now():%Y/%m}/{uuid.uuid4().hex}{ext}"


class ChatMessage(UUIDPublicIdMixin, models.Model):
    """Сообщение в диалоге ментор ↔ студент."""

    class Kind(models.TextChoices):
        TEXT = "text", _("Текст")
        SYSTEM = "system", _("Системное")
        IMAGE = "image", _("Изображение")
        VIDEO = "video", _("Видео")
        ALBUM = "album", _("Альбом")
        CODE = "code", _("Код")

    class SystemEvent(models.TextChoices):
        CONFERENCE_INVITED = "conference_invited", _("Приглашение на созвон")
        CONFERENCE_STARTED = "conference_started", _("Созвон начался")
        CONFERENCE_REJOINED = "conference_rejoined", _("Вернулся в созвон")
        CONFERENCE_ENDED = "conference_ended", _("Созвон завершён")
        CONFERENCE_DECLINED = "conference_declined", _("Созвон отклонён")
        CONFERENCE_CANCELLED = "conference_cancelled", _("Созвон отменён")

    class Source(models.TextChoices):
        SITE = "site", _("Сайт")
        TELEGRAM = "telegram", _("Telegram")

    thread = models.ForeignKey(
        DirectThread,
        on_delete=models.CASCADE,
        related_name="messages",
        verbose_name=_("Диалог"),
    )
    kind = models.CharField(
        max_length=16,
        choices=Kind.choices,
        default=Kind.TEXT,
        db_index=True,
        verbose_name=_("Тип"),
    )
    sender = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="chat_messages_sent",
        verbose_name=_("Отправитель"),
    )
    body = models.TextField(
        blank=True,
        default="",
        verbose_name=_("Текст"),
    )
    attachment = models.FileField(
        upload_to=chat_attachment_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Вложение"),
    )
    code_language = models.CharField(
        max_length=32,
        blank=True,
        default="",
        verbose_name=_("Язык кода"),
    )
    reply_to = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="replies",
        verbose_name=_("Ответ на"),
    )
    forwarded_from = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="forwards",
        verbose_name=_("Переслано из"),
    )
    is_deleted = models.BooleanField(default=False, verbose_name=_("Удалено"))
    edited_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name=_("Изменено"),
    )
    show_edited = models.BooleanField(
        default=False,
        verbose_name=_("Показывать метку «изменено»"),
    )
    conference = models.ForeignKey(
        Conference,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="chat_messages",
        verbose_name=_("Конференция"),
    )
    system_event = models.CharField(
        max_length=32,
        blank=True,
        default="",
        db_index=True,
        verbose_name=_("Системное событие"),
    )
    system_payload = models.JSONField(
        null=True,
        blank=True,
        verbose_name=_("Данные события"),
    )
    source = models.CharField(
        max_length=16,
        choices=Source.choices,
        default=Source.SITE,
        db_index=True,
        verbose_name=_("Источник"),
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = _("Сообщение чата")
        verbose_name_plural = _("Сообщения чата")
        ordering = ("created_at",)
        indexes = [
            models.Index(
                fields=["thread", "-created_at"],
                name="communicati_thread__chat_idx",
            ),
        ]

    def __str__(self):
        return f"ChatMessage {self.public_id}"


class ChatMessageAttachment(models.Model):
    """Файл в сообщении чата (одно фото/видео или элемент альбома)."""

    class Kind(models.TextChoices):
        IMAGE = "image", _("Изображение")
        VIDEO = "video", _("Видео")

    message = models.ForeignKey(
        ChatMessage,
        on_delete=models.CASCADE,
        related_name="attachments",
        verbose_name=_("Сообщение"),
    )
    file = models.FileField(
        upload_to=chat_attachment_upload_to,
        verbose_name=_("Файл"),
    )
    kind = models.CharField(
        max_length=16,
        choices=Kind.choices,
        verbose_name=_("Тип"),
    )
    sort_order = models.PositiveSmallIntegerField(
        default=0,
        verbose_name=_("Порядок"),
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = _("Вложение чата")
        verbose_name_plural = _("Вложения чата")
        ordering = ("sort_order", "id")

    def __str__(self):
        return f"ChatAttachment {self.pk} ({self.kind})"
