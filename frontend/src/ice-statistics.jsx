const iceStatsMoney = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const iceStatsCompact = new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 });
const iceStatsDate = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
const iceStatsAmount = kop => iceStatsMoney.format(Number(kop || 0) / 100);
const iceStatsISO = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function iceStatsWeek(now = new Date()) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return [iceStatsISO(monday), iceStatsISO(sunday)];
}

function IceFinanceChart({ rows, series, group }) {
  const [selected, setSelected] = React.useState(null);
  const periodLabel = row => {
    const label = iceStatsDate.format(new Date(row.period_start + 'T12:00:00'));
    return group === 'week' ? `Неделя с ${label}` : label;
  };
  const values = rows.flatMap(row => series.map(item => Number(row[item.key]) || 0));
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(100, (high - low) / 3)));
  const step = [1, 2, 2.5, 5, 10].find(n => n * magnitude >= (high - low) / 3) * magnitude;
  const ceiling = Math.max(low === 0 ? step : 0, Math.ceil(high / step) * step);
  const floor = Math.floor(low / step) * step;
  const scale = value => (value - floor) / (ceiling - floor) * 100;
  const ticks = Array.from({ length: Math.round((ceiling - floor) / step) + 1 }, (_, index) => ceiling - index * step);
  const current = rows.find(row => row.period_start === selected) || [...rows].reverse().find(row => series.some(item => row[item.key])) || rows[rows.length - 1];

  if (!rows.length || (high === 0 && low === 0)) {
    return <p className="ice-empty">За этот период денежных операций нет.</p>;
  }
  return <div className="ice-finance-chart">
    <div className="ice-chart-legend">
      {series.map(item => <span key={item.key}><i data-series={item.color} />{item.label}</span>)}
    </div>
    <div className="ice-chart-scroller">
      <div className="ice-chart-grid" style={{ minWidth: `${52 + rows.length * 52}px` }}>
        <div className="ice-chart-axis" aria-hidden="true">
          {ticks.map(tick => <span key={tick} style={{ bottom: `${scale(tick)}%` }}>{iceStatsCompact.format(tick / 100)} ₽</span>)}
        </div>
        <div className="ice-chart-plot">
          <div className="ice-chart-guides" aria-hidden="true">
            {ticks.map(tick => <span key={tick} data-zero={tick === 0} style={{ bottom: `${scale(tick)}%` }} />)}
          </div>
          <div className="ice-chart-weeks" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
            {rows.map(row => {
              const label = iceStatsDate.format(new Date(row.period_start.slice(0, 10) + 'T12:00:00'));
              const detail = series.map(item => `${item.label} ${iceStatsAmount(row[item.key])}`).join(', ');
              return <button type="button" className="ice-chart-week" key={row.period_start} title={detail}
                aria-label={`${periodLabel(row)}. ${detail}`} aria-pressed={current === row}
                onClick={() => setSelected(row.period_start)}>
                <span className="ice-chart-bands" aria-hidden="true">
                  {series.map(item => {
                    const value = Number(row[item.key]) || 0;
                    return <span className="ice-chart-band" key={item.key}>
                      <i data-series={item.color} data-negative={value < 0}
                        style={{ bottom: `${scale(Math.min(0, value))}%`, height: `${Math.abs(value) / (ceiling - floor) * 100}%` }} />
                    </span>;
                  })}
                </span>
                <span className="ice-chart-label">{label}</span>
              </button>;
            })}
          </div>
        </div>
      </div>
    </div>
    <div className="ice-chart-detail" aria-live="polite">
      <span>{periodLabel(current)}</span>
      {series.map(item => <span key={item.key}>{item.label} <strong>{iceStatsAmount(current[item.key])}</strong></span>)}
    </div>
  </div>;
}

