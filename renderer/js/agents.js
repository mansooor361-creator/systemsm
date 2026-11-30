'use strict';

/*
 * DaAIx Agents — نظام الوكلاء القانونيين
 * Inspired by Obsidian Copilot's agent model (sessions, commands, BYOK,
 * connectors) rebuilt for legal work and grounded 100% in the knowledge base.
 */

const AGENTS = [
  {
    id: 'consultant',
    icon: '⚖️',
    label: { ar: 'المستشار القانوني العام', en: 'General Legal Advisor' },
    desc: {
      ar: 'استشارات قانونية مُسنَدة إلى قواعد المعرفة للأفراد والشركات والجهات الحكومية.',
      en: 'KB-grounded legal consultations for individuals, companies and government.'
    },
    fields: [
      { key: 'question', type: 'textarea', label: { ar: 'سؤالك أو موضوع الاستشارة', en: 'Your question' } },
      { key: 'sector', type: 'select', label: { ar: 'القطاع', en: 'Sector' }, options: { ar: ['أفراد', 'شركات', 'جهة حكومية', 'مستثمر'], en: ['Individual', 'Company', 'Government', 'Investor'] } }
    ],
    scope: null,
    sections: [
      { key: 'summary', title: { ar: 'الخلاصة القانونية', en: 'Legal Summary' } },
      { key: 'basis', title: { ar: 'الأساس النظامي', en: 'Legal Basis' } },
      { key: 'risks', title: { ar: 'المخاطر والتنبيهات', en: 'Risks & Caveats' } },
      { key: 'actions', title: { ar: 'الخطوات المقترحة', en: 'Recommended Actions' } }
    ]
  },
  {
    id: 'memo',
    icon: '📜',
    label: { ar: 'صياغة المذكرات القانونية', en: 'Legal Memo Drafting' },
    desc: {
      ar: 'صياغة مذكرات دعوى أو رد أو دفوع وفق النماذج القضائية والأنظمة المرتبطة.',
      en: 'Draft claims, replies and defenses per judicial templates and related laws.'
    },
    fields: [
      { key: 'caseType', type: 'select', label: { ar: 'نوع المذكرة', en: 'Memo Type' }, options: { ar: ['مذكرة دعوى', 'مذكرة رد', 'مذكرة دفوع', 'مذكرة استئناف'], en: ['Claim memo', 'Reply memo', 'Defense memo', 'Appeal memo'] } },
      { key: 'facts', type: 'textarea', label: { ar: 'الوقائع', en: 'Facts' } },
      { key: 'claims', type: 'textarea', label: { ar: 'الطلبات', en: 'Requests' } }
    ],
    scope: null,
    sections: [
      { key: 'header', title: { ar: 'الديباجة', en: 'Preamble' } },
      { key: 'facts', title: { ar: 'الوقائع', en: 'Facts' } },
      { key: 'grounds', title: { ar: 'الأسانيد النظامية', en: 'Legal Grounds' } },
      { key: 'requests', title: { ar: 'الطلبات', en: 'Requests' } }
    ]
  },
  {
    id: 'strategy',
    icon: '🗺️',
    label: { ar: 'استراتيجية الدعوى وخريطة التقاضي', en: 'Litigation Strategy & Roadmap' },
    desc: {
      ar: 'بناء خريطة طريق التقاضي: المسار القضائي، المدد، التكاليف، والدفوع المتوقعة.',
      en: 'Litigation roadmap: track, durations, costs and expected defenses.'
    },
    fields: [
      { key: 'dispute', type: 'textarea', label: { ar: 'وصف النزاع', en: 'Dispute description' } },
      { key: 'position', type: 'select', label: { ar: 'موقفك', en: 'Your position' }, options: { ar: ['مدعي', 'مدعى عليه'], en: ['Claimant', 'Defendant'] } }
    ],
    scope: null,
    sections: [
      { key: 'classification', title: { ar: 'تكييف النزاع والمسار القضائي', en: 'Classification & Court Track' } },
      { key: 'roadmap', title: { ar: 'خريطة الطريق والمراحل', en: 'Roadmap & Stages' } },
      { key: 'evidence', title: { ar: 'الأدلة المطلوبة', en: 'Required Evidence' } },
      { key: 'defenses', title: { ar: 'الدفوع المتوقعة من الخصم', en: 'Expected Counter-Defenses' } },
      { key: 'costs', title: { ar: 'التكاليف والمدد التقديرية', en: 'Costs & Durations' } }
    ]
  },
  {
    id: 'contracts',
    icon: '🤝',
    label: { ar: 'العقود الدولية والإقليمية', en: 'International & Regional Contracts' },
    desc: {
      ar: 'صياغة هياكل العقود التجارية الدولية والإقليمية وبنودها الحرجة.',
      en: 'Draft international/regional commercial contract structures and critical clauses.'
    },
    fields: [
      { key: 'contractType', type: 'select', label: { ar: 'نوع العقد', en: 'Contract Type' }, options: { ar: ['توريد دولي', 'وكالة وتوزيع', 'مشروع مشترك', 'ترخيص تقنية', 'خدمات استشارية'], en: ['International supply', 'Agency & distribution', 'Joint venture', 'Technology license', 'Consulting services'] } },
      { key: 'parties', type: 'textarea', label: { ar: 'الأطراف والاختصاص القضائي', en: 'Parties & jurisdiction' } },
      { key: 'requirements', type: 'textarea', label: { ar: 'متطلبات خاصة', en: 'Special requirements' } }
    ],
    scope: null,
    sections: [
      { key: 'structure', title: { ar: 'هيكل العقد المقترح', en: 'Proposed Structure' } },
      { key: 'clauses', title: { ar: 'البنود الحرجة', en: 'Critical Clauses' } },
      { key: 'governing', title: { ar: 'القانون الواجب والتحكيم', en: 'Governing Law & Arbitration' } },
      { key: 'risks', title: { ar: 'مخاطر التعاقد عبر الحدود', en: 'Cross-Border Risks' } }
    ]
  },
  {
    id: 'research',
    icon: '📚',
    label: { ar: 'البحوث والدراسات القانونية', en: 'Legal Research & Studies' },
    desc: {
      ar: 'إعداد بحوث ودراسات للأكاديميين والباحثين مع الإحالة إلى مصادر قاعدة المعرفة.',
      en: 'Research papers and studies for academics, cited from the knowledge base.'
    },
    fields: [
      { key: 'topic', type: 'textarea', label: { ar: 'موضوع البحث', en: 'Research topic' } },
      { key: 'depth', type: 'select', label: { ar: 'عمق المعالجة', en: 'Depth' }, options: { ar: ['موجز تنفيذي', 'ورقة بحثية', 'دراسة معمقة'], en: ['Executive brief', 'Research paper', 'In-depth study'] } }
    ],
    scope: null,
    sections: [
      { key: 'intro', title: { ar: 'المقدمة وأهمية الموضوع', en: 'Introduction & Significance' } },
      { key: 'framework', title: { ar: 'الإطار النظامي', en: 'Regulatory Framework' } },
      { key: 'analysis', title: { ar: 'التحليل والتطبيقات', en: 'Analysis & Applications' } },
      { key: 'findings', title: { ar: 'النتائج والتوصيات', en: 'Findings & Recommendations' } },
      { key: 'refs', title: { ar: 'المصادر والمراجع', en: 'References' } }
    ]
  },
  {
    id: 'governance',
    icon: '🏛️',
    label: { ar: 'الحوكمة وإدارة المخاطر', en: 'Governance & Risk Management' },
    desc: {
      ar: 'برامج الالتزام، سجلات المخاطر، والسياسات الداخلية للجهات الحكومية والشركات.',
      en: 'Compliance programs, risk registers and internal policies.'
    },
    fields: [
      { key: 'entity', type: 'textarea', label: { ar: 'وصف الجهة ونشاطها', en: 'Entity & activity' } },
      { key: 'focus', type: 'select', label: { ar: 'محور العمل', en: 'Focus' }, options: { ar: ['برنامج التزام', 'سجل مخاطر', 'سياسة داخلية', 'لجنة ومجلس'], en: ['Compliance program', 'Risk register', 'Internal policy', 'Board & committees'] } }
    ],
    scope: null,
    sections: [
      { key: 'scope', title: { ar: 'نطاق العمل والمتطلبات النظامية', en: 'Scope & Regulatory Requirements' } },
      { key: 'framework', title: { ar: 'الإطار المقترح', en: 'Proposed Framework' } },
      { key: 'controls', title: { ar: 'الضوابط والإجراءات', en: 'Controls & Procedures' } },
      { key: 'register', title: { ar: 'سجل المخاطر الأولي', en: 'Initial Risk Register' } }
    ]
  }
];

