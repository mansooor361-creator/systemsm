'use strict';

/*
 * DaAIx — layered agent pipeline (v1.7.0)
 *
 *   DaAIx → Agent → Tools → Skills → Projects → Knowledge bases
 *
 * Each request is RESOLVED top-down: every layer narrows what the next one may do
 *   1. DaAIx     : base rules, work mode, memory, usage — the single entry point
 *   2. Agent     : who handles the request (role + the tools it is allowed to use)
 *   3. Tools     : the capabilities this agent may call (and that are enabled)
 *   4. Skills    : instructions pack; may only force tools the agent already allows
 *   5. Projects  : workspace instructions + the knowledge bases / documents in scope
 *   6. KBs       : the grounding layer — the only source of legal text
 *
 * …and EXECUTED bottom-up: the KB scope feeds the tools, the tools' output feeds the
 * agent, and DaAIx returns the answer with a trace of the chain that produced it.
 */

const L = (o) => (o ? (o[(typeof I18n !== 'undefined' && I18n.lang) || 'ar'] || o.ar || o.en || '') : '');
const toLatinDigits = (s) => String(s || '').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0));

const LAYERS = [
  { id: 'daaix', label: { ar: 'DaAIx', en: 'DaAIx' } },
  { id: 'agent', label: { ar: 'الوكيل', en: 'Agent' } },
  { id: 'tools', label: { ar: 'الأدوات', en: 'Tools' } },
  { id: 'skills', label: { ar: 'المهارة', en: 'Skill' } },
  { id: 'projects', label: { ar: 'المشروع', en: 'Project' } },
  { id: 'kbs', label: { ar: 'قواعد المعرفة', en: 'Knowledge bases' } }
];

