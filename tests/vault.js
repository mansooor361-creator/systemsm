'use strict';

/* v1.8.0 — legal Obsidian vault importer + Qdrant indexer + semantic_search tool */

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const vault = require('../main/vault');
const indexer = require('../scripts/qdrant-index');

let passed = 0, failed = 0;
const pending = [];
const test = (name, fn) => pending.push(async () => {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { failed++; console.error('  ✗', name, '\n   ', e.message); }
});
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

/* ---------- a small vault, shaped like the proposed Legal Vault ---------- */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-vault-'));
const put = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text, 'utf8'); };

put('Systems/نظام الامتياز التجاري.md', `---
title: نظام الامتياز التجاري
type: نظام
number: م/22
date: 1441-02-09
issuer: مجلس الوزراء
source: https://example.test/franchise
status: نافذ
aliases: [Franchise Law, نظام الفرنشايز]
keywords:
  - امتياز
  - فرنشايز
related:
  - اللائحة التنفيذية لنظام الامتياز التجاري
---
# نظام الامتياز التجاري

## المادة ١ — التعريفات
يقصد بالألفاظ الآتية …

## المادة 2
يهدف النظام إلى …
`);
put('Regulations/اللائحة التنفيذية لنظام الامتياز التجاري.md', `---
type: regulation
implements: [[نظام الامتياز التجاري]]
status: ساري
---
# اللائحة التنفيذية لنظام الامتياز التجاري
تفصّل أحكام [[Franchise Law]] وتحيل إلى [[قرار غير موجود]].
`);
put('Royal_Decrees/مرسوم م-22.md', `# المرسوم الملكي م/22
بالموافقة على [[نظام الامتياز التجاري]].
`);
put('.obsidian/workspace.md', '# should be skipped');
put('Templates/قالب.md', '# should be skipped');

console.log('\n— Vault importer —');
let kb;
test('reads the vault, skips .obsidian and templates', async () => {
  kb = await vault.buildVaultKb(root, 'kb-test');
  assert(kb.documents.length === 3, 'docs: ' + kb.documents.length);
});
test('frontmatter → type, number, date, issuer, status, aliases, keywords, source', () => {
  const d = kb.documents.find(x => x.title.ar === 'نظام الامتياز التجاري');
  assert(d.type === 'law' && d.number === 'م/22' && d.date === '1441-02-09');
  assert(d.issuer.ar === 'مجلس الوزراء' && d.status === 'in_force');
  assert(d.aliases.includes('Franchise Law') && d.keywords.includes('فرنشايز'));
  assert(d.sources[0].url === 'https://example.test/franchise');
});
test('articles split from headings, Arabic-Indic digits normalized', () => {
  const d = kb.documents.find(x => x.title.ar === 'نظام الامتياز التجاري');
  assert(d.articles.length === 2 && d.articles[0].num === '1' && d.articles[0].title.ar === 'التعريفات', JSON.stringify(d.articles[0]));
  assert(d.articles[1].num === '2' && d.articles[1].text.startsWith('يهدف'));
});
test('type falls back to the folder (Regulations, Royal_Decrees)', () => {
  assert(kb.documents.find(x => x.vaultPath.startsWith('Royal_Decrees/')).type === 'royal_decree');
  assert(kb.documents.find(x => x.vaultPath.startsWith('Regulations/')).type === 'regulation');
});
test('missing status is "unknown" — never assumed in force', () => {
  assert(kb.documents.find(x => x.vaultPath.startsWith('Royal_Decrees/')).status === 'unknown');
});
test('[[wikilinks]], aliases and typed keys become relations with derived inverse', () => {
  const law = kb.documents.find(x => x.type === 'law');
  const reg = kb.documents.find(x => x.type === 'regulation');
  const dec = kb.documents.find(x => x.type === 'royal_decree');
  assert(reg.relations.some(r => r.type === 'implements' && r.target === law.id), 'regulation implements law');
  assert(law.relations.some(r => r.type === 'implementedBy' && r.target === reg.id), 'inverse derived');
  assert(dec.relations.some(r => r.type === 'related' && r.target === law.id), 'wikilink resolved');
  assert(!reg.relations.some(r => r.type === 'related' && r.target === law.id), 'alias link not duplicated as related');
});
test('gaps report lists what must be fixed instead of inventing it', () => {
  const r = kb.importReport;
  const codes = (p) => r.gaps.filter(g => g.doc.startsWith(p)).map(g => g.code);
  assert(codes('Royal_Decrees/').includes('no_frontmatter') && codes('Royal_Decrees/').includes('no_status') && codes('Royal_Decrees/').includes('no_source'));
  assert(codes('Regulations/').includes('no_number') && codes('Regulations/').includes('no_date'));
  assert(r.gaps.some(g => g.code === 'unresolved_link' && g.detail === 'قرار غير موجود'));
  assert(!codes('Systems/').length, 'complete document has no gaps: ' + codes('Systems/'));
});
test('ids are stable when the vault folder moves (relative path)', async () => {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'legal-vault-moved-'));
  fs.cpSync(root, copy, { recursive: true });
  const kb2 = await vault.buildVaultKb(copy, 'kb-test');
  const ids = (k) => k.documents.map(d => d.id).sort().join();
  assert(ids(kb) === ids(kb2));
});
test('YAML subset: inline maps, nested maps, quoted values', () => {
  const y = vault.parseYaml('instrument: {kind: royal-decree, number: "م/51"}\nverified:\n  by: أحمد\n  on: 2026-12-01\nx: \'a: b\'');
  assert(y.instrument.number === 'م/51' && y.verified.by === 'أحمد' && y.x === 'a: b', JSON.stringify(y));
});
test('status words: ملغى / معدل / غير نافذ', () => {
  assert(vault.normalizeStatus('ملغى') === 'repealed');
  assert(vault.normalizeStatus('نافذ ومعدل') === 'in_force_amended');
  assert(vault.normalizeStatus('غير نافذ') === 'not_in_force');
  assert(vault.normalizeStatus('???') === 'unknown');
});

