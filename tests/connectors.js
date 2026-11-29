'use strict';
/* v1.6.52: legal data API connectors — URL building, field mapping, auth, errors. */
const C = require('../main/connectors');
let passed = 0, failed = 0;
const test = async (n, fn) => { try { await fn(); passed++; console.log('  ✓ ' + n); } catch (e) { failed++; console.log('  ✗ ' + n + '\n    ' + e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const preset = (id) => JSON.parse(JSON.stringify(C.PRESETS.find(p => p.id === id)));
const keyring = (keys) => ({ get: (id) => keys[id] || '', has: (id) => !!keys[id] });
const fetchOk = (body) => { const calls = []; const f = async (url, o) => { calls.push({ url, o }); return { ok: true, status: 200, text: async () => JSON.stringify(body) }; }; f.calls = calls; return f; };

(async () => {
  console.log('api connectors');
  await test('paths: dotted, array index, alternatives, literal', () => {
    const o = { a: { b: [{ c: 'x' }] }, e: '', f: 'y' };
    assert(C.getPath(o, 'a.b.0.c') === 'x');
    assert(C.getPath(o, 'e|f') === 'y');
    assert(C.getPath(o, '=law') === 'law');
    assert(C.getPath(o, 'zz') === undefined);
  });
  await test('CourtListener results become rulings with full links', async () => {
    const f = fetchOk({ count: 1, results: [{ cluster_id: 42, caseName: 'Smith v. Jones', dateFiled: '2024-05-01', absolute_url: '/opinion/42/smith/', court: 'Supreme Court', docketNumber: '22-100', opinions: [{ snippet: 'The <em>agency</em> contract…' }] }] });
    const r = await C.run(preset('courtlistener'), 'commercial agency', keyring({ 'conn:courtlistener': 'tok' }), f);
    assert(r.ok && r.docs.length === 1, JSON.stringify(r));
    const d = r.docs[0];
    assert(d.type === 'ruling' && d.title.en === 'Smith v. Jones' && d.date === '2024-05-01');
    assert(d.sources[0].url === 'https://www.courtlistener.com/opinion/42/smith/', 'link prefixed');
    assert(d.body.includes('The agency contract') && !d.body.includes('<em>'), 'html stripped');
    assert(f.calls[0].url.includes('q=commercial%20agency'), 'query encoded');
    assert(f.calls[0].o.headers.Authorization === 'Token tok', 'auth header with prefix');
  });
  await test('OpenSanctions entities join several fields into the text', async () => {
    const f = fetchOk({ results: [{ id: 'NK-abc', caption: 'Acme Trading LLC', schema: 'Company', datasets: ['us_ofac_sdn', 'eu_fsf'], properties: { country: ['ir'], topics: ['sanction'] }, last_change: '2026-10-01T10:00:00' }] });
    const r = await C.run(preset('opensanctions'), 'acme', keyring({ 'conn:opensanctions': 'k' }), f);
    const d = r.docs[0];
    assert(d.title.en === 'Acme Trading LLC' && d.type === 'notice' && d.date === '2026-10-01');
    assert(/us_ofac_sdn/.test(d.body) && /sanction/.test(d.body) && /Company/.test(d.body), d.body);
    assert(f.calls[0].o.headers.Authorization === 'ApiKey k');
  });
  await test('a required key that is missing stops before any network call', async () => {
    const f = fetchOk({});
    const r = await C.run(preset('opensanctions'), 'x', keyring({}), f);
    assert(r.error === 'key' && f.calls.length === 0);
  });
  await test('unsafe settings are refused: http URL, bad id, bad header', async () => {
    const c = preset('custom');
    assert((await C.run(Object.assign({}, c, { id: 'x', url: 'http://a/?q={query}' }), 'q', keyring({}), fetchOk({}))).error === 'invalid-url');
    assert((await C.run(Object.assign({}, c, { id: '../x', url: 'https://a/?q={query}' }), 'q', keyring({}), fetchOk({}))).error === 'invalid-id');
    assert((await C.run(Object.assign({}, c, { id: 'x', url: 'https://a', authHeader: 'X: y' }), 'q', keyring({}), fetchOk({}))).error === 'invalid-header');
  });
  await test('HTTP errors and non-JSON replies are reported', async () => {
    const c = Object.assign(preset('custom'), { id: 'x', url: 'https://a/?q={query}' });
    const r401 = await C.run(c, 'q', keyring({}), async () => ({ ok: false, status: 401, text: async () => '' }));
    assert(r401.error === 'http' && r401.status === 401);
    const rHtml = await C.run(c, 'q', keyring({}), async () => ({ ok: true, status: 200, text: async () => '<html>' }));
    assert(rHtml.error === 'not-json');
  });
  await test('custom API: top-level array, unknown type falls back to note, ids are safe', async () => {
    const c = Object.assign(preset('custom'), { id: 'gov', url: 'https://a/?q={query}', itemsPath: '', map: { id: 'ref', title: 'name', text: 'content', type: 'kind' } });
    const r = await C.run(c, 'q', keyring({}), fetchOk([{ ref: 'A/1 2', name: 'Law A', content: 'text', kind: 'weird' }]));
    assert(r.docs.length === 1 && r.docs[0].type === 'note' && /^gov-A-1-2$/.test(r.docs[0].id), JSON.stringify(r.docs[0].id));
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