/* ------------------------------------------------------------------ */
/* Layer 3 — Tools registry. Each tool reads ONLY the KB scope it gets. */
/* ------------------------------------------------------------------ */
const AGENT_TOOLS = [
  {
    id: 'kb_search', always: true,
    label: { ar: 'البحث في قواعد المعرفة', en: 'Knowledge-base search' },
    run(ctx) {
      const r = Retrieval.extractiveAnswer(ctx.query, { scopeDocIds: ctx.scope, topK: ctx.topK || 10 });
      return { passages: r.passages || [] };
    }
  },
  {
    /* v1.8.0 — Qdrant FINDS by meaning; the local KB PROVIDES the text. Hits with no local document are dropped. */
    id: 'semantic_search',
    label: { ar: 'البحث الدلالي (Qdrant)', en: 'Semantic search (Qdrant)' },
    when() { return DaAIx.semanticReady(); },
    async run(ctx) {
      const s = DaAIx.semanticSettings();
      const emb = await window.daaix.netPost(s.embedUrl, s.embedKey || '', { model: s.embedModel, input: ctx.query });
      const vector = emb && emb.data && emb.data[0] && emb.data[0].embedding;
      if (!Array.isArray(vector)) return { passages: [], errors: ['embeddings: ' + ((emb && emb.error) || 'no vector')] };
      const body = { vector, limit: 12, with_payload: true };
      if (ctx.scope) body.filter = { must: [{ key: 'doc_id', match: { any: [...ctx.scope] } }] };
      const url = String(s.qdrantUrl).replace(/\/+$/, '') + '/collections/' + encodeURIComponent(s.collection) + '/points/search';
      const res = await window.daaix.netPost(url, s.qdrantKey || '', body);
      if (!res || !Array.isArray(res.result)) return { passages: [], errors: ['qdrant: ' + ((res && (res.error || (res.status && res.status.error))) || 'no result')] };
      const out = [];
      res.result.forEach(h => {
        const pl = h.payload || {};
        const docId = pl.doc_id;
        if (!docId || (ctx.scope && !ctx.scope.has(docId))) return;
        const art = pl.article != null ? DaAIx.digits(pl.article) : null;
        const local = Retrieval.passages.find(p => p.docId === docId && (art ? p.kind === 'article' && DaAIx.digits(p.articleNum) === art : p.kind !== 'meta')) ||
          Retrieval.passages.find(p => p.docId === docId);
        if (!local || out.some(p => p === local)) return;
        out.push(local);
      });
      return { passages: out.slice(0, 6).map(p => Object.assign({}, p, { tool: 'semantic_search' })) };
    }
  },
  {
    id: 'article_lookup',
    label: { ar: 'جلب نص المادة', en: 'Article lookup' },
    trigger: /(?:المادة|مادة|المواد|article|art\.)\s*(?:رقم\s*)?\(?\s*[0-9٠-٩۰-۹]+/i,
    run(ctx) {
      const nums = [];
      const re = /(?:المادة|مادة|المواد|article|art\.)\s*(?:رقم\s*)?\(?\s*([0-9٠-٩۰-۹]+)/gi;
      let m;
      while ((m = re.exec(ctx.query))) nums.push(toLatinDigits(m[1]));
      const passages = Retrieval.passages.filter(p =>
        p.kind === 'article' && nums.includes(toLatinDigits(p.articleNum)) && (!ctx.scope || ctx.scope.has(p.docId)));
      return { passages: passages.map(p => Object.assign({}, p, { score: 1e6, tool: 'article_lookup' })) };
    }
  },
  {
    id: 'versions',
    label: { ar: 'سجل الإصدارات والتعديلات', en: 'Versions & amendments' },
    trigger: /تعديل|تعديلات|معدل|إصدار|اصدار|نسخة|ألغي|الغي|إلغاء|amend|version|repeal/i,
    run(ctx) { return { passages: DaAIx.passagesOfKind('version', ctx) }; }
  },
  {
    id: 'relations',
    label: { ar: 'الارتباطات بين الوثائق', en: 'Document relations' },
    trigger: /ارتباط|مرتبط|علاقة|يحيل|إحالة|اللائحة التنفيذية|relation|linked|implementing/i,
    run(ctx) { return { passages: DaAIx.passagesOfKind('relation', ctx) }; }
  },
  {
    id: 'rulings',
    label: { ar: 'الأحكام والمبادئ القضائية', en: 'Rulings & principles' },
    trigger: /حكم|أحكام|احكام|مبدأ|مبادئ|سابقة|قضائي|المحكمة|ruling|precedent|court|principle/i,
    run(ctx) {
      const ids = new Set();
      KB.index.forEach(e => {
        if ((e.doc.type === 'ruling' || e.doc.type === 'principle') && (!ctx.scope || ctx.scope.has(e.doc.id))) ids.add(e.doc.id);
      });
      if (!ids.size) return { passages: [] };
      return { passages: Retrieval.retrieve(ctx.query, { scopeDocIds: ids, topK: 4 }).map(p => Object.assign(p, { tool: 'rulings' })) };
    }
  },
  {
    id: 'calc_eos',
    label: { ar: 'حاسبة مكافأة نهاية الخدمة', en: 'End-of-service calculator' },
    trigger: /مكافأة\s*نهاية\s*الخدمة|مكافاة\s*نهاية\s*الخدمة|end[\s-]*of[\s-]*service/i,
    run(ctx) {
      const q = toLatinDigits(ctx.query).replace(/[,٬]/g, '');
      const sal = q.match(/(?:راتب|الراتب|أجر|الأجر|salary|wage)[^0-9]{0,20}([0-9]+(?:\.[0-9]+)?)/i);
      const yrs = q.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:سنة|سنوات|سنين|عام|أعوام|اعوام|years?)/i);
      if (!sal || !yrs || typeof Calc === 'undefined') return { passages: [] };
      const mode = /استقال|resign/i.test(q) ? 'resignation' : 'termination';
      const r = Calc.endOfService({ salary: +sal[1], years: +yrs[1], months: 0, mode });
      const ar = `ناتج أداة الحساب (تقديري): مكافأة نهاية الخدمة ≈ ${r.award.toLocaleString('en-US')} — راتب ${sal[1]}، خدمة ${yrs[1]} سنة، ${mode === 'resignation' ? 'استقالة' : 'إنهاء من صاحب العمل'}. ${r.basis}`;
      const en = `Calculator output (estimate): end-of-service award ≈ ${r.award.toLocaleString('en-US')} — salary ${sal[1]}, ${yrs[1]} years, ${mode}.`;
      return { notes: [I18n.lang === 'ar' ? ar : en] };
    }
  },
  {
    id: 'connectors',
    label: { ar: 'الموصلات الخارجية', en: 'External connectors' },
    when() {
      return ((typeof window !== 'undefined' && window.daaixSettings && window.daaixSettings.connectors) || [])
        .some(c => c.enabled !== false && c.url);
    },
    async run(ctx) {
      const external = [];
      const list = ((window.daaixSettings || {}).connectors || []).filter(c => c.enabled !== false && c.url);
      for (const c of list) {
        try {
          const res = await window.daaix.netPost(c.url, c.apiKey || '', { query: ctx.query });
          if (res && res.answer) external.push({ name: c.name || c.url, answer: String(res.answer) });
        } catch (e) { /* connector offline: skip */ }
      }
      return { external };
    }
  }
];

