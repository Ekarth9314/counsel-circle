'use strict';
// The one open database connection, and the readStore / writeStore pair
// every route uses. data/store.json is only the seed for a new database.

const crypto = require('crypto');
const { openDatabase } = require('../lib/db');
const { DB_FILE, SEED_FILE } = require('./config');

const database = openDatabase(DB_FILE, { seedFile: SEED_FILE });

// Same interface as before, so the routes did not have to change:
// readStore() returns { users, lawyers, cases, ... }; writeStore(store) saves
// only the rows that changed, in one transaction.
function readStore() {
  return database.readStore();
}

// Throws on failure. The old version returned false, and every route ignored
// that and answered "success" even when nothing was saved.
function writeStore(store) {
  database.writeStore(store);
  return true;
}

// Unique, unguessable ids. The old `user-${Date.now().toString().slice(-4)}`
// repeated every 10 seconds: two sign-ups 10 s apart got the SAME user id.
function newId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

module.exports = {
  database,
  newId,
  readStore,
  writeStore
};
