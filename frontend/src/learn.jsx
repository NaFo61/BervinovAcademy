// LEARN page — sidebar + lesson viewer (theory / radio / checkbox / coding)

const Routes = window.Routes;
const FM = window.FM;
const I = window.I;

// ─── helpers ────────────────────────────────────────────────────────────────

function buildFlatLessons(modules) {
  const list = [];
  for (const mod of (modules || [])) {
    const items = [];
    const push = (type, row) => {
      items.push({
        type,
        id: row.public_id,
        title: row.title,
        order: row.order_index || 0,
        modId: mod.public_id,
        modTitle: mod.title,
      });
    };
    for (const t of (mod.lessons_theories || [])) push('theory', t);
    for (const r of (mod.lessons_radio || [])) push('radio', r);
    for (const c of (mod.lessons_checkbox || [])) push('checkbox', c);
    for (const s of (mod.lessons_short_answer || [])) push('short_answer', s);
    for (const ch of (mod.lessons_coding || [])) push('coding', ch);
    items.sort((a, b) => (a.order - b.order) || String(a.type).localeCompare(b.type));
    list.push(...items);
  }
  return list;
}

function buildModuleLessonItems(mod) {
  const items = [];
  const push = (type, row) => {
    items.push({
      type,
      lesson: row,
      order: row.order_index || 0,
    });
  };
  for (const t of (mod.lessons_theories || [])) push('theory', t);
  for (const r of (mod.lessons_radio || [])) push('radio', r);
  for (const c of (mod.lessons_checkbox || [])) push('checkbox', c);
  for (const s of (mod.lessons_short_answer || [])) push('short_answer', s);
  for (const ch of (mod.lessons_coding || [])) push('coding', ch);
  items.sort((a, b) => (a.order - b.order) || String(a.type).localeCompare(b.type));
  return items;
}

function lessonUnitKey(title) {
  const match = String(title || '').match(/^(\d+\.\d+)\b/);
  return match ? match[1] : '';
}

function groupLessonsByUnit(lessons) {
  const groups = [];
  const index = new Map();
  const rest = [];
  for (const lesson of lessons || []) {
    const key = lessonUnitKey(lesson.title);
    if (!key) {
      rest.push(lesson);
      continue;
    }
    if (!index.has(key)) {
      const group = { key, lessons: [] };
      index.set(key, group);
      groups.push(group);
    }
    index.get(key).lessons.push(lesson);
  }
  if (!groups.length) return null;
  if (rest.length) groups.push({ key: 'ещё', lessons: rest });
  return groups;
}

function moduleTaskNumber(mod) {
  const nums = new Set();
  for (const row of buildModuleLessonItems(mod)) {
    const key = lessonUnitKey(row.lesson && row.lesson.title);
    if (key) nums.add(key.split('.')[0]);
  }
  if (nums.size === 1) return [...nums][0];
  return '';
}

function groupModulesByTask(modules) {
  const groups = [];
  const index = new Map();
  for (const mod of modules || []) {
    const key = moduleTaskNumber(mod) || 'другое';
    if (!index.has(key)) {
      const group = { key, modules: [] };
      index.set(key, group);
      groups.push(group);
    }
    index.get(key).modules.push(mod);
  }
  groups.sort((a, b) => {
    if (a.key === 'другое') return 1;
    if (b.key === 'другое') return -1;
    return Number(a.key) - Number(b.key);
  });
  return groups;
}

function unitChipLabel(group) {
  if (group.key === 'ещё') return 'Ещё';
  const theory = (group.lessons || []).find((lesson) => /Теория/.test(lesson.title || ''));
  if (!theory) return `Урок ${group.key}`;
  const rest = String(theory.title).replace(/^\d+\.\d+\s+Теория\.?\s*/, '').trim();
  return rest ? `${group.key} ${rest}` : `Урок ${group.key}`;
}

function buildExamLessonItems(exam) {
  const items = [];
  const push = (type, row) => {
    items.push({
      type,
      lesson: row,
      order: row.order_index || 0,
    });
  };
  for (const t of (exam.lessons_theories || [])) push('theory', t);
  for (const r of (exam.lessons_radio || [])) push('radio', r);
  for (const c of (exam.lessons_checkbox || [])) push('checkbox', c);
  for (const s of (exam.lessons_short_answer || [])) push('short_answer', s);
  for (const ch of (exam.lessons_coding || [])) push('coding', ch);
  items.sort((a, b) => (a.order - b.order) || String(a.type).localeCompare(b.type));
  return items;
}

function buildContentOutline(modules, exams) {
  const items = [];
  for (const m of (modules || [])) {
    items.push({ kind: 'module', order: m.order_index || 0, data: m });
  }
  for (const e of (exams || [])) {
    items.push({ kind: 'exam', order: e.order_index || 0, data: e });
  }
  items.sort((a, b) => (a.order - b.order) || (a.kind === 'module' ? -1 : 1));
  return items;
}

function lessonKey(type, id) { return type + '-' + id; }

function moduleLessonsFlat(mod) {
  return buildModuleLessonItems(mod).map(({ type, lesson }) => ({
    type,
    id: lesson.public_id,
    title: lesson.title,
    order: lesson.order_index || 0,
    modId: mod.public_id,
    modTitle: mod.title,
    locked: !!(lesson.locked || lesson.is_locked),
  }));
}

