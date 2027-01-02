// Annotations: freehand highlighters (multiplied like real ink), a pen and a pencil, stored in page-relative
// coordinates (u across, v down from the top), rendered into per-page overlay textures.
//
// Strokes carry everything needed to draw them, so changing the tool settings later never changes old marks:
//   { tool, pts: [u, v, …], w (base width, fraction of page width), c: [r, g, b], a (alpha),
//     tip: 'round' | 'chisel', wf: [width factor per point] }
// A pencil stroke also has gf: [how much of the paper's tooth the graphite covers, per point, 0…1] and g (its
// lead grade). Strokes saved before pressure existed have only { tool, w, pts } and draw as they always did.
//
// Every stroke is drawn as the union of simple polygons with one winding (capsules for a round tip, swept
// nib rectangles for a chisel) filled once with the nonzero rule — so a stroke never darkens where it
// overlaps itself, and the very same outlines go into the exported PDF.

import * as THREE from 'three';
import * as store from './store.js';

import { drawHand, plan } from './hand.js';

import { notesOn } from './textmarks.js';


// ------------------------------------------------------------------ inks & settings
export const PEN_COLORS = [
  { id: 'ink', rgb: [30, 28, 52], name: 'Blue-black' },
  { id: 'black', rgb: [24, 23, 22], name: 'Black' },
  { id: 'red', rgb: [172, 36, 34], name: 'Red' },
  { id: 'blue', rgb: [28, 68, 168], name: 'Blue' },
  { id: 'green', rgb: [26, 104, 70], name: 'Green' },
  { id: 'mauve', rgb: [128, 92, 122], name: 'Mauve' },
];
// alpha is per colour: under multiply a pale yellow needs more ink than a pink to read the same
export const MARKER_COLORS = [
  { id: 'yellow', rgb: [255, 240, 130], a: 0.62, ui: '#f4e400', name: 'Yellow' },
  { id: 'pink', rgb: [255, 150, 200], a: 0.48, ui: '#ff5fa8', name: 'Pink' },
  { id: 'green', rgb: [176, 238, 142], a: 0.62, ui: '#5fd35a', name: 'Green' },
  { id: 'blue', rgb: [150, 208, 255], a: 0.55, ui: '#3fa9f5', name: 'Blue' },
  { id: 'orange', rgb: [255, 186, 104], a: 0.6, ui: '#ff9a2e', name: 'Orange' },
  { id: 'violet', rgb: [208, 176, 255], a: 0.55, ui: '#a77bff', name: 'Violet' },
];

// legacy look of strokes saved without their own colour
export const INKS = {
  pink: { rgb: [255, 150, 200], alpha: 0.48, width: 21 / 1024 },
  yellow: { rgb: [255, 240, 130], alpha: 0.8, width: 21 / 1024 },
  pen: { rgb: [30, 28, 52], alpha: 0.96, width: 2.4 / 1024 },
};

/**
 * Pencil leads. Graphite lies on the peaks of the paper's tooth and leaves the valleys white, so a pencil line
 * is grainy and its grey is mostly how much of the tooth it covers (cov, at an everyday pressure); where it lies
 * the graphite itself is dark. Harder leads (more clay) are paler, finer and cover less; softer ones darker and
 * broader. Measured against a printed page: 2H about L* 85, HB about 73, 2B about 66, 4B about 56.
 */
export const PENCIL_GRADES = [
  { id: '2H', rgb: [76, 78, 84], a: 0.86, w: 1.6, cov: 0.58, name: '2H, hard and pale' },
  { id: 'HB', rgb: [48, 48, 52], a: 0.92, w: 1.9, cov: 0.74, name: 'HB' },
  { id: '2B', rgb: [40, 40, 43], a: 0.94, w: 2.3, cov: 0.82, name: '2B' },
  { id: '4B', rgb: [30, 30, 33], a: 0.96, w: 2.8, cov: 0.9, name: '4B, soft and dark' },
];
// graphite takes its grey from the lead; the editor's red and blue pencils are waxier and a touch lighter
export const PENCIL_COLORS = [
  { id: 'graphite', rgb: null, ui: '#5a5b60', name: 'Graphite' },
  { id: 'red', rgb: [184, 50, 44], a: 0.9, name: 'Red' },
  { id: 'blue', rgb: [44, 84, 170], a: 0.9, name: 'Blue' },
];

export const TOOL_KIND = {
  pen: 'pen',
  'pen-arrow': 'pen',
  'pen-straight': 'pen',
  arrow: 'pen',
  pencil: 'pencil',
  'pencil-arrow': 'pencil',
  'pencil-straight': 'pencil',
  pink: 'marker',
  yellow: 'marker',
  'yellow-straight': 'marker',
  ruler: 'marker',
};
// One tool, more than one shape: the pen and the pencil can lay an arrow or a straight line without a second button,
// and each shape keeps the settings of the tool it belongs to.
export const BASE_TOOL = {
  'pen-arrow': 'pen',
  'pen-straight': 'pen',
  'pencil-arrow': 'pencil',
  'pencil-straight': 'pencil',
  'yellow-straight': 'yellow',
};
// The shapes that end in an arrowhead, drawn from the stroke's own last points.
export const ARROW = new Set(['arrow', 'pen-arrow', 'pencil-arrow']);
// The modes that tidy what she drew: a loose line comes out straight on release, and the arrow mode adds a head.
export const SNAP = new Set(['pen-straight', 'pencil-straight', 'yellow-straight', ...ARROW]);
// The arrow pen: it draws exactly as the pen draws, freehand and smooth, and its stroke ends in an arrowhead - for
// pointing at a line, a word, a passage. The head is drawn from the stroke's own last points, so it is there when the
// stroke is redrawn from what was saved, on any screen.
// Tools that lay a straight line: the ruler highlighter draws from where she presses to where she lifts, so a line of
// text is one stroke and not a wobble. `straight` is kept on the stroke, so a mark made with it is drawn as it was.
export const STRAIGHT = new Set(['ruler']);
const BASE_W = { pen: 2.4 / 1024, marker: 21 / 1024 };
/**
 * How strong a highlight is, for every colour and every stroke. One number, not a slider: a wash light enough that the
 * page's black letters keep their edge through it, strong enough that the band reads at a glance. The colour multiplies,
 * so the letters themselves stay as dark as they were printed and only the paper between them takes the tint.
 */
export const MARK_ALPHA = 0.55;
// ranges for the settings sliders (size is a multiple of the base width)
export const RANGES = {
  pen: { size: [0.4, 3.5] },
  pencil: { size: [0.5, 3] },
  marker: { size: [0.5, 1.8], opacity: [0.4, 1.25] },
  eraser: { size: [0.5, 3] },
};

const DEFAULTS = {
  pen: { color: 'ink', size: 1, pressure: 0.75, smooth: 0.3 },
  arrow: { color: 'red', size: 1, pressure: 0.75, smooth: 0.3 },
  pencil: { color: 'graphite', grade: 'HB', size: 1, pressure: 0.8, smooth: 0.25 },
  pink: { color: 'pink', size: 1, pressure: 0.35, opacity: 0.9, tip: 'chisel', smooth: 0.35, lines: true },
  yellow: { color: 'yellow', size: 1, pressure: 0.35, opacity: 0.9, tip: 'chisel', smooth: 0.35, lines: true },
  ruler: { color: 'yellow', size: 1, pressure: 0, opacity: 1, tip: 'chisel', smooth: 0, lines: true },
  eraser: { size: 1 },
};
const LS_KEY = 'folio.ink.v1';

