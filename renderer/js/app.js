'use strict';

/* ---------- markdown renderer (with Obsidian-style callouts) ---------- */
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* v1.6.29: classic outline magnifier (monochrome, follows text color) */
const LENS_SVG = '<svg class="lens" viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="9" r="5.2"/><line x1="13" y1="13" x2="17.4" y2="17.4" stroke-linecap="round"/></svg>';

const CALLOUTS = {
  note: { cls: 'co-note', icon: '✎' },
  info: { cls: 'co-info', icon: 'ℹ︎' },
  tip: { cls: 'co-tip', icon: '✦' },
  warning: { cls: 'co-warning', icon: '⚠︎' },
  caution: { cls: 'co-caution', icon: '✕' },
  danger: { cls: 'co-caution', icon: '✕' },
  example: { cls: 'co-example', icon: '§' },
  quote: { cls: 'co-quote', icon: '❝' }
};

function renderMarkdown(md) {
  const div = document.createElement('div');
  div.className = 'doc-body';
  div.innerHTML = renderMdLines(String(md).split('\n'));
  div.querySelectorAll('a[data-ext]').forEach(a => a.addEventListener('click', (e) => {
    e.preventDefault();
    if (window.daaix) window.daaix.openExternal(a.href);
  }));
  div.querySelectorAll('a.wikilink').forEach(a => a.addEventListener('click', (e) => {
    e.preventDefault();
    if (typeof App !== 'undefined' && App.openWikiLink) App.openWikiLink(a.dataset.wiki, a.dataset.sec);
  }));
  return div;
}

/* v1.6.26: shared markdown line renderer — robust headings (space after # optional,
   trailing # stripped) so reading view never shows raw #; h1-h4 render inline,
   h5/h6 always collapse into <details class="deep-fold"> (open on demand) */
function renderMdLines(lines) {
  let html = '', inList = false, buf = [];

  /* v1.6.54: **bold** always renders (also "** text **" with inner spaces and __bold__);
     [[Doc#Section]] wiki links become internal links to the document by title */
  const inline = (s) => esc(s)
    .replace(/\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (m, t, sec, alias) => {
      const label = alias || (sec ? t.trim() + ' › ' + sec.trim() : t.trim());
      const q = (v) => String(v || '').trim().replace(/"/g, '&quot;');
      return `<a class="wikilink" href="#" data-wiki="${q(t)}" data-sec="${q(sec)}">${label}</a>`;
    })
    .replace(/\*\*\s*([^*\n]+?)\s*\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+?)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\s][^*\n]*?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/\[(\d+)\]/g, '<span class="cite" data-cite="$1">[$1]</span>')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" data-ext="1">$1</a>');

  const flushPara = () => {
    if (buf.length) {
      html += `<p>${inline(buf.join(' '))}</p>`;
      buf = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const callout = line.match(/^>\s?\[!(\w+)\]\s*(.*)$/);
    if (callout) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
      const type = callout[1].toLowerCase();
      const meta = CALLOUTS[type] || CALLOUTS.note;
      const body = [callout[2]];
      let j = i + 1;
      while (j < lines.length && /^>\s?/.test(lines[j])) {
        body.push(lines[j].replace(/^>\s?/, ''));
        j++;
      }
      i = j - 1;
      const title = body[0] ? inline(body[0]) : '';
      const rest = body.slice(1).filter(Boolean).map(b => inline(b)).join('<br/>');
      html += `<div class="callout ${meta.cls}"><div class="co-title">${meta.icon} ${title || type.toUpperCase()}</div>${rest ? `<div class="co-body">${rest}</div>` : ''}</div>`;
      continue;
    }

    const isTableSep = (l) => /^\|[\s:|-]+\|?\s*$/.test(l.trim()) && l.includes('-');
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      const head = cells(line);
      let j2 = i + 2;
      const rows = [];
      while (j2 < lines.length && /^\s*\|.*\|?\s*$/.test(lines[j2]) && lines[j2].includes('|') && !isTableSep(lines[j2])) {
        rows.push(cells(lines[j2]));
        j2++;
      }
      i = j2 - 1;
      html += '<table><thead><tr>' + head.map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>' +
        rows.map(r => '<tr>' + r.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }

    const hm = line.match(/^(#{1,6})\s*(.*)$/);
    const htext = hm ? hm[2].replace(/\s*#+\s*$/, '').trim() : '';
    if (hm && htext) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
      const level = hm[1].length;
      const anchor = 'h-' + html.length;
      if (level <= 5) {
        html += `<h${level} id="${anchor}">${inline(htext)}</h${level}>`;
      } else {
        /* v1.6.54: every ###### is its OWN collapsed fold — it ends at the next heading of
           any level (including the next ######), so consecutive deep headings no longer nest */
        let j = i + 1;
        while (j < lines.length) {
          if (/^#{1,6}\s*\S/.test(lines[j])) break;
          j++;
        }
        const inner = renderMdLines(lines.slice(i + 1, j));
        html += `<details class="deep-fold"><summary class="fold-head"><h${level} id="${anchor}">${inline(htext)}</h${level}><span class="fold-arrow">\u25b8</span></summary><div class="fold-body">${inner}</div></details>`;
        i = j - 1;
      }
      continue;
    }

    /* v1.6.34: canonical numbered paragraph "1  . text" / compound "1/1  . text" */
    const npm2 = line.match(/^(\d{1,4}(?:\/\d{1,4})?)  \.(?: (.*))?$/);
    if (npm2) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
      html += `<div class="num-p"><span class="num-p-num">${esc(npm2[1] + '  . ')}</span><span class="num-p-text">${inline(npm2[2] || '')}</span></div>`;
      continue;
    }
    /* v1.6.34: canonical literal (lettered) paragraph "\t* أ  . text" */
    const litm = line.match(/^\t\* ([\u0623\u0628\u062C\u062F\u0647\u0648\u0632\u062D\u0637\u0643\u0644\u0645\u0646\u0633\u0639\u0641\u0642\u0631\u0634\u062A\u0638])\u0640?  \.(?: (.*))?$/);
    if (litm) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
      html += `<div class="lit-p"><span class="lit-p-num"><span class="lit-dot">•</span> ${esc(litm[1])}  . </span><span class="lit-p-text">${inline(litm[2] || '')}</span></div>`;
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushPara();
      html += `<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`;
    } else if (/^[-*]\s/.test(line)) {
      flushPara();
      if (!inList) { html += '<ul>'; inList = true; }
      html += `<li>${inline(line.replace(/^[-*]\s/, ''))}</li>`;
    } else if (/^---+\s*$/.test(line)) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
      html += '<hr/>';
    } else if (!line.trim()) {
      flushPara();
      if (inList) { html += '</ul>'; inList = false; }
    } else {
      buf.push(line);
    }
  }
  flushPara();
  if (inList) html += '</ul>';
  return html;
}

