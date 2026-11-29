'use strict';

/* v1.6.54: Agent training centre — built on the current best practice for grounded legal
   assistants: retrieval first (the knowledge base stays the source of truth), a curated,
   human-reviewed set of examples, an evaluation set run before and after every change, and
   fine-tuning only as an exported, versioned dataset once the evaluations justify it.

   - Feedback: 👍 / 👎 under every answer; a correction becomes a gold example.
   - Patterns: every question is classified into a training pattern (definition, conditions,
     period, penalty, procedure, comparison, scenario, exception, rights / duties); the agents
     can invent new grounded training items per pattern from the knowledge-base text.
   - Few-shot: approved examples closest to the question are given to the agent as style and
     structure guides (never as facts).
   - Evaluation: runs the evaluation set against the current provider / model and keeps a
     history of scores (grounding, key-point coverage, citation rate, optional judge).
   - Glossary: terms and synonyms that widen the knowledge-base search.
   - Vector index (optional): embeddings of the knowledge-base articles through an
     OpenAI-compatible provider, merged with the keyword search at question time.
   - Export: fine-tuning JSONL (chat format) and the evaluation set, versioned. */

const TRAIN_PATTERNS = [
  { id: 'definition', ar: 'تعريف ومفهوم', en: 'Definition', re: /(ما المقصود|ما هو|ما هي|تعريف|يقصد ب|المراد ب|what is|define|meaning of)/i },
  { id: 'conditions', ar: 'شروط ومتطلبات', en: 'Conditions', re: /(شروط|متطلبات|يشترط|اشتراط|المستندات|الوثائق المطلوبة|requirements?|conditions?|eligib)/i },
  { id: 'period', ar: 'مدد ومواعيد', en: 'Periods & deadlines', re: /(مدة|مهلة|خلال|موعد|متى|أيام|يوما|يومًا|سنة|أشهر|deadline|period|within|how long|days)/i },
  { id: 'penalty', ar: 'عقوبات وجزاءات', en: 'Penalties', re: /(عقوبة|غرامة|جزاء|مخالفة|يعاقب|penalt|fine|sanction|violation)/i },
  { id: 'procedure', ar: 'إجراءات واختصاص', en: 'Procedure & authority', re: /(كيف|إجراء|اجراءات|خطوات|الجهة المختصة|اختصاص|التظلم|الاعتراض|how to|procedure|authority|appeal)/i },
  { id: 'comparison', ar: 'مقارنة', en: 'Comparison', re: /(الفرق|مقارنة|يختلف|مقابل|بين .* و|difference|compare|versus|vs\.?)/i },
  { id: 'exception', ar: 'استثناءات', en: 'Exceptions', re: /(استثناء|يستثنى|إلا إذا|لا يسري|exception|exempt|unless)/i },
  { id: 'rights', ar: 'حقوق والتزامات', en: 'Rights & duties', re: /(حق|حقوق|التزام|يلتزم|واجب|يجب على|يحق|right|obligation|duty|must|shall)/i },
  { id: 'scenario', ar: 'تطبيق على واقعة', en: 'Applied scenario', re: /(لو|إذا قام|في حال|واقعة|موكلي|شركتي|case|scenario|if a|suppose)/i }
];

const TRAIN_DEFAULTS = { fewShot: true, maxShots: 3, captureFeedback: true, autoPatterns: true, judge: false, vecOn: false, vecProvider: '', vecModel: '', vecTopK: 6 };

