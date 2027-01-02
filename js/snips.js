import * as store from './store.js';
import { pagePicture } from './capture.js';
import { renderPageToCanvas } from './pdfdoc.js';
import { drawStroke } from './ink.js';
import * as pagestore from './pagestore.js';
import { zip } from './zip.js';

const R = () => window.folio && window.folio.reader;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const btn = (text, onclick) => el('button', { textContent: text, onclick, type: 'button' });
const snips = async () => (await store.notesFor(R().meta.id)).filter((n) => n.snip)
  .sort((a, b) => a.page - b.page || a.snip.y0 - b.snip.y0);

document.head.append(el('style', { textContent: `
#rb-snip{position:relative}
#sn-count{position:absolute;right:4px;bottom:6px;font-size:10px;line-height:1;color:#9a6b3f}
#sn button{border:0;border-radius:20px;padding:10px 14px;background:var(--fill2);color:var(--fg);font-size:15px}
#sn{position:fixed;inset:0;z-index:50;overflow:auto;background:var(--panel);color:var(--fg);padding:calc(12px + env(safe-area-inset-top)) 12px 40px}
#sn img{max-width:100%;display:block;margin:auto}
#sn input,#sn textarea{width:100%;box-sizing:border-box;margin-top:8px;padding:10px;font-size:16px;border:1px solid var(--fill2);border-radius:10px;background:var(--panel);color:var(--fg)}
#sn-pick{position:relative;touch-action:none;margin-top:10px;min-height:120px}
#sn-box{position:absolute;border:2px solid #9a6b3f;background:#9a6b3f22}` }));

const close = () => document.getElementById('sn')?.remove();
function sheet(...kids) { close(); document.body.append(el('div', { id: 'sn' }, btn('✕ إغلاق', close), ...kids)); }

async function crop(n) {
  if (n.img) return (await fetch(n.img)).blob();
  const { canvas } = await pagePicture(R(), n.page, { width: 1600 });
  const { x0, y0, x1, y1 } = n.snip;
  const c = el('canvas', { width: Math.round((x1 - x0) * canvas.width), height: Math.round((y1 - y0) * canvas.height) });
  c.getContext('2d').drawImage(canvas, x0 * canvas.width, y0 * canvas.height, c.width, c.height, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
}

async function cut() {
  const page = R().pageHere();
  const box = el('div', { id: 'sn-box' });
  const pick = el('div', { id: 'sn-pick' });
  let a, s;
  const at = (e) => { const r = pick.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top].map((v, i) => Math.min(1, Math.max(0, v / (i ? r.height : r.width)))); };
  pick.onpointerdown = (e) => { a = at(e); pick.setPointerCapture(e.pointerId); };
  pick.onpointermove = (e) => {
    if (!a) return;
    const b = at(e);
    s = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
    Object.assign(box.style, { left: s.x0 * 100 + '%', top: s.y0 * 100 + '%', width: (s.x1 - s.x0) * 100 + '%', height: (s.y1 - s.y0) * 100 + '%' });
  };
  pick.onpointerup = () => { a = null; };
  const title = el('input', { placeholder: 'عنوان الفكرة' });
  const text = el('textarea', { rows: 4, placeholder: 'ملاحظتك… (#وسم و [[رابط]])' });
  const say = el('p', { textContent: 'بجهّز الصفحة…' });
  const save = btn('حفظ الاقتباس', async () => {
    if (!s || s.x1 - s.x0 < 0.03 || s.y1 - s.y0 < 0.01) return alert('اسحبي مربع على الجزء الأول');
    const note = { id: crypto.randomUUID(), bookId: R().meta.id, page, snip: s, title: title.value.trim(), text: text.value.trim(), u: 0.96, v: s.y0, madeAt: Date.now(), changedAt: Date.now(), book: name(), label: R().pageName(page) };
    const pic = await crop(note);
    note.img = await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(pic); });
    await store.putNote(note);
    window.folio.ui.forgetNotes?.();
    close();
    refresh();
  });
  // (the sheet is there at once, so the tap has answered; the page's picture comes into it when it is ready)
  sheet(pick, say, title, text, save);
  save.disabled = true;
  const { blob } = await pagePicture(R(), page, { width: 1400 });
  pick.append(el('img', { src: URL.createObjectURL(blob), draggable: false }), box);
  say.remove();
  save.disabled = false;
}

