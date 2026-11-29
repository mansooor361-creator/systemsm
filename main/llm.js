'use strict';

/* v1.6.48 — AI gateway in the main process (review item R3).
   API keys never reach the renderer: they are encrypted with the OS keychain
   (Electron safeStorage) and only this module reads them, to call the provider.
   Claude uses the native Anthropic Messages API; every other provider
   (Gemini, DeepSeek, OpenAI, custom) uses the OpenAI-compatible
   /chat/completions endpoint. Pure functions take their dependencies so the
   logic tests run without Electron. */

const LEGACY_ID = '__legacy';
const KEY_STORE = 'llmKeys';

function isAnthropic(p) {
  return !!p && (p.id === 'claude' || /anthropic\.com/i.test(String(p.baseUrl || '')));
}

function makeKeyring(store, safeStorage) {
  const canEncrypt = () => !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
  return {
    canEncrypt,
    get(id) {
      const enc = (store.get(KEY_STORE, {}) || {})[id];
      if (!enc) return '';
      try { return safeStorage.decryptString(Buffer.from(enc, 'base64')); } catch { return ''; }
    },
    has(id) { return !!(store.get(KEY_STORE, {}) || {})[id]; },
    set(id, key) {
      const all = Object.assign({}, store.get(KEY_STORE, {}) || {});
      if (!key) delete all[id];
      else {
        if (!canEncrypt()) return false;
        all[id] = safeStorage.encryptString(String(key)).toString('base64');
      }
      store.set(KEY_STORE, all);
      return true;
    }
  };
}

/* Move any plain-text key in a settings patch into the keychain.
   An empty key field means "keep the saved key"; clearing is explicit (llm:clearKey).
   If the OS has no keychain, the key stays in the settings file as before. */
function absorbKeys(patch, keyring, prev) {
  if (!patch || typeof patch !== 'object') return patch;
  const before = prev || {};
  const out = Object.assign({}, patch);
  if (Array.isArray(out.providers)) {
    out.providers = out.providers.map(p => {
      const q = Object.assign({}, p);
      if (!q.apiKey) {
        const old = (before.providers || []).find(x => x && x.id === q.id);
        if (old && old.apiKey) q.apiKey = old.apiKey;
      }
      const k = String(q.apiKey || '').trim();
      if (k && keyring.set(q.id, k)) q.apiKey = '';
      q.hasKey = !!q.apiKey || keyring.has(q.id);
      delete q.clearKey;
      return q;
    });
  }
  if (out.llm && typeof out.llm === 'object') {
    const l = Object.assign({}, out.llm);
    if (!l.apiKey && before.llm && before.llm.apiKey) l.apiKey = before.llm.apiKey;
    const k = String(l.apiKey || '').trim();
    if (k && keyring.set(LEGACY_ID, k)) l.apiKey = '';
    l.hasKey = !!l.apiKey || keyring.has(LEGACY_ID);
    out.llm = l;
  }
  return out;
}

/* One-time move of keys saved by earlier versions. */
function migrateKeys(store, keyring) {
  if (!keyring.canEncrypt()) return false;
  const all = store.getAll();
  const fixed = absorbKeys({ providers: all.providers, llm: all.llm }, keyring);
  const patch = {};
  if (Array.isArray(all.providers)) patch.providers = fixed.providers;
  if (all.llm) patch.llm = fixed.llm;
  if (Object.keys(patch).length) store.setMany(patch);
  return true;
}

/* Settings as the renderer sees them: no keys, no encrypted blobs. */
function publicSettings(all, keyring) {
  const out = Object.assign({}, all);
  delete out[KEY_STORE];
  delete out.githubTokens;
  if (Array.isArray(out.providers)) {
    out.providers = out.providers.map(p => Object.assign({}, p, { apiKey: '', hasKey: !!p.apiKey || keyring.has(p.id) }));
  }
  if (out.llm) out.llm = Object.assign({}, out.llm, { apiKey: '', hasKey: !!out.llm.apiKey || keyring.has(LEGACY_ID) });
  return out;
}

function resolveProvider(all, keyring, providerId) {
  if (!providerId || providerId === LEGACY_ID) {
    const l = all.llm || {};
    return { id: LEGACY_ID, baseUrl: l.baseUrl || '', model: l.model || '', apiKey: l.apiKey || keyring.get(LEGACY_ID) };
  }
  const p = (all.providers || []).find(x => x.id === providerId);
  if (!p || p.enabled === false) return null;
  return { id: p.id, baseUrl: p.baseUrl || '', model: p.model || '', apiKey: p.apiKey || keyring.get(p.id) };
}

