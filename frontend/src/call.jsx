// CALL page — видеоконференция через LiveKit

const Routes = window.Routes;
const I = window.I;

const STATUS_LABELS = {
  waiting: 'Ожидание',
  active: 'Началось',
  completed: 'Завершена',
  declined: 'Отклонена',
  cancelled: 'Отменена',
  expired: 'Истекла',
};

const WHITEBOARD_TILE_KEY = 'shared:whiteboard';
const WHITEBOARD_DATA_TOPIC = 'whiteboard_visibility';

function isWhiteboardFeatureEnabled() {
  if (typeof document === 'undefined') return false;
  const meta = document.querySelector('meta[name="whiteboard-enabled"]');
  return meta?.getAttribute('content') !== 'false';
}

const WHITEBOARD_FEATURE_ENABLED = isWhiteboardFeatureEnabled();

/** Живой созвон вне страницы #/call — можно ходить по каталогу/профилю. */
function getCallShell() {
  if (!window.__baCallShell) {
    window.__baCallShell = {
      confId: null,
      room: null,
      snapshot: null,
      listeners: new Set(),
      notify() {
        this.listeners.forEach((fn) => {
          try { fn(this); } catch (_) { /* ignore */ }
        });
      },
      subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
      },
      clear() {
        this.confId = null;
        this.room = null;
        this.snapshot = null;
        this.notify();
      },
      isLive() {
        const room = this.room;
        if (!room || !this.confId) return false;
        const snap = this.snapshot;
        if (snap && ['ended', 'ending', 'error', 'auth'].includes(snap.phase)) {
          return false;
        }
        const state = String(room.state ?? '').toLowerCase();
        if (!state || state === 'disconnected') return false;
        return true;
      },
    };
  }
  return window.__baCallShell;
}

function publishCallShell({ confId, room, snapshot }) {
  const shell = getCallShell();
  shell.confId = confId || null;
  shell.room = room || null;
  shell.snapshot = snapshot || null;
  shell.notify();
  bindCallUnload();
}

function trackSource(LK, name) {
  return LK?.Track?.Source?.[name] || name.toLowerCase();
}

function findLocalPublication(participant, source) {
  if (!participant || source == null) return null;
  if (typeof participant.getTrackPublication === 'function') {
    const found = participant.getTrackPublication(source);
    if (found) return found;
  }
  const maps = [
    participant.trackPublications,
    participant.audioTrackPublications,
    participant.videoTrackPublications,
  ];
  for (const map of maps) {
    if (!map || typeof map.values !== 'function') continue;
    for (const pub of map.values()) {
      if (pub?.source === source) return pub;
    }
  }
  return null;
}

function isPublicationLive(pub) {
  if (!pub?.track) return false;
  if (pub.isMuted === true || pub.track.isMuted === true) return false;
  if (pub.track.mediaStreamTrack?.readyState === 'ended') return false;
  return true;
}

function readLocalMedia(room, LK) {
  const local = room?.localParticipant;
  const mic = findLocalPublication(local, trackSource(LK, 'Microphone'));
  const camera = findLocalPublication(local, trackSource(LK, 'Camera'));
  return {
    micOn: isPublicationLive(mic),
    cameraOn: isPublicationLive(camera),
  };
}

function bindCallUnload() {
  if (window.__baCallUnloadBound) return;
  window.__baCallUnloadBound = true;
  let documentIsUnloading = false;
  window.addEventListener('beforeunload', () => {
    documentIsUnloading = true;
  });
  window.addEventListener('pagehide', (event) => {
    if (event.persisted || !documentIsUnloading) return;
    const shell = getCallShell();
    if (!shell.isLive()) return;
    const token = window.getAccessToken?.();
    const confId = shell.confId;
    if (token && confId) {
      try {
        window.fetch(
          `${window.getApiBase()}/api/communication/conferences/${encodeURIComponent(confId)}/leave/`,
          {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token },
            keepalive: true,
          },
        ).catch(() => {});
      } catch (_) { /* вкладка закрывается */ }
    }
    try { shell.room?.disconnect?.(); } catch (_) { /* ignore */ }
    shell.clear();
  });
}

function participantName(p) {
  if (!p) return 'Участник';
  if (typeof p.name === 'string' && p.name.trim()) return p.name.trim();
  return [p.first_name, p.last_name].filter(Boolean).join(' ').trim() || 'Участник';
}

function callPerson(conference, identity, isLocal, isMentor) {
  const people = [conference?.mentor, conference?.guest].filter(Boolean);
  if (identity) {
    const found = people.find((person) => String(person.public_id) === String(identity));
    if (found) return found;
  }
  if (!conference) return null;
  if (isLocal) return isMentor ? conference.mentor : conference.guest;
  return isMentor ? conference.guest : conference.mentor;
}

function callAvatarUrl(person) {
  const raw = person?.avatar;
  if (!raw || typeof raw !== 'string') return '';
  return window.mediaUrl ? window.mediaUrl(raw) : raw;
}

function CallAvatar({ url, large = false }) {
  const [broken, setBroken] = React.useState(false);
  const size = large ? 'w-24 h-24' : 'w-7 h-7';
  if (url && !broken) {
    return (
      <img
        src={url}
        alt=""
        onError={() => setBroken(true)}
        className={`${size} shrink-0 rounded-full object-cover bg-slate-100 ring-1 ring-black/10`}
      />
    );
  }
  const icon = large ? 'w-12 h-12' : 'w-4 h-4';
  return (
    <span
      aria-hidden="true"
      className={`${size} shrink-0 rounded-full bg-slate-200 text-slate-500 ring-1 ring-black/10 flex items-center justify-center`}
    >
      <svg viewBox="0 0 24 24" className={icon} fill="currentColor">
        <circle cx="12" cy="9" r="3.2" />
        <path d="M6.2 18.5c.8-2.4 2.9-3.8 5.8-3.8s5 1.4 5.8 3.8" />
      </svg>
    </span>
  );
}

/** Собрать смешанный MediaStream из локальных и удалённых аудио LiveKit. */
function collectCallAudioStream(room) {
  if (!room || typeof MediaStream === 'undefined') return null;
  const tracks = [];
  try {
    const local = room.localParticipant;
    if (local) {
      const pubs = local.audioTrackPublications || local.trackPublications;
      if (pubs) {
        pubs.forEach((pub) => {
          const track = pub?.track;
          if (track?.mediaStreamTrack && pub.kind !== 'video') {
            tracks.push(track.mediaStreamTrack);
          } else if (track?.mediaStreamTrack && track.kind === 'audio') {
            tracks.push(track.mediaStreamTrack);
          }
        });
      }
      if (typeof local.getTrackPublication === 'function' || local.audioTrackPublications) {
        const map = local.audioTrackPublications;
        if (map && typeof map.forEach === 'function') {
          map.forEach((pub) => {
            const mst = pub?.track?.mediaStreamTrack;
            if (mst && mst.kind === 'audio') tracks.push(mst);
          });
        }
      }
    }
    room.remoteParticipants?.forEach((p) => {
      const map = p.audioTrackPublications;
      if (map && typeof map.forEach === 'function') {
        map.forEach((pub) => {
          const mst = pub?.track?.mediaStreamTrack;
          if (mst && mst.kind === 'audio') tracks.push(mst);
        });
      }
    });
  } catch (_) { /* ignore */ }
  const unique = [...new Set(tracks.filter(Boolean))];
  if (!unique.length) return null;
  return new MediaStream(unique);
}

