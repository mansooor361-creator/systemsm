'use strict';

const { app, BrowserWindow, ipcMain, dialog, Notification, shell, Menu, safeStorage, session, desktopCapturer } = require('electron');
const zlib = require('zlib');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Store } = require('./store');
const { convertToMarkdown } = require('./convert');
const { checkForKbUpdates } = require('./updater');

app.setName('DaAIx');

process.on('uncaughtException', (err) => {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'daaix-error.log'),
      new Date().toISOString() + ' MAIN: ' + ((err && err.stack) || String(err)) + '\n');
  } catch (_) {}
  try { dialog.showErrorBox('DaAIx', String((err && err.message) || err)); } catch (_) {}
});
process.on('unhandledRejection', (err) => {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'daaix-error.log'),
      new Date().toISOString() + ' MAIN(rejection): ' + ((err && err.stack) || String(err)) + '\n');
  } catch (_) {}
});

const store = new Store();
const LLM = require('./llm');
const keyring = LLM.makeKeyring(store, safeStorage);
let mainWindow = null;

function createWindow() {
  const bounds = store.get('windowBounds', { width: 1440, height: 900 });
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 1100,
    minHeight: 700,
    title: 'DaAIx',
    show: false,
    backgroundColor: '#0f1420',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  /* v1.6.57: show the window when the first frame is painted (no blank flash) */
  mainWindow.once('ready-to-show', () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show(); });
  setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show(); }, 4000);

  mainWindow.on('resize', saveBounds);
  mainWindow.on('move', saveBounds);
  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/* v1.6.57: window bounds are saved once the move / resize settles, not on every event */
let boundsTimer = null;
function saveBounds() {
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isMinimized()) store.set('windowBounds', mainWindow.getBounds());
  }, 500);
}

Menu.setApplicationMenu(null);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    try { LLM.migrateKeys(store, keyring); } catch { /* keychain unavailable: keys stay as before */ }
    /* v1.6.59: live assistant — microphone for our own window only, and system audio
       (loopback, Windows) through getDisplayMedia so a Teams / Zoom hearing can be heard */
    try {
      session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => {
        const own = wc && wc.getURL && String(wc.getURL()).startsWith('file://');
        cb(!!own);
      });
      session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
        desktopCapturer.getSources({ types: ['screen'] }).then(src => {
          callback(src && src[0] ? { video: src[0], audio: 'loopback' } : {});
        }).catch(() => callback({}));
      });
    } catch { /* older runtimes */ }
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
    scheduleUpdateCheck();
  }).catch((err) => {
    try {
      fs.appendFileSync(path.join(app.getPath('userData'), 'daaix-error.log'),
        new Date().toISOString() + ' WHENREADY: ' + ((err && err.stack) || String(err)) + '\n');
    } catch (_) {}
    try { dialog.showErrorBox('DaAIx', String((err && err.message) || err)); } catch (_) {}
  });

  app.on('before-quit', () => { try { store.flushNow(); } catch { /* ignore */ } });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}

function scheduleUpdateCheck() {
  const interval = store.get('updateIntervalMinutes', 60) * 60 * 1000;
  const run = async () => {
    try {
      const result = await checkForKbUpdates(store);
      if (result && result.updates.length && mainWindow) {
        mainWindow.webContents.send('kb:update-available', result);
        if (Notification.isSupported()) {
          new Notification({
            title: 'DaAIx — تحديثات قواعد المعرفة',
            body: `توفر ${result.updates.length} تحديثًا جديدًا لقواعد المعرفة.`
          }).show();
        }
      }
    } catch (e) { /* offline: silent */ }
  };
  setTimeout(run, 15000);
  setInterval(run, Math.max(interval, 5 * 60 * 1000));
}

/* ------------------------------ IPC ------------------------------ */

