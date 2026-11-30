'use strict';
/* v1.6.59: workflow-agent tools (main process) */
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const AT = require('../main/agenttools');
let passed = 0, failed = 0;
const test = async (n, fn) => { try { await fn(); passed++; console.log('  ✓', n); } catch (e) { failed++; console.error('  ✗', n, '\n   ', e.message); } };
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const resp = (obj, ok = true, type = 'application/json') => ({ ok, status: ok ? 200 : 500, headers: { get: () => type }, json: async () => obj, text: async () => (typeof obj === 'string' ? obj : JSON.stringify(obj)) });

(async () => {
  console.log('\n— v1.6.59 agent tools —');
  await test('web search maps Tavily / Brave / Serper results and needs a key', async () => {
    let seen;
    const f = async (url, o) => { seen = { url, o }; return resp({ results: [{ title: 'T', url: 'https://a.sa/x', content: 'snip' }], web: { results: [{ title: 'B', url: 'https://b.sa', description: 'd' }] }, organic: [{ title: 'S', link: 'https://c.sa', snippet: 's' }] }); };
    let r = await AT.webSearch({ provider: 'tavily' }, 'k', 'نظام العمل', f);
    assert(r.ok && r.items[0].url === 'https://a.sa/x' && seen.o.headers.Authorization === 'Bearer k', 'tavily');
    r = await AT.webSearch({ provider: 'brave' }, 'k', 'q', f);
    assert(r.items[0].title === 'B' && seen.o.headers['X-Subscription-Token'] === 'k', 'brave');
    r = await AT.webSearch({ provider: 'serper' }, 'k', 'q', f);
    assert(r.items[0].url === 'https://c.sa', 'serper');
    r = await AT.webSearch({ provider: 'tavily' }, '', 'q', f);
    assert(!r.ok && r.error === 'key', 'key required');
  });
  await test('web reading: https only, HTML to text without scripts', async () => {
    const r0 = await AT.webFetch('http://x.sa', async () => resp(''));
    assert(!r0.ok && r0.error === 'https');
    const r = await AT.webFetch('https://x.sa', async () => resp('<html><title>عنوان</title><script>alert(1)</script><p>المادة <b>1</b></p></html>', true, 'text/html'));
    assert(r.ok && r.title === 'عنوان' && r.text.includes('المادة 1') && !r.text.includes('alert'), r.text);
  });
  await test('files: only inside allowed folders; writes keep a .bak; text formats only', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'daaix-at-'));
    assert(AT.inside([root], path.join(root, 'a.md')) && !AT.inside([root], path.join(root, '..', 'x.md')) && !AT.inside([root], '/etc/passwd'), 'containment');
    let w = AT.writeFile([root], path.join(root, 'a.md'), 'v1', fs);
    assert(w.ok && !w.backup, 'created');
    w = AT.writeFile([root], path.join(root, 'a.md'), 'v2', fs);
    assert(w.ok && fs.readFileSync(w.backup, 'utf8') === 'v1' && fs.readFileSync(path.join(root, 'a.md'), 'utf8') === 'v2', 'backup kept');
    assert(AT.writeFile([root], path.join(root, 'a.exe'), 'x', fs).error === 'type', 'no binaries');
    assert(AT.readFile([root], path.join(root, 'a.md'), fs).text === 'v2', 'read');
    assert(AT.listFiles([root], root, fs).items.some(i => i.name === 'a.md'), 'list');
    assert(AT.readFile([root], '/etc/hosts', fs).error === 'outside', 'outside refused');
  });
  await test('docx text reader (zip + inflate)', () => {
    const xml = Buffer.from('<w:document><w:body><w:p><w:r><w:t>المادة الأولى</w:t></w:r></w:p><w:p><w:r><w:t>نص</w:t></w:r></w:p></w:body></w:document>');
    const comp = zlib.deflateRawSync(xml), name = Buffer.from('word/document.xml');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(xml.length, 22); local.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46); cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(xml.length, 24); cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(0, 42);
    const cenOff = 30 + name.length + comp.length;
    const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(cenOff, 16);
    const zip = Buffer.concat([local, name, comp, cen, name, end]);
    assert(AT.docxText(zip) === 'المادة الأولى\nنص', JSON.stringify(AT.docxText(zip)));
  });
  await test('speech to text: multipart to /audio/transcriptions with the provider key', async () => {
    let seen;
    const r = await AT.transcribe({ baseUrl: 'https://api.groq.com/openai/v1' }, 'gk', { audio: new Uint8Array([1, 2, 3]), mime: 'audio/webm', model: 'whisper-large-v3', language: 'ar' }, async (url, o) => { seen = { url, o }; return resp({ text: ' مرحبا ' }); });
    assert(r.ok && r.text === 'مرحبا', 'text');
    assert(seen.url.endsWith('/audio/transcriptions') && seen.o.headers.Authorization === 'Bearer gk' && seen.o.body.get('model') === 'whisper-large-v3' && seen.o.body.get('language') === 'ar', 'request');
    assert((await AT.transcribe({ baseUrl: 'https://x' }, '', { audio: new Uint8Array([1]) }, async () => resp({}))).error === 'key', 'key required');
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
