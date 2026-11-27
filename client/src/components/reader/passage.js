// Fuzzy location of a passage (citation snippet or highlight) inside page text.

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Strip ellipses / quotes that snippets often carry. */
export function cleanSnippet(snippet) {
  return String(snippet || '')
    .replace(/^[\s.…"'“”‘’]+|[\s.…"'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordsOf(s) {
  return cleanSnippet(s).split(' ').map(w => w.replace(/[^\p{L}\p{N}]+/gu, '')).filter(Boolean);
}

function buildRe(words) {
  // Words may be separated by spaces, punctuation or line-break hyphenation, or (in PDF text runs) nothing at all.
  return new RegExp(words.map(escapeRe).join('[^\\p{L}\\p{N}]*'), 'iu');
}

/**
 * Find a passage in `text`. Tries progressively shorter word windows so that small extraction differences
 * (hyphenation, ligatures, trailing text) still match. Returns {start, end} into `text`, or null.
 */
export function findPassage(text, snippet, { maxWords = 14, minWords = 4 } = {}) {
  if (!text || !snippet) return null;
  const words = wordsOf(snippet);
  if (!words.length) return null;
  const windows = [];
  for (let n = Math.min(maxWords, words.length); n >= Math.min(minWords, words.length); n -= 3) {
    windows.push(words.slice(0, n));
    const mid = Math.floor((words.length - n) / 2);
    if (mid > 0) windows.push(words.slice(mid, mid + n));
  }
  for (const w of windows) {
    let re;
    try { re = buildRe(w); } catch { continue; }
    const m = re.exec(text);
    if (!m) continue;
    const start = m.index;
    let end = m.index + m[0].length;
    // Extend to the end of the snippet when its last words follow closely
    if (w === windows[0] && words.length > w.length) {
      const tail = words.slice(-Math.min(6, words.length - w.length));
      const rest = text.slice(end, end + cleanSnippet(snippet).length * 1.5 + 80);
      const t = buildRe(tail).exec(rest);
      if (t) end += t.index + t[0].length;
    }
    return { start, end };
  }
  return null;
}

/**
 * Split `text` into segments for rendering marks. ranges: {start, end, kind, id}[] (may overlap; later ones win).
 * Returns [{text, kind?, id?}].
 */
export function segmentText(text, ranges) {
  if (!ranges.length) return [{ text }];
  const owner = new Array(text.length).fill(null);
  ranges.forEach(r => { for (let i = Math.max(0, r.start); i < Math.min(text.length, r.end); i++) owner[i] = r; });
  const out = [];
  let cur = null;
  let buf = '';
  for (let i = 0; i < text.length; i++) {
    if (owner[i] !== cur) {
      if (buf) out.push({ text: buf, kind: cur?.kind, id: cur?.id });
      buf = '';
      cur = owner[i];
    }
    buf += text[i];
  }
  if (buf) out.push({ text: buf, kind: cur?.kind, id: cur?.id });
  return out;
}
