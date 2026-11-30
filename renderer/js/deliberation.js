'use strict';

/* v1.6.48 — Agent deliberation (مداولة الوكلاء).
   The user states a legal question ("/مداولة the claimant lacks standing — how do we
   establish it?"). Several agents, each on its own AI provider, discuss it in rounds and
   question each other, using ONLY passages retrieved from the knowledge bases (and any
   documents attached with @). The rapporteur closes with a grounded opinion.

   Flow: 1) rapporteur frames the issues and proposes search phrases
         2) passages are retrieved from the knowledge bases and numbered [n]
         3) round 1: each member states a position and asks another member a question
         4) round 2..N: each member answers the questions put to them and rebuts
         5) rapporteur writes the final opinion; citations to passages that do not exist
            are flagged automatically. */

const DELIB_ROLES = [
  { id: 'chair', icon: '⚖', provider: 'claude',
    name: { ar: 'المقرّر', en: 'Rapporteur' },
    brief: { ar: 'تدير المداولة: تحدد الوقائع والمسائل القانونية، ثم تكتب الرأي النهائي المسبّب.', en: 'You chair the deliberation: frame the facts and legal issues, then write the reasoned final opinion.' } },
  { id: 'claimant', icon: '▲', provider: 'gemini',
    name: { ar: 'محامي المدعي', en: 'Claimant counsel' },
    brief: { ar: 'تبحث عن أقوى طريق نظامي يخدم موكّلك المدعي، وتقترح حلولًا عملية لما ينقص موقفه.', en: 'You look for the strongest legal path for your client, the claimant, and propose practical fixes for gaps in their position.' } },
  { id: 'defendant', icon: '▼', provider: 'deepseek',
    name: { ar: 'محامي المدعى عليه', en: 'Defence counsel' },
    brief: { ar: 'تختبر موقف المدعي وتثير الدفوع الشكلية والموضوعية الممكنة ضده.', en: 'You test the claimant’s position and raise every procedural and substantive defence available.' } },
  { id: 'researcher', icon: '⌕', provider: 'claude',
    name: { ar: 'الباحث النظامي', en: 'Legal researcher' },
    brief: { ar: 'تتحقق من أن كل ادعاء مسنود بنص من المقاطع، وتنبّه إلى ما لا سند له وإلى النصوص المغفلة.', en: 'You check that every claim is backed by a passage, flag what is unsupported and point out passages the others missed.' } }
];

const DL_TEXT = {
  ar: {
    title: 'مداولة الوكلاء', issue: 'المسألة', sources: 'المقاطع المسترجعة من قواعد المعرفة', round: 'الجولة',
    framing: 'تأطير المسألة', final: 'الرأي النهائي', noProviders: 'المداولة تحتاج مزوّد ذكاء اصطناعي واحدًا على الأقل بمفتاح محفوظ. افتح الإعدادات ← الوكلاء والنماذج وأضف مفتاح Claude أو Gemini أو DeepSeek.',
    noPassages: 'لم أجد في قواعد المعرفة المفعّلة نصوصًا تتصل بهذه المسألة، لذلك لن تبدأ المداولة. جرّب صياغة أخرى أو فعّل قاعدة المعرفة المناسبة أو أرفق الملفات بـ @.',
    fallback: 'بديل', failed: 'تعذّر الحصول على رد من هذا العضو', stopped: 'أُوقفت المداولة', badCite: 'إحالة غير موجودة',
    disclaimer: 'مخرجات المداولة مسودة بحثية مبنية على قواعد المعرفة، وليست استشارة قانونية؛ تحتاج مراجعة محامٍ مرخّص.',
    usage: 'اكتب: /مداولة ثم المسألة. مثال: /مداولة المدعي لا يملك صفة في الدعوى، كيف نصحح صفته؟',
    working: 'يعمل…', cmd: 'مداولة الوكلاء'
  },
  en: {
    title: 'Agent deliberation', issue: 'Issue', sources: 'Passages retrieved from the knowledge bases', round: 'Round',
    framing: 'Framing the issue', final: 'Final opinion', noProviders: 'Deliberation needs at least one AI provider with a saved key. Open Settings → Agents & models and add a Claude, Gemini or DeepSeek key.',
    noPassages: 'No passages in the enabled knowledge bases relate to this issue, so the deliberation will not start. Try other wording, enable the right knowledge base, or attach files with @.',
    fallback: 'fallback', failed: 'No reply from this member', stopped: 'Deliberation stopped', badCite: 'citation not found',
    disclaimer: 'Deliberation output is a research draft grounded in the knowledge bases, not legal advice; a licensed lawyer must review it.',
    usage: 'Type: /deliberate followed by the issue.',
    working: 'Working…', cmd: 'Agent deliberation'
  }
};

