// Shared utilities, data, icons, layout chrome

const { motion, AnimatePresence, useScroll, useTransform, useInView, LayoutGroup } = window.Motion || window.framerMotion || {};
// framer-motion UMD exposes `Motion`
const FM = window.Motion || {};

const Routes = {
  LANDING: 'landing',
  CATALOG: 'catalog',
  COURSE: 'course',
  LEARN: 'learn',
  NOT_FOUND: 'not-found',
  EXAM: 'exam',
  PROBLEM: 'problem',
  PROFILE: 'profile',
  PROFILE_EDIT: 'profile-edit',
  MENTOR: 'mentor',
  AUTH: 'auth',
  AUTH_CALLBACK: 'auth-callback',
  CALL: 'call',
  CONFERENCES: 'conferences',
  MESSAGES: 'messages',
  PRO: 'pro',
  CERTIFICATE: 'certificate',
  PLAYGROUND: 'playground',
  WHITEBOARD: 'whiteboard',
  LESSONS: 'lessons',
  ICE_STATISTICS: 'ice-statistics',
};

const KNOWN_ROUTES = new Set(Object.values(Routes));

/** Sanitize HTML before dangerouslySetInnerHTML (DOMPurify CDN). */
function sanitizeHtml(dirty) {
  if (!dirty) return '';
  const raw = String(dirty).replace(/<!--[\s\S]*?-->/g, '');
  const purify = window.DOMPurify;
  if (!purify || typeof purify.sanitize !== 'function') {
    return raw
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }
  return purify.sanitize(raw, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel'],
    ADD_TAGS: ['mark'],
  });
}

function renderTaskSolutionHtml(text, statement, options) {
  const clean = sanitizeHtml(text);
  return window.formatTaskSolution?.(clean, statement, options) ?? clean;
}

function renderTaskBodyHtml(text, statement) {
  return renderTaskSolutionHtml(text, statement, { tables: false, final: false });
}

function getAppBase() {
  if (typeof document === 'undefined') return '';
  const meta = document.querySelector('meta[name="app-base"]');
  const content = meta?.getAttribute('content') || '';
  return content.replace(/\/$/, '');
}

function pathForRoute(routeId) {
  const base = getAppBase();
  if (!routeId || routeId === Routes.LANDING) {
    return `${base}/` || '/';
  }
  return `${base}/${routeId}`;
}

function stripAppBase(pathname) {
  const base = getAppBase();
  let path = pathname || '/';
  if (base && (path === base || path.startsWith(`${base}/`))) {
    path = path.slice(base.length) || '/';
  }
  return path;
}

function whiteboardHashQuery(rawHash) {
  const raw = String(rawHash || '').replace(/^#/, '');
  const qi = raw.indexOf('?');
  const routePart = ((qi >= 0 ? raw.slice(0, qi) : raw) || '').replace(/^\/+|\/+$/g, '');
  if (routePart.split('/')[0] !== Routes.WHITEBOARD) return null;
  return new URLSearchParams(qi >= 0 ? raw.slice(qi + 1) : '');
}

/** Доска остаётся на /#/whiteboard. Путь /whiteboard — это папка пакета, обновление её не открывает доску. */
function whiteboardHashUrl(queryString) {
  const base = getAppBase();
  const hash = `#/whiteboard${queryString ? `?${queryString}` : ''}`;
  return `${base || ''}/${hash}`.replace(/([^:])\/{2,}/g, '$1/');
}

function readWhiteboardHash() {
  if (typeof location === 'undefined') return null;
  const params = whiteboardHashQuery(location.hash);
  if (!params) return null;
  return { path: Routes.WHITEBOARD, params };
}

function keepWhiteboardOnHash() {
  if (typeof location === 'undefined') return;
  if (readWhiteboardHash()) return;
  const trimmed = stripAppBase(location.pathname).replace(/^\/+|\/+$/g, '');
  if (trimmed.split('/')[0] !== Routes.WHITEBOARD) return;
  const qs = location.search.startsWith('?') ? location.search.slice(1) : '';
  history.replaceState(null, '', whiteboardHashUrl(qs));
}

/** Старые закладки /#/catalog → /catalog */
function migrateLegacyHashRoute() {
  if (typeof location === 'undefined') return;
  if (!location.hash.startsWith('#/')) return;
  if (readWhiteboardHash()) return;
  const raw = location.hash.slice(2);
  const qi = raw.indexOf('?');
  const routePart = ((qi >= 0 ? raw.slice(0, qi) : raw) || '').replace(/^\/+|\/+$/g, '');
  const qs = qi >= 0 ? raw.slice(qi) : '';
  const routeId = !routePart || routePart === Routes.LANDING
    ? Routes.LANDING
    : routePart.split('/')[0];
  const next = pathForRoute(KNOWN_ROUTES.has(routeId) ? routeId : Routes.NOT_FOUND) + qs;
  history.replaceState(null, '', next);
}

function parsePathRoute() {
  keepWhiteboardOnHash();
  const board = readWhiteboardHash();
  if (board) return board;
  migrateLegacyHashRoute();
  const trimmed = stripAppBase(location.pathname).replace(/^\/+|\/+$/g, '');
  const routeId = trimmed ? trimmed.split('/')[0] : Routes.LANDING;
  return {
    path: KNOWN_ROUTES.has(routeId) ? routeId : Routes.NOT_FOUND,
    params: new URLSearchParams(location.search.replace(/^\?/, '')),
  };
}

function useAppRoute() {
  const [state, setState] = React.useState(() => parsePathRoute());
  React.useEffect(() => {
    const onPop = () => setState(parsePathRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const navigate = (r, query) => {
    let qs = '';
    if (query) {
      qs = query instanceof URLSearchParams
        ? query.toString()
        : typeof query === 'string'
          ? query.replace(/^\?/, '')
          : new URLSearchParams(query).toString();
    }
    const url = r === Routes.WHITEBOARD
      ? whiteboardHashUrl(qs)
      : pathForRoute(r) + (qs ? `?${qs}` : '');
    const current = r === Routes.WHITEBOARD
      ? `${location.pathname}${location.hash}`
      : `${location.pathname}${location.search}`;
    if (current !== url) {
      history.pushState(null, '', url);
    }
    setState(parsePathRoute());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return [state.path, navigate, state.params];
}

/** @deprecated имя оставлено для совместимости; роутинг без hash. */
const useHashRoute = useAppRoute;

function initApiBase() {
  if (typeof window === 'undefined') return;
  if (typeof window.__API_BASE__ === 'string') return;
  const { hostname, port } = window.location;
  const appBase = getAppBase();
  if ((hostname === 'localhost' || hostname === '127.0.0.1') && port === '3000') {
    window.__API_BASE__ = 'http://127.0.0.1:8000';
  } else {
    window.__API_BASE__ = appBase;
  }
}
initApiBase();

function getApiBase() {
  const b = typeof window !== 'undefined' && window.__API_BASE__;
  return typeof b === 'string' ? b.replace(/\/$/, '') : '';
}

const AUTH_ACCESS_KEY = 'access_token';
const AUTH_REFRESH_KEY = 'refresh_token';
const AUTH_REMEMBER_KEY = 'auth_remember';

function isRememberAuth() {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(AUTH_REMEMBER_KEY) !== '0';
}

function getAccessToken() {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(AUTH_ACCESS_KEY) || sessionStorage.getItem(AUTH_ACCESS_KEY);
}

function getRefreshToken() {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(AUTH_REFRESH_KEY) || sessionStorage.getItem(AUTH_REFRESH_KEY);
}

function hasAuthSession() {
  return !!getAccessToken();
}

/** Persist JWT. remember=true → localStorage (после закрытия браузера); false → sessionStorage. */
function setAuthTokens(access, refresh, remember) {
  if (typeof localStorage === 'undefined') return;
  let keep = remember;
  if (typeof keep !== 'boolean') {
    if (localStorage.getItem(AUTH_ACCESS_KEY) || localStorage.getItem(AUTH_REFRESH_KEY)) {
      keep = true;
    } else if (sessionStorage.getItem(AUTH_ACCESS_KEY) || sessionStorage.getItem(AUTH_REFRESH_KEY)) {
      keep = false;
    } else {
      keep = isRememberAuth();
    }
  } else {
    localStorage.setItem(AUTH_REMEMBER_KEY, keep ? '1' : '0');
  }
  const store = keep ? localStorage : sessionStorage;
  const other = keep ? sessionStorage : localStorage;
  other.removeItem(AUTH_ACCESS_KEY);
  other.removeItem(AUTH_REFRESH_KEY);
  if (access) store.setItem(AUTH_ACCESS_KEY, access);
  else store.removeItem(AUTH_ACCESS_KEY);
  if (refresh) store.setItem(AUTH_REFRESH_KEY, refresh);
  else if (refresh === null) store.removeItem(AUTH_REFRESH_KEY);
}

function clearAuthTokens() {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(AUTH_ACCESS_KEY);
  localStorage.removeItem(AUTH_REFRESH_KEY);
  sessionStorage.removeItem(AUTH_ACCESS_KEY);
  sessionStorage.removeItem(AUTH_REFRESH_KEY);
}

const LAST_LOGIN_METHOD_KEY = 'last_login_method';
const LAST_LOGIN_METHODS = ['vk', 'yandex', 'email', 'phone'];
const LAST_LOGIN_HINTS = {
  vk: 'Последний раз заходили через ВК',
  yandex: 'Последний раз заходили через Яндекс',
  email: 'Последний раз заходили через почту и пароль',
  phone: 'Последний раз заходили через телефон',
};

function rememberLastLoginMethod(method) {
  if (typeof localStorage === 'undefined') return;
  if (!LAST_LOGIN_METHODS.includes(method)) return;
  localStorage.setItem(LAST_LOGIN_METHOD_KEY, method);
}

function getLastLoginMethod() {
  if (typeof localStorage === 'undefined') return '';
  const value = localStorage.getItem(LAST_LOGIN_METHOD_KEY) || '';
  return LAST_LOGIN_METHODS.includes(value) ? value : '';
}

function lastLoginMethodFromLogin(login) {
  const value = String(login || '').trim();
  if (!value) return '';
  return value.includes('@') ? 'email' : 'phone';
}

function lastLoginHintText(method) {
  return LAST_LOGIN_HINTS[method] || '';
}

function brandIconUrl(name) {
  return `${getAppBase()}/icons/${name}.svg`;
}

function getWsBase() {
  const api = getApiBase();
  if (api) {
    if (/^https?:\/\//i.test(api)) {
      return api.replace(/^https/i, 'wss').replace(/^http/i, 'ws');
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${api}`;
  }
  if (typeof window === 'undefined') return '';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}`;
}

function openChatThreadWs(threadPublicId, onEvent) {
  if (!getAccessToken() || !threadPublicId) return () => {};
  let ws;
  let stopped = false;
  let retryTimer = null;

  const connect = async () => {
    if (stopped) return;
    const token = await getWebSocketAccessToken();
    if (stopped) return;
    if (!token) {
      if (getRefreshToken()) retryTimer = setTimeout(connect, 10000);
      return;
    }
    const url = `${getWsBase()}/ws/chat/threads/${encodeURIComponent(threadPublicId)}/?token=${encodeURIComponent(token)}`;
    ws = new WebSocket(url);
    ws.onopen = () => {
      try { ws.send(JSON.stringify({ event: 'ping' })); } catch (_) { /* ignore */ }
    };
    ws.onmessage = (event) => {
      try {
        onEvent?.(JSON.parse(event.data));
      } catch (_) { /* ignore malformed */ }
    };
    ws.onclose = () => {
      if (!stopped) {
        retryTimer = setTimeout(connect, 3000);
      }
    };
  };

  connect();

  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (ws && ws.readyState <= WebSocket.OPEN) {
      try { ws.close(); } catch (_) { /* ignore */ }
    }
  };
}

function dispatchNotificationLive(payload) {
  window.dispatchEvent(new CustomEvent('notifications-changed', { detail: payload }));
  if (payload && payload.kind === 'task_assigned') {
    window.dispatchEvent(new CustomEvent('given-tasks-changed', { detail: payload }));
  }
}

function openNotificationsWs(onEvent) {
  let ws;
  let stopped = false;
  let retryTimer = null;
  let heartbeat = null;

  const connect = async () => {
    if (stopped) return;
    const token = await getWebSocketAccessToken();
    if (stopped) return;
    if (!token) {
      if (getRefreshToken()) retryTimer = setTimeout(connect, 10000);
      return;
    }
    const url = `${getWsBase()}/ws/notifications/?token=${encodeURIComponent(token)}`;
    ws = new WebSocket(url);
    ws.onopen = () => {
      const ping = () => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ event: 'ping' }));
      };
      ping();
      heartbeat = setInterval(ping, 30000);
    };
    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(event.data);
        onEvent?.(message);
        if (message && message.event === 'notification.new') {
          dispatchNotificationLive(message.payload || {});
        }
      } catch (_) { /* ignore malformed */ }
    };
    ws.onclose = () => {
      clearInterval(heartbeat);
      if (!stopped) retryTimer = setTimeout(connect, 3000);
    };
  };

  connect();
  return () => {
    stopped = true;
    clearInterval(heartbeat);
    if (retryTimer) clearTimeout(retryTimer);
    if (ws && ws.readyState <= WebSocket.OPEN) {
      try { ws.close(); } catch (_) { /* ignore */ }
    }
  };
}

function startNotificationLiveUpdates() {
  if (window.__baNotifyLiveStarted) return;
  window.__baNotifyLiveStarted = true;
  let stop = getAccessToken() ? openNotificationsWs() : () => {};
  window.addEventListener('auth-changed', () => {
    if (stop) stop();
    stop = getAccessToken() ? openNotificationsWs() : () => {};
  });
}

function openChatWithUser(navigate, userPublicId) {
  if (!userPublicId) return;
  navigate(Routes.MESSAGES, { user: userPublicId });
}

function openChatWithCourse(navigate, coursePublicId) {
  if (!coursePublicId) return;
  navigate(Routes.MESSAGES, { course: coursePublicId });
}

async function fetchChatUnreadTotal() {
  try {
    const data = await fetchApiJson('/api/communication/chat/threads/unread_total/', { auth: true });
    return Number(data?.total) || 0;
  } catch (_) {
    return 0;
  }
}

function refreshChatUnread() {
  window.dispatchEvent(new CustomEvent('chat-unread-changed'));
}

const COURSE_PALETTE = [
  ['#2563EB', '#06B6D4'],
  ['#7C3AED', '#F97316'],
  ['#1D4ED8', '#0EA5E9'],
  ['#0EA5E9', '#22C55E'],
];

