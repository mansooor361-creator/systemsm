'use strict';

/* v1.6.53 — DaAIx professional legal tools (compliance, risk, law firms, consulting, BI).
   Every tool works from the knowledge bases and keeps its records on the device (settings
   keys pro*). AI steps are optional and go through the secure gateway. Tools are reached
   from one rail button ("Legal toolbox") so the rail stays short. */

const PRO_TOOLS = [
  { id: 'hub', glyph: '⌘', cat: 'hub', ar: 'صندوق الأدوات القانونية', en: 'Legal toolbox', dar: 'كل أدوات الالتزام والمخاطر والمكاتب والاستشارات في مكان واحد.', den: 'All compliance, risk, law-firm and advisory tools in one place.' },
  { id: 'sanctions', glyph: '⚠', cat: 'compliance', ar: 'فحص العقوبات والأشخاص المعرّضين سياسيًا', en: 'Sanctions & PEP screening', dar: 'فحص فردي أو جماعي للعملاء والموردين مع درجة التطابق ومصدر كل نتيجة.', den: 'Single or batch screening of clients and suppliers with match level and source.' },
  { id: 'obligations', glyph: '☑', cat: 'compliance', ar: 'سجل الالتزامات النظامية', en: 'Obligations register', dar: 'استخراج «يجب / يُحظر / مهلة» من الأنظمة إلى سجل ضوابط بمسؤول وحالة ودليل.', den: 'Extract duties, prohibitions and deadlines into a controls register.' },
  { id: 'radar', glyph: '◎', cat: 'compliance', ar: 'رادار التعديلات التنظيمية', en: 'Regulatory change radar', dar: 'تعديلات الأنظمة التي تخص نشاط الجهة، وأثرها، والضوابط التي تحتاج مراجعة.', den: 'Amendments relevant to your activity, their impact and the controls to review.' },
  { id: 'riskmatrix', glyph: '▦', cat: 'compliance', ar: 'مصفوفة المخاطر القانونية', en: 'Legal risk matrix', dar: 'حصر المخاطر: الاحتمال × الأثر، السند النظامي، والمعالجة.', den: 'Risks by likelihood × impact, legal basis and mitigation.' },
  { id: 'pdpl', glyph: '⚿', cat: 'compliance', ar: 'تقييم الامتثال لحماية البيانات الشخصية', en: 'Personal data protection assessment', dar: 'استبيان موجّه ثم تقرير فجوات مرتبط بنصوص قاعدة المعرفة.', den: 'Guided questionnaire, then a gap report linked to the knowledge base.' },
  { id: 'tpdd', glyph: '⚖', cat: 'compliance', ar: 'العناية الواجبة للأطراف الثالثة', en: 'Third-party due diligence', dar: 'ملف لكل مورد أو شريك: عقوبات، إشارات في القاعدة، قائمة تحقق، ودرجة مخاطر.', den: 'A file per supplier or partner: sanctions, KB mentions, checklist and risk score.' },
  { id: 'deadlines', glyph: '⏲', cat: 'firm', ar: 'حاسبة المواعيد والمدد النظامية', en: 'Legal deadlines calculator', dar: 'آخر يوم في المدة بالميلادي والهجري، مع العطل، والسند من القاعدة، وتصدير للتقويم.', den: 'Last day of a period in Gregorian and Hijri, weekends, legal basis, calendar export.' },
  { id: 'redline', glyph: '⇆', cat: 'firm', ar: 'مقارنة نسختين', en: 'Compare two versions', dar: 'مقارنة نسختي عقد أو نظام مادة بمادة مع إبراز الإضافات والحذف.', den: 'Article-by-article comparison of two contract or law versions.' },
  { id: 'batchreview', glyph: '≣', cat: 'firm', ar: 'مراجعة عقود بالجملة', en: 'Batch contract review', dar: 'عدة عقود مقابل دليل بنود المكتب في جدول واحد.', den: 'Several contracts against your clause playbook in one table.' },
  { id: 'clauses', glyph: '§', cat: 'firm', ar: 'مكتبة البنود النموذجية', en: 'Model clause library', dar: 'بنود معتمدة مع بدائل تفاوضية لكل دولة.', den: 'Approved clauses with negotiation fallbacks per country.' },
  { id: 'conflicts', glyph: '≠', cat: 'firm', ar: 'فحص تعارض المصالح', en: 'Conflict check', dar: 'مطابقة الأطراف الجديدة مع موكّلي المكتب وخصومهم.', den: 'Match new parties against the firm’s clients and opponents.' },
  { id: 'marketentry', glyph: '↗', cat: 'advisory', ar: 'مستكشف دخول السوق', en: 'Market entry explorer', dar: 'نشاط × دولة: التسجيل والترخيص والملكية والجهة، مقارنةً بين الدول.', den: 'Activity × country: registration, licensing, ownership and authority, compared.' },
  { id: 'treaties', glyph: '⊕', cat: 'advisory', ar: 'مستكشف الاتفاقيات', en: 'Treaty explorer', dar: 'الاتفاقيات بين دولتين في قاعدة المعرفة وملخص حماياتها.', den: 'Agreements between two countries in the KB and a summary of their protections.' },
  { id: 'bi', glyph: '▥', cat: 'advisory', ar: 'لوحة ذكاء الأعمال القانونية', en: 'Legal BI dashboard', dar: 'الالتزامات والمخاطر والتعديلات والمواعيد والفحوص في لوحة واحدة.', den: 'Obligations, risks, changes, deadlines and screenings on one board.' }
];

const PRO_CATS = [
  { id: 'compliance', ar: 'الالتزام وإدارة المخاطر', en: 'Compliance & risk' },
  { id: 'firm', ar: 'مكاتب المحاماة', en: 'Law firms' },
  { id: 'advisory', ar: 'الاستشارات والمستثمرون وذكاء الأعمال', en: 'Advisory, investors & BI' }
];

