import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { DATA } from './config.js';

export const db = new DatabaseSync(path.join(DATA, 'onpurpose.db'));
db.exec(`
PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL COLLATE NOCASE, name TEXT NOT NULL, pass TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, name TEXT NOT NULL, tz TEXT NOT NULL DEFAULT 'UTC', color TEXT NOT NULL DEFAULT '#1f5eff', logo TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members(ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY(ws,user_id));
CREATE TABLE IF NOT EXISTS invites(hash TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, role TEXT NOT NULL, label TEXT, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS connections(id TEXT PRIMARY KEY, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, platform TEXT NOT NULL, name TEXT NOT NULL, external_id TEXT, creds TEXT, settings TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'ok', error TEXT, synced INTEGER, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, connection_id TEXT REFERENCES connections ON DELETE CASCADE, external_id TEXT, parent_id TEXT REFERENCES items ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, link TEXT, source TEXT, file TEXT, thumb INTEGER NOT NULL DEFAULT 0, duration REAL, width INTEGER, height INTEGER, clip_start REAL, clip_end REAL, captions TEXT, status TEXT NOT NULL DEFAULT 'remote', error TEXT, published INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE(connection_id, external_id));
CREATE INDEX IF NOT EXISTS items_ws ON items(ws, published DESC);
CREATE TABLE IF NOT EXISTS templates(id TEXT PRIMARY KEY, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, name TEXT NOT NULL, config TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workflows(id TEXT PRIMARY KEY, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, name TEXT NOT NULL, source_id TEXT NOT NULL REFERENCES connections ON DELETE CASCADE, config TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, activated INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS posts(id TEXT PRIMARY KEY, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, workflow_id TEXT REFERENCES workflows ON DELETE SET NULL, item_id TEXT NOT NULL REFERENCES items ON DELETE CASCADE, connection_id TEXT NOT NULL REFERENCES connections ON DELETE CASCADE, template_id TEXT REFERENCES templates ON DELETE SET NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, error TEXT, url TEXT, remote_id TEXT, file TEXT, published INTEGER, created INTEGER NOT NULL, UNIQUE(workflow_id, item_id, connection_id));
CREATE INDEX IF NOT EXISTS posts_due ON posts(status, at);
CREATE INDEX IF NOT EXISTS posts_ws ON posts(ws, at);
CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, ws TEXT NOT NULL REFERENCES workspaces ON DELETE CASCADE, label TEXT, created INTEGER NOT NULL);
`);
for (const [table, col, type] of [['workspaces', 'cap', 'INTEGER'], ['posts', 'fit', 'INTEGER NOT NULL DEFAULT 0']]) if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
const cache = new Map();
const prep = (sql) => cache.get(sql) || (cache.set(sql, db.prepare(sql)), cache.get(sql));
export const all = (sql, ...a) => prep(sql).all(...a);
export const get = (sql, ...a) => prep(sql).get(...a);
export const run = (sql, ...a) => prep(sql).run(...a);
export function insert(table, row) {
  const k = Object.keys(row);
  return run(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, ...Object.values(row).map((v) => v ?? null));
}
export function update(table, id, row) {
  const k = Object.keys(row);
  if (k.length) run(`UPDATE ${table} SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`, ...Object.values(row).map((v) => v ?? null), id);
}
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
