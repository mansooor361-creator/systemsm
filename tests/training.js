'use strict';

/* v1.6.54: agent training centre + records of studies and projects (logic only) */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { failed++; console.error('  ✗', name, '\n   ', e.message); }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const disk = {};
const settings = {};
const ctx = {
  console, setTimeout, clearTimeout, TextDecoder,
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  window: {
    daaix: {
      dataRead: async (n) => disk[n] ? JSON.parse(disk[n]) : null,
      dataWrite: async (n, d) => { disk[n] = JSON.stringify(d); return true; },
      settingsSet: async (p) => Object.assign(settings, p)
    }
  }
};
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(`
  var I18n = { lang: 'ar', t: (k) => k === 'chatNoAnswer' ? 'لا تتضمن قاعدة المعرفة إجابة' : k };
  var KB = { kbs: [], get: () => null };
  var App = { settings: { training: {} }, toast() {} };
`, ctx);
['ai-quality.js', 'training.js', 'records.js', 'correspondence.js'].forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'js', f), 'utf8') + '\n;globalThis.AIQ=AIQ;globalThis.Training=typeof Training!=="undefined"?Training:null;globalThis.Records=typeof Records!=="undefined"?Records:null;globalThis.Corr=typeof Corr!=="undefined"?Corr:null;', ctx, { filename: f });
});
const { Training, Records } = ctx;
const Corr = () => ctx.Corr;
const wait = (ms) => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('\n— v1.6.54 agent training centre —');
  await test('questions are classified into training patterns', () => {
    assert(Training.pattern('ما المقصود بالصفة في الدعوى؟') === 'definition');
    assert(Training.pattern('ما مدة الاعتراض على القرار؟') === 'period');
    assert(Training.pattern('ما عقوبة مخالفة نظام المنافسة؟') === 'penalty');
    assert(Training.pattern('ما شروط فتح حساب لشركة أجنبية؟') === 'conditions');
  });
  await test('approved examples become few-shot guides; pending ones never do', async () => {
    await Training.load();
    Training.addExample({ q: 'ما شروط فتح حساب بنكي لشركة أجنبية غير مقيمة؟', a: '## الخلاصة\nيشترط موافقة وزارة التجارة.', status: 'approved', src: 'feedback' });
    Training.addExample({ q: 'ما شروط فتح حساب بنكي لمؤسسة فردية؟', a: 'سري', status: 'pending', src: 'generated' });
    const add = Training.promptAddon('', 'شروط فتح حساب بنكي لشركة أجنبية', 'ar');
    assert(add.includes('موافقة وزارة التجارة'), 'approved example used');
    assert(!add.includes('سري'), 'pending example excluded');
    assert(add.includes('لا تنقل منها أي واقعة'), 'examples guide style, never facts');
    App_off();
  });
  function App_off() { ctx.App.settings.training = { fewShot: false }; assert(Training.promptAddon('', 'شروط فتح حساب بنكي لشركة أجنبية', 'ar') === ''); ctx.App.settings.training = {}; }
  await test('glossary widens the query with synonyms', () => {
    Training.data.glossary = [{ term: 'الصفة', syn: ['صفة التقاضي', 'الصفة في الدعوى'] }];
    const q = Training.expandQuery('المدعي لا يملك الصفة');
    assert(q.includes('صفة التقاضي') && q.includes('الصفة في الدعوى'), q);
    assert(Training.expandQuery('سؤال آخر') === 'سؤال آخر');
  });
  await test('evaluation scoring: grounding, key-point coverage, citations, refusal', () => {
    const cites = [{ docId: 'labor' }, { docId: 'companies' }];
    const good = Training.scoreOne({ expected: 'مكافأة نهاية الخدمة\nنصف أجر شهر', mustDocs: ['labor'] }, 'يستحق العامل مكافأة نهاية الخدمة بواقع نصف أجر شهر [1].', cites);
    assert(good.grounded === 1 && good.coverage === 1 && good.citeRate === 1 && good.score === 1, JSON.stringify(good));
    const bad = Training.scoreOne({ expected: 'مكافأة نهاية الخدمة', mustDocs: ['labor'] }, 'لا أعرف [2]', cites);
    assert(bad.grounded === 0 && bad.score < 0.5, JSON.stringify(bad));
    const ref = Training.scoreOne({ expected: '__refuse__' }, 'لا يوجد نص في قاعدة المعرفة', cites);
    assert(ref.score === 1 && ref.refusal, 'correct refusal scores full');
  });
  await test('vectors: int8 encode/decode keeps cosine order', () => {
    const a = Training.decode(Training.encode([1, 0, 0])), b = Training.decode(Training.encode([0.9, 0.1, 0])), c = Training.decode(Training.encode([0, 0, 1]));
    assert(Training.dot(a, b) > Training.dot(a, c), 'nearer vector scores higher');
    assert(Math.abs(Training.dot(a, a) - 1) < 0.02, 'unit length');
  });
  await test('fine-tuning JSONL holds only approved examples in chat format with metadata', () => {
    const lines = Training.jsonl().split('\n').filter(Boolean).map(l => JSON.parse(l));
    assert(lines.length === 1, 'one approved example');
    const m = lines[0].messages;
    assert(m[0].role === 'system' && m[1].role === 'user' && m[2].role === 'assistant', 'chat format');
    assert(lines[0].metadata.pattern === 'conditions' && lines[0].metadata.datasetVersion >= 1, 'metadata');
  });
  await test('training data persists to the data collection', async () => {
    await wait(400);
    const d = JSON.parse(disk.training || 'null');
    assert(d && d.examples.length === 2 && d.glossary.length === 1, 'saved');
  });

  console.log('\n— v1.6.54 records of studies and projects —');
  await test('records are saved automatically with project, kind and sources', async () => {
    ctx.Agents = { project: 'قضية الصفة' };
    vm.runInContext('var Agents = globalThis.Agents;', ctx);
    const r = await Records.add({ kind: 'deliberation', title: 'المدعي لا يملك صفة', question: 'كيف نثبت الصفة؟', markdown: '## الرأي\nنص [1]', sources: [{ docId: 'civil', docTitle: 'نظام المرافعات', articleNum: 'المادة 76' }] });
    assert(r && r.project === 'قضية الصفة' && r.kind === 'deliberation' && r.sources[0].articleNum === 'المادة 76');
    await Records.add({ kind: 'answer', title: 'سؤال عام', markdown: 'إجابة', project: '' });
    assert(Records.items.length === 2);
  });
  await test('filters by project / kind / text; study flag; dossier export', async () => {
    Records.filter = { q: '', project: 'قضية الصفة', kind: '' };
    assert(Records.filtered().length === 1, 'project filter');
    Records.filter = { q: 'إجابة', project: '', kind: '' };
    assert(Records.filtered().length === 1, 'text filter');
    const id = Records.items.find(r => r.kind === 'deliberation').id;
    Records.update(id, { study: true, notes: 'مهمة للملف' });
    Records.filter = { q: '', project: '', kind: 'study' };
    assert(Records.filtered().length === 1, 'study filter');
    const dos = Records.dossier('قضية الصفة');
    assert(dos.includes('ملف المشروع: قضية الصفة') && dos.includes('★ المدعي لا يملك صفة') && dos.includes('مهمة للملف'), dos.slice(0, 300));
  });
  await test('auto-save can be turned off', async () => {
    ctx.App.settings.recordsAuto = false;
    const n = Records.items.length;
    await Records.add({ kind: 'answer', title: 'x', markdown: 'y' });
    assert(Records.items.length === n, 'nothing saved when off');
    ctx.App.settings.recordsAuto = true;
    await wait(400);
    assert(JSON.parse(disk.records).items.length === n, 'persisted');
  });

  console.log('\n\u2014 v1.6.55 correspondence compliance \u2014');
  await test('screens detect personal data, benefits, competitor coordination, undertakings, deadlines', () => {
    const C = Corr();
    const ids = C.screens('نتعهد بتقديم هدية للموظف، ونتفق مع المنافس على تحديد الأسعار خلال 10 أيام، رقم الهوية 1098765432').map(s => s.id);
    ['pdata', 'benefit', 'competition', 'commit', 'deadline'].forEach(id => assert(ids.includes(id), id + ' in ' + ids.join(',')));
    assert(C.screens('نشكركم على تعاونكم المستمر').length === 0, 'clean letter has no screens');
  });
  await test('statements split; letter type guessed', () => {
    const C = Corr();
    assert(C.statements('السادة شركة المثال المحترمين.\nنفيدكم بأن العقد سينتهي قريبًا جدًا. نرجو التكرم بالرد خلال أسبوع من تاريخه.').length === 3);
    assert(C.guessType('فضيلة رئيس المحكمة التجارية') === 'court');
    assert(C.guessType('سعادة سفير جمهورية مصر العربية') === 'state');
    assert(C.guessType('معالي وزير التجارة، تتقدم شركة المثال') === 'company-gov');
    assert(C.isCommand('/مراسلة نص') && C.stripCommand('/مراسلة نص') === 'نص');
  });
  await test('report: verdict heading, findings table, protocol checklist, sources', () => {
    const C = Corr();
    const md = C.toMarkdown({ opts: { type: 'court', recipient: 'المحكمة' }, verdict: 'conflict', summary: 'خلاصة', ai: true, stmts: ['جملة أولى طويلة'], screens: [],
      passages: [{ docId: 'p', docTitle: 'نظام المرافعات', articleNum: 'المادة 5', text: 'نص' }],
      findings: [{ s: 'S1', issue: 'يخالف', type: 'law', verdict: 'conflict', cites: [1], policy: [], quote: 'نص', fix: 'بديل' }],
      protocol: [{ id: 'ref', text: 'اذكر رقم القضية' }] });
    assert(md.includes('## الحكم: يوجد تعارض') && md.includes('| جملة أولى طويلة | **تعارض** |') && md.includes('اذكر رقم القضية'), md);
    assert(/## المصادر[\s\S]*نظام المرافعات/.test(md), 'sources at the end');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