const Deliberation = {
  COMMAND_RE: /^\/(مداولة|deliberate)(\s+|$)/i,

  t(k) { const l = (typeof I18n !== 'undefined' && I18n.lang === 'en') ? 'en' : 'ar'; return DL_TEXT[l][k]; },
  lang() { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? 'en' : 'ar'; },

  isCommand(msg) { return this.COMMAND_RE.test(String(msg || '').trim()); },
  issueOf(msg) { return String(msg || '').trim().replace(this.COMMAND_RE, '').trim(); },

  roles() { return DELIB_ROLES; },

  config() {
    const s = (typeof window !== 'undefined' && window.daaixSettings) || {};
    const d = s.deliberation || {};
    const rounds = Math.min(3, Math.max(1, parseInt(d.rounds, 10) || 2));
    const assign = Object.assign({}, ...DELIB_ROLES.map(r => ({ [r.id]: r.provider })), d.roles || {});
    const enabled = Object.assign({}, ...DELIB_ROLES.map(r => ({ [r.id]: true })), d.enabled || {});
    enabled.chair = true;
    return { rounds, assign, enabled };
  },

  /* The provider a role will use: its assigned one if ready, else the active one, else any ready one. */
  providerFor(roleId, cfg) {
    const ready = Agents.readyProviders();
    if (!ready.length) return null;
    const want = ready.find(p => p.id === cfg.assign[roleId]);
    if (want) return { id: want.id, model: want.model, name: want.name, fallback: false };
    const act = Agents.activeLlm();
    const alt = ready.find(p => p.id === act.providerId) || ready[0];
    return { id: alt.id, model: alt.model, name: alt.name, fallback: !!cfg.assign[roleId] };
  },

  providerLabel(p) {
    if (!p) return '';
    const n = p.name ? (p.name[this.lang()] || p.name.en || p.name.ar) : p.id;
    return n + (p.fallback ? ' · ' + this.t('fallback') : '');
  },

  /* Search phrases proposed by the rapporteur: lines starting with "بحث:" or "search:". */
  parseQueries(text) {
    return String(text || '').split('\n')
      .map(l => l.replace(/^[\s>*\-•\d.)]+/, '').trim())
      .filter(l => /^(بحث|search)\s*[:：]/i.test(l))
      .map(l => l.replace(/^(بحث|search)\s*[:：]\s*/i, '').replace(/["“”]/g, '').trim())
      .filter(Boolean).slice(0, 4);
  },

  /* Retrieve and merge passages for the issue and each search phrase. */
  gather(issue, queries, scopeIds, max = 14) {
    const seen = new Set();
    const out = [];
    const add = (list) => (list || []).forEach(p => {
      const key = p.docId + '|' + (p.articleNum || '') + '|' + String(p.text || '').slice(0, 80);
      if (seen.has(key) || out.length >= max) return;
      seen.add(key);
      out.push(p);
    });
    [issue].concat(queries || []).forEach(q => {
      if (scopeIds) add(Retrieval.retrieve(q, { scopeDocIds: scopeIds, topK: 6 }));
      add(Retrieval.retrieve(q, { topK: 6 }));
    });
    return out;
  },

  passageBlock(passages) {
    return passages.map((p, i) => `[${i + 1}] ${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}\n${p.text}`).join('\n\n');
  },

  /* Replace [n] that point past the passage list with a visible warning. */
  checkCites(md, count) {
    let bad = 0;
    const text = String(md || '').replace(/\[(\d{1,3})\]/g, (m, n) => {
      const k = parseInt(n, 10);
      if (k >= 1 && k <= count) return m;
      bad++;
      return `[؟ ${this.t('badCite')}]`;
    });
    return { text, bad };
  },

  rules() {
    return this.lang() === 'ar'
      ? [
        'قواعد صارمة:',
        '- اعتمد فقط على المقاطع المرقّمة [n] المرفقة من قواعد المعرفة. لا تذكر مادة أو نظامًا أو حكمًا أو رقمًا غير موجود فيها.',
        '- أسند كل ادعاء قانوني إلى رقم المقطع [n]. إن لم تجد سندًا فاكتب صراحة: «لا يوجد نص في قاعدة المعرفة» ثم ميّز رأيك التحليلي بعبارة «تحليل:».',
        '- كن موجزًا ومحددًا (لا يزيد ردك على 250 كلمة). اكتب بالعربية الفصحى بصيغة Markdown.',
        '- انقل النص النظامي حرفيًا داخل اقتباس (>) مع رقم المادة كما ورد، ولا تكتب قسمًا للمصادر في النهاية؛ التطبيق يلحقه تلقائيًا.'
      ].join('\n')
      : [
        'Strict rules:',
        '- Rely only on the numbered passages [n] from the knowledge bases. Never cite a law, article, ruling or number that is not in them.',
        '- Back every legal claim with its passage number [n]. If there is none, say so explicitly ("no text in the knowledge base") and mark your own reasoning with "Analysis:".',
        '- Be concise and specific (at most 250 words). Answer in English Markdown.',
        '- Quote legal text verbatim in a blockquote (>) with its article number as given, and write no Sources section at the end; the app appends it.'
      ].join('\n');
  },

  persona(role) {
    const l = this.lang();
    return (l === 'ar' ? `أنت «${role.name.ar}» في مداولة قانونية بين عدة وكلاء داخل تطبيق DaAIx. ` : `You are the "${role.name.en}" in a legal deliberation between several agents in the DaAIx app. `) + role.brief[l];
  },

  transcriptText(turns) {
    return turns.map(t => `### ${t.roleName} (${this.t('round')} ${t.round})\n${t.text}`).join('\n\n');
  },

  framingPrompt(issue) {
    return this.lang() === 'ar'
      ? `المسألة المطروحة:\n${issue}\n\nأطّر المسألة: (1) الوقائع كما وردت، (2) المسائل القانونية مرقّمة، (3) ما ينقص من وقائع أو مستندات. ثم اكتب من 2 إلى 4 أسطر تبدأ بـ «بحث:» تحتوي عبارات بحث قصيرة (2-5 كلمات) للبحث في قواعد المعرفة عن النصوص النظامية ذات الصلة. لا تذكر أي نص نظامي من ذاكرتك.`
      : `Issue:\n${issue}\n\nFrame it: (1) the facts as stated, (2) the legal issues, numbered, (3) missing facts or documents. Then write 2 to 4 lines starting with "search:" holding short search phrases (2-5 words) to find the relevant legal texts in the knowledge bases. Do not cite any legal text from memory.`;
  },

  roundPrompt(role, round, issue, framing, passages, turns, others) {
    const ar = this.lang() === 'ar';
    const names = others.map(r => r.name[this.lang()]).join(ar ? '، ' : ', ');
    const task = round === 1
      ? (ar ? `اعرض موقفك من المسألة مسنودًا بالمقاطع، ثم اختم بسطر واحد بصيغة: «سؤال إلى <اسم العضو>: ...» موجّه إلى أحد الأعضاء (${names}).`
        : `State your position, backed by the passages, then end with one line: "Question to <member>: ..." addressed to one member (${names}).`)
      : (ar ? 'أجب أولًا عن الأسئلة الموجّهة إليك في المداولة، ثم ردّ على أقوى حجة مخالفة لموقفك، ثم اختم بسؤال جديد واحد إن بقي خلاف جوهري.'
        : 'First answer the questions put to you, then rebut the strongest argument against your position, then end with one new question if a material disagreement remains.');
    return [
      `${ar ? 'المسألة' : 'Issue'}:\n${issue}`,
      `${ar ? 'تأطير المقرّر' : 'Rapporteur framing'}:\n${framing}`,
      `${ar ? 'المقاطع من قواعد المعرفة' : 'Knowledge-base passages'}:\n${this.passageBlock(passages)}`,
      turns.length ? `${ar ? 'المداولة حتى الآن' : 'Deliberation so far'}:\n${this.transcriptText(turns)}` : '',
      `${ar ? 'مهمتك في الجولة' : 'Your task in round'} ${round}: ${task}`
    ].filter(Boolean).join('\n\n');
  },

  finalPrompt(issue, framing, passages, turns) {
    const ar = this.lang() === 'ar';
    const shape = ar
      ? 'اكتب الرأي النهائي بهذه العناوين: ## المسألة · ## الرأي الراجح · ## الحلول والإجراءات العملية (مرتبة بالأولوية) · ## الأسانيد من قواعد المعرفة · ## نقاط الخلاف بين الأعضاء · ## المستندات والوقائع الناقصة. أسند كل حكم إلى [n]، ولا تتبنَّ أي حجة لم يجد لها الباحث سندًا إلا موسومة بـ «تحليل:». حتى 450 كلمة.'
      : 'Write the final opinion under these headings: ## Issue · ## Preferred view · ## Practical remedies and steps (by priority) · ## Grounds from the knowledge bases · ## Points of disagreement · ## Missing documents and facts. Back each statement with [n]; adopt no argument the researcher found unsupported unless marked "Analysis:". Up to 450 words.';
    return [
      `${ar ? 'المسألة' : 'Issue'}:\n${issue}`,
      `${ar ? 'التأطير' : 'Framing'}:\n${framing}`,
      `${ar ? 'المقاطع' : 'Passages'}:\n${this.passageBlock(passages)}`,
      `${ar ? 'محضر المداولة' : 'Transcript'}:\n${this.transcriptText(turns)}`,
      shape
    ].join('\n\n');
  },

  async ask(role, prov, prompt, cfg) {
    const system = this.persona(role) + '\n\n' + this.rules();
    try {
      return { text: await Agents.callLlm({ providerId: prov.id, model: prov.model, system, temperature: 0.3, maxTokens: 1500, messages: [{ role: 'user', content: prompt }] }), prov };
    } catch (e) {
      /* one retry on another ready provider */
      const other = Agents.readyProviders().find(p => p.id !== prov.id);
      if (!other) throw e;
      const alt = { id: other.id, model: other.model, name: other.name, fallback: true };
      return { text: await Agents.callLlm({ providerId: alt.id, model: alt.model, system, temperature: 0.3, maxTokens: 1500, messages: [{ role: 'user', content: prompt }] }), prov: alt };
    }
  },

  /* ---------- UI ---------- */
  turnEl(role, prov, label) {
    const el = document.createElement('div');
    el.className = 'delib-turn delib-' + role.id;
    el.dataset.label = label || '';
    el.innerHTML = `<div class="delib-who"><span class="delib-icon mono">${role.icon}</span><span class="delib-name">${esc(role.name[this.lang()])}</span>` +
      `<span class="delib-meta">${esc(label || '')}${prov ? ' · ' + esc(this.providerLabel(prov)) : ''}</span></div>` +
      `<div class="delib-body"><div class="hint">${esc(this.t('working'))}</div></div>`;
    return el;
  },

  fill(el, md, citations, prov) {
    const body = el.querySelector('.delib-body');
    body.innerHTML = '';
    body.appendChild(renderMarkdown(md));
    Agents.wireCites(body, citations);
    if (prov) el.querySelector('.delib-meta').textContent = (el.dataset.label ? el.dataset.label + ' · ' : '') + this.providerLabel(prov);
  },

  async run(msg, log, opts = {}) {
    const issue = this.issueOf(msg);
    const box = document.createElement('div');
    box.className = 'chat-a delib';
    log.appendChild(box);
    const say = (html, cls) => { const d = document.createElement('div'); d.className = cls || 'delib-note'; d.innerHTML = html; box.appendChild(d); log.scrollTop = log.scrollHeight; return d; };

    if (!issue) { say(esc(this.t('usage'))); return { markdown: this.t('usage') }; }
    if (!Agents.readyProviders().length) { say(`<div class="callout warn">${esc(this.t('noProviders'))}</div>`); return { markdown: this.t('noProviders') }; }

    const cfg = this.config();
    const roles = DELIB_ROLES.filter(r => cfg.enabled[r.id]);
    const chair = roles.find(r => r.id === 'chair');
    const members = roles.filter(r => r.id !== 'chair');
    say(`<div class="delib-head"><span class="mono">⚖</span> ${esc(this.t('title'))}</div><div class="delib-issue"><b>${esc(this.t('issue'))}:</b> ${esc(issue)}</div>`, 'delib-top');

    const stopped = () => Agents.stopRequested;
    const md = [`# ${this.t('title')}`, '', `**${this.t('issue')}:** ${issue}`, ''];

    /* 1) framing */
    const chairProv = this.providerFor('chair', cfg);
    const fEl = this.turnEl(chair, chairProv, this.t('framing'));
    box.appendChild(fEl);
    let framing = '';
    try {
      const r = await this.ask(chair, chairProv, this.framingPrompt(issue), cfg);
      framing = r.text;
      this.fill(fEl, framing.replace(/^.*(بحث|search)\s*[:：].*$/gim, '').trim(), [], r.prov);
    } catch (e) {
      fEl.querySelector('.delib-body').innerHTML = `<div class="hint">${esc(this.t('failed'))}</div>`;
    }
    md.push(`## ${this.t('framing')}`, '', framing, '');

    /* 2) retrieval */
    const scopeIds = opts.scopeIds || (Agents.contextScopeIds ? Agents.contextScopeIds() : null);
    const passages = this.gather(issue, this.parseQueries(framing), scopeIds);
    const citations = passages.map(p => ({ docId: p.docId, docTitle: p.docTitle, articleNum: p.articleNum }));
    if (!passages.length) { say(`<div class="callout warn">${esc(this.t('noPassages'))}</div>`); md.push(this.t('noPassages')); return { markdown: md.join('\n') }; }
    const src = document.createElement('details');
    src.className = 'delib-sources';
    src.innerHTML = `<summary>${esc(this.t('sources'))} (${passages.length})</summary>` +
      passages.map((p, i) => `<div class="delib-src"><span class="cite cite-link" data-n="${i + 1}">[${i + 1}]</span> ${esc(p.docTitle)}${p.articleNum ? ' — ' + esc(p.articleNum) : ''}</div>`).join('');
    src.querySelectorAll('.delib-src .cite').forEach(el => {
      const c = citations[parseInt(el.getAttribute('data-n'), 10) - 1];
      el.onclick = () => App.navInTab({ kind: 'doc', docId: c.docId, article: c.articleNum || null });
    });
    box.appendChild(src);

    /* 3) rounds: members of a round speak in parallel and see all earlier rounds */
    const turns = [];
    for (let round = 1; round <= cfg.rounds; round++) {
      if (stopped()) break;
      say(`${esc(this.t('round'))} ${round}`, 'delib-round');
      md.push(`## ${this.t('round')} ${round}`, '');
      const before = turns.slice();
      const jobs = members.map(role => {
        const prov = this.providerFor(role.id, cfg);
        const el = this.turnEl(role, prov, `${this.t('round')} ${round}`);
        box.appendChild(el);
        const others = roles.filter(r => r.id !== role.id);
        return this.ask(role, prov, this.roundPrompt(role, round, issue, framing, passages, before, others), cfg)
          .then(r => {
            const chk = this.checkCites(r.text, passages.length);
            this.fill(el, chk.text, citations, r.prov);
            return { role, round, roleName: role.name[this.lang()], text: chk.text };
          })
          .catch(() => { el.querySelector('.delib-body').innerHTML = `<div class="hint">${esc(this.t('failed'))}</div>`; return null; });
      });
      const done = (await Promise.all(jobs)).filter(Boolean);
      done.forEach(t => { turns.push(t); md.push(`### ${t.roleName}`, '', t.text, ''); });
      log.scrollTop = log.scrollHeight;
    }

    if (stopped()) { say(esc(this.t('stopped'))); md.push(`*${this.t('stopped')}*`); return { markdown: md.join('\n') }; }

    /* 4) final opinion */
    const finEl = this.turnEl(chair, chairProv, this.t('final'));
    finEl.classList.add('delib-final');
    box.appendChild(finEl);
    let finalText = '';
    try {
      const r = await this.ask(chair, chairProv, this.finalPrompt(issue, framing, passages, turns), cfg);
      finalText = this.checkCites(r.text, passages.length).text;
      this.fill(finEl, finalText, citations, r.prov);
    } catch (e) {
      finEl.querySelector('.delib-body').innerHTML = `<div class="hint">${esc(this.t('failed'))}</div>`;
    }
    md.push(`## ${this.t('final')}`, '', finalText, '');
    /* v1.6.54: verified sources of everything cited in the deliberation, at the end */
    if (typeof AIQ !== 'undefined') {
      const allText = turns.map(t => t.text).join('\n') + '\n' + finalText;
      const list = AIQ.sourcesList(allText, citations);
      if (list.items.length) { md.push('---', '', AIQ.sourcesMd(list), ''); box.appendChild(AIQ.renderSources(list)); }
    }
    md.push('---', `*${this.t('disclaimer')}*`);
    say(`<em>${esc(this.t('disclaimer'))}</em>`, 'delib-disclaimer');
    const markdown = md.join('\n');
    if (typeof Records !== 'undefined') Records.add({ kind: 'deliberation', title: issue, question: issue, markdown, agent: 'deliberation', provider: chairProv ? chairProv.id : '', model: chairProv ? chairProv.model : '', sources: citations });
    return { markdown, citations };
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = { Deliberation, DELIB_ROLES };
