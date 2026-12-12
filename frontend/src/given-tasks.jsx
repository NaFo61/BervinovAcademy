// Список «Мне задали» на странице курса ученика.

function taskBody(body, { solution = false, statement } = {}) {
  const text = body || '';
  if (text.includes('<') && text.includes('>')) {
    const html = solution
      ? window.renderTaskSolutionHtml(text, statement)
      : window.renderTaskBodyHtml(text, statement);
    return (
      <div className={solution ? 'theory-content min-w-0' : 'prose-task text-[15px] leading-relaxed text-ink/80'}
        dangerouslySetInnerHTML={{ __html: html }} />
    );
  }
  return <p className="text-[15px] leading-relaxed text-ink/80 whitespace-pre-wrap">{text}</p>;
}

function GivenTaskList({ courseId, activeId, onOpen }) {
  const [items, setItems] = React.useState([]);

  const load = React.useCallback(async () => {
    if (!courseId || !window.getAccessToken || !window.getAccessToken()) {
      setItems([]);
      return;
    }
    try {
      const data = await window.fetchApiJson(
        `/api/mentoring/given-tasks/?course=${encodeURIComponent(courseId)}`,
        { auth: true },
      );
      setItems(Array.isArray(data) ? data : []);
    } catch (_) {
      setItems([]);
    }
  }, [courseId]);

  React.useEffect(() => {
    load();
    if (window.startNotificationLiveUpdates) window.startNotificationLiveUpdates();
    const onLive = () => load();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 8000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('given-tasks-changed', onLive);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(poll);
      window.removeEventListener('given-tasks-changed', onLive);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [load, activeId]);

  if (!items.length) return null;

  return (
    <div>
      <div className="learn-section">Мне задали</div>
      {items.map((item) => {
        const on = activeId && activeId === item.public_id;
        return (
          <button
            key={item.public_id}
            type="button"
            onClick={() => onOpen(item.public_id)}
            className={`learn-lesson ${on ? 'is-open' : ''}`}
          >
            <span className="block">{item.shelf_label}</span>
            <span className="block text-[11px] font-normal text-ink/50">
              {item.short_title}
              {item.status === 'submitted' ? ' · сдано' : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function GivenTaskView({ assignmentId, navigate }) {
  const [row, setRow] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [answer, setAnswer] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setRow(null);
    (async () => {
      try {
        const data = await window.fetchApiJson(
          `/api/mentoring/given-tasks/${encodeURIComponent(assignmentId)}/`,
          { auth: true },
        );
        if (!cancelled) {
          setRow(data);
          setAnswer(data.answer || '');
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Не удалось открыть задание');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [assignmentId]);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await window.fetchApiJson(
        `/api/mentoring/given-tasks/${encodeURIComponent(assignmentId)}/submit/`,
        { method: 'POST', auth: true, body: { answer } },
      );
      setRow(data);
    } catch (err) {
      setError(err.message || 'Не удалось сдать ответ');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <div className="max-w-3xl mx-auto px-4 py-10 text-sm text-ink/50">Открываем задание…</div>;
  }
  if (error && !row) {
    return <div className="max-w-3xl mx-auto px-4 py-10 text-sm text-red-600">{error}</div>;
  }
  if (!row) return null;

  const done = row.status === 'submitted';
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-8" data-screen-label="Given task">
      <div className="text-[11px] font-semibold uppercase tracking-widest text-violet-700">Мне задали</div>
      <h2 className="mt-1 text-2xl font-extrabold tracking-tight">{row.shelf_label}</h2>
      <p className="mt-1 text-sm text-ink/55">{row.short_title}</p>
      <div className="mt-6">{window.renderExamTruthQuestion(row.body) || taskBody(row.body)}</div>
      <window.LessonAttachments items={row.attachments} navigate={navigate} lessonTitle={row.short_title}
        statement={row.body} />
      {done ? (
        <div className="mt-6 rounded-2xl bg-emerald-50 ring-1 ring-emerald-100 p-4">
          <div className="text-sm font-semibold text-emerald-800">Ответ сдан</div>
          <p className="mt-1 text-sm text-ink/70 whitespace-pre-wrap">{row.answer}</p>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          <label className="block text-xs text-ink/55">
            Ваш ответ
            <textarea value={answer} rows={4}
              onChange={(event) => setAnswer(event.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm bg-white" />
          </label>
          {row.wrong_attempts > 0 && <p role="status" className="text-sm text-amber-800">Последний ответ неверный.</p>}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <button type="button" disabled={busy || !String(answer || '').trim()} onClick={submit}
            className="h-11 px-5 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-50">
            {busy ? 'Сдаём…' : 'Сдать'}
          </button>
        </div>
      )}
      {row.reference_solution && (
        <section className="mt-5 space-y-2 rounded-xl bg-violet-50 p-4">
          <h3 className="font-bold">Разбор</h3>
          {row.reference_solution.answer && <p className="text-sm font-semibold">Ответ: {row.reference_solution.answer}</p>}
          {row.reference_solution.text && taskBody(row.reference_solution.text, { solution: true, statement: row.body })}
        </section>
      )}
    </div>
  );
}

window.GivenTaskList = GivenTaskList;
window.GivenTaskView = GivenTaskView;
