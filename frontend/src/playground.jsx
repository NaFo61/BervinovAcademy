// Browser Python interpreter (Pyodide) — code / stdin / stdout, no tests

const PYODIDE_VERSION = '0.27.5';
const PYODIDE_INDEXES = [
  `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`,
  `https://cdn.jsdelivr.net/npm/pyodide@${PYODIDE_VERSION}/`,
];
const PYODIDE_LOAD_TIMEOUT_MS = 45000;
const DEFAULT_PLAYGROUND_CODE = `name = input("Как тебя зовут? ")
print(f"Привет, {name}!")
`;

function loadScriptWithTimeout(src, timeoutMs) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    const timer = setTimeout(() => reject(new Error(`Таймаут загрузки ${src}`)), timeoutMs);
    s.onload = () => { clearTimeout(timer); resolve(); };
    s.onerror = () => { clearTimeout(timer); reject(new Error(`Не удалось загрузить ${src}`)); };
    document.head.appendChild(s);
  });
}

function ensurePyodide() {
  if (window.__pyodideInstance) return Promise.resolve(window.__pyodideInstance);
  if (window.__pyodideLoading) return window.__pyodideLoading;

  window.__pyodideLoading = (async () => {
    let lastErr = null;
    for (let i = 0; i < PYODIDE_INDEXES.length; i += 1) {
      const indexURL = PYODIDE_INDEXES[i];
      try {
        if (!window.loadPyodide) {
          await loadScriptWithTimeout(`${indexURL}pyodide.js`, PYODIDE_LOAD_TIMEOUT_MS);
        }
        const pyodide = await Promise.race([
          // Keep Python's js module separate from the site's window and fetch.
          window.loadPyodide({ indexURL, jsglobals: Object.create(null) }),
          new Promise((_, reject) => {
            setTimeout(() => reject(new Error('Таймаут инициализации Pyodide')), PYODIDE_LOAD_TIMEOUT_MS);
          }),
        ]);
        window.__pyodideInstance = pyodide;
        return pyodide;
      } catch (err) {
        lastErr = err;
        window.loadPyodide = undefined;
      }
    }
    throw lastErr || new Error('Не удалось загрузить Pyodide');
  })().catch((err) => {
    window.__pyodideLoading = null;
    throw err;
  });

  return window.__pyodideLoading;
}

function playgroundFileName(name) {
  const base = String(name || 'data.txt').split(/[/\\]/).pop() || 'data.txt';
  return base.replace(/[^\w.\- ()а-яА-ЯёЁ]/g, '_') || 'data.txt';
}

