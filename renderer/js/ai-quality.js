'use strict';

/* v1.6.54: one output standard for every AI answer in DaAIx (agents, skills, reader chat,
   deliberation, professional tools):
   - a fixed, well-organised structure (direct answer first, headed sections, numbered
     points, tables for comparisons, verbatim quotes for legal text);
   - precision: only citation numbers that exist in the context are kept, the model's own
     "Sources" block is dropped, and the app appends a verified "Sources" section built from
     the knowledge-base metadata of the passages actually cited. */

const AIQ_STANDARD = {
  ar: [
    'معيار تنظيم الإجابة (إلزامي):',
    '1. ابدأ بفقرة «الخلاصة» من سطرين إلى ثلاثة تجيب عن السؤال مباشرة.',
    '2. ثم أقسام بعناوين ## وأقسام فرعية ### عند الحاجة؛ لا تتجاوز مستويين من العناوين.',
    '3. النقاط المتسلسلة مرقّمة (1. 2. 3.) والنقاط غير المتسلسلة بشرطة (-). المقارنات في جدول.',
    '4. عند الاستناد إلى نص نظامي انقله حرفيًا داخل اقتباس (>) واذكر اسم النظام ورقم المادة كما وردا في السياق تمامًا.',
    '5. أسند كل معلومة أو حكم أو رقم إلى رقم المقطع [n] بعده مباشرة. لا تستخدم رقمًا غير موجود في السياق.',
    '6. افصل بين «النص النظامي» و«التحليل» و«التوصية»؛ وضع ما لم يرد في السياق تحت «ملاحظات وحدود» صراحة.',
    '7. اكتب بدقة: التواريخ والأرقام والمدد والجهات كما وردت حرفيًا، دون تقريب أو افتراض.',
    '8. لا تكتب قسمًا للمصادر أو المراجع في النهاية؛ التطبيق يلحق قائمة المصادر الموثّقة تلقائيًا.',
    '9. لا مقدمات إنشائية ولا تكرار؛ عبارات قصيرة واضحة بالعربية الفصحى.'
  ].join('\n'),
  en: [
    'Answer organisation standard (mandatory):',
    '1. Start with a 2–3 line "Summary" that answers the question directly.',
    '2. Then sections with ## headings and ### sub-sections when needed; never more than two heading levels.',
    '3. Sequential points are numbered (1. 2. 3.), non-sequential points use dashes (-). Comparisons go in a table.',
    '4. When relying on a legal text, quote it verbatim in a blockquote (>) and give the law name and article number exactly as in the context.',
    '5. Put the passage number [n] right after every fact, rule or figure. Never use a number that is not in the context.',
    '6. Separate "Legal text", "Analysis" and "Recommendation"; put anything not in the context under "Notes and limits" explicitly.',
    '7. Be exact: dates, figures, periods and authorities verbatim, no rounding or assumptions.',
    '8. Do not write a Sources or References section at the end; the app appends the verified source list automatically.',
    '9. No filler and no repetition; short, clear sentences.'
  ].join('\n')
};

