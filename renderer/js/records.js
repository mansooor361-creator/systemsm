'use strict';

/* v1.6.54: records of studies and projects — every AI answer, skill run, deliberation,
   document chat and tool analysis is kept automatically (project, skill, agent, provider,
   model, date, verified sources). A record can be promoted to a «study» with its own title
   and notes; a whole project exports as one dossier. Stored in userData/daaix-data/records.json. */

const REC_KINDS = [
  { id: 'answer', ar: 'إجابة', en: 'Answer' },
  { id: 'skill', ar: 'مهارة', en: 'Skill' },
  { id: 'deliberation', ar: 'مداولة', en: 'Deliberation' },
  { id: 'chat', ar: 'محادثة وثيقة', en: 'Document chat' },
  { id: 'tool', ar: 'أداة', en: 'Tool' },
  { id: 'study', ar: 'دراسة', en: 'Study' }
];
const REC_MAX = 3000;

const Records = {
  items: [],
  loaded: false,
  _loading: null,
  _saveT: null,
  sel: null,
  filter: { q: '', project: '', kind: '' },

  L(ar, en) { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? en : ar; },
  e(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },

  async load() {
    if (this.loaded) return;
    if (!this._loading) {
      this._loading = (async () => {
        let d = null;
        try { d = window.daaix && window.daaix.dataRead ? await window.daaix.dataRead('records') : null; } catch { d = null; }
        const prev = this.items || [];
        this.items = (d && Array.isArray(d.items) ? d.items : []).concat(prev.filter(p => !(d && d.items || []).some(x => x.id === p.id)));
        this.loaded = true;
      })();
    }
    await this._loading;
  },

  autoOn() {
    const s = (typeof App !== 'undefined' && App.settings) || {};
    return s.recordsAuto !== false;
  },

  save() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => {
      if (window.daaix && window.daaix.dataWrite) window.daaix.dataWrite('records', { version: 1, items: this.items });
    }, 250);
  },

  projectName() {
    return (typeof Agents !== 'undefined' && Agents.project) ? Agents.project : '';
  },

  async add(rec) {
    if (!rec || !rec.markdown || !this.autoOn()) return null;
    await this.load();
    const item = {
      id: 'rec-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
      kind: REC_KINDS.some(k => k.id === rec.kind) ? rec.kind : 'answer',
      title: String(rec.title || '').replace(/\s+/g, ' ').trim().slice(0, 160) || this.L('بدون عنوان', 'Untitled'),
      question: String(rec.question || '').slice(0, 4000),
      markdown: String(rec.markdown).slice(0, 400000),
      project: rec.project != null ? String(rec.project) : this.projectName(),
      agent: String(rec.agent || ''), skill: String(rec.skill || ''),
      provider: String(rec.provider || ''), model: String(rec.model || ''),
      sources: (rec.sources || []).filter(Boolean).slice(0, 60).map(s => ({ docId: String(s.docId || ''), docTitle: String(s.docTitle || ''), articleNum: String(s.articleNum || '') })),
      study: false, notes: '',
      at: new Date().toISOString()
    };
    this.items.unshift(item);
    if (this.items.length > REC_MAX) {
      /* drop the oldest non-study records first */
      for (let i = this.items.length - 1; i >= 0 && this.items.length > REC_MAX; i--) if (!this.items[i].study) this.items.splice(i, 1);
    }
    this.save();
    return item;
  },

  get(id) { return this.items.find(r => r.id === id) || null; },

  update(id, patch) {
    const r = this.get(id);
    if (!r) return null;
    Object.assign(r, patch);
    this.save();
    return r;
  },

  remove(id) {
    this.items = this.items.filter(r => r.id !== id);
    if (this.sel === id) this.sel = null;
    this.save();
  },

  kindLabel(id) { const k = REC_KINDS.find(x => x.id === id); return k ? this.L(k.ar, k.en) : id; },

  fmtDate(iso) {
    try { return new Date(iso).toLocaleString(this.L('ar-SA-u-ca-gregory-nu-latn', 'en-GB'), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; }
  },

  filtered() {
    const f = this.filter;
    const q = (f.q || '').trim().toLowerCase();
    return this.items.filter(r =>
      (!f.project || (f.project === '__none__' ? !r.project : r.project === f.project)) &&
      (!f.kind || (f.kind === 'study' ? r.study : r.kind === f.kind)) &&
      (!q || (r.title + ' ' + r.question + ' ' + r.markdown + ' ' + r.notes).toLowerCase().includes(q)));
  },

  projects() { return [...new Set(this.items.map(r => r.project).filter(Boolean))].sort(); },

  toMarkdown(r) {
    const meta = [
      `- ${this.L('النوع', 'Type')}: ${r.study ? this.L('دراسة', 'Study') + ' / ' : ''}${this.kindLabel(r.kind)}`,
      r.project ? `- ${this.L('المشروع', 'Project')}: ${r.project}` : '',
      r.skill ? `- ${this.L('المهارة', 'Skill')}: ${r.skill}` : '',
      r.agent ? `- ${this.L('الوكيل', 'Agent')}: ${r.agent}` : '',
      r.provider ? `- ${this.L('المزوّد / النموذج', 'Provider / model')}: ${r.provider}${r.model ? ' / ' + r.model : ''}` : '',
      `- ${this.L('التاريخ', 'Date')}: ${this.fmtDate(r.at)}`
    ].filter(Boolean).join('\n');
    return [`# ${r.title}`, '', meta, '',
      r.question && r.question !== r.title ? `## ${this.L('السؤال', 'Question')}\n\n${r.question}\n` : '',
      r.notes ? `## ${this.L('ملاحظات الدراسة', 'Study notes')}\n\n${r.notes}\n` : '',
      r.markdown].filter(s => s !== '').join('\n');
  },

  dossier(project) {
    const list = this.items.filter(r => (project ? r.project === project : true)).slice().reverse();
    const title = project ? this.L('ملف المشروع: ', 'Project dossier: ') + project : this.L('سجل الدراسات والمشاريع', 'Studies and projects log');
    const toc = list.map((r, i) => `${i + 1}. ${r.study ? '★ ' : ''}${r.title} — ${this.kindLabel(r.kind)} — ${this.fmtDate(r.at)}`).join('\n');
    return [`# ${title}`, '', `${this.L('عدد السجلات', 'Records')}: ${list.length}`, '', `## ${this.L('الفهرس', 'Contents')}`, '', toc, '',
      ...list.map(r => '\n---\n\n' + this.toMarkdown(r).replace(/^# /, '## ').replace(/\n## /g, '\n### '))].join('\n');
  },

  safeName(s) { return String(s || 'record').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'record'; },

  async exportOne(r) { if (window.daaix.saveText) await window.daaix.saveText(this.safeName(r.title) + '.md', this.toMarkdown(r)); },
  async exportDossier(project) { if (window.daaix.saveText) await window.daaix.saveText(this.safeName(project || this.L('السجلات', 'records')) + '.md', this.dossier(project)); },
  async exportJson() { if (window.daaix.saveText) await window.daaix.saveText('daaix-records.json', JSON.stringify({ version: 1, exported: new Date().toISOString(), items: this.filtered() }, null, 2)); },

  /* ---------------- settings pane ---------------- */
  async renderPane(root) {
    if (!root) return;
    await this.load();
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const f = this.filter;
    const projOpts = `<option value="">${e(L('كل المشاريع', 'All projects'))}</option><option value="__none__"${f.project === '__none__' ? ' selected' : ''}>${e(L('بدون مشروع', 'No project'))}</option>` +
      this.projects().map(p => `<option value="${e(p)}"${f.project === p ? ' selected' : ''}>${e(p)}</option>`).join('');
    const kindOpts = `<option value="">${e(L('كل الأنواع', 'All types'))}</option>` + REC_KINDS.map(k => `<option value="${k.id}"${f.kind === k.id ? ' selected' : ''}>${e(L(k.ar, k.en))}</option>`).join('');
    root.innerHTML = `
      <div class="set-card rec-top">
        <label class="rec-auto"><span>${e(L('حفظ السجلات تلقائيًا (كل إجابة ومهارة ومداولة وتحليل أداة)', 'Save records automatically (every answer, skill, deliberation and tool analysis)'))}</span>
          <label class="switch"><input type="checkbox" id="recAuto" ${this.autoOn() ? 'checked' : ''} /><span class="sl"></span></label></label>
        <div class="rec-stats">${e(L('السجلات', 'Records'))}: <b>${this.items.length}</b> · ${e(L('الدراسات', 'Studies'))}: <b>${this.items.filter(r => r.study).length}</b> · ${e(L('المشاريع', 'Projects'))}: <b>${this.projects().length}</b></div>
      </div>
      <div class="rec-bar">
        <input id="recSearch" type="search" placeholder="${e(L('ابحث في السجلات…', 'Search records…'))}" value="${e(f.q)}" />
        <select id="recProject">${projOpts}</select>
        <select id="recKind">${kindOpts}</select>
        <button class="ghost-btn" id="recDossier">${e(L('تصدير ملف المشروع', 'Export dossier'))}</button>
        <button class="ghost-btn" id="recJson">JSON</button>
      </div>
      <div class="rec-split">
        <div class="rec-list" id="recList"></div>
        <div class="rec-view" id="recView"></div>
      </div>`;
    root.querySelector('#recAuto').onchange = (ev) => { App.settings.recordsAuto = ev.target.checked; window.daaix.settingsSet({ recordsAuto: ev.target.checked }); };
    const re = () => this.renderPane(root);
    root.querySelector('#recSearch').oninput = (ev) => { f.q = ev.target.value; this.renderList(root); };
    root.querySelector('#recProject').onchange = (ev) => { f.project = ev.target.value; re(); };
    root.querySelector('#recKind').onchange = (ev) => { f.kind = ev.target.value; re(); };
    root.querySelector('#recDossier').onclick = () => this.exportDossier(f.project && f.project !== '__none__' ? f.project : '');
    root.querySelector('#recJson').onclick = () => this.exportJson();
    this.renderList(root);
  },

  renderList(root) {
    const list = root.querySelector('#recList');
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const items = this.filtered();
    if (!items.length) {
      list.innerHTML = `<p class="hint rec-empty">${e(L('لا توجد سجلات بعد — تُحفظ تلقائيًا عند استخدام AI DaAIx.', 'No records yet — they are saved automatically as you use AI DaAIx.'))}</p>`;
      root.querySelector('#recView').innerHTML = '';
      return;
    }
    if (!this.sel || !items.some(r => r.id === this.sel)) this.sel = items[0].id;
    list.innerHTML = items.slice(0, 400).map(r => `
      <button class="rec-item${r.id === this.sel ? ' active' : ''}" data-id="${r.id}">
        <span class="rec-item-title">${r.study ? '<span class="rec-star">★</span>' : ''}${e(r.title)}</span>
        <span class="rec-item-meta"><span class="rec-kind k-${r.kind}">${e(this.kindLabel(r.kind))}</span>${r.project ? `<span>${e(r.project)}</span>` : ''}<span>${e(this.fmtDate(r.at))}</span></span>
      </button>`).join('');
    list.querySelectorAll('.rec-item').forEach(b => b.onclick = () => { this.sel = b.dataset.id; this.renderList(root); });
    this.renderView(root);
  },

  renderView(root) {
    const view = root.querySelector('#recView');
    const r = this.get(this.sel);
    if (!r) { view.innerHTML = ''; return; }
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    view.innerHTML = `
      <div class="rec-view-head">
        <input class="rec-title-in" id="recTitle" value="${e(r.title)}" />
        <div class="rec-acts">
          <button class="ghost-btn" id="recStudy">${r.study ? e(L('إلغاء الدراسة', 'Unmark study')) : e(L('حفظ كدراسة ★', 'Save as study ★'))}</button>
          <button class="ghost-btn" id="recNotes">${e(L('إلى الملاحظات', 'To notes'))}</button>
          <button class="ghost-btn" id="recExport">${e(L('تصدير', 'Export'))}</button>
          <button class="ghost-btn danger-txt" id="recDel">${e(L('حذف', 'Delete'))}</button>
        </div>
      </div>
      <div class="rec-meta">${[this.kindLabel(r.kind), r.project, r.skill, r.agent, r.provider + (r.model ? ' / ' + r.model : ''), this.fmtDate(r.at)].filter(Boolean).map(e).join(' · ')}</div>
      <textarea id="recNotesIn" class="rec-notes" placeholder="${e(L('ملاحظات الدراسة (اختياري)…', 'Study notes (optional)…'))}">${e(r.notes || '')}</textarea>
      <div class="rec-body"></div>`;
    view.querySelector('.rec-body').appendChild(renderMarkdown(r.markdown));
    if (typeof Agents !== 'undefined' && Agents.wireCites) Agents.wireCites(view.querySelector('.rec-body'), r.sources);
    view.querySelector('#recTitle').onchange = (ev) => { this.update(r.id, { title: ev.target.value.trim() || r.title }); this.renderList(root); };
    view.querySelector('#recNotesIn').onchange = (ev) => this.update(r.id, { notes: ev.target.value });
    view.querySelector('#recStudy').onclick = () => { this.update(r.id, { study: !r.study }); this.renderPane(root); };
    view.querySelector('#recExport').onclick = () => this.exportOne(r);
    view.querySelector('#recNotes').onclick = async () => {
      await window.daaix.notesSave({ id: 'record-' + Date.now(), markdown: this.toMarkdown(r) });
      if (typeof Notes !== 'undefined' && Notes.refresh) Notes.refresh();
      if (typeof App !== 'undefined') App.toast(L('حُفظ في الملاحظات', 'Saved to notes'));
    };
    view.querySelector('#recDel').onclick = () => { this.remove(r.id); this.renderPane(root); };
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = { Records, REC_KINDS };
