// One-time migration: replace every plain-text password in the database
// with a scrypt hash. Safe to run more than once (already-hashed ones are skipped).
// Uses DB_FILE if set, otherwise data/counsel-circle.db.
//
//   node scripts/hash-existing-passwords.js            -> migrate
//   node scripts/hash-existing-passwords.js --dry-run  -> only report
//
// The database handles locking, but stopping the server first is still tidier.
const path = require('path');
const { openDatabase } = require('../lib/db');
const { hashPassword, isHashed, NO_PASSWORD_MARKERS } = require('../lib/passwords');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'counsel-circle.db');
const SEED_FILE = path.join(__dirname, '..', 'data', 'store.json');
const dryRun = process.argv.includes('--dry-run');

async function main() {
  const database = openDatabase(DB_FILE, { seedFile: SEED_FILE });
  const store = database.readStore();
  const counts = { hashed: 0, alreadyHashed: 0, cleared: 0, none: 0 };

  for (const user of store.users || []) {
    const pw = user.password;
    if (pw === null || pw === undefined || pw === '') {
      counts.none++;
    } else if (NO_PASSWORD_MARKERS.has(pw)) {
      // Placeholder for Google / OTP accounts: these have no password at all
      if (!dryRun) user.password = null;
      counts.cleared++;
    } else if (isHashed(pw)) {
      counts.alreadyHashed++;
    } else {
      if (!dryRun) user.password = await hashPassword(pw);
      counts.hashed++;
      // Print only the id, never the password itself
      console.log(`${dryRun ? 'would hash' : 'hashed'}: ${user.id} (${user.role})`);
    }
  }

  if (!dryRun && (counts.hashed || counts.cleared)) {
    database.writeStore(store); // only the changed users are written, in one transaction
  }
  database.close();

  console.log(`\n${dryRun ? '[DRY RUN] ' : ''}Plain-text hashed: ${counts.hashed}, ` +
    `already hashed: ${counts.alreadyHashed}, placeholders cleared: ${counts.cleared}, ` +
    `no password: ${counts.none}`);
}

main().catch(err => { console.error('Migration failed:', err); process.exit(1); });
