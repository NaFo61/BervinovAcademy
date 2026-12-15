// Занятия с ментором: кабинет ученика и панель ментора.

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const LESSON_STATUS = {
  booked: 'Записан',
  done: 'Проведён',
  missed: 'Не пришёл',
  cancelled: 'Отменён',
};

function rub(kop) {
  const value = Number(kop || 0) / 100;
  return value.toLocaleString('ru-RU', {
    style: 'currency',
    currency: 'RUB',
    maximumFractionDigits: 0,
  });
}

function moneyLine(kop) {
  const amount = Number(kop || 0);
  if (amount < 0) return `Долг ${rub(-amount)}`;
  if (amount > 0) return `Переплата ${rub(amount)}`;
  return 'Долга нет';
}

function whenLabel(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (_) {
    return String(iso);
  }
}

function localDay(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function tutoringFetch(path, opts = {}) {
  const tg = window.Telegram && window.Telegram.WebApp;
  const initData = tg && tg.initData;
  if (initData && !window.getAccessToken()) {
    try {
      tg.ready();
      tg.expand();
    } catch (_) { /* вне Telegram */ }
    return window.fetchApiJson(path, {
      ...opts,
      auth: false,
      headers: { ...(opts.headers || {}), Authorization: `tma ${initData}` },
    });
  }
  return window.fetchApiJson(path, { ...opts, auth: true });
}

function LessonsPage({ navigate }) {
  const [me, setMe] = React.useState(null);
  const [lessons, setLessons] = React.useState([]);
  const [day, setDay] = React.useState(() => localDay(1));
  const [duration, setDuration] = React.useState(null);
  const [slots, setSlots] = React.useState([]);
  const [movingId, setMovingId] = React.useState(null);
  const [payRub, setPayRub] = React.useState('');
  const [pendingPay, setPendingPay] = React.useState([]);
  const [error, setError] = React.useState('');
  const [hint, setHint] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const signedIn = !!window.getAccessToken() || !!(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData);

  const reload = React.useCallback(async () => {
    const profile = await tutoringFetch('/api/tutoring/me/');
    setMe(profile);
    const data = await tutoringFetch('/api/tutoring/lessons/');
    setLessons(data.results || []);
    const claims = await tutoringFetch('/api/tutoring/payment-claims/');
    setPendingPay(claims.pending || []);
    const first = (profile.tariffs || [])[0];
    setDuration((current) => current || (first ? first.duration_minutes : null));
    return profile;
  }, []);

  React.useEffect(() => {
    if (!signedIn) {
      setLoading(false);
      return undefined;
    }
    let cancel = false;
    (async () => {
      try {
        await reload();
        if (!cancel) setError('');
      } catch (err) {
        if (!cancel) setError(err.message || 'Не удалось загрузить занятия');
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => { cancel = true; };
  }, [signedIn, reload]);

  React.useEffect(() => {
    if (!me?.can_book || !duration || !day) {
      setSlots([]);
      return undefined;
    }
    let cancel = false;
    tutoringFetch(`/api/tutoring/slots/?date=${day}&duration=${duration}`)
      .then((data) => { if (!cancel) setSlots(data.slots || []); })
      .catch((err) => { if (!cancel) setError(err.message || 'Нет свободного времени'); });
    return () => { cancel = true; };
  }, [me, day, duration]);

  const bookOrMove = async (startsAt) => {
    setBusy(true);
    setError('');
    setHint('');
    try {
      if (movingId) {
        await tutoringFetch(`/api/tutoring/lessons/${movingId}/move/`, {
          method: 'POST',
          body: { starts_at: startsAt },
        });
        setMovingId(null);
        setHint('Занятие перенесено.');
      } else {
        await tutoringFetch('/api/tutoring/lessons/', {
          method: 'POST',
          body: { starts_at: startsAt, duration_minutes: duration },
        });
        setHint('Вы записаны.');
      }
      await reload();
    } catch (err) {
      setError(err.message || 'Не получилось записать');
    } finally {
      setBusy(false);
    }
  };

  const cancelLesson = async (id) => {
    setBusy(true);
    setError('');
    try {
      await tutoringFetch(`/api/tutoring/lessons/${id}/cancel/`, { method: 'POST' });
      setHint('Занятие отменено.');
      await reload();
    } catch (err) {
      setError(err.message || 'Не получилось отменить');
    } finally {
      setBusy(false);
    }
  };

  const linkTelegram = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await window.fetchApiJson('/api/telegram/link/', { method: 'POST', auth: true });
      if (data.start_url) {
        window.open(data.start_url, '_blank', 'noopener');
        setHint('В Telegram нажмите Start, затем обновите эту страницу.');
        return;
      }
      setError('Бот ещё не настроен. Напишите администратору.');
    } catch (err) {
      setError(err.message || 'Не удалось открыть бота');
    } finally {
      setBusy(false);
    }
  };

  const sendPayment = async (event) => {
    event.preventDefault();
    const amount = Math.round(Number(String(payRub).replace(',', '.')) * 100);
    if (!amount || amount < 100) {
      setError('Укажите сумму в рублях.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await tutoringFetch('/api/tutoring/payment-claims/', {
        method: 'POST',
        body: { amount_kop: amount },
      });
      setPayRub('');
      setHint('Отметили оплату. Ментор подтвердит её в кабинете.');
      await reload();
    } catch (err) {
      setError(err.message || 'Не удалось отправить оплату');
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) {
    return (
      <section className="max-w-3xl mx-auto px-5 py-16">
        <h1 className="text-3xl font-extrabold">Занятия</h1>
        <p className="mt-3 text-ink/70">Войдите в кабинет, чтобы увидеть свои занятия.</p>
        <button type="button" onClick={() => navigate(window.Routes.AUTH)} className="mt-6 h-11 px-5 rounded-xl btn-grad text-white font-semibold">
          Войти
        </button>
      </section>
    );
  }

  const upcoming = lessons.filter((item) => item.status === 'booked' && new Date(item.starts_at) >= new Date());
  const history = lessons.filter((item) => !(item.status === 'booked' && new Date(item.starts_at) >= new Date()));

  return (
    <section className="max-w-3xl mx-auto px-5 py-10 space-y-6">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">Занятия</h1>
        <p className="mt-2 text-sm text-ink/60">
          Запись к своему ментору. Подписка с ответами и нейронкой сюда не входит.
        </p>
      </div>
      {error && <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm ring-1 ring-red-200">{error}</div>}
      {hint && <div className="p-4 rounded-xl bg-emerald-50 text-emerald-800 text-sm ring-1 ring-emerald-200">{hint}</div>}
      {loading || !me ? (
        <p className="text-sm text-ink/50">Загрузка…</p>
      ) : me.reason === 'no_access' ? (
        <div className="p-5 rounded-2xl bg-white ring-1 ring-black/[0.06]">
          <p className="font-semibold">Занятия с ментором вам не открыты.</p>
          <p className="mt-2 text-sm text-ink/65">Курс можно решать как раньше. Запись появляется, когда администратор выдаёт доступ.</p>
        </div>
      ) : me.reason === 'no_mentor' ? (
        <div className="p-5 rounded-2xl bg-white ring-1 ring-black/[0.06]">
          <p className="font-semibold">Ментор ещё не назначен.</p>
          <p className="mt-2 text-sm text-ink/65">Когда администратор укажет ментора, здесь появится свободное время.</p>
        </div>
      ) : (
        <>
          {!me.telegram_linked && window.getAccessToken() && (
            <div className="p-4 rounded-2xl bg-amber-50 ring-1 ring-amber-200 text-sm">
              <p>Привяжите Telegram, чтобы приходило напоминание за сутки и за час.</p>
              <button type="button" disabled={busy} onClick={linkTelegram} className="mt-3 h-10 px-4 rounded-xl bg-ink text-white text-sm font-semibold">
                Привязать Telegram
              </button>
            </div>
          )}
          <div className="p-5 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-2">
            <p className="text-sm text-ink/55">Ментор</p>
            <p className="font-semibold">{me.mentor?.name || '—'}</p>
            <p className="text-sm">{moneyLine(me.balance_kop)}</p>
            <form onSubmit={sendPayment} className="flex flex-wrap gap-2 pt-2">
              <input
                value={payRub}
                onChange={(event) => setPayRub(event.target.value)}
                inputMode="decimal"
                placeholder="Сумма, ₽"
                className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm w-36"
              />
              <button type="submit" disabled={busy} className="h-11 px-4 rounded-xl btn-grad text-white text-sm font-semibold">
                Я оплатил
              </button>
            </form>
            {pendingPay.length > 0 && (
              <p className="text-sm text-ink/60">Ждёт подтверждения: {pendingPay.map((item) => rub(item.amount_kop)).join(', ')}</p>
            )}
          </div>
          <div className="p-5 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-4">
            <div className="flex flex-wrap gap-3 items-end">
              <label className="text-sm">
                <span className="block text-ink/55 mb-1">День</span>
                <input type="date" value={day} onChange={(event) => setDay(event.target.value)} className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08]" />
              </label>
              <label className="text-sm">
                <span className="block text-ink/55 mb-1">Длительность</span>
                <select value={duration || ''} onChange={(event) => setDuration(Number(event.target.value))} className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08] bg-white">
                  {(me.tariffs || []).map((tariff) => (
                    <option key={tariff.duration_minutes} value={tariff.duration_minutes}>
                      {tariff.duration_minutes} мин · {rub(tariff.price_kop)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {movingId && <p className="text-sm text-violet-700">Выберите новое время. Текущее занятие отменится только после успешного переноса.</p>}
            {(me.tariffs || []).length === 0 ? (
              <p className="text-sm text-ink/55">Ментор ещё не указал цены. Запись откроется после этого.</p>
            ) : slots.length === 0 ? (
              <p className="text-sm text-ink/55">На этот день свободного времени нет.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {slots.map((slot) => (
                  <button key={slot} type="button" disabled={busy} onClick={() => bookOrMove(slot)} className="h-10 px-3 rounded-xl bg-ink/[0.04] hover:bg-violet-500/10 text-sm font-semibold">
                    {whenLabel(slot)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <LessonList title="Ближайшие" items={upcoming} busy={busy} onCancel={cancelLesson} onMove={setMovingId} movingId={movingId} />
          <LessonList title="Прошедшие" items={history} />
        </>
      )}
    </section>
  );
}

function LessonList({ title, items, busy, onCancel, onMove, movingId }) {
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-bold">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-ink/45">Пока пусто.</p>
      ) : items.map((item) => (
        <article key={item.public_id} className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">{whenLabel(item.starts_at)}</p>
            <p className="text-sm text-ink/55">{LESSON_STATUS[item.status] || item.status} · {rub(item.price_kop)}</p>
          </div>
          <p className="text-sm text-ink/60 mt-1">{item.duration_minutes} мин · {item.mentor?.name}</p>
          {item.homework_status === 'done' && <p className="text-sm text-emerald-700 mt-2">Домашка сдана</p>}
          {item.homework_status === 'not_done' && <p className="text-sm text-amber-700 mt-2">Домашка не сдана</p>}
          {item.learned_note && <p className="text-sm text-ink/70 mt-1">Чему научился: {item.learned_note}</p>}
          {item.status === 'booked' && onCancel && (
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={busy} onClick={() => onMove(movingId === item.public_id ? null : item.public_id)} className="h-9 px-3 rounded-lg text-sm font-semibold ring-1 ring-black/[0.08]">
                {movingId === item.public_id ? 'Отмена переноса' : 'Перенести'}
              </button>
              <button type="button" disabled={busy} onClick={() => onCancel(item.public_id)} className="h-9 px-3 rounded-lg text-sm font-semibold text-rose-600 bg-rose-50">
                Отменить
              </button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

function statsPeriod(mode, offset) {
  const now = new Date();
  if (mode === 'week') {
    const day = now.getDay();
    const mondayOffset = day === 0 ? -6 : 1 - day;
    const from = new Date(now);
    from.setDate(now.getDate() + mondayOffset + offset * 7);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(from.getDate() + 6);
    return {
      from: isoDay(from),
      to: isoDay(to),
      group: 'week',
      label: `${from.getDate()}–${to.getDate()} ${MONTHS_GEN[to.getMonth()]}`,
      headline: `Получено за ${from.getDate()}–${to.getDate()} ${MONTHS_GEN[to.getMonth()]}`,
      forecast: 'Прогноз до конца недели',
    };
  }
  if (mode === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    return {
      from: isoDay(first),
      to: isoDay(last),
      group: 'week',
      label: MONTHS_PREP[first.getMonth()],
      headline: `Получено в ${MONTHS_PREP[first.getMonth()]}`,
      forecast: 'Прогноз до конца месяца',
    };
  }
  const year = now.getFullYear() + offset;
  return {
    from: `${year}-01-01`,
    to: `${year}-12-31`,
    group: 'month',
    label: String(year),
    headline: `Получено в ${year} году`,
    forecast: 'Прогноз до конца года',
  };
}

function isoDay(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const MONTHS_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

function MentorLessonsPanel({ isAdmin, mentors }) {
  const [section, setSection] = React.useState('calendar');
  const [windows, setWindows] = React.useState(() => WEEKDAYS.map(() => ({ on: false, start: '16:00', end: '20:00' })));
  const [timezoneName, setTimezoneName] = React.useState('Europe/Moscow');
  const [tariffs, setTariffs] = React.useState([{ duration_minutes: 60, rub: '2000' }]);
  const [lessons, setLessons] = React.useState([]);
  const [money, setMoney] = React.useState({ pending: [], debtors: [] });
  const [stats, setStats] = React.useState(null);
  const [ice, setIce] = React.useState(null);
  const [statsMode, setStatsMode] = React.useState('month');
  const [statsOffset, setStatsOffset] = React.useState(0);
  const [email, setEmail] = React.useState('');
  const [mentorId, setMentorId] = React.useState('');
  const [error, setError] = React.useState('');
  const [hint, setHint] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [journal, setJournal] = React.useState({});

  const period = React.useMemo(() => statsPeriod(statsMode, statsOffset), [statsMode, statsOffset]);

  const loadStats = React.useCallback(async () => {
    const query = new URLSearchParams({
      from: period.from,
      to: period.to,
      group: period.group,
    });
    const month = await window.fetchApiJson(`/api/tutoring/stats/?${query}`, { auth: true });
    setStats(month);
  }, [period.from, period.to, period.group]);

  const load = React.useCallback(async () => {
    const [availability, price, rows, claims, iceStatus] = await Promise.all([
      window.fetchApiJson('/api/tutoring/availability/', { auth: true }),
      window.fetchApiJson('/api/tutoring/tariffs/', { auth: true }),
      window.fetchApiJson('/api/tutoring/lessons/', { auth: true }),
      window.fetchApiJson('/api/tutoring/payment-claims/', { auth: true }),
      window.fetchApiJson('/api/tutoring/ice/status/', { auth: true }).catch(() => null),
    ]);
    setTimezoneName(availability.timezone || 'Europe/Moscow');
    setWindows(WEEKDAYS.map((_, index) => {
      const found = (availability.windows || []).find((item) => item.weekday === index);
      return found
        ? { on: true, start: found.start, end: found.end }
        : { on: false, start: '16:00', end: '20:00' };
    }));
    const nextTariffs = (price.tariffs || []).map((item) => ({
      duration_minutes: item.duration_minutes,
      rub: String(item.price_kop / 100),
    }));
    setTariffs(nextTariffs.length ? nextTariffs : [{ duration_minutes: 60, rub: '2000' }]);
    const loaded = rows.results || [];
    setLessons(loaded);
    setJournal(Object.fromEntries(loaded.map((item) => [item.public_id, {
      homework_status: item.homework_status || '',
      learned_note: item.learned_note || '',
    }])));
    setMoney(claims || { pending: [], debtors: [] });
    setIce(iceStatus);
  }, []);

  React.useEffect(() => {
    let cancel = false;
    load().catch((err) => { if (!cancel) setError(err.message || 'Не удалось загрузить занятия'); });
    return () => { cancel = true; };
  }, [load]);

  React.useEffect(() => {
    if (section !== 'stats') return undefined;
    let cancel = false;
    setStats(null);
    loadStats().catch((err) => { if (!cancel) setError(err.message || 'Не удалось загрузить статистику'); });
    return () => { cancel = true; };
  }, [section, loadStats]);

  const linkIce = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await window.fetchApiJson('/api/tutoring/ice/link/', {
        method: 'POST',
        auth: true,
        body: {},
      });
      setIce(data.status || data);
      setHint('Кабинет бота привязан.');
      await loadStats();
    } catch (err) {
      setError(err.message || 'Не удалось привязать кабинет бота');
    } finally {
      setBusy(false);
    }
  };

  const saveWindows = async () => {
    setBusy(true);
    setError('');
    try {
      await window.fetchApiJson('/api/tutoring/availability/', {
        method: 'PUT',
        auth: true,
        body: {
          timezone: timezoneName,
          windows: windows.flatMap((item, weekday) => (
            item.on ? [{ weekday, start: item.start, end: item.end }] : []
          )),
        },
      });
      setHint('Расписание сохранено.');
    } catch (err) {
      setError(err.message || 'Не удалось сохранить окна');
    } finally {
      setBusy(false);
    }
  };

  const saveTariffs = async () => {
    setBusy(true);
    setError('');
    try {
      await window.fetchApiJson('/api/tutoring/tariffs/', {
        method: 'PUT',
        auth: true,
        body: {
          tariffs: tariffs.map((item) => ({
            duration_minutes: Number(item.duration_minutes),
            price_kop: Math.round(Number(String(item.rub).replace(',', '.')) * 100),
          })),
        },
      });
      setHint('Цены сохранены.');
    } catch (err) {
      setError(err.message || 'Не удалось сохранить цены');
    } finally {
      setBusy(false);
    }
  };

  const act = async (path) => {
    setBusy(true);
    setError('');
    try {
      await window.fetchApiJson(path, { method: 'POST', auth: true });
      await load();
    } catch (err) {
      setError(err.message || 'Не получилось');
    } finally {
      setBusy(false);
    }
  };

  const saveJournal = async (publicId) => {
    const draft = journal[publicId] || { homework_status: '', learned_note: '' };
    setBusy(true);
    setError('');
    try {
      await window.fetchApiJson(`/api/tutoring/lessons/${publicId}/notes/`, {
        method: 'POST',
        auth: true,
        body: {
          homework_status: draft.homework_status,
          learned_note: draft.learned_note,
        },
      });
      setHint('Заметка сохранена.');
      await load();
    } catch (err) {
      setError(err.message || 'Не удалось сохранить заметку');
    } finally {
      setBusy(false);
    }
  };

  const grant = async (event) => {
    event.preventDefault();
    if (!email.trim() || !mentorId) {
      setError('Укажите почту ученика и ментора.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await window.fetchApiJson('/api/tutoring/access/', {
        method: 'POST',
        auth: true,
        body: {
          email: email.trim(),
          enabled: true,
          mentor_public_id: mentorId || null,
        },
      });
      setHint('Доступ к занятиям включён.');
      setEmail('');
    } catch (err) {
      setError(err.message || 'Не удалось выдать доступ');
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    ['calendar', 'Окна'],
    ['prices', 'Цены'],
    ['list', 'Записи'],
    ['study', 'Домашка'],
    ['money', 'Оплаты'],
    ['stats', 'Статистика'],
  ];

  return (
    <div className="space-y-4">
      {error && <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm ring-1 ring-red-200">{error}</div>}
      {hint && <div className="p-4 rounded-xl bg-emerald-50 text-emerald-800 text-sm ring-1 ring-emerald-200">{hint}</div>}
      {ice && (
        <div className={`p-4 rounded-2xl text-sm ring-1 ${ice.ice_linked ? 'bg-emerald-50 ring-emerald-200 text-emerald-900' : 'bg-amber-50 ring-amber-200 text-amber-950'}`}>
          <p className="font-semibold">Кабинет в Telegram-боте</p>
          {ice.ice_linked ? (
            <p className="mt-1">
              Привязан: {ice.tutor?.display_name || 'репетитор'} · статус {ice.tutor?.status || '—'}
              {ice.tutor?.ice_tutor_id ? ` · id ${ice.tutor.ice_tutor_id}` : ''}
              {money?.source === 'ice' || stats?.source === 'ice' ? ' · цифры из бота' : ''}
            </p>
          ) : (
            <p className="mt-1">{ice.hint || 'Нужна привязка Telegram и инвайт репетитора.'}</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {!ice.telegram_linked && (
              <a href="/profile-edit" className="h-9 px-3 rounded-lg text-sm font-semibold bg-white ring-1 ring-black/10 inline-flex items-center">Привязать Telegram</a>
            )}
            {ice.bot_url && (
              <a href={ice.bot_url} target="_blank" rel="noreferrer" className="h-9 px-3 rounded-lg text-sm font-semibold bg-white ring-1 ring-black/10 inline-flex items-center">
                Открыть @{ice.bot_username || 'бот'}
              </a>
            )}
            {ice.ice_enabled && !ice.ice_linked && (
              <button type="button" disabled={busy} onClick={linkIce} className="h-9 px-3 rounded-lg text-sm font-semibold btn-grad text-white">
                {ice.telegram_linked ? 'Привязать кабинет' : 'Привязать по Telegram / обновить'}
              </button>
            )}

          </div>
        </div>
      )}
      {isAdmin && (
        <form onSubmit={grant} className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-3">
          <p className="font-semibold">Выдать занятия ученику с Авито</p>
          <p className="text-sm text-ink/60">Подписка при этом не включается. Ученик платит за каждое занятие.</p>
          <div className="flex flex-wrap gap-2">
            <input value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Почта ученика" className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm min-w-[220px]" />
            <select value={mentorId} onChange={(event) => setMentorId(event.target.value)} className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08] bg-white text-sm">
              <option value="">Ментор</option>
              {(mentors || []).map((mentor) => (
                <option key={mentor.public_id} value={mentor.public_id}>
                  {(mentor.first_name || '') + ' ' + (mentor.last_name || '')} {mentor.email ? `(${mentor.email})` : ''}
                </option>
              ))}
            </select>
            <button type="submit" disabled={busy} className="h-11 px-4 rounded-xl btn-grad text-white text-sm font-semibold">Включить</button>
          </div>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" onClick={() => setSection(id)} className={`h-10 px-4 rounded-xl text-sm font-semibold ${section === id ? 'bg-ink text-white' : 'bg-white ring-1 ring-black/[0.06]'}`}>
            {label}
          </button>
        ))}
      </div>
      {section === 'calendar' && (
        <div className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-3">
          <label className="text-sm block">
            <span className="text-ink/55">Часовой пояс</span>
            <input value={timezoneName} onChange={(event) => setTimezoneName(event.target.value)} className="mt-1 h-11 px-3 rounded-xl ring-1 ring-black/[0.08] block w-full max-w-xs" />
          </label>
          {windows.map((item, index) => (
            <div key={WEEKDAYS[index]} className="flex flex-wrap items-center gap-2 text-sm">
              <label className="w-16 font-semibold">
                <input type="checkbox" className="mr-2" checked={item.on} onChange={(event) => {
                  const next = windows.slice();
                  next[index] = { ...item, on: event.target.checked };
                  setWindows(next);
                }} />
                {WEEKDAYS[index]}
              </label>
              <input type="time" value={item.start} disabled={!item.on} onChange={(event) => {
                const next = windows.slice();
                next[index] = { ...item, start: event.target.value };
                setWindows(next);
              }} className="h-10 px-2 rounded-lg ring-1 ring-black/[0.08]" />
              <span>—</span>
              <input type="time" value={item.end} disabled={!item.on} onChange={(event) => {
                const next = windows.slice();
                next[index] = { ...item, end: event.target.value };
                setWindows(next);
              }} className="h-10 px-2 rounded-lg ring-1 ring-black/[0.08]" />
            </div>
          ))}
          <button type="button" disabled={busy} onClick={saveWindows} className="h-11 px-4 rounded-xl btn-grad text-white text-sm font-semibold">Сохранить окна</button>
        </div>
      )}
      {section === 'prices' && (
        <div className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-3">
          {tariffs.map((item, index) => (
            <div key={index} className="flex flex-wrap gap-2">
              <input type="number" min="15" value={item.duration_minutes} onChange={(event) => {
                const next = tariffs.slice();
                next[index] = { ...item, duration_minutes: event.target.value };
                setTariffs(next);
              }} className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08] w-28" />
              <input value={item.rub} onChange={(event) => {
                const next = tariffs.slice();
                next[index] = { ...item, rub: event.target.value };
                setTariffs(next);
              }} placeholder="Цена, ₽" className="h-11 px-3 rounded-xl ring-1 ring-black/[0.08] w-32" />
            </div>
          ))}
          <div className="flex gap-2">
            <button type="button" onClick={() => setTariffs(tariffs.concat([{ duration_minutes: 90, rub: '' }]))} className="h-10 px-3 rounded-xl ring-1 ring-black/[0.08] text-sm font-semibold">Ещё цена</button>
            <button type="button" disabled={busy} onClick={saveTariffs} className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold">Сохранить цены</button>
          </div>
        </div>
      )}
      {section === 'list' && (
        <div className="space-y-2">
          {lessons.length === 0 && <p className="text-sm text-ink/50">Записей нет.</p>}
          {lessons.map((item) => (
            <article key={item.public_id} className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06]">
              <p className="font-semibold">{whenLabel(item.starts_at)} · {item.student?.name}</p>
              <p className="text-sm text-ink/55">{LESSON_STATUS[item.status]} · {item.duration_minutes} мин · {rub(item.price_kop)}</p>
              {item.status === 'booked' && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => act(`/api/tutoring/lessons/${item.public_id}/done/`)} className="h-9 px-3 rounded-lg text-sm font-semibold bg-emerald-50 text-emerald-800">Проведён</button>
                  <button type="button" disabled={busy} onClick={() => act(`/api/tutoring/lessons/${item.public_id}/missed/`)} className="h-9 px-3 rounded-lg text-sm font-semibold bg-amber-50 text-amber-800">Не пришёл</button>
                  <button type="button" disabled={busy} onClick={() => act(`/api/tutoring/lessons/${item.public_id}/cancel/`)} className="h-9 px-3 rounded-lg text-sm font-semibold text-rose-600 bg-rose-50">Отменить</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {section === 'study' && (
        <div className="space-y-3">
          <p className="text-sm text-ink/60">После занятия отметьте, сдал ли ученик домашку, и коротко запишите, чему научился.</p>
          {lessons.filter((item) => item.status === 'done' && item.homework_status !== 'done').length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-50 ring-1 ring-amber-200 text-sm">
              <p className="font-semibold mb-1">Ещё не отметили «сдал»</p>
              {lessons.filter((item) => item.status === 'done' && item.homework_status !== 'done').map((item) => (
                <p key={item.public_id}>{item.student?.name} · {whenLabel(item.starts_at)}</p>
              ))}
            </div>
          )}
          {lessons.filter((item) => item.status !== 'cancelled').length === 0 && <p className="text-sm text-ink/50">Занятий пока нет.</p>}
          {lessons.filter((item) => item.status !== 'cancelled').map((item) => {
            const draft = journal[item.public_id] || { homework_status: '', learned_note: '' };
            return (
              <article key={item.public_id} className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06] space-y-3">
                <p className="font-semibold">{item.student?.name} · {whenLabel(item.starts_at)}</p>
                <p className="text-sm text-ink/55">{LESSON_STATUS[item.status]}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setJournal({ ...journal, [item.public_id]: { ...draft, homework_status: 'done' } })} className={`h-9 px-3 rounded-lg text-sm font-semibold ${draft.homework_status === 'done' ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-800'}`}>Сдал</button>
                  <button type="button" onClick={() => setJournal({ ...journal, [item.public_id]: { ...draft, homework_status: 'not_done' } })} className={`h-9 px-3 rounded-lg text-sm font-semibold ${draft.homework_status === 'not_done' ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-800'}`}>Не сдал</button>
                </div>
                <label className="block text-sm">
                  <span className="text-ink/55">Чему научился</span>
                  <textarea value={draft.learned_note} onChange={(event) => setJournal({ ...journal, [item.public_id]: { ...draft, learned_note: event.target.value } })} rows={3} maxLength={2000} className="mt-1 w-full px-3 py-2 rounded-xl ring-1 ring-black/[0.08] text-sm" placeholder="Например: циклы и условие в задаче 17" />
                </label>
                <button type="button" disabled={busy} onClick={() => saveJournal(item.public_id)} className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold">Сохранить</button>
              </article>
            );
          })}
        </div>
      )}
      {section === 'money' && (
        <div className="space-y-4">
          <div>
            <h3 className="font-bold mb-2">Ждут решения</h3>
            {(money.pending || []).length === 0 && <p className="text-sm text-ink/50">Никто не прислал оплату.</p>}
            {(money.pending || []).map((claim) => (
              <article key={claim.public_id} className="p-4 mb-2 rounded-2xl bg-white ring-1 ring-black/[0.06]">
                <p className="font-semibold">{claim.student?.name} · {rub(claim.amount_kop)}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => act(`/api/tutoring/payment-claims/${claim.public_id}/confirm/`)} className="h-9 px-3 rounded-lg text-sm font-semibold bg-emerald-50 text-emerald-800">Подтвердить</button>
                  <button type="button" disabled={busy} onClick={() => act(`/api/tutoring/payment-claims/${claim.public_id}/reject/`)} className="h-9 px-3 rounded-lg text-sm font-semibold text-rose-600 bg-rose-50">Отклонить</button>
                </div>
              </article>
            ))}
          </div>
          <div>
            <h3 className="font-bold mb-2">Не оплатили</h3>
            {(money.debtors || []).length === 0 && <p className="text-sm text-ink/50">Долгов нет.</p>}
            {(money.debtors || []).map((row) => (
              <p key={row.student.public_id} className="text-sm py-1">{row.student.name} · {moneyLine(row.balance_kop)}</p>
            ))}
          </div>
        </div>
      )}
      {section === 'stats' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              ['week', 'Неделя'],
              ['month', 'Месяц'],
              ['year', 'Год'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setStatsMode(id); setStatsOffset(0); }}
                className={`h-10 px-4 rounded-xl text-sm font-semibold ${statsMode === id ? 'bg-ink text-white' : 'bg-white ring-1 ring-black/[0.06]'}`}
              >
                {label}
              </button>
            ))}
            <div className="flex items-center gap-1 ml-auto">
              <button type="button" aria-label="Назад" onClick={() => setStatsOffset((value) => value - 1)} className="h-10 w-10 rounded-xl bg-white ring-1 ring-black/[0.06] font-bold">‹</button>
              <button type="button" aria-label="Вперёд" onClick={() => setStatsOffset((value) => value + 1)} className="h-10 w-10 rounded-xl bg-white ring-1 ring-black/[0.06] font-bold">›</button>
            </div>
          </div>
          {!stats && <p className="text-sm text-ink/50">Загружаем статистику…</p>}
          {stats && (
            <>
              <div className="p-5 rounded-2xl bg-white ring-1 ring-black/[0.06]">
                <p className="text-sm text-ink/55">{period.headline}</p>
                <p className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight">{rub(stats.received_kop)}</p>
                <p className="mt-2 text-sm text-ink/50">{period.forecast}: {rub(stats.forecast_kop)}</p>
                {stats.source === 'ice' && <p className="mt-2 text-xs text-emerald-700">Источник: общий кабинет с ботом</p>}
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <StatCard title="Начислено" value={rub(stats.charged_kop)} />
                <StatCard title="Получено" value={rub(stats.received_kop)} />
                <StatCard title="Прогноз" value={rub(stats.forecast_kop)} />
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <StatCard title="Проведено" value={String(stats.completed_count || 0)} />
                <StatCard title="Отмены" value={String(stats.cancelled_count || 0)} />
                <StatCard title="Не пришёл" value={String(stats.no_show_count || 0)} />
              </div>
              {(stats.buckets || []).length > 0 && (
                <div className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06]">
                  <p className="text-sm font-semibold mb-3">По периодам</p>
                  <StatsBars buckets={stats.buckets} group={stats.group || period.group} />
                </div>
              )}
              {(stats.debtors || []).length > 0 && (
                <div className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06]">
                  <p className="text-sm font-semibold mb-2">Должники</p>
                  {stats.debtors.map((row) => (
                    <p key={row.student_id || row.student?.public_id} className="text-sm py-1">
                      {row.display_name || row.student?.name} · {moneyLine(row.balance_kop)}
                    </p>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StatsBars({ buckets, group }) {
  const maxValue = Math.max(1, ...buckets.map((item) => Math.max(item.charged_kop || 0, item.received_kop || 0, item.forecast_kop || 0)));
  return (
    <div className="flex items-end gap-2 h-28">
      {buckets.map((item) => {
        const start = item.period_start ? new Date(`${item.period_start}T00:00:00`) : null;
        let label = item.period_start || '';
        if (start && !Number.isNaN(start.getTime())) {
          if (group === 'month') label = MONTHS_SHORT[start.getMonth()];
          else {
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            label = `${start.getDate()}–${end.getDate()}`;
          }
        }
        const height = (value) => `${Math.max(4, Math.round((Number(value || 0) / maxValue) * 100))}%`;
        return (
          <div key={item.period_start} className="flex-1 min-w-0 flex flex-col items-center gap-1 h-full justify-end">
            <div className="w-full flex items-end justify-center gap-0.5 h-24">
              <span className="w-1.5 sm:w-2 rounded-sm bg-slate-400" style={{ height: height(item.charged_kop) }} title={`Начислено ${rub(item.charged_kop)}`} />
              <span className="w-1.5 sm:w-2 rounded-sm bg-emerald-600" style={{ height: height(item.received_kop) }} title={`Получено ${rub(item.received_kop)}`} />
              <span className="w-1.5 sm:w-2 rounded-sm bg-amber-400" style={{ height: height(item.forecast_kop) }} title={`Прогноз ${rub(item.forecast_kop)}`} />
            </div>
            <span className="text-[10px] text-ink/50 truncate w-full text-center">{label}</span>
          </div>
        );
      })}
    </div>
  );
}

function StatCard({ title, value }) {
  return (
    <div className="p-4 rounded-2xl bg-white ring-1 ring-black/[0.06]">
      <p className="text-xs text-ink/50">{title}</p>
      <p className="mt-1 text-xl font-extrabold">{value}</p>
    </div>
  );
}

function NativeDayWindows({ api, action, day, scope, busy, version }) {
  const [planner, setPlanner] = React.useState(null);
  const [windows, setWindows] = React.useState([]);
  const [error, setError] = React.useState('');
  const date = new Date(day + 'T12:00:00');
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  const monday = isoDay(date);
  React.useEffect(() => {
    let live = true;
    setPlanner(null);
    setError('');
    api(`admin/weeks/${monday}`).then(next => {
      if (!live) return;
      setPlanner(next);
      setWindows(next.days.find(row => row.date === day)?.windows || []);
    }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [day, monday, scope, version]);
  const change = (index, key, value) => setWindows(rows => rows.map((row, i) => i === index ? { ...row, [key]: value } : row));
  return <details className="rounded-xl bg-white p-4">
    <summary className="font-semibold">Окна для записи · {day}</summary>
    {error && <p role="alert">{error}</p>}
    {planner && <form className="space-y-2 mt-3" onSubmit={e => {
      e.preventDefault();
      action(`admin/day-windows/${day}`, { windows }, 'PUT');
    }}>
      {windows.map((w, index) => <div key={index} className="flex flex-wrap gap-2">
        <input aria-label="Начало окна" type="time" required value={w.start} onChange={e => change(index, 'start', e.target.value)} />
        <input aria-label="Конец окна" type="text" required pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00" value={w.end} onChange={e => change(index, 'end', e.target.value)} />
        <button type="button" className="text-red-700" onClick={() => setWindows(rows => rows.filter((_, n) => n !== index))}>Убрать окно</button>
      </div>)}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={windows.length >= 12} onClick={() => setWindows(rows => [...rows, { start: '16:00', end: '17:00' }])}>Добавить окно</button>
        <button className="rounded-xl bg-slate-100 p-2" disabled={busy}>Сохранить окна</button>
        {planner.status === 'draft' && <button type="button" disabled={busy} onClick={() => action(`admin/weeks/${monday}/publish`, { notify_students: true })}>Опубликовать неделю</button>}
      </div>
    </form>}
  </details>;
}

function NativeSchedule({ tutorMode, isAdmin }) {
  const [day, setDay] = React.useState(() => localDay(0));
  const [view, setView] = React.useState('month');
  const [me, setMe] = React.useState(null);
  const [tariffs, setTariffs] = React.useState([]);
  const [tariff, setTariff] = React.useState('');
  const [tutor, setTutor] = React.useState('');
  const [tutors, setTutors] = React.useState([]);
  const [lessons, setLessons] = React.useState([]);
  const [slots, setSlots] = React.useState({});
  const [moving, setMoving] = React.useState(null);
  const [error, setError] = React.useState('');
  const [students, setStudents] = React.useState([]);
  const [editor, setEditor] = React.useState(null);
  const [balance, setBalance] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [version, setVersion] = React.useState(0);
  const scope = isAdmin && tutor ? `academy_tutor_id=${encodeURIComponent(tutor)}` : '';
  const api = React.useCallback((path, opts = {}) => window.fetchApiJson(`/api/ice/v1/${path}${scope ? (path.includes('?') ? '&' : '?') + scope : ''}`, { ...opts, auth: true }), [scope]);
  React.useEffect(() => {
    if (isAdmin) window.fetchApiJson('/api/ice/tutors/', { auth: true }).then(d => setTutors(d.results || d || [])).catch(e => setError(e.message));
    if (!tutorMode) api('me').then(d => { setMe(d); const t = (d.student_of || []).find(x => x.status === 'active'); if (t) setTutor(String(t.tutor_id)); }).catch(e => setError(e.message));
  }, []);
  React.useEffect(() => {
    if (isAdmin && !tutor) return;
    const date = new Date(day + 'T00:00:00');
    const from = new Date(date.getFullYear(), date.getMonth(), -5);
    const to = new Date(date.getFullYear(), date.getMonth() + 1, 13);
    const range = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
    api(tutorMode ? `admin/lessons?${range}` : `lessons${tutor ? `?tutor_id=${tutor}` : ''}`).then(setLessons).catch(e => setError(e.message));
    if (tutorMode) api('admin/students').then(setStudents).catch(e => setError(e.message));
    if (!tutorMode && tutor) api(`balance?tutor_id=${tutor}`).then(setBalance).catch(e => setError(e.message));
    if (!tutorMode && tutor) api(`me/tariffs?tutor_id=${tutor}`).then(d => { setTariffs(d); setTariff(v => d.some(x => String(x.id) === v) ? v : String(d[0]?.id || '')); }).catch(e => setError(e.message));
  }, [day.slice(0, 7), tutor, tutorMode, version]);
  React.useEffect(() => {
    if (!tutorMode && tariff && tutor) api(`slots?tariff_id=${tariff}&tutor_id=${tutor}&from=${day}&to=${day}`).then(setSlots).catch(e => setError(e.message));
  }, [day, tariff, tutor, version]);
  const action = async (path, body, method = 'POST') => {
    setBusy(true);
    try { setError(''); await api(path, { method, body }); setMoving(null); setEditor(null); setVersion(v => v + 1); }
    catch (e) { setError((e.message || 'Операция не выполнена') + ' Обновите расписание и попробуйте снова.'); setVersion(v => v + 1); }
    finally { setBusy(false); }
  };
  React.useEffect(() => { const refresh = () => setVersion(v => v + 1); window.addEventListener('focus', refresh); return () => window.removeEventListener('focus', refresh); }, []);
  const date = new Date(day + 'T00:00:00');
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return isoDay(d); });
  const selected = (lessons || []).filter(x => {
    const lessonDay = isoDay(new Date(x.starts_at));
    return view === 'list' ? lessonDay.slice(0, 7) === day.slice(0, 7) : lessonDay === day;
  });
  const button = 'px-3 py-2 rounded-xl bg-slate-100 font-semibold text-sm disabled:opacity-50';
  const field = 'rounded-xl border border-slate-200 bg-white p-2';
  const studentName = id => students.find(s => s.id === id)?.display_name || 'Ученик';
  const shift = delta => {
    const next = new Date(date);
    if (view === 'week') next.setDate(next.getDate() + 7 * delta);
    else { next.setDate(1); next.setMonth(next.getMonth() + delta); }
    setDay(isoDay(next));
  };
  const submitEditor = e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const starts = new Date(data.get('starts_at'));
    const body = { starts_at: starts.toISOString(), duration_min: Number(data.get('minutes')), price_kop: Math.round(Number(data.get('price')) * 100) };
    if (editor.id) action(`admin/lessons/${editor.id}`, body, 'PATCH');
    else action('admin/lessons', { ...body, student_id: Number(data.get('student')) });
  };
  return <section className="p-5 space-y-4"><h2 className="text-2xl font-bold">Расписание</h2>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {isAdmin && <select value={tutor} onChange={e => { setTutor(e.target.value); setLessons([]); setSlots({}); setTariff(''); setMoving(null); setEditor(null); }}><option value="">Выберите ментора</option>{tutors.map(t => <option key={t.public_id || t.id} value={t.public_id || t.id}>{t.name || t.display_name || t.email}</option>)}</select>}
    {!tutorMode && (me?.student_of || []).length > 1 && <select value={tutor} onChange={e => { setTutor(e.target.value); setLessons([]); setSlots({}); setTariff(''); setMoving(null); setEditor(null); }}>{me.student_of.filter(x => x.status === 'active').map(x => <option key={x.tutor_id} value={x.tutor_id}>{x.tutor_display_name}</option>)}</select>}
    <div className="flex flex-wrap items-center gap-2">
      <button className={button} aria-label="Предыдущий период" onClick={() => shift(-1)}>‹</button>
      <span className="font-semibold capitalize">{date.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })}</span>
      <button className={button} aria-label="Следующий период" onClick={() => shift(1)}>›</button>
      {[['month','Месяц'],['week','Неделя'],['list','Список']].map(([v,l]) => <button key={v} onClick={() => setView(v)} className="p-2 rounded-lg ring-1 ring-black/10">{l}</button>)}<input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} /></div>
    {view !== 'list' && <div className="grid grid-cols-7 gap-1">{WEEKDAYS.map(x => <span key={x}>{x}</span>)}{(view === 'week' ? days.slice(Math.floor(days.indexOf(day) / 7) * 7, Math.floor(days.indexOf(day) / 7) * 7 + 7) : days).map(d => <button key={d} onClick={() => setDay(d)} className={`p-2 rounded-lg ${d === day ? 'bg-ink text-white' : 'bg-white ring-1 ring-black/10'}`}>{Number(d.slice(8))}{(lessons || []).some(x => isoDay(new Date(x.starts_at)) === d) ? ' •' : ''}</button>)}</div>}
    {!tutorMode && <><select value={tariff} onChange={e => setTariff(e.target.value)}><option value="">Выберите тариф</option>{tariffs.map(t => <option key={t.id} value={t.id}>{t.label} · {t.duration_min} мин · {rub(t.price_kop)}</option>)}</select>{moving && <p>Выберите время для переноса <button onClick={() => setMoving(null)}>Отмена</button></p>}<div className="flex flex-wrap gap-2">{(slots[day] || []).map(s => <button key={s} className="p-2 rounded-lg bg-violet-100" disabled={busy} onClick={() => action(moving ? `lessons/${moving}/reschedule` : 'lessons', moving ? { starts_at: s } : { tutor_id: Number(tutor), tariff_id: Number(tariff), starts_at: s })}>{whenLabel(s)}</button>)}</div></>}
    {tutorMode && (!isAdmin || tutor) && <div className="space-y-3">
      <button className={button} onClick={() => setEditor({})}>Добавить занятие</button>
      {editor && <form key={editor.id || 'new'} onSubmit={submitEditor} className="flex flex-wrap items-end gap-3 rounded-xl bg-white p-4">
        {!editor.id && <label>Ученик <select className={field} name="student" required defaultValue=""><option value="">Выберите</option>{students.filter(x => x.status !== 'archived' && x.status !== 'blocked').map(x => <option key={x.id} value={x.id}>{x.display_name}</option>)}</select></label>}
        <label>Начало <input className={field} name="starts_at" type="datetime-local" required defaultValue={editor.starts_at ? isoDay(new Date(editor.starts_at)) + 'T' + new Date(editor.starts_at).toTimeString().slice(0, 5) : day + 'T16:00'} /></label>
        <label>Минут <input className={field} name="minutes" type="number" defaultValue={editor.duration_min || 60} min="15" max="480" required /></label>
        <label>Цена (₽) <input className={field} name="price" type="number" defaultValue={(editor.price_kop || 0) / 100} min="0" step="0.01" required /></label>
        <button className={button} disabled={busy}>Сохранить</button>
        <button className={button} type="button" onClick={() => setEditor(null)}>Закрыть</button>
      </form>}
      <NativeDayWindows api={api} action={action} day={day} scope={scope} busy={busy} version={version} />
    </div>}
    {!tutorMode && balance && tutor && <details className="rounded-xl bg-white p-4">
      <summary>Баланс · {rub(balance.balance_kop)}</summary>
      {balance.payment_details && <p className="my-2 whitespace-pre-wrap">{balance.payment_details}</p>}
      <form className="flex flex-wrap gap-2 mt-2" onSubmit={e => {
        e.preventDefault();
        const amount = new FormData(e.currentTarget).get('amount');
        action(`payment-claims?tutor_id=${tutor}`, { amount_kop: Math.round(Number(amount) * 100) });
      }}>
        <input aria-label="Сумма в рублях" className={field} type="number" name="amount" min=".01" step=".01" required placeholder="Сумма, ₽" />
        <button disabled={busy} className={button}>Сообщить об оплате</button>
      </form>
    </details>}
    <h3 className="font-bold">{view === 'list' ? 'Занятия за месяц' : whenLabel(day + 'T12:00:00').split(',')[0]}</h3>
    {selected.length === 0 && <p>Занятий нет.</p>}
    {selected.map(x => {
      const editable = x.status === 'pending' || x.status === 'confirmed';
      const states = { pending: 'Ожидает подтверждения', confirmed: 'Запланировано', completed: 'Проведено', cancelled: 'Отменено', no_show: 'Неявка' };
      const commands = { confirm: 'Подтвердить', complete: 'Отметить проведённым', 'no-show': 'Отметить неявку', cancel: 'Отменить' };
      const options = x.status === 'pending' ? ['confirm', 'cancel'] : x.status === 'confirmed' ? ['complete', 'no-show', 'cancel'] : [];
      return <article key={x.id} className="p-3 rounded-xl bg-white ring-1 ring-black/10">
        <p className="font-semibold">{whenLabel(x.starts_at)}{tutorMode ? ' · ' + studentName(x.student_id) : ''}</p>
        <p className="text-sm text-ink/60">{x.duration_min} мин · {states[x.status] || x.status} · {rub(x.price_kop)}</p>
        {editable && <div className="flex flex-wrap gap-2 mt-2">
          {tutorMode ? <>
            <button className={button} disabled={busy} onClick={() => setEditor(x)}>Редактировать</button>
            {options.map(command => <button key={command} className={button} disabled={busy} onClick={() => {
              if (command !== 'cancel' || window.confirm('Отменить занятие?')) action(`admin/lessons/${x.id}/${command}`);
            }}>{commands[command]}</button>)}
          </> : <>
            <button className={button} disabled={busy} onClick={() => { setMoving(x.id); if (x.tariff_id) setTariff(String(x.tariff_id)); }}>Перенести</button>
            <button className={button} disabled={busy} onClick={() => { if (window.confirm('Отменить занятие?')) action(`lessons/${x.id}/cancel`); }}>Отменить</button>
          </>}
        </div>}
      </article>;
    })}
  </section>;
}

function UnifiedLessons({ children, tutorMode, isAdmin }) {
  const [session, setSession] = React.useState(null);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    let live = true;
    window.apiJson('/api/ice/session/', { auth: true })
      .then(data => { if (live) setSession(data); })
      .catch(e => { if (live) setError(e.message || 'Расписание временно недоступно'); });
    return () => { live = false; };
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!session) return <p className="p-5">Загружаем расписание…</p>;
  if (!session.enabled) return children;
  if (!session.linked) return (
    <section className="p-6 rounded-2xl bg-white space-y-4">
      <h2 className="font-bold text-xl">Занятия в Pivovarov ICE</h2>
      <p>Привяжите Telegram в профиле. Расписание и оплаты будут общими на сайте и в боте.</p>
      <a href="/profile-edit" className="inline-flex p-3 rounded-xl btn-grad text-white">Привязать Telegram</a>
    </section>
  );
  return <NativeSchedule tutorMode={tutorMode} isAdmin={isAdmin} />;
}

window.LessonsPage = props => {
  const role = window.parseJwtPayload(window.getAccessToken())?.role;
  return <UnifiedLessons tutorMode={role === 'admin' || role === 'mentor'} isAdmin={role === 'admin'}><LessonsPage {...props} /></UnifiedLessons>;
};
window.MentorLessonsPanel = props => <UnifiedLessons tutorMode isAdmin={props.isAdmin}><MentorLessonsPanel {...props} /></UnifiedLessons>;
