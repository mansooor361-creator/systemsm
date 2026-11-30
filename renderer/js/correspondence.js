'use strict';

/* v1.6.55: Correspondence compliance check — a letter to a state, a government entity, a
   company, a court inquiry… is checked against the laws, regulations, policies, rules and
   international agreements in the knowledge bases (plus the organisation's own policies),
   then the verdict: conflict / no conflict / no conflict with notes / cannot decide.

   1. deterministic screens (personal data, commitments, offers of benefit, competitor
      coordination, confidentiality, deadlines, protocol of the chosen letter type);
   2. every statement of the letter and every screen is searched in the knowledge bases;
   3. with an AI provider, each statement is judged against the numbered passages only
      (grounded JSON), with the article, the reason and the fix; without one, the screens and
      the closest texts are shown and the verdict is limited to "needs review";
   4. optional: a revised, compliant version of the letter. Sources are appended at the end. */

const CORR_TYPES = [
  { id: 'state', ar: 'خطاب إلى دولة / جهة حكومية أجنبية', en: 'Letter to a state / foreign government' },
  { id: 'gov', ar: 'خطاب إلى جهة حكومية', en: 'Letter to a government entity' },
  { id: 'company-gov', ar: 'خطاب من شركة إلى جهة حكومية', en: 'Letter from a company to a government entity' },
  { id: 'company', ar: 'بريد إلكتروني / خطاب إلى شركة', en: 'Email / letter to a company' },
  { id: 'court', ar: 'طلب استفسار أو خطاب إلى المحكمة', en: 'Inquiry or letter to a court' },
  { id: 'other', ar: 'مراسلة أخرى', en: 'Other correspondence' }
];
const CORR_SENDERS = [
  { id: 'company', ar: 'شركة', en: 'Company' },
  { id: 'gov', ar: 'جهة حكومية', en: 'Government entity' },
  { id: 'firm', ar: 'مكتب محاماة / مستشار', en: 'Law firm / adviser' },
  { id: 'person', ar: 'فرد', en: 'Individual' }
];

/* deterministic screens: pattern → issue + the search that finds its legal basis */
const CORR_SCREENS = [
  { id: 'pdata', re: /(\b[12]\d{9}\b|\bSA\d{2}[0-9A-Z]{18,22}\b|(?:\+?966|0)5\d{8}\b|[\w.+-]+@[\w-]+\.[\w.]+|رقم الهوية|رقم الإقامة|جواز السفر|السجل الطبي|الحالة الصحية|passport|national id)/i,
    ar: 'تتضمن المراسلة بيانات شخصية (هوية، حساب، هاتف، بريد، بيانات صحية) — تحقق من الأساس النظامي للإفصاح وحدّه الأدنى.', en: 'The letter contains personal data (ID, account, phone, email, health) — check the legal basis and minimisation.',
    q: 'حماية البيانات الشخصية الإفصاح عن البيانات نقل البيانات خارج المملكة موافقة صاحب البيانات', type: 'data' },
  { id: 'benefit', re: /(هدية|هدايا|عمولة|مكافأة شخصية|تسهيلات خاصة|مقابل تسريع|إكرامية|منفعة|gift|commission|kickback|facilitation)/i,
    ar: 'عرض أو إشارة إلى منفعة أو هدية لموظف عام أو طرف — خطر رشوة أو استغلال نفوذ.', en: 'An offer of benefit or gift — bribery / influence risk.',
    q: 'الرشوة الموظف العام الهدية المنفعة استغلال النفوذ', type: 'law' },
  { id: 'competition', re: /(تحديد الأسعار|توحيد الأسعار|الأسعار المقترحة للمنافس|تقسيم السوق|تقاسم العملاء|عدم المنافسة|اتفاق على عدم التقدم|التنسيق في المناقصة|price fixing|market sharing|bid rigging)/i,
    ar: 'تنسيق محتمل مع منافس (أسعار، تقسيم سوق، مناقصات) — خطر مخالفة نظام المنافسة.', en: 'Possible coordination with a competitor — competition-law risk.',
    q: 'المنافسة الاتفاقات المقيدة للمنافسة تحديد الأسعار تقسيم الأسواق التواطؤ في المنافسات', type: 'law' },
  { id: 'commit', re: /(نتعهد|نلتزم|نضمن|نقر بـ?|نتحمل كامل|نتنازل|على مسؤوليتنا|we undertake|we guarantee|we waive|we accept liability)/i,
    ar: 'تعهد أو إقرار أو تنازل ملزم — تحقق من الصلاحية ومن أثره النظامي والتعاقدي.', en: 'A binding undertaking, admission or waiver — check authority and legal effect.',
    q: 'الإقرار حجية الإقرار التنازل الصلاحية التمثيل النظامي للشركة التوقيع', type: 'law' },
  { id: 'confid', re: /(سري|سرّي|للاستخدام الداخلي|غير قابل للنشر|معلومات داخلية|confidential|internal only|non-public)/i,
    ar: 'معلومات موصوفة بالسرية أو داخلية في مراسلة خارجية — تحقق من جواز الإفصاح.', en: 'Confidential or internal information in an external letter — check disclosure is allowed.',
    q: 'السرية الإفصاح عن المعلومات المعلومات الداخلية الأسرار التجارية', type: 'policy' },
  { id: 'deadline', re: /(خلال\s+\d+|\d+\s*(?:يوم|يومًا|يوما|أيام|ساعة|شهر|أشهر)|مهلة|موعد أقصاه|no later than|within\s+\d+)/i,
    ar: 'المراسلة تحدد مهلة أو تعتمد على موعد — تحقق من المدد النظامية وطريقة احتسابها.', en: 'The letter sets or relies on a deadline — check statutory periods.',
    q: 'المدة النظامية المهلة الاعتراض التظلم احتساب المدة', type: 'regulation' }
];

