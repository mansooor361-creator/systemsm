#!/usr/bin/env node
'use strict';

/*
 * Index a legal Obsidian vault (or a DaAIx KB JSON) into Qdrant for semantic search.
 *
 *   node scripts/qdrant-index.js --vault "D:\Legal Vault" \
 *        --qdrant http://localhost:6333 --collection daaix-legal \
 *        --embed http://localhost:11434/v1/embeddings --model bge-m3
 *
 *   node scripts/qdrant-index.js --kb renderer/data/kb-sample.json …
 *
 * One point per article (long articles/bodies are split into ~1200-char chunks).
 * Payload: { doc_id, kb_id, title, type, status, article, chunk } — DaAIx uses doc_id/article
 * to pull the text from its LOCAL knowledge base; Qdrant never supplies the quoted text.
 *
 * Options: --qdrant-key, --embed-key (or env QDRANT_API_KEY / EMBED_API_KEY), --batch 32, --dry-run
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHUNK = 1200;

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) continue;
    const key = k.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) a[key] = true;
    else { a[key] = next; i++; }
  }
  return a;
}

function splitText(text, size) {
  const t = String(text || '').trim();
  if (t.length <= size) return t ? [t] : [];
  const out = [];
  let rest = t;
  while (rest.length > size) {
    let cut = Math.max(rest.lastIndexOf('\n', size), rest.lastIndexOf('. ', size), rest.lastIndexOf('، ', size));
    if (cut < size * 0.5) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

const uuidFrom = (s) => {
  const h = crypto.createHash('sha1').update(s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/* KB → chunks with payloads (pure) */
function chunksFromKb(kb) {
  const out = [];
  (kb.documents || []).forEach(doc => {
    const title = (doc.title && (doc.title.ar || doc.title.en)) || doc.id;
    const base = { doc_id: doc.id, kb_id: doc.__kb || kb.id, title, type: doc.type, status: doc.status || 'unknown' };
    const head = [title, (doc.aliases || []).join('، '), (doc.keywords || []).join('، '),
      doc.summary ? (doc.summary.ar || doc.summary.en || '') : ''].filter(Boolean).join(' — ');
    if (doc.articles && doc.articles.length) {
      out.push({ id: uuidFrom(doc.id + '|head'), text: head, payload: Object.assign({}, base, { article: null, chunk: 0 }) });
      doc.articles.forEach(a => splitText(a.text, CHUNK).forEach((piece, i) => {
        const at = (a.title && (a.title.ar || a.title.en)) || '';
        out.push({ id: uuidFrom(`${doc.id}|${a.num}|${i}`), text: `${title} — المادة ${a.num}${at ? ' — ' + at : ''}\n${piece}`, payload: Object.assign({}, base, { article: String(a.num), chunk: i }) });
      }));
    } else {
      const body = doc.body || (doc.summary ? doc.summary.ar : '') || '';
      const pieces = splitText(body, CHUNK);
      if (!pieces.length) pieces.push('');
      pieces.forEach((piece, i) => out.push({ id: uuidFrom(`${doc.id}|body|${i}`), text: `${head}\n${piece}`.trim(), payload: Object.assign({}, base, { article: null, chunk: i }) }));
    }
  });
  return out;
}

async function http(fetchFn, method, url, key, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) { headers['api-key'] = key; headers.Authorization = 'Bearer ' + key; }
  const res = await fetchFn(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, json };
}

async function embed(fetchFn, opts, texts) {
  const r = await http(fetchFn, 'POST', opts.embed, opts.embedKey, { model: opts.model, input: texts });
  if (!r.ok || !r.json || !Array.isArray(r.json.data)) throw new Error(`embeddings failed: HTTP ${r.status} ${JSON.stringify(r.json || {}).slice(0, 200)}`);
  return r.json.data.sort((a, b) => (a.index || 0) - (b.index || 0)).map(d => d.embedding);
}

async function ensureCollection(fetchFn, opts, size) {
  const base = opts.qdrant.replace(/\/+$/, '') + '/collections/' + encodeURIComponent(opts.collection);
  const got = await http(fetchFn, 'GET', base, opts.qdrantKey);
  if (got.status === 404) {
    const made = await http(fetchFn, 'PUT', base, opts.qdrantKey, { vectors: { size, distance: 'Cosine' } });
    if (!made.ok) throw new Error('create collection failed: HTTP ' + made.status);
    await http(fetchFn, 'PUT', base + '/index', opts.qdrantKey, { field_name: 'doc_id', field_schema: 'keyword' });
    return 'created';
  }
  if (!got.ok) throw new Error('qdrant unreachable: HTTP ' + got.status);
  return 'exists';
}

async function indexKb(kb, opts, fetchFn, log) {
  fetchFn = fetchFn || globalThis.fetch;
  log = log || (() => {});
  const chunks = chunksFromKb(kb);
  if (opts.dryRun) return { chunks: chunks.length, upserted: 0, dryRun: true };
  const batch = Math.max(1, +opts.batch || 32);
  let upserted = 0, collection = null;
  for (let i = 0; i < chunks.length; i += batch) {
    const part = chunks.slice(i, i + batch);
    const vectors = await embed(fetchFn, opts, part.map(c => c.text));
    if (!collection) collection = await ensureCollection(fetchFn, opts, vectors[0].length);
    const url = opts.qdrant.replace(/\/+$/, '') + '/collections/' + encodeURIComponent(opts.collection) + '/points?wait=true';
    const r = await http(fetchFn, 'PUT', url, opts.qdrantKey, { points: part.map((c, j) => ({ id: c.id, vector: vectors[j], payload: c.payload })) });
    if (!r.ok) throw new Error('upsert failed: HTTP ' + r.status);
    upserted += part.length;
    log(`  ${upserted}/${chunks.length}`);
  }
  return { chunks: chunks.length, upserted, collection };
}

async function loadKb(args) {
  if (args.vault) return require('../main/vault').buildVaultKb(path.resolve(args.vault), args['kb-id'] || 'kb-vault');
  if (args.kb) {
    const data = JSON.parse(fs.readFileSync(path.resolve(args.kb), 'utf8'));
    const kbs = data.kbs || [data];
    return { id: 'kb-multi', documents: [].concat(...kbs.map(k => (k.documents || []).map(d => Object.assign({}, d, { __kb: k.id })))) };
  }
  throw new Error('pass --vault <folder> or --kb <file.json>');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const opts = {
    qdrant: args.qdrant || 'http://localhost:6333',
    collection: args.collection || 'daaix-legal',
    qdrantKey: args['qdrant-key'] || process.env.QDRANT_API_KEY || '',
    embed: args.embed || 'http://localhost:11434/v1/embeddings',
    embedKey: args['embed-key'] || process.env.EMBED_API_KEY || '',
    model: args.model || 'bge-m3',
    batch: args.batch || 32,
    dryRun: !!args['dry-run']
  };
  const kb = await loadKb(args);
  if (kb.importReport) {
    const c = kb.importReport.counts;
    console.log(`documents: ${kb.documents.length} — gaps: ${kb.importReport.gaps.length}` + (Object.keys(c).length ? ' (' + Object.entries(c).map(([k, v]) => `${k}=${v}`).join(', ') + ')' : ''));
  }
  const r = await indexKb(kb, opts, globalThis.fetch, console.log);
  console.log(JSON.stringify(r));
}

if (require.main === module) main().catch(e => { console.error('✗', e.message); process.exit(1); });

module.exports = { chunksFromKb, splitText, indexKb, uuidFrom, parseArgs };
