// The optional Arabic pack. It is a separate download, never part of the app: FreeDict's English-Arabic
// dictionary, which is GPL, and is fetched only when she asks for it and deleted when she asks again. It carries its
// own notice, its version and a link to its source (dict/eng-ara-NOTICE.txt), and the card says when a meaning came
// from it, so it is always obvious which words are the app's and which are the pack's.
const URL = 'dict/eng-ara-pack.json.gz';
const NOTICE = 'dict/eng-ara-NOTICE.txt';
const CACHE = 'freedict-pack'; // (not 'folio-': the app's own cache is emptied on every update, this one is hers)

let held = null; // the pack, once read
let reading = null;

const plain = (s) => String(s || '').toLowerCase().replace(/[’]/g, "'");

async function openCache() {
  try {
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

/** Is the pack on this device? */
export async function packInstalled() {
  const c = await openCache();
  if (!c) return false;
  try {
    return !!(await c.match(URL));
  } catch {
    return false;
  }
}

/** What the pack says it is: its version, licence and source, once it is here. */
export async function packAbout() {
  const data = await read();
  return data ? { version: data.v || '', licence: data.licence || '', source: data.source || '' } : null;
}

/** Fetch the pack and keep it on the device. Throws if it cannot be had, so the caller can say so. */
export async function installPack() {
  const res = await fetch(URL, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = await res.arrayBuffer();
  if (!buf.byteLength) throw new Error('empty');
  const c = await openCache();
  if (!c) throw new Error('no cache');
  await c.put(URL, new Response(buf, { headers: { 'Content-Type': 'application/gzip' } }));
  held = null; // (read it again next time)
  return true;
}

/** Take it off the device. */
export async function removePack() {
  held = null;
  // out of its own cache, and out of any copy the app's own cache kept when it was fetched
  try {
    const names = await caches.keys();
    for (const name of names) {
      const c = await caches.open(name);
      await c.delete(URL);
    }
  } catch {}
}

async function read() {
  if (held) return held;
  if (reading) return reading;
  reading = (async () => {
    try {
      const c = await openCache();
      const hit = c && (await c.match(URL));
      if (!hit) return null;
      const buf = await hit.arrayBuffer();
      if (typeof DecompressionStream !== 'function') return null;
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      const data = JSON.parse(await new Response(stream).text());
      held = data && data.w ? data : null;
      return held;
    } catch {
      return null;
    } finally {
      reading = null;
    }
  })();
  return reading;
}

const triesFor = (base) => {
  const t = [base];
  if (base.endsWith('ies')) t.push(base.slice(0, -3) + 'y');
  if (base.endsWith('es')) t.push(base.slice(0, -2));
  if (base.endsWith('s')) t.push(base.slice(0, -1));
  if (base.endsWith('ied')) t.push(base.slice(0, -3) + 'y');
  if (base.endsWith('ed')) t.push(base.slice(0, -2), base.slice(0, -1));
  if (base.endsWith('ing')) t.push(base.slice(0, -3), base.slice(0, -3) + 'e');
  if (base.endsWith('er')) t.push(base.slice(0, -2), base.slice(0, -1));
  if (base.endsWith('est')) t.push(base.slice(0, -3), base.slice(0, -2));
  if (/([b-df-hj-np-tv-z])\1$/.test(base)) t.push(base.slice(0, -1));
  return t;
};

/** The pack's Arabic for a word, or '' - and the form of the word that was found. */
export async function packLookUp(word) {
  const data = await read();
  if (!data) return { ar: '', word: '' };
  const base = plain(word).replace(/'s$/, '');
  for (const t of triesFor(base)) {
    const hit = data.w[t];
    if (hit && hit.length) return { ar: hit.join('، '), word: t };
  }
  return { ar: '', word: '' };
}

export const PACK_URL = URL;
export const PACK_NOTICE = NOTICE;
