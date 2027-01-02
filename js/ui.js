// The interface over the room: the bar, the tray under an open book, what opens from them, and messages. Its parts: light and room (ui-room.js), arranging and adding (ui-shelf.js), the tools (ui-ink.js), the
// panel with every book, one book, a shelf or the settings (ui-panel.js), an open book's search, contents and notes
// (ui-book.js), how a book made from a text is set (ui-type.js). Its pictures: ui-pictures.js.

import { ICON, setIcon, nameIt } from './icons.js';
import { clamp } from './anim.js';
import { pageOf } from './leaves.js';
import { $, esc, fill, typing } from './ui-common.js';
import { RoomUI } from './ui-room.js';
import { ShelfUI } from './ui-shelf.js';
import { InkUI } from './ui-ink.js';
import { PanelUI } from './ui-panel.js';
import { BookUI } from './ui-book.js';
import { TypeUI } from './ui-type.js';
import { CatalogueUI } from './ui-catalogue.js';

import { NotesUI } from './ui-notes.js';
import { ExtraUI } from './ui-extras.js';
import { ReadingUI } from './ui-reading.js';


// what opens from a button, and that button
const POPS = { 'add-menu': 'add-btn', 'arrange-pop': 'sort-btn', 'light-pop': 'light-btn', goto: 'rb-pages', 'ink-pop': null, 'rb-menu': 'rb-more', 'tray-menu': 'rb-tray-more', 'tr-pop': null };

export class UI {
  constructor(app) {
    this.app = app;
    this.body = document.body;
    this.panel = $('panel');
    this.panelBody = $('panel-body');
    this.panelMode = null;
    this.popped = null; // the popover that is open: { id, by }
    for (const el of document.querySelectorAll('[data-i]')) setIcon(el, el.dataset.i, el.dataset.n);
    this.bind();
    this.initShelf();
    this.initRoom();
    this.initInk();
    this.initPanel();
    this.initBook();
    this.initNotes();
    this.initExtras();
    this.initReading();
  }

