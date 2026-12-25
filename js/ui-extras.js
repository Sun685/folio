// What you can do with a passage or a page besides marking it: translate it here, over the page, and stay where you are
// (the iPhone's own Translate is kept as the fallback for when there is no connection), take the page as a picture and
// get its words, and share the book with the notes that are in it.
import { ICON, nameIt } from './icons.js';
import { $, esc } from './ui-common.js';
import { pagePicture, pageWords } from './capture.js';
import { LANGS, canHandOff, handOff, onlineTranslate, remembered, remember } from './translate.js';
import { clamp } from './anim.js';
import * as store from './store.js';

export class ExtraUI {
  initExtras() {
    $('rb-more').addEventListener('click', () => {
      if (this.pop('rb-menu')) this.syncExtrasMenu();
      this.placePop();
    });
    const on = (id, fn) =>
      $(id).addEventListener('click', () => {
        this.closePopovers();
        fn();
      });
    on('menu-note', () => this.noteOnPage());
    on('menu-notes', () => this.openBook('notes'));
    on('menu-translate', () => this.openTranslate());
    on('menu-shot', () => this.openShot());
    on('menu-share', () => this.app.reader.isOpen && this.app.exportBook(this.app.reader.meta));
    this.buildTranslateSheet();
    this.buildShotSheet();
  }

  syncExtrasMenu() {
    const r = this.app.reader;
    $('menu-translate').disabled = !r.isOpen;
    $('menu-shot').disabled = !r.isOpen;
    $('menu-share').disabled = !r.isOpen;
    $('menu-note').disabled = !r.isOpen;
  }

  // ------------------------------------------------------------------ the sheets
  buildTranslateSheet() {
    const el = document.createElement('div');
    el.className = 'pop';
    el.id = 'tr-pop';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Translate');
    el.innerHTML = `
      <div class="tr-head">
        <h2>Translate</h2>
        <button type="button" class="ib tr-close" id="tr-close" aria-label="Close"></button>
      </div>
      <p class="tr-src" id="tr-src" dir="auto"></p>
      <div class="tr-row">
        <label for="tr-lang">Into</label>
        <select id="tr-lang" aria-label="Translate into"></select>
        <span class="grow"></span>
        <button type="button" class="btn primary" id="tr-go">Translate</button>
      </div>
      <p class="tr-out" id="tr-out" dir="auto" hidden></p>
      <div class="tr-foot" id="tr-out-foot" hidden>
        <button type="button" class="btn ghost" id="tr-copy-out">Copy it</button>
      </div>
      <p class="tr-hint" id="tr-state" hidden></p>
      <div class="tr-fallback" id="tr-fallback">
        <p class="tr-hint" id="tr-fallback-hint"></p>
        <button type="button" class="btn" id="tr-copy-src">Copy the sentence</button>
        <button type="button" class="btn" id="tr-send">Send to Translate</button>
      </div>`;
    document.body.appendChild(el);
    this.trSheet = el;
    $('tr-close').innerHTML = ICON.close;
    $('tr-lang').innerHTML = LANGS.map((l) => `<option value="${l.k}">${l.name}</option>`).join('');
    $('tr-close').addEventListener('click', () => this.closeTranslate());
    $('tr-lang').addEventListener('change', () => {
      this.keepTranslateTarget($('tr-lang').value);
      if (this.trText) this.translateHere();
    });
    $('tr-copy-out').addEventListener('click', () => this.copy($('tr-out').textContent));
    $('tr-go').addEventListener('click', () => this.translateHere());
    $('tr-send').addEventListener('click', () => this.sendToTranslate());
    $('tr-copy-src').addEventListener('click', () => this.copySentence());
    // A connection can come or go while it is open: keep what it says true.
    const watch = () => this.trSheet && !this.trSheet.hidden && this.syncTranslate();
    window.addEventListener('online', watch);
    window.addEventListener('offline', watch);
  }

  /** The language asked for last time, kept for the next passage. */
  translateTarget() {
    try {
      const k = localStorage.getItem('folio.translateTo');
      if (k && LANGS.some((l) => l.k === k)) return k;
    } catch {}
    return LANGS[0].k;
  }

  keepTranslateTarget(k) {
    try {
      localStorage.setItem('folio.translateTo', k);
    } catch {}
  }