class InkSettings {
  constructor() {
    this.v = structuredClone(DEFAULTS);
    try {
      const saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (saved) for (const t in DEFAULTS) Object.assign(this.v[t], saved[t] || {});
    } catch {
      /* private mode or corrupt — defaults */
    }
    this.listeners = new Set();
  }
  get(tool) {
    const base = BASE_TOOL[tool] || tool;
    return this.v[base] || this.v.yellow;
  }
  set(tool, key, value) {
    tool = BASE_TOOL[tool] || tool;
    // Picking a named ink means that ink: a colour mixed earlier must not keep winning over every swatch she taps.
    if (key === 'color' && this.v[tool]) delete this.v[tool].rgb;
    this.v[tool][key] = value;
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(this.v));
    } catch {
      /* not persisted this time */
    }
    for (const f of this.listeners) f(tool, key, value);
  }
  reset(tool) {
    tool = BASE_TOOL[tool] || tool;
    for (const k in DEFAULTS[tool]) this.set(tool, k, DEFAULTS[tool][k]);
  }
  onChange(f) {
    this.listeners.add(f);
  }
  markerColor(tool) {
    const id = this.get(tool).color;
    return MARKER_COLORS.find((c) => c.id === id) || MARKER_COLORS[0];
  }
  /** The colour a tool writes in now: the one she mixed for it, or the ink it is named for. */
  rgbOf(tool) {
    const st = this.get(tool);
    if (st.rgb) return st.rgb;
    const kind = TOOL_KIND[tool] || 'marker';
    // (the arrow pen keeps its own ink: red until she chooses another, not the pen's blue-black)
    if (kind === 'pen') return ARROW.has(tool) ? (PEN_COLORS.find((c) => c.id === st.color) || PEN_COLORS[2]).rgb : this.penColor().rgb;
    if (kind === 'pencil') return this.pencilColor().rgb || this.pencilGrade().rgb;
    return this.markerColor(tool).rgb;
  }
  /** … and how much of it: her own opacity for it, or the ink's own strength. */
  alphaOf(tool) {
    const st = this.get(tool);
    const kind = TOOL_KIND[tool] || 'marker';
    if (kind === 'pen') return st.alpha != null ? st.alpha : 0.96;
    if (kind === 'pencil') {
      const base = this.pencilColor().a || this.pencilGrade().a;
      return st.alpha != null ? st.alpha : base;
    }
    return MARK_ALPHA;
  }
  /** A colour mixed here is hers: the tool is no longer "the yellow one", it is the one in this colour. */
  setColor(tool, rgb) {
    this.v[tool].rgb = rgb.map((v) => Math.round(v));
    this.v[tool].color = null;
    this.save();
    this.useColor(rgb); // (every colour she picks is one she may want again, whichever tool it was for)
    for (const f of this.listeners) f(tool, 'rgb', this.v[tool].rgb);
  }
  /**
   * The colours she has used lately, one list for every tool: the pen, the pencil and the highlighter all draw from it,
   * so the five in the row are the five she reached for last, whatever she reached for them with.
   */
  get recent() {
    return Array.isArray(this.v.recent) ? this.v.recent : [];
  }
  useColor(rgb, a = null) {
    const key = rgb.map((v) => Math.round(v)).join(',');
    const list = this.recent.filter((c) => c.rgb.join(',') !== key);
    list.push({ rgb: rgb.map((v) => Math.round(v)), a });
    this.v.recent = list.slice(-5);
    this.save();
    for (const f of this.listeners) f(null, 'recent', this.v.recent);
  }
  /** The colours she pinned, and the names she gave them. */
  get pinned() {
    return Array.isArray(this.v.pinned) ? this.v.pinned : [];
  }
  pinColor(rgb, name) {
    const key = rgb.map((v) => Math.round(v)).join(',');
    const list = this.pinned.filter((c) => c.rgb.join(',') !== key);
    list.push({ rgb: rgb.map((v) => Math.round(v)), name: (name || '').trim() || 'My colour' });
    this.v.pinned = list;
    this.save();
    for (const f of this.listeners) f(null, 'pinned', this.v.pinned);
  }
  unpinColor(i) {
    const list = this.pinned.slice();
    list.splice(i, 1);
    this.v.pinned = list;
    this.save();
    for (const f of this.listeners) f(null, 'pinned', this.v.pinned);
  }
  setAlpha(tool, a) {
    this.v[tool].alpha = Math.max(0, Math.min(1, a));
    this.save();
    for (const f of this.listeners) f(tool, 'alpha', this.v[tool].alpha);
  }
  /** The colours she keeps, in the order she kept them. */
  get palette() {
    return Array.isArray(this.v.palette) ? this.v.palette : [];
  }
  keepColor(rgb, a = 1) {
    const list = this.palette.filter((c) => !(c.rgb[0] === rgb[0] && c.rgb[1] === rgb[1] && c.rgb[2] === rgb[2] && Math.abs(c.a - a) < 0.02));
    list.push({ rgb: rgb.map((v) => Math.round(v)), a: +a.toFixed(2) });
    this.v.palette = list.slice(-8);
    this.save();
    for (const f of this.listeners) f(null, 'palette', this.v.palette);
  }
  forgetColor(i) {
    const list = this.palette.slice();
    list.splice(i, 1);
    this.v.palette = list;
    this.save();
    for (const f of this.listeners) f(null, 'palette', this.v.palette);
  }
  save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(this.v));
    } catch {
      /* not persisted this time */
    }
  }
  penColor() {
    const id = this.v.pen.color;
    return PEN_COLORS.find((c) => c.id === id) || PEN_COLORS[0];
  }
  pencilGrade() {
    const id = this.v.pencil.grade;
    return PENCIL_GRADES.find((g) => g.id === id) || PENCIL_GRADES[1];
  }
  pencilColor() {
    const id = this.v.pencil.color;
    return PENCIL_COLORS.find((c) => c.id === id) || PENCIL_COLORS[0];
  }
}
export const inkSettings = new InkSettings();

/**
 * Pencil pressure (0…1) → width factor. Apple Pencil writing pressure sits around 0.2–0.45; a light touch
 * draws a hairline, a firm press about twice the set width. `sens` blends from even (0) to fully pressure-led.
 */
export function pressureFactor(kind, p, sens) {
  if (p == null) return 1;
  const q = Math.pow(Math.min(1, Math.max(0, p)), 0.8);
  // a lead hardly spreads when pressed: the pencil mostly gets darker (see pencilDensity), a little wider
  const f =
    kind === 'pen' ? Math.min(2.2, 0.15 + 2.0 * q) : kind === 'pencil' ? Math.min(1.5, 0.7 + 0.8 * q) : Math.min(1.45, 0.55 + 0.95 * q);
  return 1 + (f - 1) * sens;
}

/** How much of the tooth a pencil covers: `cov` at an everyday press, a little at a light touch, all when bearing down. */
export function pencilDensity(cov, p, sens) {
  if (p == null) return cov;
  const q = Math.pow(Math.min(1, Math.max(0, p)), 0.8);
  return Math.min(1, cov * (1 + (0.3 + 1.6 * q - 1) * sens));
}

/**
 * Laid low (the Pencil's altitude under about 50°), a pencil shades with the side of its lead: 0 upright … 1 flat.
 * `alt`: radians above the page, or null when the device doesn't say.
 */
export function tiltShade(alt) {
  if (alt == null) return 0;
  const t = Math.min(1, Math.max(0, (0.9 - alt) / 0.5));
  return t * t * (3 - 2 * t);
}

/** A point's width factor (wf) and, for a pencil, its graphite cover (gf). */
export function pointFactors(tool, p, sens, tilt = null, settings = inkSettings) {
  const kind = TOOL_KIND[tool] || 'marker';
  const wf = pressureFactor(kind, p, sens);
  if (kind !== 'pencil') return { wf, gf: null };
  const sh = tiltShade(tilt);
  return { wf: wf * (1 + 3 * sh), gf: pencilDensity(settings.pencilGrade().cov, p, sens) * (1 - 0.35 * sh) };
}

/** A new stroke for `tool` with the current settings. */
/** A hand-drawn path that was meant to be a line, as three points on that line: its two ends and the middle. Returns
 * null when the path wanders (her hand) or doubles back, so only a line that was already nearly straight is tidied. */
function straightenPath(pts) {
  const n = pts.length / 2;
  if (n < 4) return null;
  const ax = pts[0];
  const ay = pts[1];
  const bx = pts[pts.length - 2];
  const by = pts[pts.length - 1];
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.03) return null; // (a tick, not a line)
  let dev = 0;
  let path = 0;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    path += Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
    const t = Math.max(0, Math.min(1, ((pts[i] - ax) * dx + (pts[i + 1] - ay) * dy) / (len * len)));
    dev = Math.max(dev, Math.hypot(pts[i] - (ax + dx * t), pts[i + 1] - (ay + dy * t)));
  }
  if (dev > len * 0.035) return null; // it wanders
  if (path > len * 1.25) return null; // it doubles back
  return [ax, ay, +((ax + bx) / 2).toFixed(5), +((ay + by) / 2).toFixed(5), bx, by];
}

export function makeStroke(tool, settings = inkSettings) {
  const kind = TOOL_KIND[tool] || 'marker';
  const st = settings.get(tool);
  if (kind === 'pen') {
    return { tool, c: settings.rgbOf(tool), a: round2(settings.alphaOf(tool)), w: round5(BASE_W.pen * st.size), tip: 'round', pts: [], wf: [], ...(STRAIGHT.has(tool) && { straight: 1 }), ...(ARROW.has(tool) && { arrow: 1 }) };
  }
  if (kind === 'pencil') {
    const g = settings.pencilGrade();
    // a lead never spreads wide enough to be taken for a highlighter's band
    const w = Math.min((g.w / 1024) * st.size, BASE_W.marker * 0.5);
    return { tool, g: g.id, c: settings.rgbOf(tool), a: round2(settings.alphaOf(tool)), w: round5(w), tip: 'round', pts: [], wf: [], gf: [], ...(STRAIGHT.has(tool) && { straight: 1 }), ...(ARROW.has(tool) && { arrow: 1 }) };
  }
  return {
    tool,
    c: settings.rgbOf(tool),
    a: round2(Math.min(1, settings.alphaOf(tool))),
    w: round5(BASE_W.marker * st.size),
    tip: st.tip,
    pts: [],
    wf: [],
    ...(STRAIGHT.has(tool) && { straight: 1 }),
  };
}

// ------------------------------------------------------------------ overlay layers
// A page's marks are drawn into a picture of it, about as fine as the page is on the screen, finer when zoomed in; the
// page's own material then lets its paper take them (bookmats.js, `written`): graphite catches on the fibres that stand up
// and ink creeps along them.
const WIDE = 1024;
const FINE = 1536;
// How many pages' marks are kept in memory at once. Each is a picture of the whole page: at 1024 across that is about
// six megabytes, and a phone holds only so many. Before this, every page she had ever marked stayed in memory for the
// life of the book, which is what ran an iPhone out of memory and closed the page.
const KEEP_LAYERS = 4;

export class InkLayer {
  constructor(bookId, pageAspect, onTexture, onDirty = null) {
    this.bookId = bookId;
    this.aspect = pageAspect; // width / height of the page box
    this.marks = new Map(); // page → strokes[]
    // One note per session: every stroke drawn while a tool is in hand belongs to the same note, however many strokes
    // and however long the pauses between them. The session ends when the tool is put away or changed, when the colour
    // changes, or when she leaves the page — that is what makes three separate loops round three lines one note.
    this.session = 0;
    this.sessionKey = null;
    this.sessionAt = 0;
    this.hand = new Map(); // page → the strokes her margin notes draw as (ui-notes.js sets them: they are hers, not the page's)
    this.layers = new Map(); // page → { canvas, ctx, base, bctx, tex, dirty, baseDirty }; base: the marks without the one being written
    this.fine = new Set(); // the pages drawn finer
    this.finds = new Map(); // page → what a search found there: [{ x0, x1, y0, y1, on }] (words.js)
    this.over = null; // what is picked up, or about to be highlighted: { page, wash: [boxes], ends, strokes, box }
    this.beside = null; // … and on the page beside it, where a highlight goes on there
    this.undoStack = [];
    this.redoStack = [];
    this.live = null; // { page, stroke, kind, sens, k, su, sv, sp, ru, rv, rp }
    this.saveTimers = new Map();
    this.onTexture = onTexture; // (page) => void — tell the reader a texture appeared / changed
    this.onDirty = onDirty; // (page) => void — a texture's pixels need drawing (at the next frame, see flush)
  }