function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported?.(type)) return type;
  }
  return '';
}

function trackId(pub, participant, suffix) {
  return [
    participant?.identity || (participant?.isLocal ? 'local' : 'unknown'),
    pub?.source || suffix || 'media',
    pub?.trackSid || pub?.sid || pub?.track?.sid || '',
  ].join(':');
}

function isVideoPublication(pub, LK) {
  const kind = pub?.kind || pub?.track?.kind;
  return kind === LK.Track.Kind.Video || kind === 'video';
}

function isAudioPublication(pub, LK) {
  const kind = pub?.kind || pub?.track?.kind;
  return kind === LK.Track.Kind.Audio || kind === 'audio';
}

function isScreenPublication(pub, LK) {
  return pub?.source === LK.Track.Source.ScreenShare || pub?.source === 'screen_share';
}

function publicationsOf(participant) {
  if (!participant?.trackPublications) return [];
  return Array.from(participant.trackPublications.values());
}

function buildTiles(room, LK) {
  if (!room || !LK) return { tiles: [], audioPubs: [] };
  const participants = [
    room.localParticipant,
    ...Array.from(room.remoteParticipants?.values?.() || []),
  ].filter(Boolean);
  const tiles = [];
  const audioPubs = [];

  participants.forEach((participant) => {
    const pubs = publicationsOf(participant);
    const videoPubs = pubs.filter((pub) => pub?.track && isVideoPublication(pub, LK));
    pubs
      .filter((pub) => !participant.isLocal && pub?.track && isAudioPublication(pub, LK))
      .forEach((pub) => audioPubs.push({ key: trackId(pub, participant, 'audio'), pub }));

    if (videoPubs.length === 0) {
      tiles.push({
        key: `${participant.identity || 'local'}:placeholder`,
        participant,
        publication: null,
        isLocal: Boolean(participant.isLocal),
        isScreen: false,
        label: participant.isLocal ? 'Вы' : participantName(participant),
        placeholder: true,
      });
      return;
    }

    videoPubs.forEach((pub) => {
      const screen = isScreenPublication(pub, LK);
      tiles.push({
        key: trackId(pub, participant, screen ? 'screen' : 'camera'),
        participant,
        publication: pub,
        isLocal: Boolean(participant.isLocal),
        isScreen: screen,
        label: screen
          ? `${participant.isLocal ? 'Ваша' : participantName(participant)} демонстрация`
          : (participant.isLocal ? 'Вы' : participantName(participant)),
        placeholder: false,
      });
    });
  });

  return { tiles, audioPubs };
}

function publishWhiteboardVisibility(room, LK, enabled) {
  if (!room?.localParticipant) return;
  const payload = new TextEncoder().encode(JSON.stringify({ enabled: Boolean(enabled) }));
  try {
    room.localParticipant.publishData(payload, { reliable: true, topic: WHITEBOARD_DATA_TOPIC });
    return;
  } catch (_) { /* older LiveKit signature */ }
  try {
    room.localParticipant.publishData(payload, LK?.DataPacket_Kind?.RELIABLE, { topic: WHITEBOARD_DATA_TOPIC });
  } catch (_) { /* best-effort UI sync */ }
}

function MediaTrack({ publication, muted = false, fit = 'cover' }) {
  const ref = React.useRef(null);

  React.useEffect(() => {
    const track = publication?.track;
    const node = ref.current;
    if (!track || !node) return undefined;
    const el = track.attach();
    el.autoplay = true;
    el.playsInline = true;
    el.muted = muted;
    el.className = `w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`;
    node.innerHTML = '';
    node.appendChild(el);
    if (el.play) el.play().catch(() => {});
    return () => {
      track.detach(el);
      el.remove();
    };
  }, [publication?.trackSid, publication?.track?.sid, muted, fit]);

  return <div ref={ref} className="absolute inset-0" />;
}

function AudioTrack({ publication }) {
  const ref = React.useRef(null);

  React.useEffect(() => {
    const track = publication?.track;
    const node = ref.current;
    if (!track || !node) return undefined;
    const el = track.attach();
    el.autoplay = true;
    // Без controls Chrome прячет audio через display:none и может не играть звук.
    el.controls = true;
    el.setAttribute('controls', '');
    el.style.setProperty('display', 'block', 'important');
    el.style.width = '1px';
    el.style.height = '1px';
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    node.innerHTML = '';
    node.appendChild(el);
    if (el.play) el.play().catch(() => {});
    return () => {
      track.detach(el);
      el.remove();
    };
  }, [publication?.trackSid, publication?.track?.sid]);

  return (
    <div
      ref={ref}
      className="fixed left-0 top-0 h-px w-px overflow-hidden opacity-0 pointer-events-none"
      aria-hidden
      data-call-audio="1"
    />
  );
}

