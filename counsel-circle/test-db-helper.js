// Gives each server test its own throwaway SQLite database, filled from the
// seed (data/store.json). Tests never touch the real data/counsel-circle.db,
// so a crashed test cannot leave fake accounts behind.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('./lib/db');

const SEED_FILE = path.join(__dirname, 'data', 'store.json');

function removeDbFiles(file) {
  for (const f of [file, `${file}-wal`, `${file}-shm`]) {
    try { fs.rmSync(f, { force: true }); } catch (_) { /* still locked on Windows: next run removes it */ }
  }
}

function makeTestDb(name) {
  const file = path.join(os.tmpdir(), `counsel-circle-test-${name}.db`);
  removeDbFiles(file); // leftovers from an earlier, interrupted run
  const database = openDatabase(file, { seedFile: SEED_FILE });
  return {
    file,
    // read / change / write the same database the test server is using
    read: () => database.readStore(),
    write: store => database.writeStore(store),
    cleanup() {
      try { database.close(); } catch (_) {}
      removeDbFiles(file);
    }
  };
}

module.exports = { makeTestDb };
