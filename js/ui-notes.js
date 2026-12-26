// Notes: your own words beside a passage or on a page. Kept with the book in the browser's own store (store.js), marked
// where they are on the page, listed in the book's Notes tab, and carried out with the book when it is shared (notespdf.js).
import { ICON, nameIt } from './icons.js';
import * as store from './store.js';
import { clamp } from './anim.js';
import { $, esc } from './ui-common.js';
import * as voice from './voice.js';

const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MAX_MS = 3 * 60 * 1000; // a voice note is a thought, not a recording session
const MAX_BYTES = 6 * 1024 * 1024; // and it has to fit on the device beside the book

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
        <div class="note-voice">
          <button type="button" class="btn" id="note-rec">Record</button>
          <span class="quiet" id="note-rec-state"></span>
          <span class="grow"></span>
          <button type="button" class="btn ghost" id="note-share" hidden>Share</button>
          <button type="button" class="btn ghost" id="note-voice-del" hidden>Remove recording</button>
        </div>
        <p class="quiet note-voice-name" id="note-voice-name" hidden></p>
        <audio id="note-audio" controls hidden></audio>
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
    $('note-rec').addEventListener('click', () => this.toggleRecording());
    $('note-voice-del').addEventListener('click', () => this.dropVoice());
    $('note-share').addEventListener('click', () => this.shareVoice());
    // (keys typed here are the note's: they must not turn pages)
    $('note-text').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.closeNote();
    });
    // a record button of its own, beside the pens: one tap and it is recording, onto the page she is at
    const rec = $('rb-rec');
    if (rec) {
      rec.innerHTML = ICON.voice;
      rec.addEventListener('click', () => this.recordHere());
    }
    const dots = document.createElement('div');
    dots.id = 'note-dots';
    dots.hidden = true;
    document.body.appendChild(dots);
    this.noteDots = dots;
    this.noteCache = null;
  }


  // ---------------------------------------------------------------- voice notes
  /** The record button in the tray: a voice note on the page in front of her, recording at once. */
  async recordHere() {
    const r = this.app.reader;
    if (!r.isOpen || r.phase !== 'reading') {
      this.toast('Open a book first', 2200);
      return;
    }
    if (this.rec) return this.toggleRecording(); // (already recording: the button stops it)
    this.openNote({ page: r.pageHere(), u: 0.5, v: 0.5 });
    await new Promise((ok) => setTimeout(ok, 240)); // (the sheet has to be up before the microphone is asked for)
    this.toggleRecording();
  }

  /** The microphone, once: asked for the first time she records, and a refusal is said out loud rather than swallowed. */
  async mic() {
    if (this.micStream) return this.micStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.toast('This browser cannot record. Voice notes need a microphone and a browser that allows one.', 4200);
      return null;
    }
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      return this.micStream;
    } catch (err) {
      const said = err && err.name === 'NotAllowedError'
        ? 'The microphone is not allowed for Folio. Allow it in the browser’s settings, then record again.'
        : 'No microphone could be reached. Check that one is connected, then record again.';
      this.toast(said, 5000);
      return null;
    }
  }

  async toggleRecording() {
    if (this.rec) return this.stopRecording();
    const stream = await this.mic();
    if (!stream) return;
    let rec;
    try {
      const kind = voice.pickRecType();
      rec = new MediaRecorder(stream, kind ? { mimeType: kind } : undefined);
    } catch (err) {
      this.toast('This browser cannot record a voice note.', 4000);
      return;
    }
    const chunks = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size) chunks.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: rec.mimeType || kind || 'audio/mp4' });
      const ms = Date.now() - this.recStartedAt;
      this.rec = null;
      if (!blob.size) {
        this.sayRecording('Nothing was recorded.', 0);
        return;
      }
      if (blob.size > MAX_BYTES) {
        this.sayRecording('That recording is too long to keep. Try a shorter one.', 0);
        return;
      }
      this.keepVoice(blob, ms);
    };
    this.rec = rec;
    this.recStartedAt = Date.now();
    rec.start();
    $('note-rec').textContent = 'Stop';
    this.recTick = setInterval(() => {
      const ms = Date.now() - this.recStartedAt;
      this.sayRecording(`Recording… ${Math.floor(ms / 1000)}s`, ms);
      if (ms > MAX_MS) this.stopRecording();
    }, 250);
    this.sayRecording('Recording… 0s', 0);
  }

  /**
   * The recording kept, in a shape any phone will open: an .m4a where the browser records AAC, a plain .wav where it
   * only records WebM. The bytes say which, not the browser: a file named .webm that holds AAC is what arrives as a
   * video, or as nothing at all.
   */
  async keepVoice(blob, ms) {
    const at = this.editing || {};
    const said = $('note-rec-state');
    if (said) {
      said.hidden = false;
      said.textContent = 'Getting the recording ready…';
    }
    const out = await voice.portable(blob);
    this.voiceDraft = { blob: out.blob, ms, mime: out.type, bytes: out.blob.size, page: at.page };
    this.showVoice(this.voiceDraft);
    this.sayRecording('', 0);
    $('note-rec').textContent = 'Record again';
  }

  stopRecording() {
    if (!this.rec) return;
    clearInterval(this.recTick);
    try {
      this.rec.stop();
    } catch {}
  }

  sayRecording(text, ms) {
    const el = $('note-rec-state');
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
  }

  /** The recording in hand, playable, with how long it is - and the name it carries without her typing one. */
  showVoice(v) {
    const audio = $('note-audio');
    if (!audio) return;
    this.currentVoice = v || null;
    if (this.voiceUrl) URL.revokeObjectURL(this.voiceUrl);
    this.voiceUrl = v && v.blob ? URL.createObjectURL(v.blob) : null;
    audio.hidden = !this.voiceUrl;
    if (this.voiceUrl) audio.src = this.voiceUrl;
    $('note-voice-del').hidden = !this.voiceUrl;
    const share = $('note-share');
    if (share) share.hidden = !this.voiceUrl;
    const label = $('note-voice-name');
    if (label) {
      label.hidden = !this.voiceUrl;
      label.textContent = this.voiceUrl ? this.voiceTitle(v) : '';
    }
    if (this.voiceUrl && v.ms) this.sayRecording(`${Math.round(v.ms / 100) / 10}s recorded`, 0);
  }

  /** What a recording is called without her naming it: the book it was made in, and the page. */
  voiceTitle(v = this.currentVoice) {
    const r = this.app.reader;
    const page = v && v.page != null ? v.page : this.editing ? this.editing.page : r.pageHere();
    const title = (r.isOpen && r.meta && r.meta.title) || (this.editing && this.editing.bookTitle) || 'Folio';
    const name = r.isOpen && r.pageName ? r.pageName(page) : String(page);
    return `${title} — page ${name}`;
  }

  /** The same name as a file name: no slashes, no colons, nothing a phone will not take. */
  voiceFileName(v, kind = null) {
    const base = this.voiceTitle(v)
      .replace(/[\\/:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    return `${base}.${(kind || voice.kindOf(v && v.mime)).ext}`;
  }

  /** Out of the app: the phone's own sheet (where "Save to Files" lives), or a download where there is no sheet. */
  async shareVoice() {
    const v = this.currentVoice;
    if (!v || !v.blob) return;
    // (a recording kept before this went by whatever the browser claimed: its bytes decide now, so an AAC one that
    //  was called .webm goes out as the .m4a it really is)
    const out = await voice.portable(v.blob);
    const name = this.voiceFileName(v, out);
    const file = new File([out.blob], name, { type: out.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return; // (she closed the sheet: nothing to say)
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    this.toast('Saved as a file: ' + name, 3200);
  }

  dropVoice() {
    this.voiceDraft = null;
    this.voiceIdToDelete = this.editing && this.editing.voiceId ? this.editing.voiceId : null;
    this.showVoice(null);
    $('note-rec').textContent = 'Record';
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
      voiceId: draft.voiceId,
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
    this.voiceDraft = null;
    this.voiceIdToDelete = null;
    this.showVoice(null);
    if (d.voiceId) {
      store.getVoice(d.voiceId).then((v) => {
        if (v && this.editing && this.editing.id === d.id) this.showVoice(v);
      }).catch(() => {});
    }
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
    const voice = this.voiceDraft;
    if (!text && !voice && !d.voiceId) {
      if (d.id) return this.deleteEditingNote();
      return this.closeNote();
    }
    const now = Date.now();
    const note = { ...d, id: d.id || newId(), text, madeAt: d.madeAt || now, changedAt: now };
    // the recording, if she made one now, goes in beside the words - or on its own
    if (voice) {
      note.voiceId = d.voiceId || 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      await store.putVoice({
        id: note.voiceId,
        bookId: note.bookId,
        page: note.page,
        quote: note.quote || '',
        u: note.u,
        v: note.v,
        ms: voice.ms,
        mime: voice.mime,
        bytes: voice.bytes,
        madeAt: now,
        blob: voice.blob,
      });
    } else if (this.voiceIdToDelete) {
      await store.deleteVoice(this.voiceIdToDelete).catch(() => {});
      delete note.voiceId;
    }
    this.voiceDraft = null;
    this.voiceIdToDelete = null;
    this.showVoice(null);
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
    if (d.voiceId) await store.deleteVoice(d.voiceId).catch(() => {});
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
      const what = n.voiceId ? 'Voice note' : 'Note';
      parts.push(`<button type="button" data-note="${i}" style="left:${Math.round(q[0] - 13)}px;top:${Math.round(q[1] - 13)}px" aria-label="${esc(`${what} on page ${r.pageName(n.page)}`)}">${n.voiceId ? ICON.voice : ICON.mark}</button>`);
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
            <span class="t" dir="auto">${n.voiceId ? ICON.voice + ' ' : ''}${esc(n.text)}</span>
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