function CallPage({ navigate, hashParams }) {
  const WhiteboardPreviewModal = window.WhiteboardPreviewModal;
  const LessonSummaryModal = window.LessonSummaryModal;
  const confId = hashParams?.get('conf') || null;
  const [phase, setPhase] = React.useState('loading');
  const [error, setError] = React.useState('');
  const [conference, setConference] = React.useState(null);
  const [muted, setMuted] = React.useState(false);
  const [videoOff, setVideoOff] = React.useState(true);
  const [sharing, setSharing] = React.useState(false);
  const [whiteboardEnabled, setWhiteboardEnabled] = React.useState(WHITEBOARD_FEATURE_ENABLED);
  const [mediaWarning, setMediaWarning] = React.useState('');
  const [isMentor, setIsMentor] = React.useState(false);
  const [layoutTick, setLayoutTick] = React.useState(0);
  const [selectedTileKey, setSelectedTileKey] = React.useState(null);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = React.useState(false);
  React.useEffect(() => {
    if (!isPseudoFullscreen) return;
    const escape = e => { if (e.key === 'Escape') setIsPseudoFullscreen(false); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [isPseudoFullscreen]);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [whiteboardOwnerId, setWhiteboardOwnerId] = React.useState('');
  const [whiteboardNotice, setWhiteboardNotice] = React.useState('');
  const [whiteboardSaving, setWhiteboardSaving] = React.useState(false);
  const [whiteboardSaved, setWhiteboardSaved] = React.useState(false);
  const [summaryBusy, setSummaryBusy] = React.useState(false);
  const [endedWhiteboard, setEndedWhiteboard] = React.useState(null);
  const [endedSummary, setEndedSummary] = React.useState(null);
  const [showEndedPreview, setShowEndedPreview] = React.useState(false);
  const [showEndedSummary, setShowEndedSummary] = React.useState(false);
  const [chatOpen, setChatOpen] = React.useState(true);
  const [chatThread, setChatThread] = React.useState(null);
  const [chatLoadError, setChatLoadError] = React.useState('');
  const [callChatUnread, setCallChatUnread] = React.useState(0);
  const [callWhiteboardPreview, setCallWhiteboardPreview] = React.useState(null);
  const [callSummaryPreview, setCallSummaryPreview] = React.useState(null);
  const [confirmMode, setConfirmMode] = React.useState(null);
  const [endKind, setEndKind] = React.useState(null);

  const ChatThreadView = window.ChatThreadView;

  const callRootRef = React.useRef(null);
  const roomRef = React.useRef(null);
  const endSentRef = React.useRef(false);
  const leaveKindRef = React.useRef(null);
  const intentionalLeaveRef = React.useRef(false);
  const joinedAtRef = React.useRef(null);
  const whiteboardEnabledRef = React.useRef(true);
  const audioRecorderRef = React.useRef(null);
  const audioChunksRef = React.useRef([]);
  const LK = window.LivekitClient || window.LiveKit;

  const bumpLayout = React.useCallback(() => {
    setLayoutTick((v) => v + 1);
  }, []);

  // Подхватить уже идущий звонок после ухода на каталог/профиль.
  React.useEffect(() => {
    if (!confId) return;
    const shell = getCallShell();
    if (!shell.isLive() || shell.confId !== confId) return;
    roomRef.current = shell.room;
    const snap = shell.snapshot || {};
    const media = readLocalMedia(shell.room, LK);
    if (snap.conference) setConference(snap.conference);
    if (typeof snap.isMentor === 'boolean') setIsMentor(snap.isMentor);
    setMuted(!media.micOn);
    setVideoOff(!media.cameraOn);
    if (typeof snap.sharing === 'boolean') setSharing(snap.sharing);
    if (snap.joinedAt) joinedAtRef.current = snap.joinedAt;
    setPhase(snap.phase === 'in_call' || snap.phase === 'loading' ? 'in_call' : (snap.phase || 'in_call'));
    bumpLayout();
  }, [confId, bumpLayout]);

  React.useEffect(() => {
    if (!confId || !roomRef.current) return undefined;
    if (!['in_call', 'loading'].includes(phase)) return undefined;
    publishCallShell({
      confId,
      room: roomRef.current,
      snapshot: {
        conference,
        isMentor,
        muted,
        videoOff,
        sharing,
        phase,
        joinedAt: joinedAtRef.current,
      },
    });
    return undefined;
  }, [confId, conference, isMentor, muted, videoOff, sharing, phase, layoutTick]);

  React.useEffect(() => {
    whiteboardEnabledRef.current = whiteboardEnabled;
  }, [whiteboardEnabled]);

  React.useEffect(() => {
    if (!confId || phase !== 'in_call') {
      setChatThread(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setChatLoadError('');
      try {
        const thread = await window.fetchApiJson(
          `/api/communication/chat/threads/open/?conference=${encodeURIComponent(confId)}`,
          { auth: true },
        );
        if (!cancelled) setChatThread(thread);
      } catch (e) {
        if (!cancelled) {
          setChatThread(null);
          setChatLoadError(e.message || 'Не удалось открыть чат');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [confId, phase]);

  React.useEffect(() => {
    if (phase !== 'in_call') return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape' && chatOpen) setChatOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, chatOpen]);

  React.useEffect(() => {
    if (chatOpen) setCallChatUnread(0);
  }, [chatOpen]);

  React.useEffect(() => {
    if (!confId) return undefined;
    const stored = localStorage.getItem(`call-chat-open-${confId}`);
    if (stored === '0') setChatOpen(false);
    return undefined;
  }, [confId]);

  React.useEffect(() => {
    if (!confId) return undefined;
    localStorage.setItem(`call-chat-open-${confId}`, chatOpen ? '1' : '0');
    return undefined;
  }, [confId, chatOpen]);

  React.useEffect(() => {
    if (!WHITEBOARD_FEATURE_ENABLED || !confId || phase !== 'in_call') {
      setWhiteboardOwnerId('');
      return undefined;
    }

    let cancelled = false;
    let timerId = null;

    const fetchToken = async () => {
      try {
        const data = await window.fetchApiJson(
          `/api/communication/conferences/${encodeURIComponent(confId)}/whiteboard/token/`,
          { method: 'POST', auth: true },
        );
        if (!cancelled) setWhiteboardOwnerId(data.owner_public_id || '');
      } catch (_) {
        if (!cancelled) setWhiteboardOwnerId('');
      }
    };

    fetchToken();
    timerId = setInterval(fetchToken, 50 * 60 * 1000);

    return () => {
      cancelled = true;
      if (timerId) clearInterval(timerId);
    };
  }, [confId, phase]);

  // Тихая запись аудио у ментора для AI-конспекта.
  React.useEffect(() => {
    if (!isMentor || phase !== 'in_call' || typeof MediaRecorder === 'undefined') {
      return undefined;
    }
    let stopped = false;
    let retryId = null;

    const stopRecorder = () => {
      const rec = audioRecorderRef.current;
      audioRecorderRef.current = null;
      if (rec && rec.state !== 'inactive') {
        try { rec.stop(); } catch (_) { /* ignore */ }
      }
    };

    const startRecorder = () => {
      if (stopped || audioRecorderRef.current) return;
      const stream = collectCallAudioStream(roomRef.current);
      if (!stream) {
        retryId = setTimeout(startRecorder, 2500);
        return;
      }
      const mime = pickRecorderMime();
      let recorder;
      try {
        recorder = mime
          ? new MediaRecorder(stream, { mimeType: mime })
          : new MediaRecorder(stream);
      } catch (_) {
        retryId = setTimeout(startRecorder, 2500);
        return;
      }
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      try {
        recorder.start(4000);
        audioRecorderRef.current = recorder;
      } catch (_) {
        retryId = setTimeout(startRecorder, 2500);
      }
    };

    startRecorder();
    return () => {
      stopped = true;
      if (retryId) clearTimeout(retryId);
      stopRecorder();
    };
  }, [isMentor, phase, layoutTick]);

  React.useEffect(() => {
    if (!whiteboardNotice) return undefined;
    const timerId = setTimeout(() => setWhiteboardNotice(''), 4000);
    return () => clearTimeout(timerId);
  }, [whiteboardNotice]);

  const saveWhiteboard = React.useCallback(async () => {
    if (!confId || whiteboardSaving) return;
    if (!window.exportAcademyBoardPng) {
      setWhiteboardNotice('Доска ещё не загружена');
      return;
    }
    setWhiteboardSaving(true);
    try {
      const blob = await window.exportAcademyBoardPng();
      const form = new FormData();
      form.append('image', blob, 'whiteboard.png');
      if (window.exportAcademyBoardSnapshot) {
        try {
          form.append('snapshot', JSON.stringify(window.exportAcademyBoardSnapshot()));
        } catch (_) { /* картинка важнее файла доски */ }
      }
      await window.fetchApiForm(
        `/api/communication/conferences/${encodeURIComponent(confId)}/whiteboard/export/`,
        form,
        { method: 'POST', auth: true },
      );
      setWhiteboardSaved(true);
      setWhiteboardNotice('Снимок доски сохранён');
    } catch (err) {
      setWhiteboardNotice(err?.message || 'Не удалось сохранить снимок');
    } finally {
      setWhiteboardSaving(false);
    }
  }, [confId, whiteboardSaving]);

  const requestLessonSummary = React.useCallback(async () => {
    if (!confId || summaryBusy || !isMentor) return;
    setSummaryBusy(true);
    setWhiteboardNotice('Готовим конспект…');
    try {
      const rec = audioRecorderRef.current;
      if (rec && rec.state === 'recording') {
        await new Promise((resolve) => {
          rec.onstop = () => resolve();
          try { rec.stop(); } catch (_) { resolve(); }
        });
        audioRecorderRef.current = null;
      }
      const chunks = audioChunksRef.current || [];
      if (!chunks.length) {
        setWhiteboardNotice('Нет аудио для конспекта — говорите в микрофон и попробуйте снова');
        return;
      }
      const blob = new Blob(chunks, { type: chunks[0]?.type || 'audio/webm' });
      const form = new FormData();
      form.append('audio', blob, 'lesson.webm');
      await window.fetchApiForm(
        `/api/communication/conferences/${encodeURIComponent(confId)}/lesson-summary/`,
        form,
        { method: 'POST', auth: true },
      );
      setWhiteboardNotice('Конспект в обработке — откроется после готовности');
      // Перезапуск записи на случай продолжения звонка.
      audioChunksRef.current = [];
      const stream = collectCallAudioStream(roomRef.current);
      if (stream && typeof MediaRecorder !== 'undefined') {
        try {
          const mime = pickRecorderMime();
          const next = mime
            ? new MediaRecorder(stream, { mimeType: mime })
            : new MediaRecorder(stream);
          next.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
          };
          next.start(4000);
          audioRecorderRef.current = next;
        } catch (_) { /* ignore */ }
      }
    } catch (err) {
      setWhiteboardNotice(err?.message || 'Не удалось создать конспект');
    } finally {
      setSummaryBusy(false);
    }
  }, [confId, summaryBusy, isMentor]);

  React.useEffect(() => {
    if (phase !== 'ended' || !confId) {
      setEndedWhiteboard(null);
      setEndedSummary(null);
      setShowEndedPreview(false);
      setShowEndedSummary(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const data = await window.fetchConferenceWhiteboard(confId);
        if (!cancelled) setEndedWhiteboard(data);
      } catch (_) {
        if (!cancelled) setEndedWhiteboard(null);
      }
      try {
        const summary = await window.fetchConferenceLessonSummary?.(confId);
        if (!cancelled) setEndedSummary(summary);
      } catch (_) {
        if (!cancelled) setEndedSummary(null);
      }
    })();
    return () => { cancelled = true; };
  }, [phase, confId]);

  React.useEffect(() => {
    const syncFullscreen = () => {
      setIsFullscreen(document.fullscreenElement === callRootRef.current);
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  const cleanupRoom = React.useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    getCallShell().clear();
    if (room) {
      try {
        await room.disconnect();
      } catch (_) { /* ignore */ }
    }
  }, []);

  React.useEffect(() => {
    if (!confId) {
      setPhase('error');
      setError('Не указана конференция');
      return undefined;
    }
    if (!window.getAccessToken()) {
      setPhase('auth');
      return undefined;
    }
    if (!LK) {
      setPhase('error');
      setError('LiveKit SDK не загружен');
      return undefined;
    }

    let cancelled = false;
    (async () => {
      setError('');
      try {
        const shell = getCallShell();
        // Уже в этом созвоне — не переподключаемся (вернулись с каталога).
        if (shell.isLive() && shell.confId === confId && shell.room) {
          roomRef.current = shell.room;
          const snap = shell.snapshot || {};
          const media = readLocalMedia(shell.room, LK);
          if (snap.conference) setConference(snap.conference);
          if (typeof snap.isMentor === 'boolean') setIsMentor(snap.isMentor);
          setMuted(!media.micOn);
          setVideoOff(!media.cameraOn);
          if (typeof snap.sharing === 'boolean') setSharing(snap.sharing);
          if (snap.joinedAt) joinedAtRef.current = snap.joinedAt;
          setPhase('in_call');
          bumpLayout();
          return;
        }
        // Другой активный созвон — сначала отключиться.
        if (shell.room && shell.confId && shell.confId !== confId) {
          try { await shell.room.disconnect(); } catch (_) { /* ignore */ }
          shell.clear();
        }

        setPhase('loading');
        const join = await window.fetchApiJson(
          `/api/communication/conferences/${encodeURIComponent(confId)}/join/`,
          { method: 'POST', auth: true },
        );
        if (cancelled) return;

        const payload = window.parseJwtPayload(window.getAccessToken() || '');
        const myId = window.currentUserPublicId
          ? window.currentUserPublicId(payload)
          : String(payload.public_id || payload.user_id || '');
        const mentor = join.conference?.mentor?.public_id === myId;
        const room = new LK.Room({ adaptiveStream: true, dynacast: true });
        roomRef.current = room;
        setConference(join.conference);
        setIsMentor(mentor);

        const events = [
          LK.RoomEvent.ParticipantConnected,
          LK.RoomEvent.ParticipantDisconnected,
          LK.RoomEvent.TrackSubscribed,
          LK.RoomEvent.TrackUnsubscribed,
          LK.RoomEvent.TrackPublished,
          LK.RoomEvent.TrackUnpublished,
          LK.RoomEvent.LocalTrackPublished,
          LK.RoomEvent.LocalTrackUnpublished,
          LK.RoomEvent.ActiveSpeakersChanged,
        ].filter(Boolean);
        events.forEach((eventName) => room.on(eventName, bumpLayout));
        if (LK.RoomEvent.DataReceived) {
          room.on(LK.RoomEvent.DataReceived, (payload, participant, kind, topic) => {
            if (topic !== WHITEBOARD_DATA_TOPIC) return;
            try {
              const text = new TextDecoder().decode(payload);
              const data = JSON.parse(text);
              setWhiteboardEnabled(Boolean(data.enabled));
              if (!data.enabled) {
                setSelectedTileKey((key) => (key === WHITEBOARD_TILE_KEY ? null : key));
              }
              bumpLayout();
            } catch (_) { /* ignore malformed data packets */ }
          });
        }
        if (LK.RoomEvent.ParticipantConnected) {
          room.on(LK.RoomEvent.ParticipantConnected, () => {
            if (mentor) publishWhiteboardVisibility(room, LK, whiteboardEnabledRef.current);
          });
        }
        room.on(LK.RoomEvent.Disconnected, () => {
          if (getCallShell().room && getCallShell().room !== room) return;
          getCallShell().clear();
          roomRef.current = null;
          if (!cancelled) {
            if (!leaveKindRef.current) leaveKindRef.current = 'remote';
            setEndKind(leaveKindRef.current);
            setPhase('ended');
          }
        });
        const syncMedia = () => {
          const media = readLocalMedia(room, LK);
          setMuted(!media.micOn);
          setVideoOff(!media.cameraOn);
          bumpLayout();
        };
        [
          LK.RoomEvent.TrackMuted,
          LK.RoomEvent.TrackUnmuted,
          LK.RoomEvent.LocalTrackPublished,
          LK.RoomEvent.LocalTrackUnpublished,
        ].filter(Boolean).forEach((eventName) => room.on(eventName, syncMedia));

        await room.connect(join.livekit_url, join.token);
        if (intentionalLeaveRef.current) {
          try { await room.disconnect(); } catch (_) { /* ignore */ }
          return;
        }

        const warnings = [];
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
        } catch (_) {
          warnings.push('Микрофон недоступен');
        }
        try {
          await room.localParticipant.setCameraEnabled(false);
        } catch (_) { /* камера включается отдельной кнопкой */ }
        const media = readLocalMedia(room, LK);
        joinedAtRef.current = joinedAtRef.current || Date.now();
        publishCallShell({
          confId,
          room,
          snapshot: {
            conference: join.conference,
            isMentor: mentor,
            muted: !media.micOn,
            videoOff: !media.cameraOn,
            sharing: false,
            phase: 'in_call',
            joinedAt: joinedAtRef.current,
          },
        });
        if (cancelled || intentionalLeaveRef.current) return;
        setMuted(!media.micOn);
        setVideoOff(!media.cameraOn);
        if (warnings.length) setMediaWarning(warnings.join(' · '));
        setPhase('in_call');
        bumpLayout();
      } catch (e) {
        if (!cancelled) {
          setPhase('error');
          const msg = e?.message || 'Не удалось подключиться';
          setError(/device in use/i.test(msg)
            ? 'Камера или микрофон заняты другим окном. Закройте первый созвон или подключитесь без камеры.'
            : msg);
        }
      }
    })();

    return () => {
      cancelled = true;
      // Не рвём LiveKit и не шлём leave — пользователь может уйти в каталог.
    };
  }, [confId, bumpLayout, LK]);

  const leaveCall = async () => {
    intentionalLeaveRef.current = true;
    leaveKindRef.current = 'self';
    setEndKind('self');
    setConfirmMode(null);
    setPhase('ending');
    try {
      await window.fetchApiJson(
        `/api/communication/conferences/${encodeURIComponent(confId)}/leave/`,
        { method: 'POST', auth: true },
      );
    } catch (_) { /* ignore */ }
    await cleanupRoom();
    setPhase('ended');
  };

  const finishCall = async ({ saveBoard = false } = {}) => {
    if (!isMentor) return leaveCall();
    intentionalLeaveRef.current = true;
    setConfirmMode(null);
    if (saveBoard) {
      await saveWhiteboard();
    }
    leaveKindRef.current = 'host_end';
    setEndKind('host_end');
    setPhase('ending');
    try {
      endSentRef.current = true;
      const ended = await window.fetchApiJson(
        `/api/communication/conferences/${encodeURIComponent(confId)}/end/`,
        { method: 'POST', auth: true },
      );
      if (ended) setConference(ended);
    } catch (_) { /* ignore */ }
    await cleanupRoom();
    setPhase('ended');
  };

  const toggleMute = async () => {
    const room = roomRef.current;
    if (!room?.localParticipant) return;
    const micOn = readLocalMedia(room, LK).micOn;
    try {
      await room.localParticipant.setMicrophoneEnabled(!micOn);
      setMediaWarning('');
    } catch (_) {
      setMediaWarning('Микрофон недоступен');
    }
    const media = readLocalMedia(room, LK);
    setMuted(!media.micOn);
    setVideoOff(!media.cameraOn);
    bumpLayout();
  };

  const toggleVideo = async () => {
    const room = roomRef.current;
    if (!room?.localParticipant) return;
    const cameraOn = readLocalMedia(room, LK).cameraOn;
    try {
      await room.localParticipant.setCameraEnabled(!cameraOn);
      setMediaWarning('');
    } catch (_) {
      setMediaWarning('Камера недоступна');
    }
    const media = readLocalMedia(room, LK);
    setMuted(!media.micOn);
    setVideoOff(!media.cameraOn);
    bumpLayout();
  };

  const toggleScreen = async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !sharing;
    await room.localParticipant.setScreenShareEnabled(next);
    setSharing(next);
    bumpLayout();
  };

  const focusBoard = () => {
    if (!WHITEBOARD_FEATURE_ENABLED) return;
    if (!whiteboardEnabled) {
      if (!isMentor) {
        setWhiteboardNotice('Доску включает ведущий');
        return;
      }
      setWhiteboardEnabled(true);
      const room = roomRef.current;
      if (room) publishWhiteboardVisibility(room, LK, true);
    }
    setSelectedTileKey(WHITEBOARD_TILE_KEY);
    bumpLayout();
  };

  const selectTile = React.useCallback((tileKey) => {
    setSelectedTileKey(tileKey);
    bumpLayout();
  }, [bumpLayout]);

  const toggleFullscreen = async () => {
    if (isFullscreen || isPseudoFullscreen) {
      try { if (document.fullscreenElement) await document.exitFullscreen(); } catch (_) { /* ignore */ }
      setIsPseudoFullscreen(false);
      return;
    }
    const el = callRootRef.current;
    if (el && typeof el.requestFullscreen === 'function') {
      try {
        await el.requestFullscreen();
        return;
      } catch (_) { /* fall through to pseudo-fullscreen */ }
    }
    setIsPseudoFullscreen(true);
  };

  if (phase === 'auth') {
    return (
      <div className="max-w-md mx-auto px-5 py-20 text-center">
        <div className="text-2xl font-bold">Нужен вход</div>
        <button type="button" onClick={() => navigate(Routes.AUTH)}
          className="mt-6 h-11 px-6 rounded-xl btn-grad text-white text-sm font-semibold">
          Войти
        </button>
      </div>
    );
  }

  if (phase === 'loading' || phase === 'ending') {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-3 text-ink/60">
        <span className="w-10 h-10 rounded-full border-2 border-violet-500 border-t-transparent animate-spin"/>
        <div className="text-sm">{phase === 'ending' ? 'Завершаем…' : 'Подключаемся…'}</div>
      </div>
    );
  }

  if (phase === 'ended') {
    const endedTitle = conference
      ? `${participantName(conference.mentor)} ↔ ${participantName(conference.guest)}`
      : '';
    const durationSec = conference?.duration_seconds
      ?? (joinedAtRef.current ? Math.round((Date.now() - joinedAtRef.current) / 1000) : 0);
    const kind = endKind || leaveKindRef.current || 'remote';
    const heading = kind === 'self' ? 'Вы вышли из созвона' : 'Созвон завершён';
    const returnLabel = (() => {
      const raw = window.consumeCallReturnPath?.() || '';
      if (raw.includes('/learn')) return 'Вернуться к уроку';
      if (raw.includes('/course')) return 'К курсу';
      return 'К созвонам';
    })();
    return (
      <div className="max-w-lg mx-auto px-5 py-16 text-center">
        {showEndedPreview && endedWhiteboard?.image_url && WhiteboardPreviewModal && (
          <WhiteboardPreviewModal
            conferenceId={confId}
            title={endedTitle}
            onClose={() => setShowEndedPreview(false)}
          />
        )}
        {showEndedSummary && LessonSummaryModal && (
          <LessonSummaryModal
            conferenceId={confId}
            title={endedTitle}
            initial={endedSummary}
            onClose={() => setShowEndedSummary(false)}
          />
        )}
        <div className="text-2xl font-bold">{heading}</div>
        <p className="text-sm text-ink/60 mt-2">
          {kind === 'host_end' ? 'Ведущий завершил встречу для всех.' : kind === 'self' ? 'Остальные могут продолжать, если ведущий не завершил звонок.' : 'Встреча закрыта.'}
        </p>
        <div className="mt-6 rounded-2xl bg-white ring-1 ring-black/[0.06] p-5 text-left space-y-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-ink/40">Длительность</div>
            <div className="mt-1 text-lg font-bold">{window.formatCallDuration?.(durationSec) || `${durationSec} с`}</div>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-ink/40">Кто был</div>
            <ul className="mt-1 text-sm text-ink/80 space-y-1">
              {conference?.mentor ? <li>Ведущий: {participantName(conference.mentor)}</li> : null}
              {conference?.guest ? <li>Участник: {participantName(conference.guest)}</li> : null}
            </ul>
          </div>
        </div>
        {endedSummary?.status === 'ready' && endedSummary?.summary_md && (
          <div className="mt-6 text-left">
            <div className="text-xs font-semibold uppercase tracking-widest text-ink/45 mb-2">
              Конспект урока
            </div>
            <div className="rounded-2xl bg-white ring-1 ring-black/[0.06] p-4 text-sm text-ink/80 whitespace-pre-wrap max-h-48 overflow-auto">
              {endedSummary.summary_md}
            </div>
            <button type="button" onClick={() => setShowEndedSummary(true)}
              className="mt-3 h-11 px-4 rounded-xl bg-white ring-1 ring-black/[0.08] text-sm font-semibold">
              Открыть конспект
            </button>
          </div>
        )}
        {endedWhiteboard?.image_url && (
          <div className="mt-6 text-left">
            <div className="text-xs font-semibold uppercase tracking-widest text-ink/45 mb-2">
              Снимок доски
            </div>
            <button type="button" onClick={() => setShowEndedPreview(true)}
              className="block w-full rounded-2xl overflow-hidden ring-1 ring-black/[0.08] bg-white hover:ring-violet-300 transition-shadow">
              <img src={endedWhiteboard.image_url} alt="Снимок доски"
                className="w-full h-auto max-h-56 object-contain bg-slate-50"/>
            </button>
            <button type="button" onClick={() => setShowEndedPreview(true)}
              className="mt-3 h-11 px-4 rounded-xl bg-white ring-1 ring-black/[0.08] text-sm font-semibold">
              Открыть снимок
            </button>
          </div>
        )}
        <div className="mt-8 flex flex-col sm:flex-row flex-wrap justify-center gap-3">
          <button type="button" onClick={() => (window.goAfterCall ? window.goAfterCall(navigate) : navigate(Routes.CONFERENCES))}
            className="h-11 px-6 rounded-xl btn-grad text-white text-sm font-semibold">
            {returnLabel}
          </button>
          <button type="button" onClick={() => navigate(Routes.CONFERENCES)}
            className="h-11 px-6 rounded-xl bg-white ring-1 ring-black/[0.08] text-sm font-semibold">
            История созвонов
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'error') {
    return (
      <div className="max-w-lg mx-auto px-5 py-20 text-center">
        <div className="text-2xl font-bold">Не удалось подключиться</div>
        <p className="text-sm text-ink/60 mt-2">{error}</p>
        <button type="button" onClick={() => navigate(Routes.CONFERENCES)}
          className="mt-6 h-11 px-6 rounded-xl btn-grad text-white text-sm font-semibold">
          К истории
        </button>
      </div>
    );
  }

  const built = buildTiles(roomRef.current, LK);
  const mediaTiles = built.tiles.map((tile) => ({
    ...tile,
    avatarUrl: callAvatarUrl(callPerson(
      conference,
      tile.participant?.identity,
      tile.isLocal,
      isMentor,
    )),
  }));
  const audioPubs = built.audioPubs;
  const whiteboardTile = whiteboardEnabled ? {
    key: WHITEBOARD_TILE_KEY,
    type: 'whiteboard',
    label: 'Доска',
    isLocal: false,
    isScreen: false,
    placeholder: false,
  } : null;
  const visibleTiles = whiteboardTile ? [...mediaTiles, whiteboardTile] : mediaTiles;
  const screenTile = visibleTiles.find((tile) => tile.isScreen && !tile.placeholder);
  const selectedTile = visibleTiles.find((tile) => tile.key === selectedTileKey);
  const boardTile = visibleTiles.find((tile) => tile.type === 'whiteboard');
  const mainTile = selectedTile || screenTile || boardTile || visibleTiles.find((tile) => !tile.isLocal && !tile.placeholder) || visibleTiles[0];
  const sideTiles = visibleTiles.filter((tile) => tile.key !== mainTile?.key);
  const isCleanMode = isFullscreen || isPseudoFullscreen;
  const boardIsMain = mainTile?.type === 'whiteboard';
  const title = conference
    ? `${participantName(conference.mentor)} ↔ ${participantName(conference.guest)}`
    : 'Созвон';

  return (
    <div ref={callRootRef} data-screen-label="Call"
      className={`${isPseudoFullscreen ? 'fixed inset-0 z-[60]' : 'relative h-full max-h-full min-h-0'} overflow-hidden bg-[#F6F8FC] text-ink flex flex-col`}>
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={confirmMode === 'leave'}
          title="Выйти из созвона?"
          body="Вы отключитесь. Остальные останутся в звонке, пока ведущий его не завершит."
          confirmLabel="Выйти"
          cancelLabel="Остаться"
          onConfirm={leaveCall}
          onCancel={() => setConfirmMode(null)}
        />
      )}
      {window.ConfirmDialog && (
        <window.ConfirmDialog
          open={confirmMode === 'end'}
          title="Завершить для всех?"
          body="Созвон закроется у всех участников. Вернуться в этот же звонок уже не получится."
          confirmLabel="Завершить"
          extraLabel={whiteboardEnabled && !whiteboardSaved ? 'Снимок доски и завершить' : undefined}
          cancelLabel="Отмена"
          danger
          onConfirm={() => finishCall({ saveBoard: false })}
          onExtra={() => finishCall({ saveBoard: true })}
          onCancel={() => setConfirmMode(null)}
        />
      )}
      {callWhiteboardPreview && WhiteboardPreviewModal && (
        <WhiteboardPreviewModal
          conferenceId={callWhiteboardPreview}
          onClose={() => setCallWhiteboardPreview(null)}
        />
      )}
      {callSummaryPreview && LessonSummaryModal && (
        <LessonSummaryModal
          conferenceId={callSummaryPreview}
          onClose={() => setCallSummaryPreview(null)}
        />
      )}
      {chatThread && ChatThreadView && phase === 'in_call' && (
        <aside className={`absolute inset-y-0 right-0 z-30 w-full sm:w-[min(100%,380px)] min-h-0 flex-col border-l border-black/[0.08] bg-white shadow-soft ${
          chatOpen ? 'flex' : 'hidden'
        }`}>
          <div className="flex shrink-0 items-center justify-between border-b border-black/[0.06] px-4 py-2">
            <div className="text-sm font-semibold text-ink">Чат урока</div>
            <button type="button" onClick={() => setChatOpen(false)} className="h-8 rounded-lg px-3 text-xs font-semibold text-ink/70 hover:bg-black/[0.04]">
              Закрыть
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <ChatThreadView
              thread={chatThread}
              compact
              inCall
              navigate={navigate}
              markReadOnView={chatOpen}
              onBack={() => setChatOpen(false)}
              onOpenWhiteboard={(id) => setCallWhiteboardPreview(id)}
              onOpenLessonSummary={(id) => setCallSummaryPreview(id)}
              onUnreadMessage={() => setCallChatUnread((n) => n + 1)}
              onMarkedRead={() => {
                setCallChatUnread(0);
                window.refreshChatUnread?.();
              }}
            />
          </div>
        </aside>
      )}
      {!chatOpen && phase === 'in_call' && !chatThread && chatLoadError && (
        <aside className="absolute inset-y-0 right-0 z-30 flex w-full items-center justify-center border-l border-black/[0.08] bg-white p-4 text-sm text-rose-700 sm:w-[min(100%,380px)]">
          {chatLoadError}
        </aside>
      )}
      {!isCleanMode && (
        <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.08] bg-white">
          <div className="min-w-0">
            <div className="font-semibold truncate">{title}</div>
            <div className="text-xs text-ink/50">
              {STATUS_LABELS[conference?.status] || 'Созвон'}
              {screenTile ? ' · идёт демонстрация экрана' : ''}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setConfirmMode('leave')}
              className="h-10 px-3 sm:px-4 rounded-xl bg-white ring-1 ring-black/[0.08] text-sm font-semibold text-ink hover:bg-black/[0.03]">
              Выйти
            </button>
            {isMentor && (
              <button type="button" onClick={() => setConfirmMode('end')}
                className="h-10 px-3 sm:px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-sm font-semibold text-white">
                <span className="sm:hidden">Всем</span>
                <span className="hidden sm:inline">Завершить для всех</span>
              </button>
            )}
          </div>
        </div>
      )}

      {mediaWarning && !isCleanMode && (
        <div className="mx-4 mt-3 px-4 py-2 rounded-xl bg-amber-50 text-amber-900 text-xs ring-1 ring-amber-200">
          {mediaWarning}
        </div>
      )}

      {whiteboardNotice && !isCleanMode && (
        <div className="mx-4 mt-3 px-4 py-2 rounded-xl bg-emerald-50 text-emerald-800 text-xs ring-1 ring-emerald-200">
          {whiteboardNotice}
        </div>
      )}

      <div className={`flex-1 min-h-0 overflow-hidden ${isCleanMode ? 'relative p-0' : 'p-3 sm:p-4'}`}>
        <div className={`h-full min-h-0 grid gap-3 ${isCleanMode ? 'grid-cols-1' : sideTiles.length ? 'lg:grid-cols-[minmax(0,1fr)_280px]' : 'grid-cols-1'}`}>
          <VideoTile
            tile={mainTile}
            main
            clean={isCleanMode}
            fit="contain"
            ownerId={whiteboardOwnerId}
            navigate={navigate}
            onSelect={() => selectTile(mainTile?.key)}
          />

          {sideTiles.length > 0 && (
            <aside className={isCleanMode
              ? 'absolute right-3 top-3 z-10 flex flex-col gap-2 w-48 max-h-[calc(100%-7rem)] overflow-y-auto'
              : 'grid gap-3 content-start max-h-full overflow-y-auto pr-1'}>
              {sideTiles.map((tile) => (
                <VideoTile
                  key={tile.key}
                  tile={tile}
                  compact={isCleanMode}
                  clean={isCleanMode}
                  fit="contain"
                  ownerId={whiteboardOwnerId}
                  navigate={navigate}
                  selected={tile.key === selectedTileKey}
                  onSelect={() => selectTile(tile.key)}
                />
              ))}
            </aside>
          )}
        </div>
      </div>

      {audioPubs.map((item) => <AudioTrack key={item.key} publication={item.pub} />)}

      <div className={`${isCleanMode ? 'fixed bottom-4 left-1/2 z-20 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-2xl bg-white px-3 py-3 shadow-soft ring-1 ring-black/[0.08]' : 'border-t border-black/[0.08] bg-white p-3 sm:p-4 pb-[max(1rem,env(safe-area-inset-bottom))]'} flex flex-wrap items-center justify-center gap-2 sm:gap-3`}>
        {WHITEBOARD_FEATURE_ENABLED && (
          <CallControl label="Доска" active={boardIsMain} onClick={focusBoard}>
            <I.Layers className="w-5 h-5" />
          </CallControl>
        )}
        <CallControl
          label={muted ? 'Микрофон выключен' : 'Микрофон включён'}
          active={!muted}
          onClick={toggleMute}
          mic={muted ? 'off' : 'on'}
        >
          <I.Mic className="w-5 h-5" off={muted} />
        </CallControl>
        <CallControl
          label={videoOff ? 'Камера выключена' : 'Камера включена'}
          active={!videoOff}
          onClick={toggleVideo}
          camera={videoOff ? 'off' : 'on'}
        >
          <I.Video className="w-5 h-5" off={videoOff} />
        </CallControl>
        <CallControl label={sharing ? 'Стоп экран' : 'Экран'} active={sharing} onClick={toggleScreen}>
          <I.Monitor className="w-5 h-5" />
        </CallControl>
        <CallControl label={chatOpen ? 'Скрыть чат' : 'Чат'} active={chatOpen} onClick={() => setChatOpen((v) => !v)} badge={callChatUnread}>
          <I.Chat className="w-5 h-5" />
        </CallControl>
        {WHITEBOARD_FEATURE_ENABLED && isMentor && whiteboardEnabled && (
          <CallControl
            label={whiteboardSaving ? 'Сохранение…' : 'Снимок доски'}
            active={whiteboardSaving}
            onClick={saveWhiteboard}
          >
            <I.Check className="w-5 h-5" />
          </CallControl>
        )}
        {isMentor && (
          <CallControl
            label={summaryBusy ? 'Конспект…' : 'Конспект'}
            active={summaryBusy}
            onClick={requestLessonSummary}
          >
            <I.Book className="w-5 h-5" />
          </CallControl>
        )}
        <CallControl label={isCleanMode ? "Выйти из полного экрана" : "Полный экран"} active={isCleanMode} onClick={toggleFullscreen}>
          <I.Maximize className="w-5 h-5" />
        </CallControl>
      </div>
    </div>
  );
}

function VideoTile({ tile, main = false, compact = false, clean = false, fit = 'cover', selected = false, onSelect, ownerId = '', navigate }) {
  const base = compact
    ? 'h-28 cursor-pointer'
    : main
      ? 'h-full min-h-0'
      : 'h-36 sm:h-40 cursor-pointer';
  const rounded = clean ? 'rounded-none' : (main ? 'rounded-2xl' : 'rounded-xl');
  const chrome = clean ? 'ring-0 border-0' : 'ring-1 ring-black/[0.08]';
  const selectedClass = clean ? '' : (selected ? 'ring-2 ring-sky-400' : 'hover:ring-sky-200');
  const isWhiteboard = tile?.type === 'whiteboard';
  const tileLabel = tile?.label || 'Участник';
  const showBoard = isWhiteboard && !compact && Boolean(main);
  const hasVideo = Boolean(tile?.publication && !tile.placeholder);
  const localCamera = Boolean(tile?.isLocal && hasVideo && !tile?.isScreen);
  const shellClass = `relative block text-left overflow-hidden bg-white ${chrome} ${selectedClass} ${rounded} ${base} ${
    showBoard ? '' : 'cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-300'
  }`;

  if (isWhiteboard) {
    if (showBoard) {
      return (
        <div className={shellClass} aria-label={tileLabel} data-call-board="academy">
          <WhiteboardTile ownerId={ownerId} navigate={navigate} />
        </div>
      );
    }

    return (
      <button
        type="button"
        className={shellClass}
        onClick={onSelect}
        aria-label={`Показать: ${tileLabel}`}
      >
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-white text-ink gap-2 px-3 text-center">
          <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-800 flex items-center justify-center">
            <I.Layers className="w-5 h-5" />
          </div>
          <div className="text-xs font-semibold">Доска</div>
          <div className="text-[11px] text-ink/50">Нажмите, чтобы рисовать</div>
        </div>
      </button>
    );
  }

  return (
    <button type="button" onClick={onSelect} aria-label={`Показать: ${tileLabel}`}
      className={shellClass}
      data-local-camera={localCamera ? 'on' : undefined}>
      {hasVideo ? (
        <MediaTrack publication={tile.publication} muted={tile.isLocal} fit={fit} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-white to-slate-50">
          <div className="flex flex-col items-center gap-3 px-4 text-center">
            <CallAvatar url={tile?.isScreen ? '' : tile?.avatarUrl} large={Boolean(main)} />
            {main && (
              <div>
                <div className="text-xl sm:text-2xl font-bold text-ink">{tile?.label || 'Участник'}</div>
                <div className="text-sm text-ink/50 mt-1">{tile?.isScreen ? 'Экран' : 'Камера выключена'}</div>
              </div>
            )}
          </div>
        </div>
      )}
      {!clean && (
        <div className={`absolute inset-x-0 bottom-0 p-3 ${hasVideo ? 'bg-gradient-to-t from-black/70 to-transparent text-white' : 'text-ink'}`}>
          <div className="flex items-center gap-2">
            {!tile?.isScreen && <CallAvatar url={tile?.avatarUrl} />}
            {tile?.isScreen && <span className={`text-[10px] px-2 py-0.5 rounded ${hasVideo ? 'bg-white/20' : 'bg-sky-50 text-sky-800'}`}>экран</span>}
            <span className={`${main ? 'text-sm' : 'text-xs'} font-semibold truncate`}>{tile?.label || 'Участник'}</span>
          </div>
        </div>
      )}
    </button>
  );
}

function WhiteboardTile({ ownerId, navigate }) {
  const Board = window.WhiteboardPage;
  if (!ownerId) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#F6F8FC] text-sm text-ink/60 px-4 text-center">
        Открываем доску…
      </div>
    );
  }
  if (!Board) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-[#F6F8FC] text-sm text-rose-600 px-4 text-center">
        Доска не загрузилась
      </div>
    );
  }
  return (
    <Board
      navigate={navigate}
      embedded
      ownerPublicId={ownerId}
    />
  );
}

