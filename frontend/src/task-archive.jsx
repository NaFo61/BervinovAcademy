// Полка заданий и вкладка «Сгенерировать задание» в кабинете ментора.

function shelfGroups(items) {
  const groups = [];
  const index = new Map();
  (items || []).forEach((item) => {
    const key = `${item.task_number}\0${item.prototype_name}`;
    if (!index.has(key)) {
      const group = {
        key,
        number: item.task_number,
        prototype: item.prototype_name,
        label: item.shelf_label,
        items: [],
      };
      index.set(key, group);
      groups.push(group);
    }
    index.get(key).items.push(item);
  });
  return groups;
}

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

function ArchiveImages({ editUrl }) {
  const [items, setItems] = React.useState([]);
  const [busy, setBusy] = React.useState(true);
  const [error, setError] = React.useState('');

  React.useEffect(() => {
    let active = true;
    window.fetchApiJson(editUrl, { auth: true })
      .then((data) => { if (active) setItems(data.attachments || []); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [editUrl]);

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
      <window.LessonAttachments items={items} />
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

function ArchiveCard({ item, courseId, initialOpen, onSaved, onAssign }) {
  const [open, setOpen] = React.useState(initialOpen);
  const [draft, setDraft] = React.useState(() => archiveDraft(item));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const start = () => {
    setDraft(archiveDraft(item));
    setError('');
    setOpen(true);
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
      setOpen(false);
      onSaved(saved);
    } catch (err) {
      setError(err.message || 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4 shadow-soft">
      <div className="flex items-start gap-4">
        <div className="w-12 shrink-0 text-center">
          <div className="text-2xl font-extrabold tracking-tight text-ink">{item.task_number}</div>
          <div className="text-[10px] uppercase tracking-widest text-ink/40">номер</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-ink">{item.shelf_label}</div>
          <div className="mt-0.5 text-sm text-ink/60">{item.short_title}</div>
          {item.kege_number && <div className="mt-1 text-xs text-violet-700">КЭГЭ №{item.kege_number}</div>}
        </div>
        <button type="button" onClick={() => onAssign(item.public_id)}
          className="h-9 px-3 rounded-xl text-xs font-semibold text-violet-700 hover:bg-violet-50">Назначить ДЗ</button>
        <button type="button" onClick={start}
          className="h-9 px-3 rounded-xl text-xs font-semibold text-violet-700 ring-1 ring-violet-200 hover:bg-violet-50">
          Править
        </button>
      </div>
      {open && draft && (
        <div className="mt-4 space-y-3 border-t border-black/[0.06] pt-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block text-xs text-ink/55">
              Номер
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
          <ArchiveImages editUrl={item.editUrl} />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={save}
              className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-60">
              {busy ? 'Сохраняем…' : 'Сохранить'}
            </button>
            <button type="button" onClick={() => setOpen(false)}
              className="h-10 px-4 rounded-xl text-sm font-semibold text-ink/60">
              Закрыть
            </button>
          </div>
          {(!item.source_kind || item.source_kind === 'short_answer') && (
            <ArchiveModuleLink item={item} courseId={courseId} />
          )}
        </div>
      )}
    </article>
  );
}

function NewArchiveCard({ courseId, onCreated }) {
  const empty = archiveDraft({});
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(empty);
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
      setDraft(empty);
      setOpen(false);
      onCreated(saved);
    } catch (err) {
      setError(err.message || 'Не удалось добавить');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-violet-700">
        Добавить карточку
      </button>
    );
  }

  return (
    <div className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4 space-y-3">
      <h3 className="font-bold">Новая карточка</h3>
      <div className="grid sm:grid-cols-3 gap-3">
        <label className="block text-xs text-ink/55">
          Номер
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
        <button type="button" onClick={() => setOpen(false)}
          className="h-10 px-4 rounded-xl text-sm font-semibold text-ink/60">
          Отмена
        </button>
      </div>
    </div>
  );
}

function TaskArchiveShelf({ courseId, onAssign }) {
  const [items, setItems] = React.useState([]);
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
  };

  if (loading) return <p className="text-sm text-ink/50">Собираем полку…</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;

  const search = query.trim().toLowerCase();
  const normalizedNumber = search.replace(/^#?0*/, '');
  const groups = shelfGroups(items.filter((item) => !search
    || item.kege_number === normalizedNumber
    || [item.short_title, item.prototype_name].some((value) => value.toLowerCase().includes(search))));
  return (
    <div className="space-y-6" data-screen-label="Task archive">
      <div>
        <h2 className="text-xl font-extrabold tracking-tight">Архив заданий</h2>
        <p className="text-sm text-ink/55 mt-1">
          Полка курса: номер, прототип и короткое название. Можно поправить карточку или добавить свою.
        </p>
      </div>
      <NewArchiveCard courseId={courseId} onCreated={(saved) => {
        setNewCardId(saved.public_id);
        setQuery('');
        setItems((prev) => [...prev, {
          ...saved,
          editUrl: `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/${encodeURIComponent(saved.public_id)}/`,
        }]);
      }} />
      <label className="block text-sm text-ink/70">
        Поиск заданий
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Название, прототип или номер из КЭГЭ"
          className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      </label>
      {groups.length === 0 ? (
        <p className="text-sm text-ink/50">{search ? 'Задания не найдены.' : 'В курсе пока нет заданий.'}</p>
      ) : groups.map((group) => (
        <section key={group.key} className="space-y-3">
          <h3 className="text-sm font-bold text-ink/70">{group.label}</h3>
          <div className="space-y-3">
            {group.items.map((item) => (
              <ArchiveCard key={item.public_id} item={item} courseId={courseId}
                initialOpen={item.public_id === newCardId} onSaved={replace} onAssign={onAssign} />
            ))}
          </div>
        </section>
      ))}
    </div>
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
