'use strict';

/* v1.6.52 — Legal data API connector builder (Settings → Knowledge bases → Legal data API).
   Pick a preset (CourtListener, OpenSanctions, US Federal Register) or describe any JSON API:
   URL template, auth header, results path and field map. Test it, save it, then import a
   query into a knowledge base "api-<connector id>". Keys go to the OS keychain through the
   main process; connector settings (without keys) are saved in settings.apiConnectors. */

const ApiConnectors = {
  presets: [],
  editing: null,

  t(k) { return I18n.t(k); },
  list() { return (App.settings.apiConnectors || []).slice(); },

  async init() {
    if (window.daaix.connPresets) this.presets = await window.daaix.connPresets();
  },

  slug(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || ('api-' + Date.now().toString(36));
  },

  blank(presetId) {
    const p = this.presets.find(x => x.id === presetId) || this.presets.find(x => x.id === 'custom') || { map: {} };
    return {
      id: presetId && presetId !== 'custom' ? presetId : '',
      preset: p.id || 'custom',
      name: p.id === 'custom' ? '' : p.name,
      kind: p.kind || 'custom', country: p.country || '', docs: p.docs || '',
      url: p.url || 'https://', authHeader: p.authHeader || '', authPrefix: p.authPrefix || '', keyRequired: !!p.keyRequired,
      itemsPath: p.itemsPath || '', map: Object.assign({}, p.map || {})
    };
  },

  /* ---------- panel ---------- */
  async renderPanel(conn) {
    const box = document.getElementById('kbApiConnPanel');
    if (!box) return;
    if (!this.presets.length) await this.init();
    const c = conn || this.editing || this.blank('courtlistener');
    this.editing = c;
    const hasKey = c.id && window.daaix.connHasKey ? await window.daaix.connHasKey(c.id) : false;
    const f = (id, label, val, ph, dir) => `<label><span>${esc(label)}</span><input id="${id}" type="text" ${dir ? `dir="${dir}"` : ''} value="${esc(val || '')}" placeholder="${esc(ph || '')}" autocomplete="off" /></label>`;
    box.innerHTML = `
      <p class="hint">${esc(this.t('apiConnHint'))}</p>
      <div class="ac-grid">
        <label><span>${esc(this.t('apiConnPreset'))}</span><select id="acPreset">${this.presets.map(p => `<option value="${esc(p.id)}" ${c.preset === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        ${f('acName', this.t('apiConnName'), c.name, 'CourtListener')}
        ${f('acCountry', this.t('apiConnCountry'), c.country, 'SA / AE / US / INT', 'ltr')}
      </div>
      <div class="ac-grid ac-grid-wide">
        ${f('acUrl', this.t('apiConnUrl'), c.url, 'https://api.example.com/search?q={query}', 'ltr')}
      </div>
      <div class="ac-grid">
        ${f('acHeader', this.t('apiConnHeader'), c.authHeader, 'Authorization', 'ltr')}
        ${f('acPrefix', this.t('apiConnPrefix'), c.authPrefix, 'Bearer ', 'ltr')}
        <label><span>${esc(this.t('apiConnKey'))}</span><input id="acKey" type="password" dir="ltr" autocomplete="off" placeholder="${esc(hasKey ? this.t('keySaved') : (c.keyRequired ? this.t('apiConnKeyNeeded') : this.t('apiConnKeyOptional')))}" /></label>
      </div>
      <details class="set-adv ac-map" ${c.preset === 'custom' ? 'open' : ''}>
        <summary>${esc(this.t('apiConnMapping'))}</summary>
        <div class="ac-grid">
          ${f('acItems', this.t('apiConnItems'), c.itemsPath, 'results', 'ltr')}
          ${f('acMapId', 'id', c.map.id, 'id', 'ltr')}
          ${f('acMapTitle', this.t('apiConnTitle'), c.map.title, 'title', 'ltr')}
          ${f('acMapText', this.t('apiConnText'), c.map.text, 'text|body', 'ltr')}
          ${f('acMapDate', this.t('apiConnDate'), c.map.date, 'date', 'ltr')}
          ${f('acMapUrl', this.t('apiConnLink'), c.map.url, 'url', 'ltr')}
          ${f('acMapPrefix', this.t('apiConnLinkPrefix'), c.map.urlPrefix, 'https://example.com', 'ltr')}
          ${f('acMapType', this.t('apiConnType'), c.map.type, '=law', 'ltr')}
        </div>
        <p class="hint">${esc(this.t('apiConnMapHint'))}</p>
      </details>
      <div class="ac-actions">
        <input id="acQuery" type="text" placeholder="${esc(this.t('apiConnQueryPh'))}" />
        <button type="button" class="ghost-btn" id="acTest">${esc(this.t('apiConnTest'))}</button>
        <button type="button" class="ghost-btn" id="acSave">${esc(this.t('apiConnSave'))}</button>
        <button type="button" class="primary" id="acImport">${esc(this.t('apiConnImport'))}</button>
      </div>
      ${c.docs ? `<p class="hint ac-docs">${esc(this.t('apiConnDocs'))}: <a href="#" id="acDocs" dir="ltr">${esc(c.docs)}</a></p>` : ''}
      <div id="acResult" class="ac-result"></div>`;
    document.getElementById('acPreset').onchange = (e) => { this.editing = null; this.renderPanel(this.blank(e.target.value)); };
    const docs = document.getElementById('acDocs');
    if (docs) docs.onclick = (e) => { e.preventDefault(); window.daaix.openExternal(c.docs); };
    document.getElementById('acTest').onclick = () => this.test();
    document.getElementById('acSave').onclick = () => this.save();
    document.getElementById('acImport').onclick = () => this.importQuery();
  },

  readForm() {
    const v = (id) => (document.getElementById(id) || {}).value || '';
    const prev = this.editing || {};
    const name = v('acName').trim();
    const c = {
      id: prev.id || this.slug(name || prev.preset),
      preset: v('acPreset') || prev.preset || 'custom',
      name: name || prev.name || 'API',
      kind: prev.kind || 'custom', country: v('acCountry').trim().toUpperCase().slice(0, 8), docs: prev.docs || '',
      url: v('acUrl').trim(), authHeader: v('acHeader').trim(), authPrefix: v('acPrefix'),
      keyRequired: !!prev.keyRequired, itemsPath: v('acItems').trim(),
      map: {
        id: v('acMapId').trim(), title: v('acMapTitle').trim(), text: v('acMapText').trim(), date: v('acMapDate').trim(),
        url: v('acMapUrl').trim(), urlPrefix: v('acMapPrefix').trim(), type: v('acMapType').trim(),
        court: (prev.map || {}).court, number: (prev.map || {}).number
      }
    };
    return c;
  },

  async storeKey(c) {
    const k = (document.getElementById('acKey') || {}).value;
    if (k && k.trim() && window.daaix.connSetKey) {
      await window.daaix.connSetKey(c.id, k.trim());
      document.getElementById('acKey').value = '';
    }
  },

  show(html, warn) {
    const el = document.getElementById('acResult');
    if (el) { el.className = 'ac-result' + (warn ? ' warn' : ''); el.innerHTML = html; }
  },

  errorText(res) {
    if (!res) return this.t('apiConnErrNetwork');
    if (res.error === 'key') return this.t('apiConnErrKey');
    if (res.error === 'http') return this.t('apiConnErrHttp') + ' ' + res.status + (res.status === 401 || res.status === 403 ? ' — ' + this.t('apiConnErrKey') : '');
    if (res.error === 'not-json') return this.t('apiConnErrJson');
    if (String(res.error).startsWith('invalid')) return this.t('apiConnErrInvalid') + ' (' + res.error.replace('invalid-', '') + ')';
    return this.t('apiConnErrNetwork') + (res.detail ? ' — ' + res.detail : '');
  },

  async test() {
    const c = this.readForm();
    await this.storeKey(c);
    const q = (document.getElementById('acQuery').value || '').trim() || 'contract';
    this.show(esc(this.t('apiConnWorking')));
    const res = await window.daaix.connRun(c, q, { sample: true });
    if (!res || !res.ok) { this.show(esc(this.errorText(res)), true); return res; }
    const items = res.docs.slice(0, 5).map(d => `<li><b>${esc(d.title.en)}</b>${d.date ? ` <span class="hint">${esc(d.date)}</span>` : ''}<div class="hint">${esc((d.summary && d.summary.en || '').slice(0, 160))}</div></li>`).join('');
    this.show(`<div>${esc(this.t('apiConnFound'))}: <b>${res.total}</b></div><ol>${items}</ol>` +
      (!res.total && res.sample ? `<details><summary>${esc(this.t('apiConnSample'))}</summary><pre dir="ltr">${esc(res.sample)}</pre></details>` : ''));
    return res;
  },

  async save() {
    const c = this.readForm();
    if (!/^https:\/\//i.test(c.url)) { this.show(esc(this.t('apiConnErrInvalid') + ' (url)'), true); return null; }
    await this.storeKey(c);
    const list = this.list().filter(x => x.id !== c.id).concat([c]);
    App.settings.apiConnectors = list;
    await window.daaix.settingsSet({ apiConnectors: list });
    this.editing = c;
    this.renderSaved();
    this.show(esc(this.t('apiConnSaved')));
    return c;
  },

  /* Run a query and merge the results into the connector's knowledge base. */
  async importQuery(conn, query) {
    const c = conn || await this.save();
    if (!c) return;
    const q = query != null ? query : (document.getElementById('acQuery') || {}).value || '';
    if (!String(q).trim()) { this.show(esc(this.t('apiConnNeedQuery')), true); return; }
    this.show(esc(this.t('apiConnWorking')));
    const res = await window.daaix.connRun(c, q, {});
    if (!res || !res.ok) { this.show(esc(this.errorText(res)), true); return; }
    const kbId = 'api-' + c.id;
    const existing = KB.kbs.find(k => k.id === kbId);
    const byId = new Map(((existing && existing.documents) || []).map(d => [d.id, d]));
    res.docs.forEach(d => byId.set(d.id, d));
    const kb = {
      id: kbId,
      name: { ar: c.name, en: c.name },
      icon: '⌁',
      country: c.country || '',
      source: 'api-connector',
      connector: c.id,
      updated: new Date().toISOString().slice(0, 10),
      documents: [...byId.values()]
    };
    KB.addDownloaded([kb]);
    await window.daaix.kbSaveDownloaded(kb);
    Retrieval.build();
    App.renderAll();
    const lastQ = Object.assign({}, App.settings.apiConnectorQueries || {}, { [c.id]: q });
    App.settings.apiConnectorQueries = lastQ;
    await window.daaix.settingsSet({ apiConnectorQueries: lastQ });
    this.renderSaved();
    this.show(esc(`${this.t('imported')}: ${res.total} — ${c.name} (${kb.documents.length} ${this.t('documentsPl')})`));
    App.toast(`${this.t('imported')}: ${res.total}`);
  },

  async remove(id) {
    const list = this.list().filter(x => x.id !== id);
    App.settings.apiConnectors = list;
    await window.daaix.settingsSet({ apiConnectors: list });
    if (window.daaix.connSetKey) await window.daaix.connSetKey(id, '');
    this.renderSaved();
  },

  /* Saved connectors, shown under the builder. */
  renderSaved() {
    const box = document.getElementById('kbApiConnList');
    if (!box) return;
    const list = this.list();
    box.innerHTML = list.length ? `<div class="set-section-title">${esc(this.t('apiConnSavedTitle'))}</div>` : '';
    list.forEach(c => {
      const row = document.createElement('div');
      row.className = 'ac-row';
      const lastQ = (App.settings.apiConnectorQueries || {})[c.id] || '';
      row.innerHTML = `<span class="ac-ic mono">⌁</span>
        <div class="ac-main"><div class="ac-name">${esc(c.name)} ${c.country ? `<span class="cat-chip src">${esc(c.country)}</span>` : ''}</div><div class="hint" dir="ltr">${esc(c.url)}</div></div>
        <input type="text" class="ac-q" value="${esc(lastQ)}" placeholder="${esc(this.t('apiConnQueryPh'))}" />
        <button type="button" class="primary ac-run">${esc(this.t('apiConnImport'))}</button>
        <button type="button" class="ghost-btn ac-edit">✎</button>
        <button type="button" class="danger ac-del">✕</button>`;
      row.querySelector('.ac-run').onclick = () => this.importQuery(c, row.querySelector('.ac-q').value);
      row.querySelector('.ac-edit').onclick = () => { this.editing = c; document.getElementById('kbApiConnPanel').classList.remove('hidden'); this.renderPanel(c); };
      row.querySelector('.ac-del').onclick = () => this.remove(c.id);
      box.appendChild(row);
    });
  }
};
