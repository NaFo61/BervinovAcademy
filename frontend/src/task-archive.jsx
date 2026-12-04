// Полка заданий и вкладка «Сгенерировать задание» в кабинете ментора.

function personLabel(row) {
  const name = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
  return name || row.email || 'Ученик';
}

function archiveDraft(item) {
  return {
    task_number: item.task_number ?? '1',
    prototype_name: item.prototype_name || '',
    short_title: item.short_title || '',
    body: item.body || '',
    answer_key: item.answer_key || '',
    solution_text: item.solution_text || '',
    kege_number: item.kege_number || '',
  };
}

function ArchiveDetailsFields({ draft, setDraft }) {
  return (
    <>
      <label className="block text-xs text-ink/60">
        Номер из КЭГЭ
        <input value={draft.kege_number} inputMode="numeric" maxLength={21} placeholder="Например, 12345"
          onChange={(event) => setDraft({ ...draft, kege_number: event.target.value })}
          className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        <span className="block mt-1 text-ink/55">Чтобы одно и то же задание не сдало ДЗ дважды.</span>
      </label>
      <label className="block text-xs text-ink/60">
        Правильный ответ
        <input value={draft.answer_key}
          onChange={(event) => setDraft({ ...draft, answer_key: event.target.value })}
          className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      </label>
      <label className="block text-xs text-ink/60">
        Решение
        <textarea value={draft.solution_text} rows={5}
          onChange={(event) => setDraft({ ...draft, solution_text: event.target.value })}
          className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      </label>
    </>
  );
}

function ArchiveImages({ editUrl, items, setItems }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const upload = async (files) => {
    if (busy || !files.length) return;
    setBusy(true);
    setError('');
    try {
      for (const file of files) {
        const form = new FormData();
        form.append('file', file);
        const row = await window.fetchApiForm(editUrl + 'attachments/', form, { method: 'POST' });
        setItems((current) => [...current, row]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (row) => {
    setBusy(true);
    setError('');
    try {
      await window.fetchApiJson(editUrl + 'attachments/' + row.public_id + '/', { method: 'DELETE', auth: true });
      setItems((current) => current.filter((entry) => entry.public_id !== row.public_id));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" onPaste={(event) => {
      const files = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
      if (files.length && !busy) {
        event.preventDefault();
        upload(files);
      }
    }}>
      <label className="block text-xs text-ink/60">
        Картинки к условию
        <input type="file" multiple accept=".png,.jpg,.jpeg,.gif,.webp" disabled={busy}
          className="mt-1 block w-full text-sm"
          onChange={(event) => {
            upload(Array.from(event.target.files));
            event.target.value = '';
          }} />
      </label>
      <input type="text" readOnly aria-label="Вставить скриншот из буфера"
        placeholder="Или вставьте сюда скриншот через Ctrl+V"
        className="w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {items.filter((row) => row.can_remove).map((row) => (
        <div key={row.public_id} className="flex items-center justify-between gap-2 text-sm">
          <span className="min-w-0 truncate">{row.name}</span>
          <button type="button" disabled={busy} onClick={() => remove(row)}
            className="p-2 text-red-700 disabled:opacity-50">Удалить</button>
        </div>
      ))}
    </div>
  );
}

