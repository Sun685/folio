// Her typed note, written in the margin in a hand. The words are set in a handwriting face — Latin letters in one, Arabic
// in another, each glyph taking whichever of the two has it — and laid down the outer margin the way a reader writes in a
// book: turned a quarter, running down the page, so a whole phrase fits beside the print instead of two letters.
//
// The unsteadiness of a real hand is added here too, and it is the same every time the note is drawn: the seed is the
// note's own id, so the page looks the same when it is opened again, when it is printed, and when it is exported. That is
// the one thing a hand-drawn line must never do — shift under her eyes.

const FAMILY = '"Folio Hand","Folio Hand Arabic","Segoe Script","Snell Roundhand",cursive';

/** The em of the writing, as a fraction of the page's width. */
import * as pen from './hand-pen.js';

export const HAND_SIZES = { s: 0.019, m: 0.025, l: 0.033 };
// A hand has to be readable at arm's length, whatever the margin's width, and at these fractions a note in the margin
// came out a line of specks. The scale is applied where the writing is laid out rather than to the fractions, so every
// note grows - the ones she has already written as well as the ones she writes next, since a note keeps only which size
// she chose, never the numbers.
export const HAND_BIGGER = 1.4;

/** Where the writing sits across the page: the outer edge of the margin, and how far in from it the writing may reach. */
export const HAND_EDGE = 0.972;
export const HAND_BAND = 0.15;
/** Where the first line starts, down the page. */
export const HAND_TOP = 0.035;

