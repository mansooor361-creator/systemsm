'use strict';

/* v1.6.51 — Document translation to English.
   The open document (title, summary, articles, body) is turned into Markdown, cut into
   chunks at paragraph boundaries, and each chunk is translated through the main-process
   gateway by the translator chosen in Settings → Agents (agent persona, provider, model,
   instructions). The result is saved on the device per document and reused until the
   Arabic text changes. */

const TR_DEFAULT_INSTRUCTIONS = [
  'Translate the Arabic legal text into precise, formal legal English.',
  '- Translate everything: do not summarise, omit, explain or add anything.',
  '- Keep the Markdown structure exactly: headings, lists, tables, numbering and line breaks.',
  '- Article headings: «المادة (5)» → «Article (5)»; chapters: «الباب» → Part, «الفصل» → Chapter.',
  '- Keep dates and numbers as written; render «هـ» as «AH» and «م» after a date as «AD».',
  '- Standard equivalents: نظام → Law; لائحة تنفيذية → Implementing Regulations; لائحة → Regulation; مرسوم ملكي → Royal Decree; قرار مجلس الوزراء → Council of Ministers Resolution; الوزير → the Minister; صاحب العمل → the Employer; العامل → the Worker.',
  '- Obligation words: يجب → shall; لا يجوز / يحظر → may not / is prohibited; يجوز → may.',
  '- Use the same English term every time for the same Arabic term.',
  '- Transliterate proper names of people and places; keep official names of laws in title case.',
  '- Output only the translation, with no notes before or after it.'
].join('\n');

const Translator = {
  MAX_CHUNK: 4500,

  config() {
    const s = (typeof window !== 'undefined' && window.daaixSettings) || {};
    const t = s.translator || {};
    return {
      agent: t.agent || 'consultant',
      provider: t.provider || '',
      model: t.model || '',
      instructions: (t.instructions && t.instructions.trim()) || TR_DEFAULT_INSTRUCTIONS
    };
  },

  /* Which provider and model will translate: the chosen ones if ready, else the active provider. */
  target(cfg) {
    const ready = Agents.readyProviders();
    const pick = cfg.provider && ready.find(p => p.id === cfg.provider);
    if (pick) return { providerId: pick.id, model: cfg.model || pick.model, name: pick.name };
    const act = Agents.activeLlm();
    if (!act.ready) return null;
    const p = ready.find(x => x.id === act.providerId);
    return { providerId: act.providerId, model: cfg.model || act.model, name: p ? p.name : null };
  },

  /* The document as Markdown, Arabic side. */
  sourceMarkdown(doc) {
    const pick = (o) => (o && (o.ar || o.en)) || '';
    const out = [];
    const title = pick(doc.title);
    /* local Markdown files usually start with their own "# title": do not translate it twice */
    const bodyHasTitle = doc.body && new RegExp('^#\\s+' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm').test(doc.body);
    if (title && !bodyHasTitle) out.push('# ' + title);
    if (doc.summary) out.push(pick(doc.summary));
    (doc.articles || []).forEach(a => {
      const at = a.title ? pick(a.title) : '';
      out.push('### ' + (a.num || '') + (at ? ' — ' + at : ''));
      if (a.text) out.push(a.text);
    });
    if (doc.body) out.push(doc.body);
    return out.filter(Boolean).join('\n\n').trim();
  },

  hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + ':' + str.length;
  },

  /* Cut at blank lines; a single paragraph longer than the limit is cut at sentence ends. */
  chunks(md, max) {
    const lim = max || this.MAX_CHUNK;
    const paras = String(md || '').split(/\n{2,}/);
    const out = [];
    let cur = '';
    const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
    paras.forEach(p => {
      if (p.length > lim) {
        push();
        let rest = p;
        while (rest.length > lim) {
          let cut = Math.max(rest.lastIndexOf('. ', lim), rest.lastIndexOf('، ', lim), rest.lastIndexOf('\n', lim));
          if (cut < lim * 0.5) cut = lim;
          out.push(rest.slice(0, cut + 1).trim());
          rest = rest.slice(cut + 1);
        }
        cur = rest;
        return;
      }
      if (cur && (cur.length + p.length + 2) > lim) push();
      cur = cur ? cur + '\n\n' + p : p;
    });
    push();
    return out;
  },

  persona(cfg) {
    const a = (typeof AGENTS !== 'undefined' ? AGENTS : []).find(x => x.id === cfg.agent);
    const role = a ? (a.label.en || a.label.ar) : 'Legal translator';
    return `You are DaAIx's ${role}, acting as a sworn legal translator from Arabic into English.\n\n${cfg.instructions}`;
  },

  /* Translate a document. onProgress(done, total); shouldStop() → true aborts. */
  async translate(doc, onProgress, shouldStop) {
    const cfg = this.config();
    const tgt = this.target(cfg);
    if (!tgt) { const e = new Error('no-provider'); e.code = 'no-provider'; throw e; }
    const src = this.sourceMarkdown(doc);
    const parts = this.chunks(src);
    const system = this.persona(cfg);
    const done = [];
    for (let i = 0; i < parts.length; i++) {
      if (shouldStop && shouldStop()) { const e = new Error('stopped'); e.code = 'stopped'; throw e; }
      if (onProgress) onProgress(i, parts.length);
      const prev = done.length ? done[done.length - 1].slice(-600) : '';
      const text = await Agents.callLlm({
        providerId: tgt.providerId, model: tgt.model, temperature: 0, maxTokens: 8000, system,
        messages: [{ role: 'user', content: (prev ? `For consistency, the previous translated part ended with:\n"""${prev}"""\n\nTranslate the next part:\n\n` : 'Translate:\n\n') + parts[i] }]
      });
      done.push(text.replace(/^```(?:markdown|md)?\s*\n?|\n?```\s*$/g, '').trim());
    }
    if (onProgress) onProgress(parts.length, parts.length);
    return { md: done.join('\n\n'), hash: this.hash(src), provider: tgt.providerId, model: tgt.model || '' };
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = { Translator, TR_DEFAULT_INSTRUCTIONS };
