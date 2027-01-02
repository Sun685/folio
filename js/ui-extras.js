// What you can do with a passage or a page besides marking it: translate it here, over the page, and stay where you are
// (the iPhone's own Translate is kept as the fallback for when there is no connection), take the page as a picture and
// get its words, and share the book with the notes that are in it.
import { ICON, nameIt } from './icons.js';
import { $, esc } from './ui-common.js';
import { pagePicture, pageWords } from './capture.js';
import { looksArabic, LANGS, canHandOff, handOff, onlineTranslate, remembered, rememberedNear, remember, translateParagraphs, cachedFor, cachedSpan, guessLang, route, geminiKey } from './translate.js';
import { lookUp, loadDictionary, pickedWord, dictionaryLoaded, lookedUp, keepLookUp } from './dictionary.js';
import { packLookUp, packInstalled } from './pack.js';

/** The page's text in blocks of about `size` characters, cut at line ends and never inside a word. */
function blocks(text, size) {
  const lines = String(text || '').split('\n');
  const out = [];
  let cur = '';
  for (const line of lines) {
    const l = line.replace(/\s+/g, ' ').trim();
    if (!l) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
      continue;
    }
    if (!cur) cur = l;
    else if (cur.length + 1 + l.length <= size) cur += ' ' + l;
    else {
      out.push(cur);
      cur = l;
    }
  }
  if (cur) out.push(cur);
  return out.filter((p) => p.length > 2);
}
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
    on('menu-translate-book', () => this.translateBook());
    on('menu-share', () => this.app.reader.isOpen && this.app.exportBook(this.app.reader.meta));
    this.buildTranslateSheet();
    this.buildShotSheet();
  }

  syncExtrasMenu() {
    const r = this.app.reader;
    const ar = r.isOpen && this.langOf === (r.meta && r.meta.id) && this.lang === 'ar';
    $('menu-translate').disabled = !r.isOpen || ar;
    $('menu-translate-book').disabled = !r.isOpen || ar;
    $('menu-translate').title = ar ? 'This book is in Arabic: nothing to translate' : '';
    $('menu-translate-book').title = ar ? 'This book is in Arabic: nothing to translate' : '';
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
      <div class="tr-dict" id="tr-dict" hidden>
        <p class="tr-word"><b id="tr-word"></b><span class="tr-ipa" id="tr-ipa"></span></p>
        <p class="tr-gloss" id="tr-gloss" dir="ltr"></p>
        <p class="tr-ar" id="tr-ar" dir="rtl" hidden></p>
        <p class="tr-hint" id="tr-dict-note" hidden></p>
        <p class="tr-hint" id="tr-dict-state" hidden></p>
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
        <button type="button" class="btn ghost" id="tr-forget" hidden>Forget this page</button>
        <button type="button" class="btn ghost" id="tr-forget-all" hidden>Forget all</button>
      </div>
      <div class="tr-foot" id="tr-word-row" hidden>
        <button type="button" class="btn" id="tr-add-word">Add to my words</button>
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
    $('tr-add-word').addEventListener('click', () => this.addWord());
    $('tr-forget').addEventListener('click', () => this.forgetPage());
    $('tr-forget-all').addEventListener('click', () => this.forgetAllPages());
    $('tr-go').addEventListener('click', () => this.translateHere());
    $('tr-send').addEventListener('click', () => this.sendToTranslate());
    $('tr-copy-src').addEventListener('click', () => this.copySentence());
    // A connection can come or go while it is open: keep what it says true.
    const watch = () => this.trSheet && !this.trSheet.hidden && this.syncTranslate();
    window.addEventListener('online', watch);
    window.addEventListener('offline', watch);
    // While she reads with a connection, the page in front of her is translated once and kept on the device, so the
    // same page can still be translated with no connection later. One page at a time, never the whole book.
    setInterval(() => this.prefetchPage(), 1600);
  }

  /** What this book is written in, worked out once from its first pages and remembered on this device. */
  async bookLang() {
    const r = this.app.reader;
    if (!r.isOpen || !r.meta) return '';
    if (this.langOf === r.meta.id) return this.lang;
    let memo = '';
    try {
      memo = localStorage.getItem('folio.lang.' + r.meta.id) || '';
    } catch {}
    if (memo) {
      this.langOf = r.meta.id;
      this.lang = memo;
      if (this.syncExtrasMenu) this.syncExtrasMenu();
      return memo;
    }
    const pages = Math.min(4, Math.max(1, (r.doc && r.doc.numPages) || r.meta.pages || 1));
    let sample = '';
    for (let p = 1; p <= pages && sample.length < 4000; p++) {
      const t = await pageWords(r, p).catch(() => null);
      if (t) sample += t.slice(0, 2200) + ' ';
    }
    if (sample.replace(/\s+/g, '').length < 40) {
      // a book of pictures: nothing to judge it by. Remembered as unknown so the question is not asked again on
      // every tick - reading the text of four pages, over and over, is work a phone should not be doing.
      this.langOf = r.meta.id;
      this.lang = '';
      return '';
    }
    const lang = looksArabic(sample) ? 'ar' : guessLang(sample) || 'other';
    try {
      localStorage.setItem('folio.lang.' + r.meta.id, lang);
    } catch {}
    this.langOf = r.meta.id;
    this.lang = lang;
    if (this.syncExtrasMenu) this.syncExtrasMenu(); // (the menu says it before it is tapped)
    return lang;
  }

  /** An Arabic book is not translated into Arabic, or into anything: there is nothing to translate in it. */
  async bookIsArabic() {
    return (await this.bookLang()) === 'ar';
  }

  /** Translate the page in front of her once, and keep it: what she has read can be read translated, offline. */
  async prefetchPage() {
    const r = this.app.reader;
    if (!r.isOpen || !navigator.onLine || document.hidden || !r.meta) return;
    // (while the whole book is going through, the page in front of her is still done first: the run walks from page 1
    // and may be hundreds of pages behind her. It skips whatever is already kept, so nothing is asked twice.)
    if (this.langOf !== r.meta.id) {
      this.bookLang(); // (work out what it is written in first; the next tick picks it up)
      return;
    }
    if (this.lang === 'ar') return;
    const page = r.pageHere();
    if (!page) return;
    const to = this.translateTarget();
    const key = `${r.meta.id}|${page}|${to}`;
    // One page at a time. Turning pages used to start a second and a third run while the first was still asking,
    // and the service, asked three times over, stopped answering any of them.
    if (this.prefetchBusy) {
      if (this.prefetchBusy !== key) this.prefetchStop = this.prefetchBusy;
      return;
    }
    if (key === this.prefetchKey) return;
    const failed = (this.prefetchFailed && this.prefetchFailed[key]) || 0;
    if (failed && Date.now() - failed < 10 * 60 * 1000) return; // (a page that did not answer is left alone for a while)
    const kept = await store.getPageTranslation(r.meta.id, page, to).catch(() => null);
    if (kept) {
      this.prefetchKey = key;
      return;
    }
    const text = await pageWords(r, page).catch(() => null);
    if (!text) return; // (a page with no text layer has nothing to translate - and the next tick may find the text)
    // In blocks she can be answered from: a line of a PDF is not a sentence, and a whole page in one piece is no use
    // when she picks one sentence out of it. Blocks of a few lines, so what comes back belongs to what she points at.
    const paragraphs = blocks(text, 420).slice(0, 24);
    if (!paragraphs.length) return;
    this.prefetchBusy = key;
    let pairs = [];
    let cut = false;
    try {
      pairs = await translateParagraphs(paragraphs, to, {
        terms: await this.glossary(),
        stop: () => {
          cut = this.prefetchStop === key;
          return cut;
        },
      });
    } finally {
      if (this.prefetchBusy === key) this.prefetchBusy = null;
      if (this.prefetchStop === key) this.prefetchStop = null;
    }
    if (pairs.length) {
      await store.putPageTranslation({ key, bookId: r.meta.id, page, to, at: Date.now(), pairs }).catch(() => {});
      if (!cut) this.prefetchKey = key; // (stopped halfway: what came back is kept, and the page is gone over again)
    } else if (!cut) {
      this.prefetchFailed = { ...(this.prefetchFailed || {}), [key]: Date.now() };
    }
  }

  /**
   * The whole book, once, on a connection: every page translated and kept, so it reads translated with no connection
   * afterwards. Progress is said as it goes, and the menu item again stops it where it is.
   */
  async translateBook() {
    const r = this.app.reader;
    if (!r.isOpen || !r.meta) return;
    if (this.bulkBusy) {
      this.bulkBusy = false;
      this.toast('Stopped. What is translated is kept.', 2600);
      return;
    }
    if (!navigator.onLine) {
      this.toast('No connection now. Connect once and the whole book can be translated and kept.', 4600);
      return;
    }
    if (await this.bookIsArabic()) {
      this.toast('This book is in Arabic already, so there is nothing to translate in it.', 4200);
      return;
    }
    const total = Math.max(r.meta.pages || 0, (r.doc && r.doc.numPages) || 0);
    if (!total) {
      this.toast('This book does not say how many pages it has.', 3200);
      return;
    }
    const to = this.translateTarget();
    const gloss = await this.glossary();
    const started = Date.now();
    let kept = 0;
    let read = 0;
    let missed = 0; // (pages that came back with nothing: she has to be told, or the book looks translated and is not)
    this.bulkBusy = true;
    this.toast(`Translating the book… 0 of ${total} pages`, 600000);
    for (let page = 1; page <= total && this.bulkBusy; page++) {
      const key = `${r.meta.id}|${page}|${to}`;
      const had = await store.getPageTranslation(r.meta.id, page, to).catch(() => null);
      if (!had) {
        const text = await pageWords(r, page).catch(() => null);
        if (text) {
          const paragraphs = blocks(text, 420).slice(0, 24);
          if (paragraphs.length) {
            const pairs = await translateParagraphs(paragraphs, to, { gap: 320, terms: gloss }); // (a slower walk leaves the service room for hers)
            if (!pairs.length) missed++;
            if (pairs.length) {
              await store.putPageTranslation({ key, bookId: r.meta.id, page, to, at: Date.now(), pairs }).catch(() => {});
              kept++;
            }
          }
        }
      }
      read++;
      if (read % 2 === 0 || page === total) this.toast(`Translating the book… ${page} of ${total} pages`, 600000);
      await new Promise((ok) => setTimeout(ok, 50));
    }
    const stopped = !this.bulkBusy;
    this.bulkBusy = false;
    this.prefetchKey = null; // (so the page in front of her is looked at again)
    const mins = Math.max(1, Math.round((Date.now() - started) / 60000));
    const holes = missed ? ` ${missed} page${missed === 1 ? '' : 's'} could not be translated and ${missed === 1 ? 'is' : 'are'} still in the book's own language.` : '';
    this.toast(
      stopped
        ? `Stopped after ${read} pages. ${kept} new pages kept; tap again to carry on.${holes}`
        : `The whole book is translated: ${kept} new pages kept, ${read} read, about ${mins} min. It reads offline now.${holes}`,
      holes ? 9000 : 6000,
    );
  }

  /** What this page was translated as, when she read it with a connection. */
  async savedFor(text) {
    const r = this.app.reader;
    if (!r.isOpen || !r.meta) return null;
    const page = r.pageHere();
    const to = this.translateTarget();
    const rec = await store.getPageTranslation(r.meta.id, page, to).catch(() => null);
    if (!rec || !rec.pairs || !rec.pairs.length) return null;
    const hit = cachedSpan(rec.pairs, text) || cachedFor(rec.pairs, text);
    return hit ? { ...hit, page, to } : null;
  }

  async forgetPage() {
    const r = this.app.reader;
    if (!r.isOpen || !r.meta) return;
    await store.dropPageTranslation(r.meta.id, r.pageHere(), this.translateTarget()).catch(() => {});
    $('tr-out').hidden = true;
    $('tr-out-foot').hidden = true;
    this.sayTranslate('Forgotten: this page will be translated again next time it is opened with a connection.');
    this.prefetchKey = null;
  }

  async forgetAllPages() {
    await store.dropTranslations().catch(() => {});
    $('tr-out').hidden = true;
    $('tr-out-foot').hidden = true;
    this.sayTranslate('All saved page translations are gone from this device.');
    this.prefetchKey = null;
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

  /**
   * One word picked: what it means and how it is said, from the copy of the dictionary on the device. Nothing here
   * waits on a connection - that is the whole point of it.
   */
  async fillDict(passage) {
    const card = $('tr-dict');
    if (!card) return;
    card.hidden = true;
    $('tr-dict-state').hidden = true;
    $('tr-dict-note').hidden = true;
    const picked = pickedWord(passage);
    if (!picked) return;
    const hit = await lookUp(passage);
    if (this.trText !== passage) return; // (she has picked something else since)
    // No Arabic in the dictionary: ask the translator once and keep what it says. The second time she meets this
    // word it is here, with no connection.
    const base = picked.toLowerCase().replace(/\u2019/g, "'");
    let ar = hit ? hit.ar : '';
    let filled = false;
    let fromPack = false;
    if (!ar) {
      // the pack, if she has downloaded it, before anything is asked of a service
      const pack = await packLookUp(base);
      if (pack.ar) {
        ar = pack.ar;
        fromPack = true;
      }
    }
    if (!ar) {
      const kept = lookedUp(base);
      if (kept) {
        ar = kept;
        filled = true;
      } else if (navigator.onLine) {
        const got = await this.askForWord(base);
        if (this.trText !== passage) return;
        if (got) {
          keepLookUp(base, got);
          ar = got;
          filled = true;
        }
      }
    }
    if (!hit && !filled) {
      $('tr-word').textContent = picked;
      $('tr-ipa').textContent = '';
      $('tr-gloss').textContent = '';
      $('tr-ar').hidden = true;
      $('tr-dict-state').textContent = dictionaryLoaded()
        ? 'Not in the dictionary that comes with the app.'
        : 'The dictionary could not be read just now. Pick the word again in a moment.';
      $('tr-dict-state').hidden = false;
      card.hidden = false;
      this.placeTranslate();
      return;
    }
    $('tr-word').textContent = hit ? hit.word : picked;
    $('tr-ipa').textContent = hit ? hit.ipa || '' : '';
    $('tr-gloss').textContent = hit ? hit.gloss || '' : '';
    $('tr-ar').hidden = !ar;
    if (ar) $('tr-ar').textContent = ar;
    $('tr-dict-note').hidden = !(filled || fromPack);
    if (fromPack) $('tr-dict-note').textContent = 'Arabic from the FreeDict pack (GPL), which you downloaded.';
    else if (filled) $('tr-dict-note').textContent = 'Looked up once, and kept on this device.';
    card.hidden = false;
    this.placeTranslate();
  }

  /** The sentence around the picked words, from the page they were picked on: cheap, and it is what makes a word
   *  worth coming back to. Empty when the page's words are not in hand. */
  sentenceAround(page, word) {
    const r = this.app.reader;
    const t = r && r.text && r.text.words(page);
    const str = (t && t.str) || '';
    if (!str) return '';
    const flat = str.replace(/\s+/g, ' ');
    const want = String(word || '').replace(/\s+/g, ' ').trim();
    if (!want) return '';
    let at = flat.toLowerCase().indexOf(want.toLowerCase());
    if (at < 0) return '';
    let a = at;
    while (a > 0 && !/[.!?\n]/.test(flat[a - 1])) a--;
    let b = at + want.length;
    while (b < flat.length && !/[.!?\n]/.test(flat[b])) b++;
    const out = flat.slice(a, b).trim();
    return out.length > 400 ? '' : out;
  }

  /**
   * The words she picked, kept to learn: the word, the language it is written in, the language she asked for it in,
   * the book and page she met it on, and the sentence around it. Kept in their own store (store.js: words), not among
   * the marks: a mark is a stroke on a page, a word outlives the book.
   */
  async addWord() {
    const r = this.app.reader;
    if (!r.isOpen || !r.meta) return;
    const passage = String(this.trText || '').replace(/\s+/g, ' ').trim();
    if (!passage || passage.length > 120) return;
    const page = r.pageHere();
    const to = $('tr-lang').value || this.translateTarget();
    const said = ($('tr-out') && !$('tr-out').hidden ? $('tr-out').textContent : '').trim();
    const ar = ($('tr-ar') && !$('tr-ar').hidden ? $('tr-ar').textContent : '').trim();
    const sentence = this.sentenceAround(page, passage);
    // the language it is in: the words themselves, then the sentence round them, then the book they were found in
    const t = r.text && r.text.words(page);
    // (the page's words, read if they are not in hand: the language of a single word is not in the word itself)
    const here = (t && t.str) || (await pageWords(r, page).catch(() => '')) || '';
    const was = (await this.bookLang().catch(() => '')) || '';
    const from = guessLang(passage) || guessLang(sentence) || guessLang(String(here).slice(0, 900)) || (was && was !== 'other' ? was : '');
    const btn = $('tr-add-word');
    const rec = {
      id: `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      bookId: r.meta.id,
      bookTitle: r.meta.title || '',
      page,
      word: passage,
      from,
      to,
      translation: said || (to === 'ar' ? ar : ''),
      gloss: ($('tr-gloss') && $('tr-gloss').textContent) || '',
      ipa: ($('tr-ipa') && $('tr-ipa').textContent) || '',
      sentence,
      madeAt: Date.now(),
    };
    try {
      await store.putWord(rec);
      if (btn) {
        btn.textContent = 'In my words';
        btn.disabled = true;
        setTimeout(() => {
          btn.textContent = 'Add to my words';
          btn.disabled = false;
        }, 1600);
      }
      this.toast(`Kept “${passage}” — ${from || '?'} → ${to}`, 2600);
    } catch {
      this.toast('That word could not be kept.', 3000);
    }
  }

  /** The page's text in blocks of a few lines each: what a picked sentence is answered from. */
  static blocksOf(text, size) {
    return blocks(text, size);
  }

  /** A word the dictionary does not have, asked of the translator once. -> the Arabic, or ''. */
  async askForWord(word) {
    try {
      const out = (await onlineTranslate(word, 'ar', { mine: true })) || '';
      const clean = out.trim().replace(/^[\u201c\u201d"']+|[\u201c\u201d"']+$/g, '');
      if (!clean || clean.length > 60) return '';
      return clean;
    } catch {
      return '';
    }
  }

  async openTranslate(text = null) {
    const r = this.app.reader;
    const passage = (text || (r.picked ? r.pickedText() : '') || '').trim();
    if (!passage) {
      this.toast('Hold a word to pick a passage first', 2600);
      return;
    }
    if (await this.bookIsArabic()) {
      this.toast('This book is in Arabic already, so there is nothing to translate in it.', 4200);
      return;
    }
    // Offline, with nothing saved for this page: say it on the page, in plain words, rather than open a sheet that
    // cannot translate anything - and point at the one thing that makes it work next time.
    if (!navigator.onLine) {
      const to = this.translateTarget();
      const saved = await this.savedFor(passage).catch(() => null);
      if (!saved && !rememberedNear(passage, to)) {
        this.toast(
          'This page has not been translated yet, and there is no connection. Connect once and use More → Translate the whole book: after that every page reads translated offline.',
          7000,
        );
        return;
      }
    }
    const box = r.picked ? r.pickedBox() : null; // (where she picked, before the picking goes)
    if (r.picked) r.dropPicked();
    this.trText = passage;
    // a word or a short phrase can be kept to learn; a whole paragraph is a translation, not a word
    $('tr-word-row').hidden = passage.length > 120;
    this.fillDict(passage);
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

  /** The words she keeps to learn, as a glossary: read once per run of translations, not once per paragraph. */
  async glossary() {
    if (this._glossAt && Date.now() - this._glossAt < 60000) return this._gloss || [];
    try {
      const all = await store.allWords();
      this._gloss = (all || []).filter((w) => w && w.word && w.translation).slice(-300);
    } catch {
      this._gloss = [];
    }
    this._glossAt = Date.now();
    return this._gloss;
  }

  /** Which route answered, when she has a key: Gemini with hers, or the free service and why it was not hers. */
  routeNote() {
    const key = geminiKey();
    if (!key) return '';
    if (route.which === 'gemini') {
      if (route.moved && route.model) return `From Gemini, with your key (it answered as ${route.model}: Google has moved the model we used to ask for).`;
      return 'From Gemini, with your key.';
    }
    if (route.why === 'key') return 'Your key was refused, so this came from the free service. Save it again in Settings to test it.';
    if (route.why === 'quota') return 'Your key is over its limit just now, so this came from the free service.';
    if (route.which) return 'Your key was not used, so this came from the free service.';
    return '';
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
      // No connection: if this page was translated while there was one, the words she picked are already known.
      const saved = await this.savedFor(this.trText);
      if (saved) {
        out.textContent = saved.r;
        out.dir = saved.to === 'ar' ? 'rtl' : 'auto';
        out.hidden = false;
        foot.hidden = false;
        $('tr-forget').hidden = false;
        $('tr-forget-all').hidden = false;
        this.sayTranslate('Saved when you opened this page, so it works with no connection.');
        this.syncTranslate();
        this.placeTranslate();
        return;
      }
      // The page was translated as she read it, a block at a time: the block holding her words is already known.
      const near = rememberedNear(this.trText, to);
      if (near) {
        out.textContent = near;
        out.dir = to === 'ar' ? 'rtl' : 'auto';
        out.hidden = false;
        foot.hidden = false;
        $('tr-forget').hidden = false;
        $('tr-forget-all').hidden = false;
        this.sayTranslate('Translated while you read this page, so it works with no connection.');
        this.syncTranslate();
        this.placeTranslate();
        return;
      }
      // Being translated right now, on this page: say so rather than that it was never translated.
      const r0 = this.app.reader;
      const busy = this.prefetchBusy === `${r0.meta && r0.meta.id}|${r0.pageHere()}|${to}`;
      if (busy) {
        this.sayTranslate('This page is being translated now. Give it a moment and pick the words again.');
        this.syncTranslate();
        this.placeTranslate();
        return;
      }
      // A page never opened with a connection: the share sheet carries the sentence to the iPhone's own Translate (or
      // a Shortcut using it), which works on the device with no connection. The clipboard is the second way out.
      this.sayTranslate(
        'No connection, and this page was not translated while you were online. Send the sentence to Translate instead — it runs on the device and works offline. iOS opens it outside this page: one tap out, one tap back.',
      );
      this.syncTranslate();
      this.placeTranslate();
      return;
    }
    $('tr-forget').hidden = true;
    $('tr-forget-all').hidden = true;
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
      const r = await onlineTranslate(this.trText, to, { mine: true, terms: await this.glossary() });
      if (asked !== this.trText) return;
      remember(asked, to, r);
      out.textContent = r;
      out.dir = to === 'ar' ? 'rtl' : 'auto';
      out.hidden = false;
      foot.hidden = false;
      this.sayTranslate(this.routeNote());
      this.placeTranslate();
    } catch (err) {
      if (asked !== this.trText) return;
      // Say which part failed: her key, its limit, or the free service. Otherwise a refused key looks like a broken app
      // and the answer is to make another key, which is what she has been doing.
      const why = route.why;
      this.sayTranslate(
        why === 'key'
          ? 'Google refused your key, and the free service did not answer. Check the key in Settings: it will be tested when you save it.'
          : why === 'quota'
            ? 'Your key is over its limit just now, and the free service did not answer either. Try again in a minute.'
            : 'The translation did not come through: no answer from the service. Try again, or send the passage to Translate below.',
      );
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
