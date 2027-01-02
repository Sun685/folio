// Notes: your own words beside a passage or on a page. Kept with the book in the browser's own store (store.js), marked
// where they are on the page, listed in the book's Notes tab, and carried out with the book when it is shared (notespdf.js).
import { ICON, nameIt } from './icons.js';
import * as store from './store.js';
import { clamp } from './anim.js';
import { $, esc } from './ui-common.js';
import { PEN_COLORS } from './ink.js';
import * as voice from './voice.js';
import { inkSettings } from './ink.js';
import * as hand from './hand.js';
import { letterAt, wordAt, boxes } from './text.js';

const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const mmss = (ms) => {
  const secs = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
};

/** A passage as it reads, not as the page stores it: RTL text is kept in visual order and is turned back here. */
function logical(str) {
  const t = String(str || '');
  if (!/[\u0591-\u07FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(t)) return t.normalize('NFKC');
  return [...t.normalize('NFKC')].reverse().join('');
}

const PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M9.2 6v12M14.8 6v12"/></svg>';
/** The recordings a note carries: several now, one on notes written before that. */
const voiceIdsOf = (n) => (n && (n.voiceIds || (n.voiceId ? [n.voiceId] : []))) || [];
const MAX_MS = 3 * 60 * 1000; // a voice note is a thought, not a recording session
// The inks a note can be written in: her pen's own dark, and a few more that still look like ink on paper rather than
// a colour picked from a chart.
// The note's ink is hers to pick, from the same palette as the pens: a note is its own thing, nothing to do with the
// highlighter, so there is no wash here and no colour taken from the text.
const INKS = PEN_COLORS.map((c) => [c.id, c.rgb, c.name]);

/** A day as a reader says it: Today, Yesterday, or the date. */
function daySaid(ms) {
  const d = new Date(ms);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const that = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (that === today) return 'Today';
  if (today - that === 86400000) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

/** When a note was written, the way a reader reads it: the time today, the day too once it is another day. */
function whenMade(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (d.toDateString() === now.toDateString()) return `${hh}:${mm}`;
  return `${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' })} · ${hh}:${mm}`;
}

const MAX_BYTES = 6 * 1024 * 1024; // and it has to fit on the device beside the book

export class NotesUI {
  initNotes() {
    // (in the background there is nothing to record into: the microphone is put down rather than left open)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.rec) this.stopRecording();
        this.releaseMic();
      }
    });
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.id = 'note-sheet';
    sheet.hidden = true;
    sheet.innerHTML = `
      <div class="sheet-in" role="dialog" aria-modal="true" aria-label="Note">
        <div class="sheet-head"><h2 id="note-title">New note</h2><button type="button" class="ib" id="note-close" aria-label="Close"></button></div>
        <p class="sheet-quote" id="note-quote" hidden dir="auto"></p>
        <img class="sheet-pic" id="note-pic" alt="" hidden>
        <textarea id="note-text" dir="auto" rows="5" placeholder="Write what you think…" autocomplete="off" autocapitalize="sentences" spellcheck="false"></textarea>
        <div class="note-margin">
          <label class="margin-pick"><input type="checkbox" id="note-hand"><span>Write it on the page, in a hand</span></label>
          <div class="margin-where" id="note-where" role="group" aria-label="Where it goes" hidden>
            <button type="button" data-where="tap">Where I tap</button><button type="button" data-where="free">Above the word I pick</button><button type="button" data-where="right">Right margin</button><button type="button" data-where="left">Left margin</button>
          </div>
          <div class="margin-size" id="note-size" role="group" aria-label="How large" hidden>
            <input type="range" id="note-size-range" min="0" max="2" step="1" value="0" aria-label="How large" aria-valuetext="Small">
            <span class="size-said" id="note-size-said" aria-hidden="true">Small</span>
          </div>
          <div class="margin-ink" id="note-ink" role="group" aria-label="Ink colour" hidden></div>
        </div>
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
    // (the margin: what she types is written in the book's margin in a hand, and stays a note like any other)
    const handBox = $('note-hand');
    const sizeRow = $('note-size');
    const whereRow = $('note-where');
    if (handBox && sizeRow) {
      this.handSize = 's';
      this.handWhere = 'tap';
      handBox.addEventListener('change', () => {
        sizeRow.hidden = !handBox.checked;
        whereRow.hidden = !handBox.checked;
        if ($('note-ink')) $('note-ink').hidden = !handBox.checked;
        if ($('note-point-row')) $('note-point-row').hidden = true; // (no arrow step: the note stays where she taps)
      });
      whereRow.addEventListener('click', (e) => {
        const b = e.target.closest('[data-where]');
        if (!b) return;
        this.handWhere = b.dataset.where;
        for (const x of whereRow.querySelectorAll('[data-where]')) x.setAttribute('aria-pressed', String(x === b));
        // (a spot on the page: the sheet stands aside, and her next tap on the page is where the writing starts)
        if (this.handWhere === 'free' || this.handWhere === 'tap') this.pickSpot();
      });
      const inkRow = $('note-ink');
      if (inkRow) {
        this.handC = null;
        this.handPointer = null;
        inkRow.innerHTML = INKS.map(([key, rgb, name]) => `<button type="button" data-ink="${key}" aria-label="${name}" title="${name}" style="--ink:rgb(${rgb.join(',')})"></button>`).join('');
        inkRow.addEventListener('click', (e) => {
          const b = e.target.closest('[data-ink]');
          if (!b) return;
          const found = INKS.find((i) => i[0] === b.dataset.ink);
          this.handC = found ? found[1].slice() : null;
          for (const x of inkRow.querySelectorAll('[data-ink]')) x.setAttribute('aria-pressed', String(x === b));
        });
        const point = $('note-point');
        if (point) {
          point.addEventListener('change', () => {
            this.handPointer = point.checked;
            if (!point.checked) {
              this.handArrow = null;
              return;
            }
            this.pickArrow();
          });
        }
      }
      // (one slider, and it stops where the app's own sizes are: small, medium, large. Nothing between them.)
      const range = $('note-size-range');
      const SIZE_STOPS = ['s', 'm', 'l'];
      const SIZE_SAID = { s: 'Small', m: 'Medium', l: 'Large' };
      this.sizeRange = range;
      if (range) {
        range.addEventListener('input', () => {
          const i = Math.max(0, Math.min(2, Math.round(+range.value || 0)));
          if (+range.value !== i) range.value = String(i);
          this.handSize = SIZE_STOPS[i];
          range.setAttribute('aria-valuetext', SIZE_SAID[this.handSize]);
          const said = $('note-size-said');
          if (said) said.textContent = SIZE_SAID[this.handSize];
        });
      }
    }
    const noteBtn = $('rb-note');
    if (noteBtn) {
      // (a letter T, in the app's own serif, beside the pens: a note in a hand, placed where she says and nowhere else)
      noteBtn.innerHTML = '<b aria-hidden="true">T</b>';
      noteBtn.addEventListener('click', () => this.marginNoteHere());
    }
    const dots = document.createElement('div');
    dots.id = 'note-dots';
    dots.hidden = true;
    document.body.appendChild(dots);
    this.noteDots = dots;
    // a note written in a hand, pressed on the page: a frame round it, and one way to delete it
    const frame = document.createElement('div');
    frame.id = 'note-frame';
    frame.hidden = true;
    frame.setAttribute('aria-hidden', 'true');
    frame.innerHTML = '<button type="button" id="note-frame-del" aria-label="Delete this note" title="Delete this note"></button>';
    document.body.appendChild(frame);
    this.noteFrame = frame;
    $('note-frame-del').innerHTML = ICON.close;
    $('note-frame-del').addEventListener('click', (e) => {
      e.stopPropagation();
      this.deleteSelectedNote();
    });
    this.pickedNote = null;
    // the snips on the page: a thin border round each part of the page one took, and the three things a press offers
    const snips = document.createElement('div');
    snips.id = 'snip-marks';
    snips.hidden = true;
    document.body.appendChild(snips);
    this.snipBoxes = snips;
    const snipMenu = document.createElement('div');
    snipMenu.id = 'snip-menu';
    snipMenu.className = 'pop menu';
    snipMenu.setAttribute('role', 'menu');
    snipMenu.hidden = true;
    document.body.appendChild(snipMenu);
    this.snipMenu = snipMenu;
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
    // (no sheet and no box: a small capsule with the time and the wave, the book still in front of her)
    const here = r.pageHere();
    if (this.noteSheet && !this.noteSheet.hidden && this.editing && this.editing.page === here) return this.toggleRecording();
    this.editing = { page: here, u: 0.5, v: 0.5, text: '', hand: false, handSize: 'm', handWhere: 'tap' };
    this.voices = [];
    this.showCapsule();
    await this.toggleRecording();
  }

  /** The capsule while she records: the time running, a wave, and one way to stop. Nothing covers the page. */
  showCapsule() {
    if (!this.cap) {
      const el = document.createElement('div');
      el.id = 'rec-cap';
      el.hidden = true;
      el.innerHTML = '<span class="rc-dot" aria-hidden="true"></span><span class="rc-time">0:00</span><span class="rc-wave" aria-hidden="true"></span><button type="button" class="rc-stop">Stop</button>';
      document.body.appendChild(el);
      el.querySelector('.rc-stop').addEventListener('click', (e) => {
        e.stopPropagation();
        this.stopRecording();
      });
      this.cap = el;
    }
    this.cap.hidden = false;
    this.cap.querySelector('.rc-time').textContent = '0:00';
    this.cap.querySelector('.rc-wave').innerHTML = '<i></i>'.repeat(14);
  }

  /** A recording made with the capsule: kept on the page at once, with no sheet to fill in afterwards. */
  async saveVoiceOnly() {
    const r = this.app.reader;
    const d = this.editing || {};
    const v = (this.voices || []).find((x) => !x.id);
    if (!v || !r || !r.isOpen || !r.meta) return;
    const now = Date.now();
    const id = 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    try {
      // (a voice note on a snip keeps its place on the snip: the frame's own corner, said the way the page's dots are)
      const u = d.snip ? d.snip.x1 : d.u;
      const vv = d.snip ? 1 - d.snip.y0 : d.v;
      await store.putVoice({ id, bookId: r.meta.id, page: d.page, quote: '', u, v: vv, ms: v.ms, mime: v.mime, bytes: v.bytes, madeAt: now, blob: v.blob });
    } catch (err) {
      this.toast('No room left on this device: that recording could not be saved.', 7000);
      return;
    }
    v.id = id;
    const ids = (this.voices || []).map((x) => x.id).filter(Boolean);
    await store.putNote({ id: newId(), bookId: r.meta.id, page: d.page, text: '', hand: false, madeAt: now, changedAt: now, voiceIds: ids, voiceId: ids[0] });
    this.voices = [];
    this.editing = null;
    this.forgetNotes();
    this.afterNotesChanged(d.page);
    this.toast('Voice note kept', 1800);
  }

  /** The microphone, once: asked for the first time she records, and a refusal is said out loud rather than swallowed. */
  async mic() {
    if (this.micStream) return this.micStream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.toast('This browser cannot record. Voice notes need a microphone and a browser that allows one.', 4200);
      return null;
    }
    try {
      const pending = navigator.mediaDevices.getUserMedia({ audio: true });
      this.micPending = pending;
      const stream = await pending;
      // (the note was closed while the phone was still asking: the microphone is let go the moment it arrives, rather
      //  than left open with nothing to record into)
      if (this.micPending !== pending) {
        for (const t of stream.getTracks()) t.stop();
        return null;
      }
      this.micPending = null;
      this.micStream = stream;
      return this.micStream;
    } catch (err) {
      this.micPending = null;
      const said = err && err.name === 'NotAllowedError'
        ? 'The microphone is not allowed for Folio. Allow it in the browser’s settings, then record again.'
        : 'No microphone could be reached. Check that one is connected, then record again.';
      this.toast(said, 5000);
      return null;
    }
  }

  /**
   * The microphone put down. A live stream is what the phone shows as the orange dot, and a cached one keeps it on until
   * the page goes: every track is stopped here, and the next recording asks again.
   */
  releaseMic() {
    const stream = this.micStream;
    this.micStream = null;
    this.micPending = null;
    if (stream) for (const t of stream.getTracks()) t.stop();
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
      const done = () => {
        // (the audio is kept before the microphone is let go, so nothing is lost; then the dot goes out)
        this.releaseMic();
        const f = this.recFinish;
        this.recFinish = null;
        if (f) f();
      };
      if (!blob.size) {
        this.sayRecording('Nothing was recorded.', 0);
        return done();
      }
      if (blob.size > MAX_BYTES) {
        this.sayRecording('That recording is too long to keep. Try a shorter one.', 0);
        return done();
      }
      this.keepVoice(blob, ms).catch(() => {}).finally(done);
    };
    this.rec = rec;
    this.recStartedAt = Date.now();
    this.recDone = new Promise((ok) => { this.recFinish = ok; });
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
    // (made from the tray: it goes straight onto the page, and the capsule goes away)
    if (this.cap && !this.cap.hidden) {
      this.cap.hidden = true;
      await this.saveVoiceOnly();
      return;
    }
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
    if (this.cap && !this.cap.hidden) {
      const t = this.cap.querySelector('.rc-time');
      const s = Math.max(0, Math.floor((ms || 0) / 1000));
      if (t) t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    const el = $('note-rec-state');
    if (!el) return;
    el.textContent = text;
    el.hidden = !text;
  }

  /** The recordings of this note, each as the card she drew: the picture of the passage, the player with its wave and
   *  how long it runs, then the words. */
  renderVoices() {
    const box = $('note-voices');
    if (!box) return;
    const list = this.voices || [];
    box.hidden = !list.length;
    box.innerHTML = list.map((v, i) => this.voiceCard(v, i)).join('');
    list.forEach((v, i) => this.fillWave(v, i));
  }

  /** The tags in a note's words: a #word and a [[word]] are the same thing to her, so each is one pill, written as she
   *  wrote it. */
  tagsOf(text) {
    const t = String(text || '');
    const out = [];
    const seen = new Set();
    for (const m of t.matchAll(/#([\p{L}\p{N}_-]+)|\[\[([^\]]+)\]\]/gu)) {
      const raw = m[0];
      if (seen.has(raw)) continue;
      seen.add(raw);
      out.push(raw);
    }
    return out;
  }

  /** One card. dir=auto on the words, so an Arabic note reads right to left and a Latin one left to right. */
  voiceCard(v, i) {
    const d = this.editing || {};
    const page = v.page != null ? v.page : d.page;
    const pageName = this.app.reader && this.app.reader.isOpen ? this.app.reader.pageName(page) : String(page == null ? '' : page);
    const label = (d.title || '').trim() || 'Voice note';
    const pic = d.snip && d.img ? d.img : null;
    const quote = !pic && (d.quote || '');
    const said = (d.text || '').trim();
    const tags = this.tagsOf(said);
    // (the card reads the way her note reads: an Arabic note puts the player on the right and the words right to left)
    const rtl = /[\u0591-\u07FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(said);
    return `<div class="voice-card" data-voice-card="${i}" dir="${rtl ? 'rtl' : 'ltr'}">
      <div class="vc-head"><span class="vc-label" dir="auto">${esc(label)}</span><span class="vc-page">Page ${esc(pageName)}</span></div>
      ${pic ? `<img class="vc-pic" src="${esc(pic)}" alt="" draggable="false">` : quote ? `<div class="vc-quote" dir="auto">${esc(quote)}</div>` : ''}
      <div class="vc-player">
        <button type="button" class="vc-play" data-voice-play="${i}" aria-label="${v.playing ? 'Pause this recording' : 'Play this recording'}" aria-pressed="${!!v.playing}">${v.playing ? PAUSE : ICON.play}</button>
        <div class="vc-wave" data-voice-wave="${i}" aria-hidden="true"></div>
        <span class="vc-ms">${mmss(v.ms)}</span>
      </div>
      ${said ? `<div class="vc-text" dir="auto">${esc(said)}</div>` : ''}
      ${tags.length ? `<div class="vc-tags">${tags.map((t) => `<span class="vc-tag" dir="auto">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="vc-tools">
        <button type="button" class="ib" data-voice-share="${i}" aria-label="Share this recording">${ICON.share}</button>
        <button type="button" class="ib" data-voice-del="${i}" aria-label="Remove this recording">${ICON.close}</button>
      </div>
    </div>`;
  }

  /** The bars of a recording: worked out from the sound itself, once, and kept on it while the sheet is open. */
  async fillWave(v, i) {
    const wave = document.querySelector(`[data-voice-wave="${i}"]`);
    if (!wave) return;
    // (as many bars as fit the card: a bar and its gap are seven pixels)
    const N = Math.max(12, Math.floor((wave.clientWidth + 3) / 7));
    let peaks = v.peaks;
    if (!peaks && v.blob) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          const ctx = new AC();
          const buf = await ctx.decodeAudioData(await v.blob.arrayBuffer());
          const data = buf.getChannelData(0);
          const step = Math.max(1, Math.floor(data.length / N));
          peaks = [];
          for (let k = 0; k < N; k++) {
            let peak = 0;
            for (let j = k * step; j < Math.min(data.length, (k + 1) * step); j += 8) peak = Math.max(peak, Math.abs(data[j]));
            peaks.push(peak);
          }
          const top = Math.max(0.001, ...peaks);
          peaks = peaks.map((p) => Math.max(0.12, p / top));
          v.peaks = peaks;
          ctx.close && ctx.close();
        }
      } catch {}
    }
    const bars = peaks && peaks.length ? this.resample(peaks, N) : new Array(N).fill(0.25);
    wave.innerHTML = bars.map((h) => `<span style="height:${Math.round(4 + h * 26)}px"></span>`).join('');
    this.paintWave(i, v.playing && this.audioEl && this.audioEl.duration ? this.audioEl.currentTime / this.audioEl.duration : 0);
  }

  /** The same shape in a different number of bars, so the wave keeps its proportions whatever the card's width. */
  resample(peaks, n) {
    const out = [];
    for (let k = 0; k < n; k++) {
      const a = Math.floor((k * peaks.length) / n);
      const b = Math.max(a + 1, Math.floor(((k + 1) * peaks.length) / n));
      let top = 0;
      for (let j = a; j < b && j < peaks.length; j++) top = Math.max(top, peaks[j]);
      out.push(top || 0.12);
    }
    return out;
  }

  /** How much of it has been heard: the bars behind the playhead are drawn out. */
  paintWave(i, frac) {
    const wave = document.querySelector(`[data-voice-wave="${i}"]`);
    if (!wave) return;
    const bars = [...wave.children];
    const n = Math.round(bars.length * Math.max(0, Math.min(1, frac || 0)));
    bars.forEach((b, k) => b.classList.toggle('on', k < n));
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
    const at = i;
    this.audioEl.ontimeupdate = () => {
      const dur = this.audioEl.duration || (v.ms || 0) / 1000 || 1;
      this.paintWave(at, this.audioEl.currentTime / dur);
    };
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
    const rows = await store.notesFor(bookId).catch(() => []);
    // (one note, once. Two records that are the same note - same page, same words, same moment, same spot - are one
    //  note however they got there; the stored copy is left alone, this is only what the list shows.)
    const seen = new Set();
    const list = rows.filter((n) => {
      const k = [n.page, (n.text || '').trim(), n.madeAt, n.handU ?? '', n.handV ?? ''].join('|');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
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
      // (the selection can be gone by the time the menu is open - the tap that opens it drops it - and telling her to go
      //  back and pick the line again is the loop she called out. The note is written on the page she is at instead.)
      this.noteOnPage();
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

  /**
   * A spot on the page for the note in hand. The sheet stands aside so she can see the page, and the next tap is where the
   * writing starts (Reader.takeSpot comes back here with the spot).
   */
  pickSpot() {
    const d = this.editing;
    if (!d) return;
    this.spotFor = { ...d, text: $('note-text').value, handC: this.handC || d.handC, handPointer: this.handPointer };
    this.noteSheet.hidden = true;
    this.selStart = null;
    document.documentElement.classList.add('spot-picking');
    this.toast(this.handWhere === 'free' ? 'Tap the word the note is about' : 'Tap the page where the note should go', 4200);
    this.app.reader.spotPicking = true;
    // (the page's words are read only when something asks: ask now, so the spot can be fitted round them the moment she taps)
    if (this.app.reader.text && this.app.reader.text.words) this.app.reader.text.words(d.page);
  }

  /**
   * The arrow's target. The sheet stands aside, she taps the word the note belongs to, and the sheet comes back with the
   * arrow set. It can be cleared again by unticking, and the note is untouched either way.
   */
  pickArrow() {
    if (!this.editing) return;
    this.pickingArrow = true;
    this.noteSheet.hidden = true;
    document.documentElement.classList.add('spot-picking');
    this.toast('Tap the word the arrow should point at', 4000);
  }

  /** The reader had a tap: is a note waiting for one? True when it took it. */
  takeSpot(x, y) {
    const r = this.app.reader;
    if (this.pickingArrow && this.editing) {
      const h = r.hitPage ? r.hitPage(x, y) : null;
      if (!h || !h.page) {
        this.toast('Tap on the page itself', 2200);
        return true;
      }
      const t = r.text && r.text.words ? r.text.words(h.page) : null;
      const at = t ? letterAt(t, h.u, h.v, 1.4) : null;
      const word = at ? wordAt(t, at.i) : null;
      const bs = t && word ? boxes(t, word[0], word[1]) : [];
      const box = bs.length
        ? { x0: Math.min(...bs.map((q) => q.x0)), x1: Math.max(...bs.map((q) => q.x1)), y0: Math.min(...bs.map((q) => q.y0)), y1: Math.max(...bs.map((q) => q.y1)) }
        : { x0: h.u - 0.01, x1: h.u + 0.01, y0: h.v - 0.006, y1: h.v + 0.006 };
      this.handArrow = { box, quote: t && word ? logical(t.str.slice(word[0], word[1])) : '' };
      this.handPointer = true;
      this.pickingArrow = false;
      document.documentElement.classList.remove('spot-picking');
      const boxEl = $('note-point');
      if (boxEl) boxEl.checked = true;
      this.noteSheet.hidden = false;
      this.toast('Arrow set', 2200);
      return true;
    }
    if (!this.spotFor) return false;
    const hit = r.hitPage ? r.hitPage(x, y) : null;
    if (!hit || !hit.page) {
      this.toast('Tap on the page itself', 2200);
      return true;
    }
    // One tap. In "where I tap" the note goes exactly there; in "above the word I pick" the word under her finger is the
    // anchor and the writing stands in the whitespace over that word's line. There is no first-word/last-word step.
    if (this.handWhere !== 'free') {
      const note = { ...this.spotFor, page: hit.page, hand: true, handWhere: 'tap', handU: hit.u, handV: hit.v,
        handC: this.handC || this.spotFor.handC };
      delete note.handSel;
      delete note.handRef;
      delete note.handPointer;
      this.spotFor = null;
      r.spotPicking = false;
      document.documentElement.classList.remove('spot-picking');
      this.openNote(note);
      return true;
    }
    const page = hit.page;
    const t = r.text && r.text.words ? r.text.words(page) : null;
    const at = t ? letterAt(t, hit.u, hit.v, 1.2) : null;
    const word = at ? wordAt(t, at.i) || [at.i, at.i + 1] : null;
    if (word) {
      const a = word[0];
      const b = word[1];
      const bs = boxes(t, a, b);
      this.selStart = null;
      if (bs.length) {
        const box = {
          x0: Math.min(...bs.map((q) => q.x0)),
          x1: Math.max(...bs.map((q) => q.x1)),
          y0: Math.min(...bs.map((q) => q.y0)),
          y1: Math.max(...bs.map((q) => q.y1)),
        };
        const quote = logical(t.str.slice(a, b).replace(/\s+/g, ' ').trim());
        const lines = t.lines ? t.lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 })) : null;
        const note = { ...this.spotFor, page: hit.page, quote: quote || this.spotFor.quote, hand: true, handWhere: 'free',
          handU: hit.u, handV: hit.v, handC: this.handC || this.spotFor.handC, handPointer: true,
          handSel: { from: a, to: b, box, quote }, handLines: lines };
        this.spotFor = null;
        r.spotPicking = false;
        document.documentElement.classList.remove('spot-picking');
        this.openNote(note);
        return true;
      }
    }
    // (the colour and the pointer as they stand now: she may have picked them after choosing the spot)
    const note = { ...this.spotFor, page: hit.page, hand: true, handWhere: 'free', handU: hit.u, handV: hit.v, handC: this.handC || this.spotFor.handC, handPointer: this.handPointer == null ? true : this.handPointer };
    this.spotFor = null;
    r.spotPicking = false;
    this.openNote(note);
    return true;
  }

  /**
   * The T in the tray: a handwritten note. Nothing about its place is decided here - either she has a line picked, and
   * the note stands just above it, or her next tap on the page is where the writing starts, exactly there. The app never
   * puts a note somewhere of its own choosing.
   */
  marginNoteHere() {
    const r = this.app.reader;
    if (!r.isOpen || r.phase !== 'reading') {
      this.toast('Open a book first', 2200);
      return;
    }
    // what she writes from here is a note in a hand, in her ink and at her size (the sheet's own switches follow, so the
    // size and colour rows are there to use and the save takes the handwriting path)
    const handBox = $('note-hand');
    if (handBox && !handBox.checked) {
      handBox.checked = true;
      handBox.dispatchEvent(new Event('change'));
    }
    const page = r.pageHere();
    const picked = r.picked && r.picked.page === page && r.pickedText ? r.pickedText().trim() : '';
    if (picked) {
      // a line she has picked up: the note is anchored to it, standing in the whitespace just above it
      const wash = (r.picked.wash || []).filter((w) => w);
      const box = wash.length
        ? { x0: Math.min(...wash.map((w) => w.x0)), x1: Math.max(...wash.map((w) => w.x1)), y0: Math.min(...wash.map((w) => w.y0)), y1: Math.max(...wash.map((w) => w.y1)) }
        : null;
      const u = box ? clamp((box.x0 + box.x1) / 2, 0.02, 0.98) : 0.5;
      const v = box ? clamp(box.y0 - 0.015, 0.02, 0.98) : 0.3;
      const lines = r.text && r.text.words ? (r.text.words(page) || {}).lines : null;
      r.dropPicked && r.dropPicked();
      this.openNote({
        page,
        hand: true,
        handWhere: 'free',
        handU: u,
        handV: v,
        quote: picked,
        handPointer: true,
        ...(box ? { handSel: { from: 0, to: 0, box, quote: picked } } : {}),
        ...(lines ? { handLines: lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 })) } : {}),
      });
      return;
    }
    // a blank patch: her next tap is the place, and the sheet opens on that exact point
    this.handWhere = 'tap';
    this.editing = { page, hand: true, handWhere: 'tap' };
    this.pickSpot();
  }

  openNote(draft = {}) {
    const r0 = this.app.reader;
    // (everything the note already was comes with it: a snip keeps its rectangle, its picture and its place on the page.
    //  Built from a list of fields instead, the snip was dropped on the way in, and saving the note wrote it back without
    //  its rectangle - the snip disappeared the moment she wrote on it.)
    const d = {
      ...draft,
      id: draft.id,
      bookId: draft.bookId || (r0.isOpen ? r0.meta.id : null),
      page: draft.page ?? 1,
      quote: draft.quote || '',
      // (a snip used to be saved with a scissors as its words: it has none of its own, so it opens empty)
      text: draft.snip && String(draft.text || '').trim() === '✂️' ? '' : draft.text || '',
      u: draft.u,
      v: draft.v,
      madeAt: draft.madeAt,
      voiceId: draft.voiceId,
      voiceIds: draft.voiceIds,
      // (a note on a page is written on it: the sheet opens with the writing already chosen, so what she types is on the
      // page as well as in the list; unticking the box keeps it in the list alone)
      hand: draft.hand == null ? true : !!draft.hand,
      handSize: draft.handSize || 'm',
      handC: draft.handC,
      handWhere: draft.handWhere || 'tap',
      handU: draft.handU,
      handV: draft.handV,
      handSel: draft.handSel,
      handArrow: draft.handArrow,
      handLines: draft.handLines,
    };
    if (!d.bookId) {
      this.toast('Open a book first', 2200);
      return;
    }
    this.editing = d;
    // (no sheet: a note is edited where it stands, or in a slim bar when it is turned down the margin)
    return this.editInPlace(d);
    /* eslint-disable no-unreachable */
    const r = this.app.reader;
    const name = r.isOpen ? r.pageName(d.page) : String(d.page);
    $('note-title').textContent = d.id ? `Note · page ${name}` : `New note · page ${name}`;
    const q = $('note-quote');
    q.hidden = !d.quote;
    q.textContent = d.quote ? `“${d.quote}”` : '';
    // (a snip opens on the picture she took: that is what it is, and what she came to look at)
    const pic = $('note-pic');
    if (pic) {
      if (draft.snip && draft.img) {
        pic.src = draft.img;
        pic.hidden = false;
      } else {
        pic.hidden = true;
        pic.removeAttribute('src');
      }
    }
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
    // (in the margin, or not: and how large)
    const box = $('note-hand');
    if (box) {
      box.checked = !!d.hand;
      $('note-size').hidden = !d.hand;
      // (she writes where she taps, and the note stays there: no question about where it should go, and nothing that
      //  moves it afterwards. The old where-row is left in the markup, always hidden, so this is one line to undo.)
      $('note-where').hidden = true;
      this.handSize = d.handSize || 'm';
      this.handWhere = 'tap';
      this.handC = d.handC ? d.handC.slice() : this.handC || null;
      this.handPointer = d.id ? (d.handWhere === 'free' ? !!d.handPointer : null) : this.handPointer == null ? null : !!this.handPointer;
      if ($('note-ink')) {
        $('note-ink').hidden = !d.hand;
        const key = this.handC ? (INKS.find((i) => i[1].join() === this.handC.join()) || [])[0] : null;
        for (const x of $('note-ink').querySelectorAll('[data-ink]')) x.setAttribute('aria-pressed', String(!!key && x.dataset.ink === key));
      }
      if ($('note-point-row')) $('note-point-row').hidden = true;
      this.handArrow = d.handArrow || null;
      if ($('note-point')) $('note-point').checked = !!d.handArrow || !!this.handPointer;
      {
        const i = this.handSize === 'l' ? 2 : this.handSize === 'm' ? 1 : 0;
        const range = $('note-size-range');
        if (range) {
          range.value = String(i);
          range.setAttribute('aria-valuetext', i === 2 ? 'Large' : i === 1 ? 'Medium' : 'Small');
        }
        const said = $('note-size-said');
        if (said) said.textContent = i === 2 ? 'Large' : i === 1 ? 'Medium' : 'Small';
      }
      for (const x of $('note-where').querySelectorAll('[data-where]')) x.setAttribute('aria-pressed', String(x.dataset.where === this.handWhere));
    }
    $('note-del').hidden = !d.id;
    this.noteSheet.hidden = false;
    setTimeout(() => $('note-text').focus(), 80);
  }

  // ---------------------------------------------------------------- no sheet: the note, edited where it stands
  /** The field and the small bar, made once. */
  makeEditBox() {
    const box = document.createElement('div');
    box.id = 'note-edit';
    box.hidden = true;
    box.innerHTML = `
      <textarea id="ne-text" rows="2" placeholder="Write what you think…" dir="auto" autocomplete="off" autocapitalize="sentences" spellcheck="false"></textarea>
      <div id="ne-bar">
        <span class="ne-inks" role="group" aria-label="Ink colour"></span>
        <input type="range" id="ne-size" min="0" max="2" step="1" value="1" aria-label="How large">
        <button type="button" class="ne-b" data-ne="rec" aria-label="Record a voice note"></button>
        <button type="button" class="ne-b" data-ne="del" aria-label="Delete this note"></button>
        <button type="button" class="ne-b done" data-ne="done" aria-label="Done">Done</button>
      </div>`;
    document.body.appendChild(box);
    this.editBox = box;
    box.querySelector('[data-ne="rec"]').innerHTML = ICON.voice;
    box.querySelector('[data-ne="del"]').innerHTML = ICON.close;
    const inks = box.querySelector('.ne-inks');
    inks.innerHTML = INKS.map(([key, rgb, name]) => `<button type="button" class="ne-ink" data-ne-ink="${key}" aria-label="${name}" title="${name}" style="--ink:rgb(${rgb.join(',')})"></button>`).join('');
    inks.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ne-ink]');
      if (!b || !this.editing) return;
      const found = INKS.find((i) => i[0] === b.dataset.neInk);
      this.editing.handC = found ? found[1].slice() : null;
      for (const x of inks.querySelectorAll('[data-ne-ink]')) x.setAttribute('aria-pressed', String(x === b));
      this.relayEdit();
    });
    $('ne-size').addEventListener('input', () => {
      if (!this.editing) return;
      const i = Math.max(0, Math.min(2, Math.round(+$('ne-size').value || 0)));
      this.editing.handSize = i === 2 ? 'l' : i === 1 ? 'm' : 's';
      this.relayEdit();
    });
    $('ne-text').addEventListener('input', () => {
      if (!this.editing) return;
      this.editing.text = $('ne-text').value;
      // (the writing on the page keeps up with the field as she types and deletes - a short breath, not a wait for Done)
      clearTimeout(this.editT);
      this.editT = setTimeout(() => this.relayEdit(), 70);
    });
    $('ne-text').addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.finishEdit();
    });
    box.querySelector('#ne-bar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ne]');
      if (!b) return;
      if (b.dataset.ne === 'done') this.finishEdit();
      else if (b.dataset.ne === 'del') this.deleteEditingNote();
      else if (b.dataset.ne === 'rec') this.recordHere();
    });
    return box;
  }

  /** Opened on a note: inline over its own words, or in the slim bar when it is turned down a margin. */
  editInPlace(d) {
    const r = this.app.reader;
    if (!r || !r.isOpen || r.phase !== 'reading') {
      this.toast('Open a book first', 2200);
      this.editing = null;
      return;
    }
    const box = this.editBox || this.makeEditBox();
    const turned = d.handWhere === 'right' || d.handWhere === 'left';
    const inline = !turned && this.placeInline(d);
    box.dataset.mode = inline ? 'inline' : 'bar';
    // (a note opened from the list may stand on another page: go there, then set the field over it)
    if (!inline && !turned && d.page && r.pageHere() !== d.page) {
      r.goToPage(d.page);
      setTimeout(() => {
        if (this.editing !== d) return;
        box.dataset.mode = this.placeInline(d) ? 'inline' : 'bar';
        this.placeEditor();
      }, 700);
    }
    $('ne-text').value = d.text || '';
    const i = d.handSize === 'l' ? 2 : d.handSize === 's' ? 0 : 1;
    $('ne-size').value = String(i);
    const inks = box.querySelector('.ne-inks');
    for (const x of inks.querySelectorAll('[data-ne-ink]')) {
      const found = INKS.find((q) => q[0] === x.dataset.neInk);
      const same = found && d.handC && found[1].every((v, k) => v === d.handC[k]);
      x.setAttribute('aria-pressed', String(!!same));
    }
    box.querySelector('[data-ne="del"]').hidden = !d.id;
    box.hidden = false;
    this.placeEditor();
    setTimeout(() => {
      const t = $('ne-text');
      t.focus({ preventScroll: true });
      t.setSelectionRange(t.value.length, t.value.length);
    }, 60);
  }

  /** The field over the note's own block, if that block is on the screen now. */
  placeInline(d) {
    const r = this.app.reader;
    if (!r || !r.ink || !r.pagePx) return false;
    const list = (r.ink.hand && r.ink.hand.get(d.page)) || [];
    const st = list.find((x) => (x.note || '') === d.id);
    if (!st) return false;
    const b = hand.handBox(st, (r.meta && r.meta.aspect) || 0.72);
    const pts = [[b.u0, b.v0], [b.u0 + b.w, b.v0], [b.u0, b.v0 + b.h], [b.u0 + b.w, b.v0 + b.h]].map(([u, v]) => r.pagePx(d.page, u, v));
    if (pts.some((q) => !q)) return false;
    const x0 = Math.min(...pts.map((q) => q[0]));
    const x1 = Math.max(...pts.map((q) => q[0]));
    const y0 = Math.min(...pts.map((q) => q[1]));
    const y1 = Math.max(...pts.map((q) => q[1]));
    this.editAt = { x: x0 - 6, y: y0 - 6, w: Math.max(160, x1 - x0 + 12) };
    return true;
  }

  placeEditor() {
    const box = this.editBox;
    if (!box || box.hidden || !this.editing) return;
    // (it follows the note as the page moves; the last good spot is kept while its leaf is not lying there)
    if (box.dataset.mode === 'inline') this.placeInline(this.editing);
    if (box.dataset.mode === 'inline' && this.editAt) {
      const W = window.innerWidth;
      const H = window.innerHeight;
      // (never narrower than the bar it carries, and never off the screen: the field is set over the note, then pushed in)
      const w = Math.min(Math.max(this.editAt.w, 292), W - 16);
      box.style.left = `${Math.round(Math.max(8, Math.min(this.editAt.x, W - w - 8)))}px`;
      box.style.top = `${Math.round(Math.max(8, Math.min(this.editAt.y, H - 190)))}px`;
      box.style.width = `${Math.round(w)}px`;
      box.style.right = 'auto';
      box.style.bottom = 'auto';
    } else {
      box.style.left = '8px';
      box.style.right = '8px';
      box.style.width = 'auto';
      box.style.top = 'auto';
      box.style.bottom = 'calc(var(--b) + 10px)';
    }
  }

  /** What she typed, as the note it is: the writing on the page follows as she goes. */
  async relayEdit() {
    const d = this.editing;
    if (!d) return;
    const now = Date.now();
    const note = { ...d, id: d.id || newId(), text: ($('ne-text').value || '').trim(), madeAt: d.madeAt || now, changedAt: now };
    // (an emptied field is written too: the writing on the page goes as she deletes it, not when she taps Done)
    d.id = note.id;
    await store.putNote(note);
    this.forgetNotes();
    await this.syncHand();
    this.placeNoteDots();
    this.placeSnips();
  }

  /**
   * Done: it saves what is there and closes, and that is all it does. It used to delete a note whose words were empty,
   * which is every snip she opened to look at: Done took the snip with it. Only the Delete button deletes now.
   */
  async finishEdit() {
    const d = this.editing;
    if (!d) return this.closeNote();
    // (a recording still running is stopped and waited for, so Done never saves before the audio is in hand)
    if (this.rec) {
      this.stopRecording();
      await (this.recDone || Promise.resolve());
    }
    const text = ($('ne-text').value || '').trim();
    // (a snip is a thing in itself, whether or not it has words of its own; a new note with nothing in it is not kept)
    if (text || d.id) await this.relayEdit();
    this.closeNote();
  }

  closeNote() {
    this.editing = null;
    if (this.rec) this.stopRecording();
    this.releaseMic();
    clearTimeout(this.editT);
    if (this.editBox) this.editBox.hidden = true;
    this.spotFor = null;
    if (this.app.reader) this.app.reader.spotPicking = false;
    document.documentElement.classList.remove('spot-picking');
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
    // One tap on a word is already an anchor. If she wrote and saved without a second tap, the word she began with is the
    // note's own, so the writing lands beside it instead of falling back to a fixed place on the page.
    if (note.hand && !note.handSel && this.selStart && this.selStart.page === note.page) {
      const r = this.app.reader;
      const t = r && r.text && r.text.words ? r.text.words(note.page) : null;
      const bs = t ? boxes(t, this.selStart.a, this.selStart.b) : [];
      if (bs.length) {
        const box = {
          x0: Math.min(...bs.map((q) => q.x0)),
          x1: Math.max(...bs.map((q) => q.x1)),
          y0: Math.min(...bs.map((q) => q.y0)),
          y1: Math.max(...bs.map((q) => q.y1)),
        };
        note.handSel = { from: this.selStart.a, to: this.selStart.b, box, quote: logical(t.str.slice(this.selStart.a, this.selStart.b).replace(/\s+/g, ' ').trim()) };
        note.handLines = t.lines ? t.lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 })) : null;
        note.handU = this.selStart.u;
        note.handV = this.selStart.v;
        if (note.handWhere !== 'right' && note.handWhere !== 'left') note.handWhere = 'free';
        note.handPointer = true;
        if (!note.quote) note.quote = note.handSel.quote;
      }
      this.selStart = null;
    }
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
    // in the margin: where it stands, how large, and in which of her inks — worked out now, so it never moves under her
    const inMargin = $('note-hand') && $('note-hand').checked && !!text;
    if (inMargin) {
      const r = this.app.reader;
      const aspect = (r.meta && r.meta.aspect) || 0.72;
      const others = (await this.writtenNotes(note.bookId)).filter((o) => o.id !== note.id);
      note.hand = true;
      note.handSize = this.handSize || note.handSize || 'm';
      note.handC = (this.handC || note.handC || inkSettings.penColor().rgb).slice();
      note.handWhere = this.handWhere || note.handWhere || 'right';
      // (a sheet opened without a tap on the page — "Note on this page" — has no spot of its own: the writing stands in the
      // right margin, clear of the words, rather than across the middle of them)
      if (note.handWhere === 'tap' && note.handU == null) note.handWhere = 'right';
      if (this.handArrow && this.handArrow.box) note.handArrow = { box: { ...this.handArrow.box }, quote: this.handArrow.quote || '' };
      else delete note.handArrow;
      if (note.handWhere === 'tap') {
        // exactly where she tapped, kept as a fraction of the page, so it stays on the same words as she scrolls, turns the
        // page, or reads the same book on another screen; nothing moves it and nothing points from it
        note.handU = note.handU == null ? 0.5 : note.handU;
        note.handV = note.handV == null ? 0.5 : note.handV;
        delete note.handRef;
        delete note.handPointer;
        delete note.handSel;
        delete note.handLines;
      } else if (note.handWhere === 'free') {
        // (a spot she tapped: kept on the page, and clear of the printed words when they are known)
        let t = r.text && r.text.words ? r.text.words(note.page) : null;
        if (!t && r.text && r.text.words) {
          // (the page's words may not have been read yet: a moment, then fit around them if they come)
          t = await new Promise((ok) => {
            let done = false;
            r.text.words(note.page, (p) => {
              done = true;
              ok(p);
            });
            setTimeout(() => !done && ok(null), 1200);
          });
        }
        const fit = hand.fitFree({ ...note, handWhere: 'free' }, aspect, t && t.lines);
        note.handU = fit.u;
        note.handV = fit.v;
        // (the spot she tapped, and a pointer to it when the writing had to step aside for the printed words)
        const moved = fit.moved > 0.012;
        if (moved) note.handRef = { u: fit.tap.u, v: fit.tap.v };
        else delete note.handRef;
        // (what the sheet shows is what it gets: the box is the truth, and for a note that had to move it starts on)
        const box = $('note-point');
        const want = box ? box.checked : this.handPointer == null ? moved : !!this.handPointer;
        if (want && note.handRef) note.handPointer = true;
        else delete note.handPointer;
      } else {
        note.handU = note.handWhere === 'left' ? 1 - 0.972 : 0.972;
        note.handV = hand.handPlacement(others, note, aspect);
      }
    } else {
      // (kept as she chose it: a note whose box is unticked stays out of the page's writing, in the list alone)
      note.hand = false;
      delete note.handSize;
      delete note.handC;
      delete note.handV;
      delete note.handRef;
      delete note.handPointer;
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

  /** A few words with a way back: Undo sits in the same strip the app's messages use, and the message stays while it can
   *  still be taken. */
  undoToast(msg, run, ms = 5000) {
    const t = document.getElementById('toast');
    this.toast(msg, ms);
    if (!t) return;
    t.querySelector('.undo-btn')?.remove();
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn undo-btn';
    b.textContent = 'Undo';
    b.addEventListener('click', () => {
      b.remove();
      t.classList.remove('offer');
      run();
    });
    t.append(b);
    t.classList.add('offer');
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
    this.placeSnips();
    this.syncHand();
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

  /**
   * Her margin notes, drawn into the page's own ink (ink.js, hand.js): the same note, the same writing, whether the page
   * is on the screen, in a screenshot or in the PDF she shares. Called when the book opens and whenever a note changes.
   */
  /** Where her fingers left a note, and how big they made it: kept on the page as she set it, and saved. */
  async notePosed(id, pose) {
    const r = this.app.reader;
    if (!id || !r || !r.meta) return;
    const list = await this.writtenNotes(r.meta.id).catch(() => []);
    const note = list.find((n) => n.id === id);
    if (!note || !pose) return;
    note.hand = true;
    if (note.handWhere !== 'tap') note.handWhere = 'tap';
    note.handU = Math.max(0.006, Math.min(0.994, pose.u));
    note.handV = Math.max(0.006, Math.min(0.994, pose.v));
    if (typeof pose.w === 'number') note.handW = Math.max(0.008, Math.min(0.09, pose.w));
    if (typeof pose.rot === 'number') {
      // (kept within a half turn either way: a note stood on its head reads upside down)
      let rot = pose.rot % (Math.PI * 2);
      if (rot > Math.PI) rot -= Math.PI * 2;
      if (rot < -Math.PI) rot += Math.PI * 2;
      if (Math.abs(rot) < 0.02) delete note.handRot; else note.handRot = rot;
    }
    delete note.handRef;
    delete note.handPointer;
    try {
      await store.putNote(note);
    } catch {
      this.toast('No room left on this device: the note could not be saved.', 6000);
      return;
    }
    this.forgetNotes();
    this.afterNotesChanged(note.page);
  }

  // ---------------------------------------------------------------- a note picked out on the page
  /** A note written in a hand, pressed on the page: the frame is set round it, to carry it by or delete it from. */
  selectHandNote(stroke, page) {
    this.pickedNote = { kind: 'hand', id: (stroke && stroke.note) || '', page };
    this.placeNoteFrame();
  }

  /** The arrow, or the words she placed, pressed on the page: the same frame round them. */
  selectMarks(page, strokes) {
    if (!strokes || !strokes.length) return;
    this.pickedNote = { kind: 'ink', page, strokes: strokes.slice() };
    this.placeNoteFrame();
  }

  /** Nothing picked out any more. */
  clearHandNote() {
    if (!this.pickedNote) return;
    this.pickedNote = null;
    if (this.noteFrame) this.noteFrame.hidden = true;
  }

  /** Round what she picked out, as the page shows it now. */
  placeNoteFrame() {
    const f = this.noteFrame;
    if (!f) return;
    const r = this.app.reader;
    const pick = this.pickedNote;
    if (!pick || !r || !r.isOpen || r.phase !== 'reading' || !r.pagePx || !r.ink) {
      f.hidden = true;
      return;
    }
    let box = null;
    if (pick.kind === 'hand') {
      const list = (r.ink.hand && r.ink.hand.get(pick.page)) || [];
      const s = list.find((x) => (x.note || '') === pick.id);
      if (!s) {
        f.hidden = true;
        this.pickedNote = null;
        return;
      }
      // (the box the writing actually covers, worked out the same way it is drawn, so the frame encloses it)
      const b = hand.handBox(s, (r.meta && r.meta.aspect) || 0.72);
      box = { u0: b.u0, v0: b.v0, w: b.w, h: b.h };
    } else {
      // (the arrow and the words she placed: the frame goes round the whole of what she drew, not one stroke of it)
      let u0 = Infinity;
      let v0 = Infinity;
      let u1 = -Infinity;
      let v1 = -Infinity;
      for (const s of pick.strokes) {
        const pts = s.pts || [];
        for (let i = 0; i + 1 < pts.length; i += 2) {
          u0 = Math.min(u0, pts[i]);
          u1 = Math.max(u1, pts[i]);
          v0 = Math.min(v0, pts[i + 1]);
          v1 = Math.max(v1, pts[i + 1]);
        }
        if (s.txt && typeof s.txt.x === 'number') {
          u0 = Math.min(u0, s.txt.x);
          v0 = Math.min(v0, s.txt.y);
          u1 = Math.max(u1, s.txt.x + (s.txt.wide || 0));
          v1 = Math.max(v1, s.txt.y);
        }
      }
      if (!Number.isFinite(u0)) {
        f.hidden = true;
        return;
      }
      box = { u0: u0 - 0.008, v0: v0 - 0.008, w: u1 - u0 + 0.016, h: v1 - v0 + 0.016 };
    }
    const { u0, v0, w, h } = box;
    const pts = [[u0, v0], [u0 + w, v0], [u0, v0 + h], [u0 + w, v0 + h]].map(([u, v]) => r.pagePx(pick.page, u, v));
    if (pts.some((q) => !q)) {
      f.hidden = true;
      return;
    }
    const x0 = Math.min(...pts.map((q) => q[0]));
    const x1 = Math.max(...pts.map((q) => q[0]));
    const y0 = Math.min(...pts.map((q) => q[1]));
    const y1 = Math.max(...pts.map((q) => q[1]));
    const pad = 5;
    f.hidden = false;
    f.style.left = `${Math.round(x0 - pad)}px`;
    f.style.top = `${Math.round(y0 - pad)}px`;
    f.style.width = `${Math.round(Math.max(18, x1 - x0 + pad * 2))}px`;
    f.style.height = `${Math.round(Math.max(18, y1 - y0 + pad * 2))}px`;
    // (the button hangs clear of the writing, above the frame; with no room above, under it)
    f.classList.toggle('below', y0 - 40 < 8);
    f.classList.toggle('in', x1 + 17 > window.innerWidth);
  }

  /** What the frame holds goes: a note's writing and the recordings it carried, or the arrow she drew. */
  /** Delete from the bar under the note she is editing. */
  async deleteEditingNote() {
    const d = this.editing;
    if (!d || !d.id) return this.closeNote();
    const r = this.app.reader;
    const before = r && r.meta ? await this.writtenNotes(r.meta.id) : [];
    const gone = before.find((n) => n.id === d.id);
    await store.deleteNote(d.id);
    for (const v of voiceIdsOf(gone)) await store.deleteVoice(v).catch(() => {});
    this.forgetNotes();
    this.closeNote();
    this.afterNotesChanged(d.page);
    this.toast('Note deleted', 1600);
  }

  async deleteSelectedNote() {
    const pick = this.pickedNote;
    const r = this.app.reader;
    if (!pick || !r || !r.meta) return;
    this.clearHandNote();
    if (pick.kind === 'ink') {
      if (r.ink && pick.strokes.length) r.ink.swapStrokes(pick.page, pick.strokes, null);
      this.toast('Deleted', 1600);
      return;
    }
    const id = pick.id;
    if (!id) return;
    const page = pick.page;
    const before = await this.writtenNotes(r.meta.id);
    const gone = before.find((n) => n.id === id);
    await store.deleteNote(id);
    for (const v of voiceIdsOf(gone)) await store.deleteVoice(v).catch(() => {});
    // (the list it was in is read again, and the page's own writing with it)
    this.forgetNotes();
    this.afterNotesChanged(page);
    this.toast('Note deleted', 1600);
  }

  async syncHand() {
    const r = this.app.reader;
    if (!r || !r.isOpen || !r.meta || !r.ink) return;
    const list = await this.writtenNotes(r.meta.id);
    await hand.ready().catch(() => {});
    // a note that points at selected words carries the page's lines with it, so the writing can be kept off the words
    // beside it: the same lines the highlighter follows, read from the page's own text layer
    for (const n of list) {
      if (!n || (!n.handSel && !n.handArrow) || !r.text || !r.text.words) continue;
      try {
        const t = r.text.words(n.page);
        if (t && t.lines && t.lines.length) n.handLines = t.lines.map((l) => ({ x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1 }));
      } catch {}
    }
    if (!r.isOpen || !r.ink) return;
    r.ink.setHand(hand.handStrokes(list, (r.meta && r.meta.aspect) || 0.72));
    // (a note carried or shaped by her fingers tells us where it landed, once, when she lets go)
    r.ink.onNotePosed = (id, pose) => this.notePosed(id, pose);
    // the page's words may not have been read yet when the book opens: lay the notes again once they are, so an arrow is
    // routed round the text rather than drawn straight through it
    const wants = list.some((n) => n && (n.handSel || n.handArrow) && !n.handLines);
    if (wants && r.text && r.text.words && (this._relay = (this._relay || 0) + 1) < 8) {
      clearTimeout(this._relayT);
      this._relayT = setTimeout(() => this.syncHand().catch(() => {}), 1500);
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
      // (in the margin beside the line it belongs to: never over the words; a note that is written in the margin keeps
      //  its own mark at the page's edge, clear of the writing)
      // (a note written in the margin is its own mark on the page: the writing is there to be seen, and a second mark
      //  over it would only cover it. It is still in the notes tab, one tap from its page.)
      if (n.hand) return;
      // (a snip draws its own box round the part of the page it took: that box is its mark)
      if (n.snip) return;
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

  /**
   * A snip's four corners as the screen shows them, and the one place the two ways of saying where a spot on a page is
   * meet: a snip keeps y from the top of the page (y0 is its upper edge), while pagePx takes v from the foot of it. Miss
   * that and a box drawn low on the page is drawn high on it, which is exactly what she saw.
   */
  snipScreen(r, n) {
    const { x0, y0, x1, y1 } = n.snip;
    return [[x0, 1 - y0], [x1, 1 - y0], [x0, 1 - y1], [x1, 1 - y1]].map(([u, v]) => r.pagePx(n.page, u, v));
  }

  /** Every snip on the pages in view, as a thin bordered box round the part of the page it took. The box is the mark:
   *  pressing it offers the three things she asked for, and nothing else. */
  async placeSnips() {
    if (this.snipFrame && !this.snipFrame.hidden) this.drawSnipFrame();
    const box = this.snipBoxes;
    if (!box) return;
    const r = this.app.reader;
    if (!r.isOpen || r.phase !== 'reading' || !r.meta) {
      box.hidden = true;
      return;
    }
    const list = (await this.writtenNotes(r.meta.id)).filter((n) => n && n.snip && n.snip.x1 > n.snip.x0);
    if (!r.isOpen || !r.meta) return;
    const pages = r.solo ? [r.pageHere()] : Object.values(r.spreadPages()).filter(Boolean);
    const here = list.filter((n) => pages.includes(n.page));
    if (!here.length) {
      box.hidden = true;
      box.textContent = '';
      box.dataset.key = '';
      return;
    }
    box.hidden = false;
    const key = `${r.meta.id}|${pages.join(',')}|${here.map((n) => n.id + (n.img ? 'p' : '') + n.snip.x0.toFixed(3) + n.snip.y0.toFixed(3)).join('.')}|${r.zoom.toFixed(3)}|${r.pan.x.toFixed(2)},${r.pan.y.toFixed(2)}|${r.side}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    const parts = [];
    here.forEach((n, i) => {
      const pts = this.snipScreen(r, n);
      if (pts.some((q) => !q)) return;
      const ax = Math.min(...pts.map((q) => q[0]));
      const ay = Math.min(...pts.map((q) => q[1]));
      const bx = Math.max(...pts.map((q) => q[0]));
      const by = Math.max(...pts.map((q) => q[1]));
      if (bx - ax < 8 || by - ay < 8) return;
      // (at rest a snip is its box on the page: the picture of the crop is a flat, white-backed render of the printed
      //  page, which laid over the paper shows as a white hole with the words twice - so it is shown when she picks the
      //  snip, inside its frame, and not before)
      parts.push(`<button type="button" class="snip-box" data-snip="${i}" style="left:${Math.round(ax)}px;top:${Math.round(ay)}px;width:${Math.round(bx - ax)}px;height:${Math.round(by - ay)}px" aria-label="${esc(`A snip on page ${r.pageName(n.page)}`)}"></button>`);
    });
    box.innerHTML = parts.join('');
    for (const b of box.querySelectorAll('[data-snip]')) b.addEventListener('click', () => this.openSnipFrame(here[+b.dataset.snip]));
  }

  /** A snip, picked: its own frame on the page with handles to stretch or shrink it against the book, and two small
   *  buttons under it — edit and delete. Nothing else comes up, and the book stays where it was. */
  openSnipFrame(n) {
    const r = this.app.reader;
    if (!n || !r || !r.meta) return;
    this.snipPicked = n;
    let f = this.snipFrame;
    if (!f) {
      f = document.createElement('div');
      f.id = 'snip-frame';
      f.hidden = true;
      // (what she asked for on a snip: Delete, and a note of its own. Share stays. The picture, when it is missing, is a
      //  small thing under the frame and not one of the three.)
      f.innerHTML = `
        <span class="sf-h" data-h="nw"></span><span class="sf-h" data-h="ne"></span>
        <span class="sf-h" data-h="sw"></span><span class="sf-h" data-h="se"></span>
        <button type="button" class="sf-note" data-snip-do="note" hidden></button>
        <div class="sf-btns">
          <button type="button" class="sf-b" data-snip-do="del">Delete</button>
          <button type="button" class="sf-b" data-snip-do="note">Add a note</button>
          <button type="button" class="sf-b" data-snip-do="share">Share</button>
        </div>
        <button type="button" class="sf-pic-b" data-snip-do="pic" hidden>Make the picture</button>`;
      document.body.appendChild(f);
      this.snipFrame = f;
      f.addEventListener('click', (e) => {
        const b = e.target.closest('[data-snip-do]');
        if (!b) return;
        const picked = this.snipPicked;
        this.hideSnipFrame();
        this.snipAction(b.dataset.snipDo, picked);
      });
      for (const h of f.querySelectorAll('.sf-h')) {
        h.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.dragSnipHandle(h.dataset.h, e);
        });
      }
    }
    f.querySelector('[data-snip-do="pic"]').hidden = !!n.img;
    // (the note it carries, said on the frame itself: what she wrote belongs to the snip, and is read with it)
    const caption = f.querySelector('.sf-note');
    const words = String(n.text || '').trim();
    caption.textContent = words || (n.title || '').trim();
    caption.hidden = !caption.textContent;
    const noteBtn = f.querySelector('.sf-btns [data-snip-do="note"]');
    if (noteBtn) noteBtn.textContent = words || n.title ? 'The note' : 'Add a note';
    f.hidden = false;
    // (nothing is drawn on the page: the frame is an outline she sees the page through, so colour, light and sharpness are
    //  the page's own - no card, no placeholder, and no swap to wait for. The picture is still cut, for Share and the note.)
    const share = f.querySelector('[data-snip-do="share"]');
    share.disabled = !n.img;
    // (the scissors' own announcement would float over the words the frame is round: while a snip is picked it says nothing)
    const said = document.getElementById('tool-name');
    if (said) {
      said.textContent = '';
      said.style.visibility = 'hidden';
    }
    this.drawSnipFrame();
    (async () => {
      const before = n.img;
      await window.folio.snip?.pictureFor?.(n, true);
      if (this.snipPicked !== n) return;
      share.disabled = !n.img;
      if (n.img && n.img !== before) this.drawSnipFrame();
    })();
  }

  drawSnipFrame() {
    const f = this.snipFrame;
    const n = this.snipPicked;
    const r = this.app.reader;
    if (!f || !n || !r || !r.pagePx) return;
    const pts = this.snipScreen(r, n);
    if (pts.some((q) => !q)) {
      f.hidden = true;
      return;
    }
    const ax = Math.min(...pts.map((q) => q[0]));
    const ay = Math.min(...pts.map((q) => q[1]));
    const bx = Math.max(...pts.map((q) => q[0]));
    const by = Math.max(...pts.map((q) => q[1]));
    f.style.left = `${Math.round(ax)}px`;
    f.style.top = `${Math.round(ay)}px`;
    f.style.width = `${Math.round(Math.max(16, bx - ax))}px`;
    f.style.height = `${Math.round(Math.max(16, by - ay))}px`;
    // (the two buttons hang clear of the snip: under it, or above it when there is no room below)
    f.classList.toggle('below', by + 52 > window.innerHeight);
    f.classList.toggle('in', bx + 96 > window.innerWidth);
  }

  /** A handle, dragged: the snip's own corners move on the page, and the picture is cut again when she lets go. */
  dragSnipHandle(which, e) {
    const r = this.app.reader;
    const n = this.snipPicked;
    if (!r || !n) return;
    const move = (ev) => {
      const uv = r.spotOn ? r.spotOn(n.page, ev.clientX, ev.clientY) : null;
      if (!uv) return;
      const [u, v] = uv;
      const y = 1 - clamp(v, 0, 1); // (v from the foot of the page, y from its top: the same inverse as snipScreen)
      const s = { ...n.snip };
      if (which.includes('w')) s.x0 = Math.min(clamp(u, 0, 1), s.x1 - 0.02);
      if (which.includes('e')) s.x1 = Math.max(clamp(u, 0, 1), s.x0 + 0.02);
      if (which.includes('n')) s.y0 = Math.min(y, s.y1 - 0.02);
      if (which.includes('s')) s.y1 = Math.max(y, s.y0 + 0.02);
      n.snip = s;
      this.drawSnipFrame();
      if (this.snipBoxes) this.snipBoxes.dataset.key = ''; // (the border follows the handles, not the old corners)
      this.placeSnips();
    };
    const up = async () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      try {
        await store.putNote({ ...n, snip: n.snip, changedAt: Date.now() });
      } catch {}
      this.forgetNotes();
      window.folio.snip?.pictureFor?.(n, true);
      this.afterNotesChanged(n.page);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }

  hideSnipFrame() {
    const said = document.getElementById('tool-name');
    if (said) said.style.visibility = '';
    if (this.snipFrame) this.snipFrame.hidden = true;
    this.snipPicked = null;
  }

  /** What a press on a snip's box offers: delete it, add a note to it, or edit it. */
  openSnipMenu(n) {
    const menu = this.snipMenu;
    if (!menu || !n) return;
    const r = this.app.reader;
    this.snipPicked = n;
    // (the three things she asked for; and, only when the picture never came, a way to ask for it again)
    menu.innerHTML = `
      <button type="button" data-snip-do="note">Add a note</button>
      <button type="button" data-snip-do="edit">Edit</button>
      ${n.img ? '' : '<button type="button" data-snip-do="pic">Make the picture</button>'}
      <button type="button" data-snip-do="del">Delete</button>`;
    menu.hidden = false;
    const at = r && r.pagePx ? r.pagePx(n.page, (n.snip.x0 + n.snip.x1) / 2, 1 - (n.snip.y0 + n.snip.y1) / 2) : null;
    const W = window.innerWidth;
    const H = window.innerHeight;
    menu.style.left = `${Math.round(clamp((at ? at[0] : W / 2) - 60, 8, W - 148))}px`;
    menu.style.top = `${Math.round(clamp((at ? at[1] : H / 2) + 14, 8, H - 150))}px`;
    const shut = (e) => {
      if (e && e.target && menu.contains(e.target)) return;
      menu.hidden = true;
      document.removeEventListener('pointerdown', shut, true);
    };
    setTimeout(() => document.addEventListener('pointerdown', shut, true), 0);
    menu.onclick = (e) => {
      const b = e.target.closest('[data-snip-do]');
      if (!b) return;
      shut();
      this.snipAction(b.dataset.snipDo, n);
    };
  }

  /** One of the three: the note's own words, or the snip going. */
  async snipAction(what, n) {
    const r = this.app.reader;
    if (!n || !r || !r.meta) return;
    if (what === 'pic') {
      window.folio.snip?.pictureFor?.(n, true);
      return;
    }
    if (what === 'share') {
      // (the same way the app shares a mark: the system sheet with the picture, and a download where there is none)
      if (!n.img) {
        this.toast('Its picture is not ready yet.', 2600);
        return;
      }
      const blob = await fetch(n.img).then((res) => res.blob()).catch(() => null);
      if (!blob) {
        this.toast('The picture of it could not be made.', 3200);
        return;
      }
      const title = (r.meta && r.meta.title) || 'Folio';
      const name = `${title} — page ${r.pageName(n.page)}.jpg`.replace(/[\\/:*?"<>|]/g, '-');
      const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: name });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return; // (she closed the sheet)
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
      this.toast('Picture saved.', 3200);
      return;
    }
    if (what === 'del') {
      // (kept before it goes, so Undo can put it back exactly as it was: the rectangle, the picture and the words)
      const kept = { ...n };
      const voices = voiceIdsOf(n);
      await store.deleteNote(n.id);
      for (const v of voices) await store.deleteVoice(v).catch(() => {});
      this.forgetNotes();
      this.afterNotesChanged(n.page);
      this.undoToast('Snip deleted', async () => {
        await store.putNote(kept);
        this.forgetNotes();
        this.afterNotesChanged(kept.page);
        this.toast('Snip back', 1600);
      });
      return;
    }
    // (a note about the snip, or the snip's own words: the same sheet, opened on what is there)
    this.openNote(n);
    if (what === 'note') {
      const t = $('note-text');
      if (t) setTimeout(() => { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }, 60);
    }
  }

  /** The written notes of a book, as rows in the Notes tab (ui-book.js puts them above the highlights). */
  async writtenRows(bookId) {
    const list = await this.writtenNotes(bookId);
    const r = this.app.reader;
    if (!list.length) return { html: '', count: 0 };
    let day = null;
    const rows = list
      .map((n) => {
        const key = n.madeAt ? new Date(n.madeAt).toDateString() : null;
        const head = key && key !== day ? `<li class="day-head"><span>${esc(daySaid(n.madeAt))}</span></li>` : '';
        if (key) day = key;
        return (
          head +
          `<li class="written${n.snip ? ' snip' : ''}"><button type="button" class="w" data-note-open="${esc(n.id)}">
            ${n.snip && n.img ? `<img class="snip-img" src="${esc(n.img)}" alt="" draggable="false">` : ''}
            ${n.snip && n.title ? `<b class="snip-title" dir="auto">${esc(n.title)}</b>` : ''}
            ${n.quote ? `<q dir="auto">${esc(n.quote.length > 160 ? n.quote.slice(0, 157) + '…' : n.quote)}</q>` : ''}
            <span class="t" dir="auto">${n.hand ? ICON.mark + ' ' : ''}${voiceIdsOf(n).length ? ICON.voice + ' ' : ''}${esc(n.snip && String(n.text || '').trim() === '✂️' ? '' : n.text)}</span>
            <span class="n">${esc(r.isOpen ? r.pageName(n.page) : n.page)}</span><span class="when">${whenMade(n.madeAt)}</span></button></li>`
        );
      })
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
          // (her note is at a spot, not just a page: ring the spot once the page is there, so she lands on the words)
          const u = note.handU ?? note.u;
          const v = note.handV ?? note.v;
          if (u != null && v != null) setTimeout(() => this.app.ui.flashSpot(note.page, u, v), 600);
          return;
        }
        this.openNote(note);
      });
    }
  }
}
