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
 * Is this book written in Arabic? Counted over the letters of a few pages: an Arabic book is nearly all Arabic
 * letters, and a book about Arabic that is written in English is not. Below half, it is not an Arabic book.
 */
export function looksArabic(text) {
  const s = String(text || '');
  let arabic = 0;
  let letters = 0;
  for (const ch of s) {
    if (!/\p{L}/u.test(ch)) continue;
    letters++;
    if (/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/.test(ch)) arabic++;
  }
  return letters >= 40 && arabic / letters >= 0.5;
}

/**
 * Which language these words are in, as far as it can be told from the words themselves: the script for anything that
 * is not written in Latin letters, and a few of the commonest little words for the languages that are. Not a guess at
 * a dialect: just enough to file a word under the language she met it in. → 'ar' | 'en' | 'de' | … | ''
 */
const SCRIPTS = [
  [/[\u0600-\u06ff\u0750-\u077f\ufb50-\ufdff\ufe70-\ufeff]/, 'ar'],
  [/[\u0400-\u04ff]/, 'ru'],
  [/[\u0370-\u03ff]/, 'el'],
  [/[\u0590-\u05ff]/, 'he'],
  [/[\u0900-\u097f]/, 'hi'],
  [/[\uac00-\ud7af]/, 'ko'],
  [/[\u3040-\u30ff]/, 'ja'],
  [/[\u0e00-\u0e7f]/, 'th'],
  [/[\u4e00-\u9fff]/, 'zh'],
];

const LITTLE = {
  en: ['the', 'and', 'of', 'to', 'is', 'that', 'it', 'you', 'was', 'in', 'for', 'with'],
  de: ['der', 'die', 'und', 'das', 'ist', 'nicht', 'ein', 'eine', 'mit', 'sich', 'auf', 'den'],
  fr: ['le', 'la', 'les', 'et', 'est', 'un', 'une', 'des', 'que', 'qui', 'pour', 'dans'],
  es: ['el', 'la', 'los', 'las', 'y', 'es', 'un', 'una', 'que', 'por', 'con', 'para'],
  it: ['il', 'la', 'gli', 'e', 'è', 'un', 'una', 'che', 'per', 'con', 'non', 'di'],
  pt: ['o', 'a', 'os', 'as', 'e', 'é', 'um', 'uma', 'que', 'para', 'com', 'não'],
  nl: ['de', 'het', 'een', 'en', 'is', 'van', 'dat', 'niet', 'met', 'voor', 'op', 'zijn'],
  tr: ['ve', 'bir', 'bu', 'ile', 'için', 'da', 'de', 'olarak', 'çok', 'daha', 'gibi', 'ama'],
};

export function guessLang(text) {
  const s = String(text || '');
  if (!s.trim()) return '';
  for (const [re, k] of SCRIPTS) if (re.test(s)) return k;
  const words = s.toLowerCase().match(/[a-zà-öø-ÿğışç]+/g) || [];
  if (!words.length) return '';
  let best = '';
  let top = 0;
  for (const k of Object.keys(LITTLE)) {
    let n = 0;
    for (const w of words) if (LITTLE[k].includes(w)) n++;
    if (n > top) {
      top = n;
      best = k;
    }
  }
  // one little word in a sentence of Latin letters is not enough to call a language; two is. Nothing is better than a
  // wrong label here: the caller falls back to the language of the page the word was found on.
  if (top >= (words.length <= 4 ? 1 : 2)) return best;
  return '';
}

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

// ------------------------------------------------------------------ her own key, if she puts one in
// Kept in this browser and nowhere else: not in a book, not in a backup, not in the app's own files. A key of her own
// means the translation is hers to pay for and hers to revoke, and it is the better translation when it is there.
const KEY_NAME = 'folio.geminiKey';

export function geminiKey() {
  try {
    return localStorage.getItem(KEY_NAME) || '';
  } catch {
    return '';
  }
}

export function setGeminiKey(key) {
  refusedKey = '';
  const v = String(key || '').trim();
  try {
    if (v) localStorage.setItem(KEY_NAME, v);
    else localStorage.removeItem(KEY_NAME);
  } catch {}
  return geminiKey();
}

// (the model names Google has used for the free tier; the first that answers is the one that works today)
const MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];

// A key Google has refused is not asked again in this session: one wrong key would otherwise cost three refused
// requests before every single block, which is the difference between a page in ten seconds and a page in a minute.
let refusedKey = '';

// What answered the last translation, and when nothing did, why not: the sheet says it in one line instead of leaving
// her to guess whether her key was used. which: 'gemini' | 'google' | 'mymemory' | '' ; why: 'key' | 'quota' | 'model' | 'net'
export const route = { which: '', why: '', at: 0 };

// A translation she started herself goes first. The whole-book run waits while one of these is in flight.
let mine = 0;
export const foreground = () => mine > 0;

