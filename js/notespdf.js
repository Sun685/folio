// The notes travel with the book: a PDF that already has the ink and the highlights printed into its pages gets a set of
// notes pages at the end — your page numbers, the words you marked, and what you wrote about them. They are drawn on a
// canvas first, so Arabic (and any other script the device can write) comes out in its own letters, right to left.

const INK = '#1a1917';
const SOFT = '#6a655c';
const RULE = '#c9c3b6';
const PAPER = '#fdfcf8';

const BODY_FAMILY = 'Georgia, "Iowan Old Style", "Times New Roman", "Geeza Pro", "SF Arabic", "Noto Naskh Arabic", serif';
const UI_FAMILY = '-apple-system, BlinkMacSystemFont, "Segoe UI", "SF Arabic", "Geeza Pro", Roboto, sans-serif';

const RTL = /[\u0590-\u05ff\u0600-\u06ff\u0700-\u074f\ufb1d-\ufdff\ufe70-\ufeff]/;

/** Lines of `text` as they fit `maxW` at the context's current font. */
function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text).split(/\n/)) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      out.push('');
      continue;
    }
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) {
        out.push(line);
        line = w;
      } else line = t;
    }
    if (line) out.push(line);
  }
  return out;
}

/**
 * Add the notes to a pdf-lib document as extra pages at the end. `notes`: [{ page, quote, text }], by page.
 * → how many pages were added (0 when there is nothing written).
 */
export async function addNotesPages(pdf, meta, notes) {
  const list = (notes || []).filter((n) => (n.text || '').trim() || (n.quote || '').trim());
  if (!list.length) return 0;
  const W = meta.pageW || 420;
  const H = meta.pageH || 595;
  const S = 3; // px per point: crisp at any zoom
  const PW = Math.round(W * S);
  const PH = Math.round(H * S);
  const M = Math.round(PW * 0.1); // margin
  const COL = PW - 2 * M;

  const canvases = [];
  let canvas = null;
  let ctx = null;
  let y = 0;
  let n = 0;

  const newPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = PW;
    canvas.height = PH;
    ctx = canvas.getContext('2d');
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, PW, PH);
    y = M;
    n++;
    canvases.push(canvas);
    // the running foot
    ctx.fillStyle = SOFT;
    ctx.font = `400 ${Math.round(S * 7.5)}px ${UI_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.direction = 'ltr';
    ctx.fillText(`${(meta.title || 'Book').slice(0, 48)} · notes`, M, PH - M * 0.6);
    ctx.textAlign = 'right';
    ctx.fillText(String(n), PW - M, PH - M * 0.6);
  };
  const room = () => PH - M * 1.6 - y;

  newPage();
  // the heading, on the first page only
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  ctx.font = `400 ${Math.round(S * 15)}px ${UI_FAMILY}`;
  ctx.fillText('Notes', M, y + S * 15);
  y += S * 24;
  ctx.fillStyle = SOFT;
  ctx.font = `italic 400 ${Math.round(S * 9)}px ${BODY_FAMILY}`;
  for (const line of wrap(ctx, [meta.author, meta.title].filter(Boolean).join(', '), COL)) {
    ctx.fillText(line, M, y + S * 9);
    y += S * 12;
  }
  y += S * 14;
  ctx.fillStyle = RULE;
  ctx.fillRect(M, y, COL, Math.max(1, S * 0.4));
  y += S * 16;

  for (const note of list) {
    const rtl = RTL.test((note.quote || '') + (note.text || ''));
    const set = (font, color, dir) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.direction = dir ? 'rtl' : 'ltr';
      ctx.textAlign = dir ? 'right' : 'left';
    };
    const x0 = rtl ? PW - M : M;
    // page number
    const pageLabel = `page ${note.pageName || note.page}`;
    set(`400 ${Math.round(S * 8.5)}px ${UI_FAMILY}`, SOFT, false);
    const quoteFont = `italic 400 ${Math.round(S * 10)}px ${BODY_FAMILY}`;
    const bodyFont = `400 ${Math.round(S * 10.5)}px ${BODY_FAMILY}`;
    ctx.font = quoteFont;
    const quoteLines = note.quote ? wrap(ctx, note.quote, COL - S * 12) : [];
    ctx.font = bodyFont;
    const bodyLines = note.text ? wrap(ctx, note.text, COL) : [];
    const height = S * 14 + quoteLines.length * S * 13.5 + (quoteLines.length ? S * 8 : 0) + bodyLines.length * S * 14.5 + S * 12;
    if (height > room() && room() < PH - M * 2.6) newPage();
    set(`400 ${Math.round(S * 8.5)}px ${UI_FAMILY}`, SOFT, false);
    ctx.fillText(pageLabel, M, y + S * 8);
    y += S * 14;
    if (quoteLines.length) {
      // a rule down the side the writing starts from
      ctx.fillStyle = RULE;
      ctx.fillRect(rtl ? PW - M - S * 1.2 : M, y - S * 2, Math.max(1, S * 0.5), quoteLines.length * S * 13.5 + S * 4);
      set(quoteFont, SOFT, rtl);
      for (const line of quoteLines) {
        ctx.fillText(line, rtl ? x0 - S * 8 : x0 + S * 8, y + S * 9);
        y += S * 13.5;
      }
      y += S * 8;
    }
    if (bodyLines.length) {
      set(bodyFont, INK, rtl);
      for (const line of bodyLines) {
        ctx.fillText(line, x0, y + S * 9);
        y += S * 14.5;
      }
    }
    y += S * 12;
  }

  for (const c of canvases) {
    const png = c.toDataURL('image/png');
    const img = await pdf.embedPng(png);
    const page = pdf.addPage([W, H]);
    page.drawImage(img, { x: 0, y: 0, width: W, height: H });
  }
  return canvases.length;
}
