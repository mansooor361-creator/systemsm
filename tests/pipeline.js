'use strict';

/* v1.7.0 — DaAIx → Agent → Tools → Skills → Projects → Knowledge bases */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
const pending = [];
const test = (name, fn) => {
  pending.push(async () => {
    try { await fn(); passed++; console.log('  ✓', name); }
    catch (e) { failed++; console.error('  ✗', name, '\n   ', e.message); }
  });
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

const ctx = {
  console,
  window: {},
  document: { querySelectorAll: () => [], getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, setAttribute() {} }) },
  navigator: {},
  fetch: async () => { throw new Error('offline'); },
  setTimeout, clearTimeout
};
vm.createContext(ctx);
const EXPORTS = {
  'i18n.js': 'globalThis.I18n=I18n;',
  'kb.js': 'globalThis.KB=KB;',
  'retrieval.js': 'globalThis.Retrieval=Retrieval;',
  'calculators.js': 'globalThis.Calc=Calc;',
  'agents.js': 'globalThis.Agents=Agents;globalThis.AGENTS=AGENTS;',
  'pipeline.js': 'globalThis.DaAIx=DaAIx;globalThis.AGENT_TOOLSETS=AGENT_TOOLSETS;globalThis.AgentSteps=AgentSteps;globalThis.Usage=Usage;'
};
Object.keys(EXPORTS).forEach(f => {
  vm.runInContext(fs.readFileSync(path.join(root, 'renderer', 'js', f), 'utf8') + '\n;' + EXPORTS[f], ctx, { filename: f });
});
vm.runInContext('globalThis.App = { toast(){}, settings: {} }; globalThis.esc = s => String(s);', ctx);

const { KB, Retrieval, Agents, DaAIx, AGENT_TOOLSETS } = ctx;
KB.load(JSON.parse(fs.readFileSync(path.join(root, 'renderer', 'data', 'kb-sample.json'), 'utf8')));
Retrieval.build();
const reset = () => { ctx.App.settings = {}; Agents.project = null; Agents.mode = 'auto'; ctx.window.daaixSettings = {}; ctx.fetch = async () => { throw new Error('offline'); }; };

console.log('\n— Layer order —');
test('exactly six layers in order: DaAIx → Agent → Tools → Skills → Projects → KBs', () => {
  const ids = DaAIx.layers().map(l => l.id);
  assert(ids.join('>') === 'daaix>agent>tools>skills>projects>kbs', ids.join('>'));
});
test('every agent has a toolset and every toolset includes kb_search', () => {
  Agents.list().forEach(a => {
    const ts = AGENT_TOOLSETS[a.id];
    assert(ts && ts.includes('kb_search'), a.id);
    ts.forEach(id => assert(DaAIx.tool(id), 'unknown tool ' + id));
  });
});

console.log('\n— Agent + Tools —');
test('plan: default agent, kb_search always active, trace covers all layers', () => {
  reset();
  const plan = DaAIx.plan({ message: 'نظام العمل', agentId: 'consultant', context: [] });
  assert(plan.agent.id === 'consultant');
  assert(plan.tools[0] === 'kb_search' || plan.tools.includes('kb_search'));
  ['daaix', 'agent', 'tools', 'kbs'].forEach(k => assert(plan.trace[k], 'trace.' + k));
  assert(plan.trace.skills === null && plan.trace.projects === null);
});
test('tools are triggered by the message and limited to the agent toolset', () => {
  reset();
  const msg = 'ما الأحكام القضائية المرتبطة بالمادة 74 وما تعديلاتها؟';
  const c = DaAIx.plan({ message: msg, agentId: 'consultant', context: [] }).tools;
  ['article_lookup', 'rulings', 'versions', 'relations'].forEach(id => assert(c.includes(id), 'consultant ' + id));
  const g = DaAIx.plan({ message: msg, agentId: 'governance', context: [] }).tools;
  assert(!g.includes('rulings'), 'governance has no rulings tool');
});
test('a tool switched off in Settings is removed for every agent (kb_search cannot be removed)', () => {
  reset();
  ctx.App.settings = { agentToolsOff: { article_lookup: true, kb_search: true } };
  const plan = DaAIx.plan({ message: 'المادة 74', agentId: 'consultant', context: [] });
  assert(!plan.trace.tools.allowed.includes('article_lookup'));
  assert(plan.trace.tools.allowed.includes('kb_search'));
  reset();
});
test('article_lookup puts the exact article first (Arabic-Indic digits too)', async () => {
  reset();
  const plan = DaAIx.plan({ message: 'ما نص المادة ٧٤؟', agentId: 'consultant', context: [] });
  const { kbRes } = await DaAIx.execute(plan);
  assert(kbRes.passages[0].articleNum === '74' && kbRes.passages[0].docId === 'sa-labor-law', JSON.stringify(kbRes.passages[0]));
});
test('calc_eos computes from salary + years and labels the result as an estimate', async () => {
  reset();
  const plan = DaAIx.plan({ message: 'كم مكافأة نهاية الخدمة براتب 10000 بعد 8 سنوات؟', agentId: 'consultant', context: [] });
  assert(plan.tools.includes('calc_eos'));
  const { notes } = await DaAIx.execute(plan);
  assert(notes.length === 1 && notes[0].includes('55,000') && notes[0].includes('تقديري'), notes[0]);
});

