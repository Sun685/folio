// What you can do with a passage or a page besides marking it: translate it (handed to the system, which works offline),
// take the page as a picture and get its words, and share the book with the notes that are in it.
import { ICON, nameIt } from './icons.js';
import { $, esc } from './ui-common.js';
import { pagePicture, pageWords } from './capture.js';
import { LANGS, canHandOff, handOff, onlineTranslate, remembered, remember } from './translate.js';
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
    el.className = 'sheet';
    el.id = 'translate-sheet';
    el.hidden = true;
    el.innerHTML = `
      <div class="sheet-in" role="dialog" aria-modal="true" aria-label="Translate">
        <div class="sheet-head"><h2>Translate</h2><button type="button" class="ib" id="tr-close" aria-label="Close"></button></div>
        <p class="sheet-quote" id="tr-src" dir="auto"></p>
        <button type="button" class="btn primary wide" id="tr-send"></button>
        <p class="sheet-hint" id="tr-hint"></p>
        <div class="sheet-foot">
          <button type="button" class="btn ghost" id="tr-copy">Copy the passage</button>
          <span class="grow"></span>
        </div>
        <details class="sheet-more" id="tr-online">
          <summary>Translate here instead (needs internet)</summary>
          <div class="sheet-foot">
            <select id="tr-lang" aria-label="Translate into"></select>
            <span class="grow"></span>
            <button type="button" class="btn" id="tr-go">Translate</button>
          </div>
          <p class="sheet-hint" id="tr-offline" hidden>There is no connection, so this cannot work now. The button above still does.</p>
          <p class="sheet-out" id="tr-out" dir="auto" hidden></p>
        </details>
      </div>`;
    document.body.appendChild(el);
    this.trSheet = el;
    $('tr-close').innerHTML = ICON.close;
    $('tr-lang').innerHTML = LANGS.map((l) => `<option value="${l.k}">${l.name}</option>`).join('');
    $('tr-close').addEventListener('click', () => this.closeTranslate());
    el.addEventListener('click', (e) => {
      if (e.target === el) this.closeTranslate();
    });
    $('tr-copy').addEventListener('click', () => this.copy($('tr-src').textContent));
    $('tr-send').addEventListener('click', () => this.sendToTranslate());
    $('tr-go').addEventListener('click', () => this.translateOnline());
  }

  openTranslate(text = null) {
    const r = this.app.reader;
    const passage = (text || (r.picked ? r.pickedText() : '') || '').trim();
    if (!passage) {
      this.toast('Hold a word to pick a passage first', 2600);
      return;
    }
    if (r.picked) r.dropPicked();
    this.trText = passage;
    $('tr-src').textContent = passage.length > 900 ? passage.slice(0, 900) + '…' : passage;
    const send = $('tr-send');
    const hint = $('tr-hint');
    if (canHandOff()) {
      send.hidden = false;
      send.textContent = 'Send to Translate';
      hint.innerHTML =
        'The share sheet opens over this page: choose <b>Translate</b>. The iPhone translates on the device, so it works with no connection once the language packs are downloaded (Settings → Apps → Translate → Downloaded Languages). If you do not see Translate in the sheet, scroll to <b>Edit Actions</b> and add it.';
    } else {
      send.hidden = true;
      hint.innerHTML = 'This device has no share sheet to hand the words to. Use <b>Copy the passage</b> and paste it into Translate.';
    }
    const off = !navigator.onLine;
    $('tr-offline').hidden = !off;
    $('tr-go').disabled = off;
    $('tr-out').hidden = true;
    this.trSheet.hidden = false;
  }

  closeTranslate() {
    if (this.trSheet) this.trSheet.hidden = true;
  }

  async sendToTranslate() {
    const res = await handOff(this.trText);
    if (res === 'shared') this.closeTranslate();
    else if (res === 'unavailable') {
      this.copy(this.trText);
      this.toast('No share sheet here: the passage is copied — paste it into Translate', 4200);
    }
  }

  async translateOnline() {
    const to = $('tr-lang').value;
    const out = $('tr-out');
    const btn = $('tr-go');
    const kept = remembered(this.trText, to);
    if (kept) {
      out.textContent = kept;
      out.hidden = false;
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Translating…';
    try {
      const r = await onlineTranslate(this.trText, to);
      remember(this.trText, to, r);
      out.textContent = r;
      out.hidden = false;
    } catch (err) {
      out.textContent = 'The translation service could not be reached. The passage can still go to Translate above.';
      out.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Translate';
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
