// Notes from the keyboard, in handwriting: with the pen or the pencil in hand, a tap on the paper sets a caret there, and what
// you type is written as you type it, in that pen's ink. No box, nothing to drag: the lines are as long as there is empty
// paper. What is written are strokes like any others (hand.js); the first of them remembers the words, so that a tap on them
// with the pen lets you write on.

import { clamp } from './anim.js';
import { LEAD, longest, pressures, write } from './hand-pen.js';
import { TOOL_KIND, inkSettings, makeStroke, pointFactors } from './ink.js';

const UNIT = 0.00098; // of a page's height: a tenth of a small letter's (they are about 2 mm high)
const field = () => document.getElementById('note-in');
const round = (x) => +x.toFixed(5);

export class Notes {
  /** The tool in hand writes with the keyboard too. (Not once the Pencil is there: whoever has that writes by hand.) */
  get writes() {
    const kind = TOOL_KIND[this.tool];
    return !this.app.penSeen && (kind === 'pen' || kind === 'pencil');
  }

  /** A tap at (u, v) of a page: a caret there; or in the note that stands there. */
  openNote({ page, u, v }) {
    this.endNote();
    const { aspect } = this.ink;
    const old = this.ink.noteAt(page, u, v);
    let n;
    if (old) {
      const { txt, pts } = old[0];
      n = { page, x: pts[0] - txt.x, y: pts[1] - txt.y, wide: txt.wide, unit: txt.unit, was: old, as: old[0] };
      field().value = txt.t;
      this.ink.lift(page, old);
    } else {
      const room = this.roomAt(page, u, v);
      // (a page printed to its edges may have nowhere for the words: better to say so than to write over the print)
      if (!room) {
        this.app.ui.toast('There is no empty paper here for a note', 3400);
        return;
      }
      n = { page, was: [], as: makeStroke(this.tool), ...room };
      field().value = '';
    }
    n.aspect = aspect;
    this.note = n;
    const f = field();
    f.hidden = document.getElementById('caret').hidden = false;
    document.getElementById('caret').style.background = `rgb(${n.as.c.join(',')})`;
    this.layNote();
    f.focus({ preventScroll: true });
    f.setSelectionRange(f.value.length, f.value.length);
    this.app.ui.writing();
    // (a page's print is read the first time it is asked for: if it was not at hand, the words are placed again once it is)
    if (this.text && !this.text.words(page)) {
      this.text.words(page, () => {
        if (this.note !== n) return;
        const room = this.roomAt(page, u, v);
        if (!room) return;
        Object.assign(n, room);
        this.layNote();
      });
    }
  }

  /** The paper already spoken for on a page: the print, and ink that is not this note's. */
  busyOn(page) {
    const t = this.text && this.text.words(page);
    const out = [];
    for (const q of (t && t.lines) || []) out.push({ x0: q.x0, x1: q.x1, y0: q.y0, y1: q.y1 });
    for (const s of this.ink.marks.get(page) || []) {
      let x0 = 1;
      let x1 = 0;
      let y0 = 1;
      let y1 = 0;
      for (let i = 0; i + 1 < s.pts.length; i += 2) {
        const a = s.pts[i];
        const b = s.pts[i + 1];
        if (a < x0) x0 = a;
        if (a > x1) x1 = a;
        if (b < y0) y0 = b;
        if (b > y1) y1 = b;
      }
      if (x1 > x0) out.push({ x0, x1, y0, y1 });
    }
    return out;
  }

  /** The clear band in the column from x to x + w that holds `need`, the one the tap is in or the first below it; else the last above it. */
  clearAt(busy, x, w, need, near) {
    const TOP = 0.02;
    const FOOT = 0.988;
    const bands = busy
      .filter((b) => b.x1 > x + 0.002 && b.x0 < x + w - 0.002)
      .map((b) => [Math.max(TOP, b.y0), Math.min(FOOT, b.y1)])
      .sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let head = TOP;
    for (const [a, b] of bands) {
      if (b <= head) continue;
      if (a > head) gaps.push([head, Math.min(a, FOOT)]);
      head = Math.max(head, b);
      if (head >= FOOT) break;
    }
    if (head < FOOT) gaps.push([head, FOOT]);
    const fits = gaps.filter(([a, b]) => b - a >= need);
    if (!fits.length) return null;
    return fits.find(([, b]) => b >= near) || fits[fits.length - 1];
  }

  /**
   * Where the words go: clear paper for them near the tap, below it first (a note usually goes under the line it is
   * written beside), then above it, then in a margin - as wide a line as that paper allows. Null if the page has no
   * room big enough: her pages are printed to the edges, and words written over the print cannot be read.
   */
  roomAt(page, u, v) {
    const t = this.text && this.text.words(page);
    const at = (list, k) => list.slice().sort((a, b) => a - b)[Math.floor(k * (list.length - 1))];
    const lines = (t && t.lines) || [];
    const l = lines.length > 3 ? at(lines.map((q) => q.x0), 0.1) : 0.12;
    const r = lines.length > 3 ? at(lines.map((q) => q.x1), 0.9) : 0.9;
    const u1 = UNIT / this.ink.aspect;
    const tall = 34 * UNIT; // (a line of letters, and the air above it)
    const busy = this.busyOn(page);
    // a line as wide as the print, then narrower, each near the tap and in either margin
    const widths = [r - l, 0.6, 0.42, 0.26].filter((w) => w >= 0.16);
    const starts = (w) => {
      const keep = (x) => +clamp(x, 0.02, 0.992 - w).toFixed(4);
      return [...new Set([keep(u - 0.2 * w), keep(l), keep(r - w), keep(0.02), keep(0.992 - w)])];
    };
    for (const w of widths) {
      for (const x of starts(w)) {
        const unit = UNIT * clamp(w / u1 / 100, 0.84, 1);
        const gap = this.clearAt(busy, x, w, tall + 8 * unit, v - 2 * unit);
        if (!gap) continue;
        const y = clamp(v, gap[0] + 9 * unit, gap[1] - 3 * unit);
        return { x, wide: (w * this.ink.aspect) / unit, unit, y };
      }
    }
    return null;
  }

