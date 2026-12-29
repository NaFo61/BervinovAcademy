// Learn help drawer — mentor chat and AI assistant

const I = window.I;

function mentorDisplayName(mentor) {
  if (!mentor) return 'Ментор';
  const name = [mentor.first_name, mentor.last_name].filter(Boolean).join(' ').trim();
  return name || mentor.email || 'Ментор';
}

const ASSISTANT_ATTEMPT_STATUS = {
  correct: 'правильный ответ',
  incorrect: 'неправильный ответ',
  completed: 'код прошёл проверку',
  error: 'проверка кода не пройдена',
  timeout: 'превышено время выполнения',
  memory_limit: 'превышен лимит памяти',
  running: 'код проверяется',
  pending: 'код ожидает проверки',
};

function LearnAssistantProgress({ progress, onNavigate }) {
  if (!progress) return null;
  const { completed_steps, total_steps, next_lesson, last_attempt } = progress;
  const status = ASSISTANT_ATTEMPT_STATUS[last_attempt?.status];
  const query = { course: progress.course_public_id };
  if (next_lesson) {
    const key = `${next_lesson.kind}-${next_lesson.public_id}`;
    if (next_lesson.exam_public_id) {
      query.exam = next_lesson.exam_public_id;
      query.step = key;
    } else {
      query.lesson = key;
      if (next_lesson.module_public_id) query.module = next_lesson.module_public_id;
    }
  }

  return (
    <div className="shrink-0 space-y-1 border-b border-line bg-surface px-4 py-3 text-xs" aria-live="polite">
      <p className="font-semibold text-fg">
        {total_steps ? `Пройдено ${completed_steps} из ${total_steps} шагов` : 'В курсе пока нет учебных шагов'}
      </p>
      {status && <p className="text-secondary">Последняя попытка: {status}</p>}
      {next_lesson ? (
        <a
          href={`${window.appAssetUrl('/learn')}?${new URLSearchParams(query)}`}
          className="inline-block max-w-full break-words font-semibold text-link underline"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !onNavigate) return;
            event.preventDefault();
            onNavigate(query);
          }}
        >
          Следующий урок: {next_lesson.title}
        </a>
      ) : total_steps > 0 && (
        <p className="text-secondary">
          {completed_steps === total_steps ? 'Все шаги курса пройдены' : 'Сейчас нет доступного незавершённого урока'}
        </p>
      )}
    </div>
  );
}

