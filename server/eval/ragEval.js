// Retrieval evaluation: runs every question in rag-eval.json through retrieve() for one user and prints Recall@k.
// Usage: node server/eval/ragEval.js --email demo@studyos.local [--k 5] [--file path/to/cases.json]
// With AI enabled each question costs one embedding call (hybrid search); with AI_DISABLED=1 it measures keyword search only.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { query, pool } from '../config/db.js';
import { retrieve } from '../services/retrievalService.js';
import { aiEnabled } from '../services/ai/gemini.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function matches(hit, c) {
  if (c.expectKeyword && hit.content.toLowerCase().includes(c.expectKeyword.toLowerCase())) return true;
  if (c.expectMaterial) {
    const name = (hit.materialName || hit.noteTitle || '').toLowerCase();
    if (!name.includes(c.expectMaterial.toLowerCase())) return false;
    return c.expectPage == null || hit.page === c.expectPage;
  }
  return false;
}

async function main() {
  const email = arg('email', 'demo@studyos.local');
  const file = path.resolve(arg('file', path.join(__dirname, 'rag-eval.json')));
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  const k = parseInt(arg('k', spec.k || 5), 10);
  const u = await query('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  if (!u.rowCount) throw new Error(`No user with email ${email} (run "npm run db:seed" for the demo account)`);
  const userId = u.rows[0].id;

  console.log(`RAG eval: ${spec.cases.length} questions, user ${email}, k=${k}, mode=${aiEnabled() ? 'hybrid (vector + keyword)' : 'keyword only'}\n`);
  let found = 0;
  let rrSum = 0;
  for (const c of spec.cases) {
    const hits = await retrieve({ userId, query: c.question, k });
    const rank = hits.findIndex(h => matches(h, c));
    if (rank >= 0) { found++; rrSum += 1 / (rank + 1); }
    const top = hits[0] ? `${hits[0].materialName || hits[0].noteTitle}${hits[0].page ? ` p.${hits[0].page}` : ''}` : '(no hits)';
    console.log(`${rank >= 0 ? 'PASS' : 'MISS'}  #${rank >= 0 ? rank + 1 : '-'}  ${c.question}\n        top: ${top}`);
  }
  const n = spec.cases.length || 1;
  console.log(`\nRecall@${k}: ${(found / n).toFixed(2)} (${found}/${spec.cases.length})   MRR: ${(rrSum / n).toFixed(2)}`);
}

main()
  .catch(err => { console.error(`[rag-eval] ${err.message}`); process.exitCode = 1; })
  .finally(() => pool.end());
