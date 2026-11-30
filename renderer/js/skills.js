'use strict';

/* v1.6.49 — Legal skills catalog for AI DaAIx.
   Each skill is a SKILL.md-style instruction set specialised in legislation and contracts.
   Fields: id, cat, icon, agent (internal agent that runs it), label, desc, hint (what the
   user should provide), prompt (the instructions, per language). `special: 'deliberate'`
   turns the skill into the /مداولة command. Old ids (memo, writing, x-search) are kept so
   saved hidden-skill settings and @ mentions keep working. */

const SKILL_CATEGORIES = [
  { id: 'analysis', icon: '⌕', label: { ar: 'البحث والتحليل', en: 'Research & analysis' } },
  { id: 'regs', icon: '§', label: { ar: 'الأنظمة واللوائح المؤسسية', en: 'Regulations & bylaws' } },
  { id: 'contracts', icon: '≡', label: { ar: 'العقود', en: 'Contracts' } },
  { id: 'drafting', icon: '✎', label: { ar: 'المذكرات والمراسلات', en: 'Memos & letters' } },
  { id: 'compliance', icon: '✓', label: { ar: 'الالتزام والحوكمة', en: 'Compliance & governance' } }
];

/* Shared drafting rules, added to every skill in the "regs" category. */
const LEGISLATIVE_STYLE = {
  ar: [
    'قواعد الصياغة التشريعية:',
    '- البناء: (1) الاسم والتعريفات، (2) النطاق والأهداف، (3) الأحكام الموضوعية مقسمة إلى فصول، (4) الجزاءات أو الإجراءات، (5) الأحكام الختامية: النفاذ، والإلغاء، والجهة المختصة بالتفسير.',
    '- كل مادة تعالج حكمًا واحدًا، مرقّمة «المادة (1)»، والفقرات بالأرقام أو الحروف (أ، ب، ج).',
    '- التعريفات في مادة مستقلة أولًا، ويُلتزم بالمصطلح نفسه في كل النص دون مرادفات.',
    '- صيغ الإلزام: «يجب» للواجب، «يُحظر» أو «لا يجوز» للمنع، «يجوز» للإباحة؛ وفعل مضارع مبني للمعلوم يحدد المكلّف.',
    '- حدّد المكلّف والمدة والجهة المختصة بدقة؛ لا عبارات مطاطة مثل «في أقرب وقت» أو «حسب الاقتضاء» دون معيار.',
    '- الإحالات الداخلية برقم المادة، والإحالة إلى الأنظمة باسمها الرسمي ورقم المرسوم وتاريخه كما وردت في قاعدة المعرفة فقط.',
    '- لا تخالف اللائحة الداخلية نظامًا أعلى منها؛ نبّه صراحة إلى أي تعارض مع النص الأعلى.'
  ].join('\n'),
  en: [
    'Legislative drafting rules:',
    '- Structure: (1) title and definitions, (2) scope and objectives, (3) substantive provisions in chapters, (4) penalties or procedures, (5) final provisions: entry into force, repeal, authority to interpret.',
    '- One rule per article, numbered "Article (1)"; paragraphs numbered or lettered.',
    '- Definitions first in their own article; use the same term throughout, no synonyms.',
    '- "shall" for duties, "shall not / may not" for prohibitions, "may" for permissions; name the addressee.',
    '- State the addressee, deadline and competent authority precisely; no vague terms without a standard.',
    '- Cross-refer by article number; cite higher laws by official name, decree number and date only as they appear in the knowledge base.',
    '- An internal rule may not contradict a higher law; flag any conflict explicitly.'
  ].join('\n')
};

