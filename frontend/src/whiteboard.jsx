// Общая доска школы. Страница не монтирует tldraw: без лицензии он гасит холст.

const Routes = window.Routes;

const WORLD_MIN = -1000000;
const WORLD_MAX = 1000000;
const MIN_SCALE = 0.01;
const MAX_SCALE = 4;
const IMAGE_MAX = 20000;
const TEXT_BOX_MAX = 40000;
const MAX_STROKE_POINTS = 100000;
const DOT = 32;
const PEN_COLORS = [
  { value: '#0B1226', label: 'Чёрный' },
  { value: '#64748B', label: 'Серый' },
  { value: '#2563EB', label: 'Синий' },
  { value: '#0EA5E9', label: 'Голубой' },
  { value: '#059669', label: 'Зелёный' },
  { value: '#65A30D', label: 'Салатовый' },
  { value: '#EAB308', label: 'Жёлтый' },
  { value: '#F97316', label: 'Оранжевый' },
  { value: '#E11D48', label: 'Красный' },
  { value: '#DB2777', label: 'Розовый' },
  { value: '#7C3AED', label: 'Фиолетовый' },
  { value: '#92400E', label: 'Коричневый' },
];
const PEN_SIZES = [
  { value: 2, label: 'Тонкая' },
  { value: 5, label: 'Обычная' },
  { value: 12, label: 'Толстая' },
  { value: 22, label: 'Жирная' },
];
const FONTS = [
  { value: 'sans', label: 'Обычный', css: 'Inter, "Noto Sans", "Segoe UI", system-ui, sans-serif' },
  { value: 'serif', label: 'С засечками', css: '"Noto Serif", "Liberation Serif", Georgia, "Times New Roman", serif' },
  { value: 'hand', label: 'Рукописный', css: '"Segoe Script", "Segoe Print", "Comic Sans MS", "Noto Serif", cursive' },
  { value: 'mono', label: 'Машинный', css: '"JetBrains Mono", "Noto Sans Mono", "Liberation Mono", ui-monospace, Consolas, monospace' },
];
const TEXT_SIZE = 28;
const clampFontSize = size => Math.max(8, Math.min(72, size));
const TEXT_WRAP = 320;
const layoutCache = new Map();

function fontCss(key) {
  const found = FONTS.find((row) => row.value === key);
  return found ? found.css : FONTS[0].css;
}

function canvasFont(key, size) {
  const style = key === 'hand' ? 'italic ' : '';
  return `${style}${size}px ${fontCss(key)}`;
}

function penWidth(value) {
  const size = Number(value);
  if (!Number.isFinite(size)) return 5;
  return Math.max(2, Math.min(24, Math.round(size)));
}

function wrapText(ctx, text, maxWidth) {
  const paragraphs = String(text || '').split('\n');
  const lines = [];
  paragraphs.forEach((paragraph) => {
    const words = paragraph.split(/(\s+)/);
    let line = '';
    words.forEach((word) => {
      const trial = line + word;
      if (line && ctx.measureText(trial).width > maxWidth) {
        lines.push(line.replace(/\s+$/, ''));
        line = word.trimStart();
      } else line = trial;
    });
    lines.push(line);
  });
  return lines.length ? lines : [''];
}

function textMode(item) {
  return item && item.mode === 'code' ? 'code' : 'text';
}

function textLimit(mode) {
  return mode === 'code' ? 200000 : 50000;
}

function tidyText(value, mode) {
  let text = String(value || '').replace(/\u0000/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (mode === 'code') {
    text = text.replace(/^\n+/, '').replace(/\n+$/, '');
    if (!text.trim()) return '';
    return text.slice(0, textLimit('code'));
  }
  return text.trim().slice(0, textLimit('text'));
}

function layoutText(item, maxWidth) {
  const mode = textMode(item);
  const size = Number(item.size) || (mode === 'code' ? 20 : TEXT_SIZE);
  const pad = mode === 'code' ? 14 : 0;
  const preferred = Math.max(32, Number(maxWidth) || Number(item.w) || (mode === 'code' ? 360 : TEXT_WRAP));
  const key = `${mode}|${item.font}|${size}|${Math.round(preferred)}|${item.text}`;
  const cached = layoutCache.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = canvasFont(mode === 'code' ? 'mono' : item.font, size);
  let lines;
  let contentW;
  let lineH;
  let width;
  if (mode === 'code') {
    const raw = String(item.text || '').split('\n');
    lines = raw.length ? raw : [''];
    contentW = 8;
    lines.forEach((line) => {
      contentW = Math.max(contentW, ctx.measureText(line || ' ').width);
    });
    contentW = Math.min(1600, Math.max(32, Math.round(contentW + 8)));
    lineH = size * 1.45;
    width = Math.min(TEXT_BOX_MAX, Math.max(preferred, contentW + pad * 2));
  } else {
    lines = wrapText(ctx, item.text || '', Math.max(32, preferred - pad * 2));
    lineH = size * 1.35;
    contentW = 8;
    lines.forEach((line) => {
      contentW = Math.max(contentW, ctx.measureText(line || ' ').width);
    });
    contentW = Math.min(TEXT_BOX_MAX, Math.max(32, Math.round(contentW + 8)));
    width = Math.min(TEXT_BOX_MAX, preferred);
  }
  const result = {
    lines,
    lineH,
    pad,
    w: width,
    contentW,
    h: Math.min(TEXT_BOX_MAX, Math.max(mode === 'code' ? 36 : 8, Math.round(lines.length * lineH + pad * 2 + 4))),
  };
  layoutCache.set(key, result);
  if (layoutCache.size > 200) layoutCache.delete(layoutCache.keys().next().value);
  return result;
}

function toolCursor(name) {
  if (name === 'hand') return 'grab';
  if (name === 'text' || name === 'code') return 'text';
  if (name === 'pen') return 'crosshair';
  if (name === 'eraser') return 'none';
  return 'default';
}

function canErase(item) {
  return !!item && item.type !== 'image';
}

const CLIP_KIND = 'academy-board-clip';
const ERASER_PX = 16;

function eraserRadius(scale) {
  return ERASER_PX / (scale || 1);
}

function readableInk(color) {
  const hex = String(color || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return '#0B1226';
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.62 ? '#0B1226' : `#${hex}`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function trailHitsPoint(x, y, trail, radius) {
  const r2 = radius * radius;
  for (let i = 0; i < trail.length; i += 1) {
    const dx = x - trail[i][0];
    const dy = y - trail[i][1];
    if (dx * dx + dy * dy <= r2) return true;
    if (i > 0 && distToSegment(x, y, trail[i - 1][0], trail[i - 1][1], trail[i][0], trail[i][1]) <= radius) {
      return true;
    }
  }
  return false;
}

function boxHitsTrail(box, trail, radius) {
  if (!box || !trail.length) return false;
  const reach = radius * radius;
  const near = (px, py) => {
    const x = Math.max(box.minX, Math.min(px, box.maxX));
    const y = Math.max(box.minY, Math.min(py, box.maxY));
    const dx = x - px;
    const dy = y - py;
    return dx * dx + dy * dy <= reach;
  };
  for (let i = 0; i < trail.length; i += 1) {
    if (near(trail[i][0], trail[i][1])) return true;
    if (i === 0) continue;
    const ax = trail[i - 1][0];
    const ay = trail[i - 1][1];
    const bx = trail[i][0];
    const by = trail[i][1];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(radius, 1)));
    for (let s = 1; s < steps; s += 1) {
      const t = s / steps;
      if (near(ax + (bx - ax) * t, ay + (by - ay) * t)) return true;
    }
  }
  return false;
}

function downsamplePoints(points, maxCount) {
  if (points.length <= maxCount) return points.map((pt) => [round1(pt[0]), round1(pt[1])]);
  const out = [];
  const last = maxCount - 1;
  for (let i = 0; i < maxCount; i += 1) {
    const pt = points[Math.round((i * (points.length - 1)) / last)];
    out.push([round1(pt[0]), round1(pt[1])]);
  }
  return out;
}

function splitStrokeByEraser(stroke, trail, radius) {
  const source = stroke.points || [];
  if (!source.length || !trail.length) return null;
  const reach = radius + (Number(stroke.size) || 4) / 2;
  const bounds = itemBounds(stroke);
  if (!bounds) return null;
  const wide = {
    minX: bounds.minX - reach,
    minY: bounds.minY - reach,
    maxX: bounds.maxX + reach,
    maxY: bounds.maxY + reach,
  };
  if (!boxHitsTrail(wide, trail, 0)) return null;
  const step = Math.max(1.2, radius / 3);
  const samples = [];
  const push = (x, y) => {
    const last = samples[samples.length - 1];
    if (last && Math.abs(last[0] - x) < 0.05 && Math.abs(last[1] - y) < 0.05) return;
    samples.push([x, y]);
  };
  push(source[0][0], source[0][1]);
  for (let i = 1; i < source.length; i += 1) {
    const a = source[i - 1];
    const b = source[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 1; k <= n; k += 1) {
      const t = k / n;
      push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
    }
  }
  const runs = [];
  let run = [];
  let cut = false;
  samples.forEach((pt) => {
    if (trailHitsPoint(pt[0], pt[1], trail, reach)) {
      cut = true;
      if (run.length) {
        runs.push(run);
        run = [];
      }
      return;
    }
    run.push(pt);
  });
  if (run.length) runs.push(run);
  if (!cut) return null;
  return runs
    .map((points) => downsamplePoints(points, 700))
    .filter((points) => points.length)
    .map((points) => {
      const piece = {
        id: newId(),
        type: 'stroke',
        color: stroke.color,
        size: stroke.size,
        points: points.length === 1 ? [points[0], [round1(points[0][0] + 0.4), points[0][1]]] : points,
      };
      if (Number.isFinite(Number(stroke.z))) piece.z = Number(stroke.z);
      return piece;
    });
}

function erasedDocument(base, trail, radius) {
  const items = [];
  const pieceIds = new Set();
  (base || []).forEach((item) => {
    if (!item || item.type === 'image' || !canErase(item)) {
      if (item) items.push(item);
      return;
    }
    if (item.type === 'text') {
      if (!boxHitsTrail(textPaintBox(item), trail, radius)) items.push(item);
      return;
    }
    if (item.type !== 'stroke') {
      items.push(item);
      return;
    }
    const pieces = splitStrokeByEraser(item, trail, radius);
    if (!pieces) {
      items.push(item);
      return;
    }
    pieces.forEach((piece) => {
      pieceIds.add(piece.id);
      items.push(piece);
    });
  });
  return { items, pieceIds };
}

function duplicateItems(items, step) {
  const shift = 28 * Math.max(1, step || 1);
  return (items || []).filter(Boolean).map((item) => {
    const next = copyItem(item);
    next.id = newId();
    if (next.type === 'stroke') {
      next.points = (next.points || []).map((pt) => [
        clampWorld(pt[0] + shift),
        clampWorld(pt[1] + shift),
      ]);
    } else {
      next.x = clampWorld((Number(next.x) || 0) + shift);
      next.y = clampWorld((Number(next.y) || 0) + shift);
    }
    return next;
  });
}

const PEER_COLORS = ['#7C3AED', '#059669', '#E11D48', '#C2410C', '#0369A1'];

function peerColor(key) {
  const text = String(key || '');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash + text.charCodeAt(i) * (i + 1)) % 997;
  return PEER_COLORS[hash % PEER_COLORS.length];
}

function readBoardClip(text) {
  if (!text || text.length > 1500000) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || parsed.kind !== CLIP_KIND || !Array.isArray(parsed.items)) return null;
    const items = parsed.items.filter((item) => (
      item && (item.type === 'stroke' || item.type === 'image' || item.type === 'text')
    ));
    return items.length ? items : null;
  } catch (_) {
    return null;
  }
}