/* v1.6.48: the renderer never sees API keys or encrypted blobs (R3). */
const SETTINGS_BLOCKED = new Set(['llmKeys', 'githubTokens', 'agentTools']);
ipcMain.handle('settings:get', () => LLM.publicSettings(store.getAll(), keyring));
ipcMain.handle('settings:set', (_e, patch) => {
  const clean = {};
  Object.keys(patch && typeof patch === 'object' ? patch : {}).forEach(k => { if (!SETTINGS_BLOCKED.has(k)) clean[k] = patch[k]; });
  store.setMany(LLM.absorbKeys(clean, keyring, store.getAll()));
  return LLM.publicSettings(store.getAll(), keyring);
});
ipcMain.handle('llm:chat', (_e, req) => LLM.chat(store.getAll(), keyring, req && typeof req === 'object' ? req : {}, (url, opts) => require('electron').net.fetch(url, opts)));
ipcMain.handle('llm:clearKey', (_e, providerId) => {
  const id = String(providerId || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return false;
  keyring.set(id, '');
  const all = store.getAll();
  if (id === LLM.LEGACY_ID && all.llm) store.set('llm', Object.assign({}, all.llm, { apiKey: '', hasKey: false }));
  else if (Array.isArray(all.providers)) store.set('providers', all.providers.map(p => p.id === id ? Object.assign({}, p, { apiKey: '', hasKey: false }) : p));
  return true;
});
ipcMain.handle('llm:keychain', () => keyring.canEncrypt());
/* v1.6.59: workflow-agent tools — web search / reading, files in user-approved folders,
   speech to text. Settings key `agentTools` = { search: { provider, url }, roots: [], stt: { providerId, model, language } } */
const AT = require('./agenttools');
const atFetch = (url, opts) => require('electron').net.fetch(url, opts);
const atCfg = () => store.get('agentTools', {}) || {};
ipcMain.handle('web:search', (_e, query, n) => AT.webSearch(atCfg().search || {}, keyring.get('tool:websearch'), query, atFetch, n));
ipcMain.handle('web:fetch', (_e, url) => AT.webFetch(url, atFetch));
ipcMain.handle('web:setKey', (_e, key) => keyring.set('tool:websearch', String(key || '').trim()));
ipcMain.handle('web:hasKey', () => keyring.has('tool:websearch'));
ipcMain.handle('files:addRoot', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const cfg = Object.assign({}, atCfg());
  cfg.roots = [...new Set((cfg.roots || []).concat(r.filePaths[0]))].slice(0, 20);
  store.set('agentTools', cfg);
  return cfg.roots;
});
ipcMain.handle('files:removeRoot', (_e, root) => {
  const cfg = Object.assign({}, atCfg());
  cfg.roots = (cfg.roots || []).filter(x => x !== root);
  store.set('agentTools', cfg);
  return cfg.roots;
});
/* search / speech settings (folders change only through the folder dialog above) */
ipcMain.handle('agentTools:get', () => { const c = atCfg(); return { search: c.search || {}, stt: c.stt || {}, roots: c.roots || [] }; });
ipcMain.handle('agentTools:set', (_e, patch) => {
  const c = Object.assign({}, atCfg());
  const p = patch && typeof patch === 'object' ? patch : {};
  if (p.search) c.search = { provider: AT.SEARCH_PROVIDERS[p.search.provider] ? p.search.provider : 'tavily', url: /^https:\/\//i.test(p.search.url || '') ? String(p.search.url).slice(0, 300) : '' };
  if (p.stt) c.stt = { providerId: String(p.stt.providerId || '').slice(0, 60), model: String(p.stt.model || '').slice(0, 80), language: String(p.stt.language || '').slice(0, 5) };
  store.set('agentTools', c);
  return { search: c.search || {}, stt: c.stt || {}, roots: c.roots || [] };
});
ipcMain.handle('files:list', (_e, dir) => AT.listFiles(atCfg().roots || [], dir, fs));
ipcMain.handle('files:read', (_e, p) => AT.readFile(atCfg().roots || [], p, fs));
/* every write is confirmed by the user in a native dialog the renderer cannot answer */
ipcMain.handle('files:write', async (_e, p, text, reason) => {
  const abs = AT.inside(atCfg().roots || [], p);
  if (!abs) return { ok: false, error: 'outside' };
  const exists = fs.existsSync(abs);
  const ar = (store.get('language') || 'ar') !== 'en';
  const r = await dialog.showMessageBox(mainWindow, {
    type: 'question', buttons: ar ? ['حفظ', 'إلغاء'] : ['Save', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
    title: 'DaAIx', message: ar ? (exists ? 'يريد الوكيل تعديل ملف على جهازك' : 'يريد الوكيل إنشاء ملف على جهازك') : (exists ? 'The agent wants to modify a file' : 'The agent wants to create a file'),
    detail: `${abs}\n\n${String(reason || '').slice(0, 300)}\n\n${String(text || '').slice(0, 600)}${String(text || '').length > 600 ? '\n…' : ''}${exists ? (ar ? '\n\n(ستُحفظ نسخة احتياطية .bak)' : '\n\n(a .bak copy is kept)') : ''}`
  });
  if (r.response !== 0) return { ok: false, error: 'declined' };
  return AT.writeFile(atCfg().roots || [], abs, text, fs);
});
ipcMain.handle('stt:transcribe', (_e, req) => {
  const c = atCfg().stt || {};
  const p = LLM.resolveProvider(store.getAll(), keyring, (req && req.providerId) || c.providerId);
  if (!p) return { ok: false, error: 'provider' };
  return AT.transcribe(p, p.apiKey, Object.assign({ model: c.model, language: c.language }, req || {}), atFetch);
});

ipcMain.handle('llm:embed', (_e, req) => LLM.embed(store.getAll(), keyring, req && typeof req === 'object' ? req : {}, (url, opts) => require('electron').net.fetch(url, opts)));

/* v1.6.53: save a text export (CSV, ICS, Markdown) chosen by the user */
ipcMain.handle('file:saveText', async (_e, name, text) => {
  const safe = String(name || 'export.txt').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);
  if (typeof text !== 'string' || text.length > 20e6) return { ok: false };
  const res = await dialog.showSaveDialog(mainWindow, { defaultPath: safe });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, text, 'utf8');
  return { ok: true, path: res.filePath };
});

