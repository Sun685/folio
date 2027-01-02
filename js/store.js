// IndexedDB persistence. Everything stays on the device: PDF bytes, covers, reading position, annotations.
//
// stores
//   books  { id, title, author, pages, aspect, size, fileName, addedAt, openedAt, spread (leaves on the left), from, cut (leaves.js), bookmarks[], look{}, outline?,
//            shelf?, shelfName? (one of your shelves), order? (your own order) }
//   files  { id, blob, src?, srcName?, map? } — the PDF; for a book made here (textbook.js) also the text or EPUB it was made
//            from, and where each line of it went
//   covers { id, blob }                 — JPEG of page 1, rendered once at import; under "<id>|own" a picture you chose yourself
//   marks  { key:"<id>|<page>", bookId, page, strokes[] }

import { drop } from './pagestore.js';
import { drop as dropText } from './textstore.js';

const DB_NAME = 'folio-library';
const DB_VERSION = 7;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('marks')) {
        const s = db.createObjectStore('marks', { keyPath: 'key' });
        s.createIndex('bookId', 'bookId', { unique: false });
      }
      // (2) what you wrote about a passage: a note of your own, beside the ink and the highlights
      if (!db.objectStoreNames.contains('notes')) {
        const s = db.createObjectStore('notes', { keyPath: 'id' });
        s.createIndex('bookId', 'bookId', { unique: false });
      }
      // (3) pages already translated while there was a connection, so a page she has read can still be translated
      // offline. Kept per book, per page, per language.
      // (4) what she said about a passage: a voice note, kept beside the written ones, with the place it belongs to
      if (!db.objectStoreNames.contains('voices')) {
        const s = db.createObjectStore('voices', { keyPath: 'id' });
        s.createIndex('bookId', 'bookId', { unique: false });
      }
      // (5) the words she picks out to learn: the word, the language it is in, the language she wanted it in, where
      // she met it, and what it turned into. Kept apart from the marks: a mark is a stroke on a page and goes when the
      // page does, while a word she is learning outlives the book it came from.
      if (!db.objectStoreNames.contains('words')) {
        const s = db.createObjectStore('words', { keyPath: 'id' });
        s.createIndex('bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('translations')) {
        const s = db.createObjectStore('translations', { keyPath: 'key' });
        s.createIndex('bookId', 'bookId', { unique: false });
      }
      // (6) what is coming down from the catalogue: a job for every book asked for, so that a list of them is there
      // after a reload, and the bytes that have arrived so far, kept as they come so that a transfer that stops
      // part way goes on from where it stopped rather than beginning again.
      if (!db.objectStoreNames.contains('downloads')) db.createObjectStore('downloads', { keyPath: 'key' });
      // (7) the reading itself, a day at a time: how long, and in which books. Kept here with everything else, so a
      // phone with no connection shows the same streak, the same minutes, the same week.
      if (!db.objectStoreNames.contains('reading')) db.createObjectStore('reading', { keyPath: 'date' });
      if (!db.objectStoreNames.contains('parts')) {
        const s = db.createObjectStore('parts', { keyPath: 'id' });
        s.createIndex('key', 'key', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      // a newer version of the database (from a newer Folio) still opens, at its own version
      if (req.error && req.error.name === 'VersionError') {
        const again = indexedDB.open(DB_NAME);
        again.onsuccess = () => resolve(again.result);
        again.onerror = () => reject(again.error);
      } else reject(req.error);
    };
  });
  return dbp;
}

function tx(storeNames, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(storeNames, mode);
        let result;
        Promise.resolve(fn(t)).then((r) => (result = r));
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('transaction aborted'));
      }),
  );
}

const reqP = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function persist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {}
  return false;
}

const allBooks = () => tx(['books'], 'readonly', (t) => reqP(t.objectStore('books').getAll()));

export const listBooks = () => allBooks().then((all) => all.filter((m) => !m.gone));

/** Books that were removed (meta.gone: when), and are kept for as long as that can be taken back. */
export const goneBooks = () => allBooks().then((all) => all.filter((m) => m.gone));

// (`commit`: written even if the app is closed the next moment)
const commit = (t) => t.commit && t.commit();

export function putBook(book) {
  return tx(['books'], 'readwrite', (t) => {
    t.objectStore('books').put(book);
    commit(t);
  });
}

/** Save several books in one transaction. */
export function putBooks(books) {
  if (!books.length) return Promise.resolve();
  return tx(['books'], 'readwrite', (t) => {
    const s = t.objectStore('books');
    for (const b of books) s.put(b);
  });
}