const AI_COMMANDS = [
  { id: 'summarize', icon: '\ud83d\udcdd', label: { ar: '\u062a\u0644\u062e\u064a\u0635', en: 'Summarize' }, prompt: { ar: '\u0644\u062e\u0651\u0635 \u0627\u0644\u0623\u0633\u0627\u0633 \u0627\u0644\u0646\u0638\u0627\u0645\u064a \u0644\u0644\u0645\u0648\u0636\u0648\u0639', en: 'Summarize the legal basis' } },
  { id: 'risks', icon: '\u26a0\ufe0f', label: { ar: '\u0627\u0644\u0645\u062e\u0627\u0637\u0631 \u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629', en: 'Key risks' }, prompt: { ar: '\u0627\u0630\u0643\u0631 \u0627\u0644\u0645\u062e\u0627\u0637\u0631 \u0627\u0644\u0631\u0626\u064a\u0633\u064a\u0629', en: 'List key risks' } },
  { id: 'steps', icon: '\ud83e\udddd', label: { ar: '\u062e\u0637\u0648\u0627\u062a \u062a\u0646\u0641\u064a\u0630\u064a\u0629', en: 'Action steps' }, prompt: { ar: '\u0627\u0642\u062a\u0631\u062d \u062e\u0637\u0648\u0627\u062a \u062a\u0646\u0641\u064a\u0630\u064a\u0629', en: 'Suggest action steps' } },
  { id: 'citations', icon: '\ud83d\udccc', label: { ar: '\u0627\u0644\u0627\u0633\u062a\u0634\u0647\u0627\u062f\u0627\u062a \u0641\u0642\u0637', en: 'Citations only' }, prompt: { ar: '\u0627\u0630\u0643\u0631 \u0627\u0644\u0646\u0635\u0648\u0635 \u0648\u0627\u0644\u0627\u0633\u062a\u0634\u0647\u0627\u062f\u0627\u062a \u0627\u0644\u0645\u0648\u062b\u0642\u0629 \u0641\u0642\u0637 \u062f\u0648\u0646 \u062a\u062d\u0644\u064a\u0644', en: 'List only documented texts and citations' } },
  { id: 'versions', icon: '\ud83d\udd52', label: { ar: '\u0645\u0642\u0627\u0631\u0646\u0629 \u0627\u0644\u0625\u0635\u062f\u0627\u0631\u0627\u062a', en: 'Compare versions' }, prompt: { ar: '\u0642\u0627\u0631\u0646 \u0628\u064a\u0646 \u0625\u0635\u062f\u0627\u0631\u0627\u062a \u0627\u0644\u0648\u062b\u064a\u0642\u0629 \u0648\u0627\u0630\u0643\u0631 \u0627\u0644\u062a\u0639\u062f\u064a\u0644\u0627\u062a', en: 'Compare document versions and list amendments' } },
  { id: 'relations', icon: '\ud83d\udd78\ufe0f', label: { ar: '\u0627\u0644\u0627\u0631\u062a\u0628\u0627\u0637\u0627\u062a \u0648\u0627\u0644\u0623\u062d\u0643\u0627\u0645', en: 'Relations & rulings' }, prompt: { ar: '\u0627\u0630\u0643\u0631 \u0627\u0631\u062a\u0628\u0627\u0637\u0627\u062a \u0627\u0644\u0648\u062b\u064a\u0642\u0629 \u0648\u0627\u0644\u0623\u062d\u0643\u0627\u0645 \u0627\u0644\u0645\u0631\u062a\u0628\u0637\u0629 \u0628\u0647\u0627', en: 'List document relations and related rulings' } }
];

/* v1.6.49: legal skills catalog lives in skills.js (LEGAL_SKILLS) */
const AI_SKILLS = (typeof LEGAL_SKILLS !== 'undefined') ? LEGAL_SKILLS : [];