function buildRequest(p, req) {
  const base = String(p.baseUrl || '').replace(/\/+$/, '');
  const model = req.model || p.model;
  const msgs = (req.messages || []).filter(m => m && m.content).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }));
  /* images (OCR): attached to the last user message, base64 without the data: prefix */
  const imgs = (Array.isArray(req.images) ? req.images : []).filter(i => i && /^[A-Za-z0-9+/=\s]+$/.test(String(i.data || '').slice(0, 200)) && /^(image\/[a-z+.-]+|application\/pdf)$/i.test(String(i.mime || ''))).slice(0, 4);
  const last = msgs.length - 1;
  if (imgs.length && last >= 0 && msgs[last].role === 'user') {
    const text = msgs[last].content;
    msgs[last].content = isAnthropic(p)
      ? imgs.map(i => /pdf$/i.test(i.mime)
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: i.data } }
        : { type: 'image', source: { type: 'base64', media_type: i.mime, data: i.data } }).concat([{ type: 'text', text }])
      : [{ type: 'text', text }].concat(imgs.map(i => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.data}` } })));
  }
  if (isAnthropic(p)) {
    return {
      url: base + '/messages',
      headers: { 'Content-Type': 'application/json', 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' },
      body: { model, max_tokens: req.maxTokens || 4096, temperature: req.temperature ?? 0.2, system: req.system || undefined, messages: msgs }
    };
  }
  const all = req.system ? [{ role: 'system', content: req.system }].concat(msgs) : msgs;
  return {
    url: base + '/chat/completions',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + p.apiKey },
    body: { model, temperature: req.temperature ?? 0.2, max_tokens: req.maxTokens || 4096, messages: all }
  };
}

function readText(p, data) {
  if (isAnthropic(p)) return ((data && data.content) || []).filter(b => b.type === 'text').map(b => b.text).join('').trim();
  const c = data && data.choices && data.choices[0] && data.choices[0].message;
  return c && typeof c.content === 'string' ? c.content.trim() : '';
}

async function chat(all, keyring, req, fetchImpl) {
  const p = resolveProvider(all, keyring, req && req.providerId);
  if (!p) return { ok: false, error: 'provider' };
  if (!/^https:\/\//i.test(p.baseUrl)) return { ok: false, error: 'baseUrl' };
  if (!p.apiKey) return { ok: false, error: 'key' };
  if (!(req.model || p.model)) return { ok: false, error: 'model' };
  const r = buildRequest(p, req);
  try {
    const res = await fetchImpl(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify(r.body), signal: AbortSignal.timeout(req.timeoutMs || 120000) });
    if (!res.ok) {
      let detail = '';
      try { detail = String((await res.text()) || '').slice(0, 300); } catch { /* ignore */ }
      return { ok: false, error: 'http', status: res.status, detail };
    }
    const text = readText(p, await res.json());
    return text ? { ok: true, text, provider: p.id, model: r.body.model } : { ok: false, error: 'empty' };
  } catch (e) {
    return { ok: false, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network', detail: String((e && e.message) || e).slice(0, 200) };
  }
}

/* v1.6.54: embeddings for the optional vector index (OpenAI-compatible /embeddings —
   OpenAI, Gemini's OpenAI endpoint, Mistral, Qwen, local servers). Anthropic has none. */
async function embed(all, keyring, req, fetchImpl) {
  const p = resolveProvider(all, keyring, req && req.providerId);
  if (!p) return { ok: false, error: 'provider' };
  if (isAnthropic(p)) return { ok: false, error: 'unsupported' };
  if (!/^https:\/\//i.test(p.baseUrl)) return { ok: false, error: 'baseUrl' };
  if (!p.apiKey) return { ok: false, error: 'key' };
  const model = String(req.model || '').trim();
  if (!model) return { ok: false, error: 'model' };
  const input = (Array.isArray(req.input) ? req.input : []).map(t => String(t || '').slice(0, 8000)).filter(Boolean).slice(0, 96);
  if (!input.length) return { ok: false, error: 'input' };
  try {
    const res = await fetchImpl(String(p.baseUrl).replace(/\/+$/, '') + '/embeddings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + p.apiKey },
      body: JSON.stringify({ model, input }),
      signal: AbortSignal.timeout(req.timeoutMs || 120000)
    });
    if (!res.ok) {
      let detail = '';
      try { detail = String((await res.text()) || '').slice(0, 300); } catch { /* ignore */ }
      return { ok: false, error: 'http', status: res.status, detail };
    }
    const data = await res.json();
    const vectors = ((data && data.data) || []).sort((a, b) => (a.index || 0) - (b.index || 0)).map(d => d.embedding).filter(v => Array.isArray(v));
    return vectors.length === input.length ? { ok: true, vectors, model } : { ok: false, error: 'empty' };
  } catch (e) {
    return { ok: false, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network', detail: String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { LEGACY_ID, isAnthropic, makeKeyring, absorbKeys, migrateKeys, publicSettings, resolveProvider, buildRequest, readText, chat, embed };