// ---------------------------------------------------------------- the snip, cut on the page itself
// (no sheet over the book: the scissors is taken up, a box is drawn on the page where she wants it, and the picture is
//  taken from the page's own picture. The box she draws is flat on the screen and hers to size; its two corners are
//  turned into two spots on the page, and that is the rectangle that is kept and cropped.)
let dragBox = null;
function boxEl() {
  if (!dragBox) {
    dragBox = el('div', { id: 'snip-drag' });
    document.body.append(dragBox);
  }
  return dragBox;
}
function boxOn(x0, y0, x1, y1) {
  const b = boxEl();
  b.hidden = false;
  b.style.left = `${Math.round(Math.min(x0, x1))}px`;
  b.style.top = `${Math.round(Math.min(y0, y1))}px`;
  b.style.width = `${Math.round(Math.abs(x1 - x0))}px`;
  b.style.height = `${Math.round(Math.abs(y1 - y0))}px`;
}
function boxOff() {
  if (dragBox) dragBox.hidden = true;
}
/** The scissors: taken up (or put down), and the next drag on the page is the box of a snip. */
function arm() {
  const r = R();
  if (!r || !r.isOpen || r.phase !== 'reading') {
    window.folio?.ui?.toast?.('Open a book first', 2200);
    return;
  }
  r.snipArmed = !r.snipArmed;
  cutBtn.setAttribute('aria-pressed', String(!!r.snipArmed));
  window.folio?.ui?.toast?.(r.snipArmed ? 'Drag a box on the page' : 'Scissors put down', 1800);
}
/** The page under her box, as the canvas has it right now: one frame drawn and read in the same breath (the canvas keeps
 *  nothing once it is composited). This is the placeholder, not the picture. */
function screenCrop(note) {
  const app = window.folio;
  const r = R();
  const cv = app && app.canvas;
  if (!cv || !r || !r.pagePx || !app.draw) return null;
  const { x0, y0, x1, y1 } = note.snip;
  const pts = [[x0, 1 - y0], [x1, 1 - y0], [x0, 1 - y1], [x1, 1 - y1]].map(([u, v]) => r.pagePx(note.page, u, v));
  if (pts.some((q) => !q)) return null;
  const ax = Math.min(...pts.map((q) => q[0]));
  const ay = Math.min(...pts.map((q) => q[1]));
  const bx = Math.max(...pts.map((q) => q[0]));
  const by = Math.max(...pts.map((q) => q[1]));
  const k = cv.width / (cv.clientWidth || window.innerWidth);
  const cx = (v) => Math.max(0, Math.min(cv.width, Math.round(v * k)));
  const cy = (v) => Math.max(0, Math.min(cv.height, Math.round(v * k)));
  const sx = cx(ax);
  const sy = cy(ay);
  const sw = Math.max(1, cx(bx) - sx);
  const sh = Math.max(1, cy(by) - sy);
  const out = el('canvas', { width: sw, height: sh });
  app.draw();
  out.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

/** The paper's own colour, taken from the light pixels of the screen crop: the middle of them, so a shadow or a lamp's
 *  warm patch does not decide it. */
function paperOf(cv) {
  try {
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const light = [];
    for (let i = 0; i < d.length; i += 4 * 5) {
      const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
      if (l > 120) light.push([d[i], d[i + 1], d[i + 2], l]);
    }
    if (!light.length) return [242, 231, 208];
    light.sort((a, b) => a[3] - b[3]);
    const pick = light[Math.floor(light.length * 0.75)];
    return [pick[0], pick[1], pick[2]];
  } catch {
    return [242, 231, 208];
  }
}

/** The picture of a snip, sharp: the printed page at her box only (the page is not rendered whole), coloured with the
 *  page's own paper so it reads as the page, with her pen on it where she drew. */
async function sharpCrop(note) {
  const r = R();
  const doc = r && r.doc;
  if (!doc) throw new Error('no page');
  const { x0, y0, x1, y1 } = note.snip;
  const page = await doc.getPage(note.page);
  const vp = page.getViewport({ scale: 1 });
  const aspect = vp.width && vp.height ? vp.width / vp.height : (r.meta && r.meta.aspect) || 0.72;
  // (as wide as the box needs to be sharp, and no wider: the page is only drawn once, at this box's size)
  const W = Math.min(3000, Math.round(1600 / Math.max(0.06, x1 - x0)));
  const H = Math.round(W / aspect);
  const t0 = performance.now();
  const cv = await renderPageToCanvas(doc, note.page, W, H, { part: { x0, y0, x1, y1 }, keepPage: true });
  if (!cv) throw new Error('blank');
  window.__snipRender = { ms: Math.round(performance.now() - t0), w: cv.width, h: cv.height };
  const g = cv.getContext('2d');
  const paper = note.__paper || [242, 231, 208];
  // (white x paper = paper: the printed page takes the page's colour, and the words stay black)
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = `rgb(${paper[0]},${paper[1]},${paper[2]})`;
  g.fillRect(0, 0, cv.width, cv.height);
  g.globalCompositeOperation = 'source-over';
  const strokes = r.ink && r.ink.strokesOn ? r.ink.strokesOn(note.page) : null;
  if (strokes && strokes.length) {
    g.save();
    g.translate(-x0 * W, -y0 * H); // (her ink is drawn in the page's own frame: moved into the box's)
    for (const s of strokes) drawStroke(g, s, W, H);
    g.restore();
  }
  return cv;
}

const pictureCache = new Map(); // (by snip and rectangle: the same box is never cut twice)

/** The picture of a snip: sharp, the page's colour, with her ink on it. */
async function thumbOf(note) {
  const { x0, y0, x1, y1 } = note.snip;
  const key = `${note.id}|${x0},${y0},${x1},${y1}`;
  const held = pictureCache.get(key);
  if (held) return held;
  const cv = await sharpCrop(note);
  const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) throw new Error('no picture');
  const url = await new Promise((ok) => {
    const f = new FileReader();
    f.onload = () => ok(f.result);
    f.readAsDataURL(blob);
  });
  pictureCache.clear();
  pictureCache.set(key, url);
  return url;
}

