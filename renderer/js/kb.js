'use strict';

/* v1.6.57: Arabic normalisation map — diacritics and tatweel removed; alef / hamza forms,
   alef maqsura, waw / yaa hamza and taa marbuta unified */
const KB_NORM_MAP = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ؤ': 'و', 'ئ': 'ي', 'ة': 'ه' };
const KB_NORM_RE = /[ً-ٰٟـأإآٱىؤئة]/g;

/* lazy index entry: heavy fields are filled on first access (KB.fillEntry) */
const KB_ENTRY = {};
['raw', 'tokens', 'tokenSet', 'stemSet', 'titleStems', 'tokenFreq', 'titleNorm', 'titleTokens', 'headTokens', 'articles'].forEach(k => {
  Object.defineProperty(KB_ENTRY, k, {
    get() { return (this._f || KB.fillEntry(this))[k]; },
    set(v) { (this._f || KB.fillEntry(this))[k] = v; },
    enumerable: true
  });
});
Object.defineProperty(KB_ENTRY, 'text', {
  get() { const f = this._f || KB.fillEntry(this); return f.text || (f.text = f.raw.toLowerCase()); },
  enumerable: true
});

const KB = {
  kbs: [],
  index: [],
  byId: new Map(),

  load(sample) {
    this.kbs = sample.kbs || [];
    this.rebuild();
  },

  addDownloaded(downloaded) {
    (downloaded || []).forEach(kb => {
      const i = this.kbs.findIndex(k => k.id === kb.id);
      if (i >= 0) this.kbs[i] = kb; else this.kbs.push(kb);
    });
    this.rebuild();
  },

  /* v1.6.57 (performance): the index is built LAZILY. rebuild() only registers the
     documents (ids, knowledge base, normalised body — each body is normalised once, not on
     every rebuild); the heavy part (tokens, stems, frequencies, headings, articles) is filled
     per document on first use and warmed in the background in small slices, so the window
     opens at once instead of freezing for seconds on large knowledge bases. A search issued
     before the warm-up ends finishes the remaining documents synchronously. */
  _normalized: (typeof WeakSet !== 'undefined') ? new WeakSet() : null,

  rebuild() {
    this.index = [];
    this.byId = new Map();
    this._statsReady = false;
    this._warmPos = 0;
    this._gen = (this._gen || 0) + 1;
    this.kbs.forEach(kb => {
      (kb.documents || []).forEach((doc, di) => {
        doc.kbId = kb.id;
        /* v1.6.34: normalize every document to the canonical legal format (once per body) */
        if (doc && doc.body && typeof DocFormat !== 'undefined' && !(this._normalized && this._normalized.has(doc))) {
          const nb = DocFormat.normalize(doc.body);
          if (nb !== doc.body) doc.body = nb;
          if (this._normalized) this._normalized.add(doc);
        }
        while (this.byId.has(doc.id)) doc.id = doc.id + '-x' + di;
        this.byId.set(doc.id, doc);
        const e = Object.create(KB_ENTRY);
        e.doc = doc; e.kbId = kb.id; e.kbName = kb.name; e._f = null;
        this.index.push(e);
      });
    });
    this.N = this.index.length;
    this.scheduleWarm();
  },

  /* heavy per-document fields, computed once */
  fillEntry(e) {
    const doc = e.doc;
    const text = this.docText(doc);
    const tokens = this.tokenize(text);
    const freq = new Map();
    for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
    const tt = this.tokenize((doc.title && (doc.title.ar || doc.title.en)) || '');
    e._f = {
      raw: text,
      tokens,
      tokenSet: new Set(tokens),
      /* v1.6.46: light suffix stems (plurals, attached pronouns) for word matching */
      stemSet: new Set(tokens.map(t => this.stem(t))),
      titleStems: tt.map(t => this.stem(t)),
      tokenFreq: freq,
      titleNorm: tt.join(' '),
      titleTokens: tt,
      headTokens: this.tokenize(String(text).split(/\r?\n/).filter(l => /^#{1,6}\s/.test(l)).join('\n')),
      articles: (doc.articles || []).map(a => {
        const at = `${a.num || ''} ${(a.title && (a.title.ar || a.title.en)) || ''} ${a.text || ''}`;
        const atokens = this.tokenize(at);
        const afreq = new Map();
        for (const t of atokens) afreq.set(t, (afreq.get(t) || 0) + 1);
        return { num: a.num, tokens: atokens, tokenSet: new Set(atokens), tokenFreq: afreq };
      })
    };
    return e._f;
  },

  /* corpus statistics for BM25-style IDF ranking (needs every document filled) */
  ensureStats() {
    if (this._statsReady) return;
    let len = 0;
    const df = new Map();
    for (const e of this.index) {
      if (!e._f) this.fillEntry(e);
      len += e._f.tokens.length;
      e._f.tokenSet.forEach(t => df.set(t, (df.get(t) || 0) + 1));
    }
    this.N = this.index.length;
    this.avgLen = len / (this.N || 1);
    this.df = df;
    this._statsReady = true;
  },

  get indexReady() { return !!this._statsReady; },

  /* background warm-up in ~10 ms slices; Retrieval warms after the index */
  scheduleWarm() {
    const gen = this._gen;
    if (typeof setTimeout !== 'function') return;
    const idle = (fn) => (typeof requestIdleCallback === 'function') ? requestIdleCallback(fn, { timeout: 200 }) : setTimeout(fn, 15);
    const step = () => {
      if (gen !== this._gen || this._statsReady) return;
      const t0 = Date.now();
      while (this._warmPos < this.index.length && Date.now() - t0 < 10) {
        const e = this.index[this._warmPos++];
        if (!e._f) this.fillEntry(e);
      }
      if (this._warmPos < this.index.length) { idle(step); return; }
      this.ensureStats();
      if (typeof Retrieval !== 'undefined' && Retrieval.warm) Retrieval.warm();
      if (typeof document !== 'undefined' && document.dispatchEvent && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('daaix:index-ready'));
    };
    if (this.index.length) setTimeout(step, 30);
  },

  docText(doc) {
    const bi = o => o ? [o.ar, o.en].filter(Boolean).join(' ') : '';
    const parts = [
      bi(doc.title),
      bi(doc.summary),
      doc.body || '',
      (doc.articles || []).map(a => `${a.num || ''} ${bi(a.title)} ${a.text || ''}`).join('\n')
    ];
    return parts.filter(Boolean).join('\n');
  },

  /* v1.6.24: full Arabic normalization — diacritics, tatweel, alef/hamza
     forms, final yaa/alef maqsura, taa marbuta, waw/yaa hamza forms. */
  normChars(s) {
    /* v1.6.57: one pass instead of six (the hottest function at start-up) */
    return String(s).toLowerCase().replace(KB_NORM_RE, (c) => KB_NORM_MAP[c] || '');
  },

  tokenize(text) {
    if (!this.STOP) {
      this.STOP = new Set(['في','من','على','عن','إلى','الى','التي','الذي','هذا','هذه','ما','مع','أو','او','ثم','كل','بين','هو','هي','the','of','in','on','to','and','or','a','an','is','are','for','by','with'].map(w => this.normChars(w)));
    }
    return this.normChars(text)
      .replace(/[^\u0600-\u06FF\u0041-\u007A\u0030-\u0039\u0660-\u0669]+/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 1 && !this.STOP.has(w))
      .map(w => this.stripPrefix(w))
      .filter(w => w.length > 1);
  },

  /* light Arabic prefix stemmer: definite article + attached
     prepositions, then the conjunction waw (only when long enough) */
  stripPrefix(w) {
    w = w.replace(/^(\u0627\u0644|\u0648\u0627\u0644|\u0628\u0627\u0644|\u0641\u0627\u0644|\u0644\u0644)/, '');
    if (w.length >= 4 && w.charAt(0) === '\u0648') w = w.slice(1);
    return w;
  },

  /* v1.6.46: light Arabic suffix stemmer (after normChars + stripPrefix). Used only to
     decide whether a search WORD is present (الإجازات ≈ إجازة, خدمته ≈ خدمة); phrase
     matches and BM25 scores stay on the exact words, so exact matches still rank first. */
  STEM_SUFFIXES: ['\u062a\u0647\u0645\u0627', '\u062a\u0647\u0645', '\u062a\u0647\u0627', '\u0647\u0645\u0627', '\u062a\u0647',
    '\u0627\u062a', '\u0627\u0646', '\u0648\u0646', '\u064a\u0646', '\u064a\u0647', '\u0647\u0627', '\u0647\u0645', '\u0643\u0645', '\u0646\u0627', '\u0647', '\u064a'],
  stem(w) {
    if (!w || w.length < 4 || !/[\u0600-\u06FF]/.test(w)) return w;
    for (const suf of this.STEM_SUFFIXES) {
      if (w.endsWith(suf) && w.length - suf.length >= 3) return w.slice(0, -suf.length);
    }
    return w;
  },

  /* exact=1, prefix=0.6 (replaces noisy bidirectional substring matching) */
  tokMatch(q, t) {
    if (q === t) return 1;
    if (q.length >= 3 && t.length >= 3 && (t.startsWith(q) || q.startsWith(t))) return 0.6;
    return 0;
  },

  matchScore(queryTokens, docTokens, pre) {
    const freq = pre && pre.tokenFreq && typeof pre.tokenFreq.get === 'function' ? pre.tokenFreq : null;
    const set = pre && pre.tokenSet && typeof pre.tokenSet.has === 'function' ? pre.tokenSet : null;
    let exact = 0, partial = 0;
    for (const q of queryTokens) {
      let hit = 0;
      if (freq && set) {
        if (freq.get(q)) hit = 1;
        else if (q.length >= 3) {
          for (const t of set) {
            const h = this.tokMatch(q, t);
            if (h) { hit = h; break; }
          }
        }
      } else {
        for (const t of docTokens) {
          const h = this.tokMatch(q, t);
          if (h === 1) { hit = 1; break; }
          if (h) hit = Math.max(hit, h);
        }
      }
      if (hit === 1) exact++;
      else if (hit) partial++;
    }
    const ok = exact > 0 || partial >= 2 || (queryTokens.length === 1 && partial > 0);
    return { exact, partial, ok, total: exact + partial };
  },

  /* v1.6.24: BM25-style ranking with IDF so rare legal terms outweigh
     common words; field boosts for title and markdown headings. */
  idf(t) {
    if (!this._statsReady) this.ensureStats();
    const df = (this.df && this.df.get(t)) || 0;
    return Math.log(1 + (((this.N || 1) - df + 0.5) / (df + 0.5)));
  },

  bm25(qTokens, entry) {
    if (!this._statsReady) this.ensureStats();
    const k1 = 1.2, b = 0.75;
    const len = entry.tokens.length || 1;
    const freq = entry.tokenFreq || null;
    let s = 0, matched = 0;
    if (freq && typeof freq.get === 'function') {
      for (const q of qTokens) {
        let tf = freq.get(q) || 0;
        if (!tf && q.length >= 3) {
          for (const t of freq.keys()) {
            if (t.length >= 3 && (t.startsWith(q) || q.startsWith(t))) { tf = freq.get(t); break; }
          }
        }
        if (!tf) continue;
        matched++;
        s += this.idf(q) * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * len / (this.avgLen || 1)));
      }
    }
    return { score: s, matched };
  },

  headHits(qTokens, entry) {
    const ht = entry.headTokens || [];
    return qTokens.filter(q => ht.some(t => this.tokMatch(q, t) > 0)).length;
  },

  /* which article of the doc contains the match (for the result chip + jump) */
  findArticle(entry, qTokens) {
    if (!entry.articles || !entry.articles.length) return null;
    let best = null;
    for (const a of entry.articles) {
      const m = this.matchScore(qTokens, a.tokens, a);
      if (m.exact > 0) {
        const sc = m.exact + m.partial * 0.3;
        if (!best || sc > best.sc) best = { num: a.num, sc };
      }
    }
    return best ? best.num : null;
  },

  searchScore(entry, qTokens, phrase) {
    const titleNorm = entry.titleNorm != null ? entry.titleNorm
      : this.tokenize((entry.doc.title && (entry.doc.title.ar || entry.doc.title.en)) || '').join(' ');
    const titlePhrase = titleNorm.includes(phrase);
    const bodyPhrase = entry.text.includes(phrase);
    const bm = this.bm25(qTokens, entry);
    const th = this.titleHits(qTokens, entry.doc, entry);
    const hh = this.headHits(qTokens, entry);
    if (!bm.matched && !titlePhrase && !bodyPhrase) return null;
    const base = bm.score + th * 2 + hh * 1.2;
    let score = base;
    if (titlePhrase) score += 100;
    if (bodyPhrase) score += 40;
    return { m: { exact: bm.matched, partial: 0, ok: bm.matched > 0, total: bm.matched }, score, base, strong: bm.matched > 0 || titlePhrase || bodyPhrase };
  },

  titleHits(qTokens, doc, entry) {
    const titleTokens = (entry && entry.titleTokens) || this.tokenize((doc.title && (doc.title.ar || doc.title.en)) || '');
    return qTokens.filter(q => titleTokens.some(t => t === q || (q.length >= 3 && (t.includes(q) || q.includes(t))))).length;
  },

  normalizeWord(w) {
    return this.stripPrefix(this.normChars(w));
  },

  escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  },

  /* v1.6.24: monochrome highlight of the matched words inside the excerpt */
  highlightExcerpt(text, qTokens) {
    const t = String(text || '');
    if (!t || !qTokens || !qTokens.length) return this.escHtml(t);
    const re = /[\u0600-\u06FF\u0041-\u007A\u0030-\u0039\u0660-\u0669]+/g;
    let out = '', last = 0, m;
    while ((m = re.exec(t)) !== null) {
      out += this.escHtml(t.slice(last, m.index));
      const w = this.normalizeWord(m[0]);
      const hit = qTokens.some(q => this.tokMatch(q, w) > 0);
      out += hit ? '<mark class="hl">' + this.escHtml(m[0]) + '</mark>' : this.escHtml(m[0]);
      last = m.index + m[0].length;
    }
    out += this.escHtml(t.slice(last));
    return out;
  },

  /* Excerpt that quotes the ACTUAL matched span: the full phrase when present,
     otherwise the densest run of query tokens, with 6 words of context each side. */
  makeExcerpt(raw, qTokens, pad = 6) {
    /* v1.6.46: quote readable text — Markdown markers (#, **, >, list bullets, links)
       are removed before the excerpt is cut, so results no longer show «###» */
    const text = String(raw || '')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '').replace(/^\s*>\s?/gm, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+/gm, '').replace(/\*\*|__|`/g, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s*\n+\s*/g, ' — ');
    if (!text || !qTokens || !qTokens.length) return '';
    const re = /[\u0600-\u06FF\u0041-\u007A\u0030-\u0039\u0660-\u0669]+/g;
    const words = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      words.push({ start: m.index, end: m.index + m[0].length, norm: this.normalizeWord(m[0]) });
    }
    if (!words.length) return '';
    const stop = new Set(['\u0641\u064a','\u0645\u0646','\u0639\u0644\u0649','\u0639\u0646','\u0625\u0644\u0649','\u0627\u0644\u0649','\u0627\u0644\u062a\u064a','\u0627\u0644\u0630\u064a','\u0647\u0630\u0627','\u0647\u0630\u0647','\u0645\u0627','\u0645\u0639','\u0623\u0648','\u0627\u0648','\u062b\u0645','\u0643\u0644','\u0628\u064a\u0646','\u0647\u0648','\u0647\u064a','the','of','in','on','to','and','or','a','an','is','are','for','by','with']);
    const q = qTokens.filter(t => !stop.has(t));
    if (!q.length) return '';
    // find the window [i..j] of consecutive words matching the longest run of query tokens
    let best = null;
    for (let i = 0; i < words.length; i++) {
      let qi = 0, j = i;
      const matched = [];
      while (j < words.length && qi < q.length) {
        const w = words[j].norm;
        if (this.tokMatch(q[qi], w) > 0) {
          matched.push(j); qi++; j++;
        } else if (stop.has(w)) {
          j++; // skip stopwords inside the phrase
        } else {
          break;
        }
      }
      if (matched.length) {
        const span = { from: matched[0], to: matched[matched.length - 1], hits: matched.length };
        if (!best || span.hits > best.hits) best = span;
      }
    }
    if (!best) return '';
    const a = Math.max(0, best.from - pad);
    const b = Math.min(words.length - 1, best.to + pad);
    const out = text.slice(words[a].start, words[b].end).replace(/\s+/g, ' ').trim();
    return (a > 0 ? '\u2026 ' : '') + out + (b < words.length - 1 ? ' \u2026' : '');
  },

  snippetFor(text, qTokens) {
    for (const q of qTokens) {
      const i = text.indexOf(q);
      if (i >= 0) {
        const start = Math.max(0, i - 60);
        const end = Math.min(text.length, i + q.length + 90);
        return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '');
      }
    }
    return '';
  },

  /* v1.6.56: search ranking rebuilt — the searched text first in the TITLE, ordered by how
     little the title adds to it, then in the CONTENT ordered by how exactly and how often the
     searched text appears. Phrase matching is now done on whole words (stems), so
     «نظام العمل» no longer matches «نظام العملات», and the phrase is found in the content
     even when its words carry the definite article (the old content-phrase check compared
     «نظام عمل» with the raw «نظام العمل» and never matched).
       rank 1  title is exactly the searched text
       rank 2  title starts with the searched text          (fewest extra words first)
       rank 3  title contains the searched text             (fewest extra words, earliest first)
       rank 4  title contains every searched word           (fewest extra words first)
       rank 5  searched text in a heading / article title of the content (most occurrences)
       rank 6  searched text in the content                 (most occurrences, densest first)
       rank 7  every searched word in the content           (closest together first)
       rank 8  some searched words in the title
       rank 9  some searched words in the content
     ties: original instruments before amendments and circulars (law, regulation, decision,
     agreement, ruling, principle, circular, note), in force before repealed, then BM25.
     `tier` (1–6) is kept for the existing grouping: 1 = ranks 1–3, 2 = 4, 3 = 5–6, 4 = 7, 5 = 8, 6 = 9. */
  TYPE_ORDER: { law: 0, regulation: 1, decision: 2, agreement: 3, ruling: 4, principle: 5, circular: 6, note: 7 },

  /* a word equals the searched word, also with an attached preposition / conjunction
     (لنظام، بنظام، ونظام، فبنظام…) that the tokenizer keeps */
  wEq(t, q) {
    if (t === q) return true;
    if (t.length <= q.length || t.length > q.length + 2 || !t.endsWith(q)) return false;
    const pre = t.slice(0, t.length - q.length);
    return /^(?:[وف]?[لبك]|[وف])$/.test(pre);
  },
  hasWord(set, q) {
    if (!set) return false;
    if (set.has(q)) return true;
    for (const p of ['ل', 'ب', 'ك', 'و', 'ف', 'ول', 'وب', 'فل', 'فب', 'وك']) if (set.has(p + q)) return true;
    return false;
  },

  /* positions where the word sequence q occurs as consecutive words of list */
  seqPositions(list, q) {
    const out = [];
    if (!q.length || list.length < q.length) return out;
    const q0 = q[0], n = q.length;
    for (let i = 0; i + n <= list.length; i++) {
      const t = list[i];
      if (t !== q0 && !(t.length > q0.length && t.endsWith(q0) && this.wEq(t, q0))) continue;
      let k = 1;
      while (k < n && (list[i + k] === q[k] || this.wEq(list[i + k], q[k]))) k++;
      if (k === n) out.push(i);
    }
    return out;
  },

  /* smallest window (in words) that holds every searched stem */
  minWindow(list, qset) {
    const need = qset.size;
    if (!need) return Infinity;
    const cnt = new Map();
    let have = 0, best = Infinity, l = 0;
    for (let r = 0; r < list.length; r++) {
      const w = list[r];
      if (qset.has(w)) { cnt.set(w, (cnt.get(w) || 0) + 1); if (cnt.get(w) === 1) have++; }
      while (have === need) {
        best = Math.min(best, r - l + 1);
        if (best <= need) return best;
        const x = list[l];
        if (qset.has(x)) { cnt.set(x, cnt.get(x) - 1); if (cnt.get(x) === 0) have--; }
        l++;
      }
    }
    return best;
  },

  headTokens(entry) {
    if (entry._headToks) return entry._headToks;
    const lines = String(entry.raw || '').split(/\r?\n/).filter(l => /^\s{0,3}#{1,6}\s/.test(l));
    (entry.doc.articles || []).forEach(a => { if (a && a.title) lines.push(typeof a.title === 'object' ? (a.title.ar || a.title.en || '') : a.title); });
    entry._headToks = lines.map(l => this.tokenize(l));
    return entry._headToks;
  },

  searchTier(entry, qTokens, phrase, qStems) {
    const qs = qStems || qTokens.map(t => this.stem(t));
    const qset = new Set(qs);
    const tStems = entry.titleStems || this.tokenize((entry.doc.title && (entry.doc.title.ar || entry.doc.title.en)) || '').map(t => this.stem(t));
    const extra = Math.max(0, tStems.length - qs.length);
    /* the phrase as written (whole words, exact forms) — a plural or suffixed form of a
       word («العملات» for «العمل») is not the searched text and ranks lower */
    const tToks = entry.titleTokens || this.tokenize((entry.doc.title && (entry.doc.title.ar || entry.doc.title.en)) || '');
    const tPos = this.seqPositions(tToks, qTokens);
    let titleWords = 0, titleStemOnly = 0;
    for (let i = 0; i < qTokens.length; i++) {
      if (tToks.some(t => this.wEq(t, qTokens[i]))) titleWords++;
      else if (tStems.includes(qs[i])) { titleWords++; titleStemOnly++; }
    }
    let words = 0;
    for (let i = 0; i < qTokens.length; i++) {
      if (this.hasWord(entry.tokenSet, qTokens[i]) || (entry.stemSet && entry.stemSet.has(qs[i]))) words++;
    }
    const all = words === qTokens.length;
    let occ = 0, headOcc = 0, win = Infinity;
    if (all) {
      occ = this.seqPositions(entry.tokens, qTokens).length;
      if (occ) headOcc = this.headTokens(entry).reduce((n, h) => n + this.seqPositions(h, qTokens).length, 0);
      else win = null; /* computed only when two such documents are compared */
    }
    const res = (rank, tier) => ({ rank, tier, words, occ, headOcc, extra, stemOnly: titleStemOnly, pos: tPos.length ? tPos[0] : 99, win });
    if (tPos.length && extra === 0) return res(1, 1);
    if (tPos.length && tPos[0] === 0) return res(2, 1);
    if (tPos.length) return res(3, 1);
    if (titleWords === qTokens.length) return res(4, 2);
    if (headOcc) return res(5, 3);
    if (occ) return res(6, 3);
    if (all) return res(7, 4);
    /* v1.6.45: partial matches keep the title-first rule too */
    if (titleWords > 0) return res(8, 5);
    if (words > 0) return res(9, 6);
    /* a single unfinished word (e.g. «مكاف») still finds the words that start with it */
    if (qTokens.length === 1 && qTokens[0].length >= 3) {
      const q0 = qTokens[0];
      if (tToks.some(t => t.startsWith(q0))) return res(8, 5);
      if (entry.tokens.some(t => t.startsWith(q0))) return res(9, 6);
    }
    /* v1.6.44: documents that never contain the searched words do not appear */
    return null;
  },

  compareHits(a, b, n) {
    const A = a.st, B = b.st;
    if (A.rank !== B.rank) return A.rank - B.rank;
    if (A.rank <= 4) {
      if (A.rank === 4 && A.stemOnly !== B.stemOnly) return A.stemOnly - B.stemOnly;
      if (A.extra !== B.extra) return A.extra - B.extra;
      if (A.pos !== B.pos) return A.pos - B.pos;
    } else if (A.rank <= 6) {
      if (A.rank === 5 && B.headOcc !== A.headOcc) return B.headOcc - A.headOcc;
      if (B.occ !== A.occ) return B.occ - A.occ;
      const da = A.occ / Math.sqrt(a.entry.tokens.length || 1), db = B.occ / Math.sqrt(b.entry.tokens.length || 1);
      if (db !== da) return db - da;
    } else if (A.rank === 7) {
      const wv = (h) => h.st.win != null ? h.st.win : (h.st.win = this.minWindow(h.entry.stemList || (h.entry.stemList = h.entry.tokens.map(t => this.stem(t))), new Set(h.qs)));
      const wa = wv(a), wb = wv(b);
      if (wa !== wb) return wa - wb;
    } else {
      const ra = A.words / n, rb = B.words / n;
      if (rb !== ra) return rb - ra;
    }
    const ta = this.TYPE_ORDER[a.entry.doc.type] != null ? this.TYPE_ORDER[a.entry.doc.type] : 8;
    const tb = this.TYPE_ORDER[b.entry.doc.type] != null ? this.TYPE_ORDER[b.entry.doc.type] : 8;
    if (A.rank <= 4 && ta !== tb) return ta - tb;
    const sa = a.entry.doc.status === 'repealed' ? 1 : 0, sb = b.entry.doc.status === 'repealed' ? 1 : 0;
    if (sa !== sb) return sa - sb;
    if (b.bm.score !== a.bm.score) return b.bm.score - a.bm.score;
    if (ta !== tb) return ta - tb;
    return (B.occ || 0) - (A.occ || 0);
  },

  /* v1.6.45: opts.kbIds (a Set) limits the search to the opened knowledge base(s) */
  search(query, limit = 2000, opts = {}) {
    const q = this.prepQuery(query);
    if (!q) return [];
    this.ensureStats();
    const scored = [];
    for (const entry of this.index) { const s = this.scoreEntry(entry, q, opts); if (s) scored.push(s); }
    return this.finishSearch(scored, q, limit);
  },

  prepQuery(query) {
    const qTokens = this.tokenize(query);
    if (!qTokens.length) return null;
    return { qTokens, phrase: qTokens.join(' '), qStemList: qTokens.map(t => this.stem(t)) };
  },

  scoreEntry(entry, q, opts) {
    const kbIds = opts && opts.kbIds ? opts.kbIds : null;
    if (kbIds && !kbIds.has(entry.kbId)) return null;
    const st = this.searchTier(entry, q.qTokens, q.phrase, q.qStemList);
    if (!st) return null;
    return { entry, st, bm: this.bm25(q.qTokens, entry), qs: q.qStemList };
  },

  /* v1.6.58: the same search in ~12 ms slices — the window keeps responding while a large
     knowledge base is searched (first the remaining index warm-up, then scoring, then the
     proximity windows); onProgress(done, total) drives the results-page indicator */
  async searchAsync(query, limit = 2000, opts = {}, onProgress) {
    const q = this.prepQuery(query);
    if (!q) return [];
    const gen = this._gen;
    const tick = () => new Promise(r => setTimeout(r, 0));
    const total = this.index.length;
    let t0 = Date.now();
    for (let i = 0; i < total; i++) {
      const e = this.index[i];
      if (!e._f) this.fillEntry(e);
      if (Date.now() - t0 > 12) { if (onProgress) onProgress(i, total * 2); await tick(); t0 = Date.now(); if (gen !== this._gen) return this.searchAsync(query, limit, opts, onProgress); }
    }
    this.ensureStats();
    const scored = [];
    for (let i = 0; i < total; i++) {
      const s = this.scoreEntry(this.index[i], q, opts);
      if (s) {
        if (s.st.rank === 7 && s.st.win == null) s.st.win = this.minWindow(s.entry.stemList || (s.entry.stemList = s.entry.tokens.map(t => this.stem(t))), new Set(q.qStemList));
        scored.push(s);
      }
      if (Date.now() - t0 > 12) { if (onProgress) onProgress(total + i, total * 2); await tick(); t0 = Date.now(); if (gen !== this._gen) return this.searchAsync(query, limit, opts, onProgress); }
    }
    if (onProgress) onProgress(total * 2, total * 2);
    return this.finishSearch(scored, q, limit);
  },

  finishSearch(scored, q, limit) {
    const qTokens = q.qTokens, qStemList = q.qStemList;
    const n = qTokens.length || 1;
    scored.sort((a, b) => this.compareHits(a, b, n));
    /* v1.6.47: how many times the searched text appears in each document — the
       phrase when it occurs, otherwise every occurrence of the searched words */
    const qStems = new Set(qStemList);
    let totalMatches = 0;
    scored.forEach(s => {
      let m = s.st.occ;
      if (!m) { const st = s.entry.stemList || (s.entry.stemList = s.entry.tokens.map(t => this.stem(t))); for (const t of st) if (qStems.has(t)) m++; }
      s.matches = Math.max(1, m);
      totalMatches += s.matches;
    });
    /* v1.6.57: excerpts, highlights and the matched article are computed only for the
       results actually shown (lazy getters) — building them for thousands of results was
       most of the search time */
    const self = this;
    const lang = (typeof I18n !== 'undefined' && I18n.lang) || 'ar';
    const hits = scored.slice(0, limit).map(({ entry, st, bm, matches }) => {
      const h = { doc: entry.doc, kbName: entry.kbName, score: bm.score, base: st.tier, tier: st.tier, rank: st.rank, extra: st.extra, matches };
      const memo = {};
      const lazy = (k, fn) => Object.defineProperty(h, k, { enumerable: true, configurable: true, get() { return k in memo ? memo[k] : (memo[k] = fn()); } });
      lazy('titleHtml', () => { const t = entry.doc.title[lang] || entry.doc.title.ar || entry.doc.title.en || ''; return self.highlightExcerpt(t, qTokens); });
      lazy('excerpt', () => self.makeExcerpt(entry.raw, qTokens));
      lazy('snippet', () => h.excerpt || self.snippetFor(entry.text, qTokens));
      lazy('excerptHtml', () => self.highlightExcerpt(h.excerpt, qTokens));
      lazy('articleNum', () => self.findArticle(entry, qTokens));
      return h;
    });
    /* v1.6.43: the REAL total of matches — the result count is no longer a fixed number */
    hits.total = scored.length;
    hits.totalMatches = totalMatches;
    return hits;
  },

  searchSemantic(query, limit = 40, opts = {}) {
    const qTokens = this.tokenize(query);
    if (!qTokens.length) return [];
    const kbIds = opts && opts.kbIds ? opts.kbIds : null;
    const results = [];
    for (const entry of this.index) {
      if (kbIds && !kbIds.has(entry.kbId)) continue;
      const set = entry.tokenSet || new Set(entry.tokens);
      let hits = 0;
      for (const q of qTokens) {
        if (set.has(q)) { hits += 1; continue; }
        let best = 0;
        for (const t of set) {
          if (q.length >= 3 && t.includes(q)) best = Math.max(best, 0.6);
          else if (t.length >= 3 && q.includes(t)) best = Math.max(best, 0.4);
        }
        hits += best;
      }
      if (hits <= 0) continue;
      const phrase = qTokens.join(' ');
      const titleNorm = entry.titleNorm != null ? entry.titleNorm
        : this.tokenize((entry.doc.title && (entry.doc.title.ar || entry.doc.title.en)) || '').join(' ');
      let boost = this.titleHits(qTokens, entry.doc, entry) * 0.5;
      if (titleNorm.includes(phrase)) boost += 8;
      if (entry.text.includes(phrase)) boost += 3;
      const score = ((hits / qTokens.length) + boost) / Math.sqrt(entry.tokens.length || 1);
      const excerpt = this.makeExcerpt(entry.raw, qTokens);
      const lang = (typeof I18n !== 'undefined' && I18n.lang) || 'ar';
      const title = entry.doc.title[lang] || entry.doc.title.ar || entry.doc.title.en || '';
      results.push({ doc: entry.doc, kbName: entry.kbName, score: score * 10, titleHtml: this.highlightExcerpt(title, qTokens), excerpt, snippet: excerpt || this.snippetFor(entry.text, qTokens), excerptHtml: this.highlightExcerpt(excerpt, qTokens), articleNum: this.findArticle(entry, qTokens) });
    }
    results.sort((a, b) => b.score - a.score);
    results.total = results.length;
    return results.slice(0, limit);
  },

  get(id) { return this.byId.get(id); },

  catFor(doc) {
    const map = {
      law: 'legal', regulation: 'legal', decision: 'legal',
      circular: 'circulars', ruling: 'rulings', principle: 'rulings',
      agreement: 'agreements', note: 'notes'
    };
    return map[doc.type] || 'legal';
  },

  listByCat(cat, query) {
    const q = query && query.trim().length >= 2 ? query.trim().toLowerCase() : null;
    let items = this.index;
    if (cat && cat !== 'all') items = items.filter(e => this.catFor(e.doc) === cat);
    if (q) {
      const qTokens = this.tokenize(q);
      items = items.filter(e => {
        const m = this.matchScore(qTokens, e.tokens);
        return m.ok;
      });
    }
    return items.map(e => e.doc);
  },

  relationsOf(docId) {
    const doc = this.get(docId);
    if (!doc) return { outgoing: [], incoming: [] };
    const outgoing = (doc.relations || []).map(r => ({
      ...r, targetDoc: this.get(r.target), direction: 'out'
    }));
    const incoming = [];
    for (const entry of this.index) {
      (entry.doc.relations || []).forEach(r => {
        if (r.target === docId) incoming.push({ ...r, sourceDoc: entry.doc, direction: 'in' });
      });
    }
    return { outgoing, incoming };
  }
};