/** made: { src, srcName, map }, for a book made here. */
export async function addBook(book, fileBlob, coverBlob, made = null) {
  const add = () =>
    tx(['books', 'files', 'covers'], 'readwrite', (t) => {
      t.objectStore('books').put(book);
      t.objectStore('files').put({ id: book.id, blob: fileBlob, ...(made || {}) });
      if (coverBlob) t.objectStore('covers').put({ id: book.id, blob: coverBlob });
    });
  try {
    return await add();
  } catch (err) {
    // no room left: what lies in the bin makes some
    const gone = err && err.name === 'QuotaExceededError' ? await goneBooks() : [];
    if (!gone.length) throw err;
    for (const m of gone) await deleteBook(m.id);
    return add();
  }
}

export function getFile(id) {
  return tx(['files'], 'readonly', (t) => reqP(t.objectStore('files').get(id))).then((r) => r && r.blob);
}

/** … with what it was made from, if it was made here. */
export function getMade(id) {
  return tx(['files'], 'readonly', (t) => reqP(t.objectStore('files').get(id)));
}

/** The same book, set anew: its PDF, its places and all its marks (Map(page → strokes), or null: as they are) at once. */
export async function resetBook(book, fileBlob, made, marks = null, coverBlob = null) {
  drop(book.id);
  dropText(book.id);
  const keys = marks
    ? await tx(['marks'], 'readonly', (t) => reqP(t.objectStore('marks').index('bookId').getAllKeys(IDBKeyRange.only(book.id))))
    : [];
  return tx(['books', 'files', 'covers', 'marks'], 'readwrite', (t) => {
    t.objectStore('books').put(book);
    t.objectStore('files').put({ id: book.id, blob: fileBlob, ...made });
    if (coverBlob) t.objectStore('covers').put({ id: book.id, blob: coverBlob });
    const m = t.objectStore('marks');
    for (const k of keys) m.delete(k);
    if (marks) for (const [page, strokes] of marks) if (strokes.length) m.put({ key: `${book.id}|${page}`, bookId: book.id, page, strokes });
    commit(t);
  });
}

/** The same PDF, read from its other end: its places, and its marks for the pages as they are called now. */
export async function turnBook(book, marks) {
  drop(book.id);
  dropText(book.id);
  const keys = await tx(['marks'], 'readonly', (t) => reqP(t.objectStore('marks').index('bookId').getAllKeys(IDBKeyRange.only(book.id))));
  return tx(['books', 'marks'], 'readwrite', (t) => {
    t.objectStore('books').put(book);
    const m = t.objectStore('marks');
    for (const k of keys) m.delete(k);
    for (const [page, strokes] of marks) if (strokes.length) m.put({ key: `${book.id}|${page}`, bookId: book.id, page, strokes });
    commit(t);
  });
}

export function getCover(id) {
  return tx(['covers'], 'readonly', (t) => reqP(t.objectStore('covers').get(id))).then((r) => r && r.blob);
}

/** The picture you put on a book yourself. */
export const getOwnCover = (id) => getCover(`${id}|own`);
export function putOwnCover(id, blob) {
  return tx(['covers'], 'readwrite', (t) => {
    t.objectStore('covers').put({ id: `${id}|own`, blob });
    commit(t);
  });
}

export async function deleteBook(id) {
  drop(id);
  dropText(id);
  for (const n of await notesFor(id)) if (!n.snip) await deleteNote(n.id);
  await dropVoices(id);
  const keys = await tx(['marks'], 'readonly', (t) =>
    reqP(t.objectStore('marks').index('bookId').getAllKeys(IDBKeyRange.only(id))),
  );
  return tx(['books', 'files', 'covers', 'marks'], 'readwrite', (t) => {
    t.objectStore('books').delete(id);
    t.objectStore('files').delete(id);
    t.objectStore('covers').delete(id);
    t.objectStore('covers').delete(`${id}|own`);
    const m = t.objectStore('marks');
    for (const k of keys) m.delete(k);
  });
}

export async function getMarks(bookId) {
  const rows = await tx(['marks'], 'readonly', (t) =>
    reqP(t.objectStore('marks').index('bookId').getAll(IDBKeyRange.only(bookId))),
  );
  const map = new Map();
  for (const r of rows) if (r.strokes && r.strokes.length) map.set(r.page, r.strokes);
  return map;
}

export function putMarks(bookId, page, strokes) {
  const key = `${bookId}|${page}`;
  return tx(['marks'], 'readwrite', (t) => {
    const s = t.objectStore('marks');
    if (!strokes || !strokes.length) s.delete(key);
    else s.put({ key, bookId, page, strokes });
    commit(t);
  });
}

/** How many pages of each book carry marks: Map(bookId → count). Keys only, so it stays cheap. */
export async function countMarks() {
  const keys = await tx(['marks'], 'readonly', (t) => reqP(t.objectStore('marks').getAllKeys()));
  const out = new Map();
  for (const k of keys) {
    const id = String(k).split('|')[0];
    out.set(id, (out.get(id) || 0) + 1);
  }
  return out;
}