/** Текст для ученика: без HTML-комментариев и служебных меток пакетов. */
function studentFacingText(value) {
  return String(value || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\bcontent-pack\s*:\s*[a-z0-9_-]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isStudentCoaching(text) {
  const value = String(text || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  if (!value) return false;
  if (/звездочк/.test(value)) return true;
  if (/дорога есть|дороги нет/.test(value)) return true;
  if (/личн[а-я]*\s+доск/.test(value)) return true;
  if (/появ/.test(value) && /доск/.test(value)) return true;
  if (/на доск/.test(value) && /(появ|попадет|откроется|перенес|положим)/.test(value)) return true;
  return false;
}

function withoutCoachingSentences(text) {
  const parts = String(text || '').split(/(?<=[.!?…])\s+|\n+/);
  return parts
    .map((part) => part.trim())
    .filter((part) => part && !isStudentCoaching(part))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function dropStudentCoaching(value) {
  const raw = String(value || '');
  if (!raw.trim()) return '';
  if (typeof document === 'undefined' || !/<[a-z!/]/i.test(raw)) return withoutCoachingSentences(raw);
  const root = document.createElement('div');
  root.innerHTML = raw;
  [...root.querySelectorAll('p, li, figcaption, h2, h3, h4, blockquote')].forEach((node) => {
    if (node.querySelector('p, li, pre, img, table, ul, ol, code')) return;
    const next = withoutCoachingSentences(node.textContent || '');
    if (!next) {
      node.remove();
      return;
    }
    const current = (node.textContent || '').replace(/\s+/g, ' ').trim();
    if (next !== current) node.textContent = next;
  });
  return root.innerHTML;
}

function coursePaletteFromId(publicId) {
  const h = String(publicId || '').split('').reduce((s, c) => s + c.charCodeAt(0), 0);
  return COURSE_PALETTE[Math.abs(h) % COURSE_PALETTE.length];
}

function mapApiCourseToCard(row) {
  const tags = (row.technology || []).map((t) => t.name || '').filter(Boolean);
  const cat = tags[0] || 'Курс';
  const [gradFrom, gradTo] = coursePaletteFromId(row.public_id);
  const img = row.image ? mediaUrl(row.image) : '';
  const title = (row.title || 'Курс').trim();
  const emoji = tags[0] ? tags[0].slice(0, 2) : title.slice(0, 2);
  const h = String(row.public_id || '').split('').reduce((s, c) => s + c.charCodeAt(0), 0);
  return {
    id: row.public_id,
    publicId: row.public_id,
    slug: row.slug,
    title: row.title,
    desc: studentFacingText(row.description)
      || (tags.length ? `Технологии: ${tags.join(', ')}.` : 'Курс Академии Бервинова.'),
    tags: tags.length ? tags : ['Курс'],
    cat,
    level: 'Курс',
    rating: '—',
    students: 0,
    lessons: 0,
    hours: 0,
    price: 0,
    lang: 'RU',
    popularity: Math.min(95, 40 + (Math.abs(h) % 56)),
    gradFrom,
    gradTo,
    accentEmoji: emoji,
    imageUrl: img,
    fromApi: true,
    createdAt: row.created_at || '',
  };
}

function mapApiCourseToCourse(row) {
  const tags = (row.technology || []).map((t) => t.name || '').filter(Boolean);
  const [gradFrom, gradTo] = coursePaletteFromId(row.public_id);
  const moduleCount = (row.modules || []).length;
  const description = studentFacingText(row.description);
  return {
    id: row.public_id,
    slug: row.slug,
    title: row.title || 'Курс',
    desc: description || (tags.length ? `Технологии: ${tags.join(', ')}.` : 'Курс Академии Бервинова.'),
    tags: tags.length ? tags : ['Курс'],
    cat: tags[0] || 'Курс',
    level: 'Курс',
    rating: '—',
    students: 0,
    lessons: moduleCount,
    hours: moduleCount,
    price: 0,
    gradFrom,
    gradTo,
    accentEmoji: tags[0] ? tags[0].slice(0, 2) : (row.title || '').slice(0, 2),
    imageUrl: row.image ? mediaUrl(row.image) : '',
    popularity: 75,
    fromApi: true,
  };
}

const MODULE_ICONS = ['📚', '🔧', '⚡', '✅', '🚀', '🌐', '🧩', '📊'];

function mapApiModules(modules) {
  return (modules || []).map((mod, i) => {
    const theories = mod.lessons_theories || [];
    const radio = mod.lessons_radio || [];
    const checkbox = mod.lessons_checkbox || [];
    const shortAnswer = mod.lessons_short_answer || [];
    const coding = mod.lessons_coding || [];
    return {
      id: mod.public_id,
      title: mod.title,
      icon: MODULE_ICONS[i % MODULE_ICONS.length],
      lessons: theories.length,
      quizzes: radio.length + checkbox.length + shortAnswer.length,
      hours: 0,
      tasks: coding.length,
      items: [],
      description: studentFacingText(mod.description),
    };
  });
}

function apiPathFromNextUrl(nextUrl) {
  if (!nextUrl) return null;
  if (!/^https?:\/\//i.test(nextUrl)) {
    return nextUrl.startsWith('/') ? nextUrl : '/' + nextUrl;
  }
  const base = getApiBase();
  if (base && nextUrl.startsWith(base)) {
    const rest = nextUrl.slice(base.length);
    return rest.startsWith('/') ? rest : '/' + rest;
  }
  try {
    const u = new URL(nextUrl);
    return u.pathname + u.search;
  } catch (_) {
    return null;
  }
}

/** Загружает все страницы списка курсов (DRF pagination или один массив). */
async function fetchCoursesList() {
  const all = [];
  let path = '/api/content/courses/';
  for (;;) {
    const data = await fetchApiJson(path);
    if (Array.isArray(data)) return data;
    all.push(...(data.results || []));
    const nextPath = apiPathFromNextUrl(data.next);
    if (!nextPath) break;
    path = nextPath;
  }
  return all;
}

function accessTokenTtlMs(token) {
  const payload = parseJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return 0;
  return payload.exp * 1000 - Date.now();
}

let refreshInFlight = null;

async function refreshAccessTokenOnce() {
  const access = getAccessToken();
  if (access && accessTokenTtlMs(access) > 30000) return 'ok';

  const refresh = getRefreshToken();
  if (!refresh) return 'invalid';

  try {
    const data = await fetchApiJson('/api/auth/refresh/', {
      method: 'POST',
      body: { refresh },
      _retry: false,
    });
    if (data && data.access) {
      setAuthTokens(data.access, data.refresh || refresh);
      notifyAuthChanged();
      return 'ok';
    }
    return 'invalid';
  } catch (err) {
    const status = err && err.status;
    if (status === 401 || status === 403) {
      const latest = getRefreshToken();
      const latestAccess = getAccessToken();
      if (latest && latest !== refresh && latestAccess) return 'ok';
      return 'invalid';
    }
    return 'unavailable';
  }
}

async function runRefreshWithLock() {
  if (navigator.locks && typeof navigator.locks.request === 'function') {
    return navigator.locks.request('ba-jwt-refresh', refreshAccessTokenOnce);
  }
  return refreshAccessTokenOnce();
}

async function refreshAccessTokenDetailed() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = runRefreshWithLock().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function refreshAccessToken() {
  return (await refreshAccessTokenDetailed()) === 'ok';
}

async function getWebSocketAccessToken() {
  const access = getAccessToken();
  const ttl = accessTokenTtlMs(access);
  if (ttl > 5000) return access;
  const refresh = getRefreshToken();
  if (!refresh) return ttl > 0 ? access : null;

  const outcome = await refreshAccessTokenDetailed();
  const latest = getAccessToken();
  if (accessTokenTtlMs(latest) > 0) return latest;
  if (outcome === 'invalid' && getRefreshToken() === refresh) {
    clearAuthTokens();
    notifyAuthChanged();
  }
  return null;
}

let authKeepAliveId = null;

function startAuthKeepAlive() {
  if (authKeepAliveId != null) return;
  const tick = () => {
    if (!getAccessToken() || !getRefreshToken()) return;
    if (accessTokenTtlMs(getAccessToken()) < 120000) {
      refreshAccessTokenDetailed();
    }
  };
  tick();
  authKeepAliveId = window.setInterval(tick, 60000);
}

function ensureWhiteboardBundle(timeoutMs = 20000) {
  if (window.BervinovWhiteboard?.mount) {
    return Promise.resolve(window.BervinovWhiteboard);
  }
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = () => {
      if (window.BervinovWhiteboard?.mount) {
        resolve(window.BervinovWhiteboard);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('Доска ещё загружается. Обновите страницу.'));
        return;
      }
      window.setTimeout(tick, 40);
    };
    tick();
  });
}

function mediaUrl(path) {
  if (!path || typeof path !== 'string') return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBase();
  return base + (path.startsWith('/') ? path : '/' + path);
}

function lessonImageFileUrl(row) {
  const id = row?.public_id;
  if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id || '')) {
    return mediaUrl(`/api/communication/lesson-images/${id}/file/`);
  }
  return mediaUrl(row?.url);
}

function formatDrfError(data, depth = 0) {
  if (depth > 8) return '…';
  if (data == null || typeof data !== 'object') return null;
  if (typeof data.detail === 'string') return data.detail;
  if (Array.isArray(data.non_field_errors) && data.non_field_errors.length) {
    return data.non_field_errors.join(' ');
  }
  const parts = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === 'detail') continue;
    if (Array.isArray(v)) {
      const flat = v.map((item) => (typeof item === 'string' ? item : JSON.stringify(item)));
      parts.push(`${k}: ${flat.join(' ')}`);
    } else if (v && typeof v === 'object') {
      const inner = formatDrfError(v, depth + 1);
      if (inner) parts.push(`${k}: ${inner}`);
    } else if (typeof v === 'string') parts.push(`${k}: ${v}`);
  }
  return parts.join('; ') || null;
}

