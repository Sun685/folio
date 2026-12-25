// The dictionary she reads with. One file on the device (a word, its meaning, how it is said), fetched the first
// time she picks a word and kept by the service worker, so a word can be looked up with no connection at all.

const FILE = 'dict/dict-en.json.gz';

let words = null; // word -> [meaning number, said]
let meanings = []; // the meanings themselves, each written once
let loading = null;

/** The file, once. Nothing here throws: a dictionary that will not load is no dictionary, not a broken app. */
export function loadDictionary() {
  if (words) return Promise.resolve(words);
  if (loading) return loading;
  loading = (async () => {
    // Twice: the first time the app is opened the file is being put into the offline cache at the same moment, and
    // that can catch the first read halfway.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(FILE);
        if (!res.ok) throw new Error('no file');
        const buf = await res.arrayBuffer();
        if (typeof DecompressionStream !== 'function') return null; // (too old to unpack it: the online route stays)
        const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        const data = JSON.parse(await new Response(stream).text());
        words = data && data.w ? data.w : {};
        meanings = (data && data.g) || [];
        return words;
      } catch {
        if (attempt === 1) return null;
        await new Promise((r) => setTimeout(r, 500));
      } finally {
        loading = null;
      }
    }
    return null;
  })();
  return loading;
}

/** Is the dictionary in hand? (Loaded, not loading.) */
export function dictionaryLoaded() {
  return !!words;
}

/** A picked passage that is one word, as it would be looked up; otherwise ''. */
export function pickedWord(text) {
  const t = (text || '').trim();
  if (!t || t.length > 40) return '';
  if (!/^[A-Za-z][A-Za-z'’-]*$/.test(t)) return '';
  return t;
}

const PLAIN = (s) => s.toLowerCase().replace(/[’]/g, "'").replace(/^'+|'+$/g, '');

/** What the dictionary says about a word: its meaning and how it is said, or null. */
export async function lookUp(picked) {
  const w = pickedWord(picked);
  if (!w) return null;
  const db = await loadDictionary();
  if (!db) return null;
  const base = PLAIN(w).replace(/'s$/, '');
  const tries = [base];
  // the forms a reader meets: plurals, pasts, -ing, comparatives - and the word as it stands, in case it is one
  if (base.endsWith('ies')) tries.push(base.slice(0, -3) + 'y');
  if (base.endsWith('es')) tries.push(base.slice(0, -2));
  if (base.endsWith('s')) tries.push(base.slice(0, -1));
  if (base.endsWith('ied')) tries.push(base.slice(0, -3) + 'y');
  if (base.endsWith('ed')) tries.push(base.slice(0, -2), base.slice(0, -1));
  if (base.endsWith('ing')) tries.push(base.slice(0, -3), base.slice(0, -3) + 'e');
  if (base.endsWith('er')) tries.push(base.slice(0, -2), base.slice(0, -1));
  if (base.endsWith('est')) tries.push(base.slice(0, -3), base.slice(0, -2));
  if (/([b-df-hj-np-tv-z])\1$/.test(base)) tries.push(base.slice(0, -1)); // (stopped -> stop)
  for (const t of tries) {
    const hit = db[t];
    if (hit) {
      const ar = Array.isArray(hit[2]) ? hit[2] : hit[2] ? [hit[2]] : [];
      return { word: t, gloss: meanings[hit[0]] || '', ipa: typeof hit[1] === 'string' ? hit[1] : '', ar: ar.join('، ') };
    }
  }
  return null;
}

// ------------------------------------------------------------------ words looked up once, and kept
// A word the dictionary does not have: it is asked of the translator once, and what comes back stays on this device,
// so the second time she meets it, it works with no connection. Kept apart from the dictionary file, and forgettable.
const FILL_KEY = 'folio.wordFills';
const FILL_MAX = 800;

export function lookedUp(word) {
  try {
    const all = JSON.parse(localStorage.getItem(FILL_KEY) || '{}');
    const hit = all[word];
    return hit && hit.ar ? hit.ar : '';
  } catch {
    return '';
  }
}

export function keepLookUp(word, ar) {
  try {
    const all = JSON.parse(localStorage.getItem(FILL_KEY) || '{}');
    all[word] = { ar, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > FILL_MAX) {
      keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0));
      for (const k of keys.slice(0, keys.length - FILL_MAX)) delete all[k];
    }
    localStorage.setItem(FILL_KEY, JSON.stringify(all));
    return true;
  } catch {
    return false;
  }
}

export function forgetLookedUp() {
  try {
    localStorage.removeItem(FILL_KEY);
  } catch {}
}

export function countedLookedUp() {
  try {
    return Object.keys(JSON.parse(localStorage.getItem(FILL_KEY) || '{}')).length;
  } catch {
    return 0;
  }
}