/* Which tools each agent is allowed to use (layer 2 → layer 3). */
const AGENT_TOOLSETS = {
  consultant: ['kb_search', 'semantic_search', 'article_lookup', 'versions', 'relations', 'rulings', 'calc_eos', 'connectors'],
  memo: ['kb_search', 'semantic_search', 'article_lookup', 'rulings', 'relations'],
  strategy: ['kb_search', 'semantic_search', 'article_lookup', 'rulings', 'relations', 'calc_eos'],
  contracts: ['kb_search', 'semantic_search', 'article_lookup', 'relations', 'connectors'],
  research: ['kb_search', 'semantic_search', 'article_lookup', 'versions', 'relations', 'rulings', 'connectors'],
  governance: ['kb_search', 'semantic_search', 'article_lookup', 'versions', 'relations']
};

/* Tools a built-in skill needs (layer 4 → layer 3). Custom skills may declare `tools`. */
const SKILL_TOOLS = {
  'x-search': ['connectors'],
  memo: ['article_lookup', 'rulings'],
  writing: ['article_lookup']
};

const DaAIx = {
  layers() { return LAYERS; },
  tools() { return AGENT_TOOLS; },
  tool(id) { return AGENT_TOOLS.find(t => t.id === id) || null; },

  settings() { return (typeof App !== 'undefined' && App.settings) || {}; },
  semanticSettings() { return this.settings().semantic || {}; },
  semanticReady() {
    const s = this.semanticSettings();
    return !!(s.enabled && s.qdrantUrl && s.collection && s.embedUrl && s.embedModel &&
      typeof window !== 'undefined' && window.daaix && window.daaix.netPost);
  },
  digits(v) { return toLatinDigits(v); },

  /* ============================ PLAN (top-down) ============================ */
  plan(req) {
    const r = req || {};
    const trace = {};

    /* 1 — DaAIx: entry point */
    trace.daaix = { mode: r.mode || Agents.mode || 'auto' };

    /* 2 — Agent: skill-bound agent > explicit choice > project default > first visible */
    const skillChip = (r.context || []).find(c => c.type === 'skill');
    const skill = skillChip ? Agents.skillById(skillChip.id) : null;
    const project = r.project !== undefined ? r.project : Agents.currentProject();
    const projectSkill = !skill && project && project.defaultSkill ? Agents.skillById(project.defaultSkill) : null;
    const activeSkill = skill || projectSkill;
    const visible = Agents.visible();
    const pick = (id) => visible.find(a => a.id === id) || null;
    const agent = (activeSkill && pick(activeSkill.agent)) || pick(r.agentId) ||
      (project && pick(project.agent)) || visible[0] || Agents.list()[0];
    trace.agent = { id: agent.id, label: L(agent.label), icon: agent.icon, via: activeSkill && activeSkill.agent === agent.id ? 'skill' : 'choice' };

    /* 3 — Tools: the agent's toolset, minus tools switched off in Settings › AI */
    const off = this.settings().agentToolsOff || {};
    const allowed = (agent.tools || AGENT_TOOLSETS[agent.id] || ['kb_search']).filter(id => this.tool(id) && !off[id]);
    if (!allowed.includes('kb_search')) allowed.unshift('kb_search');

    /* 4 — Skills: may only force tools that the agent already allows */
    const wanted = activeSkill ? (activeSkill.tools || SKILL_TOOLS[activeSkill.id] || []) : [];
    const forced = wanted.filter(id => allowed.includes(id));
    const blocked = wanted.filter(id => !allowed.includes(id));
    trace.skills = activeSkill
      ? { id: activeSkill.id, name: activeSkill.name, from: skill ? 'chip' : 'project', forced, blocked }
      : null;

    /* 5 — Projects: instructions + KB/document boundary */
    const pKbs = (project && project.kbIds) || [];
    const pDocs = (project && project.docIds) || [];
    trace.projects = project ? { name: project.name, kbIds: pKbs, docIds: pDocs } : null;

    /* 6 — Knowledge bases: project boundary ∩ #-chips */
    const scope = this.scope(pKbs, pDocs, r.context || []);
    trace.kbs = { ids: scope.kbIds, names: scope.kbIds.map(id => { const kb = KB.kbs.find(k => k.id === id); return kb ? L(kb.name) : id; }), docCount: scope.docIds ? scope.docIds.size : KB.index.length, empty: scope.empty, outside: scope.outside };

    /* choose which allowed tools actually run for this message */
    const msg = String(r.message || '');
    const active = allowed.filter(id => {
      const t = this.tool(id);
      if (t.always || forced.includes(id)) return true;
      if (t.when && !t.trigger) return t.when();
      return t.trigger ? t.trigger.test(msg) && (!t.when || t.when()) : false;
    });
    trace.tools = { allowed, active: active.map(id => ({ id, label: L(this.tool(id).label) })) };

    return { message: msg, agent, skill: activeSkill, project, scope: scope.docIds, scopeEmpty: scope.empty, tools: active, trace };
  },

  /* Project boundary first, then #-chips narrow inside it. */
  scope(projectKbIds, projectDocIds, context) {
    let bound = null;
    if (projectKbIds.length || projectDocIds.length) {
      bound = new Set(projectDocIds);
      KB.index.forEach(e => { if (projectKbIds.includes(e.kbId)) bound.add(e.doc.id); });
    }
    let chips = null;
    context.forEach(c => {
      if (c.type !== 'doc' && c.type !== 'kb') return;
      chips = chips || new Set();
      if (c.type === 'doc') Retrieval.scopeDocIds(c.id, 1).forEach(id => chips.add(id));
      else KB.index.forEach(e => { if (e.kbId === c.id) chips.add(e.doc.id); });
    });
    let ids = bound;
    let outside = false;
    if (chips) {
      if (bound) {
        ids = new Set([...chips].filter(id => bound.has(id)));
        outside = ids.size < chips.size;
      } else ids = chips;
    }
    const kbIds = [];
    KB.index.forEach(e => { if ((!ids || ids.has(e.doc.id)) && !kbIds.includes(e.kbId)) kbIds.push(e.kbId); });
    return { docIds: ids, kbIds, empty: !!ids && ids.size === 0, outside };
  },

  passagesOfKind(kind, ctx) {
    const top = new Set((ctx.found || []).map(p => p.docId));
    if (!top.size) Retrieval.retrieve(ctx.query, { scopeDocIds: ctx.scope, topK: 3 }).forEach(p => top.add(p.docId));
    return Retrieval.passages
      .filter(p => p.kind === kind && top.has(p.docId) && (!ctx.scope || ctx.scope.has(p.docId)))
      .slice(0, 6)
      .map(p => Object.assign({}, p, { tool: kind === 'version' ? 'versions' : 'relations' }));
  },

  /* ========================== EXECUTE (bottom-up) ========================== */
  async execute(plan, emit) {
    emit = emit || (() => {});
    /* 6 → 3: tools read the KB scope */
    const passages = [];
    const notes = [];
    let external = [];
    const errors = [];
    const seen = new Set();
    const push = (p) => {
      const key = p.docId + '|' + (p.articleNum || '') + '|' + p.kind;
      if (seen.has(key)) return;
      seen.add(key);
      passages.push(p);
    };
    if (plan.scopeEmpty) emit({ id: 'scope', icon: 'scope', label: this.stepText('scope'), status: 'warn' });
    if (!plan.scopeEmpty) {
      const first = ['article_lookup', 'semantic_search', 'kb_search'];
      const order = first.concat(plan.tools.filter(id => !first.includes(id)));
      for (const id of order) {
        if (!plan.tools.includes(id)) continue;
        const t = this.tool(id);
        const step = { id: 'tool-' + id, icon: TOOL_ICON[id] || 'search', label: L(t.label), status: 'running' };
        emit(step);
        let out;
        try { out = await t.run({ query: plan.message, scope: plan.scope, found: passages.slice(), topK: 10 }); }
        catch (e) { out = { errors: [id + ': ' + (e.message || e)] }; }
        (out.errors || []).forEach(e => errors.push(e));
        emit(Object.assign(step, this.stepResult(id, out)));
        (out.passages || []).forEach(push);
        (out.notes || []).forEach(n => notes.push(n));
        if (out.external) external = external.concat(out.external);
      }
    }
    const kbRes = {
      passages: passages.slice(0, 14),
      citations: passages.slice(0, 14).map(p => ({ docId: p.docId, docTitle: p.docTitle, articleNum: p.articleNum }))
    };
    return { kbRes, notes, external, errors };
  },

  /* what a finished tool step shows: documents searched, articles fetched, counts */
  stepResult(id, out) {
    if ((out.errors || []).length) return { status: 'warn', detail: this.stepText('toolFail') };
    const ps = out.passages || [];
    if (id === 'article_lookup') {
      const items = ps.map(p => ({ title: p.docTitle + ' \u2014 ' + (I18n.lang === 'ar' ? 'م ' : 'art. ') + p.articleNum, docId: p.docId }));
      return { status: 'done', detail: items.length ? '' : this.stepText('none'), items };
    }
    if (id === 'calc_eos') return { status: 'done', detail: (out.notes || []).length ? (I18n.lang === 'ar' ? 'نتيجة تقديرية' : 'estimate') : this.stepText('none') };
    if (id === 'connectors') return { status: 'done', detail: (out.external || []).length ? String(out.external.length) : this.stepText('none'), items: (out.external || []).map(e => ({ title: e.name })) };
    const items = AgentSteps.docItems(ps);
    return { status: 'done', detail: items.length ? this.stepText('docs', items.length) : this.stepText('none'), items };
  },

  /* full system prompt, one block per layer */
  systemPrompt(plan) {
    const ar = I18n.lang === 'ar';
    const parts = [Agents.baseInstructions()];
    parts.push((ar ? 'الوكيل: ' : 'Agent: ') + L(plan.agent.label) + ' — ' + L(plan.agent.desc));
    if (plan.tools.length) parts.push((ar ? 'الأدوات التي نُفِّذت لك: ' : 'Tools run for you: ') + plan.tools.map(id => L(this.tool(id).label)).join('، '));
    if (plan.skill && plan.skill.instructions) parts.push((ar ? 'المهارة (' : 'Skill (') + plan.skill.name + '):\n' + plan.skill.instructions);
    if (plan.project && plan.project.instructions) parts.push((ar ? 'تعليمات المشروع (' : 'Project instructions (') + plan.project.name + '):\n' + plan.project.instructions);
    const names = plan.trace.kbs.names;
    if (names.length) parts.push((ar ? 'نطاق قواعد المعرفة: ' : 'Knowledge-base scope: ') + names.join('، '));
    parts.push('STRICT RULES: Use ONLY the provided knowledge-base passages, tool results and external sources. Never invent laws, articles, numbers or dates. Cite passages inline with [n]. When the user asks about a specific text or searches for it, quote the matching passage VERBATIM from the context. Tool results are estimates: label them as such. Answer concisely and directly — no rigid section templates. If the context does not contain the answer, reply exactly with the refusal sentence you are given below.');
    parts.push(ar ? 'أجب بالعربية الفصحى بصيغة Markdown.' : 'Answer in English in Markdown.');
    parts.push('REFUSAL SENTENCE: ' + I18n.t('chatNoAnswer'));
    return parts.join('\n\n');
  },

  /* Single entry point: plan → execute → compose. onStep(step) reports live work steps. */
  async run(req, onStep) {
    const t0 = Date.now();
    const emit = (st) => { try { if (onStep) onStep(Object.assign({}, st)); } catch (e) { /* UI must not break the run */ } };
    const plan = this.plan(req);
    /* routing = the layer chain in one step: DaAIx → agent → skill → project → KBs */
    const tr = plan.trace;
    emit({ id: 'route', icon: 'route', label: this.stepText('route'), detail: tr.agent.label, status: 'done',
      items: [{ title: tr.skills ? '@' + tr.skills.name : this.stepText('noSkill') },
        { title: tr.projects ? tr.projects.name : this.stepText('noProject') }]
        .concat(tr.kbs.names.length ? tr.kbs.names.map(n => ({ title: '#' + n })) : [{ title: this.stepText('allKbs') }]) });
    const { kbRes, notes, external, errors } = await this.execute(plan, emit);
    let llm = Agents.activeLlm();
    if (plan.skill && plan.skill.model) llm = Object.assign({}, llm, { model: plan.skill.model });
    const brief = plan.skill && plan.skill.automation ? plan.skill.automation + '\n\n' + plan.message : plan.message;

    if (!plan.scopeEmpty) {
      const docs = new Set((kbRes.passages || []).map(p => p.docId)).size;
      emit({ id: 'analyze', icon: 'brain', label: this.stepText('analyze'), detail: this.stepText('analyzeDetail', (kbRes.passages || []).length, this.stepText('docs', docs)), status: 'done' });
      if (plan.skill) emit({ id: 'skill', icon: 'edit', label: this.stepText('skill'), detail: plan.skill.name, status: 'done' });
    }
    const useLlm = !plan.scopeEmpty && llm.apiKey && llm.baseUrl;
    const write = { id: 'write', icon: 'write', label: this.stepText('write'), detail: useLlm ? (llm.model || '') : this.stepText('writeExtract'), status: 'running' };
    if (!plan.scopeEmpty) emit(write);

    let result;
    if (plan.scopeEmpty) {
      result = { markdown: '> [!WARNING]\n> ' + (I18n.lang === 'ar' ? 'المصادر المختارة خارج نطاق قواعد المعرفة في هذا المشروع.' : 'The selected sources are outside this project\u2019s knowledge-base scope.'), citations: [], mode: 'scope' };
    } else if (useLlm) {
      result = await Agents.llmRun(plan.agent, { message: brief }, brief, kbRes, external, { llm, system: this.systemPrompt(plan), notes, history: req.history });
    } else {
      result = Agents.extractiveRun(plan.agent, { message: brief }, kbRes, external, notes);
    }
    if (!plan.scopeEmpty) {
      if (result.mode === 'extractive-fallback') emit(Object.assign(write, { status: 'warn', detail: this.stepText('writeFallback') }));
      else emit(Object.assign(write, { status: 'done' }));
    }
    const ms = Date.now() - t0;
    emit({ id: 'done', icon: 'check', label: this.stepText('done'), status: 'done' });
    result.trace = plan.trace;
    if (errors.length) result.trace.toolErrors = errors;
    result.agentId = plan.agent.id;
    result.sources = [...new Set((kbRes.citations || []).map(c => c.docTitle))];
    result.ms = ms;
    return result;
  },

  /* breadcrumb element: DaAIx › Agent › Tools › Skill › Project › KBs */
  traceElement(trace) {
    const ar = I18n.lang === 'ar';
    const bar = document.createElement('div');
    bar.className = 'layer-trace';
    const step = (layer, text, title) => {
      const s = document.createElement('span');
      s.className = 'lt-step lt-' + layer;
      s.setAttribute('data-layer', layer);
      const def = LAYERS.find(x => x.id === layer);
      s.innerHTML = '<b></b> ';
      s.querySelector('b').textContent = L(def.label);
      s.appendChild(document.createTextNode(text));
      if (title) s.title = title;
      if (bar.children.length) {
        const sep = document.createElement('span');
        sep.className = 'lt-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = ar ? '\u2190' : '\u2192';
        bar.appendChild(sep);
      }
      bar.appendChild(s);
    };
    step('daaix', '');
    step('agent', trace.agent.label);
    step('tools', trace.tools.active.map(t => t.label).join('، ') || '—', (ar ? 'المسموح: ' : 'Allowed: ') + trace.tools.allowed.join(', '));
    step('skills', trace.skills ? trace.skills.name : '—', trace.skills && trace.skills.blocked.length ? (ar ? 'أدوات غير مسموحة لهذا الوكيل: ' : 'Tools not allowed for this agent: ') + trace.skills.blocked.join(', ') : '');
    step('projects', trace.projects ? trace.projects.name : '—');
    step('kbs', trace.kbs.names.join('، ') || '—', trace.kbs.docCount + (ar ? ' وثيقة في النطاق' : ' documents in scope'));
    return bar;
  }
};

