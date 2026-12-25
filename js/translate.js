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
