// Splits extracted pages into overlapping chunks for RAG.
// Chunks never cross a page boundary (so citations keep an exact page), follow Markdown headings
// (a new section starts a new chunk once the current one is reasonably full), and overlap by ~400 chars
// inside a section so a sentence cut at a boundary is still retrievable.

const HEADING_RE = /^(#{1,6})\s+(\S.*)$/;

/** Split page text into heading and paragraph blocks (code fences are kept whole). */
function blocksOf(text) {
  const blocks = [];
  let buf = [];
  let inFence = false;
  const flush = () => {
    const t = buf.join('\n').trim();
    if (t) blocks.push({ text: t });
    buf = [];
  };
  for (const line of String(text || '').split('\n')) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h = !inFence && HEADING_RE.exec(line.trim());
    if (h) {
      flush();
      blocks.push({ text: line.trim(), heading: h[2].trim().slice(0, 300) });
      continue;
    }
    if (!inFence && !line.trim()) { flush(); continue; }
    buf.push(line);
  }
  flush();
  return blocks;
}

/** Break an oversized block into pieces <= max chars: by lines, then sentences, then words. */
function splitLong(text, max) {
  if (text.length <= max) return [text];
  const units = text.includes('\n') ? text.split('\n') : text.split(/(?<=[.!?;:])\s+/);
  if (units.length === 1) {
    const out = [];
    let rest = text;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(' ', max);
      if (cut < max * 0.5) cut = max;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out;
  }
  const sep = text.includes('\n') ? '\n' : ' ';
  const out = [];
  let cur = '';
  for (const u of units) {
    for (const piece of splitLong(u, max)) {
      if (cur && cur.length + sep.length + piece.length > max) { out.push(cur); cur = piece; } else cur = cur ? cur + sep + piece : piece;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** The last ~n chars of text, starting at a sentence (or at least word) boundary. */
export function overlapTail(text, n) {
  if (!n || text.length <= n) return '';
  let tail = text.slice(text.length - n);
  const sentence = /[.!?]\s+(?=\S)/.exec(tail);
  if (sentence && sentence.index < n * 0.5) tail = tail.slice(sentence.index + sentence[0].length);
  else {
    const sp = tail.search(/\s/);
    if (sp >= 0 && sp < n * 0.3) tail = tail.slice(sp + 1);
  }
  return tail.trim();
}

/**
 * @param {{page?:number|null, text:string, heading?:string|null}[]} pages
 * @param {{target?:number, overlap?:number}} opts
 * @returns {{chunkIndex:number, page:number|null, heading:string|null, content:string, tokenEst:number}[]}
 */
export function chunkPages(pages, { target = 2400, overlap = 400 } = {}) {
  const chunks = [];
  let heading = null; // carried across pages so a section continuing on the next page keeps its heading

  for (const p of pages) {
    if (!p?.text || !p.text.trim()) continue;
    const page = p.page ?? null;
    if (p.heading) heading = String(p.heading).slice(0, 300);
    let parts = [];
    let len = 0;
    let fresh = 0; // chars of new (non-overlap) content in the current chunk
    let chunkHeading = heading;

    const emit = () => {
      if (fresh > 0) {
        const content = parts.join('\n\n').trim();
        chunks.push({ chunkIndex: chunks.length, page, heading: chunkHeading, content, tokenEst: Math.ceil(content.length / 4) });
      }
      parts = []; len = 0; fresh = 0;
    };

    for (const block of blocksOf(p.text)) {
      if (block.heading) {
        // Start a new chunk at a section boundary unless the current one is still small
        if (fresh > 0 && len >= target * 0.35) emit();
        if (fresh === 0) { parts = []; len = 0; }
        heading = block.heading;
        if (fresh === 0) chunkHeading = heading;
        parts.push(block.text);
        len += block.text.length + 2;
        fresh += block.text.length;
        continue;
      }
      for (const piece of splitLong(block.text, target)) {
        if (fresh > 0 && len + piece.length + 2 > target) {
          const tail = overlapTail(parts.join('\n\n'), overlap);
          emit();
          chunkHeading = heading;
          if (tail) { parts = [tail]; len = tail.length + 2; }
        }
        if (fresh === 0 && parts.length === 0) chunkHeading = heading;
        parts.push(piece);
        len += piece.length + 2;
        fresh += piece.length;
      }
    }
    emit();
  }
  return chunks;
}

/**
 * Join consecutive chunk contents without repeating the overlap (used to rebuild readable page text).
 * @param {string[]} contents
 */
export function joinWithoutOverlap(contents) {
  let out = '';
  for (const c of contents) {
    if (!out) { out = c; continue; }
    const probe = c.slice(0, Math.min(24, c.length));
    let joined = false;
    let from = Math.max(0, out.length - 1200);
    for (let idx = out.indexOf(probe, from); idx >= 0; idx = out.indexOf(probe, idx + 1)) {
      const suffix = out.slice(idx);
      if (c.startsWith(suffix)) { out += c.slice(suffix.length); joined = true; break; }
    }
    if (!joined) out += '\n\n' + c;
  }
  return out;
}