/* ------------------------------------------------------------------ */
/* v1.9.0 — live work steps under each request (Agent Client style)    */
/* ------------------------------------------------------------------ */
const STEP_ICONS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  semantic: '<circle cx="10" cy="11" r="6"/><path d="M18.5 19.5l-4-4"/><path d="M19 3v4M17 5h4"/>',
  article: '<path d="M6 3h8.5L19 7.5V21H6z"/><path d="M14 3v5h5"/><path d="M9 12h7M9 16h7"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.2l3 1.8"/>',
  link: '<path d="M10 13.5a4 4 0 0 0 5.7.3l2.8-2.8a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10.5a4 4 0 0 0-5.7-.3l-2.8 2.8a4 4 0 0 0 5.7 5.7l1-1"/>',
  scale: '<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-2.5 5.5a2.6 2.6 0 0 0 5 0z"/><path d="M19 7l-2.5 5.5a2.6 2.6 0 0 0 5 0z"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7.5h7"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>',
  plug: '<path d="M9 3v5M15 3v5"/><path d="M6.5 8h11v3a5.5 5.5 0 0 1-11 0z"/><path d="M12 16.5V21"/>',
  brain: '<path d="M12 5.5a3 3 0 0 0-5.6-1.4A3 3 0 0 0 4 8.2a3.2 3.2 0 0 0 .2 5 3 3 0 0 0 3 4.6A3 3 0 0 0 12 19z"/><path d="M12 5.5a3 3 0 0 1 5.6-1.4A3 3 0 0 1 20 8.2a3.2 3.2 0 0 1-.2 5 3 3 0 0 1-3 4.6A3 3 0 0 1 12 19z"/><path d="M12 5.5V19"/>',
  edit: '<path d="M12 4.5H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 19.5h12a1.5 1.5 0 0 0 1.5-1.5v-6"/><path d="M17.5 3.5l3 3-8.5 8.5H9v-3z"/>',
  write: '<path d="M4 20h4.5L19.5 9a2.1 2.1 0 0 0-3-3L5.5 17z"/><path d="M14.5 7.5l3 3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19.5 7"/>',
  warn: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5h.01"/>',
  route: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  scope: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9l6 6M15 9l-6 6"/>'
};
const TOOL_ICON = { kb_search: 'search', semantic_search: 'semantic', article_lookup: 'article', versions: 'history', relations: 'link', rulings: 'scale', calc_eos: 'calc', connectors: 'plug' };