function ArchiveModuleLink({ item, courseId }) {
  const [modules, setModules] = React.useState(null);
  const [moduleId, setModuleId] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState('');
  const [error, setError] = React.useState('');

  const load = async () => {
    setBusy(true);
    setError('');
    try {
      const path = '/api/mentoring/editor/courses/' + encodeURIComponent(courseId) + '/';
      const outline = await window.fetchApiJson(path, { auth: true });
      setModules(outline.modules || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const link = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await window.fetchApiJson(item.editUrl, { method: 'POST', auth: true, body: { module: moduleId } });
      setMessage('Задание связано с модулем.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      {modules === null ? (
        <button type="button" onClick={load} disabled={busy} className="text-sm font-semibold text-violet-700">
          Добавить в модуль
        </button>
      ) : modules.length ? (
        <div className="flex flex-wrap gap-2">
          <select aria-label="Модуль курса" value={moduleId} disabled={busy}
            className="h-10 max-w-full rounded-xl px-2 ring-1 ring-black/[0.08] text-sm"
            onChange={(event) => { setModuleId(event.target.value); setMessage(''); }}>
            <option value="">Выберите модуль</option>
            {modules.map((module) => <option key={module.public_id} value={module.public_id}>{module.title}</option>)}
          </select>
          <button type="button" onClick={link} disabled={!moduleId || busy}
            className="h-10 px-4 rounded-xl text-sm font-semibold text-violet-700 disabled:opacity-50">Связать</button>
        </div>
      ) : <p className="text-sm text-ink/60">Создайте модуль в редакторе курса.</p>}
      {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function ArchiveBody({ text }) {
  if (!text?.trim()) return null;
  if (/<\/?[a-z][a-z0-9]*(?:\s|>|\/)/i.test(text)) {
    return (
      <div className="theory-content break-words overflow-x-auto"
        dangerouslySetInnerHTML={{ __html: window.sanitizeHtml(text) }} />
    );
  }
  return <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink/80">{text}</p>;
}

function ArchiveCard({ item, courseId, initialOpen, onSaved, onAssign }) {
  const article = React.useRef(null);
  const titleId = React.useId();
  const [near, setNear] = React.useState(false);
  const [actionsOpen, setActionsOpen] = React.useState(initialOpen);
  const [editing, setEditing] = React.useState(initialOpen);
  const [attachments, setAttachments] = React.useState(item.attachments ?? null);
  const [attachmentError, setAttachmentError] = React.useState('');
  const [draft, setDraft] = React.useState(() => archiveDraft(item));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const needsAttachments = (near || editing) && attachments === null;

  React.useEffect(() => {
    if (!window.IntersectionObserver) {
      setNear(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNear(true);
        observer.disconnect();
      }
    }, { rootMargin: '160px' });
    observer.observe(article.current);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (!needsAttachments || attachmentError) return undefined;
    let active = true;
    window.fetchApiJson(item.editUrl, { auth: true })
      .then((data) => { if (active) setAttachments(data.attachments || []); })
      .catch(() => { if (active) setAttachmentError('Не удалось загрузить вложения.'); });
    return () => { active = false; };
  }, [item.editUrl, needsAttachments, attachmentError]);

  React.useEffect(() => {
    if (initialOpen) article.current.scrollIntoView({ block: 'center' });
  }, [initialOpen]);

  const start = () => {
    setDraft(archiveDraft(item));
    setError('');
    setEditing(true);
  };

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const saved = await window.fetchApiJson(item.editUrl, {
        method: 'PATCH',
        auth: true,
        body: {
          ...draft,
          task_number: Number(draft.task_number),
        },
      });
      setAttachments(saved.attachments || []);
      setEditing(false);
      onSaved(saved);
    } catch (err) {
      setError(err.message || 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article ref={article} className="px-4 py-5 sm:px-7 sm:py-6">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-semibold text-ink break-words">{item.short_title}</h3>
          {item.kege_number && <p className="mt-1 text-xs text-ink/55">КЭГЭ №{item.kege_number}</p>}
        </div>
        <button type="button" aria-expanded={actionsOpen} aria-describedby={titleId}
          onClick={() => setActionsOpen((open) => !open)}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-ink/65 hover:bg-violet-50 hover:text-violet-700">
          Действия
        </button>
      </div>
      {item.body?.trim()
        ? <ArchiveBody text={item.body} />
        : <p className="text-sm text-ink/60">Условие пока не добавлено.</p>}
      {attachments?.length > 0 && <window.LessonAttachments items={attachments} statement={item.body} plain />}
      {attachmentError && (
        <p role="status" className="mt-2 text-sm text-ink/65">
          {attachmentError}{' '}
          <button type="button" className="text-violet-700 underline" onClick={() => setAttachmentError('')}>Повторить</button>
        </p>
      )}
      {actionsOpen && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-black/[0.06] pt-3">
          <button type="button" onClick={() => onAssign(item.public_id)}
            className="py-1 text-sm font-semibold text-violet-700">Назначить ДЗ</button>
          {!editing && <button type="button" onClick={start}
            className="py-1 text-sm font-semibold text-violet-700">Редактировать</button>}
          {(!item.source_kind || item.source_kind === 'short_answer') && (
            <ArchiveModuleLink item={item} courseId={courseId} />
          )}
        </div>
      )}
      {actionsOpen && editing && (
        <div className="mt-4 space-y-3 border-t border-black/[0.06] pt-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block text-xs text-ink/55">
              Номер ЕГЭ
              <input value={draft.task_number}
                onChange={(event) => setDraft({ ...draft, task_number: event.target.value })}
                className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
            </label>
            <label className="block text-xs text-ink/55 sm:col-span-2">
              Прототип
              <input value={draft.prototype_name}
                onChange={(event) => setDraft({ ...draft, prototype_name: event.target.value })}
                className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
            </label>
          </div>
          <label className="block text-xs text-ink/55">
            Короткое название
            <input value={draft.short_title}
              onChange={(event) => setDraft({ ...draft, short_title: event.target.value })}
              className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          </label>
          <label className="block text-xs text-ink/55">
            Текст задания
            <textarea value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              rows={6}
              className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          </label>
          <ArchiveDetailsFields draft={draft} setDraft={setDraft} />
          {attachments !== null && <ArchiveImages editUrl={item.editUrl} items={attachments} setItems={setAttachments} />}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={save}
              className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-60">
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
            <button type="button" onClick={() => setEditing(false)}
              className="h-10 px-4 rounded-xl text-sm font-semibold text-ink/60">
              Отмена
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function NewArchiveCard({ courseId, number, prototype, onCreated, onCancel }) {
  const [draft, setDraft] = React.useState(() => archiveDraft({
    task_number: number,
    prototype_name: prototype,
  }));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const saved = await window.fetchApiJson(
        `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/`,
        {
          method: 'POST',
          auth: true,
          body: { ...draft, task_number: Number(draft.task_number) },
        },
      );
      onCreated(saved);
    } catch (err) {
      setError(err.message || 'Не удалось добавить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4 space-y-3">
      <h3 className="font-bold">Новое задание</h3>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block text-xs text-ink/55">
          Номер ЕГЭ
          <input value={draft.task_number}
            onChange={(event) => setDraft({ ...draft, task_number: event.target.value })}
            className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        </label>
        <label className="block text-xs text-ink/55 sm:col-span-2">
          Прототип, например зеркалка
          <input value={draft.prototype_name}
            onChange={(event) => setDraft({ ...draft, prototype_name: event.target.value })}
            className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        </label>
      </div>
      <label className="block text-xs text-ink/55">
        Короткое название
        <input value={draft.short_title}
          onChange={(event) => setDraft({ ...draft, short_title: event.target.value })}
          className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      </label>
      <label className="block text-xs text-ink/55">
        Текст задания
        <textarea value={draft.body} rows={4}
          onChange={(event) => setDraft({ ...draft, body: event.target.value })}
          className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      </label>
      <ArchiveDetailsFields draft={draft} setDraft={setDraft} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={save}
          className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-60">
          {busy ? 'Добавляем…' : 'Добавить'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}
          className="h-10 px-4 rounded-xl text-sm font-semibold text-ink/60">
          Отмена
        </button>
      </div>
    </div>
  );
}

function TaskArchiveShelf({ courseId, onAssign }) {
  const [items, setItems] = React.useState([]);
  const [selection, setSelection] = React.useState({ number: null, prototype: '' });
  const [adding, setAdding] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [newCardId, setNewCardId] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await window.fetchApiJson(
        `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/`,
        { auth: true },
      );
      const rows = (data || []).map((item) => ({
        ...item,
        editUrl: `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/${encodeURIComponent(item.public_id)}/`,
      }));
      setItems(rows);
    } catch (err) {
      setError(err.message || 'Не удалось открыть архив');
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  React.useEffect(() => { load(); }, [load]);

  const replace = (saved) => {
    setItems((prev) => prev.map((item) => (
      item.public_id === saved.public_id
        ? { ...item, ...saved }
        : item
    )));
    setNewCardId('');
  };

  if (loading) return <p className="text-sm text-ink/50">Загрузка заданий…</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;

  const search = query.trim().toLowerCase();
  const normalizedNumber = search.replace(/^#?0*/, '');
  const matching = items.filter((item) => !search
    || item.kege_number === normalizedNumber
    || [item.short_title, item.prototype_name].some((value) => value.toLowerCase().includes(search)));
  const numbers = [...new Set(matching.map((item) => item.task_number))].sort((a, b) => a - b);
  const number = numbers.includes(selection.number) ? selection.number : numbers[0];
  const numbered = matching.filter((item) => item.task_number === number);
  const prototypes = [...new Set(numbered.map((item) => item.prototype_name))];
  const prototype = prototypes.includes(selection.prototype) ? selection.prototype : prototypes[0];
  const visible = numbered.filter((item) => item.prototype_name === prototype)
    .sort((a, b) => a.order_index - b.order_index);

  return (
    <section className="max-w-4xl space-y-4" data-screen-label="Task archive">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold tracking-tight">Архив заданий</h2>
        <button type="button" onClick={() => setAdding(true)} disabled={adding}
          className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-violet-700 disabled:opacity-50">
          Добавить задание
        </button>
      </div>
      {adding && <NewArchiveCard courseId={courseId} number={number} prototype={prototype}
        onCancel={() => setAdding(false)} onCreated={(saved) => {
          setAdding(false);
          setNewCardId(saved.public_id);
          setSelection({ number: saved.task_number, prototype: saved.prototype_name });
          setQuery('');
          setItems((prev) => [...prev, {
            ...saved,
            editUrl: `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/${encodeURIComponent(saved.public_id)}/`,
          }]);
        }} />}
      {items.length > 0 && (
        <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-black/[0.06]">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">
              Номер ЕГЭ
              <select value={number ?? ''} disabled={!numbers.length}
                onChange={(event) => {
                  setSelection({ number: Number(event.target.value), prototype: '' });
                  setNewCardId('');
                }}
                className="mt-1 w-full h-11 px-3 rounded-xl bg-paper ring-1 ring-black/[0.08] text-sm disabled:opacity-50">
                {!numbers.length && <option value="">Нет заданий</option>}
                {numbers.map((value) => <option key={value} value={value}>Задание {value}</option>)}
              </select>
            </label>
            <label className="block text-sm font-semibold">
              Прототип
              <select value={prototype ?? ''} disabled={!prototypes.length}
                onChange={(event) => {
                  setSelection({ number, prototype: event.target.value });
                  setNewCardId('');
                }}
                className="mt-1 w-full h-11 px-3 rounded-xl bg-paper ring-1 ring-black/[0.08] text-sm disabled:opacity-50">
                {!prototypes.length && <option value="">Нет прототипов</option>}
                {prototypes.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          </div>
          <details onToggle={(event) => { if (!event.currentTarget.open) setQuery(''); }}>
            <summary className="w-fit cursor-pointer text-sm font-medium text-violet-700">Поиск заданий</summary>
            <input type="search" aria-label="Поиск заданий" value={query}
              onChange={(event) => { setQuery(event.target.value); setNewCardId(''); }}
              placeholder="Название, прототип или номер из КЭГЭ"
              className="mt-2 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          </details>
        </div>
      )}
      {visible.length ? (
        <ol aria-label="Задания выбранного прототипа" className="rounded-2xl bg-white ring-1 ring-black/[0.06]">
          {visible.map((item, index) => (
            <li key={item.public_id} className={index ? 'border-t border-black/[0.06]' : ''}>
              <ArchiveCard item={item} courseId={courseId}
                initialOpen={item.public_id === newCardId} onSaved={replace} onAssign={onAssign} />
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-ink/60">{search ? 'Задания не найдены.' : 'В курсе пока нет заданий.'}</p>}
    </section>
  );
}

function TaskGeneratePanel({ courseId, initialItemId }) {
  const [items, setItems] = React.useState([]);
  const [students, setStudents] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [hint, setHint] = React.useState('');
  const [number, setNumber] = React.useState('');
  const [prototype, setPrototype] = React.useState('');
  const [itemId, setItemId] = React.useState('');
  const [picked, setPicked] = React.useState(() => new Set());
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        const [archive, people] = await Promise.all([
          window.fetchApiJson(
            `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/`,
            { auth: true },
          ),
          window.fetchApiJson(
            `/api/mentoring/courses/${encodeURIComponent(courseId)}/students/`,
            { auth: true },
          ),
        ]);
        if (cancelled) return;
        const rows = archive || [];
        setItems(rows);
        setStudents((people && people.students) || []);
        const first = rows.find((row) => row.public_id === initialItemId) || rows[0];
        if (first) {
          setNumber(String(first.task_number));
          setPrototype(first.prototype_name);
          setItemId(first.public_id);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Не удалось открыть выдачу');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [courseId, initialItemId]);

  const numbers = [...new Set(items.map((item) => String(item.task_number)))];
  const prototypes = [...new Set(
    items.filter((item) => String(item.task_number) === String(number))
      .map((item) => item.prototype_name),
  )];
  const cards = items.filter((item) => (
    String(item.task_number) === String(number) && item.prototype_name === prototype
  ));

  React.useEffect(() => {
    if (!cards.some((item) => item.public_id === itemId)) {
      setItemId(cards[0] ? cards[0].public_id : '');
    }
  }, [number, prototype, items]);

  const toggle = (id) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const wholeCourse = students.length > 2 && picked.size >= students.length;
  const canAssign = Boolean(itemId) && picked.size > 0 && !wholeCourse && !busy;

  const assign = async () => {
    setBusy(true);
    setError('');
    setHint('');
    try {
      const data = await window.fetchApiJson(
        `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/assign/`,
        {
          method: 'POST',
          auth: true,
          body: {
            item_public_id: itemId,
            student_public_ids: [...picked],
          },
        },
      );
      setHint(data.created === 1 ? 'Задание назначено ученику.' : `Выдано заданий: ${data.created}.`);
      setPicked(new Set());
    } catch (err) {
      setError(err.message || 'Не удалось задать');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <p className="text-sm text-ink/50">Загрузка…</p>;

  return (
    <div className="space-y-5" data-screen-label="Generate task">
      <div>
        <h2 className="text-xl font-extrabold tracking-tight">Сгенерировать задание</h2>
        <p className="text-sm text-ink/55 mt-1">
          Выберите карточку и отметьте тех, кому нужно её задать.
        </p>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {hint && <p className="text-sm text-emerald-700">{hint}</p>}
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="block text-xs text-ink/55">
          Номер задания
          <select value={number} onChange={(event) => {
            const next = event.target.value;
            setNumber(next);
            const nextProto = items.find((item) => String(item.task_number) === next);
            setPrototype(nextProto ? nextProto.prototype_name : '');
          }}
            className="mt-1 w-full h-11 px-3 rounded-xl ring-1 ring-black/[0.08] bg-white text-sm">
            {numbers.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-ink/55">
          Прототип
          <select value={prototype} onChange={(event) => setPrototype(event.target.value)}
            className="mt-1 w-full h-11 px-3 rounded-xl ring-1 ring-black/[0.08] bg-white text-sm">
            {prototypes.map((value) => (
              <option key={value} value={value}>{number} задание {value}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4">
        <div className="text-xs font-semibold uppercase tracking-widest text-ink/40">Карточка</div>
        <div className="mt-2 space-y-2">
          {cards.map((item) => (
            <label key={item.public_id} className="flex items-start gap-3 text-sm">
              <input type="radio" name="archive-card" className="mt-1"
                checked={itemId === item.public_id}
                onChange={() => setItemId(item.public_id)} />
              <span>
                <span className="font-semibold">{item.shelf_label}</span>
                <span className="block text-ink/60">{item.short_title}</span>
              </span>
            </label>
          ))}
          {cards.length === 0 && <p className="text-sm text-ink/50">Нет карточек с таким прототипом.</p>}
        </div>
      </div>
      <div className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4">
        <div className="text-xs font-semibold uppercase tracking-widest text-ink/40">Ученики</div>
        <p className="mt-1 text-xs text-ink/45">Отметьте одного или нескольких учеников.</p>
        <ul className="mt-3 space-y-2">
          {students.map((row) => (
            <li key={row.user_public_id}>
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox"
                  checked={picked.has(row.user_public_id)}
                  onChange={() => toggle(row.user_public_id)} />
                <span>{personLabel(row)}</span>
              </label>
            </li>
          ))}
          {students.length === 0 && <li className="text-sm text-ink/50">На курсе пока нет учеников.</li>}
        </ul>
      </div>
      <button type="button" disabled={!canAssign} onClick={assign}
        className="h-11 px-5 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-50">
        {busy ? 'Задаём…' : 'Задать ученику'}
      </button>
    </div>
  );
}

window.TaskArchiveShelf = TaskArchiveShelf;
window.TaskGeneratePanel = TaskGeneratePanel;