/** Every request has a deadline: a connection that stalls has to end in a sentence, not in "Translating…" for ever. */
async function within(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Is this key one Google will take? One small call, asked when she saves it, made exactly as the translation itself is
 * made - the same endpoint, the same model names in the same order, the same request - so a pass here means the
 * translation will work.
 * → { ok, why }  why: '' (fine) | 'quota' | 'refused' | 'model' | 'net'
 *   'refused' is the only answer that is about her key. A 404 is ours (a model name that has gone), and it must never
 *   be told to her as a key Google would not accept.
 */
export async function checkKey(key) {
  const k = String(key || '').trim();
  if (!k) return { ok: false, why: 'empty' };
  let last = '';
  for (const model of MODELS) {
    try {
      const res = await within(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(k)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { temperature: 0 } }),
        },
        10000,
      );
      if (res.ok) return { ok: true, why: '' };
      if (res.status === 429) return { ok: true, why: 'quota' }; // (a real key, busy this minute)
      if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false, why: 'refused' };
      if (res.status === 404) {
        last = 'model';
        continue; // (this model name is not there for this key: try the next, as the translation does)
      }
      last = 'HTTP ' + res.status;
      continue;
    } catch (err) {
      last = 'net';
      continue;
    }
  }
  return { ok: false, why: last === 'net' ? 'net' : last || 'net' };
}

/** Every request has a deadline: a connection that stalls has to end in a sentence, not in "Translating…" for ever. */
async function within(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/** Is this key one Google will take? One small call, asked when she saves it. → { ok, why } */
export async function checkKey(key) {
  const k = String(key || '').trim();
  if (!k) return { ok: false, why: 'empty' };
  try {
    const res = await within(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(k)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: 'ping' }] }], generationConfig: { maxOutputTokens: 1, temperature: 0 } }),
      },
      20000,
    );
    if (res.ok) return { ok: true, why: '' };
    if (res.status === 429) return { ok: true, why: 'quota' }; // (a real key, busy this minute)
    if (res.status === 400 || res.status === 401 || res.status === 403) return { ok: false, why: 'refused' };
    return { ok: false, why: 'HTTP ' + res.status };
  } catch {
    return { ok: false, why: 'no answer' };
  }
}

/**
 * A translation through her key. → the words, or null when there is no key or Google says no.
 * `before` and `after` are the words either side of this passage, and `terms` are the words she keeps to learn: both go
 * with the request so the Arabic keeps the thread across paragraphs and her own vocabulary stays hers.
 */
async function geminiTranslate(text, to, { before = '', after = '', terms = null } = {}) {
  const key = geminiKey();
  if (!key || key === refusedKey) return null;
  const lang = LANGS.find((l) => l.k === to);
  const around = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(-n);
  const lead = before ? `The paragraph before it (for the thread only, do not translate it):\n${around(before, 700)}\n\n` : '';
  const tail = after ? `\n\nThe paragraph after it (for the thread only, do not translate it):\n${around(after, 500)}` : '';
  const list = (terms || []).filter((t) => t && t.word && t.translation).slice(0, 60);
  const keep = list.length
    ? `\n\nThese are her own words and what they mean to her. Where one of them appears, keep her meaning: ${list.map((t) => `${t.word} = ${t.translation}`).join('; ')}`
    : '';
  const ask = `Translate the passage into ${lang ? lang.name : to}, keeping the thread of the pages around it. Reply with the translation alone: no notes, no quotation marks.${keep}\n\n${lead}The passage to translate:\n${text}${tail}`;
  for (const model of MODELS) {
    try {
      const res = await within(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ contents: [{ parts: [{ text: ask }] }], generationConfig: { temperature: 0 } }),
        },
        10000,
      );
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        refusedKey = key; // (the key itself is not accepted: the free service from here on)
        route.why = 'key';
        return null;
      }
      if (res.status === 429) {
        route.why = 'quota'; // (a real key, over its limit just now)
        continue;
      }
      if (!res.ok) {
        if (res.status === 404) route.why = 'model';
        continue;
      }
      const body = await res.json();
      const parts = (body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts) || [];
      const out = parts.map((p) => p.text || '').join('').trim();
      if (out) return out;
    } catch {}
  }
  return null;
}

/**
 * A translation from a public service, for a device with a connection and no Translate. No key, no account: the passage
 * goes to Google's public translation endpoint (the one the web widget uses), and to MyMemory if that is out of reach.
 */