// ------------------------------------------------------------------ notes: what you wrote
// A note is your own words about a passage or a page: { id, bookId, page, quote?, text, u?, v?, color?, madeAt, changedAt }
// (quote: the words it was written beside, if any; u, v: where they are on the page, 0–1 across and down.)

export function notesFor(bookId) {
  return tx(['notes'], 'readonly', (t) => reqP(t.objectStore('notes').index('bookId').getAll(IDBKeyRange.only(bookId))));
}

/** Every note there is (a backup carries them all). */
export function allNotes() {
  return tx(['notes'], 'readonly', (t) => reqP(t.objectStore('notes').getAll()));
}

/** Something small kept beside the books' covers, out of the way of them: the steps taken, so they can be taken back
 *  (doings.js). It is not a note on a page and never shows in them. */
export function putAside(name, note) {
  return tx(['covers'], 'readwrite', (t) => void t.objectStore('covers').put({ id: `|${name}`, note }));
}
export async function getAside(name) {
  const r = await tx(['covers'], 'readonly', (t) => reqP(t.objectStore('covers').get(`|${name}`)));
  return r ? r.note : null;
}

export function putNote(note) {
  return tx(['notes'], 'readwrite', (t) => {
    t.objectStore('notes').put(note);
    commit(t);
  });
}

export function deleteNote(id) {
  return tx(['notes'], 'readwrite', (t) => {
    t.objectStore('notes').delete(id);
    commit(t);
  });
}

/** How many notes each book has: Map(bookId → count). */
export async function countNotes() {
  const rows = await tx(['notes'], 'readonly', (t) => reqP(t.objectStore('notes').getAll()));
  const out = new Map();
  for (const n of rows) out.set(n.bookId, (out.get(n.bookId) || 0) + 1);
  return out;
}

// ------------------------------------------------------------------ pages translated while there was a connection
/** { key, bookId, page, to, at, pairs: [{ q, r }] } - one page of a book in one language. */
export function getPageTranslation(bookId, page, to) {
  return tx(['translations'], 'readonly', (t) => reqP(t.objectStore('translations').get(`${bookId}|${page}|${to}`))).then((r) => r || null);
}

export function putPageTranslation(rec) {
  return tx(['translations'], 'readwrite', (t) => {
    t.objectStore('translations').put(rec);
    commit(t);
  });
}

export function dropPageTranslation(bookId, page, to) {
  return tx(['translations'], 'readwrite', (t) => {
    t.objectStore('translations').delete(`${bookId}|${page}|${to}`);
    commit(t);
  });
}

/** Forget every page of a book, or every page of every book when no book is given. */
export function dropTranslations(bookId = null) {
  return tx(['translations'], 'readwrite', (t) => {
    const store = t.objectStore('translations');
    if (!bookId) {
      store.clear();
      return;
    }
    const req = store.index('bookId').getAllKeys(IDBKeyRange.only(bookId));
    req.onsuccess = () => {
      for (const k of req.result || []) store.delete(k);
    };
  });
}

export async function countTranslations() {
  return tx(['translations'], 'readonly', (t) => reqP(t.objectStore('translations').count()));
}


// ------------------------------------------------------------------ voice notes: what you said
// A voice note is { id, bookId, page, quote?, u?, v?, ms, mime, bytes, madeAt, blob } - the recording itself is a Blob,
// kept here beside the ink and the written notes, so it survives a reload and plays with no connection.

export function voicesFor(bookId) {
  return tx(['voices'], 'readonly', (t) => reqP(t.objectStore('voices').index('bookId').getAll(IDBKeyRange.only(bookId))));
}

export function putVoice(v) {
  return tx(['voices'], 'readwrite', (t) => {
    t.objectStore('voices').put(v);
    commit(t);
  });
}

export function deleteVoice(id) {
  return tx(['voices'], 'readwrite', (t) => {
    t.objectStore('voices').delete(id);
    commit(t);
  });
}

export function getVoice(id) {
  return tx(['voices'], 'readonly', (t) => reqP(t.objectStore('voices').get(id))).then((r) => r || null);
}

/** Every voice note there is. */
export function allVoices() {
  return tx(['voices'], 'readonly', (t) => reqP(t.objectStore('voices').getAll()));
}

/** How much room the recordings take, and how many there are. */
export async function voiceTotals() {
  const rows = await tx(['voices'], 'readonly', (t) => reqP(t.objectStore('voices').getAll()));
  let bytes = 0;
  for (const r of rows) bytes += r.bytes || (r.blob && r.blob.size) || 0;
  return { count: rows.length, bytes };
}