/** The box she drew, as two corners of the page: the snip is kept at once, and the picture follows after it. */
async function capture(page, box) {
  const r = R();
  if (!r || !r.meta) return;
  if (box.x1 - box.x0 < 0.02 || box.y1 - box.y0 < 0.02) return;
  r.snipArmed = false;
  cutBtn.setAttribute('aria-pressed', 'false');
  const note = { id: crypto.randomUUID(), bookId: r.meta.id, page, snip: box, title: '', text: '', u: 0.96, v: 1 - box.y0, madeAt: Date.now(), changedAt: Date.now(), book: name(), label: r.pageName(page) };
  // (nothing waits on a picture: the snip exists the moment she lets go, and the box is drawn from its corners)
  await store.putNote(note);
  window.folio.ui.forgetNotes?.();
  window.folio.ui.afterNotesChanged?.(page);
  refresh();
  pictureFor(note);
}

/** The picture, afterwards, on its own: five seconds is long enough for a page, and a page that will not come leaves the
 *  snip standing with a way to ask for it again. */
async function pictureFor(note, force) {
  const t0 = performance.now();
  try {
    const url = await thumbOf(note);
    note.img = url;
    note.changedAt = Date.now();
    await store.putNote(note);
    window.folio.ui.forgetNotes?.();
    window.folio.ui.afterNotesChanged?.(note.page);
    window.__snipPic = { ok: true, ms: Math.round(performance.now() - t0), path: window.__snipPicPath || '' };
  } catch (e) {
    window.__snipPic = { ok: false, why: String((e && e.message) || e), ms: Math.round(performance.now() - t0) };
  }
}

/** What the frame shows at once, before the sharp picture is ready: the page as the screen has it now, and the paper
 *  colour read from it. */
async function placeholder(note) {
  const cv = screenCrop(note);
  if (!cv) return null;
  note.__paper = paperOf(cv);
  const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.85));
  if (!blob) return null;
  return new Promise((ok) => {
    const f = new FileReader();
    f.onload = () => ok(f.result);
    f.readAsDataURL(blob);
  });
}

function publish() {
  if (!window.folio || !window.folio.reader) return false;
  window.folio.snip = { arm, boxOn, boxOff, capture, pictureFor, placeholder };
  return true;
}
if (!publish()) {
  const t = setInterval(() => {
    if (publish()) clearInterval(t);
  }, 200);
}

async function list() {
  const all = await snips();
  const search = el('input', { placeholder: 'ابحثي في ملاحظاتك' });
  const cards = all.map((n) => {
    const img = el('img');
    const title = el('input', { value: n.title || '', placeholder: 'عنوان الفكرة' });
    const text = el('textarea', { rows: 3, value: n.text });
    title.onchange = text.onchange = () => store.putNote(Object.assign(n, { title: title.value, text: text.value, changedAt: Date.now() }));
    const card = el('section', {}, el('p', { textContent: 'صفحة ' + R().pageName(n.page) }), img, title, text,
      btn('مسح', async () => { if (confirm('تمسحي الاقتباس؟')) { await store.deleteNote(n.id); card.remove(); refresh(); } }));
    return { n, img, card };
  });
  search.oninput = () => cards.forEach(({ n, card }) => { card.hidden = !`${n.title} ${n.text}`.includes(search.value); });
  sheet(btn('تصدير Day One', () => send(dayOne)), btn('تصدير Obsidian', () => send(obsidian)), btn('كل الكتب لـ Obsidian', () => send(obsidian, true)), search, ...cards.map((c) => c.card));
  for (const c of cards) c.img.src = URL.createObjectURL(await crop(c.n));
}

