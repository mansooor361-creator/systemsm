'use strict';
/* v1.6.46: Markdown-folder knowledge bases — builds a real folder of .md files with the
 * main-process builder (extracted from main/main.js, no Electron needed) and checks type
 * inference, front matter, home updates, body passages for the chat, and search. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

let passed = 0, failed = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(() => { passed++; console.log('  ✓ ' + name); },
    (e) => { failed++; console.log('  ✗ ' + name + '\n    ' + (e && e.message)); });
}
function assert(c, m) { if (!c) throw new Error(m || 'assertion failed'); }

const src = fs.readFileSync(path.join(__dirname, '..', 'main', 'main.js'), 'utf8');
function grab(sig) {
  const i = src.indexOf(sig);
  if (i < 0) throw new Error('missing ' + sig);
  let d = 0;
  for (let k = src.indexOf('{', i); k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); }
  }
}
const typesLine = src.match(/const LOCAL_TYPES = \[[^\]]*\];/)[0];
const builderSrc = [typesLine, grab('function parseFrontMatter'), grab('function inferDocType'),
  grab('function markdownDoc'), grab('async function walkFiles'), grab('async function buildLocalKb'),
  grab('function parseRepo'), grab('function githubKbId'), grab('function untar')].join('\n');
const sandbox = { fs, path, crypto, fsp: fs.promises, kbProgress: () => {}, setImmediate, Promise };
vm.createContext(sandbox);
vm.runInContext(builderSrc + '\nthis.buildLocalKb = buildLocalKb; this.inferDocType = inferDocType; this.parseFrontMatter = parseFrontMatter; this.parseRepo = parseRepo; this.githubKbId = githubKbId; this.untar = untar; this.markdownDoc = markdownDoc;', sandbox);

/* renderer logic (KB + Retrieval) in a second sandbox */
const r = { console, window: {}, document: { querySelectorAll: () => [], documentElement: {} } };
vm.createContext(r);
for (const f of ['i18n.js', 'docformat.js', 'kb.js', 'retrieval.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', f), 'utf8') +
    '\ntry { this.KB = KB; } catch (e) {} try { this.Retrieval = Retrieval; } catch (e) {} try { this.I18n = I18n; } catch (e) {}', r);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daaix-mdkb-'));
const write = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text, 'utf8'); };
write('الأنظمة/نظام العمل.md',
  '# نظام العمل\n\n### المادة الخامسة والثمانون\nإذا كان انتهاء علاقة العمل بسبب استقالة العامل يستحق ثلث المكافأة.\n');
write('اللوائح/x.md', '---\ntype: regulation\nnumber: 70273\ndate: 1440-04-11\n---\n# اللائحة التنفيذية\n\nنص.\n');
write('تعاميم/y.md', '# تعميم بشأن الإجازات الرسمية\n\nنص.\n');
write('notes.md', 'ملاحظات بدون عنوان.\n');

