'use strict';

/* v1.6.59: tools that let the AI DaAIx workflow agent go beyond the app — all run in the
   main process, keys stay in the OS keychain, and nothing here can be reached by a page:
   - web search (Tavily, Brave, Serper or a SearXNG server) and web page reading (https);
   - files: only inside folders the user added; writes keep a .bak copy and are confirmed by
     the user in a native dialog in main.js (an AI plan cannot write silently);
   - speech to text: OpenAI-compatible /audio/transcriptions (OpenAI, Groq, local servers). */

const path = require('path');
const zlib = require('zlib');

const SEARCH_PROVIDERS = {
  tavily: { name: 'Tavily', url: 'https://api.tavily.com/search' },
  brave: { name: 'Brave Search', url: 'https://api.search.brave.com/res/v1/web/search' },
  serper: { name: 'Serper (Google)', url: 'https://google.serper.dev/search' },
  searxng: { name: 'SearXNG', url: '' }
};

const TEXT_EXT = ['.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.html', '.htm', '.xml', '.log', '.yaml', '.yml'];
const READ_EXT = TEXT_EXT.concat(['.docx']);
const MAX_READ = 4 * 1024 * 1024;
const MAX_WRITE = 2 * 1024 * 1024;

/* ---------------- web ---------------- */
async function webSearch(cfg, key, query, fetchImpl, n) {
  const q = String(query || '').trim().slice(0, 400);
  if (!q) return { ok: false, error: 'query' };
  const count = Math.max(1, Math.min(10, n || 6));
  const prov = SEARCH_PROVIDERS[cfg && cfg.provider] ? cfg.provider : 'tavily';
  try {
    let res, data, items = [];
    if (prov === 'tavily') {
      if (!key) return { ok: false, error: 'key' };
      res = await fetchImpl(SEARCH_PROVIDERS.tavily.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ query: q, max_results: count, search_depth: 'basic' }), signal: AbortSignal.timeout(30000) });
      if (!res.ok) return { ok: false, error: 'http', status: res.status };
      data = await res.json();
      items = (data.results || []).map(r => ({ title: r.title, url: r.url, snippet: r.content }));
    } else if (prov === 'brave') {
      if (!key) return { ok: false, error: 'key' };
      res = await fetchImpl(SEARCH_PROVIDERS.brave.url + '?count=' + count + '&q=' + encodeURIComponent(q), { headers: { Accept: 'application/json', 'X-Subscription-Token': key }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) return { ok: false, error: 'http', status: res.status };
      data = await res.json();
      items = ((data.web && data.web.results) || []).map(r => ({ title: r.title, url: r.url, snippet: r.description }));
    } else if (prov === 'serper') {
      if (!key) return { ok: false, error: 'key' };
      res = await fetchImpl(SEARCH_PROVIDERS.serper.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-API-KEY': key }, body: JSON.stringify({ q, num: count }), signal: AbortSignal.timeout(30000) });
      if (!res.ok) return { ok: false, error: 'http', status: res.status };
      data = await res.json();
      items = (data.organic || []).map(r => ({ title: r.title, url: r.link, snippet: r.snippet }));
    } else {
      const base = String((cfg && cfg.url) || '').replace(/\/+$/, '');
      if (!/^https:\/\//i.test(base)) return { ok: false, error: 'url' };
      res = await fetchImpl(base + '/search?format=json&q=' + encodeURIComponent(q), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) return { ok: false, error: 'http', status: res.status };
      data = await res.json();
      items = (data.results || []).map(r => ({ title: r.title, url: r.url, snippet: r.content }));
    }
    items = items.filter(x => x && /^https?:\/\//.test(x.url || '')).slice(0, count)
      .map(x => ({ title: String(x.title || x.url).slice(0, 200), url: String(x.url), snippet: String(x.snippet || '').replace(/\s+/g, ' ').slice(0, 600) }));
    return { ok: true, provider: prov, items };
  } catch (e) {
    return { ok: false, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|noscript|svg|nav|footer|header|form)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}

async function webFetch(url, fetchImpl) {
  const u = String(url || '');
  if (!/^https:\/\//i.test(u)) return { ok: false, error: 'https' };
  try {
    const res = await fetchImpl(u, { headers: { 'User-Agent': 'DaAIx/1.6 (legal research assistant)' }, signal: AbortSignal.timeout(30000), redirect: 'follow' });
    if (!res.ok) return { ok: false, error: 'http', status: res.status };
    const type = String(res.headers && res.headers.get ? res.headers.get('content-type') || '' : '');
    if (!/text|html|json|xml/i.test(type) && type) return { ok: false, error: 'type', type };
    const body = (await res.text()).slice(0, 3 * 1024 * 1024);
    const title = (body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const text = /html/i.test(type) || /<html/i.test(body) ? htmlToText(body) : body;
    return { ok: true, url: u, title: htmlToText(title).slice(0, 200), text: text.slice(0, 60000) };
  } catch (e) {
    return { ok: false, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}

/* ---------------- files (allowed folders only) ---------------- */
function inside(roots, p) {
  const abs = path.resolve(String(p || ''));
  return (roots || []).some(r => {
    const root = path.resolve(r);
    const rel = path.relative(root, abs);
    return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
  }) ? abs : null;
}

/* minimal .docx text reader: zip central directory + inflateRaw of word/document.xml */
function docxText(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return '';
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nlen).toString('utf8');
    if (name === 'word/document.xml') {
      const lnlen = buf.readUInt16LE(local + 26), lelen = buf.readUInt16LE(local + 28);
      const data = buf.slice(local + 30 + lnlen + lelen, local + 30 + lnlen + lelen + csize);
      const xml = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
      return xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();
    }
    off += 46 + nlen + elen + clen;
  }
  return '';
}

function listFiles(roots, dir, fs) {
  const abs = inside(roots, dir || (roots || [])[0]);
  if (!abs) return { ok: false, error: 'outside' };
  try {
    const items = fs.readdirSync(abs, { withFileTypes: true }).slice(0, 500).map(d => ({
      name: d.name, path: path.join(abs, d.name), dir: d.isDirectory(),
      readable: !d.isDirectory() && READ_EXT.includes(path.extname(d.name).toLowerCase())
    }));
    return { ok: true, dir: abs, items };
  } catch { return { ok: false, error: 'read' }; }
}

function readFile(roots, p, fs) {
  const abs = inside(roots, p);
  if (!abs) return { ok: false, error: 'outside' };
  const ext = path.extname(abs).toLowerCase();
  if (!READ_EXT.includes(ext)) return { ok: false, error: 'type' };
  try {
    const st = fs.statSync(abs);
    if (st.size > MAX_READ) return { ok: false, error: 'size' };
    const buf = fs.readFileSync(abs);
    const text = ext === '.docx' ? docxText(buf) : buf.toString('utf8');
    return { ok: true, path: abs, text: text.slice(0, 400000) };
  } catch { return { ok: false, error: 'read' }; }
}

/* writes only text formats; an existing file is first copied to <name>.bak */
function writeFile(roots, p, text, fs) {
  const abs = inside(roots, p);
  if (!abs) return { ok: false, error: 'outside' };
  const ext = path.extname(abs).toLowerCase();
  if (!TEXT_EXT.includes(ext)) return { ok: false, error: 'type' };
  const body = String(text == null ? '' : text);
  if (Buffer.byteLength(body, 'utf8') > MAX_WRITE) return { ok: false, error: 'size' };
  try {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    let backup = '';
    if (fs.existsSync(abs)) { backup = abs + '.bak'; fs.copyFileSync(abs, backup); }
    fs.writeFileSync(abs, body, 'utf8');
    return { ok: true, path: abs, backup };
  } catch { return { ok: false, error: 'write' }; }
}

/* ---------------- speech to text ---------------- */
async function transcribe(provider, key, req, fetchImpl) {
  if (!provider || !/^https:\/\//i.test(provider.baseUrl || '')) return { ok: false, error: 'provider' };
  if (!key) return { ok: false, error: 'key' };
  const buf = Buffer.from(req && req.audio ? req.audio : []);
  if (!buf.length) return { ok: false, error: 'audio' };
  if (buf.length > 24 * 1024 * 1024) return { ok: false, error: 'size' };
  try {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: req.mime || 'audio/webm' }), 'segment.' + ((req.mime || '').includes('ogg') ? 'ogg' : 'webm'));
    form.append('model', String(req.model || 'whisper-1'));
    if (req.language) form.append('language', String(req.language).slice(0, 5));
    if (req.prompt) form.append('prompt', String(req.prompt).slice(0, 800));
    form.append('response_format', 'json');
    const res = await fetchImpl(String(provider.baseUrl).replace(/\/+$/, '') + '/audio/transcriptions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: form, signal: AbortSignal.timeout(90000)
    });
    if (!res.ok) { let detail = ''; try { detail = String(await res.text()).slice(0, 200); } catch { /* */ } return { ok: false, error: 'http', status: res.status, detail }; }
    const data = await res.json();
    return { ok: true, text: String((data && data.text) || '').trim() };
  } catch (e) {
    return { ok: false, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}

module.exports = { SEARCH_PROVIDERS, TEXT_EXT, READ_EXT, webSearch, webFetch, htmlToText, inside, docxText, listFiles, readFile, writeFile, transcribe };