function Icon({ children }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

function layerValue(item) {
  const z = Number(item && item.z);
  return Number.isFinite(z) ? z : 0;
}

function stackedItems(items) {
  return (items || []).map((item, index) => ({ item, index }))
    .sort((a, b) => layerValue(a.item) - layerValue(b.item) || a.index - b.index)
    .map((row) => row.item);
}

function nextFrontLayer(items) {
  let max = 0;
  (items || []).forEach((item) => {
    max = Math.max(max, layerValue(item));
  });
  return max + 1;
}

function textPaintBox(item) {
  const layout = layoutText(item);
  const x = Number(item.x) || 0;
  const y = Number(item.y) || 0;
  const w = Math.max(Number(item.w) || 0, Number(layout.w) || 0, 8);
  const h = Math.max(Number(item.h) || 0, Number(layout.h) || 0, 8);
  return { minX: x, minY: y, maxX: x + w, maxY: y + h };
}

function copyItem(item) {
  if (!item) return item;
  if (item.type === 'stroke') {
    return { ...item, points: (item.points || []).map((pt) => [pt[0], pt[1]]) };
  }
  return { ...item };
}

function whiteboardFeatureEnabled() {
  const meta = document.querySelector('meta[name="whiteboard-enabled"]');
  if (!meta) return true;
  return meta.getAttribute('content') !== 'false';
}

function emptyBoard() {
  return { kind: 'academy-board', version: 1, revision: 0, items: [] };
}

function boardSavePayload(doc, removedIds) {
  return {
    snapshot: {
      kind: 'academy-board',
      version: 1,
      revision: doc.revision || 0,
      items: doc.items || [],
    },
    base_revision: doc.revision || 0,
    removed_ids: removedIds || [],
  };
}

function readBoard(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return emptyBoard();
  const raw = snapshot.kind === 'academy-board' ? snapshot : snapshot.academy_board;
  if (!raw || raw.kind !== 'academy-board') return emptyBoard();
  const items = Array.isArray(raw.items) ? raw.items : [];
  return {
    kind: 'academy-board',
    version: 1,
    revision: Number(raw.revision) || 0,
    items,
  };
}

function newId() {
  const head = Math.random().toString(36).slice(2, 10);
  const tail = Date.now().toString(36);
  return (`s${head}${tail}`).replace(/[^a-z0-9]/gi, '').slice(0, 32);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  if (len <= 0.0001) {
    const ox = px - ax;
    const oy = py - ay;
    return Math.sqrt(ox * ox + oy * oy);
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / len;
  t = Math.max(0, Math.min(1, t));
  const ox = px - (ax + t * dx);
  const oy = py - (ay + t * dy);
  return Math.sqrt(ox * ox + oy * oy);
}

function hitsItem(item, x, y, pad = 0) {
  if (!item) return false;
  if (item.type === 'image' || item.type === 'text') {
    const box = itemBounds(item);
    return !!box && x >= box.minX - pad && y >= box.minY - pad
      && x <= box.maxX + pad && y <= box.maxY + pad;
  }
  const pts = item.points || [];
  const radius = pad + (Number(item.size) || 4) / 2;
  if (!pts.length) return false;
  if (pts.length === 1) {
    const dx = pts[0][0] - x;
    const dy = pts[0][1] - y;
    return dx * dx + dy * dy <= radius * radius;
  }
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const next = pts[i];
    if (distToSegment(x, y, prev[0], prev[1], next[0], next[1]) <= radius) return true;
  }
  return false;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function clampWorld(value) {
  return Math.min(WORLD_MAX, Math.max(WORLD_MIN, round1(value)));
}

function viewOf(canvas) {
  return {
    rect: canvas.getBoundingClientRect(),
    dpr: Math.min(window.devicePixelRatio || 1, 2),
  };
}

function worldFromEvent(event, view, camera) {
  if (!view || !camera || !view.rect) return null;
  const sx = event.clientX - view.rect.left;
  const sy = event.clientY - view.rect.top;
  return [
    clampWorld((sx - view.rect.width / 2) / camera.scale + camera.x),
    clampWorld((sy - view.rect.height / 2) / camera.scale + camera.y),
  ];
}

function contentBox(items) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let any = false;
  (items || []).forEach((item) => {
    if (!item) return;
    if (item.type === 'image' || item.type === 'text') {
      const box = itemBounds(item);
      if (!box) return;
      any = true;
      minX = Math.min(minX, box.minX);
      minY = Math.min(minY, box.minY);
      maxX = Math.max(maxX, box.maxX);
      maxY = Math.max(maxY, box.maxY);
      return;
    }
    (item.points || []).forEach((pt) => {
      any = true;
      minX = Math.min(minX, pt[0]);
      minY = Math.min(minY, pt[1]);
      maxX = Math.max(maxX, pt[0]);
      maxY = Math.max(maxY, pt[1]);
    });
  });
  if (!any) return null;
  return { minX, minY, maxX, maxY };
}

function fitCamera(items, width, height) {
  const box = contentBox(items);
  if (!box || width < 8 || height < 8) return { x: 0, y: 0, scale: 1 };
  const bw = Math.max(box.maxX - box.minX, 48);
  const bh = Math.max(box.maxY - box.minY, 48);
  const raw = Math.min((width - 96) / bw, (height - 96) / bh);
  const scale = Math.min(1.25, Math.max(MIN_SCALE, raw));
  return {
    x: (box.minX + box.maxX) / 2,
    y: (box.minY + box.maxY) / 2,
    scale: Number.isFinite(scale) ? scale : 1,
  };
}

function viewWorld(camera, width, height) {
  const scale = camera && camera.scale ? camera.scale : 1;
  const halfW = (width / 2) / scale;
  const halfH = (height / 2) / scale;
  const x = camera && Number.isFinite(camera.x) ? camera.x : 0;
  const y = camera && Number.isFinite(camera.y) ? camera.y : 0;
  return { minX: x - halfW, minY: y - halfH, maxX: x + halfW, maxY: y + halfH };
}

function boxesOverlap(a, b, gap) {
  return a.minX < b.maxX + gap && a.maxX + gap > b.minX && a.minY < b.maxY + gap && a.maxY + gap > b.minY;
}

function emptySpot(items, w, h, camera, viewWidth, viewHeight) {
  const gap = 32;
  const view = viewWorld(camera, viewWidth || 800, viewHeight || 600);
  const boxes = (items || []).map((item) => itemBounds(item)).filter(Boolean);
  const free = (x, y) => {
    const mine = { minX: x, minY: y, maxX: x + w, maxY: y + h };
    return !boxes.some((box) => boxesOverlap(mine, box, gap));
  };
  const inside = (x, y) => (
    x >= view.minX + 12
    && y >= view.minY + 12
    && x + w <= view.maxX - 12
    && y + h <= view.maxY - 12
  );
  const center = {
    x: (view.minX + view.maxX) / 2 - w / 2,
    y: (view.minY + view.maxY) / 2 - h / 2,
  };
  if (free(center.x, center.y) && inside(center.x, center.y)) return center;
  const step = 56;
  for (let y = view.minY + 16; y + h <= view.maxY - 16; y += step) {
    for (let x = view.minX + 16; x + w <= view.maxX - 16; x += step) {
      if (free(x, y)) return { x, y };
    }
  }
  const all = contentBox(items);
  if (all) return { x: all.maxX + gap, y: all.minY };
  return center;
}

function panToFit(camera, spot, w, h, viewWidth, viewHeight) {
  const next = {
    x: camera && Number.isFinite(camera.x) ? camera.x : 0,
    y: camera && Number.isFinite(camera.y) ? camera.y : 0,
    scale: camera && camera.scale ? camera.scale : 1,
  };
  const view = viewWorld(next, viewWidth, viewHeight);
  if (spot.x < view.minX + 16) next.x -= (view.minX + 16) - spot.x;
  if (spot.x + w > view.maxX - 16) next.x += (spot.x + w) - (view.maxX - 16);
  if (spot.y < view.minY + 16) next.y -= (view.minY + 16) - spot.y;
  if (spot.y + h > view.maxY - 16) next.y += (spot.y + h) - (view.maxY - 16);
  next.x = clampWorld(next.x);
  next.y = clampWorld(next.y);
  return next;
}

function viewCenterSpot(camera, w, h, viewWidth, viewHeight) {
  const view = viewWorld(camera, viewWidth || 800, viewHeight || 600);
  return {
    x: clampWorld((view.minX + view.maxX) / 2 - w / 2),
    y: clampWorld((view.minY + view.maxY) / 2 - h / 2),
  };
}

function fitImportedSize(size, viewWidth, viewHeight, cameraScale) {
  const w0 = size && size.w ? size.w : 320;
  const h0 = size && size.h ? size.h : 240;
  const zoom = cameraScale > 0 ? cameraScale : 1;
  const worldW = (viewWidth || 1000) / zoom;
  const worldH = (viewHeight || 700) / zoom;
  const maxW = Math.max(280 / zoom, worldW * 0.72);
  const maxH = Math.max(180 / zoom, worldH * 0.62);
  let fit = Math.min(maxW / w0, maxH / h0);
  if (!Number.isFinite(fit) || fit <= 0) fit = 1;
  let w = Math.max(32, Math.round(w0 * fit));
  let h = Math.max(32, Math.round(h0 * fit));
  if (w > IMAGE_MAX) {
    h = Math.max(32, Math.round(h * (IMAGE_MAX / w)));
    w = IMAGE_MAX;
  }
  if (h > IMAGE_MAX) {
    w = Math.max(32, Math.round(w * (IMAGE_MAX / h)));
    h = IMAGE_MAX;
  }
  return { w, h };
}

function topItem(items, x, y, pad) {
  const stacked = stackedItems(items);
  for (let i = stacked.length - 1; i >= 0; i -= 1) {
    if (hitsItem(stacked[i], x, y, pad)) return stacked[i];
  }
  return null;
}

function itemBounds(item) {
  if (!item) return null;
  if (item.type === 'image' || item.type === 'text') {
    const w = Number(item.w) || 32;
    const h = Number(item.h) || 32;
    return { minX: item.x, minY: item.y, maxX: item.x + w, maxY: item.y + h };
  }
  return contentBox([item]);
}

function boundsOverlap(a, b) {
  if (!a || !b) return false;
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function unionBounds(items) {
  let box = null;
  (items || []).forEach((item) => {
    const next = itemBounds(item);
    if (!next) return;
    if (!box) {
      box = { ...next };
      return;
    }
    box.minX = Math.min(box.minX, next.minX);
    box.minY = Math.min(box.minY, next.minY);
    box.maxX = Math.max(box.maxX, next.maxX);
    box.maxY = Math.max(box.maxY, next.maxY);
  });
  return box;
}

function boxFromCorners(x0, y0, x1, y1) {
  return {
    minX: Math.min(x0, x1),
    minY: Math.min(y0, y1),
    maxX: Math.max(x0, x1),
    maxY: Math.max(y0, y1),
  };
}

function movedItem(origin, dx, dy) {
  if (origin.type === 'image' || origin.type === 'text') {
    return { ...origin, x: clampWorld(origin.x + dx), y: clampWorld(origin.y + dy) };
  }
  return {
    ...origin,
    points: (origin.points || []).map((pt) => [clampWorld(pt[0] + dx), clampWorld(pt[1] + dy)]),
  };
}

function paddedBox(box, scale) {
  const gap = 8 / (scale || 1);
  return {
    minX: box.minX - gap,
    minY: box.minY - gap,
    maxX: box.maxX + gap,
    maxY: box.maxY + gap,
  };
}

function handlePoints(box) {
  const midX = (box.minX + box.maxX) / 2;
  const midY = (box.minY + box.maxY) / 2;
  return {
    nw: [box.minX, box.minY],
    n: [midX, box.minY],
    ne: [box.maxX, box.minY],
    e: [box.maxX, midY],
    se: [box.maxX, box.maxY],
    s: [midX, box.maxY],
    sw: [box.minX, box.maxY],
    w: [box.minX, midY],
  };
}

const HANDLE_CURSOR = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

function hitHandle(point, box, scale) {
  if (!point || !box) return null;
  const reach = 14 / (scale || 1);
  const points = handlePoints(box);
  let best = null;
  let bestD = reach * reach;
  Object.keys(points).forEach((name) => {
    const pt = points[name];
    const dx = point[0] - pt[0];
    const dy = point[1] - pt[1];
    const dist = dx * dx + dy * dy;
    if (dist <= bestD) {
      best = name;
      bestD = dist;
    }
  });
  return best;
}

function pointInBox(point, box) {
  if (!point || !box) return false;
  return point[0] >= box.minX && point[0] <= box.maxX
    && point[1] >= box.minY && point[1] <= box.maxY;
}

function scaleFactor(origin, anchor, next) {
  const span = origin - anchor;
  if (Math.abs(span) < 1) return 1;
  let factor = (next - anchor) / span;
  if (factor < 0.15) factor = 0.15;
  if (factor > 8) factor = 8;
  return factor;
}

function scaleItem(origin, ax, ay, sx, sy, movingX, movingY) {
  const useSx = movingX ? sx : 1;
  const useSy = movingY ? sy : 1;
  if (origin.type === 'image') {
    const x = movingX ? ax + (origin.x - ax) * useSx : origin.x;
    const y = movingY ? ay + (origin.y - ay) * useSy : origin.y;
    return {
      ...origin,
      x: clampWorld(x),
      y: clampWorld(y),
      w: round1(Math.max(8, Math.min(IMAGE_MAX, origin.w * useSx))),
      h: round1(Math.max(8, Math.min(IMAGE_MAX, origin.h * useSy))),
    };
  }
  if (origin.type === 'text') {
    const x = movingX ? ax + (origin.x - ax) * useSx : origin.x;
    const y = movingY ? ay + (origin.y - ay) * useSy : origin.y;
    const w = round1(Math.max(32, Math.min(TEXT_BOX_MAX, (origin.w || 80) * useSx)));
    const size = movingY
      ? round1(clampFontSize((origin.size || TEXT_SIZE) * useSy))
      : (origin.size || TEXT_SIZE);
    const next = { ...origin, x: clampWorld(x), y: clampWorld(y), w, size };
    next.h = layoutText(next, w).h;
    return next;
  }
  const size = round1(Math.max(2, Math.min(24, (origin.size || 5) * ((useSx + useSy) / 2))));
  return {
    ...origin,
    size,
    points: (origin.points || []).map((pt) => [
      clampWorld(movingX ? ax + (pt[0] - ax) * useSx : pt[0]),
      clampWorld(movingY ? ay + (pt[1] - ay) * useSy : pt[1]),
    ]),
  };
}

function resizedItems(origins, bounds, handle, pointer) {
  const movingX = handle === 'e' || handle === 'w' || handle.length === 2;
  const movingY = handle === 'n' || handle === 's' || handle.length === 2;
  let sx = 1;
  let sy = 1;
  if (movingX) {
    const originX = handle.includes('w') ? bounds.minX : bounds.maxX;
    const anchorX = handle.includes('w') ? bounds.maxX : bounds.minX;
    sx = scaleFactor(originX, anchorX, pointer[0]);
  }
  if (movingY) {
    const originY = handle.includes('n') ? bounds.minY : bounds.maxY;
    const anchorY = handle.includes('n') ? bounds.maxY : bounds.minY;
    sy = scaleFactor(originY, anchorY, pointer[1]);
  }
  const list = Object.values(origins);
  const only = list.length === 1 ? list[0] : null;
  if (only && movingX && movingY && (only.type === 'image' || only.type === 'text')) {
    const uniform = Math.max(sx, sy);
    sx = uniform;
    sy = uniform;
  }
  const ax = movingX ? (handle.includes('w') ? bounds.maxX : bounds.minX) : bounds.minX;
  const ay = movingY ? (handle.includes('n') ? bounds.maxY : bounds.minY) : bounds.minY;
  return list.map((origin) => scaleItem(origin, ax, ay, sx, sy, movingX, movingY));
}

function loadableImageSrc(src) {
  if (!src || typeof src !== 'string') return '';
  if (window.mediaUrl) return window.mediaUrl(src) || src;
  return src;
}

function loadImageSize(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({
      w: img.naturalWidth || 320,
      h: img.naturalHeight || 240,
    });
    img.onerror = () => resolve(null);
    img.src = loadableImageSrc(src);
  });
}