/* protocol checklist per letter type (practice — shown as checks, not as legal citations) */
const CORR_PROTOCOL = {
  state: [
    ['channel', 'المراسلة مع دولة أو حكومة أجنبية تتم عبر القنوات الرسمية (وزارة الخارجية / البعثة الدبلوماسية) لا مباشرة من شركة أو فرد.', 'Correspondence with a foreign state goes through official channels (foreign ministry / mission), not directly from a company or individual.'],
    ['treaty', 'إن استندت المراسلة إلى اتفاقية دولية فاذكر اسمها ومادتها وتأكد من سريانها بين الدولتين.', 'If the letter relies on a treaty, name it and its article and confirm it is in force between both states.'],
    ['sovereign', 'تجنّب أي عبارة تمسّ السيادة أو تتضمن التزامًا باسم الدولة دون تفويض.', 'Avoid wording touching sovereignty or committing the state without authority.']
  ],
  gov: [
    ['competent', 'وجّه الخطاب إلى الجهة المختصة نظامًا بالموضوع، واذكر المرجع (رقم المعاملة أو القرار).', 'Address the competent authority and cite the reference (file or decision number).'],
    ['basis', 'اذكر السند النظامي للطلب أو الاعتراض والمدة المقررة له.', 'State the legal basis of the request or objection and its period.'],
    ['attach', 'أرفق المستندات التي يتطلبها النظام أو اللائحة للطلب.', 'Attach the documents the law or regulation requires.']
  ],
  'company-gov': [
    ['authority', 'يوقّع الخطاب من له صلاحية تمثيل الشركة (نظام الشركات / عقد التأسيس / التفويض).', 'Signed by a person authorised to represent the company (companies law / articles / power of attorney).'],
    ['cr', 'اذكر بيانات السجل التجاري والرقم الموحد للمنشأة.', 'Include the commercial registration and unified number.'],
    ['competent', 'وجّه الخطاب إلى الجهة المختصة واذكر السند النظامي والمرجع.', 'Address the competent authority with the legal basis and reference.']
  ],
  company: [
    ['competitor', 'إن كان المستلم منافسًا فلا تتبادل معلومات أسعار أو عملاء أو خطط.', 'If the recipient is a competitor, exchange no price, customer or plan information.'],
    ['contract', 'تحقق من بنود السرية والإشعارات في العقد بين الطرفين (العنوان والطريقة المعتمدة).', 'Check the confidentiality and notices clauses of the contract (agreed address and method).'],
    ['without-prejudice', 'في النزاعات: صِف المراسلة «دون الإخلال بالحقوق» عند التفاوض.', 'In disputes, mark negotiation letters "without prejudice".']
  ],
  court: [
    ['exparte', 'لا تتضمن المراسلة محاولة للتأثير على القاضي أو تواصلًا بموضوع الدعوى خارج الإجراءات المقررة.', 'No attempt to influence the judge or ex parte communication on the merits.'],
    ['ref', 'اذكر رقم القضية والدائرة وأطراف الدعوى وصفة مقدم الطلب.', 'Cite the case number, chamber, parties and the applicant\'s capacity.'],
    ['channel', 'قدّم الطلب عبر القناة الإلكترونية أو الإجرائية المعتمدة لدى المحكمة.', 'File through the court\'s approved electronic or procedural channel.']
  ],
  other: []
};