const AgentSteps = {
  svg(name) {
    return `<svg class="as-svg" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${STEP_ICONS[name] || STEP_ICONS.check}</svg>`;
  },
  esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },

  /* container placed directly under the request */
  create() {
    const el = document.createElement('div');
    el.className = 'agent-steps running';
    el.innerHTML = `<button type="button" class="as-head" aria-expanded="true"><span class="as-head-label"></span><span class="as-head-meta"></span><span class="as-chev" aria-hidden="true">⌄</span></button><ol class="as-list"></ol>`;
    el.querySelector('.as-head-label').textContent = I18n.lang === 'ar' ? 'خطوات العمل' : 'Steps';
    el.querySelector('.as-head').onclick = () => {
      const open = el.classList.toggle('collapsed');
      el.querySelector('.as-head').setAttribute('aria-expanded', open ? 'false' : 'true');
    };
    el._steps = [];
    return el;
  },

  /* add or update one step: { id, icon, label, detail, status: running|done|warn, items:[{title, docId}] } */
  update(el, step) {
    if (!el) return;
    const list = el.querySelector('.as-list');
    let row = list.querySelector(`[data-step="${CSS && CSS.escape ? CSS.escape(step.id) : step.id}"]`);
    if (!row) {
      row = document.createElement('li');
      row.className = 'as-step';
      row.setAttribute('data-step', step.id);
      row.style.animationDelay = Math.min(list.children.length, 8) * 70 + 'ms';
      list.appendChild(row);
    }
    row.className = 'as-step ' + (step.status || 'done');
    const items = (step.items || []).slice(0, 8);
    const more = (step.items || []).length - items.length;
    row.innerHTML =
      `<span class="as-ico">${this.svg(step.status === 'warn' ? 'warn' : step.icon)}</span>` +
      `<div class="as-body"><span class="as-label">${this.esc(step.label)}</span>` +
      (step.detail ? `<span class="as-detail">${this.esc(step.detail)}</span>` : '') +
      (items.length ? `<div class="as-items">${items.map(it => `<button type="button" class="as-item"${it.docId ? ` data-doc="${this.esc(it.docId)}"` : ''} title="${this.esc(it.title)}">${this.esc(it.title)}</button>`).join('')}${more > 0 ? `<span class="as-more">+${more}</span>` : ''}</div>` : '') +
      `</div>`;
    row.querySelectorAll('.as-item[data-doc]').forEach(b => {
      b.onclick = () => { if (typeof App !== 'undefined' && App.openDocument) App.openDocument(b.getAttribute('data-doc')); };
    });
    const i = el._steps.findIndex(s => s.id === step.id);
    if (i >= 0) el._steps[i] = step; else el._steps.push(step);
    const n = el._steps.filter(s => s.id !== 'done').length;
    el.querySelector('.as-head-meta').textContent = n ? '· ' + n : '';
  },

  finish(el, ms) {
    if (!el) return;
    el.classList.remove('running');
    const secs = ms < 100 ? '<0.1' : (ms / 1000).toFixed(1);
    el.querySelector('.as-head-meta').textContent = '· ' + el._steps.filter(s => s.id !== 'done').length + ' · ' + secs + (I18n.lang === 'ar' ? ' ث' : 's');
  },

  /* rebuild a finished block from a saved log entry */
  fromLog(steps, ms) {
    const el = this.create();
    (steps || []).forEach(s => this.update(el, s));
    el.querySelectorAll('.as-step').forEach(r => { r.style.animation = 'none'; });
    this.finish(el, ms || 0);
    return el;
  },

  docItems(passages) {
    const seen = new Set();
    const out = [];
    (passages || []).forEach(p => {
      if (!p || seen.has(p.docId)) return;
      seen.add(p.docId);
      out.push({ title: p.docTitle || p.docId, docId: p.docId });
    });
    return out;
  }
};