function visibleText(value) {
  const plain = window.studentFacingText
    ? window.studentFacingText(value)
    : String(value || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/\bcontent-pack\s*:\s*[a-z0-9_-]+/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return window.dropStudentCoaching ? window.dropStudentCoaching(plain) : plain;
}

function ruPieces(n, one, few, many) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return `${n} ${one}`;
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

function lessonGroupsOf(mod) {
  const lessons = moduleLessonsFlat(mod);
  const units = groupLessonsByUnit(lessons);
  if (units) {
    return units.map((group) => ({
      key: group.key,
      label: unitChipLabel(group),
      lessons: group.lessons,
    }));
  }
  if (!lessons.length) return [];
  return [{ key: 'all', label: 'Задания', lessons }];
}

function taskVisualState(lesson, completed) {
  if (!lesson || !lesson.id || lesson.locked || lesson.is_locked) return 'locked';
  if (completed && completed.has(lessonKey(lesson.type, lesson.id))) return 'done';
  return 'open';
}

const TASK_STATE_LABEL = {
  done: 'Сделано',
  open: 'Открыто',
  locked: 'Закрыто',
};

function TaskStateIcon({ state }) {
  if (state === 'done') return <I.Check className="w-4 h-4" />;
  if (state === 'locked') return <I.Lock className="w-4 h-4" />;
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function TaskSquares({ lessons, currentLesson, completed, onOpen }) {
  return (
    <div className="task-grid">
      {(lessons || []).map((lesson, idx) => {
        const active = currentLesson
          && currentLesson.type === lesson.type
          && currentLesson.id === lesson.id;
        const state = taskVisualState(lesson, completed);
        const stateLabel = TASK_STATE_LABEL[state] || TASK_STATE_LABEL.open;
        const face = state === 'done'
          ? 'bg-emerald-500 text-white ring-1 ring-emerald-500'
          : state === 'locked'
            ? 'task-locked bg-slate-50 text-ink/40 cursor-not-allowed'
            : active
              ? 'bg-violet-50 text-violet-700 ring-2 ring-violet-500'
              : 'bg-white text-violet-700 ring-1 ring-violet-200 hover:bg-violet-50';
        return (
          <button
            key={lessonKey(lesson.type, lesson.id) || `locked-${idx}`}
            type="button"
            disabled={state === 'locked'}
            onClick={() => { if (state !== 'locked') onOpen(lesson); }}
            title={`${stateLabel}. ${idx + 1}. ${lesson.title || 'Пустое задание'}`}
            aria-label={`${stateLabel}. ${idx + 1}. ${lesson.title || 'Пустое задание'}`}
            aria-current={active ? 'true' : undefined}
            data-state={state}
            className={`task-square rounded-lg transition-all select-none ${face}`}
          >
            <span className={`task-num ${state === 'done' ? 'text-white' : 'text-ink/40'}`}>
              {idx + 1}
            </span>
            <span className="task-ico">
              <TaskStateIcon state={state} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function EmptyModuleNote() {
  return (
    <div className="mt-4 rounded-2xl border border-dashed border-black/15 bg-black/[0.02] px-4 py-8 text-center">
      <div className="mx-auto mb-2 grid h-11 w-11 place-items-center rounded-xl bg-black/[0.04] text-ink/40">
        <I.Lock className="w-5 h-5" />
      </div>
      <div className="text-sm font-semibold text-ink/60">В этом модуле пока нет материалов</div>
    </div>
  );
}

function CourseModuleFlow({
  modules,
  exams,
  currentLesson,
  completed,
  inExamMode,
  examId,
  onOpenLesson,
  onOpenExam,
  showModuleList,
  openOnSelect,
}) {
  const moduleRows = modules || [];
  const examRows = exams || [];
  const [pickedModuleId, setPickedModuleId] = React.useState(null);
  const [pickedGroup, setPickedGroup] = React.useState(null);
  const [pickedExamId, setPickedExamId] = React.useState(null);

  const selectedModuleId = (!inExamMode && currentLesson && currentLesson.modId)
    || pickedModuleId
    || moduleRows[0]?.public_id
    || null;
  const selectedModule = moduleRows.find((mod) => mod.public_id === selectedModuleId) || moduleRows[0] || null;
  const groups = selectedModule ? lessonGroupsOf(selectedModule) : [];
  const currentGroupKey = (
    !inExamMode
    && currentLesson
    && selectedModule
    && currentLesson.modId === selectedModule.public_id
  ) ? (lessonUnitKey(currentLesson.title) || 'all') : '';
  const selectedGroup = groups.find((group) => group.key === (currentGroupKey || pickedGroup)) || groups[0] || null;
  const showExam = !selectedModule && examRows.length > 0
    ? examRows[0]
    : examRows.find((exam) => exam.public_id === (pickedExamId || (inExamMode ? examId : ''))) || null;
  const examFocus = inExamMode && examId
    ? examRows.find((exam) => exam.public_id === examId) || null
    : (pickedExamId ? showExam : null);
  const blurb = selectedModule ? visibleText(selectedModule.description) : '';
  const doneCount = selectedModule
    ? moduleLessonsFlat(selectedModule).filter((lesson) => completed && completed.has(lessonKey(lesson.type, lesson.id))).length
    : 0;
  const lessonTotal = selectedModule ? moduleLessonsFlat(selectedModule).length : 0;

  const chooseModule = (mod) => {
    setPickedExamId(null);
    setPickedModuleId(mod.public_id);
    setPickedGroup(null);
    if (!openOnSelect) return;
    const first = (lessonGroupsOf(mod)[0] || {}).lessons?.[0];
    if (first) onOpenLesson(first);
  };

  const chooseGroup = (group) => {
    setPickedGroup(group.key);
    if (openOnSelect && group.lessons[0]) onOpenLesson(group.lessons[0]);
  };

  const chooseExam = (exam) => {
    setPickedExamId(exam.public_id);
    setPickedModuleId(null);
    if (openOnSelect) onOpenExam(exam);
  };

  if (moduleRows.length === 0 && examRows.length === 0) return null;

  const main = examFocus ? (
    <div className="min-w-0 p-4 sm:p-5">
      <div className="text-[10px] font-semibold uppercase tracking-widest text-amber-700">Контрольная</div>
      <h3 className="mt-1 text-[16px] font-bold leading-snug text-ink">{examFocus.title}</h3>
      {visibleText(examFocus.description) ? (
        <p className="mt-1 text-[13px] leading-relaxed text-ink/55">{visibleText(examFocus.description)}</p>
      ) : null}
      <p className="mt-1 text-[12px] text-ink/45">
        {examFocus.duration_minutes} мин · {ruPieces(buildExamLessonItems(examFocus).length, 'задание', 'задания', 'заданий')}
      </p>
      <button
        type="button"
        onClick={() => onOpenExam(examFocus)}
        className="mt-4 h-10 px-4 rounded-xl bg-amber-500 text-white text-sm font-semibold"
      >
        Открыть контрольную
      </button>
    </div>
  ) : (
    <div className="min-w-0 p-4 sm:p-5">
      {selectedModule ? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="min-w-0 text-[16px] font-bold leading-snug text-ink">{selectedModule.title}</h3>
            {lessonTotal > 0 && (
              <span className="shrink-0 text-[11px] text-ink/45">{doneCount}/{lessonTotal}</span>
            )}
          </div>
          {blurb ? (
            <p className="mt-1 text-[13px] leading-relaxed text-ink/55 line-clamp-3">{blurb}</p>
          ) : null}
          {groups.length === 0 ? <EmptyModuleNote /> : (
            <>
              <div className="mt-4 text-[10px] font-semibold uppercase tracking-widest text-ink/40">Уроки</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {groups.map((group) => {
                  const on = selectedGroup && selectedGroup.key === group.key;
                  return (
                    <button
                      key={group.key}
                      type="button"
                      onClick={() => chooseGroup(group)}
                      aria-pressed={on}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold ring-1 ${on ? 'bg-violet-600 text-white ring-violet-600' : 'bg-white text-ink/70 ring-black/[0.08] hover:bg-violet-50'}`}
                    >
                      {group.label}
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 text-[10px] font-semibold uppercase tracking-widest text-ink/40">Задания</div>
              <div className="mt-2">
                <TaskSquares
                  lessons={selectedGroup ? selectedGroup.lessons : []}
                  currentLesson={inExamMode ? null : currentLesson}
                  completed={completed || new Set()}
                  onOpen={onOpenLesson}
                />
              </div>
            </>
          )}
        </>
      ) : <EmptyModuleNote />}
    </div>
  );

  if (!showModuleList) {
    return <div className="mb-8 rounded-2xl bg-white ring-1 ring-black/[0.06]">{main}</div>;
  }

  const modulePickValue = examFocus ? `exam:${examFocus.public_id}` : (selectedModule ? selectedModule.public_id : '');
  const onModulePick = (event) => {
    const value = event.target.value;
    if (value.startsWith('exam:')) {
      const exam = examRows.find((row) => row.public_id === value.slice(5));
      if (exam) chooseExam(exam);
      return;
    }
    const mod = moduleRows.find((row) => row.public_id === value);
    if (mod) chooseModule(mod);
  };

  return (
    <div className="course-split rounded-2xl bg-white ring-1 ring-black/[0.06] overflow-hidden">
      <div className="course-split-side bg-slate-50 p-3 sm:p-4">
        <label htmlFor="course-module-pick" className="block text-[10px] font-semibold uppercase tracking-widest text-ink/40">
          Модуль
        </label>
        <select
          id="course-module-pick"
          className="course-module-pick"
          value={modulePickValue}
          onChange={onModulePick}
          aria-label="Выберите модуль"
        >
          {moduleRows.map((mod) => (
            <option key={mod.public_id} value={mod.public_id}>{mod.title}</option>
          ))}
          {examRows.map((exam) => (
            <option key={exam.public_id} value={`exam:${exam.public_id}`}>
              {`Контрольная: ${exam.title}`}
            </option>
          ))}
        </select>
      </div>
      {main}
    </div>
  );
}

// ─── Main page ───────────────────────────────────────────────────────────────

function LearnPage({ navigate, hashParams }) {
  const courseId   = hashParams?.get('course') || null;
  const moduleParam = hashParams?.get('module') || null;
  const lessonParam = hashParams?.get('lesson') || null;
  const examParam   = hashParams?.get('exam') || null;
  const stepParam   = hashParams?.get('step') || null;
  const givenParam  = hashParams?.get('given') || '';
  const ExamContent = window.ExamContent;
  const parsedLesson = (window.parseLessonParam || function (p) {
    const i = p ? p.indexOf('-') : -1;
    return i > 0 ? { type: p.slice(0, i), id: p.slice(i + 1) } : { type: null, id: null };
  })(lessonParam);
  const lessonType = parsedLesson.type;
  const lessonId   = parsedLesson.id;

  // ── course state ──
  const [courseData, setCourseData] = React.useState(null);
  const [courseState, setCourseState] = React.useState('loading'); // loading | ok | err
  const [courseErr, setCourseErr]     = React.useState('');

  // ── lesson state ──
  const [lessonData, setLessonData]   = React.useState(null);
  const [lessonLoading, setLessonLoading] = React.useState(false);
  const [lessonError, setLessonError] = React.useState(null);
  const [lessonRetry, setLessonRetry] = React.useState(0);

  // ── quiz state ──
  const [selectedRadio, setSelectedRadio]         = React.useState(null);
  const [selectedBoxes, setSelectedBoxes]         = React.useState(new Set());
  const [shortAnswerText, setShortAnswerText]     = React.useState('');
  const [submitted, setSubmitted]                 = React.useState(false);
  const [submitResult, setSubmitResult]           = React.useState(null); // API response or null
  const [submitLoading, setSubmitLoading]         = React.useState(false);

  // ── progress (backend only) ──
  const [completed, setCompleted] = React.useState(new Set());
  const [certificateId, setCertificateId] = React.useState(null);
  const [helpOpen, setHelpOpen] = React.useState(false);

  const markDone = React.useCallback((type, id) => {
    setCompleted(prev => {
      const next = new Set(prev);
      next.add(lessonKey(type, id));
      return next;
    });
  }, []);

  const refreshCourseProgress = React.useCallback(() => {
    if (!courseId) return Promise.resolve();
    const token = window.getAccessToken();
    if (!token) return Promise.resolve();
    return window.fetchCourseProgress(courseId)
      .then((data) => {
        setCompleted(new Set(data?.completed || []));
        setCertificateId(data?.certificate_public_id || null);
      })
      .catch(() => {});
  }, [courseId]);

  // ── enroll + load progress from backend ──
  React.useEffect(() => {
    if (courseState !== 'ok' || !courseId) return;
    const token = window.getAccessToken();
    if (!token) return;
    window.enrollInCourse(courseId).catch(() => {});
    refreshCourseProgress();
  }, [courseState, courseId, refreshCourseProgress]);

  // ── sidebar toggle (mobile) ──
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  // ── load course ──
  React.useEffect(() => {
    if (!courseId) { setCourseState('err'); setCourseErr('Курс не указан.'); return; }
    setCourseState('loading');
    setCourseData(null);
    window.fetchApiJson(`/api/content/courses/${encodeURIComponent(courseId)}/`)
      .then(d => { setCourseData(d); setCourseState('ok'); })
      .catch(e => { setCourseErr(e.message || 'Ошибка загрузки'); setCourseState('err'); });
  }, [courseId]);

  // ── flat lesson list ──
  const allLessons = React.useMemo(
    () => courseData ? buildFlatLessons(courseData.modules) : [],
    [courseData]
  );

  const contentOutline = React.useMemo(
    () => courseData ? buildContentOutline(courseData.modules, courseData.exams) : [],
    [courseData],
  );

  const currentExam = React.useMemo(() => {
    if (!courseData || !examParam) return null;
    return (courseData.exams || []).find((e) => e.public_id === examParam) || null;
  }, [courseData, examParam]);

  const inExamMode = !!examParam;

  // ── redirect to first tile ──
  React.useEffect(() => {
    if (courseState !== 'ok') return;
    if (examParam || givenParam) return;

    // If module is set but lesson isn't: open first tile in module (or stay on module stub)
    if (moduleParam && !lessonId) {
      const mod = (courseData?.modules || []).find(m => m.public_id === moduleParam) || null;
      if (!mod) return;
      const items = buildModuleLessonItems(mod);
      const first = items[0] || null;
      if (!first) return;
      navigate(Routes.LEARN, { course: courseId, module: moduleParam, lesson: lessonKey(first.type, first.lesson.public_id) });
      return;
    }

    // First visit: open 1st item in course outline
    if (!moduleParam && !lessonId) {
      const firstItem = contentOutline[0] || null;
      if (!firstItem) return;
      if (firstItem.kind === 'module') {
        const items = buildModuleLessonItems(firstItem.data);
        const first = items[0] || null;
        if (!first) {
          navigate(Routes.LEARN, { course: courseId, module: firstItem.data.public_id });
          return;
        }
        navigate(Routes.LEARN, {
          course: courseId,
          module: firstItem.data.public_id,
          lesson: lessonKey(first.type, first.lesson.public_id),
        });
      } else {
        navigate(Routes.LEARN, { course: courseId, exam: firstItem.data.public_id });
      }
    }
  }, [courseState, allLessons, lessonId, moduleParam, examParam, givenParam, courseId, courseData, contentOutline, navigate]);

  // ── current index in flat list ──
  const currentIdx = React.useMemo(() => {
    if (!lessonType || !lessonId || allLessons.length === 0) return 0;
    const i = allLessons.findIndex(l => l.type === lessonType && l.id === lessonId);
    return i >= 0 ? i : 0;
  }, [allLessons, lessonType, lessonId]);

  const currentLesson = allLessons[currentIdx] || null;
  const currentModule = React.useMemo(() => {
    if (!courseData) return null;
    const id = moduleParam || currentLesson?.modId || null;
    if (!id) return null;
    return (courseData.modules || []).find(m => m.public_id === id) || null;
  }, [courseData, moduleParam, currentLesson]);

  // ── keep module param consistent with current lesson ──
  React.useEffect(() => {
    if (courseState !== 'ok' || examParam) return;
    if (!lessonType || !lessonId) return;
    const cur = allLessons[currentIdx] || null;
    if (!cur) return;
    if (moduleParam !== cur.modId) {
      navigate(Routes.LEARN, { course: courseId, module: cur.modId, lesson: lessonKey(cur.type, cur.id) });
    }
  }, [courseState, lessonType, lessonId, allLessons, currentIdx, moduleParam, courseId]);

  // ── load lesson detail (enroll first, then GET) ──
  React.useEffect(() => {
    if (examParam || !lessonType || !lessonId) return undefined;
    let cancelled = false;
    setLessonData(null);
    setLessonError(null);
    setLessonLoading(true);
    setSubmitted(false);
    setSubmitResult(null);
    setSelectedRadio(null);
    setSelectedBoxes(new Set());
    setShortAnswerText('');

    const path = window.lessonDetailPath
      ? window.lessonDetailPath(lessonType, lessonId)
      : null;
    if (!path) {
      setLessonLoading(false);
      setLessonError('not_found');
      return undefined;
    }

    (async () => {
      const token = window.getAccessToken();
      if (!token) {
        if (!cancelled) {
          setLessonError('auth');
          setLessonLoading(false);
        }
        return;
      }
      if (courseId) {
        try { await window.enrollInCourse(courseId); } catch (_) { /* retry below */ }
      }
      try {
        const d = await window.fetchApiJson(path, { auth: true });
        if (!cancelled) {
          setLessonData(d);
          setLessonLoading(false);
        }
      } catch (firstErr) {
        let err = firstErr;
        if (err.status === 404 && courseId) {
          try {
            await window.enrollInCourse(courseId);
            const d = await window.fetchApiJson(path, { auth: true });
            if (!cancelled) {
              setLessonData(d);
              setLessonLoading(false);
            }
            return;
          } catch (e2) {
            err = e2;
          }
        }
        if (!cancelled) {
          const kind = window.classifyLessonLoadError
            ? window.classifyLessonLoadError(err, true)
            : 'network';
          setLessonError(kind);
          setLessonLoading(false);
        }
      }
    })();

    return () => { cancelled = true; };
  }, [lessonType, lessonId, examParam, courseId, lessonRetry]);

  const refreshLesson = React.useCallback(() => {
    if (!lessonType || !lessonId) return Promise.resolve();
    const path = window.lessonDetailPath
      ? window.lessonDetailPath(lessonType, lessonId)
      : null;
    if (!path) return Promise.resolve();
    return window.fetchApiJson(path, { auth: true })
      .then((d) => { setLessonData(d); return d; })
      .catch(() => {});
  }, [lessonType, lessonId]);

  // ── auto-mark theory as read on view ──
  React.useEffect(() => {
    if (lessonType !== 'theory') return;
    if (!lessonData || lessonLoading) return;
    const id = lessonData.public_id || lessonId;
    if (!id) return;
    const token = window.getAccessToken();
    if (token) {
      window.fetchApiJson('/api/progress/theory/', {
        method: 'POST',
        body: { lesson: id },
        auth: true,
      })
        .then(() => {
          markDone('theory', id);
          refreshCourseProgress();
        })
        .catch(() => {});
    }
  }, [lessonType, lessonData, lessonLoading, lessonId, markDone, refreshCourseProgress]);

  // ── navigation helpers ──
  const goTo = (lesson) => {
    navigate(Routes.LEARN, { course: courseId, module: lesson.modId, lesson: lessonKey(lesson.type, lesson.id) });
    setSidebarOpen(false);
  };
  const openLessonGroup = (group) => {
    const target = (group.lessons || []).find((lesson) => !lesson.locked) || (group.lessons || [])[0];
    if (target) goTo(target);
  };
  const openedWithoutLesson = React.useRef(!lessonParam);
  React.useEffect(() => {
    if (courseState !== 'ok' || examParam || !lessonId) return undefined;
    if (openedWithoutLesson.current) {
      openedWithoutLesson.current = false;
      return undefined;
    }
    const timer = window.setTimeout(() => {
      document.getElementById('lesson-work')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [courseState, lessonType, lessonId, examParam]);
  const goNext = () => {
    if (currentIdx < allLessons.length - 1) goTo(allLessons[currentIdx + 1]);
    else navigate(Routes.COURSE, { id: courseId });
  };
  const goPrev = () => { if (currentIdx > 0) goTo(allLessons[currentIdx - 1]); };

  // ── submit radio ──
  const handleRadioSubmit = async () => {
    if (!selectedRadio || submitted) return;
    setSubmitLoading(true);
    let res = null;
    const token = window.getAccessToken();
    if (token) {
      try {
        res = await window.fetchApiJson('/api/progress/radio/', {
          method: 'POST',
          body: { question: lessonId, selected_answer: selectedRadio },
          auth: true,
        });
        setSubmitResult(res);
      } catch (_) {}
    }
    setSubmitted(true);
    setSubmitLoading(false);
    if (res?.is_correct || res?.solved_ever) {
      markDone('radio', lessonId);
      refreshCourseProgress();
    }
  };

  const handleRadioRetry = () => {
    setSubmitted(false);
    setSubmitResult(null);
    setSelectedRadio(null);
  };

  const handleBoxRetry = () => {
    setSubmitted(false);
    setSubmitResult(null);
    setSelectedBoxes(new Set());
  };

  const handleShortRetry = () => {
    setSubmitted(false);
    setSubmitResult(null);
    setShortAnswerText('');
  };

  // ── submit checkbox ──
  const handleBoxSubmit = async () => {
    if (submitted) return;
    setSubmitLoading(true);
    let res = null;
    const token = window.getAccessToken();
    if (token) {
      try {
        res = await window.fetchApiJson('/api/progress/checkbox/', {
          method: 'POST',
          body: { question: lessonId, selected_answers: [...selectedBoxes] },
          auth: true,
        });
        setSubmitResult(res);
      } catch (_) {}
    }
    setSubmitted(true);
    setSubmitLoading(false);
    if (res?.is_correct) {
      markDone('checkbox', lessonId);
      refreshCourseProgress();
    }
  };

  // ── submit short answer ──
  const handleShortSubmit = async () => {
    if (submitted || !String(shortAnswerText || '').trim()) return;
    setSubmitLoading(true);
    let res = null;
    const token = window.getAccessToken();
    if (token) {
      try {
        res = await window.fetchApiJson('/api/progress/short-answer/', {
          method: 'POST',
          body: { question: lessonId, answer: shortAnswerText },
          auth: true,
        });
        setSubmitResult(res);
      } catch (_) {}
    }
    setSubmitted(true);
    setSubmitLoading(false);
    if (res?.is_correct || res?.solved_ever) {
      markDone('short_answer', lessonId);
      refreshCourseProgress();
    }
  };

  React.useEffect(() => {
    if (typeof window.rememberBoardReturn !== 'function' || !courseId) return;
    let query = null;
    let title = '';
    if (lessonType && lessonId) {
      const modId = currentLesson?.modId || moduleParam;
      if (!modId) return;
      query = {
        course: courseId,
        module: modId,
        lesson: lessonKey(lessonType, lessonId),
      };
      title = lessonData?.title || currentLesson?.title || '';
    } else if (examParam) {
      query = { course: courseId, exam: examParam };
      if (stepParam) query.step = stepParam;
      title = currentExam?.title || '';
    } else if (givenParam) {
      query = { course: courseId, given: givenParam };
      title = 'Мне задали';
    }
    if (query) window.rememberBoardReturn(Routes.LEARN, query, title);
  }, [
    courseId, lessonType, lessonId, moduleParam, examParam, stepParam, givenParam,
    lessonData, currentLesson, currentExam,
  ]);

  const canOpenBoard = !!window.getAccessToken?.()
    && (typeof window.whiteboardFeatureEnabled !== 'function' || window.whiteboardFeatureEnabled());

  // ── loading / error states ──
  if (!courseId || courseState === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center gap-3 text-ink/60 bg-paper">
        <span className="w-8 h-8 rounded-full border-2 border-violet-500 border-t-transparent animate-spin"/>
        <span className="text-sm">Загружаем курс…</span>
      </div>
    );
  }

  if (courseState === 'err' || !courseData) {
    const IllustrationBlock = window.IllustrationBlock;
    const img = window.appAssetUrl ? window.appAssetUrl('/img/page-404.jpg') : '/img/page-404.jpg';
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-paper px-6">
        {IllustrationBlock ? (
          <IllustrationBlock
            src={img}
            alt="Курс не найден"
            title="Курс не найден"
            text={courseErr || 'Откройте каталог и выберите курс заново.'}
            actions={
              <button onClick={() => navigate(Routes.CATALOG)}
                className="btn-grad btn-shimmer h-11 px-6 rounded-xl text-white font-semibold">
                Каталог курсов
              </button>
            }
          />
        ) : (
          <>
            <div className="text-xl font-bold text-ink/80">Курс не найден</div>
            <button onClick={() => navigate(Routes.CATALOG)}
              className="btn-grad btn-shimmer h-11 px-6 rounded-xl text-white font-semibold mt-4">
              Каталог курсов
            </button>
          </>
        )}
      </div>
    );
  }

  const totalLessons  = allLessons.length;
  const doneCount     = allLessons.filter(l => completed.has(lessonKey(l.type, l.id))).length;
  const progressPct   = totalLessons ? Math.round((doneCount / totalLessons) * 100) : 0;
  const stepLessons = (() => {
    if (inExamMode || !currentLesson) return [];
    const mod = (courseData.modules || []).find((item) => item.public_id === currentLesson.modId);
    if (!mod) return [];
    const groups = lessonGroupsOf(mod);
    const key = lessonUnitKey(currentLesson.title) || 'all';
    const group = groups.find((item) => item.key === key)
      || groups.find((item) => item.lessons.some((lesson) => lesson.type === currentLesson.type && lesson.id === currentLesson.id));
    return group ? group.lessons : [];
  })();

  return (
    <div className="flex overflow-hidden" style={{ height: 'calc(100dvh - 3.5rem)' }}>

      {/* ── Mobile sidebar backdrop ── */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)} aria-hidden/>
      )}

      {/* ══ LEFT SIDEBAR ══ */}
      <aside className={`
        fixed lg:static z-40 left-0
        top-14 lg:top-0 bottom-0
        w-[min(18rem,calc(100vw-2.5rem))] flex-shrink-0 flex flex-col
        bg-white border-r border-black/[0.06]
        transition-transform duration-300 ease-in-out
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}>

        {/* sidebar header */}
        <div className="px-5 pt-4 pb-3 border-b border-black/[0.06] shrink-0">
          <button
            onClick={() => navigate(Routes.COURSE, { id: courseId })}
            className="flex items-center gap-1.5 text-[11px] text-ink/50 hover:text-violet-600 transition-colors mb-3">
            <I.ChevronRight className="w-3 h-3 rotate-180"/> Назад к курсу
          </button>
          <div className="font-bold text-[13px] leading-snug text-ink line-clamp-2">
            {courseData.title}
          </div>
          {/* progress bar */}
          <div className="mt-3">
            <div className="flex justify-between text-[10px] text-ink/45 mb-1.5">
              <span>Прогресс</span>
              <span>{doneCount}/{totalLessons} уроков</span>
            </div>
            <div className="h-1.5 bg-black/[0.06] rounded-full overflow-hidden">
              <div
                className="h-full grad-bg rounded-full transition-all duration-500"
                style={{ width: `${progressPct}%` }}/>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto scrollbar-thin py-1">
          {window.GivenTaskList && (
            <window.GivenTaskList
              courseId={courseId}
              activeId={givenParam}
              onOpen={(id) => {
                navigate(Routes.LEARN, { course: courseId, given: id });
                setSidebarOpen(false);
              }}
            />
          )}
          {((courseData && courseData.modules) || []).map((mod) => {
            const groups = lessonGroupsOf(mod);
            return (
              <div key={`mod-${mod.public_id}`}>
                <div className="learn-section">{mod.title}</div>
                {groups.length === 0 ? (
                  <div className="learn-lesson is-muted">Пока пусто</div>
                ) : groups.map((group) => {
                  const on = !inExamMode && group.lessons.some((lesson) => currentLesson && lesson.type === currentLesson.type && lesson.id === currentLesson.id);
                  return (
                    <button
                      key={`${mod.public_id}-${group.key}`}
                      type="button"
                      onClick={() => openLessonGroup(group)}
                      aria-current={on ? 'true' : undefined}
                      className={`learn-lesson ${on ? 'is-open' : ''}`}
                    >
                      {group.label}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {((courseData && courseData.exams) || []).map((ex) => {
            const active = inExamMode && examParam === ex.public_id;
            return (
              <div key={`exam-${ex.public_id}`}>
                <div className="learn-section">Контрольная</div>
                <button
                  type="button"
                  onClick={() => {
                    navigate(Routes.LEARN, { course: courseId, exam: ex.public_id });
                    setSidebarOpen(false);
                  }}
                  aria-current={active ? 'true' : undefined}
                  className={`learn-lesson ${active ? 'is-open' : ''}`}
                >
                  {ex.title}
                </button>
              </div>
            );
          })}
          {((courseData.modules || []).length + (courseData.exams || []).length) === 0 && (
            <div className="px-5 py-10 text-sm text-ink/35 text-center">
              В этом курсе пока нет материалов
            </div>
          )}
        </div>
      </aside>

      {/* ══ MAIN CONTENT ══ */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

        {/* top bar */}
        <div className="bg-white border-b border-black/[0.06] px-4 py-3 flex items-center gap-3 shrink-0">
          {/* hamburger (mobile) */}
          <button onClick={() => setSidebarOpen(true)}
            className="lg:hidden w-11 h-11 rounded-lg hover:bg-black/[0.04] text-ink/60 shrink-0 inline-flex items-center justify-center"
            aria-label="Открыть меню">
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M3 6h18M3 12h18M3 18h18" strokeLinecap="round"/>
            </svg>
          </button>

          {/* breadcrumb */}
          <div className="flex-1 min-w-0">
            {givenParam ? (
              <div className="text-[13px] font-medium text-ink/80">Мне задали</div>
            ) : inExamMode && currentExam ? (
              <div className="flex items-center gap-1.5 text-[13px] min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 shrink-0">КР</span>
                <I.ChevronRight className="w-3 h-3 text-ink/30 shrink-0"/>
                <span className="font-medium text-ink/80 truncate">{currentExam.title}</span>
              </div>
            ) : currentLesson && (
              <div className="flex items-center gap-1.5 text-[13px] min-w-0">
                <span className="text-ink/40 shrink-0 truncate max-w-[120px]">{currentLesson.modTitle}</span>
                <I.ChevronRight className="w-3 h-3 text-ink/30 shrink-0"/>
                <span className="font-medium text-ink/80 truncate">{currentLesson.title}</span>
              </div>
            )}
          </div>

          {canOpenBoard && (
            <button
              type="button"
              data-open-board="1"
              onClick={() => navigate(Routes.WHITEBOARD)}
              className="h-10 shrink-0 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white hover:bg-violet-700"
            >
              На доску
            </button>
          )}

          {/* counter */}
          {!inExamMode && !givenParam && totalLessons > 0 && (
            <div className="text-[11px] text-ink/40 shrink-0 font-mono">
              {currentIdx + 1} / {totalLessons}
            </div>
          )}
        </div>

        {/* lesson / exam area */}
        <div className={`flex-1 min-h-0 ${inExamMode && !givenParam ? 'overflow-hidden flex flex-col' : 'overflow-y-auto scrollbar-thin'}`}>
          {givenParam && window.GivenTaskView ? (
            <window.GivenTaskView key={givenParam} assignmentId={givenParam} navigate={navigate} />
          ) : inExamMode && ExamContent ? (
            <ExamContent
              courseId={courseId}
              examId={examParam}
              stepParam={stepParam}
              navigate={navigate}
              embedded
            />
          ) : (
          <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-8">

            {progressPct === 100 && certificateId && (
              <button type="button"
                onClick={() => navigate(Routes.CERTIFICATE, { id: certificateId })}
                className="mb-8 w-full text-left rounded-2xl p-5 bg-[#FBF8F1] ring-1 ring-violet-200 shadow-soft hover:shadow-glow transition-shadow">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-violet-700">Курс пройден</div>
                <div className="mt-1 font-extrabold text-[17px]">Именной сертификат готов</div>
                <div className="text-sm text-ink/55 mt-1">Откройте и при желании распечатайте.</div>
              </button>
            )}

            {stepLessons.length > 1 && (
              <div className="step-strip" role="tablist" aria-label="Шаги урока">
                {stepLessons.map((step, idx) => {
                  const state = taskVisualState(step, completed);
                  const active = currentLesson && currentLesson.type === step.type && currentLesson.id === step.id;
                  return (
                    <button
                      key={lessonKey(step.type, step.id) || `step-${idx}`}
                      type="button"
                      role="tab"
                      disabled={state === 'locked'}
                      aria-current={active ? 'step' : undefined}
                      aria-label={`${idx + 1}. ${step.title || 'Шаг'}`}
                      title={`${idx + 1}. ${step.title || 'Шаг'}`}
                      className={`${state === 'done' ? 'is-done' : ''} ${state === 'locked' ? 'is-locked' : ''} ${active ? 'is-current' : ''}`}
                      onClick={() => { if (state !== 'locked') goTo(step); }}
                    />
                  );
                })}
              </div>
            )}

            <div id="lesson-work">
            {lessonLoading ? (
              <div className="flex items-center justify-center gap-3 py-24 text-ink/50">
                <span className="w-6 h-6 rounded-full border-2 border-violet-500 border-t-transparent animate-spin"/>
                <span className="text-sm">Загружаем урок…</span>
              </div>

            ) : (!lessonData && lessonType) || lessonError ? (
              window.LessonLoadPlaceholder ? (
                <window.LessonLoadPlaceholder
                  kind={lessonError || 'not_found'}
                  onLogin={() => navigate(Routes.AUTH)}
                  onRetry={() => setLessonRetry((n) => n + 1)}
                  onCatalog={() => navigate(Routes.CATALOG)}
                />
              ) : (
                <div className="text-center py-24 text-ink/40">
                  <div className="text-sm">Не удалось загрузить содержимое урока</div>
                </div>
              )

            ) : lessonType === 'theory' && lessonData ? (
              <TheoryLesson
                lesson={lessonData}
                isDone={completed.has(lessonKey('theory', lessonData.public_id))}
                onComplete={() => {
                  markDone('theory', lessonData.public_id);
                  refreshCourseProgress();
                }}
                onLogin={() => navigate(Routes.AUTH)}
                navigate={navigate}
              />

            ) : lessonType === 'radio' && lessonData ? (
              <RadioLesson
                lesson={lessonData}
                selected={selectedRadio}
                setSelected={setSelectedRadio}
                submitted={submitted}
                result={submitResult}
                loading={submitLoading}
                onSubmit={handleRadioSubmit}
                onRetry={handleRadioRetry}
                onLogin={() => navigate(Routes.AUTH)}
                onRefreshLesson={refreshLesson}
                navigate={navigate}
              />

            ) : lessonType === 'checkbox' && lessonData ? (
              <CheckboxLesson
                lesson={lessonData}
                selected={selectedBoxes}
                setSelected={setSelectedBoxes}
                submitted={submitted}
                result={submitResult}
                loading={submitLoading}
                onSubmit={handleBoxSubmit}
                onRetry={handleBoxRetry}
                onLogin={() => navigate(Routes.AUTH)}
                onRefreshLesson={refreshLesson}
                navigate={navigate}
              />

            ) : lessonType === 'short_answer' && lessonData ? (
              <ShortAnswerLesson
                lesson={lessonData}
                answer={shortAnswerText}
                setAnswer={setShortAnswerText}
                submitted={submitted}
                result={submitResult}
                loading={submitLoading}
                onSubmit={handleShortSubmit}
                onRetry={handleShortRetry}
                onLogin={() => navigate(Routes.AUTH)}
                onRefreshLesson={refreshLesson}
                navigate={navigate}
              />

            ) : lessonType === 'coding' && lessonData ? (
              <CodingLesson
                lesson={lessonData}
                isDone={completed.has(lessonKey('coding', lessonData.public_id))}
                onComplete={() => {
                  markDone('coding', lessonData.public_id);
                  refreshCourseProgress();
                }}
                onLogin={() => navigate(Routes.AUTH)}
                onRefreshLesson={refreshLesson}
                navigate={navigate}
              />

            ) : (
              <div className="text-center py-16 text-ink/40">
                <div className="text-5xl mb-4">🎓</div>
                <div className="text-lg font-semibold text-ink/60 mb-2">Выбери задание</div>
                <div className="text-sm">Нажми на квадрат в программе курса выше</div>
              </div>
            )}

            {/* ── Prev / Next navigation ── */}
            {totalLessons > 0 && (currentIdx > 0 || currentIdx <= totalLessons - 1) && (
              <div className="mt-12 pt-6 border-t border-black/[0.05] flex items-center justify-between gap-4">
                <button onClick={goPrev} disabled={currentIdx === 0}
                  className="flex items-center gap-2 px-4 h-11 rounded-xl border border-black/[0.08] text-sm font-semibold text-ink/60
                    hover:border-violet-300 hover:text-violet-600 transition-colors
                    disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:border-black/[0.08] disabled:hover:text-ink/60">
                  <I.ChevronRight className="w-4 h-4 rotate-180"/>
                  Предыдущий
                </button>
                <button onClick={goNext} disabled={false}
                  className="flex items-center gap-2 px-5 h-11 rounded-xl btn-grad text-white text-sm font-semibold shadow-soft
                    disabled:opacity-30 disabled:cursor-not-allowed">
                  {currentIdx >= totalLessons - 1 ? 'К курсу' : 'Следующий'}
                  <I.ChevronRight className="w-4 h-4"/>
                </button>
              </div>
            )}
            </div>
          </div>
          )}
        </div>
      </div>

      {window.LearnHelpFab && (
        <window.LearnHelpFab onOpen={() => setHelpOpen(true)} />
      )}
      {window.LearnHelpDrawer && (
        <window.LearnHelpDrawer
          open={helpOpen}
          onClose={() => setHelpOpen(false)}
          navigate={navigate}
          courseTitle={courseData.title}
          moduleTitle={currentModule?.title || ''}
          lessonType={lessonType}
          lessonData={lessonData}
        />
      )}
    </div>
  );
}

// ─── Meta for tiles ─────────────────────────────────────────────────────────

const TYPE_META = {
  theory:   { emoji: '📖', label: 'Теория' },
  radio:    { emoji: '🔘', label: 'Один ответ' },
  checkbox: { emoji: '☑️', label: 'Несколько ответов' },
  short_answer: { emoji: '✎', label: 'Краткий ответ' },
  coding:   { emoji: '💻', label: 'Задача с кодом' },
};

const CODE_POLL_INTERVAL_MS = 1200;
const CODE_POLL_MAX_ATTEMPTS = 90;

function isCodeSubmissionFinal(status) {
  return status && status !== 'pending' && status !== 'running';
}

async function pollCodeSubmission(publicId) {
  for (let i = 0; i < CODE_POLL_MAX_ATTEMPTS; i++) {
    const sub = await window.fetchApiJson(
      `/api/progress/code/${encodeURIComponent(publicId)}/`,
      { auth: true },
    );
    if (isCodeSubmissionFinal(sub.status)) return sub;
    await new Promise((r) => setTimeout(r, CODE_POLL_INTERVAL_MS));
  }
  throw new Error(
    'Проверка занимает слишком много времени. Обновите страницу и посмотрите историю отправок.',
  );
}

const DEFAULT_PYTHON_CODE = `def solve():
    pass

print(solve())`;

// ─── Theory lesson ───────────────────────────────────────────────────────────

function TheoryLesson({ lesson, isDone, onComplete, onLogin, navigate }) {
  return (
    <div>
      <LessonHeader type="theory" title={lesson.title} label="Теоретический урок"/>

      {lesson.video ? (
        <window.VideoExplanation video={lesson.video} title="Видео-объяснение"/>
      ) : lesson.video_requires_pro || lesson.has_video ? (
        <div className="mt-6 rounded-xl ring-1 ring-amber-200/80 bg-amber-50/80 p-4">
          <div className="flex items-start gap-3">
            <I.Play className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"/>
            <div>
              <p className="text-[14px] font-semibold text-ink">Видео теории — в тарифе Pro</p>
              <p className="text-[12px] text-ink/55 mt-1 leading-relaxed">
                Текст урока доступен всем. Видео-объяснение открывается по тарифу Pro.
              </p>
              <button
                type="button"
                onClick={() => (navigate ? navigate(window.Routes.PRO) : (window.location.href = '/pro'))}
                className="mt-3 inline-flex items-center gap-1.5 min-h-11 text-[13px] font-semibold text-violet-700 hover:text-violet-800"
              >
                Подключить Pro <I.ChevronRight className="w-3.5 h-3.5"/>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {window.TheoryBlocksView ? (
        <window.TheoryBlocksView lesson={lesson} navigate={navigate} />
      ) : (
        <>
          {window.LessonAttachments && (
            <window.LessonAttachments items={lesson.attachments} navigate={navigate} lessonTitle={lesson.title} lessonId={lesson.public_id} />
          )}
          <div
            className="theory-content mt-6"
            dangerouslySetInnerHTML={{ __html: window.renderTaskBodyHtml(lesson.content || '<p>Содержимое урока ещё добавляется.</p>') }}
          />
        </>
      )}
      <window.LessonInstructorNote text={lesson.comment} />

      <div className="mt-10">
        {isDone ? (
          <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
            <span className="check-dot"/>
            <span className="text-sm font-semibold text-emerald-700">Прочитано</span>
          </div>
        ) : (
          <div className="flex items-center gap-3 p-4 rounded-xl bg-blue-50 border border-blue-200">
            <span className="w-2 h-2 rounded-full bg-blue-400"/>
            <span className="text-sm font-semibold text-blue-700">Отметится автоматически после открытия</span>
          </div>
        )}
      </div>

      <window.LessonUserComments
        lessonKind="theory"
        lessonId={lesson.public_id}
        onLogin={onLogin}
      />
    </div>
  );
}

// ─── Radio question ──────────────────────────────────────────────────────────

function RadioLesson({ lesson, selected, setSelected, submitted, result, loading, onSubmit, onRetry, onLogin, onRefreshLesson, navigate }) {
  const loggedIn  = !!window.getAccessToken();
  const isCorrect = result?.is_correct;
  const [sessionFails, setSessionFails] = React.useState(0);
  const prevResultId = React.useRef(null);

  React.useEffect(() => {
    setSessionFails(0);
    prevResultId.current = null;
  }, [lesson.public_id]);

  const effectiveFails = loggedIn ? 0 : sessionFails;
  const solutionUnlocked = window.computeSolutionUnlocked(lesson, effectiveFails, isCorrect);

  React.useEffect(() => {
    if (!submitted) return;
    const resultKey = result?.public_id || 'anon';
    if (prevResultId.current === resultKey) return;
    prevResultId.current = resultKey;

    if (loggedIn && result) {
      onRefreshLesson?.();
    } else if (!loggedIn) {
      setSessionFails((n) => n + 1);
    }
  }, [submitted, result, loggedIn, onRefreshLesson]);

  React.useEffect(() => {
    if (!solutionUnlocked || !loggedIn || lesson.reference_solution) return;
    onRefreshLesson?.();
  }, [solutionUnlocked, loggedIn, lesson.public_id, lesson.reference_solution, onRefreshLesson]);

  return (
    <div>
      <LessonHeader type="radio" title={lesson.title} label="Вопрос — один правильный ответ"/>
      {window.LessonAttachments && (
        <window.LessonAttachments items={lesson.attachments} navigate={navigate} lessonTitle={lesson.title} lessonId={lesson.public_id} statement={lesson.question_text} options={lesson.answer_options} />
      )}

      <div className="mt-6 p-6 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft">
        <p className="text-[14px] text-ink/80 leading-relaxed">{visibleText(lesson.question_text)}</p>
      </div>

      <window.LessonInstructorNote text={lesson.comment} />

      <div className="mt-5 space-y-3">
        {(lesson.answer_options || []).map(opt => {
          const isSel     = selected === opt.public_id;
          const showOk    = submitted && result && isSel && isCorrect;
          const showBad   = submitted && result && isSel && !isCorrect;

          return (
            <label key={opt.public_id}
              className={`flex items-center gap-4 p-4 rounded-xl cursor-pointer select-none transition-all ring-1
                ${submitted ? 'cursor-default' : 'hover:ring-violet-300 hover:bg-violet-50/60'}
                ${isSel && !submitted          ? 'ring-violet-500 bg-violet-50' : ''}
                ${showOk                        ? 'ring-emerald-400 bg-emerald-50' : ''}
                ${showBad                       ? 'ring-red-400 bg-red-50' : ''}
                ${!isSel                        ? 'ring-black/[0.06] bg-white' : ''}
              `}>
              <input type="radio" className="sr-only"
                name={`rq_${lesson.public_id}`}
                value={opt.public_id}
                checked={isSel}
                onChange={() => !submitted && setSelected(opt.public_id)}
              />
              <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all
                ${showOk  ? 'border-emerald-500 bg-emerald-500' : ''}
                ${showBad ? 'border-red-500 bg-red-500' : ''}
                ${isSel && !submitted ? 'border-violet-600 bg-violet-600' : ''}
                ${!isSel  ? 'border-ink/20' : ''}
              `}>
                {isSel && <div className="w-2 h-2 rounded-full bg-white"/>}
              </div>
              <span className={`text-[14px] font-medium leading-snug flex-1
                ${showOk  ? 'text-emerald-800' : ''}
                ${showBad ? 'text-red-800' : ''}
                ${isSel && !submitted ? 'text-violet-800' : 'text-ink/75'}
              `}>{opt.text}</span>
              {showOk  && <I.Check className="w-5 h-5 text-emerald-500 shrink-0"/>}
              {showBad && <I.X    className="w-5 h-5 text-red-500 shrink-0"/>}
            </label>
          );
        })}
      </div>

      <QuizMeta points={lesson.points}/>

      {!submitted && (
        <QuizActions
          disabled={!selected}
          loading={loading}
          loggedIn={loggedIn}
          onSubmit={onSubmit}
          onLogin={onLogin}
        />
      )}

      {submitted && (
        <QuizResult
          isCorrect={isCorrect}
          hasResult={!!result}
          explanation={lesson.explanation}
          pointsEarned={result?.points_earned}
          loggedIn={loggedIn}
          onLogin={onLogin}
          onRetry={!isCorrect ? onRetry : undefined}
          solutionUnlocked={solutionUnlocked}
          hasReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
        />
      )}

      <window.LessonDiscussionSection
        lessonKind="radio"
        lessonId={lesson.public_id}
        onLogin={onLogin}
        showReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
        referenceSolution={lesson.reference_solution}
        solutionUnlocked={solutionUnlocked}
        wrongAttempts={lesson.wrong_attempts}
        sessionFails={effectiveFails}
      />
    </div>
  );
}

// ─── Checkbox question ───────────────────────────────────────────────────────

function CheckboxLesson({ lesson, selected, setSelected, submitted, result, loading, onSubmit, onRetry, onLogin, onRefreshLesson, navigate }) {
  const loggedIn  = !!window.getAccessToken();
  const isCorrect = result?.is_correct;
  const [sessionFails, setSessionFails] = React.useState(0);
  const prevSubmitKey = React.useRef(null);

  React.useEffect(() => {
    setSessionFails(0);
    prevSubmitKey.current = null;
  }, [lesson.public_id]);

  const effectiveFails = loggedIn ? 0 : sessionFails;
  const solutionUnlocked = window.computeSolutionUnlocked(lesson, effectiveFails, isCorrect);

  React.useEffect(() => {
    if (!submitted) return;
    const key = JSON.stringify(result || {});
    if (prevSubmitKey.current === key) return;
    prevSubmitKey.current = key;

    if (loggedIn) {
      onRefreshLesson?.();
    } else if (!isCorrect) {
      setSessionFails((n) => n + 1);
    }
  }, [submitted, result, isCorrect, loggedIn, onRefreshLesson]);

  React.useEffect(() => {
    if (!solutionUnlocked || !loggedIn || lesson.reference_solution) return;
    onRefreshLesson?.();
  }, [solutionUnlocked, loggedIn, lesson.public_id, lesson.reference_solution, onRefreshLesson]);

  const toggle = (id) => {
    if (submitted) return;
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  return (
    <div>
      <LessonHeader type="checkbox" title={lesson.title} label="Вопрос — несколько правильных ответов"/>
      {window.LessonAttachments && (
        <window.LessonAttachments items={lesson.attachments} navigate={navigate} lessonTitle={lesson.title} lessonId={lesson.public_id} statement={lesson.question_text} options={lesson.answer_options} />
      )}

      <div className="mt-6 p-6 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft">
        <p className="text-[14px] text-ink/80 leading-relaxed">{visibleText(lesson.question_text)}</p>
      </div>

      <window.LessonInstructorNote text={lesson.comment} />

      <div className="mt-4 text-[11px] text-ink/40 flex items-center gap-1.5 mb-4">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
        </svg>
        Выберите все правильные варианты
      </div>

      <div className="space-y-3">
        {(lesson.answer_options || []).map(opt => {
          const isSel = selected.has(opt.public_id);
          return (
            <label key={opt.public_id}
              className={`flex items-center gap-4 p-4 rounded-xl cursor-pointer select-none transition-all ring-1
                ${submitted ? 'cursor-default' : 'hover:ring-cyan-300 hover:bg-cyan-50/60'}
                ${isSel && !submitted ? 'ring-cyan-500 bg-cyan-50' : ''}
                ${isSel &&  submitted ? 'ring-violet-400 bg-violet-50' : ''}
                ${!isSel              ? 'ring-black/[0.06] bg-white' : ''}
              `}>
              <input type="checkbox" className="sr-only"
                checked={isSel}
                onChange={() => toggle(opt.public_id)}
              />
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-all
                ${isSel
                  ? 'border-cyan-600 bg-cyan-600'
                  : 'border-ink/20 bg-white'}
              `}>
                {isSel && <I.Check className="w-3 h-3 text-white"/>}
              </div>
              <span className={`text-[14px] font-medium leading-snug flex-1 ${isSel ? 'text-ink' : 'text-ink/70'}`}>
                {opt.text}
              </span>
            </label>
          );
        })}
      </div>

      <QuizMeta points={lesson.points}/>

      {!submitted && (
        <QuizActions
          disabled={false}
          loading={loading}
          loggedIn={loggedIn}
          onSubmit={onSubmit}
          onLogin={onLogin}
        />
      )}

      {submitted && (
        <QuizResult
          isCorrect={isCorrect}
          hasResult={!!result}
          explanation={lesson.explanation}
          pointsEarned={result?.points_earned}
          loggedIn={loggedIn}
          onLogin={onLogin}
          onRetry={!isCorrect ? onRetry : undefined}
          solutionUnlocked={solutionUnlocked}
          hasReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
        />
      )}

      <window.LessonDiscussionSection
        lessonKind="checkbox"
        lessonId={lesson.public_id}
        onLogin={onLogin}
        showReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
        referenceSolution={lesson.reference_solution}
        solutionUnlocked={solutionUnlocked}
        wrongAttempts={lesson.wrong_attempts}
        sessionFails={effectiveFails}
      />
    </div>
  );
}

// ─── Short answer ────────────────────────────────────────────────────────────

function ShortAnswerPython({ lessonId, starter, navigate }) {
  const [code, setCode] = React.useState(() => window.loadTaskCodeDraft?.(lessonId) ?? starter);
  const [running, setRunning] = React.useState(false);
  const [output, setOutput] = React.useState(null);

  const run = async () => {
    setRunning(true);
    setOutput(null);
    try {
      const result = await window.runLessonPython(code);
      setOutput([result.stdout, result.stderr, result.error].filter(Boolean).join('\n') || 'Нет вывода.');
    } catch (error) {
      setOutput(error?.message || 'Интерпретатор не запустился.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="mt-6">
      <window.PythonCodeEditor
        value={code}
        onChange={(value) => {
          setCode(value);
          window.saveTaskCodeDraft?.(lessonId, value);
        }}
        readOnly={running}
        height={260}
        filename="solution.py"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="theory-code__run" onClick={run} disabled={running || !code.trim()}>
          {running ? 'Выполняется…' : 'Запустить Python'}
        </button>
        <button
          type="button"
          className="theory-code__run"
          onClick={() => window.openPlaygroundWithCode(navigate, code, '', null, { taskId: lessonId, force: true })}
        >
          В интерпретатор
        </button>
      </div>
      {output != null && (
        <pre role="status" className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-white p-4 text-sm">
          {output}
        </pre>
      )}
    </div>
  );
}

function ShortAnswerLesson({
  lesson, answer, setAnswer, submitted, result, loading, onSubmit, onRetry, onLogin, onRefreshLesson, navigate,
}) {
  const loggedIn  = !!window.getAccessToken();
  const isCorrect = result?.is_correct;
  const [sessionFails, setSessionFails] = React.useState(0);
  const prevResultId = React.useRef(null);

  React.useEffect(() => {
    setSessionFails(0);
    prevResultId.current = null;
  }, [lesson.public_id]);

  const effectiveFails = loggedIn ? 0 : sessionFails;
  const solutionUnlocked = window.computeSolutionUnlocked(lesson, effectiveFails, isCorrect);

  React.useEffect(() => {
    if (!submitted) return;
    const resultKey = result?.public_id || 'anon';
    if (prevResultId.current === resultKey) return;
    prevResultId.current = resultKey;
    if (loggedIn && result) {
      onRefreshLesson?.();
    } else if (!loggedIn) {
      setSessionFails((n) => n + 1);
    }
  }, [submitted, result, loggedIn, onRefreshLesson]);

  React.useEffect(() => {
    if (!solutionUnlocked || !loggedIn || lesson.reference_solution) return;
    onRefreshLesson?.();
  }, [solutionUnlocked, loggedIn, lesson.public_id, lesson.reference_solution, onRefreshLesson]);

  const examSheet = window.hasExamPicture
    ? window.hasExamPicture(lesson.attachments || [], lesson.question_text || '')
    : !!(window.pairExamImages && window.pairExamImages(lesson.attachments || [], lesson.question_text || ''));
  const { statement, starter } = React.useMemo(() => {
    const source = lesson.question_text || '';
    if (!source.includes('lesson-python-starter')) return { statement: source, starter: null };
    const template = document.createElement('template');
    template.innerHTML = source;
    const block = template.content.querySelector('pre.lesson-python-starter');
    if (!block) return { statement: source, starter: null };
    const starterCode = block.textContent;
    block.remove();
    return { statement: template.innerHTML, starter: starterCode };
  }, [lesson.question_text]);
  const statementHtml = /<\/?[a-z][a-z0-9]*(?:\s|>|\/)/i.test(statement);
  const taskText = visibleText(statement);
  const taskCard = (statementHtml || taskText) ? (
    <div className="mt-6 p-6 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft">
      {statementHtml
        ? <div className="theory-content break-words" dangerouslySetInnerHTML={{ __html: window.dropStudentCoaching(window.renderTaskBodyHtml(statement)) }} />
        : (window.renderExamTruthQuestion(taskText) || <p className="text-[14px] text-ink/80 leading-relaxed">{taskText}</p>)}
    </div>
  ) : null;
  const explanation = Array.isArray(lesson.explanation_blocks) ? lesson.explanation_blocks : [];

  return (
    <div>
      <LessonHeader type="short_answer" title={lesson.title} label="Краткий ответ"/>
      {examSheet ? taskCard : null}
      {window.LessonAttachments && (
        <window.LessonAttachments
          items={lesson.attachments}
          navigate={navigate}
          lessonTitle={lesson.title}
          lessonId={lesson.public_id}
          statement={lesson.question_text}
          options={lesson.answer_options}
          plain={!!examSheet}
        />
      )}

      {examSheet ? null : taskCard}

      {starter != null && (
        <ShortAnswerPython key={lesson.public_id} lessonId={lesson.public_id} starter={starter} navigate={navigate} />
      )}

      {explanation.length > 0 && window.TheoryBlocksView && (
        <div className="mt-6" data-archive-explanation>
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-ink/45">Объяснение</p>
          <window.TheoryBlocksView
            lesson={{
              title: lesson.title,
              public_id: lesson.public_id,
              blocks: explanation,
              attachments: lesson.attachments || [],
              content: '',
            }}
            navigate={navigate}
          />
        </div>
      )}

      <window.LessonInstructorNote text={lesson.comment} />

      <div className="mt-5">
        <label className="text-[11px] font-semibold uppercase tracking-widest text-ink/45 mb-2 block">
          Ваш ответ
        </label>
        <input
          type="text"
          value={answer || ''}
          disabled={submitted}
          onChange={(e) => setAnswer(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !submitted) {
              e.preventDefault();
              onSubmit?.();
            }
          }}
          placeholder="Введите ответ…"
          className="w-full h-12 px-4 rounded-xl bg-white ring-1 ring-black/[0.08] text-[15px] focus:ring-violet-300 disabled:opacity-70"
        />
        <p className="mt-2 text-[11px] text-ink/40">
          Сравнение без учёта регистра и лишних пробелов.
        </p>
      </div>

      <QuizMeta points={lesson.points}/>

      {!submitted && (
        <QuizActions
          disabled={!String(answer || '').trim()}
          loading={loading}
          loggedIn={loggedIn}
          onSubmit={onSubmit}
          onLogin={onLogin}
        />
      )}

      {submitted && (
        <QuizResult
          isCorrect={isCorrect}
          hasResult={!!result}
          explanation={lesson.explanation}
          pointsEarned={result?.points_earned}
          loggedIn={loggedIn}
          onLogin={onLogin}
          onRetry={!isCorrect ? onRetry : undefined}
          solutionUnlocked={solutionUnlocked}
          hasReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
        />
      )}

      {examSheet && window.hasReferenceSolutionMaterial(lesson) && window.InlineReferenceSolution && (
          <window.InlineReferenceSolution
          compact
          navigate={navigate}
          lessonId={lesson.public_id}
          referenceSolution={lesson.reference_solution}
          unlocked={solutionUnlocked}
          loggedIn={loggedIn}
          onLogin={onLogin}
          wrongAttempts={lesson.wrong_attempts}
          sessionFails={effectiveFails}
        />
      )}

      <window.LessonDiscussionSection
        lessonKind="short_answer"
        lessonId={lesson.public_id}
        onLogin={onLogin}
        showReferenceSolution={!examSheet && window.hasReferenceSolutionMaterial(lesson)}
        referenceSolution={lesson.reference_solution}
        solutionUnlocked={solutionUnlocked}
        wrongAttempts={lesson.wrong_attempts}
        sessionFails={effectiveFails}
      />
    </div>
  );
}

// ─── Shared quiz sub-components ──────────────────────────────────────────────

function LessonHeader({ type, title, label, badge, points }) {
  const icons = { theory: '📖', radio: '🔘', checkbox: '☑️', short_answer: '✎', coding: '💻' };
  const tints = {
    theory: 'bg-blue-50',
    radio: 'bg-violet-50',
    checkbox: 'bg-cyan-50',
    short_answer: 'bg-amber-50',
    coding: 'bg-purple-50',
  };
  return (
    <div className="flex items-start gap-3">
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0 ${tints[type] || 'bg-paper'}`}>
        {icons[type] || '📄'}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[10px] font-semibold uppercase tracking-widest text-ink/40 mb-0.5">{label}</div>
        <h1 className="text-[17px] font-bold text-ink leading-snug">{title}</h1>
        {(badge || points != null) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {badge && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-violet-500/10 text-violet-600">{badge}</span>}
            {points != null && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-flame-500/10 text-flame-500">+{points} XP</span>}
          </div>
        )}
      </div>
    </div>
  );
}

function QuizMeta({ points }) {
  if (!points) return null;
  return (
    <div className="mt-4 text-[11px] text-ink/40 flex items-center gap-1">
      <I.Star className="w-3 h-3 text-amber-400"/>
      {points} {points === 1 ? 'балл' : points < 5 ? 'балла' : 'баллов'} за правильный ответ
    </div>
  );
}

function QuizActions({ disabled, loading, loggedIn, onSubmit, onLogin }) {
  return (
    <div className="mt-7 flex flex-wrap items-center gap-3">
      <button onClick={onSubmit} disabled={disabled || loading}
        className="btn-grad btn-shimmer h-12 px-7 rounded-xl text-white font-semibold
          inline-flex items-center gap-2 shadow-soft
          disabled:opacity-40 disabled:cursor-not-allowed">
        {loading
          ? <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"/>
          : <I.Send className="w-4 h-4"/>
        }
        {loading ? 'Проверяем…' : 'Проверить ответ'}
      </button>
      {!loggedIn && (
        <button onClick={onLogin}
          className="h-12 px-4 rounded-xl border border-black/[0.08] text-sm text-ink/55 hover:border-violet-300 hover:text-violet-600 transition-colors">
          Войти для сохранения баллов
        </button>
      )}
    </div>
  );
}

function QuizResult({ isCorrect, hasResult, explanation, pointsEarned, loggedIn, onLogin, onRetry, solutionUnlocked, hasReferenceSolution }) {
  const showScore = hasResult && isCorrect !== undefined;
  return (
    <div className={`mt-7 p-5 rounded-2xl border ${
      !showScore
        ? 'bg-blue-50 border-blue-200'
        : isCorrect
          ? 'bg-emerald-50 border-emerald-200'
          : 'bg-rose-50 border-rose-200'
    }`}>
      <div className="flex items-center gap-2 mb-2">
        {!showScore && (
          <span className="text-sm font-semibold text-blue-700">Ответ записан</span>
        )}
        {showScore && isCorrect && (
          <>
            <span className="check-dot"/>
            <span className="font-bold text-emerald-700">Правильно!</span>
            {pointsEarned > 0 && (
              <span className="text-xs font-semibold text-emerald-600 px-2 py-0.5 rounded-full bg-emerald-100">
                +{pointsEarned} {pointsEarned === 1 ? 'балл' : pointsEarned < 5 ? 'балла' : 'баллов'}
              </span>
            )}
          </>
        )}
        {showScore && !isCorrect && (
          <>
            <span className="cross-dot"/>
            <span className="font-bold text-red-700">Неверно</span>
          </>
        )}
      </div>
      {explanation && (
        <p className="text-[13.5px] text-ink/70 leading-relaxed mt-1">{explanation}</p>
      )}
      {solutionUnlocked && hasReferenceSolution && (
        <button type="button" onClick={() => window.scrollToLessonReferenceSolution?.()}
          className="mt-4 h-11 px-5 rounded-xl bg-white border border-violet-200 text-sm font-semibold text-violet-700
            hover:border-violet-300 hover:bg-violet-50 transition-colors inline-flex items-center gap-2">
          <I.Play className="w-4 h-4"/>
          Разбор ниже ↓
        </button>
      )}
      {onRetry && (
        <button type="button" onClick={onRetry}
          className="mt-4 h-11 px-5 rounded-xl bg-white border border-rose-200 text-sm font-semibold text-rose-700
            hover:border-rose-300 hover:bg-rose-50 transition-colors inline-flex items-center gap-2">
          <I.Refresh className="w-4 h-4"/>
          Решить ещё раз
        </button>
      )}
      {!loggedIn && (
        <button onClick={onLogin}
          className="mt-3 text-[12px] text-violet-600 underline underline-offset-2 hover:text-violet-800 transition-colors">
          Войдите, чтобы сохранить прогресс →
        </button>
      )}
    </div>
  );
}

// ─── Coding challenge ────────────────────────────────────────────────────────

function CodeSubmissionResult({ result, points, loggedIn, onLogin, onRetry, solutionUnlocked, hasReferenceSolution }) {
  if (!result) return null;

  const passed = result.status === 'completed';
  const pending = result.status === 'pending' || result.status === 'running';
  const testsLine = result.total_tests > 0
    ? `${result.tests_passed || 0} / ${result.total_tests} тестов`
    : null;

  return (
    <div className={`mt-7 p-5 rounded-2xl border ${
      pending
        ? 'bg-blue-50 border-blue-200'
        : passed
          ? 'bg-emerald-50 border-emerald-200'
          : 'bg-rose-50 border-rose-200'
    }`}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        {pending && (
          <span className="text-sm font-semibold text-blue-700">Решение в очереди на проверку…</span>
        )}
        {passed && (
          <>
            <span className="check-dot"/>
            <span className="font-bold text-emerald-700">Все тесты пройдены!</span>
            {points > 0 && (
              <span className="text-xs font-semibold text-emerald-600 px-2 py-0.5 rounded-full bg-emerald-100">
                +{points} {points === 1 ? 'балл' : points < 5 ? 'балла' : 'баллов'}
              </span>
            )}
          </>
        )}
        {!pending && !passed && (
          <>
            <span className="cross-dot"/>
            <span className="font-bold text-red-700">Решение не принято</span>
          </>
        )}
      </div>

      {testsLine && (
        <p className="text-[13.5px] text-ink/70">{testsLine}</p>
      )}

      {result.error_message && (
        <pre className="mt-3 p-4 rounded-xl bg-[#0d1117] text-[12px] text-red-300 whitespace-pre-wrap font-mono leading-[1.55] overflow-x-auto">
          {result.error_message}
        </pre>
      )}

      {result.failed_test_number != null && (
        <p className="mt-2 text-[13px] text-ink/65">
          Не прошёл тест №{result.failed_test_number}
        </p>
      )}

      {(result.actual_output != null || result.expected_output != null) && (
        <div className="mt-3 rounded-xl bg-[#0d1117] p-4 space-y-3 text-[12px] font-mono overflow-x-auto">
          {result.actual_output != null && (
            <div>
              <span className="text-white/40">ваш вывод</span>
              <pre className="whitespace-pre-wrap mt-1 text-red-300">{result.actual_output}</pre>
            </div>
          )}
          {result.expected_output != null && (
            <div>
              <span className="text-white/40">ожидалось</span>
              <pre className="whitespace-pre-wrap mt-1 text-emerald-300">{result.expected_output}</pre>
            </div>
          )}
        </div>
      )}

      {!pending && !passed && onRetry && (
        <button type="button" onClick={onRetry}
          className="mt-4 h-11 px-5 rounded-xl bg-white border border-rose-200 text-sm font-semibold text-rose-700
            hover:border-rose-300 hover:bg-rose-50 transition-colors inline-flex items-center gap-2">
          <I.Refresh className="w-4 h-4"/>
          Решить ещё раз
        </button>
      )}

      {solutionUnlocked && hasReferenceSolution && (
        <button type="button" onClick={() => window.scrollToLessonReferenceSolution?.()}
          className="mt-4 h-11 px-5 rounded-xl bg-white border border-violet-200 text-sm font-semibold text-violet-700
            hover:border-violet-300 hover:bg-violet-50 transition-colors inline-flex items-center gap-2">
          <I.Play className="w-4 h-4"/>
          Разбор ниже ↓
        </button>
      )}

      {!loggedIn && (
        <button onClick={onLogin}
          className="mt-3 text-[12px] text-violet-600 underline underline-offset-2 hover:text-violet-800 transition-colors">
          Войдите, чтобы сохранить прогресс →
        </button>
      )}
    </div>
  );
}

function storedTaskCode(lesson) {
  const saved = window.loadTaskCodeDraft?.(lesson?.public_id);
  return saved != null ? saved : (lesson?.initial_code || DEFAULT_PYTHON_CODE);
}

function CodingLesson({ lesson, isDone, onComplete, onLogin, onRefreshLesson, navigate }) {
  const loggedIn = !!window.getAccessToken();
  const [code, setCode] = React.useState(() => storedTaskCode(lesson));
  const [submitLoading, setSubmitLoading] = React.useState(false);
  const [submitError, setSubmitError] = React.useState(null);
  const [submitResult, setSubmitResult] = React.useState(null);
  const [history, setHistory] = React.useState([]);
  const [historyLoading, setHistoryLoading] = React.useState(false);

  const loadHistory = React.useCallback(async () => {
    if (!loggedIn || !lesson?.public_id) {
      setHistory([]);
      return;
    }
    setHistoryLoading(true);
    try {
      const data = await window.fetchApiJson(
        `/api/progress/code/?challenge_public_id=${encodeURIComponent(lesson.public_id)}`,
        { auth: true },
      );
      const rows = Array.isArray(data) ? data : (data.results || []);
      setHistory(rows.slice(0, 12));
    } catch (_) {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [lesson?.public_id, loggedIn]);

  const codeBaseline = React.useRef(code);
  React.useEffect(() => {
    const next = storedTaskCode(lesson);
    codeBaseline.current = next;
    setCode(next);
    setSubmitLoading(false);
    setSubmitError(null);
    setSubmitResult(null);
  }, [lesson.public_id, lesson.initial_code]);

  React.useEffect(() => {
    if (!lesson?.public_id || code === codeBaseline.current) return;
    codeBaseline.current = code;
    window.saveTaskCodeDraft?.(lesson.public_id, code);
  }, [code, lesson?.public_id]);

  React.useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  React.useEffect(() => {
    window.__learnAssistantCode = code || '';
    return () => {
      if (window.__learnAssistantCode === code) {
        window.__learnAssistantCode = '';
      }
    };
  }, [code]);

  const tests = (lesson.test_cases || []).slice().sort(
    (a, b) => (a.order_index || 0) - (b.order_index || 0),
  );

  const solved = isDone || submitResult?.status === 'completed';
  const failed = submitResult && isCodeSubmissionFinal(submitResult.status) && submitResult.status !== 'completed';
  const solutionUnlocked = window.computeSolutionUnlocked(lesson, 0, solved);

  React.useEffect(() => {
    if (!solutionUnlocked || !loggedIn || lesson.reference_solution) return;
    onRefreshLesson?.();
  }, [solutionUnlocked, loggedIn, lesson.public_id, lesson.reference_solution, onRefreshLesson]);

  const handleSubmit = async () => {
    if (submitLoading) return;
    if (!loggedIn) {
      onLogin();
      return;
    }
    const trimmed = (code || '').trim();
    if (!trimmed) {
      setSubmitError('Введите код решения.');
      return;
    }

    setSubmitLoading(true);
    setSubmitError(null);
    setSubmitResult(null);

    try {
      const created = await window.fetchApiJson('/api/progress/code/', {
        method: 'POST',
        body: { challenge: lesson.public_id, code: trimmed },
        auth: true,
      });
      setSubmitResult(created);

      if (isCodeSubmissionFinal(created.status)) {
        if (created.status === 'completed') onComplete();
        else onRefreshLesson?.();
        loadHistory();
        return;
      }

      const final = await pollCodeSubmission(created.public_id);
      setSubmitResult(final);
      if (final.status === 'completed') onComplete();
      else onRefreshLesson?.();
      loadHistory();
    } catch (e) {
      setSubmitError(e.message || 'Не удалось отправить решение');
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleRetry = () => {
    setSubmitResult(null);
    setSubmitError(null);
  };

  return (
    <div>
      <LessonHeader
        type="coding"
        title={lesson.title}
        label="Задача с кодом"
        badge={lesson.difficulty_display || lesson.difficulty}
        points={lesson.points}
      />
      {window.LessonAttachments && (
        <window.LessonAttachments
          items={lesson.attachments}
          navigate={navigate}
          lessonTitle={lesson.title}
          lessonId={lesson.public_id}
          statement={[visibleText(lesson.description), lesson.instructions].filter(Boolean).join('\n\n')}
          tests={lesson.test_cases}
        />
      )}

      {visibleText(lesson.description) && (
        <div className="mt-6 p-6 bg-white rounded-2xl ring-1 ring-black/[0.05] shadow-soft whitespace-pre-wrap text-[15px] text-ink/80 leading-relaxed">
          {visibleText(lesson.description)}
        </div>
      )}

      <window.LessonInstructorNote text={lesson.comment} />

      {lesson.instructions && (
        <div className="mt-5">
          <div className="text-xs font-semibold uppercase tracking-widest text-ink/60 mb-2">Инструкции</div>
          <div className="rounded-xl bg-black/[0.025] ring-1 ring-black/[0.04] p-4 font-mono text-[13px] whitespace-pre-wrap">
            {lesson.instructions}
          </div>
        </div>
      )}

      {tests.length > 0 && (
        <div className="mt-6 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-widest text-ink/60">
            Публичные тесты ({tests.length})
          </div>
          {tests.map((tc, i) => (
            <div key={tc.public_id || i} className="rounded-xl ring-1 ring-black/[0.06] p-4 bg-black/[0.02] text-[13px] font-mono">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-ink/45 mb-2">Тест {i + 1}</div>
              <div><span className="text-ink/50">вход: </span><pre className="whitespace-pre-wrap mt-0.5">{tc.input_data}</pre></div>
              <div><span className="text-ink/50">ожидается: </span><pre className="whitespace-pre-wrap mt-0.5 text-emerald-700">{tc.expected_output}</pre></div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8">
        <window.PythonCodeEditor
          value={code}
          onChange={setCode}
          readOnly={submitLoading}
          height={320}
          filename="solution.py"
        />
      </div>

      {(lesson.time_limit_ms || lesson.memory_limit_mb) && (
        <p className="mt-3 text-sm text-ink/50">
          Лимиты: {lesson.time_limit_ms || '—'} мс, {lesson.memory_limit_mb || '—'} МБ.
        </p>
      )}

      {submitError && (
        <p className="mt-4 text-sm text-red-600">{submitError}</p>
      )}

      {(!submitResult || failed) && (
        <QuizActions
          disabled={!code.trim()}
          loading={submitLoading}
          loggedIn={loggedIn}
          onSubmit={handleSubmit}
          onLogin={onLogin}
        />
      )}

      <CodeSubmissionResult
        result={submitResult}
        points={lesson.points}
        loggedIn={loggedIn}
        onLogin={onLogin}
        onRetry={failed ? handleRetry : undefined}
        solutionUnlocked={solutionUnlocked}
        hasReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
      />

      {loggedIn && (
        <div className="mt-8 rounded-2xl ring-1 ring-black/[0.06] bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-black/[0.06] flex items-center justify-between">
            <div className="text-sm font-bold">История проверок</div>
            {historyLoading && <span className="text-[11px] text-ink/40">загрузка…</span>}
          </div>
          {!history.length ? (
            <div className="px-4 py-6 text-sm text-ink/45">Пока нет отправок по этой задаче.</div>
          ) : (
            <ul className="divide-y divide-black/[0.05]">
              {history.map((row) => {
                const ok = row.status === 'completed';
                const when = row.submitted_at
                  ? new Date(row.submitted_at).toLocaleString('ru-RU', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                  : '';
                return (
                  <li key={row.public_id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm">
                        <span className={`font-semibold ${ok ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {ok ? 'Принято' : (row.status || 'ошибка')}
                        </span>
                        {row.total_tests > 0 && (
                          <span className="text-ink/45 text-xs font-mono">{row.tests_passed}/{row.total_tests}</span>
                        )}
                        <span className="text-ink/35 text-xs">{when}</span>
                      </div>
                      {row.error_message && (
                        <div className="mt-1 text-xs text-ink/55 line-clamp-2">{row.error_message}</div>
                      )}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button type="button" onClick={() => setCode(row.code || '')}
                        className="h-9 px-3 rounded-lg text-xs font-semibold ring-1 ring-black/[0.08] hover:bg-black/[0.03]">
                        В редактор
                      </button>
                      <button type="button" onClick={() => window.openPlaygroundWithCode?.(null, row.code || '', '', null, { taskId: lesson.public_id, force: true })}
                        className="h-9 px-3 rounded-lg text-xs font-semibold text-cyan-800 bg-cyan-50 ring-1 ring-cyan-200/80 hover:bg-cyan-100">
                        Интерпретатор
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {solved && !submitLoading && (
        <div className="mt-6 flex items-center gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200">
          <span className="check-dot"/>
          <span className="text-sm font-semibold text-emerald-700">Задача решена</span>
        </div>
      )}

      <window.LessonDiscussionSection
        lessonKind="coding"
        lessonId={lesson.public_id}
        onLogin={onLogin}
        showReferenceSolution={window.hasReferenceSolutionMaterial(lesson)}
        referenceSolution={lesson.reference_solution}
        solutionUnlocked={solutionUnlocked}
        wrongAttempts={lesson.wrong_attempts}
        sessionFails={0}
      />
    </div>
  );
}

window.LearnPage = LearnPage;
window.CourseModuleFlow = CourseModuleFlow;
