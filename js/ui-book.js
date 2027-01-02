// An open book's own panel: a search through its words, its contents, small pictures of its pages, and your notes in it.
// And two small things over the page: the finds to step through, and what can be done with words picked up.
import { ICON, nameIt } from './icons.js';
import { clamp } from './anim.js';

import { pagePicture } from './capture.js';

import { MARKER_COLORS, drawStroke, inkSettings } from './ink.js';

import * as store from './store.js';
import { firstInside, pageOf } from './leaves.js';
import { CUT_WORDS } from './reading.js';
import { notesOn } from './textmarks.js';
import { clearing, $, esc, field, typing } from './ui-common.js';
import { wordsUnder } from './words.js';

const mmss = (ms) => {
  const secs = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
};
import { zip } from './zip.js';
import { LANGS } from './translate.js';
import * as voice from './voice.js';

const AT_ONCE = 120; // rows of finds laid out at a time

export class BookUI {
  initBook() {
    $('find-btn').addEventListener('click', () => this.openSearch());
    $('find-prev').addEventListener('click', () => this.app.reader.nextFind(-1));
    $('find-next').addEventListener('click', () => this.app.reader.nextFind(1));
    $('find-end').addEventListener('click', () => this.app.reader.endSearch());
    $('find-what').addEventListener('click', () => this.openSearch());
    $('tr-chip').addEventListener('click', () => {
      const r = this.app.reader;
      const text = r.picked ? r.pickedText() : '';
      if (!text) return;
      this.openTranslate(text);
    });
    $('picked').addEventListener('click', (e) => {
      const b = e.target.closest('button');
      const r = this.app.reader;
      if (!b || !(r.picked || r.lit)) return;
      if (b.dataset.dye === 'none') return r.dye(null);
      if (b.dataset.dye) {
        const i = MARKER_COLORS.indexOf(r.lit.dye);
        return r.dye(MARKER_COLORS[(i + 1) % MARKER_COLORS.length]);
      }
      if (b.dataset.mark) return r.markPicked(b.dataset.mark);
      const text = r.pickedText();
      if (b.dataset.act === 'find') {
        r.dropPicked();
        return this.openSearch(text);
      }
      if (b.dataset.act === 'translate') {
        r.dropPicked();
        return this.openTranslate(text);
      }
      if (b.dataset.act === 'note') return this.noteOnPicked();
      this.copyPicked();
    });
  }

  copyPicked() {
    const r = this.app.reader;
    this.copy(r.lit ? r.litText() : r.pickedText()).then((ok) => ok && r.dropPicked());
  }

  async copy(text) {
    // (a scanned page has no words to take: saying so is better than copying nothing and calling it copied)
    if (!String(text || '').trim()) {
      this.toast('There are no words on this page to copy', 2400);
      return false;
    }
    try {
      await navigator.clipboard.writeText(text);
      this.toast('Copied', 1200);
      return true;
    } catch {
      this.toast('Could not copy', 2400);
      return false;
    }
  }

  /** The loupe: through the open book, or on the shelf through all of them. */
  openSearch(q = null) {
    const r = this.app.reader;
    if (!r.isOpen) {
      if (this.panelMode !== 'index') this.openIndex();
      $('f-books').focus();
      return;
    }
    if (this.panelMode !== 'book') this.openBook(null, true);
    const f = $('f-q');
    if (q != null) {
      f.value = q;
      this.runSearch();
    }
    f.focus();
    f.select();
  }

  // ------------------------------------------------------------------ the panel
  /** This book: its contents, pages and your notes; `finding`: at what was looked for last. */
  /** A book she left for dead says so, the first time she opens it again. */
  leftNote(meta) {
    const days = meta.leftFor || 0;
    if (!days) return '';
    meta.leftFor = 0; // (said once; the book is being read again)
    return `<p class="cut-note"><b>${esc(CUT_WORDS.warn)}</b><span>${esc(CUT_WORDS.line(days))}</span></p>`;
  }

