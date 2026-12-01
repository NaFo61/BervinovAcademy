from datetime import timedelta
import logging
from pathlib import Path
from typing import Any

from decouple import config
from django.core.management.utils import get_random_secret_key
from django.templatetags.static import static
from django.urls import reverse_lazy
from django.utils.translation import gettext_lazy as _

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = config("SECRET_KEY", default=get_random_secret_key())

DEBUG = config("DEBUG", default=False, cast=bool)

ALLOWED_HOSTS = config("ALLOWED_HOSTS", default="localhost,127.0.0.1").split(
    ","
)
CSRF_TRUSTED_ORIGINS = config(
    "CSRF_TRUSTED_ORIGINS", default="http://localhost:8000"
).split(",")

USE_X_FORWARDED_HOST = config(
    "USE_X_FORWARDED_HOST", default=not DEBUG, cast=bool
)
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

INSTALLED_APPS = [
    "unfold",
    "modeltranslation",
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "unfold.contrib.filters",
    "unfold.contrib.forms",
    "corsheaders",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "users",
    "subscriptions",
    "education",
    "progress",
    "mentoring",
    "tutoring",
    "exams",
    "content",
    "communication",
    "notify",
    "translations",
    "fixture",
    "drf_spectacular",
    "drf_spectacular_sidecar",
    "channels",
]
UNFOLD = {
    "SHOW_LANGUAGES": True,
    "SITE_TITLE": _("Управление школой"),
    "SITE_HEADER": _("Управление школой"),
    "SITE_ICON": {
        "light": lambda request: static("img/logo.ico"),
        "dark": lambda request: static("img/logo.ico"),
    },
    "SITE_URL": "/",
    "STYLES": [
        lambda request: static("admin/css/workspace.css"),
        lambda request: static("admin/css/rail.css"),
    ],
    "COLORS": {
        "primary": {
            "500": "168 85 247",
            "600": "147 51 234",
            "700": "126 34 206",
        },
    },
    "SIDEBAR": {
        "show_search": True,
        "show_all_applications": False,
        "show_navigation": True,
        "navigation": [
            {
                "title": _("Главная"),
                "separator": True,
                "collapsible": False,
                "items": [
                    {
                        "title": _("Обзор"),
                        "icon": "dashboard",
                        "link": reverse_lazy("admin:index"),
                    },
                    {
                        "title": _("Занятия и финансы"),
                        "icon": "payments",
                        "link": "/admin/?view=finance",
                    },
                    {
                        "title": _("Созвоны"),
                        "icon": "videocam",
                        "link": "/admin/communication/conference/",
                    },
                    {
                        "title": _("Личные доски"),
                        "icon": "draw",
                        "link": "/admin/communication/userboard/",
                    },
                ],
            },
            {
                "title": _("Люди и доступы"),
                "separator": True,
                "collapsible": True,
                "items": [
                    {
                        "title": _("Пользователи"),
                        "icon": "person",
                        "link": "/admin/users/user/",
                    },
                    {
                        "title": _("Менторы"),
                        "icon": "school",
                        "link": "/admin/users/mentor/",
                    },
                    {
                        "title": _("Студенты"),
                        "icon": "group",
                        "link": "/admin/users/student/",
                    },
                    {
                        "title": _("Занятия"),
                        "icon": "event",
                        "link": "/admin/tutoring/tutoringlesson/",
                    },
                    {
                        "title": _("Доступ к занятиям"),
                        "icon": "key",
                        "link": "/admin/tutoring/lessonaccess/",
                    },
                    {
                        "title": _("Тарифы"),
                        "icon": "sell",
                        "link": "/admin/subscriptions/plan/",
                    },
                    {
                        "title": _("Выдачи Pro"),
                        "icon": "workspace_premium",
                        "link": "/admin/subscriptions/entitlement/",
                    },
                    {
                        "title": _("Промокоды"),
                        "icon": "confirmation_number",
                        "link": "/admin/subscriptions/promocode/",
                    },
                ],
            },
            {
                "title": _("Обучение"),
                "separator": True,
                "collapsible": True,
                "items": [
                    {
                        "title": _("Курсы"),
                        "icon": "menu_book",
                        "link": "/admin/content/course/",
                    },
                    {
                        "title": _("Записи на курсы"),
                        "icon": "how_to_reg",
                        "link": "/admin/education/enrollment/",
                    },
                    {
                        "title": _("Сертификаты"),
                        "icon": "workspace_premium",
                        "link": "/admin/progress/coursecertificate/",
                    },
                    {
                        "title": _("Контрольные"),
                        "icon": "assignment",
                        "link": "/admin/content/exam/",
                    },
                    {
                        "title": _("Попытки КР"),
                        "icon": "history",
                        "link": "/admin/exams/examattempt/",
                    },
                    {
                        "title": _("Доступ к КР"),
                        "icon": "key",
                        "link": "/admin/exams/examaccessgrant/",
                    },
                ],
            },
            {
                "title": _("Система"),
                "separator": True,
                "collapsible": True,
                "items": [
                    {
                        "title": _("Специализации"),
                        "icon": "category",
                        "link": "/admin/users/specialization/",
                    },
                    {
                        "title": _("Технологии"),
                        "icon": "science",
                        "link": "/admin/content/technology/",
                    },
                    {
                        "title": _("Модули"),
                        "icon": "list_alt",
                        "link": "/admin/content/module/",
                    },
                    {
                        "title": _("Отправки кода"),
                        "icon": "terminal",
                        "link": "/admin/progress/codesubmission/",
                    },
                ],
            },
        ],
    },
    "DASHBOARD_CALLBACK": "school_platform.admin.views.dashboard_callback",
}