/* v1.6.59: save a recording (audio bytes) through a save dialog */
ipcMain.handle('file:saveBinary', async (_e, name, bytes) => {
  const safe = String(name || 'recording.webm').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);
  const buf = Buffer.from(bytes || []);
  if (!buf.length || buf.length > 800 * 1024 * 1024) return { ok: false };
  const res = await dialog.showSaveDialog(mainWindow, { defaultPath: safe });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  await fs.promises.writeFile(res.filePath, buf);
  return { ok: true, path: res.filePath };
});

/* v1.6.52: legal data API connectors (keys in the keychain as conn:<id>) */
const Connectors = require('./connectors');
ipcMain.handle('conn:presets', () => Connectors.PRESETS);
ipcMain.handle('conn:run', (_e, connector, query, opts) =>
  Connectors.run(connector, query, keyring, (url, o) => require('electron').net.fetch(url, o), opts && typeof opts === 'object' ? { page: opts.page, sample: !!opts.sample } : {}));
ipcMain.handle('conn:setKey', (_e, id, key) => {
  if (!/^[a-z0-9][a-z0-9_-]{0,48}$/.test(String(id || ''))) return false;
  return keyring.set('conn:' + id, String(key || '').trim());
});
ipcMain.handle('conn:hasKey', (_e, id) => keyring.has('conn:' + String(id || '')));

/* v1.6.51: English translations of documents, one JSON file per document under
   userData/translations (file name = hash of the document id). */
/* v1.6.54: records of studies / projects and the agent-training set */
const { makeCollections } = require('./collections');
let collections = null;
const coll = () => collections || (collections = makeCollections(path.join(app.getPath('userData'), 'daaix-data'), fs));
ipcMain.handle('data:read', (_e, name) => coll().read(name));
ipcMain.handle('data:write', (_e, name, data) => coll().write(name, data));

const trDir = () => path.join(app.getPath('userData'), 'translations');
const trFile = (docId) => path.join(trDir(), crypto.createHash('sha1').update(String(docId)).digest('hex') + '.json');
ipcMain.handle('tr:get', (_e, docId) => {
  if (!docId || typeof docId !== 'string') return null;
  try { return JSON.parse(fs.readFileSync(trFile(docId), 'utf8')); } catch { return null; }
});
ipcMain.handle('tr:save', (_e, docId, data) => {
  if (!docId || typeof docId !== 'string' || !data || typeof data.md !== 'string' || data.md.length > 5e6) return false;
  try {
    fs.mkdirSync(trDir(), { recursive: true });
    const keep = { docId, md: data.md, hash: String(data.hash || ''), provider: String(data.provider || ''), model: String(data.model || ''), at: new Date().toISOString() };
    fs.writeFileSync(trFile(docId), JSON.stringify(keep));
    return true;
  } catch { return false; }
});
ipcMain.handle('tr:delete', (_e, docId) => {
  if (!docId || typeof docId !== 'string') return false;
  try { fs.unlinkSync(trFile(docId)); } catch { /* not there */ }
  return true;
});