const Pro = {
  L(ar, en) { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? en : ar; },
  lang() { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? 'en' : 'ar'; },
  get(key, def) { const v = App.settings[key]; return v === undefined ? def : v; },
  async put(key, val) { App.settings[key] = val; await window.daaix.settingsSet({ [key]: val }); },
  uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); },
  today() { return new Date().toISOString().slice(0, 10); },

  /* Arabic-aware normalisation for matching names and phrases */
  norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[ً-ْـ]/g, '')
      .replace(/[آأإٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  },
  /* similarity of two names, 0..1: token overlap blended with character bigrams */
  similarity(a, b) {
    const A = this.norm(a), B = this.norm(b);
    if (!A || !B) return 0;
    if (A === B) return 1;
    const ta = new Set(A.split(' ')), tb = new Set(B.split(' '));
    const inter = [...ta].filter(x => tb.has(x)).length;
    const tok = inter / Math.max(ta.size, tb.size);
    const bi = (s) => { const out = new Set(); const t = s.replace(/ /g, ''); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; };
    const ba = bi(A), bb = bi(B);
    const bint = [...ba].filter(x => bb.has(x)).length;
    const dice = (2 * bint) / ((ba.size + bb.size) || 1);
    return Math.max(tok, dice * 0.95);
  },

  docTitle(d) { return (d.title && (d.title[this.lang()] || d.title.ar || d.title.en)) || d.id; },
  kbName(kb) { return (kb.name && (kb.name[this.lang()] || kb.name.ar || kb.name.en)) || kb.id; },
  enabledKbs() { return KB.kbs.filter(k => !App.kbIsOn || App.kbIsOn(k.id)); },
  docsOf(kbIds) { const s = kbIds ? new Set(kbIds) : null; return KB.index.filter(e => !s || s.has(e.kbId)).map(e => Object.assign({ kbId: e.kbId }, { doc: e.doc })); },

  /* passages from the knowledge bases for a query; optional kb filter */
  hits(query, n, kbIds) {
    let scope = null;
    if (kbIds && kbIds.length) scope = new Set(KB.index.filter(e => kbIds.includes(e.kbId)).map(e => e.doc.id));
    return Retrieval.retrieve(query, { topK: n || 6, scopeDocIds: scope });
  },
  citeHtml(p, i) {
    return `<a href="#" class="pro-cite" data-doc="${esc(p.docId)}" data-art="${esc(p.articleNum || '')}">${i != null ? '[' + (i + 1) + '] ' : ''}${esc(p.docTitle)}${p.articleNum ? ' — ' + esc(p.articleNum) : ''}</a>`;
  },
  wireCites(root) {
    root.querySelectorAll('.pro-cite').forEach(a => {
      a.onclick = (e) => { e.preventDefault(); App.navInTab({ kind: 'doc', docId: a.dataset.doc, article: a.dataset.art || null }); };
    });
  },

  aiReady() { return Agents.activeLlm().ready; },
  /* v1.6.54: every tool answer follows the organisation standard; when the passages are
     given, the verified sources are appended at the end */
  async ai(system, prompt, maxTokens, passages) {
    const llm = Agents.activeLlm();
    const sys = typeof AIQ !== 'undefined' ? system + '\n\n' + AIQ.standard() : system;
    const md = await Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0.2, maxTokens: maxTokens || 2500, system: sys, messages: [{ role: 'user', content: prompt }] });
    if (typeof AIQ === 'undefined' || !passages || !passages.length) return md;
    const fin = AIQ.finalize(md, passages);
    if (typeof Records !== 'undefined') Records.add({ kind: 'tool', title: String(prompt).split('\n')[0].slice(0, 120), question: String(prompt).slice(0, 600), markdown: fin.md, agent: 'tool', provider: llm.providerId, model: llm.model, sources: passages.map(p => ({ docId: p.docId, docTitle: p.docTitle, articleNum: p.articleNum || '' })) });
    return fin.md;
  },
  groundedRules() {
    return this.L('اعتمد فقط على المقاطع المرقّمة [n] من قاعدة المعرفة، وأسند كل حكم إلى رقمها. إن لم تجد نصًا فقل ذلك صراحة. اكتب بالعربية بصيغة Markdown باختصار.',
      'Rely only on the numbered passages [n] from the knowledge base and cite their numbers. If there is no text, say so. Answer briefly in English Markdown.');
  },
  passageBlock(ps) { return ps.map((p, i) => `[${i + 1}] ${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}\n${p.text}`).join('\n\n'); },

  csvCell(v) { const s = String(v == null ? '' : v); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; },
  async exportCsv(name, headers, rows) {
    const text = '﻿' + [headers].concat(rows).map(r => r.map(c => this.csvCell(c)).join(',')).join('\r\n');
    const res = window.daaix.saveText ? await window.daaix.saveText(name, text) : null;
    if (res && res.ok) App.toast(this.L('حُفظ الملف', 'File saved'));
  },
  async toNotes(title, md) {
    await window.daaix.notesSave({ id: 'pro-' + Date.now(), markdown: `# ${title}\n\n${md}` });
    if (typeof Notes !== 'undefined' && Notes.refresh) Notes.refresh();
    App.toast(this.L('حُفظ في الملاحظات', 'Saved to notes'));
  },

  hijri(dateStr) {
    try {
      const d = new Date(dateStr + 'T12:00:00Z');
      return new Intl.DateTimeFormat((this.lang() === 'en' ? 'en' : 'ar') + '-SA-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
    } catch { return ''; }
  },
  hijriParts(date) {
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const parts = {};
    f.formatToParts(date).forEach(p => { if (p.type !== 'literal') parts[p.type] = parseInt(p.value, 10); });
    return parts;
  },
  /* Hijri y/m/d → Gregorian yyyy-mm-dd (Umm al-Qura), by search around an estimate */
  hijriToGreg(y, m, d) {
    const est = Date.UTC(622, 6, 16) + ((y - 1) * 354.36707 + (m - 1) * 29.530589 + (d - 1)) * 864e5;
    for (let off = -45; off <= 45; off++) {
      const t = new Date(est + off * 864e5);
      const p = this.hijriParts(t);
      if (p.year === y && p.month === m && p.day === d) return t.toISOString().slice(0, 10);
    }
    return '';
  },

  /* small UI helpers */
  head(t) {
    return `<div class="pro-head"><div class="pro-head-ic mono">${t.glyph}</div><div><h2>${esc(this.L(t.ar, t.en))}</h2><p class="hint">${esc(this.L(t.dar, t.den))}</p></div>
      ${t.id !== 'hub' ? `<button class="ghost-btn pro-back">${esc(this.L('صندوق الأدوات', 'Toolbox'))}</button>` : ''}</div>`;
  },
  mount(panel, t, bodyHtml) {
    const box = document.createElement('div');
    box.className = 'pro-tool pro-' + t.id;
    box.innerHTML = this.head(t) + bodyHtml;
    panel.appendChild(box);
    const back = box.querySelector('.pro-back');
    if (back) back.onclick = () => App.navInTab({ kind: 'tools', toolId: 'hub' });
    return box;
  },
  tool(id) { return PRO_TOOLS.find(t => t.id === id); },
  noAi() { return `<span class="hint">${esc(this.L('الخطوة الاختيارية بالذكاء الاصطناعي تحتاج مزوّدًا بمفتاح محفوظ (الإعدادات ← الوكلاء).', 'The optional AI step needs a provider with a saved key (Settings → Agents).'))}</span>`; }
};

