// (Re)creates the shared demo account with sample data:  node server/db/seed.js  (npm run db:seed)
// Idempotent: the existing demo user (and everything it owns, including uploads) is deleted first.
import { pool, query } from '../config/db.js';
import { createUser, deleteUserCompletely } from '../services/userService.js';
import { seedDemoData } from '../services/demoSeedService.js';

const DEMO_EMAIL = 'demo@studyos.local';
const DEMO_PASSWORD = 'demo12345';

async function main() {
  const existing = await query('SELECT id FROM users WHERE email = $1', [DEMO_EMAIL]);
  for (const row of existing.rows) await deleteUserCompletely(row.id);

  const user = await createUser({ name: 'Demo Student', email: DEMO_EMAIL, password: DEMO_PASSWORD });
  try {
    const counts = await seedDemoData(user.id);
    console.log(`[seed] demo data: ${counts.subjects} subjects, ${counts.concepts} concepts, ${counts.cards} flashcards, `
      + `${counts.questions} quiz questions, ${counts.tasks} tasks`);
  } catch (err) {
    await deleteUserCompletely(user.id).catch(() => {});
    throw err;
  }
  console.log(`[seed] ${existing.rowCount ? 'recreated' : 'created'} demo account`);
  console.log(`[seed]   email:    ${DEMO_EMAIL}`);
  console.log(`[seed]   password: ${DEMO_PASSWORD}`);
}

main()
  .catch(err => {
    console.error(`[seed] failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
