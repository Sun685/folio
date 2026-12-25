// Notes: your own words beside a passage or on a page. Kept with the book in the browser's own store (store.js), marked
// where they are on the page, listed in the book's Notes tab, and carried out with the book when it is shared (notespdf.js).
import { ICON, nameIt } from './icons.js';
import * as store from './store.js';
import { clamp } from './anim.js';
import { $, esc } from './ui-common.js';

const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export class NotesUI {
  initNotes() {
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.id = 'note-sheet';
    sheet.hidden = true;
    sheet.innerHTML = `
      <div class="sheet-in" role="dialog" aria-modal="true" aria-label="Note">
        <div class="sheet-head"><h2 id="note-title">New note</h2><button type="button" class="ib" id="note-close" aria-label="Close"></button></div>
        <p class="sheet-quote" id="note-quote" hidden dir="auto"></p>
        <textarea id="note-text" dir="auto" rows="5" placeholder="Write what you think…" autocomplete="off" autocapitalize="sentences" spellcheck="false"></textarea>
        <div class="sheet-foot">
          <button type="button" class="btn ghost" id="note-del" hidden>Delete</button>
          <span class="grow"></span>
          <button type="button" class="btn primary" id="note-save">Save</button>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    this.noteSheet = sheet;
    $('note-close').innerHTML = ICON.close;
    $('note-close').addEventListener('click', () => this.closeNote());
    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) this.closeNote();
    });
    $('note-save').addEventListener('click', () => this.saveNote());
    $('note-del').addEventListener('click', () => this.deleteEditingNote());
    // (keys typed here are the note's: they must not turn pages)
    $('note-text').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.closeNote();
    });
    const dots = document.createElement('div');
    dots.id = 'note-dots';
    dots.hidden = true;
    document.body.appendChild(dots);
    this.noteDots = dots;
    this.noteCache = null;
  }

  /** What has been written about this book: [{ id, page, quote, text, u, v, madeAt, changedAt }], by page. */
  async writtenNotes(bookId) {
    if (this.noteCache && this.noteCache.bookId === bookId) return this.noteCache.list;
    const list = await store.notesFor(bookId).catch(() => []);
    list.sort((a, b) => a.page - b.page || (a.madeAt || 0) - (b.madeAt || 0));
    this.noteCache = { bookId, list };
    return list;
  }

  forgetNotes() {
    this.noteCache = null;
  }

  /** A note about the words picked up. */
  noteOnPicked() {
    const r = this.app.reader;
    if (!r.picked) {
      this.toast('Hold a word to pick a passage first', 2600);
      return;
    }
    const quote = r.pickedText();
    const wash = r.picked.wash || [];
    let u = 0.5;
    let v = 0.5;
    if (wash.length) {
      const w = wash[0];
      u = clamp((w.x0 + w.x1) / 2, 0.02, 0.98);
      v = clamp((w.y0 + w.y1) / 2, 0.02, 0.98);
    }
    const page = r.picked.page;
    r.dropPicked();
    this.openNote({ page, quote, u, v });
  }

  /** A note on the page you are at, with nothing quoted. */
  noteOnPage() {
    const r = this.app.reader;
    if (!r.isOpen) return;
    this.openNote({ page: r.pageHere(), u: 0.5, v: 0.5 });
  }

  openNote(draft = {}) {
    const r0 = this.app.reader;
    const d = {
      id: draft.id,
      bookId: draft.bookId || (r0.isOpen ? r0.meta.id : null),
      page: draft.page ?? 1,
      quote: draft.quote || '',
      text: draft.text || '',
      u: draft.u,
      v: draft.v,
      madeAt: draft.madeAt,
    };
    if (!d.bookId) {
      this.toast('Open a book first', 2200);
      return;
    }
    this.editing = d;
    const r = this.app.reader;
    const name = r.isOpen ? r.pageName(d.page) : String(d.page);
    $('note-title').textContent = d.id ? `Note · page ${name}` : `New note · page ${name}`;
    const q = $('note-quote');
    q.hidden = !d.quote;
    q.textContent = d.quote ? `“${d.quote}”` : '';
    $('note-text').value = d.text;
    $('note-del').hidden = !d.id;
    this.noteSheet.hidden = false;
    setTimeout(() => $('note-text').focus(), 80);
  }

  closeNote() {
    this.editing = null;
    if (this.noteSheet) this.noteSheet.hidden = true;
  }

  async saveNote() {
    const d = this.editing;
    if (!d) return;
    const text = $('note-text').value.trim();
    if (!text) {
      if (d.id) return this.deleteEditingNote();
      return this.closeNote();
    }
    const now = Date.now();
    const note = { ...d, id: d.id || newId(), text, madeAt: d.madeAt || now, changedAt: now };
    await store.putNote(note);
    this.closeNote();
    this.forgetNotes();
    this.afterNotesChanged(note.page);
    this.toast('Note saved', 1400);
  }

  async deleteEditingNote() {
    const d = this.editing;
    if (!d || !d.id) return this.closeNote();
    await store.deleteNote(d.id);
    const page = d.page;
    this.closeNote();
    this.forgetNotes();
    this.afterNotesChanged(page);
    this.toast('Note deleted', 1600);
  }

  /** The page it is on, and the panel, show it as it is now. */
  afterNotesChanged(page) {
    this.placeNoteDots();
    if (this.panelMode === 'book') {
      const box = this.panelBody && this.panelBody.querySelector('[data-pane="notes"]');
      if (box && box.innerHTML) this.fillNotes(box);
    }
    this.syncNoteBadge(page);
    this.app.invalidate();
  }

  /** A small dot on the page's number while there are notes on it. */
  syncNoteBadge(page = null) {
    const r = this.app.reader;
    const b = $('rb-pages');
    if (!b) return;
    const n = page ?? (r.isOpen ? r.pageHere() : null);
    if (!r.isOpen || !n || !this.noteCache) {
      b.removeAttribute('data-note');
      return;
    }
    const list = this.noteCache.list || [];
    const k = list.filter((x) => x.page === n).length;
    if (k) {
      b.setAttribute('data-note', String(k));
      nameIt(b, `Go to a page — ${k} note${k === 1 ? '' : 's'} here`);
    } else {
      b.removeAttribute('data-note');
      nameIt(b, 'Go to a page');
    }
  }

  /** The notes on the pages in view, as marks over the paper. */
  async placeNoteDots() {
    const dots = this.noteDots;
    if (!dots) return;
    const r = this.app.reader;
    if (!r.isOpen || r.phase !== 'reading' || !r.meta) {
      dots.hidden = true;
      return;
    }
    const list = await this.writtenNotes(r.meta.id);
    if (!r.isOpen || !r.meta) return;
    const pages = r.solo ? [r.pageHere()] : Object.values(r.spreadPages()).filter(Boolean);
    const here = list.filter((n) => pages.includes(n.page));
    if (!here.length) {
      dots.hidden = true;
      dots.textContent = '';
      return;
    }
    dots.hidden = false;
    const key = `${r.meta.id}|${pages.join(',')}|${here.length}|${r.zoom.toFixed(3)}|${r.pan.x.toFixed(2)},${r.pan.y.toFixed(2)}|${r.side}`;
    if (dots.dataset.key === key) return;
    dots.dataset.key = key;
    const parts = [];
    here.forEach((n, i) => {
      // (in the margin beside the line it belongs to: never over the words)
      const u = 0.945;
      const v = n.u == null ? 0.07 : (n.v ?? 0.5);
      const q = r.pagePx(n.page, u, v);
      if (!q) return;
      parts.push(`<button type="button" data-note="${i}" style="left:${Math.round(q[0] - 13)}px;top:${Math.round(q[1] - 13)}px" aria-label="${esc(`Note on page ${r.pageName(n.page)}`)}">${ICON.mark}</button>`);
    });
    dots.innerHTML = parts.join('');
    for (const b of dots.querySelectorAll('[data-note]')) b.addEventListener('click', () => this.openNote(here[+b.dataset.note]));
    this.syncNoteBadge();
  }

  /** The written notes of a book, as rows in the Notes tab (ui-book.js puts them above the highlights). */
  async writtenRows(bookId) {
    const list = await this.writtenNotes(bookId);
    const r = this.app.reader;
    if (!list.length) return { html: '', count: 0 };
    const rows = list
      .map(
        (n) => `<li class="written"><button type="button" class="w" data-note-open="${esc(n.id)}">
            ${n.quote ? `<q dir="auto">${esc(n.quote.length > 160 ? n.quote.slice(0, 157) + '…' : n.quote)}</q>` : ''}
            <span class="t" dir="auto">${esc(n.text)}</span>
            <span class="n">${esc(r.isOpen ? r.pageName(n.page) : n.page)}</span></button></li>`,
      )
      .join('');
    return { html: rows, count: list.length };
  }

  /** A row was tapped: edit it; its page number: go there. */
  bindWrittenRows(box) {
    for (const b of box.querySelectorAll('[data-note-open]')) {
      b.addEventListener('click', async (e) => {
        const id = b.dataset.noteOpen;
        const list = await this.writtenNotes(this.app.reader.meta.id);
        const note = list.find((n) => n.id === id);
        if (!note) return;
        if (e.target.closest('.n') && this.app.reader.isOpen) {
          this.closePanel();
          this.app.reader.goToPage(note.page);
          return;
        }
        this.openNote(note);
      });
    }
  }
}