  async load() {
    this.marks = await store.getMarks(this.bookId);
  }

  count() {
    let n = 0;
    for (const s of this.marks.values()) n += s.length;
    return n;
  }

  pagesWithMarks() {
    return [...this.marks.keys()].filter((p) => this.marks.get(p).length).sort((a, b) => a - b);
  }

  /** Everything drawn on a page: what she wrote by hand, and what her margin notes write themselves. */
  strokesOn(page) {
    const wrote = this.marks.get(page);
    const notes = this.hand.get(page);
    if (!notes || !notes.length) return wrote || [];
    return (wrote || []).concat(notes);
  }

  /**
   * The handwriting her margin notes draw as. Kept apart from `marks` on purpose: a stroke is hers and is undone and
   * erased with the page, while a margin note is a note — it goes when the note goes, not when the eraser passes over it.
   */
  setHand(map) {
    const was = this.hand;
    this.hand = map || new Map();
    const key = (list) => (list || []).map((s) => `${s.note}|${s.text}|${s.v}|${s.w}`).join('~');
    for (const page of new Set([...was.keys(), ...this.hand.keys()])) {
      if (key(was.get(page)) === key(this.hand.get(page))) continue;
      this.invalidate(page);
    }
  }

  /** Overlay texture for a page, or null when the page has no ink. */
  texture(page) {
    const strokes = this.strokesOn(page);
    const live = this.live && this.live.page === page;
    if ((!strokes || !strokes.length) && !live && !this.finds.has(page) && !this.overOn(page)) {
      const l = this.layers.get(page);
      if (l) {
        l.tex.dispose();
        this.layers.delete(page);
      }
      return null;
    }
    let l = this.layers.get(page);
    if (l) {
      // (touched: it is the newest thing wanted)
      this.layers.delete(page);
      this.layers.set(page, l);
    }
    if (!l) {
      // the oldest page's marks go, rather than another page's being added on top of them
      while (this.layers.size >= KEEP_LAYERS) {
        const [oldPage, oldLayer] = this.layers.entries().next().value;
        if (oldPage === page) break;
        try {
          oldLayer.tex.dispose();
        } catch {
          /* already gone */
        }
        this.dropBase && this.dropBase(oldLayer);
        this.layers.delete(oldPage);
      }
      const canvas = document.createElement('canvas');
      canvas.width = this.fine.has(page) ? FINE : WIDE;
      canvas.height = Math.round(canvas.width / this.aspect);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      // A flat wash of colour needs no mipmaps: they cost a third more memory and, on a phone, they are what turns a
      // clean edge into a dithered one as it shrinks. The page's own paper keeps its grain; the ink is laid on flat.
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      // read back in small pieces while writing (see flush): keep it where reading back is cheap
      l = { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true }), base: null, bctx: null, tex, dirty: true, baseDirty: true, full: true, rect: null };
      this.layers.set(page, l);
      this.onDirty && this.onDirty(page);
    }
    return l.tex;
  }

  /** Zoomed in on some pages: draw their marks finer, and the others' as before. */
  sharpen(pages) {
    this.fine = new Set(pages);
    for (const [page, l] of this.layers) {
      const w = this.fine.has(page) ? FINE : WIDE;
      if (l.canvas.width === w || (this.live && this.live.page === page) || this.overOn(page)) continue;
      l.canvas.width = w;
      l.canvas.height = Math.round(w / this.aspect);
      this.dropBase(l);
      l.tex.dispose(); // (its size on the graphics chip changes)
      l.dirty = l.full = l.baseDirty = true;
      this.onDirty && this.onDirty(page);
    }
  }

  /** The committed marks on their own, kept while someone writes on the page. */
  keepBase(l) {
    if (l.base) return;
    l.base = document.createElement('canvas');
    l.base.width = l.canvas.width;
    l.base.height = l.canvas.height;
    l.bctx = l.base.getContext('2d');
    l.baseDirty = true;
  }

  dropBase(l) {
    if (l.base) l.base.width = l.base.height = 1;
    l.base = null;
    l.bctx = null;
  }

  /**
   * Let go of the layers of pages not in `keep` (a page with marks holds a page-sized canvas and a texture, ≈ 35 MB: over
   * a long sitting they added up). The marks stay; a page shown again gets its layer back.
   */
  evict(keep) {
    for (const [page, l] of this.layers) {
      if ((this.live && this.live.page === page) || this.overOn(page)) continue;
      if (keep.has(page)) {
        if (l.base && !this.writing(page)) this.dropBase(l);
        continue;
      }
      l.tex.dispose();
      l.canvas.width = l.canvas.height = 1;
      this.dropBase(l);
      this.layers.delete(page);
    }
  }

  /**
   * Draw what changed, once a frame (the reader calls this before rendering). While a stroke is being written
   * only the few pixels around its newest part are redrawn, and `upload(tex, canvas, rect)` puts just those on the
   * GPU (returns false to fall back to a whole upload). Before, every Pencil sample (up to 240 a second) redrew
   * the whole page and sent all of it to the GPU, several times a frame.
   */
  flush(upload = null) {
    for (const [page, l] of this.layers) {
      if (!l.dirty) continue;
      const W = l.canvas.width;
      const H = l.canvas.height;
      if (l.full || l.baseDirty || !l.rect) this.redraw(page);
      else {
        const x = Math.max(0, Math.floor(l.rect.x0));
        const y = Math.max(0, Math.floor(l.rect.y0));
        const r = { x, y, w: Math.min(W, Math.ceil(l.rect.x1)) - x, h: Math.min(H, Math.ceil(l.rect.y1)) - y };
        if (r.w > 0 && r.h > 0) {
          this.redrawRect(page, l, r);
          if (!upload || !upload(l.tex, l.canvas, r)) l.tex.needsUpdate = true;
        }
      }
      l.dirty = false;
      l.full = false;
      l.rect = null;
    }
  }

  /** Redraw one rectangle of a page's layer: the committed marks under it, and the stroke being written. */
  redrawRect(page, l, r) {
    const { ctx, canvas, base } = l;
    if (!base) return this.redraw(page);
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.clearRect(r.x, r.y, r.w, r.h);
    ctx.drawImage(base, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h);
    if (this.live && this.live.page === page) drawStroke(ctx, this.liveForDrawing(), canvas.width, canvas.height, r);
    this.drawOver(page, ctx, canvas.width, canvas.height);
    ctx.restore();
  }

  /** The stroke being written, with the points the Pencil is predicted to reach next drawn on (not kept). */
  liveForDrawing() {
    const L = this.live;
    if (!L.pred || !L.pred.length) return L.stroke;
    const { wf, gf } = L.stroke;
    const more = (a) => a.concat(L.pred.filter((_, i) => i % 2 === 0).map(() => a[a.length - 1] ?? 1));
    return { ...L.stroke, pts: L.stroke.pts.concat(L.pred), wf: more(wf), gf: gf ? more(gf) : gf };
  }

  /** The rectangle (canvas px) a piece of the live stroke covers, from point index i (in pts) on. */
  liveRect(from) {
    const L = this.live;
    const l = this.layers.get(L.page);
    if (!l) return null;
    const W = l.canvas.width;
    const H = l.canvas.height;
    const s = L.stroke;
    const pad = s.w * W * Math.max(1, maxOf(s.wf)) * 0.9 + 4;
    const pts = s.pts.concat(L.pred || []);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = Math.max(0, from); i < pts.length; i += 2) {
      x0 = Math.min(x0, pts[i] * W);
      x1 = Math.max(x1, pts[i] * W);
      y0 = Math.min(y0, pts[i + 1] * H);
      y1 = Math.max(y1, pts[i + 1] * H);
    }
    if (x0 === Infinity) return null;
    return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  }

  /** Mark part of the live stroke for redrawing (and whatever the last prediction covered). */
  touchLive(from) {
    const L = this.live;
    const l = this.layers.get(L.page);
    if (!l) return this.invalidate(L.page, false);
    let r = this.liveRect(from);
    if (L.predRect) r = r ? unionRect(r, L.predRect) : L.predRect;
    L.predRect = L.pred && L.pred.length ? this.liveRect(L.stroke.pts.length - 2) : null;
    if (!r) return;
    l.rect = l.rect ? unionRect(l.rect, r) : r;
    l.dirty = true;
    this.onDirty && this.onDirty(L.page);
  }

  /** Where the Pencil is predicted to be next ([u, v, …]; empty when the browser doesn't say). */
  predict(pts) {
    if (!this.live) return;
    this.live.pred = pts.length ? pts.slice(0, 6) : null;
    this.touchLive(this.live.stroke.pts.length - 2);
  }

  redraw(page) {
    const l = this.layers.get(page);
    if (!l) return;
    const { ctx, canvas } = l;
    const W = canvas.width;
    const H = canvas.height;
    const live = this.live && this.live.page === page;
    if (live || this.overOn(page)) this.keepBase(l);
    const all = (x) => {
      x.clearRect(0, 0, W, H);
      drawFinds(x, this.finds.get(page), W, H);
      for (const s of this.strokesOn(page)) drawStroke(x, s, W, H);
    };
    if (l.base) {
      if (l.baseDirty) all(l.bctx);
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(l.base, 0, 0);
    } else all(ctx);
    l.baseDirty = false;
    if (live) drawStroke(ctx, this.liveForDrawing(), W, H);
    this.drawOver(page, ctx, W, H);
    l.dirty = false;
    l.tex.needsUpdate = true;
  }

  /**
   * `strokes`: the committed marks changed (a texture may appear or go: the reader is told). Otherwise only the
   * live stroke moved, and its pixels are drawn at the next frame.
   */
  invalidate(page, strokes = true) {
    const l = this.layers.get(page);
    if (l) {
      l.dirty = true;
      l.full = true;
      if (strokes) l.baseDirty = true;
    }
    if (strokes || !l) this.onTexture && this.onTexture(page);
    else this.onDirty && this.onDirty(page);
  }

  // -------------------------------------------------------------- words found, picked up, highlighted (words.js)
  setFinds(finds) {
    const was = this.finds;
    const say = (f) => (f ? f.map((b) => `${b.x0.toFixed(4)},${b.y0.toFixed(4)},${b.on ? 1 : 0}`).join('|') : '');
    this.finds = finds;
    for (const page of new Set([...was.keys(), ...finds.keys()])) if (say(was.get(page)) !== say(finds.get(page))) this.invalidate(page);
  }

  /** What lies over a page's marks for now: { page, wash, ends, strokes }, or null. Only where it changed is redrawn. */
  setOver(over, as = 'over') {
    const was = this[as];
    this[as] = over;
    const box = over && overBox(over, this.aspect);
    if (over) over.box = box;
    if (was && (!over || was.page !== over.page)) {
      const l = this.layers.get(was.page);
      if (l && !this.writing(was.page)) this.dropBase(l);
      this.invalidate(was.page);
    }
    if (!over) return;
    const l = this.layers.get(over.page);
    if (!l || !l.base) {
      if (l) l.baseDirty = true;
      this.invalidate(over.page, !l);
      return;
    }
    const W = l.canvas.width;
    const H = l.canvas.height;
    const px = (b) => ({ x0: b.x0 * W - 6, x1: b.x1 * W + 6, y0: b.y0 * H - 6, y1: b.y1 * H + 6 });
    let r = px(box);
    if (was && was.page === over.page) r = unionRect(r, px(was.box));
    l.rect = l.rect ? unionRect(l.rect, r) : r;
    l.dirty = true;
    this.onDirty && this.onDirty(over.page);
  }

  overOn(page) {
    return [this.over, this.beside].find((o) => o && o.page === page) || null;
  }

  drawOver(page, ctx, W, H) {
    const o = this.overOn(page);
    if (!o) return;
    for (const s of o.strokes || []) drawStroke(ctx, s, W, H);
    if (o.wash) drawWash(ctx, o.wash, o.ends, W, H);
  }

  /** Several strokes at once: one thing to undo. also: { page, strokes } on another page that belong to it. */
  addStrokes(page, strokes, also = null) {
    const parts = [{ page, strokes }, also].filter((p) => p && p.strokes.length);
    if (!parts.length) return;
    for (const p of parts) this.marks.set(p.page, (this.marks.get(p.page) || []).concat(p.strokes));
    this.did({ type: 'add', ...parts[0], also: parts[1] });
    this.last = { page: parts[0].page, at: performance.now() };
    for (const p of parts) {
      this.invalidate(p.page);
      this.save(p.page);
    }
  }

  /** Some of a page's strokes for others in their places (null: they go). */
  swapStrokes(page, was, strokes) {
    const list = this.marks.get(page) || [];
    if (strokes) {
      this.marks.set(page, exchange(list, was, strokes));
      const last = this.undoStack[this.undoStack.length - 1];
      if (last && last.type === 'swap' && last.strokes === was) last.strokes = strokes;
      else this.did({ type: 'swap', page, was, strokes });
    } else {
      this.marks.set(page, list.filter((s) => !was.includes(s)));
      this.did({ type: 'remove', page, strokes: was });
    }
    this.last = { page, at: performance.now() };
    const l = this.layers.get(page);
    if (l) l.baseDirty = true;
    this.invalidate(page);
    this.save(page);
  }

  /** The note drawn on this page whose block of writing the point falls in (her notes live in `hand`), or null. */
  handNoteAt(page, u, v) {
    const list = this.hand.get(page) || [];
    const a = this.aspect || 0.72;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (!s || !s.text || typeof s.u !== 'number') continue;
      const p = plan(s, a);
      const w = Math.max(0.02, p.blockW || 0.2);
      const h = Math.max(0.02, p.blockH || 0.06);
      const u0 = s.where === 'free' || p.flat ? s.u : Math.min(s.u, s.u - w);
      const v0 = s.v;
      if (u >= u0 - 0.012 && u <= u0 + w + 0.012 && v >= v0 - 0.012 && v <= v0 + h + 0.012) return s;
    }
    return null;
  }

  /** The written note whose own block of writing the point falls in: its strokes, or null. (A note is one anchor and a
   *  block of writing, so it is picked up by the block, not by the thin line of its anchor point.) */
  noteBlockAt(page, u, v) {
    const list = this.marks.get(page) || [];
    const a = this.aspect || 0.72;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      if (!s || !s.text || typeof s.u !== 'number') continue;
      const p = plan(s, a);
      const rc = Math.abs(Math.cos(s.rot || 0));
      const rs = Math.abs(Math.sin(s.rot || 0));
      const bw = Math.max(0.02, p.blockW || 0.2);
      const bh = Math.max(0.02, p.blockH || 0.06);
      const w = bw * rc + bh * rs;
      const h = bw * rs + bh * rc;
      const u0 = s.where === 'free' || p.flat ? s.u : Math.min(s.u, s.u - w);
      const v0 = s.v;
      if (u >= u0 - 0.012 && u <= u0 + w + 0.012 && v >= v0 - 0.012 && v <= v0 + h + 0.012) {
        const all = s.n ? list.filter((x) => x.n === s.n) : [s];
        return all.length ? all : [s];
      }
    }
    return null;
  }

  /** The typed note under a finger (note.js): its strokes, the first with the words; or null. */
  noteAt(page, u, v) {
    const list = this.marks.get(page) || [];
    const hit = list.findLast((s) => s.n && s.pts && hitStroke(s, u, v / this.aspect, 0.009, this.aspect));
    const all = hit ? list.filter((s) => s.n === hit.n) : [];
    return all.length && all[0].txt ? all : null;
  }

  /**
   * The arrow in hand, put down on ink: pick it up to carry it somewhere else. The strokes of the group under the finger
   * come with it (a note and the arrow that belongs to it travel together), and nothing else on the page moves.
   */
  grab(page, u, v) {
    const list = this.marks.get(page) || [];
    const a = this.aspect;
    const hit = list.findLast((s) => s.pts && s.pts.length > 3 && hitStroke(s, u, v / a, 0.016, a));
    // (a note she wrote is a block of writing with one anchor point, so the block itself is what the finger takes hold of)
    const group = hit ? (hit.n ? list.filter((s) => s.n === hit.n) : [hit]) : this.noteBlockAt(page, u, v);
    if (!group || !group.length) {
      // one of her written notes: it is not a page mark but her own writing, so it is carried and shaped on its own
      const note = this.handNoteAt(page, u, v);
      if (!note) return false;
      this.moving = { page, u, v, moved: 0, kind: 'note', noteId: note.note || '', group: [note], was: [{ ...note, pts: note.pts.slice() }] };
      return true;
    }
    this.moving = {
      page,
      u,
      v,
      moved: 0,
      group,
      was: group.map((s) => ({ ...s, pts: s.pts.slice(), wf: s.wf ? s.wf.slice() : s.wf })),
    };
    return true;
  }

  /** Carried: every stroke picked up moves with the finger, the whole group by the same amount. */
  dragTo(u, v) {
    const M = this.moving;
    if (!M) return;
    const du = u - M.u;
    const dv = v - M.v;
    if (!du && !dv) return;
    M.u = u;
    M.v = v;
    M.moved += Math.abs(du) + Math.abs(dv);
    M.group.forEach((s, i) => {
      const was = M.was[i].pts;
      for (let k = 0; k < s.pts.length; k += 2) {
        s.pts[k] = round4(was[k] + du);
        s.pts[k + 1] = round4(was[k + 1] + dv);
      }
      if (s.txt) {
        s.txt.x = round4(s.txt.x + du);
        s.txt.y = round4(s.txt.y + dv);
      }
      if (s.text && typeof M.was[i].u === 'number') {
        // a note stands at its own anchor: the anchor travels with the finger, and the writing with it
        s.u = round4(M.was[i].u + du);
        s.v = round4(M.was[i].v + dv);
        if (s.pts.length >= 2) { s.pts[0] = s.u; s.pts[1] = s.v; }
      }
    });
    const l = this.layers.get(M.page);
    if (l) l.baseDirty = true;
    this.invalidate(M.page);
  }

  /**
   * Two fingers on what is picked up: it is made bigger or smaller and turned, about its own middle, from the pose it had
   * when it was picked up. (The page does not zoom while a note is in the hand: the fingers are on the note.)
   */
  pinchTo(scale, turn, du = 0, dv = 0) {
    const M = this.moving;
    if (!M) return;
    const a = this.aspect || 0.72;
    if (!M.c) {
      // the middle of everything picked up, in the page's own square measure
      let u0 = 1, u1 = 0, v0 = 1, v1 = 0;
      for (const was of M.was) {
        for (let k = 0; k < was.pts.length; k += 2) {
          u0 = Math.min(u0, was.pts[k]);
          u1 = Math.max(u1, was.pts[k]);
          v0 = Math.min(v0, was.pts[k + 1]);
          v1 = Math.max(v1, was.pts[k + 1]);
        }
      }
      M.c = { u: (u0 + u1) / 2, v: (v0 + v1) / 2 };
    }
    const cos = Math.cos(turn || 0);
    const sin = Math.sin(turn || 0);
    const k = Math.max(0.15, Math.min(6, scale || 1));
    M.group.forEach((s, i) => {
      const was = M.was[i].pts;
      for (let j = 0; j < s.pts.length; j += 2) {
        const dx = (was[j] - M.c.u) * k;
        const dy = (was[j + 1] - M.c.v) * a * k;
        s.pts[j] = round4(M.c.u + dx * cos - dy * sin + du);
        s.pts[j + 1] = round4(M.c.v + (dx * sin + dy * cos) / a + dv);
      }
      if (typeof M.was[i].w === 'number') s.w = round5(M.was[i].w * k);
      if (s.text) s.rot = round4((M.was[i].rot || 0) + (turn || 0));
      if (s.text && typeof M.was[i].u === 'number') {
        const ax = (M.was[i].u - M.c.u) * k;
        const ay = (M.was[i].v - M.c.v) * a * k;
        s.u = round4(M.c.u + ax * cos - ay * sin + du);
        s.v = round4(M.c.v + (ax * sin + ay * cos) / a + dv);
        if (s.pts.length >= 2) { s.pts[0] = s.u; s.pts[1] = s.v; }
      }
      if (s.txt && M.was[i].txt) {
        const dx = (M.was[i].txt.x - M.c.u) * k;
        const dy = (M.was[i].txt.y - M.c.v) * a * k;
        s.txt.x = round4(M.c.u + dx * cos - dy * sin);
        s.txt.y = round4(M.c.v + (dx * sin + dy * cos) / a);
      }
    });
    M.moved += Math.abs(k - 1) + Math.abs(turn || 0) + Math.abs(du) + Math.abs(dv);
    const l = this.layers.get(M.page);
    if (l) l.baseDirty = true;
    this.invalidate(M.page);
  }

  /** Put down where it was let go: one change, one save, one step back. */
  letGo() {
    const M = this.moving;
    this.moving = null;
    if (!M) return;
    if (M.kind === 'note') {
      const s = M.group[0];
      const was = M.was[0];
      if (M.moved < 0.002) {
        s.u = was.u; s.v = was.v; s.w = was.w;
        if (s.pts.length >= 2) { s.pts[0] = s.u; s.pts[1] = s.v; }
        const l0 = this.layers.get(M.page);
        if (l0) l0.baseDirty = true;
        this.invalidate(M.page);
        return;
      }
      if (this.onNotePosed) this.onNotePosed(M.noteId, { u: s.u, v: s.v, w: s.w, rot: s.rot || 0 });
      this.last = { page: M.page, at: performance.now() };
      const l = this.layers.get(M.page);
      if (l) l.baseDirty = true;
      this.invalidate(M.page);
      return;
    }
    if (M.moved < 0.002) {
      // (a touch, not a carry: put it back exactly as it was)
      M.group.forEach((s, i) => {
        s.pts = M.was[i].pts.slice();
        if (s.txt && M.was[i].txt) { s.txt.x = M.was[i].txt.x; s.txt.y = M.was[i].txt.y; }
        if (s.text && typeof M.was[i].u === 'number') { s.u = M.was[i].u; s.v = M.was[i].v; if (typeof M.was[i].w === 'number') s.w = M.was[i].w; s.rot = M.was[i].rot || 0; }
      });
    } else {
      this.did({ type: 'swap', page: M.page, was: M.was, strokes: M.group });
    }
    this.last = { page: M.page, at: performance.now() };
    const l = this.layers.get(M.page);
    if (l) l.baseDirty = true;
    this.invalidate(M.page);
    this.save(M.page);
  }

  /** Off the page for as long as they are written on. */
  lift(page, strokes) {
    this.marks.set(page, exchange(this.marks.get(page) || [], strokes, []));
    const l = this.layers.get(page);
    if (l) l.baseDirty = true;
    this.invalidate(page);
  }

  /** What was lifted (`was`) comes back as `strokes`: the same, others, or none. */
  lay(page, was, strokes) {
    if (!was.length && !strokes.length) return;
    this.marks.set(page, (this.marks.get(page) || []).concat(strokes));
    if (strokes !== was) this.did(!was.length ? { type: 'add', page, strokes } : strokes.length ? { type: 'swap', page, was, strokes } : { type: 'remove', page, strokes: was });
    this.last = { page, at: performance.now() };
    const l = this.layers.get(page);
    if (l) l.baseDirty = true;
    this.invalidate(page);
    this.save(page);
  }

  /** The strokes of the highlight under a finger, or null. */
  litAt(page, u, v, radius = 0.004) {
    const list = this.marks.get(page) || [];
    const a = this.aspect;
    const lit = (s) => (TOOL_KIND[s.tool] || 'marker') === 'marker' && s.pts && s.pts.length > 3;
    const hit = list.findLast((s) => lit(s) && hitStroke(s, u, v / a, radius + (s.w * maxOf(s.wf)) / 2, a));
    const note = hit && notesOn(list.filter(lit), a).find((n) => n.strokes.includes(hit));
    return note || null;
  }

  // -------------------------------------------------------------- drawing
  /** Is someone writing on this page (or was, until a moment ago)? */
  writing(page) {
    return !!this.last && this.last.page === page && performance.now() - this.last.at < 20000;
  }

  /** p: pen pressure 0…1, or null for fingers and mice (even weight); tilt: the Pencil's altitude (radians) or null. */
  begin(page, tool, u, v, p = null, tilt = null) {
    const stroke = makeStroke(tool);
    const kind = TOOL_KIND[tool] || 'marker';
    const st = inkSettings.get(tool);
    this.live = {
      page,
      stroke,
      kind,
      straight: !!stroke.straight,
      origin: [u, v],
      sens: p == null ? 0 : st.pressure,
      k: st.smooth || 0,
      su: u,
      sv: v,
      sp: p,
      ru: u,
      rv: v,
      rp: p,
      st: tilt,
    };
    this.last = { page, at: performance.now() };
    // the session a stroke belongs to: same tool, same colour, same page, and not put away since
    const key = `${page}|${tool}|${(stroke.c || []).join(',')}|${stroke.g || ''}`;
    if (key !== this.sessionKey) {
      this.sessionKey = key;
      this.session++;
      this.sessionAt = Date.now();
    }
    stroke.session = this.session;
    stroke.sat = this.sessionAt; // when the note began, which is the note's time
    const l = this.layers.get(page);
    if (l && !l.base) {
      this.keepBase(l);
      if (!l.dirty) {
        l.bctx.drawImage(l.canvas, 0, 0); // (what is there already is the marks so far)
        l.baseDirty = false;
      }
    }
    this.push(u, v, p, tilt);
    if (!l) this.invalidate(page, false); // a page's first ink: the reader gives it a texture
  }

  push(u, v, p, tilt = null) {
    const L = this.live;
    const f = pointFactors(L.stroke.tool, p, L.sens, tilt);
    L.stroke.pts.push(round4(u), round4(v));
    L.stroke.wf.push(round2(f.wf));
    if (L.stroke.gf) L.stroke.gf.push(round2(f.gf));
    // the new segment (from the previous point) is what needs drawing
    if (this.layers.get(L.page)) this.touchLive(L.stroke.pts.length - 4);
  }

  extend(u, v, p = null, tilt = null) {
    const L = this.live;
    if (!L) return;
    L.ru = u;
    L.rv = v;
    L.rp = p;
    // The ruler highlighter: the line runs from where she pressed to where her finger is now, so she sees the stroke
    // it will be before she lifts. Within a few degrees of flat it is laid flat — a page that sits a little crooked
    // would otherwise have a line drawn across two lines of text — and beyond that it keeps her own angle.
    if (L.straight) {
      const [u0, v0] = L.origin;
      const du = Math.abs(u - u0);
      const dv = Math.abs(v - v0);
      const flat = dv <= du * Math.tan((3.5 * Math.PI) / 180);
      const ue = round4(u);
      const ve = round4(flat ? v0 : v);
      const pts = L.stroke.pts;
      if (pts.length === 2 && pts[0] === round4(u0) && pts[1] === round4(v0) && pts[2] === ue && pts[3] === ve) return;
      L.stroke.pts = [round4(u0), round4(v0), ue, ve];
      L.stroke.wf = [1, 1];
      if (L.stroke.gf) L.stroke.gf = [L.stroke.gf[0] ?? 1, L.stroke.gf[0] ?? 1];
      this.invalidate(L.page, false);
      return;
    }
    if (tilt != null) L.st = L.st == null ? tilt : L.st + (tilt - L.st) * 0.3; // tilt wobbles too
    // steadiness: the drawn point trails the pencil a little, ironing out tremor
    const f = 1 - 0.82 * L.k;
    L.su += (u - L.su) * f;
    L.sv += (v - L.sv) * f;
    if (p != null) L.sp = L.sp == null ? p : L.sp + (p - L.sp) * 0.5; // pressure is jittery; always calm it
    const pts = L.stroke.pts;
    const du = L.su - pts[pts.length - 2];
    const dv = (L.sv - pts[pts.length - 1]) / this.aspect;
    if (du * du + dv * dv < 0.0011 * 0.0011) {
      // too close for a new point, but let the pressure through (pressing harder in place)
      if (p != null) {
        const f = pointFactors(L.stroke.tool, L.sp, L.sens, L.st);
        L.stroke.wf[L.stroke.wf.length - 1] = round2(f.wf);
        if (L.stroke.gf) L.stroke.gf[L.stroke.gf.length - 1] = round2(f.gf);
        this.touchLive(L.stroke.pts.length - 2);
      }
      return;
    }
    this.push(L.su, L.sv, L.sp, L.st);
  }

  end() {
    const L = this.live;
    if (!L) return;
    L.pred = null; // the predicted points were only for show
    const { page, stroke } = L;
    // catch up with where the pencil actually lifted
    const pts = stroke.pts;
    const du = L.ru - pts[pts.length - 2];
    const dv = (L.rv - pts[pts.length - 1]) / this.aspect;
    if (!L.straight && du * du + dv * dv > 0.0006 * 0.0006) this.push(L.ru, L.rv, L.sp, L.st);
    this.live = null;
    // A line she meant to be straight comes out straight. If the path never wanders more than a little from the line
    // between its own two ends, and it does not double back, that line replaces it. Anything that curves is left exactly
    // as her hand drew it: this only ever tidies what was already almost a line.
    if (!L.straight && SNAP.has(stroke.tool) && pts.length >= 8) {
      const line = straightenPath(pts);
      if (line) {
        pts.length = 0;
        pts.push(...line);
        stroke.wf = [stroke.wf[0], stroke.wf[stroke.wf.length - 1], stroke.wf[stroke.wf.length - 1]];
        if (stroke.gf) stroke.gf = [stroke.gf[0], stroke.gf[stroke.gf.length - 1], stroke.gf[stroke.gf.length - 1]];
        stroke.straight = 1;
      }
    }
    // A highlighter dragged across a page lays a band, not a wobble: within a few degrees of level it is laid level, and
    // its width is even all the way along (a finger's wobble is not a nib's). On a page with no text - a scan - this is
    // all the tidying there is, so it has to be right.
    if ((TOOL_KIND[stroke.tool] || 'marker') === 'marker' && pts.length >= 6 && !L.straight) {
      let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
      for (let i = 0; i < pts.length; i += 2) {
        x0 = Math.min(x0, pts[i]);
        x1 = Math.max(x1, pts[i]);
        y0 = Math.min(y0, pts[i + 1]);
        y1 = Math.max(y1, pts[i + 1]);
      }
      if (y1 - y0 <= (x1 - x0) * Math.tan((9 * Math.PI) / 180) && x1 - x0 > 0.02) {
        const mid = +((y0 + y1) / 2).toFixed(5);
        for (let i = 1; i < pts.length; i += 2) pts[i] = mid;
        stroke.wf = stroke.wf.map(() => 1);
      }
    }
    // a highlight stops on a word rather than in the middle of one (words.js)
    if (this.snapWords && (TOOL_KIND[stroke.tool] || 'marker') === 'marker') this.snapWords(page, stroke);
    if (pts.length === 2) {
      // a dot
      pts.push(round4(pts[0] + 0.0005), pts[1]);
      stroke.wf.push(stroke.wf[0]);
      if (stroke.gf) stroke.gf.push(stroke.gf[0]);
    }
    const list = this.marks.get(page) || [];
    // Going over a highlight again is not a second note: a marker stroke that lies on top of an earlier one in the same
    // colour joins that note's session, so the notes panel shows one passage rather than one per pass.
    if ((TOOL_KIND[stroke.tool] || 'marker') === 'marker') {
      const under = list.findLast(
        (o) => (TOOL_KIND[o.tool] || 'marker') === 'marker' && o.session != null && (o.c || []).join() === (stroke.c || []).join() && overEachOther(o, stroke),
      );
      if (under) {
        stroke.session = under.session;
        stroke.sat = under.sat;
      }
    }
    list.push(stroke);
    this.marks.set(page, list);
    this.did({ type: 'add', page, strokes: [stroke] });
    // a new mark goes on top of the others: draw just it onto the cached layer (rebuilding every mark on the page
    // at each stroke grows slow with a well-pencilled page); undo and the eraser still rebuild
    const l = this.layers.get(page);
    this.last = { page, at: performance.now() };
    if (l && l.base && !l.baseDirty) {
      drawStroke(l.bctx, stroke, l.base.width, l.base.height);
      l.dirty = true;
      l.full = true;
      this.onTexture && this.onTexture(page);
    } else this.invalidate(page);
    this.save(page);
  }

  cancel() {
    if (!this.live) return;
    const p = this.live.page;
    this.live = null;
    this.invalidate(p, false);
  }

  /**
   * The rubber at (u, v): it takes away what it passes over and leaves the rest of the mark where it was — the middle
   * of a long highlight goes, its two ends stay; the tail of a letter goes, the letter stands. Nothing is left behind
   * where it passed: the ink there is gone, not covered. What is left is kept as strokes of its own, so a page opened
   * again tomorrow has exactly what the page had tonight.
   * → how many strokes it changed.
   */
  eraseAt(page, u, v, radius = 0.018 * inkSettings.get('eraser').size) {
    const list = this.marks.get(page);
    if (!list || !list.length) return 0;
    const a = this.aspect;
    const was = [];
    const now = [];
    let changed = 0;
    for (const s of list) {
      if (s.tool === 'hand' || !s.pts || s.pts.length < 4) continue;
      const half = (s.w * maxOf(s.wf)) / 2;
      if (!hitStroke(s, u, v / a, radius + half, a)) continue;
      const pieces = splitStroke(s, u, v, radius, a);
      if (pieces.length === 1 && pieces[0] === s) continue;
      was.push(s);
      now.push(...pieces);
      changed++;
    }
    if (!changed) return 0;
    const drop = new Set(was);
    const next = [];
    for (const s of list) if (!drop.has(s)) next.push(s);
    next.push(...now);
    this.did({ type: 'swap', page, strokes: now, was });
    this.marks.set(page, next);
    this.invalidate(page);
    this.save(page);
    return changed;
  }

  clearPage(page) {
    const list = this.marks.get(page);
    if (!list || !list.length) return;
    this.did({ type: 'remove', page, strokes: list });
    this.marks.set(page, []);
    this.invalidate(page);
    this.save(page);
  }

  /** The tool is put away, changed, or she has left the page: the next stroke begins a new note. */
  endSession() {
    this.sessionKey = null;
  }

  /** Something was done that can be undone. */
  did(op) {
    this.undoStack.push(op);
    this.redoStack.length = 0;
  }

  undo() {
    return this.redoOrUndo(this.undoStack, this.redoStack, 'add');
  }
  redo() {
    return this.redoOrUndo(this.redoStack, this.undoStack, 'remove');
  }

  /** Take back the last of `from` (`take`: which kind loses its strokes by it). The page it was on, or null. */
  redoOrUndo(from, to, take) {
    const op = from.pop();
    if (!op) return null;
    to.push(op);
    for (const p of [op, op.also]) {
      if (!p) continue;
      const list = this.marks.get(p.page) || [];
      if (op.type === 'swap') {
        const [out, back] = take === 'add' ? [op.strokes, op.was] : [op.was, op.strokes];
        this.marks.set(p.page, exchange(list, out, back));
      } else {
        const own = new Set(p.strokes);
        this.marks.set(p.page, op.type === take ? list.filter((s) => !own.has(s)) : list.concat(p.strokes));
      }
      this.invalidate(p.page);
      this.save(p.page);
    }
    return op.page;
  }

  /** Saved after a short pause, not between two strokes of a word; at once if the app is already out of sight. */
  save(page) {
    clearTimeout(this.saveTimers.get(page));
    this.saveTimers.set(page, setTimeout(() => this.put(page), 350));
    if (document.hidden) this.saveNow();
  }

  put(page) {
    this.saveTimers.delete(page);
    store.putMarks(this.bookId, page, this.marks.get(page) || []).catch((e) => {
      console.warn('save marks', e);
      this.onLost && this.onLost(e);
    });
  }

  /** Whatever is waiting to be saved, now. */
  saveNow() {
    for (const [page, t] of [...this.saveTimers]) {
      clearTimeout(t);
      this.put(page);
    }
  }

  dispose() {
    for (const l of this.layers.values()) l.tex.dispose();
    this.layers.clear();
    this.saveNow();
  }
}