async function fetchApiJson(path, opts = {}) {
  const {
    method = 'GET',
    body,
    auth = false,
    headers: extraHeaders = {},
    _retry = true,
    responseType,
    signal,
  } = opts;
  const url = `${getApiBase()}${path.startsWith('/') ? path : '/' + path}`;
  const headers = { ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const t = getAccessToken();
    if (t) headers['Authorization'] = 'Bearer ' + t;
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'omit',
    signal,
  });
  if (res.ok && responseType === 'blob') return res.blob();
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = { _raw: text };
  }
  if (res.status === 401 && auth && _retry && !path.includes('/auth/refresh/')) {
    const outcome = await refreshAccessTokenDetailed();
    if (outcome === 'ok') {
      return fetchApiJson(path, { ...opts, _retry: false });
    }
    if (outcome === 'invalid') {
      clearAuthTokens();
      notifyAuthChanged();
    }
  }
  if (!res.ok) {
    const msg = formatDrfError(data) || res.statusText || 'Ошибка запроса';
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function enrollInCourse(coursePublicId) {
  return fetchApiJson('/api/education/enrollments/', {
    method: 'POST',
    body: { course: coursePublicId },
    auth: true,
  });
}

async function fetchMyEnrollments() {
  if (!getAccessToken()) return [];
  try {
    return await fetchApiJson('/api/education/enrollments/', { auth: true });
  } catch (_) {
    return [];
  }
}

async function fetchCourseProgress(coursePublicId) {
  return fetchApiJson(
    `/api/progress/course/?course_public_id=${encodeURIComponent(coursePublicId)}`,
    { auth: true },
  );
}

function enrollmentsByCourseId(enrollments) {
  const map = {};
  for (const row of enrollments || []) {
    if (row.course_public_id) map[row.course_public_id] = row;
  }
  return map;
}

async function fetchApiForm(path, formData, opts = {}) {
  const {
    method = 'PATCH',
    auth = true,
    headers: extraHeaders = {},
    _retry = true,
  } = opts;
  const url = `${getApiBase()}${path.startsWith('/') ? path : '/' + path}`;
  const headers = { ...extraHeaders };
  if (auth) {
    const t = getAccessToken();
    if (t) headers['Authorization'] = 'Bearer ' + t;
  }
  const res = await fetch(url, {
    method,
    headers,
    body: formData,
    credentials: 'omit',
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = { _raw: text };
  }
  if (res.status === 401 && auth && _retry && !path.includes('/auth/refresh/')) {
    const outcome = await refreshAccessTokenDetailed();
    if (outcome === 'ok') {
      return fetchApiForm(path, formData, { ...opts, _retry: false });
    }
    if (outcome === 'invalid') {
      clearAuthTokens();
      notifyAuthChanged();
    }
  }
  if (!res.ok) {
    const msg = formatDrfError(data) || res.statusText || 'Ошибка запроса';
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function parseJwtPayload(token) {
  try {
    const part = token.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json);
  } catch (_) {
    return {};
  }
}

/** UUID текущего пользователя из access JWT (public_id или user_id после refresh). */
function currentUserPublicId(payloadOrToken) {
  const payload = typeof payloadOrToken === 'string'
    ? parseJwtPayload(payloadOrToken)
    : (payloadOrToken || {});
  return String(payload.public_id || payload.user_id || '');
}

function buildLearnQuery(courseId, moduleId, lessonType, lessonId) {
  if (!courseId || !moduleId || !lessonType || !lessonId) return null;
  return {
    course: courseId,
    module: moduleId,
    lesson: `${lessonType}-${lessonId}`,
  };
}

function buildExamQuery(courseId, examId, stepType, stepId) {
  if (!courseId || !examId) return null;
  const q = { course: courseId, exam: examId };
  if (stepType && stepId) q.step = `${stepType}-${stepId}`;
  return q;
}

const LESSON_KIND_PREFIXES = ['short_answer', 'checkbox', 'theory', 'radio', 'coding'];

function parseLessonParam(param) {
  const raw = String(param || '');
  if (!raw) return { type: null, id: null };
  const type = LESSON_KIND_PREFIXES.find((t) => raw.startsWith(`${t}-`));
  if (!type) return { type: null, id: null };
  const id = raw.slice(type.length + 1);
  return { type, id: id || null };
}

function lessonDetailPath(type, id) {
  if (!type || !id) return null;
  const paths = {
    theory: `/api/content/lessons-theory/${encodeURIComponent(id)}/`,
    radio: `/api/content/lessons-radio/${encodeURIComponent(id)}/`,
    checkbox: `/api/content/lessons-checkbox/${encodeURIComponent(id)}/`,
    short_answer: `/api/content/short-answers/${encodeURIComponent(id)}/`,
    coding: `/api/content/challenges/${encodeURIComponent(id)}/`,
  };
  return paths[type] || null;
}

function classifyLessonLoadError(err, hasToken) {
  if (!hasToken) return 'auth';
  const status = err && err.status;
  if (status === 401) return 'auth';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  return 'network';
}

function appAssetUrl(path) {
  const base = getAppBase();
  const p = path.startsWith('/') ? path : '/' + path;
  return `${base}${p}`;
}

function IllustrationBlock({ src, alt, title, text, actions }) {
  return (
    <div className="text-center py-8 sm:py-14 px-2">
      {src ? (
        <img
          src={src}
          alt={alt || ''}
          className="mx-auto w-full max-w-[280px] sm:max-w-[320px] h-auto select-none pointer-events-none"
        />
      ) : null}
      {title ? <div className="mt-5 text-[18px] font-extrabold text-fg">{title}</div> : null}
      {text ? <p className="mt-2 text-sm text-muted max-w-sm mx-auto leading-relaxed">{text}</p> : null}
      {actions ? (
        <div className="mt-5 flex flex-col sm:flex-row gap-2 justify-center items-center">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

function LessonLoadPlaceholder({ kind, onLogin, onRetry, onCatalog }) {
  const src = appAssetUrl('/img/lesson-unavailable.jpg');
  const btn = 'h-11 px-6 rounded-xl font-semibold';
  if (kind === 'auth') {
    return (
      <IllustrationBlock
        src={src}
        alt="Нужно войти, чтобы открыть урок"
        title="Войдите, чтобы открыть урок"
        text="Текст и задания видны после входа в аккаунт."
        actions={
          <button type="button" onClick={onLogin} className={`btn-grad btn-shimmer text-white ${btn}`}>
            Войти
          </button>
        }
      />
    );
  }
  if (kind === 'forbidden') {
    return (
      <IllustrationBlock
        src={src}
        alt="Нет доступа к уроку"
        title="Нет доступа к этому уроку"
        text="Войдите в свой аккаунт или откройте курс из каталога."
        actions={
          <>
            <button type="button" onClick={onLogin} className={`btn-grad btn-shimmer text-white ${btn}`}>Войти</button>
            <button type="button" onClick={onCatalog} className={`${btn} bg-surface ring-1 ring-control text-fg`}>Каталог</button>
          </>
        }
      />
    );
  }
  if (kind === 'not_found') {
    return (
      <IllustrationBlock
        src={src}
        alt="Урок не найден"
        title="Урок не найден"
        text="Его убрали или ссылка устарела. Откройте курс заново."
        actions={
          <button type="button" onClick={onCatalog} className={`btn-grad btn-shimmer text-white ${btn}`}>
            Каталог курсов
          </button>
        }
      />
    );
  }
  return (
    <IllustrationBlock
      src={src}
      alt="Ошибка загрузки урока"
      title="Нет связи с сервером"
      text="Проверьте интернет и нажмите «Повторить»."
      actions={
        <>
          <button type="button" onClick={onRetry} className={`btn-grad btn-shimmer text-white ${btn}`}>Повторить</button>
          <button type="button" onClick={onCatalog} className={`${btn} bg-surface ring-1 ring-control text-fg`}>Каталог</button>
        </>
      }
    />
  );
}

function openStudentProfile(navigate, userPublicId) {
  if (!userPublicId) return;
  navigate(Routes.PROFILE, { user: userPublicId });
}

async function createConference(guestPublicId) {
  return fetchApiJson('/api/communication/conferences/', {
    method: 'POST',
    body: { guest: guestPublicId },
    auth: true,
  });
}

function openConferenceCall(navigate, conferencePublicId) {
  if (!conferencePublicId) return;
  try {
    const here = `${location.pathname}${location.search}`;
    if (!/\/call(?:\?|$)/.test(here)) {
      sessionStorage.setItem('ba_call_return', here);
    }
  } catch (_) { /* private mode */ }
  navigate(Routes.CALL, { conf: conferencePublicId });
}

function consumeCallReturnPath() {
  try {
    return sessionStorage.getItem('ba_call_return') || '';
  } catch (_) {
    return '';
  }
}

function goAfterCall(navigate) {
  const raw = consumeCallReturnPath();
  try {
    sessionStorage.removeItem('ba_call_return');
  } catch (_) { /* private mode */ }
  try {
    const url = new URL(raw, location.origin);
    const params = Object.fromEntries(url.searchParams.entries());
    if (url.pathname.includes('/learn') && params.course) {
      navigate(window.Routes.LEARN, params);
      return;
    }
    if (url.pathname.includes('/course') && params.id) {
      navigate(window.Routes.COURSE, params);
      return;
    }
  } catch (_) { /* ignore */ }
  navigate(window.Routes.CONFERENCES);
}

function formatCallDuration(seconds) {
  const n = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = n % 60;
  if (h) return `${h} ч ${m} мин`;
  if (m) return `${m} мин ${s} с`;
  return `${s} с`;
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} КБ`;
  return `${(n / (1024 * 1024)).toFixed(1)} МБ`;
}

function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = 'Продолжить',
  cancelLabel = 'Отмена',
  extraLabel,
  danger = false,
  hideCancel = false,
  onConfirm,
  onExtra,
  onCancel,
}) {
  const cancelRef = React.useRef(null);
  React.useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onCancel?.();
    };
    document.addEventListener('keydown', onKey);
    const focusTimer = window.setTimeout(() => {
      (danger ? cancelRef.current : null)?.focus();
    }, 0);
    return () => {
      document.body.style.overflow = prev;
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onCancel, danger]);

  if (!open) return null;
  const tree = (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ba-confirm-title"
    >
      <button type="button" className="absolute inset-0 bg-scrim/[0.72] backdrop-blur-[2px]" aria-label="Закрыть" onClick={onCancel} />
      <div className="relative w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-surface p-6 shadow-glow ring-1 ring-line">
        {danger ? (
          <div className="mb-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-danger text-danger-ink text-lg font-bold" aria-hidden="true">!</div>
        ) : null}
        <div id="ba-confirm-title" className="text-lg font-bold text-fg">{title}</div>
        {body ? <p className="mt-2 text-sm leading-relaxed text-secondary whitespace-pre-wrap">{body}</p> : null}
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {!hideCancel ? (
            <button
              ref={cancelRef}
              type="button"
              onClick={onCancel}
              className="h-11 px-4 rounded-xl text-sm font-semibold ring-1 ring-control bg-surface"
            >
              {cancelLabel}
            </button>
          ) : null}
          {extraLabel ? (
            <button
              type="button"
              onClick={onExtra}
              className="h-11 px-4 rounded-xl text-sm font-semibold ring-1 ring-control text-link bg-info"
            >
              {extraLabel}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onConfirm}
            className={`h-11 px-4 rounded-xl text-sm font-semibold text-white ${
              danger ? 'bg-rose-600 hover:bg-rose-700' : 'btn-grad'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
  if (typeof ReactDOM !== 'undefined' && ReactDOM.createPortal) {
    return ReactDOM.createPortal(tree, document.body);
  }
  return tree;
}

function AppNoticeHost() {
  const [notice, setNotice] = React.useState(null);
  React.useEffect(() => {
    window.showAppNotice = (opts) => {
      const payload = typeof opts === 'string'
        ? { title: 'Сообщение', body: opts }
        : (opts || {});
      setNotice({
        title: payload.title || 'Сообщение',
        body: payload.body || '',
        confirmLabel: payload.confirmLabel || 'Понятно',
      });
    };
    return () => {
      if (window.showAppNotice) delete window.showAppNotice;
    };
  }, []);
  return (
    <ConfirmDialog
      open={!!notice}
      title={notice?.title}
      body={notice?.body}
      confirmLabel={notice?.confirmLabel || 'Понятно'}
      hideCancel
      onConfirm={() => setNotice(null)}
      onCancel={() => setNotice(null)}
    />
  );
}

function notifyUser(title, body) {
  if (typeof window.showAppNotice === 'function') {
    window.showAppNotice({ title, body });
  }
}

const LESSON_BOARD_IMPORT_KEY = 'bervinov.lessonBoardImport';
const BOARD_RETURN_KEY = 'bervinov.boardReturn';
const BOARD_RETURN_ROUTES = new Set([Routes.LEARN, Routes.COURSE, Routes.EXAM, Routes.MENTOR]);

function pageQueryObject() {
  const parsed = parsePathRoute();
  const query = {};
  if (parsed?.params?.forEach) {
    parsed.params.forEach((value, key) => { query[key] = value; });
  }
  return { route: parsed?.path || '', query };
}

function rememberBoardReturn(route, query, title) {
  if (!BOARD_RETURN_ROUTES.has(route)) return;
  try {
    sessionStorage.setItem(BOARD_RETURN_KEY, JSON.stringify({
      route,
      query: query && typeof query === 'object' ? query : {},
      title: String(title || ''),
    }));
  } catch (_) { /* quota */ }
}

function readBoardReturn() {
  try {
    const data = JSON.parse(sessionStorage.getItem(BOARD_RETURN_KEY) || '');
    if (!data || !BOARD_RETURN_ROUTES.has(data.route)) return null;
    return {
      route: data.route,
      query: data.query && typeof data.query === 'object' ? data.query : {},
      title: data.title || '',
    };
  } catch (_) {
    return null;
  }
}

function whiteboardFeatureEnabled() {
  const meta = document.querySelector('meta[name="whiteboard-enabled"]');
  if (!meta) return true;
  return meta.getAttribute('content') !== 'false';
}

function isLessonImageAttachment(row) {
  const ct = String(row?.content_type || '').toLowerCase();
  if (ct.startsWith('image/')) return true;
  const name = String(row?.name || row?.url || '').toLowerCase();
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(name);
}

function consumeLessonBoardImport() {
  try {
    const raw = sessionStorage.getItem(LESSON_BOARD_IMPORT_KEY);
    sessionStorage.removeItem(LESSON_BOARD_IMPORT_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const urls = Array.isArray(data?.urls) ? data.urls.filter(Boolean) : [];
    const conditionHtml = typeof data?.conditionHtml === 'string' ? sanitizeHtml(data.conditionHtml) : '';
    if (!urls.length && !conditionHtml) return null;
    return {
      urls,
      conditionHtml,
      backRoute: data.backRoute || '',
      backQuery: data.backQuery && typeof data.backQuery === 'object' ? data.backQuery : {},
      title: data.title || '',
    };
  } catch (_) {
    return null;
  }
}

function openLessonImagesOnBoard(navigate, { urls, title, conditionHtml = '' } = {}) {
  const list = (urls || []).filter(Boolean);
  if ((!list.length && !conditionHtml) || typeof navigate !== 'function') return;
  const here = pageQueryObject();
  const backRoute = BOARD_RETURN_ROUTES.has(here.route) ? here.route : Routes.LEARN;
  const backQuery = BOARD_RETURN_ROUTES.has(here.route) ? here.query : {};
  rememberBoardReturn(backRoute, backQuery, title || '');
  try {
    sessionStorage.setItem(LESSON_BOARD_IMPORT_KEY, JSON.stringify({
      urls: list.slice(0, 1),
      conditionHtml,
      backRoute,
      backQuery,
      title: title || '',
    }));
  } catch (_) {
    notifyUser('Не удалось перенести на доску', 'Обновите страницу и попробуйте ещё раз.');
    return;
  }
  navigate(Routes.WHITEBOARD);
}

const SHEET_FONT = '"Segoe UI", "Noto Sans", "DejaVu Sans", "Liberation Sans", Arial, sans-serif';

function sheetPlain(value) {
  return String(value || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[a-zA-Z/!][^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildExerciseBoardText({ statement, options, files, tests } = {}) {
  const parts = [];
  const task = sheetPlain(statement);
  if (task) parts.push(task);
  const choices = (Array.isArray(options) ? options : [])
    .map((row) => sheetPlain(row && typeof row === 'object' ? row.text : row))
    .filter(Boolean);
  if (choices.length) {
    parts.push(choices.map((text, index) => `${index + 1}. ${text}`).join('\n'));
  }
  const names = (Array.isArray(files) ? files : [])
    .map((row) => sheetPlain(row && typeof row === 'object' ? (row.name || '') : row))
    .filter(Boolean);
  if (names.length) parts.push(`Файлы к заданию: ${names.join(', ')}.`);
  const cases = [];
  (Array.isArray(tests) ? tests : []).forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    const expected = String(row.expected_output || '');
    if (expected.trim() === '[Скрытый тест]') return;
    const input = sheetPlain(row.input_data);
    const out = sheetPlain(expected);
    if (!input && !out) return;
    cases.push(`Тест ${index + 1}. Вход: ${input || '—'}. Ожидается: ${out || '—'}.`);
  });
  if (cases.length) parts.push(cases.join('\n'));
  return parts.join('\n\n');
}

function wrapCanvasLines(ctx, text, maxWidth) {
  const lines = [];
  const pushLong = (word) => {
    let chunk = '';
    for (const ch of word) {
      const trial = chunk + ch;
      if (ctx.measureText(trial).width > maxWidth && chunk) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = trial;
      }
    }
    return chunk;
  };
  String(text || '').split('\n').forEach((paragraph) => {
    const words = paragraph.split(' ').filter(Boolean);
    if (!words.length) {
      lines.push('');
      return;
    }
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxWidth) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = ctx.measureText(word).width <= maxWidth ? word : pushLong(word);
    }
    if (line) lines.push(line);
  });
  return lines.length ? lines : [''];
}

function sameOriginMediaPath(url) {
  try {
    const parsed = new URL(url, window.location.href);
    if (parsed.origin === window.location.origin) return '';
    return `${parsed.pathname}${parsed.search}`;
  } catch (_) {
    return '';
  }
}

function asImageBlob(blob, url) {
  if (blob && String(blob.type || '').startsWith('image/')) return blob;
  const name = String(url || '').toLowerCase();
  const type = name.endsWith('.svg') ? 'image/svg+xml'
    : name.endsWith('.jpg') || name.endsWith('.jpeg') ? 'image/jpeg'
    : name.endsWith('.webp') ? 'image/webp'
    : name.endsWith('.gif') ? 'image/gif'
    : 'image/png';
  return new Blob([blob], { type });
}

function fetchWithTimeout(url, options, ms) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), ms) : 0;
  return fetch(url, controller ? { ...options, signal: controller.signal } : options)
    .finally(() => clearTimeout(timer));
}

async function fetchImageBlob(url) {
  const pull = async (target, options) => {
    const response = await fetchWithTimeout(target, options, 8000);
    if (!response.ok) throw new Error('image');
    return asImageBlob(await response.blob(), target);
  };
  try {
    return await pull(url, { mode: 'cors', credentials: 'omit' });
  } catch (err) {
    const path = sameOriginMediaPath(url);
    if (!path) throw err;
    return pull(path, { credentials: 'omit' });
  }
}

function isExamCaption(value) {
  const text = String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 80) return false;
  if (/звездочк|дорога есть|дороги нет|длина дороги/.test(text)) return true;
  return /^(схема( дорог)?|таблица( длин)?|как считать дороги|сколько дорог( у каждой буквы)?)$/.test(text);
}

function stripExamSvgText(svgText) {
  if (typeof DOMParser === 'undefined') return svgText;
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || String(svg.tagName || '').toLowerCase() !== 'svg') return svgText;
  let topCut = null;
  let bottomCut = null;
  [...svg.querySelectorAll('text')].forEach((node) => {
    if (!isExamCaption(node.textContent || '')) return;
    const y = parseFloat(node.getAttribute('y') || '');
    node.remove();
    if (!Number.isFinite(y)) return;
    if (y < 80) topCut = topCut == null ? y : Math.max(topCut, y);
    else bottomCut = bottomCut == null ? y : Math.min(bottomCut, y);
  });
  const box = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (box.length === 4 && box[3] > 48) {
    let y0 = box[1];
    let height = box[3];
    if (topCut != null) {
      const nextY = Math.round(topCut + 8);
      if (nextY > y0 && nextY < y0 + height - 48) {
        height -= nextY - y0;
        y0 = nextY;
      }
    }
    if (bottomCut != null) {
      const nextH = Math.round(bottomCut - 10 - y0);
      if (nextH > 48 && nextH < height) height = nextH;
    }
    svg.setAttribute('viewBox', `${box[0]} ${y0} ${box[2]} ${height}`);
    if (svg.getAttribute('height')) svg.setAttribute('height', String(Math.round(height)));
  }
  return new XMLSerializer().serializeToString(svg);
}

async function cleanExamSvgBlob(blob) {
  if (!blob) return blob;
  const sniff = await blob.slice(0, 400).text();
  const looksSvg = /<svg/i.test(sniff) || /svg/i.test(blob.type || '');
  if (!looksSvg) return blob;
  const text = await blob.text();
  if (!/<svg[\s>]/i.test(text)) return blob;
  return new Blob([stripExamSvgText(text)], { type: 'image/svg+xml' });
}

function loadDrawableImage(url) {
  return fetchImageBlob(url).then(cleanExamSvgBlob).then((blob) => new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    const timer = setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('timeout'));
    }, 4000);
    img.onload = () => {
      clearTimeout(timer);
      const w = img.naturalWidth || 520;
      const h = img.naturalHeight || 470;
      URL.revokeObjectURL(objectUrl);
      resolve({ img, w, h });
    };
    img.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      reject(new Error('image'));
    };
    img.src = objectUrl;
  }));
}

function examImageRole(hint) {
  const raw = String(hint || '').toLowerCase().replace(/ё/g, 'е');
  // Имя файла и адрес в хранилище разные: в адресе хеш, а «-exam» живёт в имени.
  const files = raw.split(/[\s/]+/).map((part) => part.split('?')[0].split('#')[0]).filter(Boolean);
  const blob = files.join(' ');
  // Уже один лист: схема и таблица нарисованы вместе.
  if (files.some((name) => /-exam\.[a-z0-9]+$/.test(name))) return 'sheet';
  const scheme = /(?:^|[^a-z])graph(?:[^a-z]|$)|(?:^|[^a-zа-я])(?:схема|граф)(?:[^a-zа-я]|$)/.test(blob);
  const table = /(?:^|[^a-z])table(?:[^a-z]|$)|таблиц/.test(blob);
  if (scheme && table) return 'sheet';
  if (/(^|[^a-z])degrees?(?:[^a-z]|$)|степен|число дорог/.test(blob)) return 'note';
  if (table) return 'table';
  if (scheme) return 'scheme';
  return '';
}

function attachmentHint(row) {
  return `${row?.name || ''} ${row?.caption || ''} ${row?.url || ''} ${row?.alt || ''}`;
}

function combinedExamImages(images) {
  const list = Array.isArray(images) ? images : [];
  return list.filter((row) => examImageRole(attachmentHint(row)) === 'sheet');
}

function pairExamImages(images, hintText) {
  const list = (Array.isArray(images) ? images : []).filter((row) => examImageRole(attachmentHint(row)) !== 'sheet');
  const roles = list.map((row) => examImageRole(attachmentHint(row)));
  const schemeIdx = roles.indexOf('scheme');
  const tableIdx = roles.indexOf('table');
  if (schemeIdx >= 0 && tableIdx >= 0 && schemeIdx !== tableIdx) {
    return { left: list[schemeIdx], right: list[tableIdx] };
  }
  const hint = String(hintText || '').toLowerCase().replace(/ё/g, 'е');
  if (list.length === 2 && /схем/.test(hint) && /таблиц/.test(hint)) {
    return { left: list[0], right: list[1] };
  }
  return null;
}

function hasExamPicture(images, hintText) {
  if (pairExamImages(images, hintText)) return true;
  return combinedExamImages(images).length > 0;
}

