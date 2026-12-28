// A small stand-in for Cloudflare D1 built on Node's own SQLite, so the real
// schema, triggers and Worker routes can be tested without Cloudflare.
import { DatabaseSync } from 'node:sqlite';

class Statement {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Statement(this.db, this.sql, params);
  }
  _stmt() {
    return this.db.prepare(this.sql);
  }
  async all() {
    return { success: true, results: this._stmt().all(...this.params), meta: {} };
  }
  async first(col) {
    const row = this._stmt().get(...this.params) ?? null;
    if (row && col) return row[col];
    return row;
  }
  async run() {
    if (/\bRETURNING\b/i.test(this.sql)) {
      const results = this._stmt().all(...this.params);
      return { success: true, results, meta: { changes: results.length } };
    }
    const r = this._stmt().run(...this.params);
    return { success: true, results: [], meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } };
  }
}

export function createD1() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  return {
    raw: db,
    prepare(sql) {
      return new Statement(db, sql);
    },
    // D1 batches are transactions: all or nothing.
    async batch(statements) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(/^\s*(SELECT|WITH)\b/i.test(s.sql) ? await s.all() : await s.run());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}
