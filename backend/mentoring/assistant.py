"""LLM / mock assistant for lesson-context questions."""

from __future__ import annotations

import json
import re
import urllib.error
import urllib.request

from common.lesson_access import course_for_lesson, lesson_access_q
from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from exams.models import ExamAttempt

from content.editor_registry import LESSON_KINDS, lesson_model
from content.lesson_querysets import public_lesson_parent_q
from mentoring.assistant_progress import (
    build_assistant_progress,
    find_assistant_course,
    progress_prompt,
    public_uuid,
)
from mentoring.models import (
    DEFAULT_ASSISTANT_BASE_PROMPT,
    AssistantSettings,
)

_PLACEHOLDER_RE = re.compile(r"\{\{(\w+)\}\}")
_PROMPT_SECTION_SEP = "\n\n---\n\n"

_KIND_ALIASES = {
    "coding": "coding",
    "code": "coding",
    "challenge": "coding",
    "theory": "theory",
    "radio": "radio",
    "checkbox": "checkbox",
    "short_answer": "short_answer",
    "short-answer": "short_answer",
}


def render_prompt_template(template: str, values: dict) -> str:
    """Replace ``{{name}}``; unknown names → empty string."""

    def repl(match: re.Match[str]) -> str:
        key = match.group(1)
        raw = values.get(key, "")
        if raw is None:
            return ""
        return str(raw)

    return _PLACEHOLDER_RE.sub(repl, template or "")


def _format_public_tests(challenge) -> str:
    lines = []
    for tc in challenge.test_cases.filter(is_hidden=False).order_by(
        "order_index"
    )[:10]:
        lines.append(
            f"#{tc.order_index}\n"
            f"Ввод:\n{tc.input_data}\n"
            f"Ожидаемый вывод:\n{tc.expected_output}"
        )
    return "\n\n".join(lines) if lines else "(публичных тестов нет)"


def _strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", " ", text or "")


def _normalize_kind(raw: str) -> str:
    return _KIND_ALIASES.get(_context_text(raw).lower(), "")


def _context_text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _load_lesson(context: dict, user=None):
    """Return ``(kind, instance)`` or ``(None, None)``."""
    pid = public_uuid(context.get("lesson_public_id"))
    if not pid:
        return None, None
    kind = _normalize_kind(context.get("lesson_kind"))
    kinds = (kind,) if kind else LESSON_KINDS
    access = Q()
    if user is not None:
        own_exams = ExamAttempt.objects.filter(
            Q(
                status__in=(
                    ExamAttempt.Status.SUBMITTED,
                    ExamAttempt.Status.EXPIRED,
                )
            )
            | Q(
                status=ExamAttempt.Status.IN_PROGRESS,
                expires_at__gt=timezone.now(),
            ),
            user=user,
        ).values("exam_id")
        access = (
            public_lesson_parent_q()
            & lesson_access_q(user)
            & (Q(exam_id__isnull=True) | Q(exam_id__in=own_exams))
            & Q(is_active=True)
        )
    for k in kinds:
        model = lesson_model(k)
        qs = model.objects.filter(access).select_related(
            "course",
            "module",
            "module__course",
            "exam",
            "exam__course",
        )
        lesson = qs.filter(public_id=pid).first()
        if lesson is not None:
            return k, lesson
    return None, None


def _condition_from_lesson(kind: str, lesson) -> tuple[str, str]:
    """Return ``(condition, instructions)`` for placeholders."""
    if kind == "coding":
        description = (lesson.description or "").strip()
        instructions = (lesson.instructions or "").strip()
        return description, instructions
    if kind == "theory":
        text = _strip_html(lesson.content or "").strip()
        text = re.sub(r"\s+", " ", text)
        return text, ""
    question = (
        getattr(
            lesson,
            "effective_question_text",
            getattr(lesson, "question_text", ""),
        )
        or ""
    ).strip()
    return question, ""


def _base_prompt_text() -> str:
    try:
        solo = AssistantSettings.objects.filter(pk=1).first()
        if solo and (solo.base_prompt or "").strip():
            return solo.base_prompt.strip()
    except Exception:  # noqa: BLE001 — таблица ещё не мигрирована
        pass
    return DEFAULT_ASSISTANT_BASE_PROMPT


def build_prompt_values(
    context: dict | None, *, lesson_info=None, course=None
) -> dict[str, str]:
    ctx = context or {}
    kind, lesson = lesson_info or _load_lesson(ctx)

    title = _context_text(ctx.get("lesson_title"))
    course_title = _context_text(ctx.get("course_title"))
    module = _context_text(ctx.get("module_title"))
    condition = _context_text(ctx.get("lesson_statement"))
    instructions = _context_text(ctx.get("lesson_instructions"))
    tests = _context_text(ctx.get("tests_blurb"))
    code = _context_text(ctx.get("user_code"))
    kind_label = kind or _normalize_kind(ctx.get("lesson_kind"))

    if lesson is not None:
        title = lesson.title
        course = course_for_lesson(lesson)
        module = lesson.module.title if lesson.module_id else ""
        condition, instructions = _condition_from_lesson(kind, lesson)
        tests = _format_public_tests(lesson) if kind == "coding" else ""
    if course is not None:
        course_title = course.title

    return {
        "condition": condition[:8000],
        "instructions": instructions[:8000],
        "tests": tests[:4000],
        "title": title[:500],
        "course": course_title[:500],
        "module": module[:500],
        "kind": kind_label[:64],
        "code": code[:8000],
    }