function WhiteboardPage({ navigate, hashParams, embedded = false, ownerPublicId = '' }) {
  const token = window.getAccessToken();
  const [pythonOpen, setPythonOpen] = React.useState(() => hashParams?.get('python') === '1' ? true : null);
  const [wide, setWide] = React.useState(() => window.matchMedia('(min-width: 768px)').matches);
  React.useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const change = () => setWide(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const [share, divider] = window.usePaneDivider({
    label: wide ? 'Ширина Python' : 'Высота Python', vertical: wide, percent: true,
    storageKey: 'academy.board.pythonShare', min: 25, max: 70, initial: 45,
  });
  const [pythonSource, setPythonSource] = React.useState(null);
  // null until first open, then keep the editor mounted while collapsed.
  const showPython = (code) => {
    setPythonSource({ code });
    setPythonOpen(true);
  };
  const ownerFromQuery = ownerPublicId || hashParams?.get('user') || '';
  const canvasRef = React.useRef(null);
  const metricsRef = React.useRef(null);
  const docRef = React.useRef(emptyBoard());
  const wsRef = React.useRef(null);
  // The socket echoes commits in order. Only the last echo confirms the current text.
  const textInFlight = React.useRef(new Map());
  const clientIdRef = React.useRef(newId());
  const pendingRef = React.useRef({ upserts: new Map(), removes: new Set() });
  const remoteLiveRef = React.useRef({});
  const localStrokeRef = React.useRef(null);
  const toolRef = React.useRef('select');
  const colorRef = React.useRef(PEN_COLORS[0].value);
  const fontRef = React.useRef(FONTS[0].value);
  const sizeRef = React.useRef(5);
  const zoomDragRef = React.useRef(null);
  const selectionRef = React.useRef(new Set());
  const marqueeRef = React.useRef(null);
  const editorRef = React.useRef(null);
  const editorNodeRef = React.useRef(null);
  const editorWrapRef = React.useRef(null);
  const clipboardRef = React.useRef(null);
  const codePasteRef = React.useRef(0);
  const eraserCursorRef = React.useRef(null);
  const remoteCursorsRef = React.useRef({});
  const actorIdRef = React.useRef('');
  const [participants, setParticipants] = React.useState([]);
  const [following, setFollowing] = React.useState('');
  const followRef = React.useRef('');
  const pointerRef = React.useRef(null);
  const [zoomInput, setZoomInput] = React.useState(null);
  const follow = React.useCallback((key) => {
    followRef.current = key;
    setFollowing(key);
  }, []);
  const cursorClockRef = React.useRef(0);
  const cursorTimerRef = React.useRef(0);
  const cursorPendingRef = React.useRef(null);
  const ignoreEditorBlurRef = React.useRef(false);
  const historyRef = React.useRef({ undo: [], redo: [] });
  const recordingRef = React.useRef(true);
  const resizeRef = React.useRef(null);
  const [historyTick, setHistoryTick] = React.useState(0);
  const imagesRef = React.useRef(new Map());
  const genRef = React.useRef(0);
  const saveTimerRef = React.useRef(0);
  const liveTimerRef = React.useRef(0);
  const retryTimerRef = React.useRef(0);
  const stoppedRef = React.useRef(false);
  const ownerIdRef = React.useRef('');
  const snapUrlRef = React.useRef('');
  const paintRef = React.useRef(() => {});
  const cameraRef = React.useRef({ x: 0, y: 0, scale: 1 });
  const panRef = React.useRef(null);
  const dragRef = React.useRef(null);
  const eraserRef = React.useRef(null);
  const spaceRef = React.useRef(false);
  const fittedRef = React.useRef(false);
  const liveItemRef = React.useRef(null);

  const [viewScale, setViewScale] = React.useState(1);

  const [error, setError] = React.useState('');
  const [ready, setReady] = React.useState(false);
  const [tool, setTool] = React.useState('select');
  const [color, setColor] = React.useState(PEN_COLORS[0].value);
  const [font, setFont] = React.useState(FONTS[0].value);
  const [penSize, setPenSize] = React.useState(5);
  const [selectionIds, setSelectionIds] = React.useState([]);
  const [editor, setEditor] = React.useState(null);
  const [status, setStatus] = React.useState('Подключение…');
  const [notice, setNotice] = React.useState('');
  const [isOwn, setIsOwn] = React.useState(!ownerFromQuery);
  const [ownerName, setOwnerName] = React.useState('');
  const [backNav, setBackNav] = React.useState(null);
  const [placing, setPlacing] = React.useState(false);
  const placingRef = React.useRef(null);
  const [conditionHtml, setConditionHtml] = React.useState('');
  const [sideImages, setSideImages] = React.useState([]);
  const [docVersion, setDocVersion] = React.useState(0);

  const scheduleDraw = React.useCallback(() => {
    paintRef.current();
  }, []);

  const setBoard = React.useCallback((next) => {
    docRef.current = next;
    setDocVersion((value) => value + 1);
  }, []);

  const socketOpen = React.useCallback(() => {
    const ws = wsRef.current;
    return !!ws && ws.readyState === WebSocket.OPEN;
  }, []);

  const sendJson = React.useCallback((body) => {
    if (!socketOpen()) return false;
    try {
      wsRef.current.send(JSON.stringify(body));
      if (body.event === 'commit' && body.payload.item.type === 'text') {
        const id = body.payload.item.id;
        const counts = textInFlight.current;
        counts.set(id, (counts.get(id) || 0) + 1);
      }
      return true;
    } catch (_) {
      return false;
    }
  }, [socketOpen]);

  const sendCursor = React.useCallback((point, gone) => {
    if (!socketOpen()) return;
    const payload = { client: clientIdRef.current };
    if (gone) payload.gone = true;
    else if (point) {
      payload.x = point[0];
      payload.y = point[1];
    } else return;
    sendJson({ event: 'cursor', payload });
  }, [sendJson, socketOpen]);

  // Keep idle users discoverable, including when the pointer is over the toolbar.
  React.useEffect(() => {
    if (!ready) return;
    const timer = window.setInterval(() => {
      if (Date.now() - cursorClockRef.current < 900 || followRef.current) return;
      const cam = cameraRef.current;
      const canvas = canvasRef.current;
      if (!canvas) return;
      sendCursor(pointerRef.current
        ? worldFromEvent(pointerRef.current, viewOf(canvas), cam)
        : [cam.x, cam.y], false);
    }, 1200);
    return () => window.clearInterval(timer);
  }, [ready, sendCursor]);

  const noteCursor = React.useCallback((point) => {
    if (!point) return;
    const now = Date.now();
    if (now - cursorClockRef.current < 50) {
      cursorPendingRef.current = point;
      if (!cursorTimerRef.current) {
        cursorTimerRef.current = window.setTimeout(() => {
          cursorTimerRef.current = 0;
          const pending = cursorPendingRef.current;
          cursorPendingRef.current = null;
          if (!pending) return;
          cursorClockRef.current = Date.now();
          sendCursor(pending, false);
        }, 50);
      }
      return;
    }
    cursorClockRef.current = now;
    cursorPendingRef.current = null;
    sendCursor(point, false);
  }, [sendCursor]);

  const flushPending = React.useCallback(() => {
    if (!socketOpen()) return;
    pendingRef.current.upserts.forEach((item) => {
      sendJson({ event: 'commit', payload: { client: clientIdRef.current, item } });
    });
    if (pendingRef.current.removes.size) {
      sendJson({
        event: 'remove',
        payload: { client: clientIdRef.current, ids: [...pendingRef.current.removes] },
      });
    }
  }, [sendJson, socketOpen]);

  const persistSoon = React.useCallback(() => {
    if (socketOpen()) return;
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(async () => {
      if (stoppedRef.current || socketOpen() || !snapUrlRef.current) return;
      const seen = genRef.current;
      const placingId = placingRef.current && placingRef.current.id;
      const doc = placingId
        ? { ...docRef.current, items: (docRef.current.items || []).filter((item) => item.id !== placingId) }
        : docRef.current;
      try {
        const saved = await window.apiJson(snapUrlRef.current, {
          method: 'PUT',
          auth: true,
          body: boardSavePayload(doc, [...pendingRef.current.removes]),
        });
        if (stoppedRef.current || genRef.current !== seen) return;
        const heldId = placingRef.current && placingRef.current.id;
        const held = heldId ? pendingRef.current.upserts.get(heldId) : null;
        pendingRef.current.upserts.clear();
        pendingRef.current.removes.clear();
        if (heldId && held) pendingRef.current.upserts.set(heldId, held);
        setBoard({
          ...docRef.current,
          revision: Math.max(docRef.current.revision, Number(saved?.revision) || 0),
        });
        if (!placingRef.current) setStatus('Сохранено');
      } catch (_) {
        if (!stoppedRef.current) setStatus('Не удалось сохранить');
      }
    }, 400);
  }, [setBoard, socketOpen]);

  const markDirty = React.useCallback(() => {
    genRef.current += 1;
  }, []);

  const applyRemoteHello = React.useCallback((snapshot) => {
    const remote = readBoard(snapshot);
    const local = docRef.current;
    const pending = pendingRef.current;
    remoteLiveRef.current = {};
    const gone = new Set(Array.isArray(snapshot?.removed) ? snapshot.removed : []);
    gone.forEach((id) => {
      pending.upserts.delete(id);
      pending.removes.delete(id);
    });
    if ((remote.revision || 0) < (local.revision || 0)) {
      const byId = new Map((remote.items || []).map((item) => [item.id, item]));
      local.items.forEach((item) => {
        if (!gone.has(item.id)) byId.set(item.id, item);
      });
      pending.removes.forEach((id) => byId.delete(id));
      gone.forEach((id) => byId.delete(id));
      setBoard({ ...local, items: [...byId.values()] });
    } else {
      let items = (remote.items || []).filter(
        (item) => !pending.removes.has(item.id) && !gone.has(item.id),
      );
      pending.upserts.forEach((item) => {
        items = items.filter((row) => row.id !== item.id).concat(item);
      });
      setBoard({ ...remote, items });
    }
    flushPending();
  }, [flushPending, setBoard]);

  const upsertFromServer = React.useCallback((item, revision, fromMe) => {
    delete remoteLiveRef.current[item.id];
    if (fromMe && item.type === 'text') {
      const counts = textInFlight.current;
      const remaining = (counts.get(item.id) || 1) - 1;
      if (remaining) counts.set(item.id, remaining);
      else counts.delete(item.id);
      if (remaining || pendingRef.current.removes.has(item.id)) return;
    }
    if (fromMe) pendingRef.current.upserts.delete(item.id);
    else pendingRef.current.removes.delete(item.id);
    const doc = docRef.current;
    const items = doc.items.filter((row) => row.id !== item.id).concat(item);
    setBoard({
      ...doc,
      items,
      revision: Math.max(doc.revision || 0, Number(revision) || 0),
    });
    if (fromMe) setStatus('Сохранено');
  }, [setBoard]);

  const removeFromServer = React.useCallback((ids, revision, fromMe) => {
    const drop = new Set(ids || []);
    drop.forEach((id) => {
      delete remoteLiveRef.current[id];
      if (fromMe) pendingRef.current.removes.delete(id);
      else pendingRef.current.upserts.delete(id);
    });
    const doc = docRef.current;
    setBoard({
      ...doc,
      items: doc.items.filter((item) => !drop.has(item.id)),
      revision: Math.max(doc.revision || 0, Number(revision) || 0),
    });
  }, [setBoard]);

  React.useEffect(() => {
    const exportPng = () => new Promise((resolve, reject) => {
      const canvas = canvasRef.current;
      if (!canvas || canvas.width < 2) {
        reject(new Error('Доска ещё не загружена'));
        return;
      }
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Не удалось сделать снимок'));
      }, 'image/png');
    });
    const exportDoc = () => docRef.current;
    window.exportAcademyBoardPng = exportPng;
    window.exportAcademyBoardSnapshot = exportDoc;
    return () => {
      if (window.exportAcademyBoardPng === exportPng) delete window.exportAcademyBoardPng;
      if (window.exportAcademyBoardSnapshot === exportDoc) delete window.exportAcademyBoardSnapshot;
    };
  }, [embedded]);

  React.useEffect(() => {
    toolRef.current = tool;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cursor = toolCursor(tool);
    canvas.style.cursor = cursor;
    canvas.dataset.cursor = cursor;
  }, [tool, ready]);

  React.useEffect(() => {
    colorRef.current = color;
  }, [color]);

  React.useEffect(() => {
    fontRef.current = font;
  }, [font]);

  React.useEffect(() => {
    sizeRef.current = penSize;
  }, [penSize]);

  const setSelection = React.useCallback((ids) => {
    const next = [...new Set(ids || [])];
    selectionRef.current = new Set(next);
    setSelectionIds(next);
  }, []);

  React.useEffect(() => {
    paintRef.current = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const view = viewOf(canvas);
      metricsRef.current = view;
      const camera = cameraRef.current;
      canvas.dataset.zoom = String(camera.scale);
      canvas.dataset.camX = String(Math.round(camera.x));
      canvas.dataset.camY = String(Math.round(camera.y));
      if (view.rect.width < 2 || view.rect.height < 2) return;
      const pxW = Math.round(view.rect.width * view.dpr);
      const pxH = Math.round(view.rect.height * view.dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      ctx.clearRect(0, 0, view.rect.width, view.rect.height);
      ctx.fillStyle = '#F6F8FC';
      ctx.fillRect(0, 0, view.rect.width, view.rect.height);
      ctx.save();
      ctx.translate(view.rect.width / 2, view.rect.height / 2);
      ctx.scale(camera.scale, camera.scale);
      ctx.translate(-camera.x, -camera.y);
      const margin = 64;
      const left = camera.x - view.rect.width / (2 * camera.scale) - margin;
      const top = camera.y - view.rect.height / (2 * camera.scale) - margin;
      const worldW = view.rect.width / camera.scale + margin * 2;
      const worldH = view.rect.height / camera.scale + margin * 2;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(left, top, worldW, worldH);
      ctx.fillStyle = 'rgba(11, 18, 38, 0.16)';
      const dot = 1.6 / camera.scale;
      const spacing = DOT * 2 ** Math.max(0, Math.ceil(Math.log2(16 / (DOT * camera.scale))));
      const xStart = Math.floor(left / spacing) * spacing;
      const yStart = Math.floor(top / spacing) * spacing;
      for (let x = xStart; x <= left + worldW; x += spacing) {
        for (let y = yStart; y <= top + worldH; y += spacing) ctx.fillRect(x, y, dot, dot);
      }
      const drawItem = (item) => {
        if (!item) return;
        if (editorRef.current && item.id === editorRef.current.id) return;
        if (item.type === 'image') {
          let img = imagesRef.current.get(item.src);
          if (!img) {
            img = new Image();
            img.onload = () => paintRef.current();
            img.src = loadableImageSrc(item.src);
            imagesRef.current.set(item.src, img);
          }
          if (img.complete && img.naturalWidth) ctx.drawImage(img, item.x, item.y, item.w, item.h);
          else {
            ctx.fillStyle = 'rgba(11, 18, 38, 0.06)';
            ctx.fillRect(item.x, item.y, item.w, item.h);
          }
          return;
        }
        if (item.type === 'text') {
          const mode = textMode(item);
          const layout = layoutText(item);
          const size = Number(item.size) || (mode === 'code' ? 20 : TEXT_SIZE);
          const pad = layout.pad || 0;
          const boxW = Math.max(Number(item.w) || 0, layout.w);
          const boxH = Math.max(Number(item.h) || 0, layout.h);
          ctx.save();
          if (mode === 'code') {
            roundRectPath(ctx, item.x, item.y, boxW, boxH, 12 / camera.scale);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.strokeStyle = '#38BDF8';
            ctx.lineWidth = 2 / camera.scale;
            ctx.stroke();
            ctx.beginPath();
            ctx.rect(item.x, item.y, boxW, boxH);
            ctx.clip();
          }
          ctx.font = canvasFont(mode === 'code' ? 'mono' : item.font, size);
          ctx.fillStyle = item.color || '#0B1226';
          ctx.textBaseline = 'top';
          layout.lines.forEach((line, index) => {
            ctx.fillText(line, item.x + pad, item.y + pad + index * layout.lineH);
          });
          ctx.restore();
          return;
        }
        const pts = item.points || [];
        if (!pts.length) return;
        ctx.beginPath();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = item.color || '#0B1226';
        ctx.lineWidth = item.size || 5;
        ctx.moveTo(pts[0][0], pts[0][1]);
        if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.2, pts[0][1]);
        else pts.slice(1).forEach((pt) => ctx.lineTo(pt[0], pt[1]));
        ctx.stroke();
      };
      const drawFrame = (box, fill) => {
        if (!box) return;
        ctx.save();
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = (fill ? 1.5 : 1.75) / camera.scale;
        if (fill) {
          ctx.fillStyle = 'rgba(37, 99, 235, 0.16)';
          ctx.fillRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
        }
        ctx.strokeRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
        ctx.restore();
      };
      const drawSelection = (box) => {
        if (!box) return;
        const frame = paddedBox(box, camera.scale);
        drawFrame(frame, false);
        const size = 8 / camera.scale;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 1.6 / camera.scale;
        Object.values(handlePoints(frame)).forEach(([x, y]) => {
          ctx.beginPath();
          ctx.rect(x - size / 2, y - size / 2, size, size);
          ctx.fill();
          ctx.stroke();
        });
        ctx.restore();
      };
      const live = remoteLiveRef.current;
      stackedItems(docRef.current.items).forEach((item) => {
        if (!live[item.id]) drawItem(item);
      });
      Object.values(live).forEach(drawItem);
      if (localStrokeRef.current) drawItem(localStrokeRef.current);
      const itemsNow = docRef.current.items || [];
      let selected = itemsNow.filter((item) => selectionRef.current.has(item.id));
      if (marqueeRef.current) {
        const area = boxFromCorners(
          marqueeRef.current.x0,
          marqueeRef.current.y0,
          marqueeRef.current.x1,
          marqueeRef.current.y1,
        );
        drawFrame(area, true);
        selected = itemsNow.filter((item) => boundsOverlap(itemBounds(item), area));
      }
      const chosen = unionBounds(selected);
      drawSelection(chosen);
      canvas.dataset.handles = chosen && !marqueeRef.current ? '1' : '0';
      const placingId = placingRef.current && placingRef.current.id;
      canvas.dataset.placing = placingId ? '1' : '0';
      if (placingId) {
        const held = itemsNow.find((item) => item.id === placingId);
        const heldBox = itemBounds(held);
        if (heldBox) {
          const gap = 10 / camera.scale;
          ctx.save();
          ctx.strokeStyle = '#7C3AED';
          ctx.lineWidth = 3 / camera.scale;
          ctx.setLineDash([14 / camera.scale, 8 / camera.scale]);
          ctx.strokeRect(
            heldBox.minX - gap,
            heldBox.minY - gap,
            heldBox.maxX - heldBox.minX + gap * 2,
            heldBox.maxY - heldBox.minY + gap * 2,
          );
          ctx.restore();
        }
      }
      const peers = Object.values(remoteCursorsRef.current);
      canvas.dataset.peers = String(peers.length);
      peers.forEach((peer) => {
        ctx.save();
        ctx.translate(peer.x, peer.y);
        ctx.scale(1 / camera.scale, 1 / camera.scale);
        ctx.fillStyle = peer.color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 16);
        ctx.lineTo(4.5, 12.5);
        ctx.lineTo(8, 18);
        ctx.lineTo(11, 16.5);
        ctx.lineTo(7, 11);
        ctx.lineTo(13, 11);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        const label = String(peer.name || 'Участник').slice(0, 40);
        ctx.font = '600 12px Inter, sans-serif';
        const pill = Math.min(168, ctx.measureText(label).width + 14);
        ctx.fillStyle = peer.color;
        roundRectPath(ctx, 16, 16, pill, 18, 8);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 23, 25, pill - 14);
        ctx.restore();
      });
      const cursor = eraserCursorRef.current;
      if (cursor && toolRef.current === 'eraser') {
        const radius = (eraserRef.current && eraserRef.current.radius) || eraserRadius(camera.scale);
        ctx.beginPath();
        ctx.arc(cursor[0], cursor[1], radius, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(11, 18, 38, 0.75)';
        ctx.lineWidth = 1.4 / camera.scale;
        ctx.stroke();
      }
      const editing = editorRef.current;
      const wrap = editorWrapRef.current;
      if (editing && wrap) {
        const rawLeft = (editing.x - camera.x) * camera.scale + view.rect.width / 2;
        const rawTop = (editing.y - camera.y) * camera.scale + view.rect.height / 2;
        const boxW = wrap.offsetWidth || 320;
        const boxH = wrap.offsetHeight || 160;
        const left = Math.max(8, Math.min(rawLeft, Math.max(8, view.rect.width - boxW - 8)));
        const top = Math.max(8, Math.min(rawTop, Math.max(8, view.rect.height - boxH - 8)));
        wrap.style.left = `${left}px`;
        wrap.style.top = `${top}px`;
      }
      ctx.restore();
    };
    paintRef.current();
  }, [docVersion, tool]);

  React.useEffect(() => {
    if (editor) paintRef.current();
  }, [editor]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const observer = new ResizeObserver(() => paintRef.current());
    observer.observe(canvas);
    window.addEventListener('resize', paintRef.current);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', paintRef.current);
    };
  }, [ready]);

  const flushSnapshot = React.useCallback((doc) => {
    const access = window.getAccessToken();
    const path = snapUrlRef.current;
    if (!access || !path || !doc) return;
    const placingId = placingRef.current && placingRef.current.id;
    const safe = placingId
      ? { ...doc, items: (doc.items || []).filter((item) => item.id !== placingId) }
      : doc;
    const url = `${window.getApiBase()}${path}`;
    const body = JSON.stringify(
      boardSavePayload(safe, [...pendingRef.current.removes]),
    );
    fetch(url, {
      method: 'PUT',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${access}`,
      },
      body,
    }).catch(() => {});
  }, []);

  const commitItem = React.useCallback((item, options) => {
    markDirty();
    pendingRef.current.removes.delete(item.id);
    pendingRef.current.upserts.set(item.id, item);
    const doc = docRef.current;
    const next = {
      ...doc,
      items: doc.items.filter((row) => row.id !== item.id).concat(item),
    };
    setBoard(next);
    const sent = sendJson({
      event: 'commit',
      payload: {
        client: clientIdRef.current,
        item,
        restore: !!(options && options.restore),
      },
    });
    if (!sent) {
      flushSnapshot(next);
      setStatus('Нет связи — сохраняем на сервере');
      persistSoon();
    }
  }, [flushSnapshot, markDirty, persistSoon, sendJson, setBoard]);

  const commitRemove = React.useCallback((ids) => {
    if (!ids.length) return;
    markDirty();
    const drop = new Set(ids);
    ids.forEach((id) => {
      pendingRef.current.upserts.delete(id);
      pendingRef.current.removes.add(id);
      delete remoteLiveRef.current[id];
    });
    const doc = docRef.current;
    const next = { ...doc, items: doc.items.filter((item) => !drop.has(item.id)) };
    setBoard(next);
    const sent = sendJson({
      event: 'remove',
      payload: { client: clientIdRef.current, ids },
    });
    if (!sent) {
      flushSnapshot(next);
      persistSoon();
    }
  }, [flushSnapshot, markDirty, persistSoon, sendJson, setBoard]);

  const remember = React.useCallback((before, after) => {
    if (!recordingRef.current) return;
    const prior = (before || []).filter(Boolean).map(copyItem);
    const next = (after || []).filter(Boolean).map(copyItem);
    if (JSON.stringify(prior) === JSON.stringify(next)) return;
    const history = historyRef.current;
    history.undo.push({ before: prior, after: next });
    if (history.undo.length > 50) history.undo.shift();
    history.redo = [];
    setHistoryTick((value) => value + 1);
  }, []);

  const applyHistory = React.useCallback((before, after) => {
    recordingRef.current = false;
    try {
      const keep = new Set(before.map((item) => item.id));
      const drop = after.map((item) => item.id).filter((id) => !keep.has(id));
      if (drop.length) commitRemove(drop);
      before.forEach((item) => commitItem(copyItem(item), { restore: true }));
    } finally {
      recordingRef.current = true;
    }
  }, [commitItem, commitRemove]);

  const undo = React.useCallback(() => {
    const entry = historyRef.current.undo.pop();
    if (!entry) return;
    historyRef.current.redo.push(entry);
    setHistoryTick((value) => value + 1);
    applyHistory(entry.before, entry.after);
    setSelection(entry.before.map((item) => item.id));
  }, [applyHistory, setSelection]);

  const redo = React.useCallback(() => {
    const entry = historyRef.current.redo.pop();
    if (!entry) return;
    historyRef.current.undo.push(entry);
    setHistoryTick((value) => value + 1);
    applyHistory(entry.after, entry.before);
    setSelection(entry.after.map((item) => item.id));
  }, [applyHistory, setSelection]);

  const commitEditor = React.useCallback(() => {
    const current = editorRef.current;
    if (!current) return;
    editorRef.current = null;
    setEditor(null);
    const mode = textMode(current);
    const text = tidyText(current.text, mode);
    if (!text) {
      if (!current.isNew && current.previous) {
        remember([current.previous], []);
        commitRemove([current.id]);
      }
      setSelection(selectionRef.current.has(current.id)
        ? [...selectionRef.current].filter((id) => id !== current.id)
        : [...selectionRef.current]);
      scheduleDraw();
      return;
    }
    const wrap = current.previous && current.previous.w
      ? current.previous.w
      : (mode === 'code' ? 360 : TEXT_WRAP);
    const item = {
      id: current.id,
      type: 'text',
      mode,
      text,
      x: current.x,
      y: current.y,
      color: current.color || colorRef.current,
      font: mode === 'code' ? 'mono' : (current.font || fontRef.current),
      size: current.size || (mode === 'code' ? 20 : TEXT_SIZE),
    };
    const box = layoutText(item, wrap);
    const saved = {
      ...item,
      w: mode === 'code' ? box.w : (current.previous && current.previous.w ? current.previous.w : box.contentW),
      h: box.h,
    };
    if (current.isNew) saved.z = nextFrontLayer(docRef.current.items);
    else if (Number.isFinite(Number(current.previous && current.previous.z))) {
      saved.z = Number(current.previous.z);
    }
    if (current.isNew) remember([], [saved]);
    else remember([current.previous], [saved]);
    commitItem(saved);
    setSelection([saved.id]);
    scheduleDraw();
  }, [commitItem, commitRemove, remember, scheduleDraw, setSelection]);

  const openEditor = React.useCallback((item, isNew) => {
    const mode = textMode(item);
    const next = {
      id: item.id,
      x: item.x,
      y: item.y,
      text: item.text || '',
      color: item.color || colorRef.current,
      font: mode === 'code' ? 'mono' : (item.font || fontRef.current),
      size: item.size || (mode === 'code' ? 20 : TEXT_SIZE),
      w: item.w,
      mode,
      isNew: !!isNew,
      previous: isNew ? null : copyItem(item),
    };
    ignoreEditorBlurRef.current = true;
    editorRef.current = next;
    colorRef.current = next.color;
    fontRef.current = next.font;
    setColor(next.color);
    setFont(next.font);
    setEditor(next);
    setSelection([item.id]);
    scheduleDraw();
    window.setTimeout(() => {
      ignoreEditorBlurRef.current = false;
      editorNodeRef.current?.focus();
    }, 0);
  }, [scheduleDraw, setSelection]);

  const applyStyle = React.useCallback((patch) => {
    if (patch.color) {
      colorRef.current = patch.color;
      setColor(patch.color);
    }
    if (patch.font) {
      fontRef.current = patch.font;
      setFont(patch.font);
    }
    if (patch.size != null) {
      const size = penWidth(patch.size);
      sizeRef.current = size;
      setPenSize(size);
    }
    if (editorRef.current && (patch.color || patch.font || patch.textSize)) {
      const next = { ...editorRef.current };
      if (patch.color) next.color = patch.color;
      if (patch.font) next.font = patch.font;
      if (patch.textSize) next.size = patch.textSize;
      editorRef.current = next;
      setEditor(next);
    }
    const ids = selectionRef.current;
    if (!ids.size || editorRef.current) return;
    const before = [];
    const after = [];
    (docRef.current.items || []).forEach((item) => {
      if (!ids.has(item.id)) return;
      if (patch.color && (item.type === 'stroke' || item.type === 'text')) {
        const updated = { ...copyItem(item), color: patch.color };
        if (updated.type === 'text') updated.h = layoutText(updated).h;
        before.push(copyItem(item));
        after.push(updated);
      } else if ((patch.font || patch.textSize) && item.type === 'text') {
        const updated = copyItem(item);
        if (patch.font) updated.font = patch.font;
        if (patch.textSize) updated.size = patch.textSize;
        updated.h = layoutText(updated).h;
        before.push(copyItem(item));
        after.push(updated);
      } else if (patch.size != null && item.type === 'stroke') {
        const updated = { ...copyItem(item), size: sizeRef.current };
        before.push(copyItem(item));
        after.push(updated);
      }
    });
    if (!after.length) return;
    remember(before, after);
    after.forEach((item) => commitItem(item));
  }, [commitItem, remember]);

  const removeSelection = React.useCallback(() => {
    const ids = [...selectionRef.current];
    if (!ids.length) return;
    const before = ids
      .map((id) => (docRef.current.items || []).find((item) => item.id === id))
      .filter(Boolean)
      .map(copyItem);
    setSelection([]);
    remember(before, []);
    commitRemove(ids);
  }, [commitRemove, remember, setSelection]);

  const restackSelection = React.useCallback((direction) => {
    const ids = selectionRef.current;
    if (!ids.size) return;
    const items = docRef.current.items || [];
    const chosen = stackedItems(items).filter((item) => ids.has(item.id));
    if (!chosen.length) return;
    const before = chosen.map(copyItem);
    let z = direction === 'back'
      ? Math.min(...items.map(layerValue)) - chosen.length
      : nextFrontLayer(items);
    const after = chosen.map((item) => {
      const next = copyItem(item);
      next.z = z;
      z += 1;
      return next;
    });
    const byId = new Map(after.map((item) => [item.id, item]));
    setBoard({
      ...docRef.current,
      items: items.map((row) => byId.get(row.id) || row),
    });
    remember(before, after);
    after.forEach((item) => commitItem(item));
    setStatus(direction === 'back' ? 'На заднем плане' : 'На переднем плане');
    scheduleDraw();
  }, [commitItem, remember, scheduleDraw, setBoard]);

  const holdForPlacement = React.useCallback((src, size) => {
    const previousId = placingRef.current && placingRef.current.id;
    if (previousId) {
      const previous = (docRef.current.items || []).find((row) => row.id === previousId);
      placingRef.current = null;
      setPlacing(false);
      if (previous) {
        remember([], [copyItem(previous)]);
        commitItem(previous);
      }
    }
    const canvas = canvasRef.current;
    const view = canvas ? viewOf(canvas).rect : { width: 1000, height: 700 };
    const fitted = fitImportedSize(size, view.width, view.height, cameraRef.current.scale);
    const spot = viewCenterSpot(cameraRef.current, fitted.w, fitted.h, view.width, view.height);
    const item = {
      id: newId(),
      type: 'image',
      src,
      x: spot.x,
      y: spot.y,
      w: fitted.w,
      h: fitted.h,
      z: nextFrontLayer((docRef.current.items || [])),
    };
    pendingRef.current.removes.delete(item.id);
    pendingRef.current.upserts.set(item.id, item);
    const doc = docRef.current;
    setBoard({
      ...doc,
      items: (doc.items || []).filter((row) => row.id !== item.id).concat(item),
    });
    toolRef.current = 'select';
    setTool('select');
    setSelection([item.id]);
    placingRef.current = { id: item.id };
    setPlacing(true);
    setStatus('Перетащите картинку и отпустите');
    scheduleDraw();
    return item.id;
  }, [commitItem, remember, scheduleDraw, setBoard, setSelection]);

  const addImageFile = React.useCallback(async (file) => {
    if (!file || !String(file.type || '').startsWith('image/')) {
      setNotice('Нужна картинка: png, jpg или webp.');
      return;
    }
    try {
      setStatus('Загружаем картинку…');
      const data = await window.uploadBoardAsset(file);
      if (!data?.url) throw new Error('Не удалось загрузить картинку');
      const size = await loadImageSize(data.url);
      if (!size) throw new Error('Картинка не открылась');
      holdForPlacement(data.url, size);
    } catch (err) {
      setNotice(err?.message || 'Не удалось поставить картинку');
      setStatus(socketOpen() ? 'На связи' : 'Нет связи');
    }
  }, [holdForPlacement, socketOpen]);

  React.useEffect(() => {
    if (!token) return undefined;
    if (!whiteboardFeatureEnabled()) {
      setError('Доска отключена на сервере.');
      return undefined;
    }
    stoppedRef.current = false;
    let cancelled = false;
    const pendingImport = !ownerFromQuery && window.consumeLessonBoardImport
      ? window.consumeLessonBoardImport()
      : null;
    setConditionHtml(pendingImport?.conditionHtml || '');
    const savedReturn = window.readBoardReturn ? window.readBoardReturn() : null;
    const back = pendingImport?.backRoute
      ? { route: pendingImport.backRoute, query: pendingImport.backQuery || {}, title: pendingImport.title || '' }
      : savedReturn;
    if (back?.route) {
      setBackNav({ route: back.route, query: back.query || {}, title: back.title || '' });
      if (window.rememberBoardReturn) {
        window.rememberBoardReturn(back.route, back.query || {}, back.title || '');
      }
    }
    const tokenPath = ownerFromQuery
      ? `/api/communication/whiteboard/users/${encodeURIComponent(ownerFromQuery)}/token/`
      : '/api/communication/whiteboard/studio/token/';

    const connect = () => {
      if (cancelled || stoppedRef.current || !ownerIdRef.current) return;
      const access = window.getAccessToken();
      if (!access) return;
      const url = `${window.getWsBase()}/ws/whiteboard/${encodeURIComponent(ownerIdRef.current)}/?token=${encodeURIComponent(access)}`;
      const ws = new WebSocket(url);
      textInFlight.current.clear();
      wsRef.current = ws;
      ws.onopen = () => {
        if (!cancelled && !placingRef.current) setStatus('На связи');
      };
      ws.onmessage = (event) => {
        if (cancelled || wsRef.current !== ws) return;
        let message;
        try { message = JSON.parse(event.data); } catch (_) { return; }
        const payload = message.payload || {};
        const fromMe = payload.client === clientIdRef.current;
        if (message.event === 'hello') {
          actorIdRef.current = String(payload.actor_public_id || '');
          remoteCursorsRef.current = {};
          setParticipants([]);
          follow('');
          applyRemoteHello(payload.document);
        } else if (message.event === 'cursor' && !fromMe) {
          const key = payload.author || payload.client;
          if (!key || key === actorIdRef.current) return;
          const previous = remoteCursorsRef.current[key];
          if (payload.gone) {
            delete remoteCursorsRef.current[key];
            if (followRef.current === key) follow('');
          }
          else {
            const x = Number(payload.x);
            const y = Number(payload.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            remoteCursorsRef.current[key] = {
              x,
              y,
              name: String(payload.name || 'Участник').slice(0, 40),
              color: peerColor(key),
            };
            if (followRef.current === key) {
              cameraRef.current = { ...cameraRef.current, x, y };
            }
          }
          if (payload.gone || previous?.name !== remoteCursorsRef.current[key]?.name) {
            setParticipants(Object.entries(remoteCursorsRef.current));
          }
          scheduleDraw();
        } else if (message.event === 'live' && payload.item && !fromMe) {
          remoteLiveRef.current[payload.item.id] = payload.item;
          scheduleDraw();
        } else if (message.event === 'commit' && payload.item) {
          upsertFromServer(payload.item, payload.revision, fromMe);
        } else if (message.event === 'remove') {
          removeFromServer(payload.ids || [], payload.revision, fromMe);
        } else if (message.event === 'error' && payload.detail) {
          setNotice(payload.detail);
        }
      };
      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (cancelled || stoppedRef.current) return;
        remoteCursorsRef.current = {};
        setParticipants([]);
        follow('');
        scheduleDraw();
        setStatus('Нет связи — рисунок сохранится');
        retryTimerRef.current = window.setTimeout(connect, 1500);
      };
    };

    (async () => {
      setError('');
      try {
        const data = await window.apiJson(tokenPath, { method: 'POST', auth: true, body: {} });
        if (cancelled) return;
        const ownerId = data.owner_public_id || ownerFromQuery;
        ownerIdRef.current = ownerId;
        snapUrlRef.current = `/api/communication/whiteboard/users/${encodeURIComponent(ownerId)}/snapshot/`;
        setOwnerName(data.owner_name || '');
        setIsOwn(typeof data.is_own === 'boolean' ? data.is_own : !ownerFromQuery);
        setBoard(readBoard(data.snapshot));
        setReady(true);
        const fitNow = () => {
          if (cancelled || fittedRef.current) return;
          const canvas = canvasRef.current;
          if (!canvas) return;
          const view = viewOf(canvas);
          if (view.rect.width < 8 || view.rect.height < 8) return;
          cameraRef.current = fitCamera(
            docRef.current.items,
            view.rect.width,
            view.rect.height,
          );
          setViewScale(cameraRef.current.scale);
          fittedRef.current = true;
          paintRef.current();
        };
        window.requestAnimationFrame(() => {
          fitNow();
          if (!fittedRef.current) window.requestAnimationFrame(fitNow);
        });
        connect();
        if (pendingImport?.urls?.length) {
          await new Promise((resolve) => {
            window.requestAnimationFrame(() => window.requestAnimationFrame(resolve));
          });
          const src = pendingImport.urls[0];
          const size = await loadImageSize(src);
          if (!cancelled && size) holdForPlacement(src, size);
          else if (!cancelled) setNotice('Картинка задания не открылась. Вернитесь к уроку и нажмите ещё раз.');
        }
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Не удалось открыть доску.');
      }
    })();

    const saveOnLeave = () => flushSnapshot(docRef.current);
    window.addEventListener('pagehide', saveOnLeave);

    return () => {
      saveOnLeave();
      window.removeEventListener('pagehide', saveOnLeave);
      cancelled = true;
      stoppedRef.current = true;
      window.clearTimeout(saveTimerRef.current);
      window.clearTimeout(retryTimerRef.current);
      window.clearTimeout(cursorTimerRef.current);
      cursorTimerRef.current = 0;
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [
    token,
    ownerFromQuery,
    applyRemoteHello,
    flushSnapshot,
    holdForPlacement,
    removeFromServer,
    scheduleDraw,
    setBoard,
    upsertFromServer,
  ]);

  const copyTargets = React.useCallback(() => {
    const items = docRef.current.items || [];
    const selected = items.filter((item) => selectionRef.current.has(item.id));
    if (selected.length) return selected.map(copyItem);
    const canvas = canvasRef.current;
    if (!canvas) return items.map(copyItem);
    const view = viewOf(canvas);
    const world = viewWorld(cameraRef.current, view.rect.width, view.rect.height);
    return items.filter((item) => {
      const box = itemBounds(item);
      return box && boundsOverlap(box, world);
    }).map(copyItem);
  }, []);

  const pasteCopies = React.useCallback((items, raw) => {
    const source = (items || []).filter(Boolean);
    if (!source.length) return;
    const clip = clipboardRef.current;
    const same = !!(clip && raw && clip.raw === raw);
    const step = same ? clip.step + 1 : 1;
    clipboardRef.current = { items: source, step, raw: raw || '' };
    const copies = duplicateItems(source, step);
    if (!copies.length) return;
    let z = nextFrontLayer(docRef.current.items);
    copies.forEach((item) => {
      item.z = z;
      z += 1;
    });
    remember([], copies);
    copies.forEach((item) => commitItem(item));
    setSelection(copies.map((item) => item.id));
    toolRef.current = 'select';
    setTool('select');
    setStatus('Вставлена копия');
    scheduleDraw();
  }, [commitItem, remember, scheduleDraw, setSelection]);

  const pastePlainCode = React.useCallback((text) => {
    const clean = tidyText(text, 'code');
    if (!clean) return;
    codePasteRef.current += 1;
    const shift = ((codePasteRef.current - 1) % 6) * 28;
    const draft = {
      id: newId(),
      type: 'text',
      mode: 'code',
      text: clean,
      color: '#0B1226',
      font: 'mono',
      size: 20,
      x: 0,
      y: 0,
      w: 360,
      h: 48,
    };
    const layout = layoutText(draft, 360);
    const canvas = canvasRef.current;
    const view = canvas ? viewOf(canvas) : { rect: { width: 1000, height: 700 } };
    const spot = viewCenterSpot(
      cameraRef.current,
      layout.w,
      layout.h,
      view.rect.width,
      view.rect.height,
    );
    const saved = {
      ...draft,
      x: clampWorld(spot.x + shift),
      y: clampWorld(spot.y + shift),
      w: layout.w,
      h: layout.h,
      z: nextFrontLayer(docRef.current.items),
    };
    remember([], [saved]);
    commitItem(saved);
    setSelection([saved.id]);
    toolRef.current = 'select';
    setTool('select');
    setStatus('Код на доске');
    scheduleDraw();
  }, [commitItem, remember, scheduleDraw, setSelection]);

  React.useEffect(() => {
    const typing = (event) => {
      const tag = event.target && event.target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable;
    };
    const down = (event) => {
      if (event.target.closest?.('[data-python-panel]')) return;
      if ((event.ctrlKey || event.metaKey) && !typing(event) && (event.code === 'KeyZ' || event.code === 'KeyY')) {
        event.preventDefault();
        if (event.code === 'KeyY' || event.shiftKey) redo();
        else undo();
        return;
      }
      if (typing(event)) return;
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) {
        if (event.code === 'KeyD') {
          event.preventDefault();
          setTool('pen');
          return;
        }
        if (event.code === 'KeyE') {
          event.preventDefault();
          setTool('eraser');
          return;
        }
        if (event.code === 'KeyS') {
          event.preventDefault();
          setTool('select');
          return;
        }
      }
      if (event.code === 'Space') {
        spaceRef.current = true;
        event.preventDefault();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        removeSelection();
      }
    };
    const up = (event) => {
      if (event.code === 'Space') spaceRef.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [redo, removeSelection, undo]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready) return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      follow('');
      const view = metricsRef.current || viewOf(canvas);
      const cam = cameraRef.current;
      if (event.ctrlKey || event.metaKey) {
        const factor = event.deltaY < 0 ? 1.08 : 1 / 1.08;
        const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, cam.scale * factor));
        const sx = event.clientX - view.rect.left;
        const sy = event.clientY - view.rect.top;
        const wx = (sx - view.rect.width / 2) / cam.scale + cam.x;
        const wy = (sy - view.rect.height / 2) / cam.scale + cam.y;
        cam.scale = scale;
        cam.x = wx - (sx - view.rect.width / 2) / scale;
        cam.y = wy - (sy - view.rect.height / 2) / scale;
        setViewScale(scale);
      } else {
        cam.x += event.deltaX / cam.scale;
        cam.y += event.deltaY / cam.scale;
      }
      scheduleDraw();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [ready, scheduleDraw]);

  React.useEffect(() => {
    if (!ready) return undefined;
    const typing = (target) => {
      const tag = target && target.tagName;
      return tag === 'TEXTAREA' || tag === 'INPUT' || target?.isContentEditable;
    };
    const onCopy = (event) => {
      if (typing(event.target)) return;
      const items = copyTargets();
      if (!items.length) return;
      event.preventDefault();
      const raw = JSON.stringify({ kind: CLIP_KIND, items });
      event.clipboardData?.setData('text/plain', raw);
      clipboardRef.current = { items, step: 0, raw };
      setStatus('Скопировано');
    };
    const onPaste = (event) => {
      if (typing(event.target)) return;
      const list = event.clipboardData && event.clipboardData.items;
      let file = null;
      if (list) {
        for (let i = 0; i < list.length; i += 1) {
          if (String(list[i].type || '').startsWith('image/')) {
            file = list[i].getAsFile();
            break;
          }
        }
      }
      if (file) {
        event.preventDefault();
        const type = file.type || 'image/png';
        const named = /\.(png|jpe?g|gif|webp)$/i.test(file.name || '');
        const ext = type.includes('jpeg') ? 'jpg' : (type.split('/')[1] || 'png');
        const readyFile = named ? file : new File([file], `paste.${ext}`, { type });
        addImageFile(readyFile);
        return;
      }
      const text = event.clipboardData ? event.clipboardData.getData('text/plain') : '';
      const fromText = readBoardClip(text);
      const fromMemory = !text && clipboardRef.current ? clipboardRef.current.items : null;
      const items = fromText || fromMemory;
      if (items) {
        event.preventDefault();
        const raw = fromText ? text : (clipboardRef.current && clipboardRef.current.raw) || '';
        pasteCopies(items, raw);
        return;
      }
      const code = tidyText(text, 'code');
      if (!code) return;
      event.preventDefault();
      pastePlainCode(code);
    };
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [ready, addImageFile, copyTargets, pasteCopies, pastePlainCode]);

  const queueLiveItems = (items) => {
    const list = (items || []).filter(Boolean);
    if (!list.length) return;
    liveItemRef.current = list[list.length - 1];
    if (liveTimerRef.current) return;
    list.forEach((item) => {
      sendJson({
        event: 'live',
        payload: { client: clientIdRef.current, item: copyItem(item) },
      });
    });
    liveTimerRef.current = window.setTimeout(() => {
      liveTimerRef.current = 0;
      const pending = liveItemRef.current;
      if (!pending || !socketOpen()) return;
      sendJson({
        event: 'live',
        payload: { client: clientIdRef.current, item: copyItem(pending) },
      });
    }, 250);
  };

  const finishStroke = React.useCallback(() => {
    if (liveTimerRef.current) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = 0;
    }
    const stroke = localStrokeRef.current;
    localStrokeRef.current = null;
    if (!stroke || !(stroke.points || []).length) {
      scheduleDraw();
      return;
    }
    const saved = copyItem(stroke);
    saved.z = nextFrontLayer(docRef.current.items);
    remember([], [saved]);
    commitItem(saved);
  }, [commitItem, remember, scheduleDraw]);

  const finishDrag = () => {
    if (liveTimerRef.current) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = 0;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    liveItemRef.current = null;
    if (drag && drag.placing) {
      if (!drag.moved) {
        scheduleDraw();
        return;
      }
      const moved = (drag.ids || [])
        .map((id) => (docRef.current.items || []).find((row) => row.id === id))
        .filter(Boolean)
        .map(copyItem);
      placingRef.current = null;
      setPlacing(false);
      if (moved.length) {
        remember([], moved);
        moved.forEach((item) => commitItem(item));
      }
      if (socketOpen()) setStatus('На связи');
      scheduleDraw();
      return;
    }
    if (!drag || !drag.moved) {
      if (drag && drag.hitId && (drag.ids || []).length > 1) setSelection([drag.hitId]);
      scheduleDraw();
      return;
    }
    const ids = drag.ids || (drag.id ? [drag.id] : []);
    const before = ids.map((id) => drag.origins[id]).filter(Boolean);
    const moved = ids
      .map((id) => (docRef.current.items || []).find((row) => row.id === id))
      .filter(Boolean);
    if (moved.length) {
      remember(before, moved);
      moved.forEach((item) => commitItem(item));
    } else scheduleDraw();
  };

  const finishResize = () => {
    if (liveTimerRef.current) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = 0;
    }
    const resize = resizeRef.current;
    resizeRef.current = null;
    if (!resize || !resize.moved) {
      scheduleDraw();
      return;
    }
    const ids = Object.keys(resize.origins);
    const before = ids.map((id) => resize.origins[id]).filter(Boolean);
    const after = ids
      .map((id) => (docRef.current.items || []).find((row) => row.id === id))
      .filter(Boolean);
    if (after.length) {
      remember(before, after);
      after.forEach((item) => commitItem(item));
    } else scheduleDraw();
  };

  const zoomBy = (factor) => {
    const cam = cameraRef.current;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, cam.scale * factor));
    cameraRef.current = { ...cam, scale };
    setViewScale(scale);
    scheduleDraw();
  };

  const zoomToward = (clientX, clientY, nextScale) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const view = metricsRef.current || viewOf(canvas);
    const cam = cameraRef.current;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale));
    const sx = clientX - view.rect.left;
    const sy = clientY - view.rect.top;
    const wx = (sx - view.rect.width / 2) / cam.scale + cam.x;
    const wy = (sy - view.rect.height / 2) / cam.scale + cam.y;
    cam.scale = scale;
    cam.x = wx - (sx - view.rect.width / 2) / scale;
    cam.y = wy - (sy - view.rect.height / 2) / scale;
    setViewScale(scale);
    scheduleDraw();
  };

  const visitPeer = (key, track) => {
    const peer = remoteCursorsRef.current[key];
    follow(track && peer ? key : '');
    if (!peer) return;
    cameraRef.current = { ...cameraRef.current, x: peer.x, y: peer.y };
    scheduleDraw();
  };

  // Headings are ordinary shared text, so moving or undoing them also updates navigation.
  const destinations = React.useMemo(() => (docRef.current.items || []).filter(item =>
    item.type === 'image' || (item.type === 'text' && item.mode !== 'code' && item.text?.startsWith('# '))
  ), [docVersion]);

  const groupContents = (heading) => docRef.current.items.filter(item => {
    if (item.id === heading.id) return true;
    const box = itemBounds(item);
    return box && box.minX >= heading.x && box.minX < heading.x + 1400 && box.minY >= heading.y;
  });

  const moveToGroup = (heading) => {
    const selected = docRef.current.items.filter(item => selectionRef.current.has(item.id));
    const box = contentBox(selected);
    if (!box || selectionRef.current.has(heading.id)) return;
    const existing = groupContents(heading).filter(item => !selectionRef.current.has(item.id));
    const bottom = contentBox(existing).maxY;
    const dx = heading.x + 40 - box.minX;
    const dy = bottom + 60 - box.minY;
    if (box.maxX + dx > WORLD_MAX || box.maxY + dy > WORLD_MAX) {
      setNotice('Недостаточно места в группе');
      return;
    }
    const moved = selected.map(item => movedItem(item, dx, dy));
    remember(placingRef.current ? [] : selected, moved);
    if (placingRef.current) {
      placingRef.current = null;
      setPlacing(false);
      setStatus('Задание размещено');
    }
    moved.forEach(item => commitItem(item));
    showAll([heading, ...existing, ...moved]);
  };

  const visitGroup = (heading) => {
    const contents = groupContents(heading);
    if (contents.length > 1) return showAll(contents);
    follow('');
    cameraRef.current = { x: heading.x + 600, y: heading.y + 400, scale: 1 };
    const rect = viewOf(canvasRef.current).rect;
    zoomBy(Math.min(1, rect.width / 1400, rect.height / 1100));
  };

  const createGroup = () => {
    const name = window.prompt('Название группы заданий')?.trim();
    if (!name) return;
    const items = docRef.current.items || [];
    const box = contentBox(items);
    const x = box ? Math.max(box.maxX + 200, ...destinations.map(item => item.x + 1600)) : cameraRef.current.x - 600;
    if (x > WORLD_MAX - 1400) return setNotice('Справа нет места для новой группы');
    const heading = {
      id: newId(), type: 'text', mode: 'text', text: '# ' + name.slice(0, 60),
      color: '#7C3AED', font: FONTS[0].value, size: 32, x,
      y: Math.min(WORLD_MAX - 900, Math.max(WORLD_MIN, cameraRef.current.y - 400)),
      z: nextFrontLayer(items),
    };
    const layout = layoutText(heading, 1200);
    heading.w = layout.contentW;
    heading.h = layout.h;
    remember([], [heading]);
    commitItem(heading);
    setSelection([]);
    visitGroup(heading);
  };

  const showAll = (items = docRef.current.items) => {
    follow('');
    const canvas = canvasRef.current;
    if (!canvas) return;
    const view = viewOf(canvas);
    const next = fitCamera(items, view.rect.width, view.rect.height);
    cameraRef.current = next;
    setViewScale(next.scale);
    scheduleDraw();
  };

  const previewEraser = (point) => {
    const gesture = eraserRef.current;
    if (!gesture || !point) return;
    const trail = gesture.trail;
    const last = trail[trail.length - 1];
    const min = 1.25 / (cameraRef.current.scale || 1);
    const dx = last ? point[0] - last[0] : min;
    const dy = last ? point[1] - last[1] : min;
    if (!last || dx * dx + dy * dy >= min * min) trail.push(point);
    eraserCursorRef.current = point;
    const pieceIds = gesture.pieceIds || new Set();
    const baseIds = new Set((gesture.base || []).map((item) => item.id));
    const extras = (docRef.current.items || []).filter((item) => (
      item && !baseIds.has(item.id) && !pieceIds.has(item.id)
    ));
    const preview = erasedDocument(gesture.base, trail, gesture.radius);
    gesture.pieceIds = preview.pieceIds;
    const items = preview.items.concat(extras);
    docRef.current = { ...docRef.current, items };
    const liveIds = new Set(items.map((item) => item.id));
    if (selectionRef.current.size) {
      const left = [...selectionRef.current].filter((id) => liveIds.has(id));
      if (left.length !== selectionRef.current.size) setSelection(left);
    }
    scheduleDraw();
  };

  const finishEraser = () => {
    const gesture = eraserRef.current;
    eraserRef.current = null;
    if (!gesture) {
      scheduleDraw();
      return;
    }
    const now = docRef.current.items || [];
    const nowIds = new Set(now.map((item) => item.id));
    const baseIds = new Set((gesture.base || []).map((item) => item.id));
    const pieceIds = gesture.pieceIds || new Set();
    const removed = (gesture.base || []).filter((item) => !nowIds.has(item.id));
    const created = now
      .filter((item) => item && !baseIds.has(item.id) && pieceIds.has(item.id))
      .map(copyItem);
    if (!removed.length && !created.length) {
      scheduleDraw();
      return;
    }
    remember(removed.map(copyItem), created);
    if (removed.length) commitRemove(removed.map((item) => item.id));
    created.forEach((item) => commitItem(item));
  };

  const onPointerDown = (event) => {
    if (!ready) return;
    follow('');
    const button = event.button;
    if (button === 2) {
      event.preventDefault();
      zoomDragRef.current = {
        x: event.clientX,
        y: event.clientY,
        scale: cameraRef.current.scale,
      };
      event.currentTarget.style.cursor = 'ns-resize';
      event.currentTarget.dataset.cursor = 'ns-resize';
      event.currentTarget.setPointerCapture?.(event.pointerId);
      return;
    }
    if (button != null && button !== 0 && button !== 1) return;
    const wantsPan = button === 1 || spaceRef.current || toolRef.current === 'hand';
    if (wantsPan) {
      if (button === 1) event.preventDefault();
      panRef.current = { x: event.clientX, y: event.clientY };
      event.currentTarget.style.cursor = 'grabbing';
      event.currentTarget.dataset.cursor = 'grabbing';
      event.currentTarget.setPointerCapture?.(event.pointerId);
      return;
    }
    const point = worldFromEvent(
      event,
      metricsRef.current || viewOf(event.currentTarget),
      cameraRef.current,
    );
    if (!point) return;
    if (editorRef.current) commitEditor();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const pad = 10 / (cameraRef.current.scale || 1);
    const hit = topItem(docRef.current.items, point[0], point[1], pad);
    if (toolRef.current === 'text' || toolRef.current === 'code') {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      const mode = toolRef.current === 'code' ? 'code' : 'text';
      if (hit && hit.type === 'text') openEditor(hit, false);
      else {
        openEditor({
          id: newId(),
          x: point[0],
          y: point[1],
          text: '',
          mode,
          color: colorRef.current,
          font: mode === 'code' ? 'mono' : fontRef.current,
          size: mode === 'code' ? 20 : TEXT_SIZE,
        }, true);
      }
      return;
    }
    if (placingRef.current && toolRef.current === 'select') {
      const held = (docRef.current.items || []).find((item) => item.id === placingRef.current.id);
      if (held && hitsItem(held, point[0], point[1], pad)) {
        setSelection([held.id]);
        dragRef.current = {
          ids: [held.id],
          start: point,
          origins: { [held.id]: copyItem(held) },
          moved: false,
          hitId: held.id,
          placing: true,
        };
        scheduleDraw();
        return;
      }
      if (held) {
        scheduleDraw();
        return;
      }
    }
    if (toolRef.current === 'select') {
      const selectedNow = (docRef.current.items || []).filter((item) => selectionRef.current.has(item.id));
      const rawFrame = unionBounds(selectedNow);
      const frame = rawFrame ? paddedBox(rawFrame, cameraRef.current.scale || 1) : null;
      const hasSelection = !!frame;
      const handle = hasSelection ? hitHandle(point, frame, cameraRef.current.scale || 1) : null;
      if (handle) {
        const origins = {};
        selectedNow.forEach((item) => { origins[item.id] = copyItem(item); });
        resizeRef.current = { handle, origins, bounds: frame, start: point, moved: false };
        scheduleDraw();
        return;
      }
      const inside = hasSelection && pointInBox(point, frame);
      if (hit || inside) {
        const ids = hit && !selectionRef.current.has(hit.id) ? [hit.id] : [...selectionRef.current];
        setSelection(ids);
        const picked = hit && ids.length === 1 ? hit : null;
        if (picked && picked.color) {
          colorRef.current = picked.color;
          setColor(picked.color);
        }
        if (picked && picked.type === 'text' && picked.font) {
          fontRef.current = picked.font;
          setFont(picked.font);
        }
        if (picked && picked.type === 'stroke') {
          const size = penWidth(picked.size);
          sizeRef.current = size;
          setPenSize(size);
        }
        const origins = {};
        ids.forEach((id) => {
          const row = (docRef.current.items || []).find((item) => item.id === id);
          if (row) origins[id] = copyItem(row);
        });
        dragRef.current = { ids, start: point, origins, moved: false, hitId: hit ? hit.id : null };
      } else {
        setSelection([]);
        marqueeRef.current = { x0: point[0], y0: point[1], x1: point[0], y1: point[1] };
      }
      scheduleDraw();
      return;
    }
    if (toolRef.current === 'eraser') {
      eraserCursorRef.current = point;
      eraserRef.current = {
        trail: [],
        radius: eraserRadius(cameraRef.current.scale || 1),
        base: (docRef.current.items || []).map(copyItem),
        pieceIds: new Set(),
      };
      previewEraser(point);
      return;
    }
    if (toolRef.current !== 'pen') return;
    localStrokeRef.current = {
      id: newId(),
      type: 'stroke',
      color: colorRef.current,
      size: sizeRef.current,
      points: [point],
    };
    scheduleDraw();
  };

  const onPointerMove = (event) => {
    const hovered = worldFromEvent(
      event,
      metricsRef.current || viewOf(event.currentTarget),
      cameraRef.current,
    );
    pointerRef.current = { clientX: event.clientX, clientY: event.clientY };
    if (hovered && !followRef.current) noteCursor(hovered);
    if (zoomDragRef.current) {
      const drag = zoomDragRef.current;
      const dy = drag.y - event.clientY;
      zoomToward(drag.x, drag.y, drag.scale * Math.exp(dy * 0.008));
      return;
    }
    if (panRef.current) {
      const pan = panRef.current;
      const cam = cameraRef.current;
      cam.x -= (event.clientX - pan.x) / cam.scale;
      cam.y -= (event.clientY - pan.y) / cam.scale;
      pan.x = event.clientX;
      pan.y = event.clientY;
      scheduleDraw();
      return;
    }
    if (eraserRef.current) {
      const point = worldFromEvent(
        event,
        metricsRef.current || viewOf(event.currentTarget),
        cameraRef.current,
      );
      previewEraser(point);
      return;
    }
    const point = worldFromEvent(
      event,
      metricsRef.current || viewOf(event.currentTarget),
      cameraRef.current,
    );
    if (resizeRef.current && point) {
      const resize = resizeRef.current;
      const dx = point[0] - resize.start[0];
      const dy = point[1] - resize.start[1];
      const scale = cameraRef.current.scale || 1;
      if (!resize.moved && (dx * dx + dy * dy) * scale * scale < 9) return;
      resize.moved = true;
      const moved = resizedItems(resize.origins, resize.bounds, resize.handle, point);
      const byId = new Map(moved.map((item) => [item.id, item]));
      const doc = docRef.current;
      docRef.current = {
        ...doc,
        items: doc.items.map((row) => byId.get(row.id) || row),
      };
      queueLiveItems(moved);
      scheduleDraw();
      return;
    }
    if (marqueeRef.current && point) {
      marqueeRef.current.x1 = point[0];
      marqueeRef.current.y1 = point[1];
      scheduleDraw();
      return;
    }
    if (dragRef.current) {
      if (!point) return;
      const drag = dragRef.current;
      const dx = point[0] - drag.start[0];
      const dy = point[1] - drag.start[1];
      const scale = cameraRef.current.scale || 1;
      if (!drag.moved && (dx * dx + dy * dy) * scale * scale < 9) return;
      drag.moved = true;
      const moved = [];
      const doc = docRef.current;
      const items = doc.items.map((row) => {
        const origin = drag.origins[row.id];
        if (!origin) return row;
        const next = movedItem(origin, dx, dy);
        moved.push(next);
        return next;
      });
      docRef.current = { ...doc, items };
      if (drag.placing) {
        moved.forEach((item) => pendingRef.current.upserts.set(item.id, copyItem(item)));
      } else {
        queueLiveItems(moved);
      }
      scheduleDraw();
      return;
    }
    if (point && !localStrokeRef.current && toolRef.current === 'select') {
      const selectedNow = (docRef.current.items || []).filter((item) => selectionRef.current.has(item.id));
      const raw = unionBounds(selectedNow);
      const frame = raw ? paddedBox(raw, cameraRef.current.scale || 1) : null;
      const handle = hitHandle(point, frame, cameraRef.current.scale || 1);
      const cursor = handle ? HANDLE_CURSOR[handle] : 'default';
      event.currentTarget.style.cursor = cursor;
      event.currentTarget.dataset.cursor = cursor;
    }
    if (point && toolRef.current === 'eraser') {
      eraserCursorRef.current = point;
      scheduleDraw();
    }
    const stroke = localStrokeRef.current;
    if (!stroke || !point) return;
    const last = stroke.points[stroke.points.length - 1];
    const dx = point[0] - last[0];
    const dy = point[1] - last[1];
    const min = 2 / (cameraRef.current.scale || 1);
    if (dx * dx + dy * dy < min * min) return;
    stroke.points.push(point);
    if (stroke.points.length >= MAX_STROKE_POINTS) {
      finishStroke();
      localStrokeRef.current = {
        id: newId(),
        type: 'stroke',
        color: colorRef.current,
        size: sizeRef.current,
        points: [point],
      };
    } else {
      queueLiveItems([stroke]);
    }
    scheduleDraw();
  };

  const onPointerUp = (event) => {
    const canvas = event.currentTarget;
    if (canvas && canvas.dataset) {
      const cursor = toolCursor(toolRef.current);
      canvas.style.cursor = cursor;
      canvas.dataset.cursor = cursor;
    }
    if (zoomDragRef.current) {
      zoomDragRef.current = null;
      scheduleDraw();
      return;
    }
    if (panRef.current) {
      panRef.current = null;
      scheduleDraw();
      return;
    }
    if (resizeRef.current) {
      finishResize();
      return;
    }
    if (marqueeRef.current) {
      const area = boxFromCorners(
        marqueeRef.current.x0,
        marqueeRef.current.y0,
        marqueeRef.current.x1,
        marqueeRef.current.y1,
      );
      const wide = (area.maxX - area.minX) > 4 || (area.maxY - area.minY) > 4;
      if (wide) {
        const ids = (docRef.current.items || [])
          .filter((item) => boundsOverlap(itemBounds(item), area))
          .map((item) => item.id);
        setSelection(ids);
      }
      marqueeRef.current = null;
      scheduleDraw();
      return;
    }
    if (dragRef.current) {
      finishDrag();
      return;
    }
    if (eraserRef.current) {
      finishEraser();
      return;
    }
    if (toolRef.current === 'pen') finishStroke();
    scheduleDraw();
  };

  const onDoubleClick = (event) => {
    if (!ready || toolRef.current !== 'select') return;
    const point = worldFromEvent(
      event,
      metricsRef.current || viewOf(event.currentTarget),
      cameraRef.current,
    );
    if (!point) return;
    const pad = 10 / (cameraRef.current.scale || 1);
    const hit = topItem(docRef.current.items, point[0], point[1], pad);
    if (hit && hit.type === 'text') openEditor(hit, false);
  };

  if (!token) {
    return (
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <div className="text-2xl font-bold text-fg">Нужен вход</div>
        <p className="mt-2 text-sm text-muted">Доска доступна после авторизации.</p>
        <div className="mt-4"><window.ThemePicker /></div>
        <button
          type="button"
          onClick={() => navigate(Routes.AUTH)}
          className="btn-grad mt-6 h-11 rounded-xl px-6 text-sm font-semibold text-white"
        >
          Войти
        </button>
      </div>
    );
  }

  const canUndo = historyTick >= 0 && historyRef.current.undo.length > 0;
  const canRedo = historyRef.current.redo.length > 0;
  const activeText = editor || docRef.current.items.find(
    item => item.type === 'text' && selectionIds.includes(item.id),
  );
  const fontControls = activeText && (
    <div className="inline-flex items-center rounded-lg bg-info text-info-ink">
      {[-2, 2].map(delta => (
        <React.Fragment key={delta}>
          {delta > 0 && <output className="text-xs font-semibold">{activeText.size}</output>}
          <button type="button" className="h-8 w-8 font-bold disabled:opacity-30"
            aria-label={delta < 0 ? 'Уменьшить шрифт' : 'Увеличить шрифт'}
            disabled={clampFontSize(activeText.size + delta) === activeText.size}
            onMouseDown={event => event.preventDefault()}
            onClick={() => applyStyle({ textSize: clampFontSize(activeText.size + delta) })}>
            {delta < 0 ? '−' : '+'}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
  const showFont = tool === 'text' || (!!editor && editor.mode !== 'code') || (docRef.current.items || []).some(
    (item) => item.type === 'text' && textMode(item) !== 'code' && selectionIds.includes(item.id),
  );
  const selectedCode = editor ? '' : (docRef.current.items || [])
    .filter((item) => item.type === 'text' && textMode(item) === 'code' && selectionIds.includes(item.id))
    .map((item) => item.text)
    .join('\n\n');
  const showSize = !editor && (tool === 'pen' || (docRef.current.items || []).some(
    (item) => item.type === 'stroke' && selectionIds.includes(item.id),
  ));
  const iconBtn = (active) => `h-9 w-9 rounded-xl inline-flex items-center justify-center ${active ? 'bg-info text-info-ink' : 'text-secondary hover:bg-hover'} disabled:opacity-30`;

  return (
    <div className={`${embedded ? 'absolute inset-0' : 'h-full'} min-h-0 bg-paper flex flex-col`} data-board-embed={embedded ? '1' : '0'}>
      {!embedded && <div className="shrink-0 h-8 px-2 flex items-center gap-2 border-b border-line bg-surface">
        <button
          type="button"
          data-board-back={backNav?.route ? '1' : '0'}
          onClick={() => {
            if (backNav?.route) navigate(backNav.route, backNav.query);
            else if (!isOwn) navigate(Routes.MENTOR);
            else navigate(Routes.PROFILE);
          }}
          title={backNav?.title ? `К уроку: ${backNav.title}` : 'К уроку'}
          className={backNav?.route
            ? 'h-7 px-2 rounded-lg bg-info text-xs font-medium text-link hover:bg-info-strong shrink-0'
            : 'h-7 px-2 rounded-lg text-xs font-medium text-secondary hover:bg-hover shrink-0'}
        >
          {backNav?.route ? 'К уроку' : (!isOwn ? '← К ученикам' : '← Назад')}
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium text-muted truncate">
            {isOwn ? 'Моя доска' : `Доска: ${ownerName || 'ученик'}`}
          </div>
        </div>
        <window.ThemePicker compact />
      </div>}
      <div className="relative flex-1 min-h-0 overflow-hidden flex flex-col md:flex-row">
        <div style={pythonOpen ? { flexBasis: share + '%' } : undefined} className={pythonOpen
          ? 'shrink-0 min-w-0 min-h-0 overflow-auto bg-surface'
          : 'contents'}>
          {(conditionHtml || sideImages.length > 0) && (
            <aside className={pythonOpen ? 'p-3 border-b max-h-40 overflow-auto' : "shrink-0 md:w-[42%] max-h-[38vh] md:max-h-none md:h-full overflow-auto bg-surface border-b md:border-b-0 md:border-r border-line p-3"} aria-label={conditionHtml ? 'Условие задания' : 'Схема задания'}>
              <div className="text-[11px] font-semibold uppercase tracking-widest text-muted mb-2">
                {conditionHtml ? 'Условие задания' : 'Схема задания'}
              </div>
              {conditionHtml && (
                <div className="theory-content" dangerouslySetInnerHTML={{ __html: conditionHtml }} />
              )}
              {sideImages.map((src) => (
                <img
                  key={src}
                  src={loadableImageSrc(src)}
                  alt="Схема задания"
                  className="w-full h-auto rounded-lg ring-1 ring-line bg-[#fafafa] mb-3"
                />
              ))}
            </aside>
          )}
          <div data-python-panel="" hidden={!pythonOpen}>
            {pythonOpen !== null && <window.PlaygroundPage embedded active={pythonOpen} source={pythonSource} />}
          </div>
        </div>
        {pythonOpen && divider}
        <div className="relative flex-1 min-h-0 min-w-0 overflow-hidden">
          {error && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 px-6 text-center bg-paper">
              <div className="text-sm text-danger-ink">{error}</div>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="h-10 px-4 rounded-xl btn-grad text-white text-sm font-semibold"
              >
                Обновить
              </button>
            </div>
          )}
          <canvas
            ref={canvasRef}
            data-board="academy"
            data-ready={ready ? '1' : '0'}
            data-zoom={viewScale}
            data-tool={tool}
            data-color={color}
            data-font={font}
            data-size={penSize}
            data-selection={selectionIds.join(',')}
            className="absolute inset-0 h-full w-full touch-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onDoubleClick={onDoubleClick}
            onPointerLeave={() => {
              eraserCursorRef.current = null;
              cursorPendingRef.current = null;
              window.clearTimeout(cursorTimerRef.current);
              cursorTimerRef.current = 0;
              pointerRef.current = null;
              scheduleDraw();
            }}
            onAuxClick={(event) => event.preventDefault()}
            onContextMenu={(event) => event.preventDefault()}
          />
          {editor && (
            <div
              ref={editorWrapRef}
              data-board-editor="1"
              data-board-mode={editor.mode === 'code' ? 'code' : 'text'}
              className="absolute z-30 w-[min(28rem,calc(100%-16px))]"
              style={{ left: 12, top: 72 }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <div className="rounded-2xl bg-surface p-2 shadow-soft ring-1 ring-control">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-info-ink">
                    {editor.mode === 'code' ? 'Код Python' : 'Текст'}
                  </span>
                  {fontControls}
                  <div className="flex items-center gap-1">
                    {editor.mode === 'code' && (
                      <button
                        type="button"
                        className="h-8 rounded-lg bg-info px-2 text-xs font-semibold text-info-ink ring-1 ring-control"
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                          const source = tidyText((editorRef.current || editor).text, 'code');
                          if (!source) return;
                          commitEditor();
                          showPython(source);
                        }}
                      >
                        В интерпретатор
                      </button>
                    )}
                    <button
                      type="button"
                      className="h-8 rounded-lg bg-sky-700 px-3 text-xs font-semibold text-white"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={commitEditor}
                    >
                      Готово
                    </button>
                  </div>
                </div>
                <textarea
                  key={editor.id}
                  ref={editorNodeRef}
                  autoFocus
                  data-board-text="1"
                  aria-label={editor.mode === 'code' ? 'Код на доске' : 'Текст на доске'}
                  value={editor.text}
                  placeholder={editor.mode === 'code' ? 'print(2 + 2)' : 'Напишите текст'}
                  spellCheck={false}
                  onChange={(event) => {
                    const mode = textMode(editorRef.current || editor);
                    const text = event.target.value.slice(0, textLimit(mode));
                    const next = { ...(editorRef.current || editor), text };
                    editorRef.current = next;
                    setEditor(next);
                    const node = event.target;
                    node.style.height = 'auto';
                    node.style.height = `${Math.min(320, Math.max(96, node.scrollHeight))}px`;
                  }}
                  onBlur={() => {
                    if (ignoreEditorBlurRef.current) return;
                    if (!editorRef.current || editorRef.current.id !== editor.id) return;
                    commitEditor();
                  }}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key === 'Enter')) {
                      event.preventDefault();
                      commitEditor();
                      return;
                    }
                    if (event.key === 'Tab' && editor.mode === 'code') {
                      event.preventDefault();
                      const node = event.currentTarget;
                      const start = node.selectionStart || 0;
                      const end = node.selectionEnd || 0;
                      const current = editorRef.current || editor;
                      const text = `${current.text.slice(0, start)}    ${current.text.slice(end)}`.slice(0, textLimit('code'));
                      const next = { ...current, text };
                      editorRef.current = next;
                      setEditor(next);
                      window.requestAnimationFrame(() => {
                        const caret = Math.min(text.length, start + 4);
                        node.selectionStart = caret;
                        node.selectionEnd = caret;
                      });
                    }
                  }}
                  className="block min-h-[6rem] w-full resize-y rounded-xl bg-field px-3 py-2 text-base leading-relaxed text-fg outline-none ring-1 ring-control"
                  style={{
                    fontSize: editor.size,
                    fontFamily: editor.mode === 'code' ? fontCss('mono') : fontCss(editor.font),
                    fontStyle: editor.mode !== 'code' && editor.font === 'hand' ? 'italic' : 'normal',
                    color: editor.mode === 'code' ? '#0B1226' : readableInk(editor.color),
                    background: '#fff',
                    colorScheme: 'light',
                    caretColor: '#2563EB',
                  }}
                />
              </div>
            </div>
          )}
          {placing && (
            <div className="absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-full bg-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-soft pointer-events-none">
              Перетащите картинку и отпустите
            </div>
          )}
          <div className={`absolute ${placing ? 'top-14' : 'top-3'} left-3 right-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none`}>
            <div
              className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-2xl bg-surface p-1 shadow-soft ring-1 ring-line"
              onMouseDown={(event) => {
                if (editorRef.current && event.target.closest && event.target.closest('button')) {
                  event.preventDefault();
                }
              }}
            >
              <button type="button" aria-pressed={!!pythonOpen} title={pythonOpen ? 'Свернуть Python' : 'Открыть Python рядом с доской'}
                onClick={() => setPythonOpen(open => !open)}
                className={`h-9 px-3 rounded-xl text-xs font-bold ${pythonOpen ? 'bg-violet-600 text-white' : 'bg-info text-link'}`}>
                Python
              </button>
              <button type="button" title="Отменить (Ctrl+Z)" aria-label="Отменить" disabled={!canUndo} onClick={undo} className={iconBtn(false)}>
                <Icon><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" /></Icon>
              </button>
              <button type="button" title="Повторить (Ctrl+Y)" aria-label="Повторить" disabled={!canRedo} onClick={redo} className={iconBtn(false)}>
                <Icon><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5 5.5 5.5 0 0 0 9.5 20H13" /></Icon>
              </button>
              <span className="mx-1 h-6 w-px bg-hover" />
              <button type="button" title="Выбор (S)" aria-label="Выбор" aria-pressed={tool === 'select'} onClick={() => setTool('select')} className={iconBtn(tool === 'select')}>
                <Icon><path d="M5 4l7 16 1.8-6.2L20 12z" /></Icon>
              </button>
              <button type="button" title="Ручка (D)" aria-label="Ручка" aria-pressed={tool === 'pen'} onClick={() => setTool('pen')} className={iconBtn(tool === 'pen')}>
                <Icon><path d="M4 20l4.2-.8L19 8.4 15.6 5 4.8 15.8z" /><path d="M13.5 7l3.5 3.5" /></Icon>
              </button>
              <button type="button" title="Ластик (E). Фото не стирает" aria-label="Ластик" aria-pressed={tool === 'eraser'} onClick={() => setTool('eraser')} className={iconBtn(tool === 'eraser')}>
                <Icon><path d="M8.2 16.8 14.8 7.8 18.6 10.4 12 19.4z" /><path d="M5 20.5h8" /></Icon>
              </button>
              <button type="button" title="Текст" aria-label="Текст" aria-pressed={tool === 'text'} onClick={() => setTool('text')} className={iconBtn(tool === 'text')}>
                <Icon><path d="M5 6h14" /><path d="M12 6v12" /><path d="M8 18h8" /></Icon>
              </button>
              <button type="button" title="Код Python" aria-label="Код" aria-pressed={tool === 'code'} onClick={() => setTool('code')} className={iconBtn(tool === 'code')}>
                <Icon><path d="M9 8 5 12l4 4" /><path d="m15 8 4 4-4 4" /></Icon>
              </button>
              {selectionIds.length > 0 && (
                <button type="button" title="На задний план" aria-label="На задний план" onClick={() => restackSelection('back')} className={iconBtn(false)}>
                  <Icon><rect x="8" y="8" width="10" height="10" rx="1.5" /><rect x="4" y="4" width="10" height="10" rx="1.5" /></Icon>
                </button>
              )}
              {selectionIds.length > 0 && (
                <button type="button" title="На передний план" aria-label="На передний план" onClick={() => restackSelection('front')} className={iconBtn(false)}>
                  <Icon><rect x="4" y="4" width="10" height="10" rx="1.5" /><rect x="8" y="8" width="10" height="10" rx="1.5" /></Icon>
                </button>
              )}
              {selectionIds.length > 0 && (
                <button type="button" title="Удалить выделенное" aria-label="Удалить" onClick={removeSelection} className={`${iconBtn(false)} text-danger-ink`}>
                  <Icon><path d="M5 7h14" /><path d="M9 7V5h6v2" /><path d="M8 7l1 12h6l1-12" /></Icon>
                </button>
              )}
              {selectedCode && (
                <button
                  type="button"
                  title="Скопировать код"
                  aria-label="Копировать код"
                  onClick={() => {
                    const done = () => setStatus('Код скопирован');
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                      navigator.clipboard.writeText(selectedCode).then(done).catch(() => setStatus('Не удалось скопировать код'));
                      return;
                    }
                    setStatus('Не удалось скопировать код');
                  }}
                  className="h-9 rounded-xl px-2 text-xs font-semibold text-info-ink hover:bg-info"
                >
                  Копировать
                </button>
              )}
              {selectedCode && (
                <button
                  type="button"
                  title="Открыть код в интерпретаторе"
                  aria-label="В интерпретатор"
                  onClick={() => {
                    showPython(selectedCode);
                  }}
                  className="h-9 rounded-xl bg-sky-700 px-2.5 text-xs font-semibold text-white"
                >
                  В интерпретатор
                </button>
              )}
              {showSize && PEN_SIZES.map((row) => (
                <button
                  key={row.value}
                  type="button"
                  title={row.label}
                  aria-label={row.label}
                  aria-pressed={penSize === row.value}
                  data-pen-size={row.value}
                  onClick={() => applyStyle({ size: row.value })}
                  className={`h-9 rounded-xl px-2 inline-flex items-center gap-1.5 text-xs font-semibold ${penSize === row.value ? 'bg-info text-info-ink' : 'text-secondary hover:bg-hover'}`}
                >
                  <span
                    className="inline-block rounded-full bg-current"
                    style={{ width: Math.max(3, Math.round(row.value * 0.7)), height: Math.max(3, Math.round(row.value * 0.7)) }}
                  />
                  {row.label}
                </button>
              ))}
              {!editor && fontControls}
              {showFont && (
                <div className="flex items-center gap-1" role="group" aria-label="Шрифт">
                  {FONTS.map((row) => (
                    <button
                      key={row.value}
                      type="button"
                      title={row.label}
                      aria-label={row.label}
                      aria-pressed={font === row.value}
                      data-font-choice={row.value}
                      onClick={() => applyStyle({ font: row.value })}
                      className={`h-9 rounded-xl px-2 text-sm ${font === row.value ? 'bg-info text-info-ink' : 'text-secondary hover:bg-hover'}`}
                      style={{ fontFamily: row.css, fontStyle: row.value === 'hand' ? 'italic' : 'normal' }}
                    >
                      {row.label}
                    </button>
                  ))}
                </div>
              )}
              <span className="mx-1 h-6 w-px bg-hover" />
              {PEN_COLORS.map((swatch) => (
                <button
                  key={swatch.value}
                  type="button"
                  data-swatch={swatch.value}
                  aria-label={swatch.label}
                  title={swatch.label}
                  onClick={() => applyStyle({ color: swatch.value })}
                  className={`h-6 w-6 rounded-full ring-2 ring-offset-1 ${color === swatch.value ? 'ring-sky-500' : 'ring-transparent'}`}
                  style={{ background: swatch.value }}
                />
              ))}
              <span className="mx-1 h-6 w-px bg-hover" />
              {participants.map(([key, peer]) => (
                <div key={key} className="inline-flex items-center gap-1 text-xs font-semibold">
                  <button type="button" style={{ color: peer.color, maxWidth: 120 }} className="truncate h-9 px-2"
                    title={'Перейти к участнику: ' + peer.name} onClick={() => visitPeer(key, false)}>
                    ↗ {peer.name}
                  </button>
                  <button type="button" aria-pressed={following === key}
                    title="Двигаться за курсором до первого действия на холсте"
                    className="rounded-xl bg-violet-50 text-violet-700 px-2 h-9"
                    onClick={() => following === key ? follow('') : visitPeer(key, true)}>
                    {following === key ? 'Остановить' : 'Следить'}
                  </button>
                </div>
              ))}
              <select aria-label="Группы и задания" value="" style={{ maxWidth: 150 }}
                className="rounded-xl bg-violet-50 text-violet-700 px-2 h-9 text-xs font-semibold"
                onChange={event => {
                  const value = event.target.value;
                  if (value.startsWith('move:')) {
                    const heading = destinations.find(row => row.id === value.slice(5));
                    if (heading) moveToGroup(heading);
                    return;
                  }
                  if (value === 'new') return createGroup();
                  if (value === 'selection') return showAll(docRef.current.items.filter(item => selectionRef.current.has(item.id)));
                  const item = destinations.find(row => row.id === value);
                  if (item) item.type === 'image' ? showAll([item]) : visitGroup(item);
                }}>
                <option disabled value="">Группы и задания</option>
                <option value="new">+ Создать группу</option>
                {!!selectionIds.length && <option value="selection">К выделению</option>}
                {!!selectionIds.length && destinations.filter(item => item.type === 'text' && !selectionIds.includes(item.id)).map(item => (
                  <option key={'move:' + item.id} value={'move:' + item.id}>Перенести в «{item.text.slice(2)}»</option>
                ))}
                {destinations.map((item, index) => (
                  <option key={item.id} value={item.id}>
                    {item.type === 'image' ? 'Изображение ' + (index + 1) : item.text.slice(2)}
                  </option>
                ))}
              </select>
              <button type="button" title="Отдалить" aria-label="Отдалить" onClick={() => zoomBy(1 / 1.2)} className={iconBtn(false)}>
                <Icon><path d="M6 12h12" /></Icon>
              </button>
              <label className="text-xs font-semibold text-muted">
                <input aria-label="Масштаб в процентах" type="number" min="1" max="400" step="1"
                  style={{ width: 52 }} className="text-center rounded-xl bg-sky-50 h-9"
                  value={zoomInput ?? Math.round(viewScale * 100)}
                  onFocus={event => event.target.select()}
                  onChange={event => setZoomInput(event.target.value)}
                  onBlur={() => {
                    if (zoomInput) zoomBy(Number(zoomInput) / 100 / cameraRef.current.scale);
                    setZoomInput(null);
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') setZoomInput(null);
                  }} />%
              </label>
              <button type="button" title="Приблизить" aria-label="Приблизить" onClick={() => zoomBy(1.2)} className={iconBtn(false)}>
                <Icon><path d="M12 6v12" /><path d="M6 12h12" /></Icon>
              </button>
              <button type="button" title="Показать всё" aria-label="Показать всё" onClick={() => showAll()} className={iconBtn(false)}>
                <Icon><path d="M9 4H4v5" /><path d="M15 4h5v5" /><path d="M9 20H4v-5" /><path d="M15 20h5v-5" /></Icon>
              </button>
            </div>
          </div>
          <div
            data-board-status={status}
            className="absolute bottom-3 right-3 z-20 rounded-full bg-raised px-3 py-1 text-[12px] text-muted ring-1 ring-line"
          >
            {status}
          </div>
          {notice && !error && (
            <div className="absolute left-3 right-3 sm:left-auto sm:right-4 bottom-12 z-20 max-w-md rounded-xl bg-raised ring-1 ring-line shadow-soft px-4 py-3 text-sm text-secondary">
              {notice}
              <button
                type="button"
                onClick={() => setNotice('')}
                className="mt-2 block text-[12px] font-semibold text-link"
              >
                Скрыть
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

Object.assign(window, { WhiteboardPage });