  openTranslate(text = null) {
    const r = this.app.reader;
    const passage = (text || (r.picked ? r.pickedText() : '') || '').trim();
    if (!passage) {
      this.toast('Hold a word to pick a passage first', 2600);
      return;
    }
    const box = r.picked ? r.pickedBox() : null; // (where she picked, before the picking goes)
    if (r.picked) r.dropPicked();
    this.trText = passage;
    $('tr-src').textContent = passage.length > 240 ? passage.slice(0, 240) + '…' : passage;
    $('tr-lang').value = this.translateTarget();
    $('tr-out').textContent = '';
    $('tr-out').hidden = true;
    $('tr-out-foot').hidden = true;
    this.sayTranslate(null);
    this.trSheet.hidden = false;
    this.trBox = box;
    this.placeTranslate();
    this.syncTranslate();
    // The translation is the point of it, so it starts on its own; the passage is already in hand.
    this.translateHere();
  }

  /** Over the words she picked, or under them where there is no room; never over the passage itself. */
  placeTranslate() {
    const el = this.trSheet;
    if (!el || el.hidden) return;
    const box = this.trBox;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const above = box ? box.t > h + 24 : true;
    const y = box ? (above ? box.t - h - 12 : box.b + 12) : (H - h) / 2;
    const cx = box ? (box.l + box.r) / 2 : W / 2;
    el.style.left = `${Math.round(clamp(cx - w / 2, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = `${Math.round(clamp(y, 64, H - h - 12))}px`;
    el.style.bottom = 'auto';
    el.style.setProperty('--from', above ? '8px' : '-8px');
  }

  closeTranslate() {
    if (this.trSheet) this.trSheet.hidden = true;
  }

  /** What can be done here now, and what to offer instead when it cannot be done at all. */
  syncTranslate() {
    const off = !navigator.onLine;
    const can = canHandOff();
    $('tr-go').disabled = off;
    const fb = $('tr-fallback');
    const send = $('tr-send');
    const hint = $('tr-fallback-hint');
    // With a connection and no share sheet the in-app route is all there is, so the block would be noise;
    // offline it is the only way out and always shows, whether or not this device can hand the words off.
    fb.hidden = !(off || can);
    if (can) {
      hint.innerHTML = off
        ? 'This is the offline route, not a failure: the share sheet carries the sentence to Translate, which works on the device with no connection.'
        : 'No connection, or it did not come through? Send it to Translate: it works offline once the language is downloaded. iOS opens Translate outside this page — one tap out, one tap back.';
      send.hidden = false;
      send.classList.toggle('primary', off); // (offline it is the way through, not the fallback)
    } else {
      hint.innerHTML = off
        ? 'No connection, so this cannot work now, and this device has no share sheet to hand the sentence to. <b>Copy the sentence</b> and paste it into Translate on your phone.'
        : 'This device has no share sheet to hand the sentence to. <b>Copy the sentence</b> and paste it into Translate.';
      send.hidden = true;
    }
  }

  /** Put the sentence on the clipboard; quiet when it is the automatic attempt on opening with no connection. */
  async copySentence(quiet = false) {
    try {
      await navigator.clipboard.writeText(this.trText);
      if (!quiet) this.toast('Copied — paste it into Translate', 2600);
      return true;
    } catch {
      if (!quiet) this.toast('Could not copy', 2400);
      return false;
    }
  }

  sayTranslate(msg) {
    const el = $('tr-state');
    if (!el) return;
    el.hidden = !msg;
    el.textContent = msg || '';
  }

  /** The translation itself, over the page she is reading. */
  async translateHere() {
    const to = $('tr-lang').value;
    const out = $('tr-out');
    const foot = $('tr-out-foot');
    const btn = $('tr-go');
    if (!navigator.onLine) {
      // No connection: the way out is the share sheet, which carries the sentence to the iPhone's own Translate (or a
      // Shortcut using it), and that works on the device with no connection. The clipboard is the second way out.
      this.sayTranslate(
        'No connection, so it cannot be translated here. Send the sentence to Translate instead — it runs on the device and works offline once its language is downloaded. iOS opens it outside this page: one tap out, one tap back.',
      );
      this.syncTranslate();
      this.placeTranslate();
      return;
    }
    const kept = remembered(this.trText, to);
    if (kept) {
      out.textContent = kept;
      out.dir = to === 'ar' ? 'rtl' : 'auto';
      out.hidden = false;
      foot.hidden = false;
      this.sayTranslate(null);
      this.placeTranslate();
      return;
    }
    const asked = this.trText; // (a slower answer for an older passage is dropped)
    btn.disabled = true;
    btn.textContent = 'Translating…';
    this.sayTranslate(null);
    out.hidden = true;
    foot.hidden = true;
    try {
      const r = await onlineTranslate(this.trText, to);
      if (asked !== this.trText) return;
      remember(asked, to, r);
      out.textContent = r;
      out.dir = to === 'ar' ? 'rtl' : 'auto';
      out.hidden = false;
      foot.hidden = false;
      this.placeTranslate();
    } catch (err) {
      if (asked !== this.trText) return;
      this.sayTranslate('The translation did not come through. Try again, or send the passage to Translate below.');
      this.syncTranslate();
      $('tr-fallback').classList.add('urgent'); // (the way out has to be visible when the way here failed)
      this.placeTranslate();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Translate';
    }
  }

  async sendToTranslate() {
    const res = await handOff(this.trText);
    if (res === 'shared') this.closeTranslate();
    else if (res === 'unavailable') {
      this.copy(this.trText);
      this.toast('No share sheet here: the passage is copied — paste it into Translate', 4200);
    }
  }

  buildShotSheet() {
    const el = document.createElement('div');
    el.className = 'sheet';
    el.id = 'shot-sheet';
    el.hidden = true;
    el.innerHTML = `
      <div class="sheet-in" role="dialog" aria-modal="true" aria-label="The page as a picture">
        <div class="sheet-head"><h2 id="shot-title">The page as a picture</h2><button type="button" class="ib" id="shot-close" aria-label="Close"></button></div>
        <div class="shot-view"><img id="shot-img" alt="The page, as a picture"></div>
        <div class="sheet-foot">
          <button type="button" class="btn primary" id="shot-share">Share the picture</button>
          <button type="button" class="btn ghost" id="shot-save">Save it</button>
        </div>
        <div class="sheet-foot">
          <button type="button" class="btn ghost wide" id="shot-text">Copy this page’s words</button>
        </div>
        <p class="sheet-hint">To read the words off a picture: save it to Photos, then open it there and tap the text — iOS <b>Live Text</b> picks it up (English and most Latin, Greek and Cyrillic scripts; <b>not Arabic</b>). For an Arabic page, <b>Copy this page’s words</b> is the exact route when the book has a text layer.</p>
      </div>`;
    document.body.appendChild(el);
    this.shotSheet = el;
    $('shot-close').innerHTML = ICON.close;
    $('shot-close').addEventListener('click', () => this.closeShot());
    el.addEventListener('click', (e) => {
      if (e.target === el) this.closeShot();
    });
    $('shot-share').addEventListener('click', () => this.shareShot());
    $('shot-save').addEventListener('click', () => this.saveShot());
    $('shot-text').addEventListener('click', () => this.copyPageWords());
  }

  async openShot() {
    const r = this.app.reader;
    if (!r.isOpen) return;
    const page = r.pageHere();
    this.toast('Taking the page…', 4000);
    try {
      const { blob } = await pagePicture(r, page, { width: 1600 });
      this.shotBlob = blob;
      this.shotPage = page;
      if (this.shotUrl) URL.revokeObjectURL(this.shotUrl);
      this.shotUrl = URL.createObjectURL(blob);
      $('shot-img').src = this.shotUrl;
      $('shot-title').textContent = `Page ${r.pageName(page)} as a picture`;
      this.hideToast();
      this.shotSheet.hidden = false;
      const words = await pageWords(r, page);
      $('shot-text').disabled = !words;
      if (!words) nameIt($('shot-text'), 'This page has no text layer: it is a picture');
    } catch (err) {
      console.error(err);
      this.hideToast();
      this.toast('Could not take the page: ' + (err.message || err), 4000);
    }
  }

  closeShot() {
    if (this.shotSheet) this.shotSheet.hidden = true;
  }

  shotFile() {
    const r = this.app.reader;
    const base = (r.meta.fileName || r.meta.title || 'page').replace(/\.(?:pdf|epub|txt|text|md|markdown)$/i, '');
    return new File([this.shotBlob], `${base} - page ${r.pageName(this.shotPage)}.png`, { type: 'image/png' });
  }

  async shareShot() {
    if (!this.shotBlob) return;
    const file = this.shotFile();
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: file.name });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    this.saveShot();
  }

  saveShot() {
    if (!this.shotBlob || !this.shotUrl) return;
    const a = document.createElement('a');
    a.href = this.shotUrl;
    a.download = this.shotFile().name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.toast('Saved', 1600);
  }

  async copyPageWords() {
    const r = this.app.reader;
    const words = await pageWords(r, this.shotPage || r.pageHere());
    if (!words) return this.toast('This page has no text to copy', 2600);
    this.copy(words);
  }
}