async function send(make, every) {
  sheet(el('p', { textContent: 'بجهّز الملف…' }));
  const all = every ? (await store.allNotes()).filter((n) => n.snip).sort((a, b) => a.page - b.page || a.snip.y0 - b.snip.y0) : await snips();
  if (!all.length) return sheet(el('p', { textContent: 'مفيش اقتباسات لسه' }));
  const file = new File([await zip(await make(all))], `${name()}-${make.name}.zip`, { type: 'application/zip' });
  sheet(btn('حفظ / مشاركة الملف', async () => {
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(() => {});
    el('a', { href: URL.createObjectURL(file), download: file.name }).click();
  }));
}
const name = () => (R().meta.title || 'book').replace(/[\\/:*?"<>|#^[\]]/g, ' ').trim().slice(0, 60);

async function obsidian(all) {
  const files = [], books = new Map();
  for (const n of all) {
    const book = n.book || name();
    if (!books.has(book)) books.set(book, [`# ${book}`, '']);
    const pic = `snip-${n.id}.jpg`;
    const page = 'صفحة ' + (n.label || n.page);
    files.push({ name: `attachments/${pic}`, blob: await crop(n) });
    books.get(book).push(`## ${n.title || page}`, `![[${pic}]]`, '', n.text, '', page, '');
  }
  for (const [book, md] of books) files.push({ name: `${book}.md`, blob: new Blob([md.join('\n')]) });
  return files;
}

async function dayOne(all) {
  const id = () => crypto.randomUUID().replace(/-/g, '').toUpperCase();
  const files = [], photos = [];
  let text = `# ${name()}\n\n`;
  for (const [i, n] of all.entries()) {
    const blob = await crop(n);
    const hash = md5(new Uint8Array(await blob.arrayBuffer()));
    const identifier = id();
    files.push({ name: `photos/${hash}.jpeg`, blob });
    photos.push({ identifier, md5: hash, type: 'jpeg', orderInEntry: i });
    text += `![](dayone-moment://${identifier})\n\n${n.title ? `**${n.title}**\n\n` : ''}${n.text}\n\n`;
  }
  const entry = { uuid: id(), creationDate: new Date().toISOString().slice(0, 19) + 'Z', text, photos };
  files.push({ name: 'Quotes.json', blob: new Blob([JSON.stringify({ metadata: { version: '1.0' }, entries: [entry] })]) });
  return files;
}

function md5(data) {
  const len = data.length, words = new Uint32Array((((len + 8) >> 6) + 1) * 16);
  for (let i = 0; i < len; i++) words[i >> 2] |= data[i] << (8 * (i % 4));
  words[len >> 2] |= 0x80 << (8 * (len % 4));
  words[words.length - 2] = len * 8;
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let o = 0; o < words.length; o += 16) {
    let [a, b, c, d] = h;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = [i, 5 * i + 1, 3 * i + 5, 7 * i][r] % 16;
      const s = S[r * 4 + (i % 4)];
      const x = (a + f + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + words[o + g]) | 0;
      [a, d, c, b] = [d, c, b, (b + ((x << s) | (x >>> (32 - s)))) | 0];
    }
    [a, b, c, d].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  return h.map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

// (Day One and Obsidian live behind the panel's own Export control, not on the face of the page)
document.addEventListener('click', (e) => {
  const ex = e.target.closest && e.target.closest('[data-act="export-marks"]');
  if (!ex || window.__snExporting) return;
  e.preventDefault();
  e.stopPropagation();
  sheet(
    el('p', { textContent: 'تصدير' }),
    btn('Day One', () => send(dayOne)),
    btn('Obsidian', () => send(obsidian)),
    btn('كل الكتب لـ Obsidian', () => send(obsidian, true)),
    btn('الهايلايتس (زي الأول)', () => { window.__snExporting = true; ex.click(); window.__snExporting = false; }),
  );
}, true);

// (the scissors is a tool of the reading tray, beside the handwritten note: not a bar of its own over the page)
const SCISSORS = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.4 4.6 17 16.2M17.6 4.6 7 16.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="5.1" cy="18.4" r="2.1" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18.9" cy="18.4" r="2.1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const cutBtn = el('button', { type: 'button', id: 'rb-snip', 'aria-label': 'قصّ', title: 'قصّ' });
cutBtn.innerHTML = SCISSORS;
const tools = document.querySelector('.tray-tools');
if (tools) tools.append(cutBtn);
cutBtn.addEventListener('click', () => arm());
const badge = el('span', { id: 'sn-count' });
cutBtn.append(badge);
async function refresh() {
  const r = R();
  if (!r || !r.isOpen) return;
  const all = await snips().catch(() => []);
  const here = all.filter((n) => n.page === r.pageHere()).length;
  badge.textContent = here ? String(here) : '';
  cutBtn.title = `قصّ — ${all.length} اقتباس`;
}
cutBtn.addEventListener('pointerdown', refresh);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
window.folio?.reader?.onPage?.(refresh);