function mergeExamSheets(root) {
  if (!root || !root.querySelectorAll) return;
  const imgs = [...root.querySelectorAll('img')];
  const used = new Set();
  imgs.forEach((img, index) => {
    if (used.has(img) || examImageRole(`${img.getAttribute('alt') || ''} ${img.getAttribute('src') || ''}`) !== 'scheme') return;
    let table = null;
    for (let nextIndex = index + 1; nextIndex < imgs.length && nextIndex <= index + 3; nextIndex += 1) {
      const next = imgs[nextIndex];
      const role = examImageRole(`${next.getAttribute('alt') || ''} ${next.getAttribute('src') || ''}`);
      if (role === 'table') {
        table = next;
        break;
      }
      if (role === 'scheme') break;
    }
    if (!table) return;
    used.add(img);
    used.add(table);
    const sheet = document.createElement('figure');
    sheet.className = 'ege-sheet';
    const left = img.cloneNode(true);
    const right = table.cloneNode(true);
    left.classList.add('ege-sheet__draw');
    right.classList.add('ege-sheet__table');
    sheet.append(left, right);
    const schemeFigure = img.closest('figure');
    const anchor = schemeFigure || img;
    anchor.parentNode.insertBefore(sheet, anchor);
    const tableFigure = table.closest('figure');
    img.remove();
    table.remove();
    [schemeFigure, tableFigure].forEach((node) => {
      if (!node || node === sheet) return;
      if (!node.querySelector('img')) node.remove();
    });
  });
}

async function composeExamPicture(leftUrl, rightUrl) {
  const [left, right] = await Promise.all([
    loadDrawableImage(leftUrl),
    loadDrawableImage(rightUrl),
  ]);
  const gap = 28;
  const scale = Math.min(1, 520 / Math.max(left.h, right.h, 1));
  const lw = Math.max(1, Math.round(left.w * scale));
  const lh = Math.max(1, Math.round(left.h * scale));
  const rw = Math.max(1, Math.round(right.w * scale));
  const rh = Math.max(1, Math.round(right.h * scale));
  const height = Math.max(lh, rh);
  const canvas = document.createElement('canvas');
  canvas.width = lw + gap + rw;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(left.img, 0, Math.round((height - lh) / 2), lw, lh);
  ctx.drawImage(right.img, lw + gap, Math.round((height - rh) / 2), rw, rh);
  const blob = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 4000);
    canvas.toBlob((result) => {
      clearTimeout(timer);
      if (!result) reject(new Error('empty'));
      else resolve(result);
    }, 'image/png');
  });
  return URL.createObjectURL(blob);
}