/* ---------- notes ---------- */
const Notes = {
  items: [],
  editingId: null,

  async refresh() {
    this.items = (await window.daaix.notesLoad()) || [];
    const list = document.getElementById('notesList');
    list.innerHTML = '';
    this.items.sort((a, b) => b.modified - a.modified).forEach(n => {
      const title = (n.markdown.match(/^#\s+(.+)$/m) || [, n.id])[1];
      const card = document.createElement('div');
      card.className = 'note-card';
      card.innerHTML = `<div class="nt">${esc(title)}</div><div class="nd">${new Date(n.modified).toLocaleString()}</div>`;
      card.onclick = () => this.edit(n.id);
      list.appendChild(card);
    });
  },

  edit(id) {
    const note = this.items.find(n => n.id === id);
    if (!note) return;
    this.editingId = id;
    document.getElementById('noteEditor').classList.remove('hidden');
    document.getElementById('noteText').value = note.markdown;
  },

  async save() {
    if (!this.editingId) return;
    await window.daaix.notesSave({ id: this.editingId, markdown: document.getElementById('noteText').value });
    App.toast(I18n.t('save') + ' ✓');
    await this.refresh();
  },

  async create() {
    this.editingId = 'note-' + Date.now();
    document.getElementById('noteEditor').classList.remove('hidden');
    document.getElementById('noteText').value = '# ' + I18n.t('newNote') + '\n\n';
    document.getElementById('noteText').focus();
  },

  async remove() {
    if (!this.editingId) return;
    await window.daaix.notesDelete(this.editingId);
    this.editingId = null;
    document.getElementById('noteEditor').classList.add('hidden');
    document.getElementById('noteText').value = '';
    await this.refresh();
  }
};

/* ---------- chat (plain, no bubbles) ---------- */
const Chat = {
  async answer(query, opts = {}) {
    let scopeIds = opts.scopeDocIds || null;
    if (opts.scope === 'current' && App.currentDocId) {
      scopeIds = Retrieval.scopeDocIds(App.currentDocId, 1);
    }
    if (!scopeIds && opts.titleRegex) {
      const ids = new Set();
      KB.index.forEach(e => {
        const t = e.doc.title.ar || e.doc.title.en || '';
        if (opts.titleRegex.test(t)) ids.add(e.doc.id);
      });
      scopeIds = ids.size ? ids : new Set(['__none__']);
    }
    const llmOpts = { scopeDocIds: scopeIds };
    if (typeof Training !== 'undefined') query = Training.expandQuery(query);
    if (Agents.activeLlm().ready) {
      const res = await Retrieval.llmAnswer(query, llmOpts);
      if (res) return res;
    }
    return Retrieval.extractiveAnswer(query, llmOpts);
  },

};

/* ---------- main app ---------- */
const App = {
  settings: {},
  currentDocId: null,
  currentCat: 'all',
  editing: false,

  async boot() {
    this.settings = (await window.daaix.settingsGet()) || {};
    if (!this.settings.kbEnabled) this.settings.kbEnabled = {};
    if (!this.settings.toolEnabled) this.settings.toolEnabled = {};
    window.daaixSettings = this.settings;

    I18n.lang = this.settings.language || 'ar';
    this.applyTheme(this.settings.theme || 'dark');

    const sample = await fetch('data/kb-sample.json').then(r => r.json());
    KB.load(sample);
    /* v1.6.37: respect user-deleted sample KBs */
    if (Array.isArray(this.settings.deletedSampleKbs) && this.settings.deletedSampleKbs.length) {
      KB.kbs = KB.kbs.filter(k => !this.settings.deletedSampleKbs.includes(k.id));
    }
    const downloaded = await window.daaix.kbLoadDownloaded();
    KB.addDownloaded(downloaded);
    this._downloadedKbIds = new Set((downloaded || []).map(k => k.id));
    Retrieval.build();
    if (typeof Training !== 'undefined') Training.load();
    if (typeof Live !== 'undefined') Live.arm();
    /* v1.6.45: reopen the knowledge base the user had open last time */
    const lastKb = this.settings.currentKbId;
    this.currentKbId = lastKb && KB.kbs.some(k => k.id === lastKb) && this.kbIsOn(lastKb) ? lastKb : null;


    this.bindTopbar();
    this.bindQuickSwitcher();
    this.bindDrawer();
    this.bindViews();
    this.bindSettingsTabs();
    this.bindSkillsCtx();
    this.bindReaderTabs();
    this.bindLogin();
    this.bindMarquee();
    this.renderAll();
    I18n.apply();

    window.daaix.onUpdateAvailable((data) => {
      this.toast(`${I18n.t('updatesAvailable')}: ${data.updates.length}`);
    });

    /* v1.6.31: watched connectors — check for new items every minute */
    this._connChecking = false;
    setInterval(() => { this.autoCheckConnectors(); }, 60000);

    /* v1.6.47: linked GitHub repositories — check at start-up, then every 30 minutes */
    setTimeout(() => this.autoSyncGithub(), 4000);
    setInterval(() => this.autoSyncGithub(), 30 * 60 * 1000);
  },

  /* ---------- v1.6.46: long names scroll on hover ----------
     A truncated document name (window tab, index item, search result, update card)
     slides on hover to reveal the hidden part. Arabic names slide toward the right
     and English names toward the left, following the direction of the name itself. */
  MARQUEE_SEL: '.tab-title, .toc-label, .sr-item .t, .feed-title-doc',

  textIsRtl(text) {
    const m = String(text || '').match(/[A-Za-z\u00C0-\u024F]|[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/);
    return !!(m && /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(m[0]));
  },

  startMarquee(el) {
    if (!el || el.dataset.mq === 'on') return;
    const text = el.textContent;
    const rtl = this.textIsRtl(text);
    el.dataset.mqDir = el.style.direction || '';
    el.style.direction = rtl ? 'rtl' : 'ltr';
    const over = el.scrollWidth - el.clientWidth;
    if (over <= 2) { el.style.direction = el.dataset.mqDir; return; }
    if (!el.title) { el.title = text; el.dataset.mqTitle = '1'; }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    el.dataset.mq = 'on';
    el.classList.add('mq-on');
    const inner = document.createElement('span');
    inner.className = 'mq-inner';
    inner.textContent = text;
    el.textContent = '';
    el.appendChild(inner);
    const dist = over + 8;
    inner.style.setProperty('--mq-dist', (rtl ? dist : -dist) + 'px');
    inner.style.animationDuration = Math.max(2, dist / 45).toFixed(2) + 's';
  },

  stopMarquee(el) {
    if (!el || el.dataset.mq !== 'on') return;
    const inner = el.querySelector(':scope > .mq-inner');
    el.textContent = inner ? inner.textContent : el.textContent;
    el.classList.remove('mq-on');
    el.style.direction = el.dataset.mqDir || '';
    delete el.dataset.mq; delete el.dataset.mqDir;
  },

  bindMarquee() {
    document.addEventListener('mouseover', (e) => {
      const el = e.target && e.target.closest && e.target.closest(this.MARQUEE_SEL);
      if (el) this.startMarquee(el);
    });
    document.addEventListener('mouseout', (e) => {
      const el = e.target && e.target.closest && e.target.closest(this.MARQUEE_SEL);
      if (el && !(e.relatedTarget && el.contains(e.relatedTarget))) this.stopMarquee(el);
    });
  },

  /* ---------- v1.6.25: Obsidian-style quick switcher (Ctrl+O) ---------- */
  bindQuickSwitcher() {
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'o' || e.key === 'O' || e.key === 'خ')) {
        e.preventDefault();
        this.toggleQuickSwitcher();
      } else if (e.key === 'Escape') {
        const qs = document.getElementById('quickSwitcher');
        if (qs && !qs.classList.contains('hidden')) this.closeQuickSwitcher();
      }
    });
  },

  toggleQuickSwitcher() {
    const qs = document.getElementById('quickSwitcher');
    if (qs && !qs.classList.contains('hidden')) this.closeQuickSwitcher();
    else this.openQuickSwitcher();
  },

  openQuickSwitcher() {
    let qs = document.getElementById('quickSwitcher');
    if (!qs) {
      qs = document.createElement('div');
      qs.id = 'quickSwitcher';
      qs.innerHTML = `<div class="qs-backdrop"></div>
        <div class="qs-panel">
          <div class="qs-head"><span class="qs-glyph">⌘</span><span class="qs-title">${esc(I18n.t('qsTitle'))}</span><span class="qs-kbd">Ctrl+O</span></div>
          <input id="qsInput" type="text" placeholder="${esc(I18n.t('qsPh'))}" autocomplete="off" />
          <div id="qsResults" class="qs-results"></div>
        </div>`;
      document.body.appendChild(qs);
      qs.querySelector('.qs-backdrop').onclick = () => this.closeQuickSwitcher();
      const input = qs.querySelector('#qsInput');
      input.addEventListener('input', () => this.renderQuickSwitcher(input.value));
      input.addEventListener('keydown', (e) => {
        const items = [...qs.querySelectorAll('.qs-item')];
        let idx = items.findIndex(el => el.classList.contains('active'));
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          if (!items.length) return;
          idx = e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
          items.forEach((el, i) => el.classList.toggle('active', i === idx));
          items[idx].scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (idx >= 0) items[idx].click();
          else if (items.length) items[0].click();
        }
      });
    }
    qs.classList.remove('hidden');
    const input = qs.querySelector('#qsInput');
    input.value = '';
    this.renderQuickSwitcher('');
    input.focus();
  },

  closeQuickSwitcher() {
    const qs = document.getElementById('quickSwitcher');
    if (qs) qs.classList.add('hidden');
  },

  renderQuickSwitcher(q) {
    const box = document.getElementById('qsResults');
    if (!box) return;
    box.innerHTML = '';
    const query = (q || '').trim();
    let docs;
    if (query.length >= 2) {
      docs = KB.search(query, 20).map(r => r.doc);
    } else {
      docs = KB.index.slice(0, 20).map(e => e.doc);
    }
    docs.forEach((doc, i) => {
      const title = doc.title[I18n.lang] || doc.title.ar || doc.title.en;
      const b = document.createElement('button');
      b.className = 'qs-item' + (i === 0 ? ' active' : '');
      b.innerHTML = `<span class="qs-doc-icon mono">▤</span><span class="qs-doc-title">${esc(title)}</span><span class="qs-doc-type">${esc(I18n.docTypeName(doc.type))}</span>`;
      /* v1.6.42: quick-switcher results open in the CURRENT window (back ‹ returns) */
      b.onclick = () => { this.closeQuickSwitcher(); this.navInTab({ kind: 'doc', docId: doc.id }); };
      box.appendChild(b);
    });
    if (!docs.length) box.innerHTML = `<p class="hint qs-empty">${I18n.t('noResults')}</p>`;
  },

  applyTheme(theme) {
    document.body.classList.toggle('theme-dark', theme === 'dark');
    document.body.classList.toggle('theme-light', theme === 'light');
    this.applyFontSettings();
    this.applyReadingVars();
    this.applyTypographySettings();
  },

  /* v1.6.37: per-level heading backgrounds + content (paper) background */
  applyReadingVars() {
    const root = document.body.style;
    const ok = (v) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test((v || '').trim());
    for (let i = 1; i <= 6; i++) {
      const v = ((this.settings || {})['hBg' + i] || '').trim();
      if (ok(v)) root.setProperty('--h-bg' + i, v); else root.removeProperty('--h-bg' + i);
    }
    const p = ((this.settings || {}).paperBg || '').trim();
    if (ok(p)) { root.setProperty('--paper', p); root.setProperty('--paper-override', p); }
    else { root.removeProperty('--paper'); root.removeProperty('--paper-override'); }
  },

  bindReadingStyle() {
    for (let i = 1; i <= 6; i++) {
      const hex = document.getElementById('setHBg' + i);
      const col = document.getElementById('setHBg' + i + 'c');
      if (!hex || !col) continue;
      hex.onchange = () => {
        this.settings['hBg' + i] = hex.value.trim();
        window.daaix.settingsSet({ ['hBg' + i]: this.settings['hBg' + i] });
        this.applyReadingVars();
      };
      col.onchange = () => {
        this.settings['hBg' + i] = col.value;
        hex.value = col.value;
        window.daaix.settingsSet({ ['hBg' + i]: col.value });
        this.applyReadingVars();
      };
    }
    const pt = document.getElementById('setPaperBgT');
    const pc = document.getElementById('setPaperBgC');
    pt.onchange = () => {
      this.settings.paperBg = pt.value.trim();
      window.daaix.settingsSet({ paperBg: this.settings.paperBg });
      this.applyReadingVars();
    };
    pc.onchange = () => {
      this.settings.paperBg = pc.value;
      pt.value = pc.value;
      window.daaix.settingsSet({ paperBg: pc.value });
      this.applyReadingVars();
    };
    document.getElementById('btnReadStyleReset').onclick = async () => {
      for (let i = 1; i <= 6; i++) { delete this.settings['hBg' + i]; await window.daaix.settingsSet({ ['hBg' + i]: '' }); }
      delete this.settings.paperBg;
      await window.daaix.settingsSet({ paperBg: '' });
      this.applyReadingVars();
      this.fillSettings();
    };
  },

  fillReadingStyle() {
    for (let i = 1; i <= 6; i++) {
      const v = this.settings['hBg' + i] || '';
      const hexEl = document.getElementById('setHBg' + i);
      const colEl = document.getElementById('setHBg' + i + 'c');
      if (hexEl) hexEl.value = v;
      if (colEl) colEl.value = v || '#000000';
    }
    const t = document.getElementById('setPaperBgT');
    if (t) t.value = this.settings.paperBg || '';
    const c = document.getElementById('setPaperBgC');
    if (c) c.value = this.settings.paperBg || '#000000';
  },

  /* v1.6.40: per-level heading typography + per-level content (section) styling */
  applyTypographySettings() {
    const root = document.body.style;
    const okColor = (v) => /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test((v || '').trim());
    const fam = (v) => v && v.trim() ? `'${v.trim().replace(/'/g, '')}', 'Segoe UI', Tahoma, 'Noto Naskh Arabic', system-ui, sans-serif` : null;
    const px = (v, lo, hi) => { const n = parseInt(v, 10); return (n >= lo && n <= hi) ? n + 'px' : null; };
    for (let i = 1; i <= 6; i++) {
      const pairs = [
        ['hFont' + i, '--h-font' + i, fam((this.settings || {})['hFont' + i])],
        ['hSize' + i, '--h-size' + i, px((this.settings || {})['hSize' + i], 10, 48)],
        ['hFg' + i, '--h-fg' + i, okColor((this.settings || {})['hFg' + i]) ? String((this.settings || {})['hFg' + i]).trim() : null],
        ['secFont' + i, '--sec-font' + i, fam((this.settings || {})['secFont' + i])],
        ['secSize' + i, '--sec-size' + i, px((this.settings || {})['secSize' + i], 10, 40)],
        ['secFg' + i, '--sec-fg' + i, okColor((this.settings || {})['secFg' + i]) ? String((this.settings || {})['secFg' + i]).trim() : null],
        ['secBg' + i, '--sec-bg' + i, okColor((this.settings || {})['secBg' + i]) ? String((this.settings || {})['secBg' + i]).trim() : null]
      ];
      pairs.forEach(([key, varName, val]) => {
        if (val) root.setProperty(varName, val); else root.removeProperty(varName);
      });
    }
  },

  bindTypography() {
    const fire = () => { this.applyTypographySettings(); };
    for (let n = 1; n <= 6; n++) {
      /* headings: font / size / text color (bg inputs are bound in bindReadingStyle) */
      const hf = document.getElementById('setHFont' + n);
      if (hf) hf.onchange = () => {
        this.settings['hFont' + n] = hf.value.trim();
        window.daaix.settingsSet({ ['hFont' + n]: this.settings['hFont' + n] });
        fire();
      };
      const hs = document.getElementById('setHSize' + n);
      if (hs) hs.onchange = () => {
        this.settings['hSize' + n] = hs.value.trim();
        window.daaix.settingsSet({ ['hSize' + n]: this.settings['hSize' + n] });
        fire();
      };
      const hexFg = document.getElementById('setHFg' + n);
      const colFg = document.getElementById('setHFg' + n + 'c');
      if (hexFg && colFg) {
        hexFg.onchange = () => {
          this.settings['hFg' + n] = hexFg.value.trim();
          colFg.value = hexFg.value.trim();
          window.daaix.settingsSet({ ['hFg' + n]: this.settings['hFg' + n] });
          fire();
        };
        colFg.onchange = () => {
          this.settings['hFg' + n] = colFg.value;
          hexFg.value = colFg.value;
          window.daaix.settingsSet({ ['hFg' + n]: colFg.value });
          fire();
        };
      }
      /* content (section) below the heading: font / size / text color / background */
      const sf = document.getElementById('setSecFont' + n);
      if (sf) sf.onchange = () => {
        this.settings['secFont' + n] = sf.value.trim();
        window.daaix.settingsSet({ ['secFont' + n]: this.settings['secFont' + n] });
        fire();
      };
      const ss = document.getElementById('setSecSize' + n);
      if (ss) ss.onchange = () => {
        this.settings['secSize' + n] = ss.value.trim();
        window.daaix.settingsSet({ ['secSize' + n]: this.settings['secSize' + n] });
        fire();
      };
      const hexSfg = document.getElementById('setSecFg' + n);
      const colSfg = document.getElementById('setSecFg' + n + 'c');
      if (hexSfg && colSfg) {
        hexSfg.onchange = () => {
          this.settings['secFg' + n] = hexSfg.value.trim();
          colSfg.value = hexSfg.value.trim();
          window.daaix.settingsSet({ ['secFg' + n]: this.settings['secFg' + n] });
          fire();
        };
        colSfg.onchange = () => {
          this.settings['secFg' + n] = colSfg.value;
          hexSfg.value = colSfg.value;
          window.daaix.settingsSet({ ['secFg' + n]: colSfg.value });
          fire();
        };
      }
      const hexSbg = document.getElementById('setSecBg' + n);
      const colSbg = document.getElementById('setSecBg' + n + 'c');
      if (hexSbg && colSbg) {
        hexSbg.onchange = () => {
          this.settings['secBg' + n] = hexSbg.value.trim();
          colSbg.value = hexSbg.value.trim();
          window.daaix.settingsSet({ ['secBg' + n]: this.settings['secBg' + n] });
          fire();
        };
        colSbg.onchange = () => {
          this.settings['secBg' + n] = colSbg.value;
          hexSbg.value = colSbg.value;
          window.daaix.settingsSet({ ['secBg' + n]: colSbg.value });
          fire();
        };
      }
    }
  },

  fillTypography() {
    for (let n = 1; n <= 6; n++) {
      const set = (id, val, def) => { const el = document.getElementById(id); if (el) el.value = val || def || ''; };
      set('setHFont' + n, this.settings['hFont' + n]);
      set('setHSize' + n, this.settings['hSize' + n]);
      set('setHFg' + n, this.settings['hFg' + n]);
      set('setHFg' + n + 'c', this.settings['hFg' + n], '#000000');
      set('setSecFont' + n, this.settings['secFont' + n]);
      set('setSecSize' + n, this.settings['secSize' + n]);
      set('setSecFg' + n, this.settings['secFg' + n]);
      set('setSecFg' + n + 'c', this.settings['secFg' + n], '#000000');
      set('setSecBg' + n, this.settings['secBg' + n]);
      set('setSecBg' + n + 'c', this.settings['secBg' + n], '#000000');
    }
    this.markUnsetSwatches();
  },

  /* v1.6.50: a colour left empty (= default) shows as an empty swatch, not as black */
  markUnsetSwatches() {
    const pane = document.getElementById('setPaneReading');
    if (!pane) return;
    pane.querySelectorAll('.tt-pair, .hbg-row').forEach(g => {
      const hex = g.querySelector('.hbg-hex');
      const col = g.querySelector('input[type=color]');
      if (hex && col) col.classList.toggle('unset', !hex.value.trim());
    });
    if (!pane._swatchBound) {
      pane._swatchBound = true;
      pane.addEventListener('input', () => this.markUnsetSwatches());
      pane.addEventListener('change', () => setTimeout(() => this.markUnsetSwatches(), 0));
    }
  },

  /* wrap the content that follows each heading of level n (until the next
     heading of level <= n) into a per-level section div .doc-sec.lvl-n */
  wrapReadingSections(bodyEl) {
    const container = bodyEl && (bodyEl.querySelector(':scope > .doc-body') || bodyEl);
    if (!container || !container.children) return;
    const headLvl = (el) => {
      if (!el || !el.matches) return 0;
      if (/^H[1-6]$/.test(el.tagName)) return parseInt(el.tagName[1], 10);
      if (el.classList && el.classList.contains('deep-fold')) {
        const h = el.querySelector('summary h1, summary h2, summary h3, summary h4, summary h5, summary h6');
        return h ? parseInt(h.tagName[1], 10) : 6;
      }
      return 0;
    };
    /* v1.6.46: each heading is wrapped exactly ONCE. The previous loop re-found the
       same heading after wrapping and nested up to 500 empty sections, which pushed the
       document text far below the first screen (and slowed long documents). */
    for (let n = 1; n <= 6; n++) {
      const parents = [container, ...container.querySelectorAll('*')];
      for (const parent of parents) {
        const kids = [...(parent.children || [])];
        let i = 0;
        while (i < kids.length) {
          if (!(kids[i].matches && kids[i].matches('h' + n))) { i++; continue; }
          let j = i + 1;
          while (j < kids.length) {
            const lvl = headLvl(kids[j]);
            if (lvl && lvl <= n) break;
            j++;
          }
          if (j > i + 1) {
            const sec = document.createElement('div');
            sec.className = 'doc-sec lvl-' + n;
            kids[i].insertAdjacentElement('afterend', sec);
            kids.slice(i + 1, j).forEach(k => sec.appendChild(k));
          }
          i = j;
        }
      }
    }
  },

  /* v1.6.36: Obsidian-style font settings — family / size / text color as CSS vars */
  applyFontSettings() {
    const root = document.body.style;
    const fam = (this.settings || {}).fontFam;
    const size = parseInt((this.settings || {}).fontSize, 10);
    const color = (this.settings || {}).fontColor;
    if (fam && fam.trim()) root.setProperty('--font-ui', `'${fam.trim().replace(/'/g, '')}', 'Segoe UI', Tahoma, 'Noto Naskh Arabic', system-ui, sans-serif`);
    else root.removeProperty('--font-ui');
    if (size >= 12 && size <= 22) root.setProperty('--font-size', size + 'px');
    else root.removeProperty('--font-size');
    if (color && color.trim()) { root.setProperty('--text', color.trim()); root.setProperty('--paper-text', color.trim()); }
    else { root.removeProperty('--text'); root.removeProperty('--paper-text'); }
  },

  /* v1.6.58 (lighter UI): the settings lists (AI, knowledge bases, tools) are built only
     when the settings page is shown — renderAll runs on many events (download, sync,
     language, toggles) and used to rebuild hundreds of hidden settings elements each time */
  renderAll() {
    this.renderKbPicker();
    this.renderToolRail();
    this.renderFeed();
    this.renderAccount();
    this._settingsDirty = true;
    if (this.settingsVisible()) this.renderSettingsLists();
    this.applyLangUi();
  },

  settingsVisible() {
    const v = document.getElementById('view-settings');
    return !!(v && !v.classList.contains('hidden'));
  },

  renderSettingsLists() {
    this._settingsDirty = false;
    this.renderAiSettings();
    this.renderKbSettings();
    this.renderToolSettings();
  },

  applyLangUi() {
    document.getElementById('btnLangFix') && (document.getElementById('btnLangFix').textContent = I18n.lang === 'ar' ? 'EN' : 'ع');
    const warn = document.getElementById('editWarningText');
    if (warn) warn.textContent = I18n.t('editWarning');
  },

  bindTopbar() {
    const modeBtn = document.getElementById('btnSearchMode');
    if (modeBtn) modeBtn.innerHTML = LENS_SVG;
    /* v1.6.42: home button — home behaves like any page (goHome) */
    document.getElementById('btnRailHome').onclick = () => this.goHome();
    document.getElementById('btnSearchMode').onclick = (e) => {
      e.stopPropagation();
      this.renderSearchModeMenu();
      document.getElementById('searchModeMenu').classList.toggle('hidden');
    };
    document.addEventListener('click', (e) => {
      ['kbPickerMenu', 'searchModeMenu'].forEach(id => {
        const menu = document.getElementById(id);
        if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target)) {
          menu.classList.add('hidden');
        }
      });
    });
    document.getElementById('btnKbPicker').onclick = (e) => {
      e.stopPropagation();
      const menu = document.getElementById('kbPickerMenu');
      if (menu.classList.contains('hidden')) {
        const r = e.currentTarget.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = (r.bottom + 6) + 'px';
        menu.style.insetInlineStart = 'auto';
        menu.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 300)) + 'px';
      }
      menu.classList.toggle('hidden');
    };
    document.getElementById('btnDrawer').onclick = () => this.openDrawer();
    document.getElementById('btnAgents').onclick = () => Agents.open(Agents.current);
    document.getElementById('btnNotes').onclick = () => this.openTab({ kind: 'notes' });
    document.getElementById('siteLink').onclick = (e) => {
      e.preventDefault();
      window.daaix.openExternal('https://smartk-ai.com/');
    };
    document.getElementById('globalSearch').addEventListener('input', () => {
      /* v1.6.56: results are shown ONLY on Enter — typing no longer re-runs the search on
         every character (that re-sorted thousands of results while the words were still
         incomplete). On the results page a hint shows that Enter applies the new text. */
      const t = this.tabs.find(x => x.id === this.activeTab);
      const hint = document.getElementById('srEnterHint');
      if (!hint) return;
      const v = document.getElementById('globalSearch').value.trim();
      hint.classList.toggle('hidden', !(t && t.kind === 'search' && v.length >= 2 && v !== (this._lastQuery || '')));
    });
    document.getElementById('globalSearch').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        /* v1.6.44: Enter turns the CURRENT window's content into the results
           page (updates/launcher hidden — history keeps it for the back ‹). */
        e.preventDefault();
        const q = document.getElementById('globalSearch').value.trim();
        if (q.length < 2) return;
        const t = this.tabs.find(x => x.id === this.activeTab);
        const tip = t && t.hist && t.hist[t.hIdx];
        if (t && t.kind === 'search' && tip && tip.kind === 'search' && tip.query === q) { this.search(q); return; }
        this.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: q });
      }
    });
  },

  bindDrawer() {
    document.getElementById('btnDrawerClose').onclick = () => this.closeDrawer();
    document.getElementById('drawerOverlay').onclick = () => this.closeDrawer();
    document.getElementById('siteLink').onclick = (e) => {
      e.preventDefault();
      window.daaix.openExternal('https://smartk-ai.com/');
    };
    document.getElementById('drawerLang').onchange = async (e) => {
      await this.setLang(e.target.value);
    };
    document.getElementById('drawerTheme').onchange = async (e) => {
      this.applyTheme(e.target.value);
      this.settings.theme = e.target.value;
      await window.daaix.settingsSet({ theme: e.target.value });
    };
    document.getElementById('btnFullSettings').onclick = () => {
      this.closeDrawer();
      this.openTab({ kind: 'settings' });
      this.fillSettings();
    };
  },

  openDrawer() {
    document.getElementById('drawer').classList.remove('hidden');
    document.getElementById('drawerOverlay').classList.remove('hidden');
    document.getElementById('drawerLang').value = I18n.lang;
    document.getElementById('drawerTheme').value = this.settings.theme || 'dark';
  },

  closeDrawer() {
    document.getElementById('drawer').classList.add('hidden');
    document.getElementById('drawerOverlay').classList.add('hidden');
  },

  /* v1.6.57: subscription page on the website — set the address here (or in the
     settings key «subscriptionUrl») once the page is live */
  SUBSCRIBE_URL: '',

  openSubscription() {
    const url = String(this.settings.subscriptionUrl || this.SUBSCRIBE_URL || '').trim();
    if (/^https:\/\//i.test(url)) window.daaix.openExternal(url);
    else this.toast(I18n.t('subscribeSoon'));
  },

  renderAccount() {
    const area = document.getElementById('accountArea');
    const acc = this.settings.account;
    area.innerHTML = '';
    const sub = document.createElement('button');
    sub.className = 'primary account-subscribe';
    sub.id = 'btnSubscribe';
    sub.textContent = I18n.t('subscribe');
    sub.onclick = () => this.openSubscription();
    area.appendChild(sub);
    if (acc && acc.email) {
      const p = document.createElement('p');
      p.className = 'account-email';
      p.textContent = '👤 ' + acc.email;
      const out = document.createElement('button');
      out.className = 'danger';
      out.textContent = I18n.t('logout');
      out.onclick = async () => {
        this.settings.account = null;
        await window.daaix.settingsSet({ account: null });
        this.renderAccount();
      };
      area.appendChild(p);
      area.appendChild(out);
    } else {
      const login = document.createElement('button');
      login.className = 'primary';
      login.textContent = '🔑 ' + I18n.t('login');
      login.onclick = () => this.openLogin();
      const reg = document.createElement('button');
      reg.className = 'danger';
      reg.textContent = I18n.t('register');
      reg.onclick = () => window.daaix.openExternal('https://smartk-ai.com/register');
      area.appendChild(login);
      area.appendChild(reg);
    }
  },

  /* ---------- login (built-in account + platform link) ---------- */
  openLogin() {
    document.getElementById('loginModal').classList.remove('hidden');
    document.getElementById('loginOverlay').classList.remove('hidden');
    document.getElementById('loginError').classList.add('hidden');
    const acc = this.settings.lastLogin || {};
    document.getElementById('loginUser').value = acc.email || '';
    document.getElementById('loginPass').value = acc.password || '';
  },

  closeLogin() {
    document.getElementById('loginModal').classList.add('hidden');
    document.getElementById('loginOverlay').classList.add('hidden');
  },

  bindLogin() {
    document.getElementById('btnLoginClose').onclick = () => this.closeLogin();
    document.getElementById('loginOverlay').onclick = () => this.closeLogin();
    document.getElementById('btnLoginRegister').onclick = () => window.daaix.openExternal('https://smartk-ai.com/register');
    document.getElementById('btnLoginSubmit').onclick = async () => {
      const email = document.getElementById('loginUser').value.trim();
      const pass = document.getElementById('loginPass').value;
      const err = document.getElementById('loginError');
      if (email.toLowerCase() === 'mansooor361@gmail.com' && pass === '123456') {
        this.settings.account = { email };
        this.settings.lastLogin = { email, password: pass };
        await window.daaix.settingsSet({ account: this.settings.account });
        this.closeLogin();
        this.renderAccount();
        this.toast('✓ ' + I18n.t('loginSuccess'));
      } else {
        err.textContent = I18n.t('loginFailed');
        err.classList.remove('hidden');
      }
    };
  },

  /* ---------- v1.5: enabled KB/tool toggles + top KB picker ---------- */
  kbIsOn(id) { return (this.settings.kbEnabled || {})[id] !== false; },
  toolIsOn(id) { return (this.settings.toolEnabled || {})[id] !== false; },

  /* v1.6.45: the opened knowledge base drives the home updates and the search scope.
     null = all enabled knowledge bases. */
  setCurrentKb(id) {
    this.currentKbId = id || null;
    this.settings.currentKbId = this.currentKbId;
    if (window.daaix && window.daaix.settingsSet) window.daaix.settingsSet({ currentKbId: this.currentKbId });
    this.renderKbPicker();
    this.renderFeed();
  },

  scopeKbIds() {
    if (this.currentKbId && KB.kbs.some(k => k.id === this.currentKbId)) return new Set([this.currentKbId]);
    return new Set(KB.kbs.filter(k => this.kbIsOn(k.id)).map(k => k.id));
  },

  scopeKbName() {
    const kb = this.currentKbId && KB.kbs.find(k => k.id === this.currentKbId);
    return kb ? (kb.name[I18n.lang] || kb.name.ar || kb.id) : I18n.t('chatAll');
  },

  renderKbPicker() {
    const menu = document.getElementById('kbPickerMenu');
    menu.innerHTML = '';
    const title = document.createElement('div');
    title.className = 'kb-picker-title';
    title.textContent = I18n.t('kbs');
    menu.appendChild(title);
    const all = document.createElement('button');
    all.className = 'kb-menu-item';
    all.textContent = '\ud83c\udf10 ' + I18n.t('all');
    all.onclick = () => {
      menu.classList.add('hidden');
      this.setCurrentKb(null);
      this.currentCat = 'all';
      this.goHome();
    };
    menu.appendChild(all);
    if (!this.currentKbId) all.classList.add('active-mode');
    KB.kbs.filter(kb => this.kbIsOn(kb.id)).forEach(kb => {
      const b = document.createElement('button');
      b.className = 'kb-menu-item' + (this.currentKbId === kb.id ? ' active-mode' : '');
      b.textContent = `${kb.icon || '\ud83d\udcda'} ${kb.name[I18n.lang] || kb.name.ar} (${(kb.documents || []).length})`;
      b.onclick = () => {
        menu.classList.add('hidden');
        this.setCurrentKb(kb.id);
        this.currentCat = 'all';
        this.goHome();
        this.toast(`${kb.icon || '\ud83d\udcda'} ${kb.name[I18n.lang] || kb.name.ar}`);
      };
      menu.appendChild(b);
    });
  },

  KB_CLOUDS: [
    { id: 'gdrive', icon: '\ud83c\udf10', name: 'Google Drive', url: 'https://drive.google.com' },
    { id: 'onedrive', icon: '\u2601\ufe0f', name: 'OneDrive', url: 'https://onedrive.live.com' },
    { id: 'dropbox', icon: '\ud83d\udce6', name: 'Dropbox', url: 'https://www.dropbox.com' },
    { id: 'icloud', icon: '\ud83c\udf4f', name: 'iCloud Drive', url: 'https://www.icloud.com' },
    { id: 'box', icon: '\ud83d\uddc3\ufe0f', name: 'Box', url: 'https://www.box.com' },
    { id: 'pcloud', icon: '\ud83d\uddc4\ufe0f', name: 'pCloud', url: 'https://www.pcloud.com' },
    { id: 'mega', icon: '\ud83d\udd12', name: 'MEGA', url: 'https://mega.io' }
  ],

  renderCloudPanel() {
    const panel = document.getElementById('kbCloudPanel');
    if (!panel) return;
    panel.innerHTML = '';
    const title = document.createElement('p');
    title.className = 'hint';
    title.textContent = I18n.t('cloudTitle');
    panel.appendChild(title);
    /* v1.6.25: the reliable way to connect ANY cloud — its sync folder */
    const sync = document.createElement('div');
    sync.className = 'cloud-row cloud-sync';
    sync.innerHTML = `<span class="sr-icon mono">\u2601</span>
      <div class="sr-main"><div class="sr-name">${esc(I18n.t('srcCloud'))}</div>
      <div class="sr-desc">${esc(I18n.t('cloudSyncHint'))}</div></div>
      <button class="ghost-btn cloud-link-folder">${esc(I18n.t('srcFolder'))}</button>`;
    sync.querySelector('.cloud-link-folder').onclick = () => {
      panel.classList.add('hidden');
      this.doImportFolder(document.getElementById('kbAddStatus'));
    };
    panel.appendChild(sync);
    this.KB_CLOUDS.forEach(c => {
      const row = document.createElement('div');
      row.className = 'cloud-row';
      row.innerHTML = `<span class="sr-icon mono">${c.icon}</span>
        <div class="sr-main"><div class="sr-name">${esc(c.name)}</div>
        <div class="sr-desc">${esc(I18n.t('cloudSyncHint'))}</div></div>
        <button class="ghost-btn">${I18n.t('cloudConnect')}</button>`;
      row.querySelector('button').onclick = () => {
        window.daaix.openExternal(c.url);
      };
      panel.appendChild(row);
    });
    const direct = document.createElement('div');
    direct.className = 'cloud-row';
    direct.innerHTML = `<span class="sr-icon mono">\ud83d\udd17</span>
      <div class="sr-main"><div class="sr-name">${I18n.t('directUrl')}</div>
      <div class="sr-desc">${I18n.t('kbApiPh')}</div></div>`;
    panel.appendChild(direct);
  },

  bindKbProgress() {
    if (!window.daaix.onKbProgress) return;
    this._kbProgTimer = null;
    window.daaix.onKbProgress((d) => this.showKbProgress(d));
  },

  showKbProgress(d) {
    const bar = document.getElementById('kbProgress');
    if (!bar || !d) return;
    bar.classList.remove('hidden');
    const stageKey = d.stage === 'scan' ? 'progressScan' : d.stage === 'convert' ? 'progressConvert' : 'progressRead';
    document.getElementById('kbProgressStage').textContent = I18n.t(stageKey);
    document.getElementById('kbProgressFile').textContent = d.file || '';
    const fill = document.getElementById('kbProgressBarFill');
    const pctEl = document.getElementById('kbProgressPct');
    if (d.total) {
      const pct = Math.min(100, Math.round((d.done / d.total) * 100));
      fill.style.width = pct + '%';
      pctEl.textContent = pct + '%';
      if (d.done >= d.total) {
        clearTimeout(this._kbProgTimer);
        this._kbProgTimer = setTimeout(() => {
          bar.classList.add('hidden');
          this.toast(I18n.t('progressDone'));
        }, 900);
      }
    } else {
      fill.style.width = '30%';
      pctEl.textContent = '...';
    }
  },

  renderKbSettings() {
    const list = document.getElementById('kbSettingsList');
    if (!list) return;
    if (typeof ApiConnectors !== 'undefined') ApiConnectors.renderSaved();
    list.innerHTML = '';
    KB.kbs.forEach(kb => {
      const name = kb.name[I18n.lang] || kb.name.ar || kb.id;
      const src = kb.source === 'local' ? I18n.t('kbSourceFolder') : kb.source === 'github' ? 'GitHub' : kb.source === 'api-connector' ? I18n.t('kbSourceApiConn') : I18n.t('kbSourceApi');
      const row = document.createElement('div');
      row.className = 'set-card';
      row.innerHTML = `
        <div class="sc-head">
          <span class="sr-icon">${kb.icon || '\ud83d\udcda'}</span>
          <div class="sr-main">
            <div class="sr-name">${esc(name)} <span class="cat-chip src">${esc(src)}</span></div>
            <div class="sr-desc">${(kb.documents || []).length} ${I18n.t('documentsPl')}${kb.source === 'github' ? ` \u00b7 <span dir="ltr">${esc(kb.repo || '')}@${esc(kb.branch || '')} \u00b7 ${esc(kb.version || '')}</span> \u00b7 ${esc(kb.updated || '')}` : ''}</div>
          </div>
        </div>
        <div class="sc-foot">
          ${kb.sourcePath ? `<button class="ghost-btn kb-rescan">${I18n.t('refreshKb')}</button>` : ''}
          ${kb.source === 'github' ? `<button class="ghost-btn kb-ghsync">${I18n.t('githubSyncNow')}</button>` : ''}
          <label class="switch"><input type="checkbox" ${this.kbIsOn(kb.id) ? 'checked' : ''} /><span class="sl"></span></label>
          <button class="danger kb-del">${I18n.t('kbDelete')}</button>
        </div>`;
      row.querySelector('input').onchange = async (e) => {
        this.settings.kbEnabled[kb.id] = e.target.checked;
        await window.daaix.settingsSet({ kbEnabled: this.settings.kbEnabled });
        /* v1.6.45: a disabled knowledge base can no longer be the opened one */
        if (!e.target.checked && this.currentKbId === kb.id) this.setCurrentKb(null);
        else this.renderFeed();
        this.renderKbPicker();
        this.toast(`${e.target.checked ? I18n.t('toolOn') : I18n.t('toolOff')} \u2014 ${name}`);
      };
      if (kb.sourcePath) {
        row.querySelector('.kb-rescan').onclick = async () => {
          const res = await window.daaix.rescanFolder(kb.sourcePath, kb.id);
          if (res && res.ok) {
            res.kb.source = 'local';
            KB.addDownloaded([res.kb]);
            Retrieval.build();
            await window.daaix.kbSaveDownloaded(res.kb);
            this.renderAll();
            this.toast(`${I18n.t('imported')}: ${res.count}`);
          } else this.toast((res && res.error) || '\u2014');
        };
      }
      if (kb.source === 'github') {
        row.querySelector('.kb-ghsync').onclick = () => this.syncGithub({ repo: kb.repo, branch: kb.branch, force: true }, row.querySelector('.sr-desc'));
      }
      /* v1.6.37: delete a KB — two-step confirm; downloaded/local KBs are removed
         from disk, sample KBs are remembered as deleted and filtered at boot */
      const delBtn = row.querySelector('.kb-del');
      delBtn.onclick = async () => {
        if (delBtn.dataset.armed !== '1') {
          delBtn.dataset.armed = '1';
          delBtn.textContent = I18n.t('kbDeleteConfirm');
          setTimeout(() => { delBtn.dataset.armed = ''; delBtn.textContent = I18n.t('kbDelete'); }, 3500);
          return;
        }
        const isDownloaded = (this._downloadedKbIds || new Set()).has(kb.id) || !!kb.sourcePath;
        if (isDownloaded && window.daaix.kbDeleteDownloaded) await window.daaix.kbDeleteDownloaded(kb.id);
        if (kb.source === 'github' && window.daaix.githubForget) await window.daaix.githubForget(kb.repo);
        else {
          const del = new Set(this.settings.deletedSampleKbs || []);
          del.add(kb.id);
          this.settings.deletedSampleKbs = [...del];
          await window.daaix.settingsSet({ deletedSampleKbs: this.settings.deletedSampleKbs });
        }
        KB.kbs = KB.kbs.filter(k => k.id !== kb.id);
        KB.rebuild();
        if (this.currentKbId === kb.id) this.setCurrentKb(null);
        this.renderAll();
        this.toast(I18n.t('kbDeleted'));
      };
      list.appendChild(row);
    });
  },

  renderToolSettings() {
    const list = document.getElementById('toolSettingsList');
    if (!list) return;
    const q = (document.getElementById('setToolSearch').value || '').trim().toLowerCase();
    list.innerHTML = '';
    /* v1.6.54: tidy tool list — grouped by category (one heading per group instead of a
       chip glued to every name), no decorative glyphs, name / description / switch only */
    const L = (ar, en) => I18n.lang === 'en' ? en : ar;
    const groups = [
      { id: 'legal', title: L('أدوات قانونية', 'Legal tools'), cats: ['legal', 'free', 'paid'] },
      { id: 'ai', title: L('أدوات الذكاء الاصطناعي', 'AI tools'), cats: ['ai'] },
      { id: 'hub', title: L('صندوق الأدوات القانونية', 'Legal toolbox'), cats: ['hub'] }
    ].concat((typeof PRO_CATS !== 'undefined' ? PRO_CATS : []).map(c => ({ id: c.id, title: L(c.ar, c.en), cats: [c.id] })));
    const tools = Tools.list().filter(t => !q || t.label.toLowerCase().includes(q) || (t.desc || '').toLowerCase().includes(q));
    const placed = new Set();
    groups.forEach(g => {
      const items = tools.filter(t => g.cats.includes(t.cat) && !placed.has(t.id));
      if (!items.length) return;
      const sec = document.createElement('div');
      sec.className = 'tool-set-group';
      sec.innerHTML = `<div class="tsg-title">${esc(g.title)}<span class="tsg-count">${items.length}</span></div>`;
      const grid = document.createElement('div');
      grid.className = 'tsg-grid';
      items.forEach(t => {
        placed.add(t.id);
        const row = document.createElement('div');
        row.className = 'set-card tool-set-card';
        row.dataset.tool = t.id;
        row.innerHTML = `
          <div class="tsc-main">
            <div class="tsc-name">${esc(t.label)}</div>
            <div class="tsc-desc">${esc(t.desc || '')}</div>
          </div>
          <label class="switch"><input type="checkbox" ${this.toolIsOn(t.id) ? 'checked' : ''} /><span class="sl"></span></label>`;
        row.querySelector('input').onchange = async (e) => {
          this.settings.toolEnabled[t.id] = e.target.checked;
          await window.daaix.settingsSet({ toolEnabled: this.settings.toolEnabled });
          Tools.renderMenu();
          this.renderToolRail();
          this.toast(`${e.target.checked ? I18n.t('toolOn') : I18n.t('toolOff')} \u2014 ${t.label}`);
        };
        grid.appendChild(row);
      });
      sec.appendChild(grid);
      list.appendChild(sec);
    });
    const rest = tools.filter(t => !placed.has(t.id));
    if (rest.length) {
      const sec = document.createElement('div');
      sec.className = 'tool-set-group';
      const grid = document.createElement('div');
      grid.className = 'tsg-grid';
      rest.forEach(t => {
        const row = document.createElement('div');
        row.className = 'set-card tool-set-card';
        row.innerHTML = `<div class="tsc-main"><div class="tsc-name">${esc(t.label)}</div><div class="tsc-desc">${esc(t.desc || '')}</div></div>
          <label class="switch"><input type="checkbox" ${this.toolIsOn(t.id) ? 'checked' : ''} /><span class="sl"></span></label>`;
        row.querySelector('input').onchange = async (e) => {
          this.settings.toolEnabled[t.id] = e.target.checked;
          await window.daaix.settingsSet({ toolEnabled: this.settings.toolEnabled });
          Tools.renderMenu(); this.renderToolRail();
        };
        grid.appendChild(row);
      });
      sec.appendChild(grid);
      list.appendChild(sec);
    }
    if (!list.children.length) list.innerHTML = `<p class="hint">\u2014</p>`;
  },

  renderToolRail() {
    const wrap = document.getElementById('toolRail');
    if (!wrap) return;
    wrap.innerHTML = '';
    /* v1.6.53: professional tools live in the Legal toolbox; only its button joins the rail */
    Tools.list().filter(t => this.toolIsOn(t.id) && (!t.pro || t.rail)).forEach(t => {
      const b = document.createElement('button');
      b.className = 'rail-btn tool-rail-btn mono';
      b.title = t.label;
      b.textContent = t.glyph || t.icon;
      b.onclick = () => Tools.open(t.id);
      wrap.appendChild(b);
    });
  },

  /* v1.6.42: Obsidian-style settings — sidebar categories on the start side (right in RTL),
     detail area beside them; the chosen category is persisted like an opened tool. */
  setNavPanes: ['settings', 'reading', 'updates', 'kbs', 'tools', 'ai', 'training', 'records'],

  applySettingsNav(id) {
    document.querySelectorAll('#setTabs .set-tab').forEach(b => b.classList.toggle('active', b.dataset.set === id));
    this.setNavPanes.forEach(p => {
      const pane = document.getElementById('setPane' + p.charAt(0).toUpperCase() + p.slice(1));
      if (pane) pane.classList.toggle('hidden', p !== id);
    });
    if (id === 'reading') this.markUnsetSwatches();
    /* v1.6.54: agent training centre and records of studies / projects */
    if (id === 'training' && typeof Training !== 'undefined') Training.renderPane(document.getElementById('trainingRoot'));
    if (id === 'records' && typeof Records !== 'undefined') Records.renderPane(document.getElementById('recordsRoot'));
  },

  openSettingsPane(id) {
    this.openTab({ kind: 'settings' });
    this.applySettingsNav(id);
    this.settings.settingsNav = id;
    if (window.daaix && window.daaix.settingsSet) window.daaix.settingsSet({ settingsNav: id });
  },

  bindSettingsTabs() {
    const btns = [...document.querySelectorAll('#setTabs .set-tab')];
    btns.forEach(btn => {
      btn.onclick = () => {
        this.applySettingsNav(btn.dataset.set);
        this.settings.settingsNav = btn.dataset.set;
        window.daaix.settingsSet({ settingsNav: btn.dataset.set });
      };
    });
    const navSearch = document.getElementById('setNavSearch');
    if (navSearch) navSearch.oninput = () => {
      const q = (navSearch.value || '').trim().toLowerCase();
      btns.forEach(b => { b.classList.toggle('hide-nav', !!q && !(I18n.t(b.dataset.i18n) || b.textContent).toLowerCase().includes(q)); });
    };
    const saved = this.settings.settingsNav;
    if (saved && this.setNavPanes.includes(saved) && btns.some(b => b.dataset.set === saved)) this.applySettingsNav(saved);
  },

  /* v1.6.47: download / update a GitHub knowledge base. Returns true on success. */
  githubError(res) {
    const st = res && res.status;
    if (res && res.error === 'bad-repo') return I18n.t('githubErrRepo');
    if (res && res.error === 'no-secure-storage') return I18n.t('githubErrStorage');
    if (st === 401) return I18n.t('githubErrToken');
    if (st === 403 || st === 429) return I18n.t('githubErrLimit');
    if (st === 404) return I18n.t('githubErrNotFound');
    return I18n.t('githubErrNet') + (res && res.error ? ' (' + res.error + ')' : '');
  },

  async syncGithub(opts, statusEl, quiet) {
    if (!window.daaix.githubSync) return false;
    if (statusEl) statusEl.textContent = '...';
    const res = await window.daaix.githubSync(opts);
    if (!res || !res.ok) {
      const msg = this.githubError(res);
      if (statusEl) statusEl.textContent = msg;
      if (!quiet) this.toast(msg);
      return false;
    }
    if (res.unchanged) {
      if (statusEl) statusEl.textContent = I18n.t('githubUpToDate');
      if (!quiet) this.toast(I18n.t('githubUpToDate'));
      return true;
    }
    KB.kbs = KB.kbs.filter(k => k.id !== res.kb.id);
    KB.addDownloaded([res.kb]);
    (this._downloadedKbIds || (this._downloadedKbIds = new Set())).add(res.kb.id);
    Retrieval.build();
    await window.daaix.kbSaveDownloaded(res.kb);
    this.renderAll();
    const msg = `${I18n.t('githubSynced')}: ${res.count} \u00b7 +${res.added} \u00b7 \u270e${res.changed}${res.removed ? ' \u00b7 \u2212' + res.removed : ''}`;
    if (statusEl) statusEl.textContent = msg;
    if (!quiet || res.added || res.changed || res.removed) this.toast(msg);
    return true;
  },

  /* check every linked repository for a new commit (one API call each) */
  async autoSyncGithub() {
    if (this._ghSyncing) return;
    this._ghSyncing = true;
    try {
      for (const kb of KB.kbs.filter(k => k.source === 'github' && k.repo)) {
        await this.syncGithub({ repo: kb.repo, branch: kb.branch }, null, true);
      }
    } finally { this._ghSyncing = false; }
  },

  async doImportFolder(statusEl) {
    statusEl.textContent = '...';
    const res = await window.daaix.importFolder();
    if (!res || !res.ok) { statusEl.textContent = (res && res.error) || '\u2014'; return; }
    res.kb.source = 'local';
    KB.addDownloaded([res.kb]);
    Retrieval.build();
    await window.daaix.kbSaveDownloaded(res.kb);
    this.renderAll();
    statusEl.textContent = `${I18n.t('imported')}: ${res.count}`;
    this.toast(`${I18n.t('imported')}: ${res.count}`);
  },

  async setLang(lang) {
    I18n.lang = lang;
    await window.daaix.settingsSet({ language: lang });
    I18n.apply();
    this.renderAll();
    if (this.currentDocId) this.openDocument(this.currentDocId);
    if (Tools.active) Tools.render(Tools.active);
    if (Agents.current) { Agents.renderMenu(); Agents.render(); }
    /* v1.6.51: every settings list follows the new language at once */
    if (document.getElementById('providerList')) this.renderAiSettings();
    this.renderKbSettings();
    this.renderToolSettings();
  },

  bindViews() {
    document.getElementById('docChatExpand').onclick = () => {
      const expanded = document.body.classList.toggle('chat-expanded');
      /* v1.6.46: the right column carries an inline width (resizable column); the
         expanded chat must ignore it to cover the whole document page */
      const props = document.getElementById('docProps');
      if (expanded && props) { props.style.width = ''; props.style.minWidth = ''; props.style.maxWidth = ''; }
      if (!expanded) this.applyColumnWidths();
      document.getElementById('docChatExpand').textContent = expanded ? '\u2923' : '\u2922';
    };
    document.getElementById('btnFeedView').onclick = () => this.toggleFeedView();
    document.getElementById('btnNewNote').onclick = () => Notes.create();
    document.getElementById('btnSaveNote').onclick = () => Notes.save();
    document.getElementById('btnDeleteNote').onclick = () => Notes.remove();

    document.getElementById('btnEditDoc').onclick = () => this.toggleEdit();
    const trBtn = document.getElementById('btnTranslateDoc');
    if (trBtn) trBtn.onclick = () => this.toggleTranslation();
    document.getElementById('btnTocCollapse').onclick = () => {
      this.tocCollapsed = !this.tocCollapsed;
      const b = document.getElementById('btnTocCollapse');
      b.textContent = this.tocCollapsed ? '\u2304' : '\u2303';
      b.title = I18n.t(this.tocCollapsed ? 'tocExpandAll' : 'tocCollapseAll');
      this.buildToc();
    };
    document.getElementById('btnSaveEdits').onclick = () => this.saveEdits();
    document.getElementById('btnDiscardEdits').onclick = () => this.discardEdits();

    /* v1.6.32: folder import removed from the settings page — KB management keeps its own import */
    document.getElementById('btnKbSourceFolder').onclick = () => this.doImportFolder(document.getElementById('kbAddStatus'));
    /* v1.6.47: link a GitHub repository */
    document.getElementById('btnKbSourceGithub').onclick = () => {
      document.getElementById('kbPlatformPanel').classList.add('hidden');
      document.getElementById('kbCloudPanel').classList.add('hidden');
      document.getElementById('kbGithubPanel').classList.toggle('hidden');
    };
    document.getElementById('btnGhConnect').onclick = async () => {
      const repo = document.getElementById('setGhRepo').value.trim();
      const branch = document.getElementById('setGhBranch').value.trim();
      const tokenEl = document.getElementById('setGhToken');
      if (!repo) { this.toast(I18n.t('githubRepoPh')); return; }
      const ok = await this.syncGithub({ repo, branch, token: tokenEl.value.trim(), force: true }, document.getElementById('kbAddStatus'));
      tokenEl.value = '';
      if (ok) document.getElementById('kbGithubPanel').classList.add('hidden');
    };
    document.getElementById('btnKbSourceCloud').onclick = () => {
      document.getElementById('kbGithubPanel').classList.add('hidden');
      document.getElementById('kbPlatformPanel').classList.add('hidden');
      const panel = document.getElementById('kbCloudPanel');
      panel.classList.toggle('hidden');
      if (!panel.classList.contains('hidden')) this.renderCloudPanel();
    };
    document.getElementById('btnKbSourcePlatform').onclick = () => {
      document.getElementById('kbGithubPanel').classList.add('hidden');
      document.getElementById('kbCloudPanel').classList.add('hidden');
      document.getElementById('kbPlatformPanel').classList.toggle('hidden');
    };
    this.bindKbProgress();

    /* v1.6.52: legal data API connector builder */
    const acBtn = document.getElementById('btnKbSourceApiConn');
    if (acBtn) acBtn.onclick = async () => {
      const panel = document.getElementById('kbApiConnPanel');
      const show = panel.classList.contains('hidden');
      ['kbGithubPanel', 'kbCloudPanel', 'kbPlatformPanel'].forEach(id => { const p = document.getElementById(id); if (p) p.classList.add('hidden'); });
      panel.classList.toggle('hidden', !show);
      if (show) await ApiConnectors.renderPanel();
    };
    document.getElementById('btnKbAddApi').onclick = async () => {
      const status = document.getElementById('kbAddStatus');
      const url = document.getElementById('setKbApiUrl').value.trim();
      if (!url) { status.textContent = '—'; return; }
      status.textContent = '...';
      const keyEl = document.getElementById('setKbApiKey');
      const key = keyEl ? keyEl.value.trim() : '';
      this.settings.platform = { url, key };
      await window.daaix.settingsSet({ platform: { url, key } });
      const res = await window.daaix.kbFetchRemote(url);
      if (!res || !res.ok) { status.textContent = (res && res.error) || 'error'; return; }
      const data = res.data;
      const kbs = Array.isArray(data) ? data : (data.kbs || [data]);
      for (const kb of kbs) {
        kb.source = 'api';
        KB.addDownloaded([kb]);
        await window.daaix.kbSaveDownloaded(kb);
      }
      Retrieval.build();
      this.renderAll();
      status.textContent = `${I18n.t('imported')}: ${kbs.length}`;
      this.toast(`${I18n.t('imported')}: ${kbs.length}`);
    };
    document.getElementById('setToolSearch').addEventListener('input', () => this.renderToolSettings());

    document.getElementById('btnSaveSettings').onclick = () => this.saveSettingsForm();
    document.getElementById('btnAiSave').onclick = () => this.saveSettingsForm();
    document.getElementById('btnAddConnector').onclick = () => {
      const connectors = this.settings.connectors || [];
      connectors.push({ name: '', url: '', apiKey: '', enabled: true, interval: 30, lastCheck: '', items: [] });
      this.settings.connectors = connectors;
      this.renderConnectors();
    };
    document.getElementById('btnCheckUpdates').onclick = async () => {
      const status = document.getElementById('updateStatus');
      status.textContent = '...';
      const res = await window.daaix.kbCheckUpdates();
      if (!res.ok) { status.textContent = res.error || 'error'; return; }
      status.textContent = res.updates.length
        ? `${I18n.t('updatesAvailable')}: ${res.updates.length}`
        : I18n.t('noUpdates');
      if (res.updates.length) this.toast(`${I18n.t('updatesAvailable')}: ${res.updates.length}`);
    };
    document.getElementById('setLang').onchange = (e) => { if (e.target.value !== I18n.lang) this.setLang(e.target.value); };
    document.getElementById('setTheme').onchange = (e) => {
      this.applyTheme(e.target.value);
      window.daaix.settingsSet({ theme: e.target.value });
    };
    /* v1.6.36: Obsidian-style font settings */
    document.getElementById('setFontFam').onchange = (e) => {
      this.settings.fontFam = e.target.value.trim();
      window.daaix.settingsSet({ fontFam: this.settings.fontFam });
      this.applyFontSettings();
    };
    document.getElementById('setFontSize').onchange = (e) => {
      let v = parseInt(e.target.value, 10);
      if (isNaN(v)) v = 16;
      v = Math.max(12, Math.min(22, v));
      e.target.value = v;
      this.settings.fontSize = v;
      window.daaix.settingsSet({ fontSize: v });
      this.applyFontSettings();
    };
    document.getElementById('setFontColor').onchange = (e) => {
      this.settings.fontColor = e.target.value;
      window.daaix.settingsSet({ fontColor: this.settings.fontColor });
      this.applyFontSettings();
    };
    document.getElementById('btnFontResetHis').onclick = () => {
      delete this.settings.fontFam;
      delete this.settings.fontSize;
      delete this.settings.fontColor;
      window.daaix.settingsSet({ fontFam: '', fontSize: '', fontColor: '' });
      this.applyFontSettings();
      this.fillSettings();
    };
    this.bindReadingStyle();
    this.bindTypography();
    /* v1.6.38: restore factory appearance/layout in one click (side of the first card) */
    document.getElementById('btnFactoryReset').onclick = async () => {
      const resetKeys = {};
      ['fontFam', 'fontSize', 'fontColor', 'paperBg', 'tocW', 'propsW', 'propsCollapsed', 'tocHidden',
       'hBg1', 'hBg2', 'hBg3', 'hBg4', 'hBg5', 'hBg6',
         'hFont1', 'hFont2', 'hFont3', 'hFont4', 'hFont5', 'hFont6',
         'hSize1', 'hSize2', 'hSize3', 'hSize4', 'hSize5', 'hSize6',
         'hFg1', 'hFg2', 'hFg3', 'hFg4', 'hFg5', 'hFg6',
         'secFont1', 'secFont2', 'secFont3', 'secFont4', 'secFont5', 'secFont6',
         'secSize1', 'secSize2', 'secSize3', 'secSize4', 'secSize5', 'secSize6',
         'secFg1', 'secFg2', 'secFg3', 'secFg4', 'secFg5', 'secFg6',
         'secBg1', 'secBg2', 'secBg3', 'secBg4', 'secBg5', 'secBg6'].forEach(k => { delete this.settings[k]; resetKeys[k] = ''; });
      resetKeys.theme = 'dark';
      this.settings.theme = 'dark';
      await window.daaix.settingsSet(resetKeys);
      this.applyTheme('dark');
      this.applyColumnWidths();
      this.fillSettings();
      this.toast('\u2713 ' + I18n.t('factoryResetDone'));
      document.getElementById('setTheme').value = 'dark';
    };
  },

  saveSettingsForm() {
    return (async () => {
      const patch = {
        language: document.getElementById('setLang').value,
        theme: document.getElementById('setTheme').value,
        updateUrl: document.getElementById('setUpdateUrl').value,
        llm: {
          baseUrl: document.getElementById('setLlmUrl').value.trim(),
          apiKey: document.getElementById('setLlmKey').value.trim(),
          model: document.getElementById('setLlmModel').value.trim()
        },
        connectors: this.readConnectors(),
        providers: this.readProviders(),
        deliberation: this.readDelibSettings(),
        translator: this.readTranslatorSettings(),
        activeProvider: (document.querySelector('input[name=activeProvider]:checked') || {}).value || ''
      };
      this.settings = await window.daaix.settingsSet(patch);
      window.daaixSettings = this.settings;
      this.toast(I18n.t('save') + ' ✓');
    })();
  },

/* ---------- v1.6.39: skills context menu on selection + run popup + margin notes ---------- */
  bindSkillsCtx() {
    document.addEventListener('contextmenu', (e) => {
      const body = document.getElementById('docBody');
      if (!body || !body.contains(e.target)) return;
      const sel = window.getSelection ? window.getSelection() : null;
      const text = sel ? String(sel.toString() || '').trim() : '';
      if (!text) return; /* plain right-click stays default */
      e.preventDefault();
      this._selRange = (sel && sel.rangeCount) ? sel.getRangeAt(0).cloneRange() : null;
      this._selText = text;
      this.openSkillCtxMenu(e.clientX, e.clientY);
    });
  },

  openSkillCtxMenu(x, y) {
    this.closeSkillCtxMenu();
    const menu = document.createElement('div');
    menu.id = 'skillCtxMenu';
    menu.className = 'ctx-menu';
    const head = document.createElement('div');
    head.className = 'ctx-head';
    head.textContent = I18n.t('aiSkillsTitle');
    menu.appendChild(head);
    const skills = (typeof Agents !== 'undefined' && Agents.allSkills) ? Agents.allSkills() : [];
    if (!skills.length) {
      const empty = document.createElement('div');
      empty.className = 'ctx-empty';
      empty.textContent = '\u2014';
      menu.appendChild(empty);
    }
    skills.forEach((sk) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'ctx-item';
      const ico = document.createElement('span');
      ico.className = 'ctx-ico mono';
      ico.textContent = sk.icon || '\u2726';
      const lbl = document.createElement('span');
      lbl.textContent = sk.name || sk.id;
      item.appendChild(ico);
      item.appendChild(lbl);
      item.onclick = () => { this.closeSkillCtxMenu(); this.runSkillOnSelection(sk, this._selText); };
      menu.appendChild(item);
    });
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8)) + 'px';
    setTimeout(() => {
      this._ctxCloser = (ev) => { if (menu.contains(ev.target)) return; this.closeSkillCtxMenu(); };
      document.addEventListener('mousedown', this._ctxCloser);
      this._ctxEsc = (ev) => { if (ev.key === 'Escape') this.closeSkillCtxMenu(); };
      document.addEventListener('keydown', this._ctxEsc);
    }, 0);
  },

  closeSkillCtxMenu() {
    const m = document.getElementById('skillCtxMenu');
    if (m) m.remove();
    if (this._ctxCloser) { document.removeEventListener('mousedown', this._ctxCloser); this._ctxCloser = null; }
    if (this._ctxEsc) { document.removeEventListener('keydown', this._ctxEsc); this._ctxEsc = null; }
  },

  openRunModal(skill) {
    this.closeRunModal();
    const ov = document.createElement('div');
    ov.id = 'skillRunModal';
    ov.className = 'run-overlay';
    ov.innerHTML = `
      <div class="run-panel" role="dialog" aria-modal="true">
        <div class="run-head"><span class="run-ico mono">${esc(skill.icon || '\u2726')}</span><span class="run-title">${esc(skill.name || skill.id)}</span></div>
        <div class="run-progress">
          <div class="run-stage">${esc(I18n.t('runPreparing'))}</div>
          <div class="run-track"><div class="run-fill"></div></div>
        </div>
        <div class="run-result hidden"></div>
        <div class="run-kb-choose hidden">
          <label class="run-kb-row"><span>${esc(I18n.t('chooseKb'))}</span><select id="runKbSelect"></select></label>
          <div class="run-kb-acts">
            <button class="primary" id="btnKbInsertOk">${esc(I18n.t('confirmInsert'))}</button>
            <button class="ghost-btn" id="btnKbInsertCancel">${esc(I18n.t('cancelInsert'))}</button>
          </div>
        </div>
        <div class="run-actions hidden">
          <button class="ghost-btn" id="btnRunSaveNotes">${esc(I18n.t('saveToNotes'))}</button>
          <button class="ghost-btn" id="btnRunInsertKb">${esc(I18n.t('insertToKb'))}</button>
          <button class="ghost-btn" id="btnRunMargin">${esc(I18n.t('marginNote'))}</button>
          <button class="primary run-close" id="btnRunClose">${esc(I18n.t('runClose'))}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('#btnRunClose').onclick = () => this.closeRunModal();
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) this.closeRunModal(); });
    return ov;
  },

  closeRunModal() {
    const m = document.getElementById('skillRunModal');
    if (m) m.remove();
  },

  async runSkillOnSelection(skill, selText) {
    if (!skill || !selText) { this.toast(I18n.t('selFirst')); return; }
    this._selText = selText;
    const modal = this.openRunModal(skill);
    const stage = modal.querySelector('.run-stage');
    const fill = modal.querySelector('.run-fill');
    let pct = 4;
    const tick = setInterval(() => {
      pct = Math.min(90, pct + 4);
      fill.style.width = pct + '%';
      stage.textContent = pct > 50 ? I18n.t('runExecuting') : I18n.t('runPreparing');
    }, 180);

    const agent = (typeof Agents !== 'undefined' && Agents.get)
      ? (Agents.get(skill.agent) || Agents.get(Agents.current) || Agents.list()[0] || null)
      : null;
    const kbRes = Retrieval.extractiveAnswer(selText, { topK: 6 });
    const llmBase = Agents.activeLlm();
    const llm = skill.model ? Object.assign({}, llmBase, { model: skill.model }) : llmBase;
    const brief = skill.instructions ? (skill.instructions + '\n\n' + selText) : selText;
    let result;
    if (llm.ready) {
      result = await Agents.llmRun(agent, { message: brief }, brief, kbRes, [], llm);
    } else {
      result = Agents.extractiveRun(agent, { message: brief }, kbRes, []);
    }

    clearInterval(tick);
    fill.style.width = '100%';
    stage.textContent = I18n.t('runDone');
    /* v1.6.54: organised result with verified sources at the end */
    const finMd = (typeof AIQ !== 'undefined') ? AIQ.finalize(result.markdown || '', result.citations || []).md : (result.markdown || '');
    result.markdown = finMd;
    if (typeof Records !== 'undefined') Records.add({ kind: 'skill', title: (skill.name || skill.id || '') + ' — ' + selText.slice(0, 80), question: selText.slice(0, 800), markdown: finMd, agent: skill.agent || '', skill: skill.id || '', provider: llm.ready ? llm.providerId : 'extractive', model: llm.ready ? llm.model : '', sources: (result.citations || []).map(c => ({ docId: c.docId, docTitle: c.docTitle, articleNum: c.articleNum || '' })) });
    this._skillResult = finMd;
    setTimeout(() => this.showRunResult(finMd), 250);
    return result;
  },

  showRunResult(markdown) {
    const modal = document.getElementById('skillRunModal');
    if (!modal) return;
    modal.querySelector('.run-progress').classList.add('hidden');
    const box = modal.querySelector('.run-result');
    box.classList.remove('hidden');
    box.innerHTML = '';
    box.appendChild(renderMarkdown(markdown));
    const acts = modal.querySelector('.run-actions');
    acts.classList.remove('hidden');

    modal.querySelector('#btnRunSaveNotes').onclick = async () => {
      await window.daaix.notesSave({ id: 'note-' + Date.now(), markdown, modified: Date.now() });
      this.toast(I18n.t('noteSaved') + ' \u2713');
    };

    const chooser = modal.querySelector('.run-kb-choose');
    const chooseBtn = modal.querySelector('#btnRunInsertKb');
    chooseBtn.onclick = () => {
      if (!chooser.classList.contains('hidden')) { chooser.classList.add('hidden'); return; }
      const sel = modal.querySelector('#runKbSelect');
      sel.innerHTML = '';
      KB.kbs.filter(kb => this.kbIsOn(kb.id)).forEach(kb => {
        const o = document.createElement('option');
        o.value = kb.id;
        o.textContent = (kb.name && (kb.name.ar || kb.name.en)) || kb.id;
        sel.appendChild(o);
      });
      chooser.classList.remove('hidden');
      modal.querySelector('#btnKbInsertOk').onclick = () => this.insertSkillToKb(sel.value);
      modal.querySelector('#btnKbInsertCancel').onclick = () => chooser.classList.add('hidden');
    };

    modal.querySelector('#btnRunMargin').onclick = () => {
      this.addMarginNote(markdown);
      this.toast(I18n.t('marginAdded') + ' \u2713');
      this.closeRunModal();
    };
  },

  async insertSkillToKb(kbId) {
    const kb = (KB.kbs || []).find(k => k.id === kbId);
    if (!kb || !this._skillResult) return;
    kb.documents = kb.documents || [];
    kb.documents.push({
      id: 'doc-' + Date.now(),
      title: { ar: I18n.t('insertedDoc') || '\u0645\u0646 \u0627\u0644\u0645\u0647\u0627\u0631\u0627\u062a', en: 'From skills' },
      type: 'principle',
      body: this._skillResult
    });
    KB.rebuild();
    Retrieval.build();
    await window.daaix.kbSaveDownloaded(kb);
    this.renderAll();
    this.closeRunModal();
    this.toast(I18n.t('insertedInKb') + ' \u2713');
  },

  addMarginNote(markdown) {
    const body = document.getElementById('docBody');
    if (!body) return;
    const span = document.createElement('span');
    span.className = 'wiki-note';
    span.setAttribute('data-note', String(markdown || '').replace(/\s+/g, ' ').trim().slice(0, 400));
    span.textContent = String(this._selText || '').trim().slice(0, 80) || (I18n.t('marginNote'));
    const range = this._selRange;
    if (range && range.startContainer && body.contains(range.startContainer.nodeType === 3 ? range.startContainer.parentNode : range.startContainer)) {
      try {
        const frag = range.extractContents();
        span.textContent = '';
        span.appendChild(frag);
        range.insertNode(span);
        range.collapse(false);
      } catch (e) {
        try { range.insertNode(span); } catch (e2) { body.appendChild(span); }
      }
    } else {
      body.appendChild(span);
    }
    return span;
  },

  agentIsOn(id) {
    return (this.settings.agentsEnabled || {})[id] !== false;
  },

  renderProviderList() {
    const list = document.getElementById('providerList');
    if (!list) return;
    if (!this.settings.providers || !this.settings.providers.length) {
      this.settings.providers = AI_PROVIDERS.map(p => ({
        id: p.id, name: p.name, baseUrl: p.baseUrl || '', model: p.model || '', apiKey: '', enabled: true
      }));
    }
    /* v1.6.48: model names retired by the providers move to current ones */
    const RETIRED = { 'claude-sonnet-4': 'claude-sonnet-5-5', 'gemini-2.0-flash': 'gemini-2.5-flash' };
    this.settings.providers.forEach(p => { if (RETIRED[p.model]) p.model = RETIRED[p.model]; });
    const active = this.settings.activeProvider || 'claude';
    list.innerHTML = '';
    this.settings.providers.forEach((p) => {
      const name = p.name.en || p.name.ar;
      const row = document.createElement('div');
      row.className = 'settings-row provider-row';
      row.dataset.id = p.id;
      const keyPh = p.hasKey ? I18n.t('keySaved') : I18n.t('apiKey');
      row.innerHTML = `
        <label class="check-item prov-active" title="${esc(I18n.t('activeProvider'))}"><input type="radio" name="activeProvider" value="${esc(p.id)}" ${active === p.id ? 'checked' : ''} /></label>
        <div class="sr-main">
          <div class="sr-name">${esc(name)}${p.hasKey ? ' <span class="key-ok mono" title="' + esc(I18n.t('keySaved')) + '">\u2713</span>' : ''}</div>
          <input type="url" data-p="baseUrl" placeholder="https://api.example.com/v1" value="${esc(p.baseUrl || '')}" />
          <div class="key-line">
            <input type="password" data-p="apiKey" placeholder="${esc(keyPh)}" value="" autocomplete="off" />
            ${p.hasKey ? `<button type="button" class="ghost-btn key-clear" title="${esc(I18n.t('keyClear'))}">\u2715</button>` : ''}
          </div>
          <input type="text" data-p="model" list="modelPresets" placeholder="${esc(I18n.t('model'))}" value="${esc(p.model || '')}" />
        </div>
        <label class="switch"><input type="checkbox" data-p="enabled" ${p.enabled !== false ? 'checked' : ''} /><span class="sl"></span></label>`;
      const clr = row.querySelector('.key-clear');
      if (clr) clr.onclick = async () => {
        await window.daaix.llmClearKey(p.id);
        this.settings = await window.daaix.settingsGet();
        window.daaixSettings = this.settings;
        this.renderProviderList();
        this.renderDelibSettings();
        this.toast(I18n.t('keyCleared'));
      };
      list.appendChild(row);
    });
  },

  readProviders() {
    const list = document.getElementById('providerList');
    if (!list || !this.settings.providers) return this.settings.providers || [];
    const rows = [...list.querySelectorAll('.provider-row')];
    return this.settings.providers.map((p, idx) => {
      const row = rows[idx];
      if (!row) return p;
      return {
        ...p,
        baseUrl: row.querySelector('[data-p=baseUrl]').value.trim(),
        apiKey: row.querySelector('[data-p=apiKey]').value.trim(),
        model: row.querySelector('[data-p=model]').value.trim(),
        enabled: row.querySelector('[data-p=enabled]').checked
      };
    });
  },

  /* v1.6.48: who takes part in an agent deliberation, and on which provider */
  renderDelibSettings() {
    const box = document.getElementById('delibSettings');
    if (!box || typeof Deliberation === 'undefined') return;
    const cfg = Deliberation.config();
    const provs = this.settings.providers || [];
    const lang = I18n.lang === 'en' ? 'en' : 'ar';
    box.innerHTML = '';
    Deliberation.roles().forEach(r => {
      const row = document.createElement('div');
      row.className = 'settings-row delib-row';
      row.dataset.role = r.id;
      const opts = provs.map(p => `<option value="${esc(p.id)}" ${cfg.assign[r.id] === p.id ? 'selected' : ''}>${esc(p.name[lang] || p.name.en || p.id)}${p.hasKey ? '' : ' \u2014 \u2026'}</option>`).join('');
      row.title = r.brief[lang];
      row.innerHTML = `<span class="sr-icon mono">${r.icon}</span>
        <div class="sr-main"><div class="sr-name">${esc(r.name[lang])}</div></div>
        <select data-d="provider">${opts}</select>
        ${r.id === 'chair' ? '' : `<label class="switch" title="${esc(I18n.t('delibMember'))}"><input type="checkbox" data-d="enabled" ${cfg.enabled[r.id] ? 'checked' : ''} /><span class="sl"></span></label>`}`;
      box.appendChild(row);
    });
    const rounds = document.createElement('div');
    rounds.className = 'settings-row delib-rounds';
    rounds.innerHTML = `<div class="sr-main"><div class="sr-name">${esc(I18n.t('delibRounds'))}</div></div>
      <select id="delibRounds">${[1, 2, 3].map(n => `<option value="${n}" ${cfg.rounds === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    box.appendChild(rounds);
  },

  readDelibSettings() {
    const box = document.getElementById('delibSettings');
    if (!box) return this.settings.deliberation;
    const roles = {}, enabled = {};
    box.querySelectorAll('.delib-row').forEach(row => {
      roles[row.dataset.role] = row.querySelector('[data-d=provider]').value;
      const en = row.querySelector('[data-d=enabled]');
      enabled[row.dataset.role] = en ? en.checked : true;
    });
    const r = document.getElementById('delibRounds');
    return { roles, enabled, rounds: r ? parseInt(r.value, 10) : 2 };
  },

  renderAiSettings() {
    this.renderProviderList();
    this.renderDelibSettings();
    this.renderTranslatorSettings();
    if (typeof Workflow !== 'undefined') Workflow.renderSettings(document.getElementById('agentToolsSettings'));
    const agentList = document.getElementById('agentSettingsList');
    if (agentList) {
      agentList.innerHTML = '';
      agentList.classList.add('hidden');
    }

    this.renderCustomSkillBuilder();
    this.renderCustomSkillList();

    const skillList = document.getElementById('skillList');
    skillList.innerHTML = '';
    const hiddenBuiltins = this.settings.hiddenBuiltinSkills || [];
    /* v1.6.49: legal skills grouped by category, labels in the interface language */
    const lang = I18n.lang === 'en' ? 'en' : 'ar';
    const cats = typeof SKILL_CATEGORIES !== 'undefined' ? SKILL_CATEGORIES : [{ id: undefined, icon: '', label: { ar: '', en: '' } }];
    cats.forEach(cat => {
      const list = Agents.skills().filter(sk => !hiddenBuiltins.includes(sk.id) && (cat.id === undefined || sk.cat === cat.id));
      if (!list.length) return;
      if (cat.id) {
        const h = document.createElement('div');
        h.className = 'skill-cat-head';
        h.innerHTML = `<span class="mono">${cat.icon}</span> ${esc(cat.label[lang])}`;
        skillList.appendChild(h);
      }
      list.forEach(sk => {
      const label = sk.label[lang] || sk.label.en;
      const desc = (sk.desc && (sk.desc[lang] || sk.desc.en)) || '';
      const prompt = typeof skillInstructions === 'function' ? skillInstructions(sk, lang) : (sk.prompt.en || sk.prompt.ar);
      const row = document.createElement('div');
      row.className = 'cmd-item';
      row.dataset.skill = sk.id;
      row.innerHTML = `
        <span class="cmd-icon mono">${esc(sk.icon)}</span>
        <div class="cmd-main">
          <div class="cmd-name">@ ${esc(label)}</div>
          <div class="cmd-desc">${esc(desc)}</div>
        </div>
        <button class="ghost-btn cmd-run">${I18n.t('run')}</button>
        <button class="ghost-btn skill-edit" title="${esc(I18n.t('editSkill'))}">\u270e</button>
        <button class="ghost-btn skill-hide" title="${esc(I18n.t('hideSkill'))}">\u2715</button>`;
      row.querySelector('.cmd-run').onclick = () => {
        Agents.open(sk.agent);
        const full = Agents.skillById(sk.id);
        if (full) Agents.pickSkill(full);
      };
      if (sk.special) row.querySelector('.skill-edit').classList.add('hidden');
      row.querySelector('.skill-edit').onclick = () => {
        this._editingSkillId = null;
        this.fillSkillBuilder({
          name: label,
          agent: sk.agent,
          model: '',
          description: desc,
          instructions: prompt
        });
        this.toast(I18n.t('editSkill') + ' \u2014 ' + I18n.t('skillUpdate'));
      };
      row.querySelector('.skill-hide').onclick = async () => {
        this.settings.hiddenBuiltinSkills = (this.settings.hiddenBuiltinSkills || []).concat([sk.id]);
        await window.daaix.settingsSet({ hiddenBuiltinSkills: this.settings.hiddenBuiltinSkills });
        this.renderAiSettings();
      };
      skillList.appendChild(row);
      });
    });

    /* v1.6.31: OCR engine lives with the agents — settings here, not inside the tool body */
    const oldOcr = document.getElementById('ocrSettingsSec');
    if (oldOcr) oldOcr.remove(); /* v1.6.51: re-rendering (e.g. a language switch) replaces it instead of adding a copy */
    const ocrSec = document.createElement('div');
    ocrSec.className = 'cmd-item';
    ocrSec.id = 'ocrSettingsSec';
    const curOcrId = this.settings.ocrAgentId || '';
    const ocrAgentOpts = Agents.list().map(a => `<option value="agent:${esc(a.id)}"${curOcrId === ('agent:' + a.id) ? ' selected' : ''}>${esc(a.icon + ' ' + ((I18n.lang === 'ar') ? a.label.ar : a.label.en))}</option>`).join('');
    const ocrSkillOpts = Agents.allSkills().filter(sk => sk.model).map(sk => `<option value="sk:${esc(sk.id)}"${curOcrId === ('sk:' + sk.id) ? ' selected' : ''}>\u2728 ${esc(sk.name)} \u2014 ${esc(sk.model)}</option>`).join('');
    ocrSec.innerHTML = `
      <div class="cmd-main" style="flex:1">
        <div class="cmd-name">\ud83d\udcf7 ${esc(I18n.t('toolOcr'))} \u2014 ${esc(I18n.t('ocrAgent'))}</div>
        <select id="ocrAgent" style="width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:8px 10px;outline:none;margin-top:4px">
          <option value=""${curOcrId ? '' : ' selected'}>\u2014 ${esc(I18n.t('ocrAgentGeneric'))}</option>
          ${ocrAgentOpts}${ocrSkillOpts}
        </select>
        <input id="ocrModel" placeholder="gpt-4o / gemini / qwen-vl\u2026" value="${esc(this.settings.ocrModel || '')}" style="width:100%;background:var(--bg3);border:1px solid var(--border);border-radius:8px;padding:8px 10px;outline:none;margin-top:8px" />
        <div id="ocrAgentInfo" class="cmd-desc" style="margin-top:6px">${esc(I18n.t('ocrAgentInfo'))}</div>
      </div>`;
    ocrSec.querySelector('#ocrAgent').onchange = async (e) => {
      const v = e.target.value;
      this.settings.ocrAgentId = v;
      await window.daaix.settingsSet({ ocrAgentId: v });
      const info = ocrSec.querySelector('#ocrAgentInfo');
      const mdl = ocrSec.querySelector('#ocrModel');
      if (v.indexOf('sk:') === 0) {
        const sk = Agents.skillById(v.slice(3));
        if (sk && sk.model && mdl.value !== sk.model) {
          mdl.value = sk.model;
          this.settings.ocrModel = sk.model;
          await window.daaix.settingsSet({ ocrModel: sk.model });
        }
        info.textContent = sk ? (sk.name + ' \u2014 ' + sk.model) : '';
      } else if (v.indexOf('agent:') === 0) {
        const a = Agents.list().find(x => x.id === v.slice(6));
        info.textContent = a ? (((I18n.lang === 'ar') ? a.label.ar : a.label.en) + ' \u2014 ' + (this.settings.ocrModel || ((window.daaixSettings || {}).llm || {}).model || '')) : '';
      } else {
        info.textContent = I18n.t('ocrAgentInfo');
      }
    };
    ocrSec.querySelector('#ocrModel').onchange = async (e) => {
      const v = e.target.value.trim();
      this.settings.ocrModel = v;
      await window.daaix.settingsSet({ ocrModel: v });
    };
    skillList.parentNode.insertBefore(ocrSec, skillList.nextSibling);

    const memList = document.getElementById('memoryList');
    if (memList) {
      memList.innerHTML = '';
      const mem = Agents.assistantMemory();
      /* v1.6.25: memory switches + max-recent control (10-50) */
      const ctl = document.createElement('div');
      ctl.className = 'mem-ctl';
      ctl.innerHTML = `
        <label class="switch"><input type="checkbox" id="memRecentOn" ${mem.recent ? 'checked' : ''} /><span class="sl"></span></label>
        <span class="mem-ctl-label">${esc(I18n.t('memRecent'))}</span>
        <label class="switch"><input type="checkbox" id="memSavedOn" ${mem.saved ? 'checked' : ''} /><span class="sl"></span></label>
        <span class="mem-ctl-label">${esc(I18n.t('memSavedList'))}</span>
        <input type="number" id="memMaxRecent" min="10" max="50" value="${mem.maxRecent || 30}" title="${esc(I18n.t('memMaxRecent'))}" />`;
      ctl.querySelector('#memRecentOn').onchange = async (e) => {
        mem.recent = e.target.checked;
        await window.daaix.settingsSet({ assistantMemory: mem });
      };
      ctl.querySelector('#memSavedOn').onchange = async (e) => {
        mem.saved = e.target.checked;
        await window.daaix.settingsSet({ assistantMemory: mem });
      };
      ctl.querySelector('#memMaxRecent').onchange = async (e) => {
        const v = Math.max(10, Math.min(50, parseInt(e.target.value, 10) || 30));
        e.target.value = v;
        mem.maxRecent = v;
        await window.daaix.settingsSet({ assistantMemory: mem });
      };
      memList.appendChild(ctl);
      const sec = (title, arr, key) => {
        if (!arr || !arr.length) return;
        const h = document.createElement('div');
        h.className = 'cmd-name';
        h.style.padding = '8px 2px 2px';
        h.textContent = title;
        memList.appendChild(h);
        arr.forEach(r => {
          const row = document.createElement('div');
          row.className = 'cmd-item';
          row.innerHTML = `<div class="cmd-main"><div class="cmd-name">${esc(r.title || '')}</div><div class="cmd-desc">${esc(r.summary || r.text || '')}</div></div>`;
          const del = document.createElement('button');
          del.className = 'ghost-btn';
          del.textContent = I18n.t('memDelete');
          del.onclick = async () => {
            const m = Agents.assistantMemory();
            m[key] = (m[key] || []).filter(x => x !== r);
            await window.daaix.settingsSet({ assistantMemory: m });
            this.renderAiSettings();
          };
          row.appendChild(del);
          memList.appendChild(row);
        });
      };
      sec(I18n.t('memRecent'), mem.recentList, 'recentList');
      sec(I18n.t('memSavedList'), mem.savedList, 'savedList');
      if (!memList.children.length) memList.innerHTML = `<p class="hint">\u2014</p>`;
    }
  },

  fillSkillBuilder(sk) {
    const wrap = document.getElementById('customSkillBuilder');
    if (!wrap) return;
    wrap.querySelector('#skillNameInput').value = sk.name || '';
    if (sk.agent) wrap.querySelector('#skillAgentSelect').value = sk.agent;
    wrap.querySelector('#skillModelInput').value = sk.model || '';
    wrap.querySelector('#skillDescInput').value = sk.description || '';
    wrap.querySelector('#skillInstrInput').value = sk.instructions || '';
    wrap.querySelector('#skillAutoInput').value = sk.automation || '';
    const btn = wrap.querySelector('#btnAddSkill');
    if (btn) btn.textContent = this._editingSkillId ? I18n.t('skillUpdate') : I18n.t('addSkill');
  },

  renderCustomSkillBuilder() {
    const wrap = document.getElementById('customSkillBuilder');
    if (!wrap) return;
    const agentOpts = Agents.list().map(a => `<option value="${esc(a.id)}">${esc(a.label.en || a.label.ar)}</option>`).join('');
    wrap.innerHTML = `
      <div class="skill-builder">
        <input id="skillNameInput" type="text" placeholder="${esc(I18n.t('skillName'))}" />
        <select id="skillAgentSelect">${agentOpts}</select>
        <input id="skillModelInput" type="text" list="modelPresets" placeholder="${esc(I18n.t('skillModel'))}" />
        <input id="skillDescInput" type="text" placeholder="${esc(I18n.t('skillDescription'))}" />
        <input id="skillInstrInput" type="text" placeholder="${esc(I18n.t('skillInstructions'))}" />
        <input id="skillAutoInput" type="text" placeholder="${esc(I18n.t('skillAutomation'))}" />
        <button id="btnAddSkill" class="ghost-btn">${I18n.t('addSkill')}</button>
        <button id="btnImportSkill" class="ghost-btn">${I18n.t('importSkill')}</button>
      </div>`;
    wrap.querySelector('#btnAddSkill').onclick = async () => {
      const name = wrap.querySelector('#skillNameInput').value.trim();
      if (!name) { this.toast(I18n.t('skillName')); return; }
      const vals = {
        name,
        agent: wrap.querySelector('#skillAgentSelect').value,
        model: wrap.querySelector('#skillModelInput').value.trim(),
        description: wrap.querySelector('#skillDescInput').value.trim(),
        instructions: wrap.querySelector('#skillInstrInput').value.trim(),
        automation: wrap.querySelector('#skillAutoInput').value.trim()
      };
      this.settings.customSkills = this.settings.customSkills || [];
      if (this._editingSkillId) {
        const i = this.settings.customSkills.findIndex(x => x.id === this._editingSkillId);
        if (i >= 0) this.settings.customSkills[i] = Object.assign({ id: this._editingSkillId }, vals);
        else this.settings.customSkills.push(Object.assign({ id: 'skill-' + Date.now() }, vals));
        this._editingSkillId = null;
      } else {
        this.settings.customSkills.push(Object.assign({ id: 'skill-' + Date.now() }, vals));
      }
      await window.daaix.settingsSet({ customSkills: this.settings.customSkills });
      this.renderAiSettings();
      this.toast(I18n.t('addSkill') + ' \u2713');
    };
    wrap.querySelector('#btnImportSkill').onclick = async () => {
      const res = await window.daaix.skillImport();
      if (!res || !res.ok) return;
      const sk = Agents.skillFromMarkdown(res.markdown);
      if (!sk.name) { this.toast(I18n.t('skillBadFile')); return; }
      this.settings.customSkills = this.settings.customSkills || [];
      this.settings.customSkills.push({
        id: 'skill-' + Date.now(),
        name: sk.name,
        agent: wrap.querySelector('#skillAgentSelect').value,
        model: wrap.querySelector('#skillModelInput').value.trim(),
        description: sk.description,
        instructions: sk.instructions
      });
      await window.daaix.settingsSet({ customSkills: this.settings.customSkills });
      this.renderAiSettings();
      this.toast(I18n.t('skillImported') + ' \u2713');
    };
  },

  renderCustomSkillList() {
    const list = document.getElementById('customSkillList');
    if (!list) return;
    list.innerHTML = '';
    (this.settings.customSkills || []).forEach(sk => {
      const agent = Agents.get(sk.agent);
      const row = document.createElement('div');
      row.className = 'cmd-item';
      row.innerHTML = `
        <span class="cmd-icon">✨</span>
        <div class="cmd-main">
          <div class="cmd-name">@ ${esc(sk.name)}</div>
          <div class="cmd-desc">${esc((agent && agent.label.en) || '')}${sk.model ? ' · ' + esc(sk.model) : ''}${sk.description ? ' · ' + esc(sk.description) : ''}</div>
        </div>
        <button class="ghost-btn skill-edit" title="${esc(I18n.t('editSkill'))}">✎</button>
        <button class="ghost-btn skill-export" title="${esc(I18n.t('exportSkill'))}">⤵</button>
        <button class="ghost-btn skill-del">✕</button>`;
      row.querySelector('.skill-edit').onclick = () => {
        this._editingSkillId = sk.id;
        this.fillSkillBuilder(sk);
        this.toast(I18n.t('skillUpdate'));
      };
      row.querySelector('.skill-export').onclick = async () => {
        const r = await window.daaix.skillExport(sk.name, Agents.skillToMarkdown(sk));
        if (r && r.ok) this.toast(I18n.t('skillExported') + ' ✓');
      };
      row.querySelector('.skill-del').onclick = async () => {
        this.settings.customSkills = (this.settings.customSkills || []).filter(x => x.id !== sk.id);
        await window.daaix.settingsSet({ customSkills: this.settings.customSkills });
        this.renderAiSettings();
      };
      list.appendChild(row);
    });
  },

  fillSettings() {
    document.getElementById('setLang').value = I18n.lang;
    document.getElementById('setTheme').value = this.settings.theme || 'dark';
    document.getElementById('setFontFam').value = this.settings.fontFam || '';
    document.getElementById('setFontSize').value = parseInt(this.settings.fontSize, 10) || 16;
    document.getElementById('setFontColor').value = this.settings.fontColor || '#e6edf7';
    this.fillReadingStyle();
    this.fillTypography();
    document.getElementById('setUpdateUrl').value = this.settings.updateUrl || '';
    const llm = this.settings.llm || {};
    document.getElementById('setLlmUrl').value = llm.baseUrl || '';
    document.getElementById('setLlmKey').value = '';
    document.getElementById('setLlmKey').placeholder = llm.hasKey ? I18n.t('keySaved') : '';
    document.getElementById('setLlmModel').value = llm.model || '';
    this.renderProviderList();
    this.renderDelibSettings();
    this.renderConnectors();
  },

  renderConnectors() {
    const list = document.getElementById('connectorList');
    list.innerHTML = '';
    const connectors = this.settings.connectors || [];
    if (!connectors.length) {
      list.innerHTML = `<p class="hint">—</p>`;
      return;
    }
    connectors.forEach((c, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'connector-wrap';
      const row = document.createElement('div');
      row.className = 'connector-row';
      row.innerHTML = `
        <input type="text" data-c="name" placeholder="${I18n.t('connectorName')}" value="${esc(c.name || '')}" />
        <input type="url" data-c="url" placeholder="${I18n.t('connectorUrl')}" value="${esc(c.url || '')}" />
        <input type="number" data-c="interval" min="5" step="5" title="${I18n.t('connInterval')}" value="${Math.max(5, parseInt(c.interval, 10) || 30)}" />
        <input type="password" data-c="apiKey" placeholder="${I18n.t('apiKey')}" value="${esc(c.apiKey || '')}" autocomplete="off" />
        <label class="check-item"><input type="checkbox" data-c="enabled" ${c.enabled !== false ? 'checked' : ''} /></label>
        <button class="ghost-btn conn-check" title="${I18n.t('connCheckNow')}">⟳ ${I18n.t('connCheckNow')}</button>
        <button class="danger conn-del">✕</button>`;
      row.querySelector('.conn-del').onclick = () => {
        this.settings.connectors.splice(idx, 1);
        this.renderConnectors();
      };
      row.querySelector('.conn-check').onclick = () => this.checkConnector(idx);
      wrap.appendChild(row);
      /* v1.6.31: watched items found on the page, newest first */
      const itemsBox = document.createElement('div');
      itemsBox.className = 'conn-items';
      const items = (c.items || []).slice().sort((a, b) => String(b.foundAt || '').localeCompare(String(a.foundAt || '')));
      if (items.length) {
        items.slice(0, 50).forEach(it => {
          const li = document.createElement('div');
          li.className = 'conn-item';
          const d = it.foundAt ? new Date(it.foundAt) : null;
          li.innerHTML = `<span class="conn-item-title" title="${esc(it.title || '')}">${esc(it.title || '')}</span>` +
            `<span class="conn-item-date">${d ? d.toLocaleDateString() : ''}</span>`;
          li.title = it.title || '';
          li.style.cursor = 'pointer';
          li.onclick = () => window.daaix.openExternal(it.link);
          itemsBox.appendChild(li);
        });
      } else {
        itemsBox.innerHTML = `<div class="conn-item conn-empty">${I18n.t('connNoItems')}</div>`;
      }
      wrap.appendChild(itemsBox);
      list.appendChild(wrap);
    });
  },

  readConnectors() {
    const rows = [...document.querySelectorAll('#connectorList .connector-row')];
    const old = this.settings.connectors || [];
    return rows.map((row, i) => {
      const prev = old[i] || {};
      return {
        name: row.querySelector('[data-c=name]').value.trim(),
        url: row.querySelector('[data-c=url]').value.trim(),
        apiKey: row.querySelector('[data-c=apiKey]').value.trim(),
        enabled: row.querySelector('[data-c=enabled]').checked,
        interval: Math.max(5, parseInt(row.querySelector('[data-c=interval]').value, 10) || 30),
        lastCheck: prev.lastCheck || '',
        items: prev.items || []
      };
    }).filter(c => c.url);
  },

  /* ---------- v1.6.31: watched connectors — periodic re-check for new items ---------- */
  async checkConnector(idx) {
    const c = (this.settings.connectors || [])[idx];
    if (!c || !c.url) return Promise.resolve();
    const res = await window.daaix.netGetText(c.url);
    if (!res || !res.ok) {
      this.toast(I18n.t('connCheckNow') + ' ✕ — ' + ((res && res.error) || ''));
      return;
    }
    const items = this.extractPageItems(res.text, c.url);
    const known = new Set((c.items || []).map(x => x.link));
    let added = 0;
    (items || []).forEach(it => {
      if (it.link && !known.has(it.link)) { (c.items = c.items || []).push(it); known.add(it.link); added++; }
    });
    c.items = (c.items || []).slice(-200);
    c.lastCheck = new Date().toISOString();
    this.settings.connectors = this.settings.connectors || [];
    await window.daaix.settingsSet({ connectors: this.settings.connectors });
    this.renderConnectors();
    this.toast(I18n.t('connNewFound') + ': ' + added);
  },

  extractPageItems(html, baseUrl) {
    const out = [];
    const seen = new Set();
    const push = (title, link) => {
      if (seen.has(link) || out.length >= 100) return;
      seen.add(link);
      out.push({ title: String(title || '').slice(0, 140), link, foundAt: new Date().toISOString() });
    };
    let host = '';
    try { host = new URL(baseUrl).host; } catch (_) { return out; }
    try {
      const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
      [...doc.querySelectorAll('a[href]')].forEach(a => {
        const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
        const href = a.getAttribute('href') || '';
        if (text.length < 8 || href.charAt(0) === '#' || /^(mailto|javascript):/i.test(href)) return;
        let abs = '';
        try { abs = new URL(href, baseUrl).href; } catch (_) { return; }
        if (!/^https?:\/\//i.test(abs)) return;
        try { if (new URL(abs).host !== host) return; } catch (_) { return; }
        push(text, abs);
      });
    } catch (_) { /* fall through to regex */ }
    if (!out.length) {
      String(html || '').replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]{5,200}?)<\/a>/gi, (m, href, t) => {
        const text = String(t).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
        if (text.length < 8) return m;
        let abs = '';
        try { abs = new URL(href, baseUrl).href; } catch (_) { return m; }
        if (!/^https?:\/\//i.test(abs)) return m;
        try { if (new URL(abs).host !== host) return m; } catch (_) { return m; }
        push(text, abs);
        return m;
      });
    }
    return out;
  },

  async autoCheckConnectors() {
    if (this._connChecking) return;
    const cs = this.settings.connectors || [];
    const now = Date.now();
    const due = [];
    cs.forEach((c, idx) => {
      if (c.enabled === false || !c.url) return;
      const iv = Math.max(5, parseInt(c.interval, 10) || 30) * 60000;
      const last = c.lastCheck ? (Date.parse(c.lastCheck) || 0) : 0;
      if (now - last >= iv) due.push(idx);
    });
    if (!due.length) return;
    this._connChecking = true;
    try { for (const i of due) await this.checkConnector(i); } finally { this._connChecking = false; }
  },

  showView(name) {
    ['home', 'doc', 'agents', 'tools', 'notes', 'settings'].forEach(v => {
      document.getElementById('view-' + v).classList.toggle('hidden', v !== name);
    });
    if (name === 'settings' && this._settingsDirty !== false) this.renderSettingsLists();
  },

  toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._tt);
    this._tt = setTimeout(() => t.classList.add('hidden'), 2600);
  },

  /* ---------- home ---------- */
  feedView: 'grid',

  applyFeedView() {
    const feed = document.getElementById('updatesFeed');
    const btn = document.getElementById('btnFeedView');
    if (!feed || !btn) return;
    feed.classList.toggle('feed-list', this.feedView === 'list');
    btn.textContent = this.feedView === 'list' ? '\u25a6' : '\u2630';
    btn.title = I18n.t(this.feedView === 'list' ? 'feedGridView' : 'feedListView');
  },

  toggleFeedView() {
    this.feedView = this.feedView === 'list' ? 'grid' : 'list';
    try { localStorage.setItem('daaix-feedView', this.feedView); } catch (e) { /* ignore */ }
    this.applyFeedView();
  },

  renderFeed() {
    const feed = document.getElementById('updatesFeed');
    if (!feed) return;
    feed.innerHTML = '';
    this.applyFeedView();
    /* v1.6.45: updates of the OPENED knowledge base only (all enabled ones when none is chosen) */
    const scope = this.scopeKbIds();
    const kbLabel = document.getElementById('feedKbName');
    if (kbLabel) kbLabel.textContent = this.scopeKbName();
    const items = [];
    KB.index.forEach(e => {
      if (!scope.has(e.kbId)) return;
      (e.doc.versionHistory || []).forEach(v => {
        items.push({
          date: v.date || '',
          change: v.change ? (v.change.ar || v.change.en || '') : '',
          by: v.by || '',
          version: v.version,
          doc: e.doc
        });
      });
    });
    items.sort((a, b) => String(b.date).localeCompare(String(a.date), 'ar'));
    if (!items.length) {
      feed.innerHTML = `<p class="hint feed-empty">${esc(I18n.t('feedEmpty'))}</p>`;
      return;
    }
    items.slice(0, 10).forEach(it => {
      const isNew = (it.doc.versionHistory || []).length === 1 || it.version === 1;
      const card = document.createElement('div');
      card.className = 'feed-item';
      card.innerHTML = `
        <span class="feed-badge ${isNew ? 'new' : 'upd'}">${isNew ? I18n.t('newBadge') : I18n.t('updateBadge')}</span>
        <div class="feed-main">
          <div class="feed-title-doc">${esc(it.doc.title[I18n.lang] || it.doc.title.ar || it.doc.title.en)}</div>
          <div class="feed-meta">${I18n.docTypeName(it.doc.type)} · ${I18n.t('version')} ${it.version} · ${esc(it.date)}${it.by ? ' · ' + esc(it.by) : ''}</div>
          ${it.change ? `<div class="feed-change">${esc(it.change)}</div>` : ''}
        </div>`;
      /* v1.6.42: feed items open inside the current window with history */
      card.onclick = () => this.navInTab({ kind: 'doc', docId: it.doc.id });
      feed.appendChild(card);
    });
  },


  /* ---------- search: textual + semantic modes, detailed result cards ---------- */
  searchMode: 'text',
  ASYNC_SEARCH_DOCS: 800,
  searchCat: 'all',
  searchKb: 'all',

  setSearchMode(mode) {
    this.searchMode = mode;
    const btn = document.getElementById('btnSearchMode');
    if (btn) btn.innerHTML = LENS_SVG;
    document.getElementById('searchModeMenu').classList.add('hidden');
    /* v1.6.44: re-render only when the current page IS the results page */
    const t = this.tabs.find(x => x.id === this.activeTab);
    if (t && t.kind === 'search') {
      const q = document.getElementById('globalSearch').value.trim() || t.query;
      if (q) this.search(q);
    }
  },

  renderSearchModeMenu() {
    const menu = document.getElementById('searchModeMenu');
    menu.innerHTML = '';
    [
      ['text', '\u2315', 'searchTextTitle'],
      ['semantic', '\u2727', 'searchSemanticTitle']
    ].forEach(([m, icon, key]) => {
      const b = document.createElement('button');
      b.className = 'kb-menu-item' + (this.searchMode === m ? ' active-mode' : '');
      b.textContent = `${icon} ${I18n.t(key)}${this.searchMode === m ? ' \u2713' : ''}`;
      b.onclick = () => this.setSearchMode(m);
      menu.appendChild(b);
    });
  },

  search(q) {
    /* v1.6.44: results are a PAGE in the CURRENT window — no popup, no button.
       The topbar content (launcher + updates feed) is hidden while this page is
       active (renderView manages visibility). Back ‹ returns to the updates. */
    const box = document.getElementById('searchResults');
    if (!box) return;
    const query = (q || '').trim();
    if (query !== this._lastQuery) { this.searchCat = 'all'; this._lastQuery = query; }
    box.classList.remove('hidden');
    box.innerHTML = '';
    const active = query.length >= 2;
    if (!active) return;
    /* v1.6.47: search ALL documents of every enabled knowledge base; the results page
       then narrows by knowledge base and by document type, each with its count */
    const enabled = new Set(KB.kbs.filter(k => this.kbIsOn(k.id)).map(k => k.id));
    const scope = { kbIds: enabled };
    /* v1.6.57: the same search (filter chips, knowledge-base switch, back ‹) reuses the
       ranked list instead of searching every document again */
    const key = [this.searchMode, query, [...enabled].sort().join(','), KB._gen || 0].join('\u0001');
    let all;
    if (this._srCache && this._srCache.key === key) all = this._srCache.all;
    else if (this.searchMode !== 'semantic' && KB.index.length > this.ASYNC_SEARCH_DOCS) {
      /* v1.6.58: large knowledge bases are searched in slices — the window stays responsive
         and shows progress; the page renders when the ranked list is ready */
      const token = this._srToken = (this._srToken || 0) + 1;
      box.innerHTML = `<div class="sr-loading"><span class="sr-spin"></span>${esc(I18n.t('srSearching'))} <b id="srProg">0%</b></div>`;
      KB.searchAsync(query, 2000, scope, (d, t) => {
        const el = document.getElementById('srProg');
        if (el) el.textContent = Math.min(99, Math.round(d / (t || 1) * 100)) + '%';
      }).then(res => {
        if (token !== this._srToken) return;
        this._srCache = { key, all: res };
        this.search(query);
      });
      return;
    } else all = this.searchMode === 'semantic' ? KB.searchSemantic(query, 2000, scope) : KB.search(query, 2000, scope);
    this._srToken = (this._srToken || 0) + 1;
    this._srCache = { key, all };
    this._srTotal = (all && all.total != null) ? all.total : all.length;
    if (!this.searchKb || (this.searchKb !== 'all' && !all.some(r => r.doc.kbId === this.searchKb))) this.searchKb = 'all';
    const inKb = this.searchKb === 'all' ? all : all.filter(r => r.doc.kbId === this.searchKb);
    const results = this.searchCat === 'all' ? inKb : inKb.filter(r => r.doc.type === this.searchCat);
    this._srFull = results;
    this._srQT = query.split(/\s+/);

    const kbName = this.searchKb === 'all' ? I18n.t('allKbs')
      : ((KB.kbs.find(k => k.id === this.searchKb) || {}).name || {})[I18n.lang] || this.searchKb;
    const matchCount = (list) => list.reduce((n, r) => n + (r.matches || 1), 0);

    const head = document.createElement('div');
    head.className = 'sr-head';
    /* v1.6.46: type filters list only the types found for this search, with counts —
       imported Markdown documents (type note) included — instead of 7 fixed chips */
    const order = ['law', 'regulation', 'decision', 'agreement', 'ruling', 'principle', 'circular', 'note'];
    const counts = {};
    inKb.forEach(r => { const t = r.doc.type || 'note'; counts[t] = (counts[t] || 0) + 1; });
    if (this.searchCat !== 'all' && !counts[this.searchCat]) this.searchCat = 'all';
    const cats = [['all', I18n.t('catAll'), inKb.length]]
      .concat(order.filter(t => counts[t]).map(t => [t, I18n.docTypeNamePl(t), counts[t]]));
    const kbCounts = new Map();
    all.forEach(r => kbCounts.set(r.doc.kbId, (kbCounts.get(r.doc.kbId) || 0) + 1));
    const kbChips = kbCounts.size > 1 ? [['all', I18n.t('allKbs'), all.length]].concat(
      KB.kbs.filter(k => kbCounts.has(k.id)).map(k => [k.id, k.name[I18n.lang] || k.name.ar || k.id, kbCounts.get(k.id)])) : [];
    head.innerHTML = `
      <div class="sr-query">${esc(I18n.t('searchLabel'))}: «${esc(query)}»</div>
      <div class="sr-kbname">\ud83d\udcda ${esc(kbName)}</div>
      ${kbChips.length ? `<div class="sr-cats sr-kbs">${kbChips.map(([id, label, n]) =>
        `<button class="sr-cat sr-kb ${this.searchKb === id ? 'active' : ''}" data-kb="${esc(id)}">${esc(label)} <span class="sr-cat-n">${n}</span></button>`).join('')}</div>` : ''}
      <div class="sr-cats">${cats.map(([c, label, n]) =>
        `<button class="sr-cat ${this.searchCat === c ? 'active' : ''}" data-cat="${c}">${esc(label)} <span class="sr-cat-n">${n}</span></button>`).join('')}</div>
      <div class="sr-count">${results.length} ${I18n.t('docsMatched')} \u00b7 ${matchCount(results)} ${I18n.t('matchesFound')}</div>
      <div id="srEnterHint" class="sr-enter-hint hidden">${esc(I18n.t('srEnterHint'))}</div>`;
    head.querySelectorAll('.sr-cat[data-cat]').forEach(b => {
      b.onclick = () => { this.searchCat = b.dataset.cat; this.search(q); };
    });
    head.querySelectorAll('.sr-cat[data-kb]').forEach(b => {
      b.onclick = () => { this.searchKb = b.dataset.kb; this.searchCat = 'all'; this.search(q); };
    });
    box.appendChild(head);

    if (!results.length) {
      /* v1.6.46: append (not innerHTML +=) so the filter chips keep their click handlers */
      const p = document.createElement('p');
      p.className = 'hint';
      p.style.cssText = 'text-align:center;padding:20px';
      p.textContent = I18n.t('noResults');
      box.appendChild(p);
      return;
    }
    this.renderSearchChunk(box, 0);
  },

  /* v1.6.43: paged result rendering — first 40 rows, then «عرض المزيد» */
  renderSearchChunk(box, start) {
    const results = this._srFull || [];
    const page = 40;
    if (start === 0) {
      this._srShown = 0;
      [...box.querySelectorAll('.sr-item, .sr-group')].forEach(x => x.remove());
      const more = box.querySelector('.sr-more');
      if (more) more.remove();
    }
    const from = start === 0 ? 0 : this._srShown;
    const to = Math.min(results.length, from + page);
    if (start === 0) this._srGroup = null;
    /* v1.6.45: the results page is split into title matches, then content matches,
       then partial matches (tiers 1-2 / 3-4 / 5-6 from KB.search) */
    const moreBefore = box.querySelector('.sr-more');
    results.slice(from, to).forEach(r => {
      /* v1.6.56: finer groups — exact title, title containing the text (least added first),
         title with all the words, then content headings, content text, content words, partial */
      const g = r.rank != null
        ? ({ 1: 'srGrpExact', 2: 'srGrpTitlePhrase', 3: 'srGrpTitlePhrase', 4: 'srGrpTitleWords', 5: 'srGrpHeading', 6: 'srGrpBody', 7: 'srGrpBodyWords' })[r.rank] || 'srGroupPartial'
        : (r.tier == null ? null : (r.tier <= 2 ? 'srGroupTitle' : r.tier <= 4 ? 'srGroupContent' : 'srGroupPartial'));
      if (g && g !== this._srGroup) {
        this._srGroup = g;
        const h = document.createElement('div');
        h.className = 'sr-group';
        const cnt = results.filter(x => (x.rank != null
          ? (({ 1: 'srGrpExact', 2: 'srGrpTitlePhrase', 3: 'srGrpTitlePhrase', 4: 'srGrpTitleWords', 5: 'srGrpHeading', 6: 'srGrpBody', 7: 'srGrpBodyWords' })[x.rank] || 'srGroupPartial')
          : null) === g).length;
        h.innerHTML = `${esc(I18n.t(g))}${r.rank != null ? ` <span class="sr-group-n">${cnt}</span>` : ''}`;
        box.insertBefore(h, moreBefore);
      }
      box.insertBefore(this.buildSearchItem(r), moreBefore);
    });
    this._srShown = to;
    let moreBtn = box.querySelector('.sr-more');
    if (to < results.length) {
      if (!moreBtn) {
        moreBtn = document.createElement('button');
        moreBtn.className = 'sr-more';
        moreBtn.onclick = (e) => { e.preventDefault(); this.renderSearchChunk(box, 1); };
        box.appendChild(moreBtn);
      }
      moreBtn.textContent = `${I18n.t('showMore')} (${results.length - to})`;
    } else if (moreBtn) moreBtn.remove();
  },

  buildSearchItem(r) {
    const doc = r.doc;
    const title = doc.title[I18n.lang] || doc.title.ar || doc.title.en;
    const titleHtml = r.titleHtml || esc(title);
    const issueTool = doc.issueTool
      ? (doc.issueTool.tool || doc.issueTool.ar || doc.issueTool)
      : (doc.issuer ? (doc.issuer[I18n.lang] || doc.issuer.ar || doc.issuer.en) : '\u2014');
    const item = document.createElement('div');
    item.className = 'sr-item';
    item.innerHTML = `
      <div class="sr-top"><div class="t">${titleHtml}</div><span class="chip type t-${doc.type}">${I18n.docTypeName(doc.type)}</span>${r.articleNum ? `<span class="chip art">${esc(I18n.t('articleChip'))} ${esc(r.articleNum)}</span>` : ''}${r.matches ? `<span class="chip sr-hits" title="${esc(I18n.t('matchesFound'))}">${r.matches} ${esc(I18n.t('matchesFound'))}</span>` : ''}</div>
      ${r.excerptHtml ? `<div class="sr-snippet">${r.excerptHtml}</div>` : (r.snippet ? `<div class="sr-snippet">${esc(r.snippet)}</div>` : '')}
      <a class="sr-open" href="#">${I18n.t('viewDetails')} \u2190</a>
      <div class="sr-props">
        <div><span>${I18n.t('docType')}:</span> ${I18n.docTypeName(doc.type)}</div>
        <div><span>${I18n.t('issueTool')}:</span> ${esc(issueTool)}</div>
        <div><span>${I18n.t('docNumber')}:</span> ${esc(doc.issueTool ? doc.issueTool.number : (doc.number || '\u2014'))}</div>
        <div><span>${I18n.t('issueToolDate')}:</span> ${esc(doc.issueTool ? doc.issueTool.date : (doc.date || '\u2014'))}</div>
        <div><span>${I18n.t('legislativeStatus')}:</span> ${I18n.t('status_' + (doc.status || 'in_force'))}</div>
        <div><span>${I18n.t('kbLabel')}:</span> ${esc(((KB.kbs.find(k => k.id === doc.kbId) || {}).name || {})[I18n.lang] || ((KB.kbs.find(k => k.id === doc.kbId) || {}).name || {}).ar || '\u2014')}</div>
      </div>`;
    const open = () => {
      document.getElementById('globalSearch').value = '';
      this._lastQuery = '';
      /* v1.6.44: pick a result -> the document opens in the SAME page (back ‹
         returns to the results list, then to what was there before). */
      this.navInTab({ kind: 'doc', docId: doc.id });
      if (r.articleNum) setTimeout(() => this.scrollToArticle(r.articleNum), 80);
    };
    item.querySelector('.sr-open').onclick = (e) => { e.preventDefault(); open(); };
    item.onclick = (e) => { if (e.target.tagName !== 'A') open(); };
    return item;
  },

  /* ---------- document reader (tabbed: TOC | center tabs | right tabs) ---------- */
  bindReaderTabs() {
    document.querySelectorAll('#centerTabs .ctab').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('#centerTabs .ctab').forEach(b => b.classList.toggle('active', b === btn));
        ['props', 'original', 'pub'].forEach(t =>
          document.getElementById('pane' + t.charAt(0).toUpperCase() + t.slice(1)).classList.toggle('hidden', t !== btn.dataset.tab));
        this.fillPane(btn.dataset.tab);
      };
    });
    document.querySelectorAll('#rightTabs .rtab').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('#rightTabs .rtab').forEach(b => b.classList.toggle('active', b === btn));
        ['amend', 'rulings', 'relations', 'chat'].forEach(t =>
          document.getElementById('rpane' + t.charAt(0).toUpperCase() + t.slice(1)).classList.toggle('hidden', t !== btn.dataset.tab));
        this.fillPane(btn.dataset.tab);
        if (btn.dataset.tab !== 'chat' && document.body.classList.contains('chat-expanded')) {
          document.body.classList.remove('chat-expanded'); this.applyColumnWidths();
          const ex = document.getElementById('docChatExpand');
          if (ex) ex.textContent = '\u2922';
        }
      };
    });
    document.querySelectorAll('.sub-tabs .stab').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('.sub-tabs .stab').forEach(b => b.classList.toggle('active', b === btn));
        document.getElementById('rpVersions').classList.toggle('hidden', btn.dataset.sub !== 'versions');
        document.getElementById('rpAmends').classList.toggle('hidden', btn.dataset.sub !== 'amends');
      };
    });
    document.getElementById('btnTocToggle').onclick = () => {
      const toc = document.getElementById('docToc');
      const hidden = toc.classList.toggle('collapsed');
      /* v1.6.45: the index column's hide/show state is remembered like the right column's */
      this.settings.tocHidden = hidden;
      window.daaix.settingsSet({ tocHidden: hidden });
      document.getElementById('btnTocToggle').textContent = hidden ? '❯' : '❮';
    };
    /* v1.6.36: resizable TOC / props columns + props collapse toggle */
    this.bindResizeCol(document.getElementById('tocSplit'), document.getElementById('docToc'), 180, 420, 1, 'tocW');
    this.bindResizeCol(document.getElementById('propsSplit'), document.getElementById('docProps'), 240, 480, -1, 'propsW');
    document.getElementById('btnPropsToggle').onclick = () => {
      const props = document.getElementById('docProps');
      const collapsed = props.classList.toggle('collapsed');
      this.settings.propsCollapsed = collapsed;
      window.daaix.settingsSet({ propsCollapsed: collapsed });
      document.getElementById('btnPropsToggle').textContent = collapsed ? '❮' : '❯';
    };
    this.applyColumnWidths();
    document.getElementById('docChatSend').onclick = () => this.sendDocChat();
    document.getElementById('docChatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.sendDocChat(); }
    });
    document.getElementById('docChatInput').addEventListener('input', (e) => {
      document.getElementById('docChatSend').classList.toggle('ready', !!e.target.value.trim());
    });
  },

  async sendDocChat() {
    const input = document.getElementById('docChatInput');
    const q = input.value.trim();
    if (!q || !this.currentDocId) return;
    input.value = '';
    const log = document.getElementById('docChatLog');
    const qEl = document.createElement('div');
    qEl.className = 'chat-q';
    qEl.textContent = q;
    log.appendChild(qEl);
    const ids = Retrieval.scopeDocIds(this.currentDocId, 1) || new Set();
    (this.docChatScope || []).forEach(c => {
      if (c.type === 'doc') ids.add(c.id);
      else {
        const kb = KB.kbs.find(k => k.id === c.id);
        (kb.documents || []).forEach(d => ids.add(d.id));
      }
    });
    /* v1.6.48: "/مداولة <issue>" here too — the open document and the chips are searched first */
    if (typeof Deliberation !== 'undefined' && Deliberation.isCommand(q)) {
      Agents.stopRequested = false;
      const r = await Deliberation.run(q, log, { scopeIds: ids });
      const box = log.lastElementChild;
      if (box && r && r.markdown && box.classList.contains('delib')) {
        const save = document.createElement('button');
        save.className = 'act-icon mono';
        save.title = I18n.t('importToNotes');
        save.textContent = '\u2935';
        save.onclick = async () => { await window.daaix.notesSave({ id: 'deliberation-' + Date.now(), markdown: r.markdown }); this.toast(I18n.t('noteSaved') + ' \u2713'); };
        const acts = document.createElement('div');
        acts.className = 'answer-actions';
        acts.appendChild(save);
        box.appendChild(acts);
      }
      log.scrollTop = log.scrollHeight;
      return;
    }
    const res = await Chat.answer(q, { scopeDocIds: ids });
    const aEl = document.createElement('div');
    aEl.className = 'chat-a';
    if (!res.passages || !res.passages.length) {
      aEl.appendChild(renderMarkdown(`> [!WARNING]\n> ${res.answer}`));
    } else if (typeof AIQ !== 'undefined') {
      /* v1.6.54: organised answer + verified sources at the end */
      const fin = AIQ.finalize(res.answer, res.passages);
      aEl.appendChild(renderMarkdown(fin.body));
      Agents.wireCites(aEl, res.passages);
      if (fin.list.items.length) aEl.appendChild(AIQ.renderSources(fin.list));
      if (typeof Records !== 'undefined') Records.add({ kind: 'chat', title: q, question: q, markdown: fin.md, agent: 'reader-chat', provider: res.mode, sources: res.passages.map(p => ({ docId: p.docId, docTitle: p.docTitle, articleNum: p.articleNum || '' })) });
    } else {
      aEl.appendChild(renderMarkdown(res.answer));
      Agents.wireCites(aEl, res.passages);
    }
    log.appendChild(aEl);
    log.scrollTop = log.scrollHeight;
  },

  /* ---------- browser-style tabs ---------- */
  tabs: [{ id: 'home', kind: 'home' }],
  activeTab: 'home',
  _tabSeq: 0,
  docChatScope: [],

  tabLabel(t) {
    if (t.kind === 'home') return I18n.t('home');
    if (t.kind === 'search') return `${I18n.t('searchLabel')} — ${t.query || ''}`.slice(0, 28);
    if (t.kind === 'doc') {
      const d = KB.get(t.docId);
      return d ? (d.title[I18n.lang] || d.title.ar || d.title.en) : '\u2014';
    }
    if (t.kind === 'agents') return I18n.t('aiAssistantName');
    if (t.kind === 'tools') {
      const tl = Tools.list().find(x => x.id === t.toolId);
      return tl ? tl.label : I18n.t('tools');
    }
    if (t.kind === 'notes') return I18n.t('notes');
    return I18n.t('settings');
  },

  openTab(t, opts) {
    if (!(opts && opts.forceNew)) {
      const existing = this.tabs.find(x => x.kind === t.kind && x.docId === t.docId && x.toolId === t.toolId);
      if (existing) return this.activateTab(existing.id);
    }
    if (this.tabs.length >= 10) { this.toast(I18n.t('tabsMax')); return; }
    t.id = 'tab-' + (++this._tabSeq);
    t.hist = [{ kind: t.kind, docId: t.docId, toolId: t.toolId }];
    t.hIdx = 0;
    this.tabs.push(t);
    this.activateTab(t.id);
  },

  /* v1.6.42: shared "go home" — open home view like any page, honoring history */
  goHome() {
    const cur = this.tabs.find(x => x.id === this.activeTab);
    const homeTab = this.tabs.find(x => x.kind === 'home');
    if (homeTab) return this.activateTab(homeTab.id);
    if (cur) this.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
    else this.openTab({ kind: 'home' });
  },

  closeTab(id) {
    const homeTab = this.tabs.find(x => x.id === id);
    if (homeTab && id === 'home' && homeTab.kind === 'home') return;
    const idx = this.tabs.findIndex(x => x.id === id);
    if (idx < 0) return;
    this.tabs.splice(idx, 1);
    if (this.activeTab === id) this.activateTab(this.tabs[Math.min(idx, this.tabs.length - 1)].id);
    else this.renderTabBar();
  },

  activateTab(id) {
    const t = this.tabs.find(x => x.id === id);
    if (!t) return;
    this.activeTab = id;
    this.renderTabBar();
    this.renderView(t);
  },

  renderView(t) {
    if (t.kind === 'home') {
      this.showView('home');
      /* v1.6.45: the home page is the updates feed of the opened knowledge base only */
      this.renderFeed();
      const feed = document.getElementById('updatesFeed');
      if (feed) feed.classList.remove('hidden');
      const fh = document.getElementById('feedHead');
      if (fh) fh.classList.remove('hidden');
      const box = document.getElementById('searchResults');
      if (box) box.classList.add('hidden');
    }
    else if (t.kind === 'search') {
      /* v1.6.44: the results page REPLACES the updates feed in this window */
      this.showView('home');
      const feed = document.getElementById('updatesFeed');
      if (feed) feed.classList.add('hidden');
      const fh = document.getElementById('feedHead');
      if (fh) fh.classList.add('hidden');
      this.search(t.query);
    }
    else if (t.kind === 'doc') this.renderDocument(t.docId);
    else if (t.kind === 'agents') { this.showView('agents'); Agents.render(); }
    else if (t.kind === 'tools') { this.showView('tools'); Tools.active = t.toolId; Tools.renderMenu(); Tools.render(t.toolId); }
    else if (t.kind === 'notes') { this.showView('notes'); Notes.refresh(); }
    else if (t.kind === 'settings') this.showView('settings');
  },

  navInTab(view) {
    const t = this.tabs.find(x => x.id === this.activeTab);
    /* v1.6.42: every page — including home — navigates in place with history,
       so the back button ‹ always returns to the previous page (Obsidian-style). */
    if (!t) {
      if (view.kind === 'doc') this.openDocument(view.docId);
      return;
    }
    const cur = (t.hist && t.hist[t.hIdx]) || { kind: t.kind, docId: t.docId, toolId: t.toolId, query: t.query };
    if (t.hIdx === undefined) t.hIdx = 0;
    if (!t.hist) { t.hist = [cur]; t.hIdx = 0; }
    if (cur.kind === view.kind && cur.docId === view.docId && cur.toolId === view.toolId && cur.query === view.query) {
      this.renderView(t);
      if (view.kind === 'doc' && view.article) this.scrollToArticle(view.article);
      return;
    }
    if (!t.hist.length) { t.hist = [cur]; t.hIdx = 0; }
    t.hist = t.hist.slice(0, t.hIdx + 1);
    t.hist.push({ kind: view.kind, docId: view.docId, toolId: view.toolId, query: view.query });
    t.hIdx = t.hist.length - 1;
    t.kind = view.kind; t.docId = view.docId; t.toolId = view.toolId; t.query = view.query;
    this.renderTabBar();
    this.renderView(t);
    if (view.kind === 'doc' && view.article) this.scrollToArticle(view.article);
  },

  scrollToArticle(articleNum) {
    const bodyEl = document.getElementById('docBody');
    if (!bodyEl || !articleNum) return;
    const target = String(articleNum);
    const cards = [...bodyEl.querySelectorAll('.article-card')];
    const card = cards.find(c => {
      const n = c.querySelector('.anum');
      return n && n.textContent.trim().startsWith(target);
    }) || cards.find(c => (c.textContent || '').includes(target));
    /* v1.6.46: Markdown documents have no article cards — a citation points to the
       heading of its section (e.g. «المادة الخامسة والثمانون») */
    const norm = (x) => KB.tokenize(x).join(' ');
    const heading = card ? null : [...bodyEl.querySelectorAll('h1, h2, h3, h4, h5, h6')]
      .find(h => norm(h.textContent) === norm(target)) ||
      (card ? null : [...bodyEl.querySelectorAll('h1, h2, h3, h4, h5, h6')].find(h => norm(h.textContent).startsWith(norm(target))));
    const el = card || heading;
    if (el) {
      let p = el.parentElement;
      while (p && p !== bodyEl) { if (p.tagName === 'DETAILS') p.open = true; p = p.parentElement; }
      el.classList.add('article-flash');
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      setTimeout(() => el.classList.remove('article-flash'), 1600);
    }
  },

  renderTabBar() {
    /* v1.6.42: the back/forward bar is ALWAYS visible — even with a single window. */
    const bar = document.getElementById('tabBar');
    if (!bar) return;
    bar.classList.remove('hidden');
    bar.innerHTML = '';
    const t = this.tabs.find(x => x.id === this.activeTab);
    const hist = (t && t.hist) || [];
    const hi = (t && t.hIdx) || 0;
    const prev = document.createElement('button');
    prev.className = 'tab-nav-btn'; prev.textContent = '\u2039'; prev.title = I18n.t('tabPrev');
    prev.disabled = hi <= 0;
    prev.onclick = (e) => { e.stopPropagation(); this.stepTab(-1); };
    const next = document.createElement('button');
    next.className = 'tab-nav-btn'; next.textContent = '\u203a'; next.title = I18n.t('tabNext');
    next.disabled = hi >= hist.length - 1;
    next.onclick = (e) => { e.stopPropagation(); this.stepTab(1); };
    bar.appendChild(prev); bar.appendChild(next);
    this.tabs.forEach(t => {
      const el = document.createElement('div');
      el.className = 'app-tab' + (t.id === this.activeTab ? ' active' : '');
      const span = document.createElement('span');
      span.className = 'tab-title';
      span.textContent = this.tabLabel(t);
      el.appendChild(span);
      if (!(t.id === 'home' && t.kind === 'home')) {
        const x = document.createElement('button');
        x.className = 'tab-close';
        x.textContent = '\u00d7';
        x.onclick = (e) => { e.stopPropagation(); this.closeTab(t.id); };
        el.appendChild(x);
      }
      el.onclick = () => this.activateTab(t.id);
      bar.appendChild(el);
    });
    const wrap = document.createElement('div');
    wrap.className = 'tab-plus-wrap';
    const plus = document.createElement('button');
    plus.className = 'tab-new-btn'; plus.textContent = '+'; plus.title = I18n.t('tabNewWindow');
    plus.onclick = (e) => {
      e.stopPropagation();
      this.openTab({ kind: 'home' }, { forceNew: true });
    };
    wrap.appendChild(plus);
    bar.appendChild(wrap);
  },

  stepTab(dir) {
    const t = this.tabs.find(x => x.id === this.activeTab);
    if (!t) return;
    const hist = t.hist || [];
    const ni = (t.hIdx || 0) + dir;
    if (ni < 0 || ni >= hist.length) return;
    t.hIdx = ni;
    Object.assign(t, hist[ni]);
    this.renderTabBar();
    this.renderView(t);
  },

  openDocument(id, forceNew) {
    this.openTab({ kind: 'doc', docId: id }, forceNew ? { forceNew: true } : undefined);
  },

  /* v1.6.54: [[Title#Section]] — open the document whose title matches, then jump to
     the heading / article whose text matches the section */
  findDocByTitle(title) {
    const n = (s) => KB.normChars ? KB.normChars(String(s || '')).replace(/\s+/g, ' ').trim() : String(s || '').trim();
    const want = n(title);
    if (!want) return null;
    const docs = [];
    (KB.kbs || []).forEach(kb => (kb.documents || []).forEach(d => docs.push(d)));
    const titles = (d) => [d.title && d.title.ar, d.title && d.title.en, typeof d.title === 'string' ? d.title : ''].filter(Boolean).map(n);
    return docs.find(d => titles(d).some(t => t === want)) ||
      docs.find(d => titles(d).some(t => t.startsWith(want) || want.startsWith(t))) ||
      docs.find(d => titles(d).some(t => t.includes(want))) || null;
  },

  openWikiLink(title, section) {
    const doc = this.findDocByTitle(title);
    if (!doc) { this.toast && this.toast(I18n.t('wikiNotFound') + ': ' + title); return; }
    this.openDocument(doc.id);
    if (!section) return;
    const n = (s) => (KB.normChars ? KB.normChars(String(s || '')) : String(s || '')).replace(/\s+/g, ' ').trim();
    const want = n(section);
    setTimeout(() => {
      const body = document.getElementById('docBody');
      if (!body) return;
      const cands = [...body.querySelectorAll('h1,h2,h3,h4,h5,h6,.anum')];
      const el = cands.find(h => n(h.textContent) === want) || cands.find(h => n(h.textContent).includes(want));
      if (!el) return;
      let p = el.closest('details');
      while (p) { p.open = true; p = p.parentElement && p.parentElement.closest('details'); }
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el.classList.add('flash-hit');
      setTimeout(() => el.classList.remove('flash-hit'), 1800);
    }, 120);
  },



  /* v1.6.36: resizable columns (Obsidian-style drag splitters) */
  bindResizeCol(handle, pane, min, max, sign, key) {
    if (!handle || !pane) return;
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const startX = e.clientX, startW = pane.getBoundingClientRect().width;
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('dragging');
      const move = (ev) => {
        let w = Math.round(startW + sign * (ev.clientX - startX));
        w = Math.max(min, Math.min(max, w));
        pane.style.width = w + 'px';
        pane.style.minWidth = w + 'px'; pane.style.maxWidth = w + 'px';
      };
      const up = (ev) => {
        handle.classList.remove('dragging');
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        let w = Math.round(startW + sign * (ev.clientX - startX));
        w = Math.max(min, Math.min(max, w));
        this.settings[key] = w;
        window.daaix.settingsSet({ [key]: w });
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
  },

  applyColumnWidths() {
    const toc = document.getElementById('docToc');
    const props = document.getElementById('docProps');
    if (toc) {
      const w = Math.max(180, Math.min(420, parseInt(this.settings.tocW, 10) || 250));
      toc.style.width = w + 'px'; toc.style.minWidth = w + 'px'; toc.style.maxWidth = w + 'px';
    }
    if (props) {
      const w = Math.max(240, Math.min(480, parseInt(this.settings.propsW, 10) || 255));
      props.style.width = w + 'px'; props.style.minWidth = w + 'px'; props.style.maxWidth = w + 'px';
    }
    if (props) props.classList.toggle('collapsed', this.settings.propsCollapsed === true);
    const tocEl = document.getElementById('docToc');
    if (tocEl) tocEl.classList.toggle('collapsed', this.settings.tocHidden === true);
    const tocBtn = document.getElementById('btnTocToggle');
    if (tocBtn) tocBtn.textContent = this.settings.tocHidden === true ? '\u276f' : '\u276e';
    const btn = document.getElementById('btnPropsToggle');
    if (btn) btn.textContent = this.settings.propsCollapsed === true ? '\u276e' : '\u276f';
  },

  renderDocument(id) {
    const doc = KB.get(id);
    if (!doc) return;
    this.currentDocId = id;
    this.editing = false;
    const editBtn = document.getElementById('btnEditDoc');
    if (editBtn) { editBtn.textContent = '\u2298'; editBtn.title = I18n.t('editLockTitle'); }
    document.body.classList.remove('chat-expanded'); this.applyColumnWidths();
    const ex = document.getElementById('docChatExpand');
    if (ex) ex.textContent = '\u2922';
    this.docChatScope = [];
    this.showView('doc');

    const title = doc.title[I18n.lang] || doc.title.ar || doc.title.en;
    const header = document.getElementById('docHeader');
    const infoRow = (label, value) =>
      `<div class="info-item"><span class="il">${esc(label)}</span><span class="iv">${esc(value || '—')}</span></div>`;
    header.innerHTML = `
      <h1>${esc(title)}</h1>
      <div class="doc-chips">
        <span class="chip type">${I18n.docTypeName(doc.type)}</span>
        <span class="chip status">${I18n.t('status_' + (doc.status || 'in_force'))}</span>
      </div>
      <div class="doc-info">
        ${infoRow(I18n.t('docName'), title)}
        ${infoRow(I18n.t('docType'), I18n.docTypeName(doc.type))}
        ${infoRow(I18n.t('issueToolNo'), doc.issueTool ? doc.issueTool.number : doc.number)}
        ${infoRow(I18n.t('legislativeStatus'), I18n.t('status_' + (doc.status || 'in_force')))}
        ${infoRow(I18n.t('issueTool'), doc.issueTool ? (doc.issueTool.tool || doc.issueTool.ar || doc.issueTool) : (doc.issuer ? (doc.issuer[I18n.lang] || doc.issuer.ar || doc.issuer.en) : '—'))}
        ${infoRow(I18n.t('issueToolDate'), this.fmtDate(doc.issueTool ? doc.issueTool.date : doc.date))}
      </div>`;

    const paper = document.getElementById('docPaper');
    paper.classList.remove('editing');

    const bodyEl = document.getElementById('docBody');
    bodyEl.contentEditable = 'false';
    bodyEl.innerHTML = '';

    const overlay = localStorage.getItem('daaix-edit-' + id);
    if (overlay) {
      bodyEl.innerHTML = overlay;
      const badge = document.createElement('div');
      badge.className = 'edited-badge';
      badge.textContent = '\u270E ' + I18n.t('editedCopy');
      bodyEl.prepend(badge);
    } else {
      this.fillDocContent(bodyEl, doc);
    }

    /* v1.6.58 (lighter): side panes are filled only when visible — the original-PDF
       viewer, the publication pane and the right-rail panels used to be built for every
       document opened even when hidden (the PDF iframe loaded the whole file each time) */
    this._paneDoc = doc;
    this._paneDone = {};
    this.fillVisiblePanes();
    document.getElementById('docChatLog').innerHTML = '';

    this.buildToc();
    this.updateDocStats();
    document.getElementById('editBanner').classList.add('hidden');
    this.resetTranslationUi(id);
  },

  /* v1.6.51: Hijri suffix follows the interface language (هـ in Arabic, AH in English) */
  fmtDate(v) {
    if (!v || I18n.lang !== 'en') return v;
    return String(v).replace(/\s*\u0647\u0640/g, ' AH').replace(/(\d)\s*\u0645(?![\u0600-\u06FF])/g, '$1 AD');
  },

  /* ---------- v1.6.51: document translation to English ---------- */
  resetTranslationUi(docId) {
    this.trShowing = false;
    if (this.trBusy) this.trStop = true;
    const banner = document.getElementById('trBanner');
    if (banner) { banner.classList.add('hidden'); banner.innerHTML = ''; }
    const btn = document.getElementById('btnTranslateDoc');
    if (!btn) return;
    btn.classList.remove('busy', 'has-tr', 'showing');
    document.getElementById('trBtnLabel').textContent = I18n.t('trBtn');
    if (window.daaix.trGet && docId) {
      window.daaix.trGet(docId).then(rec => {
        if (this.currentDocId !== docId) return;
        const doc = KB.get(docId);
        if (rec && doc && rec.hash === Translator.hash(Translator.sourceMarkdown(doc))) {
          btn.classList.add('has-tr');
          /* in the English interface a saved translation opens by itself */
          if (I18n.lang === 'en' && !this.editing && !localStorage.getItem('daaix-edit-' + docId)) this.showTranslation(doc, rec);
        }
      });
    }
  },

  async toggleTranslation() {
    const id = this.currentDocId;
    const doc = id && KB.get(id);
    if (!doc) return;
    if (this.trBusy) { this.trStop = true; return; }
    if (this.editing) { this.toast(I18n.t('trEditing')); return; }
    if (this.trShowing) { this.showOriginalText(doc); return; }
    const hash = Translator.hash(Translator.sourceMarkdown(doc));
    const cached = window.daaix.trGet ? await window.daaix.trGet(id) : null;
    if (cached && cached.hash === hash) { this.showTranslation(doc, cached); return; }
    await this.runTranslation(doc);
  },

  async runTranslation(doc) {
    const btn = document.getElementById('btnTranslateDoc');
    const banner = document.getElementById('trBanner');
    if (!Translator.target(Translator.config())) {
      banner.classList.remove('hidden');
      banner.innerHTML = `<span class="tr-msg warn">${esc(I18n.t('trNoProvider'))}</span>`;
      return;
    }
    this.trBusy = true;
    this.trStop = false;
    btn.classList.add('busy');
    document.getElementById('trBtnLabel').textContent = I18n.t('trBtnStop');
    banner.classList.remove('hidden');
    const docId = doc.id;
    const progress = (i, n) => {
      if (this.currentDocId !== docId) return;
      const pct = n ? Math.round((i / n) * 100) : 0;
      banner.innerHTML = `<span class="tr-msg">${esc(I18n.t('trWorking'))} ${Math.min(i + 1, n)} ${esc(I18n.t('trOf'))} ${n}</span><span class="tr-bar"><span style="width:${pct}%"></span></span>`;
    };
    try {
      const rec = await Translator.translate(doc, progress, () => this.trStop || this.currentDocId !== docId);
      if (window.daaix.trSave) await window.daaix.trSave(docId, rec);
      rec.at = new Date().toISOString();
      this.trBusy = false;
      btn.classList.remove('busy');
      if (this.currentDocId === docId) { btn.classList.add('has-tr'); this.showTranslation(doc, rec); }
    } catch (e) {
      this.trBusy = false;
      btn.classList.remove('busy');
      if (this.currentDocId !== docId) return;
      document.getElementById('trBtnLabel').textContent = I18n.t('trBtn');
      const msg = e.code === 'stopped' ? I18n.t('trStopped') : e.code === 'no-provider' ? I18n.t('trNoProvider')
        : I18n.t('trFailed') + (e.info && e.info.status ? ' (HTTP ' + e.info.status + ')' : e.message ? ' (' + e.message + ')' : '');
      banner.innerHTML = `<span class="tr-msg warn">${esc(msg)}</span>`;
    }
  },

  showTranslation(doc, rec) {
    const bodyEl = document.getElementById('docBody');
    bodyEl.innerHTML = '';
    bodyEl.appendChild(renderMarkdown(rec.md));
    this.wrapReadingSections(bodyEl);
    bodyEl.dir = 'ltr';
    bodyEl.classList.add('is-translation');
    const h1 = document.querySelector('#docHeader h1');
    const m = /^#\s+(.+)$/m.exec(rec.md);
    if (h1 && m) { if (!h1.dataset.orig) h1.dataset.orig = h1.textContent; h1.textContent = m[1].trim(); h1.dir = 'ltr'; }
    this.trShowing = true;
    const btn = document.getElementById('btnTranslateDoc');
    btn.classList.add('showing');
    document.getElementById('trBtnLabel').textContent = I18n.t('trBtnOriginal');
    const banner = document.getElementById('trBanner');
    const when = rec.at ? String(rec.at).slice(0, 10) : '';
    const prov = (window.daaixSettings.providers || []).find(p => p.id === rec.provider);
    const provName = prov ? (prov.name[I18n.lang] || prov.name.en || prov.id) : (rec.provider || '');
    banner.classList.remove('hidden');
    banner.innerHTML = `<span class="tr-msg"><b>EN</b> ${esc(I18n.t('trDoneNote'))} <span class="tr-meta">${esc([provName, rec.model, when].filter(Boolean).join(' \u00b7 '))}</span></span>
      <span class="tr-actions"><button class="ghost-btn" id="trBtnOrig">${esc(I18n.t('trShowOriginal'))}</button><button class="ghost-btn" id="trBtnRedo">${esc(I18n.t('trRetranslate'))}</button></span>`;
    document.getElementById('trBtnOrig').onclick = () => this.showOriginalText(doc);
    document.getElementById('trBtnRedo').onclick = () => this.runTranslation(doc);
    this.buildToc();
    this.updateDocStats();
  },

  showOriginalText(doc) {
    const bodyEl = document.getElementById('docBody');
    bodyEl.innerHTML = '';
    bodyEl.classList.remove('is-translation');
    const overlay = localStorage.getItem('daaix-edit-' + doc.id);
    if (overlay) bodyEl.innerHTML = overlay;
    else this.fillDocContent(bodyEl, doc);
    this.trShowing = false;
    const h1 = document.querySelector('#docHeader h1');
    if (h1 && h1.dataset.orig) { h1.textContent = h1.dataset.orig; delete h1.dataset.orig; h1.removeAttribute('dir'); }
    const btn = document.getElementById('btnTranslateDoc');
    btn.classList.remove('showing');
    document.getElementById('trBtnLabel').textContent = I18n.t('trBtn');
    const banner = document.getElementById('trBanner');
    banner.classList.add('hidden');
    banner.innerHTML = '';
    this.buildToc();
    this.updateDocStats();
  },

  /* v1.6.51: translator settings (Settings → Agents) */
  renderTranslatorSettings() {
    const box = document.getElementById('trSettings');
    if (!box || typeof Translator === 'undefined') return;
    const cfg = Object.assign({ agent: 'consultant', provider: '', model: '', instructions: '' }, this.settings.translator || {});
    const lang = I18n.lang === 'en' ? 'en' : 'ar';
    const agents = (typeof AGENTS !== 'undefined' ? AGENTS : []);
    const provs = this.settings.providers || [];
    box.innerHTML = `
      <div class="tr-grid">
        <label><span>${esc(I18n.t('trAgent'))}</span><select id="trAgent">${agents.map(a => `<option value="${esc(a.id)}" ${cfg.agent === a.id ? 'selected' : ''}>${esc(a.label[lang] || a.label.en)}</option>`).join('')}</select></label>
        <label><span>${esc(I18n.t('trProvider'))}</span><select id="trProvider"><option value="">${esc(I18n.t('trProviderActive'))}</option>${provs.map(p => `<option value="${esc(p.id)}" ${cfg.provider === p.id ? 'selected' : ''}>${esc(p.name[lang] || p.name.en || p.id)}${p.hasKey ? '' : ' \u2014 \u2026'}</option>`).join('')}</select></label>
        <label><span>${esc(I18n.t('trModel'))}</span><input id="trModel" type="text" list="modelPresets" dir="ltr" placeholder="${esc(I18n.t('trModelPh'))}" value="${esc(cfg.model || '')}" /></label>
      </div>
      <label class="tr-instr"><span>${esc(I18n.t('trInstr'))}</span><textarea id="trInstr" dir="ltr" rows="9">${esc(cfg.instructions || TR_DEFAULT_INSTRUCTIONS)}</textarea></label>
      <div class="tr-foot"><button type="button" class="ghost-btn" id="trInstrReset">${esc(I18n.t('trInstrReset'))}</button></div>`;
    document.getElementById('trInstrReset').onclick = () => { document.getElementById('trInstr').value = TR_DEFAULT_INSTRUCTIONS; };
  },

  readTranslatorSettings() {
    const a = document.getElementById('trAgent');
    if (!a) return this.settings.translator;
    const instr = document.getElementById('trInstr').value.trim();
    return {
      agent: a.value,
      provider: document.getElementById('trProvider').value,
      model: document.getElementById('trModel').value.trim(),
      instructions: instr === TR_DEFAULT_INSTRUCTIONS ? '' : instr
    };
  },

  updateDocStats() {
    const el = document.getElementById('docStats');
    if (!el) return;
    const bodyEl = document.getElementById('docBody');
    /* v1.6.58: textContent (no forced layout of the whole document) instead of innerText */
    const txt = bodyEl ? (bodyEl.textContent || '').trim() : '';
    const words = txt ? txt.split(/\s+/).length : 0;
    const chars = txt.replace(/\s+/g, '').length;
    el.textContent = words + ' ' + I18n.t('wordsCount') + ' \u00b7 ' + chars + ' ' + I18n.t('charsCount');
  },

  fillDocContent(bodyEl, doc) {
    if (doc.summary) {
      const s = document.createElement('p');
      s.className = 'doc-summary';
      s.textContent = doc.summary[I18n.lang] || doc.summary.ar || doc.summary.en || '';
      bodyEl.appendChild(s);
    }
    const amends = doc.articleAmendments || [];
    if ((doc.articles || []).length) {
      doc.articles.forEach(a => {
        const aTitle = a.title ? (a.title[I18n.lang] || a.title.ar || a.title.en || '') : '';
        const card = document.createElement('div');
        card.className = 'article-card';
        card.innerHTML = `<div class="anum">${esc(a.num || '')}${aTitle ? ' — ' + esc(aTitle) : ''}</div><div class="doc-body art-text">${renderMdLines(String(a.text || '').split('\n'))}</div>`;
        card.querySelectorAll('a.wikilink').forEach(l => l.addEventListener('click', (e) => { e.preventDefault(); this.openWikiLink(l.dataset.wiki, l.dataset.sec); }));
        bodyEl.appendChild(card);
        amends.filter(m => String(m.article) === String(a.num)).forEach(m => {
          const note = document.createElement('div');
          note.className = 'article-amend';
          note.textContent = `⟳ ${I18n.t('articleAmendNote')} — ${esc(m.date)} ${I18n.t('amendedBy')} ${esc(m.by)}: ${esc(m.note ? (m.note[I18n.lang] || m.note.ar || '') : '')}`;
          card.appendChild(note);
        });
      });
    }
    if (doc.body) bodyEl.appendChild(renderMarkdown(doc.body));
    this.wrapReadingSections(bodyEl);
    /* v1.6.46: the text follows the document's own language — an Arabic document reads
       right-to-left even in the English interface, and an English one left-to-right */
    bodyEl.dir = this.textIsRtl(doc.body || (doc.title && (doc.title.ar || doc.title.en)) || '') ? 'rtl' : 'ltr';
  },

  fillPane(tab) {
    const doc = this._paneDoc;
    if (!doc || (this._paneDone && this._paneDone[tab])) return;
    this._paneDone = this._paneDone || {};
    this._paneDone[tab] = true;
    if (tab === 'original') this.renderOriginal(doc);
    else if (tab === 'pub') this.renderPublication(doc);
    else if (tab === 'amend') this.renderRightAmend(doc);
    else if (tab === 'rulings') this.renderRightRulings(doc);
    else if (tab === 'relations') this.renderRightRelations(doc);
  },

  fillVisiblePanes() {
    const c = document.querySelector('#centerTabs .ctab.active');
    if (c) this.fillPane(c.dataset.tab);
    const r = document.querySelector('#rightTabs .rtab.active');
    if (r) this.fillPane(r.dataset.tab);
  },

  renderOriginal(doc) {
    const wrap = document.getElementById('docOriginal');
    wrap.innerHTML = '';
    document.getElementById('originalNote').textContent = I18n.t('originalPdfNote');
    const pdfUrl = doc.originalPdf || ((doc.sources || []).find(s => /\.pdf(\?|$)/i.test(s.url)) || {}).url;
    if (pdfUrl) {
      const frame = document.createElement('iframe');
      frame.className = 'pdf-frame';
      frame.src = pdfUrl;
      wrap.appendChild(frame);
      return;
    }
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = I18n.t('noOriginalPdf');
    wrap.appendChild(hint);
    const src = (doc.sources || [])[0];
    if (src) {
      const b = document.createElement('button');
      b.className = 'primary';
      b.textContent = I18n.t('openOfficialSource');
      b.onclick = () => window.daaix.openExternal(src.url);
      wrap.appendChild(b);
    }
  },

  renderPublication(doc) {
    const wrap = document.getElementById('docPublication');
    wrap.innerHTML = '';
    if (!doc.publication && !(doc.sources || []).length) {
      wrap.innerHTML = `<p class="hint">—</p>`;
      return;
    }
    const row = (label, value) => {
      const r = document.createElement('div');
      r.className = 'prop-row';
      r.innerHTML = `<span class="pl">${esc(label)}</span><span class="pv">${esc(value || '—')}</span>`;
      return r;
    };
    if (doc.publication) {
      const p = doc.publication;
      const block = document.createElement('div');
      block.className = 'side-block';
      const h = document.createElement('h3');
      h.textContent = I18n.t('tabPublication');
      block.appendChild(h);
      block.appendChild(row(I18n.t('publisher'), p.publisher ? (p.publisher[I18n.lang] || p.publisher.ar) : ''));
      block.appendChild(row(I18n.t('refNumber'), p.number));
      block.appendChild(row(I18n.t('refIssue'), p.issue));
      block.appendChild(row(I18n.t('refDate'), p.date));
      (p.links || []).forEach(l => {
        const item = document.createElement('div');
        item.className = 'src-item';
        item.innerHTML = `<a href="${esc(l.url)}">${esc(l.name)} ←</a>`;
        item.querySelector('a').onclick = (e) => { e.preventDefault(); window.daaix.openExternal(l.url); };
        block.appendChild(item);
      });
      wrap.appendChild(block);
    }
    if ((doc.sources || []).length) {
      const sb = document.createElement('div');
      sb.className = 'side-block';
      const h = document.createElement('h3');
      h.textContent = I18n.t('officialSources');
      sb.appendChild(h);
      doc.sources.forEach(s => {
        const item = document.createElement('div');
        item.className = 'src-item';
        item.innerHTML = `<a href="${esc(s.url)}">${esc(s.title)} ←</a>`;
        item.querySelector('a').onclick = (e) => { e.preventDefault(); window.daaix.openExternal(s.url); };
        sb.appendChild(item);
      });
      wrap.appendChild(sb);
    }
  },

  renderRightAmend(doc) {
    const versions = [...(doc.versionHistory || [])].sort((a, b) => b.version - a.version);
    const vWrap = document.getElementById('rpVersions');
    vWrap.innerHTML = '';
    versions.forEach((v, i) => {
      const next = versions[i - 1];
      const item = document.createElement('div');
      item.className = 'ver-item';
      item.innerHTML = `
        <div class="v">${I18n.t('version')} ${v.version}</div>
        <div class="d">${I18n.t('fromTo')}: ${esc(this.fmtDate(v.date) || '—')} ${next ? '→ ' + esc(this.fmtDate(next.date)) : '→ ∞'}</div>
        <div class="c">${esc(v.change ? (v.change[I18n.lang] || v.change.ar || v.change.en || '') : '')}</div>
        ${v.by ? `<div class="d">${esc(v.by)}</div>` : ''}`;
      vWrap.appendChild(item);
    });
    if (!versions.length) vWrap.innerHTML = `<p class="hint">—</p>`;

    const aWrap = document.getElementById('rpAmends');
    aWrap.innerHTML = '';
    const amends = versions.filter(v => v.version > 1);
    (doc.articleAmendments || []).forEach(m => {
      const item = document.createElement('div');
      item.className = 'ver-item';
      item.innerHTML = `<div class="v">${esc(m.date || '')} — ${I18n.t('articleAmendNote')} (${esc(m.article)})</div>
        <div class="c">${esc(m.note ? (m.note[I18n.lang] || m.note.ar || '') : '')}</div>
        <div class="d">${I18n.t('amendedBy')} ${esc(m.by)}</div>`;
      aWrap.appendChild(item);
    });
    amends.forEach(v => {
      const item = document.createElement('div');
      item.className = 'ver-item';
      item.innerHTML = `<div class="v">${esc(v.date || '')}</div>
        <div class="c">${esc(v.change ? (v.change[I18n.lang] || v.change.ar || v.change.en || '') : '')}</div>
        ${v.by ? `<div class="d">${I18n.t('amendedBy')} ${esc(v.by)}</div>` : ''}`;
      aWrap.appendChild(item);
    });
    if (!aWrap.children.length) aWrap.innerHTML = `<p class="hint">—</p>`;
  },

  renderRightRulings(doc) {
    const wrap = document.getElementById('rpaneRulings');
    wrap.innerHTML = '';
    const { outgoing, incoming } = KB.relationsOf(doc.id);
    const rulings = [...outgoing, ...incoming].filter(r =>
      (r.targetDoc && r.targetDoc.type === 'ruling') || (r.sourceDoc && r.sourceDoc.type === 'ruling'));
    if (doc.type === 'ruling' || !rulings.length) {
      wrap.innerHTML = `<p class="hint">—</p>`;
      if (doc.type === 'ruling') {
        const info = document.createElement('div');
        info.className = 'ver-item';
        info.innerHTML = `<div class="v">${esc(doc.number || '')}</div><div class="d">${esc(doc.date || '')}</div>`;
        wrap.appendChild(info);
      }
      return;
    }
    rulings.forEach(r => {
      const d = r.targetDoc || r.sourceDoc;
      const item = document.createElement('div');
      item.className = 'rel-item';
      item.innerHTML = `<span>⚖️ ${esc(d.title[I18n.lang] || d.title.ar || d.title.en)}</span>
        <span class="rtype">${esc(d.number || '')} · ${esc(d.date || '')}</span>`;
      item.onclick = () => this.navInTab({ kind: 'doc', docId: d.id });
      wrap.appendChild(item);
    });
  },

  renderRightRelations(doc) {
    const wrap = document.getElementById('rpaneRelations');
    wrap.innerHTML = '';
    const { outgoing, incoming } = KB.relationsOf(doc.id);
    if (!outgoing.length && !incoming.length) {
      wrap.innerHTML = `<p class="hint">—</p>`;
      return;
    }
    const addRel = (label, targetId, note) => {
      const item = document.createElement('div');
      item.className = 'rel-item';
      const target = KB.get(targetId);
      const tTitle = target ? (target.title[I18n.lang] || target.title.ar || target.title.en || targetId) : targetId;
      item.innerHTML = `<span class="rtype">${esc(label)}</span><span>${esc(tTitle)}</span>
        ${note ? `<span class="rel-note">${esc(note[I18n.lang] || note.ar || note.en || '')}</span>` : ''}`;
      if (target) item.onclick = () => this.navInTab({ kind: 'doc', docId: targetId });
      wrap.appendChild(item);
    };
    outgoing.forEach(r => addRel(I18n.t('rel_' + r.type), r.target, r.note));
    incoming.forEach(r => {
      const label = r.type === 'cites' ? I18n.t('citedIn') : I18n.t('rel_' + r.type);
      addRel(label, r.sourceDoc.id, r.note);
    });
  },

  tocCollapsed: false,

  buildToc() {
    const toc = document.getElementById('tocItems');
    toc.innerHTML = '';
    const heads = [...document.querySelectorAll('#docBody h1, #docBody h2, #docBody h3, #docBody h4, #docBody h5, #docBody h6')];
    if (!heads.length) { toc.innerHTML = `<p class="hint">—</p>`; return; }
    const used = new Set([...document.querySelectorAll('#docBody [id]')].map(e => e.id));
    heads.forEach(h => {
      if (!h.id || used.has(h.id) && h.id.indexOf('h-') !== 0) {
        let k = 0;
        while (used.has('h-' + k)) k++;
        h.id = 'h-' + k;
        used.add(h.id);
      }
    });
    const root = { level: 0, children: [] };
    const stack = [root];
    heads.forEach(h => {
      const level = parseInt(h.tagName[1], 10);
      const node = { level, el: h, children: [] };
      while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
      stack[stack.length - 1].children.push(node);
      stack.push(node);
    });
    const render = (nodes, container) => {
      if (this.tocCollapsed) nodes = nodes.filter(n => n.level === 1).map(n => ({ ...n, children: [] }));
      nodes.forEach(n => {
        const item = document.createElement('div');
        item.className = 'toc-node';
        const row = document.createElement('div');
        row.className = 'toc-item lvl' + n.level;
        /* v1.6.38: unified chevron — same ❯ symbol as the column toggles;
           rotated down when the branch is open, right when folded */
        const tg = document.createElement('span');
        tg.className = 'toc-toggle' + (n.children.length ? ' rot' : ' leaf rot');
        tg.textContent = '\u276f';
        tg.onclick = (e) => {
          e.stopPropagation();
          if (!n.children.length) return;
          const collapsed = kids.classList.toggle('collapsed');
          tg.classList.toggle('folded', collapsed);
        };
        row.appendChild(tg);
        const label = document.createElement('span');
        label.className = 'toc-label';
        label.textContent = n.el.textContent.slice(0, 80);
        label.onclick = () => {
          const det = n.el.closest('details.deep-fold');
          if (det) det.open = true;
          n.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        row.appendChild(label);
        item.appendChild(row);
        const kids = document.createElement('div');
        kids.className = 'toc-children';
        render(n.children, kids);
        item.appendChild(kids);
        container.appendChild(item);
      });
    };
    render(root.children, toc);
  },

  /* ---------- local edit mode ---------- */
  toggleEdit() {
    const bodyEl = document.getElementById('docBody');
    const banner = document.getElementById('editBanner');
    const btn = document.getElementById('btnEditDoc');
    this.editing = !this.editing;
    bodyEl.contentEditable = this.editing ? 'true' : 'false';
    document.getElementById('docPaper').classList.toggle('editing', this.editing);
    banner.classList.toggle('hidden', !this.editing);
    btn.textContent = this.editing ? '\u270E' : '\u2298';
    btn.title = I18n.t(this.editing ? 'editWriteTitle' : 'editLockTitle');
    if (this.editing) bodyEl.focus();
  },

  async saveEdits() {
    const bodyEl = document.getElementById('docBody');
    bodyEl.querySelector('.edited-badge') && bodyEl.querySelector('.edited-badge').remove();
    localStorage.setItem('daaix-edit-' + this.currentDocId, bodyEl.innerHTML);
    this.toggleEdit();
    this.openDocument(this.currentDocId);
    this.toast(I18n.t('saveEdits') + ' ✓');
  },

  discardEdits() {
    localStorage.removeItem('daaix-edit-' + this.currentDocId);
    this.openDocument(this.currentDocId);
  }
};

window.addEventListener('DOMContentLoaded', () => App.boot());
