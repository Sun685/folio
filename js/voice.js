// Voice notes: what a recording is kept as, and what leaves the app when she shares it.
//
// A browser is not reliable about saying what it recorded. Safari may report no type at all for a perfectly good
// AAC recording, and a file called .webm that really holds mp4 is opened as a video, or not at all - which is what
// a phone shows when the name and the bytes disagree. So the container is read from the recording's own first
// bytes, and the name and the type are taken from that.
//
// And what she sends out is always a plain audio file: AAC in an .m4a where the browser records it (the format a
// phone already plays), and 16-bit PCM in a .wav where it only records WebM or Ogg, since nothing else opens those.

/** What to ask the recorder for, best first: a format the rest of the world plays. */
export const REC_TYPES = [
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/aac',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
];

export function pickRecType() {
  const MR = window.MediaRecorder;
  if (!MR || !MR.isTypeSupported) return undefined;
  return REC_TYPES.find((t) => {
    try {
      return MR.isTypeSupported(t);
    } catch {
      return false;
    }
  });
}

/** The container, as the file itself says: 'mp4', 'webm', 'ogg', 'wav', or null when it says nothing. */
export async function sniff(blob) {
  let head;
  try {
    head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
  } catch {
    return null;
  }
  const ascii = (a, b) => String.fromCharCode(...head.subarray(a, b));
  if (head.length >= 12 && ascii(4, 8) === 'ftyp') return 'mp4';
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'webm';
  if (head.length >= 4 && ascii(0, 4) === 'OggS') return 'ogg';
  if (head.length >= 4 && ascii(0, 4) === 'RIFF') return 'wav';
  return null;
}

/** … or, failing that, what the browser called it. */
export function fromMime(mime) {
  const m = (mime || '').toLowerCase();
  if (/mp4|m4a|aac/.test(m)) return 'mp4';
  if (/webm/.test(m)) return 'webm';
  if (/ogg|opus/.test(m)) return 'ogg';
  if (/wav/.test(m)) return 'wav';
  return null;
}

export const KIND = {
  mp4: { ext: 'm4a', type: 'audio/mp4' },
  wav: { ext: 'wav', type: 'audio/wav' },
  ogg: { ext: 'ogg', type: 'audio/ogg' },
  webm: { ext: 'webm', type: 'audio/webm' },
};

/** The extension and the type a recording goes out under: .m4a for AAC, .wav for what had to be turned into one. */
export function kindOf(mime) {
  return KIND[fromMime(mime)] || KIND.mp4;
}

/**
 * The recording as she will share it: AAC left as it is (a phone plays it, and it stays small), anything else
 * turned into a plain WAV. Returns { blob, kind, ext, type }.
 */
export async function portable(blob) {
  const kind = (await sniff(blob)) || fromMime(blob.type);
  if (kind === 'mp4' || kind === 'wav') return { blob, kind, ...KIND[kind] };
  try {
    const wav = await toWav(blob);
    if (wav.size > blob.size * 12) return { blob, kind: kind || 'webm', ...(KIND[kind] || KIND.webm) }; // (a very long one: not worth the bulk)
    return { blob: wav, kind: 'wav', ...KIND.wav };
  } catch {
    return { blob, kind: kind || 'webm', ...(KIND[kind] || KIND.webm) };
  }
}

/** Decoded to PCM and written out as a WAV: mono, 16 bit, at the rate speech needs and no more. */
async function toWav(blob) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('no audio context');
  const ctx = new AC();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const rate = Math.min(16000, buf.sampleRate);
    const n = Math.max(1, Math.round((buf.length * rate) / buf.sampleRate));
    const mono = new Float32Array(n);
    const chans = [];
    for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
    for (let i = 0; i < n; i++) {
      const at = (i * buf.sampleRate) / rate;
      const i0 = Math.min(buf.length - 1, Math.floor(at));
      const i1 = Math.min(buf.length - 1, i0 + 1);
      const f = at - i0;
      let v = 0;
      for (const ch of chans) v += ch[i0] * (1 - f) + ch[i1] * f;
      mono[i] = v / chans.length;
    }
    const bytes = new ArrayBuffer(44 + n * 2);
    const dv = new DataView(bytes);
    const str = (o, s) => {
      for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i));
    };
    str(0, 'RIFF');
    dv.setUint32(4, 36 + n * 2, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); // PCM
    dv.setUint16(22, 1, true); // mono
    dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    str(36, 'data');
    dv.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const s = Math.max(-1, Math.min(1, mono[i]));
      dv.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Blob([bytes], { type: 'audio/wav' });
  } finally {
    try {
      ctx.close();
    } catch {}
  }
}
