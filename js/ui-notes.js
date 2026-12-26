// Notes: your own words beside a passage or on a page. Kept with the book in the browser's own store (store.js), marked
// where they are on the page, listed in the book's Notes tab, and carried out with the book when it is shared (notespdf.js).
import { ICON, nameIt } from './icons.js';
import * as store from './store.js';
import { clamp } from './anim.js';
import { $, esc } from './ui-common.js';
import * as voice from './voice.js';

const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const mmss = (ms) => {
  const secs = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
};
const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M9.2 6v12M14.8 6v12"/></svg>';
/** The recordings a note carries: several now, one on notes written before that. */
const voiceIdsOf = (n) => (n && (n.voiceIds || (n.voiceId ? [n.voiceId] : []))) || [];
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
        </div>
        <div class="note-voices" id="note-voices" hidden></div>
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
    $('note-voices').addEventListener('click', (e) => {
      const b = e.target.closest('[data-voice-play],[data-voice-share],[data-voice-del]');
      if (!b) return;
      const i = +(b.dataset.voicePlay ?? b.dataset.voiceShare ?? b.dataset.voiceDel);
      if (b.dataset.voicePlay != null) this.playVoiceAt(i);
      else if (b.dataset.voiceShare != null) this.shareVoiceAt(i);
      else this.dropVoiceAt(i);
    });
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
    // already in a note on this page: another recording joins it rather than starting the note over
    const here = r.pageHere();
    if (this.noteSheet && !this.noteSheet.hidden && this.editing && this.editing.page === here) return this.toggleRecording();
    this.openNote({ page: here, u: 0.5, v: 0.5 });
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
    this.voices = this.voices || [];
    this.voices.push({ blob: out.blob, ms, mime: out.type, bytes: out.blob.size, page: at.page });
    this.sayRecording('', 0);
    this.renderVoices();
    $('note-rec').textContent = 'Record another';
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

  /** The recordings of this note, one row each: play, how long, its name, share, remove. */
  renderVoices() {
    const box = $('note-voices');
    if (!box) return;
    const list = this.voices || [];
    box.hidden = !list.length;
    box.innerHTML = list
      .map(
        (v, i) => `<div class="voice-row">
          <button type="button" class="ib voice-play" data-voice-play="${i}" aria-label="${v.playing ? 'Pause' : 'Play this recording'}" aria-pressed="${!!v.playing}">${v.playing ? PAUSE : ICON.play}</button>
          <span class="voice-ms">${mmss(v.ms)}</span>
          <span class="voice-name" dir="auto">${esc(this.voiceTitle(v))}</span>
          <button type="button" class="ib" data-voice-share="${i}" aria-label="Share this recording">${ICON.share}</button>
          <button type="button" class="ib" data-voice-del="${i}" aria-label="Remove this recording">${ICON.close}</button>
        </div>`,
      )
      .join('');
  }

  /** One at a time, as a notes app plays them. */
  playVoiceAt(i) {
    const v = (this.voices || [])[i];
    if (!v || !v.blob) return;
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.addEventListener('ended', () => {
        for (const x of this.voices || []) x.playing = false;
        this.renderVoices();
      });
    }
    const was = !!v.playing;
    for (const x of this.voices) x.playing = false;
    if (was) {
      this.audioEl.pause();
      this.renderVoices();
      return;
    }
    if (!v.url) v.url = URL.createObjectURL(v.blob);
    this.audioEl.src = v.url;
    this.audioEl.play().catch(() => {});
    v.playing = true;
    this.renderVoices();
  }

  /** Out of the note: gone when it is saved (the file goes with it then). */
  dropVoiceAt(i) {
    const v = (this.voices || [])[i];
    if (!v) return;
    if (v.id) this.voiceGone = [...(this.voiceGone || []), v.id];
    if (v.url) URL.revokeObjectURL(v.url);
    if (this.audioEl && this.audioEl.src === v.url) this.audioEl.pause();
    this.voices.splice(i, 1);
    this.renderVoices();
    if (!this.voices.length) $('note-rec').textContent = 'Record';
  }

  /** What a recording is called without her naming it: the book it was made in, and the page. */
  voiceTitle(v = null) {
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
  async shareVoiceAt(i) {
    const v = (this.voices || [])[i];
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
    while ((this.voices || []).length) this.dropVoiceAt(this.voices.length - 1);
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
      voiceIds: draft.voiceIds,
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
    this.voices = [];
    this.voiceGone = [];
    if (this.audioEl) this.audioEl.pause();
    this.renderVoices();
    const ids = voiceIdsOf(d);
    if (ids.length) {
      Promise.all(ids.map((id) => store.getVoice(id).catch(() => null)))
        .then((vs) => {
          if (!this.editing || this.editing.id !== d.id) return;
          this.voices = vs.filter(Boolean).map((v) => ({ ...v, page: v.page ?? d.page }));
          this.renderVoices();
        })
        .catch(() => {});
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
    const list = this.voices || [];
    if (!text && !list.length) {
      if (d.id) return this.deleteEditingNote();
      return this.closeNote();
    }
    const now = Date.now();
    const note = { ...d, id: d.id || newId(), text, madeAt: d.madeAt || now, changedAt: now };
    // every recording she made in this note goes in beside the words - or on its own, and more than one of them
    const ids = [];
    for (const v of list) {
      if (v.id) {
        ids.push(v.id);
        continue;
      }
      const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      try {
        await store.putVoice({
          id,
          bookId: note.bookId,
          page: v.page ?? note.page,
          quote: note.quote || '',
          u: note.u,
          v: note.v,
          ms: v.ms,
          mime: v.mime,
          bytes: v.bytes,
          madeAt: now,
          blob: v.blob,
        });
      } catch (err) {
        // (no room left: say it, rather than lose the recording quietly)
        this.toast('No room left on this device: that recording could not be saved.', 7000);
        continue;
      }
      ids.push(id);
    }
    for (const id of this.voiceGone || []) await store.deleteVoice(id).catch(() => {});
    if (ids.length) {
      note.voiceIds = ids;
      note.voiceId = ids[0]; // (what the notes list and the page's own dot have always read)
    } else {
      delete note.voiceIds;
      delete note.voiceId;
    }
    this.voices = [];
    this.voiceGone = [];
    this.renderVoices();
    try {
      await store.putNote(note);
    } catch (err) {
      // (no room left: say it, rather than let the note go quietly)
      this.toast('No room left on this device: the note could not be saved. Back up, then make space.', 7000);
      return;
    }
    this.closeNote();
    this.forgetNotes();
    this.afterNotesChanged(note.page);
    this.toast(ids.length > 1 ? `Note saved, with ${ids.length} recordings` : 'Note saved', 1400);
  }

  async deleteEditingNote() {
    const d = this.editing;
    if (!d || !d.id) return this.closeNote();
    await store.deleteNote(d.id);
    for (const id of voiceIdsOf(d)) await store.deleteVoice(id).catch(() => {});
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
      const said = voiceIdsOf(n).length;
      const what = said ? (said > 1 ? `${said} voice notes` : 'Voice note') : 'Note';
      parts.push(`<button type="button" data-note="${i}" style="left:${Math.round(q[0] - 13)}px;top:${Math.round(q[1] - 13)}px" aria-label="${esc(`${what} on page ${r.pageName(n.page)}`)}">${said ? ICON.voice : ICON.mark}</button>`);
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
            <span class="t" dir="auto">${voiceIdsOf(n).length ? ICON.voice + ' ' : ''}${esc(n.text)}</span>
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
