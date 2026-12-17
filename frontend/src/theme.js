(() => {
  const key = 'ba.theme';
  const media = window.matchMedia?.('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const listeners = new Set();
  const valid = value => value === 'light' || value === 'dark' || value === 'system';
  const fromStorage = value => value === null ? 'light' : valid(value) ? value : 'system';

  let mode;
  try {
    mode = fromStorage(window.localStorage.getItem(key));
  } catch {
    mode = 'system';
  }

  let resolved;
  let enableTransitions;
  function apply() {
    const next = mode === 'system' ? (media?.matches ? 'dark' : 'light') : mode;
    if (resolved && resolved !== next) {
      root.dataset.themeChanging = '';
      window.cancelAnimationFrame(enableTransitions);
      enableTransitions = window.requestAnimationFrame(() => {
        enableTransitions = window.requestAnimationFrame(() => {
          delete root.dataset.themeChanging;
        });
      });
    }
    resolved = next;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
    listeners.forEach(listener => listener());
  }

  function onSystemChange() {
    if (mode === 'system') apply();
  }
  if (media?.addEventListener) media.addEventListener('change', onSystemChange);
  else media?.addListener?.(onSystemChange);

  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    if (event.storageArea && event.storageArea !== window.localStorage) return;
    mode = fromStorage(event.newValue);
    apply();
  });

  window.AcademyTheme = {
    getMode: () => mode,
    getResolved: () => resolved,
    setMode(next) {
      if (!valid(next) || mode === next) return;
      mode = next;
      try {
        window.localStorage.setItem(key, mode);
      } catch {
        // Keep the selection for this page when persistence is unavailable.
      }
      apply();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  apply();
})();
