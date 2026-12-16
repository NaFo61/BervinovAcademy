// PROFILE EDIT — изменение имени, био и аватара

const I = window.I;
const FM = window.FM;
const Routes = window.Routes;

function ProfileEditPage({ navigate, hashParams }) {
  const [user, setUser] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [firstName, setFirstName] = React.useState('');
  const [lastName, setLastName] = React.useState('');
  const [bio, setBio] = React.useState('');
  const [avatarFile, setAvatarFile] = React.useState(null);
  const [avatarPreview, setAvatarPreview] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const [saved, setSaved] = React.useState(false);
  const recoveryHeadingRef = React.useRef(null);

  React.useEffect(() => {
    const heading = recoveryHeadingRef.current;
    if (loading || !heading || hashParams?.get('section') !== 'recovery') return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ behavior: 'instant', block: 'start' });
  }, [loading, hashParams]);

  React.useEffect(() => {
    if (!window.getAccessToken()) {
      setLoading(false);
      setError('no_token');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await window.apiJson('/api/users/me/', { auth: true });
        if (cancelled) return;
        setUser(data);
        setFirstName(data.first_name || '');
        setLastName(data.last_name || '');
        setBio(data.bio || '');
        setAvatarPreview(data.avatar ? window.mediaUrl(data.avatar) : '');
        setError('');
      } catch (e) {
        if (!cancelled) setError(e.status === 401 ? 'auth' : (e.message || 'load'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  React.useEffect(() => {
    if (!avatarFile) return;
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatarFile]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaveError('');
    setSaved(false);
    if (!firstName.trim() || !lastName.trim()) {
      setSaveError('Укажи имя и фамилию.');
      return;
    }
    setSaving(true);
    try {
      let data;
      if (avatarFile) {
        const fd = new FormData();
        fd.append('first_name', firstName.trim());
        fd.append('last_name', lastName.trim());
        fd.append('bio', bio.trim());
        fd.append('avatar', avatarFile);
        data = await window.fetchApiForm('/api/users/me/', fd, { method: 'PATCH', auth: true });
      } else {
        data = await window.apiJson('/api/users/me/', {
          method: 'PATCH',
          auth: true,
          body: {
            first_name: firstName.trim(),
            last_name: lastName.trim(),
            bio: bio.trim(),
          },
        });
      }
      setUser(data);
      setSaved(true);
      window.notifyAuthChanged();
      setTimeout(() => navigate(Routes.PROFILE), 700);
    } catch (err) {
      setSaveError(err.message || 'Не удалось сохранить');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3 text-ink/60">
        <span className="w-8 h-8 rounded-full border-2 border-violet-500 border-t-transparent animate-spin"/>
        <div className="text-sm">Загружаем профиль…</div>
      </div>
    );
  }

  if (error === 'no_token' || error === 'auth') {
    return (
      <div className="max-w-md mx-auto px-5 py-20 text-center">
        <div className="text-2xl font-bold">Нужен вход</div>
        <p className="text-sm text-ink/60 mt-2">Войди, чтобы редактировать профиль.</p>
        <button type="button" onClick={() => navigate(Routes.AUTH)}
          className="mt-6 h-11 px-6 rounded-xl btn-grad btn-shimmer text-white text-sm font-semibold">
          Перейти ко входу
        </button>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="max-w-md mx-auto px-5 py-20 text-center">
        <div className="text-2xl font-bold">Не удалось загрузить</div>
        <p className="text-sm text-ink/60 mt-2">{error || 'Ошибка'}</p>
      </div>
    );
  }

  const initials = ((firstName || '').charAt(0) + (lastName || '').charAt(0)).toUpperCase() || '?';

  return (
    <div data-screen-label="Profile Edit" className="min-h-screen pb-16 mesh-bg-dim">
      <div className="max-w-xl mx-auto px-5 sm:px-8 py-10">
        <button type="button" onClick={() => navigate(Routes.PROFILE)}
          className="inline-flex items-center gap-1.5 text-sm text-ink/60 hover:text-violet-600 transition-colors mb-8">
          <I.ChevronRight className="w-4 h-4 rotate-180"/> Назад в профиль
        </button>

        <h1 className="text-3xl font-extrabold tracking-tight">Редактирование профиля</h1>
        <p className="text-sm text-ink/60 mt-2">Имя, фамилия, о себе и фото — видны в публичном профиле.</p>

        <form onSubmit={handleSubmit} className="mt-8 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            <div className="avatar-ring shrink-0">
              {avatarPreview ? (
                <img src={avatarPreview} alt="" className="w-24 h-24 rounded-full object-cover bg-white"/>
              ) : (
                <div className="w-24 h-24 rounded-full bg-white flex items-center justify-center text-3xl font-extrabold grad-text">
                  {initials}
                </div>
              )}
            </div>
            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold uppercase tracking-widest text-ink/55 mb-2">
                Аватар
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setAvatarFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-ink/70 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-violet-500/10 file:text-violet-700 hover:file:bg-violet-500/15"
              />
              <p className="text-xs text-ink/45 mt-1.5">JPG, PNG или WebP</p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Имя" value={firstName} onChange={setFirstName} required />
            <Field label="Фамилия" value={lastName} onChange={setLastName} required />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-widest text-ink/55 mb-2">
              О себе
            </label>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={4}
              maxLength={500}
              placeholder="Кратко о себе, целях обучения…"
              className="w-full rounded-xl border border-black/[0.08] px-4 py-3 text-sm resize-y min-h-[100px] ring-grad"
            />
            <p className="text-xs text-ink/45 mt-1 text-right">{bio.length}/500</p>
          </div>

          {saveError && (
            <p className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{saveError}</p>
          )}
          {saved && (
            <p className="text-sm text-emerald-700 bg-emerald-50 rounded-xl px-4 py-3">Сохранено. Возвращаемся в профиль…</p>
          )}

          <div className="flex flex-wrap gap-3 pt-2">
            <button type="submit" disabled={saving}
              className="h-11 px-6 rounded-xl btn-grad btn-shimmer text-white text-sm font-semibold disabled:opacity-60">
              {saving ? 'Сохраняем…' : 'Сохранить'}
            </button>
            <button type="button" onClick={() => navigate(Routes.PROFILE)}
              className="h-11 px-6 rounded-xl bg-white ring-1 ring-black/[0.08] text-sm font-semibold hover:border-violet-300">
              Отмена
            </button>
          </div>
        </form>

        <EmailVerifySection user={user} onUser={setUser} />

        <RecoveryAccessSection user={user} onUser={setUser} headingRef={recoveryHeadingRef} />

        <div className="mt-6">
          <AccountConnectPanel user={user} onUser={setUser} />
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, required, type = 'text', autoComplete, placeholder, disabled, hint }) {
  return (
    <div>
      <label className="block text-xs font-semibold uppercase tracking-widest text-ink/55 mb-2">
        {label}{required ? ' *' : ''}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="w-full h-11 rounded-xl border border-black/[0.08] px-4 text-sm ring-grad disabled:bg-black/[0.03] disabled:text-ink/55"
      />
      {hint ? <p className="text-xs text-ink/45 mt-1">{hint}</p> : null}
    </div>
  );
}

function EmailVerifySection({ user, onUser }) {
  const email = user?.email || '';
  const verified = !!user?.email_verified;
  const [code, setCode] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [info, setInfo] = React.useState('');
  const [devCode, setDevCode] = React.useState('');
  const [awaitingCode, setAwaitingCode] = React.useState(false);

  if (!email) {
    return (
      <section className="mt-8 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft p-6 sm:p-8">
        <h2 className="text-xl font-extrabold tracking-tight">Подтверждение почты</h2>
        <p className="text-sm text-ink/60 mt-1">
          Сначала укажи email в блоке «Восстановление доступа» ниже — затем можно подтвердить кодом из письма.
        </p>
      </section>
    );
  }

  const sendCode = async () => {
    setBusy(true);
    setErr('');
    setInfo('');
    setDevCode('');
    try {
      const data = await window.apiJson('/api/auth/email-verify/request/', {
        method: 'POST',
        auth: true,
        body: {},
      });
      if (data.email_verified) {
        onUser({ ...user, email_verified: true, recovery: { ...(user.recovery || {}), email_verified: true } });
        setInfo(data.message || 'Почта уже подтверждена.');
        setAwaitingCode(false);
      } else {
        setAwaitingCode(true);
        setInfo(data.message || 'Код отправлен на почту.');
        if (data.dev_code) setDevCode(data.dev_code);
      }
      window.notifyAuthChanged();
    } catch (ex) {
      setErr(ex.message || 'Не удалось отправить код');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (e) => {
    e.preventDefault();
    if (!code.trim()) {
      setErr('Введи код из письма.');
      return;
    }
    setBusy(true);
    setErr('');
    setInfo('');
    try {
      const data = await window.apiJson('/api/auth/email-verify/confirm/', {
        method: 'POST',
        auth: true,
        body: { code: code.trim() },
      });
      if (data.user) onUser(data.user);
      else onUser({ ...user, email_verified: true });
      setCode('');
      setAwaitingCode(false);
      setInfo(data.message || 'Почта подтверждена.');
      window.notifyAuthChanged();
    } catch (ex) {
      setErr(ex.message || 'Неверный код');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-8 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft p-6 sm:p-8 space-y-4">
      <div>
        <h2 className="text-xl font-extrabold tracking-tight">Подтверждение почты</h2>
        <p className="text-sm text-ink/60 mt-1">
          Код придёт на {email}. Нужен, чтобы восстановить пароль и убедиться, что почта твоя.
        </p>
      </div>

      {verified ? (
        <p className="text-sm font-medium text-emerald-700 bg-emerald-50 rounded-xl px-4 py-3">
          Почта подтверждена
        </p>
      ) : (
        <>
          <p className="text-sm text-amber-800 bg-amber-50 rounded-xl px-4 py-3">
            Почта ещё не подтверждена
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={sendCode}
              className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-50">
              {awaitingCode ? 'Отправить код ещё раз' : 'Отправить код'}
            </button>
          </div>
          {awaitingCode || devCode ? (
            <form onSubmit={confirm} className="space-y-3 pt-1">
              <Field
                label="Код из письма"
                value={code}
                onChange={setCode}
                placeholder="6 цифр"
                autoComplete="one-time-code"
              />
              {devCode ? (
                <p className="text-xs text-ink/45">Dev-код: <span className="font-mono">{devCode}</span></p>
              ) : null}
              <button type="submit" disabled={busy}
                className="h-10 px-4 rounded-xl ring-1 ring-black/[0.08] text-sm font-semibold disabled:opacity-50">
                Подтвердить
              </button>
            </form>
          ) : null}
        </>
      )}
      {err ? <p className="text-sm text-red-600">{err}</p> : null}
      {info ? <p className="text-sm text-emerald-700">{info}</p> : null}
    </section>
  );
}

function RecoveryAccessSection({ user, onUser, headingRef }) {
  const recovery = user?.recovery || {};
  const hasPassword = !!recovery.has_usable_password;
  const hasEmail = !!recovery.has_email;
  const hasPhone = !!recovery.has_phone;
  const ready = !!recovery.ready;

  const [password, setPassword] = React.useState('');
  const [passwordConfirm, setPasswordConfirm] = React.useState('');
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [okMsg, setOkMsg] = React.useState('');

  const statusLine = ready
    ? (hasEmail && hasPhone
      ? 'Можно войти и без VK/Яндекса.'
      : 'Можно войти и без VK/Яндекса. Можно добавить ещё email/телефон.')
    : 'Пока нет полного запасного входа: нужен пароль и хотя бы один контакт.';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErr('');
    setOkMsg('');
    const body = {};
    if (password || passwordConfirm) {
      body.password = password;
      body.password_confirm = passwordConfirm;
      if (hasPassword) body.current_password = currentPassword;
    }
    if (!hasEmail && email.trim()) body.email = email.trim();
    if (!hasPhone && phone.trim()) body.phone = phone.trim();
    if (!body.password && !body.email && !body.phone) {
      setErr('Укажи пароль и/или контакт для сохранения.');
      return;
    }
    setBusy(true);
    try {
      const data = await window.apiJson('/api/auth/recovery/setup/', {
        method: 'POST',
        auth: true,
        body,
      });
      onUser(data);
      setPassword('');
      setPasswordConfirm('');
      setCurrentPassword('');
      setEmail('');
      setPhone('');
      setOkMsg('Сохранено.');
      window.notifyAuthChanged();
    } catch (ex) {
      setErr(ex.message || 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-8 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft p-6 sm:p-8 space-y-5">
      <div>
        <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-24 text-xl font-extrabold tracking-tight">
          Восстановление доступа
        </h2>
        <p className="text-sm text-ink/60 mt-1">
          Пароль и контакты на случай, если вход через VK или Яндекс станет недоступен.
        </p>
      </div>

      <div className="rounded-xl bg-black/[0.03] px-4 py-3 text-sm space-y-1.5">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-ink/70">
          <span>Пароль: {hasPassword ? 'есть' : 'нет'}</span>
          <span>
            Email: {hasEmail ? (user.email || 'есть') : 'нет'}
            {hasEmail ? (user.email_verified ? ' · подтверждён' : ' · не подтверждён') : ''}
          </span>
          <span>Телефон: {hasPhone ? (user.phone || 'есть') : 'нет'}</span>
        </div>
        <p className={`text-sm ${ready ? 'text-emerald-700' : 'text-ink/60'}`}>{statusLine}</p>
        <p className="text-xs text-ink/45">
          Можно указать оба контакта — так надёжнее. Для восстановления хватит и одного.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {!hasPassword ? (
          <>
            <Field
              label="Новый пароль"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete="new-password"
            />
            <Field
              label="Повтор пароля"
              type="password"
              value={passwordConfirm}
              onChange={setPasswordConfirm}
              autoComplete="new-password"
            />
          </>
        ) : (
          <details className="rounded-xl border border-black/[0.06] px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-ink/70">Сменить пароль</summary>
            <div className="mt-3 space-y-3">
              <Field
                label="Текущий пароль"
                type="password"
                value={currentPassword}
                onChange={setCurrentPassword}
                autoComplete="current-password"
              />
              <Field
                label="Новый пароль"
                type="password"
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
              />
              <Field
                label="Повтор пароля"
                type="password"
                value={passwordConfirm}
                onChange={setPasswordConfirm}
                autoComplete="new-password"
              />
            </div>
          </details>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          {hasEmail ? (
            <Field label="Email" value={user.email || ''} onChange={() => {}} disabled hint="Уже задан" />
          ) : (
            <Field
              label="Email"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="you@example.com"
              autoComplete="email"
            />
          )}
          {hasPhone ? (
            <Field label="Телефон" value={user.phone || ''} onChange={() => {}} disabled hint="Уже задан" />
          ) : (
            <Field
              label="Телефон"
              type="tel"
              value={phone}
              onChange={setPhone}
              placeholder="+79001234567"
              autoComplete="tel"
            />
          )}
        </div>

        {err && <p className="text-sm text-red-600 bg-red-50 rounded-xl px-4 py-3">{err}</p>}
        {okMsg && <p className="text-sm text-emerald-700 bg-emerald-50 rounded-xl px-4 py-3">{okMsg}</p>}

        <button
          type="submit"
          disabled={busy}
          className="h-11 px-6 rounded-xl btn-grad btn-shimmer text-white text-sm font-semibold disabled:opacity-60"
        >
          {busy ? 'Сохраняем…' : 'Сохранить восстановление'}
        </button>
      </form>
    </section>
  );
}

function AccountConnectPanel({ user, onUser }) {
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [hint, setHint] = React.useState('');
  const [unlinkProvider, setUnlinkProvider] = React.useState(null);
  const [confirmTelegram, setConfirmTelegram] = React.useState(false);
  const telegram = user?.telegram || {};
  const oauth = user?.oauth || {};

  const refreshMe = async () => {
    const data = await window.apiJson('/api/users/me/', { auth: true });
    onUser(data);
  };

  const startLink = async (provider) => {
    setBusy(true); setErr('');
    try {
      const redirectUri = `${window.location.origin}/auth-callback`;
      const data = await window.apiJson(
        `/api/auth/oauth/${provider}/start/?redirect_uri=${encodeURIComponent(redirectUri)}`,
      );
      if (data.state) sessionStorage.setItem('oauth_state', data.state);
      sessionStorage.setItem('oauth_provider', provider);
      sessionStorage.setItem('oauth_redirect_uri', data.redirect_uri || redirectUri);
      sessionStorage.setItem('oauth_mode', 'link');
      if (data.code_verifier) sessionStorage.setItem('oauth_code_verifier', data.code_verifier);
      else sessionStorage.removeItem('oauth_code_verifier');
      if (data.authorize_url) {
        window.location.href = data.authorize_url;
        return;
      }
      setErr('OAuth не настроен на сервере.');
    } catch (e) {
      setErr(e.message || 'Не удалось начать привязку');
    } finally {
      setBusy(false);
    }
  };

  const unlink = (provider) => setUnlinkProvider(provider);

  const confirmUnlink = async () => {
    const provider = unlinkProvider;
    setUnlinkProvider(null);
    if (!provider) return;
    setBusy(true); setErr('');
    try {
      await window.apiJson(`/api/auth/oauth/${provider}/unlink/`, {
        method: 'POST',
        auth: true,
      });
      await refreshMe();
    } catch (e) {
      setErr(e.message || 'Не удалось отвязать');
    } finally {
      setBusy(false);
    }
  };

  const [challenge, setChallenge] = React.useState(null);
  const [code, setCode] = React.useState('');
  const confirmIce = async (event) => {
    event.preventDefault();
    setBusy(true); setErr('');
    try {
      await window.apiJson('/api/telegram/confirm/', { method: 'POST', auth: true, body: { code } });
      setChallenge(null); setCode(''); setHint('Кабинет Pivovarov ICE подключён.');
      await refreshMe();
    } catch (e) {
      setErr(e.message || 'Проверь код из бота');
    } finally { setBusy(false); }
  };

  const linkTelegram = async () => {
    setBusy(true); setErr(''); setHint('');
    try {
      const data = await window.apiJson('/api/telegram/link/', { method: 'POST', auth: true });
      if (data.start_url) {
        window.open(data.start_url, '_blank', 'noopener');
        setCode('');
        setChallenge(data.confirm ? data.start_url : null);
        setHint(data.confirm ? 'Нажми Start в Pivovarov ICE и введи код из сообщения. Он действует 5 минут.' : 'В Telegram нажми Start. Потом обнови статус здесь.');
        return;
      }
      setErr('Бот ещё не настроен. Напиши администратору.');
    } catch (e) {
      setErr(e.message || 'Не удалось открыть бота');
    } finally {
      setBusy(false);
    }
  };

  const confirmUnlinkTelegram = async () => {
    setConfirmTelegram(false);
    setBusy(true); setErr(''); setHint('');
    try {
      await window.apiJson('/api/telegram/link/', { method: 'DELETE', auth: true });
      await refreshMe();
    } catch (e) {
      setErr(e.message || 'Не удалось отвязать Telegram');
    } finally {
      setBusy(false);
    }
  };

  const unlinkLabel = unlinkProvider === 'yandex' ? 'Яндекс' : unlinkProvider === 'vk' ? 'VK' : '';
  const tgName = telegram.username ? `@${telegram.username}` : 'аккаунт';

  return (
    <div className="space-y-3">
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={!!unlinkProvider}
          title={`Отвязать ${unlinkLabel}?`}
          body="Вход через эту соцсеть перестанет работать, пока не привяжете снова."
          confirmLabel="Отвязать"
          cancelLabel="Оставить"
          danger
          onConfirm={confirmUnlink}
          onCancel={() => setUnlinkProvider(null)}
        />
      )}
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={confirmTelegram}
          title="Отвязать Telegram?"
          body="Бот перестанет писать в этот чат, пока не привяжете снова."
          confirmLabel="Отвязать"
          cancelLabel="Оставить"
          danger
          onConfirm={confirmUnlinkTelegram}
          onCancel={() => setConfirmTelegram(false)}
        />
      )}
      <div className="rounded-2xl ring-1 ring-sky-200/80 bg-sky-50/50 p-4 sm:p-5 space-y-3">
        <div className="min-w-0 flex-1">
          <div className="font-bold text-ink">Telegram</div>
          <p className="text-sm text-ink/60 mt-0.5">
            Привяжи Telegram для доступа к занятиям и уведомлениям школы.
          </p>
          {telegram.linked ? (
            <p className="text-sm text-emerald-700 mt-2 font-medium">Привязан {tgName}</p>
          ) : (
            <p className="text-sm text-ink/45 mt-2">Пока не привязан</p>
          )}
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        {hint && <p className="text-sm text-ink/70">{hint}</p>}
        <div className="flex flex-wrap gap-2">
          {challenge && !telegram.linked && (
            <form onSubmit={confirmIce} className="flex flex-wrap gap-2 items-center w-full">
              <a href={challenge} target="_blank" rel="noopener noreferrer" className="text-sm underline">Открыть Pivovarov ICE</a>
              <input aria-label="Код из Telegram" placeholder="6 цифр" inputMode="numeric" autoComplete="one-time-code"
                required pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-28 rounded-xl p-2 bg-white ring-1 ring-black/10" />
              <button type="submit" disabled={busy || code.length !== 6} className="rounded-xl p-2 btn-grad text-white disabled:opacity-50">Подтвердить</button>
            </form>
          )}
          {telegram.linked ? (
            <button type="button" disabled={busy} onClick={() => setConfirmTelegram(true)}
              className="h-10 px-4 rounded-xl text-sm font-semibold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50 disabled:opacity-50">
              Отвязать Telegram
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={linkTelegram}
              className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold disabled:opacity-50">
              {challenge ? 'Новый код' : 'Привязать Telegram'}
            </button>
          )}
          <button type="button" onClick={refreshMe}
            className="h-10 px-4 rounded-xl text-sm font-semibold ring-1 ring-black/[0.08] bg-white hover:bg-black/[0.02]">
            Обновить статус
          </button>
          <button type="button" onClick={() => window.enableWebPushNotifications?.()}
            className="h-10 px-4 rounded-xl text-sm font-semibold ring-1 ring-black/[0.08] bg-white hover:bg-black/[0.02]">
            Уведомления
          </button>
        </div>
      </div>

      <div className="rounded-2xl ring-1 ring-black/[0.06] bg-white p-4 sm:p-5 space-y-3">
        <div className="font-bold text-ink">Вход через соцсети</div>
        <div className="flex flex-wrap gap-2">
          {oauth.yandex ? (
            <button type="button" disabled={busy} onClick={() => unlink('yandex')}
              className="h-10 px-4 rounded-xl text-sm font-semibold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50 disabled:opacity-50">
              Отвязать Яндекс
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => startLink('yandex')}
              className="h-10 px-4 rounded-xl text-sm font-semibold ring-1 ring-black/[0.08] inline-flex items-center gap-2 disabled:opacity-50">
              <I.Yandex className="w-4 h-4" /> Привязать Яндекс
            </button>
          )}
          {oauth.vk ? (
            <button type="button" disabled={busy} onClick={() => unlink('vk')}
              className="h-10 px-4 rounded-xl text-sm font-semibold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50 disabled:opacity-50">
              Отвязать VK
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => startLink('vk')}
              className="h-10 px-4 rounded-xl text-sm font-semibold ring-1 ring-black/[0.08] inline-flex items-center gap-2 disabled:opacity-50">
              <I.VK className="w-4 h-4" /> Привязать VK
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

window.ProfileEditPage = ProfileEditPage;
