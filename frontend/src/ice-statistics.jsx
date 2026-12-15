// Native ICE statistics, using the Academy API and session.
function IceStatisticsPage() {
  const date = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const now = new Date();
  const [from, setFrom] = React.useState(date(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = React.useState(date(now));
  const [tutor, setTutor] = React.useState('');
  const [tutors, setTutors] = React.useState([]);
  const [data, setData] = React.useState(null);
  const [claims, setClaims] = React.useState([]);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(null);
  const [refresh, setRefresh] = React.useState(0);
  const money = (v) => `${(Number(v || 0) / 100).toLocaleString('ru-RU')} ₽`;
  React.useEffect(() => { window.fetchApiJson('/api/ice/tutors/', {auth:true}).then(x => setTutors(x.results || [])).catch(() => {}); }, []);
  React.useEffect(() => {
    let live = true;
    if (!from || !to || from > to) { setError('Проверьте даты периода'); setLoading(false); return; }
    setLoading(true); setError(''); setData(null); setClaims([]);
    const scope = tutor ? `&academy_tutor_id=${encodeURIComponent(tutor)}` : '';
    Promise.all([
      window.fetchApiJson(`/api/ice/v1/admin/stats?from=${from}&to=${to}&group=week${scope}`, {auth:true}),
      window.fetchApiJson(`/api/ice/v1/admin/payment-claims?${scope.slice(1)}`, {auth:true})
    ]).then(([stats, pending]) => { if (live) { setData(stats); setClaims(Array.isArray(pending) ? pending : []); } })
      .catch(e => { if (live) setError(e.message || 'Не удалось загрузить статистику'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [from, to, tutor, refresh]);
  const confirm = async (id) => {
    setBusy(id); setError('');
    try { await window.fetchApiJson(`/api/ice/v1/admin/payment-claims/${id}/confirm${tutor ? `?academy_tutor_id=${encodeURIComponent(tutor)}` : ''}`, {method:'POST', auth:true}); setRefresh(n => n + 1); }
    catch (e) { setError(e.message || 'Не удалось подтвердить оплату'); }
    finally { setBusy(null); }
  };
  const buckets = data?.buckets || [];
  const max = Math.max(1, ...buckets.map(b => Math.max(b.received_kop || 0, b.charged_kop || 0)));
  return <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
    <h1 className="text-3xl font-bold text-ink">Статистика</h1><p className="mt-2 text-ink/60">Занятия и оплаты за выбранный период</p>
    <div className="mt-6 flex flex-wrap items-end gap-3">
      <label className="text-sm">С <input className="ml-2 rounded-xl border border-ink/15 p-2" type="date" value={from} onChange={e => setFrom(e.target.value)}/></label>
      <label className="text-sm">По <input className="ml-2 rounded-xl border border-ink/15 p-2" type="date" value={to} onChange={e => setTo(e.target.value)}/></label>
      {tutors.length > 0 && <label className="text-sm">Наставник <select className="ml-2 rounded-xl border border-ink/15 p-2" value={tutor} onChange={e => setTutor(e.target.value)}><option value="">Моя статистика</option>{tutors.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    </div>
    {error && <p role="alert" className="mt-5 text-red-700">{error}</p>}{loading && <p className="mt-6 text-ink/60">Загружаем статистику…</p>}
    {data && <>
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Получено',money(data.received_kop)],['Начислено',money(data.charged_kop)],['Прогноз',money(data.forecast_kop)],['Проведено занятий',data.completed_count]].map(([label,value]) => <div key={label} className="rounded-2xl border border-ink/10 bg-white p-5"><div className="text-sm text-ink/60">{label}</div><div className="mt-2 text-2xl font-bold">{value}</div></div>)}</div>
      <section className="mt-6 rounded-2xl border border-ink/10 p-5"><h2 className="text-xl font-semibold">Оплаты и начисления</h2><p className="mt-1 text-sm text-ink/60">Синий — получено, серый — начислено</p><div className="mt-5 space-y-3">{buckets.map(b => <div key={b.period_start} className="grid grid-cols-[90px_1fr] items-center gap-3 text-xs"><span>{b.period_start}</span><div><div className="h-3 rounded bg-sky-500" style={{width:`${Math.max(0,b.received_kop || 0)/max*100}%`}} title={money(b.received_kop)}></div><div className="mt-1 h-3 rounded bg-slate-300" style={{width:`${Math.max(0,b.charged_kop || 0)/max*100}%`}} title={money(b.charged_kop)}></div><span className="text-ink/60">{money(b.received_kop)} / {money(b.charged_kop)}</span></div></div>)}</div></section>
      <section className="mt-6 rounded-2xl border border-ink/10 p-5"><h2 className="text-xl font-semibold">Задолженность</h2>{data.debtors?.length ? data.debtors.map(d => <div key={d.student_id} className="mt-3 flex justify-between gap-4"><span>{d.display_name}</span><span>{money(-d.balance_kop)}</span></div>) : <p className="mt-3 text-ink/60">Задолженности нет</p>}</section>
      <section className="mt-6 rounded-2xl border border-ink/10 p-5"><h2 className="text-xl font-semibold">Оплаты на подтверждении</h2>{claims.length ? claims.map(c => <div key={c.id} className="mt-3 flex flex-wrap items-center justify-between gap-3"><span>Ученик {c.student_id} · {money(c.amount_kop)}</span><button disabled={busy !== null} onClick={() => confirm(c.id)} className="rounded-xl bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50">{busy === c.id ? 'Подтверждаем…' : 'Подтвердить'}</button></div>) : <p className="mt-3 text-ink/60">Нет ожидающих оплат</p>}</section>
    </>}
  </div>;
}
window.IceStatisticsPage = IceStatisticsPage;
