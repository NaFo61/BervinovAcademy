from common.models import UUIDPublicIdMixin
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F
from django.utils.text import slugify
from django.utils.translation import gettext_lazy as _
from unidecode import unidecode

User = settings.AUTH_USER_MODEL


def _next_order_index(model_cls, **filters):
    """
    Следующий порядковый номер в рамках queryset
    """
    max_val = model_cls.objects.filter(**filters).aggregate(
        m=models.Max("order_index")
    )["m"]
    return (max_val or 0) + 1


MODULE_ORDER_HELP = _(
    "Порядок среди всех уроков контейнера (теория, тесты, задачи с кодом)"
)

VIDEO_URL_HELP = _("Ссылка на YouTube, Rutube или VK Видео (необязательно)")


def _lesson_video_upload_to(instance, filename):
    return f"lesson_videos/{instance.__class__.__name__.lower()}/{filename}"


def _validate_module_order_index(instance):
    from content.lesson_parent import validate_lesson_order_index

    validate_lesson_order_index(instance)


def _save_module_lesson_order(instance):
    from content.lesson_parent import save_lesson_order

    save_lesson_order(instance)


def _delete_module_lesson(instance):
    from content.lesson_parent import delete_lesson_with_order_shift

    delete_lesson_with_order_shift(instance)


def _clean_lesson_parent(instance):
    from content.lesson_parent import validate_lesson_parent

    validate_lesson_parent(instance)


class Technology(UUIDPublicIdMixin, models.Model):
    name = models.CharField(
        max_length=100, unique=True, verbose_name=_("Название технологии")
    )

    class Meta:
        verbose_name = _("Технология")
        verbose_name_plural = _("Технологии")
        ordering = ("name",)

    def __str__(self):
        return self.name


class Course(UUIDPublicIdMixin, models.Model):
    title = models.CharField(max_length=200, verbose_name=_("Название курса"))
    slug = models.SlugField(
        max_length=200, unique=True, verbose_name=_("URL адрес")
    )
    description = models.TextField(verbose_name=_("Описание"))
    image = models.ImageField(
        upload_to="courses/images/",
        verbose_name=_("Обложка курса"),
        null=True,
        blank=True,
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активен"))
    created_at = models.DateTimeField(
        auto_now_add=True, verbose_name=_("Дата создания")
    )
    technology = models.ManyToManyField(
        Technology,
        blank=True,
        verbose_name=_("Технологии"),
        related_name="courses",
    )
    mentor = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="mentored_courses",
        verbose_name=_("Ментор курса"),
        limit_choices_to={"role__in": ("mentor", "admin")},
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ курса"),
        blank=True,
        help_text=_(
            "Дополнение к общему промпту для всех уроков курса. "
            "Плейсхолдеры: {{condition}}, {{instructions}}, {{tests}}, "
            "{{title}}, {{course}}, {{module}}, {{kind}}, {{code}}."
        ),
    )

    class Meta:
        verbose_name = _("Курс")
        verbose_name_plural = _("Курсы")
        ordering = ("-created_at", "-pk")

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = slugify(unidecode(self.title))
        super().save(*args, **kwargs)