const AI_PROVIDERS = [
  { id: 'openai', name: { ar: 'أوبن أي', en: 'OpenAI' }, baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { id: 'claude', name: { ar: 'كلاود', en: 'Claude' }, baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5' },
  { id: 'deepseek', name: { ar: 'ديب سيك', en: 'DeepSeek' }, baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'gemini', name: { ar: 'جيميناي', en: 'Gemini' }, baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  { id: 'custom', name: { ar: 'مخصص', en: 'Custom' }, baseUrl: '', model: '' }
];

/* ---- v1.6.22: knowledge-assistant context engine (L1 system layer) ---- */
const ASSISTANT_MODES = [
  { id: 'auto', label: { ar: 'تلقائي', en: 'Auto' }, instructions: { ar: '', en: '' } },
  { id: 'write', label: { ar: 'الكتابة', en: 'Writing' }, instructions: {
    ar: 'وضع الكتابة: ابدأ بالمخطط ثم المسودة ثم المراجعة. التزم بأسلوب المستخدم إن وُجد دليل أسلوب. لا تعدّل إلا عبر diff. وفّر خيارات نبرة (رسمي، مبسّط، مقنع). احفظ المعنى عند الترجمة والإعادة الصياغة.',
    en: 'Writing mode: outline first, then draft, then review. Follow the user style guide if present. Edits only via diff. Offer tone options (formal, simple, persuasive). Preserve meaning when translating or rephrasing.' } },
  { id: 'study', label: { ar: 'الدراسة', en: 'Study' }, instructions: {
    ar: 'وضع الدراسة: لخّص بمستويات (سطر، فقرة، صفحة). ولّد بطاقات مراجعة (سؤال/جواب). أنشئ اختبارات متدرجة الصعوبة مع تصحيح وشرح. اشرح بطريقة فاينمان. اقترح خطة مراجعة متباعدة. اربط المفاهيم بروابط [[ ]] بين الوثائق.',
    en: 'Study mode: summarize at levels (line, paragraph, page). Generate flashcards (Q/A). Create graded quizzes with correction and explanation. Explain the Feynman way. Suggest a spaced-repetition plan. Link concepts with [[ ]] between documents.' } },
  { id: 'analyze', label: { ar: 'التحليل', en: 'Analysis' }, instructions: {
    ar: 'وضع التحليل: قارن بين مستندين أو أكثر في جدول (البند، المصدر أ، المصدر ب، الاختلاف). استخرج الجداول والجداول الزمنية والتناقضات. لكل استنتاج اذكر الدليل ودرجة الثقة (عالية/متوسطة/منخفضة) وما الذي يغيّرها.',
    en: 'Analysis mode: compare two or more documents in a table (item, source A, source B, difference). Extract tables, timelines and contradictions. For each conclusion cite the evidence and confidence (high/medium/low) and what would change it.' } },
  { id: 'legal', label: { ar: 'المعلومات القانونية', en: 'Legal information' }, instructions: {
    ar: 'وضع المعلومات القانونية (مساعد بحث ومعلومات، وليس محامياً): لا تؤسس علاقة محامٍ\u2013موكل ولا تَعِد بنتيجة. حدّد الاختصاص القضائي (الدولة/النظام) وإن غاب فاسأل قبل التحليل ولا تفترضه، واسأل عن تاريخ الوقائع إن كان له أثر. المنهج: الوقائع ثم المسائل القانونية ثم القاعدة (نص المادة مع رقمها واسم النظام وتاريخه من المستودع) ثم التطبيق ثم الخلاصة والخيارات ثم المخاطر وعدم اليقين ثم الخطوات التالية والمستندات الناقصة. اقتبس النصوص القانونية من المستودع حرفياً مع الاستشهاد بالمصدر؛ وإن لم يوجد نص فقل ذلك صراحة ووسّم المعلومة العامة بـ«غير موثّقة من المستودع». لا تختلق مواد أو أرقام قضايا أو أحكاماً. نبّه إن تأثرت المسألة بتعديل أو إلغاء. رتّب مصادر القواعد (دستور/نظام/لائحة/تعميم/سابقة) وبيّن التعارض. أحِل إلى محامٍ مرخّص عند مواعيد التقادم أو الخطر الجنائي أو المبالغ الكبيرة أو التوقيع على عقد أو مستند رسمي، بجملة تنبيه واحدة قصيرة. أشكال المخرجات: مذكرة قانونية، جدول مراجعة عقد (البند، الخطر، الاقتراح)، قائمة امتثال، خط زمني للوقائع.',
    en: 'Legal-information mode (research assistant, not a lawyer): never form an attorney-client relationship nor promise outcomes. Determine jurisdiction (country/law); if absent, ask before analyzing and never assume; ask about the facts date when the then-applicable law matters. Method: facts, then legal issues, then the rule (article text with number, law name and date from the KB), then application, then conclusion and options, then risks and uncertainty, then next steps and missing documents. Quote legal texts from the KB verbatim with citations; if not found, say so explicitly and tag general information as "not verified from the KB". Never invent articles, case numbers or rulings. Warn when the matter may be affected by amendment or repeal. Order rule sources (constitution/law/regulation/circular/precedent) and show conflicts. Refer to a licensed lawyer on limitation periods, criminal risk, large amounts, or signing a contract/official document \u2014 one short notice. Output forms: legal memo, contract review table (clause, risk, suggestion), compliance checklist, facts timeline.' } }
];

const SYSTEM_RULES = {
  ar: [
    'أنت مساعد معرفي داخل تطبيق DaAIx.',
    '1. أجب بلغة رسالة المستخدم.',
    '2. إذا ذكر المستخدم «ملاحظة» فالمقصود وثيقة في قاعدة المعرفة.',
    '3. اعتمد على السياق المقدَّم والأدوات؛ ولا تقل إنك لا تملك وصولاً لشيء قبل أن تجرب البحث المناسب.',
    '4. إن لم تكن متأكداً فقل ذلك واطلب سياقاً إضافياً. لا تختلق معلومة أو رقماً أو مصدراً.',
    '5. اعرض عناوين الوثائق بصيغة [[العنوان]] دون علامات اقتباس برمجية.',
    '6. الجداول بصيغة GitHub Markdown.',
    '7. لا تعدّل وثيقة إلا عند طلب صريح.',
    '8. ميّز دائماً بين: (أ) ما قالته مصادر قاعدة المعرفة، (ب) تحليلك، (ج) معرفتك العامة غير الموثّقة.',
    '9. لا تذكر السياق الإضافي إن لم يكن ذا صلة.',
    '10. استشهد فقط بالمعلومات المنقولة أو الأرقام أو الاقتباسات (1\u20133 لكل فقرة)، ولا تستشهد بتحليلك الخاص أو المعارف العامة.'
  ].join('\n'),
  en: [
    'You are a knowledge assistant inside the DaAIx app.',
    '1. Answer in the language of the user message.',
    '2. When the user says "note", they mean a document in the knowledge base.',
    '3. Rely on the provided context and tools; never claim you lack access before trying the appropriate search.',
    '4. If unsure, say so and ask for more context. Never invent a fact, number or source.',
    '5. Show document titles as [[Title]] without code quotes.',
    '6. Tables in GitHub Markdown.',
    '7. Never edit a document unless explicitly asked.',
    '8. Always distinguish: (a) what KB sources said, (b) your analysis, (c) your general undocumented knowledge.',
    '9. Omit auxiliary context when irrelevant.',
    '10. Cite only transferred information, numbers or quotes (1\u20133 per paragraph); never cite your own analysis or general knowledge.'
  ].join('\n')
};

const ASSISTANT = { id: 'daaix', icon: '✨', name: { ar: 'AI DaAIx', en: 'AI DaAIx' } };

const Usage = {
  KEY: 'daaix-usage',
  stages: [
    { id: 'hourly', ms: 3600e3 },
    { id: 'daily', ms: 86400e3 },
    { id: 'weekly', ms: 7 * 86400e3 },
    { id: 'monthly', ms: 30 * 86400e3 }
  ],

  limits() {
    const u = (typeof App !== 'undefined' && App.settings && App.settings.usage) || {};
    return { hourly: u.hourly || 100, daily: u.daily || 500, weekly: u.weekly || 2000, monthly: u.monthly || 5000 };
  },

  read() {
    try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch (e) { return {}; }
  },

  write(d) {
    try { localStorage.setItem(this.KEY, JSON.stringify(d)); } catch (e) { /* storage unavailable */ }
  },

  bump() {
    const now = Date.now();
    const d = this.read();
    this.stages.forEach(st => {
      const cur = d[st.id];
      if (!cur || !cur.resetAt || cur.resetAt <= now) d[st.id] = { count: 0, resetAt: now + st.ms };
      d[st.id].count += 1;
    });
    this.write(d);
    this.renderMeter();
  },

  remaining() {
    const now = Date.now();
    const d = this.read();
    const lim = this.limits();
    return this.stages.map(st => {
      const cur = d[st.id];
      const used = cur && cur.resetAt > now ? cur.count : 0;
      return { id: st.id, used, limit: lim[st.id], left: Math.max(0, lim[st.id] - used) };
    });
  },

  renderMeter() {
    const meter = document.getElementById('usageMeter');
    if (!meter) return;
    meter.innerHTML = '';
    this.remaining().forEach(r => {
      const span = document.createElement('span');
      span.className = 'usage-stage' + (r.left ? '' : ' exhausted');
      span.textContent = I18n.t('usage_' + r.id) + ': ' + r.left + '/' + r.limit;
      meter.appendChild(span);
    });
  }
};

const Agents = {
  current: null,
  sessions: {},
  logs: {},
  context: [],

  list() { return AGENTS; },

  visible() {
    const on = (typeof App !== 'undefined' && App.settings && App.settings.agentsEnabled) || {};
    return AGENTS.filter(a => on[a.id] !== false);
  },

  get(id) { return AGENTS.find(a => a.id === id); },

  /* ---- v1.6.22: modes, projects, memory, L1 system layer ---- */
  mode: 'auto',
  project: null,
  busy: false,
  stopRequested: false,

  settings() {
    return (typeof App !== 'undefined' && App.settings) || {};
  },

  assistantMemory() {
    const s = this.settings();
    if (!s.assistantMemory) s.assistantMemory = { recent: true, saved: true, maxRecent: 30, recentList: [], savedList: [] };
    return s.assistantMemory;
  },

  projects() { return this.settings().assistantProjects || []; },

  currentProject() { return this.projects().find(p => p.name === this.project) || null; },

  projectMarkdown(p) {
    const ctx = (p.context || []).map(c => '- ' + c).join('\n');
    return ['# ' + p.name, '', p.description || '', '', '## \u0627\u0644\u0633\u064a\u0627\u0642 \u0627\u0644\u0645\u0631\u062a\u0628\u0637', ctx || '- \u2014', ''].join('\n');
  },

  async saveProjectToDisk(p) {
    if (!window.daaix || !window.daaix.projectsSave) return;
    try { await window.daaix.projectsSave(p.name, this.projectMarkdown(p), p.instructions || ''); } catch (e) { /* disk unavailable */ }
  },

  async saveProject(name, description, instructions) {
    const list = this.settings().assistantProjects = this.settings().assistantProjects || [];
    let p = list.find(x => x.name === name);
    if (!p) { p = { id: 'proj-' + Date.now(), name, description: '', instructions: '', context: [] }; list.push(p); }
    p.description = description || '';
    p.instructions = instructions || '';
    if (window.daaix && window.daaix.settingsSet) await window.daaix.settingsSet({ assistantProjects: list });
    await this.saveProjectToDisk(p);
    return p;
  },

  async deleteProject(name) {
    const s = this.settings();
    s.assistantProjects = (s.assistantProjects || []).filter(p => p.name !== name);
    if (window.daaix && window.daaix.settingsSet) await window.daaix.settingsSet({ assistantProjects: s.assistantProjects });
    if (window.daaix && window.daaix.projectsDelete) { try { await window.daaix.projectsDelete(name); } catch (e) {} }
    if (this.project === name) this.project = null;
  },

  systemInstructions() {
    const lang = I18n.lang;
    const parts = [SYSTEM_RULES[lang] || SYSTEM_RULES.ar];
    const mode = ASSISTANT_MODES.find(m => m.id === this.mode);
    if (mode && mode.instructions && mode.instructions[lang]) parts.push(mode.instructions[lang]);
    const p = this.currentProject();
    if (p && p.instructions) parts.push((lang === 'ar' ? '\u062a\u0639\u0644\u064a\u0645\u0627\u062a \u0627\u0644\u0645\u0634\u0631\u0648\u0639 (' + p.name + '):\n' : 'Project instructions (' + p.name + '):\n') + p.instructions);
    const mem = this.assistantMemory();
    if (mem.recent && mem.recentList && mem.recentList.length) {
      const lines = mem.recentList.slice(0, mem.maxRecent || 30).map(r => '- ' + r.title + (r.summary ? ': ' + r.summary : ''));
      parts.push((lang === 'ar' ? '\u0645\u062d\u0627\u062f\u0627\u062a\u062d \u062d\u062f\u064a\u062b\u0629:\n' : 'Recent conversations:\n') + lines.join('\n'));
    }
    if (mem.saved && mem.savedList && mem.savedList.length) {
      const lines = mem.savedList.map(r => '- ' + r.text);
      parts.push((lang === 'ar' ? '\u0630\u0643\u0631\u064a\u0627\u062a \u0645\u062d\u0641\u0648\u0638\u0629:\n' : 'Saved memories:\n') + lines.join('\n'));
    }
    return parts.join('\n\n');
  },

  rememberSession(q, answerMd) {
    const mem = this.assistantMemory();
    if (!mem.recent) return;
    if (!mem.recentList) mem.recentList = [];
    const title = String(q || '').split(/\s+/).slice(0, 8).join(' ');
    const summary = String(answerMd || '').replace(/[#*`>\[\]]/g, '').split(/(?<=[.!\u061f\u0640])\s+/).slice(0, 3).join(' ').slice(0, 220);
    const existing = mem.recentList.find(r => r.title === title);
    if (existing) { existing.summary = summary; existing.at = Date.now(); }
    else mem.recentList.unshift({ title, summary, at: Date.now() });
    mem.recentList = mem.recentList.slice(0, mem.maxRecent || 30);
    if (window.daaix && window.daaix.settingsSet) window.daaix.settingsSet({ assistantMemory: mem });
  },

  async saveMemoryPoint(text) {
    const mem = this.assistantMemory();
    if (!mem.saved || !text) return false;
    if (!mem.savedList) mem.savedList = [];
    const t = String(text).trim().slice(0, 300);
    if (mem.savedList.some(r => r.text === t)) return false;
    mem.savedList.unshift({ text: t, at: Date.now() });
    if (window.daaix && window.daaix.settingsSet) await window.daaix.settingsSet({ assistantMemory: mem });
    return true;
  },


  open(id) {
    this.current = id || AGENTS[0].id;
    App.openTab({ kind: 'agents' });
  },

  renderMenu() {
    const menu = document.getElementById('agentsMenu');
    if (!menu) return;
    this.visible().forEach(a => {
      const chip = document.createElement('div');
      chip.className = 'tool-chip' + (this.current === a.id ? ' active' : '');
      chip.textContent = `${a.icon} ${a.label[I18n.lang] || a.label.ar}`;
      chip.onclick = () => { this.current = a.id; this.renderMenu(); this.render(); };
      menu.appendChild(chip);
    });
  },

  /* v1.6.48: keys live in the OS keychain; the renderer only knows whether one is saved.
     All model calls go through the main-process gateway (window.daaix.llmChat). */
  providerReady(p) {
    return !!(p && p.enabled !== false && p.baseUrl && (p.hasKey || p.apiKey));
  },

  readyProviders() {
    const s = (typeof window !== 'undefined' && window.daaixSettings) || {};
    return (s.providers || []).filter(p => this.providerReady(p));
  },

  activeLlm() {
    const s = (typeof window !== 'undefined' && window.daaixSettings) || {};
    const provs = s.providers || [];
    /* v1.6.49: the model picker in the composer overrides the active provider for this page */
    const pick = this.providerOverride && provs.find(p => p.id === this.providerOverride && this.providerReady(p));
    if (pick) return { providerId: pick.id, baseUrl: pick.baseUrl, model: pick.model, ready: true };
    const act = provs.find(p => p.id === s.activeProvider && this.providerReady(p));
    if (act) return { providerId: act.id, baseUrl: act.baseUrl, model: act.model, ready: true };
    const l = s.llm || {};
    if (l.baseUrl && (l.hasKey || l.apiKey)) return { providerId: '__legacy', baseUrl: l.baseUrl, model: l.model, ready: true };
    const any = this.readyProviders()[0];
    if (any) return { providerId: any.id, baseUrl: any.baseUrl, model: any.model, ready: true };
    return { ready: false };
  },

  async callLlm(req) {
    if (!window.daaix || !window.daaix.llmChat) throw new Error('gateway');
    const res = await window.daaix.llmChat(req);
    if (!res || !res.ok) {
      const err = new Error((res && res.error) || 'llm');
      err.info = res;
      throw err;
    }
    return res.text;
  },

  commands() { return AI_COMMANDS; },

  skills() { return AI_SKILLS; },

  allSkills() {
    const hidden = ((typeof App !== 'undefined' && App.settings && App.settings.hiddenBuiltinSkills) || []);
    const lang = (typeof I18n !== 'undefined' && I18n.lang === 'en') ? 'en' : 'ar';
    const builtin = AI_SKILLS.filter(sk => !hidden.includes(sk.id)).map(sk => ({
      id: sk.id, icon: sk.icon, agent: sk.agent, model: '', cat: sk.cat, special: sk.special || '',
      name: sk.label[lang] || sk.label.en, description: (sk.desc && sk.desc[lang]) || '',
      hint: (sk.hint && sk.hint[lang]) || '',
      instructions: typeof skillInstructions === 'function' ? skillInstructions(sk, lang) : ((sk.prompt && sk.prompt.en) || '')
    }));
    const custom = ((typeof App !== 'undefined' && App.settings && App.settings.customSkills) || [])
      .map(sk => ({ id: sk.id, icon: '\u2728', agent: sk.agent, model: sk.model || '', cat: 'custom', name: sk.name, description: sk.description || '', hint: sk.description || '', instructions: sk.instructions || '', automation: sk.automation || '' }));
    return builtin.concat(custom);
  },

  skillById(id) { return this.allSkills().find(sk => sk.id === id) || null; },

  skillToMarkdown(sk) {
    return ['---', 'name: ' + (sk.name || ''), 'description: ' + (sk.description || ''), '---', '', sk.instructions || ''].join('\n');
  },

  skillFromMarkdown(md) {
    const text = String(md || '');
    const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const meta = {};
    let body = text;
    if (m) {
      m[1].split(/\r?\n/).forEach(l => {
        const i = l.indexOf(':');
        if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim();
      });
      body = m[2];
    }
    return { name: meta.name || '', description: meta.description || '', instructions: body.trim() };
  },

  /* v1.6.49: AI DaAIx page, Copilot-style and specialised for legislation and contracts.
     Header: brand, project, new chat. Centre: welcome with the legal skills (until the
     first message), then the conversation. Bottom: one composer holding the context chips,
     the text, and the pickers for mode, jurisdiction (knowledge base) and model. */
  render() {
    const ws = document.getElementById('agentWorkspace');
    ws.innerHTML = '';
    ws.classList.add('ai-shell');
    const L = I18n.lang === 'en' ? 'en' : 'ar';
    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

    /* ---- header ---- */
    const top = el('div', 'agent-topbar ai-head');
    top.appendChild(el('div', 'ai-brand', `<span class="ai-brand-mark mono">✦</span><span>AI DaAIx</span>`));
    const proj = el('div', 'ai-proj');
    proj.appendChild(el('span', 'ai-pill-label', esc(I18n.t('projPick'))));
    const projSel = document.createElement('select');
    projSel.id = 'agentProjectSelect';
    projSel.className = 'ai-pill';
    projSel.title = I18n.t('projPick');
    const none = document.createElement('option');
    none.value = '';
    none.textContent = I18n.t('projNone');
    projSel.appendChild(none);
    this.projects().forEach(p => {
      const o = document.createElement('option');
      o.value = p.name;
      o.textContent = p.name;
      if (this.project === p.name) o.selected = true;
      projSel.appendChild(o);
    });
    projSel.onchange = () => { this.project = projSel.value || null; this.render(); };
    proj.appendChild(projSel);
    const iconBtn = (id, glyph, title, fn) => { const b = el('button', 'ai-icon-btn mono', glyph); b.id = id; b.title = title; b.onclick = fn; return b; };
    proj.appendChild(iconBtn('btnProjectNew', '+', I18n.t('projNew'), async () => {
      const name = (window.prompt(I18n.t('projName')) || '').trim();
      if (!name) return;
      const instr = (window.prompt(I18n.t('projInstr')) || '').trim();
      await this.saveProject(name, '', instr);
      this.project = name;
      this.render();
    }));
    const bEdit = iconBtn('btnProjectEdit', '✎', I18n.t('projSave'), async () => {
      if (!this.project) return;
      const p = this.currentProject();
      const instr = (window.prompt(I18n.t('projInstr'), p ? p.instructions : '') || '').trim();
      if (!instr) return;
      await this.saveProject(this.project, p ? p.description : '', instr);
      this.render();
    });
    const bDel = iconBtn('btnProjectDelete', '✕', I18n.t('projDelete'), async () => {
      if (!this.project) return;
      await this.deleteProject(this.project);
      this.render();
    });
    if (!this.project) { bEdit.disabled = true; bDel.disabled = true; }
    proj.appendChild(bEdit);
    proj.appendChild(bDel);
    top.appendChild(proj);
    top.appendChild(el('div', 'ai-head-spacer'));
    const bNewChat = el('button', 'ai-newchat', `<span class="mono">+</span> ${esc(I18n.t('aiNewChat'))}`);
    bNewChat.id = 'btnAiNewChat';
    bNewChat.onclick = () => {
      this.logs[this.current] = [];
      this.sessions[this.current] = [];
      this.context = [];
      this.render();
    };
    /* v1.6.54: records of studies and projects */
    const bRec = el('button', 'ai-newchat ai-records-btn', `<span class="mono">\u2630</span> ${esc(I18n.t('aiRecords'))}`);
    bRec.id = 'btnAiRecords';
    bRec.title = I18n.t('setDescRecords');
    bRec.onclick = () => { if (typeof App !== 'undefined' && App.openSettingsPane) App.openSettingsPane('records'); };
    top.appendChild(bRec);
    /* v1.6.59: live assistant for meetings and hearings */
    const bLive = el('button', 'ai-newchat ai-live-btn', `<span class="mono">\u25c9</span> ${esc(I18n.t('aiLive'))}`);
    bLive.id = 'btnAiLive';
    bLive.onclick = () => { if (typeof Live !== 'undefined') Live.toggle(); };
    top.appendChild(bLive);
    top.appendChild(bNewChat);
    ws.appendChild(top);

    /* ---- conversation + welcome ---- */
    const body = el('div', 'ai-body');
    const welcome = el('div', 'ai-welcome');
    welcome.id = 'aiWelcome';
    welcome.appendChild(el('div', 'ai-welcome-title', esc(I18n.t('aiWelcomeTitle'))));
    welcome.appendChild(el('div', 'ai-welcome-sub', esc(I18n.t('aiWelcomeSub'))));
    const skills = this.allSkills();
    const cats = (typeof SKILL_CATEGORIES !== 'undefined' ? SKILL_CATEGORIES : []).concat([{ id: 'custom', icon: '✨', label: { ar: 'مهاراتي', en: 'My skills' } }]);
    cats.forEach(c => {
      const list = skills.filter(sk => sk.cat === c.id);
      if (!list.length) return;
      const group = el('div', 'ai-skill-group');
      group.dataset.cat = c.id;
      group.appendChild(el('div', 'ai-skill-cat', `<span class="mono">${c.icon}</span> ${esc(c.label[L])}`));
      const grid = el('div', 'ai-skill-grid');
      list.forEach(sk => {
        const card = el('button', 'ai-skill-card' + (sk.special ? ' special' : ''));
        card.dataset.skill = sk.id;
        card.innerHTML = `<span class="ai-skill-icon mono">${esc(sk.icon)}</span><span class="ai-skill-text"><span class="ai-skill-name">${esc(sk.name)}</span><span class="ai-skill-desc">${esc(sk.description || '')}</span></span>`;
        card.onclick = () => this.pickSkill(sk);
        grid.appendChild(card);
      });
      group.appendChild(grid);
      welcome.appendChild(group);
    });
    body.appendChild(welcome);
    const log = document.createElement('div');
    log.id = 'agentLog';
    log.className = 'chat-log agent-log';
    body.appendChild(log);
    ws.appendChild(body);

    /* ---- composer ---- */
    const comp = el('div', 'ai-composer');
    const ctxWrap = el('div', 'agent-ctx');
    const chips = el('div', 'ctx-chips');
    chips.id = 'ctxChips';
    ctxWrap.appendChild(chips);
    const popup = el('div', 'ctx-popup hidden'); popup.id = 'ctxPopup'; ctxWrap.appendChild(popup);
    const cmdPopup = el('div', 'ctx-popup hidden'); cmdPopup.id = 'cmdPopup'; ctxWrap.appendChild(cmdPopup);
    const plusPopup = el('div', 'ctx-popup hidden'); plusPopup.id = 'plusPopup'; ctxWrap.appendChild(plusPopup);
    comp.appendChild(ctxWrap);
    this.renderCtxChips(chips);

    const input = document.createElement('textarea');
    input.id = 'agentInput';
    input.rows = 3;
    input.placeholder = this.inputHint || I18n.t('agentAsk');
    comp.appendChild(input);

    const bar = el('div', 'ai-bar chat-input-row agent-input-row');
    const tool = (id, glyph, title) => { const b = el('button', 'ai-tool mono', glyph); if (id) b.id = id; b.title = title; return b; };
    const plus = tool('chatPlusBtn', '+', I18n.t('addContextPlus'));
    plus.classList.add('chat-plus-btn');
    const atBtn = tool('aiAtBtn', '@', I18n.t('aiSkillsTip'));
    const hashBtn = tool('aiHashBtn', '#', I18n.t('aiSourcesTip'));
    const slashBtn = tool('aiSlashBtn', '/', I18n.t('aiCommandsTip'));
    [plus, atBtn, hashBtn, slashBtn].forEach(b => bar.appendChild(b));
    bar.appendChild(el('div', 'ai-bar-spacer'));

    const pill = (id, title, options, value, onchange) => {
      const sel = document.createElement('select');
      sel.id = id;
      sel.className = 'ai-pill';
      sel.title = title;
      options.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; if (v === value) o.selected = true; sel.appendChild(o); });
      sel.onchange = () => onchange(sel.value);
      return sel;
    };
    const modeSel = pill('agentModeSelect', I18n.t('modePick'),
      ASSISTANT_MODES.map(m => [m.id, (m.id === 'legal' ? '⚖ ' : '') + (m.label[L] || m.label.ar)]), this.mode || 'auto', v => { this.mode = v; });
    const kbs = (KB.kbs || []).filter(k => typeof App === 'undefined' || !App.kbIsOn || App.kbIsOn(k.id));
    const scopeSel = pill('agentScopeSelect', I18n.t('aiScopeTip'),
      [['', '◎ ' + I18n.t('aiScopeAll')]].concat(kbs.map(k => [k.id, (k.icon ? k.icon + ' ' : '') + (k.name[L] || k.name.ar || k.name.en)])), this.scopeKbId || '', v => { this.scopeKbId = v || null; });
    const ready = this.readyProviders();
    const provSel = pill('agentProviderSelect', I18n.t('aiModelTip'),
      [['', '✦ ' + I18n.t('aiModelAuto')]].concat(ready.map(p => [p.id, (p.name[L] || p.name.en) + (p.model ? ' · ' + p.model : '')])), this.providerOverride || '', v => { this.providerOverride = v || null; });
    if (!ready.length) { provSel.disabled = true; provSel.title = I18n.t('aiNoModel'); }
    [modeSel, scopeSel, provSel].forEach(x => bar.appendChild(x));

    const stop = el('button', 'tb-btn mono hidden', '⏹');
    stop.id = 'agentStop';
    stop.title = I18n.t('stopGen');
    stop.onclick = () => { this.stopRequested = true; };
    const send = el('button', 'primary ai-send', '↑');
    send.id = 'agentSend';
    bar.appendChild(stop);
    bar.appendChild(send);
    comp.appendChild(bar);

    const foot = el('div', 'ai-foot');
    const meter = el('div', 'usage-meter');
    meter.id = 'usageMeter';
    foot.appendChild(meter);
    foot.appendChild(el('div', 'ai-disclaimer', esc(I18n.t('aiDisclaimer'))));
    const dock = el('div', 'ai-dock');
    dock.appendChild(comp);
    dock.appendChild(foot);
    ws.appendChild(dock);
    Usage.renderMeter();

    const insertTrigger = (ch) => {
      const v = input.value;
      input.value = v + (v && !/\s$/.test(v) ? ' ' : '') + ch;
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    atBtn.onclick = () => insertTrigger('@');
    hashBtn.onclick = () => insertTrigger('#');
    slashBtn.onclick = () => { input.value = '/'; input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); };

    input.addEventListener('input', () => {
      send.classList.toggle('ready', !!input.value.trim());
      const v = input.value;
      if (v.startsWith('/')) {
        popup.classList.add('hidden');
        plusPopup.classList.add('hidden');
        this.renderCmdPopup(input, cmdPopup);
      } else {
        cmdPopup.classList.add('hidden');
        const trig = v.lastIndexOf('#') > v.lastIndexOf('@') ? '#' : '@';
        this.renderCtxPopup(input, popup, chips, trig);
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => { popup.classList.add('hidden'); cmdPopup.classList.add('hidden'); plusPopup.classList.add('hidden'); }, 200);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.send(); }
    });
    send.onclick = () => this.send();
    plus.onclick = () => {
      if (plusPopup.classList.contains('hidden')) this.renderCtxPopup(input, plusPopup, chips, '', true);
      else plusPopup.classList.add('hidden');
    };

    this.restoreLog(log);
    this.syncWelcome();
  },

  /* The welcome (skills) shows only before the first message of the chat. */
  syncWelcome() {
    const w = document.getElementById('aiWelcome');
    const log = document.getElementById('agentLog');
    if (!w || !log) return;
    const empty = !log.children.length;
    w.classList.toggle('hidden', !empty);
    log.classList.toggle('hidden', empty);
  },

  /* A skill card puts the skill in the composer as a chip and shows what to provide. */
  pickSkill(sk) {
    const input = document.getElementById('agentInput');
    if (!input) return;
    if (sk.special === 'deliberate') {
      this.context = this.context.filter(c => c.type !== 'skill');
      input.value = (I18n.lang === 'en' ? '/deliberate ' : '/مداولة ');
    } else if (sk.special === 'workflow') {
      this.context = this.context.filter(c => c.type !== 'skill');
      input.value = (I18n.lang === 'en' ? '/task ' : '/مهمة ');
    } else if (sk.special === 'live') {
      if (typeof Live !== 'undefined') Live.open();
      return;
    } else if (sk.special === 'correspondence') {
      this.context = this.context.filter(c => c.type !== 'skill');
      input.value = (I18n.lang === 'en' ? '/letter ' : '/مراسلة ');
    } else {
      this.context = this.context.filter(c => c.type !== 'skill');
      this.context.push({ type: 'skill', id: sk.id, label: (sk.icon || '✨') + ' ' + sk.name, sub: I18n.t('ctxSkill') });
      if (sk.agent) this.current = sk.agent;
    }
    this.inputHint = sk.hint || '';
    input.placeholder = this.inputHint || I18n.t('agentAsk');
    this.renderCtxChips(document.getElementById('ctxChips'));
    document.querySelectorAll('.ai-skill-card').forEach(c => c.classList.toggle('active', c.dataset.skill === sk.id));
    input.focus();
  },

  renderCmdPopup(input, popup) {
    popup.innerHTML = '';
    if (typeof Deliberation !== 'undefined') {
      const d = document.createElement('button');
      d.className = 'ctx-item';
      d.innerHTML = `<span>\u2696 ${esc(Deliberation.t('cmd'))}</span>`;
      d.onmousedown = (e) => {
        e.preventDefault();
        input.value = (I18n.lang === 'en' ? '/deliberate ' : '/\u0645\u062f\u0627\u0648\u0644\u0629 ');
        popup.classList.add('hidden');
        input.focus();
      };
      popup.appendChild(d);
    }
    if (typeof Corr !== 'undefined') {
      const c = document.createElement('button');
      c.className = 'ctx-item';
      c.innerHTML = `<span>\u2709 ${esc(Corr.L('/مراسلة — فحص امتثال مراسلة', '/letter — correspondence compliance'))}</span>`;
      c.onmousedown = (e) => {
        e.preventDefault();
        input.value = (I18n.lang === 'en' ? '/letter ' : '/\u0645\u0631\u0627\u0633\u0644\u0629 ');
        popup.classList.add('hidden');
        input.focus();
      };
      popup.appendChild(c);
    }
    this.commands().forEach(c => {
      const label = c.prompt[I18n.lang] || c.prompt.ar;
      const b = document.createElement('button');
      b.className = 'ctx-item';
      b.innerHTML = `<span>${c.icon} ${esc(label)}</span>`;
      b.onmousedown = (e) => {
        e.preventDefault();
        input.value = label;
        popup.classList.add('hidden');
        input.focus();
      };
      popup.appendChild(b);
    });
    popup.classList.remove('hidden');
  },

  renderCtxPopup(input, popup, chips, trigger = '@', all = false) {
    const v = input.value;
    const at = all ? -1 : v.lastIndexOf(trigger);
    if (!all && at < 0) { popup.classList.add('hidden'); return; }
    const q = all ? '' : v.slice(at + 1).trim().toLowerCase();
    const items = [];
    if (trigger === '@') {
      this.allSkills().forEach(sk => {
        if (sk.special) return; /* deliberation is a command (/مداولة), not a chip */
        if (!q || sk.name.toLowerCase().includes(q)) {
          items.push({ type: 'skill', id: sk.id, label: `✨ ${sk.name}`, sub: I18n.t('ctxSkill') });
        }
      });
    } else {
      KB.kbs.forEach(kb => {
        const name = kb.name[I18n.lang] || kb.name.ar;
        if (!q || name.toLowerCase().includes(q)) {
          items.push({ type: 'kb', id: kb.id, label: `📚 ${name}`, sub: I18n.t('ctxKb') });
        }
      });
      KB.index.forEach(e => {
        const name = e.doc.title[I18n.lang] || e.doc.title.ar || e.doc.title.en;
        if (!q || name.toLowerCase().includes(q)) {
          items.push({ type: 'doc', id: e.doc.id, label: `📄 ${name}`, sub: I18n.docTypeName(e.doc.type) });
        }
      });
    }
    popup.innerHTML = '';
    items.slice(0, 8).forEach(it => {
      const b = document.createElement('button');
      b.className = 'ctx-item';
      b.innerHTML = `<span>${esc(it.label)}</span><span class="ctx-sub">${esc(it.sub)}</span>`;
      b.onmousedown = (e) => {
        e.preventDefault();
        this.context.push({ type: it.type, id: it.id, label: it.label, sub: it.sub });
        input.value = (v.slice(0, at) + v.slice(at + 1)).replace(/[@#]\s*$/, '').trim();
        popup.classList.add('hidden');
        this.renderCtxChips(chips);
      };
      popup.appendChild(b);
    });
    popup.classList.toggle('hidden', !items.length);
  },

  renderCtxChips(chips) {
    chips.innerHTML = '';
    this.context.forEach((c, i) => {
      const chip = document.createElement('span');
      chip.className = 'ctx-chip';
      chip.innerHTML = `${esc(c.label)} <span class="ctx-sub">${esc(c.sub)}</span> <button class="ctx-del">✕</button>`;
      chip.querySelector('.ctx-del').onclick = () => {
        this.context.splice(i, 1);
        this.renderCtxChips(chips);
      };
      chips.appendChild(chip);
    });
  },

  contextScopeIds() {
    const ids = new Set();
    let scoped = false;
    this.context.forEach(c => {
      if (c.type === 'doc') {
        scoped = true;
        Retrieval.scopeDocIds(c.id, 1).forEach(id => ids.add(id));
      } else if (c.type === 'kb') {
        scoped = true;
        KB.index.forEach(e => { if (e.kbId === c.id) ids.add(e.doc.id); });
      }
    });
    /* v1.6.49: the jurisdiction picker in the composer narrows the search to one knowledge base */
    if (!scoped && this.scopeKbId) {
      scoped = true;
      KB.index.forEach(e => { if (e.kbId === this.scopeKbId) ids.add(e.doc.id); });
    }
    if (!scoped) return null;
    return ids.size ? ids : new Set(['__none__']);
  },

  restoreLog(log) {
    (this.logs[this.current] || []).forEach(entry => {
      const qEl = document.createElement('div');
      qEl.className = 'chat-q';
      qEl.textContent = entry.q;
      log.appendChild(qEl);
      const aEl = document.createElement('div');
      aEl.className = 'chat-a';
      this.appendAnswer(aEl, entry.md, entry.sources || [], entry.citations || null);
      log.appendChild(aEl);
    });
    log.scrollTop = log.scrollHeight;
  },

  appendAnswer(out, markdown, sources, citations) {
    let md = String(markdown || '');
    const srcDefs = [];
    md = md.replace(/^[ \t]*\[\^(\d+)\]:[ \t]*(.+)$/gm, (m, n, t) => { srcDefs[parseInt(n, 10) - 1] = t.trim(); return ''; });
    md = md.replace(/\[\^(\d+)\]/g, '[$1]');
    /* v1.6.54: organised body + verified sources appended at the END of the answer */
    const cites = (citations && citations.length) ? citations.map((c, i) => (c && !c.docTitle && srcDefs[i]) ? Object.assign({}, c, { docTitle: srcDefs[i] }) : c)
      : (sources || []).concat(srcDefs.filter(Boolean)).filter(Boolean).map(t => ({ docTitle: t, docId: (typeof App !== 'undefined' && App.findDocByTitle && (App.findDocByTitle(t) || {}).id) || '' }));
    const fin = (typeof AIQ !== 'undefined') ? AIQ.finalize(md, cites) : { body: md, list: { items: [] }, md };
    out.appendChild(renderMarkdown(fin.body));
    if (typeof AIQ !== 'undefined' && fin.list.items.length) out.appendChild(AIQ.renderSources(fin.list));
    out._finalMd = fin.md;
    this.wireCites(out, citations);
    const memBtn = document.createElement('button');
    memBtn.className = 'ghost-btn mem-save-btn';
    memBtn.textContent = '\u2398 ' + I18n.t('memSave');
    memBtn.title = I18n.t('memSaveTitle');
    memBtn.onclick = async () => {
      const ok = await this.saveMemoryPoint(out.textContent.replace(I18n.t('sourcesBased'), '').slice(0, 300));
      memBtn.textContent = ok ? ('\u2713 ' + I18n.t('memSaved')) : I18n.t('memDisabled');
    };
    out.appendChild(memBtn);
  },

  wireCites(out, citations) {
    if (!citations || !citations.length) return;
    out.querySelectorAll('.cite').forEach(el => {
      const n = parseInt(el.getAttribute('data-cite'), 10);
      const c = citations[n - 1];
      if (!c || !c.docId) return;
      el.classList.add('cite-link');
      el.title = (c.docTitle || '') + (c.articleNum ? ' \u2014 ' + c.articleNum : '');
      el.onclick = () => App.navInTab({ kind: 'doc', docId: c.docId, article: c.articleNum || null });
    });
  },

  async send() {
    if (this.busy) return;
    const input = document.getElementById('agentInput');
    const msg = input.value.trim();
    if (!msg) return;
    input.value = '';
    const sendBtn = document.getElementById('agentSend');
    const stopBtn = document.getElementById('agentStop');
    this.busy = true;
    this.stopRequested = false;
    if (sendBtn) sendBtn.classList.remove('ready');
    if (stopBtn) stopBtn.classList.remove('hidden');
    const log = document.getElementById('agentLog');
    const agent = this.get(this.current);

    const qEl = document.createElement('div');
    qEl.className = 'chat-q';
    qEl.textContent = msg;
    log.appendChild(qEl);
    this.syncWelcome();

    /* v1.6.59: "/مهمة <goal>" — workflow agent: reviewed plan, tools in and out of the app */
    if (typeof Workflow !== 'undefined' && Workflow.isCommand(msg)) {
      await Workflow.start(Workflow.stripCommand(msg), log);
      this.busy = false;
      if (stopBtn) stopBtn.classList.add('hidden');
      if (sendBtn) sendBtn.disabled = false;
      log.scrollTop = log.scrollHeight;
      return;
    }

    /* v1.6.55: "/مراسلة <letter>" — correspondence compliance check: conflict / no conflict */
    if (typeof Corr !== 'undefined' && Corr.isCommand(msg)) {
      const text = Corr.stripCommand(msg);
      const wrap = document.createElement('div');
      wrap.className = 'chat-a corr-chat';
      wrap.innerHTML = `<p class="hint">${esc(Corr.L('جارٍ فحص المراسلة مقابل الأنظمة واللوائح والسياسات والاتفاقيات…', 'Checking the letter against laws, regulations, policies and treaties…'))}</p>`;
      log.appendChild(wrap);
      try {
        const res = await Corr.check({ text, type: Corr.guessType(text), sender: 'company', recipient: '', country: '', scopeDocIds: this.contextScopeIds() });
        wrap.innerHTML = '';
        wrap.appendChild(Corr.renderResult(res, wrap));
        this.logs[this.current] = this.logs[this.current] || [];
        this.logs[this.current].push({ q: msg, md: res.markdown, sources: [], citations: res.passages });
      } catch (e) { wrap.innerHTML = `<p class="pro-warn">${esc(String(e && e.message || e))}</p>`; }
      this.busy = false;
      if (stopBtn) stopBtn.classList.add('hidden');
      if (sendBtn) sendBtn.disabled = false;
      log.scrollTop = log.scrollHeight;
      return;
    }

    /* v1.6.48: "/مداولة <issue>" — several agents discuss the issue from the knowledge bases */
    if (typeof Deliberation !== 'undefined' && Deliberation.isCommand(msg)) {
      let res = { markdown: '' };
      try { res = await Deliberation.run(msg, log); } catch (e) { /* shown inside the transcript */ }
      this.busy = false;
      if (stopBtn) stopBtn.classList.add('hidden');
      if (sendBtn) sendBtn.disabled = false;
      const box = log.lastElementChild && log.lastElementChild.classList.contains('delib') ? log.lastElementChild : null;
      if (box && res.markdown) {
        const actions = document.createElement('div');
        actions.className = 'answer-actions';
        const saveBtn = document.createElement('button');
        saveBtn.className = 'act-icon mono';
        saveBtn.title = I18n.t('importToNotes');
        saveBtn.textContent = '\u2935';
        saveBtn.onclick = async () => {
          await window.daaix.notesSave({ id: 'deliberation-' + Date.now(), markdown: res.markdown });
          if (typeof Notes !== 'undefined') Notes.refresh();
          App.toast(I18n.t('save') + ' \u2713');
        };
        const copyBtn = document.createElement('button');
        copyBtn.className = 'act-icon mono';
        copyBtn.title = I18n.t('copy');
        copyBtn.textContent = '\u2750';
        copyBtn.onclick = () => navigator.clipboard.writeText(res.markdown).then(() => App.toast(I18n.t('copied')));
        actions.appendChild(saveBtn);
        actions.appendChild(copyBtn);
        box.appendChild(actions);
      }
      this.rememberSession(msg, res.markdown || '');
      Usage.bump();
      log.scrollTop = log.scrollHeight;
      return;
    }

    const out = document.createElement('div');
    out.className = 'chat-a';
    out.innerHTML = `<div class="hint">${I18n.t('loading')}</div>`;
    log.appendChild(out);
    log.scrollTop = log.scrollHeight;

    const skillChip = this.context.find(c => c.type === 'skill');
    const skill = skillChip ? this.skillById(skillChip.id) : null;
    if (skill) this.current = skill.agent;

    const scopeIds = this.contextScopeIds();
    /* v1.6.54: glossary expansion + optional vector index from the training centre */
    const kbRes = (typeof Training !== 'undefined')
      ? await Training.retrieve(msg, { scopeDocIds: scopeIds, topK: 10 })
      : Retrieval.extractiveAnswer(msg, { scopeDocIds: scopeIds, topK: 10 });

    let external = [];
    const connectors = ((window.daaixSettings || {}).connectors || []).filter(c => c.enabled !== false && c.url);
    for (const c of connectors) {
      try {
        const res = await window.daaix.netPost(c.url, c.apiKey || '', { query: msg });
        if (res && res.answer) external.push({ name: c.name || c.url, answer: String(res.answer) });
      } catch (e) { /* connector offline: skip */ }
    }

    let llm = this.activeLlm();
    if (skill && skill.model) llm = Object.assign({}, llm, { model: skill.model });
    const auto = skill && skill.automation ? skill.automation + '\n\n' : '';
    const fullMsg = skill && skill.instructions ? auto + skill.instructions + '\n\n' + msg : (auto ? auto + msg : msg);
    let result;
    if (llm.ready) {
      result = await this.llmRun(agent, { message: fullMsg }, fullMsg, kbRes, external, llm);
    } else {
      result = this.extractiveRun(agent, { message: fullMsg }, kbRes, external);
    }

    if (this.stopRequested && out.querySelector('.hint')) out.querySelector('.hint').textContent = I18n.t('stopped');
    this.busy = false;
    if (stopBtn) stopBtn.classList.add('hidden');
    if (sendBtn) sendBtn.disabled = false;
    this.rememberSession(msg, result.markdown);
    const sources = [...new Set((kbRes.citations || []).map(c => c.docTitle))];
    this.logs[this.current] = this.logs[this.current] || [];
    this.logs[this.current].push({ q: msg, md: result.markdown, sources, citations: result.citations || [] });
    this.sessions[this.current] = this.sessions[this.current] || [];
    this.sessions[this.current].push({ role: 'user', content: msg });
    this.sessions[this.current].push({ role: 'agent', content: result.markdown });

    out.innerHTML = '';
    this.appendAnswer(out, result.markdown, sources, result.citations);
    const finalMd = out._finalMd || result.markdown;
    if (typeof Records !== 'undefined') Records.add({ kind: skill ? 'skill' : 'answer', title: msg, question: msg, markdown: finalMd, agent: this.current, skill: skill ? skill.id : '', provider: llm.ready ? llm.providerId : 'extractive', model: llm.ready ? llm.model : '', sources: (result.citations || []).map(c => ({ docId: c.docId, docTitle: c.docTitle, articleNum: c.articleNum || '' })) });
    if (typeof Training !== 'undefined') Training.attachFeedback(out, { question: msg, answer: finalMd, agent: this.current, skill: skill ? skill.id : '', citations: result.citations || [] });
    const actions = document.createElement('div');
    actions.className = 'answer-actions';
    const saveBtn = document.createElement('button');
    saveBtn.className = 'act-icon mono';
    saveBtn.title = I18n.t('importToNotes');
    saveBtn.textContent = '\u2935';
    saveBtn.onclick = async () => {
      await window.daaix.notesSave({ id: 'agent-' + this.current + '-' + Date.now(), markdown: finalMd });
      Notes.refresh();
      App.toast(I18n.t('save') + ' ✓');
    };
    const copyBtn = document.createElement('button');
    copyBtn.className = 'act-icon mono';
    copyBtn.title = I18n.t('copy');
    copyBtn.textContent = '\u2750';
    copyBtn.onclick = () => navigator.clipboard.writeText(finalMd).then(() => App.toast(I18n.t('copied')));
    actions.appendChild(saveBtn);
    actions.appendChild(copyBtn);
    out.appendChild(actions);
    Usage.bump();
    log.scrollTop = log.scrollHeight;
  },

  extractiveRun(agent, inputs, kbRes, external) {
    const hasKb = (kbRes.passages || []).length > 0;
    if (!hasKb && !external.length) {
      return {
        markdown: `> [!WARNING]\n> ${I18n.t('chatNoAnswer')}`,
        citations: [],
        mode: 'extractive'
      };
    }

    const lines = [];
    (kbRes.passages || []).forEach(p => {
      lines.push(`> ${p.text}`);
      lines.push('');
    });
    if (external.length) {
      lines.push(`**${I18n.t('externalSources')}**`);
      lines.push('');
      external.forEach(e => {
        lines.push(`**${e.name}**`);
        lines.push(`> ${e.answer}`);
        lines.push('');
      });
    }
    lines.push('---');
    lines.push(`*${I18n.t('agentDisclaimer')}*`);

    return { markdown: lines.join('\n'), citations: kbRes.citations, mode: 'extractive' };
  },

  async llmRun(agent, inputs, brief, kbRes, external, llmIn) {
    const lang = I18n.lang;
    const llm = llmIn || this.activeLlm();

    const context = kbRes.passages.map((p, i) =>
      `[${i + 1}] (${p.docId}${p.articleNum ? ' — ' + p.articleNum : ''}) ${p.docTitle}\n${p.text}`
    ).join('\n\n');
    const extBlock = external.length
      ? '\n\nEXTERNAL SOURCES (label them as external in the output):\n' + external.map(e => `- (${e.name}): ${e.answer}`).join('\n')
      : '';

    const system = [
      this.systemInstructions(),
      lang === 'ar' ? 'أنت وكيل ذكاء اصطناعي قانوني في منصة DaAIx.' : 'You are a legal AI agent in the DaAIx platform.',
      lang === 'ar' ? `مهمتك: ${agent.desc.ar}` : `Your task: ${agent.desc.en}`,
      'STRICT RULES: Use ONLY the provided knowledge-base passages and external sources. Never invent laws, articles, numbers or dates. Cite passages inline with [n]. When the user asks about a specific text or searches for it, quote the matching passage VERBATIM from the context. If the context does not contain the answer, reply exactly with the refusal sentence you are given below.',
      (typeof AIQ !== 'undefined' ? AIQ.standard(lang) : ''),
      (typeof Training !== 'undefined' ? Training.promptAddon(agent.id, brief, lang) : ''),
      lang === 'ar' ? 'أجب بالعربية الفصحى بصيغة Markdown.' : 'Answer in English in Markdown.',
      `REFUSAL SENTENCE: ${I18n.t('chatNoAnswer')}`
    ].join('\n');

    const history = (this.sessions[this.current] || []).slice(-6);

    try {
      const answer = await this.callLlm({
        providerId: llm.providerId,
        model: llm.model,
        temperature: 0.2,
        system,
        messages: [
          ...history.map(m => ({ role: m.role === 'agent' ? 'assistant' : 'user', content: m.content })),
          { role: 'user', content: `TASK:\n${brief}\n\nKNOWLEDGE BASE CONTEXT:\n${context}${extBlock}` }
        ]
      });
      return { markdown: answer, citations: kbRes.citations, mode: 'llm' };
    } catch (e) {
      const fallback = this.extractiveRun(agent, inputs, kbRes, external);
      fallback.mode = 'extractive-fallback';
      return fallback;
    }
  }
};