const ACADEMY_PYTHON = String.raw`
import builtins
import json
import math
import os
import sys
import types

_OPS = []
_TURTLES = []
_STATE = {"bg": "#ffffff", "default": None}
_MAX_OPS = 8000

def _add(op):
    if len(_OPS) < _MAX_OPS:
        _OPS.append(op)

_NAMES = {
    "black": "#000000",
    "white": "#ffffff",
    "red": "#e11d48",
    "green": "#059669",
    "blue": "#2563eb",
    "yellow": "#eab308",
    "orange": "#f97316",
    "purple": "#7c3aed",
    "violet": "#7c3aed",
    "brown": "#92400e",
    "gray": "#64748b",
    "grey": "#64748b",
    "pink": "#db2777",
    "cyan": "#0ea5e9",
    "lightblue": "#bae6fd",
    "lightgreen": "#bbf7d0",
}

def _hex_byte(n):
    n = int(max(0, min(255, round(n))))
    chars = "0123456789abcdef"
    return chars[n // 16] + chars[n % 16]

def _parse_color(*args):
    if len(args) == 1 and isinstance(args[0], (tuple, list)):
        args = tuple(args[0])
    if len(args) == 1 and isinstance(args[0], str):
        raw = args[0].strip().lower()
        if raw in _NAMES:
            return _NAMES[raw]
        if raw.startswith("#") and len(raw) == 4:
            return "#" + "".join(ch * 2 for ch in raw[1:])
        if raw.startswith("#") and len(raw) == 7:
            return raw
        return "#0b1226"
    nums = args
    if len(nums) == 3 and all(isinstance(n, (int, float)) and not isinstance(n, bool) for n in nums):
        vals = []
        for n in nums:
            vals.append(n * 255 if 0 <= n <= 1 else n)
        return "#" + "".join(_hex_byte(n) for n in vals)
    return "#0b1226"

class Turtle:
    def __init__(self):
        self._x = 0.0
        self._y = 0.0
        self._heading = 0.0
        self._down = True
        self._pencolor = "#0b1226"
        self._fillcolor = "#0b1226"
        self._pensize = 2.0
        self._visible = True
        self._filling = False
        self._fill_pts = []
        _TURTLES.append(self)

    def _move(self, nx, ny):
        if self._down:
            _add(["line", self._x, self._y, nx, ny, self._pencolor, self._pensize])
        if self._filling:
            self._fill_pts.append((nx, ny))
        self._x = nx
        self._y = ny

    def forward(self, distance):
        distance = float(distance)
        rad = math.radians(self._heading)
        self._move(self._x + math.cos(rad) * distance, self._y + math.sin(rad) * distance)

    def backward(self, distance):
        self.forward(-float(distance))

    def right(self, angle):
        self._heading -= float(angle)

    def left(self, angle):
        self._heading += float(angle)

    def goto(self, x, y=None):
        if y is None and isinstance(x, (tuple, list)):
            x, y = x[0], x[1]
        self._move(float(x), float(y))

    def setx(self, x):
        self.goto(float(x), self._y)

    def sety(self, y):
        self.goto(self._x, float(y))

    def setheading(self, angle):
        self._heading = float(angle)

    def home(self):
        self.goto(0, 0)
        self.setheading(0)

    def penup(self):
        self._down = False

    def pendown(self):
        self._down = True

    def pencolor(self, *args):
        if not args:
            return self._pencolor
        self._pencolor = _parse_color(*args)
        return None

    def fillcolor(self, *args):
        if not args:
            return self._fillcolor
        self._fillcolor = _parse_color(*args)
        return None

    def color(self, *args):
        if not args:
            return (self._pencolor, self._fillcolor)
        if len(args) == 1:
            paint = _parse_color(args[0])
            self._pencolor = paint
            self._fillcolor = paint
            return None
        self._pencolor = _parse_color(args[0])
        self._fillcolor = _parse_color(args[1])
        return None

    def pensize(self, width=None):
        if width is None:
            return self._pensize
        self._pensize = max(0.5, float(width))
        return None

    def circle(self, radius, extent=None, steps=None):
        radius = float(radius)
        if radius == 0:
            return
        extent = 360.0 if extent is None else float(extent)
        if steps is None:
            steps = int(max(8, min(180, abs(extent) / 6.0)))
        if steps < 1:
            return
        sign = 1 if radius >= 0 else -1
        step_angle = extent / float(steps)
        length = abs(radius) * math.radians(abs(step_angle))
        for _ in range(steps):
            self.left(sign * step_angle / 2.0)
            self.forward(length)
            self.left(sign * step_angle / 2.0)

    def dot(self, size=None, *color):
        paint = self._pencolor if not color else _parse_color(*color)
        width = float(size) if size else max(self._pensize + 4, 8)
        _add(["dot", self._x, self._y, width, paint])

    def begin_fill(self):
        self._filling = True
        self._fill_pts = [(self._x, self._y)]

    def end_fill(self):
        pts = self._fill_pts
        self._filling = False
        self._fill_pts = []
        if len(pts) >= 3:
            _add(["fill", [[p[0], p[1]] for p in pts], self._fillcolor])

    def write(self, arg, move=False, align="left", font=("Arial", 12, "normal")):
        size = 14
        if isinstance(font, (tuple, list)) and len(font) > 1:
            try:
                size = int(font[1])
            except (TypeError, ValueError):
                size = 14
        _add(["text", self._x, self._y, str(arg), self._pencolor, size])

    def hideturtle(self):
        self._visible = False

    def showturtle(self):
        self._visible = True

    def speed(self, value=None):
        return 0

    def pos(self):
        return (self._x, self._y)

    def xcor(self):
        return self._x

    def ycor(self):
        return self._y

    def heading(self):
        return self._heading % 360

    def isdown(self):
        return self._down

    def clear(self):
        _OPS.clear()

    def reset(self):
        _OPS.clear()
        self._x = 0.0
        self._y = 0.0
        self._heading = 0.0
        self._down = True
        self._visible = True

    def shapesize(self, *args, **kwargs):
        return None

    def tilt(self, *args, **kwargs):
        return None

for _alias, _name in (
    ("fd", "forward"),
    ("bk", "backward"),
    ("back", "backward"),
    ("rt", "right"),
    ("lt", "left"),
    ("pu", "penup"),
    ("up", "penup"),
    ("pd", "pendown"),
    ("down", "pendown"),
    ("seth", "setheading"),
    ("setpos", "goto"),
    ("setposition", "goto"),
    ("st", "showturtle"),
    ("ht", "hideturtle"),
    ("width", "pensize"),
    ("position", "pos"),
    ("turtlesize", "shapesize"),
):
    setattr(Turtle, _alias, getattr(Turtle, _name))

class Screen:
    def bgcolor(self, *args):
        if args:
            _STATE["bg"] = _parse_color(*args)
        return _STATE["bg"]

    def exitonclick(self):
        return None

    def mainloop(self):
        return None

    def setup(self, *args, **kwargs):
        return None

    def title(self, *args, **kwargs):
        return None

    def tracer(self, *args, **kwargs):
        return None

    def update(self, *args, **kwargs):
        return None

    def clearscreen(self):
        _OPS.clear()

    def reset(self):
        _OPS.clear()

_SCREEN = Screen()

def _pen():
    if _STATE["default"] is None:
        _STATE["default"] = Turtle()
    return _STATE["default"]

def _export_body():
    turtles = []
    for item in _TURTLES:
        if not item._visible:
            continue
        turtles.append({
            "x": item._x,
            "y": item._y,
            "heading": item._heading,
            "color": item._pencolor,
        })
    return {"bg": _STATE["bg"], "ops": list(_OPS), "turtles": turtles}

def __academy_reset_turtle():
    _OPS.clear()
    _TURTLES.clear()
    _STATE["bg"] = "#ffffff"
    _STATE["default"] = None

def __academy_turtle_json():
    return json.dumps(_export_body())

def _install_turtle_module():
    mod = types.ModuleType("turtle")
    names = [
        "forward", "backward", "right", "left", "goto", "setx", "sety",
        "setheading", "home", "penup", "pendown", "pencolor", "fillcolor",
        "color", "pensize", "circle", "dot", "begin_fill", "end_fill",
        "write", "hideturtle", "showturtle", "speed", "pos", "xcor", "ycor",
        "heading", "isdown", "clear", "reset", "fd", "bk", "back", "rt", "lt",
        "pu", "up", "pd", "down", "seth", "setpos", "setposition", "st", "ht",
        "width", "position",
    ]
    for name in names:
        def _make(method):
            def fn(*args, **kwargs):
                return getattr(_pen(), method)(*args, **kwargs)
            return fn
        setattr(mod, name, _make(name))
    def done():
        return None
    mod.done = done
    mod.mainloop = done
    mod.exitonclick = lambda: None
    def bgcolor(*args):
        return _SCREEN.bgcolor(*args)
    mod.bgcolor = bgcolor
    mod.getscreen = lambda: _SCREEN
    mod.colormode = lambda *a: 255
    mod.clearscreen = lambda: _OPS.clear()
    mod.resetscreen = mod.clearscreen
    mod.Screen = Screen
    mod.TurtleScreen = Screen
    mod.Turtle = Turtle
    mod.RawTurtle = Turtle
    mod.setup = lambda *a, **k: None
    mod.title = lambda *a, **k: None
    mod.tracer = lambda *a, **k: None
    mod.update = lambda *a, **k: None
    sys.modules["turtle"] = mod

_BLOCKED = {
    "socket", "ssl", "urllib", "http", "requests", "httpx", "aiohttp",
    "subprocess", "ctypes", "multiprocessing", "pty", "webbrowser",
    "ftplib", "smtplib", "poplib", "imaplib", "telnetlib", "xmlrpc",
    "nntplib", "micropip", "antigravity",
}

class _BlockedFinder:
    def find_spec(self, fullname, path, target=None):
        root = fullname.split(".")[0]
        blocked = (
            fullname in _BLOCKED
            or root in _BLOCKED
            or fullname.startswith("pyodide.http")
        )
        if blocked:
            raise PermissionError(
                "Сеть и системные команды в учебном интерпретаторе выключены"
            )
        return None

def _deny(*_args, **_kwargs):
    raise PermissionError("Команды системы в учебном интерпретаторе выключены")

def _install_guards():
    if not any(isinstance(item, _BlockedFinder) for item in sys.meta_path):
        sys.meta_path.insert(0, _BlockedFinder())
    for name in (
        "system", "popen",
        "execl", "execle", "execlp", "execlpe",
        "execv", "execve", "execvp", "execvpe",
    ):
        if hasattr(os, name):
            setattr(os, name, _deny)
    real_open = getattr(builtins, "_academy_open", None) or builtins.open
    builtins._academy_open = real_open
    bases = []
    for raw in ("/home/pyodide", os.getcwd()):
        try:
            base = os.path.realpath(raw)
        except OSError:
            continue
        if base not in bases:
            bases.append(base)

    def _allowed(path):
        for base in bases:
            if path == base or path.startswith(base + os.sep):
                return True
        return False

    def _safe_open(file, mode="r", *args, **kwargs):
        if isinstance(file, int):
            return real_open(file, mode, *args, **kwargs)
        try:
            raw_path = os.fspath(file)
        except TypeError:
            raw_path = str(file)
        if not isinstance(raw_path, str):
            raw_path = str(raw_path)
        joined = raw_path if os.path.isabs(raw_path) else os.path.join(os.getcwd(), raw_path)
        try:
            path = os.path.realpath(joined)
        except OSError:
            path = joined
        if not _allowed(path):
            raise PermissionError("Файлы компьютера в учебном интерпретаторе недоступны")
        return real_open(file, mode, *args, **kwargs)

    builtins.open = _safe_open
    try:
        import js
        js.fetch = _deny
    except Exception:
        pass
    try:
        import pyodide
        class _NoHttp:
            def __getattr__(self, _name):
                raise PermissionError("Сеть в учебном интерпретаторе выключена")
        pyodide.http = _NoHttp()
    except Exception:
        pass

def __academy_prepare_run():
    __academy_reset_turtle()
    _install_turtle_module()
    _install_guards()
`;