/* ============================ tool renderers ============================ */
const ProRender = {
  /* ---------------- hub ---------------- */
  render_hub(panel) {
    const t = Pro.tool('hub');
    const html = PRO_CATS.map(c => `<div class="pro-cat"><div class="pro-cat-title">${esc(Pro.L(c.ar, c.en))}</div><div class="pro-grid">` +
      PRO_TOOLS.filter(x => x.cat === c.id && App.toolIsOn(x.id)).map(x => `<button class="pro-card" data-id="${x.id}"><span class="pro-card-ic mono">${x.glyph}</span><span class="pro-card-t"><b>${esc(Pro.L(x.ar, x.en))}</b><span>${esc(Pro.L(x.dar, x.den))}</span></span></button>`).join('') +
      `</div></div>`).join('');
    const box = Pro.mount(panel, t, html);
    box.querySelectorAll('.pro-card').forEach(b => { b.onclick = () => App.navInTab({ kind: 'tools', toolId: b.dataset.id }); });
  },

  /* ---------------- 1. sanctions screening ---------------- */
  async render_sanctions(panel) {
    const t = Pro.tool('sanctions');
    const hasKey = window.daaix.connHasKey ? await window.daaix.connHasKey('opensanctions') : false;
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('مفتاح OpenSanctions', 'OpenSanctions key'))}</span><input id="snKey" type="password" dir="ltr" placeholder="${esc(hasKey ? I18n.t('keySaved') : Pro.L('مطلوب — من opensanctions.org/api', 'Required — from opensanctions.org/api'))}" /></label>
        <label class="pro-f pro-f-s"><span>${esc(Pro.L('حد التطابق المحتمل', 'Possible-match threshold'))}</span><input id="snThr" type="number" min="50" max="100" value="${Pro.get('proSanctionsThr', 75)}" /></label></div>
        <label class="pro-f"><span>${esc(Pro.L('الأسماء — اسم في كل سطر (يمكن إضافة الدولة بعد فاصلة منقوطة)', 'Names — one per line (optionally ; country)'))}</span><textarea id="snNames" rows="6" placeholder="Acme Trading LLC; AE&#10;محمد أحمد"></textarea></label>
        <div class="pro-actions"><button class="ghost-btn" id="snFile">${esc(Pro.L('تحميل ملف (CSV/TXT)', 'Load file (CSV/TXT)'))}</button><button class="primary" id="snRun">${esc(Pro.L('فحص', 'Screen'))}</button></div>
      </div>
      <div id="snOut"></div>
      <div class="pro-sub">${esc(Pro.L('سجل الفحوص (للتدقيق)', 'Screening log (audit trail)'))}</div><div id="snLog"></div>
      <p class="hint pro-note">${esc(Pro.L('النتائج معلومات من قوائم عامة وليست قرارًا قانونيًا؛ تحقّق من أي تطابق من المصدر الرسمي قبل اتخاذ إجراء.', 'Results are information from public lists, not a legal decision; verify any match with the official source before acting.'))}</p>`);
    const renderLog = () => {
      const log = Pro.get('proSanctionsLog', []);
      box.querySelector('#snLog').innerHTML = log.length ? `<table class="pro-table"><tr><th>${esc(Pro.L('التاريخ', 'Date'))}</th><th>${esc(Pro.L('الاسم', 'Name'))}</th><th>${esc(Pro.L('النتيجة', 'Result'))}</th><th>${esc(Pro.L('أعلى تطابق', 'Top match'))}</th></tr>` +
        log.slice(0, 50).map(r => `<tr><td>${esc(r.at)}</td><td>${esc(r.name)}</td><td><span class="pro-badge ${r.level}">${esc(ProRender.snLevel(r.level))}</span></td><td>${esc(r.top || '—')}</td></tr>`).join('') + '</table>' : `<p class="hint">—</p>`;
    };
    renderLog();
    box.querySelector('#snFile').onclick = async () => {
      const f = await window.daaix.pickFile('Lists', ['csv', 'txt']);
      if (!f) return;
      const text = typeof f.text === 'string' ? f.text : (f.data ? new TextDecoder().decode(Uint8Array.from(atob(f.data), c => c.charCodeAt(0))) : '');
      box.querySelector('#snNames').value = text.split(/\r?\n/).map(l => l.split(',').slice(0, 2).join('; ')).join('\n');
    };
    box.querySelector('#snRun').onclick = async () => {
      const k = box.querySelector('#snKey').value.trim();
      if (k) { await window.daaix.connSetKey('opensanctions', k); box.querySelector('#snKey').value = ''; }
      const thr = Math.min(100, Math.max(50, parseInt(box.querySelector('#snThr').value, 10) || 75));
      await Pro.put('proSanctionsThr', thr);
      const lines = box.querySelector('#snNames').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 200);
      const out = box.querySelector('#snOut');
      if (!lines.length) { out.innerHTML = `<p class="hint">${esc(Pro.L('أدخل اسمًا واحدًا على الأقل.', 'Enter at least one name.'))}</p>`; return; }
      const presets = await window.daaix.connPresets();
      const conn = Object.assign({}, presets.find(p => p.id === 'opensanctions'));
      const rows = [];
      out.innerHTML = `<p class="hint">${esc(Pro.L('جارٍ الفحص…', 'Screening…'))}</p>`;
      for (const line of lines) {
        const [name, country] = line.split(';').map(s => (s || '').trim());
        const res = await window.daaix.connRun(conn, name + (country ? ' ' + country : ''), {});
        if (!res || !res.ok) {
          out.innerHTML = `<p class="pro-warn">${esc(res && res.error === 'key' ? Pro.L('أدخل مفتاح OpenSanctions أولًا.', 'Enter the OpenSanctions key first.') : (typeof ApiConnectors !== 'undefined' ? ApiConnectors.errorText(res) : 'error'))}</p>`;
          return;
        }
        const scored = res.docs.map(d => ({ d, s: Math.round(Pro.similarity(name, d.title.en) * 100) })).sort((a, b) => b.s - a.s);
        const top = scored[0];
        const level = !top ? 'clear' : top.s >= 92 ? 'match' : top.s >= thr ? 'possible' : 'clear';
        rows.push({ name, country, level, top, all: scored.slice(0, 3) });
      }
      const log = Pro.get('proSanctionsLog', []);
      rows.forEach(r => log.unshift({ at: Pro.today(), name: r.name, level: r.level, top: r.top ? `${r.top.d.title.en} (${r.top.s}%)` : '' }));
      await Pro.put('proSanctionsLog', log.slice(0, 500));
      out.innerHTML = `<table class="pro-table"><tr><th>${esc(Pro.L('الاسم', 'Name'))}</th><th>${esc(Pro.L('النتيجة', 'Result'))}</th><th>${esc(Pro.L('أقرب السجلات', 'Closest records'))}</th></tr>` +
        rows.map(r => `<tr><td><b>${esc(r.name)}</b>${r.country ? ` <span class="hint">${esc(r.country)}</span>` : ''}</td><td><span class="pro-badge ${r.level}">${esc(ProRender.snLevel(r.level))}</span></td><td>${r.all.length ? r.all.map(x => `<div><a href="#" class="pro-ext" data-url="${esc((x.d.sources[0] || {}).url || '')}">${esc(x.d.title.en)}</a> <span class="hint">${x.s}%</span><div class="hint">${esc((x.d.summary && x.d.summary.en || '').slice(0, 140))}</div></div>`).join('') : '—'}</td></tr>`).join('') + '</table>' +
        `<div class="pro-actions"><button class="ghost-btn" id="snCsv">${esc(Pro.L('تصدير التقرير CSV', 'Export report CSV'))}</button></div>`;
      out.querySelectorAll('.pro-ext').forEach(a => { a.onclick = (e) => { e.preventDefault(); if (a.dataset.url) window.daaix.openExternal(a.dataset.url); }; });
      out.querySelector('#snCsv').onclick = () => Pro.exportCsv('sanctions-screening-' + Pro.today() + '.csv', ['name', 'country', 'result', 'top_match', 'score', 'link', 'date'],
        rows.map(r => [r.name, r.country || '', r.level, r.top ? r.top.d.title.en : '', r.top ? r.top.s : '', r.top ? (r.top.d.sources[0] || {}).url || '' : '', Pro.today()]));
      renderLog();
    };
  },
  snLevel(l) { return l === 'match' ? Pro.L('تطابق', 'Match') : l === 'possible' ? Pro.L('تطابق محتمل', 'Possible match') : Pro.L('لا تطابق', 'Clear'); },

  /* ---------------- 2. obligations register ---------------- */
  OBL_RE: /(يحق\s+ل|يستحق|استحق|يعاقب|يُعاقب|غرامة|عقوبة|يجب|يتعين|يلتزم|تلتزم|يلزم|على\s+[؀-ۿ]+\s+أن|لا\s+يجوز|يحظر|يُحظر|يمنع|يُمنع|خلال\s+\(?\s*\d+|مدة\s+لا\s+تتجاوز|في\s+موعد\s+لا\s+يتجاوز|\bshall\b|\bmust\b|\bmay not\b|prohibited|\bwithin\s+\d+|entitled|\bfine\b|penalt)/i,
  oblType(s) {
    if (/(يعاقب|يُعاقب|غرامة|عقوبة|\bfine\b|penalt)/i.test(s)) return 'penalty';
    if ((/(يحق\s+ل|يستحق|استحق|entitled)/i.test(s)) && !/(يجب|يلتزم|تلتزم|shall|must)/i.test(s)) return 'right';
    if (/(لا\s+يجوز|يحظر|يُحظر|يمنع|يُمنع|may not|prohibited|shall not)/i.test(s)) return 'prohibition';
    if (/(خلال\s+\(?\s*[\d\u0660-\u0669]+|خلال\s+(?:ثلاثين|ستين|تسعين|خمسة|عشرة|سبعة)|مدة\s+لا\s+تتجاوز|موعد\s+لا\s+يتجاوز|within\s+\d+|\d+\s+days)/i.test(s)) return 'deadline';
    return 'duty';
  },
  /* sentences with obligation markers, each with its article */
  extractObligations(doc) {
    const out = [];
    const push = (text, art) => {
      String(text || '').split(/(?<=[.؛؛:])\s+|\n+/).map(s => s.replace(/^[#>*\-\s]+/, '').trim()).filter(s => s.length > 25 && s.length < 600 && ProRender.OBL_RE.test(s))
        .forEach(s => out.push({ text: s, type: ProRender.oblType(s), article: art || '' }));
    };
    (doc.articles || []).forEach(a => push(a.text, a.num ? (Pro.lang() === 'en' ? 'Art. ' : 'المادة ') + a.num : ''));
    if (doc.body) {
      let art = '';
      doc.body.split('\n').forEach(line => {
        const h = /^(?:#+\s*)?((?:المادة|Article)\s*[^\n]{0,40})$/.exec(line.trim());
        if (h) { art = h[1].replace(/[:：]$/, '').trim(); return; }
        push(line, art);
      });
    }
    return out;
  },
  OBL_STATUS: ['todo', 'progress', 'done', 'na'],
  oblStatus(s) { return { todo: Pro.L('لم يبدأ', 'Not started'), progress: Pro.L('قيد التنفيذ', 'In progress'), done: Pro.L('ملتزم', 'Compliant'), na: Pro.L('غير منطبق', 'Not applicable') }[s] || s; },
  oblTypeName(s) { return { duty: Pro.L('واجب', 'Duty'), prohibition: Pro.L('حظر', 'Prohibition'), deadline: Pro.L('مهلة', 'Deadline'), right: Pro.L('حق يقابله التزام', 'Right (duty on the other party)'), penalty: Pro.L('جزاء', 'Penalty') }[s] || s; },

  render_obligations(panel) {
    const t = Pro.tool('obligations');
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('اختر الأنظمة واللوائح', 'Pick laws and regulations'))}</span><input id="obFilter" type="search" placeholder="${esc(Pro.L('تصفية بالاسم…', 'Filter by name…'))}" /></label></div>
        <div id="obDocs" class="pro-checklist"></div>
        <div class="pro-actions"><button class="primary" id="obExtract">${esc(Pro.L('استخراج الالتزامات إلى السجل', 'Extract into the register'))}</button></div>
      </div>
      <div class="pro-toolbar"><select id="obStat"><option value="">${esc(Pro.L('كل الحالات', 'All statuses'))}</option>${ProRender.OBL_STATUS.map(s => `<option value="${s}">${esc(ProRender.oblStatus(s))}</option>`).join('')}</select>
        <input id="obSearch" type="search" placeholder="${esc(Pro.L('بحث في السجل…', 'Search the register…'))}" /><span id="obCount" class="hint"></span>
        <button class="ghost-btn" id="obCsv">${esc(Pro.L('تصدير CSV', 'Export CSV'))}</button><button class="ghost-btn danger-btn" id="obClear">${esc(Pro.L('مسح السجل', 'Clear register'))}</button></div>
      <div id="obReg"></div>`);
    const docs = Pro.docsOf(Pro.enabledKbs().map(k => k.id)).filter(e => ['law', 'regulation', 'decision', 'circular', 'agreement', 'treaty', 'note'].includes(e.doc.type));
    const renderDocs = () => {
      const q = Pro.norm(box.querySelector('#obFilter').value);
      box.querySelector('#obDocs').innerHTML = docs.filter(e => !q || Pro.norm(Pro.docTitle(e.doc)).includes(q)).slice(0, 200)
        .map(e => `<label><input type="checkbox" value="${esc(e.doc.id)}" /> ${esc(Pro.docTitle(e.doc))} <span class="hint">${esc(I18n.docTypeName(e.doc.type))}</span></label>`).join('') || `<p class="hint">—</p>`;
    };
    renderDocs();
    box.querySelector('#obFilter').oninput = renderDocs;
    const renderReg = () => {
      const reg = Pro.get('proObligations', []);
      const st = box.querySelector('#obStat').value, q = Pro.norm(box.querySelector('#obSearch').value);
      const rows = reg.filter(r => (!st || r.status === st) && (!q || Pro.norm(r.text + ' ' + r.docTitle + ' ' + r.owner).includes(q)));
      box.querySelector('#obCount').textContent = `${rows.length} / ${reg.length}`;
      box.querySelector('#obReg').innerHTML = rows.length ? `<table class="pro-table pro-ob"><tr><th>${esc(Pro.L('الالتزام', 'Obligation'))}</th><th>${esc(Pro.L('النوع', 'Type'))}</th><th>${esc(Pro.L('السند', 'Source'))}</th><th>${esc(Pro.L('المسؤول', 'Owner'))}</th><th>${esc(Pro.L('الحالة', 'Status'))}</th><th>${esc(Pro.L('الدليل / الموعد', 'Evidence / due'))}</th></tr>` +
        rows.slice(0, 400).map(r => `<tr data-id="${r.id}"><td class="pro-ob-text">${esc(r.text)}</td><td><span class="pro-badge ${r.type}">${esc(ProRender.oblTypeName(r.type))}</span></td>
          <td><a href="#" class="pro-cite" data-doc="${esc(r.docId)}" data-art="">${esc(r.docTitle)}</a>${r.article ? `<div class="hint">${esc(r.article)}</div>` : ''}</td>
          <td><input data-k="owner" value="${esc(r.owner || '')}" /></td>
          <td><select data-k="status">${ProRender.OBL_STATUS.map(s => `<option value="${s}" ${r.status === s ? 'selected' : ''}>${esc(ProRender.oblStatus(s))}</option>`).join('')}</select></td>
          <td><input data-k="evidence" value="${esc(r.evidence || '')}" placeholder="${esc(Pro.L('رابط أو وصف', 'Link or note'))}" /><input data-k="due" type="date" value="${esc(r.due || '')}" /></td></tr>`).join('') + '</table>' : `<p class="hint">${esc(Pro.L('السجل فارغ. اختر نظامًا واضغط «استخراج».', 'The register is empty. Pick a law and press Extract.'))}</p>`;
      Pro.wireCites(box.querySelector('#obReg'));
      box.querySelectorAll('#obReg [data-k]').forEach(inp => {
        inp.onchange = async () => {
          const id = inp.closest('tr').dataset.id;
          const all = Pro.get('proObligations', []);
          const row = all.find(x => x.id === id);
          if (row) { row[inp.dataset.k] = inp.value; await Pro.put('proObligations', all); }
        };
      });
    };
    renderReg();
    box.querySelector('#obStat').onchange = renderReg;
    box.querySelector('#obSearch').oninput = renderReg;
    box.querySelector('#obExtract').onclick = async () => {
      const ids = [...box.querySelectorAll('#obDocs input:checked')].map(i => i.value);
      if (!ids.length) { App.toast(Pro.L('اختر نظامًا واحدًا على الأقل', 'Pick at least one law')); return; }
      const reg = Pro.get('proObligations', []);
      const seen = new Set(reg.map(r => r.docId + '|' + Pro.norm(r.text).slice(0, 120)));
      let added = 0;
      ids.forEach(id => {
        const doc = KB.get(id);
        if (!doc) return;
        ProRender.extractObligations(doc).forEach(o => {
          const key = id + '|' + Pro.norm(o.text).slice(0, 120);
          if (seen.has(key)) return;
          seen.add(key);
          reg.push({ id: Pro.uid(), docId: id, docTitle: Pro.docTitle(doc), article: o.article, text: o.text, type: o.type, owner: '', status: 'todo', evidence: '', due: '', added: Pro.today() });
          added++;
        });
      });
      await Pro.put('proObligations', reg);
      App.toast(Pro.L('أُضيف إلى السجل: ', 'Added: ') + added);
      renderReg();
    };
    box.querySelector('#obCsv').onclick = () => {
      const reg = Pro.get('proObligations', []);
      Pro.exportCsv('obligations-register.csv', ['obligation', 'type', 'law', 'article', 'owner', 'status', 'evidence', 'due'],
        reg.map(r => [r.text, r.type, r.docTitle, r.article, r.owner, r.status, r.evidence, r.due]));
    };
    box.querySelector('#obClear').onclick = async () => {
      const b = box.querySelector('#obClear');
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = Pro.L('اضغط مرة أخرى للتأكيد', 'Press again to confirm'); setTimeout(() => { b.dataset.armed = ''; b.textContent = Pro.L('مسح السجل', 'Clear register'); }, 3000); return; }
      await Pro.put('proObligations', []);
      renderReg();
    };
  },

  /* ---------------- 3. regulatory change radar ---------------- */
  radarItems(profile) {
    const kbIds = profile.kbs && profile.kbs.length ? profile.kbs : Pro.enabledKbs().map(k => k.id);
    const kw = (profile.keywords || '').split(/[,،\n]/).map(s => Pro.norm(s)).filter(Boolean);
    const items = [];
    Pro.docsOf(kbIds).forEach(({ doc, kbId }) => {
      const hay = Pro.norm(Pro.docTitle(doc) + ' ' + ((doc.summary && (doc.summary.ar || doc.summary.en)) || '') + ' ' + (doc.body || '').slice(0, 4000) + ' ' + (doc.articles || []).map(a => a.text).join(' ').slice(0, 4000));
      if (kw.length && !kw.some(k => hay.includes(k))) return;
      const L = Pro.lang();
      (doc.versionHistory || []).filter(v => v.version > 1).forEach(v => items.push({ id: `${doc.id}|v${v.version}`, docId: doc.id, kbId, title: Pro.docTitle(doc), date: v.date || '', what: (v.change && (v.change[L] || v.change.ar)) || '', by: v.by || '' }));
      (doc.articleAmendments || []).forEach(m => items.push({ id: `${doc.id}|a${m.article}|${m.date}`, docId: doc.id, kbId, title: Pro.docTitle(doc), date: m.date || '', article: m.article, what: (m.note && (m.note[L] || m.note.ar)) || '', by: m.by || '' }));
      if (!(doc.versionHistory || []).length && doc.date && kbId && KB.kbs.find(k => k.id === kbId && /^(api-|gh-|local)/.test(k.id))) items.push({ id: `${doc.id}|new`, docId: doc.id, kbId, title: Pro.docTitle(doc), date: doc.date, what: Pro.L('وثيقة جديدة أو محدَّثة في المصدر', 'New or updated in the source'), by: '' });
    });
    return items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  },
  render_radar(panel) {
    const t = Pro.tool('radar');
    const prof = Pro.get('proRadarProfile', { kbs: [], keywords: '', entity: '' });
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('اسم الجهة / العميل', 'Entity / client'))}</span><input id="rdEntity" value="${esc(prof.entity || '')}" /></label>
          <label class="pro-f"><span>${esc(Pro.L('النشاط والكلمات المفتاحية (مفصولة بفاصلة)', 'Activity keywords (comma-separated)'))}</span><input id="rdKw" value="${esc(prof.keywords || '')}" placeholder="${esc(Pro.L('عمل، أجور، بيانات شخصية', 'labour, wages, personal data'))}" /></label></div>
        <div class="pro-sub">${esc(Pro.L('الدول / قواعد المعرفة', 'Countries / knowledge bases'))}</div>
        <div class="pro-checklist pro-inline">${Pro.enabledKbs().map(k => `<label><input type="checkbox" value="${esc(k.id)}" ${(prof.kbs || []).includes(k.id) ? 'checked' : ''} /> ${esc(Pro.kbName(k))}</label>`).join('')}</div>
        <div class="pro-actions"><label class="pro-inline-check"><input type="checkbox" id="rdUnseen" checked /> ${esc(Pro.L('غير المراجَع فقط', 'Unreviewed only'))}</label><button class="primary" id="rdRun">${esc(Pro.L('عرض التعديلات', 'Show changes'))}</button></div>
      </div>
      <div id="rdOut"></div>`);
    const run = async () => {
      const p = { entity: box.querySelector('#rdEntity').value.trim(), keywords: box.querySelector('#rdKw').value.trim(), kbs: [...box.querySelectorAll('.pro-checklist input:checked')].map(i => i.value) };
      await Pro.put('proRadarProfile', p);
      const seen = new Set(Pro.get('proRadarSeen', []));
      const unseenOnly = box.querySelector('#rdUnseen').checked;
      const obl = Pro.get('proObligations', []);
      const items = ProRender.radarItems(p).filter(i => !unseenOnly || !seen.has(i.id));
      const out = box.querySelector('#rdOut');
      out.innerHTML = `<div class="pro-sub">${esc(Pro.L('التعديلات', 'Changes'))}: ${items.length}</div>` + (items.length ? items.slice(0, 150).map(i => {
        const ctl = obl.filter(o => o.docId === i.docId && (!i.article || String(o.article).includes(String(i.article)))).length;
        return `<div class="pro-item" data-id="${esc(i.id)}"><div class="pro-item-main"><a href="#" class="pro-cite" data-doc="${esc(i.docId)}" data-art="${esc(i.article || '')}">${esc(i.title)}${i.article ? ' — ' + esc(Pro.L('المادة ', 'Art. ') + i.article) : ''}</a>
          <div>${esc(i.what)}</div><div class="hint">${esc(App.fmtDate ? App.fmtDate(i.date) : i.date)}${i.by ? ' · ' + esc(i.by) : ''}${ctl ? ` · <b>${ctl}</b> ${esc(Pro.L('ضابط في السجل يحتاج مراجعة', 'register controls to review'))}` : ''}</div><div class="pro-impact"></div></div>
          <div class="pro-item-act"><button class="ghost-btn rd-impact">${esc(Pro.L('الأثر', 'Impact'))}</button><button class="ghost-btn rd-seen">${esc(seen.has(i.id) ? Pro.L('رُوجع', 'Reviewed') : Pro.L('تمّت المراجعة', 'Mark reviewed'))}</button></div></div>`;
      }).join('') : `<p class="hint">${esc(Pro.L('لا تعديلات مطابقة.', 'No matching changes.'))}</p>`);
      Pro.wireCites(out);
      out.querySelectorAll('.rd-seen').forEach(b => {
        b.onclick = async () => {
          const id = b.closest('.pro-item').dataset.id;
          const s = new Set(Pro.get('proRadarSeen', [])); s.add(id);
          await Pro.put('proRadarSeen', [...s]);
          b.textContent = Pro.L('رُوجع', 'Reviewed');
          if (unseenOnly) b.closest('.pro-item').remove();
        };
      });
      out.querySelectorAll('.rd-impact').forEach(b => {
        b.onclick = async () => {
          const item = items.find(x => x.id === b.closest('.pro-item').dataset.id);
          const slot = b.closest('.pro-item').querySelector('.pro-impact');
          if (!Pro.aiReady()) { slot.innerHTML = Pro.noAi(); return; }
          slot.innerHTML = `<span class="hint">${esc(Pro.L('جارٍ التحليل…', 'Analysing…'))}</span>`;
          const doc = KB.get(item.docId);
          const art = item.article && doc && (doc.articles || []).find(a => String(a.num) === String(item.article));
          const ps = [{ docId: item.docId, docTitle: item.title, articleNum: item.article || '', text: (art ? art.text : (doc && doc.summary && (doc.summary.ar || doc.summary.en)) || '') + '\n' + item.what }]
            .concat(Pro.hits(item.title + ' ' + item.what, 4));
          try {
            const md = await Pro.ai(Pro.L('أنت مستشار امتثال.', 'You are a compliance adviser.') + ' ' + Pro.groundedRules(),
              Pro.L(`الجهة: ${p.entity || '—'}\nنشاطها: ${p.keywords || '—'}\nالتعديل: ${item.title} — ${item.what} (${item.date})\n\nالمقاطع:\n${Pro.passageBlock(ps)}\n\nاكتب: ## ما الذي تغيّر · ## الأثر على الجهة · ## الإجراءات المطلوبة (جدول: الإجراء | المسؤول المقترح | الأولوية).`,
                `Entity: ${p.entity || '—'}\nActivity: ${p.keywords || '—'}\nChange: ${item.title} — ${item.what} (${item.date})\n\nPassages:\n${Pro.passageBlock(ps)}\n\nWrite: ## What changed · ## Impact on the entity · ## Actions (table: action | suggested owner | priority).`), 2500, ps);
            slot.innerHTML = '';
            slot.appendChild(renderMarkdown(md));
          } catch (e) { slot.innerHTML = `<span class="pro-warn">${esc(Pro.L('تعذّر التحليل', 'Analysis failed'))}</span>`; }
        };
      });
    };
    box.querySelector('#rdRun').onclick = run;
    run();
  },

  /* ---------------- 4. legal risk matrix ---------------- */
  RISK_AREAS: ['labour', 'data', 'contracts', 'competition', 'tax', 'corporate', 'licensing', 'aml', 'other'],
  areaName(a) { return { labour: Pro.L('العمل', 'Labour'), data: Pro.L('البيانات الشخصية', 'Personal data'), contracts: Pro.L('العقود', 'Contracts'), competition: Pro.L('المنافسة', 'Competition'), tax: Pro.L('الضرائب والزكاة', 'Tax & zakat'), corporate: Pro.L('الشركات والحوكمة', 'Corporate & governance'), licensing: Pro.L('التراخيص', 'Licensing'), aml: Pro.L('مكافحة غسل الأموال', 'AML'), other: Pro.L('أخرى', 'Other') }[a] || a; },
  riskLevel(score) { return score >= 15 ? 'high' : score >= 8 ? 'medium' : 'low'; },
  render_riskmatrix(panel) {
    const t = Pro.tool('riskmatrix');
    const box = Pro.mount(panel, t, `
      <div class="pro-risk-top"><div id="rmHeat" class="pro-heat"></div>
        <div class="pro-card-box pro-risk-form">
          <label class="pro-f"><span>${esc(Pro.L('الخطر', 'Risk'))}</span><input id="rmRisk" /></label>
          <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('المجال', 'Area'))}</span><select id="rmArea">${ProRender.RISK_AREAS.map(a => `<option value="${a}">${esc(ProRender.areaName(a))}</option>`).join('')}</select></label>
            <label class="pro-f pro-f-s"><span>${esc(Pro.L('الاحتمال 1–5', 'Likelihood 1–5'))}</span><input id="rmL" type="number" min="1" max="5" value="3" /></label>
            <label class="pro-f pro-f-s"><span>${esc(Pro.L('الأثر 1–5', 'Impact 1–5'))}</span><input id="rmI" type="number" min="1" max="5" value="3" /></label></div>
          <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('السند النظامي', 'Legal basis'))}</span><input id="rmBasis" placeholder="${esc(Pro.L('اسم النظام والمادة', 'Law and article'))}" /></label>
            <label class="pro-f"><span>${esc(Pro.L('المعالجة', 'Mitigation'))}</span><input id="rmMit" /></label>
            <label class="pro-f pro-f-s"><span>${esc(Pro.L('المسؤول', 'Owner'))}</span><input id="rmOwner" /></label></div>
          <div class="pro-actions"><button class="ghost-btn" id="rmFromObl">${esc(Pro.L('اقتراح من سجل الالتزامات', 'Suggest from obligations'))}</button><button class="primary" id="rmAdd">${esc(Pro.L('إضافة', 'Add'))}</button></div>
        </div></div>
      <div class="pro-toolbar"><span id="rmCount" class="hint"></span><button class="ghost-btn" id="rmCsv">${esc(Pro.L('تصدير CSV', 'Export CSV'))}</button></div>
      <div id="rmList"></div>`);
    const render = () => {
      const risks = Pro.get('proRisks', []);
      const grid = [];
      for (let i = 5; i >= 1; i--) for (let l = 1; l <= 5; l++) {
        const n = risks.filter(r => r.status !== 'closed' && +r.impact === i && +r.likelihood === l).length;
        grid.push(`<div class="pro-heat-cell ${ProRender.riskLevel(i * l)}" title="${esc(Pro.L('الأثر', 'Impact'))} ${i} × ${esc(Pro.L('الاحتمال', 'Likelihood'))} ${l}">${n || ''}</div>`);
      }
      box.querySelector('#rmHeat').innerHTML = `<div class="pro-heat-y">${esc(Pro.L('الأثر', 'Impact'))} ↑</div><div class="pro-heat-grid">${grid.join('')}</div><div class="pro-heat-x">${esc(Pro.L('الاحتمال', 'Likelihood'))} →</div>`;
      const open = risks.filter(r => r.status !== 'closed');
      box.querySelector('#rmCount').textContent = `${Pro.L('مفتوحة', 'Open')}: ${open.length} · ${Pro.L('عالية', 'High')}: ${open.filter(r => ProRender.riskLevel(r.likelihood * r.impact) === 'high').length}`;
      const sorted = risks.slice().sort((a, b) => (b.likelihood * b.impact) - (a.likelihood * a.impact));
      box.querySelector('#rmList').innerHTML = sorted.length ? `<table class="pro-table"><tr><th>${esc(Pro.L('الخطر', 'Risk'))}</th><th>${esc(Pro.L('المجال', 'Area'))}</th><th>${esc(Pro.L('الدرجة', 'Score'))}</th><th>${esc(Pro.L('السند', 'Basis'))}</th><th>${esc(Pro.L('المعالجة', 'Mitigation'))}</th><th>${esc(Pro.L('المسؤول', 'Owner'))}</th><th></th></tr>` +
        sorted.map(r => { const sc = r.likelihood * r.impact; return `<tr data-id="${r.id}" class="${r.status === 'closed' ? 'pro-closed' : ''}"><td>${esc(r.risk)}</td><td>${esc(ProRender.areaName(r.area))}</td><td><span class="pro-badge ${ProRender.riskLevel(sc)}">${sc}</span> <span class="hint">${r.likelihood}×${r.impact}</span></td><td>${esc(r.basis || '')}</td><td>${esc(r.mitigation || '')}</td><td>${esc(r.owner || '')}</td>
          <td class="pro-nowrap"><button class="ghost-btn rm-close">${esc(r.status === 'closed' ? Pro.L('إعادة فتح', 'Reopen') : Pro.L('إغلاق', 'Close'))}</button><button class="danger rm-del">✕</button></td></tr>`; }).join('') + '</table>' : `<p class="hint">${esc(Pro.L('لا مخاطر بعد.', 'No risks yet.'))}</p>`;
      box.querySelectorAll('.rm-close').forEach(b => { b.onclick = async () => { const all = Pro.get('proRisks', []); const r = all.find(x => x.id === b.closest('tr').dataset.id); r.status = r.status === 'closed' ? 'open' : 'closed'; await Pro.put('proRisks', all); render(); }; });
      box.querySelectorAll('.rm-del').forEach(b => { b.onclick = async () => { await Pro.put('proRisks', Pro.get('proRisks', []).filter(x => x.id !== b.closest('tr').dataset.id)); render(); }; });
    };
    render();
    box.querySelector('#rmAdd').onclick = async () => {
      const risk = box.querySelector('#rmRisk').value.trim();
      if (!risk) return;
      const clamp = (v) => Math.min(5, Math.max(1, parseInt(v, 10) || 3));
      const all = Pro.get('proRisks', []);
      all.push({ id: Pro.uid(), risk, area: box.querySelector('#rmArea').value, likelihood: clamp(box.querySelector('#rmL').value), impact: clamp(box.querySelector('#rmI').value), basis: box.querySelector('#rmBasis').value.trim(), mitigation: box.querySelector('#rmMit').value.trim(), owner: box.querySelector('#rmOwner').value.trim(), status: 'open', added: Pro.today() });
      await Pro.put('proRisks', all);
      ['#rmRisk', '#rmBasis', '#rmMit', '#rmOwner'].forEach(s => { box.querySelector(s).value = ''; });
      render();
    };
    box.querySelector('#rmFromObl').onclick = async () => {
      const obl = Pro.get('proObligations', []).filter(o => o.status === 'todo' || o.status === 'progress');
      if (!obl.length) { App.toast(Pro.L('لا التزامات مفتوحة في السجل', 'No open obligations in the register')); return; }
      const all = Pro.get('proRisks', []);
      const have = new Set(all.map(r => r.fromObl));
      let n = 0;
      obl.slice(0, 50).forEach(o => {
        if (have.has(o.id)) return;
        all.push({ id: Pro.uid(), fromObl: o.id, risk: Pro.L('عدم الالتزام: ', 'Non-compliance: ') + o.text.slice(0, 160), area: 'other', likelihood: o.status === 'todo' ? 3 : 2, impact: o.type === 'prohibition' ? 4 : 3, basis: o.docTitle + (o.article ? ' — ' + o.article : ''), mitigation: '', owner: o.owner || '', status: 'open', added: Pro.today() });
        n++;
      });
      await Pro.put('proRisks', all);
      App.toast(Pro.L('أُضيفت: ', 'Added: ') + n);
      render();
    };
    box.querySelector('#rmCsv').onclick = () => Pro.exportCsv('legal-risk-matrix.csv', ['risk', 'area', 'likelihood', 'impact', 'score', 'level', 'basis', 'mitigation', 'owner', 'status'],
      Pro.get('proRisks', []).map(r => [r.risk, r.area, r.likelihood, r.impact, r.likelihood * r.impact, ProRender.riskLevel(r.likelihood * r.impact), r.basis, r.mitigation, r.owner, r.status]));
  },

  /* ---------------- 5. personal data protection assessment ---------------- */
  PDPL_Q: [
    ['ropa', 'سجل أنشطة المعالجة', 'Record of processing activities', 'هل لديكم سجل محدّث بأنشطة معالجة البيانات الشخصية وأغراضها؟', 'Do you keep an up-to-date record of processing activities and their purposes?', 'سجل أنشطة معالجة البيانات الشخصية'],
    ['basis', 'الأساس النظامي والموافقة', 'Legal basis and consent', 'هل لكل معالجة أساس نظامي موثّق (موافقة أو غيرها)؟', 'Does every processing have a documented legal basis (consent or other)?', 'موافقة صاحب البيانات الشخصية'],
    ['notice', 'إشعار الخصوصية', 'Privacy notice', 'هل يُبلَّغ أصحاب البيانات بسياسة خصوصية واضحة عند الجمع؟', 'Are data subjects given a clear privacy notice at collection?', 'سياسة الخصوصية إبلاغ صاحب البيانات'],
    ['rights', 'حقوق أصحاب البيانات', 'Data subject rights', 'هل توجد إجراءات للرد على طلبات الوصول والتصحيح والإتلاف في المدد؟', 'Are there procedures to answer access, correction and deletion requests on time?', 'حق صاحب البيانات في الوصول والتصحيح والإتلاف'],
    ['minimise', 'تقليل البيانات ومدة الحفظ', 'Minimisation and retention', 'هل تُجمع البيانات بقدر الحاجة وتُتلف بعد انتهاء الغرض؟', 'Is data limited to what is needed and destroyed when the purpose ends?', 'إتلاف البيانات الشخصية انتهاء الغرض'],
    ['security', 'التدابير الأمنية', 'Security measures', 'هل توجد ضوابط تقنية وتنظيمية لحماية البيانات؟', 'Are there technical and organisational controls protecting the data?', 'التدابير اللازمة لحماية البيانات الشخصية'],
    ['breach', 'الإبلاغ عن التسرب', 'Breach notification', 'هل توجد خطة للإبلاغ عن حوادث تسرب البيانات للجهة المختصة وأصحاب البيانات؟', 'Is there a plan to notify the authority and data subjects of breaches?', 'إشعار الجهة المختصة تسرب البيانات'],
    ['transfer', 'نقل البيانات خارج الدولة', 'Cross-border transfer', 'هل تُنقل البيانات خارج الدولة وفق الشروط النظامية؟', 'Are transfers abroad done under the legal conditions?', 'نقل البيانات الشخصية خارج المملكة'],
    ['processors', 'التعاقد مع المعالجين', 'Processor contracts', 'هل تتضمن عقود مقدّمي الخدمات التزامات حماية البيانات؟', 'Do service-provider contracts include data protection obligations?', 'جهة المعالجة التعاقد'],
    ['dpia', 'تقييم الأثر', 'Impact assessment', 'هل يُقيَّم أثر المعالجة عالية المخاطر قبل البدء؟', 'Is high-risk processing assessed before it starts?', 'تقييم الآثار المترتبة على معالجة البيانات'],
    ['dpo', 'مسؤول حماية البيانات', 'Data protection officer', 'هل عُيّن مسؤول عن حماية البيانات عند اللزوم؟', 'Has a data protection officer been appointed where required?', 'تعيين مسؤول حماية البيانات'],
    ['training', 'التدريب والتوعية', 'Training and awareness', 'هل يتلقى الموظفون تدريبًا دوريًا على حماية البيانات؟', 'Do staff receive regular data protection training?', 'التوعية حماية البيانات'],
    ['sensitive', 'البيانات الحساسة', 'Sensitive data', 'هل تُعالج البيانات الصحية أو الائتمانية أو الحساسة بضوابط إضافية؟', 'Is health, credit or sensitive data processed with extra controls?', 'البيانات الحساسة الصحية الائتمانية'],
    ['marketing', 'التسويق المباشر', 'Direct marketing', 'هل تُرسل رسائل تسويقية بموافقة مع خيار إلغاء الاشتراك؟', 'Are marketing messages sent with consent and an opt-out?', 'استخدام البيانات الشخصية لأغراض تسويقية']
  ],
  render_pdpl(panel) {
    const t = Pro.tool('pdpl');
    const ans = Pro.get('proPdpl', {});
    const opts = [['yes', Pro.L('نعم', 'Yes')], ['partial', Pro.L('جزئيًا', 'Partly')], ['no', Pro.L('لا', 'No')], ['na', Pro.L('لا ينطبق', 'N/A')]];
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box"><table class="pro-table pro-q">${ProRender.PDPL_Q.map(q => `<tr data-q="${q[0]}"><td><b>${esc(Pro.L(q[1], q[2]))}</b><div class="hint">${esc(Pro.L(q[3], q[4]))}</div></td><td class="pro-nowrap">${opts.map(o => `<label class="pro-radio"><input type="radio" name="pq-${q[0]}" value="${o[0]}" ${ans[q[0]] === o[0] ? 'checked' : ''} /> ${esc(o[1])}</label>`).join('')}</td></tr>`).join('')}</table>
      <div class="pro-actions"><button class="primary" id="pqRun">${esc(Pro.L('تقرير الفجوات', 'Gap report'))}</button></div></div>
      <div id="pqOut"></div>`);
    box.querySelectorAll('input[type=radio]').forEach(r => { r.onchange = async () => { const a = Pro.get('proPdpl', {}); a[r.name.slice(3)] = r.value; await Pro.put('proPdpl', a); }; });
    box.querySelector('#pqRun').onclick = () => {
      const a = Pro.get('proPdpl', {});
      const scored = ProRender.PDPL_Q.filter(q => a[q[0]] && a[q[0]] !== 'na');
      const pts = scored.reduce((s, q) => s + (a[q[0]] === 'yes' ? 2 : a[q[0]] === 'partial' ? 1 : 0), 0);
      const pct = scored.length ? Math.round(pts / (scored.length * 2) * 100) : 0;
      const gaps = ProRender.PDPL_Q.filter(q => a[q[0]] === 'no' || a[q[0]] === 'partial' || !a[q[0]]);
      const pdKbDocs = KB.index.filter(e => /حماية البيانات|personal data/i.test(Pro.docTitle(e.doc))).map(e => e.doc.id);
      const scope = pdKbDocs.length ? new Set(pdKbDocs) : null;
      let md = `**${Pro.L('نسبة الامتثال التقريبية', 'Approximate compliance')}: ${pct}%** (${scored.length}/${ProRender.PDPL_Q.length} ${Pro.L('مُجاب', 'answered')})\n\n`;
      const out = box.querySelector('#pqOut');
      out.innerHTML = `<div class="pro-score"><div class="pro-score-bar"><span style="width:${pct}%"></span></div><b>${pct}%</b></div>`;
      const list = document.createElement('div');
      gaps.forEach(q => {
        const ps = Retrieval.retrieve(q[5], { topK: 2, scopeDocIds: scope });
        const st = a[q[0]] ? (a[q[0]] === 'no' ? Pro.L('غير موجود', 'Missing') : Pro.L('جزئي', 'Partial')) : Pro.L('لم يُجب', 'Unanswered');
        md += `### ${Pro.L(q[1], q[2])} — ${st}\n${Pro.L(q[3], q[4])}\n${ps.map(p => `- ${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}`).join('\n') || '- ' + Pro.L('لا يوجد نص في قاعدة المعرفة', 'No text in the knowledge base')}\n\n`;
        const d = document.createElement('div');
        d.className = 'pro-item';
        d.innerHTML = `<div class="pro-item-main"><b>${esc(Pro.L(q[1], q[2]))}</b> <span class="pro-badge ${a[q[0]] === 'partial' ? 'medium' : 'high'}">${esc(st)}</span><div class="hint">${esc(Pro.L(q[3], q[4]))}</div><div>${ps.map((p, i) => Pro.citeHtml(p)).join(' · ') || `<span class="hint">${esc(Pro.L('لا يوجد نص في قاعدة المعرفة', 'No text in the knowledge base'))}</span>`}</div></div>`;
        list.appendChild(d);
      });
      out.appendChild(list);
      Pro.wireCites(out);
      const act = document.createElement('div');
      act.className = 'pro-actions';
      act.innerHTML = `<button class="ghost-btn">${esc(Pro.L('حفظ التقرير في الملاحظات', 'Save report to notes'))}</button>`;
      act.firstChild.onclick = () => Pro.toNotes(Pro.L('تقرير فجوات حماية البيانات الشخصية', 'Personal data protection gap report') + ' — ' + Pro.today(), md);
      out.appendChild(act);
    };
  },

  /* ---------------- 6. third-party due diligence ---------------- */
  TPDD_CHECKS: [['cr', 'السجل التجاري موثّق وساري', 'Commercial registration verified and valid'], ['ubo', 'المالك المستفيد الحقيقي معروف', 'Ultimate beneficial owner identified'], ['lic', 'التراخيص اللازمة للنشاط قائمة', 'Required activity licences in place'], ['abc', 'سياسة لمكافحة الرشوة والفساد', 'Anti-bribery and corruption policy'], ['clauses', 'العقد يتضمن بنود الالتزام والتدقيق والإنهاء', 'Contract has compliance, audit and termination clauses'], ['fin', 'لا مؤشرات تعثّر مالي معروفة', 'No known financial distress']],
  render_tpdd(panel) {
    const t = Pro.tool('tpdd');
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('اسم الطرف', 'Party name'))}</span><input id="tdName" /></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('الدولة', 'Country'))}</span><input id="tdCountry" /></label>
          <label class="pro-f"><span>${esc(Pro.L('النشاط / العلاقة', 'Activity / relationship'))}</span><input id="tdAct" placeholder="${esc(Pro.L('مورد، وكيل، شريك…', 'Supplier, agent, partner…'))}" /></label></div>
        <div class="pro-sub">${esc(Pro.L('قائمة التحقق', 'Checklist'))}</div>
        <div class="pro-checklist pro-inline">${ProRender.TPDD_CHECKS.map(c => `<label><input type="checkbox" value="${c[0]}" /> ${esc(Pro.L(c[1], c[2]))}</label>`).join('')}</div>
        <div class="pro-actions"><button class="primary" id="tdRun">${esc(Pro.L('إعداد الملف', 'Build the file'))}</button></div>
      </div>
      <div id="tdOut"></div>
      <div class="pro-sub">${esc(Pro.L('الملفات السابقة', 'Previous files'))}</div><div id="tdList"></div>`);
    const renderList = () => {
      const list = Pro.get('proTpdd', []);
      box.querySelector('#tdList').innerHTML = list.length ? `<table class="pro-table"><tr><th>${esc(Pro.L('الطرف', 'Party'))}</th><th>${esc(Pro.L('الدولة', 'Country'))}</th><th>${esc(Pro.L('المخاطر', 'Risk'))}</th><th>${esc(Pro.L('التاريخ', 'Date'))}</th></tr>` +
        list.slice(0, 100).map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.country || '')}</td><td><span class="pro-badge ${r.level}">${esc(ProRender.lvlName(r.level))} (${r.score})</span></td><td>${esc(r.at)}</td></tr>`).join('') + '</table>' : `<p class="hint">—</p>`;
    };
    renderList();
    box.querySelector('#tdRun').onclick = async () => {
      const name = box.querySelector('#tdName').value.trim();
      if (!name) return;
      const country = box.querySelector('#tdCountry').value.trim(), act = box.querySelector('#tdAct').value.trim();
      const checks = new Set([...box.querySelectorAll('.pro-checklist input:checked')].map(i => i.value));
      const out = box.querySelector('#tdOut');
      out.innerHTML = `<p class="hint">${esc(Pro.L('جارٍ الفحص…', 'Checking…'))}</p>`;
      let sanc = { state: 'skipped', top: null };
      const hasKey = window.daaix.connHasKey ? await window.daaix.connHasKey('opensanctions') : false;
      if (hasKey) {
        const presets = await window.daaix.connPresets();
        const res = await window.daaix.connRun(presets.find(p => p.id === 'opensanctions'), name + (country ? ' ' + country : ''), {});
        if (res && res.ok) {
          const top = res.docs.map(d => ({ d, s: Math.round(Pro.similarity(name, d.title.en) * 100) })).sort((a, b) => b.s - a.s)[0];
          sanc = { state: !top ? 'clear' : top.s >= 92 ? 'match' : top.s >= Pro.get('proSanctionsThr', 75) ? 'possible' : 'clear', top };
        } else sanc.state = 'error';
      }
      const kbHits = Retrieval.retrieve(name, { topK: 6 }).filter(p => Pro.norm(p.text).includes(Pro.norm(name).split(' ')[0]));
      let score = 0;
      if (sanc.state === 'match') score += 60; else if (sanc.state === 'possible') score += 30;
      if (kbHits.some(p => p.type === 'ruling')) score += 15; else if (kbHits.length) score += 8;
      score += (ProRender.TPDD_CHECKS.length - checks.size) * 5;
      score = Math.min(100, score);
      const level = score >= 50 ? 'high' : score >= 25 ? 'medium' : 'low';
      const sancTxt = { skipped: Pro.L('لم يُفحص (أضف مفتاح OpenSanctions في أداة فحص العقوبات)', 'Not screened (add the OpenSanctions key in the screening tool)'), error: Pro.L('تعذّر الفحص', 'Screening failed'), clear: Pro.L('لا تطابق', 'Clear'), possible: Pro.L('تطابق محتمل', 'Possible match'), match: Pro.L('تطابق', 'Match') }[sanc.state];
      const md = [`**${Pro.L('الطرف', 'Party')}:** ${name}${country ? ' — ' + country : ''}${act ? ' — ' + act : ''}`, `**${Pro.L('درجة المخاطر', 'Risk score')}:** ${score}/100 (${ProRender.lvlName(level)})`,
        `## ${Pro.L('فحص العقوبات', 'Sanctions screening')}`, sancTxt + (sanc.top ? ` — ${sanc.top.d.title.en} (${sanc.top.s}%)` : ''),
        `## ${Pro.L('إشارات في قاعدة المعرفة', 'Knowledge-base mentions')}`, kbHits.length ? kbHits.map(p => `- ${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}`).join('\n') : Pro.L('لا يوجد', 'None'),
        `## ${Pro.L('قائمة التحقق', 'Checklist')}`, ProRender.TPDD_CHECKS.map(c => `- [${checks.has(c[0]) ? 'x' : ' '}] ${Pro.L(c[1], c[2])}`).join('\n')].join('\n\n');
      out.innerHTML = `<div class="pro-card-box"><div class="pro-score"><div class="pro-score-bar ${level}"><span style="width:${score}%"></span></div><b>${score}/100 — ${esc(ProRender.lvlName(level))}</b></div></div>`;
      const body = document.createElement('div');
      body.className = 'pro-card-box';
      body.appendChild(renderMarkdown(md));
      out.appendChild(body);
      const actions = document.createElement('div');
      actions.className = 'pro-actions';
      actions.innerHTML = `<button class="ghost-btn">${esc(Pro.L('حفظ الملف في الملاحظات', 'Save file to notes'))}</button>`;
      actions.firstChild.onclick = () => Pro.toNotes(Pro.L('عناية واجبة: ', 'Due diligence: ') + name, md);
      out.appendChild(actions);
      const list = Pro.get('proTpdd', []);
      list.unshift({ name, country, act, score, level, sanctions: sanc.state, at: Pro.today() });
      await Pro.put('proTpdd', list.slice(0, 300));
      renderList();
    };
  },
  lvlName(l) { return { high: Pro.L('عالية', 'High'), medium: Pro.L('متوسطة', 'Medium'), low: Pro.L('منخفضة', 'Low') }[l] || l; }
};
