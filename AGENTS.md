# Agents — Bervinov Academy

Роутер для Cursor. Описание продукта: [docs/PROJECT.md](docs/PROJECT.md). Правила: `.cursor/rules/`, skills: `.cursor/skills/`.

| Запрос | Skill |
|--------|-------|
| backend / API / pytest | `backend-agent` |
| frontend / UI | `frontend-agent` |
| deploy / Docker / CI | `deploy-agent` |
| фича целиком | `feature-pipeline` → кратко в чат / при необходимости правка `docs/PROJECT.md` |

Оформление схем, деревьев, таблиц и рисунков для карточек и решений — [стандарт графики заданий](docs/task-solution-graphics.md).

Не запускай `deploy/full-restart.sh` без явного OK владельца.

По умолчанию доводи изменения до прода в рамках той же задачи: проверка, коммит, push и штатный деплой с проверкой результата. Push в `main` запускает production-деплой через GitHub Actions. Если пользователь прямо ограничивает задачу, следуй этому ограничению.
