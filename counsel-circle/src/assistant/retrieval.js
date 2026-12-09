'use strict';
// Keyword search over the knowledge base, ranked with BM25.
//
// BM25 is the classic search-engine ranking formula (Lucene/Elasticsearch use
// it). For each word of the question it rewards documents that:
//   - contain the word (more often = better, but with diminishing returns: k1)
//   - where the word is RARE across all documents (IDF: "section 138" tells
//     you much more than "the" or "case")
//   - adjusted for length, so a long guide does not win just by being long (b)
//
// Why not embeddings? They need an external model call per question and per
// document, and are harder to test. For a small curated knowledge base with
// distinctive legal vocabulary, BM25 plus a synonym list works well; the
// search sits behind search(), so it can be swapped for embeddings later.

const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('../config');

const KB_FILE = path.join(ROOT_DIR, 'data', 'knowledge', 'guides.json');

const STOPWORDS = new Set(('a an and are as at be been but by can could did do does for from had has have how i if in ' +
  'into is it its me my of on or our should so than that the their them then there these they this to was ' +
  'we were what when where which who why will with would you your yours am any about after before get got ' +
  'please tell want know need help ok also just still now very much one').split(' '));

// Everyday words -> the words the guides use
const SYNONYMS = {
  check: ['cheque'], bounce: ['dishonour'], bounced: ['dishonour'], returned: ['dishonour'],
  flat: ['apartment', 'house'], apartment: ['flat'], house: ['flat'],
  fired: ['termination'], sacked: ['termination'], terminated: ['termination'], layoff: ['termination'],
  owner: ['landlord'], tenant: ['rent'], pg: ['rent', 'landlord'],
  builder: ['developer', 'rera'], possession: ['rera'],
  money: ['payment', 'refund'], paid: ['payment'], pay: ['payment'], deducted: ['payment', 'charged'],
  lawyer: ['advocate'], advocate: ['lawyer'],
  shop: ['consumer'], seller: ['consumer'], amazon: ['consumer', 'online'], flipkart: ['consumer', 'online'],
  salary: ['wages'], wages: ['salary'],
  status: ['stage'], update: ['status']
};

// A very small stemmer: deposits/deposit, bounced/bounce, notices/notice
function stem(word) {
  let w = word;
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  else if (w.length > 4 && w.endsWith('es')) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith('e')) w = w.slice(0, -1);
  return w;
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9ऀ-ॿ]+/)   // keep Devanagari letters too
    .filter(t => t && !STOPWORDS.has(t))
    .map(stem);
}

function expandQuery(text) {
  const raw = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const extra = [];
  for (const w of raw) if (SYNONYMS[w]) extra.push(...SYNONYMS[w]);
  return tokenize(raw.join(' ') + ' ' + extra.join(' '));
}

// The searchable text of a guide. Title and keywords are repeated so a match
// there weighs more than a passing mention in the steps.
function guideText(g) {
  return [g.title, g.title, (g.keywords || []).join(' '), (g.keywords || []).join(' '),
    g.summary, (g.steps || []).join(' '), g.law || ''].join(' ');
}

function buildIndex(docs) {
  const index = docs.map(d => {
    const tokens = tokenize(guideText(d));
    const tf = new Map();
    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
    return { doc: d, tf, length: tokens.length };
  });
  const df = new Map();
  for (const entry of index) for (const t of entry.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const avgLength = index.reduce((s, e) => s + e.length, 0) / Math.max(1, index.length);
  return { index, df, avgLength, n: index.length };
}

const K1 = 1.5;
const RELATIVE_CUTOFF = 0.35;
const B = 0.75;

function bm25(idx, queryTokens, entry) {
  let score = 0;
  for (const t of new Set(queryTokens)) {
    const f = entry.tf.get(t);
    if (!f) continue;
    const df = idx.df.get(t) || 0;
    const idf = Math.log(1 + (idx.n - df + 0.5) / (df + 0.5));
    score += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * entry.length / idx.avgLength));
  }
  return score;
}

let cache = null;
function loadKnowledgeBase() {
  if (!cache) {
    const kb = JSON.parse(fs.readFileSync(KB_FILE, 'utf8'));
    cache = { kb, idx: buildIndex(kb.guides) };
  }
  return cache;
}

// search('my check bounced', { boostCategory: 'cheque-bounce', limit: 3 })
//   -> [{ guide, score }, ...] best first, only real matches
function search(question, { boostCategory = null, limit = 3, minScore = 0.5 } = {}) {
  const { idx } = loadKnowledgeBase();
  const q = expandQuery(question);
  if (!q.length) return [];
  return idx.index
    .map(entry => {
      let score = bm25(idx, q, entry);
      // the case's own legal area is the most likely topic
      if (boostCategory && entry.doc.category === boostCategory) score *= 1.6;
      return { guide: entry.doc, score };
    })
    .filter(r => r.score >= minScore)
    .sort((a, b) => b.score - a.score)
    // drop weak tail matches: keep only results close to the best one
    .filter((r, i, all) => r.score >= all[0].score * RELATIVE_CUTOFF)
    .slice(0, limit);
}

function getGuide(id) {
  return loadKnowledgeBase().kb.guides.find(g => g.id === id) || null;
}

function disclaimer() {
  return loadKnowledgeBase().kb.disclaimer;
}

module.exports = { search, getGuide, disclaimer, tokenize, expandQuery, loadKnowledgeBase };
