// The interface's icons: 24 × 24, drawn in currentColor with one round-ended line, at the weight iPad's own symbols have
// beside text of this size. They stand only where the sign is one everybody knows; anything else is a picture of the
// thing itself (ui-pictures.js) or a word. Every button keeps its name for VoiceOver, and a mouse's tooltip.

const svg = (d) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const dot = (x, y, r = 1.15) => `<circle cx="${x}" cy="${y}" r="${r}" fill="currentColor" stroke="none"/>`;
const BOOK = 'M12 20c-2.3-1.4-5-1.7-8.2-1.2v-8.6c3.2-.5 5.9-.2 8.2 1.2 2.3-1.4 5-1.7 8.2-1.2v8.6C17 18.3 14.3 18.6 12 20zM12 11.4V20';

export const ICON = {
  // the library
  index: svg(`<path d="M9.2 6.4h11M9.2 12h11M9.2 17.6h11"/>${dot(4.8, 6.4)}${dot(4.8, 12)}${dot(4.8, 17.6)}`),
  arrange: svg('<path d="M8 19.2V5M4.2 8.8 8 5l3.8 3.8M16 4.8V19M12.2 15.2 16 19l3.8-3.8"/>'),
  plus: svg('<path d="M12 4.8v14.4M4.8 12h14.4"/>'),
  file: svg('<path d="M6.3 3.6h7.4L18 7.9v12.5H6.3zM13.5 3.8V8.2h4.3"/>'),
  folder: svg('<path d="M3.4 18.8V5.6h6.1l2 2.5h9.1v10.7z"/>'),
  info: svg(`<circle cx="12" cy="12" r="8.6"/><path d="M12 11.2v5.2"/>${dot(12, 7.9, 1.1)}`),
  lamp: svg('<path d="M8.7 4h6.6l3.3 7.4H5.4zM12 11.4v8.4M8 19.9h8M15.4 11.6v2.9"/>'),
  settings: svg('<path d="M9.73 5.38L10.08 3.00L13.92 3.00L14.27 5.38L15.08 5.71L17.01 4.28L19.72 6.99L18.29 8.92L18.62 9.73L21.00 10.08L21.00 13.92L18.62 14.27L18.29 15.08L19.72 17.01L17.01 19.72L15.08 18.29L14.27 18.62L13.92 21.00L10.08 21.00L9.73 18.62L8.92 18.29L6.99 19.72L4.28 17.01L5.71 15.08L5.38 14.27L3.00 13.92L3.00 10.08L5.38 9.73L5.71 8.92L4.28 6.99L6.99 4.28L8.92 5.71z"/><circle cx="12" cy="12" r="3.1"/>'),
  help: svg(`<circle cx="12" cy="12" r="8.6"/><path d="M9.5 9.6a2.6 2.6 0 1 1 3.8 2.4c-.9.5-1.3 1-1.3 1.8"/>${dot(12, 16.7, 1.05)}`),
  // to act
  scissors: svg('<circle cx="6.4" cy="17.6" r="2.7"/><circle cx="17.6" cy="17.6" r="2.7"/><path d="M8.3 15.5 18.4 3.6M15.7 15.5 5.6 3.6"/>'),
  close: svg('<path d="M6.4 6.4l11.2 11.2M17.6 6.4 6.4 17.6"/>'),
  fetch: svg('<path d="M12 4.6v10.6M7.4 10.8l4.6 4.6 4.6-4.6M5 19.4h14"/>'),
  globe: svg('<circle cx="12" cy="12" r="8.2"/><path d="M3.8 12h16.4M12 3.8c2.4 2.3 3.6 5 3.6 8.2s-1.2 5.9-3.6 8.2c-2.4-2.3-3.6-5-3.6-8.2s1.2-5.9 3.6-8.2z"/>'),
  check: svg('<path d="M4.8 12.6l4.7 4.7L19.4 7"/>'),
  trash: svg('<path d="M4.4 6.8h15.2M9.3 6.6V4.4h5.4v2.2M6.4 7l.9 12.8h9.4L17.6 7M10.2 10.6v5.6M13.8 10.6v5.6"/>'),
  select: svg('<circle cx="12" cy="12" r="8.6"/><path d="M8.2 12.4l2.6 2.6 5-5.5"/>'),
  all: svg('<path d="M4 8.6h11.4V20H4zM8.4 8.4V4H20v11.4h-4.4M6.9 14.4l2.1 2.1 3.7-4.1"/>'),
  picture: svg('<path d="M12.6 5H5.4A1.6 1.6 0 0 0 3.8 6.6v11a1.6 1.6 0 0 0 1.6 1.6h12.2a1.6 1.6 0 0 0 1.6-1.6v-6.2M4 16.4l4.4-4.3 4.2 4.2 2.2-2.1 4.2 4M18.6 3v6.4M15.4 6.2h6.4"/>'),
  share: svg('<path d="M12 14.6V3.4M8.2 7 12 3.2 15.8 7M8.4 10.4H5.8v10h12.4v-10h-2.6"/>'),
  up: svg('<path d="M12 18.8V5.6M6.2 11.2 12 5.4l5.8 5.8"/>'),
  down: svg('<path d="M12 5.2v13.2M6.2 12.8l5.8 5.8 5.8-5.8"/>'),
  reset: svg('<path d="M4.6 4.8v4.9h4.9M5 9.6a7.6 7.6 0 1 1-.5 4.6"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.6"/><path d="M12 7.2V12l3.2 2"/>'),
  // a book
  left: svg('<path d="M14.8 4.8 7.6 12l7.2 7.2"/>'),
  right: svg('<path d="M9.2 4.8l7.2 7.2-7.2 7.2"/>'),
  hand: svg('<path d="M8 13V6.3a1.4 1.4 0 0 1 2.8 0v4.9M10.8 10.8V4.9a1.4 1.4 0 0 1 2.8 0v5.9M13.6 11V5.9a1.4 1.4 0 0 1 2.8 0v5.9M16.4 11.8V8.5a1.4 1.4 0 0 1 2.8 0v5.7c0 3.7-2.4 6.3-6 6.3-2.8 0-4.4-1.1-5.8-3.3L4.5 12.7c-.9-1.5.9-2.8 2.1-1.6L8 12.8"/>'),
  flag: svg('<path d="M7 3.8h10v16.4l-5-4.1-5 4.1z"/>'),
  book: svg('<path d="M6 19V5.6a2 2 0 0 1 2-2h10.4v13.6H7.9A1.9 1.9 0 0 0 6 19zm0 0a1.6 1.6 0 0 0 1.7 1.5h10.7v-3.3"/>'),
  open: svg(`<path d="M12 18.6c-2.3-1.4-5-1.7-8.2-1.2V6.8c3.2-.5 5.9-.2 8.2 1.2 2.3-1.4 5-1.7 8.2-1.2v10.6c-3.2-.5-5.9-.2-8.2 1.2zM12 8v10.6"/>`),
  loupe: svg('<circle cx="10.4" cy="10.4" r="6.2"/><path d="M15 15l5.2 5.2"/>'),
  // (a lens over a letter, not the loupe that stands for a search)
  // the tray's own hide control: a pair of glasses, not a lens, so it never reads as the reading glass
  glasses: svg('<circle cx="7.2" cy="13.2" r="3.7"/><circle cx="16.8" cy="13.2" r="3.7"/><path d="M10.9 12.8c.7-.6 1.5-.6 2.2 0M3.5 12.5 2.3 10.6M20.5 12.5 21.7 10.6"/>'),
  glass: svg('<circle cx="11" cy="10.6" r="7.3"/><path d="M16.4 15.9l4.2 4.4M8.2 13.7l2.8-6.6 2.8 6.6M9.1 11.7h3.8"/>'),
  copy: svg('<rect x="8.6" y="8.4" width="11.2" height="12" rx="1.8"/><path d="M5.8 15.6H5.2A1.4 1.4 0 0 1 3.8 14.2V5a1.4 1.4 0 0 1 1.4-1.4h8.6A1.4 1.4 0 0 1 15.2 5v.6"/>'),
  pages: svg('<path d="M4.4 4.2h6v7h-6zM13.6 4.2h6v7h-6zM4.4 13.6h6v6.6h-6zM13.6 13.6h6v6.6h-6z"/>'),
  bookcase: svg('<path d="M4.4 3.8h15.2v16.4H4.4zM4.4 9.3h15.2M4.4 14.8h15.2M7.4 9.1V6.3M9.9 9.1V5.9M16.6 14.6v-2.9M14.1 14.6v-3.4M7.4 20v-2.9M9.9 20v-3.3"/>'),
  shelf: svg('<path d="M3.6 19.6h16.8M5.4 19.4V6.2h3.4v13.2M8.8 19.4V4.4h3.8v15M13.9 19.1l-.1-.4 3.4-12 3 .9-3.4 12"/>'),
  redo: svg('<path d="M15.6 4.8l4 4.1-4 4.1M19.2 8.9H9.8a5.2 5.2 0 0 0 0 10.4h3.4"/>'),
  undo: svg('<path d="M8.4 4.8 4.4 8.9l4 4.1M4.8 8.9h9.4a5.2 5.2 0 0 1 0 10.4h-3.4"/>'),
  mark: svg('<path d="M4.4 19.6l1.1-4.3L16 4.8l3.2 3.2L8.7 18.5zM13.8 7l3.2 3.2"/>'),
  keep: svg('<path d="M12 3.6v11M8.2 11 12 14.8 15.8 11M4.6 14.8v4.6h14.8v-4.6"/>'),
  restore: svg('<path d="M4.9 9.6a7.6 7.6 0 1 1-.4 4.2M4.4 5.2v4.6H9M12.2 8.2v4.3l2.9 1.7"/>'),
  moon: svg('<path d="M19.4 14.2A8 8 0 0 1 9.8 4.6a8 8 0 1 0 9.6 9.6z"/>'),
  lines: svg('<path d="M4 6.2h16M4 18h16"/><path d="M4.6 12.1h11.6" stroke-width="5" opacity=".45"/><path d="M4 12.1h16"/>'),
  type: svg('<path d="M2.8 18.4 7.9 5.4l5.1 13M4.6 14h6.6"/><circle cx="17.3" cy="15.2" r="3.2"/><path d="M20.5 11.8v6.6"/>'),
  more: svg(`<path d="M5.6 12h.01M12 12h.01M18.4 12h.01" stroke-width="2.6"/>`),
  translate: svg('<path d="M3.4 5.6h9M7.9 3.5v2.1M10.3 5.6c0 3.7-2.7 6.8-6.6 8.4M5.2 9.3c1.1 2.2 3 3.6 5.3 4.4"/><path d="M12.5 20.5 16.8 9.9l4.3 10.6M14.1 17.2h5.4"/>'),
  camera: svg('<path d="M3.8 8.6h3.3l1.4-2.3h6.9l1.4 2.3h3.4v10.3H3.8z"/><circle cx="12" cy="13.4" r="3.4"/>'),
  // a voice note: a small microphone, and the same one at play
  voice: svg('<path d="M12 4.2a2.6 2.6 0 0 1 2.6 2.6v5a2.6 2.6 0 0 1-5.2 0v-5A2.6 2.6 0 0 1 12 4.2z"/><path d="M6.8 11.4a5.2 5.2 0 0 0 10.4 0M12 16.6v3.2M9.2 19.8h5.6"/>'),
  play: svg('<path d="M8.6 5.4v13.2l10-6.6z"/>'),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="1.6"/>'),
  note: svg('<path d="M5.2 3.6h9.2L19 8.1v12.3H5.2zM14 3.8v4.6h4.6"/><path d="M7.9 12.6h7.6M7.9 15.8h5.2"/>'),
  // the ends of a slider
  small: svg('<path d="M8.4 16.4 12 7.4l3.6 9M9.6 13.4h4.8"/>'),
  large: svg('<path d="M5 19.6 12 3.6l7 16M7.4 14.2h9.2"/>'),
  tight: svg('<path d="M4.4 7.2h15.2M4.4 10.4h15.2M4.4 13.6h15.2M4.4 16.8h15.2"/>'),
  airy: svg('<path d="M4.4 5.4h15.2M4.4 12h15.2M4.4 18.6h15.2"/>'),
  narrow: svg('<path d="M5 3.6h14v16.8H5z"/><path d="M7.6 7.4h8.8M7.6 10.6h8.8M7.6 13.8h8.8M7.6 17h8.8" stroke-width="1.3"/>'),
  broad: svg('<path d="M5 3.6h14v16.8H5z"/><path d="M9.6 9.2h4.8M9.6 12h4.8M9.6 14.8h4.8" stroke-width="1.3"/>'),
  dim: svg(`<circle cx="12" cy="12" r="3"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => dot(+(12 + 6.4 * Math.cos((i * Math.PI) / 4)).toFixed(2), +(12 + 6.4 * Math.sin((i * Math.PI) / 4)).toFixed(2), 0.85)).join('')}`),
  bright: svg('<circle cx="12" cy="12" r="4.1"/><path d="M18.90 12.00L21.30 12.00M16.88 16.88L18.58 18.58M12.00 18.90L12.00 21.30M7.12 16.88L5.42 18.58M5.10 12.00L2.70 12.00M7.12 7.12L5.42 5.42M12.00 5.10L12.00 2.70M16.88 7.12L18.58 5.42"/>'),
  calm: svg('<path d="M4 12h16"/>'),
  lively: svg('<path d="M3.4 12c1.4-6.4 2.9-6.4 4.3 0s2.9 6.4 4.3 0 2.9-6.4 4.3 0 2.9 6.4 4.3 0"/>'),
  press: svg('<path d="M2.8 13.4c4.6-5.2 8.4-7.6 18.4-4.6-6.4.6-10.6 7.4-18.4 4.6z" fill="currentColor"/>'),
  steady: svg('<path d="M3 12c.9-4.4 1.9-4.4 2.8 0s1.9 4.2 2.8 0 1.6-2.6 2.5-1.2c.7 1.1 1.4 1.2 2.5 1.2H21"/>'),
  lampLeft: svg(`<path d="${BOOK}"/>${dot(5.6, 4.9, 2.1)}`),
  lampRight: svg(`<path d="${BOOK}"/>${dot(18.4, 4.9, 2.1)}`),
  // The tray's pictures: drawn in the register of her own tool sheet - filled forms with a light on them, not line
  // signs - so the book, the camera, the writing hand and the microphone sit beside the pens as one set.
  bookPic: svg('<path d="M6.4 3.8h8.4a2 2 0 0 1 2 2v12.4a2 2 0 0 1-2 2H6.4z" fill="currentColor" stroke="none"/><path d="M6.4 3.8H4.9a1.5 1.5 0 0 0-1.5 1.5v13.4a1.5 1.5 0 0 0 1.5 1.5h1.5z" fill="currentColor" stroke="none" opacity=".5"/><path d="M8.6 7.6h4.2M8.6 10.4h4.2M8.6 13.2h2.6" stroke="#fff" stroke-width="1.15" opacity=".62"/>'),
  cameraPic: svg('<rect x="2.9" y="7.2" width="18.2" height="11.8" rx="2.6" fill="currentColor" stroke="none"/><path d="M8.5 7.2 9.9 4.4h4.2l1.4 2.8z" fill="currentColor" stroke="none"/><circle cx="12" cy="13.1" r="3.6" fill="#fff" stroke="none" opacity=".92"/><circle cx="12" cy="13.1" r="1.9" fill="currentColor" stroke="none"/><circle cx="17.4" cy="9.8" r=".85" fill="#fff" stroke="none" opacity=".8"/>'),
  writePic: svg('<path d="M4.2 19.6h15.6" stroke="currentColor" stroke-width="1.6"/><path d="M6.4 15.9 15.6 6.7a1.9 1.9 0 0 1 2.7 2.7l-9.2 9.2-3.9.9z" fill="currentColor" stroke="none"/><path d="M14.4 8l2.6 2.6" stroke="#fff" stroke-width="1.2" opacity=".6"/><path d="M6.2 12.4c-1.5.6-2.4 1.9-2.4 3.6 0 1.1.4 2 1.2 2.8" stroke="currentColor" stroke-width="1.5" opacity=".55"/>'),
  micPic: svg('<rect x="9.1" y="2.9" width="5.8" height="10.2" rx="2.9" fill="currentColor" stroke="none"/><path d="M6.3 11.5a5.7 5.7 0 0 0 11.4 0" stroke="currentColor" stroke-width="1.7" fill="none"/><path d="M12 17.2v3.3M9 20.7h6" stroke="currentColor" stroke-width="1.7"/><path d="M10.9 5.4v3.4" stroke="#fff" stroke-width="1.1" opacity=".55"/>'),
  // the shapes a tool can lay: a free line, an arrow, a ruled straight line
  wobble: svg('<path d="M3.8 14.8c2.4-4.6 4.2-4.8 5.8-.6s3.2 4 5.8-.4c.8-1.4 1.7-2.2 3-2.6"/>'),
  arrowShape: svg('<path d="M4.2 18.8 19.4 6"/><path d="M13.6 5.4 19.8 5.8 19.2 12"/>'),
  rule: svg('<path d="M3.6 17.4 16.4 4.6a1.7 1.7 0 0 1 2.4 0l.6.6a1.7 1.7 0 0 1 0 2.4L6.6 20.4H3.6z"/><path d="M8.4 15.6l1.5 1.5M11.4 12.6l1.5 1.5"/>'),
  // the tools in the tray, drawn as marks and not as photographs: one family, one optical size, so a 21px cell still
  // says which tool it is. The pen is a nib; the pencil a sharpened body with its ferrule; the highlighter a chisel tip
  // under a wide body; the eraser a block with a lifted corner.
  pen: svg('<path d="M12 3.4 15.2 11.6 12 20.6 8.8 11.6z"/><path d="M12 11.9v3.7"/>'),
  pencil: svg('<path d="M4.4 19.6l1.2-4.2L14.8 6.2a1.9 1.9 0 0 1 2.7 2.7L8.3 18.2z"/><path d="M13.4 7.5l2.9 2.9"/><path d="M5.6 15.4l3 3"/>'),
  marker: svg('<path d="M8.6 20.6 10 15.6h4l1.4 5z"/><path d="M10 15.6V6.6h4v9"/><path d="M9.4 6.6h5.2"/>'),
  eraser: svg('<path d="M4.6 15.8 11 9.4a1.8 1.8 0 0 1 2.5 0l3.1 3.1a1.8 1.8 0 0 1 0 2.5L12 19.6H8z"/><path d="M8.2 12.2l5.6 5.6"/><path d="M4.6 19.6h14.8"/>'),
  chisel: svg('<path d="M6.2 17.5 13.6 6.5h4.2L10.4 17.5z" fill="currentColor"/>'),
  round: svg('<circle cx="12" cy="12" r="5" fill="currentColor"/>'),
};

/** A button (or other element) shows an icon and keeps its name: for VoiceOver, and as a mouse's tooltip. */
export function setIcon(el, icon, name = null) {
  if (!el) return el;
  el.innerHTML = ICON[icon];
  if (name) nameIt(el, name);
  return el;
}

export function nameIt(el, name) {
  el.setAttribute('aria-label', name);
  el.title = name;
}