console.log('\n— Skills —');
test('skill chip routes to the skill agent and forces its tools', () => {
  reset();
  const plan = DaAIx.plan({ message: 'نظام العمل', agentId: 'consultant', context: [{ type: 'skill', id: 'memo' }] });
  assert(plan.agent.id === 'memo', plan.agent.id);
  assert(plan.trace.agent.via === 'skill');
  assert(plan.tools.includes('article_lookup') && plan.tools.includes('rulings'), 'memo skill forces its tools');
});
test('a skill cannot use a tool its agent does not allow', () => {
  reset();
  ctx.App.settings = { customSkills: [{ id: 'sk-calc', name: 'Calc', agent: 'memo', tools: ['calc_eos', 'rulings'], instructions: 'x' }] };
  const plan = DaAIx.plan({ message: 'نظام', agentId: 'memo', context: [{ type: 'skill', id: 'sk-calc' }] });
  assert(plan.trace.skills.blocked.includes('calc_eos'), 'calc_eos blocked for memo');
  assert(!plan.tools.includes('calc_eos'));
  assert(plan.tools.includes('rulings'));
  reset();
});

test('custom skill keeps its automation field all the way to the agent brief', async () => {
  reset();
  let body = null;
  ctx.fetch = async (url, init) => { body = JSON.parse(init.body); return { ok: true, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) }; };
  ctx.window.daaixSettings = { activeProvider: 'openai', providers: [{ id: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'gpt-4o-mini' }] };
  ctx.App.settings = { customSkills: [{ id: 'sk-a', name: 'Auto', agent: 'research', automation: 'AUTO-STEP', instructions: 'i' }] };
  await DaAIx.run({ message: 'نظام العمل', agentId: 'research', context: [{ type: 'skill', id: 'sk-a' }] });
  assert(body.messages[body.messages.length - 1].content.includes('AUTO-STEP'), 'automation reaches the brief');
  reset();
});

