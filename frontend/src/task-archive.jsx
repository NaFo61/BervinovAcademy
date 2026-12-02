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

function ArchiveCard({ item, onSaved }) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const start = () => {
    setDraft({
      task_number: item.task_number,
      prototype_name: item.prototype_name,
      short_title: item.short_title,
      body: item.body || '',
      answer_key: item.answer_key || '',
    });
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
        </div>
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
          <label className="block text-xs text-ink/55">
            Ответ для вас. Ученик его не видит.
            <input value={draft.answer_key}
              onChange={(event) => setDraft({ ...draft, answer_key: event.target.value })}
              className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          </label>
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
        </div>
      )}
    </article>
  );
}

function NewArchiveCard({ courseId, onCreated }) {
  const empty = {
    task_number: '1',
    prototype_name: '',
    short_title: '',
    body: '',
    answer_key: '',
  };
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

function TaskArchiveShelf({ courseId }) {
  const [items, setItems] = React.useState([]);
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

  const groups = shelfGroups(items);
  return (
    <div className="space-y-6" data-screen-label="Task archive">
      <div>
        <h2 className="text-xl font-extrabold tracking-tight">Архив заданий</h2>
        <p className="text-sm text-ink/55 mt-1">
          Полка курса: номер, прототип и короткое название. Можно поправить карточку или добавить свою.
        </p>
      </div>
      <NewArchiveCard courseId={courseId} onCreated={(saved) => {
        setItems((prev) => [...prev, {
          ...saved,
          editUrl: `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/${encodeURIComponent(saved.public_id)}/`,
        }]);
      }} />
      {groups.length === 0 ? (
        <p className="text-sm text-ink/50">В курсе пока нет заданий.</p>
      ) : groups.map((group) => (
        <section key={group.key} className="space-y-3">
          <h3 className="text-sm font-bold text-ink/70">{group.label}</h3>
          <div className="space-y-3">
            {group.items.map((item) => (
              <ArchiveCard key={item.public_id} item={item} onSaved={replace} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function TaskGeneratePanel({ courseId }) {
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
        const first = rows[0];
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
  }, [courseId]);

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
  const canAssign = Boolean(itemId) && picked.size >= 2 && !wholeCourse && !busy;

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
      setHint(`Задали ${data.created} ученикам. Сообщение в бот не уходит.`);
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
          Выберите номер и прототип, отметьте нескольких учеников и нажмите «Задать ученику».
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
        <p className="mt-1 text-xs text-ink/45">Отметьте нескольких. Всех с курса разом не задаём.</p>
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