function ExamSheetPicture({ left, right, alt, onZoom }) {
  const [src, setSrc] = React.useState('');
  React.useEffect(() => {
    let cancel = false;
    let objectUrl = '';
    composeExamPicture(left, right).then((url) => {
      if (cancel || !url) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      objectUrl = url;
      setSrc(url);
    }).catch(() => {});
    return () => {
      cancel = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [left, right]);
  const label = alt || 'Схема слева, таблица справа';
  return (
    <figure className="ege-sheet">
      <button
        type="button"
        className="ege-sheet__open"
        onClick={() => onZoom?.(src || left, label)}
      >
        {src ? (
          <img src={src} alt={label} className="ege-sheet__picture" />
        ) : (
          <>
            <img src={left} alt="" className="ege-sheet__draw" />
            <img src={right} alt={label} className="ege-sheet__table" />
          </>
        )}
      </button>
    </figure>
  );
}

function ExamSinglePicture({ src, alt, onZoom }) {
  if (!src) return null;
  const label = alt || 'Схема слева, таблица справа';
  return (
    <figure className="ege-sheet">
      <button type="button" className="ege-sheet__open" onClick={() => onZoom?.(src, label)}>
        <img src={src} alt={label} className="ege-sheet__picture" />
      </button>
    </figure>
  );
}

function mediaObjectPath(url) {
  try {
    return new URL(url, window.location.href).pathname;
  } catch (_) {
    return '';
  }
}

function refreshLessonImageUrls(root, attachments) {
  if (!root || !root.querySelectorAll) return;
  const fresh = new Map();
  (attachments || []).forEach((row) => {
    const path = mediaObjectPath(row?.url);
    const href = mediaUrl(row?.url) || row?.url || '';
    if (path && href) fresh.set(path, href);
  });
  root.querySelectorAll('img').forEach((img) => {
    const href = fresh.get(mediaObjectPath(img.getAttribute('src') || ''));
    if (href) img.setAttribute('src', href);
  });
}

function markExamSheetImages(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('img').forEach((img) => {
    if (img.classList.contains('ege-sheet__draw') || img.classList.contains('ege-sheet__table')) return;
    const role = examImageRole(`${img.getAttribute('alt') || ''} ${img.getAttribute('src') || ''}`);
    if (role !== 'sheet') return;
    img.classList.add('ege-sheet__picture');
    const figure = img.closest('figure');
    if (figure) figure.classList.add('ege-sheet');
  });
}

function fitSheetImage(img, maxW) {
  const scale = img.w > maxW ? maxW / img.w : 1;
  return {
    img: img.img,
    dw: Math.max(80, Math.round(img.w * scale)),
    dh: Math.max(60, Math.round(img.h * scale)),
  };
}

function layoutSheetImages(images, contentW) {
  const gap = 28;
  if (images.length >= 2) {
    const slot = Math.floor((contentW - gap) / 2);
    const fitted = images.slice(0, 2).map((img) => fitSheetImage(img, slot));
    const rowH = Math.max(fitted[0].dh, fitted[1].dh);
    const rest = images.slice(2).map((img) => fitSheetImage(img, contentW));
    const restH = rest.reduce((sum, img) => sum + gap + img.dh, 0);
    if (rowH <= 900) {
      return { row: true, items: fitted, rest, rowH, height: rowH + restH, gap };
    }
  }
  const stacked = images.map((img) => fitSheetImage(img, contentW));
  const height = stacked.reduce((sum, img, index) => sum + img.dh + (index ? gap : 0), 0);
  return { row: false, items: stacked, rest: [], rowH: 0, height, gap };
}

async function composeTaskSheetBlob({ statement, imageUrls, textOnly = false } = {}) {
  const text = sheetPlain(statement);
  const urls = textOnly ? [] : (imageUrls || []).filter(Boolean);
  if ((!text && !urls.length) || typeof document === 'undefined') return null;
  const loaded = urls.length
    ? await Promise.all(urls.map((url) => withTimeout(loadDrawableImage(url), 16000)))
    : [];
  const images = loaded.filter(Boolean);
  if (urls.length && images.length !== urls.length) throw new Error('images');
  const cssW = 1240;
  const pad = 36;
  const contentW = cssW - pad * 2;
  const measure = document.createElement('canvas').getContext('2d');
  measure.font = `22px ${SHEET_FONT}`;
  let bodyLines = text ? wrapCanvasLines(measure, text, contentW) : [];
  if (bodyLines.length > 160) {
    bodyLines = bodyLines.slice(0, 160);
    bodyLines.push('Дальше текст остаётся на странице урока.');
  }
  const layout = images.length
    ? layoutSheetImages(images, contentW)
    : { row: false, items: [], rest: [], rowH: 0, height: 0, gap: 0 };
  const bodyH = bodyLines.length * 32;
  const gapAfterText = bodyLines.length && images.length ? 24 : 0;
  const cssH = Math.max(80, pad + bodyH + gapAfterText + layout.height + pad);
  const pixel = cssH > 7000 ? 1 : 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(cssW * pixel);
  canvas.height = Math.round(cssH * pixel);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(pixel, 0, 0, pixel, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cssW, cssH);
  ctx.textBaseline = 'top';
  let y = pad;
  ctx.fillStyle = '#1f2937';
  ctx.font = `22px ${SHEET_FONT}`;
  for (const line of bodyLines) {
    ctx.fillText(line, pad, y);
    y += 32;
  }
  y += gapAfterText;
  const paint = (item, x, iy) => ctx.drawImage(item.img, x, iy, item.dw, item.dh);
  if (layout.row) {
    let x = pad;
    for (const item of layout.items) {
      paint(item, x, y + Math.round((layout.rowH - item.dh) / 2));
      x += item.dw + layout.gap;
    }
    y += layout.rowH + (layout.rest.length ? layout.gap : 0);
    for (const item of layout.rest) {
      paint(item, pad, y);
      y += item.dh + layout.gap;
    }
  } else {
    layout.items.forEach((item, index) => {
      paint(item, pad, y);
      y += item.dh + (index < layout.items.length - 1 ? layout.gap : 0);
    });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 4000);
    canvas.toBlob((blob) => {
      clearTimeout(timer);
      if (!blob) reject(new Error('empty'));
      else resolve(blob);
    }, 'image/png');
  });
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    Promise.resolve(promise).then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function orderTaskImages(images) {
  const rank = (row) => {
    const role = examImageRole(attachmentHint(row));
    if (role === 'scheme') return 0;
    if (role === 'sheet') return 1;
    if (role === 'table') return 2;
    if (role === 'note') return 3;
    return 4;
  };
  return (Array.isArray(images) ? [...images] : []).sort((a, b) => rank(a) - rank(b));
}

async function openTaskSheetOnBoard(navigate, { urls, title, statement, conditionHtml = '' } = {}) {
  const list = (urls || []).filter(Boolean);
  const text = sheetPlain(statement);
  if ((!list.length && !text && !conditionHtml) || typeof navigate !== 'function') return;
  if (list.length <= 1 && !text) {
    openLessonImagesOnBoard(navigate, { urls: list, title, conditionHtml });
    return;
  }
  const blob = await withTimeout(
    composeTaskSheetBlob({ statement: text, imageUrls: list }),
    20000,
  );
  if (!blob) throw new Error('empty');
  const file = new File([blob], 'zadanie.png', { type: 'image/png' });
  const data = await withTimeout(uploadBoardAsset(file), 20000);
  const url = mediaUrl(data?.url) || data?.url || '';
  if (!url) throw new Error('no url');
  openLessonImagesOnBoard(navigate, { urls: [url], title, conditionHtml });
}

function safeFileName(name) {
  const base = String(name || 'data.txt').split(/[/\\]/).pop() || 'data.txt';
  return base.replace(/[^\w.\- ()а-яА-ЯёЁ]/g, '_') || 'data.txt';
}

async function readAttachmentText(row) {
  const href = mediaUrl(row?.url) || row?.url || '';
  if (!href) throw new Error('У файла нет адреса');
  const response = await fetch(href);
  if (!response.ok) throw new Error('Файл не открылся');
  return response.text();
}

async function downloadLessonFile(row) {
  const href = mediaUrl(row?.url) || row?.url || '';
  const name = safeFileName(row?.name || 'файл');
  if (!href) {
    notifyUser('Скачать не получилось', 'У файла нет адреса.');
    return;
  }
  try {
    const response = await fetch(href);
    if (!response.ok) throw new Error('bad');
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (_) {
    notifyUser('Скачать не получилось', 'Файл не открылся. Обновите страницу и попробуйте ещё раз.');
  }
}

async function openAttachmentInPlayground(row, navigate, lessonId) {
  if (!window.openPlaygroundWithCode) {
    notifyUser('Интерпретатор не открылся', 'Обновите страницу и попробуйте ещё раз.');
    return;
  }
  try {
    const text = await readAttachmentText(row);
    const name = safeFileName(row?.name || 'data.txt');
    const code = [
      `# Файл «${name}» уже лежит рядом с программой.`,
      `s = open(${JSON.stringify(name)}, encoding="utf-8").read().strip()`,
      '',
      '# Дальше пишите решение. В конце печатайте ответ.',
      'print(len(s))',
    ].join('\n');
    window.openPlaygroundWithCode(navigate, code, '', { name, text }, lessonId || '');
  } catch (_) {
    notifyUser('Файл не открылся', 'Не удалось прочитать текст. Скачайте файл и добавьте его в интерпретаторе кнопкой «Добавить txt».');
  }
}

function LessonImageZoom({ src, alt, onClose }) {
  React.useEffect(() => {
    if (!src) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [src, onClose]);
  if (!src) return null;
  const tree = (
    <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Схема крупно">
      <button type="button" className="absolute inset-0 bg-scrim/[0.72]" aria-label="Закрыть" onClick={onClose} />
      <img src={src} alt={alt || 'Схема'} className="relative max-w-[96vw] max-h-[92vh] w-auto h-auto object-contain rounded-xl bg-surface shadow-glow" />
    </div>
  );
  if (typeof ReactDOM !== 'undefined' && ReactDOM.createPortal) {
    return ReactDOM.createPortal(tree, document.body);
  }
  return tree;
}

function ExamTruthTable({ table }) {
  return (
    <div className="ege-truth-table-wrap">
      <table className="ege-truth-table" aria-label="Фрагмент таблицы истинности">
        <thead>
          <tr>{table.headers.map((value, index) => (
            <th key={index} scope="col" aria-label={value || `Столбец ${index + 1}`}>{value}</th>
          ))}</tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>{row.map((value, index) => <td key={index}>{value}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function renderExamTruthQuestion(statement) {
  const match = String(statement || '').trim().match(
    /^Функция\s+([^\n]+?)\.\s*Во фрагменте везде F\s*=\s*([01])\.\s*Строки:\s*([^.]+)\.\s*(.*)$/is,
  );
  if (!match) return null;
  const [, formula, result, fragment, instruction] = match;
  const rows = fragment.split(';').map((row) => row.split(',').map((cell) => cell.trim().toLowerCase()));
  if (rows.length !== 3 || rows.some((row) => row.length !== 4
    || row.some((cell) => !['0', '1', 'пусто', ''].includes(cell)))) return null;
  const table = {
    headers: ['', '', '', '', 'F'],
    rows: rows.map((row) => [...row.map((cell) => cell === 'пусто' ? '' : cell), result]),
  };
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-secondary">
      <p>Дана логическая функция от четырёх переменных.</p>
      <p className="ege-truth-formula">F = {formula}</p>
      <p>В таблице приведён фрагмент из трёх различных строк. Столбцы переменных не подписаны.</p>
      <ExamTruthTable table={table} />
      <p>Определите порядок переменных в столбцах. {instruction}</p>
    </div>
  );
}

function LessonAttachments({ items, navigate, lessonTitle, lessonId, hideImages, statement, options, tests, plain }) {
  const [zoom, setZoom] = React.useState(null);
  const [fileBusy, setFileBusy] = React.useState('');
  const [sheetBusy, setSheetBusy] = React.useState(false);
  const list = Array.isArray(items) ? items : [];
  const images = hideImages ? [] : list.filter(isLessonImageAttachment);
  const files = list.filter((row) => !isLessonImageAttachment(row));
  if (!images.length && !files.length) return null;
  const loggedIn = !!getAccessToken();
  const canBoard = loggedIn && whiteboardFeatureEnabled() && images.length > 0 && typeof navigate === 'function';
  const statementText = buildExerciseBoardText({ statement, options, tests });
  const tables = images.filter((row) => row.truth_table);
  const pictures = images.filter((row) => !row.truth_table);
  const sheets = combinedExamImages(pictures);
  const halves = pictures.filter((row) => !sheets.includes(row));
  const pair = pairExamImages(halves, statement);
  const pairedAside = pair ? halves.filter((row) => row !== pair.left && row !== pair.right) : halves;
  const imageHref = (row) => mediaUrl(row?.url) || row?.url || '';
  const sendToBoard = async () => {
    const urls = orderTaskImages(images).map(lessonImageFileUrl).filter(Boolean);
    if (!urls.length) {
      notifyUser('Схема не открылась', 'У картинки нет адреса, поэтому доска не получила задание.');
      return;
    }
    setSheetBusy(true);
    try {
      await openTaskSheetOnBoard(navigate, {
        urls,
        title: lessonTitle,
        statement: statementText,
      });
    } catch (_) {
      notifyUser('Доска не открылась', 'Не удалось собрать задание в одну картинку.');
    } finally {
      setSheetBusy(false);
    }
  };

  return (
    <div className="mt-5 space-y-4">
      {images.length > 0 && (
        <div className={plain || !pictures.length ? 'mt-4' : 'rounded-2xl ring-1 ring-line bg-surface p-3 sm:p-4'}>
          {!plain && pictures.length > 0 && (
            <div className="text-xs font-semibold uppercase tracking-widest text-muted mb-3">
              Схема к заданию
            </div>
          )}
          <div className="space-y-3">
            {tables.map((row) => <ExamTruthTable key={row.public_id} table={row.truth_table} />)}
            {sheets.map((row) => (
              <ExamSinglePicture
                key={row.public_id || row.name}
                src={imageHref(row)}
                alt="Схема слева, таблица справа"
                onZoom={(src, alt) => src && setZoom({ src, alt: alt || 'Схема и таблица' })}
              />
            ))}
            {pair ? (
              <ExamSheetPicture
                left={imageHref(pair.left)}
                right={imageHref(pair.right)}
                alt="Схема слева, таблица справа"
                onZoom={(src, alt) => src && setZoom({ src, alt: alt || 'Схема и таблица' })}
              />
            ) : null}
            {pairedAside.map((row) => {
              const href = mediaUrl(row.url) || row.url || '';
              return (
                <figure key={row.public_id || row.name} className="flex justify-center overflow-hidden rounded-xl ring-1 ring-line bg-[#fafafa] p-2">
                  <button type="button" className="block max-w-full" onClick={() => href && setZoom({ src: href, alt: row.name || 'Схема задания' })}>
                    <img
                      src={href}
                      alt={row.name || 'Схема задания'}
                      className="max-w-full w-auto h-auto max-h-[min(46vh,420px)] object-contain bg-surface cursor-zoom-in rounded-lg"
                    />
                  </button>
                </figure>
              );
            })}
          </div>
          {canBoard && (
            <button
              type="button"
              disabled={sheetBusy}
              onClick={sendToBoard}
              title="На личную доску"
              className="mt-3 min-h-11 w-full sm:w-auto px-4 rounded-xl text-sm font-semibold text-link bg-info ring-1 ring-control hover:bg-info-strong disabled:opacity-60"
            >
              {sheetBusy ? 'Собираем…' : 'На личную доску'}
            </button>
          )}
          {!loggedIn && images.length > 0 && whiteboardFeatureEnabled() && (
            <p className="mt-2 text-[12px] text-muted">
              Войдите, чтобы рисовать на личной доске.
            </p>
          )}
        </div>
      )}
      {zoom ? <LessonImageZoom src={zoom.src} alt={zoom.alt} onClose={() => setZoom(null)} /> : null}
      {files.length > 0 && (
        <div className="rounded-2xl ring-1 ring-line bg-surface p-3 sm:p-4">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-muted mb-2">
            Файлы к заданию
          </div>
          <ul className="space-y-2">
            {files.map((row) => {
              const name = row.name || 'Файл';
              const ext = (name.split('.').pop() || 'файл').slice(0, 4).toUpperCase();
              const isText = /\.(txt|csv|md)$/i.test(name);
              const busy = fileBusy === (row.public_id || name);
              return (
                <li key={row.public_id || name} className="flex flex-col gap-2 rounded-xl bg-paper px-3 py-2.5 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-surface text-[10px] font-bold text-muted ring-1 ring-line">
                      {ext}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-semibold text-fg">{name}</span>
                      <span className="block text-[11px] text-muted">{formatFileSize(row.size)}</span>
                    </span>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => downloadLessonFile(row)}
                      className="h-9 px-3 rounded-lg text-[12px] font-semibold text-fg bg-surface ring-1 ring-control hover:bg-info"
                    >
                      Скачать
                    </button>
                    {isText && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setFileBusy(row.public_id || name);
                          try {
                            await openAttachmentInPlayground(row, navigate, lessonId);
                          } finally {
                            setFileBusy('');
                          }
                        }}
                        className="h-9 px-3 rounded-lg text-[12px] font-semibold text-info-ink bg-info ring-1 ring-control hover:bg-info-strong disabled:opacity-50"
                      >
                        {busy ? 'Открываем…' : 'В интерпретатор'}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

async function fetchConferenceWhiteboard(conferencePublicId) {
  return fetchApiJson(
    `/api/communication/conferences/${encodeURIComponent(conferencePublicId)}/whiteboard/`,
    { auth: true },
  );
}

async function fetchConferenceLessonSummary(conferencePublicId) {
  return fetchApiJson(
    `/api/communication/conferences/${encodeURIComponent(conferencePublicId)}/lesson-summary/`,
    { auth: true },
  );
}

async function uploadBoardAsset(file) {
  const form = new FormData();
  form.append('file', file);
  return fetchApiForm('/api/communication/board-assets/', form, {
    method: 'POST',
    auth: true,
  });
}

function saveUserBoardSnapshot(ownerPublicId) {
  if (!ownerPublicId || !window.BervinovWhiteboard?.exportSnapshotJson) {
    return Promise.resolve(false);
  }
  let snapshot;
  try {
    snapshot = window.BervinovWhiteboard.exportSnapshotJson();
  } catch (_) {
    return Promise.resolve(false);
  }
  if (!snapshot || typeof snapshot !== 'object') return Promise.resolve(false);
  return fetchApiJson(
    `/api/communication/whiteboard/users/${encodeURIComponent(ownerPublicId)}/snapshot/`,
    { method: 'PUT', auth: true, body: { snapshot } },
  ).then(() => true).catch(() => false);
}

function LessonSummaryModal({ conferenceId, title, initial, onClose }) {
  const [loading, setLoading] = React.useState(!initial);
  const [error, setError] = React.useState('');
  const [summary, setSummary] = React.useState(initial || null);

  React.useEffect(() => {
    if (!conferenceId) return undefined;
    if (initial?.status === 'ready' && initial?.summary_md) {
      setSummary(initial);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    let tries = 0;
    const poll = async () => {
      try {
        const data = await fetchConferenceLessonSummary(conferenceId);
        if (cancelled) return;
        setSummary(data);
        setError('');
        if (data.status === 'pending' && tries < 40) {
          tries += 1;
          setTimeout(poll, 3000);
          return;
        }
        setLoading(false);
      } catch (e) {
        if (!cancelled) {
          setError(e.message || 'Конспект ещё не готов');
          setLoading(false);
        }
      }
    };
    setLoading(true);
    poll();
    return () => { cancelled = true; };
  }, [conferenceId, initial]);

  React.useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const text = summary?.summary_md || '';
  const pending = summary?.status === 'pending';
  const failed = summary?.status === 'failed';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8"
      role="dialog" aria-modal="true" aria-label="Конспект урока">
      <button type="button" aria-label="Закрыть" onClick={onClose}
        className="absolute inset-0 bg-ink/55 dialog-scrim backdrop-blur-sm"/>
      <div className="relative w-full max-w-2xl max-h-[90vh] bg-surface rounded-2xl shadow-glow ring-1 ring-line overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
          <div>
            <div className="font-bold text-lg">Конспект урока</div>
            {title && <div className="text-sm text-muted mt-0.5">{title}</div>}
          </div>
          <button type="button" onClick={onClose}
            className="w-10 h-10 rounded-xl ring-1 ring-control hover:bg-hover flex items-center justify-center">
            <I.X className="w-5 h-5"/>
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto p-5 sm:p-6 text-sm text-secondary whitespace-pre-wrap">
          {loading && <div className="py-12 text-center text-muted">Готовим конспект…</div>}
          {!loading && error && (
            <div className="py-12 text-center text-danger-ink">{error}</div>
          )}
          {!loading && !error && pending && (
            <div className="py-12 text-center text-muted">Ещё обрабатываем аудио…</div>
          )}
          {!loading && !error && failed && (
            <div className="py-12 text-center text-danger-ink">
              {summary?.error_message || 'Не удалось сделать конспект'}
            </div>
          )}
          {!loading && !error && text && (
            <div>{text}</div>
          )}
        </div>
        {!loading && text && (
          <div className="px-5 py-4 border-t border-line flex justify-end">
            <button
              type="button"
              className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold"
              onClick={() => {
                try {
                  navigator.clipboard?.writeText(text);
                } catch (_) { /* ignore */ }
              }}
            >
              Скопировать
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function WhiteboardPreviewModal({ conferenceId, title, onClose }) {
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [board, setBoard] = React.useState(null);

  React.useEffect(() => {
    if (!conferenceId) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await fetchConferenceWhiteboard(conferenceId);
        if (!cancelled) setBoard(data);
      } catch (e) {
        if (!cancelled) setError(e.message || 'Не удалось загрузить снимок');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [conferenceId]);

  React.useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8"
      role="dialog" aria-modal="true" aria-label="Снимок доски">
      <button type="button" aria-label="Закрыть" onClick={onClose}
        className="absolute inset-0 bg-ink/55 dialog-scrim backdrop-blur-sm"/>
      <div className="relative w-full max-w-5xl max-h-[90vh] bg-surface rounded-2xl shadow-glow ring-1 ring-line overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3">
          <div>
            <div className="font-bold text-lg">Снимок доски</div>
            {title && <div className="text-sm text-muted mt-0.5">{title}</div>}
          </div>
          <button type="button" aria-label="Закрыть снимок" onClick={onClose}
            className="w-10 h-10 rounded-xl ring-1 ring-control hover:bg-hover flex items-center justify-center">
            <I.X className="w-5 h-5"/>
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto bg-paper p-4 sm:p-6">
          {loading && <div className="py-16 text-center text-sm text-muted">Загрузка…</div>}
          {!loading && error && (
            <div className="py-16 text-center text-sm text-danger-ink">{error}</div>
          )}
          {!loading && !error && !board?.image_url && (
            <div className="py-16 text-center text-sm text-muted">Снимок ещё не сохранён</div>
          )}
          {!loading && !error && board?.image_url && (
            <img src={board.image_url} alt="Снимок доски"
              className="w-full h-auto rounded-xl ring-1 ring-line bg-white"/>
          )}
        </div>
        {!loading && !error && board?.image_url && (
          <div className="px-5 py-4 border-t border-line flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-muted">
              {board.exported_at
                ? `Сохранено ${new Date(board.exported_at).toLocaleString('ru-RU')}`
                : ''}
            </div>
            <a href={board.image_url} download target="_blank" rel="noopener noreferrer"
              className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold inline-flex items-center">
              Скачать PNG
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

async function fetchNotifications(unreadOnly = true) {
  const qs = unreadOnly ? '?unread=1' : '';
  return fetchApiJson(`/api/communication/notifications/${qs}`, { auth: true });
}

function notifyAuthChanged() {
  window.dispatchEvent(new CustomEvent('auth-changed'));
}

function VideoExplanation({ video, title }) {
  if (!video || !video.embed_url) return null;
  const label = title || 'Видео-объяснение';
  const isFile = video.kind === 'file';
  return (
    <div className="mt-6">
      <div className="text-xs font-semibold uppercase tracking-widest text-muted mb-2 flex items-center gap-2">
        <I.Play className="w-3.5 h-3.5"/>
        {label}
      </div>
      <div className="rounded-2xl overflow-hidden ring-1 ring-line bg-black aspect-video shadow-soft">
        {isFile ? (
          <video controls className="w-full h-full bg-black" src={video.embed_url} />
        ) : (
          <iframe
            src={video.embed_url}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            title={label}
          />
        )}
      </div>
    </div>
  );
}

const SOLUTION_FAIL_THRESHOLD = 3;

function LessonInstructorNote({ text }) {
  const clean = dropStudentCoaching(text || '');
  if (!clean) return null;
  return (
    <div className="mt-5 p-4 rounded-xl bg-info border border-line">
      <div className="text-[11px] font-semibold uppercase tracking-widest text-link mb-2">
        Заметка преподавателя
      </div>
      <p className="text-[14px] text-secondary leading-relaxed whitespace-pre-wrap">{clean}</p>
    </div>
  );
}

function formatCommentDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (_) {
    return '';
  }
}

function pluralErrors(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'ошибка';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'ошибки';
  return 'ошибок';
}

function scrollToLessonReferenceSolution() {
  document.getElementById('lesson-reference-solution')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function ReferenceSolutionContent({ referenceSolution, navigate, lessonId }) {
  const hostRef = React.useRef(null);
  const solutionText = dropStudentCoaching(referenceSolution?.text || '');
  React.useLayoutEffect(() => {
    if (hostRef.current && window.enhancePythonBlocks) {
      window.enhancePythonBlocks(hostRef.current, navigate, lessonId || '');
    }
  }, [solutionText, navigate, lessonId]);
  const hasText = !!(referenceSolution && referenceSolution.text);
  const hasAnswer = referenceSolution?.answer != null;
  const hasVideoContent = !!(referenceSolution && (referenceSolution.video || referenceSolution.has_video || referenceSolution.video_requires_pro));
  if (!referenceSolution || (!hasText && !hasAnswer && !hasVideoContent)) {
    return (
      <p className="text-[13px] text-muted text-center py-2">
        Материал эталонного решения ещё не добавлен.
      </p>
    );
  }
  return (
    <>
      {hasAnswer && <p className="mb-3 text-sm font-semibold whitespace-pre-wrap break-words">Ответ: {referenceSolution.answer}</p>}
      {referenceSolution.video ? (
        <VideoExplanation video={referenceSolution.video} title="Видео-разбор"/>
      ) : referenceSolution.video_requires_pro ? (
        <div className={`rounded-xl ring-1 ring-line bg-warning p-4 ${hasText ? 'mb-6' : ''}`}>
          <div className="flex items-start gap-3">
            <I.Play className="w-5 h-5 text-warning-ink shrink-0 mt-0.5"/>
            <div>
              <p className="text-[14px] font-semibold text-fg">Видео-разбор — в тарифе Про</p>
              <p className="text-[12px] text-muted mt-1 leading-relaxed">
                Текст эталона доступен всем. Видео с объяснением открывается по тарифу Про.
              </p>
            </div>
          </div>
        </div>
      ) : null}
      {hasText && (
        <div
          ref={hostRef}
          className={`theory-content text-secondary ${referenceSolution.video || referenceSolution.video_requires_pro ? 'mt-6' : ''}`}
          dangerouslySetInnerHTML={{ __html: renderTaskSolutionHtml(solutionText) }}
        />
      )}
    </>
  );
}

function InlineReferenceSolution({ referenceSolution, unlocked, loggedIn, onLogin, wrongAttempts, sessionFails, compact, navigate, lessonId }) {
  const fails = (wrongAttempts || 0) + (sessionFails || 0);
  const remaining = Math.max(0, SOLUTION_FAIL_THRESHOLD - fails);

  if (compact) {
    return (
      <div id="lesson-reference-solution" className="exam-solution">
        <h3>Эталонное решение</h3>
        {unlocked && loggedIn ? (
          <ReferenceSolutionContent referenceSolution={referenceSolution} navigate={navigate} lessonId={lessonId} />
        ) : (
          <p>
            {!unlocked
              ? `Откроется после правильного ответа${remaining > 0 ? ` или ещё ${remaining} ${pluralErrors(remaining)}` : ''}.`
              : 'Войдите, чтобы посмотреть разбор.'}
          </p>
        )}
      </div>
    );
  }

  if (unlocked && loggedIn) {
    return (
      <div id="lesson-reference-solution" className="rounded-2xl ring-1 ring-line bg-surface p-5 shadow-soft">
        <div className="flex items-center gap-2 mb-4">
          <I.Play className="w-4 h-4 text-link"/>
          <h3 className="text-[14px] font-bold text-fg">Эталонное решение</h3>
        </div>
        <ReferenceSolutionContent referenceSolution={referenceSolution} navigate={navigate} lessonId={lessonId} />
      </div>
    );
  }

  return (
    <div id="lesson-reference-solution" className="relative rounded-2xl overflow-hidden ring-1 ring-line bg-surface">
      <div className="p-5 blur-md select-none pointer-events-none opacity-70" aria-hidden="true">
        <div className="aspect-video bg-gradient-to-br from-info to-info rounded-xl mb-4 flex items-center justify-center">
          <div className="w-14 h-14 rounded-full bg-surface flex items-center justify-center">
            <I.Play className="w-6 h-6 text-link"/>
          </div>
        </div>
        <div className="space-y-2">
          <div className="h-3 bg-hover rounded-full w-full"/>
          <div className="h-3 bg-hover rounded-full w-4/5"/>
          <pre className="mt-3 p-3 rounded-lg bg-hover text-[11px] font-mono text-muted leading-relaxed">{`def solve():\n    return answer`}</pre>
        </div>
      </div>
      <div className="absolute inset-0 flex items-center justify-center bg-surface backdrop-blur-[2px]">
        <div className="text-center px-6 py-4 max-w-sm">
          {!unlocked ? (
            <>
              <div className="text-2xl mb-2 opacity-80">🔒</div>
              <p className="text-[14px] font-semibold text-secondary">Эталонное решение</p>
              <p className="text-[12px] text-muted mt-2 leading-relaxed">
                Откроется после правильного ответа
                {remaining > 0 && (
                  <> или ещё {remaining} {pluralErrors(remaining)} ({fails} из {SOLUTION_FAIL_THRESHOLD})</>
                )}
              </p>
            </>
          ) : (
            <>
              <p className="text-[14px] font-semibold text-link">Разбор доступен</p>
              <p className="text-[12px] text-muted mt-1 mb-3">Войдите, чтобы посмотреть</p>
              {onLogin && (
                <button type="button" onClick={onLogin}
                  className="h-10 px-5 rounded-xl btn-grad text-white text-sm font-semibold">
                  Войти
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function LessonCommentsBlock({ lessonKind, lessonId, onLogin, className }) {
  const loggedIn = !!getAccessToken();
  const [items, setItems] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [text, setText] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState('');

  const load = React.useCallback(() => {
    if (!lessonKind || !lessonId) return Promise.resolve();
    setLoading(true);
    const qs = `?lesson_kind=${encodeURIComponent(lessonKind)}&lesson=${encodeURIComponent(lessonId)}`;
    return window.fetchApiJson(`/api/progress/lesson-comments/${qs}`)
      .then((data) => {
        setItems(Array.isArray(data) ? data : (data?.results || []));
      })
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [lessonKind, lessonId]);

  React.useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    const body = (text || '').trim();
    if (!body || submitting) return;
    if (!loggedIn) {
      onLogin?.();
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const created = await window.fetchApiJson('/api/progress/lesson-comments/', {
        method: 'POST',
        body: {
          lesson_kind: lessonKind,
          lesson_public_id: lessonId,
          body,
        },
        auth: true,
      });
      setItems((prev) => [...prev, created]);
      setText('');
    } catch (e) {
      setError(e.message || 'Не удалось отправить комментарий');
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async (publicId) => {
    if (!loggedIn || !publicId) return;
    try {
      await window.fetchApiJson(
        `/api/progress/lesson-comments/${encodeURIComponent(publicId)}/`,
        { method: 'DELETE', auth: true },
      );
      setItems((prev) => prev.filter((c) => c.public_id !== publicId));
    } catch (e) {
      setError(e.message || 'Не удалось удалить комментарий');
    }
  };

  return (
    <div className={className || 'mt-12 pt-8 border-t border-line'}>
      <div className="flex items-center gap-2 mb-5">
        <I.Chat className="w-4 h-4 text-muted"/>
        <h2 className="text-[15px] font-bold text-fg">Обсуждение</h2>
        <span className="text-[11px] text-muted">{items.length}</span>
      </div>

      {loading ? (
        <p className="text-sm text-muted">Загружаем комментарии…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted mb-5">Пока нет комментариев. Будьте первым!</p>
      ) : (
        <div className="space-y-4 mb-6">
          {items.map((c) => (
            <div key={c.public_id} className="flex gap-3">
              <div className="w-9 h-9 rounded-full bg-info shrink-0 overflow-hidden flex items-center justify-center text-sm font-bold text-link">
                {c.author?.avatar ? (
                  <img src={c.author.avatar} alt="" className="w-full h-full object-cover"/>
                ) : (
                  (c.author?.display_name || '?').slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[13px] font-semibold text-fg">
                    {c.author?.display_name || 'Пользователь'}
                  </span>
                  <span className="text-[11px] text-muted">{formatCommentDate(c.created_at)}</span>
                  {c.is_mine && (
                    <button type="button" onClick={() => remove(c.public_id)}
                      className="text-[11px] text-danger-ink hover:text-danger-ink ml-auto">
                      Удалить
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[14px] text-secondary leading-relaxed whitespace-pre-wrap">{c.body}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {loggedIn ? (
        <div className="rounded-2xl ring-1 ring-line bg-surface p-4 shadow-soft">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={4000}
            placeholder="Напишите комментарий…"
            className="w-full resize-y text-[14px] text-secondary placeholder:text-muted focus:outline-none"
          />
          {error && <p className="mt-2 text-sm text-danger-ink">{error}</p>}
          <div className="mt-3 flex justify-end">
            <button type="button" onClick={submit} disabled={!text.trim() || submitting}
              className="h-10 px-5 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-40">
              {submitting ? 'Отправка…' : 'Отправить'}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={onLogin}
          className="text-sm text-link font-semibold hover:text-link transition-colors">
          Войдите, чтобы оставить комментарий →
        </button>
      )}
    </div>
  );
}

function LessonUserComments(props) {
  return <LessonCommentsBlock {...props} />;
}

function LessonDiscussionSection({
  lessonKind,
  lessonId,
  onLogin,
  showReferenceSolution,
  referenceSolution,
  solutionUnlocked,
  wrongAttempts,
  sessionFails,
}) {
  const loggedIn = !!getAccessToken();

  return (
    <div id="lesson-discussion" className="mt-12 pt-8 border-t border-line">
      {showReferenceSolution && (
        <InlineReferenceSolution
          referenceSolution={referenceSolution}
          unlocked={solutionUnlocked}
          loggedIn={loggedIn}
          onLogin={onLogin}
          wrongAttempts={wrongAttempts}
          sessionFails={sessionFails}
          lessonId={lessonId}
        />
      )}
      <LessonCommentsBlock
        lessonKind={lessonKind}
        lessonId={lessonId}
        onLogin={onLogin}
        className={showReferenceSolution ? 'mt-8' : ''}
      />
    </div>
  );
}

function hasReferenceSolutionMaterial(lesson) {
  if (!lesson) return false;
  if (lesson.has_reference_solution === true) return true;
  if (lesson.has_reference_solution === false) return false;
  if (lesson.reference_solution) return true;
  return false;
}

function computeSolutionUnlocked(lesson, sessionFails, justCorrect) {
  if (!lesson) return false;
  if (justCorrect || lesson.solution_unlocked) return true;
  const fails = (lesson.wrong_attempts || 0) + (sessionFails || 0);
  return fails >= SOLUTION_FAIL_THRESHOLD;
}

// ------- Icons (line, 1.6 stroke) -------
const I = {
  Logo: ({ className = 'w-9 h-9' }) =>
  <img
    src={`${getAppBase()}/img/logo.png?v=2`}
    alt=""
    width="64"
    height="64"
    draggable="false"
    className={`block object-cover ${className}`}
  />,

  Search: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" strokeLinecap="round" />
    </svg>,

  Bell: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2H4.5L6 16z" strokeLinejoin="round" />
      <path d="M10 20a2 2 0 0 0 4 0" strokeLinecap="round" />
    </svg>,

  Mic: ({ className, off }) =>
  <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3z" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
      {off ? <path d="M4 4l16 16" strokeLinecap="round" /> : null}
    </svg>,

  Video: ({ className, off }) =>
  <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="M16 10l5-3v10l-5-3" strokeLinejoin="round" />
      {off ? <path d="M4 4l16 16" strokeLinecap="round" /> : null}
    </svg>,

  Monitor: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" className={className} stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" strokeLinecap="round" />
    </svg>,

  Play: ({ className }) =>
  <svg viewBox="0 0 24 24" className={className}><path d="M8 5v14l11-7z" fill="currentColor" /></svg>,

  Check: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path d="m5 12 5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  X: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
    </svg>,

  Star: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="m12 2 3 6.9 7.5.7-5.7 5 1.7 7.4L12 18l-6.5 4 1.7-7.4L1.5 9.6 9 8.9z" />
    </svg>,

  Users: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.4 3.3-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
      <circle cx="17" cy="7" r="2.8" /><path d="M16 14.5c2.8.3 4.8 2.3 5.3 5.5" />
    </svg>,

  Maximize: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M8 3H3v5M16 3h5v5M8 21H3v-5M21 16v5h-5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 9 3.8 3.8M15 9l5.2-5.2M9 15l-5.2 5.2M15 15l5.2 5.2" strokeLinecap="round" />
    </svg>,

  Book: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z" /><path d="M4 19a2 2 0 0 1 2-2h13" />
    </svg>,

  Flame: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M13 2s4 4 4 8a4 4 0 1 1-8 0c0-1 .3-2 .8-2.8C9 8.6 8 10.8 8 13a5 5 0 0 0 10 0c0-5-5-11-5-11z" />
    </svg>,

  Bolt: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
    </svg>,

  Chat: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l1.8-4.9A8.5 8.5 0 1 1 21 11.5z" />
    </svg>,

  Code: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  Sparkle: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 2l1.8 5.5L19.5 9 14 11l-2 5.5L10 11l-5.5-2L10 7.5z" />
    </svg>,

  Brain: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M9 4a3 3 0 0 0-3 3v1a3 3 0 0 0-2 5 3 3 0 0 0 2 5v1a3 3 0 0 0 3 3h1V4H9zM15 4a3 3 0 0 1 3 3v1a3 3 0 0 1 2 5 3 3 0 0 1-2 5v1a3 3 0 0 1-3 3h-1V4h1z" />
    </svg>,

  Heart: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M12 21s-7-4.5-9-9.5C1.5 6.5 6 3 9 5.5L12 8l3-2.5C18 3 22.5 6.5 21 11.5 19 16.5 12 21 12 21z" />
    </svg>,

  Trophy: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M6 4h12v4a6 6 0 0 1-12 0V4z" /><path d="M6 6H3v2a3 3 0 0 0 3 3M18 6h3v2a3 3 0 0 1-3 3M9 20h6M12 14v6" />
    </svg>,

  Lock: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <rect x="4.5" y="11" width="15" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>,

  Eye: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
    </svg>,

  Filter: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M3 5h18l-7 9v6l-4-2v-4L3 5z" />
    </svg>,

  Settings: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.2M12 18.8V21M4.9 6.5l1.6 1.6M17.5 15.9l1.6 1.6M3 12h2.2M18.8 12H21M4.9 17.5l1.6-1.6M17.5 8.1l1.6-1.6" strokeLinecap="round" />
    </svg>,

  LogOut: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M10 7V6a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2v-1" strokeLinecap="round" />
      <path d="M15 12H3m0 0 3-3m-3 3 3 3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  Send: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="m4 12 16-8-6 18-3-7-7-3z" strokeLinejoin="round" />
    </svg>,

  Paperclip: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="m21.4 11.6-8.5 8.5a5 5 0 0 1-7.1-7.1l9.2-9.2a3.2 3.2 0 0 1 4.5 4.5l-9.2 9.2a1.4 1.4 0 0 1-2-2l8.1-8.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  Copy: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" strokeLinecap="round" />
    </svg>,

  More: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" />
    </svg>,

  Refresh: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="M4 4v5h5M20 20v-5h-5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20.5 9A8.5 8.5 0 0 0 5.5 7.5L4 10M3.5 15A8.5 8.5 0 0 0 18.5 16.5L20 14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  Mail: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 7 9-7" />
    </svg>,

  ChevronRight: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  ChevronDown: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className}>
      <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>,

  Plus: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className}>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>,

  Clock: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" strokeLinecap="round" />
    </svg>,

  Calendar: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 9h18M8 3v4M16 3v4" />
    </svg>,

  Layers: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className}>
      <path d="m12 2 10 6-10 6L2 8l10-6zM2 14l10 6 10-6M2 18l10 6 10-6" strokeLinejoin="round" />
    </svg>,

  GitHub: ({ className }) =>
  <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
      <path d="M12 .5C5.7.5.5 5.7.5 12c0 5.1 3.3 9.4 7.8 10.9.6.1.8-.2.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2 1-.3 2-.4 3-.4s2 .1 3 .4c2.3-1.5 3.3-1.2 3.3-1.2.7 1.7.2 2.9.1 3.2.8.8 1.2 1.9 1.2 3.2 0 4.5-2.7 5.5-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6 4.5-1.5 7.8-5.8 7.8-10.9C23.5 5.7 18.3.5 12 .5z" />
    </svg>,

  // Official brand marks (Wikimedia / VK brand kit), served from /icons/*.svg
  Yandex: ({ className }) =>
  <img src={brandIconUrl('yandex')} alt=""
      className={`block shrink-0 object-contain ${className || ''}`}
      width="20" height="20" aria-hidden="true" />,

  VK: ({ className }) =>
  <img src={brandIconUrl('vk')} alt=""
      className={`block shrink-0 object-contain ${className || ''}`}
      width="20" height="20" aria-hidden="true" />,

};

// ------- Course catalog -------
const CATEGORIES = ['Все', 'ЕГЭ', 'Информатика'];

const COURSES = [
{
  id: 'ege-informatika', title: 'ЕГЭ-информатика',
  desc: 'Подготовка к ЕГЭ по информатике: графы, кодирование и поиск, электронные таблицы и контрольная.',
  rating: 4.9, students: 1240, lessons: 41, hours: 60, price: 14900, level: 'ЕГЭ', lang: 'RU',
  cat: 'ЕГЭ', tags: ['ЕГЭ', 'Информатика'],
  gradFrom: '#1D4ED8', gradTo: '#22D3EE', accentEmoji: 'ЕГЭ', popularity: 98
},
];

// ------- Layout chrome -------
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function enableWebPushNotifications() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    notifyUser('Не получится', 'Этот браузер не умеет принимать уведомления с сайта.');
    return false;
  }
  if (!getAccessToken()) {
    notifyUser('Нужен вход', 'Сначала войдите в аккаунт, потом включим уведомления.');
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const vapid = await fetchApiJson('/api/push/vapid/', { auth: true });
    if (!vapid.configured || !vapid.public_key) {
      notifyUser('Пока недоступно', 'Уведомления на сервере ещё не настроены.');
      return false;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      notifyUser('Нужно разрешение', 'Разрешите уведомления в настройках браузера и попробуйте снова.');
      return false;
    }
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.public_key),
      });
    }
    const json = sub.toJSON();
    await fetchApiJson('/api/push/subscribe/', {
      method: 'POST',
      auth: true,
      body: {
        endpoint: json.endpoint,
        keys: json.keys,
      },
    });
    notifyUser('Готово', 'Push включены. Будем присылать важные уведомления.');
    return true;
  } catch (e) {
    const msg = e?.message || String(e);
    if (msg.includes('MIME type') || msg.includes('ServiceWorker')) {
      notifyUser('Обновите страницу', 'Push пока недоступны. Обновите страницу и попробуйте снова.');
    } else {
      notifyUser('Не удалось включить', msg || 'Не получилось включить уведомления.');
    }
    return false;
  }
}

function NotificationBell({ navigate }) {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState([]);
  const wrapRef = React.useRef(null);

  const load = React.useCallback(async () => {
    if (!getAccessToken()) {
      setItems([]);
      return;
    }
    try {
      const data = await fetchNotifications(true);
      setItems(Array.isArray(data) ? data : []);
    } catch (_) {
      setItems([]);
    }
  }, []);

  React.useEffect(() => {
    load();
    startNotificationLiveUpdates();
    const id = setInterval(load, 30000);
    const onAuth = () => load();
    const onLive = () => load();
    window.addEventListener('auth-changed', onAuth);
    window.addEventListener('notifications-changed', onLive);
    return () => {
      clearInterval(id);
      window.removeEventListener('auth-changed', onAuth);
      window.removeEventListener('notifications-changed', onLive);
    };
  }, [load]);

  React.useEffect(() => {
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const join = async (note) => {
    const confId = note.conference?.public_id;
    if (!confId) return;
    try {
      await fetchApiJson(
        `/api/communication/notifications/${encodeURIComponent(note.public_id)}/read/`,
        { method: 'POST', auth: true },
      );
    } catch (_) { /* ignore */ }
    setOpen(false);
    openConferenceCall(navigate, confId);
  };

  const dismiss = async (note) => {
    try {
      await fetchApiJson(
        `/api/communication/notifications/${encodeURIComponent(note.public_id)}/dismiss/`,
        { method: 'POST', auth: true },
      );
      load();
    } catch (_) { /* ignore */ }
  };

  if (!getAccessToken()) return null;

  return (
    <div className="relative" ref={wrapRef}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-label="Уведомления"
        className="site-header__icon-btn relative">
        <I.Bell className="w-5 h-5" />
        {items.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-700 text-white text-[10px] font-bold flex items-center justify-center">
            {items.length > 9 ? '9+' : items.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] bg-raised rounded-2xl shadow-glow ring-1 ring-line z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-line font-semibold text-sm">Уведомления</div>
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted">Нет новых</div>
          ) : (
            <ul className="max-h-80 overflow-y-auto divide-y divide-line">
              {items.map((note) => (
                <li key={note.public_id} className="px-4 py-3">
                  <div className="text-sm font-medium">{note.title}</div>
                  {note.body ? <div className="text-xs text-muted mt-0.5">{note.body}</div> : null}
                  {note.kind === 'conference_invite' && note.conference && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => join(note)}
                        className="h-8 px-3 rounded-lg btn-grad text-white text-xs font-semibold">
                        Присоединиться
                      </button>
                      <button type="button" onClick={() => dismiss(note)}
                        className="h-8 px-3 rounded-lg text-xs font-semibold text-muted hover:bg-hover">
                        Отклонить
                      </button>
                    </div>
                  )}
                  {note.kind === 'subscription_expiring' && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => {
                        dismiss(note);
                        setOpen(false);
                        navigate(Routes.PRO);
                      }}
                        className="h-8 px-3 rounded-lg btn-grad text-white text-xs font-semibold">
                        О тарифе Про
                      </button>
                      <button type="button" onClick={() => dismiss(note)}
                        className="h-8 px-3 rounded-lg text-xs font-semibold text-muted hover:bg-hover">
                        Скрыть
                      </button>
                    </div>
                  )}
                  {note.kind === 'task_assigned' && note.action_path && (
                    <div className="mt-2">
                      <button type="button" onClick={async () => {
                        try {
                          await fetchApiJson(
                            `/api/communication/notifications/${encodeURIComponent(note.public_id)}/read/`,
                            { method: 'POST', auth: true },
                          );
                        } catch (_) { /* ignore */ }
                        setOpen(false);
                        const raw = String(note.action_path);
                        const q = raw.indexOf('?');
                        const route = raw.slice(raw.charAt(0) === '/' ? 1 : 0, q === -1 ? undefined : q).split('/')[0];
                        const params = {};
                        if (q !== -1) {
                          new URLSearchParams(raw.slice(q + 1)).forEach((value, key) => {
                            params[key] = value;
                          });
                        }
                        if (route) navigate(route, params);
                      }}
                        className="h-8 px-3 rounded-lg btn-grad text-white text-xs font-semibold">
                        Открыть
                      </button>
                    </div>
                  )}
                  {(note.kind === 'mentor_message' || note.kind === 'study_reminder' || note.kind === 'streak_reminder') && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => {
                        dismiss(note);
                        setOpen(false);
                        if (note.kind === 'mentor_message') navigate(Routes.MESSAGES);
                        else if (note.kind === 'study_reminder' || note.kind === 'streak_reminder') navigate(Routes.CATALOG);
                      }}
                        className="h-8 px-3 rounded-lg btn-grad text-white text-xs font-semibold">
                        Открыть
                      </button>
                      <button type="button" onClick={() => dismiss(note)}
                        className="h-8 px-3 rounded-lg text-xs font-semibold text-muted hover:bg-hover">
                        Скрыть
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="px-4 py-2 border-t border-line flex items-center justify-between gap-2">
            <button type="button" onClick={() => { setOpen(false); navigate(Routes.CONFERENCES); }}
              className="text-xs font-semibold text-link hover:underline">
              Все созвоны
            </button>
            <button type="button" onClick={() => window.enableWebPushNotifications?.()}
              className="text-xs font-semibold text-muted hover:text-link">
              Уведомления
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ThemePicker({ compact = false }) {
  const theme = window.AcademyTheme;
  const mode = React.useSyncExternalStore(theme.subscribe, theme.getMode);
  const [open, setOpen] = React.useState(false);
  const id = React.useId();
  const button = React.useRef(null);
  const select = React.useRef(null);

  React.useEffect(() => {
    if (open) select.current?.focus();
  }, [open]);

  return (
    <div className={compact ? 'relative shrink-0' : 'px-2 py-1'} onKeyDown={(event) => {
      if (event.key !== 'Escape' || !open) return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }}>
      <button ref={button} type="button" aria-expanded={open} aria-controls={open ? id : undefined}
        className="inline-flex min-h-7 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-secondary hover:bg-hover"
        onClick={() => setOpen(value => !value)}>
        Тема <I.ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div className={compact ? 'absolute right-0 top-full z-[65] rounded-xl border border-line bg-raised p-2 shadow-soft' : 'pt-1'}>
          <select ref={select} id={id} aria-label="Тема" value={mode}
            onChange={event => {
              theme.setMode(event.target.value);
              if (compact) {
                setOpen(false);
                button.current?.focus();
              }
            }}
            className="h-9 w-full min-w-[8.75rem] rounded-lg border border-control bg-field px-2 text-sm text-fg">
            <option value="light">Светлая</option>
            <option value="dark">Тёмная</option>
            <option value="system">Как в системе</option>
          </select>
        </div>
      )}
    </div>
  );
}

function UserMenu({
  route,
  navigate,
  displayName,
  email,
  initials,
  isMentor,
  isAdmin,
  showLessons,
  recovery,
  onLogout,
}) {
  const [open, setOpen] = React.useState(false);
  const wrapRef = React.useRef(null);

  React.useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  React.useEffect(() => {
    setOpen(false);
  }, [route]);

  const go = (id, query) => {
    setOpen(false);
    navigate(id, query);
  };

  const recoveryLabel = recovery?.needs_setup
    ? (recovery.has_usable_password ? 'Добавить контакт для восстановления' : 'Добавить пароль')
    : null;

  const items = [
    { id: 'profile', label: 'Профиль', icon: I.Users, action: () => go(Routes.PROFILE), active: route === Routes.PROFILE },
    { id: 'settings', label: 'Настройки', icon: I.Settings, action: () => go(Routes.PROFILE_EDIT), active: route === Routes.PROFILE_EDIT },
    { id: 'pro', label: 'Тариф Про', icon: I.Star, action: () => go(Routes.PRO), active: route === Routes.PRO },
    ...(showLessons ? [{
      id: 'lessons',
      label: 'Расписание',
      icon: I.Calendar,
      action: () => {
        setOpen(false);
        navigate(Routes.LESSONS);
      },
      active: route === Routes.LESSONS,
    }] : []),
    ...(isMentor || isAdmin ? [{ id: 'ice-statistics', label: 'Статистика', icon: I.Book, action: () => go(Routes.ICE_STATISTICS), active: route === Routes.ICE_STATISTICS }] : []),
    { id: 'conferences', label: 'Созвоны', icon: I.Video, action: () => go(Routes.CONFERENCES), active: route === Routes.CONFERENCES },
    ...(isMentor ? [{ id: 'mentor', label: 'Ментор', icon: I.Brain, action: () => go(Routes.MENTOR), active: route === Routes.MENTOR }] : []),
    ...(isAdmin ? [{ id: 'school', label: 'Школа', icon: I.Book, href: '/admin/' }] : []),
  ];

  return (
    <div className="site-header__user" ref={wrapRef}>
      <button
        type="button"
        className="site-header__user-trigger"
        aria-label={recoveryLabel ? `Меню аккаунта · ${recoveryLabel}` : 'Меню аккаунта'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-info text-[11px] font-bold text-info-ink ring-1 ring-line">
          {initials}
          {recoveryLabel && (
            <span aria-hidden="true" className="site-header__recovery-dot absolute -right-0.5 -top-0.5 ring-2 ring-surface" />
          )}
        </span>
        <I.ChevronDown className={`w-3.5 h-3.5 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="site-header__user-menu">
          <div className="site-header__user-head">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-info text-sm font-bold text-info-ink ring-1 ring-line shrink-0">
              {initials}
            </span>
            <div className="min-w-0">
              <div className="text-sm font-semibold text-fg truncate">{displayName || 'Аккаунт'}</div>
              {email ? <div className="text-xs text-muted truncate mt-0.5">{email}</div> : null}
            </div>
          </div>
          {recoveryLabel && (
            <button
              type="button"
              onClick={() => go(Routes.PROFILE_EDIT, { section: 'recovery' })}
              className="site-header__user-item site-header__user-recovery"
            >
              <I.Lock className="site-header__user-ico" />
              <span>{recoveryLabel}</span>
              <span aria-hidden="true" className="site-header__recovery-dot ml-auto" />
            </button>
          )}
          {items.map((item) => {
            const Icon = item.icon;
            if (item.href) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  className="site-header__user-item"
                >
                  <Icon className="site-header__user-ico" />
                  <span>{item.label}</span>
                </a>
              );
            }
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                className={`site-header__user-item ${item.active ? 'is-active' : ''}`}
              >
                <Icon className="site-header__user-ico" />
                <span>{item.label}</span>
              </button>
            );
          })}
          <div className="site-header__user-sep" />
          <ThemePicker />
          <button
            type="button"
            onClick={(e) => {
              setOpen(false);
              onLogout(e);
            }}
            className="site-header__user-item is-danger"
          >
            <I.LogOut className="site-header__user-ico" />
            <span>Выйти</span>
          </button>
        </div>
      )}
    </div>
  );
}

function TopNav({ route, navigate, recovery }) {
  const [session, setSession] = React.useState(() => !!getAccessToken());
  const [searchDraft, setSearchDraft] = React.useState('');
  const [chatUnread, setChatUnread] = React.useState(0);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);
  const [lessonsEnabled, setLessonsEnabled] = React.useState(false);
  const searchRef = React.useRef(null);

  const syncChatUnread = React.useCallback(async () => {
    if (!getAccessToken()) {
      setChatUnread(0);
      return;
    }
    setChatUnread(await fetchChatUnreadTotal());
  }, []);

  React.useEffect(() => {
    const sync = () => setSession(!!getAccessToken());
    window.addEventListener('auth-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('auth-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  React.useEffect(() => {
    if (!session) {
      setChatUnread(0);
      return undefined;
    }
    syncChatUnread();
    const onUnread = () => syncChatUnread();
    window.addEventListener('chat-unread-changed', onUnread);
    const timerId = setInterval(syncChatUnread, 60000);
    return () => {
      window.removeEventListener('chat-unread-changed', onUnread);
      clearInterval(timerId);
    };
  }, [session, syncChatUnread]);

  React.useEffect(() => {
    if (!session) {
      setLessonsEnabled(false);
      return undefined;
    }
    let cancel = false;
    window.fetchApiJson('/api/tutoring/me/', { auth: true })
      .then((data) => { if (!cancel) setLessonsEnabled(!!data?.lessons_enabled); })
      .catch(() => { if (!cancel) setLessonsEnabled(false); });
    return () => { cancel = true; };
  }, [session]);

  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (window.matchMedia('(max-width: 1279px)').matches) {
          setMobileOpen(true);
          setTimeout(() => searchRef.current?.focus(), 0);
        } else {
          searchRef.current?.focus();
        }
      }
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [route]);

  const access = session ? getAccessToken() : null;
  const payload = access ? parseJwtPayload(access) : {};
  const displayName = [payload.first_name, payload.last_name].filter(Boolean).join(' ').trim();
  const email = payload.email || '';
  const initials = displayName
    ? displayName.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('')
    : (email?.[0] || 'U').toUpperCase();
  const isMentor = payload.role === 'mentor' || payload.role === 'admin';
  const isAdmin = payload.role === 'admin';

  const submitSearch = (e) => {
    e?.preventDefault();
    const q = searchDraft.trim();
    const params = q ? new URLSearchParams({ q }) : null;
    navigate(Routes.CATALOG, params);
    setSearchDraft('');
    setMobileOpen(false);
  };

  const handleLogout = async (e) => {
    e.preventDefault();
    const refresh = getRefreshToken();
    if (refresh) {
      try {
        await fetchApiJson('/api/auth/logout/', { method: 'POST', body: { refresh }, auth: true });
      } catch (_) {/* ignore invalid/expired */}
    }
    clearAuthTokens();
    setSession(false);
    notifyAuthChanged();
    navigate(Routes.LANDING);
  };

  /* Ментор / Школа / Профиль — в меню аккаунта, чтобы шапка не разъезжалась */
  const links = [
    { id: Routes.LANDING, label: 'Главная' },
    { id: Routes.CATALOG, label: 'Каталог' },
    { id: Routes.PLAYGROUND, label: 'Python' },
    { id: Routes.WHITEBOARD, label: 'Доска' },
    { id: Routes.PRO, label: 'Про' },
  ];

  const go = (id) => {
    navigate(id);
    setMobileOpen(false);
  };

  return (
    <header className={`site-header sticky top-0 z-40 ${scrolled ? 'site-header--scrolled' : ''}`}>
      <div className="site-header__inner">
        <button
          type="button"
          onClick={() => go(Routes.LANDING)}
          className="flex items-center gap-2 group shrink-0"
          aria-label="Bervinov Academy — на главную"
        >
          <span className="site-header__mark">
            <I.Logo className="h-full w-full" />
          </span>
          <span className="leading-none hidden sm:block">
            <span className="block font-extrabold tracking-tight text-[14px] text-fg">
              Bervinov<span className="grad-text">Academy</span>
            </span>
            <span className="mt-0.5 block text-[9px] uppercase tracking-[0.18em] text-muted">
              курсы и занятия
            </span>
          </span>
        </button>

        <nav className="site-header__nav" aria-label="Основное меню">
          {links.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => go(l.id)}
              className={`site-header__nav-item ${route === l.id ? 'is-active' : ''}`}
            >
              {l.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 min-w-0" />

        <form onSubmit={submitSearch} className="site-header__search">
          <I.Search className="w-4 h-4 text-muted shrink-0" />
          <input
            ref={searchRef}
            type="search"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            placeholder="Найти курс…"
            className="flex-1 min-w-0 bg-transparent text-sm text-secondary placeholder:text-muted outline-none"
            aria-label="Поиск курсов"
          />
        </form>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            className="site-header__icon-btn site-header__menu-btn"
            aria-label="Поиск курсов"
            onClick={() => {
              setMobileOpen(true);
              setTimeout(() => searchRef.current?.focus(), 0);
            }}
          >
            <I.Search className="w-5 h-5" />
          </button>

          {!session && <div className="hidden xl:block"><ThemePicker compact /></div>}
          {session ? (
            <>
              <button
                type="button"
                onClick={() => go(Routes.MESSAGES)}
                aria-label={chatUnread > 0 ? `Сообщения, непрочитанных: ${chatUnread}` : 'Сообщения'}
                className={`site-header__icon-btn relative ${route === Routes.MESSAGES ? 'is-active' : ''}`}
              >
                <I.Chat className="w-5 h-5" />
                {chatUnread > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full btn-grad text-white text-[10px] font-bold flex items-center justify-center">
                    {chatUnread > 99 ? '99+' : chatUnread}
                  </span>
                )}
              </button>
              <NotificationBell navigate={navigate} />
              <UserMenu
                route={route}
                navigate={navigate}
                displayName={displayName}
                email={email}
                initials={initials}
                isMentor={isMentor}
                isAdmin={isAdmin}
                showLessons={isMentor || lessonsEnabled}
                recovery={recovery}
                onLogout={handleLogout}
              />
            </>
          ) : (
            <button
              type="button"
              onClick={() => go(Routes.AUTH)}
              className="btn-grad h-11 px-4 rounded-xl text-white text-sm font-semibold"
            >
              Войти
            </button>
          )}

          <button
            type="button"
            className="site-header__icon-btn site-header__menu-btn"
            aria-label={mobileOpen ? 'Закрыть меню' : 'Открыть меню'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((v) => !v)}
          >
            <span className="site-header__burger" data-open={mobileOpen ? '1' : '0'}>
              <span /><span /><span />
            </span>
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="site-header__panel xl:hidden">
          <form
            onSubmit={submitSearch}
            className="flex items-center gap-2 h-11 px-3 mb-3 rounded-xl bg-hover border border-line"
          >
            <I.Search className="w-4 h-4 text-muted shrink-0" />
            <input
              ref={searchRef}
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Найти курс…"
              className="flex-1 min-w-0 bg-transparent text-sm outline-none"
              aria-label="Поиск курсов"
            />
          </form>
          <nav className="grid grid-cols-2 gap-1.5" aria-label="Меню">
            {links.map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => go(l.id)}
                className={`h-11 rounded-xl text-sm font-semibold transition-colors ${
                  route === l.id
                    ? 'bg-info text-info-ink ring-1 ring-control'
                    : 'bg-hover text-secondary hover:bg-hover'
                }`}
              >
                {l.label}
              </button>
            ))}
            {session && (
              <>
                <button
                  type="button"
                  onClick={() => go(Routes.PROFILE)}
                  className={`h-11 rounded-xl text-sm font-semibold transition-colors ${
                    route === Routes.PROFILE
                      ? 'bg-info text-info-ink ring-1 ring-control'
                      : 'bg-hover text-secondary hover:bg-hover'
                  }`}
                >
                  Профиль
                </button>
                <button
                  type="button"
                  onClick={() => go(Routes.PROFILE_EDIT)}
                  className={`h-11 rounded-xl text-sm font-semibold transition-colors ${
                    route === Routes.PROFILE_EDIT
                      ? 'bg-info text-info-ink ring-1 ring-control'
                      : 'bg-hover text-secondary hover:bg-hover'
                  }`}
                >
                  Настройки
                </button>
                {isMentor && (
                  <button
                    type="button"
                    onClick={() => go(Routes.MENTOR)}
                    className={`h-11 rounded-xl text-sm font-semibold transition-colors ${
                      route === Routes.MENTOR
                        ? 'bg-info text-info-ink ring-1 ring-control'
                        : 'bg-hover text-secondary hover:bg-hover'
                    }`}
                  >
                    Ментор
                  </button>
                )}
                {isAdmin && <a href="/admin/analytics/"
                  className="flex h-11 items-center justify-center rounded-xl bg-info text-sm font-semibold text-info-ink ring-1 ring-line">
                  Аналитика школы
                </a>}
                {(isMentor || lessonsEnabled) && (
                  <button
                    type="button"
                    onClick={() => go(Routes.LESSONS)}
                    className={`h-11 rounded-xl text-sm font-semibold transition-colors ${
                      route === Routes.LESSONS
                        ? 'bg-info text-info-ink ring-1 ring-control'
                        : 'bg-hover text-secondary hover:bg-hover'
                    }`}
                  >
                    Расписание
                  </button>
                )}
                {(isMentor || isAdmin) && <button type="button" onClick={() => go(Routes.ICE_STATISTICS)} className="h-11 rounded-xl bg-hover text-sm font-semibold text-secondary">Статистика</button>}
                {isAdmin && (
                  <a href="/admin/" className="h-11 rounded-xl text-sm font-semibold bg-hover text-secondary flex items-center justify-center">
                    Школа
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="h-11 rounded-xl text-sm font-semibold text-danger-ink bg-danger col-span-2"
                >
                  Выйти
                </button>
              </>
            )}
          </nav>
          <div className="mt-2"><ThemePicker /></div>
        </div>
      )}
    </header>
  );
}

function useAccountStatus() {
  const [account, setAccount] = React.useState(null);

  React.useEffect(() => {
    let requestId = 0;
    const load = async () => {
      const currentRequest = ++requestId;
      if (!getAccessToken()) {
        setAccount(null);
        return;
      }
      try {
        const data = await fetchApiJson('/api/users/me/', { auth: true });
        if (currentRequest === requestId) setAccount(data);
      } catch (_) {
        if (currentRequest === requestId) setAccount(null);
      }
    };
    load();
    window.addEventListener('auth-changed', load);
    return () => {
      ++requestId;
      window.removeEventListener('auth-changed', load);
    };
  }, []);

  return account;
}

function EmailVerificationBanner({ me, navigate }) {
  const [dismissedFor, setDismissedFor] = React.useState(null);
  if (!me?.email || me.email_verified || dismissedFor === me) return null;

  const snoozeKey = me.public_id && `ba_email_verify_snooze:${me.public_id}`;
  try {
    if (snoozeKey && Number(localStorage.getItem(snoozeKey)) > Date.now()) return null;
  } catch (_) { /* ignore */ }

  const onEmailLater = () => {
    setDismissedFor(me);
    if (snoozeKey) {
      try {
        localStorage.setItem(
          snoozeKey,
          String(Date.now() + 7 * 24 * 60 * 60 * 1000),
        );
      } catch (_) { /* ignore */ }
    }
  };

  return (
    <div
      role="region"
      aria-label="Подтверждение почты"
      className="border-b border-line bg-info text-fg"
    >
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-3 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Подтверди почту</div>
          <p className="text-xs sm:text-sm text-secondary mt-0.5">
            Пришлём код на {me.email}. Так можно восстановить пароль, если забудешь.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate(Routes.PROFILE_EDIT)}
            className="h-9 px-4 rounded-xl text-sm font-semibold btn-grad text-white inline-flex items-center justify-center w-auto shrink-0 whitespace-nowrap"
          >
            Подтвердить
          </button>
          <button
            type="button"
            onClick={onEmailLater}
            className="h-9 px-3 rounded-xl text-sm font-semibold text-muted hover:bg-hover shrink-0"
          >
            Позже
          </button>
          <button
            type="button"
            onClick={onEmailLater}
            aria-label="Закрыть"
            className="w-9 h-9 rounded-xl text-muted hover:bg-hover text-lg leading-none shrink-0"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}

function Footer({ navigate }) {
  return (
    <footer className="mt-20 border-t border-line bg-surface">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-14 grid grid-cols-2 md:grid-cols-5 gap-10">
        <div className="col-span-2">
          <div className="flex items-center gap-2.5 mb-4">
            <I.Logo className="w-9 h-9" />
            <div>
              <div className="font-bold tracking-tight">Bervinov<span className="grad-text">Academy</span></div>
              <div className="text-[10px] text-muted uppercase tracking-widest">платформа для учёбы</div>
            </div>
          </div>
          <p className="text-sm text-muted max-w-sm leading-relaxed">
            Занятия с учениками: ЕГЭ по информатике и другим предметам, IT с нуля. Урок, практика и разбор с преподавателем.
          </p>
          <div className="mt-5 flex items-center gap-3">
            <a className="w-10 h-10 rounded-xl bg-hover hover:bg-info hover:text-link flex items-center justify-center transition-colors text-muted" href="#"><I.VK className="w-4 h-4" /></a>
            <a className="w-10 h-10 rounded-xl bg-hover hover:bg-info hover:text-link flex items-center justify-center transition-colors text-muted" href="#"><I.Mail className="w-4 h-4" /></a>
          </div>
        </div>
        <FooterCol title="Курсы" items={[
        { label: 'Каталог курсов', onClick: () => navigate(Routes.CATALOG) },
        { label: 'Тариф Про', onClick: () => navigate(Routes.PRO) }]
        } />
        <FooterCol title="На занятии" items={[
        { label: 'Python', onClick: () => navigate(Routes.PLAYGROUND) },
        { label: 'Доска', onClick: () => navigate(Routes.WHITEBOARD) }]
        } />
        <FooterCol title="Аккаунт" items={[
        { label: 'Войти', onClick: () => navigate(Routes.AUTH) },
        { label: 'Профиль', onClick: () => navigate(Routes.PROFILE) }]
        } />
      </div>
      <div className="border-t border-line">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted">
          <div>© 2026 Bervinov Academy</div>
          <div className="flex items-center gap-5">
            <a href="#">Условия</a><a href="#">Конфиденциальность</a><a href="#">Cookies</a>
          </div>
        </div>
      </div>
    </footer>);

}

function FooterCol({ title, items }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-widest text-secondary mb-3">{title}</div>
      <ul className="space-y-2 text-sm text-muted">
        {items.map((it, i) =>
        <li key={i}><button onClick={it.onClick} className="hover:text-link transition-colors text-left">{it.label}</button></li>
        )}
      </ul>
    </div>);

}

// ------- Reusable building blocks -------
function CourseCover({ course, className = '', big = false }) {
  const gridKey = String(course.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  return (
    <div className={`relative overflow-hidden ${big ? 'h-44' : 'h-32'} ${className}`}
      style={{ background: `linear-gradient(135deg, ${course.gradFrom} 0%, ${course.gradTo} 100%)` }}>
      {course.imageUrl
        ? <img src={course.imageUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-95" />
        : null}
      {/* decorative grid lines */}
      <svg className="absolute inset-0 w-full h-full opacity-25" viewBox="0 0 400 200" preserveAspectRatio="none">
        <defs>
          <pattern id={`grid-${gridKey}`} width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M32 0H0V32" stroke="white" strokeWidth="0.5" fill="none" />
          </pattern>
        </defs>
        <rect width="400" height="200" fill={`url(#grid-${gridKey})`} />
      </svg>
      {/* glow blob */}
      <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-white/25 blur-2xl" />
      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 to-transparent" aria-hidden="true" />
      <div className="absolute bottom-3 left-4 rounded-md bg-ink px-2 py-1 text-white">
        <div className={`font-bold ${big ? 'text-5xl' : 'text-3xl'} font-mono leading-none`}>{course.accentEmoji}</div>
        <div className="text-[10px] uppercase tracking-widest mt-1">{course.cat}</div>
      </div>
    </div>);

}

function CourseCard({ course, onOpen, delay = 0, enrollment = null }) {
  const M = FM.motion;
  const progress = enrollment?.percent ?? 0;
  const enrolled = Boolean(enrollment);
  return (
    <M.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.5, delay, ease: [0.16, 1, 0.3, 1] }}
      whileHover={{ y: -4 }}
      className="bg-surface rounded-2xl shadow-soft overflow-hidden ring-1 ring-line hover:shadow-glow transition-shadow cursor-pointer flex flex-col"
      onClick={onOpen}>

      <CourseCover course={course} />
      <div className="p-5 flex flex-col gap-3 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          {enrolled && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-success text-success-ink uppercase tracking-wider">
              {enrollment.status === 'completed' ? 'Завершён' : `В процессе · ${progress}%`}
            </span>
          )}
          {course.tags.slice(0, 3).map((t) =>
          <span key={t} className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-info text-link uppercase tracking-wider">{t}</span>
          )}
        </div>
        <h3 className="font-semibold text-lg leading-snug">{course.title}</h3>
        <p className="text-sm text-muted line-clamp-2">{course.desc}</p>
        <div className="flex items-center gap-4 text-xs text-muted mt-1">
          <span className="flex items-center gap-1"><I.Star className="w-3.5 h-3.5 text-link" />{course.rating}</span>
          <span className="flex items-center gap-1"><I.Users className="w-3.5 h-3.5" />{course.students.toLocaleString('ru-RU')}</span>
          <span className="flex items-center gap-1"><I.Book className="w-3.5 h-3.5" />{course.lessons} уроков</span>
        </div>
        <div className="mt-1">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-muted mb-1.5">
            <span>{enrolled ? 'Ваш прогресс' : 'Популярность'}</span>
            <span>{enrolled ? `${progress}%` : `${course.popularity}%`}</span>
          </div>
          <div className="h-1.5 bg-hover rounded-full overflow-hidden">
            <M.div initial={{ width: 0 }} whileInView={{ width: `${enrolled ? progress : course.popularity}%` }}
            viewport={{ once: true }} transition={{ duration: 1, delay: delay + 0.2, ease: 'easeOut' }}
            className="h-full grad-bg rounded-full" />
          </div>
        </div>
        <div className="flex items-center justify-between mt-2 pt-3 border-t border-line">
          <div className="text-[15px] font-bold">
            {course.fromApi ? <span className="text-muted font-medium text-sm">Из каталога</span> : `${course.price.toLocaleString('ru-RU')} ₽`}
          </div>
          <button className="text-sm font-semibold text-link inline-flex items-center gap-1 group/btn">
            Подробнее <I.ChevronRight className="w-4 h-4 group-hover/btn:translate-x-0.5 transition-transform" />
          </button>
        </div>
      </div>
    </M.div>);

}

// Mock floating shapes for hero bg — blue/cyan family with drifting auroras
function FloatingShapes() {
  const shapes = [
  { left: '6%',  top: '15%', size: 64, hue: '#2563EB', delay: 0,   round: true },
  { left: '88%', top: '20%', size: 48, hue: '#22D3EE', delay: 1,   round: false },
  { left: '12%', top: '70%', size: 40, hue: '#0EA5E9', delay: 2,   round: true },
  { left: '82%', top: '75%', size: 80, hue: '#1D4ED8', delay: 3,   round: false },
  { left: '50%', top: '85%', size: 32, hue: '#06B6D4', delay: 1.5, round: true }];

  const auroras = [
  { left: '-8%',  top: '5%',   w: 420, h: 360, hue: 'rgba(37,99,235,0.35)',  delay: 0 },
  { left: '60%',  top: '-10%', w: 480, h: 380, hue: 'rgba(34,211,238,0.30)', delay: 6 },
  { left: '30%',  top: '60%',  w: 520, h: 420, hue: 'rgba(14,165,233,0.22)', delay: 12 }];

  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">
      {/* slow-spinning conic field */}
      <div className="aurora-conic" />
      {/* drifting aurora blobs */}
      {auroras.map((a, i) =>
        <div key={`aur-${i}`} className="aurora"
          style={{ left: a.left, top: a.top, width: a.w, height: a.h,
            background: `radial-gradient(circle at 35% 35%, ${a.hue}, transparent 65%)`,
            animationDelay: `-${a.delay}s` }} />
      )}
      {/* small floating chips */}
      {shapes.map((s, i) =>
        <div key={`shp-${i}`} className="absolute animate-float"
          style={{ left: s.left, top: s.top, width: s.size, height: s.size,
            animationDelay: `${s.delay}s`,
            background: `radial-gradient(circle at 30% 30%, ${s.hue}, transparent 70%)`,
            borderRadius: s.round ? '999px' : '24px',
            opacity: 0.40, filter: 'blur(1px)' }} />
      )}
    </div>);

}

Object.assign(window, {
  Routes,
  sanitizeHtml,
  renderTaskSolutionHtml,
  renderTaskBodyHtml,
  useHashRoute,
  useAppRoute,
  getApiBase,
  getWsBase,
  getAccessToken,
  getWebSocketAccessToken,
  getRefreshToken,
  hasAuthSession,
  isRememberAuth,
  setAuthTokens,
  clearAuthTokens,
  rememberLastLoginMethod,
  getLastLoginMethod,
  lastLoginMethodFromLogin,
  lastLoginHintText,
  brandIconUrl,
  openChatThreadWs,
  openNotificationsWs,
  startNotificationLiveUpdates,
  openChatWithUser,
  openChatWithCourse,
  fetchChatUnreadTotal,
  refreshChatUnread,
  apiJson: fetchApiJson,
  fetchApiJson,
  fetchApiForm,
  fetchCoursesList,
  enrollInCourse,
  fetchMyEnrollments,
  fetchCourseProgress,
  enrollmentsByCourseId,
  refreshAccessToken,
  ensureWhiteboardBundle,
  formatDrfError,
  mediaUrl,
  parseJwtPayload,
  currentUserPublicId,
  notifyAuthChanged,
  buildLearnQuery,
  buildExamQuery,
  parseLessonParam,
  lessonDetailPath,
  classifyLessonLoadError,
  appAssetUrl,
  IllustrationBlock,
  LessonLoadPlaceholder,
  openStudentProfile,
  createConference,
  openConferenceCall,
  goAfterCall,
  consumeCallReturnPath,
  formatCallDuration,
  formatFileSize,
  ConfirmDialog,
  AppNoticeHost,
  LessonImageZoom,
  LessonAttachments,
  lessonImageFileUrl,
  renderExamTruthQuestion,
  isLessonImageAttachment,
  openLessonImagesOnBoard,
  openTaskSheetOnBoard,
  rememberBoardReturn,
  readBoardReturn,
  notifyUser,
  examImageRole,
  pairExamImages,
  hasExamPicture,
  refreshLessonImageUrls,
  markExamSheetImages,
  mergeExamSheets,
  composeExamPicture,
  ExamSheetPicture,
  buildExerciseBoardText,
  composeTaskSheetBlob,
  consumeLessonBoardImport,
  whiteboardFeatureEnabled,
  saveUserBoardSnapshot,
  enableWebPushNotifications,
  fetchConferenceWhiteboard,
  fetchConferenceLessonSummary,
  uploadBoardAsset,
  fetchNotifications,
  ThemePicker,
  WhiteboardPreviewModal,
  LessonSummaryModal,
  VideoExplanation,
  LessonInstructorNote,
  LessonUserComments,
  LessonDiscussionSection,
  scrollToLessonReferenceSolution,
  hasReferenceSolutionMaterial,
  computeSolutionUnlocked,
  SOLUTION_FAIL_THRESHOLD,
  studentFacingText,
  dropStudentCoaching,
  InlineReferenceSolution,
  mapApiCourseToCard,
  mapApiCourseToCourse,
  mapApiModules,
  MODULE_ICONS,
  I,
  NotificationBell,
  TopNav,
  useAccountStatus,
  EmailVerificationBanner,
  Footer,
  CourseCover,
  CourseCard,
  COURSES,
  CATEGORIES,
  FloatingShapes,
  FM,
});

startAuthKeepAlive();