def resolve_prompt_template(
    context: dict | None, *, lesson_info=None, course=None
) -> str:
    """Сборка: общий + курс + модуль + урок (пустые пропускаются)."""
    parts = [_base_prompt_text()]
    _, lesson = lesson_info or _load_lesson(context or {})
    if lesson is not None:
        course = course_for_lesson(lesson)
    if course is not None:
        course_prompt = (course.assistant_prompt or "").strip()
        if course_prompt:
            parts.append(course_prompt)
    if lesson and getattr(lesson, "module_id", None):
        module_prompt = (lesson.module.assistant_prompt or "").strip()
        if module_prompt:
            parts.append(module_prompt)
    if lesson:
        task_prompt = (getattr(lesson, "assistant_prompt", None) or "").strip()
        if task_prompt:
            parts.append(task_prompt)
    return _PROMPT_SECTION_SEP.join(parts)


def build_system_prompt(
    context: dict | None, *, lesson_info=None, course=None
) -> str:
    lesson_info = lesson_info or _load_lesson(context or {})
    template = resolve_prompt_template(
        context, lesson_info=lesson_info, course=course
    )
    values = build_prompt_values(
        context, lesson_info=lesson_info, course=course
    )
    return render_prompt_template(template, values)


def _llm_enabled() -> bool:
    if not getattr(settings, "ASSISTANT_LLM_ENABLED", False):
        return False
    return bool(getattr(settings, "OPENAI_API_KEY", "") or "")


def _call_openai_compatible(
    *, message: str, history: list[dict], system: str
) -> dict:
    model = getattr(settings, "OPENAI_MODEL", "gpt-4o-mini")
    base = (getattr(settings, "OPENAI_BASE_URL", "") or "").rstrip("/")
    key = settings.OPENAI_API_KEY
    messages = [{"role": "system", "content": system}]
    for item in history[-12:]:
        if not isinstance(item, dict):
            continue
        role = item.get("role")
        content = _context_text(item.get("content"))
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content[:4000]})
    messages.append(
        {"role": "user", "content": (message or "").strip()[:4000]}
    )

    payload = json.dumps(
        {"model": model, "messages": messages, "temperature": 0.4}
    ).encode("utf-8")
    req = urllib.request.Request(
        f"{base}/chat/completions",
        data=payload,
        headers={
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"LLM HTTP {exc.code}: {body}") from exc
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(f"LLM request failed: {exc}") from exc

    choices = data.get("choices") or []
    content = ""
    if choices:
        content = (
            (choices[0].get("message") or {}).get("content") or ""
        ).strip()
    if not content:
        raise RuntimeError("Пустой ответ модели.")
    return {"reply": content, "mode": "llm", "model": model}


def generate_assistant_reply(
    *,
    message: str,
    history: list[dict] | None = None,
    context: dict | None = None,
    user=None,
) -> dict:
    text = (message or "").strip()
    if not text:
        return {
            "reply": "Напишите вопрос по текущему заданию.",
            "mode": "mock",
            "model": None,
        }
    context = context or {}
    lesson_info = _load_lesson(context, user)
    kind, lesson = lesson_info
    course = course_for_lesson(lesson) if lesson else None
    progress = None
    if user is not None:
        if lesson is None and context.get("lesson_public_id"):
            context = {}
        elif lesson is None:
            course = find_assistant_course(
                user, context.get("course_public_id")
            )
        if course is not None:
            progress = build_assistant_progress(user, course, kind, lesson)

    mode = "mock"
    if _llm_enabled():
        system = build_system_prompt(
            context, lesson_info=lesson_info, course=course
        )
        if user is not None:
            system += _PROMPT_SECTION_SEP + progress_prompt(progress)
        try:
            result = _call_openai_compatible(
                message=text,
                history=list(history or []),
                system=system,
            )
        except Exception:  # noqa: BLE001 — fallback to mock
            mode = "mock_fallback"
        else:
            if progress is not None:
                return {**result, "progress": progress}
            return result
    reply = "ИИ сейчас недоступен. Попробуйте задать вопрос позже."
    title = (
        lesson.title if lesson else _context_text(context.get("lesson_title"))
    )
    if title:
        reply += f"\n\nУрок: {title[:500]}\nВопрос: {text[:4000]}"
    result = {
        "reply": reply,
        "mode": mode,
        "model": None,
    }
    if progress is not None:
        result["progress"] = progress
    return result
