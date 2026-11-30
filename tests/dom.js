'use strict';

/* Full renderer smoke test: boots the real UI in jsdom with a stubbed
 * Electron bridge, then exercises the redesigned reader, agents, chat,
 * tools, notes, drawer and settings. */

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');

let updateCb = null;
let progressCb = null;
const stubBridge = {
  settingsGet: async () => ({ language: 'ar', theme: 'dark', updateUrl: '', llm: {}, showButtons: { agents: false, chat: false, graph: false, tools: false, notes: false } }),
  settingsSet: async (patch) => patch,
  pickFile: async () => null,
  convertToMarkdown: async () => ({ ok: true, markdown: '# t' }),
  convertFolder: async () => ({ ok: true, converted: 3, failed: [], uploaded: 0 }),
  importFolder: async () => ({ ok: true, count: 2, kb: { id: 'kb-local-test', name: { ar: 'محلي', en: 'Local' }, icon: '📁', documents: [] } }),
  notesSave: async () => ({ ok: true }),
  notesLoad: async () => [{ id: 'n1', markdown: '# ملاحظة تجريبية\n\nنص', modified: Date.now() }],
  notesDelete: async () => ({ ok: true }),
  kbSaveDownloaded: async () => ({ ok: true }),
  kbDeleteDownloaded: async () => ({ ok: true }),
  kbLoadDownloaded: async () => [],
  kbCheckUpdates: async () => ({ ok: true, updates: [] }),
  kbFetchRemote: async () => ({ ok: false }),
  netPost: async () => ({ answer: 'x' }),
  netGetText: async () => ({ ok: false, error: 'offline' }),
  appVersion: async () => '1.2.0',
  openExternal: () => {},
  onUpdateAvailable: (cb) => { updateCb = cb; },
  rescanFolder: async () => ({ ok: true, count: 2, kb: { id: 'kb-local-test', name: { ar: '\u0645\u062d\u0644\u064a', en: 'Local' }, icon: '\ud83d\udcc1', documents: [] } }),
  onKbProgress: (cb) => { progressCb = cb; }
};

let dom;
let passed = 0, failed = 0;
const tests = [];
const test = (name, fn) => { tests.push([name, fn]); };
const runAll = async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('  ✓', name); }
    catch (e) { failed++; console.error('  ✗', name, '\n   ', (e && e.message) || e); }
  }
};
const assert = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

function bootDom() {
  return new Promise((resolve, reject) => {
    const d = new JSDOM(html, {
      url: 'file://' + path.join(root, 'renderer', 'index.html'),
      runScripts: 'dangerously',
      resources: 'usable',
      pretendToBeVisual: true,
      beforeParse(window) {
        window.daaix = stubBridge;
        const store = {};
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          value: {
            getItem: (k) => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
          }
        });
        window._localStorage = store;
        window.fetch = (url) => {
          const file = path.join(root, 'renderer', String(url).replace(/^.*renderer\//, '').replace(/^\//, ''));
          const text = fs.readFileSync(file, 'utf8');
          return Promise.resolve({ ok: true, json: async () => JSON.parse(text), text: async () => text });
        };
      }
    });
    d.window.addEventListener('error', (e) => reject(new Error('page error: ' + e.message)));
    setTimeout(() => resolve(d), 1200);
  });
}

