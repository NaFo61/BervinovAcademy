// Полка заданий и вкладка «Сгенерировать задание» в кабинете ментора.

const ARCHIVE_IMAGE_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.svg';
const ARCHIVE_MAX_IMAGE_SIZE = 20 * 1024 * 1024;

function personLabel(row) {
  const name = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
  return name || row.email || 'Ученик';
}

function archiveImageRows(items) {
  return (items || []).filter((row) => (
    window.isLessonImageAttachment
      ? window.isLessonImageAttachment(row)
      : /\.(png|jpe?g|gif|webp|svg)$/i.test(row.name || row.url || '')
  ));
}

function ArchiveFloatingPanel({
  open, anchorRef, onClose, children, matchWidth, role, labelledBy, id, panelRef, className, onKeyDown,
}) {
  const innerRef = React.useRef(null);
  const [pos, setPos] = React.useState({ top: 0, left: 0, width: 0, ready: false });

  const setPanel = React.useCallback((node) => {
    innerRef.current = node;
    if (panelRef) panelRef.current = node;
  }, [panelRef]);

  const place = React.useCallback(() => {
    const anchor = anchorRef.current;
    const panel = innerRef.current;
    if (!anchor || !panel) return;
    const rect = anchor.getBoundingClientRect();
    const height = panel.offsetHeight || 240;
    const width = matchWidth ? rect.width : Math.max(panel.offsetWidth, 208);
    const above = window.innerHeight - rect.bottom < height + 12 && rect.top > height + 12;
    const top = above ? Math.max(8, rect.top - height - 6) : rect.bottom + 6;
    const left = matchWidth
      ? rect.left
      : Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8);
    setPos({ top, left, width: matchWidth ? rect.width : width, ready: true });
  }, [anchorRef, matchWidth]);

  React.useLayoutEffect(() => {
    if (!open) return undefined;
    place();
    const frame = window.requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event) => {
      const target = event.target;
      if (innerRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;
  const tree = (
    <div
      ref={setPanel}
      id={id}
      role={role}
      aria-labelledby={labelledBy}
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        width: pos.width || undefined,
        zIndex: 80,
        visibility: pos.ready ? 'visible' : 'hidden',
        pointerEvents: 'auto',
      }}
      className={className}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
  return (typeof ReactDOM !== 'undefined' && ReactDOM.createPortal)
    ? ReactDOM.createPortal(tree, document.body)
    : tree;
}

function ArchivePicker({ label, options, value, onChange, empty = 'Выберите', disabled }) {
  const id = React.useId();
  const trigger = React.useRef(null);
  const list = React.useRef(null);
  const [open, setOpen] = React.useState(false);
  const selected = options.find((option) => option.value === value);

  React.useEffect(() => {
    if (!open) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const option = list.current?.querySelector('[aria-selected="true"]')
        || list.current?.firstElementChild;
      option?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const handleKeys = (event) => {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    if (!open) {
      setOpen(true);
      return;
    }
    const rows = [...(list.current?.children || [])];
    const current = rows.indexOf(document.activeElement);
    const next = {
      ArrowDown: Math.min(current + 1, rows.length - 1),
      ArrowUp: Math.max(current - 1, 0),
      Home: 0,
      End: rows.length - 1,
    }[event.key];
    rows[next]?.focus();
  };

  return (
    <div className="relative min-w-0" onKeyDown={handleKeys}>
      <span id={id + '-label'} className="mb-1.5 block text-sm font-semibold text-ink">{label}</span>
      <button ref={trigger} type="button" disabled={disabled || !options.length}
        aria-labelledby={id + '-label ' + id + '-value'} aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? id + '-options' : undefined}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm font-semibold hover:border-violet-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-500 disabled:opacity-50">
        <span id={id + '-value'} className="min-w-0 truncate">{selected?.label || empty}</span>
        <window.I.ChevronDown className={`h-4 w-4 shrink-0 text-ink/60 ${open ? 'rotate-180' : ''}`} />
      </button>
      <ArchiveFloatingPanel
        open={open}
        anchorRef={trigger}
        onClose={close}
        matchWidth
        role="listbox"
        labelledBy={id + '-label'}
        id={id + '-options'}
        panelRef={list}
        onKeyDown={handleKeys}
        className="max-h-64 overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-soft"
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button key={option.value} type="button" role="option" aria-selected={active} tabIndex={-1}
              onClick={() => { onChange(option.value); close(); }}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-violet-50 focus:bg-violet-50 focus:outline-none ${active ? 'font-semibold text-violet-800' : 'text-ink'}`}>
              <span className="min-w-0 break-words">{option.label}</span>
              {active && <window.I.Check className="h-4 w-4 shrink-0" />}
            </button>
          );
        })}
      </ArchiveFloatingPanel>
    </div>
  );
}

function archiveDraft(item) {
  return {
    task_number: item.task_number ?? '1',
    prototype_code: item.prototype_code || '',
    short_title: item.short_title || '',
    body: item.body || '',
    answer_key: item.answer_key || '',
    solution_text: item.solution_text || '',
    kege_number: item.kege_number || '',
    explanation_blocks: item.explanation_blocks || [],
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
      </label>
      <label className="block text-xs text-ink/60">
        Правильный ответ
        <input value={draft.answer_key}
          onChange={(event) => setDraft({ ...draft, answer_key: event.target.value })}
          className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
      </label>
      <div className="block text-xs text-ink/60">
        Решение
        {window.RichHtmlEditor ? (
          <div className="mt-1">
            <window.RichHtmlEditor html={draft.solution_text}
              onChange={(html) => setDraft({ ...draft, solution_text: html })}
              placeholder="Как получился ответ: шаги, формулы, вывод." />
          </div>
        ) : (
          <textarea value={draft.solution_text} rows={5}
            onChange={(event) => setDraft({ ...draft, solution_text: event.target.value })}
            className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        )}
      </div>
    </>
  );
}

async function downloadArchiveZip(path, fallbackName) {
  const load = async () => {
    const headers = {};
    const token = window.getAccessToken && window.getAccessToken();
    if (token) headers.Authorization = 'Bearer ' + token;
    const base = window.getApiBase ? window.getApiBase() : '';
    return fetch(`${base}${path}`, { headers, credentials: 'omit' });
  };
  let response = await load();
  if (response.status === 401 && window.refreshAccessToken) {
    const ok = await window.refreshAccessToken();
    if (ok) response = await load();
  }
  if (!response.ok) {
    let message = 'Не удалось выгрузить архив.';
    if (response.status === 502 || response.status === 504) {
      message = 'Сервер не успел собрать архив. Попробуйте ещё раз или выгрузите одно задание.';
    } else if (response.status === 413) {
      message = 'Архив слишком большой. Выгрузите задания по одному.';
    }
    try {
      const data = await response.json();
      message = (window.formatDrfError && window.formatDrfError(data)) || data.detail || message;
    } catch (_) { /* ответ не JSON */ }
    throw new Error(message);
  }
  const blob = await response.blob();
  const kind = (response.headers.get('Content-Type') || blob.type || '').toLowerCase();
  if (kind.includes('text/html')) {
    throw new Error('Сервер не успел собрать архив. Попробуйте ещё раз или выгрузите одно задание.');
  }
  const header = response.headers.get('Content-Disposition') || '';
  const match = /filename\*=UTF-8''([^;]+)|filename="([^"]+)"/i.exec(header);
  let name = fallbackName;
  try {
    if (match) name = decodeURIComponent((match[1] || match[2] || '').trim()) || fallbackName;
  } catch (_) { /* keep fallback */ }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name || fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function uploadArchiveImage(editUrl, file) {
  const form = new FormData();
  form.append('file', file);
  return window.fetchApiForm(editUrl + 'attachments/', form, { method: 'POST' });
}

function ArchiveImages({ editUrl, items, setItems, onRemoved }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const upload = async (files) => {
    if (busy || !files.length) return;
    setBusy(true);
    setError('');
    try {
      for (const file of files) {
        const row = await uploadArchiveImage(editUrl, file);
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
      if (onRemoved) onRemoved(row.public_id);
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
        <input type="file" multiple accept={ARCHIVE_IMAGE_ACCEPT} disabled={busy}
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
      const saved = await window.fetchApiJson(item.editUrl, { method: 'POST', auth: true, body: { module: moduleId } });
      setMessage(saved.module_title
        ? `Задание стоит в модуле «${saved.module_title}». Его видно во вкладке «Редактор».`
        : 'Задание перенесено в курс.');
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
          Перенести в курс
        </button>
      ) : modules.length ? (
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[220px] max-w-full">
            <ArchivePicker label="Модуль курса" value={moduleId} disabled={busy} empty="Выберите модуль"
              options={modules.map((module) => ({ value: module.public_id, label: module.title }))}
              onChange={(next) => { setModuleId(next); setMessage(''); }} />
          </div>
          <button type="button" onClick={link} disabled={!moduleId || busy}
            className="h-10 px-4 rounded-xl text-sm font-semibold text-violet-700 disabled:opacity-50">Поставить в модуль</button>
        </div>
      ) : <p className="text-sm text-ink/60">Создайте модуль в редакторе курса.</p>}
      {message && <p role="status" className="text-sm text-emerald-700">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

function ArchiveBody({ text, solution = false, statement }) {
  if (!text?.trim()) return null;
  const truthQuestion = window.renderExamTruthQuestion(text);
  if (truthQuestion) return truthQuestion;
  if (/<\/?[a-z][a-z0-9]*(?:\s|>|\/)/i.test(text)) {
    const html = solution
      ? window.renderTaskSolutionHtml(text, statement)
      : window.renderTaskBodyHtml(text, statement);
    return (
      <div className="theory-content min-w-0 break-words overflow-x-auto"
        dangerouslySetInnerHTML={{ __html: html }} />
    );
  }
  return <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink/80">{text}</p>;
}

function prototypesFor(catalog, taskNumber) {
  return (catalog || []).filter((row) => row.task_number === Number(taskNumber));
}

function liveTitleKey(value) {
  return String(value || '').trim().toLowerCase().replace(/ё/g, 'е');
}

function hasLiveTitle(rows, title, exceptCode) {
  const key = liveTitleKey(title);
  if (!key) return false;
  return rows.some((row) => (
    row.code !== exceptCode && liveTitleKey(row.title) === key
  ));
}

const EGE_NUMBERS = Array.from({ length: 27 }, (_, index) => index + 1);

function prototypeRemoveCopy(row) {
  const count = Number(row.card_count) || 0;
  if (count > 0) {
    return `На «${row.title}» сейчас ${count} заданий в архиве. Они пропадут с полки. Уроки в курсе останутся. Вернуть нельзя.`;
  }
  if (row.has_history) {
    return `На «${row.title}» сейчас нет заданий на полке. Старые убранные карточки останутся в истории без этого типа.`;
  }
  return `«${row.title}» пропадёт из списка. Заданий на нём нет.`;
}

function prototypeClearCopy(number, rows) {
  const types = rows.length;
  const cards = rows.reduce((sum, row) => sum + (Number(row.card_count) || 0), 0);
  if (cards > 0) {
    return `У задания ${number} сейчас ${types} прототипов. Они пропадут из списка. С полки уйдёт ${cards} заданий. Уроки в курсе останутся. Вернуть нельзя.`;
  }
  return `У задания ${number} сейчас ${types} прототипов. Список станет пустым. Заданий на полке нет. Вернуть нельзя.`;
}

function OrderGrip({ disabled, label, onPointerDown }) {
  return (
    <span
      role="button"
      aria-disabled={disabled ? 'true' : 'false'}
      aria-label={label}
      title="Перетащите, чтобы изменить порядок"
      onPointerDown={(event) => {
        if (disabled) return;
        if (event.button != null && event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_err) { /* старые браузеры */ }
        onPointerDown(event);
      }}
      className={`order-grip shrink-0 ${disabled ? 'is-disabled' : ''}`}
    >
      <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
        <circle cx="2" cy="2.5" r="1.15" fill="currentColor" />
        <circle cx="8" cy="2.5" r="1.15" fill="currentColor" />
        <circle cx="2" cy="8" r="1.15" fill="currentColor" />
        <circle cx="8" cy="8" r="1.15" fill="currentColor" />
        <circle cx="2" cy="13.5" r="1.15" fill="currentColor" />
        <circle cx="8" cy="13.5" r="1.15" fill="currentColor" />
      </svg>
    </span>
  );
}

function orderIndexUnderPointer(rowKey, clientY, fallback) {
  const esc = window.CSS && window.CSS.escape ? window.CSS.escape(String(rowKey)) : String(rowKey);
  const nodes = document.querySelectorAll(`[data-order-row="${esc}"]`);
  if (!nodes.length) return fallback;
  let over = Number(nodes[0].dataset.orderIndex);
  for (let i = 0; i < nodes.length; i += 1) {
    const rect = nodes[i].getBoundingClientRect();
    const idx = Number(nodes[i].dataset.orderIndex);
    if (clientY < rect.top + rect.height / 2) return idx;
    over = idx;
  }
  return over;
}

function PrototypeBook({ catalog, number, onNumberChanged, reload }) {
  const [draft, setDraft] = React.useState('');
  const [editing, setEditing] = React.useState('');
  const [editTitle, setEditTitle] = React.useState('');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState('');
  const [removeAsk, setRemoveAsk] = React.useState(null);
  const [clearAsk, setClearAsk] = React.useState(false);
  const [dragMark, setDragMark] = React.useState(null);
  const dragListeners = React.useRef(null);
  const rows = prototypesFor(catalog, number);
  const listKey = `prototypes-${number}`;

  React.useEffect(() => {
    setEditing('');
    setDraft('');
    setError('');
    setRemoveAsk(null);
    setClearAsk(false);
    setDragMark(null);
  }, [number]);

  React.useEffect(() => () => {
    if (dragListeners.current) dragListeners.current();
  }, []);

  const run = async (key, work) => {
    if (busy) return;
    setBusy(key);
    setError('');
    try {
      await work();
      await reload();
    } catch (err) {
      setRemoveAsk(null);
      setClearAsk(false);
      setError(err.message || 'Не удалось изменить прототип');
    } finally {
      setBusy('');
    }
  };

  const addRow = () => {
    const title = draft.trim();
    if (!title) {
      setError('Напишите название прототипа.');
      return;
    }
    if (hasLiveTitle(rows, title)) {
      setError('Такое название уже есть у этого задания.');
      return;
    }
    run('add', async () => {
      await window.fetchApiJson('/api/mentoring/ege-informatics-prototypes/', {
        method: 'POST',
        auth: true,
        body: { task_number: number, title },
      });
      setDraft('');
    });
  };

  const saveTitle = (code) => {
    const title = editTitle.trim();
    if (!title) {
      setError('Напишите название прототипа.');
      return;
    }
    if (hasLiveTitle(rows, title, code)) {
      setError('Такое название уже есть у этого задания.');
      return;
    }
    run(code, async () => {
      await window.fetchApiJson(
        `/api/mentoring/ege-informatics-prototypes/${encodeURIComponent(code)}/`,
        { method: 'PATCH', auth: true, body: { title } },
      );
      setEditing('');
    });
  };

  const placeRow = (from, to) => {
    if (from === to || !rows[from] || rows[to] == null) return;
    const moved = rows[from];
    run(`${moved.code}-place`, () => window.fetchApiJson(
      `/api/mentoring/ege-informatics-prototypes/${encodeURIComponent(moved.code)}/`,
      { method: 'PATCH', auth: true, body: { index: to } },
    ));
  };

  const beginDrag = (from) => {
    if (busy || rows.length < 2) return;
    if (dragListeners.current) dragListeners.current();
    const overRef = { current: from };
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
    const move = (ev) => {
      const over = orderIndexUnderPointer(listKey, ev.clientY, from);
      overRef.current = over;
      setDragMark({ row: listKey, index: over, from });
    };
    const end = () => {
      detach();
      dragListeners.current = null;
      setDragMark(null);
      if (overRef.current !== from) placeRow(from, overRef.current);
    };
    dragListeners.current = detach;
    setDragMark({ row: listKey, index: from, from });
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  const removeRow = (code) => run(`del-${code}`, async () => {
    await window.fetchApiJson(
      `/api/mentoring/ege-informatics-prototypes/${encodeURIComponent(code)}/`,
      { method: 'DELETE', auth: true },
    );
    setRemoveAsk(null);
  });

  const clearRows = () => run('clear', async () => {
    await window.fetchApiJson('/api/mentoring/ege-informatics-prototypes/clear/', {
      method: 'POST',
      auth: true,
      body: { confirm: true, task_number: number },
    });
    setClearAsk(false);
  });

  return (
    <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-black/[0.06]" data-screen-label="EGE prototypes">
      <div>
        <h3 className="text-base font-extrabold tracking-tight">Прототипы по номерам ЕГЭ</h3>
        <p className="mt-1 text-sm text-ink/55">
          Здесь видно, на какие типы делится каждое задание. Можно переименовать, добавить
          или перетащить, как уроки в курсе. Старые подписи и шаблон не мешают.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <div className="max-w-sm min-w-[12rem] flex-1">
          <ArchivePicker label="Номер задания" value={number}
            options={EGE_NUMBERS.map((value) => ({ value, label: `Задание ${value}` }))}
            onChange={onNumberChanged} />
        </div>
        <button type="button" disabled={!!busy || rows.length === 0}
          onClick={() => { setClearAsk(true); setError(''); }}
          className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-red-700 disabled:opacity-50"
          title="Убрать все прототипы этого номера">
          {busy === 'clear' ? 'Очищаю…' : 'Очистить все прототипы'}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {rows.length === 0 ? (
        <p className="text-sm text-ink/60">У этого номера пока нет прототипов. Добавьте первый.</p>
      ) : (
        <ol className="divide-y divide-black/[0.06] rounded-xl ring-1 ring-black/[0.06]">
          {rows.map((row, index) => {
            const marked = dragMark && dragMark.row === listKey;
            const over = marked && dragMark.index === index && dragMark.from !== index;
            const dragging = marked && dragMark.from === index;
            return (
            <li key={row.code}
              data-order-row={listKey}
              data-order-index={index}
              className={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${over ? 'order-row-over' : ''} ${dragging ? 'opacity-60' : ''}`}>
              <OrderGrip disabled={!!busy || rows.length < 2} label="Переместить прототип"
                onPointerDown={() => beginDrag(index)} />
              <span className="w-6 text-xs font-semibold text-ink/45">{index + 1}</span>
              {editing === row.code ? (
                <form className="flex min-w-0 flex-1 flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); saveTitle(row.code); }}>
                  <input value={editTitle} onChange={(event) => setEditTitle(event.target.value)}
                    aria-label="Новое название прототипа"
                    className="min-w-[12rem] flex-1 h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
                  <button type="submit" disabled={!!busy}
                    className="h-10 px-3 rounded-xl bg-violet-600 text-white text-sm font-semibold disabled:opacity-50">
                    Сохранить
                  </button>
                  <button type="button" onClick={() => setEditing('')}
                    className="h-10 px-3 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold">
                    Отмена
                  </button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-ink">{row.title}</p>
                    <p className="text-xs text-ink/50">В архивах курсов: {row.card_count || 0}</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" disabled={!!busy}
                      onClick={() => { setEditing(row.code); setEditTitle(row.title); setError(''); }}
                      className="h-9 px-2.5 rounded-lg bg-white ring-1 ring-black/[0.06] text-xs font-semibold text-violet-700">
                      Переименовать
                    </button>
                    <button type="button" disabled={!!busy}
                      onClick={() => setRemoveAsk(row)}
                      className="h-9 px-2.5 rounded-lg bg-white ring-1 ring-black/[0.06] text-xs font-semibold text-red-700 disabled:opacity-50"
                      title="Удалить прототип">
                      Удалить
                    </button>
                  </div>
                </>
              )}
            </li>
            );
          })}
        </ol>
      )}
      <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); addRow(); }}>
        <input value={draft} onChange={(event) => setDraft(event.target.value)}
          placeholder="Например, Маска и кратность"
          aria-label="Название нового прототипа"
          className="min-w-[12rem] flex-1 h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        <button type="submit" disabled={!!busy}
          className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-violet-700 disabled:opacity-50">
          {busy === 'add' ? 'Добавляю…' : 'Добавить прототип'}
        </button>
      </form>
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={!!removeAsk}
          title="Удалить прототип?"
          body={removeAsk ? prototypeRemoveCopy(removeAsk) : ''}
          confirmLabel={busy.startsWith('del-') ? 'Удаляю…' : 'Удалить'}
          danger
          onCancel={() => { if (!busy) setRemoveAsk(null); }}
          onConfirm={() => { if (removeAsk && !busy) removeRow(removeAsk.code); }}
        />
      )}
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={!!clearAsk}
          title="Очистить все прототипы?"
          body={clearAsk ? prototypeClearCopy(number, rows) : ''}
          confirmLabel={busy === 'clear' ? 'Очищаю…' : 'Очистить'}
          danger
          onCancel={() => { if (!busy) setClearAsk(false); }}
          onConfirm={() => { if (clearAsk && !busy) clearRows(); }}
        />
      )}
    </div>
  );
}

