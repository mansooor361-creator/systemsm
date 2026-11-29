'use strict';

/* v1.6.52 — Legal data API connectors.
   A connector describes how to query a REST/JSON legal-data API and how to turn its
   results into DaAIx documents: URL template with {query} {page} {key}, an auth header,
   the path to the list of results, and a field map (id, title, text, date, type, url).
   Calls run in the main process (no CORS, keys never reach the page): keys are kept in
   the OS keychain under "conn:<id>". Pure functions take their dependencies for tests. */

const PRESETS = [
  {
    id: 'courtlistener', name: 'CourtListener (US case law)', kind: 'caselaw', country: 'US',
    docs: 'https://www.courtlistener.com/help/api/rest/',
    url: 'https://www.courtlistener.com/api/rest/v4/search/?type=o&q={query}',
    authHeader: 'Authorization', authPrefix: 'Token ', keyRequired: false,
    itemsPath: 'results',
    map: { id: 'cluster_id', title: 'caseName', text: 'opinions.0.snippet|syllabus', date: 'dateFiled', type: '=ruling', url: 'absolute_url', urlPrefix: 'https://www.courtlistener.com', court: 'court', number: 'docketNumber' }
  },
  {
    id: 'opensanctions', name: 'OpenSanctions (sanctions & PEP)', kind: 'compliance', country: 'INT',
    docs: 'https://www.opensanctions.org/api/',
    url: 'https://api.opensanctions.org/search/default?q={query}&limit=20',
    authHeader: 'Authorization', authPrefix: 'ApiKey ', keyRequired: true,
    itemsPath: 'results',
    map: { id: 'id', title: 'caption', text: 'schema, datasets, properties.country, properties.topics, properties.notes', date: 'last_change|first_seen', type: '=notice', url: 'id', urlPrefix: 'https://www.opensanctions.org/entities/' }
  },
  {
    id: 'federalregister', name: 'US Federal Register (regulations)', kind: 'legislation', country: 'US',
    docs: 'https://www.federalregister.gov/developers/documentation/api/v1',
    url: 'https://www.federalregister.gov/api/v1/documents.json?per_page=20&conditions[term]={query}',
    authHeader: '', authPrefix: '', keyRequired: false,
    itemsPath: 'results',
    map: { id: 'document_number', title: 'title', text: 'abstract', date: 'publication_date', type: '=regulation', url: 'html_url', number: 'document_number' }
  },
  {
    id: 'custom', name: 'Custom JSON API', kind: 'custom', country: '',
    docs: '', url: 'https://', authHeader: 'Authorization', authPrefix: 'Bearer ', keyRequired: false,
    itemsPath: 'results',
    map: { id: 'id', title: 'title', text: 'text|body|content', date: 'date', type: '=law', url: 'url' }
  }
];

const SAFE_ID = /^[a-z0-9][a-z0-9_-]{0,48}$/;
const TYPES = new Set(['law', 'regulation', 'decision', 'circular', 'ruling', 'treaty', 'contract', 'notice', 'note']);

/* "a.b.0.c" → value; "a|b" → first non-empty; "=literal" → literal */
function getPath(obj, path) {
  if (path == null || path === '') return undefined;
  const p = String(path);
  if (p.startsWith('=')) return p.slice(1);
  for (const alt of p.split('|')) {
    let cur = obj;
    for (const k of alt.trim().split('.').filter(Boolean)) {
      if (cur == null) break;
      cur = Array.isArray(cur) && /^\d+$/.test(k) ? cur[Number(k)] : cur[k];
    }
    if (cur != null && cur !== '' && !(Array.isArray(cur) && !cur.length)) return cur;
  }
  return undefined;
}

function asText(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(asText).filter(Boolean).join(', ');
  if (typeof v === 'object') return Object.entries(v).map(([k, x]) => `${k}: ${asText(x)}`).join('\n');
  return String(v).replace(/<[^>]+>/g, '').trim();
}

