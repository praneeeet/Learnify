// Copies pdf.js runtime assets (CMaps for CJK text, standard fonts, wasm image decoders) into public/pdfjs
// so the reader can render every PDF. Runs automatically before `dev` and `build`.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules', 'pdfjs-dist');
const dest = path.join(root, 'public', 'pdfjs');
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const from = path.join(src, dir);
  if (fs.existsSync(from)) fs.cpSync(from, path.join(dest, dir), { recursive: true });
}
console.log('[pdfjs] assets copied to public/pdfjs');
