// Translating a passage. A web page cannot call the iPhone's own translation: Apple's Translate is not open to pages, so
// the passage is handed to the system instead (the share sheet), where Translate — and its downloaded, offline language
// packs — takes it. The online service below is a second, clearly marked route for when there is a connection.
export const LANGS = [
  { k: 'ar', name: 'Arabic' },
  { k: 'en', name: 'English' },
  { k: 'de', name: 'German' },
  { k: 'fr', name: 'French' },
  { k: 'es', name: 'Spanish' },
  { k: 'tr', name: 'Turkish' },
];

/** Can this device take the words into its own share sheet? (iPhone, iPad, Android; not most desktops.) */
export const canHandOff = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/**
 * Hand the passage to the system: the share sheet opens over the page, and Translate is one of its actions. The system
 * translates on the device, so it works in airplane mode once both language packs are downloaded.
 * → 'shared' | 'turned-down' | 'unavailable'
 */
export async function handOff(text) {
  if (!canHandOff()) return 'unavailable';
  try {
    await navigator.share({ text });
    return 'shared';
  } catch (err) {
    if (err && err.name === 'AbortError') return 'turned-down';
    return 'unavailable';
  }
}

/**
 * A translation from a public service, for a device with a connection and no Translate. No key, no account: the passage
 * goes to Google's public translation endpoint (the one the web widget uses), and to MyMemory if that is out of reach.
 */
export async function onlineTranslate(text, to = 'ar') {
  const q = text.slice(0, 4800);
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    const out = (body[0] || []).map((part) => part[0]).join('');
    if (!out) throw new Error('empty');
    return out;
  } catch (first) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=auto|${encodeURIComponent(to)}`;
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) throw first;
    const body = await res.json();
    const out = body && body.responseData && body.responseData.translatedText;
    if (!out) throw first;
    return out;
  }
}

/**
 * A whole page, translated in one go: a paragraph at a time, a short breath between them, and a back-off rather than a
 * hammer when the service says no. Nothing is retried forever, and a page that fails is left for later.
 * → [{ q, r }] for the paragraphs that came back
 */
export async function translateParagraphs(paragraphs, to, { onEach = null, gap = 420 } = {}) {
  const out = [];
  for (const q of paragraphs) {
    if (!q || !q.trim()) continue;
    let r = remembered(q, to);
    if (!r) {
      for (let attempt = 0; attempt < 3 && !r; attempt++) {
        if (attempt) await new Promise((ok) => setTimeout(ok, 2000 * attempt));
        try {
          r = await onlineTranslate(q, to);
        } catch (err) {
          if (attempt === 2) return out; // (no more requests to a service that is not answering)
        }
      }
      if (r) remember(q, to, r);
    }
    if (r) {
      out.push({ q, r });
      if (onEach) onEach(out.length);
    }
    if (gap) await new Promise((ok) => setTimeout(ok, gap));
  }
  return out;
}

/** The paragraph of a cached page that holds these words, if one does: the page as it was translated when it was read. */
export function cachedFor(pairs, text) {
  const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
  const want = norm(text);
  if (!want || !Array.isArray(pairs)) return null;
  let best = null;
  for (const p of pairs) {
    const q = norm(p.q);
    if (!q) continue;
    if (q === want) return p;
    if (q.includes(want) && (!best || q.length < norm(best.q).length)) best = p;
    else if (want.includes(q) && (!best || q.length > norm(best.q).length)) best = p;
  }
  return best;
}

// ------------------------------------------------------------------ translations already made (they work offline)
const KEEP = 120;
const KEY = 'folio.translations';

export function remembered(text, to) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '[]');
    const hit = all.find((x) => x.to === to && x.q === text);
    return hit ? hit.r : null;
  } catch {
    return null;
  }
}

export function remember(text, to, result) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '[]').filter((x) => !(x.to === to && x.q === text));
    all.unshift({ q: text, to, r: result, at: Date.now() });
    localStorage.setItem(KEY, JSON.stringify(all.slice(0, KEEP)));
  } catch {}
}