const Training = {
  data: { version: 1, datasetVersion: 1, examples: [], evals: [], runs: [], glossary: [] },
  loaded: false,
  vec: null,
  _saveT: null,
  tab: 'method',
  running: false,
  stopReq: false,

  L(ar, en) { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? en : ar; },
  e(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
  id(p) { return (p || 'tr') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6); },

  cfg() {
    const s = (typeof App !== 'undefined' && App.settings && App.settings.training) || {};
    return Object.assign({}, TRAIN_DEFAULTS, s);
  },
  async setCfg(patch) {
    const c = Object.assign(this.cfg(), patch);
    if (typeof App !== 'undefined') App.settings.training = c;
    if (window.daaix && window.daaix.settingsSet) await window.daaix.settingsSet({ training: c });
    return c;
  },

  async load() {
    if (this.loaded) return;
    let d = null;
    try { d = window.daaix && window.daaix.dataRead ? await window.daaix.dataRead('training') : null; } catch { d = null; }
    if (d && typeof d === 'object') this.data = Object.assign({ version: 1, datasetVersion: 1, examples: [], evals: [], runs: [], glossary: [] }, d);
    this.loaded = true;
    if (this.cfg().vecOn) this.loadVectors();
  },
  save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => { if (window.daaix && window.daaix.dataWrite) window.daaix.dataWrite('training', this.data); }, 250);
  },

  /* ---------- text helpers ---------- */
  norm(s) {
    return String(s || '').toLowerCase().replace(/[ً-ْـ]/g, '')
      .replace(/[آأإٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  },
  STOP: new Set(['في', 'من', 'على', 'الى', 'إلى', 'عن', 'ما', 'هل', 'او', 'أو', 'و', 'ان', 'أن', 'التي', 'الذي', 'هذا', 'هذه', 'ذلك', 'مع', 'كل', 'لا', 'the', 'of', 'a', 'an', 'to', 'in', 'is', 'and', 'or', 'for', 'on', 'what', 'how']),
  toks(s) { return this.norm(s).split(' ').filter(w => w.length > 1 && !this.STOP.has(w)).map(w => w.replace(/^(وال|بال|كال|فال|لل|ال)/, '')); },
  overlap(a, b) {
    const A = new Set(this.toks(a)), B = new Set(this.toks(b));
    if (!A.size || !B.size) return 0;
    let n = 0; A.forEach(x => { if (B.has(x)) n++; });
    return n / Math.sqrt(A.size * B.size);
  },
  pattern(q) { const p = TRAIN_PATTERNS.find(x => x.re.test(String(q || ''))); return p ? p.id : 'rights'; },
  patternLabel(id) { const p = TRAIN_PATTERNS.find(x => x.id === id); return p ? this.L(p.ar, p.en) : id; },

  /* ---------- feedback & examples ---------- */
  addExample(ex) {
    const item = Object.assign({ id: this.id('ex'), q: '', a: '', agent: '', skill: '', src: 'manual', status: 'pending', pattern: this.pattern(ex.q), citations: [], at: new Date().toISOString() }, ex);
    if (!item.q || !item.a) return null;
    const dup = this.data.examples.find(x => this.norm(x.q) === this.norm(item.q) && x.src === item.src);
    if (dup) { Object.assign(dup, item, { id: dup.id }); this.save(); return dup; }
    this.data.examples.unshift(item);
    if (this.data.examples.length > 5000) this.data.examples.length = 5000;
    this.save();
    return item;
  },

  /* called by the AI page after every answer: logs the question as a pattern candidate and
     shows 👍 / 👎 / ✎ under the answer */
  attachFeedback(out, info) {
    const cfg = this.cfg();
    if (cfg.autoPatterns && info && info.question) {
      const q = String(info.question).trim();
      if (q.length > 6 && !this.data.evals.some(v => this.norm(v.q) === this.norm(q))) {
        const docs = [...new Set((info.citations || []).filter((c, i) => (info.answer || '').includes('[' + (i + 1) + ']')).map(c => c.docId))].slice(0, 4);
        this.data.evals.unshift({ id: this.id('ev'), q, expected: '', mustDocs: docs, pattern: this.pattern(q), agent: info.agent || '', src: 'question', status: 'pending', at: new Date().toISOString() });
        if (this.data.evals.length > 3000) this.data.evals.length = 3000;
        this.save();
      }
    }
    if (!cfg.captureFeedback || !out) return;
    const L = (a, b) => this.L(a, b);
    const bar = document.createElement('div');
    bar.className = 'fb-bar';
    bar.innerHTML = `<span class="fb-label">${this.e(L('قيّم الإجابة للتدريب:', 'Rate for training:'))}</span>
      <button class="fb-btn mono" data-v="up" title="${this.e(L('إجابة صحيحة — اعتمدها مثالًا', 'Correct — approve as example'))}">\u{1F44D}</button>
      <button class="fb-btn mono" data-v="down" title="${this.e(L('إجابة غير دقيقة — صحّحها', 'Inaccurate — correct it'))}">\u{1F44E}</button>`;
    const cites = (info.citations || []).map(c => ({ docId: c.docId, docTitle: c.docTitle, articleNum: c.articleNum || '' }));
    bar.querySelector('[data-v=up]').onclick = () => {
      this.addExample({ q: info.question, a: info.answer, agent: info.agent, skill: info.skill, src: 'feedback', status: 'approved', rating: 1, citations: cites });
      bar.innerHTML = `<span class="fb-done">✓ ${this.e(L('اعتُمدت مثالًا ذهبيًا', 'Approved as a gold example'))}</span>`;
    };
    bar.querySelector('[data-v=down]').onclick = () => {
      bar.innerHTML = `<div class="fb-fix"><textarea class="fb-text" rows="5" placeholder="${this.e(L('اكتب الإجابة الصحيحة أو ما ينقصها (بمصادرها)…', 'Write the correct answer or what is missing (with sources)…'))}"></textarea>
        <div class="fb-fix-acts"><button class="primary fb-save">${this.e(L('حفظ التصحيح', 'Save correction'))}</button><button class="ghost-btn fb-cancel">${this.e(L('إلغاء', 'Cancel'))}</button></div></div>`;
      bar.querySelector('.fb-cancel').onclick = () => bar.remove();
      bar.querySelector('.fb-save').onclick = () => {
        const fix = bar.querySelector('.fb-text').value.trim();
        if (!fix) return;
        this.addExample({ q: info.question, a: fix, agent: info.agent, skill: info.skill, src: 'correction', status: 'approved', rating: -1, rejected: String(info.answer || '').slice(0, 4000), citations: cites });
        const ev = this.data.evals.find(v => this.norm(v.q) === this.norm(info.question));
        if (ev && !ev.expected) { ev.expected = fix.slice(0, 1200); ev.status = 'approved'; }
        this.save();
        bar.innerHTML = `<span class="fb-done">✓ ${this.e(L('حُفظ التصحيح مثالًا ذهبيًا وأُضيف إلى مجموعة التقييم', 'Correction saved as a gold example and added to the evaluation set'))}</span>`;
      };
    };
    out.appendChild(bar);
  },

  /* few-shot guide added to the agent's system prompt */
  promptAddon(agentId, brief, lang) {
    const cfg = this.cfg();
    if (!cfg.fewShot || !this.data.examples.length) return '';
    const pool = this.data.examples.filter(x => x.status === 'approved' && (!x.agent || !agentId || x.agent === agentId || x.src !== 'generated'));
    const pat = this.pattern(brief);
    const scored = pool.map(x => ({ x, s: this.overlap(brief, x.q) + (x.pattern === pat ? 0.15 : 0) })).filter(o => o.s > 0.12).sort((a, b) => b.s - a.s).slice(0, Math.max(1, Math.min(6, cfg.maxShots || 3)));
    if (!scored.length) return '';
    const ar = (lang || I18n.lang) !== 'en';
    const head = ar
      ? 'أمثلة معتمدة من فريقك — اتبع أسلوبها في التنظيم والدقة والإسناد فقط، ولا تنقل منها أي واقعة أو حكم؛ الوقائع تؤخذ من المقاطع المرفقة وحدها:'
      : 'Approved examples from your team — follow their organisation, precision and citation style only; never take facts or rulings from them; facts come only from the attached passages:';
    return head + '\n' + scored.map((o, i) => `--- ${ar ? 'مثال' : 'Example'} ${i + 1} (${this.patternLabel(o.x.pattern)})\n${ar ? 'س' : 'Q'}: ${o.x.q}\n${ar ? 'ج' : 'A'}: ${String(o.x.a).replace(/\n## (المصادر|Sources)[\s\S]*$/, '').slice(0, 1400)}`).join('\n');
  },

  /* glossary query expansion */
  expandQuery(q) {
    const g = this.data.glossary || [];
    if (!g.length) return q;
    const nq = ' ' + this.norm(q) + ' ';
    const add = [];
    g.forEach(entry => {
      const all = [entry.term].concat(entry.syn || []).filter(Boolean);
      if (all.some(t => nq.includes(' ' + this.norm(t) + ' ') || nq.includes(this.norm(t)))) all.forEach(t => { if (!nq.includes(this.norm(t))) add.push(t); });
    });
    return add.length ? q + ' ' + [...new Set(add)].join(' ') : q;
  },

  /* ---------- pattern invention (AI-generated grounded items) ---------- */
  articlesOf(doc) {
    const lang = this.L('ar', 'en');
    const t = (o) => (o && typeof o === 'object') ? (o[lang] || o.ar || o.en || '') : (o || '');
    const title = t(doc.title) || doc.id;
    if ((doc.articles || []).length) return doc.articles.map(a => ({ docId: doc.id, docTitle: title, articleNum: a.num || '', text: String(a.text || '') }));
    const body = String(doc.body || '');
    const parts = body.split(/\n(?=#{1,6}\s)/).filter(p => p.trim().length > 60);
    return (parts.length ? parts : [body]).map(p => {
      const h = (p.match(/^#{1,6}\s*(.+)$/m) || [])[1] || '';
      return { docId: doc.id, docTitle: title, articleNum: h.slice(0, 80), text: p.replace(/^#{1,6}.*$/m, '').trim().slice(0, 3000) };
    }).filter(x => x.text);
  },

  async invent({ docIds, patterns, count }) {
    if (typeof Agents === 'undefined' || !Agents.activeLlm().ready) throw new Error('noai');
    const units = [];
    (docIds || []).forEach(id => { const d = KB.get(id); if (d) units.push(...this.articlesOf(d)); });
    if (!units.length) throw new Error('nodocs');
    const pick = units.sort(() => Math.random() - 0.5).slice(0, 14);
    const pats = (patterns && patterns.length ? patterns : TRAIN_PATTERNS.map(p => p.id));
    const ar = this.L('ar', 'en') === 'ar';
    const block = pick.map((u, i) => `[${i + 1}] ${u.docTitle}${u.articleNum ? ' — ' + u.articleNum : ''}\n${u.text.slice(0, 1600)}`).join('\n\n');
    const system = ar
      ? 'أنت مصمّم بيانات تدريب وتقييم لوكلاء ذكاء اصطناعي قانونيين. تخترع أسئلة واقعية يطرحها محامٍ أو مستشار أو موظف امتثال، وإجاباتها مستندة حرفيًا إلى المقاطع المرقّمة فقط. أخرج JSON صالحًا فقط دون أي نص آخر.'
      : 'You design training and evaluation data for legal AI agents. You invent realistic questions a lawyer, adviser or compliance officer would ask, answered strictly from the numbered passages. Output valid JSON only, nothing else.';
    const prompt = (ar
      ? `الأنماط المطلوبة: ${pats.map(p => this.patternLabel(p)).join('، ')}.\nأنشئ ${count || 8} عناصر موزعة على الأنماط. لكل عنصر: {"pattern":"<أحد المعرّفات: ${pats.join(', ')}>","q":"السؤال","a":"إجابة منظمة بمعيار التطبيق: خلاصة، ثم نقاط مرقّمة مع [n] بعد كل حكم، ونقل النص حرفيًا عند الحاجة","keyPoints":["نقطة جوهرية يجب أن تتضمنها أي إجابة صحيحة"],"cites":[أرقام المقاطع]}.\nأدرج عنصرًا واحدًا على الأقل سؤاله لا تجيب عنه المقاطع وإجابته «لا يوجد نص في قاعدة المعرفة» مع "cites":[].\nأخرج: {"items":[...]}\n\nالمقاطع:\n${block}`
      : `Patterns: ${pats.map(p => this.patternLabel(p)).join(', ')}.\nCreate ${count || 8} items across the patterns. Each: {"pattern":"<one of: ${pats.join(', ')}>","q":"question","a":"organised answer: summary, numbered points with [n] after every rule, verbatim quotes when needed","keyPoints":["essential point any correct answer must contain"],"cites":[passage numbers]}.\nInclude at least one item whose question the passages do not answer, with the answer "No text in the knowledge base" and "cites":[].\nOutput: {"items":[...]}\n\nPassages:\n${block}`);
    const llm = Agents.activeLlm();
    const raw = await Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0.5, maxTokens: 5000, system, messages: [{ role: 'user', content: prompt }] });
    const json = this.parseJson(raw);
    const items = (json && Array.isArray(json.items)) ? json.items : [];
    const made = [];
    items.forEach(it => {
      if (!it || !it.q || !it.a) return;
      const cites = (Array.isArray(it.cites) ? it.cites : []).map(n => pick[parseInt(n, 10) - 1]).filter(Boolean);
      const citations = cites.map(u => ({ docId: u.docId, docTitle: u.docTitle, articleNum: u.articleNum }));
      const pattern = TRAIN_PATTERNS.some(p => p.id === it.pattern) ? it.pattern : this.pattern(it.q);
      /* the answer's [n] refer to the generator's passage list — rewrite as named references */
      const a = String(it.a).replace(/\[(\d{1,2})\]/g, (m, n) => { const u = pick[parseInt(n, 10) - 1]; return u ? `(${u.docTitle}${u.articleNum ? ' — ' + u.articleNum : ''})` : ''; });
      const ex = this.addExample({ q: String(it.q), a, src: 'generated', status: 'pending', pattern, citations });
      const refuse = !citations.length;
      this.data.evals.unshift({ id: this.id('ev'), q: String(it.q), expected: refuse ? '__refuse__' : (Array.isArray(it.keyPoints) ? it.keyPoints.join('\n') : ''), mustDocs: [...new Set(citations.map(c => c.docId))], pattern, agent: '', src: 'generated', status: 'pending', at: new Date().toISOString() });
      if (ex) made.push(ex);
    });
    this.save();
    return made;
  },

  parseJson(raw) {
    const s = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(s); } catch { /* fall through */ }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }
    return null;
  },

  /* ---------- evaluation ---------- */
  refused(text) { return /(لا يوجد نص|لا تتضمن|لم أجد|لا تتوفر|لا يتضمن السياق|no text in the knowledge base|not contain|cannot find|no relevant)/i.test(String(text || '')) || (typeof I18n !== 'undefined' && String(text || '').includes(I18n.t('chatNoAnswer'))); },

  scoreOne(item, answer, citations) {
    const used = [...new Set((String(answer).match(/\[(\d{1,3})\]/g) || []).map(x => parseInt(x.slice(1), 10)))].filter(n => n >= 1 && n <= (citations || []).length);
    const citedDocs = new Set(used.map(n => citations[n - 1].docId));
    if (item.expected === '__refuse__') {
      const ok = this.refused(answer) ? 1 : 0;
      return { grounded: ok, coverage: ok, citeRate: ok, score: ok, refusal: true };
    }
    const grounded = (item.mustDocs || []).length ? (item.mustDocs.filter(d => citedDocs.has(d)).length / item.mustDocs.length) : (used.length ? 1 : 0);
    const kps = String(item.expected || '').split(/\n|؛|;/).map(s => s.trim()).filter(s => s.length > 3);
    const coverage = kps.length ? kps.filter(k => { const kt = this.toks(k); const at = new Set(this.toks(answer)); return kt.length && kt.filter(t => at.has(t)).length / kt.length >= 0.6; }).length / kps.length : (this.refused(answer) ? 0 : 0.5);
    const citeRate = used.length ? 1 : 0;
    return { grounded, coverage, citeRate, score: 0.4 * grounded + 0.4 * coverage + 0.2 * citeRate };
  },

  async judge(item, answer) {
    const llm = Agents.activeLlm();
    const ar = this.L('ar', 'en') === 'ar';
    const raw = await Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0, maxTokens: 200,
      system: ar ? 'أنت مقيّم صارم لإجابات قانونية. أعد JSON فقط: {"score":1-5,"why":"سبب قصير"}' : 'You are a strict grader of legal answers. Return JSON only: {"score":1-5,"why":"short reason"}',
      messages: [{ role: 'user', content: `Q: ${item.q}\nExpected key points:\n${item.expected || '—'}\n\nAnswer:\n${String(answer).slice(0, 6000)}\n\n${ar ? 'قيّم الدقة والإسناد والتنظيم.' : 'Grade accuracy, grounding and organisation.'}` }] });
    const j = this.parseJson(raw);
    const s = j && parseFloat(j.score);
    return s >= 1 && s <= 5 ? { j: (s - 1) / 4, why: String(j.why || '').slice(0, 200) } : null;
  },

  async runEval(onProgress) {
    if (this.running) return null;
    const items = this.data.evals.filter(v => v.status !== 'rejected').slice(0, 200);
    if (!items.length) return null;
    this.running = true; this.stopReq = false;
    const llm = Agents.activeLlm();
    const cfg = this.cfg();
    const agent = Agents.get(Agents.current) || Agents.list()[0];
    const results = [];
    try {
      for (let i = 0; i < items.length; i++) {
        if (this.stopReq) break;
        const it = items[i];
        const kbRes = await this.retrieve(it.q, { topK: 10 });
        let res;
        if (llm.ready) res = await Agents.llmRun(agent, { message: it.q }, it.q, kbRes, [], llm);
        else res = Agents.extractiveRun(agent, { message: it.q }, kbRes, []);
        const sc = this.scoreOne(it, res.markdown, res.citations || []);
        if (cfg.judge && llm.ready && !sc.refusal) {
          try { const j = await this.judge(it, res.markdown); if (j) { sc.judge = j.j; sc.why = j.why; sc.score = 0.7 * sc.score + 0.3 * j.j; } } catch { /* judge optional */ }
        }
        results.push(Object.assign({ id: it.id, q: it.q, pattern: it.pattern }, sc));
        if (onProgress) onProgress(i + 1, items.length);
      }
    } finally { this.running = false; }
    if (!results.length) return null;
    const avg = (k) => results.reduce((s, r) => s + (r[k] || 0), 0) / results.length;
    const byPattern = {};
    results.forEach(r => { (byPattern[r.pattern] = byPattern[r.pattern] || []).push(r.score); });
    const run = {
      id: this.id('run'), at: new Date().toISOString(), provider: llm.ready ? llm.providerId : 'extractive', model: llm.ready ? llm.model : '',
      agent: agent ? agent.id : '', n: results.length, score: avg('score'), grounded: avg('grounded'), coverage: avg('coverage'), citeRate: avg('citeRate'),
      fewShot: cfg.fewShot, vec: cfg.vecOn && !!this.vec, datasetVersion: this.data.datasetVersion,
      byPattern: Object.fromEntries(Object.entries(byPattern).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length])),
      results: results.map(r => ({ id: r.id, score: +r.score.toFixed(3), grounded: +r.grounded.toFixed(2), coverage: +r.coverage.toFixed(2), why: r.why || '' }))
    };
    this.data.runs.unshift(run);
    if (this.data.runs.length > 60) this.data.runs.length = 60;
    this.save();
    return run;
  },

  /* keyword retrieval + glossary expansion + optional vector hits (used by eval and agents) */
  async retrieve(q, opts) {
    const kbRes = Retrieval.extractiveAnswer(this.expandQuery(q), Object.assign({ topK: 10 }, opts || {}));
    kbRes._scope = (opts && opts.scopeDocIds) || null;
    return this.mergeVectors(q, kbRes);
  },

  async mergeVectors(q, kbRes) {
    const cfg = this.cfg();
    if (!cfg.vecOn) return kbRes;
    try {
      const hits = await this.vectorSearch(q, cfg.vecTopK || 6, kbRes && kbRes._scope);
      if (!hits.length) return kbRes;
      const res = { mode: kbRes.mode, answer: kbRes.answer, passages: (kbRes.passages || []).slice(), citations: (kbRes.citations || []).slice() };
      const have = new Set(res.passages.map(p => p.docId + '|' + (p.articleNum || '')));
      hits.forEach(h => {
        const k = h.docId + '|' + (h.articleNum || '');
        if (have.has(k) || res.passages.length >= 14) return;
        have.add(k);
        res.passages.push({ docId: h.docId, docTitle: h.docTitle, articleNum: h.articleNum, text: h.text, vector: true });
        res.citations.push({ docId: h.docId, docTitle: h.docTitle, articleNum: h.articleNum });
      });
      return res;
    } catch { return kbRes; }
  },

  /* ---------- vector index (optional) ---------- */
  async loadVectors() {
    if (this.vec) return this.vec;
    try { this.vec = window.daaix && window.daaix.dataRead ? await window.daaix.dataRead('vectors') : null; } catch { this.vec = null; }
    if (this.vec && Array.isArray(this.vec.chunks)) this.vec._dec = this.vec.chunks.map(c => this.decode(c.v));
    return this.vec;
  },
  encode(v) {
    let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
    const q = new Int8Array(v.length);
    for (let i = 0; i < v.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(v[i] / n * 127)));
    let bin = ''; const u = new Uint8Array(q.buffer); for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
    return btoa(bin);
  },
  decode(b64) {
    const bin = atob(b64 || ''); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Int8Array(u.buffer);
  },
  dot(a, b) { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s / (127 * 127); },

  async buildVectors(onProgress) {
    const cfg = this.cfg();
    if (!cfg.vecProvider || !cfg.vecModel) throw new Error('vecConfig');
    const units = [];
    (KB.kbs || []).filter(k => typeof App === 'undefined' || !App.kbIsOn || App.kbIsOn(k.id)).forEach(kb => (kb.documents || []).forEach(d => units.push(...this.articlesOf(d))));
    const chunks = units.filter(u => u.text && u.text.length > 30).slice(0, 12000);
    const out = [];
    this.stopReq = false;
    for (let i = 0; i < chunks.length; i += 64) {
      if (this.stopReq) break;
      const batch = chunks.slice(i, i + 64);
      const res = await window.daaix.llmEmbed({ providerId: cfg.vecProvider, model: cfg.vecModel, input: batch.map(c => `${c.docTitle} ${c.articleNum}\n${c.text}`.slice(0, 6000)) });
      if (!res || !res.ok) throw new Error((res && (res.error + (res.status ? ' ' + res.status : ''))) || 'embed');
      res.vectors.forEach((v, j) => out.push({ docId: batch[j].docId, docTitle: batch[j].docTitle, articleNum: batch[j].articleNum, text: batch[j].text.slice(0, 1800), v: this.encode(v) }));
      if (onProgress) onProgress(Math.min(i + 64, chunks.length), chunks.length);
    }
    const idx = { version: 1, provider: cfg.vecProvider, model: cfg.vecModel, at: new Date().toISOString(), dims: out[0] ? this.decode(out[0].v).length : 0, chunks: out };
    await window.daaix.dataWrite('vectors', idx);
    this.vec = idx;
    this.vec._dec = out.map(c => this.decode(c.v));
    return idx;
  },

  async vectorSearch(q, k, scope) {
    const idx = await this.loadVectors();
    if (!idx || !idx.chunks || !idx.chunks.length || !window.daaix.llmEmbed) return [];
    const res = await window.daaix.llmEmbed({ providerId: idx.provider, model: idx.model, input: [String(q).slice(0, 4000)] });
    if (!res || !res.ok) return [];
    const qv = this.decode(this.encode(res.vectors[0]));
    const scored = idx.chunks.map((c, i) => ({ c, s: this.dot(qv, idx._dec[i]) })).filter(o => !scope || scope.has(o.c.docId));
    scored.sort((a, b) => b.s - a.s);
    return scored.slice(0, k || 6).filter(o => o.s > 0.2).map(o => Object.assign({ score: o.s }, o.c));
  },

  /* ---------- export ---------- */
  systemForExport(lang) {
    return [(lang === 'en' ? 'You are a legal assistant in DaAIx. Answer only from the knowledge-base passages and cite them.' : 'أنت مساعد قانوني في DaAIx. أجب من مقاطع قاعدة المعرفة فقط واستشهد بها.'), typeof AIQ !== 'undefined' ? AIQ.standard(lang) : ''].join('\n\n');
  },
  jsonl() {
    const lang = this.L('ar', 'en');
    return this.data.examples.filter(x => x.status === 'approved').map(x => JSON.stringify({
      messages: [{ role: 'system', content: this.systemForExport(lang) }, { role: 'user', content: x.q }, { role: 'assistant', content: x.a }],
      metadata: { id: x.id, pattern: x.pattern, src: x.src, agent: x.agent || '', datasetVersion: this.data.datasetVersion, sources: (x.citations || []).map(c => c.docTitle + (c.articleNum ? ' — ' + c.articleNum : '')) }
    })).join('\n');
  },
  evalJsonl() {
    return this.data.evals.filter(v => v.status !== 'rejected').map(v => JSON.stringify({ id: v.id, question: v.q, expected: v.expected, mustDocs: v.mustDocs, pattern: v.pattern })).join('\n');
  },
  async exportFile(name, text) {
    if (!text) { if (typeof App !== 'undefined') App.toast(this.L('لا توجد عناصر معتمدة للتصدير', 'Nothing approved to export')); return; }
    if (window.daaix.saveText) await window.daaix.saveText(name, text);
  },
  bumpVersion() { this.data.datasetVersion = (this.data.datasetVersion || 1) + 1; this.save(); },

  /* ======================= settings pane ======================= */
  async renderPane(root) {
    if (!root) return;
    await this.load();
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const tabs = [
      ['method', L('المنهجية والإعدادات', 'Method & settings')],
      ['examples', L('الأمثلة المعتمدة', 'Gold examples')],
      ['invent', L('اختراع أنماط التدريب', 'Invent training patterns')],
      ['evals', L('مجموعة التقييم', 'Evaluation set')],
      ['runs', L('تشغيل التقييم', 'Run evaluation')],
      ['glossary', L('المسرد والمرادفات', 'Glossary & synonyms')],
      ['vectors', L('فهرس المتجهات', 'Vector index')],
      ['export', L('التصدير والإصدارات', 'Export & versions')]
    ];
    const d = this.data;
    root.innerHTML = `
      <div class="trn-stats">
        <div class="trn-stat"><b>${d.examples.filter(x => x.status === 'approved').length}</b><span>${e(L('مثال معتمد', 'approved examples'))}</span></div>
        <div class="trn-stat"><b>${d.examples.filter(x => x.status === 'pending').length}</b><span>${e(L('بانتظار المراجعة', 'awaiting review'))}</span></div>
        <div class="trn-stat"><b>${d.evals.filter(v => v.status !== 'rejected').length}</b><span>${e(L('عنصر تقييم', 'evaluation items'))}</span></div>
        <div class="trn-stat"><b>${d.runs[0] ? Math.round(d.runs[0].score * 100) + '%' : '—'}</b><span>${e(L('آخر تقييم', 'last evaluation'))}</span></div>
        <div class="trn-stat"><b>v${d.datasetVersion || 1}</b><span>${e(L('إصدار البيانات', 'dataset version'))}</span></div>
      </div>
      <div class="trn-tabs">${tabs.map(([id, t]) => `<button class="trn-tab${this.tab === id ? ' active' : ''}" data-t="${id}">${e(t)}</button>`).join('')}</div>
      <div class="trn-body" id="trnBody"></div>`;
    root.querySelectorAll('.trn-tab').forEach(b => b.onclick = () => { this.tab = b.dataset.t; this.renderPane(root); });
    const body = root.querySelector('#trnBody');
    const fn = this['pane_' + this.tab];
    if (fn) fn.call(this, body, root);
  },

  pane_method(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s), c = this.cfg();
    const sw = (id, on, label, hint) => `<div class="trn-row"><div><div class="trn-row-t">${e(label)}</div>${hint ? `<div class="trn-row-h">${e(hint)}</div>` : ''}</div><label class="switch"><input type="checkbox" id="${id}" ${on ? 'checked' : ''} /><span class="sl"></span></label></div>`;
    body.innerHTML = `
      <div class="set-card trn-policy">
        <div class="trn-h">${e(L('منهجية التدريب المتبعة', 'Training method'))}</div>
        <ol class="trn-steps">
          <li><b>${e(L('الاسترجاع أولًا (RAG):', 'Retrieval first (RAG):'))}</b> ${e(L('قاعدة المعرفة هي مصدر الحقيقة؛ لا يُدرَّب النموذج على حفظ النصوص النظامية لأنها تتعدّل، بل على حسن البحث فيها والإسناد إليها.', 'The knowledge base is the source of truth; the model is not trained to memorise legal texts (they change) but to search and cite them well.'))}</li>
          <li><b>${e(L('التقييم قبل أي تغيير:', 'Evaluate before any change:'))}</b> ${e(L('مجموعة تقييم ثابتة تُشغَّل قبل تغيير النموذج أو التعليمات أو الأمثلة وبعده، وتُقارن النتائج.', 'A fixed evaluation set is run before and after changing the model, instructions or examples, and the scores are compared.'))}</li>
          <li><b>${e(L('أمثلة ذهبية بمراجعة بشرية:', 'Human-reviewed gold examples:'))}</b> ${e(L('من تقييمك (👍/👎 والتصحيح) ومن الأنماط التي يخترعها الوكلاء؛ لا يُعتمد مثال قبل مراجعته.', 'From your feedback (👍/👎 and corrections) and from patterns the agents invent; nothing is used before review.'))}</li>
          <li><b>${e(L('توجيه بالأمثلة (Few-shot):', 'Few-shot guidance:'))}</b> ${e(L('أقرب الأمثلة المعتمدة للسؤال تُعطى للوكيل كنموذج للتنظيم والدقة فقط، لا كمصدر للوقائع.', 'The approved examples closest to the question guide organisation and precision only, never facts.'))}</li>
          <li><b>${e(L('المسرد والمتجهات:', 'Glossary and vectors:'))}</b> ${e(L('المرادفات توسّع البحث، وفهرس المتجهات الاختياري يلتقط المعنى حين تختلف الألفاظ.', 'Synonyms widen the search; the optional vector index catches meaning when wording differs.'))}</li>
          <li><b>${e(L('الضبط الدقيق (Fine-tuning) أخيرًا:', 'Fine-tuning last:'))}</b> ${e(L('يُصدَّر ملف JSONL بإصدار مرقّم حين تثبت التقييمات الحاجة إليه، ويُدرَّب لدى المزوّد ثم يُقيَّم بالمجموعة نفسها.', 'A versioned JSONL is exported once evaluations show the need; train it at the provider, then evaluate it on the same set.'))}</li>
          <li><b>${e(L('الخصوصية:', 'Privacy:'))}</b> ${e(L('لا تُصدَّر بيانات عملاء أو بيانات شخصية دون موافقة؛ كل البيانات محفوظة محليًا على جهازك.', 'No client or personal data is exported without consent; everything stays on this device.'))}</li>
        </ol>
      </div>
      <div class="set-card">
        ${sw('trFew', c.fewShot, L('استخدام الأمثلة المعتمدة في إجابات الوكلاء', 'Use approved examples in agent answers'), L('يضيف أقرب الأمثلة للسؤال إلى تعليمات الوكيل.', 'Adds the closest examples to the agent instructions.'))}
        <div class="trn-row"><div><div class="trn-row-t">${e(L('أقصى عدد للأمثلة في كل سؤال', 'Max examples per question'))}</div></div><input type="number" id="trShots" min="1" max="6" value="${c.maxShots}" /></div>
        ${sw('trFb', c.captureFeedback, L('أزرار التقييم 👍 / 👎 تحت كل إجابة', 'Feedback buttons 👍 / 👎 under every answer'))}
        ${sw('trAuto', c.autoPatterns, L('توليد الأنماط تلقائيًا من الأسئلة', 'Generate patterns automatically from questions'), L('كل سؤال يُصنَّف إلى نمط ويُضاف مرشحًا لمجموعة التقييم.', 'Every question is classified into a pattern and added as an evaluation candidate.'))}
        ${sw('trJudge', c.judge, L('مقيّم آلي بالذكاء الاصطناعي أثناء التقييم', 'AI judge during evaluation'), L('يضيف درجة دقة وتنظيم من 1 إلى 5 (يستهلك استدعاءات إضافية).', 'Adds a 1–5 accuracy and organisation grade (extra calls).'))}
      </div>`;
    body.querySelector('#trFew').onchange = (ev) => this.setCfg({ fewShot: ev.target.checked });
    body.querySelector('#trShots').onchange = (ev) => this.setCfg({ maxShots: Math.max(1, Math.min(6, parseInt(ev.target.value, 10) || 3)) });
    body.querySelector('#trFb').onchange = (ev) => this.setCfg({ captureFeedback: ev.target.checked });
    body.querySelector('#trAuto').onchange = (ev) => this.setCfg({ autoPatterns: ev.target.checked });
    body.querySelector('#trJudge').onchange = (ev) => this.setCfg({ judge: ev.target.checked });
  },

  statusChip(s) {
    const m = { approved: this.L('معتمد', 'Approved'), pending: this.L('للمراجعة', 'Review'), rejected: this.L('مرفوض', 'Rejected') };
    return `<span class="trn-st st-${s}">${this.e(m[s] || s)}</span>`;
  },
  srcLabel(s) { return ({ feedback: this.L('تقييم 👍', 'Feedback 👍'), correction: this.L('تصحيح', 'Correction'), generated: this.L('مخترع آليًا', 'Invented'), manual: this.L('يدوي', 'Manual'), question: this.L('من الأسئلة', 'From questions') })[s] || s; },

  pane_examples(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const st = this._exFilter || 'pending';
    const list = this.data.examples.filter(x => st === 'all' || x.status === st);
    body.innerHTML = `
      <div class="trn-bar">
        ${['pending', 'approved', 'rejected', 'all'].map(s => `<button class="trn-chip${st === s ? ' active' : ''}" data-s="${s}">${e({ pending: L('للمراجعة', 'To review'), approved: L('المعتمدة', 'Approved'), rejected: L('المرفوضة', 'Rejected'), all: L('الكل', 'All') }[s])} (${s === 'all' ? this.data.examples.length : this.data.examples.filter(x => x.status === s).length})</button>`).join('')}
        <span class="trn-sp"></span>
        <button class="ghost-btn" id="exAdd">+ ${e(L('مثال يدوي', 'Manual example'))}</button>
      </div>
      <div class="trn-list">${list.length ? list.slice(0, 200).map(x => `
        <div class="trn-item" data-id="${x.id}">
          <div class="trn-item-head">${this.statusChip(x.status)}<span class="trn-pat">${e(this.patternLabel(x.pattern))}</span><span class="trn-src">${e(this.srcLabel(x.src))}</span><span class="trn-sp"></span>
            ${x.status !== 'approved' ? `<button class="ghost-btn sm" data-a="approve">${e(L('اعتماد', 'Approve'))}</button>` : ''}
            ${x.status !== 'rejected' ? `<button class="ghost-btn sm" data-a="reject">${e(L('رفض', 'Reject'))}</button>` : ''}
            <button class="ghost-btn sm" data-a="edit">${e(L('تحرير', 'Edit'))}</button>
            <button class="ghost-btn sm danger-txt" data-a="del">${e(L('حذف', 'Delete'))}</button></div>
          <div class="trn-q">${e(x.q)}</div>
          <details class="trn-a"><summary>${e(L('الإجابة', 'Answer'))}</summary><div class="trn-a-body"></div></details>
          ${(x.citations || []).length ? `<div class="trn-cites">${x.citations.map(c => e(c.docTitle + (c.articleNum ? ' — ' + c.articleNum : ''))).join(' · ')}</div>` : ''}
        </div>`).join('') : `<p class="hint">${e(L('لا عناصر هنا. قيّم الإجابات في AI DaAIx أو اخترع أنماطًا من قاعدة المعرفة.', 'Nothing here. Rate answers in AI DaAIx or invent patterns from the knowledge base.'))}</p>`}</div>`;
    body.querySelectorAll('.trn-chip').forEach(b => b.onclick = () => { this._exFilter = b.dataset.s; this.renderPane(root); });
    body.querySelectorAll('.trn-item').forEach(row => {
      const x = this.data.examples.find(z => z.id === row.dataset.id);
      const det = row.querySelector('details');
      det.ontoggle = () => { const b = det.querySelector('.trn-a-body'); if (det.open && !b.childNodes.length) b.appendChild(renderMarkdown(x.a)); };
      row.querySelectorAll('[data-a]').forEach(btn => btn.onclick = () => {
        const a = btn.dataset.a;
        if (a === 'approve') x.status = 'approved';
        if (a === 'reject') x.status = 'rejected';
        if (a === 'del') this.data.examples = this.data.examples.filter(z => z.id !== x.id);
        if (a === 'edit') { this.editExample(row, x, root); return; }
        this.save(); this.renderPane(root);
      });
    });
    body.querySelector('#exAdd').onclick = () => {
      const x = { id: this.id('ex'), q: '', a: '', src: 'manual', status: 'approved', pattern: 'rights', citations: [], at: new Date().toISOString() };
      const holder = document.createElement('div'); holder.className = 'trn-item';
      body.querySelector('.trn-list').prepend(holder);
      this.editExample(holder, x, root, true);
    };
  },

  editExample(row, x, root, isNew) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    row.innerHTML = `<div class="trn-edit">
      <label>${e(L('السؤال', 'Question'))}<textarea rows="2" class="ed-q">${e(x.q)}</textarea></label>
      <label>${e(L('الإجابة المعتمدة (منظمة ومسندة)', 'Approved answer (organised, cited)'))}<textarea rows="8" class="ed-a">${e(x.a)}</textarea></label>
      <label>${e(L('النمط', 'Pattern'))}<select class="ed-p">${TRAIN_PATTERNS.map(p => `<option value="${p.id}"${x.pattern === p.id ? ' selected' : ''}>${e(L(p.ar, p.en))}</option>`).join('')}</select></label>
      <div class="trn-edit-acts"><button class="primary ed-save">${e(L('حفظ', 'Save'))}</button><button class="ghost-btn ed-cancel">${e(L('إلغاء', 'Cancel'))}</button></div></div>`;
    row.querySelector('.ed-cancel').onclick = () => this.renderPane(root);
    row.querySelector('.ed-save').onclick = () => {
      x.q = row.querySelector('.ed-q').value.trim();
      x.a = row.querySelector('.ed-a').value.trim();
      x.pattern = row.querySelector('.ed-p').value;
      if (!x.q || !x.a) return;
      if (isNew) this.data.examples.unshift(x);
      this.save(); this.renderPane(root);
    };
  },

  pane_invent(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const kbs = (KB.kbs || []).filter(k => typeof App === 'undefined' || !App.kbIsOn || App.kbIsOn(k.id));
    const nm = (o) => (o && typeof o === 'object') ? (o[this.L('ar', 'en')] || o.ar || o.en || '') : (o || '');
    const qs = this.data.evals.filter(v => v.src === 'question');
    const counts = {}; qs.forEach(v => { counts[v.pattern] = (counts[v.pattern] || 0) + 1; });
    body.innerHTML = `
      <div class="set-card">
        <div class="trn-h">${e(L('أنماط أسئلة مستخدميك', 'Your users\' question patterns'))}</div>
        <div class="trn-pats">${TRAIN_PATTERNS.map(p => `<span class="trn-patc"><b>${counts[p.id] || 0}</b> ${e(L(p.ar, p.en))}</span>`).join('')}</div>
        <p class="hint">${e(L('يصنّف التطبيق كل سؤال تلقائيًا؛ اختر الأنماط الأقل تغطية ليخترع الوكلاء أمثلة لها من نصوص قاعدة المعرفة.', 'Every question is classified automatically; pick the least covered patterns so the agents invent items for them from the knowledge-base text.'))}</p>
      </div>
      <div class="set-card trn-inv">
        <label>${e(L('قاعدة المعرفة', 'Knowledge base'))}<select id="invKb">${kbs.map(k => `<option value="${e(k.id)}">${e(nm(k.name) || k.id)}</option>`).join('')}</select></label>
        <label>${e(L('الوثيقة', 'Document'))}<select id="invDoc"></select></label>
        <div class="inv-pats">${TRAIN_PATTERNS.map(p => `<label class="inv-pat"><input type="checkbox" value="${p.id}" ${(counts[p.id] || 0) < 3 ? 'checked' : ''} /> ${e(L(p.ar, p.en))}</label>`).join('')}</div>
        <label>${e(L('عدد العناصر', 'Items'))}<input type="number" id="invN" min="3" max="20" value="8" /></label>
        <div class="trn-edit-acts"><button class="primary" id="invGo">${e(L('اخترع أنماط التدريب', 'Invent training items'))}</button><span id="invMsg" class="hint"></span></div>
      </div>`;
    const kbSel = body.querySelector('#invKb'), docSel = body.querySelector('#invDoc');
    const fillDocs = () => {
      const kb = kbs.find(k => k.id === kbSel.value);
      docSel.innerHTML = `<option value="__all__">${e(L('عينة من كل وثائق القاعدة', 'Sample across the whole base'))}</option>` + ((kb && kb.documents) || []).slice(0, 500).map(d => `<option value="${e(d.id)}">${e(nm(d.title) || d.id)}</option>`).join('');
    };
    kbSel.onchange = fillDocs; fillDocs();
    body.querySelector('#invGo').onclick = async () => {
      const msg = body.querySelector('#invMsg');
      const kb = kbs.find(k => k.id === kbSel.value);
      const docIds = docSel.value === '__all__' ? ((kb && kb.documents) || []).map(d => d.id).sort(() => Math.random() - 0.5).slice(0, 6) : [docSel.value];
      const pats = [...body.querySelectorAll('.inv-pat input:checked')].map(i => i.value);
      msg.textContent = L('الوكلاء يخترعون الأمثلة…', 'The agents are inventing items…');
      try {
        const made = await this.invent({ docIds, patterns: pats, count: Math.max(3, Math.min(20, parseInt(body.querySelector('#invN').value, 10) || 8)) });
        msg.textContent = L(`أُنشئ ${made.length} عنصرًا بانتظار مراجعتك في «الأمثلة المعتمدة».`, `${made.length} items created, awaiting your review in "Gold examples".`);
      } catch (err) {
        msg.textContent = err && err.message === 'noai' ? L('فعّل مزوّد ذكاء اصطناعي أولًا.', 'Enable an AI provider first.') : L('تعذّر الإنشاء — حاول مجددًا.', 'Could not create — try again.');
      }
    };
  },

  pane_evals(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const list = this.data.evals;
    body.innerHTML = `
      <div class="trn-bar"><span class="hint">${e(L('كل عنصر: سؤال + نقاط جوهرية متوقعة + الوثائق التي يجب أن يستند إليها. «__refuse__» يعني أن الإجابة الصحيحة هي الامتناع.', 'Each item: question + expected key points + documents it must cite. "__refuse__" means the right answer is to decline.'))}</span></div>
      <div class="trn-list">${list.length ? list.slice(0, 300).map(v => `
        <div class="trn-item" data-id="${v.id}">
          <div class="trn-item-head">${this.statusChip(v.status === 'approved' ? 'approved' : v.status === 'rejected' ? 'rejected' : 'pending')}<span class="trn-pat">${e(this.patternLabel(v.pattern))}</span><span class="trn-src">${e(this.srcLabel(v.src))}</span><span class="trn-sp"></span>
            <button class="ghost-btn sm" data-a="approve">${e(L('اعتماد', 'Approve'))}</button><button class="ghost-btn sm" data-a="reject">${e(L('استبعاد', 'Exclude'))}</button><button class="ghost-btn sm danger-txt" data-a="del">${e(L('حذف', 'Delete'))}</button></div>
          <div class="trn-q">${e(v.q)}</div>
          <textarea class="ev-exp" rows="2" placeholder="${e(L('النقاط الجوهرية المتوقعة — سطر لكل نقطة', 'Expected key points — one per line'))}">${e(v.expected || '')}</textarea>
          ${(v.mustDocs || []).length ? `<div class="trn-cites">${v.mustDocs.map(id => { const d = KB.get(id); return e(d ? ((d.title && (d.title.ar || d.title.en)) || id) : id); }).join(' · ')}</div>` : ''}
        </div>`).join('') : `<p class="hint">${e(L('تُضاف الأسئلة تلقائيًا من استخدامك، أو اخترعها من «اختراع أنماط التدريب».', 'Questions are added automatically as you use the app, or invent them under "Invent training patterns".'))}</p>`}</div>`;
    body.querySelectorAll('.trn-item').forEach(row => {
      const v = this.data.evals.find(z => z.id === row.dataset.id);
      row.querySelector('.ev-exp').onchange = (ev) => { v.expected = ev.target.value.trim(); this.save(); };
      row.querySelectorAll('[data-a]').forEach(btn => btn.onclick = () => {
        if (btn.dataset.a === 'approve') v.status = 'approved';
        if (btn.dataset.a === 'reject') v.status = 'rejected';
        if (btn.dataset.a === 'del') this.data.evals = this.data.evals.filter(z => z.id !== v.id);
        this.save(); this.renderPane(root);
      });
    });
  },

  pane_runs(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const pct = (x) => Math.round((x || 0) * 100) + '%';
    const llm = typeof Agents !== 'undefined' ? Agents.activeLlm() : { ready: false };
    body.innerHTML = `
      <div class="set-card trn-run">
        <div>${e(L('سيُشغَّل', 'Will run'))} <b>${this.data.evals.filter(v => v.status !== 'rejected').length}</b> ${e(L('عنصرًا على', 'items on'))} <b>${e(llm.ready ? llm.providerId + ' / ' + llm.model : L('الاسترجاع فقط (بدون نموذج)', 'retrieval only (no model)'))}</b></div>
        <div class="trn-edit-acts"><button class="primary" id="runGo" ${this.running ? 'disabled' : ''}>${e(L('شغّل التقييم', 'Run evaluation'))}</button><button class="ghost-btn" id="runStop">${e(L('إيقاف', 'Stop'))}</button><span id="runMsg" class="hint"></span></div>
        <div class="trn-prog"><div class="trn-prog-fill" id="runFill"></div></div>
      </div>
      <table class="trn-table"><thead><tr><th>${e(L('التاريخ', 'Date'))}</th><th>${e(L('المزوّد / النموذج', 'Provider / model'))}</th><th>${e(L('العناصر', 'Items'))}</th><th>${e(L('الدرجة', 'Score'))}</th><th>${e(L('الإسناد', 'Grounding'))}</th><th>${e(L('التغطية', 'Coverage'))}</th><th>${e(L('الاستشهاد', 'Citations'))}</th><th>${e(L('أمثلة/متجهات', 'Shots/vectors'))}</th></tr></thead>
      <tbody>${this.data.runs.map((r, i) => {
        const prev = this.data.runs[i + 1];
        const delta = prev ? r.score - prev.score : 0;
        return `<tr><td>${e(new Date(r.at).toLocaleString())}</td><td>${e(r.provider + (r.model ? ' / ' + r.model : ''))}</td><td>${r.n}</td><td><b>${pct(r.score)}</b>${prev ? ` <span class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'}${Math.abs(Math.round(delta * 100))}</span>` : ''}</td><td>${pct(r.grounded)}</td><td>${pct(r.coverage)}</td><td>${pct(r.citeRate)}</td><td>${r.fewShot ? '✓' : '—'} / ${r.vec ? '✓' : '—'}</td></tr>`;
      }).join('') || `<tr><td colspan="8" class="hint">${e(L('لم يُشغَّل تقييم بعد.', 'No evaluation run yet.'))}</td></tr>`}</tbody></table>
      ${this.data.runs[0] && this.data.runs[0].byPattern ? `<div class="set-card"><div class="trn-h">${e(L('الدرجة حسب النمط (آخر تشغيل)', 'Score by pattern (last run)'))}</div><div class="trn-pats">${Object.entries(this.data.runs[0].byPattern).map(([k, v]) => `<span class="trn-patc"><b>${pct(v)}</b> ${e(this.patternLabel(k))}</span>`).join('')}</div></div>` : ''}`;
    body.querySelector('#runStop').onclick = () => { this.stopReq = true; };
    body.querySelector('#runGo').onclick = async () => {
      const msg = body.querySelector('#runMsg'), fill = body.querySelector('#runFill');
      msg.textContent = L('جارٍ التقييم…', 'Evaluating…');
      const run = await this.runEval((i, n) => { fill.style.width = Math.round(i / n * 100) + '%'; msg.textContent = `${i} / ${n}`; });
      if (!run) { msg.textContent = L('لا توجد عناصر تقييم.', 'No evaluation items.'); return; }
      this.renderPane(root);
    };
  },

  pane_glossary(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const g = this.data.glossary;
    body.innerHTML = `
      <div class="set-card trn-gl-add">
        <input id="glTerm" placeholder="${e(L('المصطلح (مثال: الصفة)', 'Term (e.g. standing)'))}" />
        <input id="glSyn" placeholder="${e(L('المرادفات مفصولة بفاصلة (مثال: صفة التقاضي، الصفة في الدعوى)', 'Synonyms, comma-separated'))}" />
        <button class="primary" id="glAdd">${e(L('إضافة', 'Add'))}</button>
      </div>
      <div class="trn-list">${g.length ? g.map((x, i) => `<div class="trn-gl"><b>${e(x.term)}</b><span>${(x.syn || []).map(e).join('، ')}</span><button class="ghost-btn sm danger-txt" data-i="${i}">${e(L('حذف', 'Delete'))}</button></div>`).join('') : `<p class="hint">${e(L('أضف المصطلحات التي يكتبها المستخدمون بألفاظ مختلفة عن ألفاظ الأنظمة.', 'Add terms users phrase differently from the legal texts.'))}</p>`}</div>`;
    body.querySelector('#glAdd').onclick = () => {
      const term = body.querySelector('#glTerm').value.trim();
      const syn = body.querySelector('#glSyn').value.split(/[,،]/).map(s => s.trim()).filter(Boolean);
      if (!term || !syn.length) return;
      const ex = g.find(x => this.norm(x.term) === this.norm(term));
      if (ex) ex.syn = [...new Set(ex.syn.concat(syn))]; else g.unshift({ term, syn });
      this.save(); this.renderPane(root);
    };
    body.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { g.splice(parseInt(b.dataset.i, 10), 1); this.save(); this.renderPane(root); });
  },

  async pane_vectors(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s), c = this.cfg();
    const provs = (typeof Agents !== 'undefined' ? Agents.readyProviders() : []).filter(p => !/anthropic|claude/i.test(p.id + ' ' + (p.baseUrl || '') + ' ' + (p.name || '')));
    const idx = await this.loadVectors();
    const suggest = (id) => /gemini|google/i.test(id) ? 'gemini-embedding-001' : /mistral/i.test(id) ? 'mistral-embed' : /qwen|dashscope/i.test(id) ? 'text-embedding-v3' : 'text-embedding-3-small';
    body.innerHTML = `
      <div class="set-card">
        <p class="hint">${e(L('اختياري: يحوّل مواد قاعدة المعرفة إلى متجهات دلالية عبر مزوّد يدعم /embeddings (OpenAI، Gemini، Mistral، Qwen، خادم محلي). يُدمج مع البحث النصي عند كل سؤال. Claude وDeepSeek لا يوفران متجهات.', 'Optional: turns the knowledge-base articles into semantic vectors through a provider with /embeddings (OpenAI, Gemini, Mistral, Qwen, a local server). Merged with keyword search on every question. Claude and DeepSeek offer no embeddings.'))}</p>
        <div class="trn-row"><div class="trn-row-t">${e(L('استخدام فهرس المتجهات في الإجابات', 'Use the vector index in answers'))}</div><label class="switch"><input type="checkbox" id="vecOn" ${c.vecOn ? 'checked' : ''} /><span class="sl"></span></label></div>
        <div class="trn-inv">
          <label>${e(L('المزوّد', 'Provider'))}<select id="vecProv">${provs.map(p => `<option value="${e(p.id)}"${c.vecProvider === p.id ? ' selected' : ''}>${e(p.name || p.id)}</option>`).join('') || `<option value="">${e(L('لا يوجد مزوّد متوافق مفعّل', 'No compatible provider enabled'))}</option>`}</select></label>
          <label>${e(L('نموذج المتجهات', 'Embedding model'))}<input id="vecModel" value="${e(c.vecModel || (provs[0] ? suggest(provs[0].id) : ''))}" /></label>
        </div>
        <div class="trn-edit-acts"><button class="primary" id="vecBuild" ${provs.length ? '' : 'disabled'}>${e(idx ? L('إعادة بناء الفهرس', 'Rebuild index') : L('بناء الفهرس', 'Build index'))}</button><button class="ghost-btn" id="vecStop">${e(L('إيقاف', 'Stop'))}</button><span class="hint" id="vecMsg">${idx ? e(L('الفهرس الحالي: ', 'Current index: ') + idx.chunks.length + L(' مقطعًا · ', ' chunks · ') + idx.model + ' · ' + new Date(idx.at).toLocaleDateString()) : ''}</span></div>
        <div class="trn-prog"><div class="trn-prog-fill" id="vecFill"></div></div>
      </div>`;
    body.querySelector('#vecOn').onchange = (ev) => this.setCfg({ vecOn: ev.target.checked });
    body.querySelector('#vecProv').onchange = (ev) => { body.querySelector('#vecModel').value = suggest(ev.target.value); };
    body.querySelector('#vecStop').onclick = () => { this.stopReq = true; };
    body.querySelector('#vecBuild').onclick = async () => {
      await this.setCfg({ vecProvider: body.querySelector('#vecProv').value, vecModel: body.querySelector('#vecModel').value.trim() });
      const msg = body.querySelector('#vecMsg'), fill = body.querySelector('#vecFill');
      msg.textContent = L('جارٍ البناء…', 'Building…');
      try {
        const r = await this.buildVectors((i, n) => { fill.style.width = Math.round(i / n * 100) + '%'; msg.textContent = `${i} / ${n}`; });
        msg.textContent = L(`اكتمل: ${r.chunks.length} مقطعًا.`, `Done: ${r.chunks.length} chunks.`);
      } catch (err) { msg.textContent = L('تعذّر البناء: ', 'Build failed: ') + (err && err.message || ''); }
    };
  },

  pane_export(body, root) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const v = this.data.datasetVersion || 1;
    body.innerHTML = `
      <div class="set-card">
        <div class="trn-h">${e(L('ملفات التدريب', 'Training files'))}</div>
        <p class="hint">${e(L('JSONL بصيغة المحادثة (system / user / assistant) المقبولة لدى OpenAI وMistral وGemini (Vertex) وأدوات التدريب المفتوحة؛ يتضمن المصادر والنمط في metadata.', 'Chat-format JSONL (system / user / assistant) accepted by OpenAI, Mistral, Gemini (Vertex) and open training tools; sources and pattern are in metadata.'))}</p>
        <div class="trn-edit-acts">
          <button class="primary" id="exJsonl">${e(L('تصدير بيانات الضبط الدقيق', 'Export fine-tuning data'))} (v${v})</button>
          <button class="ghost-btn" id="exEval">${e(L('تصدير مجموعة التقييم', 'Export evaluation set'))}</button>
          <button class="ghost-btn" id="exAll">${e(L('نسخة كاملة JSON', 'Full backup JSON'))}</button>
          <button class="ghost-btn" id="exImport">${e(L('استيراد JSONL', 'Import JSONL'))}</button>
          <button class="ghost-btn" id="exBump">${e(L('إصدار جديد للبيانات', 'New dataset version'))}</button>
        </div>
      </div>`;
    body.querySelector('#exJsonl').onclick = () => this.exportFile(`daaix-finetune-v${v}.jsonl`, this.jsonl());
    body.querySelector('#exEval').onclick = () => this.exportFile(`daaix-eval-v${v}.jsonl`, this.evalJsonl());
    body.querySelector('#exAll').onclick = () => this.exportFile(`daaix-training-v${v}.json`, JSON.stringify(this.data, null, 2));
    body.querySelector('#exBump').onclick = () => { this.bumpVersion(); this.renderPane(root); };
    body.querySelector('#exImport').onclick = async () => {
      const f = window.daaix.pickFile ? await window.daaix.pickFile('JSONL', ['jsonl', 'json']) : null;
      if (!f) return;
      let text = '';
      try { const bin = atob(f.data || ''); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); text = new TextDecoder('utf-8').decode(u); } catch { text = ''; }
      let n = 0;
      String(text).split(/\r?\n/).forEach(line => {
        try {
          const j = JSON.parse(line);
          const m = j.messages || [];
          const q = (m.find(x => x.role === 'user') || {}).content, a = (m.find(x => x.role === 'assistant') || {}).content;
          if (q && a && this.addExample({ q, a, src: 'manual', status: 'pending' })) n++;
        } catch { /* skip */ }
      });
      if (typeof App !== 'undefined') App.toast(L(`استُورد ${n} مثالًا للمراجعة`, `${n} examples imported for review`));
      this.renderPane(root);
    };
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = { Training, TRAIN_PATTERNS, TRAIN_DEFAULTS };