/* step labels/details in the UI language */
DaAIx.stepText = function (key, n, m) {
  const ar = I18n.lang === 'ar';
  const T = {
    docs: ar ? `${n} ${n === 1 ? 'وثيقة' : n === 2 ? 'وثيقتان' : n <= 10 ? 'وثائق' : 'وثيقة'}` : `${n} document${n === 1 ? '' : 's'}`,
    none: ar ? 'لا نتائج' : 'no results',
    analyze: ar ? 'تحليل المصادر' : 'Analyzing sources',
    analyzeDetail: ar ? `${n === 1 ? 'مقطع واحد' : n === 2 ? 'مقطعان' : n <= 10 ? n + ' مقاطع' : n + ' مقطعاً'} من ${m}` : `${n} passages from ${m}`,
    skill: ar ? 'تطبيق المهارة' : 'Applying skill',
    write: ar ? 'كتابة الإجابة' : 'Writing the answer',
    writeExtract: ar ? 'اقتباس حرفي من المصادر' : 'verbatim from sources',
    writeFallback: ar ? 'تعذّر الاتصال بالنموذج — اقتباس من المصادر' : 'model unreachable — quoted from sources',
    done: ar ? 'اكتمل' : 'Done',
    route: ar ? 'التوجيه' : 'Routing',
    noSkill: ar ? 'بلا مهارة' : 'no skill',
    noProject: ar ? 'بلا مشروع' : 'no project',
    allKbs: ar ? 'كل قواعد المعرفة' : 'all knowledge bases',
    scope: ar ? 'خارج نطاق المشروع' : 'Outside the project scope',
    toolFail: ar ? 'تعذّر — استمر العمل بدونها' : 'failed — continued without it'
  };
  return T[key];
};