function CallControl({ children, label, active, onClick, badge = 0, mic, camera }) {
  return (
    <button type="button" onClick={onClick} title={label}
      data-mic={mic}
      data-camera={camera}
      aria-pressed={mic != null || camera != null ? Boolean(active) : undefined}
      className={`relative flex flex-col items-center gap-1 min-w-[3.5rem] sm:min-w-[72px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-300 rounded-xl ${active ? 'text-sky-800' : 'text-ink/80'}`}>
      <span className={`relative w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
        active ? 'bg-sky-50 ring-1 ring-sky-200' : 'bg-black/[0.04] hover:bg-black/[0.07]'
      }`}>
        {children}
        {badge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      <span className="text-[10px] text-ink/55">{label}</span>
    </button>
  );
}

/** Звук собеседника, пока открыт каталог/профиль. */
function remoteAudioPublications(room, LK) {
  const pubs = [];
  const seen = new Set();
  const push = (pub) => {
    if (!pub?.track) return;
    const kind = pub.kind || pub.track.kind;
    const audioKind = LK?.Track?.Kind?.Audio || 'audio';
    if (kind !== audioKind && kind !== 'audio') return;
    const key = pub.trackSid || pub.track.sid || pub.source || String(pubs.length);
    if (seen.has(key)) return;
    seen.add(key);
    pubs.push({ key, pub });
  };
  room?.remoteParticipants?.forEach((participant) => {
    [participant.audioTrackPublications, participant.trackPublications].forEach((map) => {
      if (map && typeof map.forEach === 'function') map.forEach(push);
    });
  });
  return pubs;
}

function CallAudioBridge() {
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => getCallShell().subscribe(() => setTick((n) => n + 1)), []);
  const shell = getCallShell();
  const room = shell.isLive() ? shell.room : null;
  React.useEffect(() => {
    if (!room?.on) return undefined;
    const bump = () => setTick((n) => n + 1);
    const names = [
      'trackSubscribed', 'trackUnsubscribed', 'trackMuted', 'trackUnmuted',
      'localTrackPublished', 'localTrackUnpublished',
    ];
    names.forEach((name) => room.on(name, bump));
    room.startAudio?.().catch(() => {});
    return () => names.forEach((name) => room.off?.(name, bump));
  }, [room]);
  const LK = window.LivekitClient || window.LiveKit;
  if (!room || !LK) return null;
  const pubs = remoteAudioPublications(room, LK);
  return (
    <div aria-hidden data-call-audio-bridge={tick}>
      {pubs.map((item) => <AudioTrack key={item.key} publication={item.pub} />)}
    </div>
  );
}