/* text paths joined with "|" pick the first; several fields can be listed with "," to join them */
function textOf(item, spec) {
  if (!spec) return '';
  if (spec.includes(',')) return spec.split(',').map(s => { const v = asText(getPath(item, s.trim())); return v ? `**${s.trim().split('.').pop()}**: ${v}` : ''; }).filter(Boolean).join('\n\n');
  return asText(getPath(item, spec));
}

function validateConnector(c) {
  if (!c || typeof c !== 'object') return 'connector';
  if (!SAFE_ID.test(String(c.id || ''))) return 'id';
  if (!/^https:\/\/[^\s]+$/i.test(String(c.url || ''))) return 'url';
  if (c.authHeader && !/^[A-Za-z0-9-]{1,40}$/.test(c.authHeader)) return 'header';
  if (!c.map || typeof c.map !== 'object' || !c.map.title) return 'map';
  return '';
}

function buildUrl(c, query, page) {
  return String(c.url)
    .replace(/\{query\}/g, encodeURIComponent(String(query || '').slice(0, 300)))
    .replace(/\{page\}/g, encodeURIComponent(String(page || 1)));
}

/* Results → DaAIx documents. */
function mapItems(c, data) {
  const list = getPath(data, c.itemsPath || '') ;
  const items = Array.isArray(list) ? list : Array.isArray(data) ? data : [];
  const m = c.map || {};
  return items.slice(0, 200).map((it, i) => {
    const rawId = asText(getPath(it, m.id)) || String(i + 1);
    const title = asText(getPath(it, m.title)) || rawId;
    const text = textOf(it, m.text);
    let url = asText(getPath(it, m.url));
    if (url && m.urlPrefix && !/^https?:\/\//i.test(url)) url = m.urlPrefix + url;
    const t = String(getPath(it, m.type) || 'note').toLowerCase();
    const date = asText(getPath(it, m.date)).slice(0, 10);
    const extra = [m.court && asText(getPath(it, m.court)), m.number && asText(getPath(it, m.number))].filter(Boolean);
    const body = [`# ${title}`, extra.length ? extra.join(' · ') : '', text, url ? `[${url}](${url})` : ''].filter(Boolean).join('\n\n');
    return {
      id: `${c.id}-${rawId}`.replace(/[^\w؀-ۿ.-]+/g, '-').slice(0, 120),
      title: { ar: title, en: title },
      type: TYPES.has(t) ? t : 'note',
      status: 'in_force',
      date,
      number: m.number ? asText(getPath(it, m.number)) : '',
      summary: text ? { ar: text.slice(0, 280), en: text.slice(0, 280) } : undefined,
      body,
      sources: url ? [{ label: c.name || c.id, url }] : [],
      versionHistory: [{ version: 1, date, change: { ar: 'مستورد من ' + (c.name || c.id), en: 'Imported from ' + (c.name || c.id) } }]
    };
  });
}

async function run(c, query, keyring, fetchImpl, opts = {}) {
  const bad = validateConnector(c);
  if (bad) return { ok: false, error: 'invalid-' + bad };
  const key = keyring ? keyring.get('conn:' + c.id) : '';
  if (c.keyRequired && !key) return { ok: false, error: 'key' };
  const url = buildUrl(c, query, opts.page);
  const headers = { Accept: 'application/json' };
  if (c.authHeader && key) headers[c.authHeader] = (c.authPrefix || '') + key;
  try {
    const res = await fetchImpl(url, { method: 'GET', headers, signal: AbortSignal.timeout(opts.timeoutMs || 30000) });
    if (!res.ok) return { ok: false, error: 'http', status: res.status };
    const text = await res.text();
    if (text.length > 20e6) return { ok: false, error: 'too-large' };
    let data;
    try { data = JSON.parse(text); } catch { return { ok: false, error: 'not-json' }; }
    const docs = mapItems(c, data);
    return { ok: true, docs, total: docs.length, sample: opts.sample ? JSON.stringify(data).slice(0, 2000) : undefined };
  } catch (e) {
    return { ok: false, error: e && e.name === 'TimeoutError' ? 'timeout' : 'network', detail: String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { PRESETS, getPath, asText, textOf, validateConnector, buildUrl, mapItems, run };