function LearnAssistantPane({ context, contextTitle, owner, onNavigate }) {
  const [messages, setMessages] = React.useState([]);
  const [draft, setDraft] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [progress, setProgress] = React.useState(null);
  const listRef = React.useRef(null);
  const requestRef = React.useRef(null);

  React.useEffect(() => () => requestRef.current?.abort(), []);

  React.useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, busy]);

  const send = async (question = draft) => {
    const text = question.trim();
    const sameOwner = () => window.currentUserPublicId(window.getAccessToken()) === owner;
    if (!text || requestRef.current || !sameOwner()) return;
    const request = new AbortController();
    requestRef.current = request;
    if (question === draft) setDraft('');
    setError('');
    const history = messages.slice(-12).map((m) => ({ role: m.role, content: m.content }));
    setMessages((old) => [...old, { role: 'user', content: text }]);
    setBusy(true);
    try {
      const code = context.lesson_kind === 'coding'
        ? window.loadTaskCodeDraft?.(context.lesson_public_id)
        : null;
      const postQuestion = () => window.fetchApiJson('/api/mentoring/assistant/chat/', {
        method: 'POST',
        auth: true,
        _retry: false,
        signal: request.signal,
        body: { message: text, history, context: { ...context, user_code: code || '' } },
      });
      let data;
      try {
        data = await postQuestion();
      } catch (e) {
        if (e.status !== 401 || request.signal.aborted || !sameOwner()) throw e;
        if (!await window.refreshAccessToken()) throw e;
        if (request.signal.aborted || !sameOwner()) return;
        data = await postQuestion();
      }
      if (request.signal.aborted || !sameOwner()) return;
      setProgress(data.progress || null);
      setMessages((old) => [...old, { role: 'assistant', content: data.reply || 'Пустой ответ' }]);
    } catch (e) {
      if (!request.signal.aborted && sameOwner()) setError(e.message || 'Не удалось получить ответ');
    } finally {
      if (!request.signal.aborted) {
        requestRef.current = null;
        setBusy(false);
      }
    }
  };
  const questions = ['Что я уже сделал?', 'Что дальше?'];
  if (context.lesson_public_id) {
    questions.push(context.lesson_kind === 'coding' ? 'Почему тест падает?' : 'Объясни этот урок');
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {contextTitle && (
        <div className="shrink-0 border-b border-line bg-info px-4 py-2 text-xs font-semibold text-secondary">
          <div className="line-clamp-2">{contextTitle}</div>
        </div>
      )}
      <LearnAssistantProgress progress={progress} onNavigate={onNavigate} />
      <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 scrollbar-thin">
        {messages.map((m, idx) => (
          <div
            key={`${m.role}-${idx}`}
            className={`max-w-[92%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
              m.role === 'user'
                ? 'ml-auto bg-violet-600 text-white'
                : 'mr-auto bg-surface ring-1 ring-line text-secondary'
            }`}
          >
            {m.content}
          </div>
        ))}
        {busy && <div className="text-xs text-muted" role="status">Думаю…</div>}
      </div>
      {error && (
        <div className="mx-4 mb-2 rounded-xl bg-danger px-3 py-2 text-xs text-danger-ink ring-1 ring-line">
          {error}
        </div>
      )}
      <div className="shrink-0 border-t border-line p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {questions.map((question) => (
            <button
              key={question}
              type="button"
              onClick={() => send(question)}
              disabled={busy}
              className="min-h-9 rounded-lg border border-control bg-surface px-2.5 text-xs text-secondary disabled:opacity-40"
            >
              {question}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={4000}
            aria-label="Вопрос помощнику"
            placeholder="Вопрос по уроку или прогрессу…"
            className="min-h-[44px] flex-1 resize-none rounded-xl border border-control bg-field px-3 py-2 text-sm outline-none focus:border-focus"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button
            type="button"
            disabled={busy || !draft.trim()}
            onClick={() => send()}
            className="h-11 shrink-0 rounded-xl btn-grad px-4 text-sm font-semibold text-white disabled:opacity-40"
          >
            Спросить
          </button>
        </div>
      </div>
    </div>
  );
}