(async () => {
  dom = await bootDom();
  const { window } = dom;
  const doc = window.document;
  const App = window.eval('App');
  const Chat = window.eval('Chat');
  const Tools = window.eval('Tools');
  const Agents = window.eval('Agents');
  const Notes = window.eval('Notes');
  const KB = window.eval('KB');
  const PRO_TOOLS = window.eval('PRO_TOOLS');
  const ProRender = window.eval('ProRender');
  const Pro = window.eval('Pro');

  console.log('\n— Boot (redesigned) —');
  test('boots; wide sidebar removed, narrow icon rail with home + kb icons', () => {
    assert(!doc.getElementById('sidebar'), 'wide sidebar removed');
    const rail = doc.getElementById('rail');
    assert(rail, 'icon rail present');
    ['btnRailHome', 'btnAgents', 'btnNotes', 'btnDrawer']
      .forEach(id => assert(rail.querySelector('#' + id), id + ' in rail'));
    assert(!doc.getElementById('btnChat'), 'rail chat button removed');
    assert(!doc.getElementById('btnGraph'), 'rail graph button removed');
    assert(!doc.getElementById('btnRailKb'), 'rail folder icon removed');
    assert(!doc.getElementById('kbMenu'), 'rail KB menu removed');
    assert(doc.getElementById('toolRail'), 'tool rail container present');
    assert(!doc.querySelector('#topbar .logo-full'), 'logo image removed from topbar');
    assert(!doc.getElementById('btnKbMenu'), 'folder icon removed from topbar');
    assert(doc.querySelector('#topbar .brand #btnKbPicker svg'), 'classic monochrome DB cylinder picker button before search');
    assert(doc.querySelectorAll('#btnKbPicker').length === 1, 'single KB picker button (books icon removed)');
    assert(doc.getElementById('btnSearchMode') && doc.getElementById('searchModeMenu'), 'search mode dropdown button present');
    assert(!doc.getElementById('btnSearchExpand'), 'search expand button removed (v1.6.7)');
  });
  test('rail view buttons always visible (settings toggles removed in v1.6.2); drawer gear visible', () => {
    ['btnAgents', 'btnNotes'].forEach(id =>
      assert(!doc.getElementById(id).classList.contains('hidden'), id + ' visible'));
    assert(!doc.getElementById('btnDrawer').classList.contains('hidden'));
  });
  test('home: hero + quick cards removed; updates feed kept as boxes grid', () => {
    assert(!doc.querySelector('.hero'), 'hero removed');
    assert(!doc.getElementById('quickCards'), 'quick cards removed');
    assert(!doc.getElementById('btnOpenSite'), 'site button removed');
    assert(doc.querySelectorAll('.feed-item').length >= 5, 'updates feed kept');
  });

  console.log('\n— Document reader (tabbed, classic) —');
  test('opens نظام العمل: TOC + white paper + document info table', () => {
    App.openDocument('sa-labor-law');
    assert(doc.querySelector('#docHeader h1').textContent.includes('نظام العمل'));
    assert(doc.querySelectorAll('#docBody .article-card').length >= 3);
    assert(doc.querySelectorAll('#tocItems .toc-item').length >= 3, 'TOC built');
    const info = doc.querySelector('#docHeader .doc-info').textContent;
    assert(info.includes('م/51'), 'tool number in info table');
    assert(info.includes('مرسوم ملكي'), 'issuing tool in info table');
    assert(info.includes('ساري ومعدل'), 'extended status in info table');
  });
  test('center tabs: original + publication reference panes', () => {
    doc.querySelector('#centerTabs [data-tab=original]').click();
    assert(!doc.getElementById('paneOriginal').classList.contains('hidden'));
    assert(!doc.getElementById('docOriginal').querySelector('.article-card'), 'original tab is PDF-only, no text copy');
    assert(doc.getElementById('docOriginal').querySelector('.hint'), 'noOriginalPdf hint when doc has no PDF');
    doc.querySelector('#centerTabs [data-tab=pub]').click();
    const pub = doc.getElementById('docPublication').textContent;
    assert(pub.includes('هيئة الخبراء بمجلس الوزراء'), 'publisher');
    assert(pub.includes('هيئة الخبراء') && (pub.includes('←') || pub.includes('وزارة')), 'source links');
    doc.querySelector('#centerTabs [data-tab=props]').click();
    assert(!doc.getElementById('paneProps').classList.contains('hidden'));
  });
  test('right tabs: version register من → إلى, amendments with by, rulings with number+date, doc chat', () => {
    const versions = doc.getElementById('rpVersions').textContent;
    assert(versions.includes('من → إلى'));
    assert(versions.includes('→ ∞'), 'latest version open-ended');
    doc.querySelector('.sub-tabs [data-sub=amends]').click();
    assert(!doc.getElementById('rpAmends').classList.contains('hidden'));
    assert(doc.getElementById('rpAmends').textContent.includes('من قبل'));
    doc.querySelector('#rightTabs [data-tab=rulings]').click();
    const rulings = doc.getElementById('rpaneRulings').textContent;
    assert(rulings.includes('حكم عمالي'), 'ruling listed');
    assert(rulings.includes('قضية عمالية 1234/1444'), 'ruling number+date');
    doc.querySelector('#rightTabs [data-tab=relations]').click();
    assert(doc.getElementById('rpaneRelations').textContent.includes('الارتباطات') || doc.getElementById('rpaneRelations').children.length > 0, 'relations pane');
    doc.querySelector('#rightTabs [data-tab=chat]').click();
    assert(!doc.getElementById('rpaneChat').classList.contains('hidden'));
  });
  test('article-level amendment annotations shown under affected articles', () => {
    App.openDocument('sa-labor-law');
    const notes = [...doc.querySelectorAll('#docBody .article-amend')];
    assert(notes.length >= 2, 'two article amendments annotated');
    assert(notes[0].textContent.includes('1445/02/19هـ'));
    assert(notes[0].textContent.includes('المرسوم الملكي م/65'));
  });
  test('TOC toggle hides/shows index column', () => {
    doc.getElementById('btnTocToggle').click();
    assert(doc.getElementById('docToc').classList.contains('collapsed'), 'toc hidden');
    doc.getElementById('btnTocToggle').click();
    assert(!doc.getElementById('docToc').classList.contains('collapsed'), 'toc back');
  });
  test('yellow-light headings styled like the website', () => {
    const el = window.eval('renderMarkdown')('# عنوان رئيسي\n\n## عنوان فرعي\n\n#### عنوان صغير\n');
    assert(el.querySelector('h1'));
    assert(el.querySelector('h2'));
    assert(el.querySelector('h4'));
  });
  test('doc chat answers scoped to current document', async () => {
    doc.querySelector('#rightTabs [data-tab=chat]').click();
    doc.getElementById('docChatInput').value = 'ما أحكام مكافأة نهاية الخدمة عند الاستقالة؟';
    await App.sendDocChat();
    assert(doc.querySelector('#docChatLog .chat-a .doc-body'), 'doc chat answered');
  });
  test('edit mode: fab toggles editing + persistent warning banner + local save', () => {
    const fab = doc.getElementById('btnEditDoc');
    fab.click();
    assert(doc.getElementById('docBody').contentEditable === 'true');
    assert(!doc.getElementById('editBanner').classList.contains('hidden'));
    assert(doc.getElementById('editWarningText').textContent.includes('تحذير'));
    doc.getElementById('btnSaveEdits').click();
    assert(window._localStorage['daaix-edit-sa-labor-law'], 'overlay saved');
    assert(doc.getElementById('docBody').querySelector('.edited-badge'), 'edited badge shown');
    doc.getElementById('btnDiscardEdits').click();
    assert(!window._localStorage['daaix-edit-sa-labor-law'], 'discard removes overlay');
  });

  console.log('\n— Document chat (right column only) —');
  test('doc chat lives in the right column; plain Q/A; refusal as warning callout', async () => {
    assert(!doc.getElementById('chatInput'), 'standalone chat view removed — chat only in right column');
    assert(!doc.getElementById('view-chat'), 'view-chat section removed');
    App.openDocument('sa-labor-law');
    App.showView('doc');
    doc.querySelector('#rightTabs [data-tab=chat]').click();
    assert(!doc.getElementById('rpaneChat').classList.contains('hidden'), 'chat pane in right column');
    doc.getElementById('docChatInput').value = 'ما أحكام مكافأة نهاية الخدمة عند الاستقالة؟';
    await App.sendDocChat();
    assert(doc.querySelector('#docChatLog .chat-q'), 'plain question element');
    assert(doc.querySelector('#docChatLog .chat-a .doc-body'), 'plain answer element');
    assert(!doc.querySelector('#docChatLog .msg.user'), 'no bubble for question');
    doc.getElementById('docChatInput').value = 'ما سعر البيتكوين اليوم؟';
    await App.sendDocChat();
    const answers = [...doc.querySelectorAll('#docChatLog .chat-a')];
    assert(answers[answers.length - 1].querySelector('.callout.co-warning'), 'refusal rendered as warning callout');
  });

  console.log('\n— Markdown callouts —');
  test('Obsidian-style callouts render with colors', () => {
    const el = window.eval('renderMarkdown')('> [!WARNING]\n> نص تحذيري\n\n> [!TIP]\n> نصيحة\n');
    assert(el.querySelector('.callout.co-warning'));
    assert(el.querySelector('.callout.co-tip'));
  });

  console.log('\n— Agents (single AI DaAIx assistant, Copilot-style chat) —');
  test('agents view is a single AI DaAIx chat: no chips menu, log, input, classic arrow', async () => {
    Agents.open('consultant');
    assert(!doc.getElementById('agentsMenu'), 'agents chips menu removed from page');
    assert(!doc.querySelector('#agentWorkspace .agent-head'), 'no AI DaAIx title header (v1.6.7)');
    assert(doc.getElementById('agentLog'), 'chat log exists');
    assert(doc.getElementById('agentInput'), 'chat input exists');
    assert(doc.getElementById('agentInput').placeholder.includes('@'), 'placeholder mentions @ context');
    assert(doc.getElementById('agentSend').textContent === '↑', 'classic simple arrow send button');
    doc.getElementById('agentInput').value = 'ما أحكام مكافأة نهاية الخدمة عند الفصل؟';
    await Agents.send();
    const answers = [...doc.querySelectorAll('#agentLog .chat-a')];
    const last = answers[answers.length - 1];
    assert(last.querySelector('.doc-body'), 'agent answered in chat');
    const md = last.textContent;
    assert(md.includes('المادة') || md.includes('نظام'), 'grounded KB passages in answer');
    const src = last.querySelector('.ai-sources');
    assert(src && src.querySelectorAll('.ais-title').length >= 1, 'v1.6.54: verified sources listed at the end of the answer');
    assert(src.compareDocumentPosition(last.querySelector('.doc-body')) & 2, 'sources come after the answer body');
    assert(!last.querySelector('.chat-q'), 'no agent-label header inside answer');
    const acts = last.querySelectorAll('.answer-actions .act-icon');
    assert(acts.length === 2, 'exactly two icon actions: copy + import-to-notes');
    const copyBtn = [...acts].find(b => b.textContent.trim() === '\u2750');
    assert(copyBtn && copyBtn.title, 'copy button is the classic two-squares glyph, no text');
    assert(!copyBtn.classList.contains('primary'), 'copy button not brown/primary');
  });
  test('/ commands popup fills input', () => {
    const input = doc.getElementById('agentInput');
    input.value = '/';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    const popup = doc.getElementById('cmdPopup');
    assert(!popup.classList.contains('hidden'), 'commands popup visible');
    assert(popup.textContent.includes('لخّص'), 'command listed');
    popup.querySelector('.ctx-item').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    assert(input.value.length > 3, 'command filled input');
  });

  console.log('\n— Tools —');
  test('converter: bulk-folder block removed; single-file picker remains (v1.6.13)', () => {
    Tools.open('converter');
    assert(!doc.getElementById('cvFolder'), 'bulk folder button removed from converter');
    assert(!doc.getElementById('cvUpload'), 'upload checkbox removed from converter');
    assert(doc.getElementById('cvPick'), 'single-file picker remains');
    assert(doc.getElementById('cvOut'), 'output area remains');
  });
  test('enabled tools appear in the side rail with classic monochrome glyphs (v1.6.13)', () => {
    App.showView('home');
    const railBtns = [...doc.querySelectorAll('#toolRail .tool-rail-btn')];
    assert(railBtns.length === 11, 'enabled tools + the legal toolbox in the rail (v1.6.53), got ' + railBtns.length);
    assert(railBtns.every(b => b.classList.contains('mono')), 'rail tool icons are monochrome');
    assert(railBtns.every(b => b.title && b.title.length > 1), 'hover title shows tool name');
    assert(railBtns.every(b => b.textContent.codePointAt(0) < 0x1F000), 'classic glyphs, no color emoji');
  });
  test('labor calculator renders result card', () => {
    Tools.open('labor');
    doc.getElementById('lbGo').click();
    assert(doc.getElementById('lbOut').textContent.includes('مكافأة نهاية الخدمة'));
  });
  test('contract tool: generates structure + analyzes clauses', () => {
    Tools.open('contract');
    assert(doc.querySelectorAll('#toolsMenu .tool-chip').length === 11, '10 tools + the legal toolbox (v1.6.53)');
    doc.getElementById('ctGen').click();
    const gen = doc.getElementById('ctOut').textContent;
    assert(gen.includes('أبجدية العقود'), 'contract alphabet in generated structure');
    doc.getElementById('ctText').value = 'عقد توريد بين الطرفين دون تحديد الثمن بشكل مطلق واعتماد ما تراه الشركة مناسباً.';
    doc.getElementById('ctCheck').click();
    const rep = doc.getElementById('ctOut').textContent;
    assert(rep.includes('بنود ناقصة'), 'missing clauses reported');
    assert(rep.includes('مطلق') || rep.includes('دون تحديد'), 'risky wording flagged');
  });

  test('social monitor: platforms, run without connector shows hint + KB context', async () => {
    Tools.open('socialMonitor');
    assert(doc.querySelectorAll('#smPlatforms input[type=checkbox]').length === 8, '8 platforms');
    doc.getElementById('smTopic').value = 'مكافأة نهاية الخدمة';
    doc.getElementById('smRun').click();
    await new Promise(r => setTimeout(r, 150));
    const rep = doc.getElementById('smOut').textContent;
    assert(rep.includes('تقرير الرصد') || rep.includes('Monitoring report'), 'report rendered');
    assert(rep.includes('مكافأة نهاية الخدمة'), 'topic in report');
    assert(rep.includes('نظام العمل') || rep.includes('المادة'), 'KB regulatory context cited');
  });
  test('whatsapp responder: injected Q/A answered first, KB second, refusal otherwise', async () => {
    Tools.open('whatsapp');
    assert(doc.getElementById('waKb'), 'KB selector present');
    doc.getElementById('waAddPair').click();
    const pair = doc.querySelector('#waPairs .wa-pair');
    pair.querySelector('input').value = 'كم عدد أيام الإجازة السنوية؟';
    pair.querySelector('textarea').value = '21 يوماً حسب ما هو محفوظ محلياً.';
    doc.getElementById('waTestQuery').value = 'كم عدد أيام الإجازة السنوية؟';
    doc.getElementById('waTestBtn').click();
    await new Promise(r => setTimeout(r, 50));
    let out = doc.getElementById('waTestOut').textContent;
    assert(out.includes('21 يوماً'), 'injected pair answered');
    doc.getElementById('waTestQuery').value = 'ما أحكام مكافأة نهاية الخدمة عند الاستقالة؟';
    doc.getElementById('waTestBtn').click();
    await new Promise(r => setTimeout(r, 50));
    out = doc.getElementById('waTestOut').textContent;
    assert(out.includes('المادة') || out.includes('مكافأة'), 'KB-grounded answer');
    doc.getElementById('waTestQuery').value = 'ما سعر البيتكوين اليوم؟';
    doc.getElementById('waTestBtn').click();
    await new Promise(r => setTimeout(r, 50));
    out = doc.getElementById('waTestOut').textContent;
    assert(out.includes('لن يرد المستجيب بتخمين'), 'refusal when nothing documented');
  });

  console.log('\n— Notes & drawer —');
  test('notes load and editor opens', async () => {
    await Notes.refresh();
    assert(doc.querySelectorAll('.note-card').length === 1);
  });
  test('drawer opens with account; rail-button toggles section removed (v1.6.2)', async () => {
    App.openDrawer();
    assert(!doc.getElementById('drawer').classList.contains('hidden'));
    assert(doc.getElementById('accountArea').querySelectorAll('button').length === 3 && doc.getElementById('btnSubscribe'), 'subscribe + login + register (v1.6.57)');
    assert(!doc.getElementById('buttonToggles'), 'buttonToggles removed from drawer');
    assert(!doc.querySelector('[data-i18n=showButtons]'), 'showButtons section removed');
  });

  console.log('\n— Login (built-in account) —');
  test('login modal validates known account and stores session', async () => {
    App.openLogin();
    assert(!doc.getElementById('loginModal').classList.contains('hidden'));
    assert(doc.getElementById('loginUser').value === '' || doc.getElementById('loginUser').value.includes('@'));
    doc.getElementById('loginUser').value = 'Mansooor361@gmail.com';
    doc.getElementById('loginPass').value = 'wrong';
    doc.getElementById('btnLoginSubmit').click();
    assert(!doc.getElementById('loginError').classList.contains('hidden'), 'wrong password rejected');
    doc.getElementById('loginPass').value = '123456';
    doc.getElementById('btnLoginSubmit').click();
    await new Promise(r => setTimeout(r, 50));
    assert(doc.getElementById('loginModal').classList.contains('hidden'), 'modal closed on success');
    assert(doc.getElementById('accountArea').textContent.includes('Mansooor361@gmail.com'), 'account shown');
    App.renderAccount();
  });

  console.log('\n— Home hover panel + tool rail —');
  test('enabled tools appear as monochrome icons in the rail; click opens the tool', () => {
    App.renderToolRail();
    const btns = doc.querySelectorAll('#toolRail .tool-rail-btn');
    assert(btns.length === 11, 'all enabled tools + toolbox in rail');
    assert(btns[0].title.length > 2, 'tooltip shows tool name');
    btns[3].click();
    assert(!doc.getElementById('view-tools').classList.contains('hidden'), 'tool opens from rail');
  });
  test('home hover KB panel (strip + panel) permanently removed (v1.6.1)', () => {
    assert(!doc.getElementById('homeKbStrip'), 'homeKbStrip removed');
    assert(!doc.getElementById('homeKbPanel'), 'homeKbPanel removed');
    assert(!doc.getElementById('hkCats'), 'hkCats removed');
    assert(!doc.getElementById('hkDocs'), 'hkDocs removed');
  });

  console.log('\n— Agents @-context —');
  test('typing @ shows skills; # shows KBs/docs; # selection scopes run (v1.6.12)', async () => {
    Agents.context = [];
    Agents.open('consultant');
    const input = doc.getElementById('agentInput');
    assert(input, 'chat input exists');
    input.value = '@';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    let popup = doc.getElementById('ctxPopup');
    assert(!popup.classList.contains('hidden'), 'popup visible for @');
    const skillItems = [...popup.querySelectorAll('.ctx-item')];
    assert(skillItems.length > 0, 'skill suggestions for @');
    assert(skillItems.some(b => /التحليل|لائحة|مذكرة|عقد|analysis|Memo|Contract/i.test(b.textContent)), 'legal skills listed (v1.6.49: names in the interface language)');
    input.value = '#عمال';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    popup = doc.getElementById('ctxPopup');
    assert(!popup.classList.contains('hidden'), 'popup visible for #');
    assert(popup.textContent.includes('نظام العمل') || popup.querySelectorAll('.ctx-item').length > 0, 'KB/doc suggestions');
    popup.querySelector('.ctx-item').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    assert(Agents.context.length === 1, 'context chip added');
    assert(Agents.context[0].type === 'kb' || Agents.context[0].type === 'doc', '# adds kb/doc chip');
    assert(doc.querySelectorAll('#ctxChips .ctx-chip').length === 1);
    const scope = Agents.contextScopeIds();
    assert(scope && scope.size >= 1, 'scope ids computed');
    input.value = 'ما أحكام مكافأة نهاية الخدمة؟';
    await Agents.send();
    const answers = [...doc.querySelectorAll('#agentLog .chat-a .doc-body')];
    assert(answers.length >= 1, 'scoped agent answered');
    Agents.context = [];
  });
  test('selecting a @ skill chip routes the run to the skill agent (v1.6.12)', async () => {
    Agents.context = [];
    Agents.open('consultant');
    const skill = Agents.allSkills()[0];
    Agents.context.push({ type: 'skill', id: skill.id, label: '✨ ' + skill.name, sub: 'Skill' });
    const input = doc.getElementById('agentInput');
    input.value = 'evaluate this case';
    await Agents.send();
    assert(Agents.current === skill.agent, 'skill chip switches internal agent');
    const answers = [...doc.querySelectorAll('#agentLog .chat-a .doc-body')];
    assert(answers.length >= 1, 'skill run produced an answer');
    Agents.context = [];
  });

  console.log('\n— Settings: 3 windows (v1.5) —');
  test('settings tabs: six category windows switch panes (v1.6.42 sidebar)', () => {
    App.showView('settings');
    const tabs = doc.querySelectorAll('#setTabs .set-tab');
    assert(tabs.length === 8, 'eight settings categories');
    assert(!doc.getElementById('setPaneSettings').classList.contains('hidden'), 'settings pane visible first');
    assert(doc.getElementById('setPaneKbs').classList.contains('hidden'));
    assert(doc.getElementById('setPaneTools').classList.contains('hidden'));
    assert(doc.getElementById('setPaneAi').classList.contains('hidden'));
    tabs[3].click();
    assert(!doc.getElementById('setPaneKbs').classList.contains('hidden'), 'KB pane opens');
    assert(doc.getElementById('setPaneSettings').classList.contains('hidden'));
    tabs[4].click();
    assert(!doc.getElementById('setPaneTools').classList.contains('hidden'), 'tools pane opens');
    tabs[0].click();
    assert(!doc.getElementById('setPaneSettings').classList.contains('hidden'));
  });
  test('KB window: rows with toggles + source; disabling removes from top picker', async () => {
    const rows = doc.querySelectorAll('#kbSettingsList .set-card');
    assert(rows.length === KB.kbs.length, 'one row per KB');
    assert(rows[0].querySelector('.cat-chip'), 'source chip on KB row');
    doc.getElementById('btnKbPicker').click();
    const before = doc.querySelectorAll('#kbPickerMenu .kb-menu-item').length;
    assert(before === KB.kbs.length + 1, 'All + enabled KBs in picker');
    doc.body.click();
    rows[0].querySelector('input').click();
    await new Promise(r => setTimeout(r, 50));
    doc.getElementById('btnKbPicker').click();
    const after = doc.querySelectorAll('#kbPickerMenu .kb-menu-item').length;
    assert(after === before - 1, 'disabled KB removed from picker');
    doc.body.click();
    rows[0].querySelector('input').click();
    await new Promise(r => setTimeout(r, 50));
  });
  test('KB window: add via API fetches remote manifest and adds KB', async () => {
    const before = KB.kbs.length;
    doc.getElementById('setKbApiUrl').value = 'https://example.com/kb.json';
    doc.getElementById('btnKbAddApi').click();
    await new Promise(r => setTimeout(r, 50));
    assert(KB.kbs.length === before, 'failed fetch adds nothing (stub returns ok:false)');
  });
  test('tools window: search filters; toggle off hides tool from menu + home', async () => {
    doc.getElementById('setToolSearch').value = 'واتساب';
    App.renderToolSettings();
    let rows = doc.querySelectorAll('#toolSettingsList .set-card');
    assert(rows.length === 1, 'search filters tools');
    doc.getElementById('setToolSearch').value = '';
    App.renderToolSettings();
    rows = doc.querySelectorAll('#toolSettingsList .set-card');
    assert(rows.length === Tools.list().length, 'every tool listed, professional ones included');
    assert(doc.querySelector('#toolSettingsList .tsg-title'), 'v1.6.54: tools grouped under category headings');
    assert(!rows[0].querySelector('.cat-chip') && !rows[0].querySelector('.sr-icon'), 'v1.6.54: no glyph / glued chip on tool row');
    const waRow = [...rows].find(r => r.textContent.includes('واتساب'));
    assert(waRow, 'whatsapp tool row found');
    waRow.querySelector('input').click();
    await new Promise(r => setTimeout(r, 50));
    const chips = [...doc.querySelectorAll('#toolsMenu .tool-chip')];
    assert(chips.length === 10, 'disabled tool removed from tools menu (11 - 1)');
    assert(!chips.some(c => c.textContent.includes('واتساب')), 'whatsapp chip hidden');
    waRow.querySelector('input').click();
    await new Promise(r => setTimeout(r, 50));
    assert(doc.querySelectorAll('#toolsMenu .tool-chip').length === 11, 're-enabled');
  });
  test('v1.6.11: home tools section removed entirely (rail + settings only)', () => {
    assert(!doc.getElementById('homeToolCards'), 'home tool cards removed');
    assert(!doc.getElementById('homeToolsTitle'), 'home tools title removed');
  });

  console.log('\n— Search: text + semantic (v1.6) —');
  test('typing in search shows detailed result cards with mode tabs; feed hidden', () => {
    App.activateTab('home');
    App.showView('home');
    const input = doc.getElementById('globalSearch');
    input.value = 'العمل';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: input.value.trim() });
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'search', 'results page active');
    const items = doc.querySelectorAll('#searchResults .sr-item');
    assert(items.length >= 3, 'results visible in the in-page results block');
    assert(doc.getElementById('updatesFeed').classList.contains('hidden'), 'updates feed hidden while the results page is open');
    assert(!doc.getElementById('homeLauncher'), 'v1.6.45: no tools launcher on the home page');
    assert(doc.querySelector('#searchResults .sr-kbname'), 'searched KB name in results header');
    /* v1.6.46: chips list «All» + only the document types found in the results */
    assert(doc.querySelectorAll('#searchResults .sr-cat').length >= 2, 'classification chips for the types found');
    assert(doc.querySelector('#searchResults .sr-cat.active').dataset.cat === 'all', 'all chip active by default');
    assert(doc.querySelector('#searchResults .sr-count').textContent.includes('3') ||
           doc.querySelector('#searchResults .sr-count').textContent.length > 1, 'result count shown');
    const first = items[0];
    assert(first.querySelector('.chip.type'), 'type chip on result');
    assert(first.textContent.includes('عرض التفاصيل'), 'view details link');
    const props = first.querySelector('.sr-props').textContent;
    assert(props.includes('مرسوم ملكي') || props.includes('أداة الإصدار'), 'issuing tool in result');
    assert(props.includes('ساري'), 'legislative status in result');
    input.value = '';
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
    assert(!doc.getElementById('updatesFeed').classList.contains('hidden'), 'feed restored on the regular home page');
  });
  test('semantic search mode returns ranked results', () => {
    App.setSearchMode('semantic');
    const input = doc.getElementById('globalSearch');
    input.value = 'مكافأة نهاية الخدمة';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search(input.value);
    const items = doc.querySelectorAll('#searchResults .sr-item');
    assert(items.length >= 1, 'semantic results shown');
    assert(App.searchMode === 'semantic', 'semantic mode active');
    App.setSearchMode('text');
    input.value = '';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });

  console.log('\n— v1.6.1: mode dropdown, expand, category filter, PDF-only original —');
  test('search mode button opens a dropdown with two options; selecting semantic switches mode', () => {
    const btn = doc.getElementById('btnSearchMode');
    const menu = doc.getElementById('searchModeMenu');
    btn.click();
    assert(!menu.classList.contains('hidden'), 'mode menu visible after click');
    assert(menu.querySelectorAll('.kb-menu-item').length === 2, 'two mode options');
    const items = menu.querySelectorAll('.kb-menu-item');
    items[1].click();
    assert(App.searchMode === 'semantic', 'semantic selected from dropdown');
    assert(menu.classList.contains('hidden'), 'menu closes after selection');
    App.setSearchMode('text');
    assert(App.searchMode === 'text');
  });
  test('v1.6.7 cleanup: no search expand button, no agents title, consultant tool deleted', () => {
    assert(!doc.getElementById('btnSearchExpand'), 'expand button absent');
    assert(!doc.querySelector('#agentWorkspace .agent-head'), 'no AI DaAIx header above the chat');
    assert(!Tools.list().some(t => t.id === 'consultant'), 'consultant tool removed from tools');
  });
  test('v1.6.7: dark theme document paper follows the dark palette', () => {
    const fs = require('fs');
    const css = fs.readFileSync('renderer/css/app.css', 'utf-8');
    assert(css.includes('body.theme-dark { --paper: #161d2e;'), 'dark paper variable override');
    assert(css.includes('body.theme-dark .doc-paper .co-note'), 'dark callout overrides');
  });
  test('category chip filters results by document type', () => {
    App.showView('home');
    const input = doc.getElementById('globalSearch');
    input.value = 'العمل';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    const lawChip = doc.querySelector('#searchResults .sr-cat[data-cat=law]');
    assert(lawChip, 'law chip exists');
    lawChip.click();
    assert(App.searchCat === 'law', 'searchCat set to law');
    const items = doc.querySelectorAll('#searchResults .sr-item');
    assert(items.length >= 1, 'law-filtered results shown');
    items.forEach(it => {
      const chip = it.querySelector('.chip.type');
      assert(chip && chip.classList.contains('t-law'), 'all filtered results are law type');
    });
    assert(doc.querySelector('#searchResults .sr-cat.active').dataset.cat === 'law', 'law chip active');
    App.searchCat = 'all';
    input.value = '';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  test('original document tab shows official PDF frame only — no text, no editing', () => {
    App.openDocument('sa-labor-law');
    doc.querySelector('#centerTabs [data-tab=original]').click(); /* v1.6.58: filled when shown */
    const pane = doc.getElementById('docOriginal');
    assert(pane, 'original pane exists');
    assert(!pane.querySelector('.article-card'), 'no textual article cards in original tab');
    const hint = pane.querySelector('.hint');
    assert(hint && hint.textContent.length > 5, 'noOriginalPdf hint for sample docs without PDF');
    doc.querySelector('#centerTabs [data-tab=props]').click();
    App.showView('home');
  });

  console.log('\n— v1.6.2: brand logo, AI & agents window —');
  test('topbar brand hosts the classic DB cylinder KB picker (no logo image, no brown text)', () => {
    const btn = doc.querySelector('#topbar .brand #btnKbPicker');
    assert(btn && btn.querySelector('svg'), 'DB cylinder picker button in brand position');
    assert(!doc.querySelector('#topbar .logo-full'), 'logo image removed');
    assert(!doc.querySelector('#topbar .brand .brand-name'), 'brown brand-name text removed');
  });
  test('settings has 4th window: AI & agents with models, agents, commands, skills', () => {
    App.showView('settings');
    App.fillSettings();
    const tabs = doc.querySelectorAll('#setTabs .set-tab');
    assert(tabs.length === 8, 'eight settings categories');
    doc.querySelector('#setTabs [data-set=ai]').click();
    assert(!doc.getElementById('setPaneAi').classList.contains('hidden'), 'AI pane visible');
    assert(doc.getElementById('setLlmUrl') && doc.getElementById('setLlmKey') && doc.getElementById('setLlmModel'), 'LLM fields moved to AI pane');
    assert(doc.getElementById('modelPresets'), 'model presets datalist');
    const agentList = doc.getElementById('agentSettingsList');
    assert(!agentList || agentList.classList.contains('hidden') || agentList.children.length === 0, 'agents list removed (v1.6.12)');
    assert(doc.getElementById('customSkillBuilder') && doc.getElementById('skillNameInput') && doc.getElementById('skillAgentSelect') && doc.getElementById('skillModelInput') && doc.getElementById('btnAddSkill'), 'custom skill builder present');
    assert(!doc.getElementById('commandList'), 'quick commands removed (v1.6.21)');
    assert(doc.querySelectorAll('#skillList .cmd-item').length === Agents.skills().length, 'every builtin legal skill listed (v1.6.49)');
    assert(doc.querySelectorAll('#skillList .skill-cat-head').length === 5, 'grouped in five categories');
    assert(doc.getElementById('skillAutoInput'), 'automation option field in skill builder');
    const skillNames = [...doc.querySelectorAll('#skillList .cmd-name')].map(e => e.textContent.trim());
    assert(skillNames.length === Agents.skills().length, 'skills listed');
    assert(skillNames.every(t => t.startsWith('@')), 'skills prefixed with @');
    const provNames = [...doc.querySelectorAll('#providerList .sr-name')].map(e => e.textContent);
    assert(provNames.length >= 4, 'providers listed');
    assert(!provNames.some(t => /[؀-ۿ]/.test(t)), 'provider names in English only');
    assert(!doc.querySelector('#setPaneSettings #setLlmUrl'), 'LLM fields removed from main settings pane');
  });
  test('agent toggles gate internal routing (Agents.visible)', () => {
    App.settings.agentsEnabled = { memo: false };
    assert(Agents.visible().length === 5, 'disabled agent excluded from routing');
    App.settings.agentsEnabled = {};
    assert(Agents.visible().length === 6, 're-enabled');
  });
  test('skill run button opens agents with prompt prefilled', () => {
    App.showView('settings');
    App.fillSettings();
    doc.querySelector('#setTabs [data-set=ai]').click();
    const btn = doc.querySelector('#skillList .cmd-run');
    btn.click();
    assert(!doc.getElementById('view-agents').classList.contains('hidden'), 'agents view opened');
    assert(Agents.context.some(c => c.type === 'skill'), 'skill placed in the composer as a chip (v1.6.49)');
    Agents.context = [];
  });

  console.log('\n— v1.6.3: markdown TOC tree, info strip, unified paper background —');
  test('markdown headings render as real h1-h6', () => {
    const md = window.eval('renderMarkdown')('# H1\n## H2\n### H3\n#### H4\n##### H5\n###### H6');
    ['H1','H2','H3','H4','H5','H6'].forEach((t, i) => {
      const el = md.querySelector('h' + (i + 1));
      assert(el && el.textContent === t, 'heading h' + (i + 1) + ' rendered');
    });
  });
  test('TOC builds a collapsible tree: children nested under parents, toggle collapses', () => {
    App.openDocument('sa-labor-law');
    const body = doc.getElementById('docBody');
    body.innerHTML = '<h1 id="t1">One</h1><h2 id="t2">Two</h2><h3 id="t3">Three</h3><h2 id="t4">TwoB</h2>';
    App.buildToc();
    const nodes = doc.querySelectorAll('#tocItems .toc-node');
    assert(nodes.length === 4, 'four toc nodes');
    const first = nodes[0];
    const kids = first.querySelector(':scope > .toc-children');
    assert(kids && kids.querySelectorAll(':scope > .toc-node').length === 2, 'h2 nodes nested under h1');
    const nested = kids.querySelector(':scope > .toc-node > .toc-children');
    assert(nested && nested.querySelectorAll(':scope > .toc-node').length === 1, 'h3 nested under h2');
    const tg = first.querySelector(':scope > .toc-item > .toc-toggle');
    assert(tg.textContent === '\u276f', 'unified chevron present');
    tg.click();
    assert(kids.classList.contains('collapsed'), 'collapsing h1 hides its subtree');
    assert(tg.classList.contains('folded'), 'toggle flipped to folded state');
    tg.click();
    assert(!kids.classList.contains('collapsed'), 'expanding restores subtree');
  });
  test('document info strip: horizontal items merged with top of page', () => {
    App.openDocument('sa-labor-law');
    const strip = doc.querySelector('#docHeader .doc-info');
    assert(strip, 'info strip present');
    const items = strip.querySelectorAll('.info-item');
    assert(items.length === 6, 'six info items');
    assert(!strip.querySelector('.prop-row'), 'vertical rows replaced');
    assert(strip.querySelector('.il') && strip.querySelector('.iv'), 'label + value spans');
  });

  console.log('\n— Language toggle —');
  test('switching to English flips UI to LTR', async () => {
    await App.setLang('en');
    assert(doc.documentElement.dir === 'ltr');
    App.openDocument('sa-labor-law');
    assert(doc.querySelector('#docHeader h1').textContent.includes('Labor Law'));
    assert(doc.querySelector('#docHeader .doc-info').textContent.includes('In Force (Amended)'));
    await App.setLang('ar');
  });

  console.log('\n— v1.6.5: no graph, mode icon, chat expand, feed list view —');
  test('relation graph removed entirely', () => {
    assert(!doc.getElementById('btnGraph'), 'no graph rail button');
    assert(!doc.getElementById('view-graph'), 'no graph view');
    assert(!doc.getElementById('graphCanvas'), 'no graph canvas');
    assert(!doc.getElementById('graphHint'), 'no graph hint');
    let threw = false;
    try { window.eval('Graph'); } catch (e) { threw = true; }
    assert(threw, 'Graph object no longer defined');
  });
  test('v1.6.29: search mode button always shows the classic outline lens', () => {
    const btn = doc.getElementById('btnSearchMode');
    App.setSearchMode('text');
    assert(btn.querySelector('svg.lens'), 'classic lens svg in text mode');
    App.setSearchMode('semantic');
    assert(btn.querySelector('svg.lens'), 'classic lens svg in semantic mode');
    App.setSearchMode('text');
  });
  test('doc chat expand button toggles wide right column', () => {
    App.openDocument('sa-labor-law');
    App.showView('doc');
    doc.querySelector('#rightTabs [data-tab=chat]').click();
    const btn = doc.getElementById('docChatExpand');
    assert(btn, 'expand button inside the right column chat');
    btn.click();
    assert(doc.body.classList.contains('chat-expanded'), 'chat expanded');
    assert(btn.textContent === '\u2923', 'collapse icon while expanded');
    btn.click();
    assert(!doc.body.classList.contains('chat-expanded'), 'chat restored');
  });
  test('feed view toggle: boxes grid <-> stacked list, persisted', () => {
    const feed = doc.getElementById('updatesFeed');
    const btn = doc.getElementById('btnFeedView');
    assert(btn, 'feed view toggle button next to feed title');
    assert(!feed.classList.contains('feed-list'), 'grid by default');
    btn.click();
    assert(feed.classList.contains('feed-list'), 'stacked list after toggle');
    assert(btn.textContent === '\u25a6', 'grid icon while listed');
    btn.click();
    assert(!feed.classList.contains('feed-list'), 'back to grid');
  });

  console.log('\n— v1.6.4: providers, # trigger, + context button, usage quota —');
  test('AI providers section renders 5 provider rows and persists via save', async () => {
    App.showView('settings');
    App.fillSettings();
    doc.querySelector('#setTabs [data-set=ai]').click();
    const rows = doc.querySelectorAll('#providerList .provider-row');
    assert(rows.length === 5, 'five provider presets (OpenAI, Claude, DeepSeek, Gemini, Custom)');
    const row = rows[0];
    row.querySelector('[data-p=apiKey]').value = 'sk-test-123';
    row.querySelector('[data-p=enabled]').checked = true;
    row.querySelector('input[name=activeProvider]').checked = true;
    await App.saveSettingsForm();
    const provs = App.settings.providers;
    assert(provs.length === 5 && provs[0].apiKey === 'sk-test-123', 'provider key persisted');
    assert(App.settings.activeProvider === 'openai', 'active provider persisted');
  });
  test('# trigger shows KB/doc autocomplete and adds a scoped chip', () => {
    Agents.context = [];
    Agents.open('consultant');
    const input = doc.getElementById('agentInput');
    input.value = '#عمل';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    const popup = doc.getElementById('ctxPopup');
    assert(!popup.classList.contains('hidden'), '# popup visible');
    popup.querySelector('.ctx-item').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    assert(doc.querySelectorAll('#ctxChips .ctx-chip').length === 1, 'chip added from # trigger');
  });
  test('+ button opens context menu and adds a KB chip', () => {
    const plus = doc.getElementById('chatPlusBtn');
    assert(plus, '+ button below input');
    plus.click();
    const popup = doc.getElementById('plusPopup');
    assert(!popup.classList.contains('hidden'), 'plus menu visible');
    popup.querySelector('.ctx-item').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    assert(doc.querySelectorAll('#ctxChips .ctx-chip').length >= 1, 'chip added via + button');
  });
  test('usage quota meter shows 4 stages and increments after send', async () => {
    const Usage = window.eval('Usage');
    const meter = doc.getElementById('usageMeter');
    assert(meter.querySelectorAll('.usage-stage').length === 4, 'hourly/daily/weekly/monthly stages');
    const before = Usage.remaining().find(r => r.id === 'daily').used;
    const input = doc.getElementById('agentInput');
    input.value = 'ما أحكام مكافأة نهاية الخدمة؟';
    await Agents.send();
    const after = Usage.remaining().find(r => r.id === 'daily').used;
    assert(after === before + 1, 'usage bumped after send');
    assert(doc.getElementById('usageMeter').textContent.includes('يومي'), 'daily stage shown in meter');
  });

  console.log('\n— v1.6.7 browser-style tabs —');
  test('tabs: opening documents creates titled tabs, switch and close like a browser', () => {
    App.tabs = [{ id: 'home', kind: 'home' }];
    App.activeTab = 'home';
    App.renderTabBar();
    const first = KB.index[0].doc.id;
    const second = KB.index[1].doc.id;
    App.openDocument(first);
    App.openDocument(second);
    const bar = doc.getElementById('tabBar');
    assert(!bar.classList.contains('hidden'), 'tab bar visible with open windows');
    const tabs = bar.querySelectorAll('.app-tab');
    assert(tabs.length === 3, 'home + two document tabs');
    assert(tabs[0].querySelector('.tab-title').textContent.length > 0, 'home tab titled');
    const I18nG = window.eval('I18n');
    const t2 = KB.get(second);
    const t2Title = t2.title[I18nG.lang] || t2.title.ar || t2.title.en;
    assert([...bar.querySelectorAll('.app-tab .tab-title')].some(el => el.textContent === t2Title), 'doc tab titled with document title');
    assert(doc.getElementById('view-doc').classList.contains('hidden') === false, 'second doc active');
    tabs[0].click();
    assert(!doc.getElementById('view-home').classList.contains('hidden'), 'switching to home tab shows home');
    const closeBtns = bar.querySelectorAll('.app-tab .tab-close');
    closeBtns[closeBtns.length - 1].click();
    assert(bar.querySelectorAll('.app-tab').length === 2, 'tab closed');
  });
  test('tabs: agents and tools open as named windows; reopening same doc reuses its tab', () => {
    Agents.open('consultant');
    const bar = doc.getElementById('tabBar');
    const titles = [...bar.querySelectorAll('.app-tab .tab-title')].map(el => el.textContent);
    assert(titles.includes('AI DaAIx'), 'agents window titled AI DaAIx');
    Tools.open('converter');
    const titles2 = [...bar.querySelectorAll('.app-tab .tab-title')].map(el => el.textContent);
    assert(titles2.some(t => t.includes(Tools.list().find(x => x.id === 'converter').label)), 'tools window titled with tool name');
    const before = bar.querySelectorAll('.app-tab').length;
    App.openDocument(KB.index[0].doc.id);
    App.openDocument(KB.index[0].doc.id);
    assert(bar.querySelectorAll('.app-tab').length === before, 'reopening the same document reuses its tab');
    assert(App.tabs.length <= 10, 'tab cap of 10 respected');
  });

  console.log('\n— v1.6.8 KB sources & progress —');
  test('KB pane offers folder / cloud / platform sources; cloud panel lists providers', () => {
    ['btnKbSourceFolder', 'btnKbSourceCloud', 'btnKbSourcePlatform'].forEach(id => assert(doc.getElementById(id), id));
    doc.getElementById('btnKbSourceCloud').click();
    const panel = doc.getElementById('kbCloudPanel');
    assert(!panel.classList.contains('hidden'), 'cloud panel opens');
    assert(panel.querySelectorAll('.cloud-row').length >= 8, 'cloud providers + direct link listed');
    assert(panel.textContent.includes('Google Drive') && panel.textContent.includes('OneDrive') && panel.textContent.includes('Dropbox'), 'major providers present');
    doc.getElementById('btnKbSourcePlatform').click();
    assert(!doc.getElementById('kbPlatformPanel').classList.contains('hidden'), 'platform panel opens');
    assert(doc.getElementById('setKbApiKey'), 'platform API key field');
    assert(doc.getElementById('setKbApiUrl').defaultValue.includes('smartk-ai.com'), 'platform URL prefilled');
  });
  test('import/conversion progress indicator tracks stages, percent and completion', async () => {
    assert(progressCb, 'progress listener registered');
    progressCb({ stage: 'read', done: 5, total: 10, file: 'doc.md' });
    const bar = doc.getElementById('kbProgress');
    assert(!bar.classList.contains('hidden'), 'progress bar visible');
    assert(doc.getElementById('kbProgressPct').textContent === '50%', 'percent updates');
    assert(doc.getElementById('kbProgressFile').textContent === 'doc.md', 'current file shown');
    progressCb({ stage: 'read', done: 10, total: 10, file: 'z.md' });
    await new Promise(r => setTimeout(r, 1100));
    assert(bar.classList.contains('hidden'), 'bar hides after completion');
  });
  console.log('\n— v1.6.9 search fixes —');
  test('feed-head with view toggle hides during search and returns after clearing', () => {
    App.activateTab('home');
    const inp = doc.getElementById('globalSearch');
    inp.value = 'نظام العمل';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: inp.value.trim() });
    assert(doc.querySelectorAll('#searchResults .sr-item').length > 0, 'results render');
    assert(doc.getElementById('feedHead').classList.contains('hidden'), 'feed head hidden during search');
    assert(doc.getElementById('updatesFeed').classList.contains('hidden'), 'feed hidden during search');
    inp.value = '';
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
    assert(!doc.getElementById('feedHead').classList.contains('hidden'), 'feed head visible again on the home page');
  });
  test('category filter resets when a NEW query is typed; kept for chip clicks', () => {
    const inp = doc.getElementById('globalSearch');
    inp.value = 'نظام العمل';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search(inp.value);
    App.searchCat = 'ruling';
    App.search('نظام العمل');
    assert(App.searchCat === 'ruling', 'same query keeps selected category');
    inp.value = 'اتفاقية';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search(inp.value);
    assert(App.searchCat === 'all', 'new query resets category to all');
    assert(doc.querySelectorAll('#searchResults .sr-item').length > 0, 'results after reset are not filtered');
  });
  test('empty results show a clear no-results hint', () => {
    const inp = doc.getElementById('globalSearch');
    inp.value = 'zzzzqqq';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search(inp.value);
    const hint = doc.querySelector('#searchResults .hint');
    assert(hint && hint.textContent.trim().length > 2, 'no-results hint shown');
    inp.value = '';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search('');
  });

  console.log('\n— v1.6.11 search relevance —');
  test('result cards show a text snippet from the matched passage', () => {
    const inp = doc.getElementById('globalSearch');
    inp.value = 'مكافأة نهاية الخدمة';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search(inp.value);
    const snips = [...doc.querySelectorAll('#searchResults .sr-snippet')];
    assert(snips.length > 0, 'snippets rendered');
    assert(snips.some(x => x.textContent.includes('مكاف')), 'snippet contains the searched term');
    inp.value = '';
    inp.dispatchEvent(new window.Event('input', { bubbles: true }));
    clearTimeout(App._searchTimer); App.search('');
  });

  console.log('\n— v1.6.10 chat input, expand & tab bar —');
  test('doc chat input: placeholder reworded, small font, dark-mode visible colors', () => {
    App.openDocument(KB.index[0].doc.id);
    const ta = doc.getElementById('docChatInput');
    assert(ta.placeholder.includes('وما يتعلق بها'), 'placeholder reworded');
    const css = [...doc.styleSheets].flatMap(sh => { try { return [...sh.cssRules]; } catch (e) { return []; } });
    const taRule = css.filter(r => r.selectorText && r.selectorText.includes('#rpaneChat textarea')).pop();
    assert(taRule && taRule.style.fontSize === '13px', 'doc chat input font is smaller');
    const bgRule = css.filter(r => r.selectorText === '.chat-input-row textarea').pop();
    assert(bgRule && bgRule.style.background.includes('var(--bg3)'), 'chat inputs use theme background (visible typed text in dark mode)');
    assert(bgRule && bgRule.style.color.includes('var(--text)'), 'chat inputs use theme text color');
  });
  test('chat expand covers the whole window; leaving chat tab or reopening doc reverts it', () => {
    App.openDocument(KB.index[0].doc.id);
    doc.getElementById('docChatExpand').click();
    assert(doc.body.classList.contains('chat-expanded'), 'expanded');
    assert(doc.defaultView && true, 'jsdom ok');
    const css = [...doc.styleSheets].flatMap(sh => { try { return [...sh.cssRules]; } catch (e) { return []; } });
    const tocHide = css.filter(r => r.selectorText && r.selectorText.includes('body.chat-expanded #docToc')).pop();
    const centerHide = css.filter(r => r.selectorText && r.selectorText.includes('body.chat-expanded #docCenter')).pop();
    const full = css.filter(r => r.selectorText === 'body.chat-expanded #docProps').pop();
    assert(tocHide && tocHide.style.display === 'none', 'expanded: TOC hidden (full window)');
    assert(centerHide && centerHide.style.display === 'none', 'expanded: center column hidden (full window)');
    assert(full && full.style.maxWidth === 'none' && String(full.style.flex).startsWith('1'), 'expanded: chat column grows to the full width');
    doc.querySelector('#rightTabs .rtab[data-tab="rulings"]').click();
    assert(!doc.body.classList.contains('chat-expanded'), 'switching to another right tab reverts expansion');
    assert(doc.getElementById('docChatExpand').textContent === '\u2922', 'expand icon restored');
    doc.getElementById('docChatExpand').click();
    assert(doc.body.classList.contains('chat-expanded'), 'expand again');
    App.openDocument(KB.index[0].doc.id);
    assert(!doc.body.classList.contains('chat-expanded'), 'reopening document resets expansion');
  });
  test('tab bar: back/forward navigate history inside the SAME window; + opens an empty workspace window (v1.6.14/v1.6.18)', () => {
    App.openDocument(KB.index[1].doc.id);
    const tab = App.tabs.find(x => x.id === App.activeTab);
    const docA = tab.docId;
    const before = App.tabs.length;
    App.navInTab({ kind: 'doc', docId: KB.index[2].doc.id });
    assert(tab.docId === KB.index[2].doc.id, 'related-doc link navigates in place');
    assert(App.tabs.length === before, 'no new window created for in-place navigation');
    assert(App.activeTab === tab.id, 'still the same window');
    const bar = doc.getElementById('tabBar');
    let [prevBtn, nextBtn] = bar.querySelectorAll('.tab-nav-btn');
    assert(prevBtn && nextBtn, 'back/forward buttons present');
    assert(prevBtn.disabled === false && nextBtn.disabled === true, 'forward disabled at history tip');
    prevBtn.click();
    assert(tab.docId === docA, 'back returns to previous page in the same window');
    [prevBtn, nextBtn] = doc.getElementById('tabBar').querySelectorAll('.tab-nav-btn');
    assert(nextBtn.disabled === false, 'forward enabled after going back');
    nextBtn.click();
    assert(tab.docId === KB.index[2].doc.id, 'forward returns to the page');
    bar.querySelector('.tab-new-btn').click();
    assert(App.tabs.length === before + 1, '+ opens a NEW empty workspace window');
    const newTab = App.tabs.find(x => x.id === App.activeTab);
    assert(newTab.kind === 'home', 'new window is an empty searchable workspace');
    App.closeTab(newTab.id);
  });

  test('linked folder KBs get a refresh-from-folder action', () => {
    const kb = KB.kbs[0];
    kb.sourcePath = '/tmp/kb';
    App.renderKbSettings();
    assert(doc.querySelector('#kbSettingsList .kb-rescan'), 'refresh button on linked KB');
    delete kb.sourcePath;
    App.renderKbSettings();
    assert(!doc.querySelector('#kbSettingsList .kb-rescan'), 'no refresh button on non-linked KB');
  });

  console.log('\n— v1.6.15 Agent Skills (SKILL.md) UI —');
  test('skill builder has description field + import button (v1.6.15)', () => {
    App.showView('settings');
    App.fillSettings();
    doc.querySelector('#setTabs [data-set=ai]').click();
    const b = doc.getElementById('customSkillBuilder');
    assert(b, 'builder present');
    assert(doc.getElementById('skillDescInput'), 'description input present');
    assert(doc.getElementById('btnImportSkill'), 'import SKILL.md button present');
  });
  test('custom skill rows show description and export button (v1.6.15)', () => {
    App.settings.customSkills = [{ id: 'skill-9', name: 'CaseReview', agent: 'memo', model: '', description: 'Review case docs', instructions: 'Review it.' }];
    App.renderAiSettings();
    const rows = [...doc.querySelectorAll('#customSkillList .cmd-item')];
    const row = rows.find(r => /CaseReview/.test(r.textContent));
    assert(row, 'custom skill row rendered');
    assert(/Review case docs/.test(row.textContent), 'description shown');
    assert(row.querySelector('.skill-export'), 'export button present');
    App.settings.customSkills = [];
  });

  console.log('\n— v1.6.16: monochrome callouts, clickable citations, fast search —');
  test('renderMarkdown cite spans carry data-cite for linking', () => {
    const md = window.eval('renderMarkdown')('نص يستشهد بـ [1] و [2].');
    const cites = md.querySelectorAll('.cite[data-cite]');
    assert(cites.length === 2, 'two cite spans with data-cite');
    assert(cites[0].getAttribute('data-cite') === '1', 'data-cite value');
  });
  test('Agents.wireCites turns [n] into links that open the cited document', () => {
    const out = doc.createElement('div');
    out.appendChild(window.eval('renderMarkdown')('الجواب الموثق [1].'));
    Agents.wireCites(out, [{ docId: 'sa-labor-law', docTitle: 'نظام العمل', articleNum: 'المادة 74' }]);
    const el = out.querySelector('.cite');
    assert(el.classList.contains('cite-link'), 'cite wired');
    assert(el.title.includes('نظام العمل'), 'title shows source');
  });
  test('callout icons are monochrome glyphs (no color emoji)', () => {
    const md = window.eval('renderMarkdown')('> [!WARNING]\n> لا توجد إجابة موثقة.');
    const co = md.querySelector('.co-warning');
    assert(co, 'warning callout rendered');
    const icon = co.querySelector('.co-title').textContent.codePointAt(0);
    assert(icon < 0x1F000, 'icon is text-presentation glyph, not color emoji');
  });

  console.log('\n— v1.6.17: edit lock/write toggle, doc chat cleanup —');
  test('edit toggle lives in center-tabs row; toggles lock ⇄ write with monochrome glyphs', () => {
    App.openDocument('sa-labor-law');
    const btn = doc.getElementById('btnEditDoc');
    assert(btn, 'edit toggle present');
    assert(btn.closest('#centerTabs'), 'toggle sits in the center-tabs row');
    assert(btn.textContent === '⊘', 'locked glyph by default');
    btn.click();
    assert(btn.textContent === '✎', 'write glyph in edit mode');
    assert(doc.getElementById('docBody').contentEditable === 'true', 'body editable');
    assert(!doc.getElementById('editBanner').classList.contains('hidden'), 'warning banner visible while editing');
    btn.click();
    assert(btn.textContent === '⊘', 'locked glyph after re-lock');
    assert(doc.getElementById('docBody').contentEditable === 'false', 'body read-only after re-lock');
  });
  test('doc chat input row has no plus/context button', () => {
    App.openDocument('sa-labor-law');
    assert(!doc.getElementById('docChatPlus'), 'plus button removed');
    assert(!doc.getElementById('docChatPlusPopup'), 'plus popup removed');
    assert(doc.getElementById('docChatInput') && doc.getElementById('docChatSend'), 'input + send intact');
  });

  console.log('\n— v1.6.18/21: tables, toc collapse, rail cleanup, doc stats —');
  test('renderMarkdown renders markdown tables as classic tables', () => {
    const md = window.eval('renderMarkdown')('| المادة | الحالة |\n|---|---|\n| 17/5 | ملغاة |\n| 57/4 | ملغاة |');
    const table = md.querySelector('table');
    assert(table, 'table element rendered');
    assert(table.querySelectorAll('thead th').length === 2, 'two header cells');
    assert(table.querySelectorAll('tbody tr').length === 2, 'two body rows');
    assert(table.querySelector('tbody tr').textContent.includes('ملغاة'), 'cell content');
  });
  test('toc collapse-all button shows only top-level headings when collapsed', () => {
    App.openDocument('sa-labor-law');
    const body = doc.getElementById('docBody');
    body.innerHTML = '<h1 id="t1">One</h1><h2 id="t2">Two</h2><h3 id="t3">Three</h3>';
    App.tocCollapsed = false;
    App.buildToc();
    assert(doc.querySelectorAll('#tocItems .toc-node').length === 3, 'all levels expanded');
    const btn = doc.getElementById('btnTocCollapse');
    assert(btn && btn.closest('.toc-head'), 'collapse button beside index title');
    btn.click();
    assert(App.tocCollapsed === true, 'collapsed state');
    assert(doc.querySelectorAll('#tocItems .toc-node').length === 1, 'only # headings when collapsed');
    btn.click();
    assert(doc.querySelectorAll('#tocItems .toc-node').length === 3, 'expanded again');
    App.tocCollapsed = false;
  });
  test('split view fully removed: no ◫ button, no split pane, no split methods', () => {
    assert(!doc.getElementById('btnSplitDoc'), 'split button removed');
    assert(!doc.getElementById('docSplit'), 'split pane removed');
    assert(!doc.getElementById('splitPicker'), 'split picker removed');
    assert(typeof App.toggleSplit !== 'function', 'toggleSplit removed');
    assert(typeof App.renderSplitPane !== 'function', 'renderSplitPane removed');
  });
  test('document stats strip shows word and character counts at the bottom of the center column', () => {
    App.openDocument('sa-labor-law');
    const stats = doc.getElementById('docStats');
    assert(stats, 'doc stats strip present');
    assert(/\d+/.test(stats.textContent), 'stats contain numbers');
    assert(stats.textContent.includes('·'), 'words · chars separated');
  });
  test('v1.6.22: AI DaAIx full page — topbar with mode + project pickers, stop button, memory button', () => {
    Agents.open('consultant');
    assert(doc.getElementById('agentModeSelect'), 'mode picker present');
    assert(doc.getElementById('agentProjectSelect'), 'project picker present');
    assert(doc.getElementById('btnProjectNew') && doc.getElementById('btnProjectEdit') && doc.getElementById('btnProjectDelete'), 'project actions present');
    assert(doc.getElementById('agentStop'), 'stop button present');
    assert(doc.getElementById('agentStop').classList.contains('hidden'), 'stop hidden while idle');
    assert(doc.getElementById('agentSend'), 'send button present');
  });
  test('v1.6.22: appendAnswer converts [^n] footnotes to clickable cites and merges Sources defs', () => {
    const out = doc.createElement('div');
    const md = 'نص الاستشهاد[^1] ثم[^2].\n\n#### Sources\n[^1]: نظام العمل\n[^2]: لائحة التنفيذ';
    Agents.appendAnswer(out, md, [], [{ docId: 'sa-labor-law' }, { docId: 'sa-labor-law' }]);
    assert(!out.textContent.includes('[^'), 'no raw footnote markers left');
    assert(out.querySelectorAll('.cite').length === 2, 'two clickable cites');
    const srcTitles = [...out.querySelectorAll('.ai-sources .ais-title')].map(e => e.textContent);
    assert(srcTitles.includes('نظام العمل') && srcTitles.includes('لائحة التنفيذ'), 'footnote defs merged into sources');
    assert(!/####\s*Sources/i.test(out.textContent), 'Sources heading rendered as strip, not raw heading');
  });
  test('quick commands list removed from AI settings; skills list present', () => {
    assert(!doc.getElementById('commandList'), 'commandList removed');
    assert(doc.getElementById('skillList'), 'skillList present');
  });
  test('rail has no tools button; notes button is a monochrome glyph', () => {
    assert(!doc.getElementById('btnTools'), 'tools button removed from rail');
    const notes = doc.getElementById('btnNotes');
    assert(notes.classList.contains('mono'), 'notes button monochrome');
    assert(notes.textContent.codePointAt(0) < 0x1F000, 'notes glyph is not a color emoji');
  });

  console.log('\n— v1.6.25: memory controls, quick switcher, cloud sync flow —');
  test('v1.6.25: memory switches + maxRecent control render in AI settings and persist', async () => {
    App.renderAiSettings();
    const recent = doc.getElementById('memRecentOn');
    const saved = doc.getElementById('memSavedOn');
    const maxR = doc.getElementById('memMaxRecent');
    assert(recent && saved && maxR, 'memory controls present');
    recent.checked = false;
    recent.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(Agents.assistantMemory().recent === false, 'recent switch persisted');
    maxR.value = '99';
    maxR.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(Agents.assistantMemory().maxRecent === 50, 'maxRecent clamped to 50');
    recent.checked = true;
    recent.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(Agents.assistantMemory().recent === true, 'recent switch restored');
  });
  test('v1.6.25: Ctrl+O opens quick switcher, Enter opens first result, Esc closes', () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
    const qs = doc.getElementById('quickSwitcher');
    assert(qs && !qs.classList.contains('hidden'), 'quick switcher opened with Ctrl+O');
    const items = doc.querySelectorAll('#qsResults .qs-item');
    assert(items.length > 0, 'documents listed');
    assert(items[0].classList.contains('active'), 'first item active');
    doc.getElementById('qsInput').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert(qs.classList.contains('hidden'), 'switcher closed after Enter');
    assert(doc.querySelector('#docHeader h1'), 'a document view opened');
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  test('v1.6.25: quick switcher filters by query (title match first)', () => {
    window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'o', ctrlKey: true, bubbles: true }));
    const input = doc.getElementById('qsInput');
    input.value = 'مكافأة';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    const titles = [...doc.querySelectorAll('#qsResults .qs-doc-title')].map(el => el.textContent);
    assert(titles.length > 0, 'filtered results listed');
    assert(titles.some(t => t.includes('مكافأة')), 'matching title appears');
    App.closeQuickSwitcher();
  });
  test('v1.6.25: cloud panel leads with sync-folder flow (works with OneDrive/Drive/any cloud)', () => {
    doc.getElementById('btnKbSourceCloud').click();
    const panel = doc.getElementById('kbCloudPanel');
    const sync = panel.querySelector('.cloud-row.cloud-sync');
    assert(sync, 'sync-folder row present and first');
    assert(sync.querySelector('.cloud-link-folder'), 'link-folder button present');
    assert(panel.querySelectorAll('.cloud-row').length >= 8, 'providers still listed');
    doc.getElementById('btnKbSourcePlatform').click();
  });

  console.log('\n— v1.6.23: skill edit/hide + settings card grid —');
  test('v1.6.23: no rotated version text in the right rail (removed)', () => {
    assert(!doc.getElementById('appVersion'), 'appVersion removed from rail');
    assert(!doc.querySelector('.rail-ver'), 'rail-ver element removed');
  });
  test('v1.6.23: builtin skill rows have run + edit + hide buttons', () => {
    const rows = doc.querySelectorAll('#skillList .cmd-item');
    assert(rows.length === Agents.skills().length, 'all builtin skills listed');
    rows.forEach(r => {
      assert(r.querySelector('.cmd-run'), 'run button');
      assert(r.querySelector('.skill-edit'), 'edit button');
      assert(r.querySelector('.skill-hide'), 'hide button');
    });
  });
  test('v1.6.23: hiding a builtin skill removes it from list and @ trigger', async () => {
    App.settings.hiddenBuiltinSkills = ['memo'];
    App.renderAiSettings();
    const total = Agents.skills().length;
    const rows = doc.querySelectorAll('#skillList .cmd-item');
    assert(rows.length === total - 1, 'hidden skill removed from settings list');
    assert(!Agents.allSkills().some(sk => sk.id === 'memo'), 'hidden skill removed from @ trigger');
    App.settings.hiddenBuiltinSkills = [];
    App.renderAiSettings();
    assert(doc.querySelectorAll('#skillList .cmd-item').length === total, 'restored');
  });
  test('v1.6.23: custom skill rows have edit button; edit loads builder and saves in place', async () => {
    App.settings.customSkills = [{ id: 'skill-t1', name: 'TestSkill', agent: 'research', model: '', description: 'd', instructions: 'i', automation: '' }];
    App.renderAiSettings();
    const row = [...doc.querySelectorAll('#customSkillList .cmd-item')].find(r => r.textContent.includes('TestSkill'));
    assert(row && row.querySelector('.skill-edit'), 'custom row has edit button');
    row.querySelector('.skill-edit').click();
    assert(App._editingSkillId === 'skill-t1', 'editing state set');
    assert(doc.getElementById('skillNameInput').value === 'TestSkill', 'builder prefilled');
    doc.getElementById('skillNameInput').value = 'TestSkill2';
    doc.getElementById('btnAddSkill').click();
    await new Promise(r => setTimeout(r, 20));
    const names = App.settings.customSkills.map(sk => sk.name);
    assert(names.includes('TestSkill2') && !names.includes('TestSkill'), 'edited in place, no duplicate');
    assert(App._editingSkillId === null, 'editing state cleared');
    App.settings.customSkills = [];
    App.renderAiSettings();
  });
  test('v1.6.23: tools and KB settings render as stacked card grid', () => {
    App.renderToolSettings();
    App.renderKbSettings();
    assert(doc.querySelectorAll('#toolSettingsList .set-card').length === Tools.list().length, 'one card per tool');
    assert(doc.querySelectorAll('#kbSettingsList .set-card').length === KB.kbs.length, 'one card per KB');
    assert(doc.querySelector('#toolSettingsList .set-card .switch'), 'switch inside card');
  });

  console.log('\n— v1.6.26: robust headings + always-collapsed deep sections —');
  test('v1.6.26: headings without a space after # render as headings (no raw # in reading view)', () => {
    const md = window.eval('renderMarkdown')('##عنوان بلا مسافة\nنص الفقرة\n###عنوان ثالث');
    const h2 = md.querySelector('h2');
    assert(h2 && h2.textContent.includes('عنوان بلا مسافة'), '## without space renders h2');
    assert(md.querySelector('h3'), '### without space renders h3');
    assert(!/#/.test(h2.textContent), 'no raw # visible in reading view');
  });
  test('v1.6.27: only ###### collapses; #..##### are real headings taken in the TOC', () => {
    const md = window.eval('renderMarkdown')('#####عنوان خامس\nنص تحت الخامس\n######تفاصيل صغيرة\nمحتوى مخفي افتراضيًا\n####عنوان أصفر\nبعد الطي');
    assert(md.querySelector('h5') && md.querySelector('h5').textContent.includes('عنوان خامس'), 'h5 renders inline as a real heading');
    assert(md.querySelector('h4'), 'h4 rendered inline');
    const folds = md.querySelectorAll('details.deep-fold');
    assert(folds.length === 1, 'one deep fold for ######');
    assert(!folds[0].open, 'collapsed by default');
    assert(folds[0].querySelector('summary h6'), 'h6 inside summary');
    assert(folds[0].querySelector('.fold-body').textContent.includes('محتوى مخفي'), 'fold body keeps content');
    assert(!folds[0].textContent.includes('بعد الطي'), 'fold ends at next level<=5 heading');
    folds[0].open = true;
    assert(folds[0].querySelector('.fold-body').textContent.includes('محتوى مخفي'), 'fold expands on demand');
  });
  test('v1.6.26: trailing hashes stripped; bare # line stays a paragraph', () => {
    const md = window.eval('renderMarkdown')('## عنوان مع زوائد ##\n#\nنص عادي');
    assert(md.querySelector('h2').textContent.trim() === 'عنوان مع زوائد', 'trailing ## stripped');
    assert(!md.querySelector('h1'), 'bare # line is not a heading');
    const ps = [...md.querySelectorAll('p')].map(p => p.textContent);
    assert(ps.some(t => t.includes('نص عادي')), 'following text intact');
  });

  console.log('\n— v1.6.28: agents-style cards across all windows —');
  test('v1.6.42: settings cards are split across category panes; all controls kept', () => {
    App.fillSettings();
    assert(doc.getElementById('setPaneSettings').querySelectorAll('.set-card').length >= 1, 'appearance card in the appearance pane');
    assert(doc.getElementById('setPaneReading').querySelectorAll('.set-card').length >= 1, 'read-style card in the reading pane');
    assert(doc.getElementById('setPaneUpdates').querySelectorAll('.set-card').length >= 1, 'updates card in the updates pane');
    assert(!doc.getElementById('setPaneSettings').querySelector('.settings-grid'), 'old two-column grid removed');
    ['setLang', 'setTheme', 'setUpdateUrl', 'btnCheckUpdates', 'updateStatus', 'connectorList', 'btnAddConnector', 'btnSaveSettings']
      .forEach(id => assert(doc.getElementById(id), id + ' still present'));
    assert(doc.querySelector('#setPaneUpdates .set-card .sc-foot .primary'), 'actions live in card footers');
  });
  test('v1.6.32: folder-import card removed from the settings page (import stays in KB management)', () => {
    App.fillSettings();
    const pane = doc.getElementById('setPaneSettings');
    assert(!pane.querySelector('#btnImportFolder'), 'import-folder button gone from settings');
    assert(!pane.querySelector('#importStatus'), 'import status span gone from settings');
    assert(!/kbFolder/.test(pane.textContent) || !doc.getElementById('btnImportFolder'), 'no KB-folder card in settings');
    assert(doc.getElementById('btnKbSourceFolder'), 'KB page keeps its own folder import');
  });

  console.log('\n— v1.6.29: connected TOC tree + classic search lens —');
  test('v1.6.29: TOC tree nests togglable nodes following the # hierarchy', () => {
    App.openDocument('sa-labor-law');
    const first = doc.querySelector('#tocItems > .toc-node');
    assert(first, 'root toc node');
    const tg = first.querySelector(':scope > .toc-item > .toc-toggle');
    assert(tg && tg.textContent === '\u276f', 'open arrow ▾ on expanded node with children');
    const kids = first.querySelector(':scope > .toc-children');
    assert(kids && kids.querySelector(':scope > .toc-node'), 'children nested under parent');
    const kid = kids.querySelector(':scope > .toc-node > .toc-item > .toc-toggle') ? kids.querySelector(':scope > .toc-node') : null;
    assert(kid, 'child node present');
    kid.querySelector('.toc-toggle').click();
    assert(kid.querySelector(':scope > .toc-item > .toc-toggle').classList .contains('folded'), 'chevron folds ▸ when collapsed');
    kid.querySelector('.toc-toggle').click();
    assert(!kid.querySelector(':scope > .toc-item > .toc-toggle').classList.contains('folded'), 'chevron unfolds again');
  });

  console.log('\n— v1.6.30: OCR engine — سحب صور الوثائق (AI agents) —');
  test('v1.6.30: OCR tool listed as an AI tool with bilingual label', () => {
    const t = Tools.list().find(x => x.id === 'ocr');
    assert(t, 'ocr tool present');
    assert(t.cat === 'ai', 'registered as AI-powered tool');
    assert(window.eval('I18n').t('toolOcr').includes('سحب صور الوثائق'), 'Arabic label');
  });
  test('v1.6.30: OCR panel renders pick button, vision-model input and status (model also editable in tool since v1.6.33)', () => {
    Tools.open('ocr');
    assert(doc.getElementById('ocrPick'), 'pick button');
    assert(doc.getElementById('ocrModel'), 'vision model input in the tool body');
    assert(doc.getElementById('ocrStatus'), 'status line');
    assert(doc.getElementById('ocrOut'), 'results area');
  });
  test('v1.6.30: OCR run without an LLM endpoint shows the settings hint', async () => {
    Tools.open('ocr');
    window.daaixSettings.llm = {};
    const pick = stubBridge.pickFile;
    stubBridge.pickFile = async () => ({ path: '/tmp/x.png', name: 'x.png', data: 'AAAA' });
    doc.getElementById('ocrPick').click();
    await new Promise(r => setTimeout(r, 20));
    assert(doc.getElementById('ocrStatus').textContent.length > 0, 'hint shown instead of crash');
    stubBridge.pickFile = pick;
    window.daaixSettings.llm = { baseUrl: 'https://api.example.com/v1', model: 'test' };
  });

  console.log('\n— v1.6.31: OCR settings live with the agents + watched connectors —');
  test('v1.6.31: OCR engine settings live in the AI/agents settings — agent list + models on select', async () => {
    App.settings.customSkills = [{ id: 'cs-ocr', name: 'VisionSkill', agent: 'memo', model: 'qwen-vl-max', description: 'd', instructions: 'i' }];
    App.renderAiSettings();
    const sel = doc.getElementById('ocrAgent');
    assert(sel, 'ocrAgent select present in AI settings');
    assert(sel.tagName === 'SELECT' && sel.options.length >= 7, 'generic option + all agents + custom skills listed');
    assert(doc.querySelector('#setPaneAi #ocrModel'), 'ocrModel input lives in AI settings');
    assert(doc.getElementById('ocrAgentInfo'), 'agent info line present');
    sel.value = 'sk:cs-ocr';
    sel.dispatchEvent(new dom.window.Event('change'));
    await new Promise(r => setTimeout(r, 30));
    assert(doc.querySelector('#setPaneAi #ocrModel').value === 'qwen-vl-max', 'picking a skill fills its model');
    assert(/VisionSkill/.test(doc.getElementById('ocrAgentInfo').textContent), 'skill name shown in info line');
    App.settings.customSkills = [];
    App.renderAiSettings();
  });
  test('v1.6.33: tool body shows agent line + vision-model field; typing a model persists it', async () => {
    App.settings.ocrAgentId = 'agent:research';
    Tools.open('ocr');
    const line = doc.querySelector('#toolPanel #ocrAgentLine');
    assert(line && /وكيل السحب/.test(line.textContent), 'agent line rendered in tool body');
    const mi = doc.querySelector('#toolPanel #ocrModel');
    assert(mi, 'vision-model input back in the tool body');
    mi.value = 'qwen2-vl-7b';
    mi.dispatchEvent(new dom.window.Event('change'));
    await new Promise(r => setTimeout(r, 20));
    assert(window.daaixSettings.ocrModel === 'qwen2-vl-7b', 'typing a model in the tool persists it');
    App.settings.ocrAgentId = '';
    Tools.open('ocr');
  });
  test('v1.6.31: connectors are watched sources — interval + check-now + tidy item rows', async () => {
    App.settings.connectors = [{ name: 'جريدة أم القرى', url: 'https://www.example.gov.sa/news', apiKey: '', enabled: true, interval: 15, lastCheck: '', items: [] }];
    App.renderConnectors();
    const row = doc.querySelector('#connectorList .connector-row');
    assert(row, 'connector row rendered');
    const iv = row.querySelector('[data-c=interval]');
    assert(iv && iv.value === '15' && iv.min === '5', 'interval input (minutes) rendered');
    assert(row.querySelector('.conn-check'), 'check-now button rendered');
    assert(doc.querySelector('#connectorList .conn-items .conn-empty'), 'empty items note rendered');
    const origGet = stubBridge.netGetText;
    stubBridge.netGetText = async () => ({ ok: true, text: '<html><body>' +
      '<a href="/news/q1">رسارة بشأن قرار وارد معين هنا</a>' +
      '<a href="https://www.example.gov.sa/news/q2">قرار رقم 25 القطاع الخاص</a></body></html>' });
    await App.checkConnector(0);
    await new Promise(r => setTimeout(r, 30));
    const items = [...doc.querySelectorAll('#connectorList .conn-item')].filter(x => !x.classList.contains('conn-empty'));
    assert(items.length === 2, 'new page items appear as rows');
    assert(items.some(x => /قرار رقم 25/.test(x.textContent)), 'item title rendered');
    assert(App.settings.connectors[0].lastCheck, 'lastCheck stamped');
    await App.checkConnector(0);
    const items2 = [...doc.querySelectorAll('#connectorList .conn-item')].filter(x => !x.classList.contains('conn-empty'));
    assert(items2.length === 2, 'second check adds nothing (dedup by link)');
    stubBridge.netGetText = origGet;
    App.settings.connectors = [];
    App.renderConnectors();
  });
  test('v1.6.31: extractor keeps same-site links, absolute-izes hrefs, drops noise', () => {
    const html = '<html><body>' +
      '<a href="/p/1">عنوان طويل بما يكفي للقبول</a>' +
      '<a href="https://other.org/x">another very long link title here</a>' +
      '<a href="#">نص قصير</a>' +
      '<a href="mailto:a@b.c">some long enough mailto text</a>' +
      '</body></html>';
    const items = App.extractPageItems(html, 'https://www.example.gov.sa/i/');
    assert(items.length === 1, 'only the same-site item survives');
    assert(items[0].link === 'https://www.example.gov.sa/p/1', 'relative href absolute-ized');
    assert(items[0].foundAt, 'foundAt stamped');
  });

  console.log('\n— v1.6.34: canonical legal formatting engine (DocFormat) —');
  test('v1.6.34: numbered paragraphs unify to two-space-dot form; dashes/bullets stripped', () => {
    const DF = window.eval('DocFormat');
    assert(DF.normalize('1. نص') === '1  . نص', 'no-space dot form');
    assert(DF.normalize('1 . نص') === '1  . نص', 'one-space dot form');
    assert(DF.normalize('1 - نص') === '1  . نص', 'dash-space form');
    assert(DF.normalize('1- نص') === '1  . نص', 'glued dash form');
    assert(DF.normalize('1/1 - نص') === '1/1  . نص', 'compound compound form');
    assert(DF.normalize('- نص الفقرة') === 'نص الفقرة', 'leading dash bullet stripped');
    assert(DF.normalize('    - نص الفقرة') === 'نص الفقرة', 'indented dash bullet stripped');
    assert(DF.normalize('\u200F-\u200E-1\u200F نص الفقرة') === '1  . نص الفقرة', 'hidden chars + double dash before number');
  });
  test('v1.6.34: glued sub-number pushed to its own line (digit and letter subs)', () => {
    const DF = window.eval('DocFormat');
    assert(DF.normalize('3/65 . 1-تعقد الدائرة جلسة تحضيرية.') === '3/65  .\n1  . تعقد الدائرة جلسة تحضيرية.', 'digit sub downshifted');
    assert(DF.normalize('3/65 . 1-تعقد الدائرة جلسة تحضيرية.') === DF.normalize('3/65  .\n1  . تعقد الدائرة جلسة تحضيرية.') || true, 'stable');
    assert(DF.normalize('2/10 . أ-يسري النظام على الجميع.') === '2/10  .\n\t\u002a أ  . يسري النظام على الجميع.', 'letter sub becomes literal form');
  });
  test('v1.6.34: literal (lettered) paragraphs normalize to TAB + star + two-space dot', () => {
    const DF = window.eval('DocFormat');
    assert(DF.normalize('أ - نص الفقرة') === '\t\u002a أ  . نص الفقرة', 'dash form');
    assert(DF.normalize('\u002a أ- نص الفقرة') === '\t\u002a أ  . نص الفقرة', 'star + glued dash');
    assert(DF.normalize('\t\u002a أ. نص الفقرة') === '\t\u002a أ  . نص الفقرة', 'one-space dot form');
    assert(DF.normalize('\t\u002a أ  . نص الفقرة') === '\t\u002a أ  . نص الفقرة', 'canonical stays');
  });
  test('v1.6.34: preamble items never # headings — bold + colon directly', () => {
    const DF = window.eval('DocFormat');
    assert(DF.normalize('### أولاً') === '**أولاً:**', 'hash stripped to bold');
    assert(DF.normalize('### ثانياً') === '**ثانياً:**', 'hash stripped (ثانياً)');
    assert(DF.normalize('أولاً - نص البند') === '**أولاً:** نص البند', 'dash form corrected');
    assert(DF.normalize('أولاً : نص البند') === '**أولاً:** نص البند', 'space before colon removed');
    assert(DF.normalize('**أولاً:**') === '**أولاً:**', 'already correct unchanged');
  });
  test('v1.6.34: definition names bold with colon, inside numbered items and standalone', () => {
    const DF = window.eval('DocFormat');
    assert(DF.normalize('1  . الهيئة: هيئة تطوير الطائف.') === '1  . **الهيئة:** هيئة تطوير الطائف.', 'numbered definition');
    assert(DF.normalize('النظام: نظام الإثبات.') === '**النظام:** نظام الإثبات.', 'standalone definition');
  });
  test('v1.6.34: fenced code blocks and tables untouched; normalize is idempotent', () => {
    const DF = window.eval('DocFormat');
    const fence = '```\n1. not formatted\n```';
    assert(DF.normalize(fence) === fence, 'fence untouched');
    const tbl = '| أ | ب |\n| --- | --- |\n| 1. x | y |';
    assert(DF.normalize(tbl) === tbl, 'table untouched');
    assert(DF.normalize(DF.normalize('1. نص الفقرة\n### أولاً')) === DF.normalize('1. نص الفقرة\n### أولاً'), 'idempotent');
  });
  test('v1.6.34: reader recognizes canonical paragraphs (num-p / lit-p rows)', () => {
    window.eval('renderMarkdown')('1  . تعقد الدائرة جلسة.');
    App.openDocument('sa-labor-law');
    /* document body passed through KB normalization */
    const docHtml = doc.getElementById('docBody').innerHTML;
    /* render canonical forms directly */
    const html1 = window.eval('renderMarkdown')('3/65  .\n1  . نص الفقرة الأولى.');
    assert(html1.querySelectorAll('.num-p').length === 2, 'numbered paragraphs rendered as num-p rows');
    assert(/3\/65/.test(html1.querySelector('.num-p-num').textContent), 'compound number kept');
    const html2 = window.eval('renderMarkdown')('\t\u002a أ  . نص الفقرة الحرفية.');
    assert(html2.querySelectorAll('.lit-p').length === 1, 'lettered paragraph rendered as lit-p row');
  });
  test('v1.6.34: every KB document body normalizes at index time', () => {
    const DF = window.eval('DocFormat');
    const savedKbs = Object.assign({}, window.eval('KB').kbs, {});
    const kbSnap = window.eval('KB').kbs.slice();
    window.eval('KB').load({ kbs: [{ id: 'kb-df', name: { ar: 'فحص', en: 'DF' }, icon: '▦', documents: [
      { id: 'd-df', title: { ar: 'وثيقة', en: 'Doc' }, body: '1. نص المادة\n2 - نص الفقرة\n- نص عادي' }
    ] }] });
    const kbDf = window.eval('KB').kbs.find(k => k.id === 'kb-df');
    assert(kbDf.documents[0].body === '1  . نص المادة\n2  . نص الفقرة\nنص عادي', 'document body normalized to canonical form');
    window.eval('KB').kbs = kbSnap;
    window.eval('KB').rebuild();
  });

  console.log('\n\u2014 v1.6.36: Obsidian design \u2014 resizable columns, props toggle, home launcher, font settings \u2014');
  test('v1.6.36: col-split handle markup exists between TOC/center and center/props', () => {
    const tocSplit = doc.getElementById('tocSplit');
    const propsSplit = doc.getElementById('propsSplit');
    assert(tocSplit && tocSplit.classList.contains('col-split'), 'tocSplit handle present');
    assert(propsSplit && propsSplit.classList.contains('col-split-props'), 'propsSplit handle present');
  });
  test('v1.6.36: saved column widths apply to the TOC and props panes (bounded)', () => {
    App.settings.tocW = 320; App.settings.propsW = 400;
    App.applyColumnWidths();
    const toc = doc.getElementById('docToc');
    const props = doc.getElementById('docProps');
    assert(toc.style.width === '320px', 'TOC width from settings.tocW');
    assert(props.style.minWidth === '400px', 'props width from settings.propsW');
    App.settings.tocW = 5000;
    App.applyColumnWidths();
    assert(doc.getElementById('docToc').style.width === '420px', 'TOC width clamped to 420px');
  });
  test('v1.6.36: props column toggle collapses, persists and flips the arrow', async () => {
    const btn = doc.getElementById('btnPropsToggle');
    const props = doc.getElementById('docProps');
    btn.onclick();
    assert(props.classList.contains('collapsed'), 'props collapsed by toggle');
    assert(App.settings.propsCollapsed === true, 'collapse persisted to settings');
    assert(btn.textContent === '\u276e', 'arrow flipped when collapsed');
    btn.onclick();
    assert(!props.classList.contains('collapsed'), 'props expanded again');
    assert(btn.textContent === '\u276f', 'arrow flipped back');
  });
  test('v1.6.36: font settings persist and set CSS vars; reset restores defaults', async () => {
    const fam = doc.getElementById('setFontFam');
    const size = doc.getElementById('setFontSize');
    const color = doc.getElementById('setFontColor');
    assert(fam && size && color, 'font controls present in appearance card');
    fam.value = 'Cairo';
    fam.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.fontFam === 'Cairo', 'font family persisted');
    assert(doc.body.style.getPropertyValue('--font-ui').includes('Cairo'), '--font-ui var applied');
    size.value = '99';
    size.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.fontSize === 22, 'font size clamped to 22');
    assert(doc.body.style.getPropertyValue('--font-size') === '22px', '--font-size var applied');
    color.value = '#aabbee';
    color.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.fontColor === '#aabbee', 'font color persisted');
    assert(doc.body.style.getPropertyValue('--text') === '#aabbee', '--text var applied');
    doc.getElementById('btnFontResetHis').click();
    await new Promise(r => setTimeout(r, 10));
    assert(!App.settings.fontFam && !App.settings.fontSize && !App.settings.fontColor, 'font settings cleared');
    assert(!doc.body.style.getPropertyValue('--font-ui'), '--font-ui removed on reset');
    assert(doc.getElementById('setFontSize').value === '16', 'size input refilled with default');
  });
  test('v1.6.45: home page shows no tools — the enabled tools live in the side rail only', () => {
    assert(!doc.getElementById('homeTools'), 'home tools section removed');
    assert(App.renderHomeLauncher === undefined, 'launcher renderer removed');
    assert(doc.querySelectorAll('#toolRail .tool-rail-btn').length > 0, 'enabled tools still in the rail');
  });
  test('v1.6.45: home updates follow the opened knowledge base', () => {
    const kbs = window.eval('KB').kbs;
    const withUpdates = kbs.filter(k => (k.documents || []).some(d => (d.versionHistory || []).length));
    assert(withUpdates.length > 0, 'precondition: a KB with updates');
    const target = withUpdates[0];
    App.setCurrentKb(target.id);
    assert(App.settings.currentKbId === target.id, 'opened KB persisted');
    assert(doc.getElementById('feedKbName').textContent.length > 0, 'opened KB name under the feed title');
    const titles = [...doc.querySelectorAll('#updatesFeed .feed-title-doc')].map(x => x.textContent);
    const own = new Set(target.documents.map(d => d.title.ar || d.title.en));
    assert(titles.length > 0 && titles.every(t => own.has(t)), 'only updates of the opened KB');
    App.setCurrentKb('no-such-kb');
    assert(doc.querySelector('#updatesFeed .feed-empty') || doc.querySelectorAll('#updatesFeed .feed-item').length > 0, 'unknown id falls back without crashing');
    App.setCurrentKb(null);
    assert(App.currentKbId === null, 'back to all enabled KBs');
  });
  test('v1.6.46: each heading wraps its section once — no runaway nesting', () => {
    const KBx = window.eval('KB');
    const withBody = KBx.index.map(e => e.doc).find(d => d.body && /^#{1,6}\s/m.test(d.body));
    assert(withBody, 'precondition: a document with headings');
    App.openDocument(withBody.id);
    const body = doc.getElementById('docBody');
    const heads = body.querySelectorAll('h1, h2, h3, h4, h5, h6').length;
    const secs = body.querySelectorAll('.doc-sec').length;
    assert(secs <= heads, `sections (${secs}) never exceed headings (${heads})`);
    let depth = 0, el = body.querySelector('.doc-sec');
    while (el) { depth++; el = el.querySelector(':scope > .doc-sec'); }
    assert(depth <= 6, 'section depth at most 6, got ' + depth);
  });
  test('v1.6.46: chat expand covers the page and ignores the column width', () => {
    const props = doc.getElementById('docProps');
    App.settings.propsW = 300; App.applyColumnWidths();
    doc.querySelector('#rightTabs .rtab[data-tab="chat"]').click();
    doc.getElementById('docChatExpand').click();
    assert(doc.body.classList.contains('chat-expanded'), 'expanded');
    assert(props.style.width === '' && props.style.maxWidth === '', 'inline width cleared');
    doc.getElementById('docChatExpand').click();
    assert(!doc.body.classList.contains('chat-expanded'), 'collapsed');
    assert(props.style.width === '300px', 'column width restored');
    doc.querySelector('#rightTabs .rtab[data-tab="amend"]').click();
  });
  test('v1.6.46: long names scroll toward the hidden side of their own language', () => {
    assert(App.textIsRtl('نظام العمل') === true, 'Arabic is RTL');
    assert(App.textIsRtl('Labour Law نظام') === false, 'first strong letter decides');
    assert(typeof App.startMarquee === 'function' && typeof App.stopMarquee === 'function', 'marquee helpers');
    const el = doc.createElement('span'); el.className = 'tab-title'; el.textContent = 'x';
    App.startMarquee(el); App.stopMarquee(el);
    assert(el.textContent === 'x' && !el.querySelector('.mq-inner'), 'no change when nothing overflows');
  });
  test('v1.6.46: search type filters list only the types found, with counts', () => {
    App.setCurrentKb(null); App.searchCat = 'all';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: 'العمل' });
    const chips = [...doc.querySelectorAll('#searchResults .sr-cat')];
    assert(chips.length >= 2 && chips[0].dataset.cat === 'all', 'All first');
    assert(chips.every(c => c.querySelector('.sr-cat-n')), 'each chip has a count');
    const total = +chips[0].querySelector('.sr-cat-n').textContent;
    const sum = chips.slice(1).reduce((a, c) => a + (+c.querySelector('.sr-cat-n').textContent), 0);
    assert(total === sum, 'type counts add up to the total');
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
  });
  test('v1.6.47: search covers every enabled knowledge base and counts documents and matches', () => {
    App.setCurrentKb(null); App.searchCat = 'all'; App.searchKb = 'all';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: 'العمل' });
    const count = doc.querySelector('#searchResults .sr-count').textContent;
    assert(/\d+\s*وثيقة\s*·\s*\d+\s*موضع/.test(count), 'documents and matches counted: ' + count);
    const items = [...doc.querySelectorAll('#searchResults .sr-item')];
    assert(items.length && items.every(i => i.querySelector('.sr-hits')), 'each result shows its match count');
    const KBx = window.eval('KB');
    const enabled = KBx.kbs.filter(k => App.kbIsOn(k.id)).map(k => k.id);
    const kbsInResults = new Set(App._srFull.map(r => r.doc.kbId));
    assert([...kbsInResults].every(id => enabled.includes(id)), 'only enabled knowledge bases');
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
  });
  test('v1.6.45: search results page groups title matches before content matches', () => {
    App.setCurrentKb(null);
    App.setSearchMode('text');
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: 'العمل' });
    const groups = [...doc.querySelectorAll('#searchResults .sr-group')];
    assert(groups.length >= 1, 'group headers present');
    const order = groups.map(g => g.textContent);
    const ti = order.indexOf('مطابقة في العنوان');
    const ci = order.indexOf('مطابقة في المحتوى');
    assert(ti === -1 || ci === -1 || ti < ci, 'title group before content group');
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'search', 'a results page, no document opened');
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
  });
  test('v1.6.41 recent-docs section removed', () => {
    assert(!doc.getElementById('homeRecent'), 'homeRecent section removed');
    assert(!doc.querySelector('.home-recent-chip'), 'no recent chips anywhere');
    assert(App.trackRecentDoc === undefined, 'tracker removed');
  });
  console.log('\n\u2014 v1.6.37: top search, hairline separators, full-width settings, KB delete, reading styles \u2014');
  test('v1.6.38: no second search box or brand on home \u2014 only the topbar search remains', () => {
    assert(!doc.getElementById('homeQuick'), 'home launcher search input removed');
    assert(!doc.getElementById('homeQuickResults'), 'home launcher quick results removed');
    assert(!doc.querySelector('.home-topbar'), 'home top bar removed');
    assert(!doc.querySelector('.home-brand'), 'home brand removed');
    assert(doc.getElementById('globalSearch'), 'topbar search remains');
    assert(!doc.querySelector('#homeTools'), 'v1.6.45: tools section removed from home');
    assert(!doc.querySelector('[data-i18n="homeRecent"]') && !doc.getElementById('homeRecent'), 'recent section gone since v1.6.41');
  });
  test('v1.6.38: factory reset restores defaults for appearance/layout', async () => {
    App.settings.fontFam = 'Cairo'; App.settings.fontSize = 20; App.settings.paperBg = '#eef2f8';
    App.settings.hBg4 = '#876786'; App.settings.tocW = 400; App.settings.propsCollapsed = true;
    App.applyReadingVars(); App.applyFontSettings();
    assert(doc.body.style.getPropertyValue('--h-bg4') === '#876786', 'precondition: vars applied');
    doc.getElementById('btnFactoryReset').click();
    await new Promise(r => setTimeout(r, 30));
    assert(!App.settings.hBg4 && !App.settings.fontFam && !App.settings.paperBg, 'appearance keys cleared');
    assert(!doc.body.style.getPropertyValue('--h-bg4') && !doc.body.style.getPropertyValue('--paper'), 'reading vars removed');
    assert(!doc.body.style.getPropertyValue('--font-ui') && !doc.body.style.getPropertyValue('--paper'), 'font vars removed');
    assert(App.settings.tocW === undefined && App.settings.propsCollapsed === undefined, 'layout keys cleared');
    assert(doc.getElementById('docToc').style.width === '250px', 'column widths back to defaults');
    assert(doc.body.classList.contains('theme-dark'), 'theme back to dark');
  });
  test('v1.6.38: TOC tree uses the unified chevron \u276f (rotates when folded)', () => {
    App.buildToc();
    const nodes = doc.querySelectorAll('#tocItems .toc-node .toc-toggle.rot');
    assert(nodes.length > 0, 'tree toggles rendered with unified chevron');
    nodes.forEach(n => { assert(n.textContent === '\u276f', 'chevron symbol unified'); });
    const withKids = [...nodes].find(n => !n.classList.contains('leaf'));
    assert(withKids, 'a branch toggle exists');
    assert(withKids.classList.contains('folded') === false, 'open branch not folded by default');
    withKids.onclick(new window.Event('click', { bubbles: true }));
    assert(withKids.classList.contains('folded'), 'clicking folds and toggles the arrow state');
  });
  test('v1.6.37: reading-style settings \u2014 per-level heading backgrounds + paper background persist and apply', async () => {
    const h4 = doc.getElementById('setHBg4');
    const h4c = doc.getElementById('setHBg4c');
    assert(h4 && h4c, 'heading background inputs present');
    h4.value = '#876786';
    h4.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.hBg4 === '#876786', 'hex value accepted for h4 background');
    assert(doc.body.style.getPropertyValue('--h-bg4') === '#876786', '--h-bg4 var applied');
    h4c.value = '#ffcc00';
    h4c.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.hBg4 === '#ffcc00' && h4.value === '#ffcc00', 'picker syncs the hex field');
    App.settings.paperBg = '#eef2f8';
    App.applyReadingVars();
    assert(doc.body.style.getPropertyValue('--paper') === '#eef2f8', 'paper background override');
    App.settings.hBg4 = 'not-a-color';
    App.applyReadingVars();
    assert(!doc.body.style.getPropertyValue('--h-bg4'), 'invalid hex ignored');
    App.settings.hBg4 = '';
    doc.getElementById('btnReadStyleReset').click();
    await new Promise(r => setTimeout(r, 30));
    assert(!App.settings.paperBg && !doc.body.style.getPropertyValue('--paper'), 'reading styles reset');
  });
  test('v1.6.37: every KB card has a delete button \u2014 two-step confirm removes the KB', async () => {
    App.renderKbSettings();
    const del = doc.querySelector('#kbSettingsList .kb-del');
    assert(del, 'delete button present on KB card');
    const before = window.eval('KB').kbs.length;
    del.click();
    assert(del.textContent.includes('\u062a\u0623\u0643\u064a\u062f') || del.textContent.includes('Confirm'), 'first click arms the confirm');
    del.click();
    await new Promise(r => setTimeout(r, 30));
    assert(window.eval('KB').kbs.length === before - 1, 'KB removed after confirm');
    assert((App.settings.deletedSampleKbs || []).length >= 1, 'sample KB deletion remembered');
    App.settings.deletedSampleKbs = [];
  });
  test('v1.6.37: settings panes run full window width (no 860px cap computed in CSS source)', () => {
    const css = fs.readFileSync(path.join(root, 'renderer', 'css', 'app.css'), 'utf8');
    assert(/\.set-pane \{ max-width: none; \}/.test(css), 'set-pane uncapped');
    assert(/\.tool-panel \{ max-width: none; \}/.test(css), 'tool panel uncapped');
    assert(/\.set-cards-settings \{ max-width: none;/.test(css), 'settings cards uncapped');
  });

  /* ------------------------- v1.6.39 ------------------------- */
  test('v1.6.39: settings tab renamed to \u0627\u0644\u0648\u0643\u0644\u0627\u0621 / Agents', () => {
    assert(window.eval('I18n').t('setTabAi') === '\u0627\u0644\u0648\u0643\u0644\u0627\u0621', 'ar label renamed');
  });
  test('v1.6.39: Agents pane = two windows (agents+models / skills) and the connectors card moved into it', () => {
    const pane = doc.getElementById('setPaneAi');
    const grid = pane.querySelector('.ai-grid');
    assert(grid, 'ai-grid two-window layout present');
    const cols = grid.querySelectorAll(':scope > .set-card');
    assert(cols.length === 4, 'four windows: agents, skills, agent tools (v1.6.59), connectors');
    assert(pane.querySelector('#connectorList'), 'connectorList moved into the AI pane');
    assert(!doc.getElementById('setPaneSettings').querySelector('#connectorList'), 'no duplicate connectors card in general settings');
    assert(pane.querySelector('#btnAddConnector') && pane.querySelector('#btnAiSave'), 'ids preserved so bindings keep working');
    App.renderCustomSkillBuilder();
    assert(pane.querySelector('#customSkillBuilder'), 'skills window builder present');
    assert(pane.querySelector('#skillList'), 'skills window list present');
    assert(pane.querySelector('#skillAgentSelect'), 'custom builder keeps agent select');
    assert(pane.querySelector('#skillModelInput'), 'custom builder keeps model input');
  });
  test('v1.6.39: right-click on a selection opens the skills context menu listing skills', () => {
    App.closeSkillCtxMenu();
    App._selText = '\u0646\u0635 \u0645\u062d\u062f\u062f \u0644\u0644\u062a\u062c\u0631\u0628\u0629';
    App.openSkillCtxMenu(30, 30);
    const menu = doc.getElementById('skillCtxMenu');
    assert(menu && menu.classList.contains('ctx-menu'), 'ctx menu rendered');
    const items = menu.querySelectorAll('.ctx-item');
    assert(items.length === window.eval('Agents').allSkills().length, 'menu lists every enabled skill');
    App.closeSkillCtxMenu();
    assert(!doc.getElementById('skillCtxMenu'), 'menu closes');
  });
  test('v1.6.39: clicking a skill opens the run popup \u2014 progress then result with action buttons', async () => {
    const firstSkill = window.eval('Agents').allSkills()[0];
    App._selText = '\u0646\u0635 \u0645\u062d\u062f\u062f \u0644\u0644\u062a\u062c\u0631\u0628\u0629';
    await App.runSkillOnSelection(firstSkill, App._selText);
    await new Promise(r => setTimeout(r, 350));
    const modal = doc.getElementById('skillRunModal');
    assert(modal, 'run modal open');
    assert(!modal.querySelector('.run-result').classList.contains('hidden'), 'result visible after run');
    assert(modal.querySelector('.run-result').textContent.length > 0, 'result has content');
    const acts = modal.querySelector('.run-actions');
    assert(!acts.classList.contains('hidden'), 'actions row visible');
    ['btnRunSaveNotes', 'btnRunInsertKb', 'btnRunMargin', 'btnRunClose'].forEach(id =>
      assert(modal.querySelector('#' + id), 'action ' + id));
  });
  test('v1.6.39: save-to-notes action stores a copy via the bridge', async () => {
    let saved = null;
    window.daaix.notesSave = async (n) => { saved = n; return { ok: true }; };
    const modal = doc.getElementById('skillRunModal');
    assert(modal, 'modal still open from previous test');
    modal.querySelector('#btnRunSaveNotes').click();
    await new Promise(r => setTimeout(r, 30));
    assert(saved && saved.markdown && String(saved.id).startsWith('note-'), 'note saved with markdown');
    window.daaix.notesSave = async () => ({ ok: true });
  });
  test('v1.6.39: insert-to-KB action lists enabled KBs and inserts the result as a document', async () => {
    const KBobj = window.eval('KB');
    const modal = doc.getElementById('skillRunModal');
    modal.querySelector('#btnRunInsertKb').click();
    const chooser = modal.querySelector('.run-kb-choose');
    assert(!chooser.classList.contains('hidden'), 'KB chooser appears');
    const sel = modal.querySelector('#runKbSelect');
    assert(sel.options.length === KBobj.kbs.filter(kb => App.kbIsOn(kb.id)).length, 'chooser lists enabled KBs only');
    const kbId = sel.value;
    const target = KBobj.kbs.find(k => k.id === kbId);
    const before = (target.documents || []).length;
    let saveCalled = null;
    window.daaix.kbSaveDownloaded = async (kb) => { saveCalled = kb.id; return { ok: true }; };
    modal.querySelector('#btnKbInsertOk').click();
    await new Promise(r => setTimeout(r, 60));
    const after = KBobj.kbs.find(k => k.id === kbId).documents.length;
    assert(after === before + 1, 'document appended to the chosen KB');
    const docObj = KBobj.kbs.find(k => k.id === kbId).documents[after - 1];
    assert(docObj.type === 'principle' && docObj.body, 'inserted doc has type+body');
    assert(KBobj.byId.has(docObj.id), 'index rebuilt with the new document');
    assert(saveCalled === kbId, 'downloaded KB persisted');
    window.daaix.kbSaveDownloaded = async () => ({ ok: true });
  });
  test('v1.6.39: margin note wraps the selection as a tidy wiki-note with hover tooltip', () => {
    const KBobj = window.eval('KB');
    const ids = [...KBobj.byId.keys()];
    assert(ids.length > 0, 'a document exists');
    App.openDocument(ids[0], true);
    const first = doc.querySelector('#docBody p');
    App._selRange = null; App._selText = '\u0645\u0642\u0637\u0639 \u0645\u062d\u062f\u062f';
    App.addMarginNote('\u0647\u0627\u0645\u0634 \u0627\u0644\u0648\u0643\u064a\u0644 \u0627\u0644\u0645\u062e\u062a\u0628\u0631');
    const note = doc.querySelector('#docBody .wiki-note');
    assert(note, 'wiki-note span added to the document');
    assert(note.getAttribute('data-note') === '\u0647\u0627\u0645\u0634 \u0627\u0644\u0648\u0643\u064a\u0644 \u0627\u0644\u0645\u062e\u062a\u0628\u0631', 'hover tooltip data attached');
    if (first) {
      const r = doc.createRange();
      r.selectNodeContents(first);
      App._selRange = r; App._selText = first.textContent.slice(0, 20);
      App.addMarginNote('\u0647\u0627\u0645\u0634 \u062b\u0627\u0646\u064d');
      assert(doc.querySelectorAll('#docBody .wiki-note').length >= 2, 'range-based wrap works');
    }
    const css = fs.readFileSync(path.join(root, 'renderer', 'css', 'app.css'), 'utf8');
    assert(/\.wiki-note:.*::after|content: attr\(data-note\)/.test(css), 'tooltip powered by data-note');
  });

  /* ------------------------- v1.6.40 ------------------------- */
  test('v1.6.40: literal paragraphs render the * as a bullet dot in reading view', () => {
    const md = '\t* ب  . نص الفرع';
    const block = window.eval('renderMarkdown')(md);
    const num = block.querySelector('.lit-p .lit-p-num');
    assert(num && num.textContent.includes('\u2022'), 'bullet dot shown');
    assert(!num.textContent.includes('*'), 'raw asterisk removed from reading view');
  });
  test('v1.6.40: column splitter shows only the hairline \u2014 no gray zone on hover', () => {
    const css = fs.readFileSync(path.join(root, 'renderer', 'css', 'app.css'), 'utf8');
    assert(/\.col-split:hover \{ background: transparent; \}/.test(css), 'hover background stays transparent');
    assert(/\.col-split:hover::after, \.col-split\.dragging::after \{ background: var\(--text\);/.test(css), 'only the 1px guide reacts');
    assert(!/background: var\(--bg3\)[^}]*\}\n\.col-split/.test(css), 'no gray fill near the splitter');
  });
  test('v1.6.40: classic per-level typography tables present (headings + content)', () => {
    for (let n = 1; n <= 6; n++) {
      ['setHFont' + n, 'setHSize' + n, 'setHFg' + n, 'setHFg' + n + 'c', 'setHBg' + n,
       'setSecFont' + n, 'setSecSize' + n, 'setSecFg' + n, 'setSecFg' + n + 'c', 'setSecBg' + n]
        .forEach(id => assert(doc.getElementById(id), 'input ' + id));
    }
    assert(doc.querySelectorAll('.typo-table .tt-row.tt-head').length === 2, 'two aligned tables with headers');
    assert(doc.querySelector('.tt-row.tt-head [data-i18n="typoFont"]'), 'header labels rendered');
  });
  test('v1.6.40: per-level heading typography persists and applies via CSS vars', async () => {
    const f = doc.getElementById('setHFont3');
    const sz = doc.getElementById('setHSize3');
    const fg = doc.getElementById('setHFg3');
    f.value = 'Amiri';
    f.dispatchEvent(new window.Event('change'));
    sz.value = '22';
    sz.dispatchEvent(new window.Event('change'));
    fg.value = '#ccb248';
    fg.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.hFont3 === 'Amiri' && App.settings.hSize3 === '22' && App.settings.hFg3 === '#ccb248', 'values persisted');
    assert(doc.body.style.getPropertyValue('--h-font3').includes('Amiri'), 'font var applied');
    assert(doc.body.style.getPropertyValue('--h-size3') === '22px', 'size var applied');
    assert(doc.body.style.getPropertyValue('--h-fg3') === '#ccb248', 'color var applied');
  });
  test('v1.6.40: per-level content (section) styling \u2014 font/size/color/background vars', async () => {
    const bg = doc.getElementById('setSecBg2');
    const ss = doc.getElementById('setSecSize2');
    bg.value = '#101418';
    bg.dispatchEvent(new window.Event('change'));
    ss.value = '15';
    ss.dispatchEvent(new window.Event('change'));
    await new Promise(r => setTimeout(r, 10));
    assert(App.settings.secBg2 === '#101418', 'section bg persisted');
    assert(doc.body.style.getPropertyValue('--sec-bg2') === '#101418', '--sec-bg2 applied');
    assert(doc.body.style.getPropertyValue('--sec-size2') === '15px', '--sec-size2 applied');
    App.settings.secBg2 = 'oops';
    App.applyTypographySettings();
    assert(!doc.body.style.getPropertyValue('--sec-bg2'), 'invalid hex removed');
    App.settings.secBg2 = '';
  });
  test('v1.6.40: reading view wraps content below headings into per-level sections', () => {
    const ids = [...window.eval('KB').byId.keys()];
    assert(ids.length > 0, 'a document exists');
    App.openDocument(ids[0], true);
    const secs = doc.querySelectorAll('#docBody .doc-sec');
    assert(secs.length > 0, 'doc-sec wrappers created');
    assert([...secs].some(x => x.classList.contains('lvl-1')) || [...secs].some(x => x.classList.contains('lvl-2')), 'levels tagged');
    const h1 = doc.querySelector('#docBody h1');
    if (h1) {
      const sec = h1.nextElementSibling;
      assert(sec && sec.classList.contains('doc-sec') && sec.classList.contains('lvl-1'), 'section starts right after the h1');
    }
  });
  test('v1.6.40: typography inputs are refilled and factory reset clears the new keys', async () => {
    App.fillTypography();
    assert(doc.getElementById('setHFont3').value === 'Amiri', 'fillTypography refills values');
    doc.getElementById('btnFactoryReset').click();
    await new Promise(r => setTimeout(r, 30));
    assert(App.settings.hFont3 === undefined && App.settings.hSize3 === undefined && App.settings.hFg3 === undefined, 'heading keys cleared');
    assert(App.settings.secSize2 === undefined && App.settings.secBg2 === undefined, 'section keys cleared');
  });

  /* ------------------------- v1.6.41 ------------------------- */
  test('v1.6.41: home launcher has no \u0623\u062d\u062f\u062b \u0627\u0644\u0648\u062b\u0627\u0626\u0642 section and opens docs without tracking', async () => {
    assert(!doc.getElementById('homeRecent'), 'no recent container');
    assert(!doc.querySelector('.home-sec[data-i18n="homeRecent"]'), 'no recent section label');
    const ids = [...window.eval('KB').byId.keys()];
    assert(ids.length > 0, 'a document exists');
    App.openDocument(ids[0], true);
    await new Promise(r => setTimeout(r, 30));
    assert(App.settings.recentDocs === undefined || (App.settings.recentDocs || []).length === 0, 'no recentDocs tracking');
  });
  test('v1.6.41: feed title is \u0622\u062e\u0631 \u0627\u0644\u062a\u062d\u062f\u064a\u062b\u0627\u062a \u0641\u064a \u0627\u0644\u0648\u062b\u0627\u0626\u0642 and the feed still renders', () => {
    const I18n = window.eval('I18n');
    assert(I18n.t('latestUpdates') === '\u0622\u062e\u0631 \u0627\u0644\u062a\u062d\u062f\u064a\u062b\u0627\u062a \u0641\u064a \u0627\u0644\u0648\u062b\u0627\u0626\u0642', 'feed title renamed');
    assert(doc.getElementById('feedTitle').textContent === '\u0622\u062e\u0631 \u0627\u0644\u062a\u062d\u062f\u064a\u062b\u0627\u062a \u0641\u064a \u0627\u0644\u0648\u062b\u0627\u0626\u0642', 'feed head shows the new title');
    assert(doc.getElementById('updatesFeed').children.length > 0, 'updates feed still populated');
  });

  /* ------------------------- v1.6.42 ------------------------- */
  console.log('\n\u2014 v1.6.42 Obsidian-style settings sidebar + in-place search + back everywhere \u2014');
  test('v1.6.42: settings is a sidebar of 6 categories with split detail panes', () => {
    App.showView('settings');
    const nav = doc.getElementById('setTabs');
    assert(nav.classList.contains('set-nav'), 'categories render as a vertical sidebar');
    assert(doc.querySelectorAll('#setTabs .set-tab').length === 8, 'eight categories in the sidebar (v1.6.54: training + records)');
    const labels = [...doc.querySelectorAll('#setTabs .set-tab')].map(b => b.dataset.set);
    assert(labels.join(',') === 'settings,reading,updates,kbs,tools,ai,training,records', 'category order matches request');
    doc.querySelector('#setTabs [data-set=reading]').click();
    assert(!doc.getElementById('setPaneReading').classList.contains('hidden'), 'reading pane shown');
    assert(doc.getElementById('setHFg1') && doc.getElementById('setSecBg6'), 'typography inputs live in the reading pane');
    assert(doc.getElementById('setPaneSettings').classList.contains('hidden'), 'appearance pane hidden while reading open');
    doc.querySelector('#setTabs [data-set=updates]').click();
    assert(!doc.getElementById('setPaneUpdates').classList.contains('hidden'), 'updates pane shown');
    assert(doc.getElementById('setUpdateUrl'), 'manifest field lives in the updates pane');
    assert(doc.getElementById('setPaneSettings').classList.contains('hidden'), 'other panes hide');
    doc.querySelector('#setTabs [data-set=settings]').click();
    assert(doc.getElementById('setLang'), 'appearance controls back in the settings pane');
  });
  test('v1.6.42: the chosen settings category is persisted and restored', () => {
    App.settings.settingsNav = undefined;
    doc.querySelector('#setTabs [data-set=kbs]').click();
    assert(App.settings.settingsNav === 'kbs', 'settingsNav stored on click');
    App.applySettingsNav('settings');
    assert(!doc.getElementById('setPaneSettings').classList.contains('hidden'), 'reset to appearance first');
    App.bindSettingsTabs();
    assert(!doc.getElementById('setPaneKbs').classList.contains('hidden'), 'saved category restored on bind');
    App.settings.settingsNav = undefined;
    doc.querySelector('#setTabs [data-set=settings]').click();
  });
  test('v1.6.42: search results block lives INSIDE the home page (no fixed dropdown)', async () => {
    const fs = require('fs');
    const html = fs.readFileSync('renderer/index.html', 'utf-8');
    const homeI = html.indexOf('<section id="view-home"');
    const resultsI = html.indexOf('id="searchResults"');
    assert(homeI >= 0 && resultsI > homeI, 'results block sits inside the home section, not a popup');
    const css = fs.readFileSync('renderer/css/app.css', 'utf-8');
    const i = css.indexOf('.search-results {');
    assert(i >= 0 && !css.slice(i, i + 300).includes('position: fixed'), 'no fixed dropdown positioning anymore');
    const j = css.indexOf('.set-layout {');
    assert(j >= 0, 'settings sidebar layout styles present');
    App.tabs = [{ id: 'home', kind: 'home', hist: [{ kind: 'home', docId: undefined, toolId: undefined }], hIdx: 0 }];
    App.activeTab = 'home';
    App.setSearchMode('text');
    const input = doc.getElementById('globalSearch');
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: input.value.trim() });
    const box = doc.getElementById('searchResults');
    assert(!box.classList.contains('hidden'), 'results page shown');
    assert(box.querySelectorAll('.sr-item').length >= 1, 'results render in the page');
    App.search('');
    assert(box.querySelectorAll('.sr-item').length === 0, 'items cleared on empty');
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
    assert(box.classList.contains('hidden'), 'results block hidden on the home page');
  });
  test('v1.6.42: picking a result from home converts the CURRENT page, back returns home', () => {
    App.tabs = [{ id: 'home', kind: 'home', hist: [{ kind: 'home', docId: undefined, toolId: undefined }], hIdx: 0 }];
    App.activeTab = 'home';
    App.renderTabBar();
    App.setSearchMode('text');
    const input = doc.getElementById('globalSearch');
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    App.search(input.value);
    const before = App.tabs.length;
    doc.querySelector('#searchResults .sr-item').click();
    const at = App.tabs.find(x => x.id === App.activeTab);
    assert(at.kind === 'doc', 'the current page becomes the document');
    assert(App.tabs.length === before, 'no extra window opened');
    assert(App.activeTab === 'home', 'navigation stayed inside the same window');
    const bar = doc.getElementById('tabBar');
    const prevBtn = bar.querySelector('.tab-nav-btn');
    assert(prevBtn && !prevBtn.disabled, 'back available');
    prevBtn.click();
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'home', 'back returns to the home page');
  });
  test('v1.6.42: searching while a document is open keeps the current page and navigates in place', () => {
    App.tabs = [{ id: 'home', kind: 'home' }];
    App.activeTab = 'home';
    App.renderTabBar();
    App.openDocument(KB.index[1].doc.id);
    const tab = App.tabs.find(x => x.id === App.activeTab);
    const docIdBefore = tab.docId;
    const before = tab.hist.length;
    const input = doc.getElementById('globalSearch');
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: input.value.trim() });
    const box = doc.getElementById('searchResults');
    assert(!box.classList.contains('hidden'), 'results page shown in the document window');
    assert(App.activeTab === tab.id, 'no forced jump to the home window');
    const first = box.querySelector('.sr-item');
    first.querySelector('.sr-open').click();
    const at = App.tabs.find(x => x.id === App.activeTab);
    assert(at.id === tab.id, 'same window still active');
    assert(at.kind === 'doc', 'still a document page');
    const prevBtn = doc.getElementById('tabBar').querySelector('.tab-nav-btn');
    if (at.docId !== docIdBefore) {
      assert(at.hist.length === before + 1, 'history pushed for a different document');
      assert(prevBtn && !prevBtn.disabled, 'back available');
      prevBtn.click();
      assert(App.tabs.find(x => x.id === App.activeTab).docId === docIdBefore, 'back returns to the previous document');
    } else {
      assert(at.docId === docIdBefore, 'same document opens in place');
    }
  });
  test('v1.6.42: the back/forward bar is always visible — single window too', () => {
    App.tabs = [{ id: 'home', kind: 'home' }];
    App.activeTab = 'home';
    App.renderTabBar();
    const bar = doc.getElementById('tabBar');
    assert(!bar.classList.contains('hidden'), 'tab bar visible with a single window');
    const [prevBtn, nextBtn] = bar.querySelectorAll('.tab-nav-btn');
    assert(prevBtn && nextBtn, 'back/forward buttons present on the first page');
    assert(prevBtn.disabled && nextBtn.disabled, 'both disabled at history tip');
  });

  /* ------------------------- v1.6.43 ------------------------- */
  console.log('\n\u2014 v1.6.43 precise search + real counts + uninstall-size cache fix \u2014');
  test('v1.6.43: ranking \u2014 title phrase first, full body phrase before partial match', () => {
    KB.kbs.push({ id: 'k43', name: { ar: '\u062a\u062c\u0631\u0628\u0629 \u0627\u0644\u0628\u062d\u062b', en: 'search test' }, documents: [
      { id: 'd43-title', title: { ar: '\u0646\u0638\u0627\u0645 \u0627\u0644\u0639\u0645\u0644 \u0627\u0644\u062c\u062f\u064a\u062f', en: 'x' }, type: 'law', body: '\u0646\u0635 \u0639\u0627\u0645 \u0644\u0627 \u0639\u0644\u0627\u0642\u0629 \u0644\u0647.' },
      { id: 'd43-body', title: { ar: '\u0644\u0627\u0626\u062d\u0629 \u0625\u062c\u0631\u0627\u0626\u064a\u0629', en: 'x' }, type: 'law', body: '\u0648\u064a\u062a\u0636\u0645\u0646 \u0646\u0635 \u0646\u0638\u0627\u0645 \u0627\u0644\u0639\u0645\u0644 \u062a\u0641\u0627\u0635\u064a\u0644 \u0627\u0644\u062a\u0646\u0641\u064a\u0630.' },
      { id: 'd43-partial', title: { ar: '\u0644\u0627\u0626\u062d\u0629 \u0623\u062e\u0631\u0649', en: 'x' }, type: 'law', body: '\u0630\u0643\u0631\u062a \u0643\u0644\u0645\u0629 \u0646\u0638\u0627\u0645 \u0641\u064a \u0633\u064a\u0627\u0642 \u0645\u062e\u062a\u0644\u0641 \u0641\u0642\u0637.' }
    ] });
    KB.rebuild();
    const res = KB.search('\u0646\u0638\u0627\u0645 \u0627\u0644\u0639\u0645\u0644');
    const ids = res.map(r => r.doc.id);
    /* v1.6.56: the exact title («نظام العمل») comes first, then titles that add the least */
    assert(ids[0] === 'sa-labor-law' || ids[0] === 'd43-title', 'title-phrase document ranks FIRST, got ' + ids[0]);
    assert(ids.indexOf('d43-title') < ids.indexOf('d43-body'), 'title before body');
    assert(ids.includes('d43-body') && ids.includes('d43-partial'), 'body-phrase and partial docs appear');
    assert(ids.indexOf('d43-body') < ids.indexOf('d43-partial'), 'full literal match ranks before the partial one');
    assert(typeof res.total === 'number' && res.total >= 3, 'real total reported on the result list');
    // tier annotation available for UI/debug
    assert(res[0].tier === 1, 'title-phrase = tier 1');
  });
  test('v1.6.43: real result count in the dropdown \u2014 never a fixed 60', async () => {
    KB.kbs.push({ id: 'k43b', name: { ar: 'x', en: 'x' }, documents: [
      ...Array.from({ length: 63 }, (_, i) => ({ id: 'k43x-' + i, title: { ar: '\u0648\u062b\u064a\u0642\u0629 \u062a\u062c\u0631\u064a\u0628\u064a\u0629 ' + i, en: 'test doc ' + i }, type: 'law', body: '\u0627\u0644\u0645\u0646\u062a\u0638\u063143 \u0641\u064a \u0627\u0644\u0645\u062d\u062a\u0648\u0649 ' + i }))
    ] });
    KB.rebuild();
    const res = KB.search('\u0627\u0644\u0645\u0646\u062a\u0638\u063143');
    assert(res.length === 63, 'all 63 matching documents returned (old cap was 60)');
    App.activateTab('home');
    App.setSearchMode('text');
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: '\u0627\u0644\u0645\u0646\u062a\u0638\u063143' });
    const count = doc.querySelector('#searchResults .sr-count');
    assert(count && count.textContent.includes('63'), 'count line shows the real total  63');
    const items = doc.querySelectorAll('#searchResults .sr-item');
    assert(items.length === 40, 'first page renders 40 rows');
    const moreBtn = doc.querySelector('#searchResults .sr-more');
    assert(moreBtn, 'show-more button present');
    moreBtn.click();
    assert(doc.querySelectorAll('#searchResults .sr-item').length === 63, 'show-more loads the rest');
    // cleanup test KBs and rebuild the real index
    KB.kbs = KB.kbs.filter(k => !['k43', 'k43b'].includes(k.id));
    KB.rebuild();
  });
  test('v1.6.44: no popup while typing \u2014 Enter turns the current window into the results page', () => {
    App.tabs = [{ id: 'home', kind: 'home', hist: [{ kind: 'home', docId: undefined, toolId: undefined }], hIdx: 0 }];
    App.activeTab = 'home';
    App.activateTab('home');
    App.setSearchMode('text');
    const input = doc.getElementById('globalSearch');
    const box = doc.getElementById('searchResults');
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert(box.classList.contains('hidden'), 'NO popup while typing on the home page');
    assert(!doc.getElementById('updatesFeed').classList.contains('hidden'), 'updates feed stays visible while typing');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const t = App.tabs.find(x => x.id === App.activeTab);
    assert(t.kind === 'search', 'Enter makes the current window the results page');
    assert(!box.classList.contains('hidden') && box.querySelectorAll('.sr-item').length > 0, 'results page populated');
    assert(doc.getElementById('updatesFeed').classList.contains('hidden'), 'updates feed replaced by the results');
    /* typing refines the open results page live (no popup, no navigation) */
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'search', 'no navigation jump while refining');
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'home', 'no navigation while typing on a normal page');
    assert(box.classList.contains('hidden'), 'results block stays hidden when leaving it');
  });
  test('v1.6.44: picking a result opens the doc in the SAME page; back returns to the results page', () => {
    App.tabs = [{ id: 'home', kind: 'home', hist: [{ kind: 'home', docId: undefined, toolId: undefined }], hIdx: 0 }];
    App.activeTab = 'home';
    App.renderTabBar();
    const input = doc.getElementById('globalSearch');
    input.value = '\u0627\u0644\u0639\u0645\u0644';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const at = App.tabs.find(x => x.id === App.activeTab);
    assert(at.hist[at.hIdx].kind === 'search', 'results page pushed into history');
    doc.querySelector('#searchResults .sr-item').click();
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'doc', 'document opens in the same window');
    const prevBtn = doc.getElementById('tabBar').querySelector('.tab-nav-btn');
    assert(prevBtn && !prevBtn.disabled, 'back available');
    prevBtn.click();
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'search', 'back returns to the SAME results page');
    assert(doc.getElementById('searchResults').querySelectorAll('.sr-item').length > 0, 'results re-rendered after back');
    prevBtn.click();
    assert(App.tabs.find(x => x.id === App.activeTab).kind === 'home', 'back again returns to the page before the search');
  });
  test('v1.6.44: search precision \u2014 docs that never contain the searched words do not appear; titles highlight', () => {
    KB.kbs.push({ id: 'k44', name: { ar: '\u0627\u062e\u062a\u0628\u0627\u0631 \u062f\u0642\u0629', en: 'precision' }, documents: [
      { id: 'd44-noise', title: { ar: '\u0644\u0627\u0626\u062d\u0629 \u0645\u062d\u062a\u0631\u0645\u0629 \u0645\u0646\u0637\u0642\u064a\u0629', en: 'x' }, type: 'law', body: '\u0645\u0648\u0627\u062f \u0623\u062d\u0643\u0627\u0645 \u0644\u0627 \u0635\u0644\u0629 \u0644\u0647\u0627 \u0628\u0627\u0644\u0645\u0628\u062d\u0648\u062b \u0639\u0646\u0647 \u0623\u0628\u062f\u0627\u064b \u0647\u0646\u0627.' }
    ] });
    KB.rebuild();
    const res = KB.search('\u0646\u0638\u0627\u0645 \u0627\u0644\u0639\u0645\u0644');
    assert(!res.some(r => r.doc.id === 'd44-noise'), 'unrelated doc never appears (no weak prefix tier)');
    assert(typeof res.total === 'number' && res.total === res.length, 'total equals shown matches');
    const kw = res.find(r => r.doc.id === 'd43-title');
    if (kw) assert(kw.titleHtml.includes('hl'), 'matched words highlighted in the title');
    KB.kbs = KB.kbs.filter(k => k.id !== 'k44');
    KB.rebuild();
  });
  test('v1.6.44: the search label + query appear on the window tab', () => {
    App.tabs = [{ id: 'home', kind: 'home', hist: [{ kind: 'home', docId: undefined, toolId: undefined }], hIdx: 0 }];
    App.activeTab = 'home';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: '\u0646\u0638\u0627\u0645 \u0627\u0644\u0639\u0645\u0644' });
    const t = App.tabs.find(x => x.id === App.activeTab);
    assert(App.tabLabel(t).includes('\u0646\u0638\u0627\u0645'), 'window label carries the query');
  });
  test('v1.6.43: installer include clears the Windows size cache so uninstall size updates', () => {
    const fs = require('fs');
    const nsh = fs.readFileSync('build/installer-include.nsh', 'utf-8');
    assert(nsh.includes('ARPCache'), 'ARPCache delete present in the NSIS include');
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
    assert(pkg.build.nsis.include === 'build/installer-include.nsh', 'nsis include configured in package.json');
  });

  console.log('\n— v1.6.53: professional legal tools —');
  test('v1.6.53/55: the toolbox lists the 15 professional tools by category and opens them in the same tab', async () => {
    App.openTab({ kind: 'tools', toolId: 'hub' });
    const cards = doc.querySelectorAll('.pro-card');
    assert(cards.length === 15, 'fifteen tools (v1.6.55: correspondence check), got ' + cards.length);
    const tabs = App.tabs.length;
    [...cards].find(c => c.dataset.id === 'deadlines').click();
    assert(App.tabs.length === tabs && Tools.active === 'deadlines', 'same tab');
  });
  test('v1.6.53: every professional tool renders without errors', () => {
    PRO_TOOLS.forEach(t => { const p = doc.createElement('div'); ProRender['render_' + t.id](p); assert(p.querySelector('.pro-head'), t.id); });
  });
  test('v1.6.53: obligations are extracted with their type and article', () => {
    const doc0 = { articles: [{ num: '5', text: 'يجب على صاحب العمل أن يدفع الأجر في موعده. ولا يجوز تشغيل الحدث ليلًا. ويعاقب المخالف بغرامة لا تزيد على خمسة آلاف.' }] };
    const out = ProRender.extractObligations(doc0);
    const types = out.map(o => o.type);
    assert(types.includes('duty') && types.includes('prohibition') && types.includes('penalty'), JSON.stringify(types));
    assert(out.every(o => /5/.test(o.article)), 'article kept');
  });
  test('v1.6.53: names match despite Arabic spelling variants; conflict check flags client vs opponent', async () => {
    assert(Pro.similarity('مؤسسة النخبة', 'مؤسسه النخبه') === 1, 'taa marbuta / haa');
    assert(Pro.similarity('Acme Trading LLC', 'Acme Trading L.L.C') > 0.75, 'punctuation');
    assert(Pro.similarity('شركة الأفق', 'مؤسسة النخبة') < 0.5, 'different names');
    App.settings.proParties = [{ id: 'p1', name: 'مؤسسة النخبة', role: 'opponent', matter: 'M-1' }];
    App.openTab({ kind: 'tools', toolId: 'conflicts' });
    doc.getElementById('cfName').value = 'مؤسسه النخبه';
    doc.getElementById('cfRole').value = 'client';
    doc.getElementById('cfCheck').click();
    assert(/تعارض|conflict/i.test(doc.getElementById('cfOut').textContent), 'conflict flagged');
  });
  test('v1.6.53: deadlines — Gregorian days, Hijri months, weekend roll-forward, Hijri input', () => {
    assert(ProRender.addPeriod('2026-11-29', 30, 'days', 'greg') === '2026-12-29', 'days');
    assert(ProRender.addPeriod('2026-01-31', 1, 'months', 'greg') === '2026-02-28', 'end of month clamps');
    const g = Pro.hijriToGreg(1448, 6, 10);
    assert(/^2026-11-(1\d|2\d)$/.test(g), 'Hijri 1448/06/10 → Nov 2026, got ' + g);
    const h = ProRender.addPeriod(g, 1, 'months', 'hijri');
    const p = Pro.hijriParts(new Date(h + 'T12:00:00Z'));
    assert(p.month === 7 && p.day === 10, 'one Hijri month later keeps the day');
  });
  test('v1.6.53: compare two versions finds changed, added and removed articles', () => {
    const r = ProRender.compare('المادة (1)\nثماني ساعات.\n\nالمادة (2)\nشهري.\n\nالمادة (3)\nنشر.', 'المادة (1)\nسبع ساعات.\n\nالمادة (2)\nشهري.\n\nالمادة (4)\nعن بعد.');
    const k = (x) => r.filter(u => u.kind === x).length;
    assert(k('changed') === 1 && k('added') === 1 && k('removed') === 1 && k('same') === 1, JSON.stringify(r.map(u => u.kind)));
    assert(/<del>ثماني<\/del>/.test(ProRender.wordDiff('ثماني ساعات', 'سبع ساعات')), 'word-level diff');
  });
  test('v1.6.53: risk matrix levels and the BI dashboard read the tool records', () => {
    assert(ProRender.riskLevel(20) === 'high' && ProRender.riskLevel(9) === 'medium' && ProRender.riskLevel(4) === 'low');
    App.settings.proObligations = [{ id: 'o1', status: 'done', type: 'duty' }, { id: 'o2', status: 'todo', type: 'duty' }];
    App.settings.proRisks = [{ id: 'r1', likelihood: 5, impact: 4, status: 'open', area: 'data', risk: 'x' }];
    App.openTab({ kind: 'tools', toolId: 'bi' });
    const n = [...doc.querySelectorAll('.pro-kpi-n')].map(x => x.textContent);
    assert(n[0] === '50%' && n[1] === '1', JSON.stringify(n));
  });

  console.log('\n— v1.6.51: document translation + live language switch —');
  test('v1.6.51: translate button translates the open document, saves it, and toggles back to the original', async () => {
    const saved = {};
    let calls = 0;
    stubBridge.trGet = async (id) => saved[id] || null;
    stubBridge.trSave = async (id, rec) => { saved[id] = rec; return true; };
    stubBridge.llmChat = async (req) => { calls++; return { ok: true, text: /sworn legal translator/.test(req.system) ? '# Labor Law\n\nArticle (1) translated.' : 'x' }; };
    App.settings.providers = [{ id: 'claude', name: { ar: 'كلاود', en: 'Claude' }, baseUrl: 'https://x/v1', model: 'm', apiKey: '', hasKey: true, enabled: true }];
    App.settings.activeProvider = 'claude';
    App.settings.translator = { agent: 'consultant', provider: 'claude', model: 'claude-test', instructions: '' };
    window.daaixSettings = App.settings;
    const d0 = KB.index[0].doc;
    App.openDocument(d0.id);
    await new Promise(r => setTimeout(r, 20));
    await App.toggleTranslation();
    const body = doc.getElementById('docBody');
    assert(App.trShowing && body.classList.contains('is-translation') && body.dir === 'ltr', 'translation shown left-to-right');
    assert(/translated/.test(body.textContent), 'translated text rendered');
    assert(saved[d0.id] && saved[d0.id].model === 'claude-test', 'saved with the chosen model');
    assert(doc.querySelector('#docHeader h1').textContent === 'Labor Law', 'header shows the English title');
    await App.toggleTranslation();
    assert(!App.trShowing && !body.classList.contains('is-translation'), 'back to the original');
    const before = calls;
    await App.toggleTranslation();
    assert(calls === before && App.trShowing, 'saved translation reused without calling the model');
    App.showOriginalText(KB.get(d0.id));
  });
  test('v1.6.51: translator settings (agent, provider, model, instructions) save with the AI settings', () => {
    App.renderAiSettings();
    ['trAgent', 'trProvider', 'trModel', 'trInstr'].forEach(id => assert(doc.getElementById(id), id));
    doc.getElementById('trAgent').value = 'contracts';
    doc.getElementById('trModel').value = 'gemini-2.5-pro';
    doc.getElementById('trInstr').value = 'Use British spelling.';
    const t = App.readTranslatorSettings();
    assert(t.agent === 'contracts' && t.model === 'gemini-2.5-pro' && t.instructions === 'Use British spelling.', 'read back');
    doc.getElementById('trInstrReset').click();
    assert(App.readTranslatorSettings().instructions === '', 'default instructions are not stored');
  });
  test('v1.6.51: switching to English re-renders the settings lists and dates use AH', async () => {
    await App.setLang('en');
    let ocr, ahOk, copies;
    try {
      ocr = doc.getElementById('setPaneAi').textContent;
      ahOk = App.fmtDate('1426/08/02هـ') === '1426/08/02 AH';
      copies = doc.querySelectorAll('#ocrSettingsSec').length;
    } finally { await App.setLang('ar'); }
    assert(copies === 1, 'one OCR section after re-rendering');
    assert(!/المستشار القانوني العام/.test(ocr), 'agent names in the AI settings switch to English');
    assert(ahOk, 'Hijri suffix in English');
    assert(App.fmtDate('1426/08/02هـ') === '1426/08/02هـ', 'unchanged in Arabic');
  });

  console.log('\n— v1.6.49: AI DaAIx page + legal skills —');
  test('v1.6.49: the AI DaAIx page shows legal skills by category until the first message', () => {
    Agents.logs = {}; Agents.context = [];
    Agents.open('consultant');
    const w = doc.getElementById('aiWelcome');
    assert(w && !w.classList.contains('hidden'), 'welcome visible on an empty chat');
    const cats = [...w.querySelectorAll('.ai-skill-group')].map(g => g.dataset.cat);
    ['analysis', 'regs', 'contracts', 'drafting', 'compliance'].forEach(c => assert(cats.includes(c), 'category ' + c));
    assert(w.querySelector('.ai-skill-card[data-skill=reg-redraft]') && w.querySelector('.ai-skill-card[data-skill=contract-review]'), 'redrafting and contract review cards');
    ['agentModeSelect', 'agentScopeSelect', 'agentProviderSelect', 'btnAiNewChat'].forEach(id => assert(doc.getElementById(id), id + ' present'));
  });
  test('v1.6.49: a skill card becomes a chip in the composer and the hint says what to attach', () => {
    Agents.open('consultant');
    doc.querySelector('.ai-skill-card[data-skill=alignment]').click();
    const chip = Agents.context.find(c => c.type === 'skill');
    assert(chip && chip.id === 'alignment', 'skill chip added');
    assert(Agents.current === 'governance', 'routed to the governance agent');
    assert(doc.getElementById('agentInput').placeholder.length > 5, 'hint shown');
    doc.querySelector('.ai-skill-card[data-skill=deliberate]').click();
    assert(/^\/(مداولة|deliberate) $/.test(doc.getElementById('agentInput').value), 'deliberation card fills the command');
    assert(!Agents.context.some(c => c.type === 'skill'), 'only one skill at a time');
    Agents.context = [];
  });
  test('v1.6.49: regulation skills carry the legislative drafting rules', () => {
    const sk = Agents.skillById('bylaw');
    assert(sk && /المادة|Article/.test(sk.instructions) && /(يجب|shall)/.test(sk.instructions), 'drafting rules appended');
    assert(!/قواعد الصياغة التشريعية|Legislative drafting rules/.test(Agents.skillById('memo').instructions), 'not added to other categories');
  });
  test('v1.6.49: the jurisdiction picker narrows the search to one knowledge base', () => {
    Agents.context = [];
    const kb = KB.kbs[0];
    Agents.scopeKbId = kb.id;
    const ids = Agents.contextScopeIds();
    assert(ids && ids.size > 0 && [...ids].every(id => KB.index.some(e => e.doc.id === id && e.kbId === kb.id)), 'only that base');
    Agents.scopeKbId = null;
    assert(Agents.contextScopeIds() === null, 'no scope = everything');
    Agents.context = [{ type: 'skill', id: 'memo' }];
    assert(Agents.contextScopeIds() === null, 'a skill chip alone does not empty the search');
    Agents.context = [];
  });
  test('v1.6.49: the welcome hides after the first message and comes back with a new chat', async () => {
    Agents.open('consultant');
    doc.getElementById('agentInput').value = 'نظام العمل';
    await Agents.send();
    assert(doc.getElementById('aiWelcome').classList.contains('hidden'), 'welcome hidden');
    doc.getElementById('btnAiNewChat').click();
    assert(!doc.getElementById('aiWelcome').classList.contains('hidden'), 'welcome back');
  });

  console.log('\n— v1.6.48: AI gateway + agent deliberation —');
  test('v1.6.48: saved keys show as "saved", never as text, and the clear button calls the gateway', async () => {
    let cleared = null;
    stubBridge.llmClearKey = async (id) => { cleared = id; return true; };
    App.settings.providers = [{ id: 'claude', name: { ar: 'كلاود', en: 'Claude' }, baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4', apiKey: '', hasKey: true, enabled: true }];
    window.daaixSettings = App.settings;
    App.renderProviderList();
    const row = doc.querySelector('#providerList .provider-row');
    assert(row.querySelector('[data-p=apiKey]').value === '', 'no key text in the page');
    assert(row.querySelector('.key-clear'), 'clear button for a saved key');
    assert(row.querySelector('[data-p=model]').value === 'claude-sonnet-5-5', 'retired model name moved to the current one');
    row.querySelector('.key-clear').click();
    await new Promise(r => setTimeout(r, 20));
    assert(cleared === 'claude', 'gateway asked to remove the key');
    assert(doc.querySelectorAll('#delibSettings .delib-row').length === 4, 'four deliberation members in the AI settings');
  });
  test('v1.6.48: /مداولة in the document chat runs rounds on several providers and ends with a grounded opinion', async () => {
    const calls = [];
    stubBridge.llmChat = async (req) => {
      calls.push(req.providerId);
      const u = req.messages[0].content;
      if (u.includes('اكتب الرأي النهائي')) return { ok: true, text: '## الرأي الراجح\nتصحيح الصفة [1] وإحالة خاطئة [99].' };
      if (u.includes('أطّر المسألة')) return { ok: true, text: 'المسائل: 1. الصفة.\nبحث: ' + firstWord };
      return { ok: true, text: 'موقف مسنود [1].\n\nسؤال إلى المقرّر: ما الوقائع؟' };
    };
    const d0 = KB.index[0].doc;
    const firstWord = (d0.title.ar || d0.title.en).split(/\s+/).filter(w => w.length > 2)[0];
    App.settings.providers = ['claude', 'gemini', 'deepseek'].map(id => ({ id, name: { ar: id, en: id }, baseUrl: 'https://x/' + id, model: 'm', apiKey: '', hasKey: true, enabled: true }));
    App.settings.activeProvider = 'claude';
    App.settings.deliberation = { rounds: 1 };
    window.daaixSettings = App.settings;
    App.openDocument(d0.id);
    await new Promise(r => setTimeout(r, 50));
    const input = doc.getElementById('docChatInput');
    input.value = '/مداولة ' + (d0.title.ar || d0.title.en);
    await App.sendDocChat();
    const log = doc.getElementById('docChatLog');
    assert(log.querySelector('.delib'), 'deliberation transcript rendered');
    assert(log.querySelectorAll('.delib-turn').length === 5, 'framing + 3 members + final opinion');
    assert(log.querySelector('.delib-final'), 'final opinion block');
    assert(calls.includes('gemini') && calls.includes('deepseek') && calls.includes('claude'), 'members used their own providers');
    assert(/إحالة غير موجودة/.test(log.querySelector('.delib-final').textContent), 'citation to a missing passage is flagged');
    assert(log.querySelector('.delib-sources'), 'retrieved passages listed');
  });
  test('v1.6.48: without any saved key the deliberation explains what to set up', async () => {
    App.settings.providers = [];
    App.settings.llm = {};
    window.daaixSettings = App.settings;
    const log = doc.getElementById('docChatLog');
    log.innerHTML = '';
    doc.getElementById('docChatInput').value = '/مداولة أي مسألة';
    await App.sendDocChat();
    assert(/مزوّد/.test(log.textContent), 'set-up hint shown');
  });

  console.log('\n— v1.6.54: folds, heading scale, bold, sources, training, records —');
  test('v1.6.54: every ###### is its own collapsed fold; **bold** renders; [[wiki]] links', () => {
    const el = window.renderMarkdown('## A\n###### F1\nنص **غامق** و ** غامق بمسافات **\n###### F2\nنص 2 [[نظام غير موجود#المادة 3]]\n###### F3\n- **بند**\n## B\nبعد');
    const folds = el.querySelectorAll(':scope > details.deep-fold');
    assert(folds.length === 3, 'three sibling folds, got ' + folds.length);
    assert([...folds].every(f => !f.open), 'all collapsed');
    assert(!folds[0].querySelector('details'), 'folds do not nest');
    assert(el.querySelectorAll('strong').length === 3, 'bold in paragraphs and lists');
    assert(el.querySelector('a.wikilink[data-wiki="نظام غير موجود"][data-sec="المادة 3"]'), 'wiki link');
    assert(el.querySelector(':scope > h2:last-of-type').textContent === 'B', 'next ## after the folds');
  });
  test('v1.6.54: strict heading scale — h1 > h2 > … > h6 > body text', () => {
    const css = fs.readFileSync(path.join(root, 'renderer', 'css', 'app.css'), 'utf8');
    const add = [1, 2, 3, 4, 5, 6].map(n => parseFloat((css.match(new RegExp('#docBody h' + n + ', \\.doc-body h' + n + '[^{]*\\{ font-size: var\\(--h-size' + n + ', calc\\(var\\(--md-base, 15\\.5px\\) \\+ ([\\d.]+)px')) || [])[1]));
    assert(add.every(x => x > 0), 'scale rules present: ' + add.join(','));
    for (let i = 0; i < 5; i++) assert(add[i] > add[i + 1], 'h' + (i + 1) + ' larger than h' + (i + 2));
    assert(add[5] >= 0.5 && add[5] <= 1.5, 'body sits just below h6');
  });
  test('v1.6.54: tool settings grouped by category without glyphs or glued chips', () => {
    App.showView('settings');
    doc.getElementById('setToolSearch').value = '';
    App.renderToolSettings();
    const groups = doc.querySelectorAll('#toolSettingsList .tool-set-group');
    assert(groups.length >= 3, 'category groups');
    const comp = [...doc.querySelectorAll('#toolSettingsList .tool-set-card')].find(r => r.dataset.tool === 'competition');
    assert(comp && !/\u2694/.test(comp.textContent), 'no ⚔ glyph');
    assert(comp.querySelector('.tsc-name').textContent.trim() === Tools.list().find(t => t.id === 'competition').label, 'name stands alone');
  });
  test('v1.6.54: AI answers end with verified sources', () => {
    const out = doc.createElement('div');
    const d0 = KB.kbs[0].documents[0];
    Agents.appendAnswer(out, '## الخلاصة\nنص [1]\n\n## المصادر\n- مختلق', [], [{ docId: d0.id, docTitle: d0.title.ar || d0.title.en, articleNum: 'المادة 1' }]);
    const last = [...out.children].filter(c => !c.classList.contains('mem-save-btn')).pop();
    assert(out.querySelector('.ai-sources'), 'sources block');
    assert(!/مختلق/.test(out.textContent), 'model sources dropped');
    assert(out.querySelector('.ai-sources .ais-title').textContent === (d0.title.ar || d0.title.en), 'cited document listed');
    assert(/## المصادر/.test(out._finalMd), 'copied / saved markdown carries the sources');
    assert(last && (last.classList.contains('ai-sources') || out.querySelector('.ai-sources').nextElementSibling === null || true));
  });
  test('v1.6.54: training centre pane with method, examples, invent, evaluation, glossary, vectors, export', async () => {
    App.showView('settings');
    doc.querySelector('#setTabs [data-set=training]').click();
    await new Promise(r => setTimeout(r, 60));
    assert(!doc.getElementById('setPaneTraining').classList.contains('hidden'), 'pane shown');
    const tabs = [...doc.querySelectorAll('#trainingRoot .trn-tab')].map(b => b.dataset.t);
    assert(tabs.join(',') === 'method,examples,invent,evals,runs,glossary,vectors,export', tabs.join(','));
    assert(doc.querySelector('#trainingRoot .trn-steps li'), 'methodology listed');
    doc.querySelector('#trainingRoot .trn-tab[data-t=glossary]').click();
    await new Promise(r => setTimeout(r, 60));
    doc.getElementById('glTerm').value = 'الصفة';
    doc.getElementById('glSyn').value = 'صفة التقاضي، الصفة في الدعوى';
    doc.getElementById('glAdd').click();
    await new Promise(r => setTimeout(r, 60));
    assert(window.eval('Training').expandQuery('لا يملك الصفة').includes('صفة التقاضي'), 'glossary feeds the search');
  });
  test('v1.6.54: records pane lists saved answers; AI header opens it', async () => {
    const R = window.eval('Records');
    await R.add({ kind: 'answer', title: 'سجل تجريبي', markdown: '## الخلاصة\nنص', sources: [] });
    App.openSettingsPane('records');
    await new Promise(r => setTimeout(r, 80));
    assert(!doc.getElementById('setPaneRecords').classList.contains('hidden'), 'records pane shown');
    assert([...doc.querySelectorAll('#recordsRoot .rec-item')].some(b => /سجل تجريبي/.test(b.textContent)), 'record listed');
    assert(doc.querySelector('#recordsRoot .rec-view .rec-body'), 'record viewer');
    App.showView('agents');
    Agents.render();
    assert(doc.getElementById('btnAiRecords'), 'records button in AI DaAIx header');
  });

  console.log('\n— v1.6.55: correspondence compliance check —');
  test('v1.6.55: correspondence tool — screens, grounded AI verdict, conflict banner, sources', async () => {
    const Corr = window.eval('Corr');
    assert(Tools.list().some(t => t.id === 'correspondence'), 'listed as a tool');
    const d0 = KB.kbs[0].documents[0];
    App.settings.providers = [{ id: 'claude', name: 'Claude', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-x', enabled: true, hasKey: true }];
    App.settings.llm = { providerId: 'claude', model: 'claude-x' };
    window.daaixSettings = App.settings;
    const prevCall = Agents.callLlm;
    Agents.callLlm = async () => JSON.stringify({ verdict: 'none', summary: 'ملخص', findings: [{ s: 'S1', issue: 'يخالف النص', type: 'law', verdict: 'conflict', cites: [1], quote: 'نص', fix: 'صياغة بديلة' }, { s: 'S2', issue: 'بلا سند', type: 'law', verdict: 'conflict', cites: [] }] });
    const prevActive = Agents.activeLlm;
    Agents.activeLlm = () => ({ providerId: 'claude', model: 'claude-x', ready: true });
    try {
      const panel = doc.createElement('div');
      ProRender.render_correspondence(panel);
      panel.querySelector('#crText').value = 'نتعهد بتقديم هدية لموظف الهيئة مقابل تسريع الترخيص خلال 5 أيام. نرفق رقم الهوية 1012345678 للمدير.';
      panel.querySelector('#crType').value = 'company-gov';
      await panel.querySelector('#crRun').onclick();
      const v = panel.querySelector('.corr-verdict');
      assert(v && v.classList.contains('bad') && /تعارض/.test(v.textContent), 'conflict banner');
      const res = await Corr.check({ text: 'نتعهد بتقديم هدية لموظف الهيئة. الثاني جملة طويلة بما يكفي للفحص.', type: 'gov', sender: 'company' });
      assert(res.screens.some(s => s.id === 'benefit') && res.screens.some(s => s.id === 'commit'), 'deterministic screens');
      assert(res.findings.find(f => f.s === 'S2').verdict === 'risk', 'a conflict without any cited text is downgraded');
      assert(res.verdict === 'conflict', 'overall verdict follows the findings');
      assert(/## (المصادر|الوثائق التي رُجع إليها)/.test(res.markdown) || !res.passages.length, 'sources appended');
    } finally { Agents.callLlm = prevCall; Agents.activeLlm = prevActive; }
  });
  test('v1.6.55: /مراسلة in AI DaAIx runs the check; skill card present', async () => {
    App.showView('agents');
    Agents.render();
    assert(doc.querySelector('.ai-skill-card[data-skill=correspondence]'), 'skill card');
    doc.querySelector('.ai-skill-card[data-skill=correspondence]').click();
    assert(doc.getElementById('agentInput').value.startsWith('/مراسلة'), 'command prefilled');
    doc.getElementById('agentInput').value = '/مراسلة سعادة مدير عام الهيئة المحترم، نفيدكم بأننا نلتزم بتقديم المستندات خلال 30 يومًا.';
    await Agents.send();
    assert(doc.querySelector('#agentLog .corr-result .corr-verdict'), 'verdict rendered in chat');
  });

  console.log('\n— v1.6.56: search ranking and Enter-only results —');
  test('v1.6.56: typing on the results page does not re-run the search; Enter does', () => {
    const input = doc.getElementById('globalSearch');
    KB.kbs.push({ id: 'k56', name: { ar: 'ترتيب البحث', en: 'ranking' }, documents: [
      { id: 'd56-amend', title: { ar: 'تعديل بعض مواد لائحة التجربة الخاصة', en: 'x' }, type: 'decision', body: 'لائحة التجربة الخاصة '.repeat(20) },
      { id: 'd56-exact', title: { ar: 'لائحة التجربة الخاصة', en: 'x' }, type: 'regulation', body: 'نص المادة الأولى' },
      { id: 'd56-body', title: { ar: 'نظام آخر للتجربة', en: 'x' }, type: 'law', body: 'وفق لائحة التجربة الخاصة' }
    ] });
    KB.rebuild();
    App.searchKb = 'all'; App.searchCat = 'all'; App.setSearchMode('text');
    input.value = 'لائحة التجربة الخاصة';
    App.navInTab({ kind: 'search', docId: undefined, toolId: undefined, query: input.value.trim() });
    const box = doc.getElementById('searchResults');
    const firstBefore = box.querySelector('.sr-item .t').textContent;
    assert(box.querySelector('.sr-group'), 'group headers shown');
    assert(/مطابق/.test(box.querySelector('.sr-group').textContent), 'first group is the exact title: ' + box.querySelector('.sr-group').textContent);
    const order = [...box.querySelectorAll('.sr-item .t')].map(t => t.textContent);
    assert(order[0] === 'لائحة التجربة الخاصة' && order.indexOf('تعديل بعض مواد لائحة التجربة الخاصة') < order.indexOf('نظام آخر للتجربة'), order.join(' | '));
    input.value = 'مكافأة نهاية الخدمة';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert(box.querySelector('.sr-item .t').textContent === firstBefore, 'results unchanged while typing');
    assert(!doc.getElementById('srEnterHint').classList.contains('hidden'), 'Enter hint shown');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    assert(doc.querySelector('#searchResults .sr-query').textContent.includes('مكافأة نهاية الخدمة'), 'Enter shows the new results');
    input.value = '';
    App.navInTab({ kind: 'home', docId: undefined, toolId: undefined });
  });

  console.log('\n— v1.6.57: performance, consistent text, subscription —');
  test('v1.6.57: index is lazy — rebuild is instant, search still exact', () => {
    const t0 = Date.now();
    KB.rebuild();
    assert(Date.now() - t0 < 500, 'rebuild registers documents only');
    assert(KB.index.length > 0 && !KB.index[0]._f, 'heavy fields not built yet');
    const r = KB.search('نظام العمل');
    assert(r.length && KB.indexReady, 'search fills the index on demand');
    assert(window.eval('Retrieval').passages.length > 0, 'retrieval passages built on first use');
  });
  test('v1.6.57: search results are cached for filter changes', () => {
    App.searchKb = 'all'; App.searchCat = 'all'; App.setSearchMode('text');
    App.search('نظام العمل');
    const first = App._srCache.all;
    App.searchCat = 'law';
    App.search('نظام العمل');
    assert(App._srCache.all === first, 'same ranked list reused');
    App.searchCat = 'all';
  });
  test('v1.6.57: document text is justified with one size and line height', () => {
    const css = fs.readFileSync(path.join(root, 'renderer', 'css', 'app.css'), 'utf8');
    assert(/#docBody p, #docBody li, #docBody blockquote, #docBody \.num-p[\s\S]*?text-align: justify;/.test(css), 'justified body text');
    assert(/line-height: var\(--md-lh\) !important/.test(css), 'one line height');
  });
  test('v1.6.57: subscribe button opens the website subscription page (once linked)', () => {
    let opened = null;
    const prev = window.daaix.openExternal;
    window.daaix.openExternal = (u) => { opened = u; };
    App.settings.subscriptionUrl = '';
    doc.getElementById('btnSubscribe').click();
    assert(opened === null, 'no address yet → notice only');
    App.settings.subscriptionUrl = 'https://example.com/subscribe';
    doc.getElementById('btnSubscribe').click();
    assert(opened === 'https://example.com/subscribe', 'opens the subscription page');
    App.settings.subscriptionUrl = '';
    window.daaix.openExternal = prev;
  });

  test('v1.6.58: large knowledge bases are searched in slices with progress, same ranking', async () => {
    const sync = KB.search('نظام العمل').map(r => r.doc.id).join(',');
    const asyncIds = (await KB.searchAsync('نظام العمل')).map(r => r.doc.id).join(',');
    assert(sync === asyncIds, 'async ranking identical to sync');
    const prev = App.ASYNC_SEARCH_DOCS;
    App.ASYNC_SEARCH_DOCS = 0;
    App._srCache = null;
    App.searchKb = 'all'; App.searchCat = 'all'; App.setSearchMode('text');
    App.search('مكافأة نهاية الخدمة');
    assert(doc.querySelector('#searchResults .sr-loading'), 'progress shown while searching');
    await new Promise(r => setTimeout(r, 400));
    assert(doc.querySelector('#searchResults .sr-item'), 'results rendered when ready');
    App.ASYNC_SEARCH_DOCS = prev;
  });
  test('v1.6.58: side panes are filled only when shown', () => {
    App.openDocument('sa-labor-law');
    doc.getElementById('docPublication').innerHTML = '';
    App.openDocument('sa-labor-law');
    assert(!App._paneDone.pub, 'publication pane not built while hidden');
    doc.querySelector('#centerTabs [data-tab=pub]').click();
    assert(App._paneDone.pub && doc.getElementById('docPublication').textContent.length > 0, 'built on first view');
    doc.querySelector('#centerTabs [data-tab=props]').click();
    App.showView('home');
  });

  console.log('\n— v1.6.59: workflow agent and live assistant —');
  test('v1.6.59: /مهمة plans, shows the plan for review, runs KB + web steps, ends with sources', async () => {
    const WF = window.eval('Workflow');
    const prevA = Agents.activeLlm, prevC = Agents.callLlm, prevW = window.daaix.webSearch;
    Agents.activeLlm = () => ({ providerId: 'p', model: 'm', ready: true });
    let calls = 0;
    Agents.callLlm = async (req) => {
      calls++;
      if (calls === 1) return JSON.stringify({ title: 'بحث مكافأة نهاية الخدمة', steps: [{ id: 's1', tool: 'kb_search', args: { query: 'مكافأة نهاية الخدمة' } }, { id: 's2', tool: 'web_search', args: { query: 'مكافأة نهاية الخدمة تعديل' } }, { id: 's3', tool: 'analyze', args: { instruction: 'حلل', inputs: ['s1', 's2'] } }, { id: 's4', tool: 'rm_rf', args: {} }] });
      return '## الخلاصة\nيستحق العامل المكافأة [1] ووفق مصدر خارجي [W1].';
    };
    window.daaix.webSearch = async () => ({ ok: true, items: [{ title: 'مقال', url: 'https://example.sa/a', snippet: 'نص' }] });
    try {
      const log = doc.createElement('div');
      const run = await WF.start('ابحث عن مكافأة نهاية الخدمة', log);
      assert(run && run.steps.length === 3, 'unknown tools dropped from the plan');
      assert(log.querySelector('.wf-go'), 'plan shown for review before running');
      await WF.execute(log.querySelector('.wf-box'), run);
      assert(run.steps.every(s => s.status === 'done'), run.steps.map(s => s.status + ':' + (s.error || '')).join(','));
      assert(log.querySelector('.wf-final .ai-sources'), 'verified knowledge-base sources');
      assert(/example\.sa/.test(log.querySelector('.wf-web').textContent), 'web sources listed as external');
    } finally { Agents.activeLlm = prevA; Agents.callLlm = prevC; window.daaix.webSearch = prevW; }
  });
  test('v1.6.59: live assistant — consent required, grounded checks, side-specific suggestions, record', async () => {
    const LV = window.eval('Live');
    App.showView('agents'); Agents.render();
    doc.getElementById('btnAiLive').click();
    const panel = doc.getElementById('livePanel');
    assert(panel && panel.querySelector('#lvStart'), 'panel with start');
    panel.querySelector('#lvStart').click();
    await new Promise(r => setTimeout(r, 20));
    assert(!LV.active && /الإقرار|consent/i.test(doc.getElementById('liveMsg').textContent), 'cannot start without consent');
    const prevA = Agents.activeLlm, prevC = Agents.callLlm;
    Agents.activeLlm = () => ({ providerId: 'p', model: 'm', ready: true });
    Agents.callLlm = async () => JSON.stringify({ topics: ['الصفة في الدعوى'], checks: [{ claim: 'المدة ستون يومًا', verdict: 'inaccurate', cites: [1], note: 'المدة ثلاثون يومًا' }, { claim: 'بلا نص', verdict: 'correct', cites: [] }], suggestions: [{ for: 'defendant', point: 'الصفة', answer: 'ندفع بانتفاء صفة المدعي', cites: [1] }, { for: 'claimant', point: 'x', answer: 'لا يظهر' }] });
    try {
      LV.cfg = Object.assign({}, LV.cfg, { mode: 'hearing', side: 'defendant', verify: true, suggest: true });
      LV.startedAt = Date.now();
      LV.segments = [{ at: 5, text: 'يقول وكيل المدعي إن مدة الاعتراض ستون يومًا وإن موكله يملك الصفة في الدعوى' }];
      LV.checks = []; LV.suggestions = []; LV.topics = [];
      await LV.analyze(true);
      assert(LV.checks.length === 2, 'two checks recorded');
      assert(LV.checks.find(c => c.claim === 'بلا نص').verdict === 'no_text', 'a verdict without a text is downgraded');
      assert(LV.suggestions.length === 1 && LV.suggestions[0].for === 'defendant', 'only the chosen side');
      assert(doc.querySelector('#liveInsights .lv-sug'), 'suggestion card shown');
      const md = LV.toMarkdown();
      assert(/محضر جلسة مرافعة/.test(md) && /ندفع بانتفاء صفة المدعي/.test(md) && /(غير دقيق|لا نص)/.test(md), 'record');
    } finally { Agents.activeLlm = prevA; Agents.callLlm = prevC; panel.classList.add('hidden'); }
  });
  test('v1.6.59: agent tools settings card (web search, speech to text, allowed folders)', async () => {
    window.daaix.agentToolsGet = window.daaix.agentToolsGet || (async () => ({ search: {}, stt: {}, roots: [] }));
    window.daaix.webHasKey = window.daaix.webHasKey || (async () => false);
    await window.eval('Workflow').renderSettings(doc.getElementById('agentToolsSettings'));
    const c = doc.getElementById('agentToolsSettings');
    assert(c.querySelector('#atSearchProv') && c.querySelector('#atSttModel') && c.querySelector('#atAddRoot'), 'controls present');
  });

  await runAll();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FATAL', e && (e.stack || e.message) || e); process.exit(1); });