ipcMain.handle('fs:readLocalFile', async (_e, filterName, extensions) => {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    properties: ['openFile'],
    filters: [{ name: filterName || 'Files', extensions: extensions || ['*'] }]
  });
  if (canceled || !filePaths.length) return null;
  const p = filePaths[0];
  return { path: p, name: path.basename(p), data: fs.readFileSync(p).toString('base64') };
});

ipcMain.handle('convert:toMarkdown', async (_e, payload) => {
  try {
    const md = await convertToMarkdown(payload.path, Buffer.from(payload.data, 'base64'));
    return { ok: true, markdown: md };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
});

ipcMain.handle('notes:save', (_e, note) => {
  const dir = path.join(app.getPath('userData'), 'notes');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${note.id}.md`);
  fs.writeFileSync(file, note.markdown, 'utf8');
  return { ok: true, file };
});
ipcMain.handle('notes:load', () => {
  const dir = path.join(app.getPath('userData'), 'notes');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(f => {
    const stat = fs.statSync(path.join(dir, f));
    return { id: f.replace(/\.md$/, ''), markdown: fs.readFileSync(path.join(dir, f), 'utf8'), modified: stat.mtimeMs };
  });
});
ipcMain.handle('notes:delete', (_e, id) => {
  const file = path.join(app.getPath('userData'), 'notes', `${id}.md`);
  if (fs.existsSync(file)) fs.unlinkSync(file);
  return { ok: true };
});

ipcMain.handle('skills:import', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: 'SKILL.md', extensions: ['md', 'markdown', 'txt'] }]
    });
    if (canceled || !filePaths.length) return { ok: false };
    const p = filePaths[0];
    return { ok: true, name: path.basename(p, path.extname(p)), markdown: fs.readFileSync(p, 'utf8') };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('skills:export', async (_e, name, markdown) => {
  try {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const safe = String(name || 'skill').replace(/[\\/:*?"<>|]/g, '-');
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: safe + '-SKILL.md',
      filters: [{ name: 'SKILL.md', extensions: ['md'] }]
    });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, String(markdown || ''), 'utf8');
    return { ok: true, file: filePath };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

/* ---------- AI assistant projects: one folder per project ---------- */
function projectsDir() {
  const dir = path.join(app.getPath('userData'), 'projects');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function safeProjectName(name) {
  return String(name || 'project').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80) || 'project';
}
ipcMain.handle('projects:save', (_e, name, projectMd, agentsMd) => {
  try {
    const dir = path.join(projectsDir(), safeProjectName(name));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'project.md'), String(projectMd || ''), 'utf8');
    fs.writeFileSync(path.join(dir, 'AGENTS.md'), String(agentsMd || ''), 'utf8');
    return { ok: true, dir };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});
ipcMain.handle('projects:list', () => {
  try {
    const dir = projectsDir();
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => ({ name: d.name, dir: path.join(dir, d.name) }));
  } catch (e) {
    return [];
  }
});
ipcMain.handle('projects:load', (_e, name) => {
  try {
    const dir = path.join(projectsDir(), safeProjectName(name));
    const read = f => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch (_) { return ''; } };
    return { ok: true, projectMd: read('project.md'), agentsMd: read('AGENTS.md'), dir };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});
ipcMain.handle('projects:delete', (_e, name) => {
  try {
    const dir = path.join(projectsDir(), safeProjectName(name));
    fs.rmSync(dir, { recursive: true, force: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

const SAFE_KB_ID = /^[A-Za-z0-9._-]{1,120}$/;
ipcMain.handle('kb:saveDownloaded', (_e, kb) => {
  if (!kb || !SAFE_KB_ID.test(String(kb.id)) || /^\.+$/.test(kb.id)) return { ok: false, error: 'bad-id' };
  const dir = path.join(app.getPath('userData'), 'kb');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${kb.id}.json`);
  fs.writeFileSync(file, JSON.stringify(kb), 'utf8');
  return { ok: true, file };
});
ipcMain.handle('kb:deleteDownloaded', (_e, kbId) => {
  if (!SAFE_KB_ID.test(String(kbId)) || /^\.+$/.test(kbId)) return { ok: false, error: 'bad-id' };
  const dir = path.join(app.getPath('userData'), 'kb');
  const file = path.join(dir, `${kbId}.json`);
  try { if (fs.existsSync(file)) fs.rmSync(file); return { ok: true }; }
  catch (err) { return { ok: false, error: String(err && err.message || err) }; }
});
/* v1.6.57: read the knowledge bases asynchronously so the main process stays responsive */
ipcMain.handle('kb:loadDownloaded', async () => {
  const dir = path.join(app.getPath('userData'), 'kb');
  let files = [];
  try { files = (await fs.promises.readdir(dir)).filter(f => f.endsWith('.json')); } catch { return []; }
  const out = await Promise.all(files.map(async f => {
    try { return JSON.parse(await fs.promises.readFile(path.join(dir, f), 'utf8')); } catch { return null; }
  }));
  return out.filter(Boolean);
});

