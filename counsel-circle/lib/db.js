'use strict';
// SQLite storage for Counsel Circle, using Node's built-in node:sqlite
// (Node 22.5+), so the project still has zero npm dependencies.
//
// The rest of the server works with plain objects ({ users: [...], cases: [...] }),
// so this module keeps the old readStore() / writeStore(store) interface:
//
//   readStore()       loads every table into that object shape and remembers
//                     a snapshot of each row as it was read.
//   writeStore(store) compares with the snapshot and writes ONLY the rows that
//                     were added, changed or removed, in one transaction.
//
// What that gives over the old JSON file:
//   - atomic writes: a crash mid-write can no longer leave a half-written file;
//     a transaction is applied completely or not at all
//   - no lost updates between requests that touch different rows: request A
//     no longer overwrites request B's new message just because A read the
//     file before B wrote it
//   - integrity the database enforces itself: unique emails / Bar IDs, valid
//     roles, ratings 1-5, foreign keys (a milestone cannot point at a case that
//     does not exist)
//   - indexes, so hot lookups can later move to direct SQL queries

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

// ---------------------------------------------------------------------------
// Schema: versioned migrations. Each runs once, in order, and its number is
// recorded in schema_migrations. To change the schema later, ADD a new entry;
// never edit one that has already run on someone's database.
// ---------------------------------------------------------------------------
const MIGRATIONS = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
      CREATE TABLE categories (
        id                          TEXT PRIMARY KEY,
        name                        TEXT NOT NULL,
        slug                        TEXT,
        icon                        TEXT,
        description                 TEXT,
        statute                     TEXT,
        typical_notice_window_days  INTEGER,
        extra                       TEXT
      );

      CREATE TABLE users (
        id              TEXT PRIMARY KEY,
        name            TEXT,
        email           TEXT COLLATE NOCASE UNIQUE,   -- NULL allowed (phone-only accounts)
        phone           TEXT,
        role            TEXT NOT NULL CHECK (role IN ('client', 'lawyer', 'admin')),
        city            TEXT,
        language        TEXT,
        avatar          TEXT,
        password        TEXT,                         -- scrypt hash, never plain text
        username        TEXT COLLATE NOCASE UNIQUE,
        admin_id        TEXT COLLATE NOCASE UNIQUE,
        google_id       TEXT UNIQUE,
        google_verified INTEGER,
        phone_verified  INTEGER,
        email_verified  INTEGER,
        created_at      TEXT,
        extra           TEXT
      );
      CREATE INDEX idx_users_phone ON users(phone);

      CREATE TABLE lawyers (
        id                     TEXT PRIMARY KEY,
        user_id                TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        name                   TEXT,
        bar_id                 TEXT COLLATE NOCASE UNIQUE,
        verification_status    TEXT CHECK (verification_status IN ('pending', 'verified', 'rejected')),
        experience_years       INTEGER,
        categories             TEXT,    -- JSON array of category ids
        courts                 TEXT,    -- JSON array
        languages              TEXT,    -- JSON array
        city                   TEXT,
        bio                    TEXT,
        consultation_fee       REAL,
        packages               TEXT,    -- JSON array of { id, title, description, price, duration }
        rating                 REAL,
        reviews_count          INTEGER,
        completed_cases        INTEGER,
        settled_count          INTEGER,
        response_time_minutes  INTEGER,
        accepting_cases        INTEGER,
        verified_date          TEXT,
        extra                  TEXT
      );

      CREATE TABLE cases (
        id           TEXT PRIMARY KEY,
        client_id    TEXT REFERENCES users(id) ON DELETE SET NULL,   -- NULL = guest intake, not claimed yet
        lawyer_id    TEXT REFERENCES lawyers(id) ON DELETE SET NULL,
        category_id  TEXT,
        title        TEXT,
        raw_problem  TEXT,
        urgency      TEXT,
        budget       REAL,
        city         TEXT,
        status       TEXT NOT NULL,
        stage        TEXT,
        created_at   TEXT,
        ai_summary   TEXT,    -- JSON
        escrow       TEXT,    -- JSON
        extra        TEXT
      );
      CREATE INDEX idx_cases_client ON cases(client_id);
      CREATE INDEX idx_cases_lawyer ON cases(lawyer_id);

      CREATE TABLE milestones (
        id              TEXT PRIMARY KEY,
        case_id         TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        title           TEXT,
        description     TEXT,
        amount          REAL,
        status          TEXT,
        deliverable_url TEXT,
        completed_at    TEXT,
        extra           TEXT
      );
      CREATE INDEX idx_milestones_case ON milestones(case_id);

      CREATE TABLE case_messages (
        id           TEXT PRIMARY KEY,
        case_id      TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        sender_id    TEXT,     -- a user id, or 'system'
        sender_name  TEXT,
        sender_role  TEXT,
        message      TEXT,
        timestamp    TEXT,
        attachment   TEXT,     -- JSON
        extra        TEXT
      );
      CREATE INDEX idx_messages_case ON case_messages(case_id, timestamp);

      CREATE TABLE reviews (
        id           TEXT PRIMARY KEY,
        case_id      TEXT REFERENCES cases(id) ON DELETE CASCADE,
        lawyer_id    TEXT REFERENCES lawyers(id) ON DELETE CASCADE,
        client_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
        client_name  TEXT,
        rating       INTEGER CHECK (rating BETWEEN 1 AND 5),
        comment      TEXT,
        outcome      TEXT,
        date         TEXT,
        extra        TEXT
      );
      CREATE INDEX idx_reviews_lawyer ON reviews(lawyer_id);

      CREATE TABLE disputes (
        id               TEXT PRIMARY KEY,
        case_id          TEXT REFERENCES cases(id) ON DELETE CASCADE,
        status           TEXT,
        reason           TEXT,
        resolution_note  TEXT,
        created_at       TEXT,
        extra            TEXT
      );

      -- adminSettings: one row per setting, value stored as JSON
      CREATE TABLE settings (
        key    TEXT PRIMARY KEY,
        value  TEXT
      );
    `
  },
  {
    version: 2,
    name: 'payments',
    sql: `
      -- One row per payment ORDER created with the provider (Razorpay, or the
      -- simulated provider in development). Money is an INTEGER number of
      -- paise: floating point rupees (0.1 + 0.2 = 0.30000000000000004) never
      -- touch money.
      CREATE TABLE payments (
        id                   TEXT PRIMARY KEY,
        case_id              TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
        client_id            TEXT REFERENCES users(id) ON DELETE SET NULL,
        provider             TEXT NOT NULL,
        provider_order_id    TEXT NOT NULL UNIQUE,
        provider_payment_id  TEXT UNIQUE,                 -- set once paid; UNIQUE: one payment can fund only one order
        amount_paise         INTEGER NOT NULL CHECK (amount_paise > 0),
        currency             TEXT NOT NULL DEFAULT 'INR',
        status               TEXT NOT NULL CHECK (status IN ('created', 'paid', 'failed', 'superseded')),
        needs_refund         INTEGER,                     -- 1 = paid, but for an order that was replaced
        failure_reason       TEXT,
        created_at           TEXT NOT NULL,
        paid_at              TEXT,
        extra                TEXT
      );
      CREATE INDEX idx_payments_case ON payments(case_id);

      -- Webhook events already processed. Providers retry deliveries, so the
      -- same event can arrive more than once; its id is recorded to skip repeats.
      CREATE TABLE webhook_events (
        id           TEXT PRIMARY KEY,
        provider     TEXT NOT NULL,
        event        TEXT,
        received_at  TEXT NOT NULL
      );
    `
  },
  {
    version: 3,
    name: 'email_codes',
    sql: `
      -- One-time sign-in codes sent by email. Only a salted HASH of the code
      -- is stored, never the code itself. One row per email address: asking
      -- again replaces the code. send_count/window_start cap how many emails
      -- one address can receive per day (so nobody can flood an inbox).
      CREATE TABLE email_codes (
        email         TEXT PRIMARY KEY,          -- lower-cased
        code_hash     TEXT,                      -- NULL once used or burned
        salt          TEXT NOT NULL,
        expires_at    INTEGER NOT NULL,          -- ms since epoch
        sent_at       INTEGER NOT NULL,
        attempts      INTEGER NOT NULL DEFAULT 0,
        send_count    INTEGER NOT NULL DEFAULT 0,
        window_start  INTEGER NOT NULL
      );
    `
  }
];

// ---------------------------------------------------------------------------
// Mapping between JS objects (camelCase) and table columns (snake_case).
// Types: text, int, real, bool (0/1), json (stored as text).
// Any property NOT listed goes into the row's `extra` JSON column, so a new
// field added in the code is never silently dropped.
// ---------------------------------------------------------------------------
const TABLES = [
  // name in the store object, table, columns [jsKey, column, type], ORDER BY
  { key: 'categories', table: 'categories', order: 'rowid', columns: [
    ['id', 'id', 'text'], ['name', 'name', 'text'], ['slug', 'slug', 'text'], ['icon', 'icon', 'text'],
    ['description', 'description', 'text'], ['statute', 'statute', 'text'],
    ['typicalNoticeWindowDays', 'typical_notice_window_days', 'int']
  ] },
  { key: 'users', table: 'users', order: 'rowid', columns: [
    ['id', 'id', 'text'], ['name', 'name', 'text'], ['email', 'email', 'text'], ['phone', 'phone', 'text'],
    ['role', 'role', 'text'], ['city', 'city', 'text'], ['language', 'language', 'text'], ['avatar', 'avatar', 'text'],
    ['password', 'password', 'text'], ['username', 'username', 'text'], ['adminId', 'admin_id', 'text'],
    ['googleId', 'google_id', 'text'], ['googleVerified', 'google_verified', 'bool'],
    ['phoneVerified', 'phone_verified', 'bool'], ['emailVerified', 'email_verified', 'bool'],
    ['createdAt', 'created_at', 'text']
  ] },
  { key: 'lawyers', table: 'lawyers', order: 'rowid', columns: [
    ['id', 'id', 'text'], ['userId', 'user_id', 'text'], ['name', 'name', 'text'], ['barId', 'bar_id', 'text'],
    ['verificationStatus', 'verification_status', 'text'], ['experienceYears', 'experience_years', 'int'],
    ['categories', 'categories', 'json'], ['courts', 'courts', 'json'], ['languages', 'languages', 'json'],
    ['city', 'city', 'text'], ['bio', 'bio', 'text'], ['consultationFee', 'consultation_fee', 'real'],
    ['packages', 'packages', 'json'], ['rating', 'rating', 'real'], ['reviewsCount', 'reviews_count', 'int'],
    ['completedCases', 'completed_cases', 'int'], ['settledCount', 'settled_count', 'int'],
    ['responseTimeMinutes', 'response_time_minutes', 'int'], ['acceptingCases', 'accepting_cases', 'bool'],
    ['verifiedDate', 'verified_date', 'text']
  ] },
  // newest case first, as the app always showed them
  { key: 'cases', table: 'cases', order: 'created_at DESC, rowid DESC', columns: [
    ['id', 'id', 'text'], ['clientId', 'client_id', 'text'], ['lawyerId', 'lawyer_id', 'text'],
    ['categoryId', 'category_id', 'text'], ['title', 'title', 'text'], ['rawProblem', 'raw_problem', 'text'],
    ['urgency', 'urgency', 'text'], ['budget', 'budget', 'real'], ['city', 'city', 'text'],
    ['status', 'status', 'text'], ['stage', 'stage', 'text'], ['createdAt', 'created_at', 'text'],
    ['aiSummary', 'ai_summary', 'json'], ['escrow', 'escrow', 'json']
  ] },
  { key: 'milestones', table: 'milestones', order: 'rowid', columns: [
    ['id', 'id', 'text'], ['caseId', 'case_id', 'text'], ['title', 'title', 'text'],
    ['description', 'description', 'text'], ['amount', 'amount', 'real'], ['status', 'status', 'text'],
    ['deliverableUrl', 'deliverable_url', 'text'], ['completedAt', 'completed_at', 'text']
  ] },
  { key: 'case_messages', table: 'case_messages', order: 'timestamp, rowid', columns: [
    ['id', 'id', 'text'], ['caseId', 'case_id', 'text'], ['senderId', 'sender_id', 'text'],
    ['senderName', 'sender_name', 'text'], ['senderRole', 'sender_role', 'text'], ['message', 'message', 'text'],
    ['timestamp', 'timestamp', 'text'], ['attachment', 'attachment', 'json']
  ] },
  { key: 'reviews', table: 'reviews', order: 'date DESC, rowid DESC', columns: [
    ['id', 'id', 'text'], ['caseId', 'case_id', 'text'], ['lawyerId', 'lawyer_id', 'text'],
    ['clientId', 'client_id', 'text'], ['clientName', 'client_name', 'text'], ['rating', 'rating', 'int'],
    ['comment', 'comment', 'text'], ['outcome', 'outcome', 'text'], ['date', 'date', 'text']
  ] },
  { key: 'payments', table: 'payments', order: 'created_at, rowid', columns: [
    ['id', 'id', 'text'], ['caseId', 'case_id', 'text'], ['clientId', 'client_id', 'text'],
    ['provider', 'provider', 'text'], ['providerOrderId', 'provider_order_id', 'text'],
    ['providerPaymentId', 'provider_payment_id', 'text'], ['amountPaise', 'amount_paise', 'int'],
    ['currency', 'currency', 'text'], ['status', 'status', 'text'], ['needsRefund', 'needs_refund', 'bool'],
    ['failureReason', 'failure_reason', 'text'], ['createdAt', 'created_at', 'text'], ['paidAt', 'paid_at', 'text']
  ] },
  { key: 'disputes', table: 'disputes', order: 'rowid', columns: [
    ['id', 'id', 'text'], ['caseId', 'case_id', 'text'], ['status', 'status', 'text'],
    ['reason', 'reason', 'text'], ['resolutionNote', 'resolution_note', 'text'], ['createdAt', 'created_at', 'text']
  ] }
];
// parents before children for inserts, children first for deletes
const INSERT_ORDER = ['categories', 'users', 'lawyers', 'cases', 'milestones', 'case_messages', 'reviews', 'payments', 'disputes'];

// A write broke a UNIQUE rule (e.g. two accounts with one email). Thrown so a
// route can answer 409 instead of 500, and the transaction is rolled back.
class DbConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DbConflictError';
    this.code = 'DB_CONFLICT';
  }
}

function toColumn(value, type) {
  if (value === undefined || value === null) return null;
  switch (type) {
    case 'json': return JSON.stringify(value);
    case 'bool': return value ? 1 : 0;
    case 'int': { const n = Number(value); return Number.isFinite(n) ? Math.trunc(n) : null; }
    case 'real': { const n = Number(value); return Number.isFinite(n) ? n : null; }
    default: return String(value);
  }
}

function fromColumn(value, type) {
  if (value === null || value === undefined) return null;
  switch (type) {
    case 'json': return JSON.parse(value);
    case 'bool': return value === 1 || value === 1n;
    case 'int':
    case 'real': return Number(value);
    default: return value;
  }
}

function rowToObject(spec, row) {
  const obj = {};
  for (const [jsKey, col, type] of spec.columns) obj[jsKey] = fromColumn(row[col], type);
  if (row.extra) Object.assign(obj, JSON.parse(row.extra));
  return obj;
}

function objectToParams(spec, obj) {
  const known = new Set(spec.columns.map(c => c[0]));
  const params = spec.columns.map(([jsKey, , type]) => toColumn(obj[jsKey], type));
  const extra = {};
  for (const k of Object.keys(obj)) if (!known.has(k) && obj[k] !== undefined) extra[k] = obj[k];
  params.push(Object.keys(extra).length ? JSON.stringify(extra) : null);
  return params;
}

// ---------------------------------------------------------------------------
// openDatabase(file) -> { readStore, writeStore, importStore, counts, close, db }
// ---------------------------------------------------------------------------
function openDatabase(file, { seedFile } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);

  // WAL: readers do not block the writer and vice versa (also lets the tests
  // read the same file the server is writing). busy_timeout: wait up to 5 s
  // for a lock instead of failing at once. foreign_keys is OFF by default in
  // SQLite, so it must be switched on for every connection.
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA foreign_keys = ON');

  migrate(db);

  // prepared statements, compiled once and reused
  const stmts = {};
  for (const spec of TABLES) {
    const cols = [...spec.columns.map(c => c[1]), 'extra'];
    stmts[spec.key] = {
      selectAll: db.prepare(`SELECT ${cols.join(', ')} FROM ${spec.table} ORDER BY ${spec.order}`),
      // UPSERT: insert, or update every column if the id exists already
      upsert: db.prepare(
        `INSERT INTO ${spec.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
         ON CONFLICT(id) DO UPDATE SET ${cols.filter(c => c !== 'id').map(c => `${c} = excluded.${c}`).join(', ')}`
      ),
      remove: db.prepare(`DELETE FROM ${spec.table} WHERE id = ?`),
      ids: db.prepare(`SELECT id FROM ${spec.table}`)
    };
  }
  const insertWebhookEvent = db.prepare('INSERT OR IGNORE INTO webhook_events (id, provider, event, received_at) VALUES (?, ?, ?, ?)');
  const deleteWebhookEvent = db.prepare('DELETE FROM webhook_events WHERE id = ?');
  const emailCodeGet = db.prepare('SELECT * FROM email_codes WHERE email = ?');
  const emailCodePut = db.prepare(`INSERT INTO email_codes (email, code_hash, salt, expires_at, sent_at, attempts, send_count, window_start)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
    ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, salt = excluded.salt, expires_at = excluded.expires_at,
      sent_at = excluded.sent_at, attempts = 0, send_count = excluded.send_count, window_start = excluded.window_start`);
  // Atomic: two parallel wrong guesses both count (no read-then-write race)
  const emailCodeAttempt = db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? RETURNING attempts');
  const emailCodeBurn = db.prepare('UPDATE email_codes SET code_hash = NULL WHERE email = ?');
  // Atomic single use: of two parallel requests with the right code, only one
  // gets a row back from RETURNING.
  const emailCodeConsume = db.prepare('UPDATE email_codes SET code_hash = NULL WHERE email = ? AND code_hash = ? AND expires_at > ? RETURNING email');
  const settingsAll = db.prepare('SELECT key, value FROM settings');
  const settingsUpsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const settingsRemove = db.prepare('DELETE FROM settings WHERE key = ?');

  // what each store object looked like when it was read: store -> { table -> Map(id -> serialized row) }
  const snapshots = new WeakMap();

  function readStore() {
    const store = {};
    const snap = {};
    for (const spec of TABLES) {
      const rows = stmts[spec.key].selectAll.all();
      store[spec.key] = rows.map(r => rowToObject(spec, r));
      snap[spec.key] = new Map(store[spec.key].map(o => [o.id, JSON.stringify(objectToParams(spec, o))]));
    }
    store.adminSettings = {};
    for (const { key, value } of settingsAll.all()) store.adminSettings[key] = JSON.parse(value);
    snap.adminSettings = JSON.stringify(store.adminSettings);
    snapshots.set(store, snap);
    return store;
  }

  function inTransaction(fn) {
    // IMMEDIATE takes the write lock at the start, so two writers queue up
    // (busy_timeout) instead of failing half-way through
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      if (/UNIQUE constraint failed/.test(err.message)) {
        throw new DbConflictError(err.message.replace(/^.*UNIQUE constraint failed: /, 'Already exists: '));
      }
      throw err;
    }
  }

  // Write only what changed since readStore(). A store object that did not come
  // from readStore() (no snapshot) is written in full, and rows missing from it
  // are deleted, i.e. the database becomes exactly that object.
  function writeStore(store) {
    const snap = snapshots.get(store);
    let changed = 0;
    inTransaction(() => {
      for (const key of INSERT_ORDER) {
        const spec = TABLES.find(t => t.key === key);
        const list = Array.isArray(store[key]) ? store[key] : [];
        const before = snap ? snap[key] : null;
        const seen = new Set();
        for (const obj of list) {
          if (!obj || obj.id === undefined || obj.id === null) throw new Error(`${key}: every record needs an id`);
          if (seen.has(obj.id)) throw new DbConflictError(`Already exists: duplicate id ${obj.id} in ${key}`);
          seen.add(obj.id);
          const params = objectToParams(spec, obj);
          if (before && before.get(obj.id) === JSON.stringify(params)) continue; // unchanged row
          stmts[key].upsert.run(...params);
          changed++;
        }
        // deletions: rows that were read (or exist) but are gone from the list
        const existing = before ? [...before.keys()] : stmts[key].ids.all().map(r => r.id);
        for (const id of existing) {
          if (!seen.has(id)) { stmts[key].remove.run(id); changed++; }
        }
      }
      const settings = store.adminSettings || {};
      if (!snap || snap.adminSettings !== JSON.stringify(settings)) {
        const oldKeys = settingsAll.all().map(r => r.key);
        for (const k of oldKeys) if (!(k in settings)) settingsRemove.run(k);
        for (const [k, v] of Object.entries(settings)) settingsUpsert.run(k, JSON.stringify(v));
        changed++;
      }
    });
    // the store now matches the database: refresh its snapshot so a second
    // writeStore() of the same object only writes what changed after this
    snapshots.delete(store);
    const fresh = {};
    for (const spec of TABLES) {
      fresh[spec.key] = new Map((store[spec.key] || []).map(o => [o.id, JSON.stringify(objectToParams(spec, o))]));
    }
    fresh.adminSettings = JSON.stringify(store.adminSettings || {});
    snapshots.set(store, fresh);
    return changed;
  }

  function counts() {
    const out = {};
    for (const spec of TABLES) out[spec.key] = Number(db.prepare(`SELECT COUNT(*) AS n FROM ${spec.table}`).get().n);
    return out;
  }

  function isEmpty() {
    const c = counts();
    return Object.values(c).every(n => n === 0);
  }

  // Load a whole { users, lawyers, ... } object (the old store.json format).
  function importStore(data) {
    const store = {};
    for (const spec of TABLES) store[spec.key] = Array.isArray(data[spec.key]) ? data[spec.key] : [];
    store.adminSettings = data.adminSettings || {};
    return writeStore(store);
  }

  // First start: fill the empty database from the seed file (data/store.json).
  if (seedFile && isEmpty() && fs.existsSync(seedFile)) {
    importStore(JSON.parse(fs.readFileSync(seedFile, 'utf8')));
  }

  // Record a webhook event id. Returns false if it was already recorded
  // (a retried delivery), so the caller can skip it. INSERT OR IGNORE makes
  // the check and the insert one atomic step: no race between two deliveries.
  function recordWebhookEvent(id, provider, event) {
    const result = insertWebhookEvent.run(String(id), provider, event || null, new Date().toISOString());
    return Number(result.changes) === 1;
  }

  // Undo recordWebhookEvent when processing the event failed, so the
  // provider's next retry is processed instead of skipped.
  function forgetWebhookEvent(id) {
    deleteWebhookEvent.run(String(id));
  }

  const emailCodes = {
    get: email => emailCodeGet.get(email) || null,
    put: r => { emailCodePut.run(r.email, r.codeHash, r.salt, r.expiresAt, r.sentAt, r.sendCount, r.windowStart); },
    addAttempt: email => { const row = emailCodeAttempt.get(email); return row ? Number(row.attempts) : 0; },
    burn: email => { emailCodeBurn.run(email); },
    consume: (email, codeHash, now) => !!emailCodeConsume.get(email, codeHash, now)
  };

  return { db, readStore, writeStore, importStore, counts, isEmpty, recordWebhookEvent, forgetWebhookEvent, emailCodes, close: () => db.close() };
}

function migrate(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT,
    applied_at TEXT NOT NULL
  )`);
  const done = new Set(db.prepare('SELECT version FROM schema_migrations').all().map(r => Number(r.version)));
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(m.version, m.name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${m.version} (${m.name}) failed: ${err.message}`);
    }
  }
}

module.exports = { openDatabase, DbConflictError, MIGRATIONS };