/** Do two strokes lie over each other (the same passage)? Their boxes overlap and their middles are within a line. */
function overEachOther(a, b) {
  const box = (s) => {
    let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
    for (let i = 0; i < s.pts.length; i += 2) {
      x0 = Math.min(x0, s.pts[i]);
      x1 = Math.max(x1, s.pts[i]);
      y0 = Math.min(y0, s.pts[i + 1]);
      y1 = Math.max(y1, s.pts[i + 1]);
    }
    return { x0, x1, y0, y1, my: (y0 + y1) / 2 };
  };
  const A = box(a);
  const B = box(b);
  const near = Math.max(a.w || 0, b.w || 0) * 0.6 || 0.008;
  return A.x0 <= B.x1 + near && B.x0 <= A.x1 + near && Math.abs(A.my - B.my) <= Math.max(near * 2, 0.014);
}

// ------------------------------------------------------------------ washes: finds, and what is picked up
const FIND = 'rgba(255, 205, 92, 0.62)';
const FOUND = 'rgba(255, 148, 38, 0.86)'; // the one you are at
const PICKED = 'rgba(134, 178, 232, 0.55)';
const HANDLE = 'rgba(34, 92, 176, 0.96)';

function drawFinds(ctx, finds, W, H) {
  if (!finds) return;
  for (const f of finds) {
    const h = (f.y1 - f.y0) * H;
    ctx.fillStyle = f.on ? FOUND : FIND;
    ctx.beginPath();
    ctx.roundRect(f.x0 * W - 0.12 * h, f.y0 * H - 0.03 * h, (f.x1 - f.x0) * W + 0.24 * h, h * 1.06, 0.2 * h);
    ctx.fill();
  }
}