function renderTurtleScene(scene) {
  if (!scene || typeof scene !== 'object') return '';
  const ops = Array.isArray(scene.ops) ? scene.ops : [];
  const turtles = Array.isArray(scene.turtles) ? scene.turtles : [];
  if (!ops.length && !turtles.length) return '';
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x, y) => {
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    minX = Math.min(minX, nx);
    minY = Math.min(minY, ny);
    maxX = Math.max(maxX, nx);
    maxY = Math.max(maxY, ny);
  };
  ops.forEach((op) => {
    if (!op) return;
    if (op[0] === 'line') {
      add(op[1], op[2]);
      add(op[3], op[4]);
    } else if (op[0] === 'dot' || op[0] === 'text') {
      add(op[1], op[2]);
    } else if (op[0] === 'fill' && Array.isArray(op[1])) {
      op[1].forEach((pt) => add(pt[0], pt[1]));
    }
  });
  turtles.forEach((item) => add(item.x, item.y));
  if (!Number.isFinite(minX)) {
    minX = -20;
    maxX = 20;
    minY = -20;
    maxY = 20;
  }
  const pad = 28;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;
  const worldW = Math.max(40, maxX - minX);
  const worldH = Math.max(40, maxY - minY);
  const scale = Math.min(720 / worldW, 480 / worldH);
  const width = Math.max(120, Math.round(worldW * scale));
  const height = Math.max(90, Math.round(worldH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = scene.bg || '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const X = (x) => (Number(x) - minX) * scale;
  const Y = (y) => (maxY - Number(y)) * scale;
  ops.filter((op) => op && op[0] === 'fill').forEach((op) => {
    const pts = op[1] || [];
    if (pts.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
    pts.slice(1).forEach((pt) => ctx.lineTo(X(pt[0]), Y(pt[1])));
    ctx.closePath();
    ctx.fillStyle = op[2] || '#93c5fd';
    ctx.fill();
  });
  ops.filter((op) => op && op[0] === 'line').forEach((op) => {
    ctx.beginPath();
    ctx.moveTo(X(op[1]), Y(op[2]));
    ctx.lineTo(X(op[3]), Y(op[4]));
    ctx.strokeStyle = op[5] || '#0b1226';
    ctx.lineWidth = Math.max(1.25, Number(op[6]) || 2);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  });
  ops.filter((op) => op && op[0] === 'dot').forEach((op) => {
    ctx.beginPath();
    ctx.arc(X(op[1]), Y(op[2]), Math.max(2, (Number(op[3]) || 6) / 2), 0, Math.PI * 2);
    ctx.fillStyle = op[4] || '#0b1226';
    ctx.fill();
  });
  ops.filter((op) => op && op[0] === 'text').forEach((op) => {
    ctx.fillStyle = op[4] || '#0b1226';
    ctx.font = `${Math.max(12, Number(op[5]) || 14)}px sans-serif`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(String(op[3] || ''), X(op[1]), Y(op[2]));
  });
  turtles.forEach((item) => {
    ctx.save();
    ctx.translate(X(item.x), Y(item.y));
    ctx.rotate(-(Number(item.heading) || 0) * Math.PI / 180);
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-8, 6);
    ctx.lineTo(-8, -6);
    ctx.closePath();
    ctx.fillStyle = item.color || '#059669';
    ctx.fill();
    ctx.restore();
  });
  try {
    return canvas.toDataURL('image/png');
  } catch (_) {
    return '';
  }
}

async function ensureAcademyPython(pyodide) {
  if (!pyodide.__academyReady) {
    await pyodide.runPythonAsync(ACADEMY_PYTHON);
    pyodide.__academyReady = true;
  }
  await pyodide.runPythonAsync('__academy_prepare_run()');
}

function readTurtlePicture(pyodide) {
  try {
    const raw = pyodide.runPython('__academy_turtle_json()');
    const text = raw == null ? '' : String(raw);
    if (raw && typeof raw.destroy === 'function') raw.destroy();
    if (!text || text === 'undefined') return '';
    return renderTurtleScene(JSON.parse(text));
  } catch (_) {
    return '';
  }
}

let pythonExecution = Promise.resolve();

function runPythonInBrowser(code, stdinText, files, isolated = false) {
  const execution = pythonExecution.then(() => executePython(code, stdinText, files, isolated));
  pythonExecution = execution.catch(() => {});
  return execution;
}

window.runLessonPython = (code) => runPythonInBrowser(code, '', [], true);

async function executePython(code, stdinText, files, isolated) {
  const pyodide = await ensurePyodide();
  const stdin = String(stdinText ?? '');
  const attached = Array.isArray(files) ? files : [];
  for (const file of attached) {
    if (!file?.name) continue;
    pyodide.FS.writeFile(playgroundFileName(file.name), String(file.text || ''));
  }
  const stdoutChunks = [];
  const stderrChunks = [];
  const decoder = new TextDecoder('utf-8');
  const pushDecoded = (target, s) => {
    if (s == null || s === '') return;
    if (typeof s === 'string') {
      target.push(s);
      return;
    }
    try {
      target.push(decoder.decode(s));
    } catch (_) {
      target.push(String(s));
    }
  };

  const attach = (setter, target) => {
    try {
      setter({
        write(buf) {
          pushDecoded(target, buf);
          return buf?.length ?? buf?.byteLength ?? 0;
        },
        isatty: false,
      });
    } catch (_) {
      setter({
        batched: (s) => {
          const text = String(s ?? '');
          target.push(text.endsWith('\n') ? text : `${text}\n`);
        },
      });
    }
  };

  attach((opts) => pyodide.setStdout(opts), stdoutChunks);
  attach((opts) => pyodide.setStderr(opts), stderrChunks);

  await pyodide.runPythonAsync(`
import sys
from io import StringIO
sys.stdin = StringIO(${JSON.stringify(stdin)})
`);
  await ensureAcademyPython(pyodide);

  let runError = '';
  const globals = isolated ? pyodide.runPython('dict()') : null;
  try {
    await pyodide.runPythonAsync(code || '', globals ? { globals } : undefined);
  } catch (err) {
    runError = err?.message || String(err);
  } finally {
    globals?.destroy();
  }
  const turtle = readTurtlePicture(pyodide);
  return {
    ok: !runError,
    stdout: stdoutChunks.join(''),
    stderr: stderrChunks.join(''),
    error: runError,
    turtle,
  };
}

function usePaneDivider({ label, vertical, storageKey, min, max, initial, percent = false }) {
  const drag = React.useRef(null);
  const clamp = n => Math.min(max, Math.max(min, Math.round(n)));
  const [position, setPosition] = React.useState(() => {
    try { return clamp(Number(localStorage.getItem(storageKey)) || initial); }
    catch { return initial; }
  });
  const update = n => setPosition(clamp(n));
  React.useEffect(() => {
    const timer = setTimeout(() => {
      try { localStorage.setItem(storageKey, String(position)); } catch { /* optional */ }
    }, 120);
    return () => clearTimeout(timer);
  }, [position, storageKey]);
  const axis = vertical ? 'clientX' : 'clientY';
  return [position, (
    <div role="separator" tabIndex={0} aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min} aria-valuemax={max} aria-valuenow={position}
      title={label + ' · Двойной щелчок для сброса'}
      className={`flex shrink-0 touch-none select-none items-center justify-center bg-slate-100 hover:bg-violet-100 focus-visible:ring-2 focus-visible:ring-violet-500 ${vertical ? 'w-3 cursor-col-resize' : 'h-3 cursor-row-resize'}`}
      onPointerDown={e => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const parent = e.currentTarget.parentElement;
        drag.current = { start: e[axis], value: position, factor: percent ? 100 / (vertical ? parent.clientWidth : parent.clientHeight) : 1 };
      }}
      onPointerMove={e => {
        const d = drag.current;
        if (d && e.currentTarget.hasPointerCapture(e.pointerId)) {
          setPosition(clamp(d.value + (e[axis] - d.start) * d.factor));
        }
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onDoubleClick={() => update(initial)}
      onKeyDown={e => {
        const step = percent ? 2 : 20;
        const keys = { Home: min, End: max, [vertical ? 'ArrowLeft' : 'ArrowUp']: position - step,
          [vertical ? 'ArrowRight' : 'ArrowDown']: position + step };
        if (!Object.hasOwn(keys, e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        update(keys[e.key]);
      }}>
      <span className={`rounded-full bg-slate-400 ${vertical ? 'h-10 w-1' : 'h-1 w-10'}`} />
    </div>
  )];
}
window.usePaneDivider = usePaneDivider;

function PlaygroundPage({ navigate, embedded = false, active = true, source }) {
  const boot = React.useMemo(() => (
    window.readPlaygroundBoot?.() || { code: '', stdin: '', files: [], taskId: '', restored: false }
  ), []);
  const [code, setCode] = React.useState(boot.restored ? boot.code : (boot.code || DEFAULT_PLAYGROUND_CODE));
  const [stdin, setStdin] = React.useState(boot.stdin || '');
  const [files, setFiles] = React.useState(Array.isArray(boot.files) ? boot.files : []);
  const taskIdRef = React.useRef(boot.taskId || '');
  const codeRef = React.useRef(code);
  const stdinRef = React.useRef(stdin);
  const filesRef = React.useRef(files);
  const savedSnap = React.useRef('');
  codeRef.current = code;
  stdinRef.current = stdin;
  filesRef.current = files;
  const fileInputRef = React.useRef(null);

  const persistDraft = React.useCallback((nextCode, nextStdin, nextFiles) => {
    const snap = `${nextCode}\u0000${nextStdin}\u0000${JSON.stringify(nextFiles || [])}`;
    if (snap === savedSnap.current) return;
    savedSnap.current = snap;
    window.savePlaygroundDraft?.({
      code: nextCode,
      stdin: nextStdin,
      files: nextFiles,
      taskId: taskIdRef.current,
    });
  }, []);

  React.useEffect(() => {
    savedSnap.current = `${code}\u0000${stdin}\u0000${JSON.stringify(files)}`;
    const flush = () => persistDraft(codeRef.current, stdinRef.current, filesRef.current);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
    // Seed the snapshot once. Later edits compare against it and are written
    // before the board (or a reload) can drop the in-memory copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    persistDraft(code, stdin, files);
  }, [code, stdin, files, persistDraft]);
  const [stdout, setStdout] = React.useState('');
  const [stderr, setStderr] = React.useState('');
  const [runError, setRunError] = React.useState('');
  const [turtleUrl, setTurtleUrl] = React.useState('');
  const [status, setStatus] = React.useState('');
  const [running, setRunning] = React.useState(false);
  const [editorH, setEditorH] = React.useState(320);
  const [panelHeight, heightDivider] = usePaneDivider({
    label: 'Высота редактора', storageKey: 'academy.python.height', min: 120, max: 900, initial: 250,
  });

  React.useEffect(() => {
    if (embedded) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const apply = () => setEditorH(mq.matches ? 420 : 260);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [embedded]);

  React.useEffect(() => {
    // warm load in background
    ensurePyodide().catch(() => {});
  }, []);

  const run = async () => {
    if (running) return;
    setRunning(true);
    setStdout('');
    setStderr('');
    setRunError('');
    setTurtleUrl('');
    setStatus('Выполнение…');
    try {
      const result = await runPythonInBrowser(code, stdin, files);
      setStdout(result.stdout || '');
      setStderr(result.stderr || '');
      setRunError(result.error || '');
      setTurtleUrl(result.turtle || '');
      if (!result.stdout && !result.stderr && !result.error && result.ok && !result.turtle) {
        setStdout('(нет вывода)');
      }
      setStatus(result.ok ? 'Готово' : 'Ошибка выполнения');
    } catch (e) {
      setRunError(e.message || String(e));
      setStatus('Ошибка');
    } finally {
      setRunning(false);
    }
  };

  React.useEffect(() => {
    if (source) setCode(source.code);
  }, [source]);

  const runRef = React.useRef(run);
  runRef.current = run;

  React.useEffect(() => {
    if (!active) return;
    const onKey = (e) => {
      if (embedded && !e.target.closest?.('[data-python-panel]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        runRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, embedded]);

  return (
    <div className={embedded ? 'min-w-0' : 'min-h-[calc(100vh-4rem)]'}>
      <div className={embedded ? 'p-3' : 'max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10'}>
        <div className={embedded ? 'flex justify-between items-center mb-3' : 'flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6'}>
          {embedded ? <strong>Python</strong> : <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-700 mb-2">Песочница</div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
              Python<span className="grad-text">‑интерпретатор</span>
            </h1>
          </div>}
          <div className="flex items-center gap-2">
            {!embedded && window.getAccessToken() && window.whiteboardFeatureEnabled() && (
              <button type="button" className="h-11 px-3 rounded-xl text-sm font-bold bg-violet-50 text-violet-700"
                onClick={() => navigate(window.Routes.WHITEBOARD, { python: '1' })}>С доской</button>
            )}
            <button
              type="button"
              onClick={run}
              disabled={running}
              className="btn-grad h-11 px-6 rounded-xl text-sm font-bold text-white disabled:opacity-50 inline-flex items-center gap-2"
            >
              {running
                ? <span className="w-4 h-4 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                : <window.I.Play className="w-4 h-4" />}
              {running ? 'Запуск…' : 'Запустить'}
            </button>
          </div>
        </div>

        {status ? <p className="mb-4 text-xs text-ink/45">{status}</p> : null}

        <div className="mb-4 rounded-2xl ring-1 ring-black/[0.06] bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-widest text-sky-800">Файлы</div>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3 rounded-lg text-[12px] font-semibold text-sky-800 bg-sky-50 ring-1 ring-sky-200 hover:bg-sky-100"
            >
              Добавить txt
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,.md,text/plain"
              className="hidden"
              onChange={async (event) => {
                const picked = event.target.files?.[0];
                event.target.value = '';
                if (!picked) return;
                const text = await picked.text();
                const name = playgroundFileName(picked.name);
                setFiles((prev) => [...prev.filter((row) => row.name !== name), { name, text }]);
              }}
            />
          </div>
          {files.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {files.map((file) => (
                <li key={file.name} className="flex items-center justify-between gap-3 rounded-lg bg-black/[0.03] px-3 py-2">
                  <span className="min-w-0 truncate font-mono text-[12px] text-ink/80">{file.name}</span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((row) => row.name !== file.name))}
                    className="shrink-0 text-[11px] font-semibold text-ink/45 hover:text-ink"
                  >
                    Убрать
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={embedded ? 'flex flex-col gap-3' : 'grid lg:grid-cols-[1.4fr_1fr] gap-4'}>
          <window.PythonCodeEditor
            value={code}
            onChange={(next) => setCode(next)}
            height={embedded ? panelHeight : editorH}
            showHeader={!embedded}
            filename="main.py"
            readOnly={running}
          />
          {embedded && heightDivider}

          <div className="flex flex-col gap-4 min-h-0">
            <div className="rounded-2xl overflow-hidden ring-1 ring-black/[0.06] bg-white flex flex-col min-h-[160px]">
              <div className="px-4 py-2.5 border-b border-black/[0.06] flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-widest text-amber-700">Входные данные</span>
              </div>
              <textarea
                value={stdin}
                onChange={(e) => setStdin(e.target.value)}
                spellCheck="false"
                placeholder={'строка 1\nстрока 2'}
                className="flex-1 min-h-[120px] w-full bg-white text-ink font-mono text-xs leading-[1.55] p-4 resize-y focus:outline-none placeholder:text-ink/30"
                style={{ caretColor: '#D97706' }}
              />
            </div>

            <div className="rounded-2xl overflow-hidden ring-1 ring-black/[0.06] bg-white flex flex-col flex-1 min-h-[220px]">
              <div className="px-4 py-2.5 border-b border-black/[0.06] flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-widest text-emerald-700">Вывод</span>
                <button
                  type="button"
                  onClick={() => { setStdout(''); setStderr(''); setRunError(''); setTurtleUrl(''); }}
                  className="text-[10px] font-semibold text-ink/45 hover:text-ink"
                >
                  Очистить
                </button>
              </div>
              {turtleUrl ? (
                <div className="border-b border-black/[0.06] bg-[#f8fbff] px-4 py-3">
                  <div className="mb-2 text-[11px] font-bold uppercase tracking-widest text-sky-800">Рисунок черепашки</div>
                  <img src={turtleUrl} alt="Рисунок черепашки" className="max-h-[420px] max-w-full h-auto rounded-xl bg-white ring-1 ring-black/10" />
                </div>
              ) : null}
              <pre className="flex-1 overflow-auto p-4 text-xs font-mono leading-[1.55] min-h-[180px] whitespace-pre-wrap break-words">
                {!stdout && !stderr && !runError ? (
                  turtleUrl ? null : <span className="text-ink/35">Пока пусто</span>
                ) : (
                  <>
                    {stdout ? <span className="text-ink">{stdout}</span> : null}
                    {stderr ? <span className="block text-rose-600">{stderr}</span> : null}
                    {runError ? <span className="block text-rose-600">{runError}</span> : null}
                  </>
                )}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

window.PlaygroundPage = PlaygroundPage;