(async () => {
  console.log('\n— v1.6.46: Markdown folder knowledge bases —');
  const kb = await sandbox.buildLocalKb(dir, 'kb-local-test');
  const byTitle = (t) => kb.documents.find(d => d.title.ar === t);

  await test('document types come from front matter, then title, then folder; others stay notes', () => {
    assert(byTitle('نظام العمل').type === 'law', 'law from title');
    assert(byTitle('اللائحة التنفيذية').type === 'regulation', 'regulation from front matter');
    assert(byTitle('تعميم بشأن الإجازات الرسمية').type === 'circular', 'circular from title');
    assert(kb.documents.find(d => d.title.ar === 'notes').type === 'note', 'unknown stays note');
    assert(sandbox.inferDocType('اللائحة التنفيذية لنظام العمل') === 'regulation', 'first type word wins');
    assert(sandbox.inferDocType('حكم المحكمة') === 'ruling', 'ruling');
  });

  await test('front matter fills number/date and is removed from the body', () => {
    const reg = byTitle('اللائحة التنفيذية');
    assert(reg.number === '70273' && reg.date === '1440-04-11', 'meta fields');
    assert(!/^---/.test(reg.body) && !/type:/.test(reg.body), 'front matter stripped');
  });

  await test('every file gets a dated entry so the home page shows the folder’s updates', () => {
    assert(kb.documents.every(d => d.versionHistory.length === 1 && /^\d{4}-\d{2}-\d{2}$/.test(d.versionHistory[0].date)), 'dated entries');
  });

  await test('the grounded chat indexes the body by section and cites the article heading', () => {
    r.KB.load({ kbs: [kb] });
    r.Retrieval.build();
    const body = r.Retrieval.passages.filter(p => p.kind === 'body');
    assert(body.length >= 3, 'body passages built');
    const law = byTitle('نظام العمل');
    const hits = r.Retrieval.retrieve('استقالة العامل المكافأة', { scopeDocIds: new Set([law.id]) });
    assert(hits.length && hits[0].kind === 'body', 'body passage ranks first');
    assert(hits[0].articleNum === 'المادة الخامسة والثمانون', 'cites the section heading');
  });

  await test('search: singular finds plural in the title (light stemming), excerpts carry no Markdown markers', () => {
    const res = r.KB.search('إجازة');
    assert(res.length && res[0].doc.type === 'circular' && res[0].tier <= 2, 'title match via stem');
    const law = r.KB.search('استقالة');
    assert(law.length && !/#/.test(law[0].excerpt || ''), 'no # in excerpt');
  });

  await test('GitHub: repository addresses are parsed and become safe knowledge-base ids', () => {
    const a = sandbox.parseRepo('https://github.com/Mansooor361-creator/laws.git');
    assert(a && a.owner === 'Mansooor361-creator' && a.repo === 'laws', 'https url');
    const b = sandbox.parseRepo('owner/repo');
    assert(b && b.owner === 'owner' && b.repo === 'repo', 'owner/repo');
    assert(sandbox.parseRepo('not a repo') === null, 'rejects junk');
    assert(/^kb-gh-[a-z0-9-]+$/.test(sandbox.githubKbId('Own.er', 'Re_po')), 'safe id');
  });

  await test('GitHub: the downloaded archive is read (ustar, long names) and Markdown files become documents', () => {
    const zlib = require('zlib');
    const block = (n) => Buffer.alloc(n);
    const header = (name, size, type) => {
      const h = block(512);
      h.write(name.slice(0, 100), 0, 'utf8');
      h.write(size.toString(8).padStart(11, '0') + '\0', 124, 'ascii');
      h.write(type, 156, 'ascii');
      h.write('ustar\0', 257, 'ascii');
      return h;
    };
    const entry = (name, text) => {
      const data = Buffer.from(text, 'utf8');
      const parts = [];
      if (Buffer.byteLength(name) > 100) {
        const ln = Buffer.from(name + '\0', 'utf8');
        parts.push(header('././@LongLink', ln.length, 'L'), ln, block((512 - ln.length % 512) % 512));
      }
      parts.push(header(name, data.length, '0'), data, block((512 - data.length % 512) % 512));
      return Buffer.concat(parts);
    };
    const longName = 'o-r-abc/' + 'الأنظمة/'.repeat(8) + 'نظام.md';
    const tar = Buffer.concat([entry('o-r-abc/README.txt', 'x'), entry(longName, '# نظام العمل\n\nنص'), block(1024)]);
    const files = [];
    sandbox.untar(zlib.gunzipSync(zlib.gzipSync(tar)), (n, d) => files.push([n, d.toString('utf8')]));
    assert(files.length === 2, 'two files read');
    const md = files.find(f => f[0].endsWith('.md'));
    assert(md && md[0] === longName, 'long name kept');
    const docx = sandbox.markdownDoc('k/' + md[0], md[0].split('/').slice(1).join('/'), md[1], '2026-11-29');
    assert(docx.type === 'law' && docx.title.ar === 'نظام العمل' && docx.contentHash, 'document built');
  });

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