/** Where a picked-up piece begins and ends stand a stem and a dot to take hold of. */
function drawWash(ctx, wash, ends, W, H) {
  ctx.fillStyle = PICKED;
  ctx.beginPath();
  for (const b of wash) ctx.rect(b.x0 * W, b.y0 * H, (b.x1 - b.x0) * W, (b.y1 - b.y0) * H);
  ctx.fill();
  if (!ends) return;
  ctx.fillStyle = HANDLE;
  ends.forEach((e, k) => {
    if (e.y !== undefined) {
      // (of a column: a bar above and one below)
      const w = (e.x1 - e.x0) * W;
      const h = Math.max(2.5, 0.09 * w);
      ctx.fillRect(e.x0 * W, e.y * H - h / 2, w, h);
      ctx.beginPath();
      ctx.arc(k ? e.x0 * W - 0.16 * w : e.x1 * W + 0.16 * w, e.y * H, Math.max(5, 0.24 * w), 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const h = (e.y1 - e.y0) * H;
    const w = Math.max(2.5, 0.09 * h);
    ctx.fillRect(e.x * W - w / 2, e.y0 * H, w, h);
    ctx.beginPath();
    ctx.arc(e.x * W, k ? e.y1 * H + 0.16 * h : e.y0 * H - 0.16 * h, Math.max(5, 0.24 * h), 0, Math.PI * 2);
    ctx.fill();
  });
}

function overBox(o, aspect) {
  let r = null;
  const add = (b) => (r = r ? unionRect(r, b) : b);
  for (const b of o.wash || []) {
    const h = b.line && b.line.down ? 1.3 * b.line.h : b.y1 - b.y0;
    add({ x0: b.x0 - h, x1: b.x1 + h, y0: b.y0 - 0.6 * h, y1: b.y1 + 0.6 * h });
  }
  for (const s of o.strokes || [])
    for (let i = 0; i < s.pts.length; i += 2) add({ x0: s.pts[i] - s.w, x1: s.pts[i] + s.w, y0: s.pts[i + 1] - s.w * aspect, y1: s.pts[i + 1] + s.w * aspect });
  return r || { x0: 0, x1: 0, y0: 0, y1: 0 };
}

/** `out` leaves the list, `back` takes its place. */
function exchange(list, out, back) {
  const gone = new Set(out);
  const at = list.findIndex((s) => gone.has(s));
  const rest = list.filter((s) => !gone.has(s));
  rest.splice(at < 0 ? rest.length : at, 0, ...back);
  return rest;
}

function round2(x) {
  return Math.round(x * 100) / 100;
}
function round4(x) {
  return Math.round(x * 10000) / 10000;
}
function round5(x) {
  return Math.round(x * 100000) / 100000;
}
function unionRect(a, b) {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}
function maxOf(a) {
  if (!a || !a.length) return 1;
  let m = 0;
  for (const x of a) if (x > m) m = x;
  return m;
}

// ------------------------------------------------------------------ geometry
/** Colour, alpha and tip of a stroke (falling back to the old fixed inks). */
export function strokeLook(s) {
  const legacy = INKS[s.tool] || INKS.yellow;
  return {
    rgb: s.c || legacy.rgb,
    alpha: s.a ?? legacy.alpha,
    tip: s.tip || 'round',
    kind: s.tool === 'pencil' ? 'pencil' : TOOL_KIND[s.tool] || 'marker',
    cover: s.gf && s.gf.length ? s.gf.reduce((a, b) => a + b, 0) / s.gf.length : 1, // a pencil's average grain, for flat fills
  };
}

const NIB_ANGLE = (-72 * Math.PI) / 180; // a chisel held the usual way: broad edge steep, leaning right
const NIB_THIN = 0.2; // nib thickness / nib length

/**
 * The stroke smoothed into a dense polyline in a W×H box: midpoint quadratics through the samples (as the
 * strokes have always been drawn), each split into short pieces, with interpolated half-widths (rs) and, for a
 * pencil, graphite cover (ds).
 */
function strokePath(s, W, H) {
  const p = s.pts;
  const n = p.length / 2;
  const wf = s.wf;
  const gf = s.gf;
  const r0 = Math.max(s.w * W, 0.9) / 2;
  const X = (i) => p[2 * i] * W;
  const Y = (i) => p[2 * i + 1] * H;
  const R = (i) => r0 * (wf && wf[i] != null ? wf[i] : 1);
  const D = (i) => (gf && gf[i] != null ? gf[i] : 1);
  const xs = [X(0)];
  const ys = [Y(0)];
  const rs = [R(0)];
  const ds = [D(0)];
  if (n === 1) return { xs, ys, rs, ds };
  const quad = (ax, ay, ar, ad, i, bx, by, br, bd) => {
    const cx = X(i);
    const cy = Y(i);
    const cr = R(i);
    const cd = D(i);
    const len = Math.hypot(cx - ax, cy - ay) + Math.hypot(bx - cx, by - cy);
    const steps = Math.max(1, Math.min(12, Math.ceil(len / 2.5)));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const a = (1 - t) * (1 - t);
      const b = 2 * t * (1 - t);
      const c = t * t;
      xs.push(a * ax + b * cx + c * bx);
      ys.push(a * ay + b * cy + c * by);
      rs.push(a * ar + b * cr + c * br);
      ds.push(a * ad + b * cd + c * bd);
    }
  };
  if (n === 2) {
    xs.push(X(1));
    ys.push(Y(1));
    rs.push(R(1));
    ds.push(D(1));
    return { xs, ys, rs, ds };
  }
  let ax = X(0);
  let ay = Y(0);
  let ar = R(0);
  let ad = D(0);
  for (let i = 1; i < n - 1; i++) {
    const bx = (X(i) + X(i + 1)) / 2;
    const by = (Y(i) + Y(i + 1)) / 2;
    const br = (R(i) + R(i + 1)) / 2;
    const bd = (D(i) + D(i + 1)) / 2;
    quad(ax, ay, ar, ad, i, bx, by, br, bd);
    ax = bx;
    ay = by;
    ar = br;
    ad = bd;
  }
  xs.push(X(n - 1));
  ys.push(Y(n - 1));
  rs.push(R(n - 1));
  ds.push(D(n - 1));
  return { xs, ys, rs, ds };
}

function signedArea(poly) {
  let a = 0;
  for (let i = 0, n = poly.length; i < n; i += 2) {
    const j = (i + 2) % n;
    a += poly[i] * poly[j + 1] - poly[j] * poly[i + 1];
  }
  return a / 2;
}
function orient(poly) {
  // every piece wound the same way, so the nonzero fill is their union
  if (signedArea(poly) < 0) {
    const out = new Array(poly.length);
    for (let i = 0, n = poly.length / 2; i < n; i++) {
      out[2 * i] = poly[2 * (n - 1 - i)];
      out[2 * i + 1] = poly[2 * (n - 1 - i) + 1];
    }
    return out;
  }
  return poly;
}
function arcSteps(r) {
  return Math.max(2, Math.min(9, Math.ceil(Math.sqrt(r) * 2.2)));
}
function circlePoly(x, y, r) {
  const n = arcSteps(r) * 2 + 2;
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    out.push(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  return out;
}
/** Hull of two discs: half a circle round each end joined by straight sides. */
function capsulePoly(ax, ay, ar, bx, by, br) {
  const dx = bx - ax;
  const dy = by - ay;
  const L = Math.hypot(dx, dy);
  if (L + Math.min(ar, br) <= Math.max(ar, br) + 1e-6) return ar > br ? circlePoly(ax, ay, ar) : circlePoly(bx, by, br);
  const ang = Math.atan2(dy, dx);
  const out = [];
  const sb = arcSteps(br);
  for (let k = 0; k <= sb; k++) {
    const a = ang - Math.PI / 2 + (k / sb) * Math.PI;
    out.push(bx + Math.cos(a) * br, by + Math.sin(a) * br);
  }
  const sa = arcSteps(ar);
  for (let k = 0; k <= sa; k++) {
    const a = ang + Math.PI / 2 + (k / sa) * Math.PI;
    out.push(ax + Math.cos(a) * ar, ay + Math.sin(a) * ar);
  }
  return out;
}
/** Convex hull (monotone chain) of a handful of points, as a flat array. */
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [];
  for (const q of pts) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const q = pts[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  lo.pop();
  up.pop();
  const out = [];
  for (const q of lo.concat(up)) out.push(q[0], q[1]);
  return out;
}
function nibCorners(x, y, r, angle) {
  const ex = Math.cos(angle) * r;
  const ey = Math.sin(angle) * r;
  const tx = -ey * NIB_THIN;
  const ty = ex * NIB_THIN;
  return [
    [x + ex + tx, y + ey + ty],
    [x + ex - tx, y + ey - ty],
    [x - ex - tx, y - ey - ty],
    [x - ex + tx, y - ey + ty],
  ];
}

/** The stroke as polygons (flat [x, y, …] arrays in a W×H box), all wound the same way. */
export function strokePolygons(s, W, H) {
  const { xs, ys, rs } = strokePath(s, W, H);
  const tip = strokeLook(s).tip;
  const polys = [];
  const n = xs.length;
  if (tip === 'chisel' || tip === 'across') {
    const angle = tip === 'chisel' ? NIB_ANGLE : NIB_ANGLE + Math.PI / 2; // (across: down a column of Chinese)
    if (n === 1) polys.push(hull(nibCorners(xs[0], ys[0], rs[0], angle)));
    for (let i = 0; i + 1 < n; i++) polys.push(hull(nibCorners(xs[i], ys[i], rs[i], angle).concat(nibCorners(xs[i + 1], ys[i + 1], rs[i + 1], angle))));
  } else {
    if (n === 1) polys.push(circlePoly(xs[0], ys[0], rs[0]));
    for (let i = 0; i + 1 < n; i++) polys.push(capsulePoly(xs[i], ys[i], rs[i], xs[i + 1], ys[i + 1], rs[i + 1]));
  }
  return polys.map(orient);
}

/** Draw a stroke into a 2D context. `clip` ({ x, y, w, h }): only this part is wanted (a pencil draws less). */
export function drawStroke(ctx, s, W, H, clip = null) {
  if (s.tool === 'hand') return drawHand(ctx, s, W, H); // (her typed note, written in the margin: hand.js)
  const look = strokeLook(s);
  if (!s.pts || s.pts.length < 2) return;
  if (look.kind === 'pencil') return drawGraphite(ctx, s, look, W, H, clip);
  const polys = strokePolygons(s, W, H);
  ctx.save();
  ctx.globalAlpha = look.alpha;
  ctx.fillStyle = `rgb(${look.rgb.join(',')})`;
  ctx.beginPath();
  for (const q of polys) {
    ctx.moveTo(q[0], q[1]);
    for (let i = 2; i < q.length; i += 2) ctx.lineTo(q[i], q[i + 1]);
    ctx.closePath();
  }
  ctx.fill('nonzero');
  if (s.arrow) arrowHead(ctx, s, W, H);
  ctx.restore();
}

/**
 * The arrow pen's head: a filled triangle at the end of the stroke, turned the way the stroke was going when it got
 * there. Sized off the stroke's own width, so a fine arrow and a broad one keep their proportions.
 */
function arrowHead(ctx, s, W, H) {
  const pts = s.pts;
  const n = pts.length / 2;
  if (n < 3) return;
  const x = pts[(n - 1) * 2] * W;
  const y = pts[(n - 1) * 2 + 1] * H;
  // (the direction over the last stretch that is long enough to have one: a wobble at the very tip would turn the head)
  let i = n - 2;
  while (i > 0 && Math.hypot(x - pts[i * 2] * W, y - pts[i * 2 + 1] * H) < 7) i--;
  const dx = x - pts[i * 2] * W;
  const dy = y - pts[i * 2 + 1] * H;
  const d = Math.hypot(dx, dy);
  if (d < 1) return;
  const ux = dx / d;
  const uy = dy / d;
  const w = Math.max(1.1, (s.w || 0.0023) * W);
  const len = Math.max(9, w * 5.2);
  const half = len * 0.46;
  const bx = x - ux * len;
  const by = y - uy * len;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(bx - uy * half, by + ux * half);
  ctx.lineTo(bx + uy * half, by - ux * half);
  ctx.closePath();
  ctx.fill();
}

// ------------------------------------------------------------------ graphite
// A pencil line is laid down as its cover: how much of the paper the lead touches, by pressure, grade and tilt, with a
// sparser fringe where its edge only meets the highest fibres. Which fibres those are is the page's business. The cover is
// painted into a scratch canvas piece by piece, keeping the larger value where pieces overlap (so a stroke never doubles up
// on itself), then laid down once at the lead's alpha.
const COVER_STEPS = 48;
const FRAY = [
  { r: 1.4, d: 0.34 },
  { r: 1, d: 1 },
];
let scratch = null;
let sctx = null;

function scratchFor(w, h) {
  if (!scratch) {
    scratch = document.createElement('canvas');
    scratch.width = scratch.height = 64;
    sctx = scratch.getContext('2d', { willReadFrequently: true }); // read back every draw: keep it on the CPU
  }
  if (scratch.width < w || scratch.height < h) {
    scratch.width = Math.max(scratch.width, Math.ceil(w / 64) * 64);
    scratch.height = Math.max(scratch.height, Math.ceil(h / 64) * 64);
  }
  return sctx;
}

function drawGraphite(ctx, s, look, W, H, clip) {
  const { xs, ys, rs, ds } = strokePath(s, W, H);
  const n = xs.length;
  const fr = FRAY[0].r;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const r = rs[i] * fr + 1.5;
    x0 = Math.min(x0, xs[i] - r);
    x1 = Math.max(x1, xs[i] + r);
    y0 = Math.min(y0, ys[i] - r);
    y1 = Math.max(y1, ys[i] + r);
  }
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(W, Math.ceil(x1));
  y1 = Math.min(H, Math.ceil(y1));
  if (clip) {
    x0 = Math.max(x0, Math.floor(clip.x));
    y0 = Math.max(y0, Math.floor(clip.y));
    x1 = Math.min(x1, Math.ceil(clip.x + clip.w));
    y1 = Math.min(y1, Math.ceil(clip.y + clip.h));
  }
  const bw = x1 - x0;
  const bh = y1 - y0;
  if (bw <= 0 || bh <= 0) return;
  const g = scratchFor(bw, bh);
  // 1. the cover, as grey on black; 'lighten' keeps the larger where pieces overlap
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, bw, bh);
  g.globalCompositeOperation = 'lighten';
  g.setTransform(1, 0, 0, 1, -x0, -y0);
  const step = (d) => Math.min(COVER_STEPS, Math.round(d * COVER_STEPS));
  for (const pass of FRAY) {
    const bins = [];
    const add = (k, poly) => {
      if (k > 0) (bins[k] || (bins[k] = [])).push(orient(poly));
    };
    if (n === 1) add(step(ds[0] * pass.d), circlePoly(xs[0], ys[0], rs[0] * pass.r));
    for (let i = 0; i + 1 < n; i++) {
      // pieces wholly outside the wanted part are skipped
      const m = Math.max(rs[i], rs[i + 1]) * pass.r + 1;
      if (Math.max(xs[i], xs[i + 1]) + m < x0 || Math.min(xs[i], xs[i + 1]) - m > x1) continue;
      if (Math.max(ys[i], ys[i + 1]) + m < y0 || Math.min(ys[i], ys[i + 1]) - m > y1) continue;
      add(step(((ds[i] + ds[i + 1]) / 2) * pass.d), capsulePoly(xs[i], ys[i], rs[i] * pass.r, xs[i + 1], ys[i + 1], rs[i + 1] * pass.r));
    }
    bins.forEach((polys, k) => {
      if (!polys) return;
      const v = Math.round((k / COVER_STEPS) * 255);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.beginPath();
      for (const q of polys) {
        g.moveTo(q[0], q[1]);
        for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]);
        g.closePath();
      }
      g.fill('nonzero');
    });
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  // 2. the cover becomes the lead's alpha
  const img = g.getImageData(0, 0, bw, bh);
  const px = img.data;
  const [cr, cg, cb] = look.rgb;
  for (let i = 0; i < px.length; i += 4) {
    px[i + 3] = px[i];
    px[i] = cr;
    px[i + 1] = cg;
    px[i + 2] = cb;
  }
  g.putImageData(img, 0, 0);
  ctx.save();
  ctx.globalAlpha = look.alpha;
  ctx.drawImage(scratch, 0, 0, bw, bh, x0, y0, bw, bh);
  ctx.restore();
}