const AIQ = {
  lang() { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? 'en' : 'ar'; },
  L(ar, en) { return this.lang() === 'en' ? en : ar; },

  standard(lang) { return AIQ_STANDARD[lang || this.lang()] || AIQ_STANDARD.ar; },

  /* the model's own trailing sources / references block (any heading level or bold label) */
  SRC_HEAD: /^\s*(?:#{1,6}\s*|\*\*)?\s*(?:المصادر|المراجع|مصادر الوثائق|المصادر والمراجع|Sources|References|Sources cited)\s*(?:\*\*)?\s*[:：]?\s*$/im,

  stripSources(md) {
    const s = String(md || '');
    const re = new RegExp(this.SRC_HEAD.source, 'gim');
    let m, idx = -1;
    while ((m = re.exec(s))) idx = m.index;
    if (idx < 0) return s.trim();
    /* only strip a real trailing block: nothing but list / reference lines after it */
    const rest = s.slice(idx).replace(/^\s*\S.*$/m, '');
    if (/^\s*#{1,6}\s+\S/m.test(rest)) return s.trim();
    return s.slice(0, idx).replace(/\n-{3,}\s*$/, '').trim();
  },

  usedCites(md) {
    const set = new Set();
    String(md || '').replace(/\[(\d{1,3})\]/g, (m, n) => { set.add(parseInt(n, 10)); return m; });
    return set;
  },

  /* drop citation numbers that do not exist in the context (precision) */
  sanitize(md, count) {
    if (!count) return String(md || '');
    return String(md || '').replace(/\[(\d{1,3})\](?!\()/g, (m, n) => (parseInt(n, 10) >= 1 && parseInt(n, 10) <= count) ? m : '');
  },

  meta(c) {
    const doc = (typeof KB !== 'undefined' && KB.get && c.docId) ? KB.get(c.docId) : null;
    const kb = doc && typeof KB !== 'undefined' ? (KB.kbs || []).find(k => k.id === doc.kbId) : null;
    const lang = this.lang();
    const pick = (o) => (o && typeof o === 'object') ? (o[lang] || o.ar || o.en || '') : (o || '');
    const url = doc && (doc.url || ((doc.sources || []).find(s => s && s.url) || {}).url || '');
    return {
      docId: c.docId || '',
      title: c.docTitle || (doc ? pick(doc.title) : '') || c.docId || '',
      article: c.articleNum || '',
      kb: kb ? pick(kb.name) : '',
      number: doc && (doc.number || doc.docNumber) ? String(doc.number || doc.docNumber) : '',
      date: doc && (doc.issueDate || doc.date) ? String(doc.issueDate || doc.date) : '',
      url: /^https?:\/\//.test(url || '') ? url : ''
    };
  },

  /* the sources actually cited (keeping their [n] numbers); when nothing is cited, the
     unique documents that were consulted */
  sourcesList(md, citations) {
    const cites = (citations || []).filter(Boolean);
    if (!cites.length) return { items: [], cited: false };
    const used = [...this.usedCites(md)].filter(n => n >= 1 && n <= cites.length).sort((a, b) => a - b);
    if (used.length) return { items: used.map(n => Object.assign({ n }, this.meta(cites[n - 1]))), cited: true };
    const seen = new Set(), items = [];
    cites.forEach(c => {
      const key = c.docId + '|' + (c.articleNum || '');
      if (seen.has(key) || items.length >= 8) return;
      seen.add(key);
      items.push(this.meta(c));
    });
    return { items, cited: false };
  },

  line(it) {
    const parts = [`**${it.title}**`];
    if (it.article) parts.push(it.article);
    if (it.number) parts.push(this.L('رقم ', 'No. ') + it.number);
    if (it.date) parts.push(it.date);
    if (it.kb) parts.push(it.kb);
    let s = parts.join(' — ');
    if (it.url) s += ` — [${this.L('الرابط الرسمي', 'official link')}](${it.url})`;
    return s;
  },

  sourcesMd(list) {
    if (!list.items.length) return '';
    const head = list.cited ? this.L('المصادر', 'Sources') : this.L('الوثائق التي رُجع إليها', 'Documents consulted');
    const rows = list.items.map((it, i) => list.cited ? `- [${it.n}] ${this.line(it)}` : `${i + 1}. ${this.line(it)}`);
    return `## ${head}\n\n${rows.join('\n')}`;
  },

  /* full pipeline: clean body + verified sources; md is what gets copied / saved / recorded */
  finalize(md, citations) {
    const count = (citations || []).length;
    const body = this.sanitize(this.stripSources(md), count).replace(/\n{3,}/g, '\n\n').trim();
    const list = this.sourcesList(body, citations);
    const src = this.sourcesMd(list);
    return { body, list, sourcesMd: src, md: src ? body + '\n\n---\n\n' + src : body };
  },

  /* clickable sources block for the UI */
  renderSources(list) {
    const box = document.createElement('div');
    box.className = 'ai-sources';
    if (!list || !list.items.length) return box;
    const head = list.cited ? this.L('المصادر', 'Sources') : this.L('الوثائق التي رُجع إليها', 'Documents consulted');
    const e = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    box.innerHTML = `<div class="ais-head">${e(head)}<span class="ais-count">${list.items.length}</span></div><ol class="ais-list">` +
      list.items.map((it, i) => `<li data-i="${i}">` +
        (list.cited ? `<span class="ais-n">[${it.n}]</span>` : `<span class="ais-n">${i + 1}</span>`) +
        `<span class="ais-body"><a href="#" class="ais-title">${e(it.title)}</a>` +
        (it.article ? `<span class="ais-art">${e(it.article)}</span>` : '') +
        `<span class="ais-meta">${[it.number ? this.L('رقم ', 'No. ') + it.number : '', it.date, it.kb].filter(Boolean).map(e).join(' · ')}</span>` +
        (it.url ? `<a href="#" class="ais-url" data-url="${e(it.url)}">${e(this.L('الرابط الرسمي', 'Official link'))}</a>` : '') +
        `</span></li>`).join('') + '</ol>';
    box.querySelectorAll('li').forEach(li => {
      const it = list.items[parseInt(li.dataset.i, 10)];
      const t = li.querySelector('.ais-title');
      if (t) t.onclick = (ev) => { ev.preventDefault(); if (it.docId && typeof App !== 'undefined') App.navInTab({ kind: 'doc', docId: it.docId, article: it.article || null }); };
      const u = li.querySelector('.ais-url');
      if (u) u.onclick = (ev) => { ev.preventDefault(); if (window.daaix && window.daaix.openExternal) window.daaix.openExternal(u.dataset.url); };
    });
    return box;
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = { AIQ, AIQ_STANDARD };
