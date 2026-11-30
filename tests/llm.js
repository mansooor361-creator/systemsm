'use strict';
/* v1.6.48: AI gateway (keys in the keychain, Claude native API, OpenAI-compatible others)
 * and the deliberation helpers. Runs with plain Node — no Electron. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const LLM = require('../main/llm');

let passed = 0, failed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log('  ✓ ' + name); },
    (e) => { failed++; console.log('  ✗ ' + name + '\n    ' + (e && e.message)); });
}
function assert(c, m) { if (!c) throw new Error(m || 'assertion failed'); }

function fakeStore(data) {
  return { data, get(k, f) { return k in this.data ? this.data[k] : f; }, set(k, v) { this.data[k] = v; }, setMany(p) { Object.assign(this.data, p); }, getAll() { return this.data; } };
}
const fakeSafe = (ok = true) => ({
  isEncryptionAvailable: () => ok,
  encryptString: (s) => Buffer.from('ENC:' + s),
  decryptString: (b) => String(b).replace(/^ENC:/, '')
});
function fakeFetch(reply, status = 200) {
  const calls = [];
  const fn = async (url, opts) => { calls.push({ url, opts, body: JSON.parse(opts.body) }); return { ok: status < 400, status, json: async () => reply, text: async () => 'err' }; };
  fn.calls = calls;
  return fn;
}

(async () => {
  console.log('llm gateway');

  await test('keys move from the settings into the keychain and never come back to the renderer', () => {
    const store = fakeStore({ providers: [{ id: 'claude', baseUrl: 'https://api.anthropic.com/v1', model: 'm', apiKey: 'sk-ant-1' }], llm: { baseUrl: 'https://x/v1', apiKey: 'sk-old' } });
    const kr = LLM.makeKeyring(store, fakeSafe());
    LLM.migrateKeys(store, kr);
    assert(store.data.providers[0].apiKey === '', 'plain key removed');
    assert(store.data.llm.apiKey === '', 'legacy key removed');
    assert(kr.get('claude') === 'sk-ant-1' && kr.get('__legacy') === 'sk-old', 'keys readable in main');
    const pub = LLM.publicSettings(store.getAll(), kr);
    assert(!('llmKeys' in pub), 'encrypted blob hidden');
    assert(pub.providers[0].hasKey === true && pub.providers[0].apiKey === '', 'renderer only sees hasKey');
    assert(!JSON.stringify(pub).includes('sk-'), 'no key text at all');
  });

  await test('an empty key field keeps the saved key; a new key replaces it', () => {
    const store = fakeStore({});
    const kr = LLM.makeKeyring(store, fakeSafe());
    kr.set('gemini', 'g-1');
    let p = LLM.absorbKeys({ providers: [{ id: 'gemini', apiKey: '' }] }, kr, store.getAll());
    assert(kr.get('gemini') === 'g-1' && p.providers[0].hasKey, 'kept');
    p = LLM.absorbKeys({ providers: [{ id: 'gemini', apiKey: ' g-2 ' }] }, kr, store.getAll());
    assert(kr.get('gemini') === 'g-2' && p.providers[0].apiKey === '', 'replaced');
  });

  await test('without an OS keychain the key stays where it was (no silent loss)', () => {
    const store = fakeStore({ providers: [{ id: 'deepseek', apiKey: 'd-1' }] });
    const kr = LLM.makeKeyring(store, fakeSafe(false));
    const p = LLM.absorbKeys({ providers: [{ id: 'deepseek', apiKey: '' }] }, kr, store.getAll());
    assert(p.providers[0].apiKey === 'd-1', 'old plain key carried over');
  });

  await test('Claude uses the native Messages API with x-api-key', async () => {
    const store = fakeStore({ providers: [{ id: 'claude', baseUrl: 'https://api.anthropic.com/v1/', model: 'claude-sonnet-5-5' }] });
    const kr = LLM.makeKeyring(store, fakeSafe()); kr.set('claude', 'sk-ant');
    const f = fakeFetch({ content: [{ type: 'text', text: 'جواب [1]' }] });
    const r = await LLM.chat(store.getAll(), kr, { providerId: 'claude', system: 'S', messages: [{ role: 'user', content: 'Q' }] }, f);
    assert(r.ok && r.text === 'جواب [1]', 'text read');
    const c = f.calls[0];
    assert(c.url === 'https://api.anthropic.com/v1/messages', c.url);
    assert(c.opts.headers['x-api-key'] === 'sk-ant' && !c.opts.headers.Authorization, 'header');
    assert(c.body.system === 'S' && c.body.messages.length === 1 && c.body.max_tokens > 0, 'body');
  });

  await test('Gemini and DeepSeek use the OpenAI-compatible endpoint with a system message', async () => {
    const store = fakeStore({ providers: [{ id: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' }] });
    const kr = LLM.makeKeyring(store, fakeSafe()); kr.set('gemini', 'g');
    const f = fakeFetch({ choices: [{ message: { content: 'ok' } }] });
    const r = await LLM.chat(store.getAll(), kr, { providerId: 'gemini', system: 'S', messages: [{ role: 'user', content: 'Q' }] }, f);
    assert(r.ok && r.text === 'ok');
    assert(f.calls[0].url.endsWith('/openai/chat/completions'));
    assert(f.calls[0].opts.headers.Authorization === 'Bearer g');
    assert(f.calls[0].body.messages[0].role === 'system');
  });

  await test('OCR images go as base64 blocks (Claude) or data URLs (OpenAI-compatible)', () => {
    const req = { messages: [{ role: 'user', content: 'extract' }], images: [{ mime: 'image/png', data: 'AAAA' }, { mime: 'application/pdf', data: 'BBBB' }, { mime: 'text/html', data: 'x' }] };
    const a = LLM.buildRequest({ id: 'claude', baseUrl: 'https://api.anthropic.com/v1', apiKey: 'k', model: 'm' }, req);
    const ca = a.body.messages[0].content;
    assert(ca.length === 3 && ca[0].type === 'image' && ca[1].type === 'document' && ca[2].text === 'extract', JSON.stringify(ca));
    const o = LLM.buildRequest({ id: 'gemini', baseUrl: 'https://g/v1', apiKey: 'k', model: 'm' }, req);
    const co = o.body.messages[0].content;
    assert(co[0].type === 'text' && co[1].image_url.url === 'data:image/png;base64,AAAA' && co.length === 3, 'unsupported type dropped');
  });

  await test('refuses missing key, disabled provider, non-https URL; reports HTTP errors', async () => {
    const store = fakeStore({ providers: [{ id: 'a', baseUrl: 'https://a/v1', model: 'm' }, { id: 'b', baseUrl: 'http://b/v1', model: 'm', apiKey: 'k' }, { id: 'c', enabled: false, baseUrl: 'https://c', model: 'm', apiKey: 'k' }, { id: 'd', baseUrl: 'https://d/v1', model: 'm', apiKey: 'k' }] });
    const kr = LLM.makeKeyring(store, fakeSafe());
    assert((await LLM.chat(store.getAll(), kr, { providerId: 'a' }, fakeFetch({}))).error === 'key');
    assert((await LLM.chat(store.getAll(), kr, { providerId: 'b' }, fakeFetch({}))).error === 'baseUrl');
    assert((await LLM.chat(store.getAll(), kr, { providerId: 'c' }, fakeFetch({}))).error === 'provider');
    const r = await LLM.chat(store.getAll(), kr, { providerId: 'd', messages: [{ role: 'user', content: 'x' }] }, fakeFetch({}, 401));
    assert(r.error === 'http' && r.status === 401);
  });

  console.log('deliberation');
  const ctx = { window: { daaixSettings: {} }, I18n: { lang: 'ar', t: (k) => k }, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'deliberation.js'), 'utf8') + '\nthis.Deliberation = Deliberation;', ctx);
  const D = ctx.Deliberation;

  await test('recognises /مداولة and /deliberate and extracts the issue', () => {
    assert(D.isCommand('/مداولة المدعي لا يملك صفة'));
    assert(D.isCommand('/deliberate standing'));
    assert(!D.isCommand('ما هي المداولة'));
    assert(D.issueOf('/مداولة  المدعي لا يملك صفة') === 'المدعي لا يملك صفة');
  });

  await test('reads the rapporteur search phrases (Arabic and English)', () => {
    const q = D.parseQueries('1. الوقائع...\nبحث: الصفة في الدعوى\n- بحث: الوكالة بالخصومة\nsearch: assignment of claim\nنص آخر');
    assert(q.length === 3 && q[0] === 'الصفة في الدعوى' && q[1] === 'الوكالة بالخصومة', JSON.stringify(q));
  });

  await test('flags citations that point to passages that do not exist', () => {
    const r = D.checkCites('وفق [1] و[3] و[9]', 3);
    assert(r.bad === 1 && r.text.includes('[1]') && r.text.includes('[3]') && !r.text.includes('[9]'));
  });

  await test('members keep their providers; a missing provider falls back to a ready one', () => {
    ctx.window.daaixSettings = { deliberation: { roles: { defendant: 'deepseek' } } };
    ctx.Agents = {
      readyProviders: () => [{ id: 'claude', model: 'c', name: { ar: 'كلاود' } }, { id: 'gemini', model: 'g', name: { ar: 'جيميناي' } }],
      activeLlm: () => ({ providerId: 'claude' })
    };
    vm.runInContext('this.Agents = Agents', ctx);
    const cfg = D.config();
    assert(cfg.rounds === 2 && cfg.enabled.chair, 'defaults');
    assert(D.providerFor('claimant', cfg).id === 'gemini', 'assigned');
    const d = D.providerFor('defendant', cfg);
    assert(d.id === 'claude' && d.fallback === true, 'fallback to active');
  });

  console.log('translator');
  const T = require('../renderer/js/translate.js').Translator;
  await test('document source keeps one title, articles as headings, and the body', () => {
    const md = T.sourceMarkdown({ title: { ar: 'نظام العمل' }, summary: { ar: 'ملخص' }, articles: [{ num: 'المادة (1)', title: { ar: 'تعريفات' }, text: 'نص المادة' }], body: '# نظام العمل\n\nنص' });
    assert((md.match(/^# نظام العمل$/gm) || []).length === 1, 'title once');
    assert(md.includes('### المادة (1) — تعريفات') && md.includes('نص المادة') && md.includes('ملخص'), 'articles and summary');
  });
  await test('chunks stay under the limit and keep every character', () => {
    const src = Array.from({ length: 40 }, (_, i) => 'فقرة ' + i + ' ' + 'كلمة '.repeat(60)).join('\n\n');
    const parts = T.chunks(src, 1500);
    assert(parts.length > 1 && parts.every(p => p.length <= 1500), 'limit');
    assert(parts.join('').replace(/\s/g, '') === src.replace(/\s/g, ''), 'nothing lost');
  });
  await test('the cache key changes when the Arabic text changes', () => {
    assert(T.hash('أ') !== T.hash('ب') && T.hash('نص') === T.hash('نص'));
  });

  console.log('\n\u2014 v1.6.54 embeddings + data collections \u2014');
  await test('embed: OpenAI-compatible /embeddings with the keychain key; Anthropic refused', async () => {
    const kr = { get: (id) => id === 'gem' ? 'k-gem' : 'k-cl' };
    const all = { providers: [{ id: 'gem', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' }, { id: 'claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet' }] };
    let seen = null;
    const fetchImpl = async (url, opts) => { seen = { url, opts }; return { ok: true, json: async () => ({ data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] }) }; };
    const r = await LLM.embed(all, kr, { providerId: 'gem', model: 'gemini-embedding-001', input: ['a', 'b'] }, fetchImpl);
    assert(r.ok && r.vectors[0][0] === 1 && r.vectors[1][1] === 1, 'ordered by index');
    assert(seen.url.endsWith('/openai/embeddings') && seen.opts.headers.Authorization === 'Bearer k-gem', 'url + key');
    const c = await LLM.embed(all, kr, { providerId: 'claude', model: 'x', input: ['a'] }, fetchImpl);
    assert(!c.ok && c.error === 'unsupported', 'anthropic has no embeddings');
  });
  await test('collections: whitelisted names only, atomic write, read back', async () => {
    const { makeCollections } = require('../main/collections');
    const os = require('os'), fsx = require('fs'), px = require('path');
    const dir = fsx.mkdtempSync(px.join(os.tmpdir(), 'daaix-coll-'));
    const c = makeCollections(dir, fsx);
    assert(c.write('records', { items: [{ id: 1 }] }) === true, 'write ok');
    assert(c.read('records').items[0].id === 1, 'read back');
    assert(c.write('../evil', { a: 1 }) === false && c.read('settings') === null, 'names whitelisted');
    assert(!fsx.existsSync(px.join(dir, 'records.json.tmp')), 'tmp renamed');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