console.log('\n— Qdrant indexer —');
test('one chunk per article plus a head chunk; payload carries doc_id + article', () => {
  const chunks = indexer.chunksFromKb(kb);
  const law = kb.documents.find(x => x.type === 'law');
  const mine = chunks.filter(c => c.payload.doc_id === law.id);
  assert(mine.length === 3, 'head + 2 articles: ' + mine.length);
  assert(mine.some(c => c.payload.article === '2' && c.text.includes('المادة 2')));
  assert(new Set(chunks.map(c => c.id)).size === chunks.length, 'unique deterministic ids');
  assert(/^[0-9a-f-]{36}$/.test(chunks[0].id), 'UUID ids for Qdrant');
});
test('long text is split into chunks of at most ~1200 chars', () => {
  const parts = indexer.splitText('أ'.repeat(3000), 1200);
  assert(parts.length === 3 && parts.every(p => p.length <= 1200));
});
test('indexKb creates the collection with the embedding size, then upserts', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    if (url.endsWith('/embeddings')) {
      const n = JSON.parse(init.body).input.length;
      return { ok: true, status: 200, json: async () => ({ data: Array.from({ length: n }, (_, i) => ({ index: i, embedding: [0.1, 0.2, 0.3] })) }) };
    }
    if (init.method === 'GET') return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ result: true }) };
  };
  const r = await indexer.indexKb(kb, { qdrant: 'http://q:6333/', collection: 'legal', qdrantKey: 'K', embed: 'http://e/v1/embeddings', model: 'bge-m3', batch: 4 }, fakeFetch);
  assert(r.upserted === r.chunks && r.collection === 'created');
  const create = calls.find(c => c.method === 'PUT' && c.url === 'http://q:6333/collections/legal');
  assert(create && create.body.vectors.size === 3 && create.body.vectors.distance === 'Cosine');
  assert(calls.some(c => c.url.endsWith('/collections/legal/index') && c.body.field_name === 'doc_id'));
  const ups = calls.filter(c => c.url.includes('/points?wait=true'));
  assert(ups.length === Math.ceil(r.chunks / 4) && ups[0].body.points[0].payload.doc_id);
  assert(create.headers['api-key'] === 'K');
});