/**
 * A stroke cut by the rubber at (u, v), radius r: the pieces of it that are left. The stroke is followed as it is drawn,
 * a fine step at a time; every step the rubber does not cover is kept, with its own width and grain, and the runs of
 * those steps are the pieces. A piece of no length is no piece: it is gone.
 */
function splitStroke(s, u, v, r, aspect) {
  const p = s.pts;
  const n = p.length / 2;
  if (n < 2) return [];
  const half = (x) => (s.w * (s.wf && s.wf[x] != null ? s.wf[x] : 1)) / 2;
  const step = 0.0016; // about two pixels on a 1024-wide page
  const runs = [];
  let run = null;
  const push = (x, y, wf, gf) => {
    if (!run) {
      run = { pts: [], wf: [], gf: s.gf ? [] : null };
      runs.push(run);
    }
    run.pts.push(x, y);
    run.wf.push(wf);
    if (run.gf) run.gf.push(gf);
  };
  const breakRun = () => {
    run = null;
  };
  for (let i = 0; i < n - 1; i++) {
    const x0 = p[2 * i];
    const y0 = p[2 * i + 1];
    const x1 = p[2 * i + 2];
    const y1 = p[2 * i + 3];
    const len = Math.hypot((x1 - x0), (y1 - y0) / aspect);
    const steps = Math.max(1, Math.ceil(len / step));
    for (let k = i ? 1 : 0; k <= steps; k++) {
      const t = k / steps;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const wf = (s.wf ? s.wf[i] + ((s.wf[i + 1] ?? s.wf[i]) - s.wf[i]) * t : 1);
      const gf = s.gf ? (s.gf[i] ?? 1) + ((s.gf[i + 1] ?? s.gf[i]) - (s.gf[i] ?? 1)) * t : 1;
      const dx = x - u;
      const dy = (y - v) / aspect;
      const reach = r + (s.w * wf) / 2;
      if (dx * dx + dy * dy <= reach * reach) breakRun();
      else push(round4(x), round4(y), round2(wf), round2(gf));
    }
  }
  // a piece that is hardly a piece is a fleck of ink where the rubber stopped: it goes with the rest
  const pieces = [];
  for (const r2 of runs) {
    const count = r2.pts.length / 2;
    if (count < 2) continue;
    let len = 0;
    for (let i = 1; i < count; i++) len += Math.hypot(r2.pts[2 * i] - r2.pts[2 * i - 2], (r2.pts[2 * i + 1] - r2.pts[2 * i - 1]) / aspect);
    if (len < Math.max(0.004, half(0) * 0.8)) continue;
    const piece = { ...s, pts: r2.pts, wf: r2.wf };
    if (s.gf) piece.gf = r2.gf;
    pieces.push(piece);
  }
  return pieces;
}

function hitStroke(s, u, vy, r, aspect) {
  const p = s.pts;
  const r2 = r * r;
  for (let i = 0; i < p.length; i += 2) {
    const ax = p[i];
    const ay = p[i + 1] / aspect;
    if (i + 2 >= p.length) {
      const dx = u - ax;
      const dy = vy - ay;
      if (dx * dx + dy * dy <= r2) return true;
      break;
    }
    const bx = p[i + 2];
    const by = p[i + 3] / aspect;
    const vx = bx - ax;
    const vy2 = by - ay;
    const L = vx * vx + vy2 * vy2 || 1e-9;
    let t = ((u - ax) * vx + (vy - ay) * vy2) / L;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = u - (ax + vx * t);
    const dy = vy - (ay + vy2 * t);
    if (dx * dx + dy * dy <= r2) return true;
  }
  return false;
}
