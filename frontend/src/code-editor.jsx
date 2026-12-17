// Shared Monaco Python editor + playground helpers (CDN, no bundler)

const MONACO_VERSION = '0.52.2';
const MONACO_CDN_BASES = [
  `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}/min`,
  `https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/${MONACO_VERSION}/min`,
  `https://unpkg.com/monaco-editor@${MONACO_VERSION}/min`,
];
const MONACO_LOAD_TIMEOUT_MS = 15000;
const PLAYGROUND_CODE_KEY = 'ba_playground_code';
const PLAYGROUND_STDIN_KEY = 'ba_playground_stdin';
const PLAYGROUND_FILE_KEY = 'ba_playground_file';
const PLAYGROUND_TASK_KEY = 'ba_playground_task';
const PLAYGROUND_FRESH_KEY = 'ba_playground_fresh';
const PLAYGROUND_USE_DRAFT_KEY = 'ba_playground_use_draft';
const PLAYGROUND_DRAFTS_KEY = 'ba_playground_drafts_v1';
const PLAYGROUND_FILE_LIMIT = 6;
const PLAYGROUND_FILE_CHARS = 100000;

function loadScriptOnce(src, timeoutMs) {
  return new Promise((resolve, reject) => {
    const existing = Array.from(document.querySelectorAll('script[data-ba-src]'))
      .find((node) => node.dataset.baSrc === src);
    if (existing) {
      if (existing.dataset.baLoaded === '1') {
        resolve();
        return;
      }
      if (existing.dataset.baFailed === '1') {
        reject(new Error(`Не удалось загрузить ${src}`));
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Не удалось загрузить ${src}`)), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.baSrc = src;
    const timer = setTimeout(() => {
      script.dataset.baFailed = '1';
      reject(new Error(`Таймаут загрузки редактора (${timeoutMs}мс)`));
    }, timeoutMs);
    script.onload = () => {
      clearTimeout(timer);
      script.dataset.baLoaded = '1';
      resolve();
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.dataset.baFailed = '1';
      reject(new Error(`Не удалось загрузить Monaco (${src})`));
    };
    document.head.appendChild(script);
  });
}

function configureMonacoEnvironment(base) {
  window.MonacoEnvironment = {
    getWorkerUrl() {
      const body = `
        self.MonacoEnvironment = { baseUrl: '${base}/' };
        importScripts('${base}/vs/base/worker/workerMain.js');
      `;
      return URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
    },
  };
}

function applyBaTheme(monaco) {
  if (monaco.editor.__baTheme) return;
  monaco.editor.defineTheme('ba-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '53637B', fontStyle: 'italic' },
      { token: 'string', foreground: '0F766E' },
      { token: 'keyword', foreground: '1D4ED8', fontStyle: 'bold' },
      { token: 'number', foreground: '0369A1' },
      { token: 'type', foreground: 'C2410C' },
      { token: 'delimiter', foreground: '334155' },
    ],
    colors: {
      'editor.background': '#FFFFFF',
      'editor.foreground': '#0B1226',
      'editorLineNumber.foreground': '#5C6E89',
      'editorLineNumber.activeForeground': '#1D4ED8',
      'editor.selectionBackground': '#FDE68A',
      'editor.inactiveSelectionBackground': '#FEF3C7',
      'editor.selectionHighlightBackground': '#FEF9C3',
      'editorCursor.foreground': '#2563EB',
      'editor.lineHighlightBackground': '#F6F8FC',
      'editorIndentGuide.background': '#E2E8F0',
      'editorIndentGuide.activeBackground': '#93C5FD',
      'scrollbarSlider.background': '#2563EB22',
      'scrollbarSlider.hoverBackground': '#2563EB44',
      'editorWidget.background': '#FFFFFF',
      'editorWidget.border': '#E2E8F0',
    },
  });
  monaco.editor.defineTheme('ba-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: 'A1B2CB', fontStyle: 'italic' },
      { token: 'string', foreground: '85E7C3' },
      { token: 'keyword', foreground: 'A8BBFF', fontStyle: 'bold' },
      { token: 'number', foreground: 'FFD899' },
      { token: 'type', foreground: 'FFACB8' },
      { token: 'delimiter', foreground: 'C2CEE0' },
    ],
    colors: {
      'editor.background': '#101929',
      'editor.foreground': '#F1F5FC',
      'editorLineNumber.foreground': '#A1B2CB',
      'editorLineNumber.activeForeground': '#86C7FF',
      'editor.selectionBackground': '#354D77',
      'editor.inactiveSelectionBackground': '#293C5C',
      'editor.selectionHighlightBackground': '#293C5C',
      'editorCursor.foreground': '#7DD3FC',
      'editor.lineHighlightBackground': '#1B2B43',
      'editorIndentGuide.background1': '#2B3D56',
      'editorIndentGuide.activeBackground1': '#7288A8',
      'editorWidget.background': '#1B2B43',
      'editorWidget.foreground': '#F1F5FC',
      'editorWidget.border': '#7288A8',
      'editorSuggestWidget.selectedBackground': '#293C5C',
      'editorError.foreground': '#FFACB8',
      'editorWarning.foreground': '#FFD899',
    },
  });
  monaco.editor.__baTheme = true;
}

function ensureMonacoStylesheet(base) {
  const href = `${base}/vs/editor/editor.main.css`;
  const existing = document.querySelector('link[data-ba-monaco-css]');
  if (existing && existing.dataset.baMonacoCss === href && existing.dataset.baLoaded === '1') {
    window.__monacoCssReady = true;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const link = existing && existing.dataset.baMonacoCss === href
      ? existing
      : document.createElement('link');
    if (link !== existing) {
      link.rel = 'stylesheet';
      link.href = href;
      link.dataset.baMonacoCss = href;
      document.head.appendChild(link);
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      link.dataset.baLoaded = '1';
      resolve();
    };
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      reject(new Error('Не удалось загрузить стиль редактора'));
    }, { once: true });
    if (link.sheet && link.dataset.baLoaded === '1') done();
  });
}

function loadMonacoFromBase(base) {
  configureMonacoEnvironment(base);
  return loadScriptOnce(`${base}/vs/loader.js`, MONACO_LOAD_TIMEOUT_MS).then(
    () => new Promise((resolve, reject) => {
      const amdRequire = window.require;
      if (typeof amdRequire !== 'function' || typeof amdRequire.config !== 'function') {
        reject(new Error('AMD loader Monaco не инициализировался'));
        return;
      }

      const configured = amdRequire.config({
        context: 'ba-monaco',
        paths: { vs: `${base}/vs` },
        'vs/nls': { availableLanguages: { '*': '' } },
      });
      // Monaco loader often returns undefined from config(); fall back to global require.
      const req = typeof configured === 'function' ? configured : amdRequire;

      const timer = setTimeout(() => {
        reject(new Error('Таймаут инициализации Monaco Editor'));
      }, MONACO_LOAD_TIMEOUT_MS);

      req(
        ['vs/editor/editor.main'],
        () => {
          clearTimeout(timer);
          const monaco = window.monaco;
          if (!monaco?.editor) {
            reject(new Error('Monaco failed to load'));
            return;
          }
          applyBaTheme(monaco);
          window.__monacoLoaderReady = true;
          window.__monacoBase = base;
          ensureMonacoStylesheet(base).then(() => {
            window.__monacoCssReady = true;
            resolve(monaco);
          }).catch(reject);
        },
        (err) => {
          clearTimeout(timer);
          reject(err || new Error('Не удалось загрузить editor.main'));
        },
      );
    }),
  );
}

function ensureMonaco() {
  if (window.monaco?.editor) return Promise.resolve(window.monaco);
  if (window.__monacoLoading) return window.__monacoLoading;

  window.__monacoLoading = (async () => {
    let lastErr = null;
    for (let i = 0; i < MONACO_CDN_BASES.length; i += 1) {
      const base = MONACO_CDN_BASES[i];
      try {
        return await loadMonacoFromBase(base);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('Не удалось загрузить Monaco Editor');
  })().catch((err) => {
    window.__monacoLoading = null;
    throw err;
  });

  return window.__monacoLoading;
}

function playgroundOwnerId() {
  try {
    const token = window.getAccessToken?.();
    const id = token ? window.currentUserPublicId?.(token) : '';
    return id || 'guest';
  } catch (_) {
    return 'guest';
  }
}

function readDraftStore() {
  try {
    const raw = localStorage.getItem(PLAYGROUND_DRAFTS_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch (_) {
    return {};
  }
}

function writeDraftStore(store) {
  localStorage.setItem(PLAYGROUND_DRAFTS_KEY, JSON.stringify(store));
}

function clampDraftFiles(files) {
  if (!Array.isArray(files)) return [];
  const out = [];
  for (const file of files) {
    if (!file || !file.name || out.length >= PLAYGROUND_FILE_LIMIT) continue;
    const text = String(file.text || '');
    if (text.length > PLAYGROUND_FILE_CHARS) continue;
    out.push({ name: String(file.name).slice(0, 180), text });
  }
  return out;
}

function emptyBucket() {
  return { tasks: {} };
}

function ownerBucket(store, owner) {
  const current = store[owner];
  if (!current || typeof current !== 'object') return emptyBucket();
  if (!current.tasks || typeof current.tasks !== 'object') current.tasks = {};
  return current;
}

function savePlaygroundDraft({ code, stdin, files, taskId, codeOnly, touchLast = true }) {
  const owner = playgroundOwnerId();
  const store = readDraftStore();
  const bucket = ownerBucket(store, owner);
  const task = taskId ? String(taskId) : '';
  const prev = task ? bucket.tasks[task] : bucket.scratch;
  const payload = {
    code: String(code != null ? code : (prev?.code || '')),
    stdin: String(codeOnly ? (prev?.stdin || '') : (stdin ?? '')),
    files: clampDraftFiles(codeOnly ? (prev?.files || []) : files),
    taskId: task,
    updatedAt: Date.now(),
  };
  if (task) bucket.tasks[task] = payload;
  else bucket.scratch = payload;
  if (touchLast) bucket.last = payload;
  store[owner] = bucket;
  try {
    writeDraftStore(store);
  } catch (_) {
    payload.files = [];
    if (task) bucket.tasks[task] = payload;
    else bucket.scratch = payload;
    if (touchLast) bucket.last = payload;
    try { writeDraftStore(store); } catch (_) { /* quota */ }
  }
  return payload;
}

function loadPlaygroundDraft(taskId) {
  const bucket = ownerBucket(readDraftStore(), playgroundOwnerId());
  if (taskId) {
    const row = bucket.tasks[String(taskId)];
    return row && typeof row.code === 'string' ? row : null;
  }
  if (bucket.last && typeof bucket.last.code === 'string') return bucket.last;
  if (bucket.scratch && typeof bucket.scratch.code === 'string') return bucket.scratch;
  return null;
}

function loadTaskCodeDraft(taskId) {
  const row = taskId ? loadPlaygroundDraft(taskId) : null;
  return row ? row.code : null;
}

function saveTaskCodeDraft(taskId, code) {
  if (!taskId) return;
  savePlaygroundDraft({ code, taskId, codeOnly: true, touchLast: false });
}

function playgroundTaskId(meta) {
  if (!meta) return '';
  if (typeof meta === 'string') return meta;
  return meta.taskId ? String(meta.taskId) : '';
}

function clearPlaygroundHandoff() {
  try {
    sessionStorage.removeItem(PLAYGROUND_CODE_KEY);
    sessionStorage.removeItem(PLAYGROUND_STDIN_KEY);
    sessionStorage.removeItem(PLAYGROUND_FILE_KEY);
    sessionStorage.removeItem(PLAYGROUND_TASK_KEY);
    sessionStorage.removeItem(PLAYGROUND_FRESH_KEY);
    sessionStorage.removeItem(PLAYGROUND_USE_DRAFT_KEY);
  } catch (_) { /* ignore */ }
  window.__playgroundFile = null;
}

function stashPlaygroundCode(code, stdin, file, taskId) {
  const task = taskId ? String(taskId) : '';
  const files = file && file.name
    ? [{ name: String(file.name), text: String(file.text || '') }]
    : [];
  try {
    sessionStorage.setItem(PLAYGROUND_CODE_KEY, code || '');
    sessionStorage.setItem(PLAYGROUND_STDIN_KEY, stdin || '');
    sessionStorage.setItem(PLAYGROUND_TASK_KEY, task);
    sessionStorage.setItem(PLAYGROUND_FRESH_KEY, '1');
    sessionStorage.removeItem(PLAYGROUND_USE_DRAFT_KEY);
  } catch (_) { /* private mode */ }
  if (files.length) {
    window.__playgroundFile = files[0];
    try { sessionStorage.setItem(PLAYGROUND_FILE_KEY, JSON.stringify(files[0])); } catch (_) { /* quota */ }
  } else {
    window.__playgroundFile = null;
    try { sessionStorage.removeItem(PLAYGROUND_FILE_KEY); } catch (_) { /* ignore */ }
  }
  savePlaygroundDraft({ code: code || '', stdin: stdin || '', files, taskId: task });
}

function takePlaygroundStash() {
  let fresh = false;
  let useDraft = false;
  let code = '';
  let stdin = '';
  let taskId = '';
  let file = null;
  try {
    fresh = sessionStorage.getItem(PLAYGROUND_FRESH_KEY) === '1';
    useDraft = sessionStorage.getItem(PLAYGROUND_USE_DRAFT_KEY) === '1';
    taskId = sessionStorage.getItem(PLAYGROUND_TASK_KEY) || '';
    if (fresh && !useDraft) {
      code = sessionStorage.getItem(PLAYGROUND_CODE_KEY) || '';
      stdin = sessionStorage.getItem(PLAYGROUND_STDIN_KEY) || '';
    }
  } catch (_) { /* ignore */ }
  if (fresh && !useDraft) {
    if (window.__playgroundFile && window.__playgroundFile.name) {
      file = window.__playgroundFile;
    } else {
      try {
        const raw = sessionStorage.getItem(PLAYGROUND_FILE_KEY);
        if (raw) file = JSON.parse(raw);
      } catch (_) { /* ignore */ }
    }
  }
  clearPlaygroundHandoff();
  if (useDraft && taskId) {
    const saved = loadPlaygroundDraft(taskId);
    if (saved) {
      return {
        fresh: true,
        code: saved.code,
        stdin: saved.stdin || '',
        file: Array.isArray(saved.files) ? (saved.files[0] || null) : null,
        files: Array.isArray(saved.files) ? saved.files : [],
        taskId,
      };
    }
  }
  return { fresh, code, stdin, file, files: file?.name ? [file] : [], taskId: fresh ? taskId : '' };
}

function openPlaygroundWithCode(navigate, code, stdin, file, taskIdOrMeta) {
  const meta = taskIdOrMeta && typeof taskIdOrMeta === 'object' ? taskIdOrMeta : null;
  const taskId = playgroundTaskId(meta || taskIdOrMeta);
  const force = !!(meta && meta.force);
  if (taskId && !force) {
    const saved = loadPlaygroundDraft(taskId);
    if (saved) {
      try {
        sessionStorage.setItem(PLAYGROUND_FRESH_KEY, '1');
        sessionStorage.setItem(PLAYGROUND_USE_DRAFT_KEY, '1');
        sessionStorage.setItem(PLAYGROUND_TASK_KEY, taskId);
      } catch (_) { /* private mode: the durable draft is still there */ }
    } else {
      stashPlaygroundCode(code, stdin, file, taskId);
    }
  } else {
    stashPlaygroundCode(code, stdin, file, taskId);
  }
  if (typeof navigate === 'function') {
    navigate(window.Routes.PLAYGROUND);
    return;
  }
  const url = '/playground';
  history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function readPlaygroundBoot() {
  const incoming = takePlaygroundStash();
  if (incoming.fresh) {
    return {
      fresh: true,
      restored: true,
      code: incoming.code || '',
      stdin: incoming.stdin || '',
      files: Array.isArray(incoming.files) && incoming.files.length
        ? incoming.files
        : (incoming.file?.name ? [incoming.file] : []),
      taskId: incoming.taskId || '',
    };
  }
  const saved = loadPlaygroundDraft();
  if (saved) {
    return {
      fresh: false,
      restored: true,
      code: saved.code,
      stdin: saved.stdin || '',
      files: Array.isArray(saved.files) ? saved.files : [],
      taskId: saved.taskId || '',
    };
  }
  return { fresh: false, restored: false, code: '', stdin: '', files: [], taskId: '' };
}

function alignedColumnOutput(text) {
  const raw = String(text || '').replace(/\u00a0/g, ' ').replace(/[ \t]+$/gm, '').replace(/\s+$/g, '');
  const lines = raw.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  if (/[=()[\]{}:#]|\b(def|return|import|print|for|while|if|else|elif|lambda|class|from)\b/.test(raw)) return null;
  const rows = lines.map((line) => line.split(/\s+/));
  const cols = rows[0].length;
  if (cols < 2 || rows.some((row) => row.length !== cols)) return null;
  const plain = rows.every((row) => row.every((cell) => /^[0-9A-Za-z?]{1,4}$/.test(cell)));
  if (!plain) return null;
  const widths = rows[0].map((_, index) => Math.max(...rows.map((row) => row[index].length)));
  return rows.map((row) => row.map((cell, index) => (
    index === widths.length - 1 ? cell : cell.padEnd(widths[index], ' ')
  )).join('  ')).join('\n');
}

function plainBlockText(node) {
  return String(node?.textContent || '').replace(/\s+/g, ' ').trim();
}

function isOldCodeChrome(node) {
  if (!node || node.nodeType !== 1 || node.tagName === 'PRE') return false;
  if (node.classList.contains('theory-code') || node.classList.contains('theory-code__actions')) return false;
  if (node.querySelector('pre, .theory-code, p, h1, h2, h3, li, table, img')) return false;
  const compact = plainBlockText(node).replace(/\s+/g, '').toLowerCase();
  return compact === 'python' || compact === 'винтерпретатор' || compact === 'pythonвинтерпретатор';
}

function theoryCodeIsClean(pre) {
  const wrap = pre.parentElement;
  if (!wrap || !wrap.classList.contains('theory-code')) return false;
  if (pre.dataset.playgroundReady !== '1') return false;
  const kids = Array.from(wrap.children);
  if (kids[0] !== pre) return false;
  if (wrap.classList.contains('theory-code--output')) return kids.length === 1;
  return kids.length === 2 && kids[1].classList.contains('theory-code__actions');
}

function unwrapTheoryCode(pre) {
  const wrap = pre.closest('.theory-code');
  if (!wrap || !wrap.parentNode) return;
  wrap.parentNode.insertBefore(pre, wrap);
  wrap.remove();
}

function stripCodeChrome(pre) {
  let parent = pre.parentElement;
  for (let i = 0; i < 4 && parent && parent !== document.body; i += 1) {
    const kids = Array.from(parent.children).filter((child) => child !== pre && !child.contains(pre));
    const chrome = kids.filter(isOldCodeChrome);
    if (!chrome.length) break;
    chrome.forEach((node) => node.remove());
    if (
      parent.childElementCount === 1
      && parent.firstElementChild === pre
      && parent.parentNode
      && !parent.classList.contains('theory-content')
    ) {
      const next = parent.parentElement;
      parent.parentNode.insertBefore(pre, parent);
      parent.remove();
      parent = next;
      continue;
    }
    break;
  }
  pre.style.cssText = '';
}

function enhancePythonBlocks(root, navigate, taskId) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('pre').forEach((pre) => {
    if (theoryCodeIsClean(pre)) return;
    unwrapTheoryCode(pre);
    stripCodeChrome(pre);
    const original = String(pre.innerText || '').replace(/\u00a0/g, ' ').replace(/\s+$/g, '');
    if (!original.trim()) return;
    pre.dataset.playgroundReady = '1';
    const aligned = alignedColumnOutput(original);
    const wrap = document.createElement('div');
    wrap.className = aligned ? 'theory-code theory-code--output' : 'theory-code';
    pre.parentNode.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    pre.classList.add('theory-code__pre');
    pre.style.cssText = '';
    if (aligned) {
      const holder = pre.querySelector('code') || pre;
      holder.textContent = aligned;
      return;
    }
    const actions = document.createElement('div');
    actions.className = 'theory-code__actions';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theory-code__run';
    btn.textContent = 'В интерпретатор';
    btn.addEventListener('click', () => openPlaygroundWithCode(navigate, original, '', null, taskId || ''));
    actions.appendChild(btn);
    wrap.appendChild(actions);
  });
}

function PythonCodeEditor({
  value,
  onChange,
  readOnly = false,
  height = 320,
  filename = 'solution.py',
  className = '',
  showHeader = true,
}) {
  const hostRef = React.useRef(null);
  const editorRef = React.useRef(null);
  const onChangeRef = React.useRef(onChange);
  const valueRef = React.useRef(value);
  const [monacoApi, setMonacoApi] = React.useState(() => (
    window.monaco?.editor && window.__monacoCssReady ? window.monaco : null
  ));
  const [loadError, setLoadError] = React.useState('');
  const [ready, setReady] = React.useState(false);

  onChangeRef.current = onChange;
  valueRef.current = value;

  React.useEffect(() => {
    let disposed = false;
    ensureMonaco()
      .then((monaco) => {
        if (disposed) return;
        setMonacoApi(monaco);
      })
      .catch((err) => {
        if (disposed) return;
        setLoadError(err.message || 'Ошибка загрузки редактора');
      });
    return () => { disposed = true; };
  }, []);

  React.useLayoutEffect(() => {
    if (!monacoApi || loadError) return undefined;
    let disposed = false;
    let resizeObs = null;
    let raf = 0;
    let tries = 0;

    const mount = () => {
      if (disposed) return;
      if (!hostRef.current) {
        if (tries++ < 90) {
          raf = requestAnimationFrame(mount);
        } else {
          setLoadError('Контейнер редактора не готов');
        }
        return;
      }
      if (editorRef.current) return;
      const editor = monacoApi.editor.create(hostRef.current, {
        value: valueRef.current || '',
        language: 'python',
        theme: `ba-${window.AcademyTheme.getResolved()}`,
        readOnly: !!readOnly,
        automaticLayout: true,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
        fontSize: 14,
        lineHeight: 22,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        renderLineHighlight: 'line',
        padding: { top: 16, bottom: 16 },
        tabSize: 4,
        insertSpaces: true,
        wordWrap: 'on',
        bracketPairColorization: { enabled: true },
        guides: { indentation: true, bracketPairs: true },
        scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        fixedOverflowWidgets: true,
      });
      editorRef.current = editor;
      editor.onDidChangeModelContent(() => {
        const next = editor.getValue();
        if (onChangeRef.current) onChangeRef.current(next);
      });
      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => editor.layout());
        resizeObs.observe(hostRef.current);
      }
      // Layout while the host is still hidden, then reveal in this same
      // frame so the first paint is already the finished editor.
      editor.layout();
      if (!disposed) setReady(true);
    };

    mount();
    const theme = window.AcademyTheme;
    let resolvedTheme = theme.getResolved();
    const unsubscribe = theme.subscribe(() => {
      const next = theme.getResolved();
      if (next === resolvedTheme) return;
      resolvedTheme = next;
      monacoApi.editor.setTheme(`ba-${next}`);
    });
    return () => {
      unsubscribe();
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObs?.disconnect();
      editorRef.current?.dispose();
      editorRef.current = null;
      setReady(false);
    };
  }, [monacoApi, loadError]);

  React.useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const current = ed.getValue();
    if ((value || '') !== current) {
      const pos = ed.getPosition();
      ed.setValue(value || '');
      if (pos) ed.setPosition(pos);
    }
  }, [value]);

  React.useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    ed.updateOptions({ readOnly: !!readOnly });
  }, [readOnly]);

  const useMonaco = !!monacoApi && !loadError;
  const showTextarea = !ready;

  return (
    <div className={`rounded-2xl overflow-hidden ring-1 ring-line bg-surface ${className}`}>
      {showHeader && (
        <div className="px-4 py-2.5 border-b border-line flex items-center gap-2 text-xs text-muted bg-surface">
          <span className="px-2 py-0.5 rounded bg-info text-info-ink font-semibold ring-1 ring-line">Python</span>
          <span className="ml-auto font-mono text-[11px] text-muted">{filename}</span>
        </div>
      )}
      <div className="relative bg-surface" style={{ minHeight: height }}>
        {showTextarea && (
          <textarea
            value={value || ''}
            onChange={(e) => onChange?.(e.target.value)}
            spellCheck="false"
            disabled={readOnly}
            aria-label={filename}
            className="ba-editor-fallback w-full resize-y disabled:opacity-60"
            style={{ minHeight: height }}
          />
        )}
        {useMonaco && (
          <div
            ref={hostRef}
            style={{
              height,
              background: 'rgb(var(--ba-field))',
              overflow: 'hidden',
              visibility: ready ? 'visible' : 'hidden',
              position: ready ? 'relative' : 'absolute',
              left: 0,
              right: 0,
              top: 0,
            }}
            className="w-full"
            aria-hidden={!ready}
          />
        )}
      </div>
    </div>
  );
}

Object.assign(window, {
  ensureMonaco,
  PythonCodeEditor,
  openPlaygroundWithCode,
  enhancePythonBlocks,
  stashPlaygroundCode,
  takePlaygroundStash,
  readPlaygroundBoot,
  savePlaygroundDraft,
  loadPlaygroundDraft,
  loadTaskCodeDraft,
  saveTaskCodeDraft,
  PLAYGROUND_CODE_KEY,
  PLAYGROUND_STDIN_KEY,
  PLAYGROUND_FILE_KEY,
});

function warmPlaygroundEditor() {
  ensureMonacoStylesheet(MONACO_CDN_BASES[0]).catch(() => {});
  const run = () => { ensureMonaco().catch(() => {}); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 });
  else window.setTimeout(run, 300);
}
warmPlaygroundEditor();
