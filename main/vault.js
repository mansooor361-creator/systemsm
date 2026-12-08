'use strict';

/*
 * Legal Obsidian vault → DaAIx knowledge base (v1.8.0)
 *
 * Reads, per Markdown note:
 *   - YAML frontmatter (title, type, number, date, issuer, status, source, aliases, keywords,
 *     related, implements, amends, repeals, cites, …)
 *   - [[wikilinks]] in the body  → "related" relations
 *   - "## المادة 5" / "### مادة (5)" headings → articles[]
 *   - the vault folder (Systems, Regulations, Council_Resolutions, Royal_Decrees, …) → type
 * …and returns a gaps report so missing metadata is visible instead of silently invented.
 *
 * Pure Node (fs/path/crypto only) so it runs in the Electron main process and in tests.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const toLatinDigits = (s) => String(s == null ? '' : s)
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
  .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0));
const norm = (s) => toLatinDigits(s).toLowerCase()
  .replace(/[ً-ْـ]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim();

/* ---------------------------- frontmatter ---------------------------- */

function unquote(v) {
  const s = String(v).trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  return s;
}

function splitTopLevel(s) {
  const out = [];
  let depth = 0, cur = '', q = null;
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '[' || ch === '{') depth++;
    if (ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function scalar(v) {
  const s = String(v).trim();
  if (s === '' || s === '~' || s === 'null') return null;
  if (/^\[\[[^\]]+\]\]$/.test(s)) return s; // Obsidian [[link]] written unquoted in YAML
  if (s.startsWith('[') && s.endsWith(']')) return splitTopLevel(s.slice(1, -1)).map(scalar).filter(x => x !== null);
  if (s.startsWith('{') && s.endsWith('}')) {
    const o = {};
    splitTopLevel(s.slice(1, -1)).forEach(pair => {
      const i = pair.indexOf(':');
      if (i > 0) o[unquote(pair.slice(0, i))] = scalar(pair.slice(i + 1));
    });
    return o;
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  return unquote(s); // numbers stay strings: "م/22", "1441-02-09", "343"
}

/* A small YAML subset: scalars, inline [lists] and {maps}, "- item" lists, one nested map level. */
function parseYaml(text) {
  const data = {};
  const lines = String(text).replace(/\r/g, '').split('\n');
  let key = null, nested = null;
  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.match(/^\s*/)[0].length;
    const t = line.trim();
    if (indent > 0 && key) {
      if (t.startsWith('- ')) {
        if (!Array.isArray(data[key])) data[key] = [];
        data[key].push(scalar(t.slice(2)));
      } else {
        const i = t.indexOf(':');
        if (i > 0) {
          if (!nested || typeof data[key] !== 'object' || Array.isArray(data[key]) || data[key] === null) data[key] = {};
          nested = true;
          data[key][unquote(t.slice(0, i))] = scalar(t.slice(i + 1));
        }
      }
      continue;
    }
    const i = t.indexOf(':');
    if (i <= 0) continue;
    key = unquote(t.slice(0, i));
    nested = false;
    const rest = t.slice(i + 1);
    data[key] = rest.trim() ? scalar(rest) : null;
  }
  return data;
}