ipcMain.handle('kb:checkUpdates', async () => {
  try { return await checkForKbUpdates(store); } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

ipcMain.handle('net:post', async (_e, url, apiKey, body) => {
  try {
    const { net } = require('electron');
    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
    const res = await net.fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    return { error: String(e.message || e) };
  }
});

ipcMain.handle('net:getText', async (_e, url) => {
  try {
    const { net } = require('electron');
    if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('bad url');
    const res = await net.fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { ok: true, text: await res.text() };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('kb:fetchRemote', async (_e, url) => {
  try {
    const res = await netFetch(url);
    return { ok: true, data: res };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

const fsp = fs.promises;

function kbProgress(data) {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('kb:progress', data);
}

async function walkFiles(dir, exts) {
  const out = [];
  async function walk(d) {
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) await walk(full);
      else if (exts.test(ent.name)) out.push(full);
    }
  }
  await walk(dir);
  return out;
}

/* v1.6.46: Markdown folders — read YAML front matter and infer the document type so the
   search filters (laws, regulations, rulings…) and the home updates work for local bases */
function parseFrontMatter(raw) {
  const m = String(raw).match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/);
  if (!m) return { meta: {}, body: String(raw) };
  const meta = {};
  m[1].split(/\r?\n/).forEach(line => {
    const kv = line.match(/^\s*([^:#]+?)\s*:\s*(.*?)\s*$/);
    if (kv) meta[kv[1].trim().toLowerCase()] = kv[2].replace(/^["']|["']$/g, '');
  });
  return { meta, body: String(raw).slice(m[0].length) };
}

const LOCAL_TYPES = ['law', 'regulation', 'decision', 'agreement', 'ruling', 'principle', 'circular'];
function inferDocType(text) {
  const words = String(text || '').split(/[^\p{L}]+/u).filter(Boolean);
  for (let w of words) {
    const lw = w.toLowerCase();
    if (LOCAL_TYPES.includes(lw)) return lw;
    w = w.replace(/^(\u0648|\u0641)?(\u0628|\u0644|\u0643)?(\u0627\u0644)?/, '');
    if (/^(\u0644\u0627\u0626\u062d|\u0644\u0648\u0627\u0626\u062d)/.test(w) || lw.startsWith('regulation')) return 'regulation';
    if (/^(\u062a\u0639\u0645\u064a\u0645|\u062a\u0639\u0627\u0645\u064a\u0645)/.test(w) || lw.startsWith('circular')) return 'circular';
    if (/^(\u0627\u062a\u0641\u0627\u0642\u064a|\u0645\u0639\u0627\u0647\u062f)/.test(w) || /^(agreement|treat)/.test(lw)) return 'agreement';
    if (/^(\u0645\u0628\u062f\u0623|\u0645\u0628\u0627\u062f\u0626)/.test(w) || lw.startsWith('principle')) return 'principle';
    if (/^(\u062d\u0643\u0645$|\u0623\u062d\u0643\u0627\u0645|\u0627\u062d\u0643\u0627\u0645)/.test(w) || /^(ruling|judg)/.test(lw)) return 'ruling';
    if (/^\u0642\u0631\u0627\u0631/.test(w) || lw.startsWith('decision')) return 'decision';
    if (/^(\u0646\u0638\u0627\u0645|\u0623\u0646\u0638\u0645\u0629|\u0627\u0646\u0638\u0645\u0629|\u0642\u0627\u0646\u0648\u0646|\u0642\u0648\u0627\u0646\u064a\u0646)/.test(w) || /^(law|statute|act)$/.test(lw)) return 'law';
  }
  return null;
}

/* one Markdown file -> one knowledge-base document (shared by folders and GitHub) */
function markdownDoc(idSeed, rel, raw, modified, change) {
  const { meta, body } = parseFrontMatter(raw);
  const titleMatch = body.match(/^#\s+(.+)$/m);
  const name = path.basename(rel).replace(/\.(md|markdown)$/i, '');
  const parentName = path.basename(path.dirname(rel)) === '.' ? '' : path.basename(path.dirname(rel));
  const title = meta.title || meta['\u0627\u0644\u0639\u0646\u0648\u0627\u0646'] || (titleMatch ? titleMatch[1].trim() : name);
  const folders = path.dirname(rel).split(/[\\/]/).filter(x => x && x !== '.').reverse().join(' ');
  const type = inferDocType(meta.type || meta['\u0627\u0644\u0646\u0648\u0639'] || '') || inferDocType(title) || inferDocType(folders) || 'note';
  const issuer = meta.issuer || meta['\u0627\u0644\u062c\u0647\u0629'] || parentName || '\u2014';
  return {
    id: 'note-' + crypto.createHash('sha1').update(idSeed).digest('hex').slice(0, 20),
    type,
    title: { ar: title, en: meta.title_en || name },
    issuer: { ar: issuer, en: issuer },
    number: meta.number || meta['\u0627\u0644\u0631\u0642\u0645'] || '\u2014',
    date: meta.date || meta['\u0627\u0644\u062a\u0627\u0631\u064a\u062e'] || modified || '\u2014',
    status: /^(in_force|in_force_amended|not_in_force|suspended|repealed)$/.test(meta.status || '') ? meta.status : 'in_force',
    version: 1,
    summary: null, articles: [], relations: [], sources: [],
    /* the file's last change drives the home updates of this knowledge base */
    versionHistory: modified ? [{ version: 1, date: modified, change: change || { ar: '\u0623\u064f\u0636\u064a\u0641\u062a \u0623\u0648 \u0639\u064f\u062f\u0651\u0650\u0644\u062a \u0641\u064a \u0627\u0644\u0645\u062c\u0644\u062f', en: 'Added or changed in the folder' }, by: '' }] : [],
    sourceRel: rel.split(path.sep).join('/'),
    contentHash: crypto.createHash('sha1').update(raw).digest('hex'),
    body
  };
}

async function buildLocalKb(dir, fixedId) {
  kbProgress({ stage: 'scan', done: 0, total: 0, file: dir });
  const files = await walkFiles(dir, /\.(md|markdown)$/i);
  const documents = [];
  let done = 0;
  for (const f of files) {
    const raw = await fsp.readFile(f, 'utf8');
    let modified = '';
    try { modified = (await fsp.stat(f)).mtime.toISOString().slice(0, 10); } catch {}
    documents.push(markdownDoc(f, path.relative(dir, f), raw, modified));
    done++;
    kbProgress({ stage: 'read', done, total: files.length, file: path.basename(f) });
    await new Promise(r => setImmediate(r));
  }
  const kb = {
    id: fixedId || ('kb-local-' + Date.now()),
    name: { ar: '\u0642\u0627\u0639\u062f\u0629 \u0645\u062d\u0644\u064a\u0629 \u2014 ' + path.basename(dir), en: 'Local KB \u2014 ' + path.basename(dir) },
    icon: '\ud83d\udcc1', version: '1.0', updated: new Date().toISOString().slice(0, 10),
    sourcePath: dir,
    documents
  };
  return kb;
}

/* ---------- v1.6.47: a GitHub repository as a knowledge-base source ----------
   The user pushes Markdown files to a repository; the app downloads ONE archive of the
   latest commit, indexes it locally (search works offline) and checks for a new commit
   with one API call. Private repositories use a token kept in the OS keychain. */
function parseRepo(input) {
  const s = String(input || '').trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const m = s.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i) || s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}
function githubKbId(owner, repo) {
  return ('kb-gh-' + owner + '-' + repo).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 100);
}
function githubToken(key) {
  const enc = (store.get('githubTokens', {}) || {})[key];
  if (!enc) return '';
  try { return safeStorage.decryptString(Buffer.from(enc, 'base64')); } catch { return ''; }
}
function setGithubToken(key, token) {
  const all = Object.assign({}, store.get('githubTokens', {}) || {});
  if (!token) delete all[key];
  else {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) return false;
    all[key] = safeStorage.encryptString(token).toString('base64');
  }
  store.set('githubTokens', all);
  return true;
}
async function githubFetch(url, token, asBuffer) {
  const { net } = require('electron');
  const headers = { 'Accept': 'application/vnd.github+json', 'User-Agent': 'DaAIx-desktop', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await net.fetch(url, { headers, signal: AbortSignal.timeout(180000) });
  if (!res.ok) { const err = new Error('HTTP ' + res.status); err.status = res.status; throw err; }
  return asBuffer ? Buffer.from(await res.arrayBuffer()) : res.json();
}
/* minimal reader for the ustar archive GitHub serves (long names + pax paths) */
function untar(buf, onFile) {
  let off = 0, longName = null, paxPath = null;
  const str = (h, a, b) => h.subarray(a, b).toString('utf8').replace(/\0[\s\S]*$/, '');
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every(b => b === 0)) break;
    const name = str(h, 0, 100), prefix = str(h, 345, 500);
    const size = parseInt(str(h, 124, 136).trim() || '0', 8) || 0;
    const type = h[156] ? String.fromCharCode(h[156]) : '0';
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') { longName = data.toString('utf8').replace(/\0[\s\S]*$/, ''); continue; }
    if (type === 'x') { const m = data.toString('utf8').match(/\d+ path=([^\n]*)\n/); paxPath = m ? m[1] : null; continue; }
    if (type === 'g') continue;
    const full = paxPath || longName || (prefix ? prefix + '/' + name : name);
    longName = null; paxPath = null;
    if (type === '0') onFile(full, data);
  }
}
async function syncGithubKb(opts) {
  const p = parseRepo(opts && opts.repo);
  if (!p) throw new Error('bad-repo');
  const key = (p.owner + '/' + p.repo).toLowerCase();
  if (opts.token) { if (!setGithubToken(key, String(opts.token).trim())) throw new Error('no-secure-storage'); }
  const token = githubToken(key);
  const api = 'https://api.github.com/repos/' + encodeURIComponent(p.owner) + '/' + encodeURIComponent(p.repo);
  const id = githubKbId(p.owner, p.repo);
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'kb', id + '.json'), 'utf8')); } catch {}
  kbProgress({ stage: 'scan', done: 0, total: 0, file: key });
  let branch = String(opts.branch || (prev && prev.branch) || '').trim();
  if (!branch) branch = (await githubFetch(api, token)).default_branch;
  const commit = await githubFetch(api + '/commits/' + encodeURIComponent(branch), token);
  const sha = commit.sha;
  const commitDate = String((commit.commit && commit.commit.committer && commit.commit.committer.date) || '').slice(0, 10);
  if (prev && prev.githubSha === sha && !opts.force) return { ok: true, unchanged: true, id };
  const tar = zlib.gunzipSync(await githubFetch(api + '/tarball/' + sha, token, true));
  const files = [];
  untar(tar, (name, data) => {
    const rel = name.split('/').slice(1).join('/');
    if (/\.(md|markdown)$/i.test(rel) && !rel.split('/').some(seg => seg.startsWith('.'))) files.push({ rel, raw: data.toString('utf8') });
  });
  const prevByRel = new Map(((prev && prev.documents) || []).map(d => [d.sourceRel, d]));
  const shortSha = sha.slice(0, 7);
  let added = 0, changed = 0, done = 0;
  const documents = files.map(f => {
    const old = prevByRel.get(f.rel);
    const hash = crypto.createHash('sha1').update(f.raw).digest('hex');
    if (old && old.contentHash === hash) return old;
    const doc = markdownDoc(key + '/' + f.rel, f.rel, f.raw, commitDate,
      old ? { ar: '\u0639\u064f\u062f\u0651\u0650\u0644\u062a \u0641\u064a \u0627\u0644\u0645\u0633\u062a\u0648\u062f\u0639', en: 'Changed in the repository' }
          : { ar: '\u0623\u064f\u0636\u064a\u0641\u062a \u0625\u0644\u0649 \u0627\u0644\u0645\u0633\u062a\u0648\u062f\u0639', en: 'Added to the repository' });
    if (old) {
      changed++;
      doc.version = (old.version || 1) + 1;
      doc.versionHistory = (old.versionHistory || []).concat([{ version: doc.version, date: commitDate, change: doc.versionHistory[0].change, by: shortSha }]);
    } else added++;
    done++;
    kbProgress({ stage: 'read', done, total: files.length, file: f.rel });
    return doc;
  });
  kbProgress({ stage: 'read', done: files.length, total: files.length, file: key });
  const kb = {
    id, source: 'github', repo: key, branch, githubSha: sha,
    name: { ar: 'GitHub \u2014 ' + key, en: 'GitHub \u2014 ' + key },
    icon: '\ud83d\udc19', version: shortSha, updated: commitDate,
    documents
  };
  const nowRel = new Set(files.map(f => f.rel));
  const removed = [...prevByRel.keys()].filter(r => !nowRel.has(r)).length;
  return { ok: true, kb, count: documents.length, added, changed, removed };
}

ipcMain.handle('kb:githubSync', async (_e, opts) => {
  try { return await syncGithubKb(opts || {}); }
  catch (e) { return { ok: false, error: String(e.message || e), status: e.status || 0 }; }
});
ipcMain.handle('kb:githubForget', (_e, repo) => {
  const p = parseRepo(repo);
  if (p) setGithubToken((p.owner + '/' + p.repo).toLowerCase(), '');
  return { ok: true };
});

ipcMain.handle('fs:importFolder', async () => {
  try {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openDirectory']
    });
    if (canceled || !filePaths.length) return { ok: false };
    const kb = await buildLocalKb(filePaths[0]);
    return { ok: true, kb, count: kb.documents.length, sourcePath: filePaths[0] };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fs:rescanFolder', async (_e, dir, kbId) => {
  try {
    const kb = await buildLocalKb(dir, kbId);
    return { ok: true, kb, count: kb.documents.length };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('fs:convertFolder', async (_e, opts) => {
  const summary = { ok: true, converted: 0, failed: [], uploaded: 0 };
  try {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      properties: ['openDirectory']
    });
    if (canceled || !filePaths.length) return { ok: false };
    const dir = filePaths[0];
    const files = await walkFiles(dir, /\.(pdf|docx|txt|html|htm|md|markdown)$/i);
    for (const f of files) {
      try {
        const md = await convertToMarkdown(f, fs.readFileSync(f));
        const outPath = f.replace(/\.(pdf|docx|txt|html|htm|md|markdown)$/i, '') + '.md';
        fs.writeFileSync(outPath, md, 'utf8');
        summary.converted++;
        kbProgress({ stage: 'convert', done: summary.converted + summary.failed.length, total: files.length, file: path.basename(f) });
        if (opts && opts.uploadUrl) {
          try {
            const { net } = require('electron');
            const headers = { 'Content-Type': 'application/json' };
            if (opts.uploadKey) headers['Authorization'] = 'Bearer ' + opts.uploadKey;
            const res = await net.fetch(opts.uploadUrl, {
              method: 'POST', headers,
              body: JSON.stringify({ filename: path.basename(outPath), markdown: md }),
              signal: AbortSignal.timeout(30000)
            });
            if (res.ok) summary.uploaded++;
          } catch { /* upload failure keeps local file */ }
        }
      } catch (err) {
        summary.failed.push({ file: path.basename(f), error: String(err.message || err) });
      }
    }
    return summary;
  } catch (e) {
    summary.ok = false;
    summary.error = String(e.message || e);
    return summary;
  }
});

async function netFetch(url) {
  const { net } = require('electron');
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:openExternal', (_e, url) => { if (/^https?:\/\//i.test(url)) shell.openExternal(url); });
