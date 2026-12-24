/* Boardvelt: an endless board for sketching ideas and diagrams.
   Plain JavaScript, no libraries, no network requests. The board is saved in localStorage on this device.
   Coordinates: elements live in world units; the camera (x, y = world point at the top-left, z = zoom)
   maps them to the screen. The overlay (selection, handles) is drawn in screen units. */
(() => {
  'use strict';

  const APP_NAME = 'Boardvelt';
  // storage: a small index of boards, then one key per board for its items and one for its images.
  // The keys keep the working title ("whiteboard"), so boards saved before the app was named stay where they are.
  const INDEX_KEY = 'whiteboard.v2';
  const OLD_KEY = 'whiteboard.v1'; // the single board of the first version
  const boardKey = id => `whiteboard.v2.board.${id}`;
  const filesKey = id => `whiteboard.v2.files.${id}`;
  const IMG_MAX = 1600; // longest side of a stored image, in pixels
  const GRID = 24;
  const MIN_Z = 0.1, MAX_Z = 8;
  const LH = 1.3; // line height, in font sizes
  const NOTE_PAD = 14;
  const SVGNS = 'http://www.w3.org/2000/svg';

  /* ---------------- colours: stored as names, resolved per theme ---------------- */
  const PALETTE = ['ink', 'gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink'];
  const COLORS = {
    ink:    { name: 'Ink',    light: '#1f2328', dark: '#e8e8ed', tint: ['#e9ebee', '#2c2f35'] },
    gray:   { name: 'Grey',   light: '#7c838d', dark: '#a3a9b2', tint: ['#f1f3f5', '#34373d'] },
    red:    { name: 'Red',    light: '#e03131', dark: '#ff6b6b', tint: ['#ffe3e3', '#4b2427'] },
    orange: { name: 'Orange', light: '#e8590c', dark: '#ff922b', tint: ['#ffe8cc', '#4b3121'] },
    yellow: { name: 'Yellow', light: '#d99a00', dark: '#ffd43b', tint: ['#fff3bf', '#4a4121'] },
    green:  { name: 'Green',  light: '#2f9e44', dark: '#51cf66', tint: ['#d3f9d8', '#213f29'] },
    teal:   { name: 'Teal',   light: '#0c8599', dark: '#3bc9db', tint: ['#c5f6fa', '#1d3e43'] },
    blue:   { name: 'Blue',   light: '#1c7ed6', dark: '#4dabf7', tint: ['#d0ebff', '#1f3651'] },
    violet: { name: 'Violet', light: '#7048e8', dark: '#9775fa', tint: ['#e5dbff', '#342a50'] },
    pink:   { name: 'Pink',   light: '#d6336c', dark: '#f06595', tint: ['#ffdeeb', '#4b2337'] },
  };
  const NOTES = {
    yellow: { name: 'Yellow', light: '#ffe58f', dark: '#e9cf63' },
    orange: { name: 'Orange', light: '#ffcf9e', dark: '#e3aa72' },
    pink:   { name: 'Pink',   light: '#ffc2dc', dark: '#dc94b4' },
    violet: { name: 'Violet', light: '#d7c9ff', dark: '#ab98e6' },
    blue:   { name: 'Blue',   light: '#b6dcff', dark: '#80b2e0' },
    green:  { name: 'Green',  light: '#bff0c6', dark: '#86c792' },
    gray:   { name: 'Grey',   light: '#e6e8eb', dark: '#b9bec5' },
  };
  const NOTE_TEXT = '#1f2328';
  const FONTS = {
    sans: "'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif",
    hand: "'Segoe Print', 'Bradley Hand', 'Chalkboard SE', 'Comic Sans MS', cursive",
    serif: "Georgia, 'Times New Roman', serif",
    mono: "'Cascadia Code', Consolas, 'SF Mono', Menlo, monospace",
  };
  const DEFAULT_STYLE = {
    stroke: 'ink', fill: 'none', note: 'yellow', width: 2, dash: 'solid', round: true,
    opacity: 100, fontSize: 22, font: 'sans', align: 'center', textAlign: 'left',
    path: 'straight', startHead: 'none', endHead: 'arrow', stamp: 'thumbs',
  };
  const HEADS = ['none', 'arrow', 'triangle', 'dot', 'bar'];
  const PATHS = ['straight', 'curve', 'elbow', 'smooth'];
  const STAMPS = {
    thumbs: ['\u{1F44D}', 'Thumbs up'], heart: ['\u2764\uFE0F', 'Heart'], star: ['\u2B50', 'Star'], check: ['\u2705', 'Check mark'],
    question: ['\u2753', 'Question mark'], idea: ['\u{1F4A1}', 'Idea'], party: ['\u{1F389}', 'Party'], fire: ['\u{1F525}', 'Fire'],
  };
  const EMOJI_FONT = "'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif";
  const MIND_GAP_X = 80, MIND_GAP_Y = 24;
  const VOTE_COLOR = { light: '#7048e8', dark: '#845ef7' };
  const FIND_COLOR = '#f59f00';
  const BIND_GAP = 6;          // space between a connected arrow end and the outline
  const CURVE_BEND = 0.18;     // how far a new curved arrow bows out, as a share of its length
  const ARROW_LABEL = 0.8;     // arrow labels are a little smaller than other text
  const QUICK_GAP = { sticky: 60, default: 90 };
  const DEFAULT_SIZE = { rect: [180, 110], ellipse: [160, 110], diamond: [170, 120], sticky: [180, 180], frame: [640, 420], stamp: [56, 56] };
  const TOOL_KEYS = { v: 'select', h: 'hand', p: 'pen', r: 'rect', o: 'ellipse', d: 'diamond', l: 'line', a: 'arrow', t: 'text', n: 'sticky', f: 'frame', e: 'eraser', u: 'vote', s: 'stamp' };
  const CREATION_TOOLS = new Set(['pen', 'rect', 'ellipse', 'diamond', 'line', 'arrow', 'text', 'sticky', 'frame', 'stamp', 'vote']);
  const TITLE_PX = 13;    // frame titles keep this size on screen at any zoom
  const CLIP_TAG = 'boardvelt/elements';
  const CLIP_TAGS = [CLIP_TAG, 'whiteboard/elements']; // also read copies made under the working title

  /* ---------------- DOM ---------------- */
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const app = $('#app');
  const board = $('#board');
  const world = $('#world');
  const scene = $('#scene');
  const overlay = $('#overlay');
  const gridPattern = $('#grid-dots');
  const gridDot = $('#grid-dot');
  const gridLine = $('#grid-line');
  const editor = $('#text-editor');
  const panel = $('#style-panel');
  const zoomLabel = $('#zoom-label');
  const zoomMenu = $('#zoom-menu');
  const emptyHint = $('#empty-hint');
  const saveState = $('#save-state');
  document.title = APP_NAME;
  $('#app-name').textContent = APP_NAME;
  board.setAttribute('aria-label', `${APP_NAME} canvas`);

  /* ---------------- state ---------------- */
  const S = {
    elements: [],
    cam: { x: 0, y: 0, z: 1 },
    files: {},                 // images of the open board: id -> { type, data, w, h }
    style: { ...DEFAULT_STYLE },
    snap: false,               // snap to grid
    minimap: null,             // null: shown on wide screens only
    theme: 'system',           // system, light or dark
    grid: 'dots',              // dots, lines or none
  };
  const boards = { current: null, list: [] }; // list: { id, name, created, updated }
  let selected = new Set();
  let tool = 'select';
  let editing = null;      // { id }
  let hoverId = null;
  let drag = null;         // the pointer interaction in progress
  let spaceDown = false;
  let lastPointer = null;  // last pointer position over the board, world units
  let storageOk = true;
  const touches = new Map();

  let theme = 'light';
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    theme = S.theme === 'light' || S.theme === 'dark' ? S.theme : darkQuery.matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', S.theme === 'system' ? 'light dark' : theme);
  }
  applyTheme();
  let inlineImages = false; // exports carry their pictures inside the file

  const color = t => (!t || t === 'none' ? 'none' : t[0] === '#' ? t : COLORS[t] ? COLORS[t][theme] : '#888');
  const tint = t => (!t || t === 'none' ? 'none' : t[0] === '#' ? t : COLORS[t] ? COLORS[t].tint[theme === 'dark' ? 1 : 0] : 'none');
  const noteFill = t => (t && t[0] === '#' ? t : NOTES[t] ? NOTES[t][theme] : NOTES.yellow[theme]);
  const boardColor = () => (theme === 'dark' ? '#141518' : '#fbfbf9');
  const frameFill = () => (theme === 'dark' ? '#1c1e23' : '#ffffff');
  const frameLine = () => (theme === 'dark' ? '#3a3e46' : '#d5d8de');

  /* ---------------- helpers ---------------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const r2 = n => Math.round(n * 100) / 100;
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const isPointType = t => t === 'line' || t === 'arrow' || t === 'draw';
  const isLinear = t => t === 'line' || t === 'arrow';
  const isShape = t => t === 'rect' || t === 'ellipse' || t === 'diamond';
  const hasText = t => isShape(t) || t === 'text' || t === 'sticky';
  const isFrame = t => t === 'frame';
  const isBox = t => !isPointType(t); // has x, y, w, h
  const hasLabel = t => hasText(t) || isLinear(t) || isFrame(t);
  const keepsShape = t => t === 'image' || t === 'stamp'; // resized with their proportions kept
  const votable = el => !!el && isBox(el.type) && !isFrame(el.type) && el.type !== 'stamp';
  const MIND_TYPES = new Set(['rect', 'ellipse', 'diamond', 'sticky', 'text']);
  const bindable = el => !!el && !isPointType(el.type);
  const byId = id => S.elements.find(e => e.id === id);
  const selectedEls = () => S.elements.filter(e => selected.has(e.id));
  // frames always sit behind everything else
  const layered = (list = S.elements) => [...list.filter(e => isFrame(e.type)), ...list.filter(e => !isFrame(e.type))];
  // what a frame carries: items (not frames, not locked) whose middle lies inside it. Connected lines
  // only come along when everything they connect to comes along too, so they never let go by accident.
  function frameContents(frames, moving = new Set()) {
    const fr = frames.filter(f => isFrame(f.type));
    if (!fr.length) return [];
    const inside = el => { const b = bounds(el), cx = b.x + b.w / 2, cy = b.y + b.h / 2; return fr.some(f => cx >= f.x && cx <= f.x + f.w && cy >= f.y && cy <= f.y + f.h); };
    const set = new Set(S.elements.filter(el => !isFrame(el.type) && !el.locked && !moving.has(el.id) && inside(el)).map(el => el.id));
    const all = new Set([...moving, ...set, ...fr.map(f => f.id)]);
    for (const el of S.elements) {
      if (!set.has(el.id) || !isLinear(el.type)) continue;
      if ((el.startBind && !all.has(el.startBind)) || (el.endBind && !all.has(el.endBind))) set.delete(el.id);
    }
    return S.elements.filter(el => set.has(el.id));
  }
  // the selection plus what its frames carry
  function withContents(els) {
    const ids = new Set(els.map(e => e.id));
    return [...els, ...frameContents(els, ids)];
  }
  const clone = o => JSON.parse(JSON.stringify(o));
  function rot(px, py, cx, cy, a) {
    if (!a) return [px, py];
    const c = Math.cos(a), s = Math.sin(a), dx = px - cx, dy = py - cy;
    return [cx + dx * c - dy * s, cy + dx * s + dy * c];
  }
  const center = el => ({ x: el.x + el.w / 2, y: el.y + el.h / 2 });

  function bounds(el) {
    if (isPointType(el.type)) {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const [x, y] of isLinear(el.type) ? arrowGeom(el).poly : el.pts) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); }
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }
    if (!el.angle) return { x: el.x, y: el.y, w: el.w, h: el.h };
    const c = center(el);
    const pts = [[el.x, el.y], [el.x + el.w, el.y], [el.x + el.w, el.y + el.h], [el.x, el.y + el.h]].map(([x, y]) => rot(x, y, c.x, c.y, el.angle));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  function unionBounds(list) {
    if (!list.length) return null;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const el of list) { const b = bounds(el); x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h); }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }

  /* ---------------- connectors: geometry and connected ends ---------------- */
  // the point where a ray from the element's centre towards `toward` leaves its outline, plus a gap
  function outlinePoint(el, toward, gap = BIND_GAP) {
    const c = center(el), a = el.angle || 0;
    const [lx, ly] = rot(toward.x, toward.y, c.x, c.y, -a);
    let dx = lx - c.x, dy = ly - c.y;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) dy = -1;
    const hw = Math.max(el.w / 2, 0.5), hh = Math.max(el.h / 2, 0.5);
    let t;
    if (el.type === 'ellipse') t = 1 / Math.hypot(dx / hw, dy / hh);
    else if (el.type === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    else t = Math.min(hw / Math.max(Math.abs(dx), 1e-9), hh / Math.max(Math.abs(dy), 1e-9));
    const len = Math.hypot(dx, dy);
    const [x, y] = rot(c.x + dx * t + dx / len * gap, c.y + dy * t + dy / len * gap, c.x, c.y, a);
    return [x, y];
  }
  // elbow arrows enter and leave through the middle of the side that faces the other end
  function sidePoint(el, toward, gap = BIND_GAP) {
    const c = center(el), a = el.angle || 0;
    const [lx, ly] = rot(toward.x, toward.y, c.x, c.y, -a);
    const dx = lx - c.x, dy = ly - c.y;
    const hw = el.w / 2, hh = el.h / 2;
    let px, py, dir;
    if (Math.abs(dx) / Math.max(hw, 1) >= Math.abs(dy) / Math.max(hh, 1)) { const s = Math.sign(dx || 1); px = c.x + s * (hw + gap); py = c.y; dir = [s, 0]; }
    else { const s = Math.sign(dy || 1); px = c.x; py = c.y + s * (hh + gap); dir = [0, s]; }
    const [x, y] = rot(px, py, c.x, c.y, a);
    const [ex, ey] = rot(px + dir[0], py + dir[1], c.x, c.y, a);
    return { pt: [x, y], dir: [ex - x, ey - y] };
  }
  // smooth curves (mind maps) leave and enter through the left and right sides whenever the two items do not overlap sideways
  function smoothEnd(el, other, toward) {
    if (!bindable(other) || el.angle || other.angle) return sidePoint(el, toward);
    const a = bounds(el), b = bounds(other), cy = a.y + a.h / 2;
    if (b.x >= a.x + a.w) return { pt: [a.x + a.w + BIND_GAP, cy], dir: [1, 0] };
    if (b.x + b.w <= a.x) return { pt: [a.x - BIND_GAP, cy], dir: [-1, 0] };
    return sidePoint(el, toward);
  }
  const anchorOf = (id, fallback) => { const t = id && byId(id); return bindable(t) ? center(t) : { x: fallback[0], y: fallback[1] }; };
  // a curve bows away from its chord: centre to centre for connected ends, so it keeps its shape while ends slide
  function chordOf(el) {
    const a = anchorOf(el.startBind, el.pts[0]), b = anchorOf(el.endBind, el.pts[1]);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    return { mid: [(a.x + b.x) / 2, (a.y + b.y) / 2], n: [-dy / len, dx / len] };
  }
  function curveControl(el) {
    const { mid, n } = chordOf(el);
    return [mid[0] + n[0] * el.bend * 2, mid[1] + n[1] * el.bend * 2];
  }
  // move connected ends onto their targets' outlines
  function resolveArrow(el) {
    if (!isLinear(el.type)) return;
    let s = el.startBind ? byId(el.startBind) : null, e = el.endBind ? byId(el.endBind) : null;
    if (el.startBind && !bindable(s)) { el.startBind = null; s = null; }
    if (el.endBind && !bindable(e)) { el.endBind = null; e = null; }
    if (!s && !e) return;
    const sa = anchorOf(el.startBind, el.pts[0]), ea = anchorOf(el.endBind, el.pts[1]);
    if (el.path === 'smooth') {
      if (s) el.pts[0] = smoothEnd(s, e, ea).pt;
      if (e) el.pts[1] = smoothEnd(e, s, sa).pt;
      return;
    }
    if (el.path === 'elbow') {
      if (s) el.pts[0] = sidePoint(s, ea).pt;
      if (e) el.pts[1] = sidePoint(e, sa).pt;
      return;
    }
    let ts = ea, te = sa;
    if (el.path === 'curve' && el.bend) {
      const c = curveControl(el);
      ts = te = { x: c[0], y: c[1] };
    }
    if (s) el.pts[0] = outlinePoint(s, ts);
    if (e) el.pts[1] = outlinePoint(e, te);
  }
  function syncArrows() { for (const el of S.elements) if (el.startBind || el.endBind) resolveArrow(el); }
  function elbowRoute(el) {
    const [p0, p1] = el.pts;
    const s = el.startBind && byId(el.startBind), e = el.endBind && byId(el.endBind);
    const horiz = Math.abs(p1[0] - p0[0]) >= Math.abs(p1[1] - p0[1]);
    const d0 = bindable(s) ? sidePoint(s, anchorOf(el.endBind, p1)).dir : horiz ? [1, 0] : [0, 1];
    const d1 = bindable(e) ? sidePoint(e, anchorOf(el.startBind, p0)).dir : horiz ? [1, 0] : [0, 1];
    const h0 = Math.abs(d0[0]) > Math.abs(d0[1]), h1 = Math.abs(d1[0]) > Math.abs(d1[1]);
    let pts;
    if (h0 && h1) { const mx = (p0[0] + p1[0]) / 2; pts = [p0, [mx, p0[1]], [mx, p1[1]], p1]; }
    else if (!h0 && !h1) { const my = (p0[1] + p1[1]) / 2; pts = [p0, [p0[0], my], [p1[0], my], p1]; }
    else if (h0) pts = [p0, [p1[0], p0[1]], p1];
    else pts = [p0, [p0[0], p1[1]], p1];
    return pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.5);
  }
  function polyMid(poly) {
    let total = 0;
    for (let i = 1; i < poly.length; i++) total += Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
    let half = total / 2;
    for (let i = 1; i < poly.length; i++) {
      const l = Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]);
      if (half <= l || i === poly.length - 1) { const f = l ? Math.min(1, half / l) : 0; return { x: poly[i - 1][0] + (poly[i][0] - poly[i - 1][0]) * f, y: poly[i - 1][1] + (poly[i][1] - poly[i - 1][1]) * f }; }
      half -= l;
    }
    return { x: poly[0][0], y: poly[0][1] };
  }
  // the drawn path of a line or arrow: points for hit tests, the label spot and the directions of the heads
  function arrowGeom(el) {
    const [p0, p1] = el.pts;
    if (el.path === 'curve' && el.bend) {
      const c = curveControl(el);
      const poly = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24, u = 1 - t;
        poly.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
      }
      return { kind: 'curve', poly, c, mid: { x: poly[12][0], y: poly[12][1] }, fromStart: c, fromEnd: c };
    }
    if (el.path === 'elbow') {
      const poly = elbowRoute(el);
      return { kind: 'elbow', poly, mid: polyMid(poly), fromStart: poly[1] || p1, fromEnd: poly[poly.length - 2] || p0 };
    }
    if (el.path === 'smooth') {
      // an S-curve that leaves and enters through the facing sides, as in a mind map
      const s = el.startBind && byId(el.startBind), e = el.endBind && byId(el.endBind);
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
      const horiz = Math.abs(dx) >= Math.abs(dy);
      const d0 = bindable(s) ? smoothEnd(s, e, anchorOf(el.endBind, p1)).dir : horiz ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
      const d1 = bindable(e) ? smoothEnd(e, s, anchorOf(el.startBind, p0)).dir : [-d0[0], -d0[1]];
      const k = Math.max(24, (Math.abs(d0[0]) > Math.abs(d0[1]) ? Math.abs(dx) : Math.abs(dy)) * 0.5);
      const c1 = [p0[0] + d0[0] * k, p0[1] + d0[1] * k], c2 = [p1[0] + d1[0] * k, p1[1] + d1[1] * k];
      const poly = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24, u = 1 - t;
        poly.push([u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0], u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1]]);
      }
      return { kind: 'smooth', poly, c1, c2, mid: { x: poly[12][0], y: poly[12][1] }, fromStart: c1, fromEnd: c2 };
    }
    return { kind: 'straight', poly: [p0, p1], mid: { x: (p0[0] + p1[0]) / 2, y: (p0[1] + p1[1]) / 2 }, fromStart: p1, fromEnd: p0 };
  }

  /* ---------------- text measuring and layout ---------------- */
  const mctx = document.createElement('canvas').getContext('2d');
  const fontCSS = (font, size) => `${size}px ${FONTS[font] || FONTS.sans}`;
  const metricsCache = new Map();
  function fontMetrics(font) {
    if (!metricsCache.has(font)) {
      mctx.font = fontCSS(font, 100);
      const m = mctx.measureText('Hg');
      const asc = (m.fontBoundingBoxAscent || 92) / 100, desc = (m.fontBoundingBoxDescent || 24) / 100;
      metricsCache.set(font, { asc, desc });
    }
    return metricsCache.get(font);
  }
  function measure(text, font, size) { mctx.font = fontCSS(font, size); return mctx.measureText(text).width; }
  function wrap(text, font, size, maxW) {
    mctx.font = fontCSS(font, size);
    const W = s => mctx.measureText(s).width;
    const out = [];
    for (const para of String(text ?? '').split('\n')) {
      if (!(maxW > 0)) { out.push(para); continue; }
      const tokens = para.match(/\S+\s*/g) || [''];
      let line = '';
      for (let tok of tokens) {
        if (W((line + tok).trimEnd()) <= maxW) { line += tok; continue; }
        if (line) { out.push(line.trimEnd()); line = ''; }
        while (W(tok.trimEnd()) > maxW && tok.trim().length > 1) {
          let lo = 1, hi = tok.length;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (W(tok.slice(0, mid)) <= maxW) lo = mid; else hi = mid - 1; }
          out.push(tok.slice(0, lo));
          tok = tok.slice(lo);
        }
        line = tok;
      }
      out.push(line.trimEnd());
    }
    return out;
  }
  // free text: the box follows the text
  function fitText(el) {
    const lines = String(el.text || '').split('\n');
    el.w = Math.max(el.fontSize * 0.5, ...lines.map(l => measure(l, el.font, el.fontSize)));
    el.h = lines.length * el.fontSize * LH;
  }
  // sticky notes: the largest text size that fits the note
  const noteCache = new Map();
  function noteLayout(el) {
    const key = `${el.text}|${r2(el.w)}|${r2(el.h)}|${el.font}`;
    let hit = noteCache.get(key);
    if (hit) return hit;
    const iw = el.w - 2 * NOTE_PAD, ih = el.h - 2 * NOTE_PAD;
    hit = null;
    const max = clamp(Math.floor(ih / LH), 12, 36);
    // first look for a size that keeps every word whole, then allow long words to break
    const words = String(el.text || '').split(/\s+/).filter(Boolean);
    for (const whole of [true, false]) {
      for (let s = max; s >= 12; s -= s > 24 ? 2 : 1) {
        if (whole && words.some(w => measure(w, el.font, s) > iw)) continue;
        const lines = wrap(el.text, el.font, s, iw);
        if (lines.length * s * LH <= ih) { hit = { lines, size: s }; break; }
      }
      if (hit) break;
    }
    if (!hit) hit = { lines: wrap(el.text, el.font, 12, iw), size: 12 };
    if (noteCache.size > 500) noteCache.clear();
    noteCache.set(key, hit);
    return hit;
  }
  function labelWidth(el) {
    if (el.type === 'ellipse') return el.w * 0.72;
    if (el.type === 'diamond') return el.w * 0.56;
    return el.w - 20;
  }
  // the text of an element as lines, size and the box it is centred in (world units, unrotated)
  function textLayout(el) {
    if (isLinear(el.type)) {
      const size = r2(el.fontSize * ARROW_LABEL);
      const lines = String(el.text || '').split('\n');
      const w = Math.max(size * 0.5, ...lines.map(l => measure(l, el.font, size)));
      const h = lines.length * size * LH;
      const m = arrowGeom(el).mid;
      return { lines, size, box: { x: m.x - w / 2, y: m.y - h / 2, w, h }, align: 'center', valign: 'top' };
    }
    if (el.type === 'text') return { lines: String(el.text || '').split('\n'), size: el.fontSize, box: { x: el.x, y: el.y, w: el.w, h: el.h }, align: el.align, valign: 'top' };
    if (el.type === 'sticky') {
      const { lines, size } = noteLayout(el);
      return { lines, size, box: { x: el.x + NOTE_PAD, y: el.y + NOTE_PAD, w: el.w - 2 * NOTE_PAD, h: el.h - 2 * NOTE_PAD }, align: el.align, valign: 'middle' };
    }
    const iw = labelWidth(el);
    return { lines: wrap(el.text, el.font, el.fontSize, iw), size: el.fontSize, box: { x: el.x + (el.w - iw) / 2, y: el.y, w: iw, h: el.h }, align: el.align, valign: 'middle' };
  }
  // a sticky note grows when its text no longer fits at the smallest size
  function growNote(el) {
    const { lines, size } = noteLayout(el);
    const need = lines.length * size * LH + 2 * NOTE_PAD;
    if (size === 12 && need > el.h) el.h = Math.ceil(need);
  }

  /* ---------------- rendering an element as SVG ---------------- */
  function dashArray(dash, w) {
    if (dash === 'dashed') return ` stroke-dasharray="${r2(w * 3.2 + 4)} ${r2(w * 2.4 + 5)}"`;
    if (dash === 'dotted') return ` stroke-dasharray="0 ${r2(w * 2 + 4)}"`;
    return '';
  }
  function roundedPoly(pts, r) {
    const n = pts.length;
    let d = '';
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      const rr = Math.min(r, la / 2, lb / 2);
      const p1 = [p[0] + (a[0] - p[0]) * rr / la, p[1] + (a[1] - p[1]) * rr / la];
      const p2 = [p[0] + (b[0] - p[0]) * rr / lb, p[1] + (b[1] - p[1]) * rr / lb];
      d += `${i ? 'L' : 'M'}${r2(p1[0])} ${r2(p1[1])} Q${r2(p[0])} ${r2(p[1])} ${r2(p2[0])} ${r2(p2[1])} `;
    }
    return `${d}Z`;
  }
  function smoothPath(pts) {
    const f = p => `${r2(p[0])} ${r2(p[1])}`;
    if (pts.length === 1) return `M${f(pts[0])} l0.01 0`;
    if (pts.length === 2) return `M${f(pts[0])} L${f(pts[1])}`;
    let d = `M${f(pts[0])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const m = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
      d += ` Q${f(pts[i])} ${f(m)}`;
    }
    return `${d} L${f(pts[pts.length - 1])}`;
  }
  const headLen = w => Math.max(11, w * 3 + 8);
  function headSVG(kind, tip, from, w, col) {
    if (!kind || kind === 'none') return '';
    const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
    const len = headLen(w);
    const at = (l, da) => [r2(tip[0] - l * Math.cos(ang + da)), r2(tip[1] - l * Math.sin(ang + da))];
    const T = `${r2(tip[0])} ${r2(tip[1])}`;
    const sw = `stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
    if (kind === 'arrow') return `<path d="M${at(len, -0.46).join(' ')} L${T} L${at(len, 0.46).join(' ')}" fill="none" ${sw}/>`;
    if (kind === 'triangle') return `<path d="M${at(len, -0.42).join(' ')} L${T} L${at(len, 0.42).join(' ')} Z" fill="${col}" ${sw}/>`;
    if (kind === 'dot') { const r = r2(Math.max(4, w * 1.6 + 2)); const c = at(r, 0); return `<circle cx="${c[0]}" cy="${c[1]}" r="${r}" fill="${col}" stroke="none"/>`; }
    if (kind === 'bar') { const l = len * 0.6; return `<path d="M${at(l, -Math.PI / 2).join(' ')} L${at(l, Math.PI / 2).join(' ')}" fill="none" ${sw}/>`; }
    return '';
  }
  // pull a path end back a little under solid heads, so their tips stay sharp
  function trimEnd(tip, from, kind, w) {
    const back = kind === 'triangle' ? headLen(w) * 0.7 : kind === 'dot' ? Math.max(4, w * 1.6 + 2) : 0;
    if (!back) return tip;
    const l = Math.hypot(tip[0] - from[0], tip[1] - from[1]) || 1;
    const k = Math.min(back, l * 0.45) / l;
    return [tip[0] + (from[0] - tip[0]) * k, tip[1] + (from[1] - tip[1]) * k];
  }
  function linearSVG(el, stroke, common) {
    const w = el.width || 2;
    const g = arrowGeom(el);
    const poly = g.poly.map(p => [...p]);
    const n = poly.length;
    let d;
    if (g.kind === 'curve') {
      const a = trimEnd(el.pts[0], g.c, el.startHead, w), b = trimEnd(el.pts[1], g.c, el.endHead, w);
      d = `M${r2(a[0])} ${r2(a[1])} Q${r2(g.c[0])} ${r2(g.c[1])} ${r2(b[0])} ${r2(b[1])}`;
    } else if (g.kind === 'smooth') {
      const a = trimEnd(el.pts[0], g.c1, el.startHead, w), b = trimEnd(el.pts[1], g.c2, el.endHead, w);
      d = `M${r2(a[0])} ${r2(a[1])} C${r2(g.c1[0])} ${r2(g.c1[1])} ${r2(g.c2[0])} ${r2(g.c2[1])} ${r2(b[0])} ${r2(b[1])}`;
    } else {
      poly[0] = trimEnd(poly[0], poly[1], el.startHead, w);
      poly[n - 1] = trimEnd(poly[n - 1], poly[n - 2], el.endHead, w);
      if (g.kind === 'elbow' && n > 2) {
        // rounded corners
        d = `M${r2(poly[0][0])} ${r2(poly[0][1])}`;
        for (let i = 1; i < n - 1; i++) {
          const p = poly[i], a = poly[i - 1], b = poly[i + 1];
          const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
          const r = Math.min(14, la / 2, lb / 2);
          const q1 = [p[0] + (a[0] - p[0]) * r / la, p[1] + (a[1] - p[1]) * r / la];
          const q2 = [p[0] + (b[0] - p[0]) * r / lb, p[1] + (b[1] - p[1]) * r / lb];
          d += ` L${r2(q1[0])} ${r2(q1[1])} Q${r2(p[0])} ${r2(p[1])} ${r2(q2[0])} ${r2(q2[1])}`;
        }
        d += ` L${r2(poly[n - 1][0])} ${r2(poly[n - 1][1])}`;
      } else d = `M${poly.map(p => `${r2(p[0])} ${r2(p[1])}`).join(' L')}`;
    }
    let out = `<path d="${d}" fill="none" ${common}/>`;
    out += headSVG(el.startHead, el.pts[0], g.fromStart, w, stroke);
    out += headSVG(el.endHead, el.pts[1], g.fromEnd, w, stroke);
    return out;
  }
  function textSVG(lay, font, fill) {
    const { lines, size, box, align, valign } = lay;
    if (!lines.some(l => l.length)) return '';
    const lh = size * LH;
    const top = valign === 'middle' ? box.y + (box.h - lines.length * lh) / 2 : box.y;
    const m = fontMetrics(font);
    const base = (lh - (m.asc + m.desc) * size) / 2 + m.asc * size;
    const ax = align === 'left' ? box.x : align === 'right' ? box.x + box.w : box.x + box.w / 2;
    const anchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
    const spans = lines.map((l, i) => `<tspan x="${r2(ax)}" y="${r2(top + i * lh + base)}">${esc(l)}</tspan>`).join('');
    return `<text font-family="${FONTS[font] || FONTS.sans}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" xml:space="preserve">${spans}</text>`;
  }
  function elementSVG(el) {
    const w = el.width || 2;
    const stroke = color(el.stroke);
    const common = `stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${dashArray(el.dash, w)}`;
    let body = '';
    switch (el.type) {
      case 'rect': {
        const rx = el.round ? r2(Math.min(16, el.w / 4, el.h / 4)) : 0;
        body = `<rect x="${r2(el.x)}" y="${r2(el.y)}" width="${r2(el.w)}" height="${r2(el.h)}" rx="${rx}" fill="${tint(el.fill)}" ${common}/>`;
        break;
      }
      case 'ellipse':
        body = `<ellipse cx="${r2(el.x + el.w / 2)}" cy="${r2(el.y + el.h / 2)}" rx="${r2(el.w / 2)}" ry="${r2(el.h / 2)}" fill="${tint(el.fill)}" ${common}/>`;
        break;
      case 'diamond': {
        const c = center(el);
        const pts = [[c.x, el.y], [el.x + el.w, c.y], [c.x, el.y + el.h], [el.x, c.y]];
        const d = el.round ? roundedPoly(pts, Math.min(el.w, el.h) * 0.12) : `M${pts.map(p => `${r2(p[0])} ${r2(p[1])}`).join(' L')} Z`;
        body = `<path d="${d}" fill="${tint(el.fill)}" ${common}/>`;
        break;
      }
      case 'line':
      case 'arrow':
        body = linearSVG(el, stroke, common);
        break;
      case 'draw':
        body = `<path d="${smoothPath(el.pts)}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
        break;
      case 'sticky':
        body = `<rect x="${r2(el.x)}" y="${r2(el.y)}" width="${r2(el.w)}" height="${r2(el.h)}" rx="4" fill="${noteFill(el.note)}" filter="url(#note-shadow)"/>`;
        break;
      case 'frame':
        // the title is drawn on the overlay, so it stays readable at any zoom
        body = `<rect x="${r2(el.x)}" y="${r2(el.y)}" width="${r2(el.w)}" height="${r2(el.h)}" rx="10" fill="${el.fill && el.fill !== 'none' ? tint(el.fill) : frameFill()}" stroke="${frameLine()}" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
        break;
      case 'image': {
        const url = inlineImages ? S.files[el.fileId]?.data : fileURL(el.fileId);
        body = url
          ? `<image href="${url}" x="${r2(el.x)}" y="${r2(el.y)}" width="${r2(el.w)}" height="${r2(el.h)}" preserveAspectRatio="none"/>`
          : `<rect x="${r2(el.x)}" y="${r2(el.y)}" width="${r2(el.w)}" height="${r2(el.h)}" fill="${tint('gray')}" stroke="${color('gray')}" stroke-dasharray="6 5"/>`;
        break;
      }
      case 'stamp': {
        const c = center(el);
        body = `<text x="${r2(c.x)}" y="${r2(c.y)}" font-family="${EMOJI_FONT}" font-size="${r2(Math.min(el.w, el.h) * 0.84)}" text-anchor="middle" dominant-baseline="central">${(STAMPS[el.stamp] || STAMPS.thumbs)[0]}</text>`;
        break;
      }
      default:
        break;
    }
    if (hasLabel(el.type) && !isFrame(el.type) && el.text && !(editing && editing.id === el.id)) {
      const lay = textLayout(el);
      if (isLinear(el.type) && el.text.trim()) {
        // a label on a line gets a patch of board colour behind it, so the line does not cross the words
        const b = lay.box;
        body += `<rect x="${r2(b.x - 7)}" y="${r2(b.y - 3)}" width="${r2(b.w + 14)}" height="${r2(b.h + 6)}" rx="6" fill="${boardColor()}"/>`;
      }
      body += textSVG(lay, el.font, el.type === 'sticky' ? NOTE_TEXT : stroke);
    }
    const c = isPointType(el.type) ? null : center(el);
    const tf = el.angle && c ? ` transform="rotate(${r2(el.angle * 180 / Math.PI)} ${r2(c.x)} ${r2(c.y)})"` : '';
    const op = el.opacity < 100 ? ` opacity="${el.opacity / 100}"` : '';
    return `<g${tf}${op}>${body}</g>`;
  }

  /* ---------------- render loop ---------------- */
  const nodes = new Map();
  let raf = 0, sceneDirty = true;
  function render(sceneToo = true) {
    if (sceneToo) sceneDirty = true;
    if (!raf) raf = requestAnimationFrame(draw);
  }
  function draw() {
    raf = 0;
    const { x, y, z } = S.cam;
    world.setAttribute('transform', `matrix(${z} 0 0 ${z} ${r2(-x * z)} ${r2(-y * z)})`);
    let g = GRID * z;
    while (g < 14) g *= 2;
    gridPattern.setAttribute('width', g);
    gridPattern.setAttribute('height', g);
    gridPattern.setAttribute('x', r2((((-x * z) % g) + g) % g - g / 2));
    gridPattern.setAttribute('y', r2((((-y * z) % g) + g) % g - g / 2));
    gridDot.setAttribute('cx', g / 2);
    gridDot.setAttribute('cy', g / 2);
    const lines = S.grid === 'lines';
    gridDot.setAttribute('r', lines ? 0 : clamp(z * 1.1, 0.7, 1.4));
    gridLine.setAttribute('d', lines ? `M0 ${r2(g / 2)}H${r2(g)}M${r2(g / 2)} 0V${r2(g)}` : '');
    if (sceneDirty) { drawScene(); sceneDirty = false; }
    drawOverlay();
    if (editing) positionEditor();
    zoomLabel.textContent = `${Math.round(z * 100)}%`;
    emptyHint.hidden = S.elements.length > 0 || !!editing;
    drawMinimap();
  }
  function drawScene() {
    const ids = new Set();
    let cursor = scene.firstChild;
    const erasing = drag && drag.mode === 'erase' ? drag.hits : null;
    for (const el of layered()) {
      ids.add(el.id);
      let n = nodes.get(el.id);
      if (!n) {
        const g = document.createElementNS(SVGNS, 'g');
        g.dataset.id = el.id;
        n = { g, html: '' };
        nodes.set(el.id, n);
      }
      const html = elementSVG(el);
      if (html !== n.html) { n.g.innerHTML = html; n.html = html; }
      n.g.classList.toggle('erasing', !!(erasing && erasing.has(el.id)));
      if (n.g !== cursor) scene.insertBefore(n.g, cursor);
      else cursor = cursor.nextSibling;
    }
    for (const [id, n] of nodes) if (!ids.has(id)) { n.g.remove(); nodes.delete(id); }
    board.setAttribute('aria-label', `${APP_NAME} canvas, ${S.elements.length} item${S.elements.length === 1 ? '' : 's'}`);
  }

  /* ---------------- camera ---------------- */
  const toScreen = (wx, wy) => [(wx - S.cam.x) * S.cam.z, (wy - S.cam.y) * S.cam.z];
  function toWorld(e) {
    const r = board.getBoundingClientRect();
    return { x: S.cam.x + (e.clientX - r.left) / S.cam.z, y: S.cam.y + (e.clientY - r.top) / S.cam.z };
  }
  function screenPoint(e) { const r = board.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function setZoom(z, sx, sy) {
    z = clamp(z, MIN_Z, MAX_Z);
    const wx = S.cam.x + sx / S.cam.z, wy = S.cam.y + sy / S.cam.z;
    S.cam = { x: wx - sx / z, y: wy - sy / z, z };
    scheduleSave();
    render(false);
  }
  let camAnim = null;
  function animateCamera(to, ms = 320) {
    const from = { ...S.cam };
    const t0 = performance.now();
    if (camAnim) cancelAnimationFrame(camAnim);
    const step = () => {
      const p = clamp((performance.now() - t0) / ms, 0, 1);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      // interpolate the zoom in log space so it feels even
      const z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * e);
      const vw = board.clientWidth, vh = board.clientHeight;
      const cfx = from.x + vw / 2 / from.z, cfy = from.y + vh / 2 / from.z;
      const ctx = to.x + vw / 2 / to.z, cty = to.y + vh / 2 / to.z;
      const cx = cfx + (ctx - cfx) * e, cy = cfy + (cty - cfy) * e;
      S.cam = { x: cx - vw / 2 / z, y: cy - vh / 2 / z, z };
      render(false);
      camAnim = p < 1 ? requestAnimationFrame(step) : null;
      if (p >= 1) { S.cam = { ...to }; scheduleSave(); }
    };
    camAnim = requestAnimationFrame(step);
  }
  function zoomBy(f) {
    const vw = board.clientWidth, vh = board.clientHeight;
    const z = clamp(S.cam.z * f, MIN_Z, MAX_Z);
    const cx = S.cam.x + vw / 2 / S.cam.z, cy = S.cam.y + vh / 2 / S.cam.z;
    animateCamera({ x: cx - vw / 2 / z, y: cy - vh / 2 / z, z }, 220);
  }
  function zoomStep(dir) {
    const steps = [0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
    const z = S.cam.z;
    const next = dir > 0 ? steps.find(s => s > z + 0.001) ?? MAX_Z : [...steps].reverse().find(s => s < z - 0.001) ?? MIN_Z;
    zoomBy(next / z);
  }
  function zoomToFit(list = S.elements) {
    const b = unionBounds(list);
    const vw = board.clientWidth, vh = board.clientHeight;
    if (!b) { animateCamera({ x: -vw / 2, y: -vh / 2, z: 1 }); return; }
    const phone = vw <= 640;
    const padX = phone ? 28 : 90, padTop = phone ? 70 : 84, padBottom = phone ? 90 : 80;
    const z = clamp(Math.min((vw - 2 * padX) / Math.max(b.w, 1), (vh - padTop - padBottom) / Math.max(b.h, 1)), MIN_Z, 2);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const midY = padTop + (vh - padTop - padBottom) / 2;
    animateCamera({ x: cx - vw / 2 / z, y: cy - midY / z, z });
  }

  /* ---------------- hit testing ---------------- */
  function distToSeg(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p.x - a[0]) * dx + (p.y - a[1]) * dy) / l2 : 0;
    t = clamp(t, 0, 1);
    return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
  }
  function distToPolyline(p, pts) {
    if (pts.length === 1) return Math.hypot(p.x - pts[0][0], p.y - pts[0][1]);
    let d = Infinity;
    for (let i = 1; i < pts.length; i++) d = Math.min(d, distToSeg(p, pts[i - 1], pts[i]));
    return d;
  }
  function toLocal(el, p) {
    if (!el.angle) return p;
    const c = center(el);
    const [x, y] = rot(p.x, p.y, c.x, c.y, -el.angle);
    return { x, y };
  }
  function shapeDistance(el, q) {
    // < 0 inside, > 0 outside, roughly in world units
    const cx = el.x + el.w / 2, cy = el.y + el.h / 2;
    if (el.type === 'ellipse') {
      const rx = Math.max(el.w / 2, 0.5), ry = Math.max(el.h / 2, 0.5);
      return (Math.hypot((q.x - cx) / rx, (q.y - cy) / ry) - 1) * Math.min(rx, ry);
    }
    if (el.type === 'diamond') {
      const hw = Math.max(el.w / 2, 0.5), hh = Math.max(el.h / 2, 0.5);
      return (Math.abs(q.x - cx) / hw + Math.abs(q.y - cy) / hh - 1) * (hw * hh) / Math.hypot(hw, hh);
    }
    const dx = Math.abs(q.x - cx) - el.w / 2, dy = Math.abs(q.y - cy) - el.h / 2;
    return dx > 0 || dy > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) : Math.max(dx, dy);
  }
  // a hit on something visible: a stroke, a filled shape, text or a note
  function hitSolid(el, p, t) {
    if (isLinear(el.type)) {
      if (distToPolyline(p, arrowGeom(el).poly) <= t + (el.width || 2) / 2) return true;
      if (el.text && el.text.trim()) {
        const b = textLayout(el).box;
        return p.x >= b.x - 7 && p.x <= b.x + b.w + 7 && p.y >= b.y - 3 && p.y <= b.y + b.h + 3;
      }
      return false;
    }
    if (isPointType(el.type)) return distToPolyline(p, el.pts) <= t + (el.width || 2) / 2;
    const q = toLocal(el, p);
    if (q.x < el.x - t || q.x > el.x + el.w + t || q.y < el.y - t || q.y > el.y + el.h + t) return false;
    if (el.type === 'text' || el.type === 'sticky' || el.type === 'image' || el.type === 'stamp') return true;
    // a frame is picked by its edge or its title, so a drag inside it can still select what it holds
    if (isFrame(el.type)) return Math.abs(shapeDistance(el, q)) <= t;
    const d = shapeDistance(el, q);
    const filled = (el.fill && el.fill !== 'none') || (el.text && el.text.trim());
    return Math.abs(d) <= t + (el.width || 2) / 2 || (filled && d <= 0);
  }
  function hitInside(el, p) {
    if (!isShape(el.type)) return false;
    return shapeDistance(el, toLocal(el, p)) <= 0;
  }
  function hitTest(p, tol = 7) {
    const t = tol / S.cam.z;
    const title = frameTitleAt(toScreen(p.x, p.y));
    if (title) return title;
    const list = layered();
    for (let i = list.length - 1; i >= 0; i--) if (hitSolid(list[i], p, t)) return list[i];
    for (let i = list.length - 1; i >= 0; i--) if (hitInside(list[i], p)) return list[i];
    return null;
  }
  // frame titles: screen units, just above the frame's top-left corner
  function frameTitleBox(f) {
    const [sx, sy] = toScreen(f.x, f.y);
    const fw = f.w * S.cam.z;
    if (fw < 36) return null;
    const w = Math.min(fw, measure(f.text || 'Frame', 'sans', TITLE_PX) + 8);
    return { x: sx, y: sy - TITLE_PX - 9, w, h: TITLE_PX + 7 };
  }
  function fitTitle(text, maxW) {
    if (measure(text, 'sans', TITLE_PX) <= maxW) return text;
    let s = text;
    while (s.length > 1 && measure(`${s}…`, 'sans', TITLE_PX) > maxW) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  }
  function frameTitleAt([sx, sy]) {
    const frames = S.elements.filter(e => isFrame(e.type));
    for (let i = frames.length - 1; i >= 0; i--) {
      const b = frameTitleBox(frames[i]);
      if (b && sx >= b.x - 2 && sx <= b.x + b.w + 2 && sy >= b.y - 2 && sy <= b.y + b.h + 2) return frames[i];
    }
    return null;
  }

  /* ---------------- selection frame and handles (screen units) ---------------- */
  function selectionFrame() {
    const els = selectedEls();
    if (!els.length) return null;
    if (els.length === 1 && (els[0].type === 'line' || els[0].type === 'arrow')) return { kind: 'points', el: els[0] };
    if (els.length === 1 && !isPointType(els[0].type)) {
      const el = els[0];
      return { kind: 'box', x: el.x, y: el.y, w: el.w, h: el.h, angle: el.angle || 0, single: el };
    }
    return { kind: 'box', ...unionBounds(els), angle: 0, multi: els.length > 1 };
  }
  const anyLocked = () => selectedEls().some(el => el.locked);
  function handlesOf(fr) {
    if (!fr || anyLocked()) return [];
    if (fr.kind === 'points') {
      const out = fr.el.pts.map((p, i) => { const [sx, sy] = toScreen(p[0], p[1]); return { id: `p${i}`, i, sx, sy }; });
      if (fr.el.path !== 'elbow' && fr.el.path !== 'smooth') {
        // the middle handle bends the line into a curve
        const g = arrowGeom(fr.el);
        const [sx, sy] = toScreen(g.mid.x, g.mid.y);
        const [ax, ay] = toScreen(...fr.el.pts[0]), [bx, by] = toScreen(...fr.el.pts[1]);
        if (Math.hypot(bx - ax, by - ay) > 40) out.push({ id: 'mid', sx, sy });
      }
      return out;
    }
    const z = S.cam.z;
    const cx = fr.x + fr.w / 2, cy = fr.y + fr.h / 2;
    const sw = fr.w * z, sh = fr.h * z;
    const out = [];
    // text and pictures keep their proportions, so they only get corner handles
    const cornersOnly = fr.single && (fr.single.type === 'text' || keepsShape(fr.single.type));
    for (const [id, hx, hy] of [['nw', -1, -1], ['n', 0, -1], ['ne', 1, -1], ['e', 1, 0], ['se', 1, 1], ['s', 0, 1], ['sw', -1, 1], ['w', -1, 0]]) {
      const edge = !hx || !hy;
      if (edge && (cornersOnly || (hx === 0 ? sw < 44 : sh < 44))) continue;
      const [wx, wy] = rot(cx + hx * fr.w / 2, cy + hy * fr.h / 2, cx, cy, fr.angle);
      const [sx, sy] = toScreen(wx, wy);
      out.push({ id, hx, hy, sx, sy });
    }
    // the rotate handle sits off the top-right corner, leaving the top edge free for quick connect; frames stay upright
    if (!selectedEls().some(el => isFrame(el.type))) {
      const [rx, ry] = rot(fr.x + fr.w + 16 / z, fr.y - 16 / z, cx, cy, fr.angle);
      const [sx, sy] = toScreen(rx, ry);
      out.push({ id: 'rot', sx, sy });
    }
    return out;
  }
  // quick connect: + buttons beside a single selected shape or note
  function quickButtons() {
    if (drag || editing || tool !== 'select' || selected.size !== 1) return [];
    const el = selectedEls()[0];
    if (!el || el.locked || !(isShape(el.type) || el.type === 'sticky')) return [];
    const z = S.cam.z;
    if (el.w * z < 24 || el.h * z < 24) return [];
    const c = center(el), off = 30 / z;
    return [['right', 1, 0], ['down', 0, 1], ['left', -1, 0], ['up', 0, -1]].map(([dir, dx, dy]) => {
      const [wx, wy] = rot(c.x + dx * (el.w / 2 + off), c.y + dy * (el.h / 2 + off), c.x, c.y, el.angle || 0);
      const [sx, sy] = toScreen(wx, wy);
      return { id: 'quick', dir, dx, dy, sx, sy };
    });
  }
  function quickAt(sp, touch) {
    const r = touch ? 16 : 12;
    return quickButtons().find(q => Math.hypot(sp.x - q.sx, sp.y - q.sy) <= r) || null;
  }
  function handleAt(sp, touch) {
    if (editing) return null;
    const r = touch ? 16 : 9;
    for (const h of handlesOf(selectionFrame())) if (Math.hypot(sp.x - h.sx, sp.y - h.sy) <= r) return h;
    return null;
  }
  const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', rot: 'grab' };

  function outlinePath(el, pad = 0) {
    const z = S.cam.z;
    if (isPointType(el.type)) {
      if (el.type === 'draw') {
        const b = bounds(el);
        return rectPath(b.x - pad / z, b.y - pad / z, b.w + 2 * pad / z, b.h + 2 * pad / z, 0);
      }
      return `M${el.pts.map(p => toScreen(p[0], p[1]).map(r2).join(' ')).join(' L')}`;
    }
    return rectPath(el.x - pad / z, el.y - pad / z, el.w + 2 * pad / z, el.h + 2 * pad / z, el.angle || 0);
  }
  function rectPath(x, y, w, h, angle) {
    const cx = x + w / 2, cy = y + h / 2;
    const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => toScreen(...rot(px, py, cx, cy, angle)));
    return `M${pts.map(p => `${r2(p[0])} ${r2(p[1])}`).join(' L')} Z`;
  }
  function drawOverlay() {
    let h = '';
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#0e8f84';
    const panelColor = theme === 'dark' ? '#1f2126' : '#ffffff';
    const muted = theme === 'dark' ? '#a0a5b0' : '#687080';
    for (const f of S.elements) {
      if (!isFrame(f.type) || (editing && editing.id === f.id)) continue;
      const b = frameTitleBox(f);
      if (!b || b.x > board.clientWidth || b.y > board.clientHeight || b.x + b.w < 0 || b.y + b.h < 0) continue;
      const active = selected.has(f.id) || hoverId === f.id;
      h += `<text x="${r2(b.x + 1)}" y="${r2(b.y + TITLE_PX + 1)}" font-family="${FONTS.sans}" font-size="${TITLE_PX}" font-weight="600" fill="${active ? acc : muted}"${f.opacity < 100 ? ` opacity="${f.opacity / 100}"` : ''}>${esc(fitTitle(f.text || 'Frame', b.w - 4))}</text>`;
    }
    // search results: all of them lightly, the current one strongly
    if (!findBar.hidden && find.hits.length) {
      find.hits.forEach((id, i) => {
        const el = byId(id);
        if (!el) return;
        const cur = i === find.i;
        const pad = cur ? 7 : 5, lb = isLinear(el.type) ? textLayout(el).box : null;
        const d = lb ? rectPath(lb.x - pad / S.cam.z, lb.y - pad / S.cam.z, lb.w + 2 * pad / S.cam.z, lb.h + 2 * pad / S.cam.z, 0) : outlinePath(el, pad);
        h += `<path d="${d}" fill="${cur ? FIND_COLOR : 'none'}" fill-opacity=".12" stroke="${FIND_COLOR}" stroke-width="${cur ? 3 : 1.5}" stroke-opacity="${cur ? 1 : 0.75}"/>`;
      });
    }
    // vote badges on the top-right corner, the same size at any zoom
    const vw = board.clientWidth, vh = board.clientHeight;
    for (const el of S.elements) {
      if (!el.votes) continue;
      const b = bounds(el);
      const [sx, sy] = toScreen(b.x + b.w, b.y);
      if (sx < -20 || sy < -20 || sx > vw + 20 || sy > vh + 20) continue;
      const label = el.votes > 99 ? '99+' : String(el.votes), r = label.length > 1 ? 13 + (label.length - 2) * 3 : 12;
      h += `<g${el.opacity < 100 ? ` opacity="${Math.max(0.5, el.opacity / 100)}"` : ''}><circle cx="${r2(sx - 2)}" cy="${r2(sy + 2)}" r="${r}" fill="${VOTE_COLOR[theme]}" stroke="${panelColor}" stroke-width="2"/><text x="${r2(sx - 2)}" y="${r2(sy + 2.5)}" font-family="${FONTS.sans}" font-size="12.5" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="central">${label}</text></g>`;
    }
    // presenting: no selection or handles, only the laser trail
    if (pres) { overlay.innerHTML = h + laserSVG(); return; }
    if (hoverId && !selected.has(hoverId) && !drag && (tool === 'select' || tool === 'vote') && !editing) {
      const el = byId(hoverId);
      if (el) h += `<path d="${outlinePath(el, 2)}" fill="none" stroke="${acc}" stroke-opacity=".55" stroke-width="1.5"/>`;
    }
    const fr = selectionFrame();
    const moving = drag && (drag.mode === 'move' || drag.mode === 'marquee') && drag.moved;
    if (fr && !(editing && fr.kind !== 'box')) {
      if (fr.kind === 'points') {
        h += `<path d="M${arrowGeom(fr.el).poly.map(p => toScreen(p[0], p[1]).map(r2).join(' ')).join(' L')}" fill="none" stroke="${acc}" stroke-opacity=".3" stroke-width="${(fr.el.width || 2) * S.cam.z + 6}" stroke-linecap="round" stroke-linejoin="round"/>`;
      } else {
        if (fr.multi) for (const el of selectedEls()) h += `<path d="${outlinePath(el, 1)}" fill="none" stroke="${acc}" stroke-opacity=".5" stroke-width="1"/>`;
        h += `<path d="${rectPath(fr.x, fr.y, fr.w, fr.h, fr.angle)}" fill="none" stroke="${acc}" stroke-width="1.5"${anyLocked() ? ' stroke-dasharray="5 4"' : ''}/>`;
      }
      if (!moving && !editing) {
        for (const hd of handlesOf(fr)) {
          if (hd.id === 'rot') {
            h += `<circle cx="${r2(hd.sx)}" cy="${r2(hd.sy)}" r="6" fill="${panelColor}" stroke="${acc}" stroke-width="1.5"/><path d="M${r2(hd.sx - 2.6)} ${r2(hd.sy + 1.6)} a3 3 0 1 1 3.6 1" fill="none" stroke="${acc}" stroke-width="1.2" stroke-linecap="round"/>`;
          } else if (hd.id === 'mid') {
            h += `<circle cx="${r2(hd.sx)}" cy="${r2(hd.sy)}" r="5" fill="${acc}" stroke="${panelColor}" stroke-width="2"/>`;
          } else if (fr.kind === 'points') {
            const bound = hd.i === 0 ? fr.el.startBind : fr.el.endBind;
            h += `<circle cx="${r2(hd.sx)}" cy="${r2(hd.sy)}" r="6" fill="${bound ? acc : panelColor}" stroke="${bound ? panelColor : acc}" stroke-width="2"/>`;
          } else {
            h += `<rect x="${r2(hd.sx - 4.5)}" y="${r2(hd.sy - 4.5)}" width="9" height="9" rx="2.5" fill="${panelColor}" stroke="${acc}" stroke-width="1.5"/>`;
          }
        }
        for (const q of quickButtons()) {
          h += `<g class="quick"><circle cx="${r2(q.sx)}" cy="${r2(q.sy)}" r="10" fill="${panelColor}" stroke="${acc}" stroke-width="1.5"/><path d="M${r2(q.sx - 4.5)} ${r2(q.sy)}h9M${r2(q.sx)} ${r2(q.sy - 4.5)}v9" stroke="${acc}" stroke-width="1.8" stroke-linecap="round"/></g>`;
        }
        if (anyLocked() && fr.kind === 'box') {
          const [lx, ly] = toScreen(fr.x + fr.w, fr.y);
          h += `<g transform="translate(${r2(lx + 6)} ${r2(ly - 22)})"><rect width="18" height="18" rx="5" fill="${acc}"/><rect x="5" y="8.2" width="8" height="6" rx="1.3" fill="${panelColor}"/><path d="M6.6 8.4V6.6a2.4 2.4 0 0 1 4.8 0v1.8" fill="none" stroke="${panelColor}" stroke-width="1.4"/></g>`;
        }
      }
    }
    if (drag && drag.bindHover) {
      const t = byId(drag.bindHover);
      if (t) h += `<path d="${outlinePath(t, 4)}" fill="${acc}" fill-opacity=".06" stroke="${acc}" stroke-width="2"/>`;
    }
    if (drag && drag.guides) {
      for (const g of drag.guides) {
        const [x1, y1] = toScreen(g[0], g[1]), [x2, y2] = toScreen(g[2], g[3]);
        h += `<path d="M${r2(x1)} ${r2(y1)} L${r2(x2)} ${r2(y2)}" stroke="#e8467c" stroke-width="1" stroke-dasharray="4 3"/>`;
      }
    }
    if (drag && drag.mode === 'marquee' && drag.moved) {
      const [x1, y1] = toScreen(drag.start.x, drag.start.y), [x2, y2] = toScreen(drag.cur.x, drag.cur.y);
      h += `<rect x="${r2(Math.min(x1, x2))}" y="${r2(Math.min(y1, y2))}" width="${r2(Math.abs(x2 - x1))}" height="${r2(Math.abs(y2 - y1))}" fill="${acc}" fill-opacity=".08" stroke="${acc}" stroke-width="1"/>`;
    }
    if (drag && drag.mode === 'erase' && drag.trail.length > 1) {
      const pts = drag.trail.map(p => toScreen(p.x, p.y).map(r2).join(' ')).join(' L');
      h += `<path d="M${pts}" fill="none" stroke="${theme === 'dark' ? '#fff' : '#000'}" stroke-opacity=".18" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    overlay.innerHTML = h;
  }

  /* ---------------- history ---------------- */
  const undoStack = [], redoStack = [];
  let pending = null;
  const snap = () => JSON.stringify(S.elements);
  function begin() { if (pending == null) pending = snap(); }
  function commit() {
    if (pending == null) return;
    const now = snap();
    if (now !== pending) {
      undoStack.push(pending);
      if (undoStack.length > 200) undoStack.shift();
      redoStack.length = 0;
      touchBoard();
      scheduleSave();
    }
    pending = null;
    updateHistoryButtons();
  }
  function rollback() {
    if (pending == null) return;
    S.elements = JSON.parse(pending);
    pending = null;
  }
  function change(fn) {
    begin();
    fn();
    syncArrows();
    commit();
    if (editing) begin();
    render();
    updatePanel();
  }
  function restore(json) {
    S.elements = JSON.parse(json);
    selected = new Set([...selected].filter(id => byId(id)));
    hoverId = null;
    touchBoard();
    scheduleSave();
    render();
    updatePanel();
    updateHistoryButtons();
  }
  function undo() {
    if (editing) finishEdit();
    if (drag) return;
    if (!undoStack.length) return;
    redoStack.push(snap());
    restore(undoStack.pop());
  }
  function redo() {
    if (editing) finishEdit();
    if (drag) return;
    if (!redoStack.length) return;
    undoStack.push(snap());
    restore(redoStack.pop());
  }
  function updateHistoryButtons() {
    $('#undo').disabled = !undoStack.length;
    $('#redo').disabled = !redoStack.length;
  }

  /* ---------------- saving ---------------- */
  let saveTimer = 0;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = 0; save(); }, 350);
  }
  // a save still waiting when the page is closed or hidden happens right away
  function flushSave() { if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; save(); } }
  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  const currentMeta = () => boards.list.find(b => b.id === boards.current);
  function touchBoard() { const m = currentMeta(); if (m) m.updated = Date.now(); }
  const writeIndex = () => localStorage.setItem(INDEX_KEY, JSON.stringify({
    v: 2, current: boards.current, boards: boards.list, style: S.style, settings: { snap: S.snap, minimap: S.minimap, timer: timerState(), theme: S.theme, grid: S.grid },
  }));
  // images still needed: on the board, or in its undo and redo history
  function usedFiles(boardOnly) {
    const ids = new Set(S.elements.filter(e => e.type === 'image').map(e => e.fileId));
    if (!boardOnly) for (const json of [...undoStack, ...redoStack, pending || '']) for (const m of json.matchAll(/"fileId":"([^"]+)"/g)) ids.add(m[1]);
    return [...ids].filter(id => S.files[id]).sort();
  }
  let savedFilesSig = '';
  function writeFiles(ids) {
    if (ids.length) localStorage.setItem(filesKey(boards.current), JSON.stringify(Object.fromEntries(ids.map(id => [id, S.files[id]]))));
    else localStorage.removeItem(filesKey(boards.current));
    return `${boards.current}:${ids.join(',')}`;
  }
  function save() {
    let filesChanged = false;
    try {
      localStorage.setItem(boardKey(boards.current), JSON.stringify({ elements: S.elements, cam: S.cam }));
      const used = usedFiles();
      const sig = `${boards.current}:${used.join(',')}`;
      if (sig !== savedFilesSig) {
        filesChanged = true;
        try { savedFilesSig = writeFiles(used); } catch (err) {
          // short of room: pictures kept only for undo are left out, those on the board come first
          const now = usedFiles(true);
          if (now.length === used.length) throw err;
          savedFilesSig = writeFiles(now);
        }
      }
      writeIndex();
      if (!storageOk) toast('Saved again on this device');
      storageOk = true;
      saveState.textContent = 'Saved on this device';
      saveState.classList.remove('bad');
      return true;
    } catch {
      if (filesChanged) toast('This device\'s storage for the board is full, so the new image is not saved yet. It stays on the board while this page is open. Delete images or boards you no longer need to make room.', null, null, 9000);
      else if (storageOk) toast('Could not save: this browser\'s storage is full or blocked. Your board stays open until you close it.');
      storageOk = false;
      saveState.textContent = 'Not saved';
      saveState.classList.add('bad');
      return false;
    }
  }
  function readJSON(key) {
    const raw = localStorage.getItem(key);
    if (raw == null) return null;
    try { return JSON.parse(raw); } catch {
      // keep unreadable data aside instead of overwriting it
      try { localStorage.setItem(`${key}.unreadable`, raw); } catch { /* ignore */ }
      return null;
    }
  }
  const num = (v, d) => (Number.isFinite(+v) ? +v : d);
  const TYPES = new Set(['rect', 'ellipse', 'diamond', 'line', 'arrow', 'draw', 'text', 'sticky', 'frame', 'image', 'stamp']);
  function sanitize(raw) {
    if (!raw || typeof raw !== 'object' || !TYPES.has(raw.type)) return null;
    const el = {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 40) : uid(),
      type: raw.type,
      stroke: typeof raw.stroke === 'string' ? raw.stroke.slice(0, 20) : DEFAULT_STYLE.stroke,
      fill: typeof raw.fill === 'string' ? raw.fill.slice(0, 20) : 'none',
      note: typeof raw.note === 'string' ? raw.note.slice(0, 20) : DEFAULT_STYLE.note,
      width: clamp(num(raw.width, 2), 0.5, 40),
      dash: ['solid', 'dashed', 'dotted'].includes(raw.dash) ? raw.dash : 'solid',
      round: raw.round !== false,
      opacity: clamp(num(raw.opacity, 100), 5, 100),
      font: FONTS[raw.font] ? raw.font : 'sans',
      fontSize: clamp(num(raw.fontSize, 22), 4, 400),
      align: ['left', 'center', 'right'].includes(raw.align) ? raw.align : 'center',
      text: typeof raw.text === 'string' ? raw.text.slice(0, 20000) : '',
      angle: num(raw.angle, 0),
      group: typeof raw.group === 'string' && raw.group ? raw.group.slice(0, 40) : null,
      locked: raw.locked === true,
    };
    if (isPointType(el.type)) {
      const pts = Array.isArray(raw.pts) ? raw.pts.filter(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map(p => [+p[0], +p[1]]) : [];
      if (!pts.length || (el.type !== 'draw' && pts.length < 2)) return null;
      el.pts = pts.slice(0, 5000);
      el.angle = 0;
      if (isLinear(el.type)) {
        // lines and arrows from the first version have two points and no heads stored
        el.pts = [el.pts[0], el.pts[el.pts.length - 1]];
        el.path = PATHS.includes(raw.path) ? raw.path : 'straight';
        el.bend = num(raw.bend, 0);
        el.startHead = HEADS.includes(raw.startHead) ? raw.startHead : 'none';
        el.endHead = HEADS.includes(raw.endHead) ? raw.endHead : el.type === 'arrow' ? 'arrow' : 'none';
        el.startBind = typeof raw.startBind === 'string' ? raw.startBind : null;
        el.endBind = typeof raw.endBind === 'string' ? raw.endBind : null;
      }
    } else {
      el.x = num(raw.x, 0); el.y = num(raw.y, 0);
      el.w = Math.max(1, num(raw.w, 100)); el.h = Math.max(1, num(raw.h, 60));
      if (el.type === 'text') fitText(el);
      if (el.type === 'frame') { el.angle = 0; el.text = el.text.slice(0, 200); }
      if (el.type === 'image') {
        if (typeof raw.fileId !== 'string' || !raw.fileId) return null;
        el.fileId = raw.fileId.slice(0, 60);
      }
      if (el.type === 'stamp') { el.stamp = STAMPS[raw.stamp] ? raw.stamp : 'thumbs'; el.text = ''; }
      const votes = Math.round(clamp(num(raw.votes, 0), 0, 999));
      if (votes > 0 && votable(el)) el.votes = votes;
    }
    return el;
  }
  function cleanElements(list) {
    const els = Array.isArray(list) ? list.map(sanitize).filter(Boolean) : [];
    const seen = new Set();
    return els.filter(e => (seen.has(e.id) ? false : seen.add(e.id)));
  }
  function cleanCam(c) {
    return c && [c.x, c.y, c.z].every(Number.isFinite) ? { x: c.x, y: c.y, z: clamp(c.z, MIN_Z, MAX_Z) } : null;
  }
  function cleanFiles(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [id, f] of Object.entries(raw)) {
      if (f && typeof f.data === 'string' && /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/.test(f.data)) {
        out[id] = { type: f.type || f.data.slice(5, f.data.indexOf(';')), data: f.data, w: num(f.w, 0), h: num(f.h, 0) };
      }
    }
    return out;
  }
  const newBoardMeta = name => ({ id: uid(), name, created: Date.now(), updated: Date.now() });
  function load() {
    let index = null, old = null;
    try {
      index = readJSON(INDEX_KEY);
      if (!index) {
        // the first version kept one board under its own key: it becomes the first board in the list
        old = readJSON(OLD_KEY);
        const meta = newBoardMeta('My board');
        boards.list = [meta];
        boards.current = meta.id;
        if (old) {
          if (old.style) index = { style: old.style, settings: old.settings };
          localStorage.setItem(boardKey(meta.id), JSON.stringify({ elements: old.board?.elements || [], cam: old.board?.cam || null }));
          writeIndex();
          localStorage.removeItem(OLD_KEY); // only once the board is safely in its new place
          old = null;
        }
      } else {
        boards.list = (Array.isArray(index.boards) ? index.boards : [])
          .filter(b => b && typeof b.id === 'string')
          .map(b => ({ id: b.id.slice(0, 40), name: String(b.name || 'Untitled board').slice(0, 80), created: num(b.created, Date.now()), updated: num(b.updated, Date.now()) }));
        if (!boards.list.length) boards.list = [newBoardMeta('My board')];
        boards.current = boards.list.some(b => b.id === index.current) ? index.current : boards.list[0].id;
      }
    } catch {
      storageOk = false;
      if (!boards.list.length) { const meta = newBoardMeta('My board'); boards.list = [meta]; boards.current = meta.id; }
    }
    if (index?.style && typeof index.style === 'object') {
      for (const k of Object.keys(DEFAULT_STYLE)) if (typeof index.style[k] === typeof DEFAULT_STYLE[k]) S.style[k] = index.style[k];
      if (!STAMPS[S.style.stamp]) S.style.stamp = DEFAULT_STYLE.stamp;
      if (!PATHS.includes(S.style.path)) S.style.path = DEFAULT_STYLE.path;
    }
    loadTimer(index?.settings?.timer);
    S.snap = index?.settings?.snap === true;
    S.minimap = typeof index?.settings?.minimap === 'boolean' ? index.settings.minimap : null;
    S.theme = ['light', 'dark'].includes(index?.settings?.theme) ? index.settings.theme : 'system';
    S.grid = ['lines', 'none'].includes(index?.settings?.grid) ? index.settings.grid : 'dots';
    applyTheme();
    openBoard(boards.current);
    if (old) {
      // the move failed (storage full): still show the old board, the old key stays as it was
      S.elements = cleanElements(old.board?.elements);
      S.cam = cleanCam(old.board?.cam) || S.cam;
      syncArrows();
    }
  }
  // put a board on screen: its items, camera, images and its own undo history
  const histories = new Map();
  function openBoard(id) {
    let data = null;
    try { data = readJSON(boardKey(id)); } catch { storageOk = false; }
    S.elements = cleanElements(data?.elements);
    S.cam = cleanCam(data?.cam) || { x: -board.clientWidth / 2, y: -board.clientHeight / 2, z: 1 };
    let files = null;
    try { files = readJSON(filesKey(id)); } catch { /* shown as missing images */ }
    S.files = cleanFiles(files);
    boards.current = id;
    // what is stored right now; the next save leaves out pictures no longer used
    savedFilesSig = `${id}:${Object.keys(S.files).sort().join(',')}`;
    const h = histories.get(id) || { undo: [], redo: [] };
    undoStack.length = 0; undoStack.push(...h.undo);
    redoStack.length = 0; redoStack.push(...h.redo);
    pending = null;
    selected = new Set();
    hoverId = null;
    syncArrows();
    if (storageOk) saveState.textContent = 'Saved on this device';
  }

  /* ---------------- creating and changing elements ---------------- */
  function newEl(type, props) {
    const st = S.style;
    const el = {
      id: uid(), type, angle: 0,
      stroke: st.stroke, fill: isShape(type) ? st.fill : 'none', note: st.note,
      width: st.width, dash: type === 'draw' ? 'solid' : st.dash, round: st.round, opacity: st.opacity,
      font: st.font, fontSize: st.fontSize, align: type === 'text' ? st.textAlign : st.align, text: '',
      group: null, locked: false,
      ...(isLinear(type) ? {
        path: st.path, bend: 0, startBind: null, endBind: null,
        startHead: type === 'arrow' ? st.startHead : 'none', endHead: type === 'arrow' ? st.endHead : 'none',
      } : {}),
      ...props,
    };
    return el;
  }
  function moveEl(el, o, dx, dy) {
    if (isPointType(el.type)) el.pts = o.pts.map(p => [p[0] + dx, p[1] + dy]);
    else { el.x = o.x + dx; el.y = o.y + dy; }
  }
  // copies get new ids; connections and groups inside the copied set point to the copies,
  // connections to anything outside the set are let go
  function cloneSet(list, dx = 0, dy = 0) {
    const ids = new Map(list.map(el => [el.id, uid()]));
    const groups = new Map();
    return list.map(el => {
      const c = clone(el);
      c.id = ids.get(el.id);
      moveEl(c, clone(el), dx, dy);
      if (c.group) { if (!groups.has(c.group)) groups.set(c.group, uid()); c.group = groups.get(c.group); }
      if (isLinear(c.type)) {
        c.startBind = c.startBind && ids.has(c.startBind) ? ids.get(c.startBind) : null;
        c.endBind = c.endBind && ids.has(c.endBind) ? ids.get(c.endBind) : null;
      }
      c.locked = false;
      return c;
    });
  }
  function insertElements(list, at) {
    if (!list.length) return;
    const b = unionBounds(list);
    let dx = 24, dy = 24;
    if (at) { dx = at.x - (b.x + b.w / 2); dy = at.y - (b.y + b.h / 2); }
    const copies = cloneSet(list, dx, dy);
    change(() => { S.elements.push(...copies); });
    selected = new Set(copies.map(c => c.id));
    setTool('select', true);
    render();
    updatePanel();
  }
  function deleteSelected() {
    if (!selected.size) return;
    // a frame goes together with what it holds
    const gone = new Set(withContents(selectedEls().filter(e => !e.locked)).map(e => e.id));
    if (!gone.size) { toast('Locked items stay put. Unlock them first.'); return; }
    const n = gone.size;
    change(() => { S.elements = S.elements.filter(e => !gone.has(e.id)); });
    for (const id of gone) selected.delete(id);
    updatePanel();
    toast(`Deleted ${n} item${n === 1 ? '' : 's'}`, 'Undo', undo);
  }
  function duplicateSelected() {
    const els = selectedEls();
    if (!els.length) return;
    const all = withContents(els);
    if (!els.some(e => isFrame(e.type))) { insertElements(all); return; }
    // a copied frame goes next to the original, so the two never share their contents
    const b = unionBounds(all);
    insertElements(all, { x: b.x + b.w * 1.5 + 40, y: b.y + b.h / 2 });
  }
  // an arrow moved without its target lets go of that target
  function releaseUnmovedTargets(moving) {
    for (const el of S.elements) {
      if (!isLinear(el.type) || !moving.has(el.id)) continue;
      if (el.startBind && !moving.has(el.startBind)) el.startBind = null;
      if (el.endBind && !moving.has(el.endBind)) el.endBind = null;
    }
  }
  function nudge(dx, dy) {
    const sel = selectedEls().filter(el => !el.locked);
    if (!sel.length) return;
    const els = withContents(sel);
    change(() => {
      releaseUnmovedTargets(new Set(els.map(e => e.id)));
      for (const el of els) moveEl(el, clone(el), dx, dy);
    });
  }
  function nextFrameName() {
    const used = new Set(S.elements.filter(e => isFrame(e.type)).map(e => e.text));
    let n = 1;
    while (used.has(`Frame ${n}`)) n++;
    return `Frame ${n}`;
  }
  function withGroups(ids) {
    const groups = new Set(S.elements.filter(e => ids.has(e.id) && e.group).map(e => e.group));
    if (!groups.size) return ids;
    const out = new Set(ids);
    for (const e of S.elements) if (e.group && groups.has(e.group)) out.add(e.id);
    return out;
  }

  /* ---------------- arrange: align, distribute, layers, groups, lock ---------------- */
  // groups move as one unit
  function units() {
    const map = new Map();
    for (const el of selectedEls()) {
      const key = el.group || el.id;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(el);
    }
    return [...map.values()].map(els => ({ els, b: unionBounds(els) }));
  }
  // a frame in a unit takes what it holds along; worked out for all units before anything moves
  function withRiders(us) {
    for (const u of us) u.riders = frameContents(u.els, selected);
    releaseUnmovedTargets(new Set(us.flatMap(u => [...u.els, ...u.riders]).map(e => e.id)));
    return us;
  }
  function shiftUnit(u, dx, dy) { for (const el of [...u.els, ...(u.riders || [])]) moveEl(el, clone(el), dx, dy); }
  function align(how) {
    const us = units();
    if (us.length < 2 || anyLocked()) return;
    const B = unionBounds(selectedEls());
    change(() => {
      withRiders(us);
      for (const u of us) {
        const b = u.b;
        const dx = how === 'left' ? B.x - b.x : how === 'center' ? B.x + B.w / 2 - (b.x + b.w / 2) : how === 'right' ? B.x + B.w - (b.x + b.w) : 0;
        const dy = how === 'top' ? B.y - b.y : how === 'middle' ? B.y + B.h / 2 - (b.y + b.h / 2) : how === 'bottom' ? B.y + B.h - (b.y + b.h) : 0;
        shiftUnit(u, dx, dy);
      }
    });
  }
  function distribute(axis) {
    const us = units();
    if (us.length < 3 || anyLocked()) return;
    const k = axis === 'h' ? 'x' : 'y', size = axis === 'h' ? 'w' : 'h';
    us.sort((a, b) => a.b[k] + a.b[size] / 2 - (b.b[k] + b.b[size] / 2));
    const first = us[0].b, last = us[us.length - 1].b;
    const span = last[k] + last[size] - first[k];
    const gap = (span - us.reduce((s, u) => s + u.b[size], 0)) / (us.length - 1);
    change(() => {
      withRiders(us);
      let pos = first[k];
      for (const u of us) {
        const d = pos - u.b[k];
        shiftUnit(u, axis === 'h' ? d : 0, axis === 'h' ? 0 : d);
        pos += u.b[size] + gap;
      }
    });
  }
  function reorder(how) {
    if (!selected.size) return;
    change(() => {
      const els = S.elements;
      const isSel = e => selected.has(e.id);
      if (how === 'front') S.elements = [...els.filter(e => !isSel(e)), ...els.filter(isSel)];
      else if (how === 'back') S.elements = [...els.filter(isSel), ...els.filter(e => !isSel(e))];
      else if (how === 'forward') {
        for (let i = els.length - 2; i >= 0; i--) if (isSel(els[i]) && !isSel(els[i + 1])) [els[i], els[i + 1]] = [els[i + 1], els[i]];
      } else {
        for (let i = 1; i < els.length; i++) if (isSel(els[i]) && !isSel(els[i - 1])) [els[i], els[i - 1]] = [els[i - 1], els[i]];
      }
    });
  }
  function groupSelection() {
    if (selected.size < 2) return;
    const gid = uid();
    change(() => { for (const el of selectedEls()) el.group = gid; });
    toast(`Grouped ${selected.size} items`);
  }
  function ungroupSelection() {
    if (!selectedEls().some(e => e.group)) return;
    change(() => { for (const el of selectedEls()) el.group = null; });
    toast('Ungrouped');
  }
  function toggleLock() {
    if (!selected.size) return;
    const lock = !anyLocked();
    change(() => { for (const el of selectedEls()) el.locked = lock; });
    toast(lock ? 'Locked: these items can no longer be moved or erased' : 'Unlocked');
  }
  function showSnap() {
    $('#snap-toggle').setAttribute('aria-pressed', String(S.snap));
    $('#snap-item').setAttribute('aria-checked', String(S.snap));
  }
  function setSnap(on) {
    S.snap = on;
    showSnap();
    scheduleSave();
    toast(on ? 'Snap to grid on' : 'Snap to grid off');
  }
  const snapV = v => Math.round(v / GRID) * GRID;

  // smart guides: line up the moving box with edges and centres of nearby items
  function guideSnap(box, exclude) {
    const tol = 6 / S.cam.z;
    const vw = board.clientWidth / S.cam.z, vh = board.clientHeight / S.cam.z;
    const view = { x: S.cam.x - 100, y: S.cam.y - 100, w: vw + 200, h: vh + 200 };
    let bx = null, by = null;
    const xs = [box.x, box.x + box.w / 2, box.x + box.w], ys = [box.y, box.y + box.h / 2, box.y + box.h];
    for (const el of S.elements) {
      if (exclude.has(el.id) || isPointType(el.type)) continue;
      const b = bounds(el);
      if (b.x > view.x + view.w || b.x + b.w < view.x || b.y > view.y + view.h || b.y + b.h < view.y) continue;
      const cx = [b.x, b.x + b.w / 2, b.x + b.w], cy = [b.y, b.y + b.h / 2, b.y + b.h];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const dx = cx[j] - xs[i];
        if (Math.abs(dx) < tol && (!bx || Math.abs(dx) < Math.abs(bx.d) - 1e-9)) bx = { d: dx, v: cx[j], b };
        const dy = cy[j] - ys[i];
        if (Math.abs(dy) < tol && (!by || Math.abs(dy) < Math.abs(by.d) - 1e-9)) by = { d: dy, v: cy[j], b };
      }
    }
    const dx = bx ? bx.d : 0, dy = by ? by.d : 0;
    const guides = [];
    const nb = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
    if (bx) guides.push([bx.v, Math.min(nb.y, bx.b.y) - 8, bx.v, Math.max(nb.y + nb.h, bx.b.y + bx.b.h) + 8]);
    if (by) guides.push([Math.min(nb.x, by.b.x) - 8, by.v, Math.max(nb.x + nb.w, by.b.x + by.b.w) + 8, by.v]);
    return { dx, dy, guides };
  }

  /* ---------------- quick connect ---------------- */
  function quickConnect(q) {
    const src = selectedEls()[0];
    if (!src) return;
    const gap = QUICK_GAP[src.type] || QUICK_GAP.default;
    const copy = clone(src);
    copy.id = uid();
    copy.text = '';
    copy.group = null;
    copy.locked = false;
    const stepX = q.dx * (src.w + gap), stepY = q.dy * (src.h + gap);
    const a = src.angle || 0;
    let [ox, oy] = rot(stepX, stepY, 0, 0, a);
    copy.x = src.x + ox; copy.y = src.y + oy;
    // a second click on the same side stacks the next copy beside the first one
    const sideStep = q.dx ? src.h + gap * 0.5 : src.w + gap * 0.5;
    for (let i = 0; i < 8; i++) {
      const b = bounds(copy);
      const clash = S.elements.some(el => !isPointType(el.type) && !isFrame(el.type) && (() => { const o = bounds(el); return o.x < b.x + b.w && o.x + o.w > b.x && o.y < b.y + b.h && o.y + o.h > b.y; })());
      if (!clash) break;
      const k = (i % 2 ? -1 : 1) * Math.ceil((i + 1) / 2);
      const [sx, sy] = rot(q.dx ? 0 : k * sideStep, q.dx ? k * sideStep : 0, 0, 0, a);
      copy.x = src.x + ox + sx; copy.y = src.y + oy + sy;
    }
    begin();
    S.elements.push(copy);
    const arrow = newEl('arrow', { pts: [[0, 0], [1, 1]], path: S.style.path === 'elbow' || S.style.path === 'smooth' ? S.style.path : 'straight', startBind: src.id, endBind: copy.id, startHead: 'none', endHead: S.style.endHead === 'none' ? 'arrow' : S.style.endHead, text: '' });
    S.elements.push(arrow);
    resolveArrow(arrow);
    selected = new Set([copy.id]);
    startEdit(copy); // the new item and its text become one undo step
  }

  /* ---------------- mind map: Tab adds a connected idea, Shift + Tab a sibling ---------------- */
  let mindLine = null; // the connection made with the idea being typed
  const boxesOverlap = (a, b, gap = 0) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
  function mindParentOf(el) {
    const into = S.elements.filter(e => isLinear(e.type) && e.endBind === el.id && e.startBind && byId(e.startBind));
    const link = into.find(e => e.path === 'smooth') || into[0];
    return link ? byId(link.startBind) : null;
  }
  function mindChildrenOf(el) {
    const cx = el.x + el.w / 2;
    return S.elements.filter(e => isLinear(e.type) && e.startBind === el.id && e.endBind)
      .map(e => byId(e.endBind)).filter(c => c && isBox(c.type) && c.x + c.w / 2 > cx);
  }
  function mindAdd(src, sibling) {
    if (!src || src.locked || !MIND_TYPES.has(src.type) || src.angle) return false;
    const parent = sibling ? mindParentOf(src) : src;
    const node = clone(src);
    Object.assign(node, { id: uid(), text: '', group: null, locked: false, angle: 0 });
    delete node.votes;
    if (node.type === 'text') { node.w = Math.max(src.w, 120); }
    let x, y;
    if (!sibling) {
      const kids = mindChildrenOf(src);
      x = src.x + src.w + MIND_GAP_X;
      y = kids.length ? Math.max(...kids.map(k => k.y + k.h)) + MIND_GAP_Y : src.y + src.h / 2 - node.h / 2;
    } else {
      x = src.x;
      y = src.y + src.h + MIND_GAP_Y;
    }
    // never on top of another item: move down past whatever is in the way
    const others = S.elements.filter(e => isBox(e.type) && !isFrame(e.type));
    for (let i = 0; i < 200; i++) {
      const box = { x, y, w: node.w, h: node.h };
      const hit = others.find(o => boxesOverlap(box, bounds(o), MIND_GAP_Y / 2 - 1));
      if (!hit) break;
      const hb = bounds(hit);
      y = hb.y + hb.h + MIND_GAP_Y;
    }
    node.x = x; node.y = y;
    begin();
    S.elements.push(node);
    if (parent) {
      const line = newEl('line', { pts: [[0, 0], [1, 1]], path: 'smooth', startBind: parent.id, endBind: node.id, startHead: 'none', endHead: 'none', text: '', width: 2, dash: 'solid', opacity: 100 });
      if (parent.type === 'sticky' || parent.type === 'text') line.stroke = 'gray';
      else line.stroke = parent.stroke;
      // the line sits behind the items it connects
      S.elements.splice(Math.max(0, S.elements.indexOf(parent)), 0, line);
      resolveArrow(line);
    }
    mindLine = parent ? { node: node.id, line: S.elements.find(e => e.endBind === node.id)?.id } : null;
    selected = new Set([node.id]);
    setTool('select', true);
    const vw = board.clientWidth, vh = board.clientHeight, [sx, sy] = toScreen(node.x, node.y);
    if (sx < 0 || sy < 0 || sx + node.w * S.cam.z > vw || sy + node.h * S.cam.z > vh) {
      animateCamera({ ...S.cam, x: node.x + node.w / 2 - vw / 2 / S.cam.z, y: node.y + node.h / 2 - vh / 2 / S.cam.z });
    }
    startEdit(node); // the new idea and its text become one undo step
    announce(sibling ? 'Added an idea below' : 'Added a connected idea');
    return true;
  }

  /* ---------------- votes ---------------- */
  const shortText = el => { const t = String(el.text || '').replace(/\s+/g, ' ').trim(); return t ? `“${t.length > 40 ? `${t.slice(0, 39)}…` : t}”` : (el.type === 'sticky' ? 'the note' : el.type === 'image' ? 'the picture' : 'the item'); };
  function vote(el, delta) {
    if (!votable(el)) return;
    if (el.locked) { toast('Locked items stay put. Unlock them first.'); return; }
    const n = Math.max(0, (el.votes || 0) + delta);
    if (n === (el.votes || 0)) return;
    change(() => { if (n) el.votes = n; else delete el.votes; });
    announce(`${shortText(el)} has ${n} vote${n === 1 ? '' : 's'}`);
    updatePanel();
  }
  const voteScope = () => (selected.size ? selectedEls() : S.elements).filter(votable);
  function clearVotes() {
    const els = voteScope().filter(e => e.votes > 0 && !e.locked);
    if (!els.length) { toast('There are no votes to clear'); return; }
    const n = els.reduce((s, e) => s + e.votes, 0);
    change(() => { for (const e of els) delete e.votes; });
    toast(`Cleared ${n} vote${n === 1 ? '' : 's'}`, 'Undo', undo);
    updatePanel();
  }
  function sortByVotes() {
    const els = voteScope().filter(e => e.votes > 0 && !e.locked);
    if (!els.length) { toast('Nothing has votes yet'); return; }
    const order = [...els].sort((a, b) => b.votes - a.votes || bounds(a).y - bounds(b).y || bounds(a).x - bounds(b).x);
    const ids = new Set(order.map(e => e.id));
    const rest = S.elements.filter(e => !ids.has(e.id));
    const all = rest.length ? unionBounds(rest) : null;
    const top = unionBounds(order);
    const x0 = all ? all.x + all.w + 160 : top.x;
    change(() => {
      // arrows bound to the voted items follow them (change() re-routes them)
      let y = top.y;
      for (const el of order) {
        const b = bounds(el);
        moveEl(el, clone(el), x0 - b.x, y - b.y);
        y += b.h + MIND_GAP_Y;
      }
    });
    selected = new Set(order.map(e => e.id));
    zoomToFit(order);
    toast(`Sorted ${order.length} item${order.length === 1 ? '' : 's'} by votes`, 'Undo', undo);
    updatePanel();
  }

  /* ---------------- tidy up ---------------- */
  // the pieces to arrange: items inside a selected frame travel with it instead of taking a cell of their own
  function tidyUnits() {
    const us = units().filter(u => u.els.some(e => !isLinear(e.type)));
    const inner = new Set(frameContents(us.flatMap(u => u.els)).map(e => e.id));
    return us.filter(u => !u.els.every(e => inner.has(e.id)));
  }
  function tidyUp() {
    const us = tidyUnits();
    if (us.length < 2 || anyLocked()) return;
    // reading order: rows from top to bottom, left to right inside a row
    const hs = us.map(u => u.b.h).sort((a, b) => a - b), medH = hs[hs.length >> 1];
    const byY = [...us].sort((a, b) => (a.b.y + a.b.h / 2) - (b.b.y + b.b.h / 2));
    const rows = [];
    for (const u of byY) {
      const cy = u.b.y + u.b.h / 2, row = rows[rows.length - 1];
      if (row && cy - row.cy <= medH * 0.5) row.items.push(u); else rows.push({ cy, items: [u] });
    }
    const ordered = rows.flatMap(r => r.items.sort((a, b) => a.b.x - b.b.x));
    const n = ordered.length, box = unionBounds(ordered.flatMap(u => u.els));
    const cellW = Math.max(...ordered.map(u => u.b.w)), cellH = Math.max(...ordered.map(u => u.b.h));
    const spread = (box.w / Math.max(box.h, 1)) / (cellW / Math.max(cellH, 1));
    const cols = rows.length === 1 ? n : clamp(Math.round(Math.sqrt(n * spread)), 1, n);
    const gap = MIND_GAP_Y;
    change(() => {
      const own = new Set(ordered.flatMap(u => u.els.map(e => e.id)));
      for (const u of ordered) u.riders = frameContents(u.els, own);
      releaseUnmovedTargets(new Set(ordered.flatMap(u => [...u.els, ...u.riders]).map(e => e.id)));
      ordered.forEach((u, i) => {
        const cx = box.x + (i % cols) * (cellW + gap) + cellW / 2, cy = box.y + Math.floor(i / cols) * (cellH + gap) + cellH / 2;
        shiftUnit(u, cx - (u.b.x + u.b.w / 2), cy - (u.b.y + u.b.h / 2));
      });
      syncArrows();
    });
    toast(`Tidied ${n} items into ${Math.ceil(n / cols)} row${Math.ceil(n / cols) === 1 ? '' : 's'}`);
  }

  /* ---------------- clipboard ---------------- */
  let clip = null, clipFiles = {};
  let pasteHandled = false;
  function takeFiles(files) {
    const clean = cleanFiles(files);
    for (const [id, f] of Object.entries(clean)) if (!S.files[id]) S.files[id] = f;
  }
  function copySelection(cut) {
    const els = withContents(selectedEls());
    if (!els.length) return;
    clip = clone(els);
    // pictures travel with the copy, so they can be pasted on another board
    clipFiles = Object.fromEntries(els.filter(e => e.type === 'image' && S.files[e.fileId]).map(e => [e.fileId, S.files[e.fileId]]));
    const text = JSON.stringify({ type: CLIP_TAG, elements: clip, files: clipFiles });
    try { navigator.clipboard?.writeText(text)?.catch(() => {}); } catch { /* the board keeps its own copy */ }
    if (cut) deleteSelected();
    else toast(`Copied ${els.length} item${els.length === 1 ? '' : 's'}`);
  }
  function pasteText(text) {
    const at = lastPointer || viewCenter();
    if (text) {
      try {
        const data = JSON.parse(text);
        if (data && CLIP_TAGS.includes(data.type) && Array.isArray(data.elements)) {
          takeFiles(data.files);
          const els = data.elements.map(sanitize).filter(Boolean);
          if (els.length) { insertElements(els, at); return; }
        }
      } catch { /* not ours: plain text */ }
      if (text.trim()) {
        const el = newEl('text', { x: at.x, y: at.y, text: text.slice(0, 20000), align: 'left' });
        fitText(el);
        el.x -= el.w / 2; el.y -= el.h / 2;
        insertElements([el], at);
        return;
      }
    }
    if (clip) { takeFiles(clipFiles); insertElements(clip, at); }
  }
  function viewCenter() { return { x: S.cam.x + board.clientWidth / 2 / S.cam.z, y: S.cam.y + board.clientHeight / 2 / S.cam.z }; }

  /* ---------------- text editing ---------------- */
  function startEdit(el) {
    if (editing) finishEdit();
    if (!hasLabel(el.type)) return;
    begin();
    editing = { id: el.id };
    selected = new Set([el.id]);
    editor.hidden = false;
    editor.value = el.text || '';
    editor.classList.toggle('wrap', el.type !== 'text' && !isLinear(el.type) && !isFrame(el.type));
    positionEditor();
    try { editor.focus({ preventScroll: true }); } catch { /* ignore */ }
    if (isFrame(el.type)) editor.select(); // typing replaces the old title
    else editor.setSelectionRange(editor.value.length, editor.value.length);
    render();
    updatePanel();
  }
  function positionEditor() {
    const el = editing && byId(editing.id);
    if (!el) return;
    const z = S.cam.z;
    const st0 = editor.style;
    st0.background = ''; st0.borderRadius = ''; st0.fontWeight = '';
    if (isFrame(el.type)) {
      // frame titles are edited where they are shown, at their fixed screen size
      const [sx, sy] = toScreen(el.x, el.y);
      st0.font = `600 ${TITLE_PX}px ${FONTS.sans}`;
      st0.lineHeight = `${TITLE_PX + 6}px`;
      st0.color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      st0.textAlign = 'left';
      st0.left = `${sx}px`;
      st0.top = `${sy - TITLE_PX - 10}px`;
      st0.width = `${Math.max(140, measure(editor.value || ' ', 'sans', TITLE_PX) * 1.1 + 24)}px`;
      st0.height = `${TITLE_PX + 6}px`;
      st0.paddingTop = '0px';
      st0.transform = '';
      return;
    }
    const lay = textLayout(el);
    const size = lay.size * z;
    const st = editor.style;
    st.font = fontCSS(el.font, size);
    st.lineHeight = `${lay.size * LH * z}px`;
    st.color = el.type === 'sticky' ? NOTE_TEXT : color(el.stroke);
    st.textAlign = el.align;
    if (el.type === 'text') {
      const [sx, sy] = toScreen(el.x, el.y);
      st.left = `${sx}px`;
      st.top = `${sy}px`;
      st.width = `${(el.w + el.fontSize) * z}px`;
      st.height = `${el.h * z}px`;
      st.paddingTop = '0px';
      st.transformOrigin = `${el.w * z / 2}px ${el.h * z / 2}px`;
    } else if (isLinear(el.type)) {
      const b = lay.box;
      const w = (b.w + lay.size) * z;
      const [mx, my] = toScreen(b.x + b.w / 2, b.y);
      st.left = `${mx - w / 2}px`;
      st.top = `${my}px`;
      st.width = `${w}px`;
      st.height = `${b.h * z}px`;
      st.paddingTop = '0px';
      st.transformOrigin = '50% 50%';
      st.background = boardColor();
      st.borderRadius = '6px';
    } else {
      const b = lay.box;
      const [sx, sy] = toScreen(b.x, b.y);
      st.left = `${sx}px`;
      st.top = `${sy}px`;
      st.width = `${b.w * z}px`;
      st.height = `${b.h * z}px`;
      const textH = Math.max(1, lay.lines.length) * lay.size * LH;
      st.paddingTop = `${Math.max(0, (b.h - textH) / 2) * z}px`;
      st.transformOrigin = '50% 50%';
    }
    st.transform = el.angle ? `rotate(${el.angle}rad)` : '';
  }
  function finishEdit() {
    if (!editing) return;
    const el = byId(editing.id);
    editing = null;
    editor.hidden = true;
    if (document.activeElement === editor) editor.blur();
    if (el) {
      el.text = editor.value.replace(/\s+$/, '');
      if (isFrame(el.type)) el.text = el.text.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Frame';
      if (el.type === 'text') {
        if (!el.text.trim()) {
          // an empty new mind map idea takes its fresh connection with it
          const line = mindLine && mindLine.node === el.id ? mindLine.line : null;
          S.elements = S.elements.filter(e => e !== el && e.id !== line);
          selected.delete(el.id);
        } else fitText(el);
      }
    }
    mindLine = null;
    commit();
    render();
    updatePanel();
    try { board.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  editor.addEventListener('input', () => {
    const el = editing && byId(editing.id);
    if (!el) return;
    el.text = editor.value;
    if (el.type === 'text') fitText(el);
    if (el.type === 'sticky') growNote(el);
    positionEditor();
    render();
  });
  editor.addEventListener('keydown', e => {
    e.stopPropagation();
    const single = editing && isFrame(byId(editing.id)?.type); // frame titles are one line
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || single))) { e.preventDefault(); finishEdit(); return; }
    if (e.key === 'Tab' && editing && !e.ctrlKey && !e.altKey && !e.metaKey) {
      // keep typing a mind map: Tab adds a connected idea, Shift + Tab a sibling
      const el = byId(editing.id);
      if (el && MIND_TYPES.has(el.type)) {
        e.preventDefault();
        const id = el.id;
        finishEdit();
        const src = byId(id);
        if (src) mindAdd(src, e.shiftKey);
      }
    }
  });
  editor.addEventListener('blur', () => { if (editing) finishEdit(); });
  function addTextAt(p) {
    begin();
    const el = newEl('text', { x: p.x, y: p.y, text: '' });
    fitText(el);
    el.y -= el.h / 2;
    S.elements.push(el);
    setTool('select', true);
    startEdit(el);
  }

  /* ---------------- tools ---------------- */
  function setTool(t, keepSelection) {
    if (editing && t !== tool) finishEdit();
    tool = t;
    app.className = `tool-${t}`;
    board.style.cursor = '';
    for (const b of $$('.tool[data-tool]')) b.setAttribute('aria-pressed', String(b.dataset.tool === t));
    if (!keepSelection && CREATION_TOOLS.has(t)) selected.clear();
    if (t === 'eraser') selected.clear();
    hoverId = null;
    render();
    updatePanel();
  }

  /* ---------------- pointer input ---------------- */
  function cancelDrag() {
    if (!drag) return;
    if (['create', 'line', 'draw', 'move', 'resize', 'rotate', 'point'].includes(drag.mode)) rollback();
    drag = null;
    app.classList.remove('grabbing');
    render();
  }
  function snapshotGeometry(els) {
    const m = new Map();
    for (const el of els) m.set(el.id, clone(el));
    return m;
  }

  board.addEventListener('pointerdown', e => {
    if (pres) { presPointerDown(e); return; }
    closeMenus();
    if (editing) finishEdit();
    try { board.focus({ preventScroll: true }); } catch { /* ignore */ }
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, screenPoint(e));
      if (touches.size === 2) {
        cancelDrag();
        const [a, b] = [...touches.values()];
        drag = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, cam0: { ...S.cam } };
        return;
      }
      if (touches.size > 2) return;
    }
    if (drag) {
      if (e.pointerType === 'touch') return;
      cancelDrag(); // a lost pointerup: start over
    }
    try { board.setPointerCapture(e.pointerId); } catch { /* synthetic or already released */ }
    const p = toWorld(e), sp = screenPoint(e);
    lastPointer = p;
    if (e.button === 1 || (e.button === 0 && (spaceDown || tool === 'hand'))) {
      e.preventDefault();
      drag = { mode: 'pan', s0: sp, cam0: { ...S.cam } };
      app.classList.add('grabbing');
      return;
    }
    if (e.button !== 0) return;
    const touch = e.pointerType === 'touch';
    switch (tool) {
      case 'select': {
        const q = quickAt(sp, touch);
        if (q) { quickConnect(q); return; }
        const h = handleAt(sp, touch);
        if (h) {
          const fr = selectionFrame();
          begin();
          const mode = h.id === 'rot' ? 'rotate' : h.id === 'mid' ? 'bend' : fr.kind === 'points' ? 'point' : 'resize';
          drag = { mode, handle: h, frame: { ...fr, single: undefined, el: undefined }, start: p, orig: snapshotGeometry(selectedEls()), single: fr.single ? fr.single.id : null };
          if (fr.kind === 'points') drag.el = fr.el.id;
          return;
        }
        const hit = hitTest(p, touch ? 12 : 7);
        if (hit) {
          let toggledOff = false;
          const unit = withGroups(new Set([hit.id]));
          if (e.shiftKey) {
            if (selected.has(hit.id)) { for (const id of unit) selected.delete(id); toggledOff = true; } else for (const id of unit) selected.add(id);
          } else if (!selected.has(hit.id)) selected = unit;
          updatePanel();
          if (toggledOff || anyLocked()) { render(); return; }
          begin();
          drag = { mode: 'move', start: p, s0: sp, orig: snapshotGeometry(selectedEls()), moved: false, alt: e.altKey, hit: hit.id, shift: e.shiftKey };
        } else {
          if (!e.shiftKey) selected.clear();
          drag = { mode: 'marquee', start: p, cur: p, s0: sp, base: new Set(selected), moved: false };
          updatePanel();
        }
        render();
        return;
      }
      case 'pen': {
        begin();
        const el = newEl('draw', { pts: [[p.x, p.y]] });
        S.elements.push(el);
        drag = { mode: 'draw', el: el.id, last: p };
        render();
        return;
      }
      case 'rect': case 'ellipse': case 'diamond': case 'sticky': case 'frame': {
        begin();
        const sp0 = S.snap ? { x: snapV(p.x), y: snapV(p.y) } : p;
        const el = newEl(tool, { x: sp0.x, y: sp0.y, w: 0, h: 0 });
        if (tool === 'frame') el.text = nextFrameName();
        S.elements.push(el);
        drag = { mode: 'create', el: el.id, start: sp0, s0: sp };
        render();
        return;
      }
      case 'line': case 'arrow': {
        begin();
        // starting on a shape, note or text connects the line to it
        const target = bindTargetAt(p);
        const start = !target && S.snap ? { x: snapV(p.x), y: snapV(p.y) } : p;
        const el = newEl(tool, { pts: [[start.x, start.y], [start.x, start.y]], startBind: target ? target.id : null });
        S.elements.push(el);
        drag = { mode: 'line', el: el.id, start };
        render();
        return;
      }
      case 'text': {
        const hit = hitTest(p);
        if (hit && hasText(hit.type)) { setTool('select', true); startEdit(hit); return; }
        drag = { mode: 'text', start: p };
        return;
      }
      case 'vote': {
        // each click adds a vote, Shift + click takes one away
        const hit = hitTest(p, touch ? 12 : 7);
        if (votable(hit)) vote(hit, e.shiftKey ? -1 : 1);
        else toast('Click a note, shape or picture to vote for it');
        return;
      }
      case 'stamp': {
        const z = S.cam.z, size = clamp(DEFAULT_SIZE.stamp[0] / z, 16, 400);
        const el = newEl('stamp', { x: p.x - size / 2, y: p.y - size / 2, w: size, h: size, stamp: S.style.stamp, text: '' });
        change(() => { S.elements.push(el); });
        announce(`Placed a ${STAMPS[el.stamp][1].toLowerCase()} stamp`);
        return;
      }
      case 'eraser': {
        drag = { mode: 'erase', hits: new Set(), trail: [p] };
        eraseAt(p);
        render();
        return;
      }
      default:
    }
  });

  function eraseAt(p) {
    const t = 8 / S.cam.z;
    for (let i = S.elements.length - 1; i >= 0; i--) {
      const el = S.elements[i];
      if (!el.locked && !drag.hits.has(el.id) && hitSolid(el, p, t)) drag.hits.add(el.id);
    }
  }
  // the shape, note or text a line end would connect to at this point
  function bindTargetAt(p, skip) {
    const t = 10 / S.cam.z;
    const list = layered();
    for (let i = list.length - 1; i >= 0; i--) {
      const el = list[i];
      if (!bindable(el) || el.id === skip) continue;
      if (hitSolid(el, p, t) || hitInside(el, p)) return el;
    }
    return null;
  }
  function snapAngle(dx, dy, step = Math.PI / 4) {
    const a = Math.round(Math.atan2(dy, dx) / step) * step, l = Math.hypot(dx, dy);
    return [Math.cos(a) * l, Math.sin(a) * l];
  }

  window.addEventListener('pointermove', e => {
    if (pres) { presPointerMove(e); return; }
    if (e.pointerType === 'touch' && touches.has(e.pointerId)) touches.set(e.pointerId, screenPoint(e));
    if (e.target === board || board.contains(e.target)) lastPointer = toWorld(e);
    if (!drag) {
      if (tool === 'select' && e.pointerType !== 'touch' && (e.target === board || board.contains(e.target))) {
        const sp = screenPoint(e);
        const h = handleAt(sp, false);
        board.style.cursor = h ? CURSORS[h.id] || '' : '';
        const hit = h ? null : hitTest(toWorld(e));
        const id = hit ? hit.id : null;
        if (id !== hoverId) { hoverId = id; render(false); }
      } else if (tool === 'vote' && e.pointerType !== 'touch' && (e.target === board || board.contains(e.target))) {
        const hit = hitTest(toWorld(e));
        const id = votable(hit) ? hit.id : null;
        if (id !== hoverId) { hoverId = id; render(false); }
      }
      return;
    }
    const p = toWorld(e), sp = screenPoint(e);
    switch (drag.mode) {
      case 'pinch': {
        const [a, b] = [...touches.values()];
        if (!a || !b) return;
        const d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const z = clamp(drag.cam0.z * d / drag.d0, MIN_Z, MAX_Z);
        const wx = drag.cam0.x + drag.m0.x / drag.cam0.z, wy = drag.cam0.y + drag.m0.y / drag.cam0.z;
        S.cam = { x: wx - m.x / z, y: wy - m.y / z, z };
        render(false);
        return;
      }
      case 'pan':
        S.cam = { ...S.cam, x: drag.cam0.x - (sp.x - drag.s0.x) / S.cam.z, y: drag.cam0.y - (sp.y - drag.s0.y) / S.cam.z };
        render(false);
        return;
      case 'move': {
        if (!drag.moved && Math.hypot(sp.x - drag.s0.x, sp.y - drag.s0.y) < 3) return;
        if (!drag.moved) {
          if (drag.alt) {
            // Alt + drag leaves the originals in place and moves copies (a frame is copied with what it holds)
            const src = selectedEls();
            const copies = cloneSet(withContents(src));
            S.elements.push(...copies);
            selected = new Set(copies.slice(0, src.length).map(c => c.id));
            drag.orig = snapshotGeometry(copies.slice(0, src.length));
            drag.riders = copies.slice(src.length);
          } else {
            // a frame carries what lies inside it
            drag.riders = frameContents(selectedEls(), selected);
          }
          for (const el of drag.riders) drag.orig.set(el.id, clone(el));
          drag.moving = new Set([...selected, ...drag.riders.map(e => e.id)]);
          releaseUnmovedTargets(drag.moving);
          drag.box0 = unionBounds(selectedEls());
        }
        drag.moved = true;
        let dx = p.x - drag.start.x, dy = p.y - drag.start.y;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        drag.guides = null;
        const b0 = drag.box0;
        if (b0 && S.snap) { dx = snapV(b0.x + dx) - b0.x; dy = snapV(b0.y + dy) - b0.y; }
        else if (b0 && !e.ctrlKey && !e.metaKey) {
          const g = guideSnap({ x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h }, drag.moving);
          if (!e.shiftKey || dy === 0) dx += g.dx;
          if (!e.shiftKey || dx === 0) dy += g.dy;
          drag.guides = g.guides;
        }
        for (const el of S.elements) { if (!drag.moving.has(el.id)) continue; const o = drag.orig.get(el.id); if (o) moveEl(el, o, dx, dy); }
        syncArrows();
        break;
      }
      case 'marquee': {
        drag.cur = p;
        if (!drag.moved && Math.hypot(sp.x - drag.s0.x, sp.y - drag.s0.y) < 3) return;
        drag.moved = true;
        const x1 = Math.min(drag.start.x, p.x), y1 = Math.min(drag.start.y, p.y), x2 = Math.max(drag.start.x, p.x), y2 = Math.max(drag.start.y, p.y);
        const inside = new Set();
        for (const el of S.elements) {
          if (el.locked) continue;
          const b = bounds(el);
          if (b.x >= x1 && b.y >= y1 && b.x + b.w <= x2 && b.y + b.h <= y2) inside.add(el.id);
        }
        selected = new Set([...drag.base, ...withGroups(inside)]);
        updatePanel();
        render(false);
        return;
      }
      case 'resize': {
        const q = S.snap ? { x: snapV(p.x), y: snapV(p.y) } : p;
        resizeTo(q, e.shiftKey);
        drag.guides = null;
        if (!S.snap && !e.ctrlKey && !e.metaKey) resizeGuides();
        syncArrows();
        break;
      }
      case 'rotate': rotateTo(p, e.shiftKey); syncArrows(); break;
      case 'point': {
        const el = byId(drag.el);
        const o = drag.orig.get(drag.el);
        if (!el || !o) return;
        const i = drag.handle.i;
        const key = i === 0 ? 'startBind' : 'endBind';
        const other = i === 0 ? o.endBind : o.startBind;
        const target = bindTargetAt(p, other);
        drag.bindHover = target ? target.id : null;
        el[key] = target ? target.id : null;
        let q = S.snap && !target ? [snapV(p.x), snapV(p.y)] : [p.x, p.y];
        if (e.shiftKey && !target) {
          const fixed = o.pts[i === 0 ? 1 : 0];
          const [dx, dy] = snapAngle(p.x - fixed[0], p.y - fixed[1]);
          q = [fixed[0] + dx, fixed[1] + dy];
        }
        el.pts = o.pts.map((pt, k) => (k === i ? q : [...pt]));
        resolveArrow(el);
        break;
      }
      case 'bend': {
        const el = byId(drag.el);
        if (!el) return;
        // the curve passes through the pointer: its middle is (p0 + 2c + p1) / 4.
        // Connected ends slide along their outlines as the curve changes, so settle in a few passes.
        const { mid, n } = chordOf(el);
        for (let pass = 0; pass < 4; pass++) {
          const [p0, p1] = el.pts;
          const c = [2 * p.x - (p0[0] + p1[0]) / 2, 2 * p.y - (p0[1] + p1[1]) / 2];
          let bend = ((c[0] - mid[0]) * n[0] + (c[1] - mid[1]) * n[1]) / 2;
          if (Math.abs(bend) * S.cam.z < 6) bend = 0;
          el.bend = bend;
          el.path = bend ? 'curve' : 'straight';
          resolveArrow(el);
          if (!el.startBind && !el.endBind) break;
        }
        break;
      }
      case 'draw': {
        const el = byId(drag.el);
        if (!el) return;
        // a light low-pass filter keeps strokes smooth without lagging far behind the pointer
        const s = { x: drag.last.x + (p.x - drag.last.x) * 0.55, y: drag.last.y + (p.y - drag.last.y) * 0.55 };
        const lp = el.pts[el.pts.length - 1];
        if (Math.hypot(s.x - lp[0], s.y - lp[1]) * S.cam.z >= 1.5) el.pts.push([s.x, s.y]);
        drag.last = s;
        drag.raw = p;
        break;
      }
      case 'create': {
        const el = byId(drag.el);
        if (!el) return;
        const q = S.snap ? { x: snapV(p.x), y: snapV(p.y) } : p;
        let w = q.x - drag.start.x, h = q.y - drag.start.y;
        if (e.shiftKey || el.type === 'sticky') { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; }
        el.x = Math.min(drag.start.x, drag.start.x + w);
        el.y = Math.min(drag.start.y, drag.start.y + h);
        el.w = Math.abs(w);
        el.h = Math.abs(h);
        drag.moved = Math.hypot(sp.x - drag.s0.x, sp.y - drag.s0.y) >= 6;
        break;
      }
      case 'line': {
        const el = byId(drag.el);
        if (!el) return;
        const target = bindTargetAt(p, el.startBind);
        drag.bindHover = target ? target.id : null;
        el.endBind = target ? target.id : null;
        const q = S.snap && !target ? { x: snapV(p.x), y: snapV(p.y) } : p;
        let dx = q.x - drag.start.x, dy = q.y - drag.start.y;
        if (e.shiftKey && !target) [dx, dy] = snapAngle(dx, dy);
        el.pts[1] = [drag.start.x + dx, drag.start.y + dy];
        // a curved arrow starts with a gentle arc that grows with its length
        if (el.path === 'curve') el.bend = Math.hypot(dx, dy) * CURVE_BEND;
        resolveArrow(el);
        break;
      }
      case 'erase': {
        const last = drag.trail[drag.trail.length - 1];
        const steps = Math.ceil(Math.hypot(p.x - last.x, p.y - last.y) * S.cam.z / 4);
        for (let i = 1; i <= steps; i++) eraseAt({ x: last.x + (p.x - last.x) * i / steps, y: last.y + (p.y - last.y) * i / steps });
        drag.trail.push(p);
        if (drag.trail.length > 14) drag.trail.shift();
        break;
      }
      default:
        return;
    }
    render();
  });

  function endPointer(e) {
    if (pres) { presPointerUp(e); return; }
    if (e.pointerType === 'touch') {
      touches.delete(e.pointerId);
      if (drag && drag.mode === 'pinch') {
        if (touches.size < 2) { drag = null; scheduleSave(); }
        return;
      }
    }
    if (!drag) return;
    const d = drag;
    drag = null;
    app.classList.remove('grabbing');
    switch (d.mode) {
      case 'pan':
        scheduleSave();
        break;
      case 'move':
        if (d.moved) commit();
        else {
          pending = null;
          // a click inside a larger selection narrows it to that item, or to its whole group
          if (!d.shift && selected.size > 1) selected = withGroups(new Set([d.hit]));
        }
        break;
      case 'marquee':
        break;
      case 'resize': case 'rotate': case 'point': case 'bend':
        commit();
        break;
      case 'draw': {
        const el = byId(d.el);
        if (el && d.raw) el.pts.push([d.raw.x, d.raw.y]);
        if (el) el.pts = simplify(el.pts, 0.4 / S.cam.z);
        commit();
        break;
      }
      case 'create': {
        const el = byId(d.el);
        if (el && !d.moved) {
          const [w, h] = DEFAULT_SIZE[el.type];
          el.w = w; el.h = h;
          el.x = d.start.x - w / 2; el.y = d.start.y - h / 2;
        }
        if (el) {
          const min = el.type === 'sticky' ? 60 : el.type === 'frame' ? 80 : 2;
          el.w = Math.max(el.w, min); el.h = Math.max(el.h, min);
        }
        if (el && el.type === 'sticky') {
          selected = new Set([el.id]);
          setTool('select', true);
          startEdit(el); // the creation and the text become one undo step
          return;
        }
        commit();
        if (el) selected = new Set([el.id]);
        setTool('select', true);
        break;
      }
      case 'line': {
        const el = byId(d.el);
        if (el && Math.hypot(el.pts[1][0] - el.pts[0][0], el.pts[1][1] - el.pts[0][1]) * S.cam.z < 4) { rollback(); break; }
        commit();
        if (el) selected = new Set([el.id]);
        setTool('select', true);
        break;
      }
      case 'text':
        addTextAt(d.start);
        return;
      case 'erase':
        if (d.hits.size) {
          const n = d.hits.size;
          change(() => { S.elements = S.elements.filter(el => !d.hits.has(el.id)); });
          for (const id of d.hits) selected.delete(id);
          toast(`Erased ${n} item${n === 1 ? '' : 's'}`, 'Undo', undo);
        }
        break;
      default:
    }
    render();
    updatePanel();
  }
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', e => {
    if (e.pointerType === 'touch') touches.delete(e.pointerId);
    cancelDrag();
  });

  // Ramer-Douglas-Peucker: fewer points, same shape
  function simplify(pts, eps) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let md = 0, mi = -1;
      for (let i = a + 1; i < b; i++) {
        const d = distToSeg({ x: pts[i][0], y: pts[i][1] }, pts[a], pts[b]);
        if (d > md) { md = d; mi = i; }
      }
      if (md > eps && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  }

  /* ---------------- resize and rotate ---------------- */
  function resizeTo(p, keepRatio) {
    const { hx, hy } = drag.handle;
    if (drag.single) {
      const el = byId(drag.single), o = drag.orig.get(drag.single);
      if (!el || !o) return;
      const a = o.angle || 0;
      const c0 = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
      const [ax, ay] = rot(c0.x - hx * o.w / 2, c0.y - hy * o.h / 2, c0.x, c0.y, a);
      const [lx, ly] = rot(p.x, p.y, ax, ay, -a);
      let dx = lx - ax, dy = ly - ay;
      let w = hx ? Math.abs(dx) : o.w, h = hy ? Math.abs(dy) : o.h;
      const min = el.type === 'sticky' ? 60 : 4;
      if (el.type === 'text') {
        const s = Math.max(0.05, hx ? w / o.w : h / o.h);
        el.fontSize = clamp(o.fontSize * s, 4, 400);
        fitText(el);
        w = el.w; h = el.h;
      } else {
        if ((keepRatio || keepsShape(el.type)) && hx && hy) { const r = o.w / o.h; if (w / h > r) h = w / r; else w = h * r; }
        w = Math.max(w, el.type === 'stamp' ? 16 : min); h = Math.max(h, el.type === 'stamp' ? 16 : min);
        if (keepsShape(el.type)) { const r = o.w / o.h; if (w / h > r) h = w / r; else w = h * r; }
      }
      const offX = hx ? Math.sign(dx || hx) * w / 2 : 0, offY = hy ? Math.sign(dy || hy) * h / 2 : 0;
      const [cx, cy] = rot(ax + offX, ay + offY, ax, ay, a);
      el.x = cx - w / 2; el.y = cy - h / 2; el.w = w; el.h = h;
      return;
    }
    // several elements, or a pen stroke: scale everything inside the frame
    const b = drag.frame;
    const ax = hx > 0 ? b.x : b.x + b.w, ay = hy > 0 ? b.y : b.y + b.h;
    let sx = hx ? (hx > 0 ? (p.x - ax) / Math.max(b.w, 1) : (ax - p.x) / Math.max(b.w, 1)) : 1;
    let sy = hy ? (hy > 0 ? (p.y - ay) / Math.max(b.h, 1) : (ay - p.y) / Math.max(b.h, 1)) : 1;
    if (keepRatio || (hx && hy && selectedEls().some(el => el.type === 'text' || keepsShape(el.type)))) {
      if (hx && hy) { const s = Math.max(Math.abs(sx), Math.abs(sy)); sx = Math.sign(sx || 1) * s; sy = Math.sign(sy || 1) * s; }
    }
    if (Math.abs(sx) < 0.02) sx = 0.02 * Math.sign(sx || 1);
    if (Math.abs(sy) < 0.02) sy = 0.02 * Math.sign(sy || 1);
    const ox = hx ? ax : 0, oy = hy ? ay : 0;
    const mapX = x => (hx ? ox + (x - ox) * sx : x), mapY = y => (hy ? oy + (y - oy) * sy : y);
    for (const el of selectedEls()) {
      const o = drag.orig.get(el.id);
      if (!o) continue;
      if (isPointType(el.type)) { el.pts = o.pts.map(([x, y]) => [mapX(x), mapY(y)]); continue; }
      const c = { x: mapX(o.x + o.w / 2), y: mapY(o.y + o.h / 2) };
      if (el.type === 'text') {
        el.fontSize = clamp(o.fontSize * Math.abs(hy ? sy : sx), 4, 400);
        fitText(el);
      } else if (keepsShape(el.type)) {
        const s = Math.abs(hx ? sx : sy);
        el.w = Math.max(2, o.w * s); el.h = Math.max(2, o.h * s);
      } else {
        el.w = Math.max(2, o.w * Math.abs(sx));
        el.h = Math.max(2, o.h * Math.abs(sy));
      }
      el.x = c.x - el.w / 2; el.y = c.y - el.h / 2;
    }
  }
  // while resizing one upright item, the edges being dragged line up with nearby items
  function resizeGuides() {
    if (!drag.single) return;
    const el = byId(drag.single);
    if (!el || el.angle || el.type === 'text' || keepsShape(el.type)) return;
    const { hx, hy } = drag.handle;
    const g = guideSnap({ x: el.x, y: el.y, w: el.w, h: el.h }, new Set([el.id]));
    // only accept a snap that moves the edge being dragged
    const lines = [];
    if (hx && g.dx) {
      const edges = hx > 0 ? [el.x + el.w] : [el.x];
      const snapped = g.guides.find(l => l[0] === l[2]);
      if (snapped && edges.some(x => Math.abs(x + g.dx - snapped[0]) < 1e-6)) {
        if (hx > 0) el.w = Math.max(4, el.w + g.dx); else { el.x += g.dx; el.w = Math.max(4, el.w - g.dx); }
        lines.push(snapped);
      }
    }
    if (hy && g.dy) {
      const edges = hy > 0 ? [el.y + el.h] : [el.y];
      const snapped = g.guides.find(l => l[1] === l[3]);
      if (snapped && edges.some(y => Math.abs(y + g.dy - snapped[1]) < 1e-6)) {
        if (hy > 0) el.h = Math.max(4, el.h + g.dy); else { el.y += g.dy; el.h = Math.max(4, el.h - g.dy); }
        lines.push(snapped);
      }
    }
    drag.guides = lines.length ? lines : null;
  }
  function rotateTo(p, snap) {
    const b = drag.frame;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    let da = Math.atan2(p.y - cy, p.x - cx) - Math.atan2(drag.start.y - cy, drag.start.x - cx);
    if (drag.single) {
      const el = byId(drag.single), o = drag.orig.get(drag.single);
      if (!el || !o) return;
      let a = (o.angle || 0) + da;
      if (snap) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      el.angle = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      if (Math.abs(el.angle) < 1e-6 || Math.abs(el.angle - 2 * Math.PI) < 1e-6) el.angle = 0;
      return;
    }
    if (snap) da = Math.round(da / (Math.PI / 12)) * (Math.PI / 12);
    for (const el of selectedEls()) {
      const o = drag.orig.get(el.id);
      if (!o) continue;
      if (isPointType(el.type)) { el.pts = o.pts.map(([x, y]) => rot(x, y, cx, cy, da)); continue; }
      const [ncx, ncy] = rot(o.x + o.w / 2, o.y + o.h / 2, cx, cy, da);
      el.x = ncx - o.w / 2; el.y = ncy - o.h / 2;
      el.angle = (o.angle || 0) + da;
    }
  }

  /* ---------------- double-click, wheel, keys ---------------- */
  board.addEventListener('dblclick', e => {
    if (pres || (tool !== 'select' && tool !== 'text')) return;
    const p = toWorld(e);
    const hit = hitTest(p);
    if (hit && hasLabel(hit.type)) { if (!hit.locked) startEdit(hit); return; }
    if (!hit) addTextAt(p);
  });
  board.addEventListener('wheel', e => {
    e.preventDefault();
    if (pres) return; // slides keep their framing
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? board.clientHeight : 1;
    const sp = screenPoint(e);
    if (e.ctrlKey || e.metaKey) {
      // a mouse wheel notch (about 100) zooms by roughly a quarter; trackpad pinches send small steps
      const dz = clamp(-e.deltaY * unit, -100, 100);
      setZoom(S.cam.z * Math.exp(dz * 0.0022), sp.x, sp.y);
    } else {
      let dx = e.deltaX * unit, dy = e.deltaY * unit;
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      S.cam = { ...S.cam, x: S.cam.x + dx / S.cam.z, y: S.cam.y + dy / S.cam.z };
      scheduleSave();
      render(false);
    }
  }, { passive: false });
  board.addEventListener('contextmenu', e => e.preventDefault());

  window.addEventListener('keydown', e => {
    const t = e.target;
    if (t === editor) return;
    if (t instanceof HTMLElement && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (pres) { presKey(e); return; }
    if (!templatesDlg.hidden || !exportDlg.hidden || !helpDlg.hidden) return; // dialogs handle their own keys
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (k === ' ' && !mod) {
      if (t instanceof HTMLButtonElement) return;
      e.preventDefault();
      if (!spaceDown) { spaceDown = true; app.classList.add('panning'); }
      return;
    }
    if (mod) {
      const lk = k.toLowerCase();
      if (lk === 'e' && e.shiftKey) { e.preventDefault(); openExport(); return; }
      if (lk === 'c' && e.shiftKey) { e.preventDefault(); copyPNG(); return; }
      if (lk === 's') { e.preventDefault(); saveBoardFile(); return; }
      if (lk === 'o') { e.preventDefault(); boardFileInput.click(); return; }
      if (lk === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (lk === 'y') { e.preventDefault(); redo(); return; }
      if (lk === 'a') { e.preventDefault(); selected = new Set(S.elements.map(el => el.id)); setTool('select', true); return; }
      if (lk === 'd') { e.preventDefault(); duplicateSelected(); return; }
      if (lk === 'g') { e.preventDefault(); if (e.shiftKey) ungroupSelection(); else groupSelection(); return; }
      if (lk === 'l' && e.shiftKey) { e.preventDefault(); toggleLock(); return; }
      if (e.code === 'BracketRight') { e.preventDefault(); reorder(e.shiftKey ? 'front' : 'forward'); return; }
      if (e.code === 'BracketLeft') { e.preventDefault(); reorder(e.shiftKey ? 'back' : 'backward'); return; }
      if (lk === 'c') { copySelection(false); return; }
      if (lk === 'x') { copySelection(true); return; }
      if (lk === 'v') {
        pasteHandled = false;
        setTimeout(() => { if (!pasteHandled) pasteText(null); }, 60);
        return;
      }
      if (k === '=' || k === '+') { e.preventDefault(); zoomStep(1); return; }
      if (k === '-') { e.preventDefault(); zoomStep(-1); return; }
      if (k === '0') { e.preventDefault(); zoomBy(1 / S.cam.z); return; }
      if (lk === 'f') { e.preventDefault(); openFind(); return; }
      return;
    }
    if (k === 'Tab' && (t === board || t === document.body) && selected.size === 1) {
      // mind map: only when the board itself has the focus, so Tab still moves through the buttons
      if (mindAdd(selectedEls()[0], e.shiftKey)) e.preventDefault();
      return;
    }
    if (e.altKey) return;
    if (k === '?') { e.preventDefault(); openHelp(); return; }
    if (e.shiftKey && e.code === 'KeyP') { e.preventDefault(); startPresenting(); return; }
    if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); zoomToFit(); return; }
    if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); zoomBy(1 / S.cam.z); return; }
    if (e.shiftKey && e.code === 'Digit2') { e.preventDefault(); zoomToSelection(); return; }
    switch (k) {
      case 'Delete': case 'Backspace':
        e.preventDefault(); deleteSelected(); return;
      case 'Escape':
        closeMenus();
        if (drag) { cancelDrag(); return; }
        if (!findBar.hidden) { closeFind(); return; }
        if (selected.size) { selected.clear(); render(); updatePanel(); return; }
        if (tool !== 'select') setTool('select');
        return;
      case 'Enter': {
        const els = selectedEls();
        if (els.length === 1 && hasLabel(els[0].type) && !els[0].locked) { e.preventDefault(); startEdit(els[0]); }
        return;
      }
      case 'g': case 'G':
        if (!e.shiftKey) { e.preventDefault(); setSnap(!S.snap); }
        return;
      case 'm': case 'M':
        if (!e.shiftKey) { e.preventDefault(); toggleMinimap(); }
        return;
      case 'ArrowLeft': case 'ArrowRight': case 'ArrowUp': case 'ArrowDown': {
        if (!selected.size) return;
        e.preventDefault();
        const s = e.shiftKey ? 10 : 1;
        nudge(k === 'ArrowLeft' ? -s : k === 'ArrowRight' ? s : 0, k === 'ArrowUp' ? -s : k === 'ArrowDown' ? s : 0);
        return;
      }
      default: {
        const nt = TOOL_KEYS[k.toLowerCase()];
        if (nt && !e.shiftKey) { e.preventDefault(); setTool(nt); }
      }
    }
  });
  window.addEventListener('keyup', e => {
    if (e.key === ' ') { spaceDown = false; app.classList.remove('panning'); }
  });
  window.addEventListener('blur', () => { spaceDown = false; app.classList.remove('panning'); });
  window.addEventListener('paste', e => {
    if (e.target === editor || (e.target instanceof HTMLElement && e.target.closest('input, textarea'))) return;
    pasteHandled = true;
    e.preventDefault();
    const files = e.clipboardData ? [...e.clipboardData.files] : [];
    if (files.some(f => IMAGE_TYPES.includes(f.type))) { addImageFiles(files, lastPointer || viewCenter()); return; }
    pasteText(e.clipboardData ? e.clipboardData.getData('text/plain') : null);
  });

  /* ---------------- style panel ---------------- */
  const SUPPORTS = {
    stroke: t => t !== 'sticky' && t !== 'frame' && t !== 'image' && t !== 'stamp',
    stamp: t => t === 'stamp',
    fill: t => isShape(t) || isFrame(t),
    note: t => t === 'sticky',
    width: t => isShape(t) || isPointType(t),
    dash: t => isShape(t) || t === 'line' || t === 'arrow',
    path: isLinear,
    startHead: isLinear,
    endHead: isLinear,
    round: t => t === 'rect' || t === 'diamond',
    fontSize: t => isShape(t) || t === 'text' || isLinear(t),
    font: t => hasLabel(t) && !isFrame(t),
    align: hasText,
    opacity: () => true,
  };
  // rows that act on the selection instead of styling it
  const ARRANGE_ROWS = {
    layers: () => selected.size > 0,
    'arrange-align': () => units().length >= 2 && !anyLocked(),
    'arrange-dist': () => units().length >= 3 && !anyLocked(),
    'arrange-tidy': () => tidyUnits().length >= 2 && !anyLocked(),
  };
  const TOOL_TYPE = { pen: 'draw', rect: 'rect', ellipse: 'ellipse', diamond: 'diamond', line: 'line', arrow: 'arrow', text: 'text', sticky: 'sticky', stamp: 'stamp' };
  function styleContext() {
    if (selected.size) return selectedEls();
    const type = TOOL_TYPE[tool];
    if (!type) return [];
    return [{ type, ...S.style, align: type === 'text' ? S.style.textAlign : S.style.align }];
  }
  function buildSwatches() {
    const mk = (kind, token, label, bg) => `<button type="button" class="swatch${token === 'none' ? ' none' : ''}" data-kind="${kind}" data-value="${token}" aria-label="${label}" title="${label}" style="${bg ? `background:${bg}` : ''}"></button>`;
    const custom = kind => `<span class="swatch custom" title="Custom colour"><input type="color" data-custom="${kind}" aria-label="Custom ${kind} colour"></span>`;
    $('[data-swatches="stroke"]').innerHTML = PALETTE.map(t => mk('stroke', t, COLORS[t].name, color(t))).join('') + custom('stroke');
    $('[data-swatches="fill"]').innerHTML = mk('fill', 'none', 'No fill') + PALETTE.map(t => mk('fill', t, `${COLORS[t].name} tint`, tint(t))).join('') + custom('fill');
    $('[data-swatches="note"]').innerHTML = Object.keys(NOTES).map(t => mk('note', t, NOTES[t].name, noteFill(t))).join('');
    $('#stamp-tray').innerHTML = Object.entries(STAMPS).map(([k, [emoji, name]]) => `<button type="button" data-value="${k}" aria-label="${name}" title="${name}">${emoji}</button>`).join('');
  }
  function updatePanel() {
    const ctx = styleContext();
    const voteOnly = !selected.size && tool === 'vote';
    panel.hidden = (!ctx.length && !voteOnly) || tool === 'eraser' || tool === 'hand';
    $('#style-toggle').hidden = panel.hidden;
    if (panel.hidden) return;
    const types = ctx.map(c => c.type);
    for (const row of $$('.style-panel .row')) {
      const prop = row.dataset.prop;
      if (prop === 'votes') {
        const scope = voteScope(), total = scope.reduce((s, e) => s + (e.votes || 0), 0);
        row.hidden = !(tool === 'vote' || (selected.size && total > 0));
        $('#votes-out').textContent = String(total);
        $('#lbl-votes').firstChild.textContent = selected.size ? 'Votes in the selection ' : 'Votes on this board ';
        for (const b of row.querySelectorAll('button')) b.disabled = !total;
        continue;
      }
      if (voteOnly) { row.hidden = true; continue; }
      if (prop === 'actions') { row.hidden = !selected.size; continue; }
      if (ARRANGE_ROWS[prop]) { row.hidden = !ARRANGE_ROWS[prop](); continue; }
      const sup = SUPPORTS[prop];
      const holders = ctx.filter(c => sup(c.type));
      // plain lines get their heads once they exist, not from the line tool
      row.hidden = !holders.length || ((prop === 'startHead' || prop === 'endHead') && !selected.size && tool === 'line');
      if (!holders.length) continue;
      const v = holders[0][prop];
      for (const b of row.querySelectorAll('[data-value]')) b.setAttribute('aria-pressed', String(String(b.dataset.value) === String(v)));
      if (prop === 'opacity') { $('#opacity').value = v; $('#opacity-out').textContent = `${v}%`; }
    }
    $('#lbl-stroke').textContent = types.every(t => t === 'text') ? 'Text colour' : 'Stroke';
    if (selected.size) {
      const els = selectedEls();
      const locked = anyLocked();
      $('#act-group').hidden = units().length < 2 || locked;
      $('#act-ungroup').hidden = !els.some(e => e.group) || locked;
      const lockBtn = $('#act-lock');
      lockBtn.setAttribute('aria-pressed', String(locked));
      lockBtn.setAttribute('aria-label', locked ? 'Unlock (Ctrl + Shift + L)' : 'Lock (Ctrl + Shift + L)');
      lockBtn.title = locked ? 'Unlock · Ctrl + Shift + L' : 'Lock · Ctrl + Shift + L';
      lockBtn.querySelector('.shackle').setAttribute('d', locked ? 'M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7' : 'M8.2 10.5V7.8a3.8 3.8 0 0 1 7.3-1.5');
      $('#act-duplicate').hidden = false;
      $('#act-delete').disabled = els.every(e => e.locked);
      $('#act-zoom').hidden = false;
      $('#act-zoom').setAttribute('aria-label', els.length === 1 && isFrame(els[0].type) ? 'Zoom to frame (Shift + 2)' : 'Zoom to selection (Shift + 2)');
      $('#act-zoom').title = els.length === 1 && isFrame(els[0].type) ? 'Zoom to frame · Shift + 2' : 'Zoom to selection · Shift + 2';
    }
  }
  function setStyle(prop, value, live) {
    if (prop === 'align' && !selected.size && tool === 'text') S.style.textAlign = value;
    else if (prop === 'align' && selected.size && selectedEls().every(el => el.type === 'text')) S.style.textAlign = value;
    else S.style[prop] = value;
    if (selected.size) {
      const apply = () => {
        for (const el of selectedEls()) {
          if (!SUPPORTS[prop](el.type)) continue;
          el[prop] = value;
          if (prop === 'path' && value === 'curve' && !el.bend) {
            el.bend = Math.hypot(el.pts[1][0] - el.pts[0][0], el.pts[1][1] - el.pts[0][1]) * CURVE_BEND;
          }
          if (el.type === 'text') fitText(el);
          if (el.type === 'sticky') growNote(el);
        }
      };
      if (live) { begin(); apply(); render(); } else change(apply);
    }
    scheduleSave();
    updatePanel();
  }
  const ACTIONS = {
    'align-left': () => align('left'), 'align-center': () => align('center'), 'align-right': () => align('right'),
    'align-top': () => align('top'), 'align-middle': () => align('middle'), 'align-bottom': () => align('bottom'),
    'dist-h': () => distribute('h'), 'dist-v': () => distribute('v'),
    back: () => reorder('back'), backward: () => reorder('backward'), forward: () => reorder('forward'), front: () => reorder('front'),
    tidy: tidyUp, 'sort-votes': sortByVotes, 'clear-votes': clearVotes,
  };
  panel.addEventListener('click', e => {
    const act = e.target.closest('button[data-action]');
    if (act) { ACTIONS[act.dataset.action]?.(); return; }
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    const row = b.closest('.row');
    const prop = b.dataset.kind || row.dataset.prop;
    let v = b.dataset.value;
    if (prop === 'width' || prop === 'fontSize') v = Number(v);
    if (prop === 'round') v = v === 'true';
    setStyle(prop, v);
  });
  panel.addEventListener('input', e => {
    if (e.target.id === 'opacity') { $('#opacity-out').textContent = `${e.target.value}%`; setStyle('opacity', Number(e.target.value), true); }
    if (e.target.dataset.custom) setStyle(e.target.dataset.custom, e.target.value, true);
  });
  panel.addEventListener('change', e => {
    if (e.target.id === 'opacity' || e.target.dataset.custom) { commit(); updatePanel(); }
  });
  $('#act-duplicate').addEventListener('click', duplicateSelected);
  $('#act-delete').addEventListener('click', deleteSelected);
  $('#act-group').addEventListener('click', groupSelection);
  $('#act-ungroup').addEventListener('click', ungroupSelection);
  $('#act-lock').addEventListener('click', toggleLock);
  $('#act-zoom').addEventListener('click', zoomToSelection);
  $('#snap-toggle').addEventListener('click', () => setSnap(!S.snap));
  $('#style-toggle').addEventListener('click', () => {
    const open = !panel.classList.contains('open');
    panel.classList.toggle('open', open);
    $('#style-toggle').setAttribute('aria-expanded', String(open));
  });

  /* ---------------- toolbar, zoom, history, menus ---------------- */
  for (const b of $$('.tool[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
  $('#zoom-in').addEventListener('click', () => zoomStep(1));
  $('#zoom-out').addEventListener('click', () => zoomStep(-1));
  $('#undo').addEventListener('click', undo);
  $('#redo').addEventListener('click', redo);
  zoomLabel.addEventListener('click', () => {
    const open = zoomMenu.hidden;
    closeMenus();
    if (open) {
      fillFramesMenu();
      showViewState();
      $('[data-zoom="selection"]').disabled = !selected.size;
      zoomMenu.hidden = false;
      zoomLabel.setAttribute('aria-expanded', 'true');
      zoomMenu.querySelector('button').focus({ preventScroll: true });
    }
  });
  zoomMenu.addEventListener('click', e => {
    const fb = e.target.closest('[data-frame]');
    if (fb) { closeMenus(); const f = byId(fb.dataset.frame); if (f) zoomToFit(withContents([f])); return; }
    const b = e.target.closest('[data-zoom]');
    if (!b) return;
    closeMenus();
    const z = b.dataset.zoom;
    if (z === 'minimap') { toggleMinimap(); return; }
    if (z === 'selection') { zoomToSelection(); return; }
    if (z === 'in') zoomStep(1);
    else if (z === 'out') zoomStep(-1);
    else if (z === 'reset') zoomBy(1 / S.cam.z);
    else if (z === 'snap') setSnap(!S.snap);
    else zoomToFit();
  });
  zoomMenu.addEventListener('keydown', e => {
    const items = [...zoomMenu.querySelectorAll('button:not([disabled])')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenus(); zoomLabel.focus(); }
  });
  function closeMenus() {
    if (!zoomMenu.hidden) { zoomMenu.hidden = true; zoomLabel.setAttribute('aria-expanded', 'false'); }
    if (!boardMenu.hidden) boardMenu.hidden = true;
    if (!boardsPanel.hidden) closeBoards();
    closeTimer();
    closeMainMenu();
  }
  document.addEventListener('pointerdown', e => {
    if (!zoomMenu.hidden && !zoomMenu.contains(e.target) && e.target !== zoomLabel) closeMenus();
  });

  /* ---------------- toast ---------------- */
  let toastTimer = 0;
  function toast(text, actionLabel, action, ms) {
    const el = $('#toast'), btn = $('#toast-action');
    $('#toast-text').textContent = text;
    btn.hidden = !actionLabel;
    btn.textContent = actionLabel || '';
    btn.onclick = action ? () => { el.hidden = true; action(); } : null;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || (actionLabel ? 5000 : 2600));
  }
  // short messages for screen readers about changes that are only visible on the board
  let announceTimer = 0;
  function announce(text) {
    const sr = $('#sr-status');
    sr.textContent = '';
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => { sr.textContent = text; }, 40);
  }

  /* ---------------- find ---------------- */
  const findBar = $('#find'), findInput = $('#find-input'), findCount = $('#find-count');
  const find = { hits: [], i: 0 };
  function findHits(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    return S.elements.filter(el => hasLabel(el.type) && String(el.text || '').toLowerCase().includes(q))
      .map(el => ({ el, b: bounds(el) }))
      .sort((a, b) => (isFrame(b.el.type) - isFrame(a.el.type)) || (a.b.y - b.b.y) || (a.b.x - b.b.x))
      .map(x => x.el.id);
  }
  function showFindCount() {
    const q = findInput.value.trim();
    findCount.textContent = !q ? '' : find.hits.length ? `${find.i + 1} of ${find.hits.length}` : 'No results';
    $('#find-prev').disabled = $('#find-next').disabled = find.hits.length < 2;
  }
  function findGo(step) {
    find.hits = find.hits.filter(id => byId(id));
    if (!find.hits.length) { showFindCount(); render(false); return; }
    find.i = (find.i + step + find.hits.length) % find.hits.length;
    showFindCount();
    const el = byId(find.hits[find.i]);
    const b = isLinear(el.type) ? textLayout(el).box : bounds(el);
    const vw = board.clientWidth, vh = board.clientHeight;
    let z = S.cam.z;
    // keep the zoom unless the result would be tiny or would not fit
    if (b.w * z > vw * 0.8 || b.h * z > vh * 0.7) z = Math.min(vw * 0.8 / b.w, vh * 0.7 / b.h);
    else if (Math.max(b.w, b.h) * z < 60) z = Math.min(1.5, 120 / Math.max(b.w, b.h, 1));
    z = clamp(z, MIN_Z, MAX_Z);
    animateCamera({ x: b.x + b.w / 2 - vw / 2 / z, y: b.y + b.h / 2 - vh / 2 / z, z });
    render(false);
  }
  function runFind() {
    find.hits = findHits(findInput.value);
    find.i = 0;
    if (find.hits.length) findGo(0); else { showFindCount(); render(false); }
  }
  function openFind() {
    if (editing) finishEdit();
    closeMenus();
    findBar.hidden = false;
    findInput.focus();
    findInput.select();
    if (findInput.value.trim()) runFind();
  }
  function closeFind() {
    if (findBar.hidden) return;
    findBar.hidden = true;
    find.hits = [];
    render(false);
    try { board.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  findInput.addEventListener('input', runFind);
  findInput.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); if (!find.hits.length) runFind(); else findGo(e.shiftKey ? -1 : 1); }
    else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); findInput.select(); }
  });
  $('#find-next').addEventListener('click', () => findGo(1));
  $('#find-prev').addEventListener('click', () => findGo(-1));
  $('#find-close').addEventListener('click', closeFind);

  /* ---------------- timer ---------------- */
  // the end time is kept, not a countdown, so a reload or a busy page never makes it drift
  const timer = { duration: 5 * 60000, left: 5 * 60000, endsAt: 0, running: false, done: false, sound: true };
  const timerBtn = $('#timer-btn'), timerPop = $('#timer-pop'), timerText = $('#timer-text');
  let timerTick = 0, audioCtx = null, lastAnnounced = -1;
  const timerState = () => ({ duration: timer.duration, left: timer.left, endsAt: timer.endsAt, running: timer.running, done: timer.done, sound: timer.sound });
  function loadTimer(t) {
    if (!t || typeof t !== 'object') return;
    timer.duration = clamp(num(t.duration, timer.duration), 60000, 99 * 60000);
    timer.left = clamp(num(t.left, timer.duration), 0, 99 * 60000);
    timer.sound = t.sound !== false;
    timer.done = t.done === true;
    if (t.running && num(t.endsAt, 0) > 0) {
      timer.endsAt = t.endsAt;
      timer.running = true;
      if (timer.endsAt <= Date.now()) { timer.running = false; timer.left = 0; timer.done = true; } // it ran out while the page was closed
    }
  }
  const mmss = ms => { const s = Math.ceil(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const timeLeft = () => (timer.running ? Math.max(0, timer.endsAt - Date.now()) : timer.left);
  function persistTimer() { try { writeIndex(); } catch { /* reported by the next save */ } }
  function showTimer() {
    const left = timeLeft();
    const active = timer.running || timer.done || timer.left !== timer.duration;
    timerText.textContent = timer.done ? 'Time is up' : active ? mmss(left) : 'Timer';
    timerBtn.classList.toggle('running', timer.running);
    timerBtn.classList.toggle('paused', !timer.running && !timer.done && timer.left !== timer.duration);
    timerBtn.classList.toggle('done', timer.done);
    timerBtn.setAttribute('aria-label', timer.done ? 'Timer: time is up' : timer.running ? `Timer: ${mmss(left)} left` : active ? `Timer paused at ${mmss(left)}` : 'Timer');
    const ring = $('#timer-ring');
    ring.style.strokeDashoffset = String(timer.running || active ? 62.8 * (1 - left / timer.duration) : 0);
    $('#tp-time').textContent = mmss(left);
    $('#tp-start').textContent = timer.running ? 'Pause' : timer.done || left === 0 ? 'Start again' : timer.left !== timer.duration ? 'Resume' : 'Start';
    $('#tp-sound').checked = timer.sound;
    for (const b of $$('#timer-pop [data-min]')) b.setAttribute('aria-pressed', String(timer.duration === b.dataset.min * 60000));
  }
  function chime() {
    if (!timer.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audioCtx.currentTime;
      [[660, 0], [880, 0.18], [990, 0.36]].forEach(([f, d]) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t0 + d);
        g.gain.linearRampToValueAtTime(0.12, t0 + d + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.7);
        o.connect(g).connect(audioCtx.destination);
        o.start(t0 + d); o.stop(t0 + d + 0.75);
      });
    } catch { /* no sound on this device */ }
  }
  function tick() {
    if (!timer.running) return;
    const left = timeLeft();
    if (left > 0 && left <= 60000 && lastAnnounced !== 1 && timer.duration > 60000) { lastAnnounced = 1; announce('One minute left'); }
    if (left <= 0) {
      timer.running = false; timer.left = 0; timer.done = true;
      clearInterval(timerTick); timerTick = 0;
      persistTimer();
      chime();
      toast('Time is up', null, null, 6000);
      announce('Time is up');
    }
    showTimer();
  }
  function startTicking() { clearInterval(timerTick); timerTick = setInterval(tick, 250); }
  function timerStartPause() {
    // the sound can only start after a click, so the audio is woken up here
    if (timer.sound && !audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* ignore */ } }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (timer.running) {
      timer.left = timeLeft(); timer.running = false;
      clearInterval(timerTick); timerTick = 0;
      announce(`Timer paused at ${mmss(timer.left)}`);
    } else {
      if (timer.done || timer.left <= 0) { timer.left = timer.duration; timer.done = false; }
      timer.endsAt = Date.now() + timer.left; timer.running = true; lastAnnounced = -1;
      startTicking();
      announce(`Timer started: ${mmss(timer.left)}`);
    }
    persistTimer(); showTimer();
  }
  function timerSet(min) {
    timer.duration = min * 60000; timer.left = timer.duration; timer.done = false;
    if (timer.running) timer.endsAt = Date.now() + timer.left;
    persistTimer(); showTimer();
  }
  function timerAdjust(delta) {
    const left = timeLeft();
    const next = clamp(left + delta, 0, 99 * 60000);
    if (next <= 0) return; // never down to zero by hand
    // before the start, plus and minus change the length itself; later only the time left
    const fresh = !timer.running && !timer.done && timer.left === timer.duration;
    if (timer.running) timer.endsAt = Date.now() + next; else timer.left = next;
    if (fresh) timer.duration = next;
    else if (next > timer.duration) timer.duration = Math.ceil(next / 60000) * 60000;
    timer.done = false;
    persistTimer(); showTimer();
  }
  function timerReset() {
    timer.running = false; timer.done = false; timer.left = timer.duration;
    clearInterval(timerTick); timerTick = 0;
    persistTimer(); showTimer();
    announce('Timer reset');
  }
  function openTimer() {
    closeMenus();
    timerPop.hidden = false;
    timerBtn.setAttribute('aria-expanded', 'true');
    if (timer.done) { timer.done = false; timer.left = timer.duration; persistTimer(); showTimer(); }
    $('#tp-start').focus({ preventScroll: true });
  }
  function closeTimer() {
    if (timerPop.hidden) return;
    timerPop.hidden = true;
    timerBtn.setAttribute('aria-expanded', 'false');
  }
  timerBtn.addEventListener('click', () => { if (timerPop.hidden) openTimer(); else closeTimer(); });
  timerPop.addEventListener('click', e => {
    const m = e.target.closest('[data-min]');
    if (m) timerSet(Number(m.dataset.min));
  });
  $('#tp-start').addEventListener('click', timerStartPause);
  $('#tp-reset').addEventListener('click', timerReset);
  $('#tp-plus').addEventListener('click', () => timerAdjust(60000));
  $('#tp-minus').addEventListener('click', () => timerAdjust(-60000));
  $('#tp-sound').addEventListener('change', e => { timer.sound = e.target.checked; persistTimer(); });
  timerPop.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeTimer(); timerBtn.focus(); }
  });
  document.addEventListener('pointerdown', e => {
    if (!timerPop.hidden && !timerPop.contains(e.target) && !timerBtn.contains(e.target)) closeTimer();
  });

  /* ---------------- images ---------------- */
  const fileURLs = new Map(); // picture id -> object URL, so the page markup stays small
  function fileURL(id) {
    if (!id) return null;
    if (fileURLs.has(id)) return fileURLs.get(id);
    const f = S.files[id];
    if (!f) return null;
    try {
      const bin = atob(f.data.slice(f.data.indexOf(',') + 1));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: f.type }));
      fileURLs.set(id, url);
      return url;
    } catch { return null; }
  }
  // the same picture always gets the same id, so it is stored once
  function hashData(s) {
    let a = 0x811c9dc5, b = 0x9747b28c ^ s.length;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519); }
    return `img${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
  }
  const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'];
  const readAsDataURL = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  const loadImage = src => new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => rej(new Error('unreadable')); img.src = src; });
  async function prepareImage(file) {
    if (!IMAGE_TYPES.includes(file.type)) return null;
    let data = await readAsDataURL(file);
    const img = await loadImage(data);
    let w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) { w = 400; h = 300; } // an SVG without a size of its own
    const long = Math.max(w, h);
    if (long > IMG_MAX || data.length > 1.4e6) {
      // big pictures are scaled down before they are stored
      const s = Math.min(1, IMG_MAX / long);
      const cw = Math.max(1, Math.round(w * s)), ch = Math.max(1, Math.round(h * s));
      const c = document.createElement('canvas');
      c.width = cw; c.height = ch;
      c.getContext('2d').drawImage(img, 0, 0, cw, ch);
      if (file.type === 'image/jpeg') data = c.toDataURL('image/jpeg', 0.86);
      else {
        data = c.toDataURL('image/png');
        // PNG keeps transparency but can stay large; WebP keeps it too and is much smaller
        if (data.length > 1.4e6) { const webp = c.toDataURL('image/webp', 0.86); if (webp.startsWith('data:image/webp')) data = webp; }
      }
      w = cw; h = ch;
    }
    return { id: hashData(data), file: { type: data.slice(5, data.indexOf(';')), data, w, h } };
  }
  async function addImageFiles(list, at) {
    const files = [...list].filter(f => f && IMAGE_TYPES.includes(f.type));
    if (!files.length) { toast('That file is not a picture this board can show (PNG, JPEG, GIF, WebP or SVG).'); return; }
    const ready = [];
    for (const f of files.slice(0, 12)) {
      try { const r = await prepareImage(f); if (r) ready.push(r); } catch { /* an unreadable file is skipped */ }
    }
    if (!ready.length) { toast('That picture could not be read.'); return; }
    if (editing) finishEdit();
    const z = S.cam.z, gap = 24 / z;
    const maxW = board.clientWidth * 0.5 / z, maxH = board.clientHeight * 0.5 / z;
    const sized = ready.map(r => { const s = Math.min(1, maxW / r.file.w, maxH / r.file.h); return { ...r, w: r.file.w * s, h: r.file.h * s }; });
    let x = at.x - (sized.reduce((s, r) => s + r.w, 0) + gap * (sized.length - 1)) / 2;
    const els = sized.map(r => {
      if (!S.files[r.id]) S.files[r.id] = r.file;
      const el = newEl('image', { fileId: r.id, x, y: at.y - r.h / 2, w: r.w, h: r.h, fill: 'none' });
      x += r.w + gap;
      return el;
    });
    change(() => { S.elements.push(...els); });
    selected = new Set(els.map(e => e.id));
    setTool('select', true);
    // save right away, so a full storage is reported while the picture is still on screen
    clearTimeout(saveTimer); saveTimer = 0;
    save();
  }
  const imageInput = $('#image-input');
  $('#tool-image').addEventListener('click', () => imageInput.click());
  imageInput.addEventListener('change', () => {
    if (imageInput.files.length) addImageFiles(imageInput.files, viewCenter());
    imageInput.value = '';
  });
  board.addEventListener('dragover', e => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
  });
  board.addEventListener('drop', e => {
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    // board files open as new boards, everything else is treated as a picture
    const boardFiles = files.filter(isBoardFile), pictures = files.filter(f => !isBoardFile(f));
    if (boardFiles.length) openBoardFiles(boardFiles);
    if (pictures.length) addImageFiles(pictures, toWorld(e));
  });

  /* ---------------- rendering other scenes: previews of boards and templates ---------------- */
  function withScene(els, files, fn) {
    const e0 = S.elements, f0 = S.files, ed = editing;
    S.elements = els; S.files = files || {}; editing = null;
    try { return fn(); } finally { S.elements = e0; S.files = f0; editing = ed; }
  }
  function previewSVG(els, files) {
    return withScene(els, files, () => {
      syncArrows();
      const b = unionBounds(els);
      if (!b) return '<svg viewBox="0 0 160 100" aria-hidden="true" focusable="false"></svg>';
      const frames = els.filter(e => isFrame(e.type));
      const pad = Math.max(b.w, b.h) * 0.05 + 12, top = frames.length ? 30 : 0;
      const muted = theme === 'dark' ? '#a0a5b0' : '#687080';
      const titles = frames.map(f => `<text x="${r2(f.x)}" y="${r2(f.y - 9)}" font-family="${FONTS.sans}" font-size="18" font-weight="600" fill="${muted}">${esc(f.text || 'Frame')}</text>`).join('');
      const body = layered(els).map(el => elementSVG(el)).join('');
      return `<svg viewBox="${r2(b.x - pad)} ${r2(b.y - pad - top)} ${r2(b.w + 2 * pad)} ${r2(b.h + 2 * pad + top)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">${body}${titles}</svg>`;
    });
  }

  /* ---------------- templates ---------------- */
  // template items use fixed, neutral styles instead of whatever is picked in the panel
  function T(type, props) {
    const base = newEl(type, {});
    Object.assign(base, { stroke: 'ink', fill: 'none', note: 'yellow', width: 2, dash: 'solid', round: true, opacity: 100, font: 'sans', fontSize: 22, align: 'center' });
    if (isLinear(type)) Object.assign(base, { pts: [[0, 0], [1, 1]], path: 'straight', bend: 0, startHead: 'none', endHead: 'arrow', startBind: null, endBind: null });
    return Object.assign(base, props);
  }
  const link = (a, b, props = {}) => T('arrow', { startBind: a.id, endBind: b.id, fontSize: 18, ...props });
  const TEMPLATES = [
    {
      id: 'kanban', name: 'Kanban board', desc: 'To do, doing and done columns with cards',
      build() {
        const cols = [['To do', 'yellow', ['Draft the welcome email', 'Order new name badges', 'Book a room for the workshop']],
          ['Doing', 'blue', ['Update the price list', 'Call two customers for feedback']],
          ['Done', 'green', ['Set up the project board']]];
        return cols.flatMap(([title, note, cards], i) => [
          T('frame', { x: i * 340, y: 0, w: 300, h: 460, text: title }),
          ...cards.map((t, j) => T('sticky', { x: i * 340 + 20, y: 20 + j * 104, w: 260, h: 88, text: t, note })),
        ]);
      },
    },
    {
      id: 'retro', name: 'Retrospective', desc: 'What went well, what to improve and next steps',
      build() {
        const cols = [['Went well', 'green', ['The demo ran smoothly', 'Quick answers in the team chat']],
          ['To improve', 'orange', ['Too many meetings on Monday', 'No clear owner for the release']],
          ['Next steps', 'blue', ['Try a meeting-free morning', 'Name one owner per release']]];
        return cols.flatMap(([title, fill, cards], i) => [
          T('frame', { x: i * 340, y: 0, w: 300, h: 300, text: title, fill }),
          ...cards.map((t, j) => T('sticky', { x: i * 340 + 30, y: 26 + j * 130, w: 240, h: 112, text: t })),
        ]);
      },
    },
    {
      id: 'flow', name: 'Flowchart', desc: 'A small process with a yes or no decision',
      build() {
        const start = T('ellipse', { x: -80, y: -35, w: 160, h: 70, text: 'Start', fill: 'green' });
        const collect = T('rect', { x: -110, y: 95, w: 220, h: 90, text: 'Collect the request' });
        const check = T('diamond', { x: -115, y: 235, w: 230, h: 130, text: 'All details there?', fontSize: 20 });
        const work = T('rect', { x: -110, y: 425, w: 220, h: 90, text: 'Do the work' });
        const done = T('ellipse', { x: -80, y: 575, w: 160, h: 70, text: 'Done', fill: 'blue' });
        const ask = T('rect', { x: 220, y: 95, w: 220, h: 90, text: 'Ask for details', fill: 'yellow' });
        return [start, collect, check, work, done, ask,
          link(start, collect), link(collect, check), link(check, work, { text: 'yes' }), link(work, done),
          link(check, ask, { path: 'elbow', text: 'no' }), link(ask, collect)];
      },
    },
    {
      id: 'week', name: 'Weekly planner', desc: 'One column for each working day',
      build() {
        const days = [['Monday', 'Plan the week', 'yellow'], ['Tuesday', 'Team call at 10', 'blue'], ['Wednesday', 'Focus time', 'green'],
          ['Thursday', 'Review the drafts', 'pink'], ['Friday', 'Share the weekly notes', 'violet']];
        return days.flatMap(([d, t, note], i) => [
          T('frame', { x: i * 240, y: 0, w: 220, h: 380, text: d }),
          T('sticky', { x: i * 240 + 20, y: 20, w: 180, h: 110, text: t, note }),
        ]);
      },
    },
    {
      id: 'swot', name: 'SWOT analysis', desc: 'Strengths, weaknesses, opportunities and threats',
      build() {
        const q = [['Strengths', 'green', 'Friendly, quick support', 'green'], ['Weaknesses', 'red', 'A small team', 'pink'],
          ['Opportunities', 'blue', 'A second shop in town', 'blue'], ['Threats', 'orange', 'Rising costs', 'orange']];
        return q.flatMap(([title, fill, text, note], i) => {
          const x = (i % 2) * 380, y = Math.floor(i / 2) * 320;
          return [T('frame', { x, y, w: 360, h: 280, text: title, fill }), T('sticky', { x: x + 24, y: y + 24, w: 200, h: 100, text, note })];
        });
      },
    },
  ];
  const templatesDlg = $('#templates');
  let templatesReturn = null;
  function openTemplates() {
    closeMenus();
    if (editing) finishEdit();
    $('#tpl-grid').innerHTML = TEMPLATES.map(t => `<button type="button" class="tpl-card" data-tpl="${t.id}"><span class="tpl-thumb">${previewSVG(t.build(), {})}</span><span class="tpl-name">${esc(t.name)}</span><span class="tpl-desc">${esc(t.desc)}</span></button>`).join('');
    templatesReturn = document.activeElement;
    templatesDlg.hidden = false;
    $('#tpl-grid button').focus({ preventScroll: true });
  }
  function closeTemplates() {
    if (templatesDlg.hidden) return;
    templatesDlg.hidden = true;
    try { (templatesReturn && templatesReturn.focus ? templatesReturn : board).focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  function insertTemplate(id) {
    const t = TEMPLATES.find(x => x.id === id);
    if (!t) return;
    closeTemplates();
    const list = t.build();
    const b = withScene(list, {}, () => { syncArrows(); return unionBounds(list); });
    const c = viewCenter();
    let dx = c.x - (b.x + b.w / 2);
    const dy = c.y - (b.y + b.h / 2);
    // never on top of what is already there: its frames would take those items in
    const gap = 60, tx = b.x + dx, ty = b.y + dy;
    const clash = S.elements.some(e => { const o = bounds(e); return o.x < tx + b.w + gap && o.x + o.w > tx - gap && o.y < ty + b.h + gap && o.y + o.h > ty - gap; });
    if (clash) { const all = unionBounds(S.elements); dx = all.x + all.w + 160 - b.x; }
    const copies = cloneSet(list, dx, dy);
    change(() => { S.elements.push(...copies); });
    selected = new Set(copies.map(e => e.id)); // selected, so it can be moved right away
    setTool('select', true);
    const vb = unionBounds(copies);
    if (clash || vb.w * S.cam.z > board.clientWidth * 0.92 || vb.h * S.cam.z > board.clientHeight * 0.8) zoomToFit(copies);
    toast(`Added the ${t.name.toLowerCase()} template`);
  }
  $('#tpl-grid').addEventListener('click', e => { const b = e.target.closest('[data-tpl]'); if (b) insertTemplate(b.dataset.tpl); });
  $('#tpl-close').addEventListener('click', closeTemplates);
  templatesDlg.addEventListener('pointerdown', e => { if (e.target === templatesDlg) closeTemplates(); });
  templatesDlg.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeTemplates(); return; }
    if (e.key === 'Tab') {
      // keep the focus inside the dialog
      const items = [...templatesDlg.querySelectorAll('button')];
      const i = items.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
      else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0].focus(); }
    }
  });
  $('#tool-templates').addEventListener('click', openTemplates);
  $('#hint-templates').addEventListener('click', openTemplates);

  /* ---------------- minimap ---------------- */
  const minimap = $('#minimap'), mmSvg = $('#minimap-svg');
  let mmView = null, mmDrag = false;
  const minimapOn = () => (S.minimap == null ? board.clientWidth > 640 : S.minimap);
  function toggleMinimap() {
    S.minimap = !minimapOn();
    scheduleSave();
    render(false);
    showViewState();
  }
  function drawMinimap() {
    minimap.hidden = !minimapOn();
    if (minimap.hidden) return;
    const vw = board.clientWidth / S.cam.z, vh = board.clientHeight / S.cam.z;
    const view = { x: S.cam.x, y: S.cam.y, w: vw, h: vh };
    if (!mmDrag) {
      // the map shows everything on the board plus the visible area, with a margin
      const all = S.elements.length ? unionBounds(S.elements) : view;
      const x1 = Math.min(all.x, view.x), y1 = Math.min(all.y, view.y);
      const x2 = Math.max(all.x + all.w, view.x + view.w), y2 = Math.max(all.y + all.h, view.y + view.h);
      const W = mmSvg.clientWidth || 200, H = mmSvg.clientHeight || 130;
      let w = (x2 - x1) * 1.12, h = (y2 - y1) * 1.12;
      if (w / h > W / H) h = w * H / W; else w = h * W / H;
      mmView = { x: (x1 + x2) / 2 - w / 2, y: (y1 + y2) / 2 - h / 2, w, h };
    }
    const v = mmView;
    mmSvg.setAttribute('viewBox', `${r2(v.x)} ${r2(v.y)} ${r2(v.w)} ${r2(v.h)}`);
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    let h = '';
    for (const el of layered()) {
      const b = bounds(el);
      if (isLinear(el.type) || el.type === 'draw') {
        h += `<path d="M${(isLinear(el.type) ? arrowGeom(el).poly : el.pts.filter((_, i) => i % 4 === 0 || i === el.pts.length - 1)).map(p => `${r2(p[0])} ${r2(p[1])}`).join(' L')}" fill="none" stroke="${color(el.stroke)}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
        continue;
      }
      const fill = el.type === 'sticky' ? noteFill(el.note) : isFrame(el.type) ? (el.fill !== 'none' ? tint(el.fill) : frameFill()) : el.type === 'image' ? tint('gray') : el.fill && el.fill !== 'none' ? tint(el.fill) : 'none';
      const stroke = isFrame(el.type) ? frameLine() : el.type === 'sticky' || el.type === 'image' ? 'none' : color(el.stroke);
      h += `<rect x="${r2(b.x)}" y="${r2(b.y)}" width="${r2(b.w)}" height="${r2(b.h)}" fill="${fill}" stroke="${stroke}" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    }
    h += `<rect x="${r2(view.x)}" y="${r2(view.y)}" width="${r2(view.w)}" height="${r2(view.h)}" fill="${acc}" fill-opacity=".1" stroke="${acc}" stroke-width="1.5" rx="${r2(4 * v.w / 200)}" vector-effect="non-scaling-stroke"/>`;
    mmSvg.innerHTML = h;
  }
  function minimapGo(e) {
    const r = mmSvg.getBoundingClientRect();
    if (!mmView || !r.width) return;
    const wx = mmView.x + (e.clientX - r.left) / r.width * mmView.w, wy = mmView.y + (e.clientY - r.top) / r.height * mmView.h;
    S.cam = { ...S.cam, x: wx - board.clientWidth / 2 / S.cam.z, y: wy - board.clientHeight / 2 / S.cam.z };
    scheduleSave();
    render(false);
  }
  mmSvg.addEventListener('pointerdown', e => {
    e.preventDefault();
    mmDrag = true;
    try { mmSvg.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    minimapGo(e);
  });
  mmSvg.addEventListener('pointermove', e => { if (mmDrag) minimapGo(e); });
  const mmEnd = () => { if (mmDrag) { mmDrag = false; render(false); } };
  mmSvg.addEventListener('pointerup', mmEnd);
  mmSvg.addEventListener('pointercancel', mmEnd);
  window.addEventListener('pointerup', mmEnd);

  /* ---------------- boards ---------------- */
  const boardsPanel = $('#boards-panel'), boardList = $('#board-list'), boardMenu = $('#board-menu'), boardNameBtn = $('#board-name');
  function uniqueName(base) {
    const names = new Set(boards.list.map(b => b.name));
    if (!names.has(base)) return base;
    let n = 2;
    while (names.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }
  function showBoardName() {
    const m = currentMeta();
    $('#board-name-text').textContent = m ? m.name : '';
    document.title = m ? `${m.name} · ${APP_NAME}` : APP_NAME;
  }
  function when(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return 'Edited just now';
    if (s < 3600) return `Edited ${Math.floor(s / 60)} min ago`;
    if (s < 86400) { const h = Math.floor(s / 3600); return `Edited ${h} hour${h === 1 ? '' : 's'} ago`; }
    if (s < 172800) return 'Edited yesterday';
    return `Edited ${new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }
  const storedCache = new Map(); // id -> { updated, els, files } for boards that are not open
  function storedBoard(m) {
    const hit = storedCache.get(m.id);
    if (hit && hit.updated === m.updated) return hit;
    let els = [], files = {};
    try { els = cleanElements(readJSON(boardKey(m.id))?.elements); files = cleanFiles(readJSON(filesKey(m.id))); } catch { /* shown empty */ }
    const out = { updated: m.updated, els, files };
    storedCache.set(m.id, out);
    return out;
  }
  function storageUse() {
    let chars = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('whiteboard.')) chars += k.length + (localStorage.getItem(k) || '').length;
      }
    } catch { /* unknown */ }
    return chars; // browsers allow about five million characters per site
  }
  function renderBoards() {
    const list = [...boards.list].sort((a, b) => b.updated - a.updated);
    boardList.innerHTML = list.map(m => {
      const cur = m.id === boards.current;
      const data = cur ? { els: clone(S.elements), files: S.files } : storedBoard(m);
      const n = data.els.length;
      return `<li class="board-item${cur ? ' current' : ''}">
        <button type="button" class="board-open" data-id="${m.id}"${cur ? ' aria-current="true"' : ''} aria-label="${esc(`${m.name}, ${when(m.updated).toLowerCase()}, ${n} item${n === 1 ? '' : 's'}${cur ? ', open now' : ''}`)}">
          <span class="thumb">${previewSVG(data.els.map(e => clone(e)), data.files)}</span>
          <span class="b-meta"><span class="b-name">${esc(m.name)}</span><span class="b-when">${when(m.updated)} · ${n} item${n === 1 ? '' : 's'}</span></span>
        </button>
        <button type="button" class="icon-btn board-more" data-id="${m.id}" aria-haspopup="menu" aria-label="${esc(`More for ${m.name}`)}" title="Rename, duplicate or delete"><svg viewBox="0 0 24 24"><circle class="solid" cx="6" cy="12" r="1.7"></circle><circle class="solid" cx="12" cy="12" r="1.7"></circle><circle class="solid" cx="18" cy="12" r="1.7"></circle></svg></button>
      </li>`;
    }).join('');
    const used = storageUse(), limit = 5 * 1024 * 1024;
    const size = v => (v < 1048576 ? `${Math.max(1, Math.round(v / 1024))} KB` : `${(v / 1048576).toFixed(1)} MB`);
    $('#storage-text').textContent = `${size(used)} of about 5 MB used on this device`;
    $('#storage-bar').style.width = `${Math.min(100, used / limit * 100)}%`;
    $('#storage-bar').classList.toggle('full', used > limit * 0.85);
  }
  function openBoards() {
    if (editing) finishEdit();
    boardMenu.hidden = true;
    renderBoards();
    boardsPanel.hidden = false;
    boardNameBtn.setAttribute('aria-expanded', 'true');
    const cur = boardList.querySelector('[aria-current="true"]') || boardList.querySelector('.board-open');
    if (cur) cur.focus({ preventScroll: true });
  }
  function closeBoards() {
    boardsPanel.hidden = true;
    boardMenu.hidden = true;
    boardNameBtn.setAttribute('aria-expanded', 'false');
  }
  function leaveBoard() {
    if (editing) finishEdit();
    if (drag) cancelDrag();
    closeFind();
    clearTimeout(saveTimer); saveTimer = 0;
    save();
    histories.set(boards.current, { undo: [...undoStack], redo: [...redoStack] });
  }
  function afterBoardChange() {
    showBoardName();
    render();
    updatePanel();
    updateHistoryButtons();
    try { writeIndex(); } catch { /* reported by the next save */ }
    if (!boardsPanel.hidden) renderBoards();
  }
  function switchBoard(id) {
    if (id === boards.current) { closeBoards(); return; }
    leaveBoard();
    openBoard(id);
    afterBoardChange();
    closeBoards();
    try { board.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  function newBoard() {
    leaveBoard();
    const meta = newBoardMeta(uniqueName('Untitled board'));
    boards.list.push(meta);
    openBoard(meta.id);
    save();
    afterBoardChange();
    closeBoards();
    renameInline(boardNameBtn, meta.id); // name it right away
  }
  function duplicateBoard(id) {
    const src = boards.list.find(b => b.id === id);
    if (!src) return;
    if (id === boards.current) { clearTimeout(saveTimer); saveTimer = 0; save(); }
    const meta = newBoardMeta(uniqueName(`${src.name} copy`));
    try {
      const data = localStorage.getItem(boardKey(id)) || JSON.stringify({ elements: [], cam: null });
      localStorage.setItem(boardKey(meta.id), data);
      const files = localStorage.getItem(filesKey(id));
      if (files) localStorage.setItem(filesKey(meta.id), files);
      boards.list.push(meta);
      writeIndex();
      toast(`Duplicated as “${meta.name}”`);
    } catch {
      try { localStorage.removeItem(boardKey(meta.id)); localStorage.removeItem(filesKey(meta.id)); } catch { /* ignore */ }
      toast('There is not enough storage on this device to duplicate this board.');
    }
    if (!boardsPanel.hidden) renderBoards();
  }
  function deleteBoard(id) {
    const meta = boards.list.find(b => b.id === id);
    if (!meta) return;
    const cur = id === boards.current;
    if (cur) leaveBoard();
    // keep what is needed to bring it back
    const keep = { meta: { ...meta }, board: localStorage.getItem(boardKey(id)), files: localStorage.getItem(filesKey(id)), history: histories.get(id), wasCurrent: cur };
    try { localStorage.removeItem(boardKey(id)); localStorage.removeItem(filesKey(id)); } catch { /* ignore */ }
    boards.list = boards.list.filter(b => b !== meta);
    histories.delete(id);
    storedCache.delete(id);
    if (!boards.list.length) {
      const fresh = newBoardMeta('Untitled board');
      boards.list.push(fresh);
      keep.replacement = fresh.id;
    }
    if (cur) {
      const next = [...boards.list].sort((a, b) => b.updated - a.updated)[0];
      openBoard(next.id);
    }
    afterBoardChange();
    toast(`Deleted “${meta.name}”`, 'Undo', () => restoreBoard(keep), 6000);
  }
  function restoreBoard(keep) {
    try {
      if (keep.board) localStorage.setItem(boardKey(keep.meta.id), keep.board);
      if (keep.files) localStorage.setItem(filesKey(keep.meta.id), keep.files);
    } catch { toast('There is not enough storage on this device to bring the board back.'); return; }
    boards.list.push(keep.meta);
    if (keep.history) histories.set(keep.meta.id, keep.history);
    // an empty board made only because the last one was deleted goes away again
    if (keep.replacement && keep.replacement === boards.current && !S.elements.length) {
      boards.list = boards.list.filter(b => b.id !== keep.replacement);
      histories.delete(keep.replacement);
      try { localStorage.removeItem(boardKey(keep.replacement)); } catch { /* ignore */ }
      openBoard(keep.meta.id);
      afterBoardChange();
      return;
    }
    if (keep.wasCurrent) switchBoard(keep.meta.id);
    else afterBoardChange();
  }
  function renameBoard(id, name) {
    const m = boards.list.find(b => b.id === id);
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!m || !name || name === m.name) return;
    m.name = name;
    try { writeIndex(); } catch { /* reported by the next save */ }
    showBoardName();
    if (!boardsPanel.hidden) renderBoards();
  }
  // rename in place: a text field over the name
  function renameInline(anchor, id) {
    const m = boards.list.find(b => b.id === id);
    if (!m) return;
    const r = anchor.getBoundingClientRect(), host = app.getBoundingClientRect();
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'rename-input';
    input.value = m.name;
    input.maxLength = 80;
    input.setAttribute('aria-label', 'Board name');
    Object.assign(input.style, { left: `${r.left - host.left}px`, top: `${r.top - host.top}px`, width: `${Math.max(r.width, 180)}px`, height: `${r.height}px` });
    app.appendChild(input);
    input.focus();
    input.select();
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      if (ok) renameBoard(id, input.value);
      input.remove();
      if (document.activeElement === document.body) (boardsPanel.hidden ? boardNameBtn : boardList.querySelector(`[data-id="${id}"]`) || boardNameBtn).focus({ preventScroll: true });
    };
    input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }
  boardNameBtn.addEventListener('click', e => {
    if (e.detail > 1) return; // the second click of a double-click renames instead
    if (boardsPanel.hidden) { closeMenus(); openBoards(); } else closeBoards();
  });
  boardNameBtn.addEventListener('dblclick', () => { closeBoards(); renameInline(boardNameBtn, boards.current); });
  boardNameBtn.addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); closeBoards(); renameInline(boardNameBtn, boards.current); } });
  $('#board-new').addEventListener('click', newBoard);
  boardList.addEventListener('click', e => {
    const more = e.target.closest('.board-more');
    if (more) {
      const r = more.getBoundingClientRect(), host = app.getBoundingClientRect();
      boardMenu.dataset.id = more.dataset.id;
      boardMenu.hidden = false;
      boardMenu.style.left = `${Math.min(r.right - host.left - 170, host.width - 180)}px`;
      boardMenu.style.top = `${r.bottom - host.top + 4}px`;
      boardMenu.querySelector('button').focus({ preventScroll: true });
      return;
    }
    const open = e.target.closest('.board-open');
    if (open) switchBoard(open.dataset.id);
  });
  boardMenu.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = boardMenu.dataset.id;
    boardMenu.hidden = true;
    if (b.dataset.act === 'rename') {
      const row = boardList.querySelector(`.board-open[data-id="${id}"] .b-name`);
      renameInline(row || boardNameBtn, id);
    } else if (b.dataset.act === 'duplicate') duplicateBoard(id);
    else if (b.dataset.act === 'delete') deleteBoard(id);
  });
  for (const el of [boardsPanel, boardMenu]) {
    el.addEventListener('keydown', e => {
      if (e.target.classList.contains('rename-input')) return;
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!boardMenu.hidden) { boardMenu.hidden = true; const m = boardList.querySelector(`.board-more[data-id="${boardMenu.dataset.id}"]`); if (m) m.focus(); return; }
        closeBoards();
        boardNameBtn.focus();
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && el === boardMenu) {
        e.preventDefault();
        const items = [...boardMenu.querySelectorAll('button')];
        const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    });
  }
  document.addEventListener('pointerdown', e => {
    if (boardsPanel.hidden) return;
    if (boardsPanel.contains(e.target) || boardMenu.contains(e.target) || boardNameBtn.contains(e.target) || e.target.classList?.contains('rename-input')) return;
    closeBoards();
  });

  /* ---------------- view menu: minimap, frames ---------------- */
  function showViewState() {
    $('#minimap-item').setAttribute('aria-checked', String(minimapOn()));
  }
  function fillFramesMenu() {
    const frames = S.elements.filter(e => isFrame(e.type));
    const box = $('#frames-items');
    box.innerHTML = frames.slice(0, 12).map(f => `<button type="button" role="menuitem" data-frame="${f.id}"><span>${esc(fitTitle(f.text || 'Frame', 170))}</span></button>`).join('');
    $('#frames-label').hidden = !frames.length;
  }
  function zoomToSelection() {
    const els = selectedEls();
    if (els.length) zoomToFit(withContents(els));
  }

  /* ---------------- presenting ---------------- */
  const presBar = $('#present-bar');
  const LASER_MS = 700, LASER = '#ff3b3b';
  let pres = null; // { slides, i, cam0, sel0, laser, trail, head, down }
  // slides: the frames in reading order (rows from the top, left to right), or the whole board
  function slidesOf() {
    const frames = S.elements.filter(e => isFrame(e.type));
    if (frames.length) {
      const hs = frames.map(f => f.h).sort((a, b) => a - b), med = hs[hs.length >> 1];
      const rows = [];
      for (const f of [...frames].sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2))) {
        const cy = f.y + f.h / 2, row = rows[rows.length - 1];
        if (row && cy - row.cy <= med * 0.5) row.items.push(f); else rows.push({ cy, items: [f] });
      }
      return rows.flatMap(r => r.items.sort((a, b) => a.x - b.x)).map(f => ({ id: f.id, title: f.text || 'Frame', box: { x: f.x, y: f.y, w: f.w, h: f.h } }));
    }
    const b = unionBounds(S.elements);
    return b ? [{ id: null, title: currentMeta()?.name || 'Board', box: b }] : [];
  }
  function slideCam(box) {
    const vw = board.clientWidth, vh = board.clientHeight;
    const padX = Math.min(64, vw * 0.06), padTop = 44, padBottom = (presBar.offsetHeight || 52) + 34;
    const z = clamp(Math.min((vw - 2 * padX) / Math.max(box.w, 1), (vh - padTop - padBottom) / Math.max(box.h, 1)), MIN_Z, MAX_Z);
    const areaCy = padTop + (vh - padTop - padBottom) / 2;
    return { x: box.x + box.w / 2 - vw / 2 / z, y: box.y + box.h / 2 - areaCy / z, z };
  }
  function startPresenting() {
    if (pres) return;
    if (editing) finishEdit();
    if (drag) cancelDrag();
    closeMenus();
    closeFind();
    const slides = slidesOf();
    if (!slides.length) { toast('Add something to the board first, then present it.'); return; }
    // start at the selected frame, if there is one
    const selFrame = selectedEls().find(e => isFrame(e.type));
    const i = selFrame ? Math.max(0, slides.findIndex(s => s.id === selFrame.id)) : 0;
    pres = { slides, i, cam0: { ...S.cam }, sel0: new Set(selected), laser: false, trail: [], head: null, down: null };
    selected = new Set();
    hoverId = null;
    app.classList.add('presenting');
    presBar.hidden = false;
    $('#pres-full').hidden = !document.fullscreenEnabled;
    $('#pres-laser').setAttribute('aria-pressed', 'false');
    showSlide();
    $(slides.length > 1 ? '#pres-next' : '#pres-end').focus({ preventScroll: true });
  }
  function showSlide() {
    const s = pres.slides[pres.i];
    pres.trail = [];
    $('#pres-count').textContent = `${pres.i + 1} / ${pres.slides.length}`;
    $('#pres-title').textContent = s.title;
    $('#pres-prev').disabled = pres.i === 0;
    $('#pres-next').disabled = pres.i === pres.slides.length - 1;
    animateCamera(slideCam(s.box), 420);
    announce(`Slide ${pres.i + 1} of ${pres.slides.length}: ${s.title}`);
    render(false);
  }
  function presGo(to) {
    const n = clamp(to, 0, pres.slides.length - 1);
    if (n !== pres.i) { pres.i = n; showSlide(); }
  }
  function stopPresenting() {
    if (!pres) return;
    const p = pres;
    pres = null;
    app.classList.remove('presenting', 'laser');
    presBar.hidden = true;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    selected = new Set([...p.sel0].filter(id => byId(id)));
    animateCamera(p.cam0, 380);
    render();
    updatePanel();
    announce('Presentation ended');
    try { $('#present-btn').focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  function setLaser(on) {
    if (!pres) return;
    pres.laser = on;
    pres.trail = [];
    pres.head = null;
    $('#pres-laser').setAttribute('aria-pressed', String(on));
    app.classList.toggle('laser', on);
    announce(on ? 'Laser pointer on' : 'Laser pointer off');
    render(false);
  }
  let laserRaf = 0;
  function laserTick() {
    if (laserRaf) return;
    laserRaf = requestAnimationFrame(() => {
      laserRaf = 0;
      if (!pres) return;
      const now = performance.now();
      pres.trail = pres.trail.filter(p => now - p.t < LASER_MS);
      render(false);
      if (pres.trail.length) laserTick();
    });
  }
  function laserAdd(e) {
    const sp = screenPoint(e);
    pres.head = sp;
    pres.trail.push({ x: sp.x, y: sp.y, t: performance.now() });
    if (pres.trail.length > 240) pres.trail.shift();
    laserTick();
  }
  function laserSVG() {
    if (!pres || !pres.laser) return '';
    const tr = pres.trail, now = performance.now();
    let h = '';
    for (let i = 1; i < tr.length; i++) {
      const a = tr[i - 1], b = tr[i], k = 1 - (now - b.t) / LASER_MS;
      if (k <= 0) continue;
      h += `<path d="M${r2(a.x)} ${r2(a.y)}L${r2(b.x)} ${r2(b.y)}" stroke="${LASER}" stroke-opacity="${r2(0.85 * k)}" stroke-width="${r2(2 + 5 * k)}" stroke-linecap="round"/>`;
    }
    if (pres.head) h += `<circle cx="${r2(pres.head.x)}" cy="${r2(pres.head.y)}" r="14" fill="${LASER}" fill-opacity=".18"/><circle cx="${r2(pres.head.x)}" cy="${r2(pres.head.y)}" r="6.5" fill="${LASER}" stroke="#fff" stroke-width="1.5"/>`;
    return h;
  }
  function presPointerDown(e) {
    e.preventDefault();
    try { board.focus({ preventScroll: true }); } catch { /* ignore */ }
    pres.down = { ...screenPoint(e), touch: e.pointerType === 'touch' };
    if (pres.laser) laserAdd(e);
  }
  function presPointerMove(e) {
    if (!pres.laser || !(e.target === board || board.contains(e.target))) return;
    // a mouse points without pressing; a finger only while it touches
    if (e.pointerType !== 'touch' || pres.down) laserAdd(e);
  }
  function presPointerUp(e) {
    const d = pres.down;
    pres.down = null;
    if (!d) return;
    if (pres.laser) { if (d.touch) { pres.head = null; render(false); } return; }
    const sp = screenPoint(e), dx = sp.x - d.x, dy = sp.y - d.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) { presGo(pres.i + (dx < 0 ? 1 : -1)); return; } // swipe
    if (Math.hypot(dx, dy) > 10) return;
    // a tap on the left third goes back, anywhere else goes on
    presGo(pres.i + (d.touch && d.x < board.clientWidth / 3 ? -1 : 1));
  }
  function presKey(e) {
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); stopPresenting(); return; }
    if (k === 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return;
    // the buttons in the bar answer Enter and Space themselves
    if ((k === 'Enter' || k === ' ') && e.target instanceof HTMLButtonElement) return;
    if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === 'Enter' || (k === ' ' && !e.shiftKey)) { e.preventDefault(); presGo(pres.i + 1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace' || (k === ' ' && e.shiftKey)) { e.preventDefault(); presGo(pres.i - 1); }
    else if (k === 'Home') { e.preventDefault(); presGo(0); }
    else if (k === 'End') { e.preventDefault(); presGo(pres.slides.length - 1); }
    else if (k.toLowerCase() === 'k') { e.preventDefault(); setLaser(!pres.laser); }
  }
  $('#present-btn').addEventListener('click', startPresenting);
  $('#pres-prev').addEventListener('click', () => presGo(pres.i - 1));
  $('#pres-next').addEventListener('click', () => presGo(pres.i + 1));
  $('#pres-laser').addEventListener('click', () => setLaser(!pres.laser));
  $('#pres-end').addEventListener('click', stopPresenting);
  $('#pres-full').addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => toast('Full screen is not available here.'));
  });
  window.addEventListener('resize', () => { if (pres) { S.cam = slideCam(pres.slides[pres.i].box); render(); } });
  board.addEventListener('pointerleave', () => { if (pres && pres.laser && pres.head && !pres.down) { pres.head = null; render(false); } });

  /* ---------------- export: SVG and PNG ---------------- */
  const safeName = s => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'board';
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  // what an export shows: the board, the selection (with what its frames hold) or one frame
  function exportItems(scope) {
    if (scope === 'selection') return withContents(selectedEls());
    if (scope.startsWith('frame:')) { const f = byId(scope.slice(6)); return f ? withContents([f]) : []; }
    return S.elements;
  }
  function exportSVG({ scope = 'board', bg = true, dark = theme === 'dark' } = {}) {
    if (editing) finishEdit();
    const els = exportItems(scope);
    if (!els.length) return null;
    const t0 = theme;
    theme = dark ? 'dark' : 'light';
    inlineImages = true;
    try {
      const b = unionBounds(els);
      const frames = els.filter(e => isFrame(e.type));
      const pad = 32, top = frames.length ? 26 : 0;
      const x = b.x - pad, y = b.y - pad - top, w = Math.ceil(b.w + 2 * pad), h = Math.ceil(b.h + 2 * pad + top);
      const muted = theme === 'dark' ? '#a0a5b0' : '#687080';
      const body = layered(els).map(el => elementSVG(el)).join('');
      const titles = frames.map(f => `<text x="${r2(f.x + 1)}" y="${r2(f.y - 9)}" font-family="${FONTS.sans}" font-size="15" font-weight="600" fill="${muted}">${esc(f.text || 'Frame')}</text>`).join('');
      const defs = '<defs><filter id="note-shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#000" flood-opacity="0.16"/></filter></defs>';
      const back = bg ? `<rect x="${r2(x)}" y="${r2(y)}" width="${w}" height="${h}" fill="${boardColor()}"/>` : '';
      // vote results belong in the picture: the same badges as on the board, at board scale
      const badges = els.filter(e => e.votes > 0).map(el => {
        const eb = bounds(el), label = el.votes > 99 ? '99+' : String(el.votes), r = label.length > 1 ? 13 + (label.length - 2) * 3 : 12;
        return `<g><circle cx="${r2(eb.x + eb.w - 2)}" cy="${r2(eb.y + 2)}" r="${r}" fill="${VOTE_COLOR[theme]}" stroke="${bg ? boardColor() : '#fff'}" stroke-width="2"/><text x="${r2(eb.x + eb.w - 2)}" y="${r2(eb.y + 2.5)}" font-family="${FONTS.sans}" font-size="12.5" font-weight="700" fill="#fff" text-anchor="middle" dominant-baseline="central">${label}</text></g>`;
      }).join('');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r2(x)} ${r2(y)} ${w} ${h}" width="${w}" height="${h}">${defs}${back}${body}${titles}${badges}</svg>`;
      return { svg, w, h, count: els.length };
    } finally {
      theme = t0;
      inlineImages = false;
    }
  }
  // the largest canvas browsers reliably draw: 16 000 px a side, 64 million pixels
  const pngScale = (r, scale) => Math.max(0.1, Math.min(scale, 16000 / r.w, 16000 / r.h, Math.sqrt(64e6 / (r.w * r.h))));
  async function svgToPNG(r, scale) {
    const s = pngScale(r, scale);
    const url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = url; });
      const c = document.createElement('canvas');
      c.width = Math.round(r.w * s);
      c.height = Math.round(r.h * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
      if (!blob) throw new Error('no png');
      return blob;
    } finally { URL.revokeObjectURL(url); }
  }
  async function copyBlob(blob, what) {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast(`Copied ${what} as a picture`);
      return true;
    } catch {
      toast('This browser does not allow copying pictures here. Use Download instead.');
      return false;
    }
  }
  // Ctrl + Shift + C: the selection or the whole board, as on screen, at 2x
  async function copyPNG() {
    const scope = selected.size ? 'selection' : 'board';
    const r = exportSVG({ scope, bg: true, dark: theme === 'dark' });
    if (!r) { toast('The board is empty, so there is nothing to copy.'); return; }
    try { await copyBlob(await svgToPNG(r, 2), scope === 'selection' ? 'the selection' : 'the board'); } catch { toast('The picture could not be made.'); }
  }
  const exportDlg = $('#export');
  const ex = { fmt: 'png', scope: 'board', bg: true, dark: false, scale: 2, ret: null };
  function fillExportScopes() {
    const sel = $('#ex-scope');
    const frames = S.elements.filter(e => isFrame(e.type));
    const opts = [['board', 'Whole board']];
    if (selected.size) opts.push(['selection', `Selection (${selected.size} item${selected.size === 1 ? '' : 's'})`]);
    for (const f of frames) opts.push([`frame:${f.id}`, `Frame: ${f.text || 'Frame'}`]);
    sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    if (!opts.some(o => o[0] === ex.scope)) ex.scope = 'board';
    sel.value = ex.scope;
  }
  function updateExport() {
    for (const b of $$('#export [data-fmt]')) b.setAttribute('aria-pressed', String(b.dataset.fmt === ex.fmt));
    for (const b of $$('#export [data-extheme]')) b.setAttribute('aria-pressed', String((b.dataset.extheme === 'dark') === ex.dark));
    for (const b of $$('#export [data-scale]')) b.setAttribute('aria-pressed', String(Number(b.dataset.scale) === ex.scale));
    $('#ex-scale-row').hidden = ex.fmt !== 'png';
    $('#ex-bg').checked = ex.bg;
    $('#ex-copy').hidden = ex.fmt !== 'png';
    const r = exportSVG(ex);
    const img = $('#ex-img'), pv = $('#ex-preview');
    pv.classList.toggle('dark', ex.dark);
    pv.classList.toggle('see-through', !ex.bg);
    if (!r) {
      img.hidden = true;
      $('#ex-size').textContent = 'Nothing to export';
      $('#ex-download').disabled = $('#ex-copy').disabled = true;
      return;
    }
    img.hidden = false;
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(r.svg)}`;
    const s = ex.fmt === 'png' ? pngScale(r, ex.scale) : 1;
    $('#ex-size').textContent = `${Math.round(r.w * s)} × ${Math.round(r.h * s)} px · ${r.count} item${r.count === 1 ? '' : 's'}`;
    $('#ex-download').disabled = $('#ex-copy').disabled = false;
    $('#ex-download').textContent = `Download ${ex.fmt.toUpperCase()}`;
  }
  function openExport() {
    if (pres) return;
    if (editing) finishEdit();
    closeMenus();
    ex.dark = theme === 'dark';
    ex.scope = selected.size ? 'selection' : 'board';
    fillExportScopes();
    ex.ret = document.activeElement;
    exportDlg.hidden = false;
    updateExport();
    $('#ex-download').focus({ preventScroll: true });
  }
  function closeExport() {
    if (exportDlg.hidden) return;
    exportDlg.hidden = true;
    $('#ex-img').removeAttribute('src');
    restoreFocus(ex.ret);
  }
  function exportFileName() {
    const base = safeName(currentMeta()?.name);
    if (ex.scope.startsWith('frame:')) return `${base} - ${safeName(byId(ex.scope.slice(6))?.text || 'Frame')}`;
    return ex.scope === 'selection' ? `${base} - selection` : base;
  }
  exportDlg.addEventListener('click', e => {
    const f = e.target.closest('[data-fmt]'), t = e.target.closest('[data-extheme]'), s = e.target.closest('[data-scale]');
    if (f) { ex.fmt = f.dataset.fmt; updateExport(); }
    if (t) { ex.dark = t.dataset.extheme === 'dark'; updateExport(); }
    if (s) { ex.scale = Number(s.dataset.scale); updateExport(); }
  });
  $('#ex-scope').addEventListener('change', e => { ex.scope = e.target.value; updateExport(); });
  $('#ex-bg').addEventListener('change', e => { ex.bg = e.target.checked; updateExport(); });
  $('#ex-close').addEventListener('click', closeExport);
  $('#ex-download').addEventListener('click', async () => {
    const r = exportSVG(ex);
    if (!r) return;
    const name = exportFileName();
    if (ex.fmt === 'svg') { download(new Blob([r.svg], { type: 'image/svg+xml' }), `${name}.svg`); toast(`Saved ${name}.svg`); return; }
    try { download(await svgToPNG(r, ex.scale), `${name}.png`); toast(`Saved ${name}.png`); } catch { toast('The picture could not be made.'); }
  });
  $('#ex-copy').addEventListener('click', async () => {
    const r = exportSVG(ex);
    if (!r) return;
    try { if (await copyBlob(await svgToPNG(r, ex.scale), ex.scope === 'selection' ? 'the selection' : ex.scope === 'board' ? 'the board' : 'the frame')) closeExport(); } catch { toast('The picture could not be made.'); }
  });
  exportDlg.addEventListener('pointerdown', e => { if (e.target === exportDlg) closeExport(); });
  trapFocus(exportDlg, closeExport);

  // after a dialog: back to the control that opened it, or to the board
  function restoreFocus(el) {
    const ok = el && el !== document.body && typeof el.focus === 'function' && document.contains(el) && !el.closest('[hidden]');
    try { (ok ? el : board).focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  // keyboard users stay inside an open dialog; Escape closes it
  function trapFocus(dlg, close) {
    dlg.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key !== 'Tab') return;
      const items = [...dlg.querySelectorAll('button, select, input, [tabindex="0"]')].filter(b => !b.disabled && !b.closest('[hidden]') && b.offsetParent !== null);
      const i = items.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1]?.focus(); }
      else if (!e.shiftKey && i === items.length - 1) { e.preventDefault(); items[0]?.focus(); }
    });
  }

  /* ---------------- board files ---------------- */
  const BOARD_FILE = 'boardvelt-board';
  const BOARD_FILE_KINDS = [BOARD_FILE, 'whiteboard-board']; // also open files saved under the working title
  const boardFileInput = $('#board-file-input');
  const isBoardFile = f => /\.json$/i.test(f.name) || f.type === 'application/json';
  function saveBoardFile() {
    if (editing) finishEdit();
    const used = new Set(S.elements.filter(e => e.type === 'image').map(e => e.fileId));
    const name = currentMeta()?.name || 'Board';
    const data = { kind: BOARD_FILE, version: 1, name, saved: new Date().toISOString(), elements: S.elements, files: Object.fromEntries(Object.entries(S.files).filter(([id]) => used.has(id))) };
    download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `${safeName(name)}.json`);
    toast(`Saved “${name}” as a file`);
  }
  async function openBoardFiles(list) {
    let opened = 0;
    for (const f of [...list].slice(0, 5)) {
      let data = null;
      try { data = JSON.parse(await f.text()); } catch { /* reported below */ }
      if (!data || typeof data !== 'object' || !BOARD_FILE_KINDS.includes(data.kind) || !Array.isArray(data.elements)) {
        toast(`“${f.name}” is not a board file from this app.`);
        continue;
      }
      const files = cleanFiles(data.files);
      // pictures whose image data is missing are left out
      const elements = cleanElements(data.elements).filter(e => e.type !== 'image' || files[e.fileId]);
      const name = uniqueName(String(data.name || f.name.replace(/\.json$/i, '')).trim().slice(0, 80) || 'Opened board');
      const meta = newBoardMeta(name);
      try {
        localStorage.setItem(boardKey(meta.id), JSON.stringify({ elements, cam: null }));
        if (Object.keys(files).length) localStorage.setItem(filesKey(meta.id), JSON.stringify(files));
      } catch {
        try { localStorage.removeItem(boardKey(meta.id)); localStorage.removeItem(filesKey(meta.id)); } catch { /* ignore */ }
        toast(`There is not enough storage on this device to open “${f.name}”.`);
        continue;
      }
      leaveBoard();
      boards.list.push(meta);
      openBoard(meta.id);
      afterBoardChange();
      closeBoards();
      if (S.elements.length) zoomToFit();
      opened++;
      toast(`Opened “${name}” as a new board${elements.length < data.elements.length ? ` (${data.elements.length - elements.length} item${data.elements.length - elements.length === 1 ? '' : 's'} could not be read)` : ''}`);
    }
    return opened;
  }
  boardFileInput.addEventListener('change', () => {
    if (boardFileInput.files.length) openBoardFiles(boardFileInput.files);
    boardFileInput.value = '';
  });

  /* ---------------- keyboard shortcuts ---------------- */
  const helpDlg = $('#help');
  let helpReturn = null;
  function openHelp() {
    if (pres) return;
    closeMenus();
    helpReturn = document.activeElement;
    helpDlg.hidden = false;
    $('#help-close').focus({ preventScroll: true });
  }
  function closeHelp() {
    if (helpDlg.hidden) return;
    helpDlg.hidden = true;
    restoreFocus(helpReturn);
  }
  $('#help-close').addEventListener('click', closeHelp);
  helpDlg.addEventListener('pointerdown', e => { if (e.target === helpDlg) closeHelp(); });
  trapFocus(helpDlg, closeHelp);

  /* ---------------- main menu, theme and grid ---------------- */
  const mainMenu = $('#main-menu'), menuBtn = $('#menu-btn');
  function showMainMenuState() {
    for (const b of $$('#main-menu [data-theme-pick]')) b.setAttribute('aria-checked', String(b.dataset.themePick === S.theme));
    for (const b of $$('#main-menu [data-grid-pick]')) b.setAttribute('aria-checked', String(b.dataset.gridPick === S.grid));
  }
  function openMainMenu() {
    closeMenus();
    showMainMenuState();
    mainMenu.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    mainMenu.querySelector('button').focus({ preventScroll: true });
  }
  function closeMainMenu(focusBtn) {
    if (mainMenu.hidden) return;
    mainMenu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
    if (focusBtn) menuBtn.focus({ preventScroll: true });
  }
  function setTheme(v) {
    S.theme = v;
    applyTheme();
    buildSwatches();
    render();
    updatePanel();
    if (!boardsPanel.hidden) renderBoards();
    showMainMenuState();
    scheduleSave();
  }
  function setGrid(v) {
    S.grid = v;
    $('#grid').style.display = v === 'none' ? 'none' : '';
    showMainMenuState();
    render(false);
    scheduleSave();
  }
  const MENU_CMDS = {
    present: startPresenting, export: openExport, copy: copyPNG, save: saveBoardFile,
    open: () => boardFileInput.click(), help: openHelp,
  };
  menuBtn.addEventListener('click', () => { if (mainMenu.hidden) openMainMenu(); else closeMainMenu(); });
  mainMenu.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.themePick) { setTheme(b.dataset.themePick); return; }
    if (b.dataset.gridPick) { setGrid(b.dataset.gridPick); return; }
    const cmd = MENU_CMDS[b.dataset.cmd];
    closeMainMenu(true); // dialogs hand focus back to the menu button
    if (cmd) cmd();
  });
  mainMenu.addEventListener('keydown', e => {
    e.stopPropagation();
    const items = [...mainMenu.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); closeMainMenu(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Tab') closeMainMenu();
  });
  document.addEventListener('pointerdown', e => {
    if (!mainMenu.hidden && !mainMenu.contains(e.target) && !menuBtn.contains(e.target)) closeMainMenu();
  });

  /* ---------------- start ---------------- */
  load();
  $('#grid').style.display = S.grid === 'none' ? 'none' : '';
  buildSwatches();
  showBoardName();
  darkQuery.addEventListener('change', () => { applyTheme(); buildSwatches(); render(); updatePanel(); if (!boardsPanel.hidden) renderBoards(); });
  window.addEventListener('resize', () => render(false));
  setTool('select');
  showSnap();
  showViewState();
  showTimer();
  if (timer.running) startTicking();
  updateHistoryButtons();
  if (!storageOk) { saveState.textContent = 'Not saved'; saveState.classList.add('bad'); }
  render();

  // read-only view for automated checks
  window.__board = {
    elements: () => clone(S.elements),
    camera: () => ({ ...S.cam }),
    selection: () => [...selected],
    tool: () => tool,
    boards: () => clone(boards),
    files: () => Object.keys(S.files),
    timer: () => ({ ...timerState(), leftNow: timeLeft() }),
    find: () => ({ hits: [...find.hits], i: find.i }),
  };
})();
