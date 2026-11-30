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
      { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
      { token: 'string', foreground: '0F766E' },
      { token: 'keyword', foreground: '1D4ED8', fontStyle: 'bold' },
      { token: 'number', foreground: '0369A1' },
      { token: 'type', foreground: 'C2410C' },
      { token: 'delimiter', foreground: '334155' },
    ],
    colors: {
      'editor.background': '#FFFFFF',
      'editor.foreground': '#0B1226',
      'editorLineNumber.foreground': '#94A3B8',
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
  monaco.editor.__baTheme = true;
}

function ensureMonacoStylesheet(base) {
  const href = `${base}/vs/editor/editor.main.css`;
  const existing = document.querySelector('link[data-ba-monaco-css]');
  if (existing && existing.dataset.baMonacoCss === href && existing.dataset.baLoaded === '1') {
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
    if (link.sheet) done();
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
          ensureMonacoStylesheet(base).then(() => resolve(monaco)).catch(reject);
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

function stashPlaygroundCode(code, stdin, file) {
  try {
    sessionStorage.setItem(PLAYGROUND_CODE_KEY, code || '');
    sessionStorage.setItem(PLAYGROUND_STDIN_KEY, stdin || '');
  } catch (_) { /* private mode / quota */ }
  if (file && file.name) {
    window.__playgroundFile = { name: String(file.name), text: String(file.text || '') };
    try {
      sessionStorage.setItem(PLAYGROUND_FILE_KEY, JSON.stringify(window.__playgroundFile));
    } catch (_) { /* file is large: the in-memory copy is enough until refresh */ }
  } else {
    window.__playgroundFile = null;
    try { sessionStorage.removeItem(PLAYGROUND_FILE_KEY); } catch (_) { /* ignore */ }
  }
}

function takePlaygroundStash() {
  let code = '';
  let stdin = '';
  let file = null;
  try {
    code = sessionStorage.getItem(PLAYGROUND_CODE_KEY) || '';
    stdin = sessionStorage.getItem(PLAYGROUND_STDIN_KEY) || '';
    sessionStorage.removeItem(PLAYGROUND_CODE_KEY);
    sessionStorage.removeItem(PLAYGROUND_STDIN_KEY);
  } catch (_) { /* ignore */ }
  if (window.__playgroundFile && window.__playgroundFile.name) {
    file = window.__playgroundFile;
  } else {
    try {
      const raw = sessionStorage.getItem(PLAYGROUND_FILE_KEY);
      if (raw) file = JSON.parse(raw);
    } catch (_) { /* ignore */ }
  }
  window.__playgroundFile = null;
  try { sessionStorage.removeItem(PLAYGROUND_FILE_KEY); } catch (_) { /* ignore */ }
  return { code, stdin, file };
}

function openPlaygroundWithCode(navigate, code, stdin, file) {
  stashPlaygroundCode(code, stdin, file);
  if (typeof navigate === 'function') {
    navigate(window.Routes.PLAYGROUND);
    return;
  }
  const url = '/playground';
  history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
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
  return rows.map((row) => row.map((cell, index) => cell.padEnd(widths[index], ' ')).join('  ')).join('\n');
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

function enhancePythonBlocks(root, navigate) {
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
    btn.addEventListener('click', () => openPlaygroundWithCode(navigate, original));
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
  const [monacoApi, setMonacoApi] = React.useState(null);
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

  React.useEffect(() => {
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
        theme: 'ba-light',
        readOnly: !!readOnly,
        automaticLayout: true,
        fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        fontSize: 13,
        lineHeight: 20,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        cursorBlinking: 'smooth',
        cursorSmoothCaretAnimation: 'on',
        renderLineHighlight: 'line',
        padding: { top: 12, bottom: 12 },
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
      // Layout while the host is full size but still hidden. Revealing before
      // this paints a stretched unstyled frame (the "strange picture").
      editor.layout();
      raf = requestAnimationFrame(() => {
        if (disposed) return;
        editor.layout();
        setReady(true);
      });
    };

    raf = requestAnimationFrame(mount);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      resizeObs?.disconnect();
      editorRef.current?.dispose();
      editorRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    <div className={`rounded-2xl overflow-hidden ring-1 ring-black/[0.06] bg-white ${className}`}>
      {showHeader && (
        <div className="px-4 py-2.5 border-b border-black/[0.06] flex items-center gap-2 text-xs text-ink/55 bg-white">
          <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 font-semibold ring-1 ring-sky-200">Python</span>
          <span className="ml-auto font-mono text-[11px] text-ink/40">{filename}</span>
        </div>
      )}
      <div className="relative bg-white" style={{ minHeight: height }}>
        {showTextarea && (
          <textarea
            value={value || ''}
            onChange={(e) => onChange?.(e.target.value)}
            spellCheck="false"
            disabled={readOnly}
            aria-label={filename}
            className="w-full bg-white text-ink font-mono text-xs leading-[1.55] p-4 resize-y focus:outline-none disabled:opacity-60"
            style={{ minHeight: height, caretColor: '#2563EB' }}
          />
        )}
        {useMonaco && (
          <div
            ref={hostRef}
            style={{
              height,
              background: '#ffffff',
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
  PLAYGROUND_CODE_KEY,
  PLAYGROUND_STDIN_KEY,
  PLAYGROUND_FILE_KEY,
});