export async function onlineTranslate(text, to = 'ar', { mine: hers = false, before = '', after = '', terms = null } = {}) {
  const q = text.slice(0, 4800);
  if (hers) mine++;
  route.which = '';
  // (a key already refused this session is not asked again: say so, rather than "the service did not answer")
  const k = geminiKey();
  route.why = k && k === refusedKey ? 'key' : '';
  try {
    const own = await geminiTranslate(q, to, { before, after, terms });
    if (own) {
      route.which = 'gemini';
      route.why = '';
      return own;
    }
    const failedKey = route.why;
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(q)}`;
      const res = await within(url, { mode: 'cors' }, 6000);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const body = await res.json();
      const out = (body[0] || []).map((part) => part[0]).join('');
      if (!out) throw new Error('empty');
      route.which = 'google';
      route.why = failedKey || '';
      return out;
    } catch (first) {
      // MyMemory needs to be told what language the words are in: 'auto' is refused outright (it answers 200 with its
      // complaint in the text). The words themselves say which language they are.
      let sl = guessLang(q) || 'en';
      if (sl === to) sl = 'en';
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(sl)}|${encodeURIComponent(to)}`;
      const res = await within(url, { mode: 'cors' }, 6000);
      if (!res.ok) throw first;
      const body = await res.json();
      const out = body && body.responseData && body.responseData.translatedText;
      // (the service answers 200 with its complaint in the text: that is no translation, and it must not be kept)
      if (!out || /INVALID SOURCE LANGUAGE|INVALID LANGUAGE PAIR|MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) throw first;
      route.which = 'mymemory';
      route.why = failedKey || '';
      return out;
    }
  } catch (err) {
    route.which = '';
    if (!route.why) route.why = 'net';
    throw err;
  } finally {
    if (hers) mine--;
  }
}

/**
 * A whole page, translated in one go: a paragraph at a time, a short breath between them, and a back-off rather than a
 * hammer when the service says no. Nothing is retried forever, and a page that fails is left for later.
 * → [{ q, r }] for the paragraphs that came back
 */
export async function translateParagraphs(paragraphs, to, { onEach = null, gap = 420, stop = null, yieldTo = true, terms = null, context = true } = {}) {
  const out = [];
  for (let at = 0; at < paragraphs.length; at++) {
    const q = paragraphs[at];
    if (stop && stop()) break; // (she has turned the page: what is done is kept, the rest waits for next time)
    if (!q || !q.trim()) continue;
    // A passage she has just asked for goes first: the book waits while one of hers is in flight (never for ever).
    if (yieldTo) {
      const until = Date.now() + 30000;
      while (mine > 0 && Date.now() < until && !(stop && stop())) await new Promise((ok) => setTimeout(ok, 120));
    }
    let r = remembered(q, to);
    if (!r) {
      for (let attempt = 0; attempt < 3 && !r; attempt++) {
        if (attempt) await new Promise((ok) => setTimeout(ok, 2000 * attempt));
        try {
          const near = context ? { before: paragraphs[at - 1] || '', after: paragraphs[at + 1] || '' } : {};
          r = await onlineTranslate(q, to, { ...near, terms });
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

/**
 * The cached page, for words picked out of it: the block that holds them, or - when the selection runs across two
 * blocks - the blocks it touches, in order. A sentence is not obliged to end where a block does.
 */
export function cachedSpan(pairs, text) {
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const want = norm(text);
  if (!want || !Array.isArray(pairs) || !pairs.length) return null;
  const blocks = pairs.map((p) => norm(p && p.q));
  const hay = blocks.join(' ');
  const at = hay.indexOf(want);
  if (at >= 0) {
    // it lies in the page as one run of words: every block it touches, in order, so nothing of it is left untranslated
    const end = at + want.length;
    const out = [];
    let pos = 0;
    for (let i = 0; i < pairs.length; i++) {
      const from = pos;
      const upto = pos + blocks[i].length;
      pos = upto + 1;
      if (upto <= at || from >= end) continue;
      if (pairs[i] && pairs[i].r) out.push(pairs[i].r);
    }
    if (out.length) return { q: text, r: out.join(' ') };
  }
  // not a run of the page as it was kept (a word picked out of the middle): the nearest block that holds it
  return cachedFor(pairs, text);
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

/** The nearest passage already translated into this language that holds these words (or is held by them). */
export function rememberedNear(text, to) {
  const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim();
  const want = norm(text);
  if (!want) return null;
  let all = [];
  try {
    all = JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return null;
  }
  let best = null;
  for (const x of all) {
    if (!x || x.to !== to) continue;
    const q = norm(x.q);
    if (!q) continue;
    if (q === want) return x.r;
    if (q.includes(want) && (!best || q.length < norm(best.q).length)) best = x;
    else if (want.includes(q) && (!best || q.length > norm(best.q).length)) best = x;
  }
  return best ? best.r : null;
}

export function remember(text, to, result) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) || '[]').filter((x) => !(x.to === to && x.q === text));
    all.unshift({ q: text, to, r: result, at: Date.now() });
    localStorage.setItem(KEY, JSON.stringify(all.slice(0, KEEP)));
  } catch {}
}