  bind() {
    const r = () => this.app.reader;
    const on = (id, fn) => $(id).addEventListener('click', fn);
    on('case-btn', () => this.app.bookcase.toggle()); // one step back from the table
    on('rb-close', () => r().close());
    on('rb-prev', () => r().prev());
    on('rb-next', () => r().next());
    on('rb-bookmark', () => r().toggleBookmark());
    on('rb-back', () => r().returnToFinger());
    // no tool: to turn and move the pages
    on('rb-hand', () => {
      if (r().tool) r().setTool(r().tool);
      this.pokeChrome();
    });
    on('rb-undo', () => r().undo());
    on('rb-redo', () => r().undo(true));
    on('rb-mag', () => this.app.toggleMagnifier());
    on('rb-pages', () => this.toggleGoto());
    // the tray is one long row now: it says, at its two edges, which way there is still more to reach
    const tools = document.querySelector('#tray .tray-tools');
    if (tools) {
      const edges = () => {
        const max = tools.scrollWidth - tools.clientWidth;
        tools.toggleAttribute('data-more-left', tools.scrollLeft > 2);
        tools.toggleAttribute('data-more-right', tools.scrollLeft < max - 2);
      };
      tools.addEventListener('scroll', edges, { passive: true });
      window.addEventListener('resize', edges);
      this.syncTrayEdges = edges;
      edges();
    }
    on('bar-name', () => {
      if (this.app.reader.isOpen) this.openBook();
      else this.openShelfPanel(this.app.shelf.rows[this.app.shelf.r]);
    });
    on('flag-tip', () => this.flagTipGo && this.flagTipGo());

    // to a page: slide, or type its number
    const range = $('goto-range');
    const num = $('goto-num');
    const go = () => {
      this.toggleGoto(false);
      r().goToPage(+range.value);
    };
    range.addEventListener('input', () => {
      num.value = r().pageName(+range.value);
      fill(range);
    });
    num.addEventListener('input', () => {
      const p = num.value.trim() && r().nums.page(num.value, +range.value);
      if (!p) return;
      range.value = p;
      fill(range);
    });
    // a tap on the number empties it for a new one (the old one stays in grey, and comes back if none is typed)
    num.addEventListener('focus', () => {
      num.placeholder = num.value;
      num.value = '';
    });
    num.addEventListener('blur', () => (num.value ||= num.placeholder));
    // what is printed on this page, where Folio couldn't tell: from here on the pages are called by that
    const own = $('goto-own');
    typing(own);
    own.addEventListener('change', () => {
      const v = parseInt(own.value, 10);
      r().numberPage(+range.value, Number.isFinite(v) ? v : null);
      this.syncGoto();
    });
    range.addEventListener('change', go);
    typing(num, go);
    range.addEventListener('keydown', (e) => e.key !== 'Escape' && e.stopPropagation());

    // a finger that came down on a slider but went on to scroll leaves it as it was
    let held = null;
    document.addEventListener('pointerdown', (e) => (held = e.pointerType === 'touch' && e.target.type === 'range' ? { f: e.target, v: e.target.value } : null), true);
    document.addEventListener(
      'pointercancel',
      () => {
        const h = held;
        held = null;
        if (!h) return;
        const back = () => {
          if (h.f.value === h.v || !h.f.isConnected) return;
          h.f.value = h.v;
          for (const t of ['input', 'change']) h.f.dispatchEvent(new Event(t, { bubbles: true }));
        };
        back();
        setTimeout(back, 60); // (a browser may set it once more as the touch ends)
      },
      true,
    );

    // the bars stay while the mouse is on them, or a finger holds a button
    for (const el of [$('bar'), $('tray')]) {
      el.addEventListener('pointerdown', () => this.reading && this.pokeChrome());
      el.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'mouse') this.chromeHover = true;
      });
      el.addEventListener('pointerleave', () => {
        this.chromeHover = false;
        if (this.reading) this.pokeChrome(1800);
      });
    }
  }

  get reading() {
    return this.body.dataset.mode === 'reading';
  }

  // ------------------------------------------------------------------ what opens from a button
  /** Open or close a popover beside the button it belongs to; opening one closes the others. */
  pop(id, force, by = POPS[id]) {
    const el = $(id);
    const show = force ?? el.hidden;
    for (const k in POPS) if (!show ? k === id : k !== id) this.shut(k);
    if (!show) return false;
    el.hidden = false;
    this.popped = { id, by };
    if ($(by)) $(by).setAttribute('aria-expanded', 'true');
    if (this.app.tabbing) el.focus({ preventScroll: true });
    return true;
  }

  shut(id) {
    const el = $(id);
    if (el.hidden) return;
    el.hidden = true;
    const by = this.popped && this.popped.id === id ? this.popped.by : POPS[id];
    if ($(by)) $(by).setAttribute('aria-expanded', 'false');
    if ($(by) && this.app.tabbing && (el.contains(document.activeElement) || document.activeElement === document.body)) $(by).focus();
    if (this.popped && this.popped.id === id) this.popped = null;
  }

  /** Stand it by its button: under one in the bar, over one in the tray. (Once its content is there.) */
  placePop() {
    if (!this.popped) return;
    const el = $(this.popped.id);
    const b = $(this.popped.by).getBoundingClientRect();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const top = b.top < H / 2;
    const x = !top ? b.left + b.width / 2 - w / 2 : b.left < W / 2 ? b.left - 4 : b.right - w + 4;
    el.style.left = `${Math.round(clamp(x, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = top ? `${Math.round(b.bottom + 9)}px` : 'auto';
    // (the colour row sits on the tray, and a panel dropped to the tray's own top left a strip of it showing)
    const row = document.getElementById('ink-row');
    const foot = row && !row.hidden ? row.getBoundingClientRect().top : $('tray').getBoundingClientRect().top;
    el.style.bottom = top ? 'auto' : `${Math.round(H - foot + (this.popped.id === 'ink-pop' ? 8 : 10))}px`;
    el.style.setProperty('--from', top ? '-8px' : '8px');
    // A tall panel (the pen's, on a phone) must still be reachable end to end: it is never taller than the screen, and
    // its top never goes above the screen's own edge - it scrolls inside itself instead of hanging off the top.
    if (this.popped.id === 'ink-pop') {
      const room = H - 16;
      el.style.maxHeight = `${room}px`;
      el.style.overflowY = 'auto';
      el.style.overscrollBehavior = 'contain';
      const h = Math.min(el.scrollHeight, room);
      const want = top ? b.bottom + 9 : Math.min(b.top - 9 - h, H - 8 - h);
      el.style.top = `${Math.round(clamp(want, 8, Math.max(8, H - 8 - h)))}px`;
      el.style.bottom = 'auto';
    }
  }

  /** A ring at a spot on a page, for a moment: where a note she tapped in the list is written. */
  flashSpot(page, u, v) {
    const r = this.app && this.app.reader;
    if (!r || !r.isOpen || !r.pagePx) return;
    const at = r.pagePx(page, u, v);
    if (!at) return;
    const el = document.createElement('div');
    el.className = 'spot-ring';
    el.setAttribute('aria-hidden', 'true');
    el.style.left = `${Math.round(at[0])}px`;
    el.style.top = `${Math.round(at[1])}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }

  /** Close whatever popover is open. True if one was. */
  closePopovers() {
    const was = !!this.popped;
    for (const k in POPS) this.shut(k);
    return was;
  }

  /** Esc: close the last thing opened. True if there was one. */
  escape() {
    if (this.closePopovers()) return true;
    if (!this.panelMode) return false;
    this.closePanel();
    return true;
  }

  // ------------------------------------------------------------------ the bar
  /** In a bookcase, the name of the shelf you are at stands in the bar. */
  /** Before the bookcase, or at the table. */
  setCase(on) {
    const b = $('case-btn');
    if (b) b.setAttribute('aria-pressed', String(!!on));
    this.syncInfo();
  }

  /** "i" tells of one book; before the bookcase there is one only when it is drawn out of its row. */
  syncInfo() {
    const { app } = this;
    const btn = $('details-btn');
    if (!app.bookcase || !app.bookcase.open) {
      if (btn) btn.disabled = !app.metas.length;
      return;
    }
    const m = app.meantMeta ? app.meantMeta() : null;
    if (btn) btn.disabled = !m;
    if (this.panelMode !== 'details' || (m && m.id === this.detailsOf)) return;
    if (m && this.openDetails) this.openDetails(m);
    else if (this.closePanel) this.closePanel();
  }

  /** While something is carried: what it is, in the line a word about it goes. */
  carrying(sign) {
    const t = $('toast');
    if (this.taken) this.taken(false);
    clearTimeout(this.toastT);
    t.style.setProperty('--p', 0);
    t.firstElementChild.innerHTML = `<span class="bin">${sign}</span>`;
    t.classList.add('on');
  }

  setShelfName(name) {
    this.shelfName = Array.isArray(name) ? name.join(' / ') : name || '';
    this.syncName();
  }

  syncName() {
    const m = this.reading && this.app.reader.meta;
    const name = m ? m.title : this.reading ? '' : this.shelfName;
    $('bar-name').textContent = name || '';
    $('bar-name').hidden = !name;
    this.syncFinder();
    $('type-btn').hidden = !(m && m.text);
    nameIt($('now-btn'), this.reading ? 'Contents and notes' : 'All books');
    nameIt($('find-btn'), this.reading ? 'Search in this book' : 'Search your books');
  }

  setCount(n) {
    $('empty').hidden = n > 0;
    for (const id of ['details-btn', 'now-btn', 'find-btn', 'sort-btn', 'case-btn']) $(id).disabled = n === 0;
  }

  setTheme(theme) {
    this.body.dataset.theme = theme;
    this.syncRoom();
  }

  // ------------------------------------------------------------------ the bars over an open book
  // They fade after a few seconds of reading, at once when you turn a page or begin to write. Back they come for a tap in
  // the middle of the page, a touch at the top or bottom edge, the mouse near either, or a key. With a tool in hand, its
  // tip stays in view at the foot of the page; a tap on it brings back the tray.
  setReading(on) {
    this.body.dataset.mode = on ? 'reading' : 'shelf';
    if (this.readingChanged) this.readingChanged(); // (the slip above the shelf comes and goes with the book)
    if (!on) delete this.body.dataset.tool;
    this.closePopovers();
    $('tray').hidden = !on;
    requestAnimationFrame(() => this.syncTrayEdges && this.syncTrayEdges());
    this.syncName();
    this.lasting = on; // (a book just opened: the bars wait for the first page you turn)
    this.pokeChrome();
  }

  setChrome(shown) {
    if (shown) delete this.body.dataset.chrome;
    else this.body.dataset.chrome = 'hidden';
    if (this.syncMiniName) this.syncMiniName();
  }

  get chromeHidden() {
    return this.body.dataset.chrome === 'hidden';
  }

  /** Show the bars, and let them fade after `ms` of quiet. */
  pokeChrome(ms = 3200) {
    this.setChrome(true);
    clearTimeout(this.chromeT);
    if (this.reading && !this.lasting) this.chromeT = setTimeout(() => this.restChrome(), ms);
  }

  /** Let the bars fade now, unless something holds them. */
  restChrome() {
    clearTimeout(this.chromeT);
    this.lasting = false;
    if (!this.reading) return this.setChrome(true);
    if (this.chromeHeld()) this.chromeT = setTimeout(() => this.restChrome(), 1200);
    else this.setChrome(false);
  }

  toggleChrome() {
    if (this.chromeHidden) this.pokeChrome();
    else if (!this.chromeHeld()) {
      clearTimeout(this.chromeT);
      this.lasting = false;
      this.setChrome(false);
    }
  }

  chromeHeld() {
    const r = this.app.reader;
    return !!(this.panelMode || this.chromeHover || this.popped || !r || !r.isOpen || r.phase !== 'reading');
  }

  /** A stroke begins: everything makes room. */
  writing() {
    this.closePopovers();
    clearTimeout(this.chromeT);
    this.lasting = false;
    this.setChrome(false);
  }

  updateReaderBar(s) {
    this.barState = s;
    const { left, right } = s;
    const name = (n) => (n ? this.app.reader.pageName(n) : '');
    // (where she is in the file, said as a position in the file: the number printed on the page is the book's own and
    //  does not have to agree with it, so the toolbar says "15 / 240" and calls itself the file's page)
    const { meta } = this.app.reader;
    const total = meta && meta.pages ? meta.pages : null;
    const here = left && right ? `${name(left)}–${name(right)}` : name(left ?? right);
    $('rb-left').textContent = here;
    $('rb-right').textContent = total ? `/ ${total}` : '';
    $('rb-pages').querySelector('i').hidden = true;
    $('rb-pages').setAttribute('aria-label', total ? `File page ${name(left ?? right)} of ${total}` : 'Go to a page');
    $('rb-bookmark').setAttribute('aria-pressed', String(s.bookmarked));
    $('rb-prev').disabled = !s.canPrev;
    $('rb-next').disabled = !s.canNext;
    $('rb-undo').disabled = !s.undo;
    $('rb-redo').disabled = !s.redo;
    // (as wide as it gets in this book: the tools beside it stay where they are)
    const wide = meta ? `${2 * String(meta.pages).length + 6.4}ch` : '';
    if ($('rb-pages').style.minWidth !== wide) $('rb-pages').style.minWidth = wide;
    this.syncTools(s.tool);
    if (this.popped && this.popped.id === 'goto') this.syncGoto();
  }

  /** After a jump: `page` is where you were reading, to go back to (null: you are there). */
  setFinger(page) {
    const b = $('rb-back');
    b.hidden = page == null;
    if (page == null) return;
    b.innerHTML = `${ICON.open}<span>${page}</span>`;
    nameIt(b, `Back to page ${page}, where you were reading`);
  }

  /** The glasses beside the tray: one tap hides the row, another brings it back. It never moves, so the way back is
   * always in the same place, and it stays out of the page's text. */
  toggleTray(force) {
    // (there is no control that hides the row any more: she asked for it to go, and nothing replaced it. The row can
    //  still step aside by itself while she reads, which is the reading chrome, not this.)
    const off = force != null ? !force : this.body.dataset.tray !== 'off';
    if (off) this.body.dataset.tray = 'off';
    else delete this.body.dataset.tray;
    this.pokeChrome();
  }

  setMagnifier(on) {
    $('rb-mag').setAttribute('aria-pressed', String(on));
  }

  /** The tools that left the row, in a menu over the tray. */
  toggleTrayMenu(force) {
    if (!this.pop('tray-menu', force, 'rb-tray-more')) return;
    this.paintTrayMenu();
    this.placePop();
  }

  /** Each tool in the menu wears its own picture: the tray's canvas, taken as it stands (the pen in its ink, the
   *  rubber as white as the tray), so a tool looks the same in both places. */
  paintTrayMenu() {
    const menu = $('tray-menu');
    if (!menu || menu.hidden) return;
    for (const span of menu.querySelectorAll('[data-pic]')) {
      const src = $('rb-' + span.dataset.pic);
      const cv = src && src.querySelector('canvas');
      const pic = src && src.querySelector('img');
      let url = '';
      if (cv && cv.width) url = cv.toDataURL();
      else if (pic) url = pic.src;
      if (!url) continue;
      let img = span.querySelector('img');
      if (!img) {
        img = document.createElement('img');
        img.alt = '';
        span.replaceChildren(img);
      }
      img.src = url;
    }
    const bk = $('rb-bookmark');
    const item = menu.querySelector('[data-for="rb-bookmark"]');
    if (item && bk) item.setAttribute('aria-checked', bk.getAttribute('aria-pressed'));
    const prev = $('rb-prev');
    const next = $('rb-next');
    menu.querySelector('[data-for="rb-prev"]').disabled = !!(prev && prev.disabled);
    menu.querySelector('[data-for="rb-next"]').disabled = !!(next && next.disabled);
  }

  toggleGoto(force) {
    if (!this.pop('goto', force)) return;
    this.syncGoto();
    this.placePop();
    if (!this.app.isTouch) $('goto-num').focus({ preventScroll: true }); // (on a tablet its keyboard would cover half the page)
  }

  syncGoto() {
    const s = this.barState;
    if (!s) return;
    const at = s.right || s.left || 1;
    const num = $('goto-num');
    const name = (n) => this.app.reader.pageName(n);
    $('goto-range').min = s.first;
    $('goto-range').max = s.pages;
    $('goto-range').value = at;
    if (document.activeElement === num) num.placeholder = name(at); // (a number is being typed)
    else num.value = name(at);
    fill($('goto-range'));
    $('goto-of').textContent = `/ ${name(this.app.reader.meta.rtl ? s.first : s.pages)}`;
    if (document.activeElement !== $('goto-own')) $('goto-own').value = /^\(/.test(name(at)) ? '' : name(at);
    const flags = (this.app.reader.meta && this.app.reader.meta.bookmarks) || [];
    const { from } = this.app.reader.d;
    $('goto-flags').innerHTML = flags.map((k) => `<i style="left:${((100 * (pageOf(from, s.pages, k) - s.first)) / Math.max(1, s.pages - s.first)).toFixed(2)}%"></i>`).join('');
  }

  // ------------------------------------------------------------------ a raised flag's label
  showFlagTip(flag, go) {
    const t = $('flag-tip');
    t.innerHTML = `${flag.name ? `${esc(flag.name)}<span class="n">${esc(flag.label)}</span>` : esc(flag.label)}${ICON.right}`;
    nameIt(t, `Go to page ${flag.label}`);
    this.flagTipGo = go;
    t.hidden = false;
    t.classList.remove('on');
  }

  hideFlagTip() {
    $('flag-tip').hidden = true;
    this.flagTipGo = null;
  }

  /** Beside the flag: to its right, or its left near the screen's edge. */
  placeFlagTip(box) {
    const t = $('flag-tip');
    if (t.hidden) return;
    const w = t.offsetWidth;
    const x = box.r + 10 + w < window.innerWidth - 8 ? box.r + 10 : box.l - 10 - w;
    t.style.transform = `translate(${Math.round(x)}px, ${Math.round(clamp(box.t - 4, 8, window.innerHeight - 60))}px)`;
    t.classList.add('on');
  }

  // ------------------------------------------------------------------ messages
  /** A few words at the foot of the screen; `done` (0 … 1): how far along something is. */
  toast(msg, ms = 2200, done = null) {
    const t = $('toast');
    this.taken && this.taken(false);
    t.firstElementChild.textContent = msg;
    t.style.setProperty('--p', done == null ? 0 : clamp(done, 0, 1).toFixed(3));
    t.classList.add('on');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.remove('on'), ms);
  }

  hideToast() {
    clearTimeout(this.toastT);
    this.taken && this.taken(false);
    $('toast').classList.remove('on');
  }

  /** A file that is ready and waits for a tap. → true once it's tapped, false if something else was said since. */
  offer(name) {
    this.toast(name, 300000);
    const t = $('toast');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Save';
    t.append(b);
    t.classList.add('offer');
    return new Promise((done) => {
      this.taken = (yes) => {
        this.taken = null;
        b.remove();
        t.classList.remove('offer');
        done(yes);
        if (yes) this.hideToast();
      };
      b.addEventListener('click', () => this.taken && this.taken(true));
    });
  }


  /** A new build is here and waits for one tap. Nothing of hers is in the cache, so a reload costs her nothing. */
  newBuild() {
    this.toast('A new version of Folio is ready.', 300000);
    const t = $('toast');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = 'Load it';
    b.addEventListener('click', () => location.reload());
    t.append(b);
    t.classList.add('offer');
  }

  /** Something large was done (`sign` shows what, `name` says it): a moment to take it back. */
  undoable(sign, name, undo) {
    const t = $('toast');
    this.toast('', 9000);
    const said = t.firstElementChild;
    said.innerHTML = `<span class="bin" role="img" aria-label="${esc(name)}">${sign}</span>`;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    setIcon(b, 'undo', 'Bring back');
    t.append(b);
    t.classList.add('offer');
    this.taken = (yes) => {
      this.taken = null;
      b.remove();
      t.classList.remove('offer');
      if (!yes) return;
      this.hideToast();
      undo();
    };
    b.addEventListener('click', () => this.taken && this.taken(true));
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => this.hideToast(), 9000);

  }

  nudge(which) {
    const { meta } = this.app.reader;
    this.toast((which === 'end') !== !!(meta && meta.rtl) ? 'The end' : 'Front cover', 1400);
  }
}


for (const part of [ShelfUI, RoomUI, InkUI, PanelUI, BookUI, TypeUI, CatalogueUI, NotesUI, ExtraUI, ReadingUI]) {

  const props = Object.getOwnPropertyDescriptors(part.prototype);
  delete props.constructor;
  Object.defineProperties(UI.prototype, props);
}