class Module(UUIDPublicIdMixin, models.Model):
    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="modules",
        verbose_name=_("Курс"),
    )
    title = models.CharField(max_length=200, verbose_name=_("Название модуля"))
    description = models.TextField(
        verbose_name=_("Описание модуля"), blank=True
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ модуля"),
        blank=True,
        help_text=_(
            "Дополнение к общему и курсовому промпту для уроков модуля. "
            "Можно вставить {{condition}} / {{instructions}}, чтобы "
            "модель видела текст задания. Плейсхолдеры: {{condition}}, "
            "{{instructions}}, {{tests}}, {{title}}, {{course}}, "
            "{{module}}, {{kind}}, {{code}}."
        ),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активен"))
    indexes = [
        models.Index(fields=["course", "order_index"]),
    ]

    class Meta:
        verbose_name = _("Модуль")
        verbose_name_plural = _("Модули")
        ordering = ("order_index",)
        unique_together = ("course", "order_index")

    def __str__(self):
        return f"{self.course.title} - {self.title}"

    def save(self, *args, **kwargs):
        if self._state.adding:
            self.order_index = _next_order_index(
                Module, course_id=self.course_id
            )
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        course = self.course
        deleted_index = self.order_index
        super().delete(*args, **kwargs)
        affected_modules = Module.objects.filter(
            course=course, order_index__gt=deleted_index
        )
        for module in affected_modules:
            module.order_index -= 1
            module.save()


class Exam(UUIDPublicIdMixin, models.Model):
    """Контрольная работа (КР) — контейнер заданий с таймером и правилами."""

    class NavigationMode(models.TextChoices):
        FREE = "free", _("Свободная навигация")
        LINEAR = "linear", _("Строго по порядку")

    class TabPolicy(models.TextChoices):
        LOG_ONLY = "log_only", _("Только логирование")
        WARN = "warn", _("Предупреждения")

    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="exams",
        verbose_name=_("Курс"),
    )
    title = models.CharField(max_length=200, verbose_name=_("Название"))
    description = models.TextField(verbose_name=_("Описание"), blank=True)
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер в курсе"),
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активна"))
    duration_minutes = models.PositiveIntegerField(
        default=45,
        verbose_name=_("Длительность (мин)"),
        help_text=_("Таймер с момента «Начать»"),
    )
    navigation_mode = models.CharField(
        max_length=10,
        choices=NavigationMode.choices,
        default=NavigationMode.FREE,
        verbose_name=_("Навигация между заданиями"),
    )
    tab_policy = models.CharField(
        max_length=10,
        choices=TabPolicy.choices,
        default=TabPolicy.LOG_ONLY,
        verbose_name=_("Политика переключения вкладок"),
    )
    tab_warn_limit = models.PositiveSmallIntegerField(
        default=2,
        verbose_name=_("Лимит предупреждений"),
        help_text=_("После лимита — автосдача с текущими ответами"),
    )
    mentor_unlock_required = models.BooleanField(
        default=False,
        verbose_name=_("Нужно разрешение ментора"),
        help_text=_("Доступ к старту только после одобрения ментора"),
    )
    pass_score_percent = models.PositiveSmallIntegerField(
        default=60,
        validators=[MinValueValidator(1), MaxValueValidator(100)],
        verbose_name=_("Порог зачёта (%)"),
    )
    prerequisite_modules = models.ManyToManyField(
        Module,
        blank=True,
        related_name="required_for_exams",
        verbose_name=_("Обязательные модули"),
        help_text=_("Нужно пройти эти модули перед стартом КР"),
    )

    class Meta:
        verbose_name = _("Контрольная работа")
        verbose_name_plural = _("Контрольные работы")
        ordering = ("order_index",)
        unique_together = ("course", "order_index")

    def __str__(self):
        return f"{self.course.title} — {self.title}"

    def save(self, *args, **kwargs):
        if self._state.adding:
            self.order_index = _next_order_index(
                Exam, course_id=self.course_id
            )
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        course = self.course
        deleted_index = self.order_index
        super().delete(*args, **kwargs)
        for exam in Exam.objects.filter(
            course=course, order_index__gt=deleted_index
        ):
            exam.order_index -= 1
            exam.save(update_fields=["order_index"])