function LearnHelpDrawer({ open, onClose, navigate, courseId, courseTitle, lessonType, lessonData }) {
  const [tab, setTab] = React.useState('mentor');
  const [mentorInfo, setMentorInfo] = React.useState(null);
  const [thread, setThread] = React.useState(null);
  const [loadError, setLoadError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const ChatThreadView = window.ChatThreadView;
  const [token, setToken] = React.useState(() => window.getAccessToken());
  const owner = token ? window.currentUserPublicId(token) : '';

  React.useEffect(() => {
    const sync = () => setToken(window.getAccessToken());
    window.addEventListener('auth-changed', sync);
    window.addEventListener('storage', sync);
    sync();
    return () => {
      window.removeEventListener('auth-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const context = {
    course_public_id: courseId,
    lesson_kind: lessonData ? lessonType : undefined,
    lesson_public_id: lessonData?.public_id,
  };

  React.useEffect(() => {
    if (!open || !token) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError('');
      try {
        const mine = await window.fetchApiJson('/api/mentoring/my-mentor/', { auth: true });
        if (cancelled) return;
        setMentorInfo(mine);
        if (!mine?.mentor) {
          setThread(null);
          return;
        }
        const opened = await window.fetchApiJson('/api/communication/chat/threads/open/?assigned=1', { auth: true });
        if (cancelled) return;
        setThread(opened);
      } catch (e) {
        if (!cancelled) setLoadError(e.message || 'Не удалось открыть чат с ментором');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, token]);

  React.useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex justify-end">
      <button type="button" aria-label="Закрыть" className="absolute inset-0 bg-scrim/[0.72]" onClick={onClose} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Помощь на уроке"
        className="relative z-10 flex h-full w-full max-w-md flex-col bg-paper shadow-glow ring-1 ring-line"
      >
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">Помощь</div>
            <div className="truncate text-[11px] text-muted">
              {tab === 'mentor'
                ? (mentorInfo?.mentor
                  ? mentorDisplayName(mentorInfo.mentor)
                  : 'Ментор ещё не назначен')
                : 'Прогресс и помощь по заданиям'}
            </div>
          </div>
          <button
            type="button"
            aria-label="Закрыть панель"
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-xl ring-1 ring-control"
          >
            <I.X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex shrink-0 gap-1 border-b border-line bg-surface px-3 py-2">
          {[
            { id: 'mentor', label: 'Ментор' },
            { id: 'ai', label: 'ИИ-помощник' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-9 flex-1 rounded-xl text-xs font-semibold transition-colors ${
                tab === item.id
                  ? 'bg-violet-600 text-white'
                  : 'bg-hover text-secondary hover:bg-hover'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1">
          {!token ? (
            <div className="p-6 text-center text-sm text-muted">
              Войдите, чтобы писать ментору или ИИ.
              <button
                type="button"
                className="mt-4 block w-full rounded-xl btn-grad py-2.5 text-sm font-semibold text-white"
                onClick={() => navigate?.(window.Routes.AUTH)}
              >
                Войти
              </button>
            </div>
          ) : tab === 'mentor' ? (
            loading ? (
              <div className="flex h-full items-center justify-center text-sm text-muted">Открываем чат…</div>
            ) : loadError ? (
              <div className="p-4 text-sm text-danger-ink">{loadError}</div>
            ) : !mentorInfo?.mentor ? (
              <div className="p-6 text-sm text-secondary">
                <p className="font-semibold text-fg">Ментор ещё не назначен</p>
                <p className="mt-2">
                  Вы уже ученик и можете писать команде. Личная переписка с ментором появится, когда он возьмёт вас к себе.
                </p>
                <button
                  type="button"
                  className="mt-4 h-10 rounded-xl btn-grad px-4 text-sm font-semibold text-white"
                  onClick={() => navigate?.(window.Routes.MESSAGES, { contacts: '1' })}
                >
                  Написать команде
                </button>
              </div>
            ) : thread && ChatThreadView ? (
              <ChatThreadView
                thread={thread}
                compact
                onBack={onClose}
                navigate={navigate}
                markReadOnView
              />
            ) : (
              <div className="p-4 text-sm text-muted">Диалог недоступен</div>
            )
          ) : (
            <LearnAssistantPane
              key={`${owner}:${courseId}:${context.lesson_public_id || ''}`}
              owner={owner}
              context={context}
              contextTitle={lessonData?.title || courseTitle}
              onNavigate={(query) => {
                onClose?.();
                navigate?.(window.Routes.LEARN, query);
              }}
            />
          )}
        </div>
      </aside>
    </div>
  );
}

function LearnHelpFab({ onOpen }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="fixed bottom-5 right-5 z-40 flex h-12 items-center gap-2 rounded-full btn-grad px-4 text-sm font-semibold text-white shadow-glow"
      aria-label="Открыть помощь: ментор и ИИ"
    >
      <I.Chat className="h-4 w-4" />
      Помощь
    </button>
  );
}

window.LearnHelpDrawer = LearnHelpDrawer;
window.LearnHelpFab = LearnHelpFab;
