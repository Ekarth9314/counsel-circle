'use strict';
// Configuration. Loads .env FIRST (other modules read process.env when they
// are loaded), then derives the paths and settings the rest of the app uses.
// server.js requires this module before anything else.

const fs = require('fs');
const path = require('path');

// Project folder (the one holding server.js), not this src/ folder
const ROOT_DIR = path.join(__dirname, '..');

// --- Native .env Loader ---
function loadEnv() {
  const envPath = path.join(ROOT_DIR, '.env');
  if (fs.existsSync(envPath)) {
    try {
      const content = fs.readFileSync(envPath, 'utf8');
      const lines = content.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx !== -1) {
          const key = trimmed.slice(0, eqIdx).trim();
          let val = trimmed.slice(eqIdx + 1).trim();
          if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
            val = val.slice(1, -1);
          }
          // a real environment variable always wins over .env
          if (process.env[key] === undefined) {
            process.env[key] = val;
          }
        }
      }
    } catch (e) {
      console.warn('Notice: Could not load .env file:', e.message);
    }
  }
}
loadEnv();

const PORT = process.env.PORT || 3000;
// SQLite database file. data/store.json is only the SEED: it fills a new,
// empty database on first start and is never written to again.
const DB_FILE = !process.env.DB_FILE
  ? path.join(ROOT_DIR, 'data', 'counsel-circle.db')
  : process.env.DB_FILE === ':memory:' ? ':memory:' : path.resolve(ROOT_DIR, process.env.DB_FILE); // relative = from the project folder
const SEED_FILE = path.join(ROOT_DIR, 'data', 'store.json');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const ENV_FILE = path.join(ROOT_DIR, '.env');
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES) || 100 * 1024; // 100 KB: no route takes uploads

module.exports = {
  ROOT_DIR,
  PORT,
  DB_FILE,
  SEED_FILE,
  PUBLIC_DIR,
  ENV_FILE,
  MAX_BODY_BYTES
};