class LessonTheory(UUIDPublicIdMixin, models.Model):
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name="lessons_theories",
        verbose_name=_("Модуль"),
        null=True,
        blank=True,
    )
    exam = models.ForeignKey(
        Exam,
        on_delete=models.CASCADE,
        related_name="lessons_theories",
        verbose_name=_("Контрольная"),
        null=True,
        blank=True,
    )
    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="course_lessons_theories",
        verbose_name=_("Курс"),
        null=True,
        blank=True,
        help_text=_("Урок на уровне курса (без модуля и КР)"),
    )
    title = models.CharField(max_length=200, verbose_name=_("Название урока"))
    content = models.TextField(verbose_name=_("Содержание урока"))
    blocks = models.JSONField(
        default=list,
        blank=True,
        verbose_name=_("Блоки теории"),
        help_text=_(
            "Порядок урока: текст, картинка, заголовок, важно. "
            "Пустой список — показываем поле «Содержание»."
        ),
    )
    comment = models.TextField(
        verbose_name=_("Заметка преподавателя"),
        blank=True,
        help_text=_(
            "Пояснение от преподавателя на вкладке материала (не путать с комментариями учеников)"
        ),
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ (урок)"),
        blank=True,
        help_text=_(
            "Дополнение к общему / курсу / модулю для этого урока. "
            "Плейсхолдеры: {{condition}}, {{instructions}}, {{tests}}, "
            "{{title}}, {{course}}, {{module}}, {{kind}}, {{code}}."
        ),
    )
    solution_text = models.TextField(
        verbose_name=_("Текст эталонного решения"),
        blank=True,
        help_text=_("Только для заданий с ответом; у теории не используется"),
    )
    video_url = models.URLField(
        max_length=500,
        blank=True,
        verbose_name=_("Ссылка на видео"),
        help_text=_("Видео к уроку (не эталонное решение)"),
    )
    video_file = models.FileField(
        upload_to=_lesson_video_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Видеофайл"),
        help_text=_("Видео к уроку (не эталонное решение)"),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
        help_text=MODULE_ORDER_HELP,
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активен"))
    indexes = [
        models.Index(fields=["module", "order_index"]),
    ]

    class Meta:
        verbose_name = _("Теоретический урок")
        verbose_name_plural = _("Теоретические уроки")
        ordering = ("order_index",)

    def __str__(self):
        parent = self.module or self.exam or self.course
        return f"{parent} - {self.title}"

    def save(self, *args, **kwargs):
        _save_module_lesson_order(self)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        _delete_module_lesson(self)

    def clean(self):
        super().clean()
        _clean_lesson_parent(self)
        _validate_module_order_index(self)


class LessonRadioQuestion(UUIDPublicIdMixin, models.Model):
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name="lessons_radio_questions",
        verbose_name=_("Модуль"),
        null=True,
        blank=True,
    )
    exam = models.ForeignKey(
        Exam,
        on_delete=models.CASCADE,
        related_name="lessons_radio_questions",
        verbose_name=_("Контрольная"),
        null=True,
        blank=True,
    )
    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="course_lessons_radio_questions",
        verbose_name=_("Курс"),
        null=True,
        blank=True,
    )
    title = models.CharField(
        max_length=200, verbose_name=_("Название вопроса")
    )
    question_text = models.TextField(verbose_name=_("Текст вопроса"))
    comment = models.TextField(
        verbose_name=_("Заметка преподавателя"),
        blank=True,
        help_text=_("Пояснение к заданию на вкладке «Задание»"),
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ (урок)"),
        blank=True,
        help_text=_(
            "Дополнение к общему / курсу / модулю для этого урока. "
            "Плейсхолдеры: {{condition}}, {{instructions}}, {{tests}}, "
            "{{title}}, {{course}}, {{module}}, {{kind}}, {{code}}."
        ),
    )
    explanation = models.TextField(
        verbose_name=_("Пояснение"),
        blank=True,
        help_text=_(
            "Краткий комментарий после ответа (правильного или неверного)"
        ),
    )
    solution_text = models.TextField(
        verbose_name=_("Текст эталонного решения"),
        blank=True,
        help_text=_(
            "HTML или текст: код в <pre><code>, картинки, списки — показывается в обсуждении после разблокировки"
        ),
    )
    video_url = models.URLField(
        max_length=500,
        blank=True,
        verbose_name=_("Ссылка на видео"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    video_file = models.FileField(
        upload_to=_lesson_video_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Видеофайл"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
        help_text=MODULE_ORDER_HELP,
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активен"))
    points = models.PositiveIntegerField(
        default=1,
        verbose_name=_("Баллы"),
        help_text=_("Количество баллов за правильный ответ"),
    )

    class Meta:
        verbose_name = _("Урок с радио-кнопками")
        verbose_name_plural = _("Уроки с радио-кнопками")
        ordering = ("order_index",)

    def __str__(self):
        parent = self.module or self.exam or self.course
        return f"{parent} - {self.title}"

    def save(self, *args, **kwargs):
        _save_module_lesson_order(self)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        _delete_module_lesson(self)

    def clean(self):
        super().clean()
        _clean_lesson_parent(self)
        _validate_module_order_index(self)

    def get_correct_answer(self):
        return self.answers.filter(is_correct=True).first()


class RadioAnswerOption(UUIDPublicIdMixin, models.Model):
    question = models.ForeignKey(
        LessonRadioQuestion,
        on_delete=models.CASCADE,
        related_name="answers",
        verbose_name=_("Вопрос"),
    )
    text = models.CharField(max_length=500, verbose_name=_("Текст ответа"))
    is_correct = models.BooleanField(
        default=False, verbose_name=_("Правильный ответ")
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
    )

    class Meta:
        verbose_name = _("Вариант ответа")
        verbose_name_plural = _("Варианты ответов")
        ordering = ("order_index",)
        unique_together = ("question", "order_index")

    def __str__(self):
        return f"{self.question.title[:50]} - {self.text[:50]}"

    def save(self, *args, **kwargs):
        if self._state.adding:
            self.order_index = _next_order_index(
                RadioAnswerOption, question_id=self.question_id
            )
        super().save(*args, **kwargs)


class LessonCheckBoxQuestion(UUIDPublicIdMixin, models.Model):
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name="lessons_checkbox_questions",
        verbose_name=_("Модуль"),
        null=True,
        blank=True,
    )
    exam = models.ForeignKey(
        Exam,
        on_delete=models.CASCADE,
        related_name="lessons_checkbox_questions",
        verbose_name=_("Контрольная"),
        null=True,
        blank=True,
    )
    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="course_lessons_checkbox_questions",
        verbose_name=_("Курс"),
        null=True,
        blank=True,
    )
    title = models.CharField(
        max_length=200, verbose_name=_("Название вопроса")
    )
    question_text = models.TextField(verbose_name=_("Текст вопроса"))
    comment = models.TextField(
        verbose_name=_("Заметка преподавателя"),
        blank=True,
        help_text=_("Пояснение к заданию на вкладке «Задание»"),
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ (урок)"),
        blank=True,
        help_text=_(
            "Дополнение к общему / курсу / модулю для этого урока. "
            "Плейсхолдеры: {{condition}}, {{instructions}}, {{tests}}, "
            "{{title}}, {{course}}, {{module}}, {{kind}}, {{code}}."
        ),
    )
    explanation = models.TextField(
        verbose_name=_("Пояснение"),
        blank=True,
        help_text=_(
            "Краткий комментарий после ответа (правильного или неверного)"
        ),
    )
    solution_text = models.TextField(
        verbose_name=_("Текст эталонного решения"),
        blank=True,
        help_text=_(
            "HTML или текст: код в <pre><code>, картинки, списки — показывается в обсуждении после разблокировки"
        ),
    )
    video_url = models.URLField(
        max_length=500,
        blank=True,
        verbose_name=_("Ссылка на видео"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    video_file = models.FileField(
        upload_to=_lesson_video_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Видеофайл"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
        help_text=MODULE_ORDER_HELP,
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активен"))
    points = models.PositiveIntegerField(
        default=1,
        verbose_name=_("Баллы"),
        help_text=_("Количество баллов за полностью правильный ответ"),
    )

    indexes = [
        models.Index(fields=["module", "order_index"]),
    ]

    class Meta:
        verbose_name = _("Урок с чекбоксами")
        verbose_name_plural = _("Уроки с чекбоксами")
        ordering = ("order_index",)

    def __str__(self):
        parent = self.module or self.exam or self.course
        return f"{parent} - {self.title}"

    def save(self, *args, **kwargs):
        _save_module_lesson_order(self)
        super().save(*args, **kwargs)

    def get_correct_answers(self):
        return self.answers.filter(is_correct=True)

    def delete(self, *args, **kwargs):
        _delete_module_lesson(self)

    def clean(self):
        super().clean()
        _clean_lesson_parent(self)
        _validate_module_order_index(self)


class CheckBoxAnswerOption(UUIDPublicIdMixin, models.Model):
    question = models.ForeignKey(
        LessonCheckBoxQuestion,
        on_delete=models.CASCADE,
        related_name="answers",
        verbose_name=_("Вопрос"),
    )
    text = models.CharField(max_length=500, verbose_name=_("Текст ответа"))
    is_correct = models.BooleanField(
        default=False, verbose_name=_("Правильный ответ")
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
    )

    class Meta:
        verbose_name = _("Вариант ответа для чекбокса")
        verbose_name_plural = _("Варианты ответов для чекбоксов")
        ordering = ("order_index",)
        unique_together = ("question", "order_index")

    def __str__(self):
        return f"{self.question.title[:50]} - {self.text[:50]}"

    def save(self, *args, **kwargs):
        if self._state.adding:
            self.order_index = _next_order_index(
                CheckBoxAnswerOption, question_id=self.question_id
            )
        super().save(*args, **kwargs)


class LessonShortAnswer(UUIDPublicIdMixin, models.Model):
    """Урок с кратким ответом (строка / число в стиле ЕГЭ)."""

    class AnswerNormalize(models.TextChoices):
        STRIP_CASEFOLD = "strip_casefold", _("Trim + пробелы + без регистра")
        EXACT = "exact", _("Точное совпадение")
        NUMERIC = "numeric", _("Числовое (зарезервировано)")

    archive_task = models.ForeignKey(
        "TaskArchiveItem",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="linked_lessons",
    )
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name="lessons_short_answers",
        verbose_name=_("Модуль"),
        null=True,
        blank=True,
    )
    exam = models.ForeignKey(
        Exam,
        on_delete=models.CASCADE,
        related_name="lessons_short_answers",
        verbose_name=_("Контрольная"),
        null=True,
        blank=True,
    )
    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="course_lessons_short_answers",
        verbose_name=_("Курс"),
        null=True,
        blank=True,
    )
    title = models.CharField(
        max_length=200, verbose_name=_("Название вопроса")
    )
    question_text = models.TextField(verbose_name=_("Текст вопроса"))
    correct_answer = models.CharField(
        max_length=500,
        verbose_name=_("Эталонный ответ"),
        help_text=_("Не отдаётся ученику в API"),
    )
    answer_normalize = models.CharField(
        max_length=32,
        choices=AnswerNormalize.choices,
        default=AnswerNormalize.STRIP_CASEFOLD,
        verbose_name=_("Нормализация ответа"),
    )
    comment = models.TextField(
        verbose_name=_("Заметка преподавателя"),
        blank=True,
        help_text=_("Пояснение к заданию на вкладке «Задание»"),
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ (урок)"),
        blank=True,
        help_text=_(
            "Дополнение к общему / курсу / модулю для этого урока. "
            "Плейсхолдеры: {{condition}}, {{instructions}}, {{tests}}, "
            "{{title}}, {{course}}, {{module}}, {{kind}}, {{code}}."
        ),
    )
    explanation = models.TextField(
        verbose_name=_("Пояснение"),
        blank=True,
        help_text=_(
            "Краткий комментарий после ответа (правильного или неверного)"
        ),
    )
    solution_text = models.TextField(
        verbose_name=_("Текст эталонного решения"),
        blank=True,
        help_text=_(
            "HTML или текст: показывается в обсуждении после разблокировки"
        ),
    )
    video_url = models.URLField(
        max_length=500,
        blank=True,
        verbose_name=_("Ссылка на видео"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    video_file = models.FileField(
        upload_to=_lesson_video_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Видеофайл"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
        help_text=MODULE_ORDER_HELP,
    )
    is_active = models.BooleanField(default=True, verbose_name=_("Активен"))
    points = models.PositiveIntegerField(
        default=1,
        verbose_name=_("Баллы"),
        help_text=_("Количество баллов за правильный ответ"),
    )

    class Meta:
        verbose_name = _("Урок с кратким ответом")
        verbose_name_plural = _("Уроки с кратким ответом")
        ordering = ("order_index",)
        indexes = [
            models.Index(fields=["module", "order_index"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("module", "archive_task"),
                name="unique_archive_task_per_module",
            )
        ]

    def __str__(self):
        parent = self.module or self.exam or self.course
        return f"{parent} - {self.title}"

    def save(self, *args, **kwargs):
        _save_module_lesson_order(self)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        _delete_module_lesson(self)

    def clean(self):
        super().clean()
        _clean_lesson_parent(self)
        _validate_module_order_index(self)

    @property
    def effective_question_text(self):
        return (
            self.archive_task.body
            if self.archive_task_id
            else self.question_text
        )

    @property
    def effective_correct_answer(self):
        return (
            self.archive_task.answer_key
            if self.archive_task_id
            else self.correct_answer
        )

    @property
    def effective_solution_text(self):
        return (
            self.archive_task.solution_text
            if self.archive_task_id
            else self.solution_text
        )

    def check_answer(self, user_answer: str) -> bool:
        from content.short_answer import answers_match

        return answers_match(
            self.effective_correct_answer,
            user_answer,
            mode=self.answer_normalize,
        )


class CodingChallenge(UUIDPublicIdMixin, models.Model):
    """Задача по программированию"""

    DIFFICULTY_CHOICES = [
        ("beginner", _("Начинающий")),
        ("easy", _("Легкий")),
        ("medium", _("Средний")),
        ("hard", _("Сложный")),
        ("expert", _("Эксперт")),
    ]

    title = models.CharField(max_length=200, verbose_name=_("Название задачи"))
    description = models.TextField(verbose_name=_("Описание задачи"))
    instructions = models.TextField(
        verbose_name=_("Инструкция по выполнению"),
        help_text=_("Подробная инструкция для пользователя"),
    )
    comment = models.TextField(
        verbose_name=_("Заметка преподавателя"),
        blank=True,
        help_text=_("Пояснение к задаче на вкладке «Задание»"),
    )
    solution_text = models.TextField(
        verbose_name=_("Текст эталонного решения"),
        blank=True,
        help_text=_(
            "HTML или текст: код в <pre><code>, картинки, списки — показывается в обсуждении после разблокировки"
        ),
    )
    video_url = models.URLField(
        max_length=500,
        blank=True,
        verbose_name=_("Ссылка на видео"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    video_file = models.FileField(
        upload_to=_lesson_video_upload_to,
        blank=True,
        null=True,
        verbose_name=_("Видеофайл"),
        help_text=_("Видео-разбор в блоке обсуждения"),
    )
    initial_code = models.TextField(
        verbose_name=_("Начальный код"),
        blank=True,
        help_text=_("Код, который будет показан пользователю как стартовый"),
    )
    solution_template = models.TextField(
        verbose_name=_("Шаблон решения"),
        help_text=_("Шаблон с местами для заполнения {{placeholder}}"),
    )
    assistant_prompt = models.TextField(
        verbose_name=_("Промпт ИИ (урок)"),
        blank=True,
        help_text=_(
            "Дополнение к общему / курсу / модулю для этого урока. "
            "Плейсхолдеры: {{condition}}, {{instructions}}, {{tests}}, "
            "{{title}}, {{course}}, {{module}}, {{kind}}, {{code}}."
        ),
    )
    difficulty = models.CharField(
        max_length=20,
        choices=DIFFICULTY_CHOICES,
        default="medium",
        verbose_name=_("Сложность"),
    )
    points = models.PositiveIntegerField(
        default=10,
        validators=[MinValueValidator(1), MaxValueValidator(100)],
        verbose_name=_("Баллы"),
    )
    time_limit_ms = models.PositiveIntegerField(
        default=2000,
        validators=[MinValueValidator(1), MaxValueValidator(10_000)],
        verbose_name=_("Лимит времени (мс)"),
        help_text=_(
            "Максимальное время выполнения решения в миллисекундах "
            "(не больше 10000)"
        ),
    )
    memory_limit_mb = models.PositiveIntegerField(
        default=256,
        validators=[MinValueValidator(32), MaxValueValidator(512)],
        verbose_name=_("Лимит памяти (МБ)"),
        help_text=_(
            "Максимальное использование памяти в мегабайтах " "(не больше 512)"
        ),
    )

    # Связи с существующими моделями
    course = models.ForeignKey(
        Course,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="challenges",
        verbose_name=_("Курс"),
    )
    module = models.ForeignKey(
        Module,
        on_delete=models.CASCADE,
        related_name="challenges",
        verbose_name=_("Модуль"),
        null=True,
        blank=True,
    )
    exam = models.ForeignKey(
        Exam,
        on_delete=models.CASCADE,
        related_name="challenges",
        verbose_name=_("Контрольная"),
        null=True,
        blank=True,
    )

    is_active = models.BooleanField(default=True, verbose_name=_("Активна"))
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
        help_text=MODULE_ORDER_HELP,
    )
    created_at = models.DateTimeField(
        auto_now_add=True, verbose_name=_("Дата создания")
    )
    updated_at = models.DateTimeField(
        auto_now=True, verbose_name=_("Дата обновления")
    )

    class Meta:
        verbose_name = _("Задача")
        verbose_name_plural = _("Задачи")
        ordering = ("order_index", "difficulty", "title")
        indexes = [
            models.Index(fields=["course", "order_index"]),
            models.Index(fields=["module", "order_index"]),
            models.Index(fields=["difficulty", "is_active"]),
        ]

    def __str__(self):
        return self.title

    def save(self, *args, **kwargs):
        from content.lesson_parent import sync_coding_challenge_course

        sync_coding_challenge_course(self)
        _save_module_lesson_order(self)
        super().save(*args, **kwargs)

    def clean(self):
        super().clean()
        _clean_lesson_parent(self)
        _validate_module_order_index(self)

    def get_max_score(self):
        """Максимальный возможный балл за задачу"""
        return self.points

    @property
    def success_rate(self):
        """Процент успешных решений"""
        total = self.submissions.filter(status="completed").count()
        if total == 0:
            return 0
        successful = self.submissions.filter(
            status="completed",
            tests_passed=F("total_tests"),
            total_tests__gt=0,
        ).count()
        return round((successful / total) * 100, 1)

    def delete(self, *args, **kwargs):
        _delete_module_lesson(self)


class TestCase(UUIDPublicIdMixin, models.Model):

    challenge = models.ForeignKey(
        CodingChallenge,
        on_delete=models.CASCADE,
        related_name="test_cases",
        verbose_name=_("Задача"),
    )
    input_data = models.TextField(
        verbose_name=_("Входные данные"),
        help_text=_("Входные данные для теста"),
    )
    expected_output = models.TextField(
        verbose_name=_("Ожидаемый вывод"),
        help_text=_("Ожидаемый вывод программы"),
    )
    is_hidden = models.BooleanField(
        default=False,
        verbose_name=_("Скрытый тест"),
        help_text=_("Скрытые тесты не показываются пользователю"),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        validators=[MinValueValidator(1)],
        verbose_name=_("Порядковый номер"),
    )

    class Meta:
        verbose_name = _("Тестовый случай")
        verbose_name_plural = _("Тестовые случаи")
        ordering = ("order_index",)
        unique_together = ("challenge", "order_index")

    def __str__(self):
        return f"{self.challenge.title} - Тест {self.order_index}"

    def save(self, *args, **kwargs):
        if self._state.adding:
            self.order_index = _next_order_index(
                TestCase, challenge_id=self.challenge_id
            )
        super().save(*args, **kwargs)

    def clean(self):
        if self.pk:
            return

        max_order = TestCase.objects.filter(
            challenge=self.challenge
        ).aggregate(models.Max("order_index"))["order_index__max"]

        if max_order and self.order_index > max_order + 1:
            raise ValidationError(
                {
                    "order_index": _(
                        "Порядковый номер не может быть больше %(max)d "
                        "(следующая доступная позиция)"
                    )
                    % {"max": max_order + 1}
                }
            )


def lesson_attachment_upload_to(instance, filename):
    from content.attachments import lesson_attachment_upload_to as _path

    return _path(instance, filename)


class LessonAttachment(UUIDPublicIdMixin, models.Model):
    """Материал преподавателя к заданию (не сдача ученика)."""

    theory = models.ForeignKey(
        LessonTheory,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
        verbose_name=_("Теория"),
    )
    radio = models.ForeignKey(
        LessonRadioQuestion,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
        verbose_name=_("Radio"),
    )
    checkbox = models.ForeignKey(
        LessonCheckBoxQuestion,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
        verbose_name=_("Checkbox"),
    )
    short_answer = models.ForeignKey(
        LessonShortAnswer,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
        verbose_name=_("Краткий ответ"),
    )
    coding = models.ForeignKey(
        CodingChallenge,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
        verbose_name=_("Задача с кодом"),
    )
    archive_task = models.ForeignKey(
        "TaskArchiveItem",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="attachments",
    )
    file = models.FileField(
        upload_to=lesson_attachment_upload_to,
        verbose_name=_("Файл"),
    )
    original_name = models.CharField(
        max_length=255,
        verbose_name=_("Имя файла"),
    )
    content_type = models.CharField(
        max_length=128,
        blank=True,
        verbose_name=_("MIME-тип"),
    )
    size = models.PositiveIntegerField(
        default=0,
        verbose_name=_("Размер, байт"),
    )
    uploaded_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lesson_attachments",
        verbose_name=_("Загрузил"),
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = _("Файл задания")
        verbose_name_plural = _("Файлы заданий")
        ordering = ("created_at", "id")

    def __str__(self):
        return self.original_name or f"Attachment {self.public_id}"


class EgeInformaticsPrototype(models.Model):
    """Тип задания ЕГЭ по информатике. Название одно на все карточки."""

    code = models.CharField(
        max_length=8,
        unique=True,
        verbose_name=_("Код"),
    )
    task_number = models.PositiveSmallIntegerField(
        validators=[MinValueValidator(1), MaxValueValidator(27)],
        verbose_name=_("Номер задания ЕГЭ"),
    )
    title = models.CharField(
        max_length=80,
        verbose_name=_("Название"),
    )
    aliases = models.JSONField(
        default=list,
        blank=True,
        verbose_name=_("Старые подписи"),
    )
    sort_order = models.PositiveIntegerField(
        default=1,
        verbose_name=_("Порядок"),
    )

    class Meta:
        verbose_name = _("Прототип ЕГЭ по информатике")
        verbose_name_plural = _("Прототипы ЕГЭ по информатике")
        ordering = ("sort_order", "code")
        constraints = [
            models.UniqueConstraint(
                fields=("task_number", "title"),
                name="content_ege_proto_number_title_uniq",
            )
        ]

    def __str__(self):
        return self.title


class TaskArchiveItem(UUIDPublicIdMixin, models.Model):
    """Карточка полки заданий: номер, прототип и короткий заголовок."""

    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="task_archive_items",
        verbose_name=_("Курс"),
    )
    task_number = models.PositiveIntegerField(
        validators=[MinValueValidator(1)],
        verbose_name=_("Номер задания"),
    )
    prototype = models.ForeignKey(
        EgeInformaticsPrototype,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="archive_items",
        verbose_name=_("Прототип ЕГЭ"),
    )
    prototype_name = models.CharField(
        max_length=80,
        verbose_name=_("Прототип"),
    )
    short_title = models.CharField(
        max_length=200,
        verbose_name=_("Короткое название"),
    )
    body = models.TextField(
        blank=True,
        verbose_name=_("Текст задания"),
    )
    answer_key = models.TextField(
        blank=True,
        verbose_name=_("Ответ для преподавателя"),
    )
    kege_number = models.CharField(
        max_length=20,
        unique=True,
        null=True,
        blank=True,
        verbose_name=_("Номер из КЭГЭ"),
    )
    solution_text = models.TextField(blank=True, verbose_name=_("Решение"))
    explanation_blocks = models.JSONField(
        default=list,
        blank=True,
        verbose_name=_("Объяснение"),
        help_text=_("Страница разбора: текст, картинка, заголовок, важно."),
    )
    import_key = models.CharField(
        max_length=64,
        null=True,
        blank=True,
        verbose_name=_("Ключ импорта"),
    )
    source_kind = models.CharField(
        max_length=20,
        blank=True,
        verbose_name=_("Откуда взято"),
    )
    source_public_id = models.UUIDField(
        null=True,
        blank=True,
        verbose_name=_("Задание курса"),
    )
    order_index = models.PositiveIntegerField(
        default=1,
        verbose_name=_("Порядок на полке"),
    )
    created_at = models.DateTimeField(
        auto_now_add=True, verbose_name=_("Создано")
    )
    updated_at = models.DateTimeField(
        auto_now=True, verbose_name=_("Обновлено")
    )
    removed_at = models.DateTimeField(
        null=True,
        blank=True,
        db_index=True,
        verbose_name=_("Убрано с полки"),
    )

    class Meta:
        verbose_name = _("Карточка архива")
        verbose_name_plural = _("Архив заданий")
        ordering = ("task_number", "prototype_name", "order_index", "id")
        constraints = [
            models.UniqueConstraint(
                fields=("course", "source_kind", "source_public_id"),
                condition=models.Q(source_public_id__isnull=False),
                name="content_archive_source_uniq",
            ),
            models.UniqueConstraint(
                fields=("course", "import_key"),
                condition=models.Q(import_key__isnull=False),
                name="content_archive_import_key_uniq",
            ),
        ]

    def __str__(self):
        return f"{self.task_number} задание {self.prototype_name}"


class StudentTaskAssignment(UUIDPublicIdMixin, models.Model):
    """Задание ученику. Пока не сдано — читается живая карточка архива."""

    class Status(models.TextChoices):
        OPEN = "open", _("Ещё не сдано")
        SUBMITTED = "submitted", _("Сдано")

    item = models.ForeignKey(
        TaskArchiveItem,
        on_delete=models.PROTECT,
        related_name="assignments",
        verbose_name=_("Карточка архива"),
    )
    course = models.ForeignKey(
        Course,
        on_delete=models.CASCADE,
        related_name="task_assignments",
        verbose_name=_("Курс"),
    )
    student = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="given_tasks",
        verbose_name=_("Ученик"),
    )
    assigned_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_tasks",
        verbose_name=_("Кто задал"),
    )
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.OPEN,
        verbose_name=_("Статус"),
    )
    answer = models.TextField(blank=True, verbose_name=_("Ответ ученика"))
    wrong_attempts = models.PositiveIntegerField(default=0)
    snapshot = models.JSONField(
        null=True,
        blank=True,
        verbose_name=_("Снимок на момент сдачи"),
    )
    submitted_at = models.DateTimeField(
        null=True, blank=True, verbose_name=_("Сдано")
    )
    created_at = models.DateTimeField(
        auto_now_add=True, verbose_name=_("Задано")
    )

    class Meta:
        verbose_name = _("Заданное задание")
        verbose_name_plural = _("Заданные задания")
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["student", "status", "-created_at"]),
            models.Index(fields=["course", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.student_id} ← {self.item_id}"