AUTH_USER_MODEL = "users.User"

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in config(
        "CORS_ALLOWED_ORIGINS",
        default="http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if origin.strip()
]

CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_METHODS = [
    "DELETE",
    "GET",
    "OPTIONS",
    "PATCH",
    "POST",
    "PUT",
]

ROOT_URLCONF = "school_platform.urls"

TEMPLATE_DIR = BASE_DIR / "templates"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [TEMPLATE_DIR],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "school_platform.wsgi.application"
ASGI_APPLICATION = "school_platform.asgi.application"

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": config(
            "CHANNEL_LAYERS_BACKEND",
            default="channels_redis.core.RedisChannelLayer",
        ),
        "CONFIG": {
            "hosts": [
                config("CHANNEL_LAYERS_REDIS", default="redis://redis:6379/1"),
            ],
        },
    }
}

DATABASES = {
    "default": {
        "ENGINE": config("DB_ENGINE", default="django.db.backends.postgresql"),
        "NAME": config("DB_NAME", default="school_platform"),
        "USER": config("DB_USER", default="postgres"),
        "PASSWORD": config("DB_PASSWORD", default=""),
        "HOST": config("DB_HOST", default="localhost"),
        "PORT": config("DB_PORT", default="5432"),
    }
}

EMAIL_BACKEND = config(
    "EMAIL_BACKEND",
    default="django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = config("EMAIL_HOST", default="")
EMAIL_PORT = config("EMAIL_PORT", default="587", cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = config("EMAIL_USE_TLS", default=False, cast=bool)
EMAIL_USE_SSL = config("EMAIL_USE_SSL", default=False, cast=bool)
EMAIL_TIMEOUT = config("EMAIL_TIMEOUT", default=20, cast=int)
DEFAULT_FROM_EMAIL = config(
    "DEFAULT_FROM_EMAIL", default="noreply@bervinov.dev"
)

CACHES = {
    "default": {
        "BACKEND": config(
            "CACHE_BACKEND",
            default="django.core.cache.backends.locmem.LocMemCache",
        ),
        "LOCATION": config(
            "CACHE_LOCATION",
            default="school-platform-cache",
        ),
    }
}

AUTH_PASSWORD_VALIDATORS: list[dict[str, Any]] = [
    # {
    #     "NAME": "users.validators.CustomPasswordValidator",
    # },
]

LANGUAGE_CODE = "ru"
TIME_ZONE = "Europe/Moscow"
USE_I18N = True
USE_TZ = True

LANGUAGES = (
    ("en", _("Английский")),
    ("ru", _("Русский")),
)

LOCALE_PATHS = [
    BASE_DIR / "locale",
]

STATIC_URL = "/static/"
STATICFILES_DIRS = [
    BASE_DIR / "static",
]
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Upload limits for lesson videos (S3 or local). Large files go to temp disk.
DATA_UPLOAD_MAX_MEMORY_SIZE = config(
    "DATA_UPLOAD_MAX_MEMORY_SIZE",
    default=512 * 1024 * 1024,
    cast=int,
)
FILE_UPLOAD_MAX_MEMORY_SIZE = config(
    "FILE_UPLOAD_MAX_MEMORY_SIZE",
    default=10 * 1024 * 1024,
    cast=int,
)

USE_S3 = config("USE_S3", default=False, cast=bool)
AWS_ACCESS_KEY_ID = config("AWS_ACCESS_KEY_ID", default="")
AWS_SECRET_ACCESS_KEY = config("AWS_SECRET_ACCESS_KEY", default="")
AWS_STORAGE_BUCKET_NAME = config("AWS_STORAGE_BUCKET_NAME", default="")
_raw_endpoint = config("AWS_S3_ENDPOINT_URL", default="").rstrip("/")
if _raw_endpoint and not _raw_endpoint.startswith("http"):
    _raw_endpoint = f"https://{_raw_endpoint}"
AWS_S3_ENDPOINT_URL = _raw_endpoint
AWS_S3_REGION_NAME = config("AWS_S3_REGION_NAME", default="ru-6")
# Selectel: path-style works; virtual often returns NoSuchBucket.
AWS_S3_ADDRESSING_STYLE = config("AWS_S3_ADDRESSING_STYLE", default="path")
AWS_S3_SIGNATURE_VERSION = config("AWS_S3_SIGNATURE_VERSION", default="s3v4")
AWS_DEFAULT_ACL = None
AWS_QUERYSTRING_AUTH = config("AWS_QUERYSTRING_AUTH", default=True, cast=bool)
AWS_QUERYSTRING_EXPIRE = config(
    "AWS_QUERYSTRING_EXPIRE", default=3600, cast=int
)
AWS_S3_FILE_OVERWRITE = False
AWS_LOCATION = "media"
AWS_S3_OBJECT_PARAMETERS = {
    "CacheControl": "max-age=86400",
}

_staticfiles_storage = {
    "BACKEND": "whitenoise.storage.CompressedStaticFilesStorage",
}
if USE_S3 and AWS_STORAGE_BUCKET_NAME and AWS_S3_ENDPOINT_URL:
    # django-storages читает AWS_* из settings.
    STORAGES = {
        "default": {
            "BACKEND": "storages.backends.s3boto3.S3Boto3Storage",
        },
        "staticfiles": _staticfiles_storage,
    }
else:
    STORAGES = {
        "default": {
            "BACKEND": "django.core.files.storage.FileSystemStorage",
        },
        "staticfiles": _staticfiles_storage,
    }

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CELERY_BROKER_URL = config("CELERY_BROKER_URL", default="redis://redis:6379/0")
CELERY_RESULT_BACKEND = config(
    "CELERY_RESULT_BACKEND", default="redis://redis:6379/0"
)
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = "Europe/Moscow"

from celery.schedules import crontab  # noqa: E402

CELERY_BEAT_SCHEDULE = {
    "expire-stale-conferences": {
        "task": "communication.expire_stale_conferences",
        "schedule": crontab(minute=0),
    },
    "close-conferences-without-mentor": {
        "task": "communication.close_conferences_without_mentor",
        "schedule": crontab(),
    },
    "send-pro-expiry-reminders": {
        "task": "subscriptions.send_pro_expiry_reminders",
        "schedule": crontab(hour=9, minute=0),
    },
    "send-study-reminders": {
        "task": "notify.send_study_reminders",
        "schedule": crontab(hour=18, minute=0),
    },
    "send-lesson-reminders": {
        "task": "tutoring.send_lesson_reminders",
        "schedule": crontab(minute="*/5"),
    },
}

# LiveKit (видеоконференции ментор ↔ участник)
LIVEKIT_URL = config("LIVEKIT_URL", default="").strip()
LIVEKIT_API_KEY = config("LIVEKIT_API_KEY", default="").strip()
LIVEKIT_API_SECRET = config("LIVEKIT_API_SECRET", default="").strip()
LIVEKIT_TOKEN_TTL_HOURS = config(
    "LIVEKIT_TOKEN_TTL_HOURS", default=4, cast=int
)
CONFERENCE_WAITING_TTL_HOURS = config(
    "CONFERENCE_WAITING_TTL_HOURS", default=24, cast=int
)
CONFERENCE_MENTOR_ABSENCE_MINUTES = config(
    "CONFERENCE_MENTOR_ABSENCE_MINUTES", default=5, cast=int
)

WHITEBOARD_SYNC_SECRET = config("WHITEBOARD_SYNC_SECRET", default="").strip()
WHITEBOARD_ENABLED = config("WHITEBOARD_ENABLED", default=True, cast=bool)
WHITEBOARD_TOKEN_TTL_SECONDS = config(
    "WHITEBOARD_TOKEN_TTL_SECONDS", default=3600, cast=int
)
WHITEBOARD_MAX_EXPORT_BYTES = config(
    "WHITEBOARD_MAX_EXPORT_BYTES", default=10 * 1024 * 1024, cast=int
)
LESSON_SUMMARY_MAX_AUDIO_BYTES = config(
    "LESSON_SUMMARY_MAX_AUDIO_BYTES",
    default=80 * 1024 * 1024,
    cast=int,
)
LESSON_SUMMARY_SYSTEM_PROMPT = config(
    "LESSON_SUMMARY_SYSTEM_PROMPT", default=""
).strip()
TLDRAW_LICENSE_KEY = config("TLDRAW_LICENSE_KEY", default="").strip()

FRONTEND_URL = config("FRONTEND_URL", default="").strip()
YANDEX_OAUTH_CLIENT_ID = config("YANDEX_OAUTH_CLIENT_ID", default="").strip()
YANDEX_OAUTH_CLIENT_SECRET = config(
    "YANDEX_OAUTH_CLIENT_SECRET", default=""
).strip()
VK_OAUTH_CLIENT_ID = config("VK_OAUTH_CLIENT_ID", default="").strip()
VK_OAUTH_CLIENT_SECRET = config("VK_OAUTH_CLIENT_SECRET", default="").strip()
TELEGRAM_BOT_TOKEN = config("TELEGRAM_BOT_TOKEN", default="").strip()
TELEGRAM_BOT_USERNAME = config("TELEGRAM_BOT_USERNAME", default="").strip()
TELEGRAM_WEBHOOK_SECRET = config("TELEGRAM_WEBHOOK_SECRET", default="").strip()
# Мост к pivovarov-ice (общая касса бота и сайта). Пусто = только локальный tutoring.
ICE_DATABASE_URL = config("ICE_DATABASE_URL", default="").strip()
ICE_BOT_USERNAME = config(
    "ICE_BOT_USERNAME", default="pivovarovicebot"
).strip()
VAPID_PUBLIC_KEY = config("VAPID_PUBLIC_KEY", default="").strip()
VAPID_PRIVATE_KEY = config("VAPID_PRIVATE_KEY", default="").strip()
VAPID_ADMIN_EMAIL = config(
    "VAPID_ADMIN_EMAIL", default="mailto:admin@bervinov-academy.local"
).strip()

# Kafka (опционально: пустой KAFKA_BOOTSTRAP_SERVERS — не публикуем)
KAFKA_BOOTSTRAP_SERVERS = config("KAFKA_BOOTSTRAP_SERVERS", default="").strip()
KAFKA_TOPIC_CODE_SUBMISSIONS = config(
    "KAFKA_TOPIC", default="code-submissions"
).strip()
KAFKA_TOPIC_CODE_RESULTS = config(
    "KAFKA_TOPIC_CODE_RESULTS", default="code-submission-results"
).strip()
KAFKA_GROUP_CODE_RESULTS = config(
    "KAFKA_GROUP_CODE_RESULTS", default="django-code-submission-results"
).strip()
KAFKA_RESULTS_AUTO_OFFSET_RESET = config(
    "KAFKA_RESULTS_AUTO_OFFSET_RESET", default="earliest"
).strip()

# Логирование (уровень: DEBUG, INFO, WARNING, ERROR)
_LOG_LEVEL_RAW = config("DJANGO_LOG_LEVEL", default="INFO").upper()
DJANGO_LOG_LEVEL = getattr(logging, _LOG_LEVEL_RAW, logging.INFO)

LOGGING: dict[str, Any] = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "%(asctime)s %(levelname)s [%(name)s] %(message)s",
            "datefmt": "%Y-%m-%d %H:%M:%S",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": DJANGO_LOG_LEVEL,
    },
    "loggers": {
        "django": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
        "django.request": {
            "handlers": ["console"],
            "level": "WARNING",
            "propagate": False,
        },
        "django.server": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
        "django.db.backends": {
            "handlers": ["console"],
            "level": "WARNING",
            "propagate": False,
        },
        "progress": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
        "translations": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
        "users": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
        "content": {
            "handlers": ["console"],
            "level": DJANGO_LOG_LEVEL,
            "propagate": False,
        },
    },
}