function withPrototype(draft, catalog, taskNumber) {
  const options = prototypesFor(catalog, taskNumber);
  const keep = options.some((row) => row.code === draft.prototype_code);
  return {
    ...draft,
    task_number: taskNumber,
    prototype_code: keep ? draft.prototype_code : options[0]?.code || '',
  };
}

function menuItemClass(danger) {
  return `flex w-full items-center px-3 py-2 text-left text-sm font-semibold hover:bg-violet-50 ${
    danger ? 'text-red-700 hover:bg-red-50' : 'text-ink'
  }`;
}

function ArchiveCard({
  item, courseId, isNew, onSaved, onAssign, onDelete, onExport, exportBusy, catalog, detailsOpen,
  onToggleDetails, navigate,
}) {
  const article = React.useRef(null);
  const actionsBtn = React.useRef(null);
  const titleId = React.useId();
  const showDetails = detailsOpen !== false;
  const [near, setNear] = React.useState(false);
  const [actionsOpen, setActionsOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [linking, setLinking] = React.useState(false);
  const [boardBusy, setBoardBusy] = React.useState(false);
  const [attachments, setAttachments] = React.useState(item.attachments ?? null);
  const [attachmentError, setAttachmentError] = React.useState('');
  const [draft, setDraft] = React.useState(() => archiveDraft(item));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const needsAttachments = (showDetails || actionsOpen || editing) && (near || editing || actionsOpen)
    && attachments === null;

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
    if (isNew) article.current.scrollIntoView({ block: 'center' });
  }, [isNew]);

  const closeMenu = () => setActionsOpen(false);

  const start = () => {
    if (!showDetails && onToggleDetails) onToggleDetails();
    setDraft(archiveDraft(item));
    setError('');
    setEditing(true);
    setLinking(false);
    closeMenu();
  };

  const sendToBoard = async () => {
    closeMenu();
    if (typeof navigate !== 'function' || !window.openTaskSheetOnBoard) return;
    setBoardBusy(true);
    setError('');
    try {
      let rows = attachments;
      if (rows === null) {
        const data = await window.fetchApiJson(item.editUrl, { auth: true });
        rows = data.attachments || [];
        setAttachments(rows);
      }
      const urls = archiveImageRows(rows)
        .map((row) => window.lessonImageFileUrl ? window.lessonImageFileUrl(row) : (row.url || ''))
        .filter(Boolean);
      await window.openTaskSheetOnBoard(navigate, {
        urls,
        title: item.short_title,
        statement: item.body,
      });
    } catch (err) {
      setError(err.message || 'Не удалось открыть доску');
      window.notifyUser?.('Доска не открылась', 'Не удалось собрать задание.');
    } finally {
      setBoardBusy(false);
    }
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
          explanation_blocks: window.serializeTheoryBlocksForSave
            ? window.serializeTheoryBlocksForSave(draft.explanation_blocks)
            : draft.explanation_blocks,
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

  const canBoard = typeof navigate === 'function'
    && (!window.whiteboardFeatureEnabled || window.whiteboardFeatureEnabled());
  const canLink = !item.source_kind || item.source_kind === 'short_answer';
  const actionsMenu = (
    <ArchiveFloatingPanel
      open={actionsOpen}
      anchorRef={actionsBtn}
      onClose={closeMenu}
      role="menu"
      labelledBy={titleId}
      className="min-w-[13.5rem] overflow-hidden rounded-xl bg-white py-1 shadow-glow ring-1 ring-black/[0.08]"
    >
      <button type="button" role="menuitem" className={menuItemClass()}
        onClick={start}>Редактировать</button>
      <button type="button" role="menuitem" className={menuItemClass()}
        onClick={() => { closeMenu(); onAssign(item.public_id); }}>Назначить ДЗ</button>
      {canLink && (
        <button type="button" role="menuitem" className={menuItemClass()}
          onClick={() => {
            if (!showDetails && onToggleDetails) onToggleDetails();
            setLinking(true);
            closeMenu();
          }}>Перенести в курс</button>
      )}
      {canBoard && (
        <button type="button" role="menuitem" disabled={boardBusy} className={menuItemClass()}
          onClick={sendToBoard}>{boardBusy ? 'Собираем…' : 'На доску'}</button>
      )}
      <button type="button" role="menuitem" className={menuItemClass()}
        onClick={() => { closeMenu(); onExport(); }}>Выгрузить</button>
      {onDelete && (
        <button type="button" role="menuitem" className={menuItemClass(true)}
          onClick={() => { closeMenu(); onDelete(); }}>Удалить</button>
      )}
    </ArchiveFloatingPanel>
  );
  const actionsButton = (
    <button ref={actionsBtn} type="button" aria-expanded={actionsOpen} aria-haspopup="menu"
      aria-describedby={titleId}
      onClick={() => setActionsOpen((open) => !open)}
      className="relative z-20 shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-ink/65 hover:bg-violet-50 hover:text-violet-700">
      Действия
    </button>
  );

  if (!showDetails) {
    const number = item.kege_number
      ? `№ ${item.task_number} · КЭГЭ ${item.kege_number}`
      : `№ ${item.task_number}`;
    return (
      <article ref={article} className="relative z-0 flex items-center gap-2 px-4 py-3 sm:px-7">
        <button type="button" onClick={onToggleDetails} aria-expanded={false}
          className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left">
          <span className="min-w-0">
            <span className="text-xs font-semibold text-violet-800">{number}</span>
            <span id={titleId} className="mt-0.5 block font-semibold text-ink break-words">{item.short_title}</span>
          </span>
          <span className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-violet-700">Открыть</span>
        </button>
        <button type="button" onClick={onExport} disabled={!!exportBusy}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50">
          {exportBusy ? 'Готовлю…' : 'Выгрузить'}
        </button>
        {actionsButton}
        {actionsMenu}
      </article>
    );
  }

  return (
    <article ref={article} className={`relative px-4 py-5 sm:px-7 sm:py-6 ${actionsOpen ? 'z-20' : 'z-0'}`}>
      <div className="relative z-20 mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="font-semibold text-ink break-words">{item.short_title}</h3>
          {item.kege_number && <p className="mt-1 text-xs text-ink/55">КЭГЭ №{item.kege_number}</p>}
        </div>
        {onToggleDetails && (
          <button type="button" aria-expanded onClick={onToggleDetails}
            className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-50">
            Свернуть
          </button>
        )}
        <button type="button" onClick={onExport} disabled={!!exportBusy}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-violet-700 hover:bg-violet-50 disabled:opacity-50">
          {exportBusy ? 'Готовлю…' : 'Выгрузить'}
        </button>
        {actionsButton}
        {actionsMenu}
      </div>
      {linking && canLink && (
        <div className="mb-4 rounded-xl bg-violet-50/70 p-3">
          <ArchiveModuleLink item={item} courseId={courseId} />
        </div>
      )}
      {editing && (
        <div className="mt-4 space-y-3 border-t border-black/[0.06] pt-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block text-xs text-ink/55">
              Номер ЕГЭ
              <input value={draft.task_number}
                onChange={(event) => setDraft(withPrototype(draft, catalog, event.target.value))}
                className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
            </label>
            <label className="block text-xs text-ink/55 sm:col-span-2">
              Прототип
              <select value={draft.prototype_code}
                onChange={(event) => setDraft({ ...draft, prototype_code: event.target.value })}
                className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] bg-white text-sm">
                <option value="" disabled>Выберите прототип</option>
              {prototypesFor(catalog, draft.task_number).map((row) => (
                  <option key={row.code} value={row.code}>{row.title}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs text-ink/55">
            Короткое название
            <input value={draft.short_title}
              onChange={(event) => setDraft({ ...draft, short_title: event.target.value })}
              className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          </label>
          <div className="block text-xs text-ink/55">
            Текст задания
            {window.RichHtmlEditor ? (
              <div className="mt-1">
                <window.RichHtmlEditor html={draft.body}
                  onChange={(html) => setDraft({ ...draft, body: html })}
                  placeholder="Условие: что дано и что нужно найти." />
              </div>
            ) : (
              <textarea value={draft.body}
                onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                rows={6}
                className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
            )}
          </div>
          <ArchiveDetailsFields draft={draft} setDraft={setDraft} />
          {window.TheoryBlocksEditor && (
            <window.TheoryBlocksEditor
              attachmentBase={`${item.editUrl}attachments/`}
              blocks={draft.explanation_blocks}
              onBlocks={(next) => setDraft((current) => ({
                ...current,
                explanation_blocks: typeof next === 'function'
                  ? next(current.explanation_blocks || [])
                  : next,
              }))}
              onAttachments={setAttachments}
              sectionLabel="Подробное объяснение"
              sectionHint="Как обычная страница: текст, схема, фото. Картинку можно перетащить сюда."
            />
          )}
          {attachments !== null && (
            <ArchiveImages editUrl={item.editUrl} items={attachments} setItems={setAttachments}
              onRemoved={(id) => setDraft((current) => ({
                ...current,
                explanation_blocks: (current.explanation_blocks || []).filter((block) => block.attachment_id !== id),
              }))} />
          )}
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
      {!editing && (
        <>
          {item.body?.trim()
            ? <ArchiveBody text={item.body} />
            : <p className="text-sm text-ink/60">Условие пока не добавлено.</p>}
          {attachments?.length > 0 && (
            <window.LessonAttachments items={attachments} statement={item.body} plain
              navigate={navigate} lessonTitle={item.short_title} />
          )}
          {(item.explanation_blocks || []).length > 0 && window.TheoryBlocksView && (
            <div className="mt-4" data-archive-explanation>
              <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-ink/45">Объяснение</p>
              <window.TheoryBlocksView navigate={navigate} lesson={{
                title: item.short_title,
                public_id: item.public_id,
                blocks: item.explanation_blocks,
                attachments: attachments || item.attachments || [],
                content: '',
              }} />
            </div>
          )}
          {item.solution_text?.trim() ? (
            <div className="mt-4 rounded-xl bg-emerald-50/70 p-3" data-archive-solution>
              <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-emerald-800/70">Решение</p>
              <ArchiveBody text={item.solution_text} solution statement={item.body} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-ink/45">Решение пока не написано.</p>
          )}
        </>
      )}
      {error && !editing && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {attachmentError && (
        <p role="status" className="mt-2 text-sm text-ink/65">
          {attachmentError}{' '}
          <button type="button" className="text-violet-700 underline" onClick={() => setAttachmentError('')}>Повторить</button>
        </p>
      )}
    </article>
  );
}

function ArchiveImagePreview({ file, onRemove }) {
  const [url, setUrl] = React.useState('');
  React.useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return (
    <li className="flex items-center gap-3 rounded-xl bg-paper p-2 text-sm">
      {url && <img src={url} alt="" className="h-12 w-16 shrink-0 rounded-lg bg-white object-contain" />}
      <span className="min-w-0 flex-1 truncate" title={file.name}>{file.name}</span>
      <button type="button" onClick={onRemove} aria-label={`Убрать ${file.name}`}
        className="rounded-lg px-2 py-2 text-xs font-semibold text-red-700 hover:bg-red-50">Убрать</button>
    </li>
  );
}

function NewArchiveCard({ courseId, number, prototype, catalog, onCreated, onCancel }) {
  const [draft, setDraft] = React.useState(() => archiveDraft({
    task_number: number,
    prototype_code: prototype,
  }));
  React.useEffect(() => {
    setDraft((current) => withPrototype(current, catalog, current.task_number));
  }, [catalog]);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [files, setFiles] = React.useState([]);
  const [savedCard, setSavedCard] = React.useState(null);
  const [explanationHtml, setExplanationHtml] = React.useState('');
  const fileId = React.useRef(0);

  const queueFiles = (selected) => {
    if (busy) return;
    const valid = [];
    const rejected = [];
    for (const file of selected) {
      if (!/\.(?:png|jpe?g|gif|webp|svg)$/i.test(file.name)
        || !file.size || file.size > ARCHIVE_MAX_IMAGE_SIZE) {
        rejected.push(file.name);
      } else {
        valid.push({ file, id: fileId.current++ });
      }
    }
    setFiles((pending) => [...pending, ...valid]);
    setError(rejected.length
      ? `Не добавлены: ${rejected.join(', ')}. Подойдут PNG, JPEG, GIF, WebP и SVG до 20 МБ.`
      : '');
  };

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    let uploading = null;
    const path = `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/`;
    const editUrl = savedCard && path + encodeURIComponent(savedCard.public_id) + '/';
    try {
      let saved = await window.fetchApiJson(editUrl || path, {
        method: editUrl ? 'PATCH' : 'POST',
        auth: true,
        body: (() => {
          const payload = {
            ...draft,
            task_number: Number(draft.task_number),
            explanation_html: explanationHtml,
          };
          delete payload.explanation_blocks;
          return payload;
        })(),
      });
      setSavedCard(saved);
      const uploadUrl = path + encodeURIComponent(saved.public_id) + '/';
      for (const { file, id } of files) {
        uploading = file;
        const row = await uploadArchiveImage(uploadUrl, file);
        saved = { ...saved, attachments: [...(saved.attachments || []), row] };
        setSavedCard(saved);
        setFiles((pending) => pending.filter((entry) => entry.id !== id));
      }
      onCreated(saved);
    } catch (err) {
      setError(uploading
        ? `Задание сохранено. Фото «${uploading.name}» не загрузилось. ${err.message}`
        : err.message || 'Не удалось сохранить задание.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4 sm:p-5 space-y-4"
      onSubmit={save} onPaste={(event) => {
        const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith('image/'));
        if (images.length && !busy) {
          event.preventDefault();
          queueFiles(images);
        }
      }}>
      <h3 className="font-bold">Новое задание</h3>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="block text-xs text-ink/55">
            Номер ЕГЭ
            <input type="number" min={1} max={27} required value={draft.task_number}
              onChange={(event) => setDraft(withPrototype(draft, catalog, event.target.value))}
              className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          </label>
          <label className="block text-xs text-ink/55 sm:col-span-2">
            Прототип
            <select required value={draft.prototype_code}
              onChange={(event) => setDraft({ ...draft, prototype_code: event.target.value })}
              className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] bg-white text-sm">
              <option value="" disabled>Выберите прототип</option>
              {prototypesFor(catalog, draft.task_number).map((row) => (
                <option key={row.code} value={row.code}>{row.title}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-xs text-ink/55">
          Короткое название
          <input required maxLength={200} value={draft.short_title}
            onChange={(event) => setDraft({ ...draft, short_title: event.target.value })}
            className="mt-1 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        </label>
        <div className="block text-xs text-ink/55">
          Текст задания
          {window.RichHtmlEditor ? (
            <div className="mt-1">
              <window.RichHtmlEditor html={draft.body}
                onChange={(html) => setDraft({ ...draft, body: html })}
                placeholder="Условие: что дано и что нужно найти." />
            </div>
          ) : (
            <textarea value={draft.body} rows={4}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          )}
        </div>
        <div className="block text-xs text-ink/55">
          Подробное объяснение
          <p className="mt-0.5 text-[11px] text-ink/40">Текст, как на странице урока. Схемы и фото внутри объяснения добавляются после сохранения, кнопкой «Редактировать».</p>
          {window.RichHtmlEditor ? (
            <div className="mt-1">
              <window.RichHtmlEditor html={explanationHtml} onChange={setExplanationHtml}
                placeholder="Разбор: шаги, формулы, на что смотреть на схеме." />
            </div>
          ) : (
            <textarea value={explanationHtml} rows={5}
              onChange={(event) => setExplanationHtml(event.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" />
          )}
        </div>
        <div className="space-y-2" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
          event.preventDefault();
          queueFiles(Array.from(event.dataTransfer.files));
        }}>
          <label className="flex flex-col items-center gap-1 rounded-xl border border-dashed border-violet-300 bg-violet-50 px-3 py-4 text-center cursor-pointer focus-within:ring-2 focus-within:ring-violet-500">
            <span className="text-sm font-semibold text-violet-800">Добавить фото</span>
            <span className="text-xs text-ink/65">Выбрать файлы, перетащить или вставить через Ctrl+V</span>
            <input type="file" multiple accept={ARCHIVE_IMAGE_ACCEPT} className="sr-only" aria-label="Добавить фото"
              onChange={(event) => {
                queueFiles(Array.from(event.target.files));
                event.target.value = '';
              }} />
          </label>
          {files.length > 0 && <ul className="space-y-1">
            {files.map(({ file, id }) => <ArchiveImagePreview key={id} file={file}
              onRemove={() => setFiles((pending) => pending.filter((entry) => entry.id !== id))} />)}
          </ul>}
        </div>
        <ArchiveDetailsFields draft={draft} setDraft={setDraft} />
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy}
          className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-60">
          {busy ? 'Сохраняем…' : savedCard ? 'Повторить сохранение' : 'Сохранить задание'}
        </button>
        <button type="button" onClick={() => savedCard ? onCreated(savedCard) : onCancel()} disabled={busy}
          className="h-10 px-4 rounded-xl text-sm font-semibold text-ink/60">
          {savedCard ? 'Открыть сохранённое задание' : 'Отмена'}
        </button>
      </div>
    </form>
  );
}

function ArchiveImportPanel({ courseId, onImported }) {
  const [file, setFile] = React.useState(null);
  const [dragOver, setDragOver] = React.useState(false);
  const [preview, setPreview] = React.useState(null);
  const [busy, setBusy] = React.useState('');
  const [error, setError] = React.useState('');
  const inputRef = React.useRef(null);

  const downloadInstructions = async () => {
    if (busy) return;
    setBusy('instructions');
    setError('');
    try {
      const rows = await window.fetchApiJson('/api/mentoring/ege-informatics-prototypes/', { auth: true });
      if (!Array.isArray(rows) || !rows.length) throw new Error('Справочник прототипов пуст.');
      const catalog = EGE_NUMBERS.map((number) => {
        const types = prototypesFor(rows, number);
        return `### Задание ${number}\n${types.length ? types.map((item) => `- ${item.code} — ${item.title}`).join('\n') : '- Нет прототипов'}`;
      }).join('\n\n');
      const example = rows.find((item) => item.task_number === 4) || rows[0];
      const sample = JSON.stringify({ pack_id: 'ege-practice-2026-001', tasks: [{
        import_key: 'ege-practice-2026-001-01', task_number: example.task_number,
        prototype_code: example.code, prototype_name: example.title,
        short_title: 'Название задачи', body: '<p>Полное условие задачи.</p>',
        answer_key: 'Ответ', solution_text: 'Решение с проверкой ответа.',
        explanation_html: '<p>Объяснение для ученика.</p>', images: [],
      }] }, null, 2);
      const text = `# Инструкция для генерации заданий Bervinov Academy

## Промпт для агента
Создай задания ЕГЭ по информатике для импорта в архив Bervinov Academy.
Номера заданий: [указать]. Прототипы: [выбрать из списка ниже]. Количество: [указать].
Уровень и дополнительные требования: [указать].
Оформляй схемы, деревья и таблицы по стандарту графики Академии (docs/task-solution-graphics.md в репозитории). Для дерева Фано используй блок pre/code с первой строкой «корень» и одной вершиной на строку. Для результатов перебора используй HTML-таблицу с заголовками.
Для каждой карточки выбери ровно один подходящий тип из актуального списка ниже. Впиши его точный код и название, не придумывай новые типы. Если подходящего типа нет или классификация неоднозначна, уточни у преподавателя.
Составь разнообразные, корректные и однозначные условия. Независимо проверь ответ и решение; не выдавай непроверенные результаты за проверенные. Приложи понятное пошаговое объяснение. Сохрани обозначения, числа и данные условия.
Верни ZIP с tasks.json и необходимыми файлами, а также краткий отчёт о проверке. После загрузки преподаватель сначала нажимает «Проверить».

## Формат архива
ZIP содержит в корне tasks.json и, при необходимости, папку images/. Кодировка UTF-8. До 500 заданий за раз; JSON не больше 8 МБ, ZIP не больше 80 МБ. Отдельный JSON можно импортировать без картинок.
Каждая карточка содержит task_number (целый номер ЕГЭ), prototype_code и prototype_name из списка, short_title, body (условие), answer_key (ответ строкой), solution_text, explanation_html и images (список имён файлов). При наличии рисунка положи PNG/JPEG/WebP в images/ и укажи имя файла в images и путь images/имя.png в HTML. Встроенный SVG может быть удалён при обработке HTML; предпочтителен PNG.
import_key — уникальный и постоянный идентификатор карточки (1–64 символа: латинские буквы, цифры, двоеточие, дефис, подчёркивание). Для новых заданий используй новые уникальные ключи. Повторный импорт с тем же ключом обновляет карточку, а не создаёт копию; чужие ключи не используй. pack_id — идентификатор пачки. kege_number добавляй только при наличии настоящего номера КЭГЭ; не выдумывай.
Пример показывает структуру, а не решённую задачу:

\`\`\`json
${sample}
\`\`\`

## Актуальные прототипы
${catalog}
`;
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'инструкция-для-генерации-заданий.md';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'Не удалось получить справочник прототипов.');
    } finally {
      setBusy('');
    }
  };

  const pickFile = (next) => {
    const name = (next?.name || '').toLowerCase();
    if (!next || !(name.endsWith('.zip') || name.endsWith('.json'))) {
      setError('Нужен ZIP или JSON со списком заданий.');
      return;
    }
    setFile(next);
    setPreview(null);
    setError('');
  };

  const upload = async (dryRun) => {
    if (!file || busy) return;
    setBusy(dryRun ? 'preview' : 'import');
    setError('');
    try {
      const form = new FormData();
      form.append('archive', file);
      if (dryRun) form.append('dry_run', '1');
      const data = await window.fetchApiForm(
        `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/import/`,
        form,
        { method: 'POST', auth: true },
      );
      setPreview(data);
      if (!dryRun && onImported) await onImported();
    } catch (err) {
      setError(err.message || 'Не удалось разобрать файл');
      setPreview(null);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-black/[0.06] space-y-3">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">Импорт пачки</h3>
          <button type="button" disabled={!!busy} onClick={downloadInstructions}
            className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.08] text-sm font-semibold text-violet-700 disabled:opacity-50">
            {busy === 'instructions' ? 'Готовлю…' : 'Скачать ТЗ для генерации'}
          </button>
        </div>
        <p className="mt-1 text-xs text-ink/55">Актуальные прототипы и формат ZIP для нейросети.</p>
        <p className="mt-1 text-sm text-ink/60">
          Задания попадут в архив этого курса и сами в уроки не встанут. Потом каждое можно перенести в модуль.
          Повторный импорт обновляет те же карточки, копии не плодит.
        </p>
      </div>
      <div className="text-xs text-ink/55 space-y-1">
        <p>Подойдёт ZIP, которым уже пользуетесь для курса: внутри questions.json и, если есть, картинки в images/.</p>
        <p>Или свой файл tasks.json: название, номер, прототип, текст, ответ, решение и объяснение.</p>
        <p>Файл из кнопки «Выгрузить» загружается сюда же: текст, решение, объяснение и фото.</p>
      </div>
      <div
        onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          pickFile(event.dataTransfer.files?.[0] || null);
        }}
        onClick={() => inputRef.current?.click()}
        className={`rounded-xl border border-dashed px-3 py-4 text-center cursor-pointer ${dragOver ? 'border-violet-400 bg-violet-50' : 'border-violet-200 bg-violet-50/40'}`}>
        <input ref={inputRef} type="file" accept=".zip,.json,application/zip,application/json" className="sr-only"
          aria-label="Файл с заданиями"
          onChange={(event) => pickFile(event.target.files?.[0] || null)} />
        <p className="text-sm font-semibold text-violet-800">{file ? file.name : 'Перетащите ZIP или JSON сюда'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!file || !!busy} onClick={() => upload(true)}
          className="h-10 px-4 rounded-xl text-sm font-semibold bg-white ring-1 ring-black/[0.08] disabled:opacity-40">
          {busy === 'preview' ? 'Проверяю…' : 'Проверить'}
        </button>
        <button type="button" disabled={!file || !!busy} onClick={() => upload(false)}
          className="h-10 px-4 rounded-xl btn-grad text-sm font-semibold text-white disabled:opacity-40">
          {busy === 'import' ? 'Добавляю…' : 'Добавить в архив'}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {preview && (
        <div className="text-sm space-y-2">
          <p role="status" className="text-emerald-800">{preview.message}</p>
          {preview.groups?.length > 0 && (
            <ul aria-label="Количество заданий по прототипам" className="text-xs text-ink/70 space-y-1">
              {preview.groups.map((group) => (
                <li key={group.prototype_code}>
                  {group.prototype_code} · {group.prototype_name} — {group.count}
                </li>
              ))}
            </ul>
          )}
          {preview.tasks?.length > 0 && (
            <ul className="max-h-36 overflow-auto text-xs text-ink/70 space-y-1">
              {preview.tasks.map((task) => (
                <li key={`${task.task_number}-${task.prototype_name}-${task.short_title}`}>
                  {task.task_number}. {task.prototype_name} ({task.prototype_code}) — {task.short_title}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function TaskArchiveShelf({ courseId, onAssign, navigate }) {
  const [items, setItems] = React.useState([]);
  const [catalog, setCatalog] = React.useState([]);
  const [selection, setSelection] = React.useState({ number: 1, prototype: '' });
  const [catalogError, setCatalogError] = React.useState('');
  const catalogRequest = React.useRef(0);
  const [adding, setAdding] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [newCardId, setNewCardId] = React.useState('');
  const [hideDetails, setHideDetails] = React.useState(false);
  const [openIds, setOpenIds] = React.useState(() => new Set());
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [exporting, setExporting] = React.useState('');
  const [exportError, setExportError] = React.useState('');
  const [clearing, setClearing] = React.useState('');
  const [clearError, setClearError] = React.useState('');
  const [clearAsk, setClearAsk] = React.useState(null);
  const [itemAsk, setItemAsk] = React.useState(null);

  const load = React.useCallback(async (options) => {
    const silent = Boolean(options && options.silent);
    if (!silent) setLoading(true);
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
      if (!silent) setLoading(false);
    }
  }, [courseId]);

  React.useEffect(() => { load(); }, [load]);

  const loadCatalog = React.useCallback(async () => {
    const request = ++catalogRequest.current;
    try {
      const rows = await window.fetchApiJson('/api/mentoring/ege-informatics-prototypes/', { auth: true });
      if (request === catalogRequest.current) {
        setCatalog(rows);
        setCatalogError('');
      }
    } catch {
      if (request === catalogRequest.current) {
        setCatalogError('Не удалось обновить справочник прототипов.');
      }
    }
  }, []);
  React.useEffect(() => {
    loadCatalog();
    return () => { catalogRequest.current += 1; };
  }, [loadCatalog]);

  const toggleHide = () => {
    setHideDetails((hidden) => !hidden);
    setOpenIds(new Set());
  };

  const exportZip = async (itemId) => {
    if (exporting) return;
    setExporting(itemId || 'all');
    setExportError('');
    const query = itemId ? `?item=${encodeURIComponent(itemId)}` : '';
    try {
      await downloadArchiveZip(
        `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/export/${query}`,
        itemId ? 'задание.zip' : 'архив-заданий.zip',
      );
    } catch (err) {
      setExportError(err.message || 'Не удалось выгрузить архив');
    } finally {
      setExporting('');
    }
  };

  const clearArchive = async (scope) => {
    if (clearing) return;
    setClearing(scope);
    setClearError('');
    try {
      const body = { confirm: true };
      if (scope !== 'all') body.prototype_code = scope;
      await window.fetchApiJson(
        `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/clear/`,
        { method: 'POST', auth: true, body },
      );
      setClearAsk(null);
      await Promise.all([load({ silent: true }), loadCatalog()]);
    } catch (err) {
      setClearAsk(null);
      setClearError(err.message || 'Не удалось удалить');
    } finally {
      setClearing('');
    }
  };

  const toggleOne = (id) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const replace = (saved) => {
    setItems((prev) => prev.map((item) => (
      item.public_id === saved.public_id
        ? { ...item, ...saved }
        : item
    )));
    setNewCardId('');
    loadCatalog();
  };

  if (loading) return <p className="text-sm text-ink/50">Загрузка заданий…</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;

  const number = selection.number;
  const prototypes = prototypesFor(catalog, number);
  const selected = prototypes.find((row) => row.code === selection.prototype) || prototypes[0];
  const prototype = selected?.code;
  const titleByCode = new Map(catalog.map((row) => [row.code, row.title]));
  const matches = (item, value) => {
    const search = value.trim().toLowerCase();
    if (!search || item.kege_number === search.replace(/^#?0*/, '')) return true;
    const title = titleByCode.get(item.prototype_code) || item.prototype_name;
    return [item.short_title, title, item.prototype_code]
      .some((field) => String(field || '').toLowerCase().includes(search));
  };
  const shelf = items.filter((item) => item.task_number === number && item.prototype_code === prototype);
  const visible = shelf.filter((item) => matches(item, query)).sort((a, b) => a.order_index - b.order_index);
  const legacy = items.filter((item) => item.task_number === number
    && !titleByCode.has(item.prototype_code) && matches(item, query));
  const selectNumber = (next) => {
    setSelection({ number: next, prototype: '' });
    setNewCardId('');
  };
  const searchCards = (value) => {
    setQuery(value);
    setNewCardId('');
    if (!value.trim() || shelf.some((item) => matches(item, value))) return;
    const found = items.find((item) => EGE_NUMBERS.includes(item.task_number) && matches(item, value));
    if (found) setSelection({ number: found.task_number, prototype: found.prototype_code });
  };
  const deleteItem = async (item) => {
    if (clearing) return;
    setClearing(item.public_id);
    setClearError('');
    try {
      await window.fetchApiJson(item.editUrl, { method: 'DELETE', auth: true });
      setItemAsk(null);
      setItems((prev) => prev.filter((row) => row.public_id !== item.public_id));
      loadCatalog();
    } catch (err) {
      setItemAsk(null);
      setClearError(err.message || 'Не удалось удалить задание');
    } finally {
      setClearing('');
    }
  };

  const renderCard = (item, index) => (
    <li key={item.public_id} className={`relative ${index ? 'border-t border-black/[0.06]' : ''}`}>
      <ArchiveCard item={item} courseId={courseId} catalog={catalog} navigate={navigate}
        detailsOpen={!hideDetails || openIds.has(item.public_id)}
        onToggleDetails={hideDetails ? () => toggleOne(item.public_id) : null}
        onExport={() => exportZip(item.public_id)}
        exportBusy={exporting === item.public_id}
        isNew={item.public_id === newCardId} onSaved={replace} onAssign={onAssign}
        onDelete={() => setItemAsk(item)} />
    </li>
  );

  return (
    <section className="max-w-4xl space-y-4" data-screen-label="Task archive">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight">Архив заданий</h2>
          <p className="mt-1 text-sm text-ink/55">Сначала задания живут здесь. Потом их можно перенести в модуль курса.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {items.length > 0 && (
            <button type="button" aria-pressed={hideDetails} onClick={toggleHide}
              className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-ink">
              {hideDetails ? 'Показать подробности' : 'Скрыть подробности'}
            </button>
          )}
          {items.length > 0 && (
            <button type="button" onClick={() => exportZip('')} disabled={!!exporting}
              className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-ink disabled:opacity-50">
              {exporting === 'all' ? 'Готовлю…' : 'Выгрузить всё'}
            </button>
          )}
          {items.length > 0 && (
            <button type="button" disabled={!!clearing}
              onClick={() => setClearAsk({
                scope: 'all',
                title: 'Удалить весь архив?',
                body: `С полки пропадёт ${items.length} заданий. Уроки в курсе останутся. Вернуть нельзя.`,
                confirmLabel: 'Удалить всё',
              })}
              className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-red-700 disabled:opacity-50">
              {clearing === 'all' ? 'Удаляю…' : 'Удалить весь архив'}
            </button>
          )}
          <button type="button" onClick={() => setAdding(true)} disabled={adding}
            className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-violet-700 disabled:opacity-50">
            Добавить задание
          </button>
        </div>
      </div>
      {exportError && <p role="alert" className="text-sm text-red-600">{exportError}</p>}
      {clearError && <p role="alert" className="text-sm text-red-600">{clearError}</p>}
      {catalogError && (
        <p role="alert" className="text-sm text-red-600">
          {catalogError} <button type="button" onClick={loadCatalog} className="underline">Повторить</button>
        </p>
      )}
      <PrototypeBook catalog={catalog} number={number} onNumberChanged={selectNumber}
        reload={() => Promise.all([load({ silent: true }), loadCatalog()])} />
      <ArchiveImportPanel courseId={courseId} onImported={() => Promise.all([load({ silent: true }), loadCatalog()])} />
      {adding && <NewArchiveCard courseId={courseId} number={number} prototype={prototype} catalog={catalog}
        onCancel={() => setAdding(false)} onCreated={(saved) => {
          setAdding(false);
          loadCatalog();
          setNewCardId(saved.public_id);
          if (hideDetails) setOpenIds(new Set([saved.public_id]));
          setSelection({ number: saved.task_number, prototype: saved.prototype_code });
          setQuery('');
          setItems((prev) => [...prev, {
            ...saved,
            editUrl: `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/${encodeURIComponent(saved.public_id)}/`,
          }]);
        }} />}
      <div className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-black/[0.06]">
        <div className="grid gap-3 sm:grid-cols-2">
          <ArchivePicker label="Номер ЕГЭ" value={number} empty="Нет заданий"
            options={EGE_NUMBERS.map((value) => ({ value, label: `Задание ${value}` }))}
            onChange={selectNumber} />
          <ArchivePicker label="Прототип" value={prototype} empty="Нет прототипов"
            options={prototypes.map((row) => ({ value: row.code, label: row.title }))}
            onChange={(next) => { setSelection({ number, prototype: next }); setNewCardId(''); }} />
        </div>
        {shelf.length > 0 && prototype && (
          <button type="button" disabled={!!clearing}
            onClick={() => setClearAsk({
              scope: prototype,
              title: 'Удалить задания прототипа?',
              body: `Пропадёт ${shelf.length} заданий «${selected.title}». Уроки в курсе останутся. Вернуть нельзя.`,
              confirmLabel: 'Удалить',
            })}
            className="h-10 px-4 rounded-xl bg-white ring-1 ring-black/[0.06] text-sm font-semibold text-red-700 disabled:opacity-50">
            {clearing && clearing !== 'all' ? 'Удаляю…' : 'Очистить этот прототип'}
          </button>
        )}
        <details onToggle={(event) => { if (!event.currentTarget.open) setQuery(''); }}>
          <summary className="w-fit cursor-pointer text-sm font-medium text-violet-700">Поиск заданий</summary>
          <input type="search" aria-label="Поиск заданий" value={query}
            onChange={(event) => searchCards(event.target.value)}
            placeholder="Название, прототип или номер из КЭГЭ"
            className="mt-2 w-full h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm" />
        </details>
      </div>
      {visible.length > 0 ? (
        <ol aria-label="Задания выбранного прототипа" className="rounded-2xl bg-white ring-1 ring-black/[0.06]">
          {visible.map(renderCard)}
        </ol>
      ) : <p className="text-sm text-ink/60">{query.trim() ? 'Задания не найдены.' : 'В этом прототипе пока нет заданий.'}</p>}
      {legacy.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Карточки без прототипа из справочника</h3>
          <ol className="rounded-2xl bg-white ring-1 ring-black/[0.06]">{legacy.map(renderCard)}</ol>
        </div>
      )}
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={!!clearAsk}
          title={clearAsk?.title || ''}
          body={clearAsk?.body || ''}
          confirmLabel={clearAsk?.confirmLabel || 'Удалить'}
          danger
          onCancel={() => { if (!clearing) setClearAsk(null); }}
          onConfirm={() => { if (clearAsk && !clearing) clearArchive(clearAsk.scope); }}
        />
      )}
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={!!itemAsk}
          title="Удалить задание?"
          body={`«${itemAsk?.short_title || 'Задание'}» пропадёт с полки. Уроки в курсе останутся. Вернуть нельзя.`}
          confirmLabel="Удалить"
          danger
          onCancel={() => { if (!clearing) setItemAsk(null); }}
          onConfirm={() => { if (itemAsk && !clearing) deleteItem(itemAsk); }}
        />
      )}
    </section>
  );
}

const EGE_GROUPS = [
  { value: '1', label: 'Первые' },
  { value: '2', label: 'Вторые' },
  { value: '3', label: 'Третьи' },
  { value: '5', label: 'Пятые' },
  { value: '7', label: 'Седьмые' },
  { value: 'other', label: 'Остальные' },
];
const PAGE_SIZES = [10, 25, 50, 100];

function egeGroupOf(number) {
  const value = Number(number);
  return [1, 2, 3, 5, 7].includes(value) ? String(value) : 'other';
}

function firstFilledGroup(counts) {
  const row = EGE_GROUPS.find((group) => (counts && counts[group.value]) > 0);
  return row ? row.value : '1';
}

function GenerateTaskCard({ item, selected, onSelect }) {
  const number = item.kege_number
    ? `№ ${item.task_number} · КЭГЭ ${item.kege_number}`
    : `№ ${item.task_number}`;
  const prototype = item.prototype_title || item.prototype_name || 'Прототип не указан';
  const images = (item.attachments || []).filter((row) => window.isLessonImageAttachment
    ? window.isLessonImageAttachment(row)
    : /\.(png|jpe?g|gif|webp|svg)$/i.test(row.name || row.url || ''));
  return (
    <article className={`rounded-2xl bg-white p-4 ring-1 transition ${
      selected ? 'ring-violet-400 shadow-soft' : 'ring-black/[0.06]'
    }`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="radio" name="archive-card" className="mt-1.5"
          checked={selected} onChange={() => onSelect(item.public_id)} />
        <span className="min-w-0 flex-1">
          <span className="text-xs font-semibold text-violet-800">{number}</span>
          <span className="mt-0.5 block text-sm font-semibold text-ink">{prototype}</span>
          <span className="mt-0.5 block text-sm text-ink/80">{item.short_title}</span>
        </span>
      </label>
      <div className="mt-3 max-h-48 overflow-auto pr-1">
        {item.body?.trim()
          ? <ArchiveBody text={item.body} />
          : <p className="text-sm text-ink/55">В условии пока нет текста. Откройте карточку в архиве.</p>}
      </div>
      {images.length > 0 && window.LessonAttachments && (
        <window.LessonAttachments items={images} statement={item.body} plain />
      )}
    </article>
  );
}

function TaskGeneratePanel({ courseId, initialItemId }) {
  const [items, setItems] = React.useState([]);
  const [students, setStudents] = React.useState([]);
  const [catalog, setCatalog] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [hint, setHint] = React.useState('');
  const [egeGroup, setEgeGroup] = React.useState('');
  const [prototype, setPrototype] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(25);
  const [pages, setPages] = React.useState(1);
  const [count, setCount] = React.useState(0);
  const [groupCounts, setGroupCounts] = React.useState({});
  const [itemId, setItemId] = React.useState(initialItemId || '');
  const [picked, setPicked] = React.useState(() => new Set());
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    window.fetchApiJson(
      `/api/mentoring/courses/${encodeURIComponent(courseId)}/students/`,
      { auth: true },
    ).then((people) => {
      if (!cancelled) setStudents((people && people.students) || []);
    }).catch(() => { if (!cancelled) setStudents([]); });
    window.fetchApiJson('/api/mentoring/ege-informatics-prototypes/', { auth: true })
      .then((rows) => { if (!cancelled) setCatalog(rows || []); })
      .catch(() => { if (!cancelled) setCatalog([]); });
    return () => { cancelled = true; };
  }, [courseId]);

  React.useEffect(() => {
    let cancelled = false;
    let keepLoading = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        let preferred = itemId || initialItemId || '';
        if (initialItemId && !egeGroup) {
          const detail = await window.fetchApiJson(
            `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/${encodeURIComponent(initialItemId)}/`,
            { auth: true },
          );
          if (cancelled) return;
          preferred = detail.public_id;
          setItemId(detail.public_id);
          setEgeGroup(egeGroupOf(detail.task_number));
          setPrototype(detail.prototype_code || '');
          keepLoading = true;
          return;
        }
        const params = new URLSearchParams({
          page: String(page),
          page_size: String(pageSize),
        });
        if (egeGroup) params.set('ege_group', egeGroup);
        if (prototype) params.set('prototype', prototype);
        const data = await window.fetchApiJson(
          `/api/mentoring/courses/${encodeURIComponent(courseId)}/task-archive/?${params}`,
          { auth: true },
        );
        if (cancelled) return;
        const counts = data.group_counts || {};
        setGroupCounts(counts);
        if (!egeGroup) {
          setEgeGroup(firstFilledGroup(counts));
          keepLoading = true;
          return;
        }
        const rows = data.results || [];
        setItems(rows);
        setCount(data.count || 0);
        setPages(data.pages || 1);
        setPage(data.page || 1);
        const still = rows.some((row) => row.public_id === preferred);
        if (still) setItemId(preferred);
        else if (initialItemId && preferred === initialItemId) setItemId(preferred);
        else setItemId(rows[0] ? rows[0].public_id : '');
      } catch (err) {
        if (!cancelled) setError(err.message || 'Не удалось открыть выдачу');
      } finally {
        if (!cancelled && !keepLoading) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [courseId, egeGroup, prototype, page, pageSize, initialItemId]);

  const prototypes = catalog.filter((row) => (
    egeGroup === 'other' ? ![1, 2, 3, 5, 7].includes(row.task_number) : String(row.task_number) === egeGroup
  ));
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
  const chosen = items.find((row) => row.public_id === itemId);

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

  return (
    <div className="space-y-5" data-screen-label="Generate task">
      <div>
        <h2 className="text-xl font-extrabold tracking-tight">Сгенерировать задание</h2>
        <p className="text-sm text-ink/55 mt-1">
          Сначала посмотрите текст, номер и прототип. Потом отметьте учеников.
        </p>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {hint && <p role="status" className="text-sm text-emerald-700">{hint}</p>}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Номер ЕГЭ">
        {EGE_GROUPS.map((group) => {
          const amount = groupCounts[group.value] || 0;
          const on = egeGroup === group.value;
          return (
            <button key={group.value} type="button" aria-pressed={on}
              onClick={() => { setEgeGroup(group.value); setPrototype(''); setPage(1); setItemId(''); }}
              className={`h-10 px-3 rounded-xl text-sm font-semibold ${
                on ? 'grad-bg text-white shadow-soft' : 'bg-white ring-1 ring-black/[0.06] text-ink'
              }`}>
              {group.label}
              <span className={`ml-1.5 text-xs ${on ? 'text-white/80' : 'text-ink/45'}`}>{amount}</span>
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <ArchivePicker label="Прототип" value={prototype} empty="Все прототипы"
          options={[{ value: '', label: 'Все прототипы' }, ...prototypes.map((row) => ({
            value: row.code, label: row.title,
          }))]}
          onChange={(next) => { setPrototype(next); setPage(1); setItemId(''); }} />
        <ArchivePicker label="На странице" value={pageSize}
          options={PAGE_SIZES.map((value) => ({ value, label: `${value} заданий` }))}
          onChange={(next) => { setPageSize(Number(next)); setPage(1); }} />
      </div>
      {loading ? (
        <p className="text-sm text-ink/50">Загрузка заданий…</p>
      ) : items.length ? (
        <div className="space-y-3">
          {items.map((item) => (
            <GenerateTaskCard key={item.public_id} item={item}
              selected={itemId === item.public_id} onSelect={setItemId} />
          ))}
        </div>
      ) : (
        <p className="text-sm text-ink/60">В этой группе пока нет заданий.</p>
      )}
      {pages > 1 && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="h-10 px-3 rounded-xl bg-white ring-1 ring-black/[0.06] font-semibold disabled:opacity-40">
            Назад
          </button>
          <span className="text-ink/70">Страница {page} из {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage((value) => value + 1)}
            className="h-10 px-3 rounded-xl bg-white ring-1 ring-black/[0.06] font-semibold disabled:opacity-40">
            Вперёд
          </button>
          <span className="text-ink/45">Всего {count}</span>
        </div>
      )}
      {chosen && (
        <p className="text-sm text-ink/60">
          Выбрано: №{chosen.task_number}, {chosen.prototype_title || chosen.prototype_name}. {chosen.short_title}
        </p>
      )}
      <div className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4">
        <div className="text-xs font-semibold uppercase tracking-widest text-ink/40">Кому задать</div>
        <p className="mt-1 text-xs text-ink/45">Можно отметить несколько учеников. Весь курс разом не задаём.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {students.map((row) => {
            const on = picked.has(row.user_public_id);
            return (
              <li key={row.user_public_id}>
                <label className={`flex min-h-[3.25rem] cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ring-1 ${
                  on ? 'bg-violet-50 ring-violet-300' : 'bg-paper ring-black/[0.06]'
                }`}>
                  <input type="checkbox" checked={on} onChange={() => toggle(row.user_public_id)} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{personLabel(row)}</span>
                    {row.email && <span className="block truncate text-xs text-ink/45">{row.email}</span>}
                  </span>
                </label>
              </li>
            );
          })}
          {students.length === 0 && <li className="text-sm text-ink/50">На курсе пока нет учеников.</li>}
        </ul>
        {wholeCourse && (
          <p className="mt-2 text-sm text-amber-800">Снимите хотя бы одну галочку: весь курс разом не задаём.</p>
        )}
      </div>
      <button type="button" disabled={!canAssign} onClick={assign}
        className="h-11 px-5 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-50">
        {busy ? 'Задаём…' : picked.size > 1 ? `Задать ${picked.size} ученикам` : 'Задать ученику'}
      </button>
    </div>
  );
}

window.TaskArchiveShelf = TaskArchiveShelf;
window.TaskGeneratePanel = TaskGeneratePanel;
