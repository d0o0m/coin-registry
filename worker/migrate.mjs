// Applies pending migrations to D1 from inside the Worker, so a deploy never
// needs extra database permissions. Each migration runs as one D1 batch, which
// D1 runs as a single transaction: it lands completely or not at all.
import MIGRATIONS from '../migrations/index.mjs';

let migratedInThisIsolate = false;

export async function ensureMigrated(db, migrations = MIGRATIONS) {
  if (migratedInThisIsolate && migrations === MIGRATIONS) return { applied: [] };
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id TEXT PRIMARY KEY,
       applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     )`
  ).run();
  const done = new Set(
    ((await db.prepare('SELECT id FROM schema_migrations').all()).results || []).map((r) => r.id)
  );
  const applied = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    const statements = m.statements.map((sql) => db.prepare(sql));
    // Recording the id inside the same batch means a second Worker racing us
    // fails on the primary key and rolls back instead of applying twice.
    statements.push(db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').bind(m.id));
    try {
      await db.batch(statements);
      applied.push(m.id);
    } catch (err) {
      const again = await db.prepare('SELECT id FROM schema_migrations WHERE id = ?').bind(m.id).first();
      if (!again) throw err; // a real failure, not a lost race
    }
  }
  if (migrations === MIGRATIONS) migratedInThisIsolate = true;
  return { applied };
}

export async function migrationStatus(db) {
  const rows = (await db.prepare('SELECT id, applied_at FROM schema_migrations ORDER BY id').all()).results || [];
  const appliedIds = new Set(rows.map((r) => r.id));
  return {
    applied: rows,
    pending: MIGRATIONS.map((m) => m.id).filter((id) => !appliedIds.has(id)),
  };
}

// For tests only.
export function _resetMigratedFlag() {
  migratedInThisIsolate = false;
}