# REST Framework settings
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "120/min",
        "user": "600/min",
        "login": "25/min",
        "register": "25/min",
        "token_refresh": "20/min",
        "password_reset": "10/min",
        "code_submit": "30/min",
        "comments": "40/min",
    },
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}
SPECTACULAR_SETTINGS = {
    "TITLE": _("Академия Бервинова API"),
    "DESCRIPTION": _("API для онлайн-школы Академия Бервинова"),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    "REDOC_DIST": "SIDECAR",
    "COMPONENT_SPLIT_REQUEST": True,
    "AUTHENTICATION_WHITELIST": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "SECURITY": [
        {
            "BearerAuth": {
                "type": "http",
                "scheme": "bearer",
                "bearerFormat": "JWT",
            }
        }
    ],
}

# JWT: короткий access + длинный refresh, чтобы «запомнить меня»
# держало вход месяцами. Ротация refresh остаётся включённой.
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(
        minutes=config("JWT_ACCESS_MINUTES", default=15, cast=int)
    ),
    "REFRESH_TOKEN_LIFETIME": timedelta(
        days=config("JWT_REFRESH_DAYS", default=180, cast=int)
    ),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "ALGORITHM": "HS256",
    "SIGNING_KEY": SECRET_KEY,
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "public_id",
    "USER_ID_CLAIM": "user_id",
    "AUTH_TOKEN_CLASSES": ("rest_framework_simplejwt.tokens.AccessToken",),
    "TOKEN_TYPE_CLAIM": "token_type",
    "JTI_CLAIM": "jti",
}

MODELTRANSLATION_AUTO_POPULATE = False
MODELTRANSLATION_GOOGLE_TRANSLATE_API_KEY = None
MODELTRANSLATION_TRANSLATION_FILES = ()

# Optional LLM assistant (OpenAI-compatible; Gemini Flash via Google endpoint).
# Without a key → mock replies. See .env.example for Gemini defaults.
ASSISTANT_LLM_ENABLED = config(
    "ASSISTANT_LLM_ENABLED", default=False, cast=bool
)
OPENAI_API_KEY = config("OPENAI_API_KEY", default="")
OPENAI_BASE_URL = config(
    "OPENAI_BASE_URL", default="https://api.openai.com/v1"
)
OPENAI_MODEL = config("OPENAI_MODEL", default="gpt-4o-mini")
OPENAI_STT_MODEL = config("OPENAI_STT_MODEL", default="whisper-1")

try:
    from school_platform.local_settings import *  # noqa: F403, F401
except ImportError:
    pass