/** Every voice note of a book goes when the book goes. */
export async function dropVoices(bookId = null) {
  return tx(['voices'], 'readwrite', (t) => {
    const st = t.objectStore('voices');
    if (!bookId) {
      st.clear();
      return;
    }
    const req = st.index('bookId').getAllKeys(IDBKeyRange.only(bookId));
    req.onsuccess = () => {
      for (const k of req.result || []) st.delete(k);
    };
  });
}


// ------------------------------------------------------------------ words she is learning
// { id, bookId, bookTitle, page, word, from, to, translation, gloss?, ipa?, sentence?, madeAt }
// from/to are language codes ('en', 'de', 'ar', …): the language the word is in, and the one she asked for it in.

export function wordsFor(bookId) {
  return tx(['words'], 'readonly', (t) => reqP(t.objectStore('words').index('bookId').getAll(IDBKeyRange.only(bookId))));
}

export function allWords() {
  return tx(['words'], 'readonly', (t) => reqP(t.objectStore('words').getAll()));
}

export function putWord(w) {
  return tx(['words'], 'readwrite', (t) => {
    t.objectStore('words').put(w);
    commit(t);
  });
}

export function deleteWord(id) {
  return tx(['words'], 'readwrite', (t) => {
    t.objectStore('words').delete(id);
    commit(t);
  });
}

export async function countWords() {
  return tx(['words'], 'readonly', (t) => reqP(t.objectStore('words').count()));
}

export function dropWords(bookId = null) {
  return tx(['words'], 'readwrite', (t) => {
    const store = t.objectStore('words');
    if (!bookId) {
      store.clear();
      return;
    }
    const req = store.index('bookId').getAllKeys(IDBKeyRange.only(bookId));
    req.onsuccess = () => {
      for (const k of req.result || []) store.delete(k);
    };
  });
}


// ------------------------------------------------------------------ downloads: what is coming from the catalogue
// { key: "<lib>:<key>", lib, row, name, type, state: 'queued' | 'fetching' | 'importing' | 'done' | 'failed',
//   got, total, at (when it began), ended, error, format, bookId }
// The bytes are in `parts`, one row a piece: { id: "<key>|<n>", key, n, blob }.

export const listDownloads = () => tx(['downloads'], 'readonly', (t) => reqP(t.objectStore('downloads').getAll()));

export function putDownload(rec) {
  return tx(['downloads'], 'readwrite', (t) => {
    t.objectStore('downloads').put(rec);
    commit(t);
  });
}

export function deleteDownload(key) {
  return tx(['downloads', 'parts'], 'readwrite', (t) => {
    t.objectStore('downloads').delete(key);
    const st = t.objectStore('parts');
    const req = st.index('key').getAllKeys(IDBKeyRange.only(key));
    req.onsuccess = () => {
      for (const k of req.result || []) st.delete(k);
    };
    commit(t);
  });
}

/** A piece of a download, written as it arrives (so the next piece does not wait for it). */
export function putPart(key, off, blob) {
  return tx(['parts'], 'readwrite', (t) => {
    t.objectStore('parts').put({ id: `${key}|${String(off).padStart(12, '0')}`, key, off, blob });
  });
}

/** The pieces of a download, in order, and how many bytes they hold. */
export async function partsOf(key) {
  const rows = await tx(['parts'], 'readonly', (t) => reqP(t.objectStore('parts').index('key').getAll(IDBKeyRange.only(key))));
  rows.sort((a, b) => a.off - b.off);
  return { blobs: rows.map((r) => r.blob), bytes: rows.reduce((n, r) => n + (r.blob ? r.blob.size : 0), 0), count: rows.length };
}

/** The bytes of a download that are here already are thrown away (the other end began again from its start). */
export function dropParts(key) {
  return tx(['parts'], 'readwrite', (t) => {
    const st = t.objectStore('parts');
    const req = st.index('key').getAllKeys(IDBKeyRange.only(key));
    req.onsuccess = () => {
      for (const k of req.result || []) st.delete(k);
    };
    commit(t);
  });
}


// ------------------------------------------------------------------ the reading itself, a day at a time
// { date: '2026-12-29' (her own day, not UTC), ms, books: { id: ms } }

export const getDay = (date) => tx(['reading'], 'readonly', (t) => reqP(t.objectStore('reading').get(date))).then((r) => r || null);

export function putDay(rec) {
  return tx(['reading'], 'readwrite', (t) => {
    t.objectStore('reading').put(rec);
    commit(t);
  });
}

/** The days from `since` (a date like '2026-12-20') to now. */
export function daysSince(since) {
  return tx(['reading'], 'readonly', (t) => reqP(t.objectStore('reading').getAll(IDBKeyRange.lowerBound(since))));
}

export const allDays = () => tx(['reading'], 'readonly', (t) => reqP(t.objectStore('reading').getAll()));
