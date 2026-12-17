// CONFERENCES page — история созвонов

const Routes = window.Routes;
const I = window.I;

const STATUS_LABELS = {
  waiting: 'Ожидание',
  active: 'Началось',
  completed: 'Завершена',
  declined: 'Отклонена',
  cancelled: 'Отменена',
  expired: 'Истекла',
};

const STATUS_STYLES = {
  waiting: 'bg-warning text-warning-ink',
  active: 'bg-success text-success-ink',
  completed: 'bg-info text-info-ink',
  declined: 'bg-danger text-danger-ink',
  cancelled: 'bg-hover text-secondary',
  expired: 'bg-hover text-muted',
};

function formatDuration(seconds) {
  if (seconds == null || seconds < 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return `${h} ч ${rm} мин`;
  }
  return m > 0 ? `${m} мин ${s} с` : `${s} с`;
}

function participantName(p) {
  if (!p) return '—';
  return [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Участник';
}

function StartCallPanel({ navigate, onCreated }) {
  const [query, setQuery] = React.useState('');
  const [lookup, setLookup] = React.useState(null);
  const [creating, setCreating] = React.useState(false);
  const [error, setError] = React.useState('');

  const term = query.trim();
  const canSearch = term.length !== 1;
  const currentLookup = lookup?.term === term ? lookup : null;
  const results = currentLookup?.results || [];

  React.useEffect(() => {
    if (!canSearch) return undefined;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const results = await window.fetchApiJson(
          `/api/communication/users/search/?q=${encodeURIComponent(term)}`,
          { auth: true },
        );
        if (!cancelled) setLookup({ term, results });
      } catch (_) {
        if (!cancelled) setLookup({ term, error: 'Не удалось загрузить список собеседников.' });
      }
    }, term ? 300 : 0);
    return () => { cancelled = true; clearTimeout(t); };
  }, [term, canSearch]);

  const startWith = async (publicId) => {
    setCreating(true);
    setError('');
    try {
      const conf = await window.createConference(publicId);
      onCreated?.(conf);
      window.openConferenceCall(navigate, conf.public_id);
    } catch (e) {
      setError(e.message || 'Не удалось создать созвон');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="bg-surface rounded-2xl ring-1 ring-line shadow-soft p-5">
      <h2 className="font-bold text-lg">Новый созвон</h2>
      <p className="text-sm text-secondary mt-1">Выберите ментора или найдите пользователя по имени или email</p>
      <div className="mt-4 flex gap-2">
        <input type="search" value={query} onChange={(e) => {
          const value = e.target.value;
          if (value.trim() !== term) setLookup(null);
          setQuery(value);
        }}
          placeholder="Имя или email…" aria-label="Имя или email"
          className="min-w-0 flex-1 h-11 px-4 rounded-xl border border-control bg-field text-fg text-sm placeholder:text-muted"/>
      </div>
      {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}
      <div role="status" className="text-sm text-secondary">
        {!canSearch && <p className="mt-3">Введите хотя бы два символа.</p>}
        {canSearch && !currentLookup && <p className="mt-3">Загрузка собеседников…</p>}
        {currentLookup?.error && <p className="mt-3 text-danger-ink">{currentLookup.error}</p>}
        {currentLookup?.results?.length === 0 && (
          <p className="mt-3">{term ? 'Никого не нашли.' : 'Нет доступных менторов и администраторов.'}</p>
        )}
      </div>
      {results.length > 0 && (
        <ul className="mt-3 divide-y divide-line rounded-xl ring-1 ring-line overflow-hidden">
          {results.map((u) => (
            <li key={u.public_id} className="flex items-center justify-between gap-3 px-4 py-3 bg-raised">
              <div className="min-w-0 break-words">
                <div className="font-medium text-sm">{participantName(u)}</div>
                <div className="text-xs text-muted">{u.email || u.role}</div>
              </div>
              <button type="button" disabled={creating} onClick={() => startWith(u.public_id)}
                className="h-9 shrink-0 px-4 rounded-lg btn-grad text-white text-xs font-semibold disabled:opacity-50">
                Созвон
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConferencesPage({ navigate }) {
  const WhiteboardPreviewModal = window.WhiteboardPreviewModal;
  const LessonSummaryModal = window.LessonSummaryModal;
  const [rows, setRows] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [previewConf, setPreviewConf] = React.useState(null);
  const [summaryConf, setSummaryConf] = React.useState(null);
  const token = window.getAccessToken();
  const payload = token ? window.parseJwtPayload(token) : {};
  const isMentor = payload.role === 'mentor' || payload.role === 'admin';
  const myId = window.currentUserPublicId
    ? window.currentUserPublicId(payload)
    : String(payload.public_id || payload.user_id || '');

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await window.fetchApiJson('/api/communication/conferences/', { auth: true });
      setRows(Array.isArray(data) ? data : (data.results || []));
    } catch (e) {
      setError(e.message || 'Ошибка загрузки');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (!token) return;
    load();
  }, [token, load]);

  if (!token) {
    return (
      <div className="max-w-md mx-auto px-5 py-20 text-center">
        <div className="text-2xl font-bold">Нужен вход</div>
        <button type="button" onClick={() => navigate(Routes.AUTH)}
          className="mt-6 h-11 px-6 rounded-xl btn-grad text-white text-sm font-semibold">
          Войти
        </button>
      </div>
    );
  }

  const otherParty = (row) => {
    if (row.mentor?.public_id === myId) return row.guest;
    return row.mentor;
  };

  const canJoin = (row) => row.status === 'waiting' || row.status === 'active';
  const canRejoin = (row) => canJoin(row);

  return (
    <div data-screen-label="Conferences" className="min-h-screen pb-16 bg-paper">
      {previewConf && WhiteboardPreviewModal && (
        <WhiteboardPreviewModal
          conferenceId={previewConf.public_id}
          title={participantName(otherParty(previewConf))}
          onClose={() => setPreviewConf(null)}
        />
      )}
      {summaryConf && LessonSummaryModal && (
        <LessonSummaryModal
          conferenceId={summaryConf.public_id}
          title={participantName(otherParty(summaryConf))}
          onClose={() => setSummaryConf(null)}
        />
      )}
      <section className="mesh-bg border-b border-line py-10">
        <div className="max-w-4xl mx-auto px-5 sm:px-8">
          <h1 className="text-3xl font-extrabold tracking-tight">Созвоны</h1>
          <p className="text-sm text-secondary mt-2">История видеоконференций с менторами и учениками</p>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8 space-y-6">
        {isMentor && <StartCallPanel navigate={navigate} onCreated={load}/>}

        {error && (
          <div className="p-4 rounded-xl bg-danger text-danger-ink text-sm ring-1 ring-line">{error}</div>
        )}

        <div className="bg-surface rounded-2xl ring-1 ring-line shadow-soft overflow-hidden">
          <h2 className="px-5 py-4 border-b border-line font-bold">История</h2>
          {loading ? (
            <div className="p-10 text-center text-sm text-muted">Загрузка…</div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">Пока нет созвонов</div>
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((row) => (
                <li key={row.public_id} className="px-5 py-4 flex flex-wrap items-center gap-3">
                    <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm">{participantName(otherParty(row))}</div>
                    <div className="text-xs text-muted mt-0.5">
                      {new Date(row.created_at).toLocaleString('ru-RU')}
                      {row.duration_seconds != null ? ` · ${formatDuration(row.duration_seconds)}` : ''}
                    </div>
                  </div>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${STATUS_STYLES[row.status] || ''}`}>
                    {STATUS_LABELS[row.status] || row.status}
                  </span>
                  <div className="flex flex-wrap gap-2 min-w-0">
                    {(row.has_lesson_summary || row.lesson_summary_status === 'pending') && (
                      <button type="button"
                        onClick={() => setSummaryConf(row)}
                        className="h-11 px-4 rounded-lg bg-raised ring-1 ring-control hover:bg-hover text-xs font-semibold">
                        {row.lesson_summary_status === 'pending' ? 'Конспект…' : 'Конспект'}
                      </button>
                    )}
                    {row.has_whiteboard && (
                      <button type="button"
                        onClick={() => setPreviewConf(row)}
                        className="h-11 px-4 rounded-lg bg-raised ring-1 ring-control hover:bg-hover text-xs font-semibold">
                        Снимок доски
                      </button>
                    )}
                    {canRejoin(row) && (
                      <button type="button"
                        onClick={() => window.openConferenceCall(navigate, row.public_id)}
                        className="h-11 px-4 rounded-lg btn-grad text-white text-xs font-semibold">
                        {row.status === 'active' ? 'Вернуться' : 'Войти'}
                      </button>
                    )}
                    {isMentor && row.status === 'waiting' && row.mentor?.public_id === myId && (
                      <button type="button"
                        onClick={async () => {
                          await window.fetchApiJson(
                            `/api/communication/conferences/${encodeURIComponent(row.public_id)}/cancel/`,
                            { method: 'POST', auth: true },
                          );
                          load();
                        }}
                        className="h-11 px-4 rounded-lg bg-raised ring-1 ring-control hover:bg-hover text-xs font-semibold">
                        Отменить
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

window.ConferencesPage = ConferencesPage;
