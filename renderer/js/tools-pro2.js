'use strict';

/* v1.6.53 — DaAIx professional tools, part 2: law firms, advisory, BI; and registration. */

Object.assign(ProRender, {
  /* ---------------- 7. deadlines calculator ---------------- */
  addPeriod(startIso, n, unit, cal) {
    const d = new Date(startIso + 'T12:00:00Z');
    if (unit === 'days') return new Date(d.getTime() + n * 864e5).toISOString().slice(0, 10);
    if (cal === 'hijri') {
      const p = Pro.hijriParts(d);
      let y = p.year, m = p.month + (unit === 'years' ? 12 * n : n);
      y += Math.floor((m - 1) / 12); m = ((m - 1) % 12) + 1;
      for (let day = p.day; day >= 1; day--) { const g = Pro.hijriToGreg(y, m, day); if (g) return g; }
      return '';
    }
    const months = unit === 'years' ? 12 * n : n;
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, 12));
    const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate();
    t.setUTCDate(Math.min(d.getUTCDate(), last));
    return t.toISOString().slice(0, 10);
  },
  render_deadlines(panel) {
    const t = Pro.tool('deadlines');
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('الموضوع / القضية', 'Matter'))}</span><input id="dlTitle" placeholder="${esc(Pro.L('مثال: الاعتراض على الحكم في القضية 123', 'e.g. objection to judgment in case 123'))}" /></label></div>
        <div class="pro-row">
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('تاريخ البدء (ميلادي)', 'Start date (Gregorian)'))}</span><input id="dlStart" type="date" value="${Pro.today()}" /></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('أو هجري (سنة/شهر/يوم)', 'or Hijri (y/m/d)'))}</span><input id="dlHijri" dir="ltr" placeholder="1448/06/10" /></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('المدة', 'Period'))}</span><input id="dlN" type="number" min="1" value="30" /></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('الوحدة', 'Unit'))}</span><select id="dlUnit"><option value="days">${esc(Pro.L('يوم', 'days'))}</option><option value="months">${esc(Pro.L('شهر', 'months'))}</option><option value="years">${esc(Pro.L('سنة', 'years'))}</option></select></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('التقويم للشهور والسنوات', 'Calendar for months/years'))}</span><select id="dlCal"><option value="hijri">${esc(Pro.L('هجري (أم القرى)', 'Hijri (Umm al-Qura)'))}</option><option value="greg">${esc(Pro.L('ميلادي', 'Gregorian'))}</option></select></label>
        </div>
        <div class="pro-row"><label class="pro-inline-check"><input type="checkbox" id="dlFirst" /> ${esc(Pro.L('لا يُحسب يوم البدء', 'Exclude the start day'))}</label>
          <label class="pro-inline-check"><input type="checkbox" id="dlWeekend" checked /> ${esc(Pro.L('إذا صادف آخر المدة الجمعة أو السبت يمتد إلى أول يوم عمل', 'If the last day is Friday or Saturday, move to the next working day'))}</label></div>
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('السند النظامي للمدة (بحث في القاعدة)', 'Legal basis for the period (search the KB)'))}</span><input id="dlBasisQ" placeholder="${esc(Pro.L('مثال: مدة الاعتراض على الحكم', 'e.g. time limit to appeal'))}" /></label><button class="ghost-btn pro-self-end" id="dlBasisBtn">${esc(Pro.L('بحث', 'Search'))}</button></div>
        <div id="dlBasis"></div>
        <div class="pro-actions"><button class="primary" id="dlCalc">${esc(Pro.L('احسب', 'Calculate'))}</button></div>
        <p class="hint pro-note">${esc(Pro.L('تحقق دائمًا من طريقة احتساب المدة في النص النظامي الخاص بها؛ القواعد تختلف بين الأنظمة والدول.', 'Always check how the period is counted in its own provision; rules differ between laws and countries.'))}</p>
      </div>
      <div id="dlOut"></div>
      <div class="pro-toolbar"><span class="pro-sub">${esc(Pro.L('المواعيد المحفوظة', 'Saved deadlines'))}</span><button class="ghost-btn" id="dlIcs">${esc(Pro.L('تصدير للتقويم (ICS)', 'Export to calendar (ICS)'))}</button></div>
      <div id="dlList"></div>`);
    let basisRef = '';
    box.querySelector('#dlBasisBtn').onclick = () => {
      const q = box.querySelector('#dlBasisQ').value.trim();
      if (!q) return;
      const ps = Pro.hits(q, 5);
      const el = box.querySelector('#dlBasis');
      el.innerHTML = ps.length ? ps.map((p, i) => `<div class="pro-item"><div class="pro-item-main">${Pro.citeHtml(p)}<div class="hint">${esc(p.text.slice(0, 260))}</div></div><div class="pro-item-act"><button class="ghost-btn dl-use" data-i="${i}">${esc(Pro.L('اعتماد', 'Use'))}</button></div></div>`).join('') : `<p class="hint">${esc(Pro.L('لا يوجد نص في قاعدة المعرفة', 'No text in the knowledge base'))}</p>`;
      Pro.wireCites(el);
      el.querySelectorAll('.dl-use').forEach(b => { b.onclick = () => { const p = ps[+b.dataset.i]; basisRef = p.docTitle + (p.articleNum ? ' — ' + p.articleNum : ''); App.toast(basisRef); }; });
    };
    const renderList = () => {
      const list = Pro.get('proDeadlines', []).slice().sort((a, b) => a.end.localeCompare(b.end));
      const today = Pro.today();
      box.querySelector('#dlList').innerHTML = list.length ? `<table class="pro-table"><tr><th>${esc(Pro.L('الموضوع', 'Matter'))}</th><th>${esc(Pro.L('آخر يوم', 'Last day'))}</th><th>${esc(Pro.L('المتبقي', 'Left'))}</th><th>${esc(Pro.L('السند', 'Basis'))}</th><th></th></tr>` +
        list.map(r => { const left = Math.round((Date.parse(r.end) - Date.parse(today)) / 864e5); return `<tr data-id="${r.id}" class="${left < 0 ? 'pro-closed' : ''}"><td>${esc(r.title || '\u2014')}</td><td>${esc(r.end)}<div class="hint">${esc(Pro.hijri(r.end))}</div></td><td><span class="pro-badge ${left < 0 ? 'clear' : left <= 7 ? 'high' : left <= 30 ? 'medium' : 'low'}">${left}</span></td><td>${esc(r.basis || '')}</td><td><button class="danger dl-del">\u2715</button></td></tr>`; }).join('') + '</table>' : `<p class="hint">\u2014</p>`;
      box.querySelectorAll('.dl-del').forEach(b => { b.onclick = async () => { await Pro.put('proDeadlines', Pro.get('proDeadlines', []).filter(x => x.id !== b.closest('tr').dataset.id)); renderList(); }; });
    };
    renderList();
    box.querySelector('#dlCalc').onclick = async () => {
      let start = box.querySelector('#dlStart').value;
      const hj = box.querySelector('#dlHijri').value.trim();
      if (hj) {
        const m = /^(\d{3,4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/.exec(hj);
        const g = m ? Pro.hijriToGreg(+m[1], +m[2], +m[3]) : '';
        if (!g) { App.toast(Pro.L('تاريخ هجري غير صالح', 'Invalid Hijri date')); return; }
        start = g;
        box.querySelector('#dlStart').value = g;
      }
      const n = Math.max(1, parseInt(box.querySelector('#dlN').value, 10) || 1);
      const unit = box.querySelector('#dlUnit').value, cal = box.querySelector('#dlCal').value;
      let end = ProRender.addPeriod(start, n, unit, cal);
      if (unit === 'days' && !box.querySelector('#dlFirst').checked) end = new Date(Date.parse(end + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
      let moved = false;
      if (box.querySelector('#dlWeekend').checked) {
        let d = new Date(end + 'T12:00:00Z');
        while (d.getUTCDay() === 5 || d.getUTCDay() === 6) { d = new Date(d.getTime() + 864e5); moved = true; }
        end = d.toISOString().slice(0, 10);
      }
      const dayName = new Intl.DateTimeFormat(Pro.lang() === 'en' ? 'en' : 'ar', { weekday: 'long', timeZone: 'UTC' }).format(new Date(end + 'T12:00:00Z'));
      const left = Math.round((Date.parse(end) - Date.parse(Pro.today())) / 864e5);
      const out = box.querySelector('#dlOut');
      out.innerHTML = `<div class="pro-card-box pro-result"><div class="pro-big">${esc(dayName)} ${esc(end)}</div><div>${esc(Pro.hijri(end))}</div>
        <div class="hint">${esc(Pro.L('من', 'From'))} ${esc(start)} (${esc(Pro.hijri(start))}) \u00b7 ${n} ${esc(box.querySelector('#dlUnit').selectedOptions[0].textContent)}${moved ? ' \u00b7 ' + esc(Pro.L('مُدّد لأول يوم عمل', 'moved to next working day')) : ''} \u00b7 ${esc(Pro.L('المتبقي', 'Left'))}: ${left}</div>
        <div class="pro-actions"><button class="primary" id="dlSave">${esc(Pro.L('حفظ الموعد', 'Save deadline'))}</button></div></div>`;
      out.querySelector('#dlSave').onclick = async () => {
        const list = Pro.get('proDeadlines', []);
        list.push({ id: Pro.uid(), title: box.querySelector('#dlTitle').value.trim(), start, end, n, unit, basis: basisRef });
        await Pro.put('proDeadlines', list);
        renderList();
      };
    };
    box.querySelector('#dlIcs').onclick = () => {
      const list = Pro.get('proDeadlines', []);
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DaAIx//Deadlines//AR'].concat(...list.map(r => {
        const d = r.end.replace(/-/g, ''); const nx = new Date(Date.parse(r.end + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
        return ['BEGIN:VEVENT', `UID:${r.id}@daaix`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${nx}`, `SUMMARY:${(r.title || 'Deadline').replace(/[,;\n]/g, ' ')}`, `DESCRIPTION:${(r.basis || '').replace(/[,;\n]/g, ' ')}`, 'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', 'DESCRIPTION:Deadline', 'END:VALARM', 'END:VEVENT'];
      }), ['END:VCALENDAR']).join('\r\n');
      window.daaix.saveText('daaix-deadlines.ics', ics);
    };
  },

  /* ---------------- 8. compare two versions ---------------- */
  splitUnits(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    const units = [];
    let cur = { key: '', text: [] };
    const re = /^\s*(?:#+\s*)?((?:المادة|مادة|Article|البند|بند|Clause)\s*[\(\[]?\s*[\u0660-\u0669\d\u0600-\u06FFA-Za-z-]{1,25}\s*[\)\]]?)/i;
    lines.forEach(l => {
      const m = re.exec(l);
      if (m) { if (cur.text.length || cur.key) units.push(cur); cur = { key: Pro.norm(m[1]).replace(/^(مادة|بند)/, 'الماده'), label: m[1].trim(), text: [l] }; }
      else cur.text.push(l);
    });
    units.push(cur);
    const out = units.filter(u => u.text.join('').trim());
    if (out.length <= 1) return String(text || '').split(/\n{2,}/).map((p, i) => ({ key: '#' + i, label: '', text: [p] })).filter(u => u.text[0].trim());
    return out;
  },
  wordDiff(a, b) {
    const A = a.split(/(\s+)/), B = b.split(/(\s+)/);
    if (A.length * B.length > 4e6) return `<del>${esc(a)}</del><ins>${esc(b)}</ins>`;
    const n = A.length, m = B.length, dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    let i = 0, j = 0, html = '';
    while (i < n && j < m) {
      if (A[i] === B[j]) { html += esc(A[i]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { html += `<del>${esc(A[i])}</del>`; i++; }
      else { html += `<ins>${esc(B[j])}</ins>`; j++; }
    }
    while (i < n) html += `<del>${esc(A[i++])}</del>`;
    while (j < m) html += `<ins>${esc(B[j++])}</ins>`;
    return html;
  },
  compare(textA, textB) {
    const ua = ProRender.splitUnits(textA), ub = ProRender.splitUnits(textB);
    const keyed = ua.every(u => u.key && !u.key.startsWith('#'));
    const res = [];
    if (keyed) {
      const mb = new Map(ub.map(u => [u.key, u]));
      ua.forEach(u => {
        const v = mb.get(u.key);
        const ta = u.text.join('\n').trim();
        if (!v) res.push({ kind: 'removed', label: u.label, a: ta, b: '' });
        else { const tb = v.text.join('\n').trim(); res.push({ kind: Pro.norm(ta) === Pro.norm(tb) ? 'same' : 'changed', label: u.label, a: ta, b: tb }); mb.delete(u.key); }
      });
      mb.forEach(v => res.push({ kind: 'added', label: v.label, a: '', b: v.text.join('\n').trim() }));
    } else {
      const max = Math.max(ua.length, ub.length);
      for (let k = 0; k < max; k++) {
        const ta = ua[k] ? ua[k].text.join('\n').trim() : '', tb = ub[k] ? ub[k].text.join('\n').trim() : '';
        res.push({ kind: !ta ? 'added' : !tb ? 'removed' : Pro.norm(ta) === Pro.norm(tb) ? 'same' : 'changed', label: '', a: ta, b: tb });
      }
    }
    return res;
  },
  render_redline(panel) {
    const t = Pro.tool('redline');
    const docs = Pro.docsOf(Pro.enabledKbs().map(k => k.id)).slice(0, 500);
    const pick = (id) => `<div class="pro-row"><select id="${id}Doc"><option value="">${esc(Pro.L('تحميل من قاعدة المعرفة…', 'Load from knowledge base…'))}</option>${docs.map(e => `<option value="${esc(e.doc.id)}">${esc(Pro.docTitle(e.doc))}</option>`).join('')}</select><button class="ghost-btn" id="${id}File">${esc(Pro.L('من ملف', 'From file'))}</button></div>`;
    const box = Pro.mount(panel, t, `
      <div class="pro-two">
        <div class="pro-card-box"><div class="pro-sub">${esc(Pro.L('النسخة الأولى (الأصل)', 'Version A (original)'))}</div>${pick('rlA')}<textarea id="rlA" rows="10"></textarea></div>
        <div class="pro-card-box"><div class="pro-sub">${esc(Pro.L('النسخة الثانية (المعدّلة)', 'Version B (revised)'))}</div>${pick('rlB')}<textarea id="rlB" rows="10"></textarea></div>
      </div>
      <div class="pro-actions"><label class="pro-inline-check"><input type="checkbox" id="rlSame" /> ${esc(Pro.L('إظهار المواد غير المتغيرة', 'Show unchanged units'))}</label><button class="primary" id="rlRun">${esc(Pro.L('قارن', 'Compare'))}</button></div>
      <div id="rlOut"></div>`);
    const loadDoc = (side) => {
      const id = box.querySelector(`#${side}Doc`).value;
      const d = id && KB.get(id);
      if (d) box.querySelector('#' + side).value = Translator.sourceMarkdown(d);
    };
    ['rlA', 'rlB'].forEach(s => {
      box.querySelector(`#${s}Doc`).onchange = () => loadDoc(s);
      box.querySelector(`#${s}File`).onclick = async () => {
        const f = await window.daaix.pickFile('Documents', ['pdf', 'docx', 'txt', 'md']);
        if (!f) return;
        const r = await window.daaix.convertToMarkdown({ path: f.path, data: f.data });
        if (r && r.ok) box.querySelector('#' + s).value = r.markdown;
      };
    });
    box.querySelector('#rlRun').onclick = () => {
      const res = ProRender.compare(box.querySelector('#rlA').value, box.querySelector('#rlB').value);
      const count = (k) => res.filter(r => r.kind === k).length;
      const showSame = box.querySelector('#rlSame').checked;
      const out = box.querySelector('#rlOut');
      out.innerHTML = `<div class="pro-stats"><span class="pro-badge high">${esc(Pro.L('معدّلة', 'Changed'))}: ${count('changed')}</span><span class="pro-badge low">${esc(Pro.L('مضافة', 'Added'))}: ${count('added')}</span><span class="pro-badge medium">${esc(Pro.L('محذوفة', 'Removed'))}: ${count('removed')}</span><span class="pro-badge clear">${esc(Pro.L('دون تغيير', 'Unchanged'))}: ${count('same')}</span></div>` +
        res.filter(r => showSame || r.kind !== 'same').map(r => `<div class="pro-diff ${r.kind}"><div class="pro-diff-h">${esc(r.label || '')} <span class="pro-badge ${r.kind === 'changed' ? 'high' : r.kind === 'added' ? 'low' : r.kind === 'removed' ? 'medium' : 'clear'}">${esc({ changed: Pro.L('معدّلة', 'Changed'), added: Pro.L('مضافة', 'Added'), removed: Pro.L('محذوفة', 'Removed'), same: Pro.L('دون تغيير', 'Unchanged') }[r.kind])}</span></div>
          <div class="pro-diff-b">${r.kind === 'changed' ? ProRender.wordDiff(r.a, r.b) : r.kind === 'added' ? `<ins>${esc(r.b)}</ins>` : r.kind === 'removed' ? `<del>${esc(r.a)}</del>` : esc(r.a)}</div></div>`).join('') +
        `<div class="pro-actions"><button class="ghost-btn" id="rlAi">${esc(Pro.L('ملخص أثر التغييرات (ذكاء اصطناعي)', 'Impact summary (AI)'))}</button></div><div id="rlAiOut"></div>`;
      out.querySelector('#rlAi').onclick = async () => {
        const slot = out.querySelector('#rlAiOut');
        if (!Pro.aiReady()) { slot.innerHTML = Pro.noAi(); return; }
        const changes = res.filter(r => r.kind !== 'same').slice(0, 40).map((r, i) => `[${i + 1}] ${r.label || ''} (${r.kind})\nA: ${r.a.slice(0, 900)}\nB: ${r.b.slice(0, 900)}`).join('\n\n');
        slot.innerHTML = `<span class="hint">${esc(Pro.L('جارٍ التحليل…', 'Analysing…'))}</span>`;
        try {
          const md = await Pro.ai(Pro.L('أنت محامٍ يراجع تعديلات على وثيقة.', 'You are a lawyer reviewing changes to a document.'),
            Pro.L(`هذه التغييرات بين النسخة A والنسخة B:\n\n${changes}\n\nاكتب جدولًا: الرقم | التغيير باختصار | الأثر القانوني | لمصلحة أي طرف | توصية. ثم ملخصًا من ثلاثة أسطر. لا تفترض نصوصًا غير مذكورة.`,
              `These are the changes from version A to version B:\n\n${changes}\n\nWrite a table: no. | change in brief | legal effect | which party it favours | recommendation. Then a three-line summary. Do not assume text not shown.`), 3000);
          slot.innerHTML = ''; slot.appendChild(renderMarkdown(md));
        } catch (e) { slot.innerHTML = `<span class="pro-warn">${esc(Pro.L('تعذّر التحليل', 'Analysis failed'))}</span>`; }
      };
    };
  },

  /* ---------------- 9. batch contract review ---------------- */
  PLAYBOOK_DEFAULT: [
    ['القانون الواجب التطبيق', 'Governing law', 'القانون الواجب التطبيق|يخضع هذا العقد|تسري أحكام|governing law|governed by'],
    ['تسوية النزاعات', 'Dispute resolution', 'تحكيم|المحكمة المختصة|الجهة القضائية|تسوية النزاع|arbitration|jurisdiction|dispute'],
    ['السرية', 'Confidentiality', 'سرية|السرية|المعلومات السرية|confidential'],
    ['القوة القاهرة', 'Force majeure', 'القوة القاهرة|الظروف الطارئة|force majeure'],
    ['الإنهاء', 'Termination', 'إنهاء|فسخ|termination|terminate'],
    ['المسؤولية والتعويض', 'Liability & indemnity', 'التعويض|المسؤولية|حد المسؤولية|indemn|liability'],
    ['حماية البيانات', 'Data protection', 'البيانات الشخصية|حماية البيانات|personal data|data protection'],
    ['مدة العقد', 'Term', 'مدة العقد|يسري هذا العقد|term of this|commencement'],
    ['المقابل والسداد', 'Price & payment', 'المقابل|الثمن|السداد|الدفع|payment|fees|price'],
    ['الإخطارات', 'Notices', 'الإخطار|الإشعارات|المراسلات|notices'],
    ['التنازل', 'Assignment', 'التنازل|الحوالة|assign'],
    ['مكافحة الرشوة', 'Anti-bribery', 'الرشوة|الفساد|bribery|corruption']
  ],
  render_batchreview(panel) {
    const t = Pro.tool('batchreview');
    let playbook = Pro.get('proPlaybook', null) || ProRender.PLAYBOOK_DEFAULT.map(p => ({ ar: p[0], en: p[1], kw: p[2] }));
    const contracts = [];
    const box = Pro.mount(panel, t, `
      <div class="pro-two">
        <div class="pro-card-box"><div class="pro-sub">${esc(Pro.L('العقود', 'Contracts'))}</div>
          <div class="pro-actions pro-start"><button class="ghost-btn" id="brFile">${esc(Pro.L('إضافة ملف', 'Add file'))}</button><select id="brKb"><option value="">${esc(Pro.L('أو من قاعدة المعرفة…', 'or from the knowledge base…'))}</option>${Pro.docsOf(Pro.enabledKbs().map(k => k.id)).filter(e => e.doc.type === 'contract' || /عقد|contract|agreement/i.test(Pro.docTitle(e.doc))).map(e => `<option value="${esc(e.doc.id)}">${esc(Pro.docTitle(e.doc))}</option>`).join('')}</select></div>
          <div id="brList" class="pro-chips"></div></div>
        <div class="pro-card-box"><div class="pro-sub">${esc(Pro.L('دليل البنود (Playbook): البند = كلمات مفتاحية مفصولة بـ |', 'Clause playbook: clause = keywords separated by |'))}</div>
          <textarea id="brPb" rows="9" dir="auto"></textarea>
          <div class="pro-actions"><button class="ghost-btn" id="brPbReset">${esc(Pro.L('الافتراضي', 'Default'))}</button><button class="ghost-btn" id="brPbSave">${esc(Pro.L('حفظ الدليل', 'Save playbook'))}</button></div></div>
      </div>
      <div class="pro-actions"><button class="primary" id="brRun">${esc(Pro.L('مراجعة', 'Review'))}</button></div>
      <div id="brOut"></div>`);
    const pbText = () => playbook.map(p => `${Pro.L(p.ar, p.en)} = ${p.kw}`).join('\n');
    box.querySelector('#brPb').value = pbText();
    const readPb = () => box.querySelector('#brPb').value.split('\n').map(l => l.split('=')).filter(x => x.length >= 2 && x[0].trim()).map(x => ({ ar: x[0].trim(), en: x[0].trim(), kw: x.slice(1).join('=').trim() }));
    box.querySelector('#brPbSave').onclick = async () => { playbook = readPb(); await Pro.put('proPlaybook', playbook); App.toast(Pro.L('حُفظ', 'Saved')); };
    box.querySelector('#brPbReset').onclick = async () => { playbook = ProRender.PLAYBOOK_DEFAULT.map(p => ({ ar: p[0], en: p[1], kw: p[2] })); await Pro.put('proPlaybook', null); box.querySelector('#brPb').value = pbText(); };
    const renderList = () => {
      box.querySelector('#brList').innerHTML = contracts.map((c, i) => `<span class="pro-chip">${esc(c.name)} <button data-i="${i}">\u2715</button></span>`).join('') || `<span class="hint">\u2014</span>`;
      box.querySelectorAll('#brList button').forEach(b => { b.onclick = () => { contracts.splice(+b.dataset.i, 1); renderList(); }; });
    };
    renderList();
    box.querySelector('#brFile').onclick = async () => {
      const f = await window.daaix.pickFile('Contracts', ['pdf', 'docx', 'txt', 'md']);
      if (!f) return;
      const r = await window.daaix.convertToMarkdown({ path: f.path, data: f.data });
      if (r && r.ok) { contracts.push({ name: f.name, text: r.markdown }); renderList(); }
      else App.toast((r && r.error) || 'error');
    };
    box.querySelector('#brKb').onchange = (e) => {
      const d = e.target.value && KB.get(e.target.value);
      if (d) { contracts.push({ name: Pro.docTitle(d), text: Translator.sourceMarkdown(d) }); renderList(); }
      e.target.value = '';
    };
    box.querySelector('#brRun').onclick = () => {
      playbook = readPb();
      if (!contracts.length) { App.toast(Pro.L('أضف عقدًا واحدًا على الأقل', 'Add at least one contract')); return; }
      const results = contracts.map(c => {
        const txt = Pro.norm(c.text);
        return playbook.map(p => {
          const kws = p.kw.split('|').map(k => Pro.norm(k)).filter(Boolean);
          const hit = kws.find(k => txt.includes(k));
          let snip = '';
          if (hit) { const i = txt.indexOf(hit); snip = txt.slice(Math.max(0, i - 60), i + 90); }
          return { found: !!hit, snip };
        });
      });
      const out = box.querySelector('#brOut');
      out.innerHTML = `<div class="pro-scroll"><table class="pro-table pro-matrix"><tr><th>${esc(Pro.L('البند', 'Clause'))}</th>${contracts.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr>` +
        playbook.map((p, pi) => `<tr><td><b>${esc(Pro.L(p.ar, p.en))}</b></td>${results.map(r => `<td title="${esc(r[pi].snip)}" class="${r[pi].found ? 'pro-ok' : 'pro-miss'}">${r[pi].found ? '\u2713' : '\u2715'}</td>`).join('')}</tr>`).join('') +
        `<tr><td><b>${esc(Pro.L('البنود الناقصة', 'Missing clauses'))}</b></td>${results.map(r => `<td><b>${r.filter(x => !x.found).length}</b></td>`).join('')}</tr></table></div>
        <p class="hint">${esc(Pro.L('الفحص بالكلمات المفتاحية يكشف غياب البند لا جودته. للمراجعة المعمّقة استعمل مهارة «مراجعة عقد» في AI DaAIx.', 'Keyword checks show whether a clause is missing, not its quality. For an in-depth review use the “Contract review” skill in AI DaAIx.'))}</p>
        <div class="pro-actions"><button class="ghost-btn" id="brCsv">${esc(Pro.L('تصدير CSV', 'Export CSV'))}</button>${contracts.map((c, i) => `<button class="ghost-btn br-deep" data-i="${i}">${esc(Pro.L('مراجعة معمّقة: ', 'Deep review: ') + c.name.slice(0, 30))}</button>`).join('')}</div>`;
      out.querySelector('#brCsv').onclick = () => Pro.exportCsv('batch-contract-review.csv', ['clause'].concat(contracts.map(c => c.name)), playbook.map((p, pi) => [Pro.L(p.ar, p.en)].concat(results.map(r => r[pi].found ? 'yes' : 'missing'))));
      out.querySelectorAll('.br-deep').forEach(b => {
        b.onclick = () => {
          const c = contracts[+b.dataset.i];
          Agents.open('contracts');
          const sk = Agents.skillById('contract-review');
          if (sk) Agents.pickSkill(sk);
          const input = document.getElementById('agentInput');
          if (input) input.value = Pro.L('راجع هذا العقد:\n\n', 'Review this contract:\n\n') + c.text.slice(0, 30000);
        };
      });
    };
  },

  /* ---------------- 10. clause library ---------------- */
  CLAUSE_SEED: [
    { cat: 'governing', country: 'SA', title: 'القانون الواجب التطبيق', text: 'يخضع هذا العقد ويُفسَّر وفقًا للأنظمة المعمول بها في المملكة العربية السعودية.', alt: 'يخضع هذا العقد لأنظمة [الدولة]، دون الإخلال بالأحكام الآمرة في الدولة التي يُنفَّذ فيها.' },
    { cat: 'disputes', country: 'SA', title: 'تسوية النزاعات بالتحكيم', text: 'يُسوّى أي نزاع ينشأ عن هذا العقد أو يتعلق به وديًا خلال ثلاثين يومًا من إخطار أحد الطرفين الآخر كتابةً، فإن تعذّر ذلك أُحيل إلى التحكيم وفق قواعد المركز السعودي للتحكيم التجاري، ويكون مقره الرياض ولغته العربية.', alt: 'يختص بنظر أي نزاع ينشأ عن هذا العقد المحاكمُ المختصة في [المدينة].' },
    { cat: 'confidentiality', country: '', title: 'السرية', text: 'يلتزم كل طرف بالمحافظة على سرية المعلومات التي يطّلع عليها بسبب هذا العقد، وعدم إفشائها لأي طرف ثالث إلا بموافقة كتابية مسبقة من الطرف الآخر أو بموجب التزام نظامي، ويستمر هذا الالتزام مدة [سنتين] بعد انتهاء العقد.', alt: 'يستمر التزام السرية دون حد زمني بالنسبة للأسرار التجارية.' },
    { cat: 'force', country: '', title: 'القوة القاهرة', text: 'لا يُعد أي من الطرفين مخلًا بالتزاماته إذا تعذّر عليه تنفيذها بسبب قوة قاهرة خارجة عن إرادته، بشرط إخطار الطرف الآخر كتابةً خلال [سبعة] أيام من وقوعها، ويجوز لأي من الطرفين إنهاء العقد إذا استمرت أكثر من [تسعين] يومًا.', alt: 'تُستثنى من القوة القاهرة الالتزامات المالية المستحقة قبل وقوعها.' },
    { cat: 'termination', country: '', title: 'الإنهاء للإخلال', text: 'يحق لأي من الطرفين إنهاء هذا العقد بإخطار كتابي إذا أخلّ الطرف الآخر بأي من التزاماته الجوهرية ولم يُصحح الإخلال خلال [ثلاثين] يومًا من تاريخ إخطاره بذلك.', alt: 'يحق للطرف الأول إنهاء العقد لأي سبب بإخطار مدته [ستون] يومًا مع سداد المستحقات حتى تاريخ الإنهاء.' },
    { cat: 'liability', country: '', title: 'حد المسؤولية', text: 'لا تتجاوز المسؤولية الإجمالية لأي طرف بموجب هذا العقد قيمة المبالغ المدفوعة خلال [الاثني عشر] شهرًا السابقة للمطالبة، ولا يُسأل أي طرف عن الأضرار غير المباشرة أو فوات الكسب، وذلك فيما عدا الغش أو الخطأ الجسيم.', alt: 'لا يسري حد المسؤولية على الإخلال بالسرية أو بحماية البيانات.' },
    { cat: 'data', country: 'SA', title: 'حماية البيانات الشخصية', text: 'يلتزم الطرف الثاني بمعالجة البيانات الشخصية التي يتلقاها لأغراض تنفيذ هذا العقد فقط، ووفقًا للأنظمة المعمول بها في حماية البيانات الشخصية، وباتخاذ التدابير التقنية والتنظيمية اللازمة لحمايتها، وبإشعار الطرف الأول فورًا بأي حادثة تسرب.', alt: 'لا يجوز نقل البيانات الشخصية خارج المملكة إلا بموافقة كتابية مسبقة ووفق الضوابط النظامية.' },
    { cat: 'abc', country: '', title: 'مكافحة الرشوة والفساد', text: 'يقرّ كل طرف بأنه لم يقدّم ولن يقدّم أي رشوة أو منفعة غير مشروعة لأي شخص فيما يتعلق بهذا العقد، ويحق للطرف الآخر إنهاء العقد فورًا عند ثبوت الإخلال بذلك.', alt: '' }
  ],
  CLAUSE_CATS: { governing: ['القانون الواجب التطبيق', 'Governing law'], disputes: ['تسوية النزاعات', 'Disputes'], confidentiality: ['السرية', 'Confidentiality'], force: ['القوة القاهرة', 'Force majeure'], termination: ['الإنهاء', 'Termination'], liability: ['المسؤولية', 'Liability'], data: ['البيانات', 'Data'], abc: ['مكافحة الفساد', 'Anti-corruption'], payment: ['السداد', 'Payment'], other: ['أخرى', 'Other'] },
  render_clauses(panel) {
    const t = Pro.tool('clauses');
    if (!Pro.get('proClauses', null)) App.settings.proClauses = ProRender.CLAUSE_SEED.map(c => Object.assign({ id: Pro.uid() }, c));
    const cats = ProRender.CLAUSE_CATS;
    const box = Pro.mount(panel, t, `
      <div class="pro-toolbar"><input id="clQ" type="search" placeholder="${esc(Pro.L('بحث في البنود…', 'Search clauses…'))}" /><select id="clCat"><option value="">${esc(Pro.L('كل الفئات', 'All categories'))}</option>${Object.keys(cats).map(k => `<option value="${k}">${esc(Pro.L(cats[k][0], cats[k][1]))}</option>`).join('')}</select><button class="primary" id="clNew">${esc(Pro.L('بند جديد', 'New clause'))}</button></div>
      <div id="clForm" class="pro-card-box hidden"></div>
      <div id="clList"></div>`);
    const form = (c) => {
      const f = box.querySelector('#clForm');
      f.classList.remove('hidden');
      f.innerHTML = `<div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('العنوان', 'Title'))}</span><input id="cfT" value="${esc(c.title || '')}" /></label>
        <label class="pro-f pro-f-s"><span>${esc(Pro.L('الفئة', 'Category'))}</span><select id="cfC">${Object.keys(cats).map(k => `<option value="${k}" ${c.cat === k ? 'selected' : ''}>${esc(Pro.L(cats[k][0], cats[k][1]))}</option>`).join('')}</select></label>
        <label class="pro-f pro-f-s"><span>${esc(Pro.L('الدولة', 'Country'))}</span><input id="cfK" value="${esc(c.country || '')}" /></label></div>
        <label class="pro-f"><span>${esc(Pro.L('النص المعتمد', 'Approved text'))}</span><textarea id="cfX" rows="4">${esc(c.text || '')}</textarea></label>
        <label class="pro-f"><span>${esc(Pro.L('البديل التفاوضي', 'Negotiation fallback'))}</span><textarea id="cfA" rows="3">${esc(c.alt || '')}</textarea></label>
        <div class="pro-actions"><button class="ghost-btn" id="cfCancel">${esc(Pro.L('إلغاء', 'Cancel'))}</button><button class="primary" id="cfSave">${esc(Pro.L('حفظ', 'Save'))}</button></div>`;
      f.querySelector('#cfCancel').onclick = () => f.classList.add('hidden');
      f.querySelector('#cfSave').onclick = async () => {
        const all = Pro.get('proClauses', []);
        const rec = { id: c.id || Pro.uid(), title: f.querySelector('#cfT').value.trim(), cat: f.querySelector('#cfC').value, country: f.querySelector('#cfK').value.trim().toUpperCase(), text: f.querySelector('#cfX').value.trim(), alt: f.querySelector('#cfA').value.trim() };
        if (!rec.title || !rec.text) return;
        const i = all.findIndex(x => x.id === rec.id);
        if (i >= 0) all[i] = rec; else all.unshift(rec);
        await Pro.put('proClauses', all);
        f.classList.add('hidden');
        render();
      };
    };
    const render = () => {
      const q = Pro.norm(box.querySelector('#clQ').value), cat = box.querySelector('#clCat').value;
      const list = Pro.get('proClauses', []).filter(c => (!cat || c.cat === cat) && (!q || Pro.norm(c.title + ' ' + c.text + ' ' + c.alt).includes(q)));
      box.querySelector('#clList').innerHTML = list.map(c => `<div class="pro-clause" data-id="${c.id}"><div class="pro-clause-h"><b>${esc(c.title)}</b> <span class="cat-chip src">${esc(Pro.L((cats[c.cat] || cats.other)[0], (cats[c.cat] || cats.other)[1]))}</span>${c.country ? ` <span class="cat-chip">${esc(c.country)}</span>` : ''}
        <span class="pro-clause-act"><button class="ghost-btn cl-copy">${esc(Pro.L('نسخ', 'Copy'))}</button>${c.alt ? `<button class="ghost-btn cl-copy-alt">${esc(Pro.L('نسخ البديل', 'Copy fallback'))}</button>` : ''}<button class="ghost-btn cl-edit">\u270e</button><button class="danger cl-del">\u2715</button></span></div>
        <div class="pro-clause-t">${esc(c.text)}</div>${c.alt ? `<div class="pro-clause-alt"><span class="hint">${esc(Pro.L('البديل:', 'Fallback:'))}</span> ${esc(c.alt)}</div>` : ''}</div>`).join('') || `<p class="hint">\u2014</p>`;
      const find = (el) => Pro.get('proClauses', []).find(x => x.id === el.closest('.pro-clause').dataset.id);
      box.querySelectorAll('.cl-copy').forEach(b => { b.onclick = () => navigator.clipboard.writeText(find(b).text).then(() => App.toast(I18n.t('copied'))); });
      box.querySelectorAll('.cl-copy-alt').forEach(b => { b.onclick = () => navigator.clipboard.writeText(find(b).alt).then(() => App.toast(I18n.t('copied'))); });
      box.querySelectorAll('.cl-edit').forEach(b => { b.onclick = () => form(find(b)); });
      box.querySelectorAll('.cl-del').forEach(b => { b.onclick = async () => { await Pro.put('proClauses', Pro.get('proClauses', []).filter(x => x.id !== b.closest('.pro-clause').dataset.id)); render(); }; });
    };
    box.querySelector('#clQ').oninput = render;
    box.querySelector('#clCat').onchange = render;
    box.querySelector('#clNew').onclick = () => form({ cat: 'other' });
    render();
  },

  /* ---------------- 11. conflict check ---------------- */
  ROLES: { client: ['موكّل', 'Client'], opponent: ['خصم', 'Opponent'], related: ['طرف ذو صلة', 'Related party'] },
  render_conflicts(panel) {
    const t = Pro.tool('conflicts');
    const roles = ProRender.ROLES;
    const box = Pro.mount(panel, t, `
      <div class="pro-two">
        <div class="pro-card-box"><div class="pro-sub">${esc(Pro.L('فحص طرف جديد', 'Check a new party'))}</div>
          <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('الاسم', 'Name'))}</span><input id="cfName" /></label><label class="pro-f pro-f-s"><span>${esc(Pro.L('الصفة المقترحة', 'Proposed role'))}</span><select id="cfRole">${Object.keys(roles).map(r => `<option value="${r}">${esc(Pro.L(roles[r][0], roles[r][1]))}</option>`).join('')}</select></label></div>
          <div class="pro-actions"><button class="primary" id="cfCheck">${esc(Pro.L('فحص', 'Check'))}</button></div><div id="cfOut"></div></div>
        <div class="pro-card-box"><div class="pro-sub">${esc(Pro.L('سجل الأطراف', 'Parties register'))}</div>
          <div class="pro-row"><input id="cpName" placeholder="${esc(Pro.L('الاسم', 'Name'))}" /><select id="cpRole">${Object.keys(roles).map(r => `<option value="${r}">${esc(Pro.L(roles[r][0], roles[r][1]))}</option>`).join('')}</select><input id="cpMatter" placeholder="${esc(Pro.L('القضية / الملف', 'Matter'))}" /><button class="ghost-btn" id="cpAdd">${esc(Pro.L('إضافة', 'Add'))}</button></div>
          <details class="pro-details"><summary>${esc(Pro.L('استيراد قائمة (اسم, صفة, ملف في كل سطر)', 'Import a list (name, role, matter per line)'))}</summary><textarea id="cpBulk" rows="5" placeholder="Acme LLC, client, 2026-014"></textarea><button class="ghost-btn" id="cpImport">${esc(Pro.L('استيراد', 'Import'))}</button></details>
          <div id="cpList"></div></div>
      </div>`);
    const renderList = () => {
      const list = Pro.get('proParties', []);
      box.querySelector('#cpList').innerHTML = list.length ? `<table class="pro-table"><tr><th>${esc(Pro.L('الاسم', 'Name'))}</th><th>${esc(Pro.L('الصفة', 'Role'))}</th><th>${esc(Pro.L('الملف', 'Matter'))}</th><th></th></tr>` +
        list.slice(0, 500).map(p => `<tr data-id="${p.id}"><td>${esc(p.name)}</td><td>${esc(Pro.L((roles[p.role] || roles.related)[0], (roles[p.role] || roles.related)[1]))}</td><td>${esc(p.matter || '')}</td><td><button class="danger cp-del">\u2715</button></td></tr>`).join('') + '</table>' : `<p class="hint">\u2014</p>`;
      box.querySelectorAll('.cp-del').forEach(b => { b.onclick = async () => { await Pro.put('proParties', Pro.get('proParties', []).filter(x => x.id !== b.closest('tr').dataset.id)); renderList(); }; });
    };
    renderList();
    const roleOf = (s) => { const n = Pro.norm(s); return /client|موكل|عميل/.test(n) ? 'client' : /oppon|خصم|مدعى|مدعي/.test(n) ? 'opponent' : 'related'; };
    box.querySelector('#cpAdd').onclick = async () => {
      const name = box.querySelector('#cpName').value.trim();
      if (!name) return;
      const list = Pro.get('proParties', []);
      list.unshift({ id: Pro.uid(), name, role: box.querySelector('#cpRole').value, matter: box.querySelector('#cpMatter').value.trim(), at: Pro.today() });
      await Pro.put('proParties', list);
      box.querySelector('#cpName').value = ''; box.querySelector('#cpMatter').value = '';
      renderList();
    };
    box.querySelector('#cpImport').onclick = async () => {
      const list = Pro.get('proParties', []);
      box.querySelector('#cpBulk').value.split(/\r?\n/).map(l => l.split(/[,\u060C;]/).map(s => s.trim())).filter(x => x[0]).forEach(x => list.push({ id: Pro.uid(), name: x[0], role: roleOf(x[1] || ''), matter: x[2] || '', at: Pro.today() }));
      await Pro.put('proParties', list);
      box.querySelector('#cpBulk').value = '';
      renderList();
    };
    box.querySelector('#cfCheck').onclick = () => {
      const name = box.querySelector('#cfName').value.trim();
      if (!name) return;
      const role = box.querySelector('#cfRole').value;
      const hits = Pro.get('proParties', []).map(p => ({ p, s: Math.round(Pro.similarity(name, p.name) * 100) })).filter(x => x.s >= 70).sort((a, b) => b.s - a.s);
      const conflict = hits.some(h => (role === 'client' && h.p.role === 'opponent') || (role === 'opponent' && h.p.role === 'client'));
      box.querySelector('#cfOut').innerHTML = `<div class="pro-result"><span class="pro-badge ${conflict ? 'high' : hits.length ? 'medium' : 'low'}">${esc(conflict ? Pro.L('تعارض محتمل', 'Potential conflict') : hits.length ? Pro.L('أسماء مشابهة — راجعها', 'Similar names — review') : Pro.L('لا تعارض', 'No conflict'))}</span></div>` +
        (hits.length ? `<table class="pro-table"><tr><th>${esc(Pro.L('الاسم في السجل', 'Registered name'))}</th><th>${esc(Pro.L('الصفة', 'Role'))}</th><th>${esc(Pro.L('الملف', 'Matter'))}</th><th>%</th></tr>` + hits.slice(0, 20).map(h => `<tr><td>${esc(h.p.name)}</td><td>${esc(Pro.L(roles[h.p.role][0], roles[h.p.role][1]))}</td><td>${esc(h.p.matter || '')}</td><td>${h.s}</td></tr>`).join('') + '</table>' : '');
    };
  },

  /* ---------------- 12. market entry explorer ---------------- */
  render_marketentry(panel) {
    const t = Pro.tool('marketentry');
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('النشاط', 'Activity'))}</span><input id="meAct" placeholder="${esc(Pro.L('مثال: تجارة التجزئة، الاستشارات الهندسية، التقنية المالية', 'e.g. retail trade, engineering consulting, fintech'))}" /></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('جنسية المستثمر', 'Investor nationality'))}</span><input id="meNat" /></label></div>
        <div class="pro-sub">${esc(Pro.L('الدول (قواعد المعرفة) للمقارنة', 'Countries (knowledge bases) to compare'))}</div>
        <div class="pro-checklist pro-inline">${Pro.enabledKbs().map((k, i) => `<label><input type="checkbox" value="${esc(k.id)}" ${i < 3 ? 'checked' : ''} /> ${esc(Pro.kbName(k))}</label>`).join('')}</div>
        <div class="pro-actions"><button class="primary" id="meRun">${esc(Pro.L('استكشاف', 'Explore'))}</button></div>
      </div>
      <div id="meOut"></div>`);
    const TOPICS = [
      ['registration', Pro.L('التسجيل والترخيص', 'Registration & licensing'), 'ترخيص تسجيل الاستثمار الأجنبي سجل تجاري licence registration foreign investment'],
      ['ownership', Pro.L('الملكية والأنشطة المستثناة', 'Ownership & excluded activities'), 'نسبة تملك المستثمر الأجنبي الأنشطة المستثناة foreign ownership excluded activities'],
      ['authority', Pro.L('الجهة المختصة', 'Competent authority'), 'الوزارة الجهة المختصة الهيئة competent authority ministry'],
      ['labour', Pro.L('العمالة والتوطين', 'Workforce & localisation'), 'توطين نسبة السعوديين العمالة الأجنبية تأشيرات localisation workforce']
    ];
    box.querySelector('#meRun').onclick = async () => {
      const act = box.querySelector('#meAct').value.trim();
      const kbs = [...box.querySelectorAll('.pro-checklist input:checked')].map(i => i.value);
      if (!act || !kbs.length) { App.toast(Pro.L('اكتب النشاط واختر دولة', 'Enter an activity and pick a country')); return; }
      const grid = TOPICS.map(tp => ({ tp, cols: kbs.map(k => Pro.hits(act + ' ' + tp[2], 3, [k])) }));
      const out = box.querySelector('#meOut');
      out.innerHTML = `<div class="pro-scroll"><table class="pro-table pro-matrix pro-me"><tr><th></th>${kbs.map(k => `<th>${esc(Pro.kbName(KB.kbs.find(x => x.id === k)))}</th>`).join('')}</tr>` +
        grid.map(g => `<tr><td><b>${esc(g.tp[1])}</b></td>${g.cols.map(ps => `<td>${ps.length ? ps.map(p => `<div class="pro-me-cell">${Pro.citeHtml(p)}<div class="hint">${esc(p.text.slice(0, 180))}</div></div>`).join('') : `<span class="hint">${esc(Pro.L('لا يوجد نص في القاعدة', 'No text in the KB'))}</span>`}</td>`).join('')}</tr>`).join('') + '</table></div>' +
        `<div class="pro-actions"><button class="ghost-btn" id="meAi">${esc(Pro.L('ملخص مقارن مسنود (ذكاء اصطناعي)', 'Grounded comparative summary (AI)'))}</button></div><div id="meAiOut"></div>`;
      Pro.wireCites(out);
      out.querySelector('#meAi').onclick = async () => {
        const slot = out.querySelector('#meAiOut');
        if (!Pro.aiReady()) { slot.innerHTML = Pro.noAi(); return; }
        const ps = []; grid.forEach(g => g.cols.forEach((col, ci) => col.forEach(p => ps.push(Object.assign({}, p, { docTitle: Pro.kbName(KB.kbs.find(x => x.id === kbs[ci])) + ' / ' + p.docTitle })))));
        slot.innerHTML = `<span class="hint">${esc(Pro.L('جارٍ التحليل…', 'Analysing…'))}</span>`;
        try {
          const md = await Pro.ai(Pro.L('أنت مستشار استثمار أجنبي.', 'You are a foreign-investment adviser.') + ' ' + Pro.groundedRules(),
            Pro.L(`النشاط: ${act}\nجنسية المستثمر: ${box.querySelector('#meNat').value || '—'}\n\nالمقاطع:\n${Pro.passageBlock(ps)}\n\nاكتب جدول مقارنة بين الدول: التسجيل/الترخيص | الملكية | الجهة | ملاحظات، ثم توصية مختصرة. اكتب «لا يوجد نص» حيث لا يوجد.`,
              `Activity: ${act}\nInvestor nationality: ${box.querySelector('#meNat').value || '—'}\n\nPassages:\n${Pro.passageBlock(ps)}\n\nWrite a comparison table by country: registration/licensing | ownership | authority | notes, then a short recommendation. Write "no text" where there is none.`), 3000, ps);
          slot.innerHTML = ''; slot.appendChild(renderMarkdown(md));
        } catch (e) { slot.innerHTML = `<span class="pro-warn">${esc(Pro.L('تعذّر التحليل', 'Analysis failed'))}</span>`; }
      };
    };
  },

  /* ---------------- 13. treaty explorer ---------------- */
  render_treaties(panel) {
    const t = Pro.tool('treaties');
    const box = Pro.mount(panel, t, `
      <div class="pro-card-box">
        <div class="pro-row"><label class="pro-f"><span>${esc(Pro.L('الدولة الأولى', 'Country A'))}</span><input id="trA" placeholder="${esc(Pro.L('السعودية', 'Saudi Arabia'))}" /></label>
          <label class="pro-f"><span>${esc(Pro.L('الدولة الثانية', 'Country B'))}</span><input id="trB" placeholder="${esc(Pro.L('الإمارات', 'United Arab Emirates'))}" /></label>
          <label class="pro-f pro-f-s"><span>${esc(Pro.L('النوع', 'Type'))}</span><select id="trT"><option value="">${esc(Pro.L('الكل', 'All'))}</option><option value="invest">${esc(Pro.L('تشجيع وحماية الاستثمار', 'Investment'))}</option><option value="tax">${esc(Pro.L('منع الازدواج الضريبي', 'Double taxation'))}</option><option value="trade">${esc(Pro.L('تجارة وجمارك', 'Trade & customs'))}</option><option value="judicial">${esc(Pro.L('تعاون قضائي وتنفيذ أحكام', 'Judicial cooperation'))}</option></select></label></div>
        <div class="pro-actions"><button class="ghost-btn" id="trUnctad">${esc(Pro.L('فتح قاعدة UNCTAD لاتفاقيات الاستثمار', 'Open the UNCTAD investment agreements navigator'))}</button><button class="primary" id="trRun">${esc(Pro.L('بحث', 'Search'))}</button></div>
      </div><div id="trOut"></div>`);
    box.querySelector('#trUnctad').onclick = () => window.daaix.openExternal('https://investmentpolicy.unctad.org/international-investment-agreements/');
    const TYPE_KW = { invest: 'استثمار|investment', tax: 'ازدواج|ضريب|double tax|taxation', trade: 'تجار|جمارك|trade|customs', judicial: 'قضائي|تنفيذ الأحكام|judicial|enforcement' };
    box.querySelector('#trRun').onclick = () => {
      /* country names and their usual forms in legal texts */
      const ALIASES = [['سعود', 'المملكه', 'saudi', 'ksa'], ['امارات', 'الامارات العربيه المتحده', 'uae', 'emirates'], ['عمان', 'سلطنه عمان', 'oman'], ['مصر', 'جمهوريه مصر', 'egypt'], ['قطر', 'qatar'], ['كويت', 'kuwait'], ['بحرين', 'bahrain'], ['اردن', 'jordan']];
      const forms = (s) => { const n = Pro.norm(s); if (!n) return []; const row = ALIASES.find(r => r.some(x => n.includes(x) || x.includes(n.split(' ').pop()))); return row ? [n.split(' ').pop()].concat(row) : [n.split(' ').pop()]; };
      const a = box.querySelector('#trA').value.trim(), b = box.querySelector('#trB').value.trim();
      const fa = forms(a), fb = forms(b);
      const ty = box.querySelector('#trT').value;
      if (!a) return;
      const rows = Pro.docsOf(Pro.enabledKbs().map(k => k.id)).filter(({ doc, kbId }) => {
        const title = Pro.norm(Pro.docTitle(doc));
        const isTreaty = ['treaty', 'agreement'].includes(doc.type) || /اتفاقي|معاهد|بروتوكول|مذكره تفاهم|agreement|treaty|convention|protocol/.test(title);
        if (!isTreaty) return false;
        const kb = KB.kbs.find(k => k.id === kbId);
        const hay = title + ' ' + Pro.norm((doc.body || '').slice(0, 3000)) + ' ' + Pro.norm(kb ? (kb.name.ar || '') + ' ' + (kb.name.en || '') + ' ' + (kb.country || '') : '');
        if (!fa.some(f => hay.includes(f))) return false;
        if (fb.length && !fb.some(f => hay.includes(f))) return false;
        if (ty && !new RegExp(TYPE_KW[ty]).test(hay)) return false;
        return true;
      });
      const out = box.querySelector('#trOut');
      out.innerHTML = `<div class="pro-sub">${esc(Pro.L('الاتفاقيات في قاعدة المعرفة', 'Agreements in the knowledge base'))}: ${rows.length}</div>` + (rows.length ? rows.map(({ doc }) => `<div class="pro-item" data-id="${esc(doc.id)}"><div class="pro-item-main"><a href="#" class="pro-cite" data-doc="${esc(doc.id)}" data-art="">${esc(Pro.docTitle(doc))}</a><div class="hint">${esc(App.fmtDate ? App.fmtDate(doc.date || '') : doc.date || '')} \u00b7 ${esc(I18n.t('status_' + (doc.status || 'in_force')))}</div><div class="pro-impact"></div></div><div class="pro-item-act"><button class="ghost-btn tr-sum">${esc(Pro.L('ملخص الحمايات', 'Protections summary'))}</button></div></div>`).join('')
        : `<p class="hint">${esc(Pro.L('لا اتفاقيات مطابقة في القواعد المفعّلة. أضف قاعدة الاتفاقيات، أو استورد من UNCTAD أو من موصل API.', 'No matching agreements in the enabled bases. Add a treaties base, or import from UNCTAD or an API connector.'))}</p>`);
      Pro.wireCites(out);
      out.querySelectorAll('.tr-sum').forEach(btn => {
        btn.onclick = async () => {
          const doc = KB.get(btn.closest('.pro-item').dataset.id);
          const slot = btn.closest('.pro-item').querySelector('.pro-impact');
          if (!Pro.aiReady()) { slot.innerHTML = Pro.noAi(); return; }
          slot.innerHTML = `<span class="hint">${esc(Pro.L('جارٍ التحليل…', 'Analysing…'))}</span>`;
          try {
            const md = await Pro.ai(Pro.L('أنت خبير في الاتفاقيات الدولية.', 'You are an international agreements expert.') + ' ' + Pro.groundedRules(),
              Pro.L(`نص الاتفاقية:\n${Translator.sourceMarkdown(doc).slice(0, 24000)}\n\nلخّص: النطاق والأطراف · المعاملة الوطنية والدولة الأولى بالرعاية · المعاملة العادلة والمنصفة · نزع الملكية والتعويض · تحويل الأموال · تسوية النزاعات (بين المستثمر والدولة) · المدة والإنهاء. اذكر رقم المادة لكل بند، واكتب «لا يوجد» حيث لا يوجد.`,
                `Agreement text:\n${Translator.sourceMarkdown(doc).slice(0, 24000)}\n\nSummarise: scope and parties · national and MFN treatment · fair and equitable treatment · expropriation and compensation · transfers · investor-state dispute settlement · duration and termination. Give the article for each item and write "none" where absent.`), 3000, [{ docId: doc.id, docTitle: Pro.docTitle(doc), articleNum: '' }]);
            slot.innerHTML = ''; slot.appendChild(renderMarkdown(md));
          } catch (e) { slot.innerHTML = `<span class="pro-warn">${esc(Pro.L('تعذّر التحليل', 'Analysis failed'))}</span>`; }
        };
      });
    };
  },

  /* ---------------- 14. legal BI dashboard ---------------- */
  render_bi(panel) {
    const t = Pro.tool('bi');
    const obl = Pro.get('proObligations', []), risks = Pro.get('proRisks', []).filter(r => r.status !== 'closed');
    const dls = Pro.get('proDeadlines', []), sl = Pro.get('proSanctionsLog', []), td = Pro.get('proTpdd', []);
    const seen = new Set(Pro.get('proRadarSeen', []));
    const radar = ProRender.radarItems(Pro.get('proRadarProfile', {})).filter(i => !seen.has(i.id));
    const today = Pro.today(), in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), ago30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const by = (arr, f) => arr.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
    const oblBy = by(obl, o => o.status), riskBy = by(risks, r => ProRender.riskLevel(r.likelihood * r.impact));
    const due = dls.filter(d => d.end >= today && d.end <= in30).sort((a, b) => a.end.localeCompare(b.end));
    const overdueObl = obl.filter(o => o.due && o.due < today && o.status !== 'done' && o.status !== 'na');
    const recentScreens = sl.filter(s => s.at >= ago30);
    const bar = (label, n, total, cls) => `<div class="pro-bar-row"><span>${esc(label)}</span><span class="pro-bar"><span class="${cls || ''}" style="width:${total ? Math.round(n / total * 100) : 0}%"></span></span><b>${n}</b></div>`;
    const compliancePct = obl.filter(o => o.status !== 'na').length ? Math.round((oblBy.done || 0) / obl.filter(o => o.status !== 'na').length * 100) : 0;
    const card = (tool, title, big, sub, body) => `<div class="pro-kpi" data-tool="${tool}"><div class="pro-kpi-t">${esc(title)}</div><div class="pro-kpi-n">${big}</div><div class="hint">${sub}</div>${body || ''}</div>`;
    const box = Pro.mount(panel, t, `<div class="pro-kpis">
      ${card('obligations', Pro.L('نسبة الامتثال', 'Compliance rate'), compliancePct + '%', esc(`${oblBy.done || 0} / ${obl.filter(o => o.status !== 'na').length} ${Pro.L('التزام', 'obligations')}`),
        bar(ProRender.oblStatus('todo'), oblBy.todo || 0, obl.length, 'high') + bar(ProRender.oblStatus('progress'), oblBy.progress || 0, obl.length, 'medium') + bar(ProRender.oblStatus('done'), oblBy.done || 0, obl.length, 'low'))}
      ${card('riskmatrix', Pro.L('المخاطر المفتوحة', 'Open risks'), risks.length, esc(`${Pro.L('عالية', 'High')}: ${riskBy.high || 0}`),
        bar(Pro.L('عالية', 'High'), riskBy.high || 0, risks.length, 'high') + bar(Pro.L('متوسطة', 'Medium'), riskBy.medium || 0, risks.length, 'medium') + bar(Pro.L('منخفضة', 'Low'), riskBy.low || 0, risks.length, 'low'))}
      ${card('radar', Pro.L('تعديلات لم تُراجع', 'Unreviewed changes'), radar.length, esc(Pro.L('حسب ملف الجهة في الرادار', 'per the radar profile')), radar.slice(0, 3).map(r => `<div class="pro-mini">${esc(r.title)} <span class="hint">${esc(r.date)}</span></div>`).join(''))}
      ${card('deadlines', Pro.L('مواعيد خلال 30 يومًا', 'Deadlines in 30 days'), due.length, esc(`${Pro.L('التزامات متأخرة', 'Overdue obligations')}: ${overdueObl.length}`), due.slice(0, 3).map(d => `<div class="pro-mini">${esc(d.title || '\u2014')} <span class="hint">${esc(d.end)}</span></div>`).join(''))}
      ${card('sanctions', Pro.L('فحوص العقوبات (30 يومًا)', 'Screenings (30 days)'), recentScreens.length, esc(`${Pro.L('تطابق/محتمل', 'Match/possible')}: ${recentScreens.filter(s => s.level !== 'clear').length}`))}
      ${card('tpdd', Pro.L('أطراف ثالثة عالية المخاطر', 'High-risk third parties'), td.filter(x => x.level === 'high').length, esc(`${Pro.L('إجمالي الملفات', 'Total files')}: ${td.length}`))}
      ${card('hub', Pro.L('قواعد المعرفة', 'Knowledge bases'), KB.index.length, esc(`${Pro.enabledKbs().length} ${Pro.L('قاعدة مفعّلة', 'enabled bases')}`), Pro.enabledKbs().slice(0, 4).map(k => bar(Pro.kbName(k), (k.documents || []).length, KB.index.length)).join(''))}
    </div><p class="hint">${esc(Pro.L('اضغط أي بطاقة لفتح أداتها. الأرقام من سجلات الأدوات على هذا الجهاز.', 'Click a card to open its tool. Figures come from the tool records on this device.'))}</p>`);
    box.querySelectorAll('.pro-kpi').forEach(c => { c.onclick = () => App.navInTab({ kind: 'tools', toolId: c.dataset.tool }); });
  }
});

/* ---------------- registration into the Tools module ---------------- */
(function registerProTools() {
  const baseList = Tools.list.bind(Tools);
  Tools.list = function () {
    return baseList().concat(PRO_TOOLS.map(t => ({ id: t.id, icon: t.glyph, glyph: t.glyph, label: Pro.L(t.ar, t.en), cat: t.cat === 'hub' ? 'legal' : (t.cat === 'compliance' ? 'compliance' : 'legal'), desc: Pro.L(t.dar, t.den), pro: true, rail: t.id === 'hub' })));
  };
  PRO_TOOLS.forEach(t => { Tools['render_' + t.id] = function (panel) { return ProRender['render_' + t.id](panel); }; });
})();