const LEGAL_SKILLS = [
  /* ---------------- research & analysis ---------------- */
  { id: 'analysis', cat: 'analysis', icon: '⚖', agent: 'consultant',
    label: { ar: 'التحليل القانوني', en: 'Legal analysis' },
    desc: { ar: 'تكييف الواقعة وتحديد النصوص المنطبقة وأركانها وآثارها.', en: 'Characterise the facts, find the applicable texts, their elements and effects.' },
    hint: { ar: 'اكتب الواقعة كما حدثت، والدولة، وتاريخ الواقعة.', en: 'Describe the facts, the country and the date.' },
    prompt: {
      ar: 'حلّل الواقعة تحليلًا قانونيًا بهذا الترتيب: ## الوقائع الجوهرية · ## التكييف القانوني · ## النصوص المنطبقة (نص المادة واسم النظام من قاعدة المعرفة) · ## تطبيق النص على الوقائع ركنًا ركنًا · ## الآثار والنتيجة · ## ما ينقص من وقائع أو مستندات. إن تعددت التكييفات فاذكرها ورجّح بسبب.',
      en: 'Analyse the facts in this order: ## Material facts · ## Legal characterisation · ## Applicable texts (article and law from the knowledge base) · ## Applying the text element by element · ## Effects and outcome · ## Missing facts or documents. If several characterisations fit, list them and choose with reasons.'
    } },
  { id: 'compare', cat: 'analysis', icon: '⇄', agent: 'research',
    label: { ar: 'دراسة مقارنة بين الدول', en: 'Comparative study' },
    desc: { ar: 'مقارنة تنظيم موضوع واحد بين أنظمة عدة دول في جدول واحد.', en: 'Compare how several countries regulate one topic, in one table.' },
    hint: { ar: 'اكتب الموضوع والدول المطلوب مقارنتها.', en: 'Give the topic and the countries.' },
    prompt: {
      ar: 'أعدّ دراسة مقارنة: ## نطاق المقارنة · ## جدول المقارنة (العنصر | دولة | دولة | …) مع رقم المادة لكل خانة · ## أوجه الاتفاق · ## أوجه الاختلاف وأثرها العملي · ## الخلاصة والتوصيات. إن لم تجد نصًا لدولة في قاعدة المعرفة فاكتب «لا يوجد نص في القاعدة» ولا تملأ الخانة من معرفتك العامة.',
      en: 'Write a comparative study: ## Scope · ## Comparison table (item | country | country | …) with the article for each cell · ## Similarities · ## Differences and their practical effect · ## Conclusion and recommendations. If a country has no text in the knowledge base write "no text in the KB" and never fill the cell from general knowledge.'
    } },
  { id: 'ruling', cat: 'analysis', icon: '⚖', agent: 'strategy',
    label: { ar: 'تحليل حكم قضائي', en: 'Judgment analysis' },
    desc: { ar: 'استخراج الوقائع والمسألة والمبدأ والأسانيد ومدى انطباقه على قضيتك.', en: 'Extract facts, issue, principle and grounds, and test it against your case.' },
    hint: { ar: 'أرفق الحكم بـ # أو الصق نصه، واذكر قضيتك إن أردت المقارنة.', en: 'Attach the judgment with # or paste it; add your case to compare.' },
    prompt: {
      ar: 'حلّل الحكم: ## بيانات الحكم (المحكمة، الرقم، التاريخ إن وردت) · ## الوقائع · ## المسألة المعروضة · ## المبدأ القضائي المستخلص (بصياغة قاعدة عامة في سطرين) · ## الأسانيد النظامية التي بُني عليها · ## الرأي المخالف أو نقاط الضعف · ## مدى انطباقه على قضية المستخدم (أوجه الشبه والاختلاف). ميّز بين ما قاله الحكم وتحليلك.',
      en: 'Analyse the judgment: ## Details (court, number, date if given) · ## Facts · ## Issue · ## Principle (a two-line general rule) · ## Legal grounds relied on · ## Dissent or weaknesses · ## Relevance to the user’s case (similarities and differences). Separate what the court said from your analysis.'
    } },
  { id: 'deliberate', cat: 'analysis', icon: '⚖', agent: 'consultant', special: 'deliberate',
    label: { ar: 'مداولة الوكلاء', en: 'Agent deliberation' },
    desc: { ar: 'عدة وكلاء يتناقشون في المسألة من واقع قواعد المعرفة ثم رأي نهائي مسبّب.', en: 'Several agents debate the issue from the knowledge bases, then a reasoned opinion.' },
    hint: { ar: 'اكتب المسألة، مثل: المدعي لا يملك صفة، كيف نصححها؟', en: 'State the issue, e.g. the claimant lacks standing — how to cure it?' },
    prompt: { ar: '', en: '' } },

  /* ---------------- regulations & institutional rules ---------------- */
  { id: 'reg-redraft', cat: 'regs', icon: '§', agent: 'governance',
    label: { ar: 'إعادة صياغة نص نظامي', en: 'Redraft a legal text' },
    desc: { ar: 'إعادة صياغة مادة أو لائحة صياغة تشريعية منضبطة مع جدول بالتغييرات.', en: 'Redraft an article or bylaw in sound legislative style with a change table.' },
    hint: { ar: 'الصق النص أو أرفقه بـ #، واذكر الهدف من إعادة الصياغة.', en: 'Paste or attach the text and state the goal.' },
    prompt: {
      ar: 'أعد صياغة النص المرفق دون تغيير حكمه إلا إن طُلب ذلك: ## النص المعاد صياغته (مواد مرقّمة) · ## جدول التغييرات (النص الأصلي | الصياغة الجديدة | سبب التعديل) · ## ملاحظات: أي غموض أو تعارض مع نظام أعلى في قاعدة المعرفة مع الإحالة.',
      en: 'Redraft the attached text without changing its rule unless asked: ## Redrafted text (numbered articles) · ## Change table (original | new wording | reason) · ## Notes: any ambiguity or conflict with a higher law in the knowledge base, cited.'
    } },
  { id: 'bylaw', cat: 'regs', icon: '§', agent: 'governance',
    label: { ar: 'إعداد لائحة أو تعليمات داخلية', en: 'Draft an internal bylaw' },
    desc: { ar: 'مشروع لائحة داخلية متكامل مبني على النظام الأعلى في قاعدة المعرفة.', en: 'A complete draft internal bylaw built on the higher law in the knowledge base.' },
    hint: { ar: 'اذكر نوع الجهة ونشاطها، وموضوع اللائحة، والنظام الذي تستند إليه.', en: 'Give the entity, the bylaw topic and the law it rests on.' },
    prompt: {
      ar: 'أعدّ مشروع لائحة داخلية: ## الاسم · ## الديباجة (السند النظامي من قاعدة المعرفة) · ## الفصل الأول: التعريفات والنطاق · ## الفصول الموضوعية · ## الصلاحيات والمسؤوليات (جدول) · ## المخالفات والإجراءات · ## الأحكام الختامية. ثم ## جدول المواءمة: كل مادة في المشروع | المادة الأعلى التي تستند إليها.',
      en: 'Draft an internal bylaw: ## Title · ## Preamble (legal basis from the knowledge base) · ## Chapter 1: definitions and scope · ## Substantive chapters · ## Powers and responsibilities (table) · ## Violations and procedures · ## Final provisions. Then ## Alignment table: each draft article | the higher article it rests on.'
    } },
  { id: 'policy', cat: 'regs', icon: '☰', agent: 'governance',
    label: { ar: 'تحويل النظام إلى سياسات وإجراءات', en: 'Law to policies & procedures' },
    desc: { ar: 'تحويل متطلبات نظام أو لائحة إلى سياسة وإجراءات عمل وأدوار ونماذج.', en: 'Turn a law’s requirements into a policy, procedures, roles and forms.' },
    hint: { ar: 'أرفق النظام بـ # واذكر الإدارة المعنية.', en: 'Attach the law with # and name the department.' },
    prompt: {
      ar: 'حوّل المتطلبات النظامية إلى: ## السياسة (الغرض، النطاق، المبادئ، المسؤوليات) · ## الإجراءات خطوة بخطوة (الخطوة | المسؤول | المدة | المستند) · ## مصفوفة RACI · ## النماذج المطلوبة · ## مؤشرات الالتزام. اربط كل إجراء بالمادة النظامية التي تفرضه.',
      en: 'Turn the requirements into: ## Policy (purpose, scope, principles, responsibilities) · ## Step-by-step procedures (step | owner | deadline | document) · ## RACI matrix · ## Required forms · ## Compliance indicators. Link every procedure to the article that requires it.'
    } },
  { id: 'alignment', cat: 'regs', icon: '⇆', agent: 'governance',
    label: { ar: 'مواءمة لائحة داخلية مع نظام', en: 'Align a bylaw with a law' },
    desc: { ar: 'تحليل فجوات بين لائحة الجهة والنظام الأعلى مع صياغات تصحيحية.', en: 'Gap analysis between the entity’s bylaw and the higher law, with fixes.' },
    hint: { ar: 'أرفق اللائحة الداخلية والنظام الأعلى بـ #.', en: 'Attach the internal bylaw and the higher law with #.' },
    prompt: {
      ar: 'قارن اللائحة الداخلية بالنظام الأعلى: ## جدول الفجوات (مادة اللائحة | المادة النظامية | نوع الفجوة: تعارض / نقص / زيادة غير جائزة / مطابق | الخطورة | الصياغة المقترحة) · ## متطلبات نظامية لا تغطيها اللائحة · ## أولويات التعديل.',
      en: 'Compare the bylaw with the higher law: ## Gap table (bylaw article | law article | gap: conflict / missing / unlawful addition / aligned | severity | proposed wording) · ## Requirements the bylaw does not cover · ## Amendment priorities.'
    } },
  { id: 'definitions', cat: 'regs', icon: '≡', agent: 'governance',
    label: { ar: 'توحيد التعريفات والمصطلحات', en: 'Harmonise definitions' },
    desc: { ar: 'مسرد موحّد للمصطلحات ورصد التعريفات المتعارضة بين الوثائق.', en: 'A unified glossary and conflicting definitions across documents.' },
    hint: { ar: 'أرفق الوثائق المطلوب توحيد مصطلحاتها بـ #.', en: 'Attach the documents with #.' },
    prompt: {
      ar: 'استخرج التعريفات من الوثائق المرفقة: ## المسرد الموحّد (المصطلح | التعريف المقترح | المصدر) · ## التعريفات المتعارضة (المصطلح | وثيقة أ | وثيقة ب | الأثر) · ## مصطلحات مستعملة دون تعريف.',
      en: 'Extract the definitions: ## Unified glossary (term | proposed definition | source) · ## Conflicting definitions (term | document A | document B | effect) · ## Terms used without a definition.'
    } },
  { id: 'plain', cat: 'regs', icon: '¶', agent: 'governance',
    label: { ar: 'تبسيط النص النظامي', en: 'Plain-language version' },
    desc: { ar: 'شرح النص النظامي بلغة واضحة للموظفين أو الجمهور دون تغيير حكمه.', en: 'Explain a legal text clearly for staff or the public without changing its rule.' },
    hint: { ar: 'أرفق النص واذكر الفئة المستهدفة.', en: 'Attach the text and name the audience.' },
    prompt: {
      ar: 'بسّط النص: ## الفكرة في سطرين · ## ماذا يجب عليك؟ · ## ماذا يُحظر عليك؟ · ## المدد والجزاءات · ## أسئلة شائعة. اذكر رقم المادة بعد كل نقطة، ونبّه أن المرجع هو النص الرسمي.',
      en: 'Simplify: ## The idea in two lines · ## What you must do · ## What you must not do · ## Deadlines and penalties · ## FAQ. Give the article number after each point and note the official text prevails.'
    } },

  /* ---------------- contracts ---------------- */
  { id: 'contract-review', cat: 'contracts', icon: '≡', agent: 'contracts',
    label: { ar: 'مراجعة عقد وتحليل بنوده', en: 'Contract review' },
    desc: { ar: 'جدول بنود بالمخاطر والنص النظامي والصياغة المقترحة، والبنود الناقصة.', en: 'Clause table with risks, governing text and proposed wording, plus missing clauses.' },
    hint: { ar: 'أرفق العقد بـ #، واذكر الطرف الذي تمثله والقانون الحاكم.', en: 'Attach the contract, say which party you act for and the governing law.' },
    prompt: {
      ar: 'راجع العقد لمصلحة الطرف المذكور: ## ملخص العقد (الأطراف، المحل، المدة، المقابل) · ## جدول البنود (البند | الخطر: عالٍ/متوسط/منخفض | السبب | النص النظامي | الصياغة المقترحة) · ## البنود الناقصة (القانون الحاكم، تسوية النزاعات، القوة القاهرة، السرية، حماية البيانات، الإنهاء، المسؤولية) · ## بنود قد تكون باطلة أو مخالفة لنص آمر.',
      en: 'Review for the stated party: ## Summary (parties, subject, term, price) · ## Clause table (clause | risk: high/medium/low | why | governing text | proposed wording) · ## Missing clauses (governing law, disputes, force majeure, confidentiality, data protection, termination, liability) · ## Clauses that may be void or breach a mandatory rule.'
    } },
  { id: 'contract-draft', cat: 'contracts', icon: '✎', agent: 'contracts',
    label: { ar: 'صياغة عقد وفق نظام محدد', en: 'Draft a contract' },
    desc: { ar: 'مسودة عقد كاملة وفق النظام المحلي أو الخليجي أو الدولي المختار.', en: 'A full contract draft under the chosen local, GCC or international regime.' },
    hint: { ar: 'نوع العقد، والأطراف، والدولة أو القانون الحاكم، والشروط الخاصة.', en: 'Contract type, parties, governing law and special terms.' },
    prompt: {
      ar: 'صغ مسودة العقد: التمهيد · التعريفات · المحل · الالتزامات (لكل طرف) · المقابل وطريقة السداد · المدة والتجديد · الضمانات والمسؤولية · القوة القاهرة · السرية وحماية البيانات · الإنهاء وآثاره · القانون الحاكم وتسوية النزاعات · أحكام عامة · التوقيع. بنود مرقّمة. ثم ## البنود الإلزامية بحسب النظام المختار مع الإحالة، و## خيارات تفاوضية لكل بند حساس.',
      en: 'Draft the contract: recitals · definitions · subject · obligations of each party · price and payment · term and renewal · warranties and liability · force majeure · confidentiality and data · termination · governing law and disputes · general · signatures. Numbered clauses. Then ## Mandatory clauses under the chosen law, cited, and ## Negotiation options for each sensitive clause.'
    } },
  { id: 'contract-name', cat: 'contracts', icon: '№', agent: 'contracts',
    label: { ar: 'التسمية النظامية للعقد', en: 'Legal characterisation of a contract' },
    desc: { ar: 'تحديد الاسم النظامي للعقد (بيع، مقاولة، وكالة…) والأحكام التي تترتب عليه.', en: 'Identify the legal type (sale, works, agency…) and the rules that follow.' },
    hint: { ar: 'صف المعاملة أو أرفق العقد.', en: 'Describe the transaction or attach the contract.' },
    prompt: {
      ar: 'حدّد التسمية النظامية: ## العناصر المميزة للمعاملة · ## التسمية الراجحة والنص الذي ينظّمها · ## تسميات محتملة أخرى ولماذا استُبعدت · ## الآثار المترتبة على التسمية (الأحكام الآمرة، المدد، الضمانات، الاختصاص) · ## عنوان مقترح للعقد.',
      en: 'Characterise the contract: ## Distinguishing elements · ## Preferred type and the text that governs it · ## Other possible types and why excluded · ## Consequences (mandatory rules, periods, warranties, jurisdiction) · ## Suggested contract title.'
    } },

  /* ---------------- memos & letters ---------------- */
  { id: 'memo', cat: 'drafting', icon: '✎', agent: 'memo',
    label: { ar: 'إعداد مذكرة', en: 'Memo drafting' },
    desc: { ar: 'مذكرة دعوى أو رد أو دفوع أو استئناف مسنودة بالنصوص.', en: 'A claim, reply, defence or appeal memo backed by the texts.' },
    hint: { ar: 'نوع المذكرة، والوقائع، والطلبات، وأرفق المستندات بـ #.', en: 'Memo type, facts, requests; attach documents with #.' },
    prompt: {
      ar: 'صغ المذكرة: ## الديباجة (المحكمة، الأطراف، رقم الدعوى) · ## الوقائع بإيجاز وترتيب زمني · ## الدفوع الشكلية إن وجدت · ## الأسانيد الموضوعية (نص المادة ثم وجه الاستدلال) · ## الرد على دفوع الخصم · ## الطلبات مرقّمة. لغة قضائية رصينة دون مبالغة.',
      en: 'Draft the memo: ## Heading (court, parties, case no.) · ## Facts, brief and chronological · ## Procedural defences if any · ## Substantive grounds (article, then the reasoning) · ## Reply to the opponent’s defences · ## Numbered requests. Measured judicial language.'
    } },
  { id: 'writing', cat: 'drafting', icon: '¶', agent: 'consultant',
    label: { ar: 'خطاب أو صحيفة دعوى', en: 'Letter / claim statement' },
    desc: { ar: 'خطاب رسمي أو إنذار أو صحيفة دعوى بالعربية أو الإنجليزية.', en: 'A formal letter, notice or claim statement in Arabic or English.' },
    hint: { ar: 'نوع الخطاب، والمرسل إليه، والموضوع، والطلب.', en: 'Type, addressee, subject and request.' },
    prompt: {
      ar: 'اكتب الخطاب بصيغة رسمية: الجهة المرسل إليها · الموضوع · المقدمة · الوقائع · السند النظامي من قاعدة المعرفة · الطلب والمهلة إن وجدت · الختام والتوقيع.',
      en: 'Write a formal letter: addressee · subject · opening · facts · legal basis from the knowledge base · request and deadline if any · closing and signature.'
    } },

  /* ---------------- compliance & governance ---------------- */
  { id: 'workflow', cat: 'analysis', icon: '⟳', agent: 'research', special: 'workflow',
    label: { ar: 'وكيل سير العمل', en: 'Workflow agent' },
    desc: { ar: 'مهمة متعددة الخطوات: قواعد المعرفة، الإنترنت، ملفات جهازك، التسجيل الصوتي، ثم نتيجة منظمة بمصادرها.', en: 'A multi-step task: knowledge bases, the web, files on your device, audio — then an organised result with sources.' },
    hint: { ar: 'اكتب الهدف بعد /مهمة', en: 'Write the goal after /task' },
    prompt: { ar: '', en: '' } },
  { id: 'live', cat: 'analysis', icon: '◉', agent: 'research', special: 'live',
    label: { ar: 'المساعد المباشر', en: 'Live assistant' },
    desc: { ar: 'اجتماع أو جلسة مرافعة (Teams وغيره): تسجيل وتفريغ وترجمة مباشرة، تحقق مما يقال، وإجابات مقترحة للمدعي أو المدعى عليه.', en: 'A meeting or hearing (Teams etc.): live recording, transcript and translation, checks and suggested answers for either side.' },
    hint: { ar: 'يفتح لوحة المساعد المباشر', en: 'Opens the live assistant panel' },
    prompt: { ar: '', en: '' } },
  { id: 'correspondence', cat: 'compliance', icon: '✉', agent: 'governance', special: 'correspondence',
    label: { ar: 'فحص امتثال مراسلة', en: 'Correspondence compliance' },
    desc: { ar: 'خطاب لدولة أو جهة حكومية، بريد لشركة، طلب للمحكمة: تعارض أو لا تعارض مع الأنظمة والسياسات والاتفاقيات.', en: 'A letter to a state or authority, an email, a court inquiry: conflict or no conflict with laws, policies and treaties.' },
    hint: { ar: 'الصق نص المراسلة بعد /مراسلة', en: 'Paste the letter after /letter' },
    prompt: { ar: '', en: '' } },
  { id: 'obligations', cat: 'compliance', icon: '✓', agent: 'governance',
    label: { ar: 'سجل الالتزامات النظامية', en: 'Obligations register' },
    desc: { ar: 'استخراج كل «يجب / يُحظر / مهلة» من النظام إلى سجل ضوابط.', en: 'Extract every duty, prohibition and deadline into a controls register.' },
    hint: { ar: 'أرفق النظام أو اللائحة بـ # واذكر نوع الجهة.', en: 'Attach the law and name the entity type.' },
    prompt: {
      ar: 'استخرج سجل الالتزامات: جدول (المادة | الالتزام بصيغة «يجب على الجهة…» | النوع: واجب/حظر/مهلة/إفصاح | المكلّف | التكرار أو المدة | الجزاء | الدليل على الالتزام). لا تُدرج إلا ما ورد في النص.',
      en: 'Build the register: table (article | obligation as "The entity shall…" | type: duty/prohibition/deadline/disclosure | owner | frequency or deadline | penalty | evidence of compliance). Only what the text states.'
    } },
  { id: 'amend-impact', cat: 'compliance', icon: 'Δ', agent: 'governance',
    label: { ar: 'أثر تعديل نظامي على الجهة', en: 'Amendment impact' },
    desc: { ar: 'ما الذي تغيّر في النظام وما الذي يجب على الجهة تعديله.', en: 'What changed in the law and what the entity must update.' },
    hint: { ar: 'أرفق النظام المعدَّل، واذكر نشاط الجهة.', en: 'Attach the amended law and the entity’s activity.' },
    prompt: {
      ar: 'حلّل أثر التعديل: ## ما تغيّر (المادة | قبل | بعد) من سجل التعديلات في قاعدة المعرفة · ## تاريخ النفاذ · ## الأثر على الجهة (السياسات، العقود، الإجراءات، الأنظمة التقنية) · ## خطة الامتثال (الإجراء | المسؤول | الموعد).',
      en: 'Analyse the amendment: ## What changed (article | before | after) from the amendment history · ## Effective date · ## Impact (policies, contracts, procedures, systems) · ## Compliance plan (action | owner | deadline).'
    } },
  { id: 'x-search', cat: 'compliance', icon: '⌕', agent: 'research',
    label: { ar: 'رصد موضوع في منصة X', en: 'Monitor a topic on X' },
    desc: { ar: 'رصد ما يُتداول عن نظام أو تعديل جديد وتحليله.', en: 'Track discussion of a law or a new amendment and analyse it.' },
    hint: { ar: 'اكتب اسم النظام أو الموضوع.', en: 'Name the law or topic.' },
    prompt: {
      ar: 'ابحث عن الموضوع في منصة X إن توفّر موصل، ولخّص: أبرز ما يُتداول، والجهات الرسمية التي علّقت، وما يحتاج تحققًا من النص الرسمي في قاعدة المعرفة.',
      en: 'Search the topic on X if a connector exists and summarise: main discussion, official comments, and what needs checking against the official text in the knowledge base.'
    } }
];

/* Instructions for a skill in the current language, with the drafting rules for "regs". */
function skillInstructions(sk, lang) {
  const l = lang === 'en' ? 'en' : 'ar';
  const base = (sk.prompt && (sk.prompt[l] || sk.prompt.ar || sk.prompt.en)) || '';
  return sk.cat === 'regs' && base ? base + '\n\n' + LEGISLATIVE_STYLE[l] : base;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { LEGAL_SKILLS, SKILL_CATEGORIES, LEGISLATIVE_STYLE, skillInstructions };
