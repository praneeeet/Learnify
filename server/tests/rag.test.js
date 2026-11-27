import { describe, it, expect, beforeAll } from 'vitest';
import zlib from 'zlib';
import { newUser } from './helpers.js';
import { query } from '../config/db.js';
import { chunkPages, joinWithoutOverlap, overlapTail } from '../services/chunker.js';
import { paginate, extractDocx, extractPptx, extractPdf, isPrivateAddress, fetchPublic, youtubeId, detectType, extractHtml } from '../services/extractors.js';
import { processMaterial } from '../services/ingestService.js';
import { retrieve } from '../services/retrievalService.js';
import { reindexNote, blocksToText } from '../services/noteIndexService.js';

const sentence = (topic, i) => `${topic} fact number ${i} explains how the ${topic.toLowerCase()} behaves under condition ${i}.`;
const paragraph = (topic, n, start = 0) => Array.from({ length: n }, (_, i) => sentence(topic, start + i)).join(' ');

/** Minimal ZIP writer (stored + deflated entries) for building .docx/.pptx fixtures. */
function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content, 'utf8');
    const deflate = data.length > 200;
    const body = deflate ? zlib.deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(0, 14); // crc (not checked by our reader)
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/** Minimal valid PDF with one text line per entry of each page. */
function makePdf(pageLines) {
  const objs = [];
  const n = pageLines.length;
  const pageIds = pageLines.map((_, i) => 4 + i * 2);
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${n} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  pageLines.forEach((lines, i) => {
    const stream = lines.length
      ? `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map(l => `(${l}) Tj T*`).join(' ')} ET`
      : '0 0 1 rg 72 72 100 100 re f';
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objs[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  let out = '%PDF-1.4\n';
  const offsets = [];
  for (let id = 1; id < objs.length; id++) {
    offsets[id] = out.length;
    out += `${id} 0 obj\n${objs[id]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe('chunker', () => {
  const pages = [
    { page: 1, text: `# Thermodynamics\n\n${paragraph('Entropy', 40)}\n\n## Second Law\n\n${paragraph('Heat', 30)}` },
    { page: 2, text: paragraph('Engine', 25) },
  ];
  const chunks = chunkPages(pages);

  it('keeps chunks near the target size and never mixes pages', () => {
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(2900);
      expect([1, 2]).toContain(c.page);
    }
    expect(chunks.map(c => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
    expect(chunks.filter(c => c.page === 2).every(c => c.content.includes('Engine'))).toBe(true);
  });

  it('tracks headings and carries them across pages', () => {
    expect(chunks[0].heading).toBe('Thermodynamics');
    expect(chunks.some(c => c.heading === 'Second Law' && c.content.startsWith('## Second Law'))).toBe(true);
    expect(chunks.find(c => c.page === 2).heading).toBe('Second Law');
  });

  it('overlaps consecutive chunks of a section by ~400 chars', () => {
    const [a, b] = chunks.filter(c => c.page === 1 && c.heading === 'Thermodynamics');
    const tail = overlapTail(a.content, 400);
    expect(tail.length).toBeGreaterThan(150);
    expect(tail.length).toBeLessThanOrEqual(400);
    expect(b.content.startsWith(tail)).toBe(true);
  });

  it('rebuilds page text without duplicated overlap', () => {
    const joined = joinWithoutOverlap(chunks.filter(c => c.page === 2).map(c => c.content));
    expect(joined.replace(/\s+/g, ' ')).toBe(pages[1].text.replace(/\s+/g, ' '));
  });

  it('splits a single huge paragraph and skips empty pages', () => {
    const out = chunkPages([{ page: 1, text: 'word '.repeat(3000) }, { page: 2, text: '   ' }]);
    expect(out.length).toBeGreaterThan(5);
    expect(out.every(c => c.page === 1 && c.content.length <= 2900)).toBe(true);
  });

  it('paginates long plain text at paragraph boundaries', () => {
    const text = Array.from({ length: 12 }, (_, i) => paragraph(`Topic${i}`, 8)).join('\n\n');
    const p = paginate(text);
    expect(p.length).toBeGreaterThan(1);
    expect(p.map(x => x.page)).toEqual(p.map((_, i) => i + 1));
  });
});

describe('extractors', () => {
  it('detects types and YouTube ids', () => {
    expect(detectType('Lecture 1.PDF')).toBe('PDF');
    expect(detectType('slides.pptx')).toBe('SLIDES');
    expect(detectType('main.py')).toBe('CODE');
    expect(detectType('notes.md')).toBe('MD');
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ?t=10')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x')).toBe('dQw4w9WgXcQ');
    expect(youtubeId('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });

  it('reads DOCX paragraphs, headings, lists, tables and page breaks', () => {
    const p = (t, extra = '') => `<w:p>${extra}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
    const doc = `<?xml version="1.0"?><w:document><w:body>
      ${p('Cell Biology', '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>')}
      ${p('Mitochondria produce ATP &amp; heat.')}
      ${p('Ribosomes', '<w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr>')}
      <w:tbl><w:tr><w:tc>${p('Organelle')}</w:tc><w:tc>${p('Role')}</w:tc></w:tr></w:tbl>
      <w:p><w:r><w:br w:type="page"/></w:r></w:p>
      ${p('Second page text about membranes.')}
    </w:body></w:document>`;
    const pages = extractDocx(makeZip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': doc }));
    expect(pages).toHaveLength(2);
    expect(pages[0].text).toContain('# Cell Biology');
    expect(pages[0].text).toContain('ATP & heat');
    expect(pages[0].text).toContain('- Ribosomes');
    expect(pages[0].text).toContain('Organelle | Role');
    expect(pages[1].text).toContain('membranes');
  });

  it('reads PPTX slides in presentation order with titles and notes', () => {
    const slide = (title, body) => `<p:sld><p:cSld><p:spTree>
      <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>
      <p:sp><p:nvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp>
    </p:spTree></p:cSld></p:sld>`;
    const zip = makeZip({
      'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>',
      'ppt/_rels/presentation.xml.rels': '<Relationships><Relationship Id="rId2" Type="http://x/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="http://x/slide" Target="slides/slide2.xml"/></Relationships>',
      'ppt/slides/slide1.xml': slide('Second Slide', 'Later content'),
      'ppt/slides/slide2.xml': slide('Intro', 'First content'),
      'ppt/slides/_rels/slide2.xml.rels': '<Relationships><Relationship Id="rId1" Type="http://x/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>',
      'ppt/notesSlides/notesSlide1.xml': '<p:notes><p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Remember the demo</a:t></a:r></a:p></p:txBody></p:sp></p:notes>',
    });
    const pages = extractPptx(zip);
    expect(pages.map(p => p.heading)).toEqual(['Intro', 'Second Slide']);
    expect(pages[0].text).toContain('First content');
    expect(pages[0].text).toContain('Speaker notes: Remember the demo');
    expect(pages[1].page).toBe(2);
  });

  it('reads PDFs page by page (pdf-parse v2) and flags text-less PDFs without AI', async () => {
    const pages = await extractPdf(makePdf([
      ['Lecture 3: Recursion', 'A recursive function calls itself on a smaller input.'],
      ['Base cases', 'Every recursion needs a base case to stop.'],
    ]));
    expect(pages.pageCount).toBe(2);
    expect(pages.pages.map(p => p.page)).toEqual([1, 2]);
    expect(pages.pages[0].text).toContain('recursive function calls itself');
    expect(pages.pages[1].text).toContain('base case');
    await expect(extractPdf(makePdf([[], []]))).rejects.toThrow(/no selectable text/i);
    await expect(extractPdf(Buffer.from('not a pdf at all'))).rejects.toThrow(/could not be read/i);
  });

  it('extracts readable article text from HTML', async () => {
    const html = `<html><head><title>Photosynthesis</title><script>alert(1)</script></head><body><nav>Menu</nav>
      <article><h1>Photosynthesis</h1><p>${paragraph('Chlorophyll', 12)}</p><h2>Light reactions</h2><p>${paragraph('Photon', 10)}</p></article></body></html>`;
    const { title, text } = await extractHtml(html, 'https://example.org/a');
    expect(title).toContain('Photosynthesis');
    expect(text).toContain('Chlorophyll fact number 3');
    expect(text).toContain('## Light reactions');
    expect(text).not.toContain('alert(1)');
  });

  it('blocks private and loopback addresses (SSRF)', async () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.10', '172.20.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fd00::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
    await expect(fetchPublic('http://127.0.0.1:8080/')).rejects.toThrow(/private|local/i);
    await expect(fetchPublic('http://localhost/')).rejects.toThrow(/private|local/i);
    await expect(fetchPublic('http://[::1]/')).rejects.toThrow(/private|local/i);
    await expect(fetchPublic('file:///etc/passwd')).rejects.toThrow(/http/i);
    await expect(fetchPublic('http://169.254.169.254/latest/meta-data')).rejects.toThrow(/private|local/i);
  });
});

describe('retrieval and search over ingested material', () => {
  let a;
  let b;
  let materialId;
  beforeAll(async () => {
    a = await newUser();
    b = await newUser();
    const text = `# Krebs Cycle\n\n${paragraph('Citrate', 20)}\n\n# Glycolysis\n\n${paragraph('Pyruvate', 20)}`;
    const up = await a.api.post('/api/materials/upload').attach('file', Buffer.from(text), 'biochem.md');
    expect(up.status).toBe(201);
    materialId = up.body.material.id;
    expect((await processMaterial(materialId)).status).toBe('ready');
  });

  it('retrieve finds the right passage by keyword (no AI)', async () => {
    const hits = await retrieve({ userId: a.user.id, query: 'pyruvate condition 7', k: 5 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].materialId).toBe(materialId);
    expect(hits[0].content).toContain('Pyruvate');
    expect(await retrieve({ userId: b.user.id, query: 'pyruvate', k: 5 })).toEqual([]);
  });

  it('GET /search returns materials, passages and notes, scoped to the user', async () => {
    const note = await a.api.post('/api/notes').send({ title: 'Metabolism notes' });
    await a.api.post(`/api/notes/${note.body.note.id}/blocks`).send({ type: 'text', text: 'Pyruvate enters the mitochondria.' });
    const res = await a.api.get('/api/search?q=pyruvate');
    expect(res.status).toBe(200);
    expect(res.body.passages.length).toBeGreaterThan(0);
    expect(res.body.passages.length).toBeLessThanOrEqual(5);
    const p = res.body.passages[0];
    expect(p.materialId).toBe(materialId);
    expect(p.link).toMatch(new RegExp(`^/materials/${materialId}\\?page=\\d+&chunk=\\d+$`));
    expect(p.snippet.toLowerCase()).toContain('pyruvate');
    expect(res.body.notes.map(n => n.id)).toContain(note.body.note.id);
    const byName = await a.api.get('/api/search?q=biochem');
    expect(byName.body.materials.map(m => m.id)).toContain(materialId);
    for (const key of ['materials', 'notes', 'concepts', 'flashcards', 'passages']) expect(Array.isArray(res.body[key])).toBe(true);

    const other = await b.api.get('/api/search?q=pyruvate');
    expect(other.body.passages).toEqual([]);
    expect(other.body.notes).toEqual([]);
    expect((await a.api.get('/api/search?q=p')).status).toBe(400);
  });

  it('indexes note text so the tutor and search can use it', async () => {
    const note = await a.api.post('/api/notes').send({ title: 'Enzymes' });
    const id = note.body.note.id;
    await a.api.post(`/api/notes/${id}/blocks`).send({ type: 'h1', text: 'Catalysts' });
    await a.api.post(`/api/notes/${id}/blocks`).send({ type: 'bullet', text: 'Lysozyme hydrolyses peptidoglycan walls' });
    expect((await reindexNote(id)).chunks).toBe(1);
    const c = await query('SELECT heading, content, page FROM chunks WHERE note_id = $1', [id]);
    expect(c.rows[0].content).toContain('- Lysozyme');
    const hits = await retrieve({ userId: a.user.id, query: 'lysozyme peptidoglycan' });
    expect(hits[0].noteId).toBe(id);
    const res = await a.api.get('/api/search?q=lysozyme');
    expect(res.body.passages[0].link).toBe(`/notes?id=${id}`);
    expect(blocksToText([{ type: 'todo', text: 'x', done: true }, { type: 'code', text: 'a=1' }])).toBe('- [x] x\n\n```\na=1\n```');
  });
});
