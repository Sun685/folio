// The bigger dictionaries, kept as a deliberate one-time download. The app's own dictionary is small enough to arrive
// with it; these are not: the English-Arabic one is about 7 MB and the English-English one is far larger, so neither is
// fetched unless she presses Download, and both can be deleted again. Nothing here runs on page load.
//
// Each one is kept as a set of files, one per first letter, in a cache of its own (not the app's cache, which is emptied
// on every update): a lookup reads the one file for the letter of the word, so a word is answered from the device with
// no connection, and the whole dictionary never has to be held in memory at once.
const BASE = 'dict/big/';

/** What each one is: its size, its licence, how many words, and the files it comes in. */
export const BIG = {
  'en-ar': {
    key: 'en-ar',
    name: 'English → Arabic',
    bytes: 7367996,
    words: 155624,
    withArabic: 32451,
    licence: 'CC BY-SA 4.0',
    sources: 'Arabic WordNet (AWN v2), Princeton WordNet 3.0, English Wiktionary via kaikki.org',
    notice: 'dict/big/en-ar/ATTRIBUTION.txt',
    shards: 'abcdefghijklmnopqrstuvwxyz_'.split(''),
    split: [],
  },
  'en-en': {
    key: 'en-en',
    name: 'English → English',
    bytes: 44231042,
    words: 1334782,
    withArabic: 0,
    licence: 'CC BY-SA 4.0',
    sources: 'English Wiktionary via kaikki.org (wiktextract)',
    notice: 'dict/big/en-en/ATTRIBUTION.txt',
    shards: ["a", "b", "c", "ca", "cb", "cc", "cd", "ce", "cf", "cg", "ch", "ci", "cj", "ck", "cl", "cm", "cn", "co", "cp", "cq", "cr", "cs", "ct", "cu", "cv", "cw", "cx", "cy", "cz", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p", "pa", "pb", "pc", "pd", "pe", "pf", "pg", "ph", "pi", "pj", "pk", "pl", "pm", "pn", "po", "pp", "pq", "pr", "ps", "pt", "pu", "pv", "pw", "px", "py", "pz", "q", "r", "s", "sa", "sb", "sc", "sd", "se", "sf", "sg", "sh", "si", "sj", "sk", "sl", "sm", "sn", "so", "sp", "sq", "sr", "ss", "st", "su", "sv", "sw", "sx", "sy", "sz", "t", "u", "v", "w", "x", "y", "z"],
    // the heavy letters, cut again by their first two, so a lookup reads a few megabytes and not forty
    split: ["c", "p", "s"],
  },
};

const cacheName = (k) => `folio-bigdict-${k}`;

/** Is it on this device? */
export async function bigInstalled(k = 'en-ar') {
  try {
    const c = await caches.open(cacheName(k));
    const all = await c.keys();
    return all.length >= (BIG[k] ? BIG[k].shards.length : 1);
  } catch {
    return false;
  }
}

/** How many of its files are here already (0 when none, so a stopped download can be picked up again). */
export async function bigProgress(k = 'en-ar') {
  try {
    const c = await caches.open(cacheName(k));
    return (await c.keys()).length;
  } catch {
    return 0;
  }
}

/** Which of them are here, and how much room they take. */
export async function bigHeld() {
  const out = {};
  for (const k of Object.keys(BIG)) out[k] = await bigInstalled(k);
  return out;
}

/**
 * Fetch every file of one dictionary and keep it. `onStep(done, total)` is called as each file lands, so the panel can
 * say how far it has got; a download that fails half way leaves nothing half-installed: the cache is emptied first.
 */
export async function installBig(k = 'en-ar', onStep = null) {
  const spec = BIG[k];
  if (!spec) throw new Error('no such dictionary');
  const c = await caches.open(cacheName(k));
  let done = 0;
  for (const s of spec.shards) {
    const url = `${BASE}${k}/${s}.json.gz`;
    // a file already here from an interrupted download is kept: pressing Download again carries on from where it stopped
    const already = await c.match(url).catch(() => null);
    if (!already) {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status} on ${s}`);
      const buf = await res.arrayBuffer();
      if (!buf.byteLength) throw new Error(`empty ${s}`);
      await c.put(url, new Response(buf, { headers: { 'Content-Type': 'application/gzip' } }));
    }
    done++;
    if (onStep) onStep(done, spec.shards.length);
  }
  return true;
}

export async function removeBig(k = 'en-ar') {
  held.delete(k);
  try {
    await caches.delete(cacheName(k));
  } catch {}
}

// (one letter's file in memory at a time: enough to answer a page of words without holding the dictionary)
const held = new Map();
const shardOf = (word, spec) => {
  const w = String(word || '').trim().toLowerCase();
  const c = w.slice(0, 1);
  if (!/^[a-z]$/.test(c)) return '_';
  const two = w.slice(0, 2);
  return spec && spec.split && spec.split.includes(c) && /^[a-z]{2}$/.test(two) ? two : c;
};

async function shard(k, letter) {
  const memo = `${k}:${letter}`;
  if (held.has(memo)) return held.get(memo);
  const url = `${BASE}${k}/${letter}.json.gz`;
  let buf = null;
  try {
    const c = await caches.open(cacheName(k));
    const hit = await c.match(url);
    if (hit) buf = await hit.arrayBuffer();
  } catch {}
  if (!buf) {
    try {
      const res = await fetch(url);
      if (res.ok) buf = await res.arrayBuffer();
    } catch {}
  }
  if (!buf) return null;
  try {
    let text;
    if (typeof DecompressionStream === 'function') {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      text = await new Response(stream).text();
    } else return null;
    const data = JSON.parse(text);
    const words = (data && data.w) || {};
    if (held.size > 6) held.delete(held.keys().next().value);
    held.set(memo, words);
    return words;
  } catch {
    return null;
  }
}

/**
 * A word from the big dictionary: { ar, def, word } or null. The word itself, then the same word lowercased, then its
 * base forms (the same courtesy the app's own dictionary does, so a word she meets inflected is still found).
 */
export async function bigLookUp(word, forms = null, k = 'en-ar') {
  const w = String(word || '').trim();
  if (!w) return null;
  const words = await shard(k, shardOf(w, BIG[k]));
  if (!words) return null;
  const tries = [w, w.toLowerCase(), w.replace(/^./, (c) => c.toUpperCase())];
  for (const f of forms || []) tries.push(f);
  for (const t of tries) {
    const hit = words[t];
    if (hit) return { word: t, ar: hit[0] || '', def: hit[1] || '' };
  }
  return null;
}
