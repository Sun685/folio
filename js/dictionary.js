// The dictionary she reads with. One file on the device (a word, its meaning, how it is said), fetched the first
// time she picks a word and kept by the service worker, so a word can be looked up with no connection at all.

import { bigLookUp, bigInstalled } from './bigdict.js';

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

const PLAIN = (s) => s.toLowerCase().replace(/[\u2019]/g, "'").replace(/^'+|'+$/g, '');

/**
 * The forms the dictionary does not carry: a verb that changes its vowel (went -> go), a plural that changes inside the
 * word (children -> child), an adjective with a different comparative (better -> good). The rules below find most of
 * what a reader meets; this covers the rest, so a common irregular word is not the one that misses.
 */
const IRREGULAR = {
  went: 'go', gone: 'go', goes: 'go', going: 'go',
  was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be',
  had: 'have', has: 'have', having: 'have',
  did: 'do', done: 'do', does: 'do', doing: 'do',
  said: 'say', says: 'say',
  took: 'take', taken: 'take', takes: 'take',
  made: 'make', came: 'come', gave: 'give', given: 'give',
  saw: 'see', seen: 'see', knew: 'know', known: 'know',
  thought: 'think', brought: 'bring', bought: 'buy', caught: 'catch',
  taught: 'teach', fought: 'fight', sought: 'seek', sold: 'sell', told: 'tell',
  found: 'find', held: 'hold', kept: 'keep', left: 'leave', meant: 'mean',
  met: 'meet', paid: 'pay', ran: 'run', sat: 'sit', stood: 'stand',
  spoke: 'speak', spoken: 'speak', wrote: 'write', written: 'write',
  drove: 'drive', driven: 'drive', broke: 'break', broken: 'break',
  chose: 'choose', chosen: 'choose', ate: 'eat', eaten: 'eat',
  fell: 'fall', fallen: 'fall', felt: 'feel', grew: 'grow', grown: 'grow',
  heard: 'hear', lost: 'lose', sent: 'send', spent: 'spend', built: 'build',
  began: 'begin', begun: 'begin', drank: 'drink',
  flew: 'fly', flown: 'fly', forgot: 'forget', forgotten: 'forget',
  got: 'get', gotten: 'get', hung: 'hang', lay: 'lie', lain: 'lie',
  led: 'lead', lent: 'lend', lit: 'light', rode: 'ride', ridden: 'ride',
  rose: 'rise', risen: 'rise', sang: 'sing', sung: 'sing', sank: 'sink',
  slept: 'sleep', stole: 'steal', stolen: 'steal',
  swam: 'swim', sworn: 'swear', threw: 'throw', thrown: 'throw',
  understood: 'understand', woke: 'wake', woken: 'wake', wore: 'wear',
  worn: 'wear', won: 'win',
  children: 'child', men: 'man', women: 'woman', people: 'person',
  feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose', oxen: 'ox', lice: 'louse',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad',
  further: 'far', furthest: 'far', elder: 'old', eldest: 'old',
};

/** Every form of the word worth looking up: the word itself first, then the base forms it could have come from. */
function formsOf(base) {
  const out = [base];
  const add = (...xs) => {
    for (const x of xs) if (x && x.length > 1 && !out.includes(x)) out.push(x);
  };
  if (IRREGULAR[base]) add(IRREGULAR[base]);
  if (base.endsWith("'s")) add(base.slice(0, -2));
  // plurals and third-person -s: studies -> study, boxes -> box, buses -> bus, cats -> cat
  if (base.endsWith('ies') && base.length > 4) add(base.slice(0, -3) + 'y');
  if (base.endsWith('ves') && base.length > 4) add(base.slice(0, -3) + 'f', base.slice(0, -3) + 'fe');
  if (/(s|x|z|ch|sh|o)es$/.test(base)) add(base.slice(0, -2));
  if (base.endsWith('es')) add(base.slice(0, -1));
  if (base.endsWith('s') && !base.endsWith('ss')) add(base.slice(0, -1));
  // pasts: tried -> try, walked -> walk, stopped -> stop, loved -> love, planned -> plan
  if (base.endsWith('ied') && base.length > 4) add(base.slice(0, -3) + 'y');
  if (base.endsWith('ed') && base.length > 3) {
    const stem = base.slice(0, -2);
    add(stem, stem + 'e');
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1));
  }
  // -ing: running -> run, making -> make, lying -> lie, studying -> study
  if (base.endsWith('ing') && base.length > 4) {
    const stem = base.slice(0, -3);
    add(stem, stem + 'e');
    if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1));
    add(stem.slice(0, -1) + 'ie');
  }
  // comparatives and superlatives: happier -> happy, biggest -> big, nicer -> nice, larger -> large
  for (const [suf, cut] of [['est', 3], ['er', 2]]) {
    if (base.endsWith(suf) && base.length > cut + 1) {
      const stem = base.slice(0, -cut);
      add(stem, stem + 'e', stem + 'y');
      if (/([b-df-hj-np-tv-z])\1$/.test(stem)) add(stem.slice(0, -1));
    }
  }
  // adverbs made from adjectives: quickly -> quick
  if (base.endsWith('ly') && base.length > 4) {
    const stem = base.slice(0, -2);
    add(stem, stem + 'le', stem.replace(/i$/, 'y'));
  }
  return out;
}

/**
 * What the dictionary says about a word: its meaning and how it is said, or null. A word a reader meets is often not
 * the form the dictionary keeps (books, walked, children, better), so the word itself is tried first, then the base
 * forms it could have come from - and a base form that carries an Arabic meaning is preferred over an inflected
 * headword that has only a definition, since what she picked is a word she wants to understand.
 */
export async function lookUp(picked) {
  const w = pickedWord(picked);
  if (!w) return null;
  const db = await loadDictionary();
  if (!db) return null;
  const base = PLAIN(w).replace(/'s$/, '');
  const forms = formsOf(base);
  let first = null;
  let best = null;
  for (const t of forms) {
    const hit = db[t];
    if (!hit) continue;
    const ar = Array.isArray(hit[2]) ? hit[2] : hit[2] ? [hit[2]] : [];
    const found = { word: t, gloss: meanings[hit[0]] || '', ipa: typeof hit[1] === 'string' ? hit[1] : '', ar: ar.join('\u060c '), form: base };
    if (found.ar) {
      best = found;
      break;
    }
    if (!first) first = found;
  }
  // the bigger dictionary, when she has downloaded it, answers what the small one cannot: an Arabic meaning for a word
  // it knows only in English, or a word it does not carry at all
  let big = null;
  let meaning = null;
  try {
    if (await bigInstalled('en-ar')) big = await bigLookUp(w, forms, 'en-ar');
    if (await bigInstalled('en-en')) meaning = await bigLookUp(w, forms, 'en-en');
  } catch {}
  if (big || meaning) {
    const picked = best || first || { word: (big && big.word) || (meaning && meaning.word) || w, gloss: '', ipa: '', ar: '', form: base };
    const ar = picked.ar || (big && big.ar) || '';
    // the English-English one has the longer, better definition; the Arabic one has the meaning in Arabic
    const def = (meaning && meaning.def) || (big && big.def) || '';
    const gloss = def.length > (picked.gloss || '').length ? def : picked.gloss || '';
    return { ...picked, ar, gloss, big: true };
  }
  return best || first;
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