  /** What stands in the field, as strokes on the page. */
  layNote() {
    const n = this.note;
    const { aspect } = n;
    const text = field().value;
    // (a word a little longer than the line: all of it is written smaller, though not so small that the pen would fill it)
    const small = clamp(n.wide / longest(text), 0.86, 1);
    const unit = n.unit * small;
    const w = write(text, n.wide / small);
    // (at the foot of a page it grows upward)
    const foot = 0.988 - ((w.lines - 1) * LEAD + 8) * unit;
    n.top = Math.max(0.02, Math.min(n.y, foot));
    n.at = w.at;
    n.now = unit;
    const { w: thick, tool, ...as } = n.as;
    const sens = inkSettings.get(tool).pressure;
    n.strokes = w.ways.map((P) => {
      const f = pressures(P).map((p) => pointFactors(tool, p, sens));
      const s = { tool, c: as.c, a: as.a, w: thick, tip: 'round', pts: P.flatMap(([x, y]) => [round(n.x + (x * unit) / aspect), round(n.top - y * unit)]), wf: f.map((q) => +q.wf.toFixed(2)) };
      if (as.g) s.g = as.g;
      if (f[0].gf != null) s.gf = f.map((q) => +q.gf.toFixed(2));
      return s;
    });
    // (the words may have grown into the print: they are moved, once, to the nearest clear paper that holds them)
    if ((n.moves || 0) < 3 && n.strokes.length) {
      const box = this.blockOf(n.strokes);
      const busy = this.busyOn(n.page);
      const air = 3 * unit;
      const hits = busy.some((b) => b.x1 > box.x0 + 0.002 && b.x0 < box.x1 - 0.002 && b.y1 > box.y0 - air && b.y0 < box.y1 + air);
      if (hits) {
        const gap = this.clearAt(busy, n.x, (n.wide * unit) / aspect, box.y1 - box.y0 + 2 * air, box.y0);
        if (gap) {
          const top = clamp(box.y0, gap[0] + air, gap[1] - (box.y1 - box.y0) - air);
          n.moves = (n.moves || 0) + 1;
          n.y += top - box.y0;
          return this.layNote();
        }
      }
    }
    this.ink.setOver(n.strokes.length ? { page: n.page, strokes: n.strokes } : null);
    this.placeCaret();
    this.app.invalidate();
  }

  /** The box the written strokes take on the page. */
  blockOf(strokes) {
    let x0 = 1;
    let x1 = 0;
    let y0 = 1;
    let y1 = 0;
    for (const s of strokes) {
      for (let i = 0; i + 1 < s.pts.length; i += 2) {
        const a = s.pts[i];
        const b = s.pts[i + 1];
        if (a < x0) x0 = a;
        if (a > x1) x1 = a;
        if (b < y0) y0 = b;
        if (b > y1) y1 = b;
      }
    }
    return { x0, x1, y0, y1 };
  }

  placeCaret() {
    const n = this.note;
    if (!n) return;
    const f = field();
    const unit = n.now;
    const [x, line] = n.at[Math.min(f.selectionStart ?? 0, n.at.length - 1)] || [0, 0];
    const u = n.x + ((x + 0.6) * unit) / n.aspect;
    const v = n.top + line * LEAD * unit;
    const a = this.pagePx(n.page, u + (16 * 0.17 * unit) / n.aspect, v - 16 * unit);
    const b = this.pagePx(n.page, u - (4 * 0.17 * unit) / n.aspect, v + 4 * unit);
    const c = document.getElementById('caret');
    if (!a || !b) return;
    const h = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (const el of [c, f]) {
      el.style.left = `${a[0]}px`;
      el.style.top = `${a[1]}px`;
    }
    c.style.height = `${h}px`;
    c.style.transform = `rotate(${Math.atan2(a[0] - b[0], b[1] - a[1])}rad)`;
    // (it doesn't blink while you type)
    c.style.animation = 'none';
    c.offsetWidth;
    c.style.animation = '';
  }

  /** Done: it is ink now. One thing to undo, however long it was. True if there was anything to it. */
  endNote() {
    const n = this.note;
    if (!n) return false;
    this.note = null;
    const f = field();
    const text = f.value.replace(/\s+$/, '');
    f.hidden = document.getElementById('caret').hidden = true;
    f.blur();
    this.ink.setOver(null);
    const id = Date.now().toString(36);
    const [first] = n.strokes;
    if (text && first) {
      for (const s of n.strokes) s.n = id;
      first.txt = { t: text, x: round(first.pts[0] - n.x), y: round(first.pts[1] - n.top), wide: Math.round(n.wide), unit: +n.unit.toPrecision(4) };
    }
    const same = n.was.length && n.was[0].txt.t === text;
    this.ink.lay(n.page, n.was, same ? n.was : text ? n.strokes : []);
    this.updateBar();
    this.app.invalidate();
    return !!text;
  }

  initNotes() {
    const f = field();
    // (after a finger's tap a browser says “mouse down” there as well, which would take the keyboard away again)
    this.app.canvas.addEventListener('mousedown', (e) => this.note && e.preventDefault());
    f.addEventListener('input', () => this.note && this.layNote());
    f.addEventListener('blur', () => {
      if (this.endNote()) this.noteDone = performance.now();
    });
    f.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.endNote();
    });
    document.addEventListener('selectionchange', () => this.note && document.activeElement === f && this.placeCaret());
  }
}
