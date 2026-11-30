'use strict';

/* v1.6.59: Live assistant for meetings and hearings (Teams, Zoom, Najiz video hearings, a
   meeting room…). It records the microphone and / or the device sound, transcribes it in
   short segments, optionally translates each segment, and — while the session runs —
   checks what is said against the knowledge bases (laws, regulations, agreements) and
   proposes answers for the chosen side (claimant, defendant or neutral).
   Recording others requires their consent and, in court, the court's permission: the
   session cannot start until you confirm that, and a red indicator shows while recording.
   Teams is reached through the device sound (no Teams account or bot is needed). */

const LIVE_DEFAULTS = { mode: 'meeting', side: 'neutral', source: 'mic', translateTo: '', verify: true, suggest: true, segmentSec: 12, analyzeSec: 35 };

const Live = {
  cfg: Object.assign({}, LIVE_DEFAULTS),
  active: false,
  segments: [],
  checks: [],
  suggestions: [],
  topics: [],
  _streams: [],
  _ctx: null,
  _rec: null,
  _fullRec: null,
  _fullChunks: [],
  _queue: Promise.resolve(),
  _lastAnalyzed: 0,
  _timers: [],
  startedAt: 0,

  L(ar, en) { return (typeof I18n !== 'undefined' && I18n.lang === 'en') ? en : ar; },
  e(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); },
  parseJson(raw) {
    const s = String(raw || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(s); } catch { /* fall through */ }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }
    return null;
  },
  transcript() { return this.segments.map(s => s.text).filter(Boolean).join(' '); },
  sideLabel(s) { return ({ claimant: this.L('المدعي', 'Claimant'), defendant: this.L('المدعى عليه', 'Defendant'), neutral: this.L('محايد', 'Neutral') })[s] || s; },

  /* ---------------- capture ---------------- */
  async openStream(source) {
    const md = navigator.mediaDevices;
    if (!md) throw new Error('media');
    const parts = [];
    if (source === 'mic' || source === 'both') {
      parts.push(await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }));
    }
    if (source === 'system' || source === 'both') {
      try {
        const d = await md.getDisplayMedia({ audio: true, video: true });
        d.getVideoTracks().forEach(t => t.stop());
        if (d.getAudioTracks().length) parts.push(d);
      } catch (e) { if (source === 'system') throw e; }
    }
    if (!parts.length) throw new Error('nosource');
    this._streams = parts;
    if (parts.length === 1) return parts[0];
    const ctx = this._ctx = new AudioContext();
    const dest = ctx.createMediaStreamDestination();
    parts.forEach(p => ctx.createMediaStreamSource(p).connect(dest));
    return dest.stream;
  },

  mime() {
    const c = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    return (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported) ? (c.find(m => MediaRecorder.isTypeSupported(m)) || '') : '';
  },

  /* one recorder per segment so every segment is a complete, decodable file */
  segmentLoop(stream) {
    const mime = this.mime();
    const once = () => {
      if (!this.active) return;
      const rec = this._rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks = [];
      rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: mime || 'audio/webm' });
        if (blob.size > 2000) this.enqueue(blob, Date.now());
        once();
      };
      rec.start();
      this._timers.push(setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, this.cfg.segmentSec * 1000));
    };
    once();
  },

  enqueue(blob, t) {
    this._queue = this._queue.then(async () => {
      const buf = new Uint8Array(await blob.arrayBuffer());
      const tail = this.transcript().slice(-300);
      const r = await window.daaix.sttTranscribe({ audio: buf, mime: blob.type, prompt: tail });
      if (!r || !r.ok) { this.status(this.L('تعذّر التفريغ: ', 'Transcription failed: ') + (r && (r.error + (r.status ? ' ' + r.status : '')))); return; }
      if (!r.text || r.text.length < 2) return;
      const seg = { t, at: Math.round((t - this.startedAt) / 1000), text: r.text, translation: '' };
      this.segments.push(seg);
      this.renderTranscript();
      if (this.cfg.translateTo) this.translate(seg);
      if ((this.cfg.verify || this.cfg.suggest) && Date.now() - this._lastAnalyzed > this.cfg.analyzeSec * 1000) this.analyze();
    }).catch(() => {});
  },

  async translate(seg) {
    const llm = Agents.activeLlm();
    if (!llm.ready) return;
    try {
      seg.translation = await Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0, maxTokens: 600,
        system: this.cfg.translateTo === 'en' ? 'Translate the spoken legal Arabic into precise English. Output the translation only.' : 'ترجم الكلام التالي إلى العربية القانونية الدقيقة. أخرج الترجمة فقط.',
        messages: [{ role: 'user', content: seg.text }] });
      this.renderTranscript();
    } catch { /* optional */ }
  },

  /* ---------------- live analysis ---------------- */
  async analyze(force) {
    const llm = Agents.activeLlm();
    if (!llm.ready || this._analyzing) return;
    const recent = this.segments.slice(-12).map(s => s.text).join(' ');
    if (!recent || (!force && recent.length < 40)) return;
    this._analyzing = true;
    this._lastAnalyzed = Date.now();
    try {
      const kb = typeof Training !== 'undefined' ? await Training.retrieve(recent.slice(-1500), { topK: 8 }) : Retrieval.extractiveAnswer(recent.slice(-1500), { topK: 8 });
      const ps = (kb.passages || []).slice(0, 8);
      const ar = this.L('ar', 'en') === 'ar';
      const hearing = this.cfg.mode === 'hearing';
      const system = ar
        ? `أنت مساعد قانوني مباشر ${hearing ? 'في جلسة مرافعة' : 'في اجتماع'}. تقرأ آخر ما قيل وتتحقق منه مقابل المقاطع المرقّمة [n] من قواعد المعرفة فقط. لا تحكم بصحة أو خطأ دون نص؛ إن لم يوجد نص فالحكم no_text. ${this.cfg.suggest ? `اقترح ردودًا مختصرة دقيقة لصالح: ${this.sideLabel(this.cfg.side)}${this.cfg.side === 'neutral' ? ' (اقترح للطرفين)' : ''}.` : ''} ${hearing ? 'انتبه للمسائل الإجرائية: الصفة والمصلحة والاختصاص والمواعيد وعبء الإثبات.' : ''} أخرج JSON فقط.`
        : `You are a live legal assistant in ${hearing ? 'a court hearing' : 'a meeting'}. Read what was just said and check it only against the numbered knowledge-base passages [n]. Never judge without a text; with none use no_text. ${this.cfg.suggest ? `Suggest short precise answers for: ${this.sideLabel(this.cfg.side)}${this.cfg.side === 'neutral' ? ' (both sides)' : ''}.` : ''} ${hearing ? 'Watch procedure: standing, interest, jurisdiction, deadlines, burden of proof.' : ''} Output JSON only.`;
      const prompt = `${ar ? 'آخر ما قيل' : 'Latest speech'}:\n${recent.slice(-3000)}\n\n${ar ? 'المقاطع' : 'Passages'}:\n${ps.map((p, i) => `[${i + 1}] ${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}\n${String(p.text || '').slice(0, 900)}`).join('\n\n') || '—'}\n\nJSON: {"topics":["…"],"checks":[{"claim":"${ar ? 'ما قيل' : 'what was said'}","verdict":"correct|inaccurate|contradicts|no_text","cites":[n],"note":"${ar ? 'التصحيح أو النص' : 'correction or text'}"}],"suggestions":[{"for":"claimant|defendant","point":"${ar ? 'النقطة' : 'point'}","answer":"${ar ? 'الرد المقترح' : 'suggested answer'}","cites":[n]}]}`;
      const raw = await Agents.callLlm({ providerId: llm.providerId, model: llm.model, temperature: 0.1, maxTokens: 1800, system, messages: [{ role: 'user', content: prompt }] });
      const j = this.parseJson(raw);
      if (!j) return;
      const at = this.segments.length ? this.segments[this.segments.length - 1].at : 0;
      const keep = (n) => (Array.isArray(n) ? n : []).map(x => parseInt(x, 10)).filter(x => x >= 1 && x <= ps.length);
      (j.topics || []).slice(0, 5).forEach(t => { if (t && !this.topics.includes(String(t))) this.topics.push(String(t)); });
      if (this.cfg.verify) (j.checks || []).slice(0, 6).forEach(c => {
        if (!c || !c.claim) return;
        const cites = keep(c.cites);
        const verdict = ['correct', 'inaccurate', 'contradicts', 'no_text'].includes(c.verdict) ? c.verdict : 'no_text';
        this.checks.unshift({ at, claim: String(c.claim), verdict: (verdict !== 'no_text' && !cites.length) ? 'no_text' : verdict, note: String(c.note || ''), cites, passages: ps });
      });
      if (this.cfg.suggest) (j.suggestions || []).slice(0, 4).forEach(s => {
        if (!s || !s.answer) return;
        if (this.cfg.side !== 'neutral' && s.for && s.for !== this.cfg.side) return;
        this.suggestions.unshift({ at, for: s.for || this.cfg.side, point: String(s.point || ''), answer: String(s.answer), cites: keep(s.cites), passages: ps });
      });
      this.renderInsights();
    } catch { /* keep listening */ } finally { this._analyzing = false; }
  },

  /* ---------------- session control ---------------- */
  async start(cfg) {
    if (this.active) return;
    this.cfg = Object.assign({}, LIVE_DEFAULTS, cfg || {});
    this.segments = []; this.checks = []; this.suggestions = []; this.topics = []; this._fullChunks = [];
    const stream = await this.openStream(this.cfg.source);
    this.active = true;
    this.startedAt = Date.now();
    this._lastAnalyzed = Date.now();
    try {
      const m = this.mime();
      this._fullRec = new MediaRecorder(stream, m ? { mimeType: m } : undefined);
      this._fullRec.ondataavailable = (ev) => { if (ev.data && ev.data.size) this._fullChunks.push(ev.data); };
      this._fullRec.start(5000);
    } catch { this._fullRec = null; }
    this.segmentLoop(stream);
    this._tick = setInterval(() => this.renderStatus(), 1000);
    document.body.classList.add('live-recording');
    this.renderStatus();
  },

  async stop() {
    if (!this.active) return;
    this.active = false;
    this._timers.forEach(clearTimeout); this._timers = [];
    clearInterval(this._tick);
    try { if (this._rec && this._rec.state !== 'inactive') this._rec.stop(); } catch { /* */ }
    try { if (this._fullRec && this._fullRec.state !== 'inactive') this._fullRec.stop(); } catch { /* */ }
    this._streams.forEach(s => s.getTracks().forEach(t => t.stop()));
    this._streams = [];
    if (this._ctx) { try { this._ctx.close(); } catch { /* */ } this._ctx = null; }
    document.body.classList.remove('live-recording');
    await this._queue;
    if (this.cfg.verify || this.cfg.suggest) await this.analyze(true);
    this.renderStatus();
    const md = this.toMarkdown();
    if (typeof Records !== 'undefined' && this.segments.length) Records.add({ kind: 'answer', title: (this.cfg.mode === 'hearing' ? this.L('جلسة مرافعة: ', 'Hearing: ') : this.L('اجتماع: ', 'Meeting: ')) + new Date(this.startedAt).toLocaleString(), question: this.transcript().slice(0, 1500), markdown: md, agent: 'live', sources: this.checks.flatMap(c => c.cites.map(n => c.passages[n - 1])).filter(Boolean) });
    return md;
  },

  /* used by the workflow agent: record for N minutes (after consent), return the transcript */
  async recordFor(minutes, host) {
    const ok = await this.askConsent(host);
    if (!ok) throw new Error(this.L('لم تتم الموافقة على التسجيل', 'Recording not approved'));
    await this.start({ source: 'mic', verify: false, suggest: false });
    await new Promise(r => setTimeout(r, minutes * 60000));
    await this.stop();
    return this.transcript();
  },

  askConsent(host) {
    return new Promise(resolve => {
      const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
      const box = document.createElement('div');
      box.className = 'live-consent';
      box.innerHTML = `<p>${e(L('سيبدأ تسجيل صوتي. أقرّ بأنني حصلت على موافقة الحاضرين، وعلى إذن المحكمة إن كانت جلسة قضائية، وفق الأنظمة المعمول بها.', 'Audio recording will start. I confirm I have the participants\' consent and, for a court session, the court\'s permission, as the applicable rules require.'))}</p>
        <div class="pro-actions pro-start"><button class="primary lc-yes">${e(L('أقرّ وأبدأ', 'I confirm — start'))}</button><button class="ghost-btn lc-no">${e(L('إلغاء', 'Cancel'))}</button></div>`;
      (host || document.body).appendChild(box);
      box.querySelector('.lc-yes').onclick = () => { box.remove(); resolve(true); };
      box.querySelector('.lc-no').onclick = () => { box.remove(); resolve(false); };
    });
  },

  async saveAudio() {
    if (!this._fullChunks.length) { App.toast(this.L('لا يوجد تسجيل', 'No recording')); return; }
    const blob = new Blob(this._fullChunks, { type: this._fullChunks[0].type || 'audio/webm' });
    const name = (this.cfg.mode === 'hearing' ? 'hearing-' : 'meeting-') + new Date(this.startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.webm';
    await window.daaix.saveBinary(name, new Uint8Array(await blob.arrayBuffer()));
  },

  fmt(sec) { const m = Math.floor(sec / 60), s = sec % 60; return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`; },

  toMarkdown() {
    const L = (a, b) => this.L(a, b);
    const vLab = { correct: L('صحيح', 'Correct'), inaccurate: L('غير دقيق', 'Inaccurate'), contradicts: L('يخالف النص', 'Contradicts the text'), no_text: L('لا نص', 'No text') };
    const cite = (c) => c.cites.map(n => { const p = c.passages[n - 1]; return p ? `${p.docTitle}${p.articleNum ? ' — ' + p.articleNum : ''}` : ''; }).filter(Boolean).join('؛ ');
    return [`# ${this.cfg.mode === 'hearing' ? L('محضر جلسة مرافعة', 'Hearing record') : L('محضر اجتماع', 'Meeting record')}`, '',
      `- ${L('التاريخ', 'Date')}: ${new Date(this.startedAt).toLocaleString()}`,
      `- ${L('الطرف المساعَد', 'Assisted side')}: ${this.sideLabel(this.cfg.side)}`,
      this.topics.length ? `- ${L('الموضوعات', 'Topics')}: ${this.topics.join('، ')}` : '', '',
      `## ${L('التفريغ النصي', 'Transcript')}`, '',
      ...this.segments.map(s => `- **${this.fmt(s.at)}** ${s.text}${s.translation ? `\n  > ${s.translation}` : ''}`), '',
      this.checks.length ? `## ${L('التحقق مما قيل', 'Checks of what was said')}\n\n| ${L('الوقت', 'Time')} | ${L('ما قيل', 'Statement')} | ${L('الحكم', 'Finding')} | ${L('المرجع', 'Basis')} | ${L('ملاحظة', 'Note')} |\n| --- | --- | --- | --- | --- |\n` + this.checks.slice().reverse().map(c => `| ${this.fmt(c.at)} | ${c.claim.replace(/\|/g, '/')} | **${vLab[c.verdict]}** | ${cite(c) || '—'} | ${c.note.replace(/\|/g, '/') || '—'} |`).join('\n') + '\n' : '',
      this.suggestions.length ? `## ${L('الإجابات المقترحة', 'Suggested answers')}\n\n` + this.suggestions.slice().reverse().map(s => `- **${this.sideLabel(s.for)} — ${s.point}**: ${s.answer}${s.cites.length ? ' (' + s.cites.map(n => { const p = s.passages[n - 1]; return p ? p.docTitle + (p.articleNum ? ' — ' + p.articleNum : '') : ''; }).filter(Boolean).join('؛ ') + ')' : ''}`).join('\n') : '',
      '', `> ${L('التحقق والإجابات المقترحة أدوات مساعدة تستند إلى قواعد المعرفة، وليست بديلًا عن تقدير المحامي.', 'Checks and suggestions are aids grounded in the knowledge bases, not a substitute for counsel\'s judgment.')}`
    ].filter(x => x !== '').join('\n');
  },

  /* ---------------- scheduled recordings ---------------- */
  schedules() { return (App.settings.liveSchedules || []).filter(s => new Date(s.at).getTime() > Date.now() - 60000); },
  async addSchedule(at, minutes, cfg) {
    const list = this.schedules().concat({ id: 'ls-' + Date.now(), at, minutes, cfg });
    App.settings.liveSchedules = list;
    await window.daaix.settingsSet({ liveSchedules: list });
    this.arm();
  },
  async removeSchedule(id) {
    const list = this.schedules().filter(s => s.id !== id);
    App.settings.liveSchedules = list;
    await window.daaix.settingsSet({ liveSchedules: list });
    this.arm();
  },
  arm() {
    (this._schedTimers || []).forEach(clearTimeout);
    this._schedTimers = this.schedules().map(s => setTimeout(async () => {
      App.toast(this.L('بدأ التسجيل المجدول', 'Scheduled recording started'));
      try {
        await this.start(Object.assign({}, s.cfg, { source: s.cfg && s.cfg.source === 'system' ? 'both' : (s.cfg && s.cfg.source) || 'mic' }));
        this.open();
        setTimeout(() => this.stop().then(() => this.renderInsights()), s.minutes * 60000);
      } catch { App.toast(this.L('تعذّر بدء التسجيل المجدول', 'Scheduled recording could not start')); }
      this.removeSchedule(s.id);
    }, Math.max(0, new Date(s.at).getTime() - Date.now())));
  },

  /* ---------------- panel in AI DaAIx ---------------- */
  open() {
    if (typeof App !== 'undefined' && App.showView) { App.showView('agents'); }
    let panel = document.getElementById('livePanel');
    const host = document.querySelector('#view-agents .ai-body') || document.getElementById('view-agents');
    if (!panel && host) { panel = document.createElement('div'); panel.id = 'livePanel'; panel.className = 'live-panel'; host.prepend(panel); }
    if (panel) { panel.classList.remove('hidden'); this.renderPanel(panel); }
  },
  toggle() {
    const panel = document.getElementById('livePanel');
    if (panel && !panel.classList.contains('hidden') && !this.active) { panel.classList.add('hidden'); return; }
    this.open();
  },

  status(msg) { const el = document.getElementById('liveMsg'); if (el) el.textContent = msg; },

  renderPanel(panel) {
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s), c = this.cfg;
    const opt = (v, cur, t) => `<option value="${v}"${cur === v ? ' selected' : ''}>${e(t)}</option>`;
    panel.innerHTML = `
      <div class="live-head"><b>${e(L('المساعد المباشر للاجتماعات والجلسات', 'Live assistant for meetings and hearings'))}</b><span class="live-dot"></span><span id="liveTime" class="live-time"></span><span class="trn-sp"></span><button class="ghost-btn sm" id="liveClose">✕</button></div>
      <div class="live-cfg">
        <label>${e(L('النوع', 'Type'))}<select id="lvMode">${opt('meeting', c.mode, L('اجتماع', 'Meeting'))}${opt('hearing', c.mode, L('جلسة مرافعة', 'Court hearing'))}</select></label>
        <label>${e(L('لصالح', 'Assist'))}<select id="lvSide">${opt('neutral', c.side, L('محايد (الطرفان)', 'Neutral (both)'))}${opt('claimant', c.side, L('المدعي', 'Claimant'))}${opt('defendant', c.side, L('المدعى عليه', 'Defendant'))}</select></label>
        <label>${e(L('مصدر الصوت', 'Audio source'))}<select id="lvSrc">${opt('mic', c.source, L('الميكروفون', 'Microphone'))}${opt('system', c.source, L('صوت الجهاز (Teams وغيره)', 'Device sound (Teams etc.)'))}${opt('both', c.source, L('كلاهما', 'Both'))}</select></label>
        <label>${e(L('الترجمة المباشرة', 'Live translation'))}<select id="lvTr">${opt('', c.translateTo, L('بدون', 'None'))}${opt('en', c.translateTo, L('إلى الإنجليزية', 'To English'))}${opt('ar', c.translateTo, L('إلى العربية', 'To Arabic'))}</select></label>
        <label class="lv-chk"><input type="checkbox" id="lvVerify" ${c.verify ? 'checked' : ''}/> ${e(L('التحقق مما يقال', 'Verify what is said'))}</label>
        <label class="lv-chk"><input type="checkbox" id="lvSuggest" ${c.suggest ? 'checked' : ''}/> ${e(L('اقتراح الإجابات', 'Suggest answers'))}</label>
      </div>
      <label class="live-consent-chk"><input type="checkbox" id="lvConsent" ${this.active ? 'checked disabled' : ''}/> ${e(L('أقرّ بأنني حصلت على موافقة الحاضرين، وعلى إذن المحكمة إن كانت جلسة قضائية، على التسجيل وفق الأنظمة المعمول بها.', 'I confirm the participants\' consent and, for a court session, the court\'s permission to record, as the applicable rules require.'))}</label>
      <div class="pro-actions pro-start">
        ${this.active ? `<button class="danger" id="lvStop">${e(L('إيقاف التسجيل', 'Stop recording'))}</button>` : `<button class="primary" id="lvStart">${e(L('ابدأ التسجيل', 'Start recording'))}</button>`}
        <button class="ghost-btn" id="lvAnalyze">${e(L('حلّل الآن', 'Analyse now'))}</button>
        <button class="ghost-btn" id="lvExport">${e(L('تصدير المحضر', 'Export record'))}</button>
        <button class="ghost-btn" id="lvAudio">${e(L('حفظ التسجيل الصوتي', 'Save audio'))}</button>
        <span class="hint" id="liveMsg"></span>
      </div>
      <details class="live-sched"><summary>${e(L('جدولة تسجيل', 'Schedule a recording'))}</summary>
        <div class="pro-actions pro-start"><input type="datetime-local" id="lvAt" /><input type="number" id="lvMin" min="1" max="240" value="30" /><span class="hint">${e(L('دقيقة', 'min'))}</span><button class="ghost-btn" id="lvSched">${e(L('جدولة', 'Schedule'))}</button></div>
        <div class="hint">${e(L('يعمل التسجيل المجدول والتطبيق مفتوح. صوت الجهاز يحتاج بدءًا يدويًا في بعض الأنظمة؛ عندها يُسجَّل الميكروفون.', 'Scheduled recording runs while the app is open. Device sound may need a manual start; the microphone is recorded then.'))}</div>
        <div class="live-sched-list">${this.schedules().map(s => `<div class="at-root"><span>${e(new Date(s.at).toLocaleString())} · ${s.minutes} ${e(L('دقيقة', 'min'))}</span><button class="ghost-btn sm danger-txt" data-s="${e(s.id)}">✕</button></div>`).join('')}</div>
      </details>
      <div class="live-cols">
        <div class="live-col"><div class="live-col-h">${e(L('التفريغ المباشر', 'Live transcript'))}</div><div id="liveTranscript" class="live-transcript"></div></div>
        <div class="live-col"><div class="live-col-h">${e(L('التحقق والإجابات المقترحة', 'Checks and suggested answers'))}</div><div id="liveInsights" class="live-insights"></div></div>
      </div>`;
    const read = () => ({ mode: panel.querySelector('#lvMode').value, side: panel.querySelector('#lvSide').value, source: panel.querySelector('#lvSrc').value, translateTo: panel.querySelector('#lvTr').value, verify: panel.querySelector('#lvVerify').checked, suggest: panel.querySelector('#lvSuggest').checked });
    ['#lvMode', '#lvSide', '#lvTr', '#lvVerify', '#lvSuggest'].forEach(id => panel.querySelector(id).onchange = () => { Object.assign(this.cfg, read(), { source: this.cfg.source }); });
    panel.querySelector('#liveClose').onclick = () => { if (!this.active) panel.classList.add('hidden'); };
    const st = panel.querySelector('#lvStart');
    if (st) st.onclick = async () => {
      if (!panel.querySelector('#lvConsent').checked) { this.status(L('أكّد الإقرار بالموافقة على التسجيل أولًا.', 'Confirm the recording consent first.')); return; }
      try { await this.start(read()); this.renderPanel(panel); }
      catch (err) { this.status(L('تعذّر الوصول إلى الصوت: ', 'Cannot access audio: ') + (err && (err.name || err.message) || '')); }
    };
    const sp = panel.querySelector('#lvStop');
    if (sp) sp.onclick = async () => { this.status(L('جارٍ إنهاء التفريغ والتحليل…', 'Finishing transcription and analysis…')); await this.stop(); this.renderPanel(panel); };
    panel.querySelector('#lvAnalyze').onclick = () => this.analyze(true);
    panel.querySelector('#lvExport').onclick = () => window.daaix.saveText((this.cfg.mode === 'hearing' ? L('محضر-جلسة', 'hearing') : L('محضر-اجتماع', 'meeting')) + '.md', this.toMarkdown());
    panel.querySelector('#lvAudio').onclick = () => this.saveAudio();
    panel.querySelector('#lvSched').onclick = async () => {
      const at = panel.querySelector('#lvAt').value;
      if (!at || !panel.querySelector('#lvConsent').checked) { this.status(L('اختر الموعد وأكّد الإقرار بالموافقة.', 'Pick the time and confirm consent.')); return; }
      await this.addSchedule(new Date(at).toISOString(), Math.max(1, parseInt(panel.querySelector('#lvMin').value, 10) || 30), read());
      this.renderPanel(panel);
    };
    panel.querySelectorAll('[data-s]').forEach(b => b.onclick = async () => { await this.removeSchedule(b.dataset.s); this.renderPanel(panel); });
    this.renderTranscript(); this.renderInsights(); this.renderStatus();
  },

  renderStatus() {
    const t = document.getElementById('liveTime');
    if (t) t.textContent = this.active ? '● ' + this.fmt(Math.round((Date.now() - this.startedAt) / 1000)) : (this.segments.length ? this.L('انتهى', 'Ended') : '');
    const p = document.getElementById('livePanel');
    if (p) p.classList.toggle('recording', this.active);
  },

  renderTranscript() {
    const box = document.getElementById('liveTranscript');
    if (!box) return;
    box.innerHTML = this.segments.map(s => `<div class="lt-seg"><span class="lt-t">${this.fmt(s.at)}</span><div><div class="lt-text">${this.e(s.text)}</div>${s.translation ? `<div class="lt-tr">${this.e(s.translation)}</div>` : ''}</div></div>`).join('') || `<p class="hint">${this.e(this.L('سيظهر الكلام هنا خلال ثوانٍ من بدء التسجيل.', 'Speech appears here a few seconds after recording starts.'))}</p>`;
    box.scrollTop = box.scrollHeight;
  },

  renderInsights() {
    const box = document.getElementById('liveInsights');
    if (!box) return;
    const L = (a, b) => this.L(a, b), e = (s) => this.e(s);
    const vLab = { correct: [L('صحيح', 'Correct'), 'good'], inaccurate: [L('غير دقيق', 'Inaccurate'), 'warn'], contradicts: [L('يخالف النص', 'Contradicts'), 'bad'], no_text: [L('لا نص', 'No text'), 'muted'] };
    const cite = (x) => x.cites.map(n => { const p = x.passages[n - 1]; return p ? `<a href="#" class="lv-cite" data-doc="${e(p.docId)}">${e(p.docTitle + (p.articleNum ? ' — ' + p.articleNum : ''))}</a>` : ''; }).join(' · ');
    box.innerHTML = (this.topics.length ? `<div class="lv-topics">${this.topics.slice(-8).map(t => `<span class="trn-patc">${e(t)}</span>`).join('')}</div>` : '') +
      this.suggestions.slice(0, 12).map(s => `<div class="lv-card lv-sug"><div class="lv-card-h"><span class="lv-tag">${e(L('رد مقترح', 'Suggested'))} · ${e(this.sideLabel(s.for))}</span><span class="lt-t">${this.fmt(s.at)}</span></div>${s.point ? `<div class="lv-point">${e(s.point)}</div>` : ''}<div class="lv-ans">${e(s.answer)}</div>${s.cites.length ? `<div class="lv-cites">${cite(s)}</div>` : ''}<button class="ghost-btn sm lv-copy">${e(L('نسخ', 'Copy'))}</button></div>`).join('') +
      this.checks.slice(0, 20).map(c => `<div class="lv-card lv-chk-card ${vLab[c.verdict][1]}"><div class="lv-card-h"><span class="lv-tag">${e(vLab[c.verdict][0])}</span><span class="lt-t">${this.fmt(c.at)}</span></div><div class="lv-claim">«${e(c.claim)}»</div>${c.note ? `<div class="lv-note">${e(c.note)}</div>` : ''}${c.cites.length ? `<div class="lv-cites">${cite(c)}</div>` : ''}</div>`).join('') ||
      `<p class="hint">${e(L('تظهر هنا نتائج التحقق والإجابات المقترحة أثناء الحديث.', 'Checks and suggested answers appear here as people speak.'))}</p>`;
    box.querySelectorAll('.lv-cite').forEach(a => a.onclick = (ev) => { ev.preventDefault(); App.openDocument(a.dataset.doc, true); });
    box.querySelectorAll('.lv-sug').forEach((card, i) => { const b = card.querySelector('.lv-copy'); if (b) b.onclick = () => navigator.clipboard.writeText(this.suggestions[i].answer).then(() => App.toast(I18n.t('copied'))); });
  }
};

if (typeof module !== 'undefined' && module.exports) module.exports = { Live, LIVE_DEFAULTS };