/** Мини-панель: созвон идёт, вы на другой странице. */
function CallFloatingBar({ navigate, route }) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => getCallShell().subscribe(() => setTick((n) => n + 1)), []);
  const shell = getCallShell();
  if (!shell.isLive()) return null;
  if (route === Routes.CALL) return null;

  const snap = shell.snapshot || {};
  const LK = window.LivekitClient || window.LiveKit;
  const media = readLocalMedia(shell.room, LK);
  const muted = !media.micOn;
  const confId = shell.confId;

  const toggleMute = async () => {
    const room = shell.room;
    if (!room?.localParticipant) return;
    try {
      await room.localParticipant.setMicrophoneEnabled(muted);
    } catch (_) { /* состояние ниже читается с дорожки */ }
    const next = readLocalMedia(room, LK);
    publishCallShell({
      confId,
      room,
      snapshot: {
        ...snap,
        muted: !next.micOn,
        videoOff: !next.cameraOn,
        phase: 'in_call',
      },
    });
  };

  const leave = async () => {
    const room = shell.room;
    try {
      await window.fetchApiJson(
        `/api/communication/conferences/${encodeURIComponent(confId)}/leave/`,
        { method: 'POST', auth: true },
      );
    } catch (_) { /* ignore */ }
    try { await room?.disconnect(); } catch (_) { /* ignore */ }
    getCallShell().clear();
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-[80]" data-call-bar="live">
      <div className="bg-sky-700 text-white shadow-[0_-10px_30px_rgba(15,23,42,0.18)]">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-70" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-300" />
            </span>
            <div className="min-w-0">
              <div className="text-base font-bold">Созвон идёт</div>
              <div className="text-xs text-white/80">
                {muted ? 'Микрофон выключен' : 'Вас слышно, созвон продолжается'}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              data-call-mic={muted ? 'off' : 'on'}
              className="h-10 rounded-xl bg-white/15 px-3 text-sm font-semibold hover:bg-white/25"
            >
              {muted ? 'Микрофон выключен' : 'Микрофон включён'}
            </button>
            <button
              type="button"
              onClick={() => window.openConferenceCall?.(navigate, confId)}
              className="h-10 rounded-xl bg-white px-4 text-sm font-bold text-sky-800 hover:bg-sky-50"
            >
              Вернуться в созвон
            </button>
            <button
              type="button"
              onClick={leave}
              className="h-10 rounded-xl bg-rose-600 px-3 text-sm font-semibold text-white hover:bg-rose-500"
            >
              Выйти
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

window.CallPage = CallPage;
window.CallFloatingBar = CallFloatingBar;
window.CallAudioBridge = CallAudioBridge;
window.getCallShell = getCallShell;