function IceStatisticsPage() {
  const [[weekStart, weekEnd]] = React.useState(iceStatsWeek);
  const [from, setFrom] = React.useState(weekStart);
  const [to, setTo] = React.useState(weekEnd);
  const isAdmin = window.parseJwtPayload?.(window.getAccessToken?.())?.role === 'admin';
  const [tutor, setTutor] = React.useState('');
  const [tutors, setTutors] = React.useState([]);
  const [stats, setStats] = React.useState(null);
  const [pending, setPending] = React.useState(null);
  const [tutorError, setTutorError] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [busy, setBusy] = React.useState(null);
  const [refresh, setRefresh] = React.useState(0);
  const scope = isAdmin && tutor ? `academy_tutor_id=${encodeURIComponent(tutor)}` : '';
  const periodKey = `${scope}:${from}:${to}`;
  const valid = from && to && from <= to;
  const group = valid && Date.parse(to) - Date.parse(from) <= 13 * 86400000 ? 'day' : 'week';
  const current = stats?.key === periodKey ? stats : null;
  const claimsResult = pending?.scope === scope ? pending : null;
  const data = current?.data;
  const chartGroup = current?.group || group;
  const claims = claimsResult?.rows;
  const share = data?.tutor_received_kop != null;
  const key = name => `${share && name !== 'forecast' ? 'tutor_' : ''}${name}_kop`;

  React.useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    window.fetchApiJson('/api/ice/tutors/', { auth: true })
      .then(result => { if (live) setTutors(result.results || []); })
      .catch(e => {
        if (live)
          setTutorError(e.message || 'Не удалось загрузить список наставников');
      });
    return () => { live = false; };
  }, [isAdmin]);
  React.useEffect(() => {
    if (!valid) return;
    let live = true;
    const load = bucketGroup => window.fetchApiJson(
      `/api/ice/v1/admin/stats?from=${from}&to=${to}&group=${bucketGroup}${scope ? '&' + scope : ''}`, { auth: true }
    ).then(data => ({ key: periodKey, data, group: bucketGroup }));
    load(group)
      .catch(e => {
        if (group === 'day' && e.status === 400) return load('week');
        throw e;
      })
      .then(result => { if (live) setStats(result); })
      .catch(e => { if (live) setStats({ key: periodKey, error: e.message || 'Не удалось загрузить статистику' }); });
    return () => { live = false; };
  }, [from, to, scope, valid, periodKey, group, refresh]);
  React.useEffect(() => {
    let live = true;
    window.fetchApiJson(`/api/ice/v1/admin/payment-claims${scope ? '?' + scope : ''}`, { auth: true })
      .then(rows => { if (live) setPending({ scope, rows: Array.isArray(rows) ? rows : [] }); })
      .catch(e => { if (live) setPending({ scope, error: e.message || 'Не удалось загрузить заявки' }); });
    return () => { live = false; };
  }, [scope, refresh]);

  const confirm = async id => {
    setBusy(id);
    setActionError('');
    try {
      await window.fetchApiJson(`/api/ice/v1/admin/payment-claims/${id}/confirm${scope ? '?' + scope : ''}`, { method: 'POST', auth: true });
      setPending(previous => previous?.scope === scope && previous.rows
        ? { scope, rows: previous.rows.filter(row => row.id !== id) }
        : previous);
      setRefresh(n => n + 1);
    } catch (e) {
      setActionError(e.message || 'Не удалось подтвердить оплату');
    } finally {
      setBusy(null);
    }
  };

  const buckets = data?.buckets || [];
  const series = [
    { key: key('received'), color: 'received', label: 'Получено' },
    { key: key('charged'), color: 'charged', label: 'Начислено' },
    { key: key('forecast'), color: 'forecast', label: 'Будущие занятия' },
  ];
  const metrics = data && [
    ['Начислено', iceStatsAmount(data[key('charged')]), share ? `Всего начислено ${iceStatsAmount(data.charged_kop)}` : 'По занятиям за период'],
    ['Ожидается за занятия', iceStatsAmount(data.forecast_kop), 'Будущие подтверждённые занятия в периоде'],
    ['Итого за занятия с прогнозом', iceStatsAmount(data[key('charged')] + data.forecast_kop), 'Начисления и ожидаемая сумма'],
  ];
  const studentNames = new Map((data?.by_student || []).concat(data?.debtors || []).map(row => [String(row.student_id), row.display_name]));
  const retry = () => {
    setStats(null);
    setPending(null);
    setRefresh(n => n + 1);
  };

  return <section className="ice-workspace ice-statistics">
    <header className="ice-heading">
      <div><h1>Статистика</h1><p>Занятия и финансы</p></div>
      <div className="ice-actions">
        <label className="ice-field">Начало периода <input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="ice-field">Конец периода <input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
        <button type="button" className="ice-button" onClick={() => {
          const [start, end] = iceStatsWeek();
          setFrom(start);
          setTo(end);
        }}>Текущая неделя</button>
        {isAdmin && tutors.length > 0 && <label className="ice-field">Наставник <select value={tutor} disabled={busy !== null} onChange={e => {
          setTutor(e.target.value);
          setActionError('');
        }}>
          <option value="">Моя статистика</option>
          {tutors.map(t => <option key={t.public_id || t.id} value={t.public_id || t.id}>{t.name || t.display_name || t.email}</option>)}
        </select></label>}
      </div>
    </header>
    {tutorError && <p className="ice-error" role="alert">{tutorError}</p>}
    {!valid && <p className="ice-error" role="alert">Укажите начало и конец периода. Конец должен быть не раньше начала.</p>}
    {current?.error && <div className="ice-error" role="alert">{current.error}<button className="ice-button" onClick={retry}>Повторить</button></div>}
    <div className="ice-finance-layout">
      <section className="ice-panel ice-finance-hero" aria-busy={!!valid && !current} aria-labelledby="ice-finance-title">
        <div className="ice-finance-head">
          <h2 id="ice-finance-title">Получено за период</h2>
          {data && <>
            <strong className="ice-hero-value">{iceStatsAmount(data[key('received')])}</strong>
            <p className="ice-muted">{chartGroup === 'day' ? 'Оплаты и начисления по дням' : 'Оплаты и начисления по неделям'}{share ? ' · доля наставника' : ''}</p>
          </>}
        </div>
        {data && <IceFinanceChart key={periodKey} rows={buckets} series={series} group={chartGroup} />}
        {!current && valid && <p className="ice-empty" role="status">Загружаем статистику…</p>}
      </section>
      <section className="ice-panel ice-claims" aria-labelledby="ice-claims-title">
        <div className="ice-section-heading">
          <div><h2 id="ice-claims-title">Заявки на оплату</h2><p className="ice-muted">Ожидают подтверждения</p></div>
          {claims && <span className="ice-count ice-count-warm" aria-label={`Заявок: ${claims.length}`}>{claims.length}</span>}
        </div>
        {(actionError || claimsResult?.error) && <div className="ice-error" role="alert">
          {actionError || claimsResult.error}
          {claimsResult?.error && <button className="ice-button" onClick={retry}>Повторить</button>}
        </div>}
        {!claimsResult && <p className="ice-empty" role="status">Загружаем заявки…</p>}
        {claims?.length === 0 && <p className="ice-empty">Новых заявок нет.</p>}
        {claims?.map(row => {
          const name = row.display_name || row.student?.display_name || row.student?.name || studentNames.get(String(row.student_id)) || `Ученик №${row.student_id}`;
          return <div className="ice-finance-row" key={row.id}>
            <div><strong>{name}</strong><span>{iceStatsAmount(row.amount_kop)}</span></div>
            <button type="button" className="ice-button" disabled={busy !== null}
              aria-label={`Подтвердить оплату: ${name}, ${iceStatsAmount(row.amount_kop)}`}
              onClick={() => confirm(row.id)}>{busy === row.id ? 'Подтверждаем…' : 'Подтвердить'}</button>
          </div>;
        })}
      </section>
    </div>
    {data && <>
      <div className="ice-metrics" aria-label="Итоги периода">
        {metrics.map(([label, amount, hint]) => <section key={label} className="ice-panel ice-metric">
          <h2>{label}</h2><strong>{amount}</strong><p className="ice-muted">{hint}</p>
        </section>)}
      </div>
      <div className="ice-finance-layout">
        <section className="ice-panel ice-finance-table" aria-labelledby="ice-students-title">
          <div className="ice-section-heading"><div><h2 id="ice-students-title">По ученикам</h2><p className="ice-muted">{share ? 'Доля наставника за период' : 'Движение денег за период'}</p></div></div>
          {data.by_student?.length ? <div className="ice-table-wrap"><table>
            <thead><tr><th scope="col">Ученик</th><th scope="col">Начислено</th><th scope="col">Получено</th><th scope="col">Ожидается</th></tr></thead>
            <tbody>{data.by_student.map(row => <tr key={row.student_id}>
              <th scope="row">{row.display_name}</th><td>{iceStatsAmount(row[key('charged')])}</td><td>{iceStatsAmount(row[key('received')])}</td><td>{row.forecast_kop == null ? '—' : iceStatsAmount(row.forecast_kop)}</td>
            </tr>)}</tbody>
          </table></div> : <p className="ice-empty">За этот период операций нет.</p>}
        </section>
        <section className="ice-panel ice-claims" aria-labelledby="ice-debt-title">
          <div className="ice-section-heading"><div><h2 id="ice-debt-title">Задолженность</h2><p className="ice-muted">Текущий баланс учеников</p></div></div>
          {data.debtors?.length ? data.debtors.map(row => <div className="ice-debt-row" key={row.student_id}>
            <span>{row.display_name}</span><strong>{iceStatsAmount(-row.balance_kop)}</strong>
          </div>) : <p className="ice-empty">Задолженности нет.</p>}
        </section>
      </div>
    </>}
  </section>;
}
window.IceStatisticsPage = IceStatisticsPage;