console.log('\n— semantic_search tool (Tools layer) —');
const ctx = { console, window: {}, document: { querySelectorAll: () => [], getElementById: () => null }, navigator: {}, fetch: async () => { throw new Error('offline'); }, setTimeout, clearTimeout };
vm.createContext(ctx);
const EXPORTS = { 'i18n.js': 'globalThis.I18n=I18n;', 'kb.js': 'globalThis.KB=KB;', 'retrieval.js': 'globalThis.Retrieval=Retrieval;', 'calculators.js': 'globalThis.Calc=Calc;', 'agents.js': 'globalThis.Agents=Agents;', 'pipeline.js': 'globalThis.DaAIx=DaAIx;' };
Object.keys(EXPORTS).forEach(f => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', f), 'utf8') + '\n;' + EXPORTS[f], ctx, { filename: f }));
vm.runInContext('globalThis.App = { toast(){}, settings: {} }; globalThis.esc = s => String(s);', ctx);
const { KB, Retrieval, DaAIx } = ctx;
KB.load(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'data', 'kb-sample.json'), 'utf8')));
Retrieval.build();
const SEM = { enabled: true, qdrantUrl: 'http://q:6333', collection: 'legal', embedUrl: 'http://e/v1/embeddings', embedModel: 'bge-m3' };

test('off by default: not in the active tools until configured', () => {
  ctx.App.settings = {};
  ctx.window.daaix = { netPost: async () => ({}) };
  const plan = DaAIx.plan({ message: 'ما التنظيم الذي يعالج التعويض؟', agentId: 'consultant', context: [] });
  assert(!plan.tools.includes('semantic_search'));
});
test('Qdrant finds, the local KB supplies the text; unknown doc ids are dropped', async () => {
  let qBody = null;
  ctx.App.settings = { semantic: SEM };
  ctx.window.daaix = {
    netPost: async (url, key, body) => {
      if (url.endsWith('/embeddings')) return { data: [{ embedding: [0.1, 0.2] }] };
      qBody = body;
      return { result: [
        { score: 0.91, payload: { doc_id: 'ghost-doc', article: '1' } },
        { score: 0.88, payload: { doc_id: 'sa-labor-law', article: '٧٧' } }
      ] };
    }
  };
  const plan = DaAIx.plan({ message: 'التعويض عند إنهاء العلاقة بلا سبب', agentId: 'consultant', context: [] });
  assert(plan.tools.includes('semantic_search'));
  const { kbRes } = await DaAIx.execute(plan);
  const sem = kbRes.passages.filter(p => p.tool === 'semantic_search');
  assert(sem.length === 1 && sem[0].docId === 'sa-labor-law' && sem[0].articleNum === '77', JSON.stringify(sem));
  assert(sem[0].text.length > 20, 'text from the local KB');
  assert(qBody.with_payload === true && qBody.limit === 12 && !qBody.filter);
});
test('project KB boundary is sent to Qdrant as a doc_id filter', async () => {
  let qBody = null;
  ctx.App.settings = { semantic: SEM, assistantProjects: [{ name: 'F', kbIds: ['kb-fiqh'] }] };
  ctx.Agents.project = 'F';
  ctx.window.daaix = { netPost: async (url, k, body) => url.endsWith('/embeddings') ? { data: [{ embedding: [1] }] } : (qBody = body, { result: [{ payload: { doc_id: 'sa-labor-law' } }] }) };
  const plan = DaAIx.plan({ message: 'الغرر', agentId: 'consultant', context: [] });
  const { kbRes } = await DaAIx.execute(plan);
  const any = qBody.filter.must[0].match.any;
  assert(any.length && any.every(id => !id.startsWith('sa-')), 'filter limited to the project KBs');
  assert(!kbRes.passages.some(p => p.docId === 'sa-labor-law'), 'out-of-scope hit dropped even if Qdrant returns it');
  ctx.Agents.project = null;
});
test('Qdrant down: the answer still comes from kb_search and the error is in the trace', async () => {
  ctx.App.settings = { semantic: SEM };
  ctx.window.daaix = { netPost: async (url) => url.endsWith('/embeddings') ? { data: [{ embedding: [1] }] } : { error: 'ECONNREFUSED' } };
  const r = await DaAIx.run({ message: 'نظام العمل مكافأة نهاية الخدمة', agentId: 'consultant', context: [] });
  assert(r.citations.length > 0, 'kb_search still answered');
  assert(r.trace.toolErrors && r.trace.toolErrors[0].includes('ECONNREFUSED'));
});

(async () => {
  for (const fn of pending) await fn();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
