from django.urls import path

from notify.views import (
    TelegramLinkView,
    TelegramStatusView,
    TelegramWebhookView,
    WebPushSubscribeView,
    WebPushVapidView,
)
from tutoring.ice.bridge import ConfirmView, internal
from tutoring.ice.entry import ExchangeView, entry_page
from tutoring.ice.web import IceProxy, SessionView, TutorsView

urlpatterns = [
    path("ice/entry/", entry_page),
    path("ice/entry/exchange/", ExchangeView.as_view()),
    path("ice/tutors/", TutorsView.as_view()),
    path("ice/session/", SessionView.as_view()),
    path("ice/v1/<path:path>", IceProxy.as_view()),
    path("ice/internal/", internal),
    path("telegram/confirm/", ConfirmView.as_view()),
    path(
        "telegram/status/",
        TelegramStatusView.as_view(),
        name="telegram-status",
    ),
    path(
        "telegram/link/",
        TelegramLinkView.as_view(),
        name="telegram-link",
    ),
    path(
        "telegram/webhook/<str:secret>/",
        TelegramWebhookView.as_view(),
        name="telegram-webhook",
    ),
    path(
        "push/vapid/",
        WebPushVapidView.as_view(),
        name="push-vapid",
    ),
    path(
        "push/subscribe/",
        WebPushSubscribeView.as_view(),
        name="push-subscribe",
    ),
]
