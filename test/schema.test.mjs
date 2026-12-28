import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './helpers/d1.mjs';
import { ensureMigrated, migrationStatus, _resetMigratedFlag } from '../worker/migrate.mjs';
import MIGRATIONS from '../migrations/index.mjs';

async function freshDb() {
  _resetMigratedFlag();
  const db = createD1();
  await ensureMigrated(db, MIGRATIONS.slice()); // a copy, so the per-isolate flag isn't used
  return db;
}

test('migrations apply once and record themselves', async () => {
  const db = createD1();
  const first = await ensureMigrated(db, MIGRATIONS.slice());
  assert.deepEqual(first.applied, ['0001_init']);
  const second = await ensureMigrated(db, MIGRATIONS.slice());
  assert.deepEqual(second.applied, []);
  const status = await migrationStatus(db);
  assert.deepEqual(status.pending, []);
  assert.equal(status.applied[0].id, '0001_init');
});

test('a failing migration leaves nothing half-applied', async () => {
  const db = createD1();
  const bad = { id: '9999_bad', statements: ['CREATE TABLE half_done (x)', 'THIS IS NOT SQL'] };
  await assert.rejects(ensureMigrated(db, [bad]));
  const t = await db.prepare("SELECT name FROM sqlite_master WHERE name = 'half_done'").first();
  assert.equal(t, null);
});

test('all planned tables and settings exist', async () => {
  const db = await freshDb();
  const names = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map((r) => r.name);
  for (const t of ['items', 'containers', 'photos', 'valuation_history', 'settings', 'spot_log', 'counters',
    'id_reservations', 'set_contents', 'outside_cache', 'schema_migrations']) {
    assert.ok(names.includes(t), `missing table ${t}`);
  }
  const s = await db.prepare("SELECT value FROM settings WHERE key = 'MeltRecoveryFactor'").first();
  assert.equal(s.value, '0.80');
  const c = await db.prepare("SELECT next, width FROM counters WHERE prefix = 'PB'").first();
  assert.deepEqual({ ...c }, { next: 1, width: 3 });
});

test('enum columns refuse values outside the plan', async () => {
  const db = await freshDb();
  await db.prepare("INSERT INTO containers (container_id, container_type) VALUES ('PB-001', 'PillBottle')").run();
  await assert.rejects(db.prepare("INSERT INTO containers (container_id, container_type) VALUES ('PB-002', 'Bucket')").run());
  await db.prepare("INSERT INTO items (item_id, entry_type, container_id, composition) VALUES ('ITM-00001', 'Coin_Lot', 'PB-001', 'CuNi')").run();
  await assert.rejects(db.prepare("INSERT INTO items (item_id, entry_type) VALUES ('ITM-00002', 'Coin_Pile')").run());
  await assert.rejects(db.prepare("INSERT INTO items (item_id, entry_type, composition) VALUES ('ITM-00003', 'Coin_Single', 'Unobtainium')").run());
  await assert.rejects(db.prepare("INSERT INTO items (item_id, entry_type, container_id) VALUES ('ITM-00004', 'Coin_Single', 'PB-999')").run(), /FOREIGN KEY/);
  await assert.rejects(db.prepare("INSERT INTO items (item_id, entry_type, year_from, year_to) VALUES ('ITM-00005', 'Coin_Lot', 1999, 1990)").run());
});

test('items and containers can be retired but never deleted', async () => {
  const db = await freshDb();
  await db.prepare("INSERT INTO containers (container_id, container_type) VALUES ('PB-001', 'PillBottle')").run();
  await db.prepare("INSERT INTO items (item_id, entry_type, container_id) VALUES ('ITM-00001', 'Coin_Single', 'PB-001')").run();
  await assert.rejects(db.prepare("DELETE FROM items WHERE item_id = 'ITM-00001'").run(), /never deleted/);
  await assert.rejects(db.prepare("DELETE FROM containers WHERE container_id = 'PB-001'").run(), /never deleted/);
  await db.prepare("UPDATE items SET status = 'Retired' WHERE item_id = 'ITM-00001'").run();
  assert.equal((await db.prepare("SELECT status FROM items").first()).status, 'Retired');
});

test('valuation history is append-only; only superseded_by may be set, once', async () => {
  const db = await freshDb();
  await db.prepare("INSERT INTO items (item_id, entry_type) VALUES ('ITM-00001', 'Coin_Single')").run();
  const ins = "INSERT INTO valuation_history (valuation_id, item_id, source, value_typical_total, change_reason) VALUES (?, 'ITM-00001', 'Manual', ?, 'initial')";
  await db.prepare(ins).bind('VAL-000001', 10).run();
  await db.prepare(ins).bind('VAL-000002', 12).run();
  await assert.rejects(db.prepare("UPDATE valuation_history SET value_typical_total = 99 WHERE valuation_id = 'VAL-000001'").run(), /append-only/);
  await assert.rejects(db.prepare("DELETE FROM valuation_history").run(), /append-only/);
  await db.prepare("UPDATE valuation_history SET superseded_by = 'VAL-000002' WHERE valuation_id = 'VAL-000001'").run();
  await assert.rejects(db.prepare("UPDATE valuation_history SET superseded_by = NULL WHERE valuation_id = 'VAL-000001'").run(), /append-only/);
  assert.equal((await db.prepare("SELECT value_typical_total v FROM valuation_history WHERE valuation_id='VAL-000001'").first()).v, 10);
});

test('counters only go up and reservations are permanent', async () => {
  const db = await freshDb();
  await db.prepare("UPDATE counters SET next = 5 WHERE prefix = 'PB'").run();
  await assert.rejects(db.prepare("UPDATE counters SET next = 2 WHERE prefix = 'PB'").run(), /only go up/);
  await assert.rejects(db.prepare("DELETE FROM counters WHERE prefix = 'PB'").run(), /never deleted/);
  await db.prepare("INSERT INTO id_reservations (id, prefix) VALUES ('PB-001', 'PB')").run();
  await assert.rejects(db.prepare("DELETE FROM id_reservations").run(), /never released/);
});