function parseFrontmatter(raw) {
  const s = String(raw || '').replace(/^﻿/, '');
  const m = s.match(/^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  if (!m) return { data: {}, body: s, hasFrontmatter: false };
  return { data: parseYaml(m[1]), body: s.slice(m[0].length), hasFrontmatter: true };
}

/* ------------------------------ mapping ------------------------------ */

const TYPE_WORDS = [
  [/^(law|system|systems|نظام|انظمه|الانظمه)$/, 'law'],
  [/^(regulation|regulations|لائحه|لوائح|اللوائح|لائحه تنفيذيه)$/, 'regulation'],
  [/^(council resolutions?|com decision|com-decision|decision|decisions|قرار|قرارات|قرار مجلس الوزراء|قرارات مجلس الوزراء|ministerial decision|قرار وزاري)$/, 'decision'],
  [/^(royal decrees?|royal-decree|مرسوم|مرسوم ملكي|مراسيم|مراسيم ملكيه)$/, 'royal_decree'],
  [/^(royal orders?|royal-order|امر ملكي|اوامر ملكيه)$/, 'royal_order'],
  [/^(circulars?|تعميم|تعاميم)$/, 'circular'],
  [/^(ruling|rulings|حكم|احكام|حكم قضائي)$/, 'ruling'],
  [/^(principle|principles|مبدا|مبادي|مبدا قضائي)$/, 'principle'],
  [/^(treaty|treaties|agreement|agreements|اتفاقيه|اتفاقيات|معاهده|معاهدات)$/, 'agreement']
];

function normalizeType(v) {
  const n = norm(v);
  if (!n) return null;
  for (const [re, t] of TYPE_WORDS) if (re.test(n)) return t;
  return null;
}

/* Folder names from the vault (Systems, Royal_Decrees, …); the nearest typed folder wins. */
function typeFromPath(relPath) {
  const parts = relPath.split(/[\\/]/).slice(0, -1).reverse();
  for (const p of parts) { const t = normalizeType(p); if (t) return t; }
  return null;
}

const STATUS_WORDS = [
  [/^(in force|in_force|نافذ|ساري|ساري المفعول)$/, 'in_force'],
  [/^(in_force_amended|amended|معدل|نافذ ومعدل|ساري ومعدل|نافذ معدل)$/, 'in_force_amended'],
  [/^(repealed|ملغي|ملغى|ملغا|ملغاه)$/, 'repealed'],
  [/^(not in force|not_in_force|غير نافذ|غير ساري)$/, 'not_in_force'],
  [/^(suspended|temp_suspended|موقوف|معلق)$/, 'temp_suspended'],
  [/^(final|نهائي)$/, 'final']
];
function normalizeStatus(v) {
  const n = norm(v);
  for (const [re, s] of STATUS_WORDS) if (re.test(n)) return s;
  return 'unknown'; // never assume "in force"
}

const asList = (v) => v == null ? [] : (Array.isArray(v) ? v : [v]).map(x => (x && typeof x === 'object') ? x : String(x)).filter(x => x !== '');
const firstStr = (...vals) => { for (const v of vals) if (v != null && String(v).trim() && typeof v !== 'object') return String(v).trim(); return null; };

/* [[Target]], [[Target|label]], [[Target#heading]] → "Target" */
function wikilinks(body) {
  const out = [];
  const re = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g;
  let m;
  while ((m = re.exec(body))) { const t = m[1].trim(); if (t && !out.includes(t)) out.push(t); }
  return out;
}

/* "## المادة 5", "### مادة (12)", "## المادة الأولى", "## Article 3" → articles[] */
function extractArticles(body) {
  const re = /^#{1,6}[ \t]*(?:المادة|مادة|Article|Art\.)[ \t]*\(?[ \t]*([^\s)\n:—-]+(?:[ \t]+(?:مكرر|bis))?)[ \t]*\)?[ \t]*[:—\-–]?[ \t]*(.*)$/gim;
  const heads = [];
  let m;
  while ((m = re.exec(body))) heads.push({ at: m.index, end: re.lastIndex, num: toLatinDigits(m[1].trim()), title: m[2].trim() });
  return heads.map((h, i) => {
    const text = body.slice(h.end, i + 1 < heads.length ? heads[i + 1].at : body.length)
      .replace(/^#{1,6}\s.*$/gm, '').trim();
    return { num: h.num, title: { ar: h.title || '', en: h.title || '' }, text };
  });
}

/* ---------------------------- document ---------------------------- */

const REL_KEYS = {
  related: 'related', see_also: 'related', implements: 'implements', implemented_by: 'implementedBy',
  amends: 'amends', amended_by: 'amendedBy', repeals: 'repeals', repealed_by: 'repealedBy',
  cites: 'cites', cited_by: 'citedBy', issued_by_instrument: 'issuedBy'
};
const INVERSE = { amends: 'amendedBy', amendedBy: 'amends', cites: 'citedBy', citedBy: 'cites', repeals: 'repealedBy', repealedBy: 'repeals', implements: 'implementedBy', implementedBy: 'implements', related: 'related' };

function buildDoc(rootDir, file, raw) {
  const rel = path.relative(rootDir, file);
  const { data, body, hasFrontmatter } = parseFrontmatter(raw);
  const name = path.basename(file).replace(/\.(md|markdown)$/i, '');
  const h1 = body.match(/^#\s+(.+)$/m);
  const title = firstStr(data.title, data['العنوان'], h1 && h1[1], name);
  const type = normalizeType(data.type || data['النوع']) || typeFromPath(rel) || 'note';
  const instrument = data.instrument && typeof data.instrument === 'object' ? data.instrument : {};
  const number = firstStr(data.number, data['الرقم'], instrument.number);
  const date = firstStr(data.date, data.date_h, data['التاريخ'], instrument.date_h, instrument.date);
  const issuer = firstStr(data.issuer, data['الجهة'], data['الجهة المصدرة']);
  const sourceUrl = firstStr(data.source, data.source_url, data['المصدر']);
  const sources = asList(data.sources).concat(sourceUrl ? [sourceUrl] : [])
    .map(s => typeof s === 'object' ? { title: s.title || s.url, url: s.url } : (/^https?:\/\//i.test(s) ? { title: s.replace(/^https?:\/\//i, '').replace(/\/.*$/, ''), url: s } : { title: s, url: '' }));
  const relRefs = [];
  Object.keys(REL_KEYS).forEach(k => asList(data[k]).forEach(v => relRefs.push({ type: REL_KEYS[k], ref: String(typeof v === 'object' ? (v.target || v.title || '') : v).replace(/^\[\[|\]\]$/g, '') })));
  wikilinks(body).forEach(w => { if (!relRefs.some(r => norm(r.ref) === norm(w))) relRefs.push({ type: 'related', ref: w, wikilink: true }); });

  const doc = {
    id: firstStr(data.id) || 'note-' + crypto.createHash('sha1').update(rel.split(path.sep).join('/')).digest('hex').slice(0, 20),
    type,
    title: { ar: title, en: firstStr(data.title_en) || title },
    aliases: asList(data.aliases).map(String),
    keywords: asList(data.keywords || data.tags).map(String),
    issuer: issuer ? { ar: issuer, en: issuer } : null,
    number: number || '—',
    date: date || '—',
    effectiveFrom: firstStr(data.effective_from, data['تاريخ النفاذ']),
    jurisdiction: firstStr(data.jurisdiction, data['الدولة']),
    status: normalizeStatus(data.status || data['الحالة']),
    version: 1,
    summary: firstStr(data.summary, data['ملخص']) ? { ar: firstStr(data.summary, data['ملخص']), en: '' } : null,
    articles: extractArticles(body),
    relations: [],
    sources,
    versionHistory: [],
    verified: data.verified && typeof data.verified === 'object' ? data.verified : null,
    synthetic: data.synthetic === true,
    vaultPath: rel.split(path.sep).join('/'),
    body
  };
  /* The reader renders the note's own Markdown (article headings feed the document index);
     articles[] still drive retrieval, article lookup and Qdrant chunks. Drop an H1 that repeats the title. */
  doc.body = body.replace(/^\s*#[ \t]+(.+)\r?\n?/, (m, t) => norm(t) === norm(title) ? '' : m);
  doc.articlesInBody = doc.articles.length > 0;
  return { doc, relRefs, hasFrontmatter, rawStatus: data.status || data['الحالة'] || null };
}

/* Resolve [[links]] and related: entries to document ids (title, alias, file name, id), add inverse edges. */
function resolveRelations(items) {
  const byKey = new Map();
  const add = (k, id) => { const n = norm(k); if (n && !byKey.has(n)) byKey.set(n, id); };
  items.forEach(({ doc }) => {
    add(doc.id, doc.id); add(doc.title.ar, doc.id);
    add(path.basename(doc.vaultPath).replace(/\.(md|markdown)$/i, ''), doc.id);
    doc.aliases.forEach(a => add(a, doc.id));
    if (doc.number && doc.number !== '—') add(doc.number, doc.id);
  });
  const docs = new Map(items.map(i => [i.doc.id, i.doc]));
  const unresolved = [];
  const pushRel = (d, type, target) => {
    if (target === d.id || d.relations.some(r => r.target === target && (r.type === type || type === 'related'))) return;
    d.relations = d.relations.filter(r => !(r.target === target && r.type === 'related'));
    d.relations.push({ type, target, note: null });
  };
  /* typed relations first, so a plain [[link]] to the same document does not duplicate them */
  const ordered = [];
  items.forEach(({ doc, relRefs }) => relRefs.forEach(r => ordered.push({ doc, r })));
  ordered.sort((a, b) => (a.r.type === 'related') - (b.r.type === 'related'));
  ordered.forEach(({ doc, r }) => {
    const target = byKey.get(norm(r.ref));
    if (!target) { unresolved.push({ doc: doc.vaultPath, ref: r.ref }); return; }
    pushRel(doc, r.type, target);
    const inv = INVERSE[r.type];
    if (inv) pushRel(docs.get(target), inv, doc.id);
  });
  return unresolved;
}

/* What a legal researcher must fix — never filled in silently. */
function gapsReport(items, unresolved) {
  const gaps = [];
  const g = (doc, code, detail) => gaps.push({ doc: doc.vaultPath, id: doc.id, code, detail: detail || '' });
  const seenTitles = new Map();
  items.forEach(({ doc, hasFrontmatter }) => {
    if (!hasFrontmatter) g(doc, 'no_frontmatter');
    if (doc.type === 'note') g(doc, 'no_type');
    if (doc.status === 'unknown') g(doc, 'no_status');
    if (doc.date === '—' && doc.type !== 'note') g(doc, 'no_date');
    if (doc.number === '—' && ['law', 'regulation', 'decision', 'royal_decree', 'royal_order', 'circular'].includes(doc.type)) g(doc, 'no_number');
    if (!doc.sources.some(s => s.url)) g(doc, 'no_source');
    if (['law', 'regulation'].includes(doc.type) && !doc.articles.length) g(doc, 'no_articles');
    const t = norm(doc.title.ar);
    if (seenTitles.has(t)) g(doc, 'duplicate_title', seenTitles.get(t));
    else seenTitles.set(t, doc.vaultPath);
  });
  unresolved.forEach(u => gaps.push({ doc: u.doc, code: 'unresolved_link', detail: u.ref }));
  const counts = {};
  gaps.forEach(x => { counts[x.code] = (counts[x.code] || 0) + 1; });
  return { total: items.length, gaps, counts };
}

/* Build a KB object from parsed notes (no I/O) — used by the importer and the Qdrant indexer. */
function buildKbFromNotes(rootDir, notes, fixedId) {
  const items = notes.map(n => buildDoc(rootDir, n.file, n.raw));
  const unresolved = resolveRelations(items);
  const report = gapsReport(items, unresolved);
  const base = path.basename(rootDir);
  return {
    id: fixedId || ('kb-local-' + Date.now()),
    name: { ar: 'قاعدة محلية — ' + base, en: 'Local KB — ' + base },
    icon: '📁', version: '1.0', updated: new Date().toISOString().slice(0, 10),
    sourcePath: rootDir,
    importReport: report,
    documents: items.map(i => i.doc)
  };
}

const SKIP_DIRS = /^(\.obsidian|\.trash|\.git|node_modules|templates?|القوالب)$/i;

async function walkVault(dir) {
  const out = [];
  async function walk(d) {
    let entries;
    try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) { if (!SKIP_DIRS.test(ent.name)) await walk(full); }
      else if (/\.(md|markdown)$/i.test(ent.name)) out.push(full);
    }
  }
  await walk(dir);
  return out.sort();
}

async function buildVaultKb(dir, fixedId, onProgress) {
  const files = await walkVault(dir);
  const notes = [];
  for (let i = 0; i < files.length; i++) {
    notes.push({ file: files[i], raw: await fs.promises.readFile(files[i], 'utf8') });
    if (onProgress) onProgress({ stage: 'read', done: i + 1, total: files.length, file: path.basename(files[i]) });
    if (i % 50 === 49) await new Promise(r => setImmediate(r));
  }
  return buildKbFromNotes(dir, notes, fixedId);
}

module.exports = {
  parseFrontmatter, parseYaml, wikilinks, extractArticles, normalizeType, normalizeStatus, typeFromPath,
  buildDoc, resolveRelations, gapsReport, buildKbFromNotes, buildVaultKb, walkVault, norm, toLatinDigits
};