const Corr = {
  L(ar, en) { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? en : ar; },
  lab(o) { return this.L(o.ar, o.en); },

  statements(text) {
    return String(text || '').replace(/\r/g, '')
      .split(/(?<=[.!؟?؛;])\s+|\n+/)
      .map(s => s.replace(/^\s*[-*•\d.)]+\s*/, '').trim())
      .filter(s => s.length >= 18)
      .slice(0, 30);
  },

  screens(text) {
    const out = [];
    CORR_SCREENS.forEach(s => {
      const m = String(text || '').match(s.re);
      if (m) out.push({ id: s.id, type: s.type, issue: this.L(s.ar, s.en), q: s.q, match: m[0] });
    });
    return out;
  },

  scopeOf(kbIds) {
    if (!kbIds || !kbIds.length) return null;
    return new Set(KB.index.filter(e => kbIds.includes(e.kbId)).map(e => e.doc.id));
  },

  /* passages for the statements and screens, unique, best first */
  gather(stmts, screens, opts) {
    const scope = opts.scopeDocIds || this.scopeOf(opts.kbIds);
    const q = (s) => (typeof Training !== 'undefined' ? Training.expandQuery(s) : s);
    const seen = new Map();
    const add = (p, from) => {
      const k = p.docId + '|' + (p.articleNum || '');
      const cur = seen.get(k);
      if (cur) { cur.from.add(from); cur.score = Math.max(cur.score, p.score || 0); return; }
      seen.set(k, { docId: p.docId, docTitle: p.docTitle, articleNum: p.articleNum || '', text: String(p.text || '').slice(0, 1600), score: p.score || 0, from: new Set([from]) });
    };
    stmts.forEach((s, i) => Retrieval.retrieve(q(s), { topK: 3, scopeDocIds: scope }).forEach(p => add(p, 'S' + (i + 1))));
    screens.forEach(sc => Retrieval.retrieve(q(sc.q + ' ' + (opts.country || '')), { topK: 3, scopeDocIds: scope }).forEach(p => add(p, sc.id)));
    if (opts.type === 'state' || opts.type === 'gov' || opts.type === 'company-gov') {
      Retrieval.retrieve(q(`اتفاقية ${opts.country || ''} ${opts.recipient || ''} معاهدة اتفاقية دولية`), { topK: 4, scopeDocIds: scope }).forEach(p => add(p, 'treaty'));
    }
    return [...seen.values()].sort((a, b) => b.from.size - a.from.size || b.score - a.score).slice(0, 18);
  },

  verdictLabel(v) {
    return ({
      conflict: this.L('يوجد تعارض', 'Conflict found'),
      notes: this.L('لا تعارض — مع ملاحظات', 'No conflict — with notes'),
      none: this.L('لا يوجد تعارض', 'No conflict'),
      uncertain: this.L('لا يمكن الجزم — النصوص غير كافية', 'Cannot decide — insufficient texts'),
      review: this.L('يحتاج مراجعة (فحص آلي دون ذكاء اصطناعي)', 'Needs review (automatic screen, no AI)')
    })[v] || v;
  },
  findingLabel(v) {
    return ({ conflict: this.L('تعارض', 'Conflict'), risk: this.L('خطر / ملاحظة', 'Risk / note'), ok: this.L('لا تعارض', 'No conflict'), unknown: this.L('لا نص', 'No text') })[v] || v;
  },
  typeLabel(t) {
    return ({ law: this.L('نظام', 'Law'), regulation: this.L('لائحة / قواعد', 'Regulation / rules'), policy: this.L('سياسة', 'Policy'), treaty: this.L('اتفاقية دولية', 'Treaty'), protocol: this.L('بروتوكول ومراسم', 'Protocol'), data: this.L('بيانات شخصية', 'Personal data') })[t] || t || '';
  },

  parseJson(raw) {
    const s = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(s); } catch { /* fall through */ }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }
    return null;
  },

  /* the whole check — returns a structured result (and its markdown) */
  async check(opts) {
    const text = String(opts.text || '').trim();
    const stmts = this.statements(text);
    if (!stmts.length && text) stmts.push(text.slice(0, 600));
    const screens = this.screens(text);
    const passages = this.gather(stmts, screens, opts);
    const protocol = (CORR_PROTOCOL[opts.type] || []).map(p => ({ id: p[0], text: this.L(p[1], p[2]) }));
    if (opts.type === 'state' && opts.sender && opts.sender !== 'gov') protocol.unshift({ id: 'direct', text: this.L('المرسل ليس جهة حكومية: المراسلة المباشرة مع دولة أجنبية تتطلب عادةً المرور بالقنوات الرسمية.', 'The sender is not a government body: direct correspondence with a foreign state usually needs official channels.'), flag: true });
    const res = { opts, stmts, screens, passages, protocol, findings: [], verdict: 'review', summary: '', ai: false, policyNotes: [] };

    const llm = typeof Agents !== 'undefined' ? Agents.activeLlm() : { ready: false };
    if (llm.ready) {
      const ar = this.L('ar', 'en') === 'ar';
      const tl = CORR_TYPES.find(t => t.id === opts.type) || CORR_TYPES[5];
      const sl = CORR_SENDERS.find(t => t.id === opts.sender) || CORR_SENDERS[0];
      const system = ar
        ? 'أنت مدقق امتثال قانوني للمراسلات الرسمية. تفحص كل عبارة في المراسلة مقابل المقاطع المرقّمة [n] من الأنظمة واللوائح والسياسات والقواعد والاتفاقيات الدولية، ومقابل السياسات الداخلية للجهة إن وُجدت. لا تحكم بتعارض إلا بنص صريح من المقاطع أو السياسات، وإن لم يوجد نص فاجعل الحكم unknown. أخرج JSON صالحًا فقط.'
        : 'You are a legal compliance checker for official correspondence. Check every statement against the numbered passages [n] (laws, regulations, policies, rules, international agreements) and the organisation\'s internal policies if given. Only call a conflict on an explicit text; with no text use unknown. Output valid JSON only.';
      const prompt = [
        `${ar ? 'نوع المراسلة' : 'Type'}: ${this.lab(tl)}`,
        `${ar ? 'المرسل' : 'Sender'}: ${this.lab(sl)}${opts.senderName ? ' — ' + opts.senderName : ''}`,
        `${ar ? 'المستلم' : 'Recipient'}: ${opts.recipient || '—'}`,
        `${ar ? 'الدولة / الاختصاص' : 'Country / jurisdiction'}: ${opts.country || '—'}`,
        opts.policies ? `\n${ar ? 'السياسات الداخلية للجهة (P1…)' : 'Internal policies (P1…)'}:\n${String(opts.policies).split(/\n+/).filter(Boolean).map((p, i) => `P${i + 1}. ${p.trim()}`).join('\n')}` : '',
        `\n${ar ? 'عبارات المراسلة' : 'Statements'}:\n${stmts.map((s, i) => `S${i + 1}. ${s}`).join('\n')}`,
        screens.length ? `\n${ar ? 'إشارات الفحص الآلي' : 'Automatic screens'}:\n${screens.map(s => `- ${s.id}: ${s.issue} («${s.match}»)`).join('\n')}` : '',
        `\n${ar ? 'المقاطع' : 'Passages'}:\n${passages.map((p, i) => `[${i + 1}] ${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}\n${p.text}`).join('\n\n') || '—'}`,
        `\n${ar ? 'أخرج' : 'Output'}: {"verdict":"conflict|notes|none|uncertain","summary":"${ar ? 'خلاصة من سطرين' : '2-line summary'}","findings":[{"s":"S3 ${ar ? 'أو' : 'or'} ${ar ? 'معرّف الإشارة' : 'screen id'}","issue":"${ar ? 'وصف دقيق' : 'precise issue'}","type":"law|regulation|policy|treaty|protocol|data","verdict":"conflict|risk|ok|unknown","cites":[n],"policy":["P1"],"quote":"${ar ? 'النص الحرفي القصير من المقطع' : 'short verbatim text'}","fix":"${ar ? 'الصياغة البديلة المقترحة' : 'suggested rewording'}"}]}`,
        ar ? 'أدرج فقط العبارات التي لها صلة بنص أو خطر؛ verdict العام conflict إن وُجد تعارض واحد على الأقل، وnotes إن وُجدت مخاطر بلا تعارض، وnone إن لم يوجد شيء، وuncertain إن كانت المقاطع لا تغطي موضوع المراسلة.'
          : 'List only statements tied to a text or a risk; overall verdict is conflict if at least one conflict, notes if risks only, none if nothing, uncertain if the passages do not cover the subject.'
      ].filter(Boolean).join('\n');
      try {
        const raw = await Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0.1, maxTokens: 4000, system, messages: [{ role: 'user', content: prompt }] });
        const j = this.parseJson(raw);
        if (j && Array.isArray(j.findings)) {
          res.ai = true;
          res.provider = llm.providerId; res.model = llm.model;
          res.verdict = ['conflict', 'notes', 'none', 'uncertain'].includes(j.verdict) ? j.verdict : 'uncertain';
          res.summary = String(j.summary || '');
          res.findings = j.findings.filter(f => f && f.issue).slice(0, 40).map(f => ({
            s: String(f.s || ''), issue: String(f.issue), type: String(f.type || ''),
            verdict: ['conflict', 'risk', 'ok', 'unknown'].includes(f.verdict) ? f.verdict : 'unknown',
            cites: (Array.isArray(f.cites) ? f.cites : []).map(n => parseInt(n, 10)).filter(n => n >= 1 && n <= passages.length),
            policy: Array.isArray(f.policy) ? f.policy.map(String) : [],
            quote: String(f.quote || ''), fix: String(f.fix || '')
          }));
          /* consistency: a conflict must rest on a cited passage or an internal policy */
          res.findings.forEach(f => { if (f.verdict === 'conflict' && !f.cites.length && !f.policy.length) f.verdict = 'risk'; });
          const hasC = res.findings.some(f => f.verdict === 'conflict');
          const hasR = res.findings.some(f => f.verdict === 'risk') || protocol.some(p => p.flag);
          if (hasC) res.verdict = 'conflict';
          else if (res.verdict === 'conflict') res.verdict = hasR ? 'notes' : 'uncertain';
          else if (res.verdict === 'none' && hasR) res.verdict = 'notes';
        }
      } catch (e) { res.error = String(e && e.message || e); }
    }
    if (!res.ai) {
      res.findings = screens.map(s => ({ s: s.id, issue: s.issue, type: s.type, verdict: 'risk', cites: passages.map((p, i) => p.from.has(s.id) ? i + 1 : 0).filter(Boolean).slice(0, 3), policy: [], quote: '', fix: '' }));
      res.verdict = 'review';
    }
    res.markdown = this.toMarkdown(res);
    if (typeof Records !== 'undefined') Records.add({ kind: 'tool', title: this.L('فحص امتثال مراسلة: ', 'Correspondence check: ') + (opts.recipient || this.lab(CORR_TYPES.find(t => t.id === opts.type) || CORR_TYPES[5])), question: text.slice(0, 1500), markdown: res.markdown, agent: 'correspondence', provider: res.provider || 'screen', model: res.model || '', sources: passages.map(p => ({ docId: p.docId, docTitle: p.docTitle, articleNum: p.articleNum })) });
    return res;
  },

  stmtText(res, sid) {
    const m = /^S(\d+)$/.exec(sid || '');
    if (m) return res.stmts[parseInt(m[1], 10) - 1] || '';
    const sc = res.screens.find(s => s.id === sid);
    return sc ? '«' + sc.match + '»' : '';
  },

  toMarkdown(res) {
    const L = (a, b) => this.L(a, b);
    const t = CORR_TYPES.find(x => x.id === res.opts.type) || CORR_TYPES[5];
    const lines = [`# ${L('فحص امتثال مراسلة', 'Correspondence compliance check')}`, '',
      `## ${L('الحكم', 'Verdict')}: ${this.verdictLabel(res.verdict)}`, '',
      res.summary ? res.summary + '\n' : '',
      `- ${L('نوع المراسلة', 'Type')}: ${this.lab(t)}`,
      res.opts.recipient ? `- ${L('المستلم', 'Recipient')}: ${res.opts.recipient}` : '',
      res.opts.country ? `- ${L('الدولة / الاختصاص', 'Country / jurisdiction')}: ${res.opts.country}` : '',
      ''];
    const rows = res.findings.filter(f => f.verdict !== 'ok');
    if (rows.length) {
      lines.push(`## ${L('نقاط التعارض والملاحظات', 'Conflicts and notes')}`, '',
        `| ${L('العبارة', 'Statement')} | ${L('الحكم', 'Finding')} | ${L('المرجع', 'Basis')} | ${L('السبب', 'Reason')} | ${L('الصياغة المقترحة', 'Suggested wording')} |`,
        '| --- | --- | --- | --- | --- |');
      rows.forEach(f => {
        const cell = (s) => String(s || '—').replace(/\|/g, '\\|').replace(/\n+/g, ' ');
        const basis = [this.typeLabel(f.type), f.cites.map(n => `[${n}]`).join(' '), f.policy.join(' ')].filter(Boolean).join(' ');
        lines.push(`| ${cell(this.stmtText(res, f.s))} | **${this.findingLabel(f.verdict)}** | ${cell(basis)} | ${cell(f.issue + (f.quote ? ' — «' + f.quote + '»' : ''))} | ${cell(f.fix)} |`);
      });
      lines.push('');
    }
    const oks = res.findings.filter(f => f.verdict === 'ok');
    if (oks.length) { lines.push(`## ${L('عبارات لا تعارض فيها', 'Statements with no conflict')}`, '', ...oks.map(f => `- ${this.stmtText(res, f.s)} ${f.cites.map(n => `[${n}]`).join(' ')}`), ''); }
    if (res.protocol.length) { lines.push(`## ${L('قائمة التحقق الإجرائية والبروتوكولية', 'Procedure and protocol checklist')}`, '', ...res.protocol.map(p => `- ${p.flag ? '**' + L('تنبيه', 'Alert') + ':** ' : ''}${p.text}`), ''); }
    if (!res.ai) lines.push(`> ${L('هذا فحص آلي بالقواعد وأقرب النصوص فقط؛ فعّل مزوّد ذكاء اصطناعي للحكم على كل عبارة مقابل النصوص.', 'Automatic screen and closest texts only; enable an AI provider to judge each statement against the texts.')}`, '');
    const body = lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
    return typeof AIQ !== 'undefined' ? AIQ.finalize(body, res.passages).md : body;
  },

  async revise(res) {
    const llm = Agents.activeLlm();
    if (!llm.ready) return '';
    const ar = this.L('ar', 'en') === 'ar';
    const issues = res.findings.filter(f => f.verdict !== 'ok').map(f => `- ${this.stmtText(res, f.s)} → ${f.issue}${f.fix ? ' / ' + f.fix : ''}`).join('\n');
    return Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0.2, maxTokens: 3500,
      system: ar ? 'أنت كاتب مراسلات رسمية وقانونية. أعد صياغة المراسلة كاملة بحيث تزول نقاط التعارض والملاحظات، مع المحافظة على غرضها ونبرتها الرسمية وبنيتها (التحية، الموضوع، المرجع، المتن، الطلب، الختام). لا تضف وقائع جديدة. أخرج نص المراسلة فقط.'
        : 'You write official and legal correspondence. Rewrite the whole letter so every conflict and note is resolved, keeping its purpose, formal tone and structure (salutation, subject, reference, body, request, closing). Add no new facts. Output the letter only.',
      messages: [{ role: 'user', content: `${ar ? 'المراسلة' : 'Letter'}:\n${res.opts.text}\n\n${ar ? 'النقاط المطلوب معالجتها' : 'Points to resolve'}:\n${issues || '—'}\n\n${res.protocol.length ? (ar ? 'قائمة التحقق' : 'Checklist') + ':\n' + res.protocol.map(p => '- ' + p.text).join('\n') : ''}` }] });
  },

  /* result block used by the tool and by AI DaAIx */
  renderResult(res, host) {
    const L = (a, b) => this.L(a, b);
    const box = document.createElement('div');
    box.className = 'corr-result';
    const cls = { conflict: 'bad', notes: 'warn', none: 'good', uncertain: 'muted', review: 'warn' }[res.verdict] || 'muted';
    const counts = ['conflict', 'risk', 'ok', 'unknown'].map(v => [v, res.findings.filter(f => f.verdict === v).length]).filter(x => x[1]);
    box.innerHTML = `
      <div class="corr-verdict ${cls}"><div class="cv-main">${esc(this.verdictLabel(res.verdict))}</div>
        <div class="cv-sub">${counts.map(([v, n]) => `<span>${esc(this.findingLabel(v))}: <b>${n}</b></span>`).join('')}<span>${esc(L('نصوص مرجعية', 'Reference texts'))}: <b>${res.passages.length}</b></span>${res.ai ? `<span>${esc(res.provider + ' / ' + res.model)}</span>` : ''}</div></div>
      <div class="corr-body"></div>
      <div class="pro-actions">
        ${res.ai || (typeof Agents !== 'undefined' && Agents.activeLlm().ready) ? `<button class="primary corr-rev">${esc(L('صياغة نسخة متوافقة', 'Draft a compliant version'))}</button>` : ''}
        <button class="ghost-btn corr-copy">${esc(L('نسخ التقرير', 'Copy report'))}</button>
        <button class="ghost-btn corr-notes">${esc(L('إلى الملاحظات', 'To notes'))}</button>
        <button class="ghost-btn corr-exp">${esc(L('تصدير', 'Export'))}</button>
      </div>
      <div class="corr-revised"></div>`;
    const body = box.querySelector('.corr-body');
    const md = res.markdown.replace(/^# .*\n+## .*\n+/, '');
    body.appendChild(renderMarkdown(md));
    if (typeof Agents !== 'undefined' && Agents.wireCites) Agents.wireCites(body, res.passages);
    box.querySelector('.corr-copy').onclick = () => navigator.clipboard.writeText(res.markdown).then(() => App.toast(I18n.t('copied')));
    box.querySelector('.corr-notes').onclick = async () => { await window.daaix.notesSave({ id: 'corr-' + Date.now(), markdown: res.markdown }); if (typeof Notes !== 'undefined' && Notes.refresh) Notes.refresh(); App.toast(L('حُفظ في الملاحظات', 'Saved to notes')); };
    box.querySelector('.corr-exp').onclick = () => window.daaix.saveText && window.daaix.saveText(L('فحص-امتثال-مراسلة', 'correspondence-check') + '.md', res.markdown);
    const rev = box.querySelector('.corr-rev');
    if (rev) rev.onclick = async () => {
      const slot = box.querySelector('.corr-revised');
      slot.innerHTML = `<span class="hint">${esc(L('جارٍ الصياغة…', 'Drafting…'))}</span>`;
      try {
        const txt = await this.revise(res);
        slot.innerHTML = `<div class="pro-sub">${esc(L('النسخة المتوافقة المقترحة', 'Suggested compliant version'))}</div><textarea class="corr-rev-text" rows="14"></textarea><div class="pro-actions pro-start"><button class="ghost-btn corr-rev-copy">${esc(L('نسخ', 'Copy'))}</button><button class="ghost-btn corr-rev-check">${esc(L('أعد الفحص على النسخة الجديدة', 'Re-check the new version'))}</button></div>`;
        const ta = slot.querySelector('textarea'); ta.value = txt || '';
        slot.querySelector('.corr-rev-copy').onclick = () => navigator.clipboard.writeText(ta.value).then(() => App.toast(I18n.t('copied')));
        slot.querySelector('.corr-rev-check').onclick = async () => {
          const r2 = await this.check(Object.assign({}, res.opts, { text: ta.value }));
          box.replaceWith(this.renderResult(r2, host));
        };
      } catch { slot.innerHTML = `<span class="pro-warn">${esc(L('تعذّرت الصياغة', 'Drafting failed'))}</span>`; }
    };
    return box;
  },

  /* ---------------- the tool ---------------- */
  render(panel) {
    const t = Pro.tool('correspondence');
    const L = (a, b) => this.L(a, b);
    const last = Pro.get('proCorrForm', {});
    const kbs = Pro.enabledKbs();
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row">
          <label class="pro-f">${esc(L('نوع المراسلة', 'Correspondence type'))}<select id="crType">${CORR_TYPES.map(x => `<option value="${x.id}"${last.type === x.id ? ' selected' : ''}>${esc(this.lab(x))}</option>`).join('')}</select></label>
          <label class="pro-f pro-f-s">${esc(L('المرسل', 'Sender'))}<select id="crSender">${CORR_SENDERS.map(x => `<option value="${x.id}"${last.sender === x.id ? ' selected' : ''}>${esc(this.lab(x))}</option>`).join('')}</select></label>
          <label class="pro-f">${esc(L('المستلم', 'Recipient'))}<input id="crRecipient" value="${esc(last.recipient || '')}" placeholder="${esc(L('مثال: وزارة التجارة / شركة … / المحكمة التجارية بالرياض', 'e.g. Ministry of Commerce / … Co. / Commercial Court'))}" /></label>
          <label class="pro-f pro-f-s">${esc(L('الدولة / الاختصاص', 'Country / jurisdiction'))}<input id="crCountry" value="${esc(last.country || '')}" placeholder="${esc(L('السعودية', 'Saudi Arabia'))}" /></label>
        </div>
        <label class="pro-f">${esc(L('نص المراسلة أو المسألة', 'Letter text or the issue'))}<textarea id="crText" rows="10" placeholder="${esc(L('الصق الخطاب أو البريد أو الطلب كاملًا…', 'Paste the full letter, email or request…'))}">${esc(last.text || '')}</textarea></label>
        <details class="corr-adv"${last.policies ? ' open' : ''}><summary>${esc(L('السياسات الداخلية للجهة وقواعد المعرفة المرجعية', 'Internal policies and reference knowledge bases'))}</summary>
          <label class="pro-f">${esc(L('سياسات وتعليمات داخلية (سطر لكل قاعدة) — اختياري', 'Internal policies (one rule per line) — optional'))}<textarea id="crPolicies" rows="4" placeholder="${esc(L('مثال: لا يُرسل أي خطاب لجهة حكومية دون توقيع الرئيس التنفيذي', 'e.g. No letter to a government body without the CEO signature'))}">${esc(last.policies || '')}</textarea></label>
          <div class="pro-checklist pro-inline">${kbs.map(k => `<label><input type="checkbox" class="crKb" value="${esc(k.id)}" ${!last.kbIds || last.kbIds.includes(k.id) ? 'checked' : ''} /> ${esc(Pro.kbName(k))}</label>`).join('')}</div>
        </details>
        <div class="pro-actions"><span class="hint" id="crMsg">${Pro.aiReady() ? '' : Pro.noAi()}</span><button class="primary" id="crRun">${esc(L('افحص التعارض', 'Check for conflicts'))}</button></div>
      </div>
      <div id="crOut"></div>`);
    box.querySelector('#crRun').onclick = async () => {
      const opts = {
        type: box.querySelector('#crType').value, sender: box.querySelector('#crSender').value,
        recipient: box.querySelector('#crRecipient').value.trim(), country: box.querySelector('#crCountry').value.trim(),
        text: box.querySelector('#crText').value.trim(), policies: box.querySelector('#crPolicies').value.trim(),
        kbIds: [...box.querySelectorAll('.crKb:checked')].map(i => i.value)
      };
      const out = box.querySelector('#crOut');
      if (!opts.text) { out.innerHTML = `<p class="pro-warn">${esc(L('الصق نص المراسلة أولًا.', 'Paste the letter first.'))}</p>`; return; }
      await Pro.put('proCorrForm', opts);
      out.innerHTML = `<p class="hint">${esc(L('جارٍ الفحص مقابل الأنظمة واللوائح والسياسات والاتفاقيات…', 'Checking against laws, regulations, policies and treaties…'))}</p>`;
      const res = await this.check(opts);
      out.innerHTML = '';
      out.appendChild(this.renderResult(res, out));
    };
  },

  /* AI DaAIx: "/مراسلة <text>" */
  isCommand(msg) { return /^\/(مراسلة|letter)(?=\s|$)/i.test(String(msg || '').trim()); },
  stripCommand(msg) { return String(msg || '').trim().replace(/^\/(مراسلة|letter)(?=\s|$)\s*/i, ''); },
  guessType(text) {
    const s = String(text || '');
    if (/(المحكمة|الدائرة|فضيلة|القاضي|court|judge)/i.test(s)) return 'court';
    if (/(سفارة|سفير|حكومة|جمهورية|مملكة|دولة|القنصلية|قنصل|embassy|government of|ministry of foreign)/i.test(s)) return 'state';
    if (/(وزارة|هيئة|معالي|سعادة|أمانة|البلدية|ministry|authority)/i.test(s)) return /(شركة|مؤسسة|company)/i.test(s) ? 'company-gov' : 'gov';
    if (/(شركة|السادة|company|dear)/i.test(s)) return 'company';
    return 'other';
  }
};

/* register as a toolbox tool (before the hub and settings read PRO_TOOLS) */
(function registerCorrespondence() {
  if (typeof PRO_TOOLS === 'undefined') return;
  const def = { id: 'correspondence', glyph: '✉', cat: 'compliance', ar: 'فحص امتثال المراسلات', en: 'Correspondence compliance check',
    dar: 'خطاب لدولة أو جهة حكومية، بريد لشركة، طلب للمحكمة: فحص مقابل الأنظمة واللوائح والسياسات والاتفاقيات ثم الحكم: تعارض أو لا تعارض.',
    den: 'A letter to a state or authority, an email to a company, a court inquiry: checked against laws, regulations, policies and treaties — conflict or no conflict.' };
  if (!PRO_TOOLS.some(t => t.id === def.id)) PRO_TOOLS.splice(1, 0, def);
  ProRender.render_correspondence = (panel) => Corr.render(panel);
  if (typeof Tools !== 'undefined') Tools.render_correspondence = (panel) => Corr.render(panel);
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { Corr, CORR_TYPES, CORR_SCREENS };
