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
  async execute(plan) {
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
    if (!plan.scopeEmpty) {
      const first = ['article_lookup', 'semantic_search', 'kb_search'];
      const order = first.concat(plan.tools.filter(id => !first.includes(id)));
      for (const id of order) {
        if (!plan.tools.includes(id)) continue;
        let out;
        try { out = await this.tool(id).run({ query: plan.message, scope: plan.scope, found: passages.slice(), topK: 10 }); }
        catch (e) { out = { errors: [id + ': ' + (e.message || e)] }; }
        (out.errors || []).forEach(e => errors.push(e));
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

  /* Single entry point: plan → execute → compose. */
  async run(req) {
    const plan = this.plan(req);
    const { kbRes, notes, external, errors } = await this.execute(plan);
    let llm = Agents.activeLlm();
    if (plan.skill && plan.skill.model) llm = Object.assign({}, llm, { model: plan.skill.model });
    const brief = plan.skill && plan.skill.automation ? plan.skill.automation + '\n\n' + plan.message : plan.message;
    let result;
    if (plan.scopeEmpty) {
      result = { markdown: '> [!WARNING]\n> ' + (I18n.lang === 'ar' ? 'المصادر المختارة خارج نطاق قواعد المعرفة في هذا المشروع.' : 'The selected sources are outside this project’s knowledge-base scope.'), citations: [], mode: 'scope' };
    } else if (llm.apiKey && llm.baseUrl) {
      result = await Agents.llmRun(plan.agent, { message: brief }, brief, kbRes, external, { llm, system: this.systemPrompt(plan), notes, history: req.history });
    } else {
      result = Agents.extractiveRun(plan.agent, { message: brief }, kbRes, external, notes);
    }
    result.trace = plan.trace;
    if (errors.length) result.trace.toolErrors = errors;
    result.agentId = plan.agent.id;
    result.sources = [...new Set((kbRes.citations || []).map(c => c.docTitle))];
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