console.log('\n— Projects + Knowledge bases —');
test('project KB boundary limits retrieval to its knowledge bases', async () => {
  reset();
  ctx.App.settings = { assistantProjects: [{ name: 'Fiqh', instructions: 'p', kbIds: ['kb-fiqh'], docIds: [] }] };
  Agents.project = 'Fiqh';
  const plan = DaAIx.plan({ message: 'مكافأة نهاية الخدمة نظام العمل الغرر', agentId: 'consultant', context: [] });
  assert(plan.trace.projects.name === 'Fiqh');
  assert(plan.trace.kbs.ids.length === 1 && plan.trace.kbs.ids[0] === 'kb-fiqh');
  const { kbRes } = await DaAIx.execute(plan);
  assert(kbRes.passages.every(p => p.kbId === 'kb-fiqh'), 'no passages from outside the project');
  reset();
});
test('#-chip outside the project boundary yields an explicit scope warning, nothing invented', async () => {
  reset();
  ctx.App.settings = { assistantProjects: [{ name: 'Fiqh', kbIds: ['kb-fiqh'], docIds: [] }] };
  Agents.project = 'Fiqh';
  const r = await DaAIx.run({ message: 'نظام العمل', agentId: 'consultant', context: [{ type: 'kb', id: 'kb-sa-legal' }] });
  assert(r.mode === 'scope' && r.markdown.includes('[!WARNING]'));
  assert(r.trace.kbs.outside === true);
  reset();
});
test('project default skill and default agent apply when no chip is chosen', () => {
  reset();
  ctx.App.settings = { assistantProjects: [{ name: 'Memos', kbIds: [], defaultSkill: 'memo', agent: 'strategy' }] };
  Agents.project = 'Memos';
  const plan = DaAIx.plan({ message: 'x', agentId: 'consultant', context: [] });
  assert(plan.skill && plan.skill.id === 'memo' && plan.trace.skills.from === 'project');
  assert(plan.agent.id === 'memo', 'skill-bound agent wins over project agent');
  reset();
});
test('saveProject stores the KB scope, default skill and agent', async () => {
  reset();
  ctx.window.daaix = { settingsSet: async () => {}, projectsSave: async (n, md) => { ctx.__md = md; } };
  const p = await Agents.saveProject('P1', '', 'instr', { kbIds: ['kb-sa-legal'], defaultSkill: 'writing', agent: 'contracts' });
  assert(p.kbIds[0] === 'kb-sa-legal' && p.defaultSkill === 'writing' && p.agent === 'contracts');
  assert(ctx.__md.includes('قواعد المعرفة') && ctx.__md.includes('سعودي'), 'project.md lists its KBs');
  ctx.window.daaix = undefined;
  reset();
});

console.log('\n— DaAIx (end to end) —');
test('extractive run returns markdown + sources + full trace', async () => {
  reset();
  const r = await DaAIx.run({ message: 'مكافأة نهاية الخدمة براتب 5000 لمدة 3 سنوات', agentId: 'consultant', context: [] });
  assert(r.markdown.includes('[!NOTE]'), 'tool note rendered');
  assert(r.sources.length >= 1 && r.trace.agent.id === 'consultant');
});
test('LLM call uses the ACTIVE provider, the skill model, and a prompt with every layer', async () => {
  reset();
  let call = null;
  ctx.fetch = async (url, init) => { call = { url, body: JSON.parse(init.body) }; return { ok: true, json: async () => ({ choices: [{ message: { content: 'ok [1]' } }] }) }; };
  ctx.window.daaixSettings = { activeProvider: 'deepseek', providers: [{ id: 'deepseek', baseUrl: 'https://api.deepseek.com/v1', apiKey: 'k', model: 'deepseek-chat', enabled: true }], llm: { baseUrl: 'https://wrong.example', apiKey: 'z' } };
  ctx.App.settings = {
    customSkills: [{ id: 'sk-m', name: 'MemoPro', agent: 'memo', model: 'deepseek-reasoner', instructions: 'SKILL-INSTR' }],
    assistantProjects: [{ name: 'Case', instructions: 'PROJECT-INSTR', kbIds: ['kb-sa-legal'] }]
  };
  Agents.project = 'Case';
  const r = await DaAIx.run({ message: 'المادة 74 من نظام العمل', agentId: 'consultant', context: [{ type: 'skill', id: 'sk-m' }] });
  assert(r.mode === 'llm', r.mode);
  assert(call.url.startsWith('https://api.deepseek.com/v1'), 'active provider used, not legacy llm: ' + call.url);
  assert(call.body.model === 'deepseek-reasoner', 'skill model override');
  const sys = call.body.messages[0].content;
  ['SKILL-INSTR', 'PROJECT-INSTR', 'صياغة المذكرات', 'REFUSAL SENTENCE'].forEach(t => assert(sys.includes(t), 'system has ' + t));
  assert(sys.includes('قانون وتشريعات'), 'KB scope named in prompt');
  reset();
});

