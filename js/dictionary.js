// The dictionary she reads with. One file on the device (a word, its meaning, how it is said), fetched the first
// time she picks a word and kept by the service worker, so a word can be looked up with no connection at all.

const FILE = 'dict/dict-en.json.gz';

let words = null; // word -> [meaning, said]
let loading = null;

/** The file, once. Nothing here throws: a dictionary that will not load is no dictionary, not a broken app. */
export function loadDictionary() {
  if (words) return Promise.resolve(words);
  if (loading) return loading;
  loading = (async () => {
    try {
      const res = await fetch(FILE);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      let text;
      if (typeof DecompressionStream === 'function') {
        const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        text = await new Response(stream).text();
      } else {
        return null; // (a browser too old to unpack it: the online route still works)
      }
      const data = JSON.parse(text);
      words = data && data.w ? data.w : {};
      return words;
    } catch {
      return null;
    } finally {
      loading = null;
    }
  })();
  return loading;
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
    if (hit) return { word: t, gloss: hit[0] || '', ipa: hit[1] || '', ar: hit[2] || '' };
  }
  return null;
}