const LINE = 1.95; // line spacing, in ems: room for a hand's tall letters and the tails under them
const CANON = 1000; // layout is worked out at this page width, so it is the same at every size it is drawn
const RTL = /[\u0591-\u07FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR = /[A-Za-z\u00C0-\u024F\u0370-\u04FF]/;

/** A number from the note's own id: the same note, the same hand, every time. */
export function handSeed(id) {
  let h = 2166136261;
  const s = String(id || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** xorshift: small, fast, and the same sequence everywhere. */
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

/** Which way the note reads: by its first letter that is not a number or a space. */
export function isRtl(text) {
  for (const ch of String(text)) {
    if (RTL.test(ch)) return true;
    if (LTR.test(ch)) return false;
  }
  return false;
}

let measuring = null;
function measurer() {
  if (!measuring) {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    measuring = c.getContext('2d');
  }
  return measuring;
}

const fontOf = (em) => `500 ${em}px ${FAMILY}`;

/** Lines of `text` that fit `maxW` at the measurer's current font. Words are kept whole; a paragraph break is kept. */
function wrap(text, maxW, ctx) {
  const out = [];
  for (const para of String(text).split(/\r?\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (line && ctx.measureText(t).width > maxW) {
        out.push(line);
        line = w;
      } else line = t;
    }
    if (line) out.push(line);
  }
  return out;
}

const plans = new Map(); // the same note in the same place on the same page shape is worked out once

/**
 * How a note lies, worked out at a page CANON wide and 1/aspect tall, as fractions of the page.
 *   where 'right'  down the right margin, turned a quarter (the page tilted the other way to read it)
 *   where 'left'   up the left margin, turned the other quarter, so it reads the right way up for that margin
 *   where 'free'   flat, from the spot she tapped, wrapped to a column that fits on the page
 * → { em, lineH, lines, perCol, blockW, blockH, clipped }, all lengths as fractions of the page's width/height.
 */
export function plan(stroke, aspect) {
  const size = HAND_SIZES[stroke && stroke.handSize] || (typeof stroke.w === 'number' ? stroke.w : HAND_SIZES.m) || HAND_SIZES.m;
  const a = aspect > 0 ? aspect : 0.72;
  const where = (stroke && stroke.where) || 'right';
  const text = String((stroke && stroke.text) || '');
  // A note in a right-to-left script is never turned a quarter to run down the margin: turned, Arabic cannot be read.
  // It lies flat and wraps to the margin's width instead, and Latin keeps the quarter turn.
  const flat = where !== 'free' && isRtl(text);
  const free = where === 'free' || flat;
  const key = `${text}|${size}|${a.toFixed(4)}|${where}|${(stroke.u ?? 0).toFixed(3)}`;
  const had = plans.get(key);
  if (had) return had;

  const Wc = CANON;
  const Hc = CANON / a;
  const ctx = measurer();
  const padTop = HAND_TOP * Hc;
  let em = size * CANON * HAND_BIGGER;
  let lines = [];
  let lineH = em * LINE;
  let perCol = 1;
  let maxCols = 1;
  let runLen = Hc - 2 * padTop;
  if (free) {
    const u = stroke.u == null ? 0.2 : stroke.u;
    runLen = flat ? Math.max(CANON * 0.2, HAND_BAND * Wc) : Math.max(CANON * 0.22, Math.min(0.46 * Wc, (0.985 - u) * Wc));
    maxCols = 1;
  }
  for (let k = 0; k < 6; k++) {
    lineH = em * LINE;
    if (free) {
      perCol = Math.max(1, Math.floor((Hc * 0.94) / lineH));
    } else {
      perCol = Math.max(1, Math.floor(runLen / lineH));
      maxCols = Math.max(1, Math.floor((HAND_BAND * Wc) / lineH));
    }
    ctx.font = fontOf(em);
    lines = wrap(text, runLen, ctx);
    if (free) {
      if (lines.length * lineH <= Hc * 0.94) break;
    } else if (Math.ceil(lines.length / perCol) <= maxCols) break;
    if (em <= size * CANON * HAND_BIGGER * 0.74) break;
    em *= 0.9;
  }
  let shown = lines.length;
  if (free) shown = Math.min(lines.length, Math.max(1, Math.floor((Hc * 0.94) / (em * LINE))));
  else {
    const cols = Math.max(1, Math.min(maxCols, Math.ceil(lines.length / perCol)));
    shown = Math.min(lines.length, perCol * cols);
  }
  let widest = 0;
  ctx.font = fontOf(em);
  for (const l of lines.slice(0, shown)) widest = Math.max(widest, ctx.measureText(l).width);
  const cols = Math.max(1, Math.ceil(shown / perCol));
  // a note turned into a margin runs ALONG the page for as long as its longest line is, and ACROSS it by its columns;
  // a note flat on the page is the other way round
  const along = free ? (shown * lineH + em * 0.4) / Hc : (widest + em * 0.6) / Hc;
  const across = free ? (widest + em * 0.6) / Wc : (cols * lineH + em * 1.05) / Wc;
  const p = { em, lineH, perCol, lines: lines.slice(0, shown), clipped: lines.length > shown, blockW: across, blockH: along, across, along, where, flat };
  if (plans.size > 160) plans.clear();
  plans.set(key, p);
  return p;
}

/** How tall a note stands, as a fraction of the page's height: what the next note down the same margin steps past. */
export function handHeight(note, aspect) {
  return plan(handStroke(note), aspect).blockH;
}

// ------------------------------------------------------------------ drawing
let scratch = null;
let sctx = null;

function scratchFor(w, h) {
  if (!scratch) {
    scratch = document.createElement('canvas');
    scratch.width = scratch.height = 64;
    sctx = scratch.getContext('2d');
  }
  if (scratch.width < w) scratch.width = Math.ceil(w / 64) * 64;
  if (scratch.height < h) scratch.height = Math.ceil(h / 64) * 64;
  return sctx;
}

/**
 * One line, drawn with the unsteadiness of a hand: the line is set once, then laid down in narrow upright strips, each a
 * hair higher or lower than the last. Cutting the line up and not the letters keeps the joining of Arabic and the order of
 * a mixed line exactly as the browser shapes them — which per-letter drawing would break.
 */
function drawLine(ctx, text, em, wobble) {
  const m = ctx.measureText(text);
  const asc = Math.max(em * 0.9, m.actualBoundingBoxAscent || em * 0.9);
  const desc = Math.max(em * 0.3, m.actualBoundingBoxDescent || em * 0.3);
  const tw = Math.ceil(m.width) + 2;
  const th = Math.ceil(asc + desc) + 4;
  if (tw < 2) return;
  const g = scratchFor(tw, th);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, tw, th);
  g.font = ctx.font;
  g.fillStyle = ctx.fillStyle;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  try {
    g.direction = ctx.direction;
  } catch {}
  g.fillText(text, 1, asc + 2);
  const strip = Math.max(3, Math.round(em * 0.2));
  const amp = em * 0.035;
  const phase = wobble * Math.PI * 2;
  for (let x = 0; x < tw; x += strip) {
    const w = Math.min(strip, tw - x);
    const t = x / tw;
    const dy = Math.sin(t * Math.PI * 4.6 + phase) * amp + Math.sin(t * Math.PI * 1.7 + phase * 1.9) * amp * 0.55;
    ctx.drawImage(scratch, x, 0, w, th, x - 1, -asc - 2 + dy, w, th);
  }
}


/**
 * A line of the note, written. Latin goes down as pen strokes from hand-pen.js — his alphabet, each letter the way a pen
 * takes through it, which reads as writing rather than as a hand font at the small sizes a note is set at. Anything his
 * alphabet does not carry (Arabic, Hebrew, Greek, Chinese) keeps the face, which shapes those scripts properly.
 */
const PENFUL = /^[\x20-\x7e\u00a0-\u024f\u2010-\u2019\u201c-\u201d]*$/;

function drawWritten(ctx, text, em, wobble, s) {
  if ((s && s.face) || !PENFUL.test(text) || !pen || !pen.write) return drawLine(ctx, text, em, wobble);
  let laid;
  try {
    laid = pen.write(text, 100000);
  } catch {
    return drawLine(ctx, text, em, wobble);
  }
  if (!laid || !laid.ways || !laid.ways.length) return drawLine(ctx, text, em, wobble);
  const unit = em / 18; // (his small letters are ten units tall, so this sets the writing at the size of the face it replaces)
  const ink = ctx.fillStyle;
  ctx.save();
  ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const drift = (wobble - 0.5) * 0.12;
  for (const P of laid.ways) {
    if (!P || P.length < 2) continue;
    const pr = pen.pressures(P);
    for (let i = 1; i < P.length; i++) {
      const [x0, y0] = P[i - 1];
      const [x1, y1] = P[i];
      const w = Math.max(0.7, em * 0.105 * (0.62 + 0.55 * (pr[i] ?? 0.8)));
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0 * unit, -y0 * unit + drift * em * 0.06);
      ctx.lineTo(x1 * unit, -y1 * unit + drift * em * 0.06);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * The pointer: a line drawn from the writing to the spot she tapped, in the same ink and with the same unsteadiness, with
 * a small head at the far end. Only for a note that had to move: it says which words the writing is about.
 */
function drawPointer(ctx, s, box, W, H, em, r) {
  const ref = s.ref;
  if (!ref || ref.u == null || ref.v == null) return;
  const x0 = box.u * W + em * 0.2;
  const y0 = box.v * H;
  const x1 = x0 + box.across * W;
  const y1 = y0 + box.along * H;
  const rx = Math.min(Math.max(ref.u, 0.01), 0.99) * W;
  const ry = Math.min(Math.max(ref.v, 0.01), 0.99) * H;
  // from the side of the writing the spot is on, a little away from the box
  const ax = Math.min(Math.max(rx, x0), x1);
  const ay = Math.min(Math.max(ry, y0), y1);
  const dx = rx - ax;
  const dy = ry - ay;
  const len = Math.hypot(dx, dy);
  if (len < em * 0.5) return; // (the writing already sits on the spot)
  const nx = dx / len;
  const ny = dy / len;
  const gap = em * 0.25;
  const sx = ax + nx * gap;
  const sy = ay + ny * gap;
  const ex = rx - nx * em * 0.35;
  const ey = ry - ny * em * 0.35;
  // close beside the words: a short thin rule from the writing toward the word, the way a reader underlines what the
  // note is about. No head: at this distance an arrow would shout, and the rule only has to say which word it means.
  if (len < em * 7) {
    const run = Math.min(len * 0.6, em * 2.4);
    const ux = ex - nx * run;
    const uy = ey - ny * run;
    const bw = (r() - 0.5) * em * 0.3;
    ctx.save();
    ctx.strokeStyle = `rgb(${(s.c || [30, 28, 52]).join(',')})`;
    ctx.globalAlpha = (s.a == null ? 0.93 : s.a) * 0.8;
    ctx.lineWidth = Math.max(1, em * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ux, uy);
    ctx.quadraticCurveTo((ux + ex) / 2 - ny * bw, (uy + ey) / 2 + nx * bw, ex, ey);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // a hand's line is not straight: it bows a little, always the same way for the same note
  const bow = (r() - 0.5) * Math.min(len * 0.22, em * 2.2);
  const mx = (sx + ex) / 2 - ny * bow;
  const my = (sy + ey) / 2 + nx * bow;
  ctx.save();
  ctx.strokeStyle = `rgb(${(s.c || [30, 28, 52]).join(',')})`;
  ctx.globalAlpha = (s.a == null ? 0.93 : s.a) * 0.85;
  ctx.lineWidth = Math.max(1.1, em * 0.12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const qx = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * mx + t * t * ex;
    const qy = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * my + t * t * ey;
    ctx.lineTo(qx + (r() - 0.5) * em * 0.06, qy + (r() - 0.5) * em * 0.06);
  }
  ctx.stroke();
  // the head: two short strokes off the same end, one a touch longer than the other
  const head = em * 1.05;
  const ang = Math.atan2(ey - my, ex - mx);
  for (const [spread, size] of [[0.42, 1], [-0.42, 0.88]]) {
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(ang + spread) * head * size, ey - Math.sin(ang + spread) * head * size);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A note as ink on the page picture. `s`: { text, c: [r,g,b], a, w (the em, a fraction of the page's width), where
 * ('right' | 'left' | 'free'), u, v, seed, note }.
 */
export function drawHand(ctx, s, W, H) {
  const text = String((s && s.text) || '');
  if (!text.trim() || !W || !H) return;
  const p = plan(s, W / H);
  const k = W / CANON;
  const em = p.em * k;
  const lineH = p.lineH * k;
  const r = rng((s.seed >>> 0) || handSeed(s.note || text));
  const rtl = isRtl(text);
  const where = p.where;
  const flat = !!p.flat;
  let u = s.u == null ? (where === 'left' ? 1 - HAND_EDGE : HAND_EDGE) : s.u;
  let v = s.v == null ? HAND_TOP : s.v;
  // A note that points at words she selected sits beside them: outside the end of the selection on the side the page has
  // room on, at the height of the line, worked out from the box each time it is drawn so it follows the words.
  if (s.sel && where === 'free') {
    const at = placeForSelection(s.sel, p, s.lines);
    u = at.u;
    v = at.v;
  }
  ctx.save();
  ctx.fillStyle = `rgb(${(s.c || [30, 28, 52]).join(',')})`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  try {
    ctx.direction = rtl ? 'rtl' : 'ltr';
  } catch {}
  // (a note whose script needs the face is not drawn in whatever the browser would fall back on: until the face is
  // there it is left alone, and drawn the moment it arrives, since the notes are re-laid when ready() resolves)
  const needsFace = p.lines.some((l) => l && !PENFUL.test(l));
  if (needsFace && !facesUp) {
    ctx.restore();
    ready().catch(() => {});
    return;
  }
  ctx.font = fontOf(em);
  // Nothing of a note is cut by the edge of the page: the block is measured with the face it is about to be drawn in,
  // and the whole note is moved in by however much it would have hung over - across the page and down it.
  {
    const edge = 0.006;
    const n = Math.max(1, p.lines.length);
    let maxW = 0;
    for (const line of p.lines) if (line) maxW = Math.max(maxW, ctx.measureText(line).width);
    if (where === 'free' || flat) {
      // (Latin is written in pen strokes, which run a little wider than the face's own measure: leave them room)
      const widest0 = maxW * 1.2 + em * 0.9;
      const tall0 = (n - 1) * lineH + em * 1.3;
      // (a note she has turned covers a wider, shorter box than its writing does: it is kept on the page by that box)
      const rc = Math.abs(Math.cos(s.rot || 0));
      const rs = Math.abs(Math.sin(s.rot || 0));
      const widest = widest0 * rc + tall0 * rs;
      const tall = widest0 * rs + tall0 * rc;
      if (u * W + widest > W * (1 - edge)) u = Math.max(edge, (W * (1 - edge) - widest) / W);
      if (v * H + tall > H * (1 - edge)) v = Math.max(edge, (H * (1 - edge) - tall) / H);
    } else {
      const cols = Math.max(1, Math.ceil(n / Math.max(1, p.perCol)));
      const across = cols * lineH + em * 1.05;
      const along = maxW + em * 0.6;
      if (where === 'right') {
        if (u * W - across < W * edge) u = Math.min(1 - edge, (across + W * edge) / W);
        if (v * H + along > H * (1 - edge)) v = Math.max(edge, (H * (1 - edge) - along) / H);
      } else {
        if (u * W + across > W * (1 - edge)) u = Math.max(edge, (W * (1 - edge) - across) / W);
        if ((v + p.along) * H > H * (1 - edge)) v = Math.max(edge, 1 - edge - p.along);
      }
    }
    if (u < edge) u = edge;
    if (v < edge) v = edge;
  }
  for (let i = 0; i < p.lines.length; i++) {
    const line = p.lines[i];
    if (!line) continue;
    // four numbers a line, taken in the same order every time: how this line sits, and how steady the hand was
    const j1 = r() - 0.5;
    const j2 = r() - 0.5;
    const j3 = r();
    const j4 = r();
    ctx.save();
    if (where === 'free' || flat) {
      // (a note she placed by tapping starts exactly at her point; a fitted one is nudged clear of the words)
      // (a right-to-left note in the right margin lies flat and is set back from the page's edge, so it stays on the page)
      const back = flat && where !== 'left' ? ctx.measureText(line).width : 0;
      const ox = (s.exact ? 0 : em * 0.3) + j2 * em * 0.05 - back;
      const oy = (s.exact ? 0 : em * 0.85) + i * lineH;
      if (s.rot) {
        // turned by her fingers: the whole block stands at an angle about the spot it was put
        ctx.translate(u * W, v * H);
        ctx.rotate(s.rot);
        ctx.translate(ox, oy);
      } else {
        ctx.translate(u * W + ox, v * H + oy);
      }
      ctx.rotate(j1 * 0.012);
    } else {
      const col = Math.floor(i / p.perCol);
      const row = i % p.perCol;
      if (where === 'left') {
        // up the left margin: the writing starts at the foot of the block and rises, so it reads the right way up when
        // the page is turned the other way to it
        const bx = u * W + em * 1.05 + col * lineH;
        const by = (v + p.along) * H - em * 0.55 - row * lineH;
        ctx.translate(bx + j2 * em * 0.12, by);
        ctx.rotate(-Math.PI / 2 + j1 * 0.02);
      } else {
        const bx = u * W - em * 1.05 - col * lineH;
        const by = v * H + em * 0.55 + row * lineH;
        ctx.translate(bx + j2 * em * 0.12, by);
        ctx.rotate(Math.PI / 2 + j1 * 0.02);
      }
    }
    ctx.globalAlpha = (s.a == null ? 0.93 : s.a) * (0.9 + j3 * 0.1);
    drawWritten(ctx, line, em, j4, s);
    ctx.restore();
  }
  if (s.pointer && s.ref && where === 'free') drawPointer(ctx, s, { u, v, across: p.across, along: p.along }, W, H, em, r);
  // A selection: the words themselves are the anchor, so both the place beside them and the arrow back to them are worked
  // out from the box she selected, every time it is drawn. A resize, a different page shape or a note she moved all come
  // out right for the same reason, and the picture and the PDF draw through here too.
  if (s.sel || s.arrow) drawSelectionLink(ctx, s, { u, v, across: p.across, along: p.along }, W, H, em, r);
  ctx.restore();
}

/** The box the writing of a note covers on the page, as fractions of its width and height: what a frame round it has to
 *  enclose. Worked out from the same numbers drawHand lays the writing out with, so the frame cannot drift from the ink. */
export function handBox(s, aspect) {
  const a = aspect > 0 ? aspect : 0.72;
  const p = plan(s, a);
  const W = CANON;
  const Hc = CANON / a;
  const em = p.em;
  const lineH = p.lineH;
  const where = p.where;
  const flat = !!p.flat;
  let u = s.u == null ? (where === 'left' ? 1 - HAND_EDGE : HAND_EDGE) : s.u;
  let v = s.v == null ? HAND_TOP : s.v;
  const lines = p.lines || [];
  const n = Math.max(1, lines.length);
  const ctx = measurer();
  ctx.font = fontOf(em);
  let maxW = 0;
  for (const line of lines) if (line) maxW = Math.max(maxW, ctx.measureText(line).width);
  const edge = 0.006;
  if (where === 'free' || flat) {
    const widest0 = maxW * 1.2 + em * 0.9;
    const tall0 = (n - 1) * lineH + em * 1.3;
    const rc = Math.abs(Math.cos(s.rot || 0));
    const rs = Math.abs(Math.sin(s.rot || 0));
    const widest = widest0 * rc + tall0 * rs;
    const tall = widest0 * rs + tall0 * rc;
    if (u * W + widest > W * (1 - edge)) u = Math.max(edge, (W * (1 - edge) - widest) / W);
    if (v * Hc + tall > Hc * (1 - edge)) v = Math.max(edge, (Hc * (1 - edge) - tall) / Hc);
    if (u < edge) u = edge;
    if (v < edge) v = edge;
    const oyLast = (s.exact ? 0 : em * 0.85) + (n - 1) * lineH;
    const down = (oyLast + em * 0.42) / Hc; // (below the last baseline: descenders and the pen's own width)
    const up = (em * 1.0) / Hc; // (above the first baseline: ascenders, and the room the strokes take)
    return { u0: u - (em * 0.2) / W, v0: v - down, w: (maxW * 1.2 + em * 0.5) / W, h: down + up };
  }
  const cols = Math.max(1, Math.ceil(n / Math.max(1, p.perCol)));
  const across = cols * lineH + em * 1.05;
  const along = maxW + em * 0.6;
  if (where === 'right') return { u0: u - across / W, v0: v - along / Hc, w: across / W, h: along / Hc };
  return { u0: u, v0: v + p.along - along / Hc, w: across / W, h: along / Hc };
}

/** The mark a note draws as: the same shape as any other on the page, so it is kept, undone and exported like one. */
export function handStroke(note) {
  const where = note.handWhere === 'tap' ? 'free' : note.handWhere || 'right';
  const v = note.handV == null ? HAND_TOP : note.handV;
  const u = note.handU == null ? (where === 'left' ? 1 - HAND_EDGE : where === 'free' ? 0.2 : HAND_EDGE) : note.handU;
  return {
    tool: 'hand',
    text: note.text,
    c: note.handC || [30, 28, 52],
    a: 0.93,
    w: typeof note.handW === 'number' ? note.handW : HAND_SIZES[note.handSize] || HAND_SIZES.m,
    handSize: typeof note.handW === 'number' ? undefined : note.handSize || 'm',
    ...(typeof note.handW === 'number' ? { handW: note.handW } : {}),
    where,
    exact: note.handWhere === 'tap',
    ...(note.handRot ? { rot: note.handRot } : {}),
    u,
    v,
    seed: handSeed(note.id || note.text),
    note: note.id || '',
    pts: [u, v],
    sel: note.handSel && note.handSel.box && note.handSel.box.x1 > note.handSel.box.x0 ? note.handSel.box : null,
    arrow: note.handArrow && note.handArrow.box && note.handArrow.box.x1 > note.handArrow.box.x0 ? note.handArrow.box : null,
    lines: note.handLines && note.handLines.length ? note.handLines : null,
    pointer: !!note.handPointer,
    ref: note.handPointer && note.handRef && note.handRef.u != null ? { u: note.handRef.u, v: note.handRef.v } : null,
  };
}

/** Every margin note of a book, by page. */
export function handStrokes(notes, aspect = 0.72) {
  const out = new Map();
  const placed = [];
  for (let n of notes || []) {
    if (!n || !String(n.text || '').trim()) continue;
    // (a snip is shown by its own box round the part of the page it took: it is not written in the margin as well)
    if (n.snip) continue;
    // A note written before the sheet kept the flag — or one an older build saved with its box never ticked — is still
    // hers and still belongs on the page, so it is written there: down the right margin, where a note that never had a
    // spot of its own can stand without covering the words. (A note saved with the box unticked since is `hand: false`
    // and stays in the list alone.)
    if (n.hand == null) {
      n = { ...n, hand: true, handWhere: 'right', handU: 0.972, handV: n.handV == null ? handPlacement(placed, n, aspect) : n.handV };
      placed.push(n);
    } else if (!n.hand) continue;
    if (!out.has(n.page)) out.set(n.page, []);
    out.get(n.page).push(handStroke(n));
  }
  return out;
}

/** Where a new note in a margin should start, so it stands clear of the ones already written there. */
export function handPlacement(notes, note, aspect) {
  const gap = 0.012;
  const where = note.handWhere || 'right';
  const mine = (notes || [])
    .filter((o) => o && o.hand && o.page === note.page && o.id !== note.id && (o.handWhere || 'right') === where)
    .map((o) => ({ at: o.handV == null ? HAND_TOP : o.handV, h: handHeight(o, aspect) }))
    .sort((a, b) => a.at - b.at);
  let v = HAND_TOP;
  for (const o of mine) if (v < o.at + o.h + gap) v = o.at + o.h + gap;
  const h = handHeight(note, aspect);
  if (v + h > 0.985) v = HAND_TOP; // (no room left: back to the top, over the page rather than off it)
  return v;
}

/**
 * A spot she tapped. The writing goes as near it as the page allows and never on top of the printed words: if the spot is
 * covered, it steps to the nearest white space on the same side of the page, and the spot she chose is kept beside it
 * (`ref`) so a pointer can say what the note is about.
 */
export function fitFree(note, aspect, lines) {
  const p = plan(handStroke(note), aspect);
  const clamp = (x) => Math.min(Math.max(x, 0.01), 0.99);
  let u = clamp(note.handU == null ? 0.2 : note.handU);
  let v = clamp(note.handV == null ? 0.2 : note.handV);
  if (u + p.across > 0.99) u = Math.max(0.01, 0.99 - p.across);
  if (v + p.along > 0.99) v = Math.max(0.01, 0.99 - p.along);
  const tap = { u, v };
  const out = (uu, vv) => ({ u: uu, v: vv, moved: Math.hypot(uu - tap.u, vv - tap.v), tap, blockW: p.across, blockH: p.along });
  const boxes = (lines || []).filter((l) => l && l.x0 != null);
  if (!boxes.length) return out(u, v);
  const clear = (uu, vv) =>
    uu >= 0.012 && vv >= 0.012 && uu + p.across <= 0.988 && vv + p.along <= 0.988 &&
    !boxes.some((b) => uu < b.x1 && uu + p.across > b.x0 && vv < b.y1 && vv + p.along > b.y0);
  if (clear(u, v)) return out(u, v);
  // Beside the line she meant: the writing goes at the height of the spot, just outside the words on that side of the
  // page, stepping outwards a little at a time. This is the usual place for it — his notes sit like this, right next to
  // the word they are about, and it reads as one thing with the sentence rather than a remark parked in the margin.
  const rightSide = tap.u + p.across / 2 >= 0.5;
  const dir = rightSide ? 1 : -1;
  for (const dv of [0, 0.008, -0.008, 0.016, -0.016, 0.026, -0.026, 0.038, -0.038, 0.052, -0.052]) {
    const vv = clamp(tap.v - p.along / 2 + dv);
    if (vv + p.along > 0.988) continue;
    const start = rightSide ? Math.max(tap.u + 0.006, 0.505) : Math.min(tap.u - p.across - 0.006, 0.494 - p.across);
    for (let i = 0; i < 40; i++) {
      const uu = start + dir * i * 0.004;
      if (uu < 0.012 || uu + p.across > 0.988) break;
      if (clear(uu, vv)) return out(uu, vv);
    }
  }
  // the same side of the page, and the nearest white space on it: a step down costs less than a step sideways, so the
  // writing stays in its own column and only leaves it when the column has no room
  const left = tap.u + p.across / 2 < 0.5;
  const uMin = left ? 0.014 : 0.505;
  const uMax = left ? 0.494 : 0.986 - p.across;
  let best = null;
  let bestD = Infinity;
  const step = 0.004;
  for (let vv = 0.014; vv + p.along <= 0.986; vv += step) {
    for (let uu = uMin; uu <= uMax + 1e-9; uu += step) {
      if (!clear(uu, vv)) continue;
      const d = Math.hypot((uu - tap.u) * 1.6, (vv - tap.v) * 0.75);
      if (d < bestD) {
        bestD = d;
        best = { u: uu, v: vv };
      }
    }
  }
  if (!best || Math.hypot((best.u - tap.u) * 1.6, (best.v - tap.v) * 0.75) > 0.3) {
    // (nothing close by: the margin at the height of her line, which is where a reader would put it)
    const mv = clamp(tap.v - p.along / 2);
    return out(clamp(0.986 - p.across), mv);
  }
  return out(best.u, best.v);
}

/** The box the page's own words stand in: { x0, x1, y0, y1 }, from the lines the text layer was read as. */
export function textBox(lines) {
  let x0 = 1;
  let x1 = 0;
  let y0 = 1;
  let y1 = 0;
  for (const l of lines) {
    if (l.x0 == null) continue;
    x0 = Math.min(x0, l.x0);
    x1 = Math.max(x1, l.x1);
    y0 = Math.min(y0, l.y0);
    y1 = Math.max(y1, l.y1);
  }
  return x1 > x0 && y1 > y0 ? { x0, x1, y0, y1 } : null;
}

/**
 * The two faces, made and loaded before anything is drawn: until they are, a line would be set in whatever the browser
 * falls back on, and would move the moment the real face arrived. They come from handfonts.js, which carries them as
 * text, so they travel with the app and need no network.
 */
let readying = null;
let facesUp = false;
export function ready() {
  if (!readying) {
    readying = (async () => {
      try {
        const { HAND_FACES, faceBytes } = await import('./handfonts.js');
        if (document.fonts && window.FontFace) {
          for (const f of HAND_FACES) {
            const face = new FontFace(f.family, faceBytes(f).buffer, { weight: '400 700' });
            document.fonts.add(face);
            await face.load().catch(() => null);
          }
        }
      } catch {}
      await (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve());
      try {
        facesUp = !!(document.fonts && document.fonts.check && document.fonts.check(`500 30px ${FAMILY}`));
      } catch {
        facesUp = false;
      }
    })();
  }
  return readying;
}

/**
 * Where a note that points at selected words goes. Beside them when there is a clear place right there, otherwise in the
 * margin at the height of her line, and never over a word. Kept apart from the drawing so it can be reasoned about and
 * tested on its own. → { u, v, placed }; placed is false when the writing had to leave the words for the margin.
 */
export function placeForSelection(sel, p, lines) {
  const boxes = (lines || []).filter((l) => l && l.x0 != null);
  const mid = (sel.y0 + sel.y1) / 2;
  const rightRoom = sel.x1 + p.across + 0.03 <= 0.99;
  const side = rightRoom ? 1 : -1;
  const besideU = rightRoom ? sel.x1 + 0.012 : Math.max(0.012, sel.x0 - p.across - 0.012);
  const besideV = Math.min(Math.max(mid - p.along / 2, 0.012), 0.988 - p.along);
  let u = besideU;
  let v = besideV;
  let placed = !boxes.length;
  if (boxes.length) {
    const clear = (uu, vv) =>
      uu >= 0.012 && vv >= 0.012 && uu + p.across <= 0.988 && vv + p.along <= 0.988 &&
      !boxes.some((b) => uu < b.x1 && uu + p.across > b.x0 && vv < b.y1 && vv + p.along > b.y0);
    // Above the line she pointed at, as she asked: the writing stands in the whitespace over that line, level with the
    // words she marked, and it never sits on the line itself or over a glyph. Below the line is the second try, the
    // margin the last.
    const nearU = () => Math.min(Math.max(sel.x0, 0.012), Math.max(0.012, 0.988 - p.across));
    const tries = [
      { v: sel.y0 - p.along - 0.006, u: nearU() },
      { v: sel.y1 + 0.006, u: nearU() },
      { v: mid - p.along / 2, u: sel.x1 + 0.014 },
      { v: mid - p.along / 2, u: sel.x0 - p.across - 0.014 },
    ];
    for (const t of tries) {
      const vv = Math.min(Math.max(t.v, 0.012), Math.max(0.012, 0.988 - p.along));
      const uu = Math.min(Math.max(t.u, 0.012), Math.max(0.012, 0.988 - p.across));
      if (clear(uu, vv)) {
        u = uu;
        v = vv;
        placed = true;
        break;
      }
    }
  }
  if (!placed) {
    const bx0 = boxes.length ? Math.min(...boxes.map((b) => b.x0)) : 0;
    const bx1 = boxes.length ? Math.max(...boxes.map((b) => b.x1)) : 1;
    const by0 = boxes.length ? Math.min(...boxes.map((b) => b.y0)) : 0;
    const by1 = boxes.length ? Math.max(...boxes.map((b) => b.y1)) : 1;
    const onRight = bx1 + 0.012 + p.across <= 0.99;
    const onLeft = bx0 - 0.012 - p.across >= 0.008;
    if (!boxes.length) u = rightRoom ? 0.986 - p.across : 0.014;
    else if (onRight) u = bx1 + 0.012;
    else if (onLeft) u = bx0 - 0.012 - p.across;
    else u = Math.min(Math.max((bx0 + bx1) / 2 - p.across / 2, 0.012), 0.988 - p.across);
    if (!boxes.length || onRight || onLeft) v = Math.min(Math.max(mid - p.along / 2, 0.012), 0.988 - p.along);
    else {
      const below = by1 + 0.012 + p.along <= 0.99;
      const above = by0 - 0.012 - p.along >= 0.008;
      v = below ? by1 + 0.012 : above ? by0 - 0.012 - p.along : Math.min(Math.max(mid - p.along / 2, 0.012), 0.988 - p.along);
    }
  }
  // never off the paper: the writing is pulled back inside whatever the placement worked out to
  u = Math.min(Math.max(u, 0.012), Math.max(0.012, 0.988 - p.across));
  v = Math.min(Math.max(v, 0.012), Math.max(0.012, 0.988 - p.along));
  return { u, v, placed };
}

/**
 * The link between a note and the words she selected. Two shapes, one rule: beside the words the writing sits next to them
 * and a short rule touches the nearest one; in the margin an arrow is drawn the long way, curving, so it reads as the same
 * pen and lands just outside the selection instead of on it.
 */
function drawSelectionLink(ctx, s, box, W, H, em, r) {
  const target = s.arrow || s.sel;
  if (!target) return;
  const clamp = (x) => Math.min(Math.max(x, 0.004), 0.996);
  const tx0 = clamp(target.x0) * W;
  const tx1 = clamp(target.x1) * W;
  const ty0 = clamp(target.y0) * H;
  const ty1 = clamp(target.y1) * H;
  const wx = box.u * W;
  const wy = box.v * H;
  const ww = box.across * W;
  const wh = box.along * H;
  // the tip: on the word itself, just outside the ink, on the side the note is
  const rightOf = wx >= tx1;
  const leftOf = wx + ww <= tx0;
  const below = wy >= ty1;
  const above = wy + wh <= ty0;
  const tipX = rightOf ? tx1 + em * 0.12 : leftOf ? tx0 - em * 0.12 : Math.min(Math.max(wx + ww / 2, tx0), tx1);
  const tipY = below ? ty1 + em * 0.12 : above ? ty0 - em * 0.12 : Math.min(Math.max(wy + wh / 2, ty0), ty1);
  const sx = rightOf ? wx : leftOf ? wx + ww : Math.min(Math.max(tipX, wx), wx + ww);
  const sy = below ? wy : above ? wy + wh : Math.min(Math.max(tipY, wy), wy + wh);
  // the path stays in whitespace: a straight line if nothing printed is in the way, otherwise out to the nearest clear
  // corridor (beside the text block, or above or below it) and along it to the row of the words, then in to the tip
  const boxes = (s.lines || []).filter((l) => l && l.x0 != null && !(l.x0 === target.x0 && l.y0 === target.y0));
  const hits = (ax, ay, bx, by) => {
    const lo = { x: Math.min(ax, bx), y: Math.min(ay, by) };
    const hi = { x: Math.max(ax, bx), y: Math.max(ay, by) };
    return boxes.some((b) => lo.x < b.x1 * W && hi.x > b.x0 * W && lo.y < b.y1 * H && hi.y > b.y0 * H);
  };
  const clearSeg = (p0, p1) => !hits(p0[0], p0[1], p1[0], p1[1]);
  let pts = [[sx, sy], [tipX, tipY]];
  if (boxes.length && !clearSeg(pts[0], pts[1])) {
    const bx0 = Math.min(...boxes.map((b) => b.x0)) * W;
    const bx1 = Math.max(...boxes.map((b) => b.x1)) * W;
    const by0 = Math.min(...boxes.map((b) => b.y0)) * H;
    const by1 = Math.max(...boxes.map((b) => b.y1)) * H;
    const gap = em * 0.5;
    const corridors = [
      [bx1 + gap, 'x'],
      [bx0 - gap, 'x'],
      [by0 - gap, 'y'],
      [by1 + gap, 'y'],
      // and the page's own edges last: a way round that is nearly always clear, so the line goes around the text rather
      // than over it when the block leaves no room beside it
      [0.985 * W, 'x'],
      [0.015 * W, 'x'],
      [0.015 * H, 'y'],
      [0.985 * H, 'y'],
    ];
    for (const [at, axis] of corridors) {
      const c1 = axis === 'x' ? [at, sy] : [sx, at];
      const c2 = axis === 'x' ? [at, tipY] : [tipX, at];
      const path = [[sx, sy], c1, c2, [tipX, tipY]];
      let ok = true;
      for (let i = 1; i < path.length && ok; i++) ok = clearSeg(path[i - 1], path[i]);
      if (ok) {
        pts = path;
        break;
      }
    }
  }
  ctx.save();
  ctx.strokeStyle = `rgb(${(s.c || [30, 28, 52]).join(',')})`;
  ctx.globalAlpha = (s.a == null ? 0.93 : s.a) * 0.85;
  ctx.lineWidth = Math.max(1.1, em * 0.1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // a hand's line is not straight: each stretch bows a little, always the same way for the same note
  const bow = (r() - 0.5) * em * 0.5;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1) continue;
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    const mx = (ax + bx) / 2 + nx * bow * Math.min(1, len / (em * 6));
    const my = (ay + by) / 2 + ny * bow * Math.min(1, len / (em * 6));
    ctx.quadraticCurveTo(mx + (r() - 0.5) * em * 0.06, my + (r() - 0.5) * em * 0.06, bx, by);
  }
  ctx.stroke();
  // the head: two strokes off the tip, along the direction the line arrives from, so it reads as an arrow
  const [px, py] = pts[pts.length - 2];
  const ang = Math.atan2(tipY - py, tipX - px);
  const head = em * 1.15;
  for (const [spread, size] of [[0.42, 1], [-0.42, 0.86]]) {
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX - Math.cos(ang + spread) * head * size, tipY - Math.sin(ang + spread) * head * size);
    ctx.stroke();
  }
  ctx.restore();
}