  openBook(tab = null, finding = false) {
    const { app } = this;
    const r = app.reader;
    // with no book open there is nothing for this panel to say about one: the shelf's own list of everything is what
    // "Your notes" means then, rather than a tap that appears to do nothing
    if (!r || !r.meta) return this.openIndex();
    const { meta } = r;
    const outline = (r.outline || meta.outline || []).slice(0, 400);
    const page = r.pageHere();
    let here = -1;
    outline.forEach((o, i) => o.page && (meta.rtl ? o.page >= page : o.page <= page + (r.solo ? 0 : 1)) && (here = i));
    const t = (key, icon, name) => `<button type="button" role="tab" data-tab="${key}" aria-label="${name}" title="${name}">${ICON[icon]}</button>`;
    const body = this.openPanel(
      'book',
      '',
      `<div class="meter" id="f-way" hidden><i></i></div>
       ${this.leftNote(meta)}
       <div id="f-finds" hidden></div>
       <div id="f-rest">
         <div class="seg" role="tablist">${outline.length ? t('contents', 'index', 'Contents') : ''}${t('pages', 'pages', 'Pages')}${t('notes', 'mark', 'Your notes')}${t('words', 'translate', 'My words')}<button type="button" data-act="all" aria-label="All books" title="All books">${ICON.shelf}</button></div>
         <div data-pane="contents"><ul class="rows">${outline.map((o, i) => `<li><button type="button" class="d${Math.min(3, o.depth)}${i === here ? ' here' : ''}" data-page="${o.page || ''}"><span>${esc(o.title)}</span><span class="n">${o.page ? r.pageName(o.page) : ''}</span></button></li>`).join('')}</ul></div>
         <div data-pane="pages"><div class="thumbs" style="--shape:${(r.d.Wp / r.d.Hp).toFixed(4)}"></div></div>
         <div data-pane="notes"></div>
         <div data-pane="words"></div>
       </div>`,
      field('f-q', 'Search in this book', finding && r.search ? r.search.q : ''),
    );
    this.panel.setAttribute('aria-label', meta.title);
    const f = $('f-q');
    clearing(f);
    let wait = 0;
    f.addEventListener('input', () => {
      clearTimeout(wait);
      wait = setTimeout(() => this.runSearch(), 90);
    });
    typing(f, () => {
      clearTimeout(wait);
      this.runSearch();
      const s = r.search;
      if (!s || !s.hits.length) return;
      this.closePanel();
      r.goToFind(s.at < 0 ? r.findHere() : s.at + 1);
    });
    body.querySelector('[data-act="all"]').addEventListener('click', () => this.openIndex());
    body.addEventListener('click', this.goInBook ??= (e) => {
      if (this.panelMode !== 'book') return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && String(sel).trim()) return; // (she is selecting the words, not going anywhere)
      const b = e.target.closest('[data-page], [data-find]');
      if (!b) return;
      if (b.dataset.find) {
        this.closePanel();
        app.reader.goToFind(+b.dataset.find);
        return;
      }
      const p = parseInt(b.dataset.page, 10);
      if (!p) return;
      this.closePanel();
      app.reader.goToPage(p);
    });
    const made = {};
    if (tab === 'contents' && !outline.length) tab = 'pages';
    const first = tab || (outline.length ? this.bookTab : this.bookTab === 'notes' ? 'notes' : 'pages') || 'contents';
    this.tabs(body, first, (k) => {
      if (k !== 'pages' || outline.length) this.bookTab = k;
      if (!made[k]) {
        made[k] = true;
        if (k === 'pages') this.fillPages(body.querySelector('.thumbs'));
        if (k === 'notes') {
          // (a sheet she was writing in is saved and put away first, so the list is not left under it)
          const ui = window.folio && window.folio.ui;
          const pane = body.querySelector('[data-pane="notes"]');
          if (ui && ui.editing) Promise.resolve(ui.finishEdit()).then(() => this.fillNotes(pane)).catch(() => this.fillNotes(pane));
          else this.fillNotes(pane);
        }
        if (k === 'words') this.fillWords(body.querySelector('[data-pane="words"]'));
      }
      const at = body.querySelector(`[data-pane="${k}"] .here`);
      if (at) at.scrollIntoView({ block: 'center' });
    });
    if (finding && r.search) this.runSearch();
    this.syncFinder();
  }

  // ------------------------------------------------------------------ the words she is learning
  /** Every word she has kept, newest or alphabetical, all together or by the language it is in. */
  async fillWords(box) {
    if (!box) return;
    const r = this.app.reader;
    const meta = r.meta || {};
    this.wordCache = await store.allWords().catch(() => []);
    const name = (k) => (LANGS.find((l) => l.k === k) || {}).name || k || '?';
    const pairOf = (w) => `${w.from || '?'}>${w.to || '?'}`;
    const draw = () => {
      const scope = this.wordAll ? this.wordCache : this.wordCache.filter((w) => w.bookId === meta.id);
      const pairs = [];
      for (const w of scope) if (!pairs.includes(pairOf(w))) pairs.push(pairOf(w));
      if (this.wordPair && !pairs.includes(this.wordPair)) this.wordPair = '';
      let rows = this.wordPair ? scope.filter((w) => pairOf(w) === this.wordPair) : scope;
      rows = rows.slice().sort(this.wordAlpha ? (a, b) => String(a.word).localeCompare(String(b.word)) : (a, b) => (b.madeAt || 0) - (a.madeAt || 0));
      box.innerHTML = `<div class="line words-bar">
          <select id="w-pair" aria-label="Which language">
            <option value="">All languages</option>
            ${pairs.map((k) => { const [f, t] = k.split('>'); return `<option value="${esc(k)}"${k === this.wordPair ? ' selected' : ''}>${esc(name(f))} → ${esc(name(t))}</option>`; }).join('')}
          </select>
          <button type="button" class="btn ghost" data-act="w-order">${this.wordAlpha ? 'A–Z' : 'Newest'}</button>
          <span class="grow"></span>
          <button type="button" class="btn ghost" data-act="w-scope">${this.wordAll ? 'All books' : 'This book'}</button>
          ${rows.length ? '<button type="button" class="btn primary" data-act="w-export">Export</button>' : ''}
        </div>
        ${rows.length
          ? `<ul class="rows notes words">${rows.map((w) => `<li class="mark-li"><div class="mr word" data-page="${w.page}">
                <span class="mt"><b class="w-word" dir="auto">${esc(w.word)}</b><span class="w-lang">${esc(name(w.from))} → ${esc(name(w.to))}</span>
                ${w.translation ? `<span class="w-tr" dir="auto">${esc(w.translation)}</span>` : ''}
                ${w.sentence ? `<span class="w-say" dir="auto">${esc(w.sentence)}</span>` : ''}</span>
                <button type="button" class="ib" data-del-word="${esc(w.id)}" aria-label="Remove this word">${ICON.trash}</button>
                <button type="button" class="n go" data-page="${w.page}" aria-label="Go to page ${esc(r.pageName(w.page))}">${esc(r.pageName(w.page))}</button>
              </div></li>`).join('')}</ul>`
          : `<p class="hint">${scope.length ? 'Nothing in this language yet.' : 'No words yet. Hold a word in the page, then tap Add to my words.'}</p>`}`;
      box.querySelector('#w-pair').addEventListener('change', (e) => {
        this.wordPair = e.target.value;
        draw();
      });
      box.querySelector('[data-act="w-order"]').addEventListener('click', () => {
        this.wordAlpha = !this.wordAlpha;
        draw();
      });
      box.querySelector('[data-act="w-scope"]').addEventListener('click', () => {
        this.wordAll = !this.wordAll;
        draw();
      });
      const ex = box.querySelector('[data-act="w-export"]');
      if (ex) ex.addEventListener('click', () => this.exportWords(rows, name));
      for (const b of box.querySelectorAll('[data-del-word]')) {
        b.addEventListener('click', async (e) => {
          e.stopPropagation();
          e.preventDefault();
          await store.deleteWord(b.dataset.delWord).catch(() => {});
          this.wordCache = this.wordCache.filter((w) => w.id !== b.dataset.delWord);
          draw();
        });
      }
    };
    draw();
  }

  /**
   * The words out as Markdown: one file for the language she is looking at, or a file for each language when she is
   * looking at all of them, zipped together with nothing else in it.
   */
  async exportWords(rows, name = null) {
    const r = this.app.reader;
    const meta = r.meta || {};
    const say = name || ((k) => k);
    const list = (rows || []).slice();
    if (!list.length) return;
    const groups = [];
    for (const w of list) {
      const k = `${w.from || '?'}>${w.to || '?'}`;
      let g = groups.find((x) => x.k === k);
      if (!g) groups.push((g = { k, from: w.from, to: w.to, rows: [] }));
      g.rows.push(w);
    }
    const day = new Date().toISOString().slice(0, 10);
    const fileFor = (g) => {
      const md = ['---', `title: ${JSON.stringify(`Words — ${say(g.from)} → ${say(g.to)}`)}`, `languages: ${JSON.stringify(`${g.from}-${g.to}`)}`, `exported: ${day}`, 'tags: [folio, words]', '---', '', `# ${say(g.from)} → ${say(g.to)}`, '', `${g.rows.length} ${g.rows.length === 1 ? 'word' : 'words'}.`, ''];
      const sorted = g.rows.slice().sort((a, b) => String(a.word).localeCompare(String(b.word)));
      for (const w of sorted) {
        md.push(`- **${w.word}** — ${w.translation || ''}`);
        md.push(`  *${w.bookTitle || meta.title || 'a book'}, page ${r.pageName(w.page)}*`);
        if (w.sentence) md.push(`  > ${w.sentence}`);
      }
      const base = `Words ${say(g.from)}-${say(g.to)}`.replace(/[\\/:*?"<>|]/g, '-');
      return { name: `${base}.md`, blob: new Blob([md.join('\n')], { type: 'text/markdown' }) };
    };
    const files = groups.map(fileFor);
    let out;
    try {
      if (files.length === 1) out = new File([files[0].blob], files[0].name, { type: 'text/markdown' });
      else out = new File([await zip(files)], 'Words.zip', { type: 'application/zip' });
    } catch {
      this.toast('The file could not be made.', 3200);
      return;
    }
    if (navigator.canShare && navigator.canShare({ files: [out] })) {
      try {
        await navigator.share({ files: [out], title: out.name });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(out);
    const a = document.createElement('a');
    a.href = url;
    a.download = out.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    this.toast(`Saved: ${out.name}`, 3200);
  }

  // ------------------------------------------------------------------ the search
  runSearch() {
    const r = this.app.reader;
    const f = $('f-q');
    if (!f || !r.text) return;
    const q = f.value.trim();
    if (q) r.lookFor(q, r.search && r.search.q === q);
    else r.endSearch();
    this.showFinds();
  }

  /** The finds, each in the words around it; the list opens at your place. */
  showFinds(keep = false) {
    const r = this.app.reader;
    const box = $('f-finds');
    if (!box) return;
    const { search: s, text } = r;
    $('f-rest').hidden = !!s;
    box.hidden = !s;
    const n = this.panel.querySelector('.find .n');
    n.textContent = s && (s.hits.length || text.ready) ? s.hits.length : '';
    const way = $('f-way');
    way.hidden = !s || text.ready;
    way.firstElementChild.style.width = `${(100 * text.done) / r.meta.pages}%`;
    if (!s) return;
    if (!s.hits.length) {
      box.innerHTML = text.ready && text.empty ? '<p class="quiet">This scan has pictures of its pages, but no words to search.</p>' : '';
      return;
    }
    const row = (h, i) => {
      const [a, b, c] = text.around(h);
      return `<li><button type="button" data-find="${i}"${i === s.at ? ' class="here"' : ''}><span class="w">${a ? '… ' : ''}${esc(a)}<b>${esc(b)}</b>${esc(c)}</span><span class="n">${esc(r.pageName(h.n))}</span></button></li>`;
    };
    const from = keep && this.findsFrom != null ? this.findsFrom : Math.max(0, (s.at >= 0 ? s.at : r.findHere()) - 30);
    this.findsFrom = from;
    let to = Math.min(s.hits.length, from + AT_ONCE);
    const rows = (a, b) => s.hits.slice(a, b).map((h, k) => row(h, a + k)).join('');
    const top = this.panelBody.scrollTop;
    // The strip over the finds is a way through them, not an empty pill with one arrow: earlier ones on the left,
    // where she is in the list in the middle, the next one on the right.
    const at = s.at >= 0 ? s.at + 1 : 1;
    const next = s.at + 1 < s.hits.length ? s.at + 1 : 0;
    box.innerHTML = `<div class="finds-nav">${from ? `<button type="button" class="btn more" aria-label="The ones before">${ICON.up}</button>` : '<i class="sp"></i>'}<span class="finds-at">${at} of ${s.hits.length}</span><button type="button" class="btn nx" data-find="${next}" aria-label="The next one">${ICON.down}</button></div><ul class="rows finds">${rows(from, to)}</ul><i class="end"></i>`;
    const list = box.querySelector('ul');
    const before = box.querySelector('.more');
    if (before)
      before.addEventListener('click', (e) => {
        e.stopPropagation();
        before.remove();
        const h = list.scrollHeight;
        list.insertAdjacentHTML('afterbegin', rows(0, from));
        this.panelBody.scrollTop += list.scrollHeight - h;
      });
    this.findsMore && this.findsMore.disconnect();
    this.findsMore = new IntersectionObserver(
      (all) => {
        if (!all.some((x) => x.isIntersecting) || to >= s.hits.length) return;
        list.insertAdjacentHTML('beforeend', rows(to, to + AT_ONCE));
        to = Math.min(s.hits.length, to + AT_ONCE);
      },
      { root: this.panelBody, rootMargin: '400px' },
    );
    this.findsMore.observe(box.querySelector('.end'));
    if (keep) this.panelBody.scrollTop = top;
    else {
      const i = s.at >= 0 ? s.at : r.findHere();
      this.panelBody.scrollTop = 0;
      if (i > 2) list.querySelector(`[data-find="${i}"]`).scrollIntoView({ block: 'start' });
    }
  }

  /** More of the book has been read. */
  onText() {
    if (this.panelMode === 'book' && this.app.reader.search) this.showFinds(true);
    this.syncFinder();
    // (the page's words have arrived: a drawn mark's entry can now be the passage it encloses, with the passage's own
    // words for a caption, instead of the picture it fell back on while there were no words to be had)
    const pane = this.panelBody && this.panelBody.querySelector ? this.panelBody.querySelector('[data-pane="notes"]') : null;
    if (!pane || !pane.childElementCount) return;
    clearTimeout(this._notesRefresh);
    this._notesRefresh = setTimeout(() => {
      if (this.panelBody && this.panelBody.querySelector('[data-pane="notes"]') === pane && pane.childElementCount) this.fillNotes(pane);
    }, 500);
  }

  /** The finds to step through, over the page while the panel is shut. */
  syncFinder() {
    const r = this.app.reader;
    const s = r.isOpen && r.phase !== 'closing' ? r.search : null;
    const on = !!(s && this.panelMode !== 'book');
    $('finder').hidden = !on;
    $('bar-name').hidden = on || !$('bar-name').textContent;
    if (!on) return;
    $('find-what').innerHTML = `<span>${esc(s.q)}</span><small>${s.at >= 0 ? `${s.at + 1} / ` : ''}${s.hits.length}</small>`;
    nameIt($('find-what'), `${s.q}: ${s.at >= 0 ? `${s.at + 1} of ` : ''}${s.hits.length}`);
    for (const id of ['find-prev', 'find-next']) $(id).disabled = !s.hits.length;
  }

  /** What the pages are called has been found out: the lists that name them say it. */
  onNumbers() {
    if (this.panelMode !== 'book') return;
    const r = this.app.reader;
    for (const b of this.panelBody.querySelectorAll('[data-pane="contents"] [data-page]')) if (b.dataset.page) b.lastElementChild.textContent = r.pageName(+b.dataset.page);
    for (const b of this.panelBody.querySelectorAll('.thumbs [data-page]')) {
      const name = r.pageName(+b.dataset.page);
      b.lastChild.textContent = name;
      b.setAttribute('aria-label', `Page ${name}`);
    }
  }

  // ------------------------------------------------------------------ pages, by their looks
  fillPages(box) {
    const r = this.app.reader;
    const { visit } = r;
    const { from, pages } = r.d;
    const now = new Set(r.solo ? [r.pageHere()] : Object.values(r.spreadPages()));
    const parts = [];
    const flags = new Set((r.meta.bookmarks || []).map((s) => pageOf(from, pages, s)));
    for (let n = firstInside(from); n <= pages; n++) parts.push(`<button type="button" data-page="${n}"${now.has(n) ? ' class="here"' : ''} aria-label="Page ${esc(r.pageName(n))}"><i${flags.has(n) ? ' class="flagged"' : ''}></i>${esc(r.pageName(n))}</button>`);
    if (r.meta.rtl) parts.reverse();
    box.innerHTML = parts.join('');
    const seen = new Set();
    const eye = new IntersectionObserver(
      (all) => {
        if (r.visit !== visit || !box.isConnected) {
          eye.disconnect();
          r.forgetThumbs();
          return;
        }
        for (const x of all) {
          const n = +x.target.dataset.page;
          if (!x.isIntersecting) seen.delete(n);
          else {
            seen.add(n);
            r.thumb(n).then((url) => {
              if (!url) return;
              x.target.firstElementChild.style.backgroundImage = `url(${url})`;
              eye.unobserve(x.target);
            });
          }
        }
        r.forgetThumbs((n) => seen.has(n));
      },
      { root: this.panelBody, rootMargin: '250px' },
    );
    for (const b of box.children) eye.observe(b);
  }

  // ------------------------------------------------------------------ what you marked and wrote
  /** In the order of the pages: bookmarks (with a name, if you give them one), highlighted words, a look at what you wrote. */
  async fillNotes(box) {
    // (the list is drawn over a book, not under a sheet: a note she was writing is saved and put away first, whichever
    //  way the list was asked for - the tab, a tap on the notes button, or a refresh after a note changed)
    const ui = window.folio && window.folio.ui;
    if (ui && ui.editing) {
      try {
        await ui.finishEdit();
      } catch {}
    }
    const r = this.app.reader;
    const { meta, ink } = r;
    const outline = r.outline || meta.outline || [];
    const chapter = (p) => {
      let t = '';
      for (const o of outline) if (o.page && (meta.rtl ? o.page >= p : o.page <= p + 1)) t = o.title;
      return t;
    };
    const rows = [];
    for (const s of meta.bookmarks || []) rows.push({ page: pageOf(r.d.from, meta.pages, s), flag: s });
    const voices = await store.voicesFor(meta.id).catch(() => []);
    for (const v of voices) rows.push({ page: v.page || 1, voice: v, y: v.v ?? 0.5, voiceTitle: this.voiceTitle(v) });
    for (const page of ink.pagesWithMarks())
      for (const g of notesOn(ink.marks.get(page), ink.aspect)) {
        // (a note written in a hand is ink as well as a note: it is listed once, under Your notes, not twice - once as a
        //  mark on the page and again as the note itself. Strokes of a note carry the note's id.)
        if (g.strokes.length && g.strokes.every((s) => s.n)) continue;
        rows.push({ page, ...g });
      }
    rows.sort((a, b) => (meta.rtl ? b.page - a.page : a.page - b.page) || (a.flag != null ? -1 : a.y ?? 0) - (b.flag != null ? -1 : b.y ?? 0));
    const written = await this.writtenRows(meta.id);
    if (!rows.length && !written.count) {
      box.innerHTML = `<div class="none" role="img" aria-label="Nothing written yet">${ICON.note}${ICON.mark}</div>
        <div class="line" style="justify-content:center"><button type="button" class="btn" data-act="write-note">Write a note</button></div>`;
      const w = box.querySelector('[data-act="write-note"]');
      if (w) w.addEventListener('click', () => this.noteOnPage());
      return;
    }
    box.innerHTML = `<div class="line marks-bar">
        <button type="button" class="btn ghost" data-act="sel">Select</button>
        <span class="grow"></span>
        <button type="button" class="btn ghost" data-act="sel-all" hidden>All</button>
        <button type="button" class="btn ghost" data-act="copy-notes" aria-label="Copy the highlighted words" title="Copy the highlighted words" hidden>${ICON.copy}</button>
        <button type="button" class="btn primary" data-act="export-marks" hidden>Export</button>
      </div>
      <ul class="rows notes">${withDays(rows)
        .map((x, i) =>
          x.voice
            ? `<li class="mark-li"><div class="mr voice" data-page="${x.page}" data-voice="${i}">
                <input type="checkbox" class="tick" data-tick="${i}" aria-label="Choose this one" hidden>
                <button type="button" class="ib voice-play" data-play="${i}" aria-label="Play this recording">${ICON.play}</button>
                <span class="voice-ms">${mmss(x.voice.ms)}</span>
                <span class="mt"><span class="voice-name" dir="auto">${esc(x.voiceTitle || 'Recording')}</span></span>
                <button type="button" class="ib share" data-share-voice="${i}" aria-label="Send this recording to another app">${ICON.share}</button>
                <button type="button" class="n go" data-page="${x.page}" aria-label="Go to page ${esc(r.pageName(x.page))}">${esc(r.pageName(x.page))}</button>
              </div></li>`
            : x.flag != null
            ? `<li class="flag"><i></i><input data-flag="${x.flag}" value="${esc((meta.flagNames || {})[x.flag] || '')}" placeholder="${esc(chapter(x.page) || 'Bookmark')}" aria-label="The bookmark's name" autocomplete="off" enterkeyhint="done"><button type="button" class="n" data-page="${x.page}" aria-label="Go to page ${esc(r.pageName(x.page))}">${esc(r.pageName(x.page))}</button></li>`
            : `<li class="mark-li">${x.dayHead ? `<div class="day-head"><span>${esc(x.dayHead)}</span></div>` : ''}<div class="mr${x.color ? '' : ' ink'}" data-page="${x.page}" data-note="${i}"${x.color ? ` style="--c:rgb(${x.color.join(',')});--c-rgb:${x.color.join(', ')}"` : ''}>
                ${x.color ? '<span class="w lit" aria-hidden="true"></span>' : '<span class="w ink" aria-hidden="true"></span>'}
                <input type="checkbox" class="tick" data-tick="${i}" aria-label="Choose this one" hidden>
                <span class="mt"></span>
                <span class="when">${when(x.at)}</span>
                <button type="button" class="ib attach" data-attach="${i}" aria-label="Write a note about this">${ICON.note}</button>
                <button type="button" class="ib share" data-share="${i}" aria-label="Send this to another app">${ICON.share}</button>
                <button type="button" class="n go" data-page="${x.page}" aria-label="Go to page ${esc(r.pageName(x.page))}">${esc(r.pageName(x.page))}</button>
              </div></li>`,
        )
        .join('')}</ul>`;
    const tools = box.firstElementChild;
    this.markRows = rows;
    // (one listener on the pane, not one on each row: the pane is drawn again whenever the notes change, and a
    //  listener on a row that has been replaced is a button that does nothing)
    this.sel = this.sel || new Set();
    const bar = box.firstElementChild;
    const setSel = (on) => {
      this.selMode = on;
      for (const t of box.querySelectorAll('[data-tick]')) {
        t.hidden = !on;
        if (!on) t.checked = false;
      }
      if (!on) this.sel.clear();
      bar.querySelector('[data-act="sel"]').textContent = on ? 'Done' : 'Select';
      bar.querySelector('[data-act="sel-all"]').hidden = !on;
      bar.querySelector('[data-act="export-marks"]').hidden = !on;
      countSel();
    };
    const countSel = () => {
      const b = bar.querySelector('[data-act="export-marks"]');
      b.textContent = this.sel.size ? `Export ${this.sel.size}` : 'Export';
      b.disabled = !this.sel.size;
    };
    bar.querySelector('[data-act="sel"]').addEventListener('click', () => setSel(!this.selMode));
    bar.querySelector('[data-act="sel-all"]').addEventListener('click', () => {
      const all = this.sel.size < (this.markRows || []).length;
      this.sel.clear();
      if (all) for (let i = 0; i < (this.markRows || []).length; i++) this.sel.add(i);
      for (const t of box.querySelectorAll('[data-tick]')) t.checked = all;
      countSel();
    });
    bar.querySelector('[data-act="export-marks"]').addEventListener('click', () => this.exportMarks());
    box.addEventListener('change', (e) => {
      const t = e.target.closest('[data-tick]');
      if (!t) return;
      if (t.checked) this.sel.add(+t.dataset.tick);
      else this.sel.delete(+t.dataset.tick);
      countSel();
    });
    box.addEventListener(
      'click',
      (this.markActions ??= (e) => {
        const pl = e.target.closest('[data-play]');
        const sv = e.target.closest('[data-share-voice]');
        if (pl || sv) {
          e.stopPropagation();
          const x = (this.markRows || [])[+(pl ? pl.dataset.play : sv.dataset.shareVoice)];
          if (!x || !x.voice) return;
          if (pl) this.playVoiceRow(x, pl);
          else this.shareVoiceRow(x);
          return;
        }
        const sh = e.target.closest('[data-share]');
        const at = e.target.closest('[data-attach]');
        // ticking, or a tap while choosing: the row is a choice then, not a way to the page
        if (e.target.closest('[data-tick]')) {
          e.stopPropagation();
          return;
        }
        if (this.selMode && !sh && !at) {
          const t = e.target.closest('.mr') && e.target.closest('.mr').querySelector('[data-tick]');
          if (t) {
            e.stopPropagation();
            t.checked = !t.checked;
            t.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return;
        }
        if (!sh && !at) return;
        e.stopPropagation();
        const x = (this.markRows || [])[+(sh ? sh.dataset.share : at.dataset.attach)];
        if (!x) return;
        if (sh) this.shareMark(x);
        else this.openNote({ page: x.page, quote: x.text || '', u: (x.x0 + x.x1) / 2, v: (x.y0 + x.y1) / 2 });
      }),
    );
    for (const b of box.querySelectorAll('[data-note]')) {
      const x = rows[+b.dataset.note];
      const slot = b.querySelector('.mt');
      const say = (t) => {
        // the words the highlighter lies on, kept with the stroke when it was drawn, or found under it now
        x.text = x.strokes
          .map((s) => (s.t != null || !t ? s.t : wordsUnder(t, s)))
          .filter(Boolean)
          .join(' ')
          .replace(/(\p{L})[-\u00ad¬] (?=\p{Ll})/gu, '$1');
        if (x.text) {
          slot.innerHTML = `<mark>${esc(x.text)}</mark>`;
          tools.hidden = false;
          return;
        }
        // No words: either a drawing (the pen, the pencil), or a highlight on a page that has no text at all. Either
        // way it is shown as it looks, and it says what it is - never passed off as highlighted words.
        const said = x.color ? 'Highlighted words on a page with no text to copy' : 'A drawing on the page';
        slot.innerHTML = `<span class="ink-say">${said}</span>`;
        const c = document.createElement('canvas');
        slot.prepend(c);
        scrap(c, x, ink.aspect);
      };
      if (!x.color) {
        // A drawing round a passage is an excerpt: snap its outline to the lines it covers, take their words, and show
        // the piece of the page with those words under it. A drawing round nothing with text stays a drawing.
        // Even with no words in hand, what she wants to see is the page inside the loop, not a loop on nothing: the
        // crop of the page the stroke encloses, with her ink on it. The words, when they come, tighten the crop to the
        // lines it covers and become its caption.
        // What she sees for a drawing is the piece of the page it encloses, with her ink on it: a loop round a passage
        // shows the passage, circled. The crop is the stroke's own boundary (so the loop is in the picture), and the
        // lines the loop covers become its caption - taken from the page's logical text, never from the shaped glyphs
        // kept on the stroke for search and export.
        const draw = (words) => {
          slot.innerHTML = '';
          const c = document.createElement('canvas');
          slot.prepend(c);
          scrapPage(c, x, r, ink.aspect);
          if (words) {
            slot.append(said(words));
            tools.hidden = false;
          }
        };
        const kept = logical(
          x.strokes
            .map((s) => s.t)
            .filter(Boolean)
            .join(' ')
            .replace(/(\p{L})[-\u00ad\u00ac] (?=\p{Ll})/gu, '$1'),
        );
        if (kept) x.text = kept; // (for search, copy and the export - not for the caption)
        const snap = (t) => {
          const lines = (t && t.lines ? t.lines : []).filter((l) => over(l, x));
          const words = lines.length
            ? logical(
                lines
                  .map((l) => t.str.slice(l.a, l.b).trim())
                  .filter(Boolean)
                  .join(' ')
                  .replace(/(\p{L})[-\u00ad\u00ac] (?=\p{Ll})/gu, '$1'),
              )
            : '';
          if (words) x.text = words;
          if (lines.length) {
            // the frame holds the loop AND the passage it encloses: the lines can run past the stroke on either side,
            // and a picture that cuts the passage in half is not the excerpt she made
            x.snap = {
              x0: Math.min(x.x0, ...lines.map((l) => l.x0)),
              x1: Math.max(x.x1, ...lines.map((l) => l.x1)),
              y0: Math.min(x.y0, ...lines.map((l) => l.y0)),
              y1: Math.max(x.y1, ...lines.map((l) => l.y1)),
            };
            x.lines = lines; // (the crop keeps these whole, never cutting one in half)
            x.nearLines = t.lines; // (every line on the page: the crop's edges must not cut one it does not enclose)
          }
          draw(words);
        };
        if (r.text) {
          const t = r.text.words(x.page, snap);
          if (t) snap(t);
          else draw('');
        } else draw('');
      } else if (x.strokes.every((s) => s.t != null)) say(null);
      else {
        const t = r.text.words(x.page, say);
        if (t) say(t);
        else if (!r.doc) say(null);
      }
    }
    tools.firstElementChild.addEventListener('click', () => {
      const lines = rows.filter((x) => x.text).map((x) => `${x.text} (${r.pageName(x.page)})`);
      this.copy(`${[meta.author, meta.title].filter(Boolean).join(', ')}\n\n${lines.join('\n\n')}`);
    });
    for (const f of box.querySelectorAll('[data-flag]')) {
      typing(f);
      f.addEventListener('change', () => {
        const names = { ...(meta.flagNames || {}) };
        const v = f.value.trim();
        if (v) names[f.dataset.flag] = v;
        else delete names[f.dataset.flag];
        meta.flagNames = names;
        store.putBook(meta).catch(() => {});
        r.syncFlags();
      });
    }
    if (written.html) {
      box.insertAdjacentHTML(
        'afterbegin',
        `<div class="written-box"><h3>Your notes<span class="n">${written.count}</span></h3><ul class="rows notes written">${written.html}</ul></div>`,
      );
      this.bindWrittenRows(box);
    }
  }

  // ------------------------------------------------------------------ words picked up
  showPicked() {
    $('tr-chip').hidden = false; // (always reachable, wherever the words were picked)
    const el = $('picked');
    // words: to copy, to highlight, to look for. A highlight: to copy, in another colour, to the bin; in the margin beside it
    const { lit } = this.app.reader;
    el.classList.toggle('beside', !!lit);
    for (const b of el.children) b.hidden = b.dataset.act !== 'copy' && !!lit !== !!b.dataset.dye;
    if (lit) el.querySelector('[data-dye="next"] .dot').style.background = lit.dye.ui;
    for (const b of el.querySelectorAll('[data-mark]')) {
      const c = inkSettings.markerColor(b.dataset.mark);
      b.firstElementChild.style.background = c.ui;
      nameIt(b, `Highlight, ${c.name.toLowerCase()}`);
    }
    this.closePopovers();
    el.hidden = false;
    this.placePicked();
  }

  hidePicked() {
    $('picked').hidden = true;
    $('tr-chip').hidden = true;
  }

  /** Over the words, or under them where there is no room. */
  placePicked() {
    const el = $('picked');
    if (el.hidden) return;
    const box = this.app.reader.pickedBox();
    if (!box) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (box.side) {
      // (outside the text: beyond its edge, as far as the screen goes)
      const x = box.side > 0 ? box.edge + 12 : box.edge - w - 12;
      el.style.left = `${Math.round(clamp(x, 8, W - w - 8))}px`;
      el.style.top = `${Math.round(clamp((box.t + box.b) / 2 - h / 2, 8, H - h - 8))}px`;
      return;
    }
    const over = box.t - h - 22;
    const under = box.b + 26;
    el.style.left = `${Math.round(clamp((box.l + box.r) / 2 - w / 2, 8, W - w - 8))}px`;
    el.style.top = `${Math.round(over > 8 ? over : under + h < H - 8 ? under : clamp(over, 8, H - h - 8))}px`;
  }

  /**
   * One mark out of the book, to another app: the piece of the page it lies on, with her ink on it, as a picture, and
   * her words about it as the text - one share, so Day One (or Files, or a note) gets both together.
   */
  async shareMark(x) {
    const r = this.app.reader;
    let blob = null;
    try {
      const cv = await cutOut(x, r, 1200);
      blob = await new Promise((ok) => cv.toBlob((b) => ok(b), 'image/png'));
    } catch {}
    if (!blob) {
      this.toast('The picture of it could not be made.', 3200);
      return;
    }
    const mine = await this.noteForMark(x).catch(() => '');
    const said = [x.text || '', mine].map((v) => String(v || '').trim()).filter(Boolean).join('\n\n');
    const title = (r.meta && r.meta.title) || 'Folio';
    const name = `${title} — page ${r.pageName(x.page)}.png`.replace(/[\\/:*?"<>|]/g, '-');
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: said, title: name });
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
    if (said) this.copy(said);
    this.toast(said ? 'Picture saved, and the words copied beside it.' : 'Picture saved.', 3800);
  }

  /**
   * The marks she ticked, out in one file: a Markdown file in page order, each one with its page, its words, its
   * picture where it has one, and her note beneath it - zipped with the pictures so nothing is lost on the way.
   */
  async exportMarks() {
    const r = this.app.reader;
    const all = this.markRows || [];
    const want = [...(this.sel || [])].filter((i) => all[i]).sort((a, b) => a - b);
    if (!want.length) return;
    const meta = r.meta || {};
    const title = meta.title || 'Folio';
    const slug = String(title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'book';
    const pages = meta.pages || (r.doc && r.doc.numPages) || '';
    const day = new Date().toISOString().slice(0, 10);
    const files = [];
    const mineOf = await this.notesForMarks(all).catch(() => new Map());
    // (shaped for a vault: frontmatter, one file per book, pictures in attachments/, a tag for each page)
    const md = [
      '---',
      `title: ${JSON.stringify(title)}`,
      ...(meta.author ? [`author: ${JSON.stringify(meta.author)}`] : []),
      ...(pages ? [`pages: ${pages}`] : []),
      `exported: ${day}`,
      `tags: [folio, ${slug}]`,
      '---',
      '',
      `# ${title}`,
      '',
      `${want.length} ${want.length === 1 ? 'mark' : 'marks'}, in page order.`,
      '',
    ];
    let n = 0;
    for (const i of want) {
      const x = all[i];
      n++;
      const where = r.pageName(x.page);
      md.push(`## Page ${where}`, '', `#page-${String(where).replace(/\s+/g, '-')}`, '');
      if (x.voice) {
        // a recording goes in the zip beside the pictures, with a line pointing at it
        const out = await voice.portable(x.voice.blob).catch(() => ({ blob: x.voice.blob, type: x.voice.mime || 'audio/mp4', ext: 'm4a' }));
        const name = `${slug}-${String(n).padStart(2, '0')}-page-${String(where).replace(/[^\w\u0600-\u06ff-]/g, '')}.${out.ext}`;
        files.push({ name: `attachments/${name}`, blob: out.blob });
        md.push(`[Recording — page ${where} (${mmss(x.voice.ms)})](attachments/${name})`, '');
        md.push('---', '');
        continue;
      }
      let cv = null;
      try {
        cv = await cutOut(x, r, 1200);
      } catch {}
      if (cv) {
        const blob = await new Promise((ok) => cv.toBlob((b) => ok(b), 'image/png'));
        if (blob) {
          const name = `${String(n).padStart(2, '0')}-page-${String(where).replace(/[^\w\u0600-\u06ff-]/g, '')}.png`;
          files.push({ name: `attachments/${name}`, blob });
          md.push(`![Page ${where}](attachments/${name})`, '');
        }
      }
      if (x.text) md.push(`> ${x.text}`, '');
      else md.push('_A drawing on the page._', '');
      const mine = mineOf.get(i) || '';
      if (mine) md.push(mine, '');
      md.push('---', '');
    }
    const words = (await store.allWords().catch(() => [])).filter((w) => w.bookId === meta.id);
    if (words.length) {
      const langName = (k) => (LANGS.find((l) => l.k === k) || {}).name || k || '?';
      md.push('## Words', '');
      const groups = [];
      for (const w of words) {
        const k = `${w.from || '?'}>${w.to || '?'}`;
        let g = groups.find((x) => x.k === k);
        if (!g) groups.push((g = { k, rows: [] }));
        g.rows.push(w);
      }
      for (const g of groups) {
        const [f, t] = g.k.split('>');
        md.push(`### ${langName(f)} → ${langName(t)}`, '');
        for (const w of g.rows.slice().sort((a, b) => String(a.word).localeCompare(String(b.word)))) {
          md.push(`- **${w.word}** — ${w.translation || ''} *(page ${r.pageName(w.page)})*`);
          if (w.sentence) md.push(`  > ${w.sentence}`);
        }
        md.push('');
      }
      md.push('---', '');
    }
    const base = `${title} — highlights`.replace(/[\\/:*?"<>|]/g, '-');
    files.unshift({ name: `${base}.md`, blob: new Blob([md.join('\n')], { type: 'text/markdown' }) });
    let zipBlob = null;
    try {
      zipBlob = await zip(files);
    } catch {}
    if (!zipBlob) {
      this.toast('The file could not be made.', 3200);
      return;
    }
    const out = new File([zipBlob], `${base}.zip`, { type: 'application/zip' });
    if (navigator.canShare && navigator.canShare({ files: [out] })) {
      try {
        await navigator.share({ files: [out], title: `${base}.zip` });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(out);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    this.toast(`Saved: ${base}.zip (${files.length} files)`, 3800);
  }

  /** A recording plays where it is listed, one at a time. */
  playVoiceRow(x, btn) {
    if (!this.markAudio) {
      this.markAudio = new Audio();
      this.markAudio.addEventListener('ended', () => {
        for (const b of document.querySelectorAll('[data-play]')) b.innerHTML = ICON.play;
      });
    }
    if (btn.dataset.on === '1') {
      this.markAudio.pause();
      btn.dataset.on = '';
      btn.innerHTML = ICON.play;
      return;
    }
    for (const b of document.querySelectorAll('[data-play]')) {
      b.dataset.on = '';
      b.innerHTML = ICON.play;
    }
    if (!x.voiceUrl) x.voiceUrl = URL.createObjectURL(x.voice.blob);
    this.markAudio.src = x.voiceUrl;
    this.markAudio.play().catch(() => {});
    btn.dataset.on = '1';
    btn.innerHTML = ICON.stop;
  }

  /** The recording, out to another app, as the audio file it is. */
  async shareVoiceRow(x) {
    const v = x.voice;
    if (!v || !v.blob) return;
    const out = await voice.portable(v.blob).catch(() => ({ blob: v.blob, type: v.mime || 'audio/mp4', ext: 'm4a' }));
    const title = (this.app.reader.meta && this.app.reader.meta.title) || 'Folio';
    const name = `${x.voiceTitle || title}.${out.ext}`.replace(/[\\/:*?"<>|]/g, '-');
    const file = new File([out.blob], name, { type: out.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: name });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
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
    this.toast('Saved: ' + name, 3200);
  }

  /** Her own words about a mark: the nearest note on that page, and only if it is near enough to belong to it. */
  async noteForMark(x) {
    const r = this.app.reader;
    const list = await this.writtenNotes(r.meta.id).catch(() => []);
    const near = list
      .filter((n) => n.page === x.page && n.text && n.u != null)
      .map((n) => ({ n, d: gap(x, n) }))
      .filter((v) => v.d <= 0.05)
      .sort((a, b) => a.d - b.d);
    return near.length ? near[0].n.text : '';
  }

  /**
   * One note, one mark: each note goes to the nearest mark that wants it, so a note written between two marks is
   * not printed under both of them in an export.
   */
  async notesForMarks(rows) {
    const r = this.app.reader;
    const list = await this.writtenNotes(r.meta.id).catch(() => []);
    const out = new Map();
    const taken = new Set();
    for (const n of list) {
      if (!n.text || n.u == null) continue;
      let best = -1;
      let bestD = Infinity;
      rows.forEach((x, i) => {
        if (x.page !== n.page || taken.has(i)) return;
        const d = gap(x, n);
        if (d <= 0.05 && d < bestD) {
          best = i;
          bestD = d;
        }
      });
      if (best >= 0) {
        taken.add(best);
        out.set(best, n.text);
      }
    }
    return out;
  }
}

/**
 * The page's words as text a person reads. The text layer hands back shaped glyphs in visual order (Arabic comes out
 * reversed and in presentation forms), so they are put back into letters and into reading order before they are shown,
 * copied or exported.
 */
function logical(str) {
  const s = String(str || '');
  if (!/[\u0591-\u07FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s)) return s.normalize('NFKC');
  return [...s.normalize('NFKC')].reverse().join('');
}

/** The page's own words, as the caption under a mark's picture: two lines of them, never a label about the mark. */
function said(words) {
  const el = document.createElement('span');
  el.className = 'ink-say words';
  const t = String(words || '').replace(/\s+/g, ' ').trim();
  el.textContent = t.length > 120 ? `${t.slice(0, 118)}…` : t;
  return el;
}

/**
 * The rows as a reading history: a heading wherever the day changes, so the times under it are that day's reading. The
 * heading rides on the row itself (dayHead), so every index the panel uses for its buttons stays the same.
 */
function withDays(rows) {
  let day = null;
  return rows.map((x) => {
    const at = x.at || (x.voice && x.voice.madeAt) || null;
    const key = at ? new Date(at).toDateString() : null;
    if (!key || key === day) return x;
    day = key;
    return { ...x, dayHead: dayName(at) };
  });
}

/** A day as a reader says it: Today, Yesterday, or the date. */
function dayName(ms) {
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

/** When a mark was made, as a reader wants to read it: the time today, the day too once it is another day. */
function when(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return same ? `${hh}:${mm}` : `${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' })} · ${hh}:${mm}`;
}

/** Is this line of text mostly inside that drawing's box? (a line the hand passed over, not one it brushed) */
function over(line, x) {
  const w = Math.min(line.x1, x.x1) - Math.max(line.x0, x.x0);
  const h = Math.min(line.y1, x.y1) - Math.max(line.y0, x.y0);
  if (w <= 0 || h <= 0) return false;
  const area = (line.x1 - line.x0) * (line.y1 - line.y0) || 1;
  return (w * h) / area >= 0.4;
}

/** How far a note stands from a mark's box: zero when it is inside it. */
function gap(x, n) {
  const dx = Math.max(x.x0 - n.u, 0, n.u - x.x1);
  const dy = Math.max(x.y0 - n.v, 0, n.v - x.y1);
  return Math.hypot(dx, dy);
}

/** The piece of the page a mark lies on, with her ink on it, cut out at a size worth sending. */
async function cutOut(note, reader, width) {
  const { canvas } = await pagePicture(reader, note.page, { width });
  const box = note.snap || note; // (a drawing round a passage is cut to the passage it covers)
  const pad = 0.02;
  const x0 = Math.max(0, box.x0 - pad);
  const x1 = Math.min(1, box.x1 + pad);
  const y0 = Math.max(0, box.y0 - pad);
  const y1 = Math.min(1, box.y1 + pad);
  const sx = Math.round(x0 * canvas.width);
  const sy = Math.round(y0 * canvas.height);
  const sw = Math.max(1, Math.round((x1 - x0) * canvas.width));
  const sh = Math.max(1, Math.round((y1 - y0) * canvas.height));
  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  out.getContext('2d').drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
  return out;
}

/**
 * One page render at a time, and only the page just used is kept: a row that needs the page again takes it from there.
 * A phone cannot hold a rendered page per row - a page at 2000px is about 22MB, and a column of rows is a crash, which
 * is what a per-row render at full width was.
 */
const pagePics = new Map(); // book|page -> canvas
let pagePicsBusy = Promise.resolve();
function pagePicFor(reader, page, width) {
  const id = `${(reader.meta && reader.meta.id) || ''}|${page}`;
  const run = async () => {
    const had = pagePics.get(id);
    if (had) return had;
    const { canvas } = await pagePicture(reader, page, { width });
    pagePics.clear(); // (one page in hand at most)
    pagePics.set(id, canvas);
    return canvas;
  };
  const p = pagePicsBusy.then(run, run);
  pagePicsBusy = p.then(
    () => {},
    () => {},
  );
  return p;
}

/**
 * The marked passage as it appears on the page: the page itself, cropped to the mark, with her ink on it. This is what
 * a mark should look like in the panel - one picture of the passage, words and mark together - rather than a bare
 * stroke with the words written out underneath it as a separate paragraph.
 */
async function scrapPage(cv, note, reader, aspect) {
  const box = note.snap || note;
  // (room round the mark: a loop is drawn on its own boundary, so without the margin its stroke would fall outside the
  // picture and the row would show a passage with no loop round it)
  const pad = 0.022;
  let x0 = Math.max(0, box.x0 - pad);
  let y0 = Math.max(0, box.y0 - pad * aspect);
  let x1 = Math.min(1, box.x1 + pad);
  let y1 = Math.min(1, box.y1 + pad * aspect);
  // An edge that lands in the middle of a printed line leaves a sliver of it in the picture - the tops of the next
  // line's letters under the writing, or a cut letter at the top. So an edge that would cut a line goes past it.
  const enc = (note.lines || []).filter((l) => l.x0 != null);
  for (const l of enc) if (y0 > l.y0 && y0 < l.y1) y0 = Math.max(0, l.y0 - 0.004);
  // (a line box ends at the baseline and the tails hang below it, so the last line gets room under its own box)
  if (enc.length) y1 = Math.min(1, Math.max(y1, Math.max(...enc.map((l) => l.y1)) + 0.020));
  const w = Math.max(0.01, x1 - x0);
  const h = Math.max(0.01, y1 - y0);
  // (as wide as the row, and no taller than it - the same sizing the drawing thumbnails use)
  const page = Math.min(560, 284 / w, (110 * aspect) / h);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = page * dpr;
  cv.width = Math.max(1, Math.round(w * W));
  cv.height = Math.max(1, Math.round((h * W) / aspect));
  cv.style.width = `${cv.width / dpr}px`;
  cv.style.height = `${cv.height / dpr}px`;
  const c = cv.getContext('2d');
  // her ink first, so the mark is never an empty box while the page is being drawn: the page then goes under it
  const ink = () => {
    c.save();
    c.globalCompositeOperation = 'multiply';
    c.translate(-x0 * W, (-y0 * W) / aspect);
    for (const st of note.strokes) drawStroke(c, st, W, W / aspect);
    c.restore();
  };
  const paper = () => {
    c.save();
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#eeedea';
    c.fillRect(0, 0, cv.width, cv.height);
    c.restore();
  };
  paper();
  ink();
  // The page is rendered for this crop alone, straight from the book's own PDF, at the size the row needs. Nothing about
  // the screen can matter then: not the panel covering the book, not the leaf being curved, not the page's picture being
  // out of hand. The same picture is what the export uses, so a row and the printed page show the same thing.
  try {
    if (document.hidden) return; // (nothing is on screen to see it: no page is drawn in the background)
    const wide = Math.round(Math.min(1100, Math.max(760, cv.width / Math.max(0.05, w))));
    const pic = await pagePicFor(reader, note.page, wide);
    if (pic && pic.width) {
      c.save();
      c.globalCompositeOperation = 'source-over';
      c.drawImage(pic, x0 * pic.width, y0 * pic.height, w * pic.width, h * pic.height, 0, 0, cv.width, cv.height);
      c.restore();
      return; // (the render carries her ink with it)
    }
  } catch {
    /* (no page to be had: the sheet and her ink still show what the mark is) */
  }
}

/** A look at what was written: cut out of the page, on its own. */
function scrap(cv, note, aspect) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pad = 0.012;
  const x0 = Math.max(0, note.x0 - pad);
  const y0 = Math.max(0, note.y0 - pad * aspect);
  const w = Math.min(1, note.x1 + pad) - x0;
  const h = Math.min(1, note.y1 + pad * aspect) - y0;
  // (as large as on the page, but no larger than the row)
  // (the row's width, and no taller than the row: h is a share of the page's height, so the page's own width at
  //  that height is h * page / aspect - which is what this solves for, the other way up it squashed the crop flat)
  const page = Math.min(560, 284 / w, (110 * aspect) / h);
  const W = page * dpr;
  cv.width = Math.max(1, Math.round(w * W));
  cv.height = Math.max(1, Math.round((h * W) / aspect));
  cv.style.width = `${cv.width / dpr}px`;
  cv.style.height = `${cv.height / dpr}px`;
  const c = cv.getContext('2d');
  c.fillStyle = '#eeedea';
  c.fillRect(0, 0, cv.width, cv.height);
  c.globalCompositeOperation = 'multiply';
  c.translate(-x0 * W, (-y0 * W) / aspect);
  for (const s of note.strokes) drawStroke(c, s, W, W / aspect);
}