console.log('\n\u2014 v1.9.0 work steps + usage levels \u2014');
test('steps are emitted in order: tools (running → done) → analyze → write → done', async () => {
  reset();
  const seen = [];
  await DaAIx.run({ message: 'ما نص المادة 74 من نظام العمل؟', agentId: 'consultant', context: [] }, (st) => seen.push(st.id + ':' + st.status));
  const ids = seen.map(x => x.split(':')[0]);
  const at = (id) => ids.indexOf(id);
  assert(seen[0] === 'route:done', 'routing step first: ' + seen[0]);
  assert(seen[1] === 'tool-article_lookup:running' && seen[2] === 'tool-article_lookup:done', seen.slice(0, 4).join());
  assert(at('tool-kb_search') > at('tool-article_lookup'), 'search after article lookup');
  assert(at('analyze') > ids.lastIndexOf('tool-kb_search') && at('write') > at('analyze') && ids[ids.length - 1] === 'done', ids.join());
  assert(seen.includes('write:running') && seen.includes('write:done'));
});
test('search step lists the documents it searched; article step names the article', async () => {
  reset();
  const steps = {};
  await DaAIx.run({ message: 'ما نص المادة 74 من نظام العمل؟', agentId: 'consultant', context: [] }, (st) => { steps[st.id] = st; });
  const search = steps['tool-kb_search'];
  assert(search.icon === 'search' && search.items.length >= 1 && search.items[0].docId, JSON.stringify(search));
  assert(/وثيق|وثائق/.test(search.detail), search.detail);
  assert(steps['tool-article_lookup'].items[0].title.includes('م 74'), steps['tool-article_lookup'].items[0].title);
  assert(steps.analyze.icon === 'brain' && steps.write.icon === 'write');
});
test('skill adds an edit step; failed model call marks write as warn', async () => {
  reset();
  ctx.window.daaixSettings = { activeProvider: 'openai', providers: [{ id: 'openai', baseUrl: 'https://x/v1', apiKey: 'k', model: 'm' }] };
  const steps = {};
  await DaAIx.run({ message: 'نظام العمل', agentId: 'consultant', context: [{ type: 'skill', id: 'memo' }] }, (st) => { steps[st.id] = st; });
  assert(steps.skill && steps.skill.icon === 'edit');
  assert(steps.write.status === 'warn', 'offline fetch → fallback warn');
  reset();
});
test('outside-scope request shows a scope warning step, no write step', async () => {
  reset();
  ctx.App.settings = { assistantProjects: [{ name: 'F', kbIds: ['kb-fiqh'] }] };
  Agents.project = 'F';
  const ids = [];
  await DaAIx.run({ message: 'x', agentId: 'consultant', context: [{ type: 'kb', id: 'kb-sa-legal' }] }, (st) => ids.push(st.id));
  assert(ids[0] === 'route' && ids[1] === 'scope' && !ids.includes('write'), ids.join());
  reset();
});
test('usage levels: >15% normal, ≤15% yellow, ≤10% orange, ≤2% red', () => {
  const U = ctx.Usage;
  const cases = [[16, ''], [15, 'low'], [10.5, 'low'], [10, 'warn'], [2.5, 'warn'], [2, 'crit'], [0, 'crit']];
  cases.forEach(([p, want]) => assert(U.levelFor(p) === want, p + ' → ' + U.levelFor(p)));
});
test('Arabic counting in the analyze step (مقطعان / 4 مقاطع / 12 مقطعاً)', () => {
  assert(DaAIx.stepText('analyzeDetail', 2, 'x').startsWith('مقطعان'));
  assert(DaAIx.stepText('analyzeDetail', 4, 'x').startsWith('4 مقاطع'));
  assert(DaAIx.stepText('analyzeDetail', 12, 'x').startsWith('12 مقطعاً'));
});
test('usage ring arc is proportional and clamped', () => {
  const U = ctx.Usage;
  const arc = (pct) => +U.ring(pct, 54, 5).match(/stroke-dasharray="([\d.]+)/)[1];
  const c = 2 * Math.PI * 24.5;
  assert(Math.abs(arc(50) - c / 2) < 0.05 && arc(150) <= c + 0.01 && arc(-5) === 0);
});

(async () => {
  for (const fn of pending) await fn();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
