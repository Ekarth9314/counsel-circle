'use strict';
// Account safety steps that run once when the server starts.
//
// 1. ADMIN_PASSWORD (a secret set on the hosting platform) becomes the admin
//    password. Changing the secret and restarting changes the password, so
//    the admin password never has to live in the code or the seed file.
// 2. In production, accounts that still use the demo password "password123"
//    (the sample advocates from the seed data) get their sign-in turned off.
//    A password everybody knows must not open accounts on a live site; the
//    profiles themselves stay visible in the marketplace.

const { hashPassword, verifyPassword } = require('../lib/passwords');
const { validatePassword } = require('./auth');
const { readStore, writeStore } = require('./store');

const DEMO_PASSWORD = 'password123';

async function secureAccountsOnStartup({ env = process.env, log = console } = {}) {
  const store = readStore();
  let changed = false;

  const adminPassword = env.ADMIN_PASSWORD;
  if (adminPassword) {
    const problem = validatePassword(adminPassword);
    if (problem) {
      log.error(`[startup] ADMIN_PASSWORD ignored: ${problem}`);
    } else {
      for (const admin of store.users.filter(u => u.role === 'admin')) {
        if (!(await verifyPassword(admin.password, adminPassword)).ok) {
          admin.password = await hashPassword(adminPassword);
          changed = true;
          log.log(`[startup] admin password for ${admin.email} set from ADMIN_PASSWORD`);
        }
      }
    }
  } else if (env.NODE_ENV === 'production') {
    log.warn('[startup] ADMIN_PASSWORD is not set: the admin keeps the password from the seed data. Set it on the hosting platform.');
  }

  if (env.NODE_ENV === 'production') {
    let disabled = 0;
    for (const user of store.users) {
      if (user.role !== 'admin' && (await verifyPassword(user.password, DEMO_PASSWORD)).ok) {
        user.password = null;
        disabled++;
      }
    }
    if (disabled) {
      changed = true;
      log.log(`[startup] turned off sign-in for ${disabled} demo account(s) that used the public demo password`);
    }
  }

  if (changed) writeStore(store);
  return { changed };
}

module.exports = { secureAccountsOnStartup, DEMO_PASSWORD };
