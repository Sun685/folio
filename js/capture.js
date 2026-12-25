// A page of the book as a picture (with what you marked on it), and its words as text. Everything here works with no
// network: the page is drawn again from the PDF already on the device.
import { openPdf, renderPageToCanvas } from './pdfdoc.js';
import { drawStroke } from './ink.js';
import { readPage } from './text.js';
import * as store from './store.js';

/** The page's own shape: width / height. */
export function pageAspect(meta) {
  if (meta.pageW && meta.pageH) return meta.pageW / meta.pageH;
  return meta.aspect || 0.72;
}

/**
 * Page `page` of the open book as a PNG-ready canvas, `width` px across: the page as it is printed, with your highlighter,
 * ink and pencil laid over it as they lie on the paper. → { canvas, blob }
 */
export async function pagePicture(reader, page, { width = 1500 } = {}) {
  const meta = reader.meta;
  const W = Math.max(600, Math.round(width));
  let doc = reader.doc;
  let own = null;
  if (!doc) {
    const blob = await store.getFile(meta.id);
    if (!blob) throw new Error('The book’s file is missing.');
    own = await openPdf(await blob.arrayBuffer());
    doc = own;
  }
  // (the shape of the page itself, as it will be drawn: a strip of nothing at either side would be no use to anyone)
  let aspect = pageAspect(meta);
  try {
    const vp = (await doc.getPage(page)).getViewport({ scale: 1 });
    if (vp.width && vp.height) aspect = vp.width / vp.height;
  } catch {}
  const H = Math.round(W / aspect);
  try {
    const canvas = await renderPageToCanvas(doc, page, W, H);
    const strokes = reader.ink && reader.ink.marks ? reader.ink.marks.get(page) : null;
    if (strokes && strokes.length) {
      const c = canvas.getContext('2d');
      c.save();
      c.globalCompositeOperation = 'multiply';
      for (const s of strokes) drawStroke(c, s, canvas.width, canvas.height);
      c.restore();
    }
    const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
    return { canvas, blob };
  } finally {
    if (own) own.destroy();
  }
}

/** The page's words, from the PDF's own text layer (exact, and no network). null: a page of pictures. */
export async function pageWords(reader, page) {
  const t = reader.text;
  if (t && t.pages && typeof t.pages[page - 1] === 'string' && t.pages[page - 1].trim()) return tidy(t.pages[page - 1]);
  if (!reader.doc) return null;
  try {
    const read = await readPage(reader.doc, page);
    const s = read && read.str;
    const text = Array.isArray(s) ? s.join('') : String(s || '');
    return text.trim() ? tidy(text) : null;
  } catch {
    return null;
  }
}

/** As the lines were read: soft hyphens joined, hyphens at a line's end taken out, runs of blank lines closed up. */
function tidy(s) {
  return String(s)
    .replace(/\u00ad/g, '')
    .replace(/(\p{L})[-\u00ac\u2010] ?\n(?=\p{Ll})/gu, '$1')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
