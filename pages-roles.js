// SUP（サプライヤ）と 管理（P&D運営）の画面、エージェント一覧
'use strict';

// ---------- SUP: ログイン中の取引先 ----------
function supRequests(sid) { return state.cases.filter(c => c.sentAt && c.selected.includes(sid)); }
function supCurrent() {
  if (ui.supId && supplier(ui.supId)) return ui.supId;
  const withReq = SUPPLIERS.find(s => supRequests(s.id).some(c => ((c.responses || {})[s.id] || {}).status !== '提出済')) || SUPPLIERS.find(s => supRequests(s.id).length);
  return (ui.supId = (withReq || SUPPLIERS[0]).id);
}
function supIdentity() {
  const cur = supCurrent();
  return `<label class="who"><span>ログイン中</span><select data-c="sup" aria-label="ログイン中の取引先">${SUPPLIERS.map(s => {
    const n = supRequests(s.id).length;
    return `<option value="${s.id}"${s.id === cur ? ' selected' : ''}>${esc(s.name)}${n ? `（依頼${n}件）` : ''}</option>`;
  }).join('')}</select></label>`;
}
function respFor(c, sid) {
  c.responses = c.responses || {};
  const r = c.responses[sid] || (c.responses[sid] = { status: '未回答' });
  if (!r.lines) Object.assign(r, { priceType: isMonthly(c) ? '月額' : '一括', months: isMonthly(c) ? 12 : '', lines: ['', '', ''], lead: '', support: '', warranty: '', pay: '', resp: [], notes: [], alt: '' });
  return r;
}
const remain = d => d ? Math.ceil((new Date(d) - new Date(today())) / 86400000) : null;

// 見積回答不備チェック（83）: 提出前に必須項目・金額・条件を確認
function supDefects(c, r) {
  const out = [];
  if (!respTotal(r)) out.push('見積明細の金額が未記入です');
  if (r.priceType === '月額' && !r.months) out.push('月額の場合は契約期間（月）を記入してください');
  if (!r.lead) out.push('納期（発注からの日数）が未記入です');
  if (!r.support) out.push('サポート対応時間が未記入です');
  if (!r.warranty) out.push('保証期間が未記入です');
  if (!r.pay) out.push('支払条件が未記入です');
  c.matrix.forEach((m, n) => {
    if (!r.resp[n]) out.push(`要件「${m.req}」の対応可否が未選択です`);
    else if (r.resp[n] !== '充足' && !r.notes[n]) out.push(`要件「${m.req}」が${r.resp[n]}です。補足を記入してください`);
  });
  if (c.matrix.some((m, n) => m.level === '必須' && r.resp[n] === '不充足') && !r.alt) out.push('必須要件を満たさない項目があります。代替提案の記入をおすすめします');
  return out;
}
// 自社対応可否判定支援（77）: 自社の対応力（取引先マスタ）と要件を照合
function supJudge(c, sid) {
  const s = supplier(sid);
  return c.matrix.map(m => {
    const caps = capsOfRow(m);
    if (m.req === '納期') { const l = remain(c.info.deadline); return l === null ? '要確認' : s.lead <= l ? '充足' : '不充足'; }
    if (!caps.length) return '要確認';
    return caps.some(id => s.caps.includes(id)) ? '充足' : '不充足';
  });
}
// 自社見積資料読取（79）・指定見積フォーマット転記（80）
function readQuoteDoc(text) {
  const t = toHalf(text), num = v => parseFloat(v.replace(/,/g, '')) * 1;
  const yenOf = re => { const m = t.match(re); return m ? num(m[1]) * ({ 万: 1e4, 千: 1e3 }[m[2]] || 1) : 0; };
  const out = {};
  out.priceType = /月額|月々|毎月/.test(t) ? '月額' : '一括';
  const total = yenOf(/(?:合計|総額|小計|月額)[^\d]{0,8}([\d,]+)\s*(万|千)?円?/) || yenOf(/([\d,]{4,})\s*(万|千)?円/);
  const extra = yenOf(/(?:設定|キッティング|初期|導入|搬入|設置)[^\n]*?([\d,]{3,})\s*(万|千)?円/);
  const care = yenOf(/(?:保守|サポート)[^\n]*?([\d,]{3,})\s*(万|千)?円/);
  if (total) out.lines = [Math.max(0, total - extra - care), extra, care];
  const months = t.match(/(\d+)\s*(?:か月|ヶ月|カ月)契約|契約期間[^\d]{0,4}(\d+)/); if (months) out.months = +(months[1] || months[2]);
  const lead = t.match(/(\d+)\s*(営業日|日|週間)/); if (lead) out.lead = +lead[1] * (lead[2] === '週間' ? 7 : 1);
  const w = t.match(/保証[^\d\n]{0,6}(\d+)\s*年|(\d+)\s*年保証/); if (w) out.warranty = `${w[1] || w[2]}年`;
  const pay = t.match(/月末締め?[^\s、。]*払い?|納品後\d+日以内|翌々?月末払い?/); if (pay) out.pay = pay[0];
  const sup = t.match(/サポート[^\n]*?(平日[^\s、。]*|24時間[^\s、。]*)/); if (sup) out.support = sup[1];
  return out;
}
const SAMPLE_QUOTE_DOC = `御見積書
件名：ノートPC 120台
本体（Core i5／16GB／SSD256GB）120台 15,480,000円
キッティング作業費 840,000円
保守（3年オンサイト）360,000円
合計金額 16,680,000円（税抜）
納期：受注後 18日
保証：3年保証
サポート：平日9〜18時
お支払：月末締め翌月末払い`;

function renderSupAnswer() {
  const sid = supCurrent(), reqs = supRequests(sid);
  const head = `<div class="page-head"><div><h1>見積回答</h1><p class="muted">バイヤーから届いた見積依頼に、指定の見積フォーマットで回答します。AIが依頼内容の読み解き、対応可否の判定、自社見積書からの転記、提出前の不備確認を支援します。</p></div></div>`;
  if (!reqs.length) return head + emptyState('見積回答', `${supplier(sid).name}あての見積依頼はまだありません。上部の「ログイン中」で別の取引先に切り替えるか、BUYでRFPを送付してください。`, '');
  const c = reqs.find(x => x.id === ui.supCase);
  if (!c) {
    return head + `<div class="card"><h2>届いている見積依頼（${reqs.length}件）</h2><div class="table-wrap"><table class="table"><thead><tr><th>案件</th><th>依頼元</th><th>カテゴリ</th><th>回答期限</th><th>状態</th><th></th></tr></thead><tbody>
      ${reqs.map(x => { const r = (x.responses || {})[sid] || { status: '未回答' }, d = remain(x.schedule && x.schedule.answer);
        return `<tr><td><b>${esc(x.title.replace('【サンプル】', ''))}</b></td><td>${esc(x.dept || '調達部門')}</td><td>${esc(x.info.category)}</td>
          <td>${esc(x.schedule ? x.schedule.answer : '—')} ${d !== null && r.status !== '提出済' ? `<span class="st ${d < 0 ? 'ng' : d <= 3 ? 'na' : 'off'}">${d < 0 ? `${-d}日超過` : `残り${d}日`}</span>` : ''}</td>
          <td><span class="st ${r.status === '提出済' ? 'ok' : r.status === '回答中' ? 'na' : 'off'}">${esc(r.status)}</span></td>
          <td class="right"><button class="btn small ${r.status === '提出済' ? 'ghost' : 'primary'}" data-a="open" data-v="${x.id}">${r.status === '提出済' ? '回答を見る' : '回答する'}</button></td></tr>`; }).join('')}
    </tbody></table></div></div>`;
  }
  const r = respFor(c, sid), locked = r.status === '提出済', dis = locked ? 'disabled' : '';
  const fmt = buildFormat(c), s = c.schedule || {}, must = c.matrix.filter(m => m.level === '必須').length, d = remain(s.answer);
  const judge = supJudge(c, sid), defects = supDefects(c, r);
  const asks = c.matrix.map((m, n) => r.resp[n] === '要確認' || (!r.resp[n] && judge[n] === '要確認') ? m : null).filter(Boolean);
  const sel = (n) => `<select data-f="resp:${n}" ${dis} aria-label="対応可否">${['', '充足', '不充足', '要確認'].map(v => `<option value="${v}"${(r.resp[n] || '') === v ? ' selected' : ''}>${v || '選択'}</option>`).join('')}</select>`;
  return head + `<div class="actions no-margin"><button class="btn ghost" data-a="list">← 依頼一覧へ</button>
      <span class="chip ${locked ? 'ok' : 'warn'}">${locked ? `提出済（${esc(r.submittedAt)}）` : r.status}</span>
      ${d !== null && !locked ? `<span class="st ${d < 0 ? 'ng' : d <= 3 ? 'na' : 'off'}">回答期限 ${esc(s.answer)}（${d < 0 ? `${-d}日超過` : `残り${d}日`}）</span>` : ''}</div>
    <div class="split">
      <div>
        <div class="card ai-panel"><h2><span class="ai">✦ AI</span> 依頼内容の要約</h2>
          <dl class="dl"><dt>依頼元</dt><dd>${esc(c.dept || '調達部門')}（${esc(c.owner || '担当者')}）</dd><dt>品目</dt><dd>${esc(c.info.item || c.title)}</dd><dt>数量</dt><dd>${esc(c.info.quantity || '—')}</dd>
            <dt>納入場所</dt><dd>${esc(c.info.place || '—')}</dd><dt>希望納期</dt><dd>${esc(c.info.deadline || '—')}</dd><dt>要件</dt><dd>必須${must}件・希望${c.matrix.length - must}件</dd>
            <dt>質問受付</dt><dd>${esc(s.qa || '—')}まで（チャット）</dd></dl>
          <details class="profile"><summary>見積依頼書（RFP）の全文</summary><pre class="doc-pre">${esc(c.rfp)}</pre></details></div>
        <div class="card"><h2><span class="ai">✦ AI</span> 自社見積書から転記</h2>
          <p class="muted small-text">自社の見積書の内容を貼り付けると、金額・納期・保証などを読み取って右の見積フォーマットに転記します。</p>
          <textarea id="quoteDoc" class="doc" rows="7" ${dis} placeholder="見積書の本文を貼り付け"></textarea>
          <div class="actions"><button class="btn ghost" data-a="sampledoc" ${dis}>サンプル見積書を入れる</button><span class="spacer"></span><button class="btn primary" data-a="readdoc" ${dis}>✦ 読み取って転記</button></div></div>
        <div class="card"><h2><span class="ai">✦ AI</span> 質疑事項</h2>
          ${asks.length ? `<p class="muted small-text">回答に必要な確認事項です。質問受付期限（${esc(s.qa || '—')}）までにチャットで質問できます。</p>
            <ul class="tight">${asks.map(m => `<li>「${esc(m.req)}」：${esc(m.cond)} について、具体的な条件を確認したい</li>`).join('')}</ul>
            <div class="actions"><span class="spacer"></span><button class="btn ghost" data-a="ask" ${dis}>チャットで質問する</button></div>` : '<p class="muted">現時点で確認が必要な事項はありません。</p>'}</div>
      </div>
      <div>
        <div class="card"><h2>見積フォーマット</h2>
          <div class="label">A. 見積明細（税抜）</div>
          <div class="grid2"><label>金額区分<select data-f="priceType" ${dis}>${['一括', '月額'].map(v => `<option${r.priceType === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
            <label>契約期間（月）<input type="number" data-f="months" value="${esc(r.months)}" ${dis} placeholder="月額の場合"></label></div>
          <div class="table-wrap"><table class="table"><thead><tr><th>項目</th><th>数量</th><th>金額（円）</th><th>備考</th></tr></thead><tbody>
            ${fmt.lines.map((l, n) => `<tr><td>${esc(l.name)}</td><td>${esc(l.qty)}</td><td><input type="number" data-f="line:${n}" value="${esc(r.lines[n])}" ${dis} aria-label="${esc(l.name)}の金額"></td><td class="small-text muted">${esc(l.note)}</td></tr>`).join('')}
            <tr class="total"><td colspan="2">合計${r.priceType === '月額' ? '（月額）' : ''}</td><td><b>${yen(respTotal(r))}</b></td><td class="small-text muted">${r.priceType === '月額' ? `契約期間の総額 ${yen(normalized(r))}` : ''}</td></tr>
          </tbody></table></div>
          <div class="label">B. 条件</div>
          <div class="grid2"><label>納期（発注からの日数）<input type="number" data-f="lead" value="${esc(r.lead)}" ${dis}></label>
            <label>サポート対応時間<input data-f="support" value="${esc(r.support)}" ${dis} placeholder="例：平日9〜18時"></label>
            <label>保証期間<input data-f="warranty" value="${esc(r.warranty)}" ${dis} placeholder="例：3年"></label>
            <label>支払条件<input data-f="pay" value="${esc(r.pay)}" ${dis} placeholder="例：月末締め翌月末払い"></label></div>
          <div class="card-head"><div class="label">C. 要件への回答</div>${locked ? '' : '<button class="btn small ghost" data-a="judge">✦ AIの判定を反映</button>'}</div>
          <div class="table-wrap"><table class="table req-answer"><thead><tr><th>要件</th><th>対応可否</th><th>補足</th><th>AI判定</th></tr></thead><tbody>
            ${c.matrix.map((m, n) => `<tr><td><b>${esc(m.req)}</b> <span class="chip ${m.level === '必須' ? 'must' : ''}">${m.level}</span><div class="small-text muted">${esc(m.cond)}</div></td>
              <td>${sel(n)}</td><td><input data-f="note:${n}" value="${esc(r.notes[n] || '')}" ${dis} aria-label="補足"></td>
              <td><span class="st ${{ 充足: 'ok', 不充足: 'ng', 要確認: 'na' }[judge[n]]}">${judge[n]}</span></td></tr>`).join('')}</tbody></table></div>
          <p class="muted small-text">AI判定は、自社の登録情報（取扱範囲・対応できること）と要件を照合した結果です。</p>
          <div class="card-head"><div class="label">D. 代替提案</div>${locked ? '' : '<button class="btn small ghost" data-a="alt">✦ 代替案を作成</button>'}</div>
          <textarea data-f="alt" rows="3" ${dis} placeholder="要件を満たせない項目について、代替の仕様・条件を提案できます">${esc(r.alt)}</textarea>
        </div>
        <div class="card ${defects.length ? '' : 'ai-panel'}"><h2><span class="ai">✦ AI</span> 提出前チェック</h2>
          ${defects.length ? `<ul class="tight">${defects.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>不備は見つかりませんでした。提出できます。</p>'}
          <div class="actions"><span class="spacer"></span>${locked ? '<button class="btn ghost" data-a="reopen">回答を修正する</button>' : '<button class="btn primary" data-a="submit">見積回答を提出</button>'}</div></div>
      </div>
    </div>`;
}

PAGES['sup-answer'] = {
  render: renderSupAnswer,
  click(a, v) {
    const sid = supCurrent(), c = supRequests(sid).find(x => x.id === ui.supCase);
    if (a === 'open') { ui.supCase = v; render(); return; }
    if (a === 'list') { ui.supCase = null; render(); return; }
    if (!c) return;
    const r = respFor(c, sid);
    if (a === 'sampledoc') { $('#quoteDoc').value = SAMPLE_QUOTE_DOC; }
    else if (a === 'readdoc') {
      const text = $('#quoteDoc').value;
      if (!text.trim()) { toast('見積書の本文を貼り付けてください'); return; }
      runBusy('見積回答エージェントが転記しています', ['自社見積資料読取エージェント：金額・条件を抽出', '指定見積フォーマット転記エージェント：見積フォーマットに転記'], () => {
        const got = readQuoteDoc(text);
        Object.assign(r, got); if (r.status === '未回答') r.status = '回答中';
        touch(c); render(); toast(`${Object.keys(got).length}項目を転記しました。内容を確認してください`);
      });
    }
    else if (a === 'judge') {
      const j = supJudge(c, sid);
      c.matrix.forEach((m, n) => { if (!r.resp[n]) r.resp[n] = j[n]; });
      if (r.status === '未回答') r.status = '回答中';
      touch(c); render(); toast('未選択の要件にAIの判定を反映しました');
    }
    else if (a === 'alt') {
      const ng = c.matrix.filter((m, n) => r.resp[n] === '不充足');
      r.alt = ng.length ? ng.map(m => `「${m.req}」は標準では対応できないため、協力会社との連携による対応、または同等の条件での代替をご提案します。`).join('\n') : '要件はすべて対応可能なため、代替提案はありません。';
      touch(c); render();
    }
    else if (a === 'ask') {
      const asks = c.matrix.filter((m, n) => r.resp[n] === '要確認' || (!r.resp[n] && supJudge(c, sid)[n] === '要確認'));
      const t = { id: c.id + ':' + sid, c, sid };
      threadMessages(t).push({ from: 'sup', name: supplier(sid).name, text: `見積回答にあたり確認させてください。\n${asks.map(m => `・「${m.req}」の具体的な条件を教えていただけますか？`).join('\n')}`, at: nowText() });
      saveChats(); ui.thread = t.id; state.page = 'sup-chat'; render(); toast('質問をチャットで送信しました');
    }
    else if (a === 'submit') {
      const defects = supDefects(c, r);
      if (defects.length && !confirm(`未記入・確認事項が${defects.length}件あります。このまま提出しますか？`)) return;
      r.status = '提出済'; r.submittedAt = today(); r.demo = false;
      const t = { id: c.id + ':' + sid, c, sid };
      threadMessages(t).push({ from: 'sup', name: supplier(sid).name, text: '見積回答を提出しました。ご確認をお願いいたします。', at: nowText() });
      saveChats(); touch(c); render(); toast('見積回答を提出しました。BUYの比較表に取り込めます');
    }
    else if (a === 'reopen') { r.status = '回答中'; touch(c); render(); }
  },
  input(f, val) {
    const sid = supCurrent(), c = supRequests(sid).find(x => x.id === ui.supCase);
    if (!c) return;
    const r = respFor(c, sid), [k, n] = f.split(':');
    if (k === 'line') r.lines[+n] = val === '' ? '' : +val;
    else if (k === 'note') r.notes[+n] = val;
    else if (k === 'resp') r.resp[+n] = val;
    else r[k] = k === 'lead' || k === 'months' ? (val === '' ? '' : +val) : val;
    if (r.status === '未回答') r.status = '回答中';
    touch(c);
  },
  // 選択・金額の変更は合計や判定に関わるので画面を更新する
  change() {},
};
document.addEventListener('change', e => {
  if (state.page === 'sup-answer' && e.target.dataset.f && /^(resp|line|priceType|months)/.test(e.target.dataset.f)) render();
});

// ---------- SUP: 回答案件進捗（84〜86） ----------
function renderSupProgress() {
  const sid = supCurrent(), reqs = supRequests(sid);
  const head = `<div class="page-head"><div><h1>回答案件進捗</h1><p class="muted">回答中の案件の期限・残作業を一覧にし、AIが優先順位と遅延のおそれを示します。</p></div></div>`;
  if (!reqs.length) return head + emptyState('回答案件進捗', `${supplier(sid).name}あての見積依頼はまだありません。`, '');
  const rows = reqs.map(c => {
    const r = (c.responses || {})[sid] || { status: '未回答' }, d = remain(c.schedule && c.schedule.answer);
    const todo = r.status === '提出済' ? [] : r.lines ? supDefects(c, r) : ['見積フォーマットが未記入です'];
    const pri = r.status === '提出済' ? 9 : d === null ? 5 : d < 0 ? 0 : d <= 3 ? 1 : todo.length > 3 ? 2 : 3;
    return { c, r, d, todo, pri };
  }).sort((a, b) => a.pri - b.pri);
  const label = p => p === 9 ? ['完了', 'ok'] : p <= 1 ? ['高', 'ng'] : p <= 2 ? ['中', 'na'] : ['低', 'off'];
  const risk = rows.filter(x => x.r.status !== '提出済' && x.d !== null && x.d <= 3);
  return head + `<div class="kpi-row">
      <div class="card kpi"><span>依頼件数</span><b>${rows.length}件</b><small>${esc(supplier(sid).name)}</small></div>
      <div class="card kpi"><span>提出済</span><b>${rows.filter(x => x.r.status === '提出済').length}件</b><small>回答中 ${rows.filter(x => x.r.status === '回答中').length}件</small></div>
      <div class="card kpi ${risk.length ? 'tone-ng' : ''}"><span>遅延のおそれ</span><b>${risk.length}件</b><small>期限まで3日以内・超過</small></div>
      <div class="card kpi"><span>残作業</span><b>${rows.reduce((a, x) => a + x.todo.length, 0)}件</b><small>未記入・確認事項</small></div>
    </div>
    <div class="card"><h2><span class="ai">✦ AI</span> 回答の優先順位</h2><div class="table-wrap"><table class="table"><thead><tr><th>優先度</th><th>案件</th><th>回答期限</th><th>状態</th><th>残っている対応事項</th><th></th></tr></thead><tbody>
      ${rows.map(x => { const [l, cls] = label(x.pri); return `<tr><td><span class="st ${cls}">${l}</span></td><td><b>${esc(x.c.title.replace('【サンプル】', ''))}</b><div class="small-text muted">${esc(x.c.dept || '')}</div></td>
        <td>${esc(x.c.schedule ? x.c.schedule.answer : '—')}${x.d !== null && x.r.status !== '提出済' ? `<div class="small-text ${x.d < 0 ? 'neg' : 'muted'}">${x.d < 0 ? `${-x.d}日超過` : `残り${x.d}日`}</div>` : ''}</td>
        <td><span class="chip">${esc(x.r.status)}</span></td>
        <td class="small-text">${x.todo.length ? `<ul class="tight">${x.todo.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join('')}${x.todo.length > 3 ? `<li>ほか${x.todo.length - 3}件</li>` : ''}</ul>` : '—'}</td>
        <td class="right"><button class="btn small ghost" data-a="openans" data-v="${x.c.id}">開く</button></td></tr>`; }).join('')}
    </tbody></table></div></div>`;
}
PAGES['sup-progress'] = { render: renderSupProgress, click(a, v) { if (a === 'openans') { ui.supCase = v; state.page = 'sup-answer'; render(); } } };

// ---------- SUP: Past event（90〜92）・レポート出力（93〜96） ----------
const BUYERS = ['株式会社サンプル商事', '架空工業株式会社', 'デモ物産株式会社', 'テスト電機株式会社', '仮名ホールディングス'];
function supHistory(sid) {
  const s = supplier(sid), out = [];
  for (let i = 0; i < 10; i++) {
    const h = k => hash(sid + i + k), win = h('w') < 0.25 + s.rating / 10;
    out.push({ date: addDays(today(), -Math.round(20 + i * 27 + h('d') * 10)), buyer: BUYERS[Math.floor(h('b') * BUYERS.length)], cat: [...s.cats, ...s.sub][Math.floor(h('c') * (s.cats.length + s.sub.length))],
      amount: Math.round((1 + h('a') * 30) * 100) * 10000, win, reason: win ? '' : ['価格', '納期', '要件の未充足', '提案内容'][Math.floor(h('r') * 4)], gap: win ? 0 : Math.round((2 + h('g') * 12) * 10) / 10, days: Math.round(2 + h('t') * 6) });
  }
  // このツールで提出した回答も加える
  supRequests(sid).forEach(c => { const r = c.responses[sid]; if (r && r.status === '提出済') out.unshift({ date: r.submittedAt, buyer: c.dept || '調達部門', cat: c.info.category, amount: normalized(r), win: null, reason: '', gap: 0, days: Math.max(1, Math.round((new Date(r.submittedAt) - new Date(c.sentAt)) / 86400000)), current: c.title }); });
  return out;
}
function renderSupPast() {
  const sid = supCurrent(), hist = supHistory(sid), q = (ui.supPastQ || '').trim();
  const list = q ? hist.filter(x => (x.buyer + x.cat + (x.current || '')).includes(q)) : hist;
  const decided = hist.filter(x => x.win !== null), win = decided.filter(x => x.win).length;
  const reasons = {}; decided.filter(x => !x.win).forEach(x => { reasons[x.reason] = (reasons[x.reason] || 0) + 1; });
  const top = Object.entries(reasons).sort((a, b) => b[1] - a[1]);
  const priceLoss = decided.filter(x => x.reason === '価格');
  return `<div class="page-head"><div><h1>Past event</h1><p class="muted">自社が回答した過去案件を検索し、受注・失注の傾向を分析します。過去分の履歴はダミーです。</p></div></div>
    <div class="card"><div class="searchbar"><input data-f="q" value="${esc(q)}" placeholder="依頼元・カテゴリで絞り込み" aria-label="絞り込み"></div></div>
    <div class="split even">
      <div class="card"><h2>過去の回答案件（${list.length}件）</h2><div class="table-wrap"><table class="table"><thead><tr><th>回答日</th><th>依頼元</th><th>カテゴリ</th><th class="right">提示額</th><th>結果</th></tr></thead><tbody>
        ${list.map(x => `<tr><td>${esc(x.date)}</td><td>${esc(x.current ? `${x.buyer}（${x.current.replace('【サンプル】', '')}）` : x.buyer)}</td><td>${esc(x.cat)}</td><td class="right">${yen(x.amount)}</td>
          <td>${x.win === null ? '<span class="st off">選定中</span>' : x.win ? '<span class="st ok">受注</span>' : `<span class="st ng">失注</span> <span class="small-text muted">${esc(x.reason)}</span>`}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card ai-panel"><h2><span class="ai">✦ AI</span> 受注・失注の要因分析</h2>
        <p>結果が出た${decided.length}件のうち受注は${win}件（受注率 ${decided.length ? Math.round(win / decided.length * 100) : 0}%）です。</p>
        <div class="label">失注の理由</div><ul class="tight">${top.map(([k, v]) => `<li>${esc(k)}：${v}件</li>`).join('') || '<li>失注はありません</li>'}</ul>
        ${priceLoss.length ? `<p class="small-text">価格による失注では、受注先との差が平均${(priceLoss.reduce((a, x) => a + x.gap, 0) / priceLoss.length).toFixed(1)}%でした。付帯作業の単価を見直す余地があります。</p>` : ''}
        <div class="label">過去の提示条件</div><p class="small-text">平均回答日数 ${(hist.reduce((a, x) => a + x.days, 0) / hist.length).toFixed(1)}日。回答が早い案件ほど受注率が高い傾向があります（ダミーデータでの傾向）。</p>
      </div>
    </div>`;
}
PAGES['sup-past'] = { render: renderSupPast, input(f, val) { ui.supPastQ = val; clearTimeout(ui.supPastT); ui.supPastT = setTimeout(() => { render(); const el = document.querySelector('[data-f="q"]'); if (el) { el.focus(); el.setSelectionRange(val.length, val.length); } }, 300); } };

function renderSupReport() {
  const sid = supCurrent(), hist = supHistory(sid), decided = hist.filter(x => x.win !== null), win = decided.filter(x => x.win);
  const months = monthLabels(), counts = months.map((m, i) => hist.filter(x => { const d = new Date(x.date); const t = new Date(); t.setMonth(t.getMonth() - (5 - i)); return d.getMonth() === t.getMonth() && d.getFullYear() === t.getFullYear(); }).length);
  const rate = decided.length ? Math.round(win.length / decided.length * 100) : 0;
  const tips = [];
  if (rate < 50) tips.push('受注率が50%を下回っています。失注理由の多い項目（Past event参照）を重点的に改善しましょう。');
  tips.push('回答期限の3日前までの提出を目標にすると、質疑への対応時間を確保できます。');
  if (supplier(sid).caps.length < 5) tips.push('対応できること（認証・サービス）の登録を増やすと、依頼先として提案されやすくなります。');
  return `<div class="page-head"><div><h1>レポート出力</h1><p class="muted">見積回答と受注の実績をまとめます。過去分はダミーです。</p></div>
      <div class="actions no-print"><button class="btn primary" data-a="csv">CSV出力</button></div></div>
    <div class="kpi-row">
      <div class="card kpi"><span>見積回答件数</span><b>${hist.length}件</b><small>直近約1年</small></div>
      <div class="card kpi"><span>受注率</span><b>${rate}%</b><small>受注 ${win.length}件／結果確定 ${decided.length}件</small></div>
      <div class="card kpi"><span>受注金額</span><b>${yen(win.reduce((a, x) => a + x.amount, 0))}</b><small>合計</small></div>
      <div class="card kpi"><span>平均回答日数</span><b>${(hist.reduce((a, x) => a + x.days, 0) / hist.length).toFixed(1)}日</b><small>依頼から提出まで</small></div>
    </div>
    <div class="split even"><div class="card"><h2>月別の見積回答件数</h2>${barChart(months, counts, '件', '月別の見積回答件数の棒グラフ')}</div>
      <div class="card ai-panel"><h2><span class="ai">✦ AI</span> 営業活動の改善提案</h2><ul class="tight">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div></div>`;
}
PAGES['sup-report'] = {
  render: renderSupReport,
  click(a) {
    if (a !== 'csv') return;
    const sid = supCurrent(), q = v => `"${String(v).replace(/"/g, '""')}"`;
    const rows = [['回答日', '依頼元', 'カテゴリ', '提示額', '結果', '失注理由'], ...supHistory(sid).map(x => [x.date, x.buyer, x.cat, x.amount, x.win === null ? '選定中' : x.win ? '受注' : '失注', x.reason])];
    download(`見積回答実績_${supplier(sid).name}.csv`, '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv');
  },
};

// ---------- 管理: 共通 ----------
const ADMIN_KEY = 'pd-ai-sourcing-admin-v1';
let adminData = {};
try { adminData = JSON.parse(localStorage.getItem(ADMIN_KEY)) || {}; } catch (e) { adminData = {}; }
adminData.agree = adminData.agree || { s01: true, s02: true, s03: true, s05: true, s08: true, s10: true, s12: true, s14: true };
const saveAdmin = () => { try { localStorage.setItem(ADMIN_KEY, JSON.stringify(adminData)); } catch (e) { /* 継続 */ } };

// ---------- 管理: 要対応一覧（97〜101） ----------
function adminTodos() {
  const out = [];
  const add = (pri, c, kind, text, action, page, human) => out.push({ pri, c, kind, text, action, page, human });
  for (const c of state.cases) {
    const s = c.schedule, resp = c.responses || {};
    if (c.sentAt && s) {
      const wait = c.selected.filter(id => !resp[id] || resp[id].status !== '提出済');
      if (wait.length && today() > s.answer) add(1, c, 'サプライヤ対応漏れ', `${wait.map(id => supplier(id).name).join('、')}が回答期限（${s.answer}）を過ぎて未回答`, 'サプライヤへ催促し、期限延長の要否をバイヤーと調整する', 'chat-sup', false);
      else if (wait.length && remain(s.answer) <= 2) add(2, c, 'サプライヤ対応漏れ', `回答期限（${s.answer}）が近く、${wait.length}社が未回答`, '期限前にリマインドを送る', 'chat-sup', false);
    }
    // チャットの未回答: 質問のあと、相手側からの返信がないもの
    for (const sid of c.sentAt ? c.selected : []) {
      const ms = threadMessages({ id: c.id + ':' + sid, c, sid });
      ms.forEach((m, i) => {
        if (!isQuestion(m.text) || ms.slice(i + 1).some(x => x.from !== m.from)) return;
        add(2, c, m.from === 'sup' ? 'バイヤー対応漏れ' : 'サプライヤ対応漏れ', `${supplier(sid).name}とのチャットで、${m.from === 'sup' ? 'サプライヤからの質問' : 'バイヤーからの質問'}に未回答（${m.at}）`, '回答案作成エージェントの案を使って回答するよう担当者に連絡する', m.from === 'sup' ? 'chat-sup' : 'sup-chat', false);
      });
    }
    // プロセスチェックの「注意」
    const warns = processChecks(c).filter(x => x.status === '注意' && !/回答期限/.test(x.label));
    if (warns.length) add(warns.some(x => /期限|遅延/.test(x.label + x.finding)) ? 1 : 2, c, '手順の不備', warns.map(x => x.label).join('、') + 'に注意事項がある（' + warns[0].finding + '）', 'プロセスチェックの指摘内容を担当者に確認する', 'process', false);
    if (c.quotes) {
      const st = quoteStats(c, c.quotes.adopt);
      if (st.mustNg) add(1, c, '案件異常', `採用予定先が必須要件を${st.mustNg}件満たしていない`, '要件の扱いをバイヤーと確認する（自動では判断できない）', 'compare', true);
      if (Object.values(c.quotes.items).some(x => x.amount !== x.orig)) add(2, c, '案件異常', '比較表の金額が見積回答の原本と一致しない', '修正の経緯をバイヤーに確認する', 'compare', true);
      if (Object.values(c.legal || {}).includes('要対応')) add(1, c, '案件異常', '法令チェックに「要対応」の項目がある', '法務部門の確認を依頼する', 'legal', true);
    }
    if (!c.sentAt && c.info && remain(c.updated) !== null && remain(c.updated) < -14) add(3, c, '案件停滞', `${-remain(c.updated)}日間更新がない`, '担当者に進捗を確認する', 'rfp', false);
  }
  return out.sort((a, b) => a.pri - b.pri);
}
function renderAdmTodo() {
  const list = adminTodos(), pri = { 1: ['高', 'ng'], 2: ['中', 'na'], 3: ['低', 'off'] };
  return `<div class="page-head"><div><h1>要対応一覧</h1><p class="muted">全案件から、不備・異常・対応漏れ・期限超過をAIが抽出し、影響度と期限から対応順を提案します。</p></div></div>
    <div class="kpi-row">
      <div class="card kpi tone-ng"><span>優先度 高</span><b>${list.filter(x => x.pri === 1).length}件</b><small>すぐに対応</small></div>
      <div class="card kpi tone-na"><span>優先度 中</span><b>${list.filter(x => x.pri === 2).length}件</b><small>今週中に対応</small></div>
      <div class="card kpi"><span>人の判断が必要</span><b>${list.filter(x => x.human).length}件</b><small>自動では解決できない</small></div>
      <div class="card kpi"><span>対象案件</span><b>${new Set(list.map(x => x.c.id)).size}件</b><small>全${state.cases.length}件中</small></div>
    </div>
    <div class="card"><h2><span class="ai">✦ AI</span> 対応が必要な事項</h2>
      ${list.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>優先度</th><th>種類</th><th>案件</th><th>内容</th><th>対応方法の提案</th><th></th></tr></thead><tbody>
        ${list.map(x => `<tr><td><span class="st ${pri[x.pri][1]}">${pri[x.pri][0]}</span></td><td>${esc(x.kind)}${x.human ? '<div><span class="chip warn">要人的介入</span></div>' : ''}</td>
          <td>${esc(x.c.title)}</td><td class="small-text">${esc(x.text)}</td><td class="small-text">${esc(x.action)}</td>
          <td class="right"><button class="btn small ghost" data-a="go" data-v="${x.page}:${x.c.id}">確認</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">対応が必要な事項はありません。</div>'}
      <p class="muted small-text">「確認」を押すと、該当する役割（BUY／SUP）の画面に切り替わります。</p></div>`;
}
PAGES['adm-todo'] = { render: renderAdmTodo };

// ---------- 管理: 案件管理（102〜105） ----------
function renderAdmCases() {
  const rows = state.cases.map(c => {
    const sum = checkSummary(c), s = c.schedule;
    let forecast = ['—', 'off'];
    if (s) {
      const late = (today() > s.answer && c.selected.some(id => !(c.responses || {})[id] || c.responses[id].status !== '提出済')) || (today() > s.approve && !(c.ringi && c.ringi.doc));
      forecast = late ? [`遅延のおそれ（予定 ${s.order}）`, 'ng'] : [`予定どおり（発注 ${s.order}）`, 'ok'];
    } else if (c.info) forecast = ['スケジュール未設定', 'na'];
    const saving = c.quotes ? c.quotes.base - c.quotes.items[c.quotes.adopt].amount : null;
    return { c, sum, forecast, saving };
  });
  const totalSave = rows.reduce((a, r) => a + Math.max(0, r.saving || 0), 0);
  return `<div class="page-head"><div><h1>案件管理</h1><p class="muted">全案件の進行状況・停滞・完了見込み・削減効果を確認します。</p></div></div>
    <div class="kpi-row">
      <div class="card kpi"><span>案件数</span><b>${rows.length}件</b><small>見積回答待ち ${rows.filter(r => r.c.sentAt && !r.c.quotes).length}件</small></div>
      <div class="card kpi ${rows.some(r => r.forecast[1] === 'ng') ? 'tone-ng' : ''}"><span>遅延のおそれ</span><b>${rows.filter(r => r.forecast[1] === 'ng').length}件</b><small>スケジュールと照合</small></div>
      <div class="card kpi"><span>平均 手順実施率</span><b>${rows.length ? Math.round(rows.reduce((a, r) => a + r.sum.rate, 0) / rows.length) : 0}%</b><small>プロセスチェックより</small></div>
      <div class="card kpi"><span>削減効果（見込み）</span><b>${yen(totalSave)}</b><small>比較表作成済の案件</small></div>
    </div>
    <div class="card"><h2><span class="ai">✦ AI</span> 案件の進行状況</h2><div class="table-wrap"><table class="table"><thead><tr><th>案件</th><th>依頼部門</th><th>進行状況</th><th style="width:16%">手順実施率</th><th>完了見込み</th><th class="right">削減効果</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.c.title)}</b></td><td>${esc(r.c.dept || '—')}</td><td><span class="chip">${esc(stageOf(r.c))}</span></td>
        <td><div class="rate"><div class="bar big"><i style="width:${r.sum.rate}%"></i></div><b>${r.sum.rate}%</b></div></td>
        <td><span class="st ${r.forecast[1]}">${esc(r.forecast[0])}</span></td>
        <td class="right">${r.saving === null ? '—' : `<span class="${r.saving < 0 ? 'neg' : ''}">${yen(r.saving)}</span>`}</td></tr>`).join('')}</tbody></table></div></div>`;
}
PAGES['adm-cases'] = { render: renderAdmCases };

// ---------- 管理: 課金・請求管理（106〜108） ----------
// 課金ルールは未確定のため仮置き: BUY＝削減額の10%（成功報酬）、SUP＝受注額の2%（課金規約への同意が前提）
const FEE = { buy: 0.10, sup: 0.02 };
function billingRows() {
  const out = [];
  state.cases.filter(c => c.quotes && c.ringi && c.ringi.doc).forEach(c => {
    const a = c.quotes.items[c.quotes.adopt], save = c.quotes.base - a.amount, sid = c.quotes.adopt;
    out.push({ c, to: c.dept ? `自社（${c.dept}）` : '自社', kind: 'BUY 成功報酬', basis: `削減額 ${yen(save)} × ${FEE.buy * 100}%`, amount: Math.max(0, Math.round(save * FEE.buy)), flag: save <= 0 ? '削減額がマイナスのため0円（契約条件の確認が必要）' : '' });
    out.push({ c, to: supplier(sid).name, kind: 'SUP 受注手数料', basis: `受注額 ${yen(a.amount)} × ${FEE.sup * 100}%`, amount: Math.round(a.amount * FEE.sup), flag: adminData.agree[sid] ? '' : '課金規約に未同意のため請求できません', sid });
  });
  return out;
}
function renderAdmBilling() {
  const rows = billingRows(), ng = rows.filter(r => r.flag);
  return `<div class="page-head"><div><h1>課金・請求管理</h1><p class="muted">取引実績と課金規約を照合して課金対象を確認し、請求内容の異常を抽出します。</p></div></div>
    <div class="notice">課金の仕組み（成功報酬・SUP課金・利用規約の流れ）は検討中です（1118議事）。ここでは仮に、BUYは削減額の${FEE.buy * 100}%、SUPは受注額の${FEE.sup * 100}%としています。</div>
    <div class="kpi-row">
      <div class="card kpi"><span>課金対象</span><b>${rows.length}件</b><small>稟議作成済の案件から</small></div>
      <div class="card kpi"><span>請求予定額</span><b>${yen(rows.filter(r => !r.flag || r.amount === 0).reduce((a, r) => a + r.amount, 0))}</b><small>異常のないもの</small></div>
      <div class="card kpi ${ng.length ? 'tone-ng' : ''}"><span>要確認</span><b>${ng.length}件</b><small>請求内容の異常</small></div>
      <div class="card kpi"><span>SUP規約同意</span><b>${Object.values(adminData.agree).filter(Boolean).length}社</b><small>全${SUPPLIERS.length}社中</small></div>
    </div>
    <div class="card"><h2><span class="ai">✦ AI</span> 課金対象と請求内容</h2>
      ${rows.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>案件</th><th>請求先</th><th>区分</th><th>計算根拠</th><th class="right">請求額</th><th>確認事項</th></tr></thead><tbody>
        ${rows.map(r => `<tr class="${r.flag ? 'flag-ng' : ''}"><td>${esc(r.c.title)}</td><td>${esc(r.to)}</td><td>${esc(r.kind)}</td><td class="small-text">${esc(r.basis)}</td><td class="right"><b>${yen(r.amount)}</b></td>
          <td class="small-text">${r.flag ? `<span class="neg">${esc(r.flag)}</span>` : '<span class="st ok">✓ 問題なし</span>'}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">課金対象の案件はまだありません（稟議書を作成した案件が対象）。</div>'}</div>
    <div class="card"><h2>SUP課金規約への同意状況</h2><p class="muted small-text">サプライヤが課金規約に同意したかを記録します（チェックボックスでの同意取得を想定）。</p>
      <div class="checks">${SUPPLIERS.map(s => `<label class="check"><input type="checkbox" data-c="agree:${s.id}" ${adminData.agree[s.id] ? 'checked' : ''}>${esc(s.name)}</label>`).join('')}</div></div>`;
}
PAGES['adm-billing'] = { render: renderAdmBilling, change(k, v, t) { adminData.agree[k.split(':')[1]] = t.checked; saveAdmin(); render(); } };

// ---------- 管理: 売上計上・入金確認（109〜110） ----------
function invoices() {
  const base = billingRows().map((r, i) => ({ no: `INV-${String(1001 + i)}`, to: r.to, bill: r.amount, book: r.amount, due: addDays(today(), 20 + i * 5), paid: false, src: r.c.title }));
  const past = [
    { no: 'INV-0981', to: '株式会社サンプル商事', bill: 420000, book: 420000, due: addDays(today(), -25), paid: true },
    { no: 'INV-0982', to: '東都システムサプライ', bill: 186000, book: 168000, due: addDays(today(), -18), paid: true },
    { no: 'INV-0983', to: '架空工業株式会社', bill: 550000, book: 550000, due: addDays(today(), -6), paid: false },
    { no: 'INV-0984', to: '全日ロジスティクス', bill: 96000, book: 96000, due: addDays(today(), 4), paid: false },
  ];
  return [...past, ...base];
}
function renderAdmSales() {
  const list = invoices(), diff = list.filter(x => x.bill !== x.book), late = list.filter(x => !x.paid && x.due < today()), soon = list.filter(x => !x.paid && x.due >= today() && remain(x.due) <= 7);
  return `<div class="page-head"><div><h1>売上計上・入金確認</h1><p class="muted">請求データと会計データの計上差異、入金遅延のおそれを抽出します。過去分はダミーです。</p></div></div>
    <div class="kpi-row">
      <div class="card kpi"><span>請求額合計</span><b>${yen(list.reduce((a, x) => a + x.bill, 0))}</b><small>${list.length}件</small></div>
      <div class="card kpi"><span>入金済</span><b>${yen(list.filter(x => x.paid).reduce((a, x) => a + x.bill, 0))}</b><small>${list.filter(x => x.paid).length}件</small></div>
      <div class="card kpi ${diff.length ? 'tone-ng' : ''}"><span>計上差異</span><b>${diff.length}件</b><small>請求と会計が不一致</small></div>
      <div class="card kpi ${late.length ? 'tone-ng' : ''}"><span>入金遅延</span><b>${late.length}件</b><small>期限まで7日以内 ${soon.length}件</small></div>
    </div>
    <div class="card"><h2><span class="ai">✦ AI</span> 請求・入金の状況</h2><div class="table-wrap"><table class="table"><thead><tr><th>請求番号</th><th>請求先</th><th class="right">請求額</th><th class="right">計上額</th><th>入金期限</th><th>状態</th><th>確認事項</th></tr></thead><tbody>
      ${list.map(x => { const d = remain(x.due), issues = [];
        if (x.bill !== x.book) issues.push(`計上差異 ${yen(x.bill - x.book)}（会計データの修正が必要）`);
        if (!x.paid && d < 0) issues.push(`${-d}日遅延。督促が必要です`);
        else if (!x.paid && d <= 7) issues.push('期限が近づいています');
        return `<tr class="${issues.length ? 'flag-ng' : ''}"><td>${esc(x.no)}</td><td>${esc(x.to)}${x.src ? `<div class="small-text muted">${esc(x.src)}</div>` : ''}</td><td class="right">${yen(x.bill)}</td><td class="right">${yen(x.book)}</td><td>${esc(x.due)}</td>
          <td>${x.paid ? '<span class="st ok">入金済</span>' : '<span class="st off">未入金</span>'}</td><td class="small-text">${issues.map(esc).join('<br>') || '—'}</td></tr>`; }).join('')}
    </tbody></table></div></div>`;
}
PAGES['adm-sales'] = { render: renderAdmSales };

// ---------- 管理: 企業・ユーザー管理（111〜113） ----------
const BUY_COMPANIES = [
  { name: '自社（デモ）', kind: 'BUY', users: 12, invoice: 'T1234567890123', status: '利用中' },
  { name: '株式会社サンプル商事', kind: 'BUY', users: 5, invoice: 'T9876543210987', status: '利用中' },
  { name: '架空工業株式会社', kind: 'BUY', users: 3, invoice: '', status: '審査中' },
];
function companyIssues(x) {
  const out = [];
  if (!x.invoice) out.push('インボイス登録番号が未登録');
  if (x.kind === 'SUP' && !adminData.agree[x.id]) out.push('課金規約に未同意');
  if (x.kind === 'SUP' && hash(x.id + 'addr') < 0.15) out.push('登録住所と登記情報の所在地が一致しない');
  return out;
}
function renderAdmCompanies() {
  const sups = SUPPLIERS.map(s => ({ id: s.id, name: s.name, kind: 'SUP', users: 1 + Math.floor(hash(s.id + 'u') * 6), invoice: hash(s.id + 'inv') < 0.85 ? `T${String(Math.floor(hash(s.id) * 1e13)).padStart(13, '0')}` : '', status: s.deals ? '利用中' : '登録済' }));
  const all = [...BUY_COMPANIES, ...sups], sel = all.find(x => x.name === ui.admCompany);
  const logs = [
    { who: 'あおぞらIT商会', what: '深夜（2:14）に見積依頼書を短時間で大量に閲覧', level: 'na' },
    { who: '架空工業株式会社', what: '同じIPアドレスから複数アカウントでログイン', level: 'ng' },
  ];
  const profile = sel && sel.kind === 'SUP' ? SUPPLIER_PROFILE[sel.id] || {} : null;
  return `<div class="page-head"><div><h1>企業・ユーザー管理</h1><p class="muted">登録企業の情報を調査し、登録内容の整合性と不自然な利用を確認します。</p></div></div>
    <div class="split wide-left">
      <div class="card"><h2>登録企業（${all.length}社）</h2><div class="table-wrap"><table class="table"><thead><tr><th>企業名</th><th>区分</th><th>ユーザー数</th><th>状態</th><th>確認事項</th><th></th></tr></thead><tbody>
        ${all.map(x => { const is = companyIssues(x); return `<tr class="${is.length ? 'flag' : ''}"><td><b>${esc(x.name)}</b></td><td><span class="chip">${x.kind}</span></td><td>${x.users}名</td><td>${esc(x.status)}</td>
          <td class="small-text">${is.length ? is.map(esc).join('<br>') : '<span class="st ok">✓</span>'}</td><td class="right"><button class="btn small ghost" data-a="research" data-v="${esc(x.name)}">調査</button></td></tr>`; }).join('')}
      </tbody></table></div></div>
      <div>
        <div class="card ai-panel"><h2><span class="ai">✦ AI</span> 企業情報の調査</h2>
          ${sel ? `<dl class="dl"><dt>企業名</dt><dd>${esc(sel.name)}</dd><dt>区分</dt><dd>${sel.kind}</dd>${profile ? `<dt>所在地</dt><dd>${esc(profile.hq)}</dd><dt>規模</dt><dd>${esc(profile.size)}</dd><dt>創業</dt><dd>${profile.since}年</dd>` : ''}
            <dt>インボイス</dt><dd>${esc(sel.invoice || '未登録')}</dd><dt>整合性</dt><dd>${companyIssues(sel).map(esc).join('、') || '問題なし'}</dd></dl>
            <p class="muted small-text">公開情報の調査結果を想定した表示です（内容はダミー）。</p>` : '<p class="muted">一覧の「調査」を押すと、企業の公開情報と登録内容の整合性を表示します。</p>'}</div>
        <div class="card"><h2><span class="ai">✦ AI</span> 不正・異常利用の検知</h2>
          <ul class="issues">${logs.map(l => `<li class="lv-${l.level}"><span class="st ${l.level}">！</span><span><b>${esc(l.who)}</b><br><span class="small-text">${esc(l.what)}</span></span></li>`).join('')}</ul>
          <p class="muted small-text">操作履歴はダミーです。</p></div>
      </div>
    </div>`;
}
PAGES['adm-companies'] = { render: renderAdmCompanies, click(a, v) { if (a === 'research') { ui.admCompany = v; render(); } } };

// ---------- 管理: Past event（114〜117） ----------
const TROUBLES = [
  { cat: '見積回答の遅延', n: 7, note: '回答期限の直前に質問が集中する' },
  { cat: '要件の解釈違い', n: 5, note: '「全国対応」「オンサイト」の範囲があいまい' },
  { cat: '比較条件の不一致', n: 4, note: '月額と一括の混在、税込・税抜の混在' },
  { cat: '請求内容の誤り', n: 2, note: '削減額の算定根拠の認識違い' },
];
function renderAdmPast() {
  const q = (ui.admPastQ || '').trim();
  const list = state.cases.filter(c => !q || (c.title + (c.info ? c.info.category : '') + (c.dept || '')).includes(q));
  const max = Math.max(...TROUBLES.map(t => t.n));
  return `<div class="page-head"><div><h1>Past event</h1><p class="muted">管理者の権限で全案件を横断検索し、過去の問題・対応履歴から頻出する課題を分析します。</p></div></div>
    <div class="card"><div class="searchbar"><input data-f="q" value="${esc(q)}" placeholder="案件名・カテゴリ・部門で検索" aria-label="検索"></div></div>
    <div class="split wide-left">
      <div class="card"><h2>案件（${list.length}件）</h2><div class="table-wrap"><table class="table"><thead><tr><th>案件</th><th>カテゴリ</th><th>依頼部門</th><th>進行状況</th><th>依頼先</th></tr></thead><tbody>
        ${list.map(c => `<tr><td><b>${esc(c.title)}</b></td><td>${esc(c.info ? c.info.category : '—')}</td><td>${esc(c.dept || '—')}</td><td><span class="chip">${esc(stageOf(c))}</span></td>
          <td class="small-text">${c.selected.map(id => esc(supplier(id).name)).join('、') || '—'}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card ai-panel"><h2><span class="ai">✦ AI</span> トラブルの傾向</h2><p class="muted small-text">過去の対応履歴（ダミー）から頻出する課題です。</p>
        ${TROUBLES.map(t => `<div class="trouble"><div class="trouble-head"><b>${esc(t.cat)}</b><span>${t.n}件</span></div><div class="bar big"><i style="width:${t.n / max * 100}%"></i></div><p class="small-text muted">${esc(t.note)}</p></div>`).join('')}</div>
    </div>`;
}
PAGES['adm-past'] = { render: renderAdmPast, input(f, val) { ui.admPastQ = val; clearTimeout(ui.admPastT); ui.admPastT = setTimeout(() => { render(); const el = document.querySelector('[data-f="q"]'); if (el) { el.focus(); el.setSelectionRange(val.length, val.length); } }, 300); } };

// ---------- エージェント一覧 ----------
function renderAgents() {
  const role = ui.agentRole || state.role;
  const list = AGENTS.filter(a => role === 'ALL' || a[1] === role);
  const menus = [...new Set(list.map(a => a[1] + '|' + a[2]))];
  const pageOf = (r, menu) => { for (const g of MENUS[r]) for (const s of g.sections) for (const it of s.items) if (it.agent === menu) return it.id; return null; };
  const tab = (k, label) => `<button class="tab${role === k ? ' on' : ''}" data-a="agrole" data-v="${k}">${label}（${AGENTS.filter(a => k === 'ALL' || a[1] === k).length}）</button>`;
  return `<div class="page-head"><div><h1>エージェント一覧</h1><p class="muted">「AIソーシング_要件と役割.xlsx」のエージェント一覧です。全${AGENTS.length}体のうち、このプロトタイプで${AGENTS.filter(a => IMPL.has(a[0])).length}体をルールベースの簡易処理として動かしています。</p></div></div>
    <div class="tabs">${tab('BUY', 'BUY')}${tab('SUP', 'SUP')}${tab('ADMIN', '管理')}${tab('ALL', 'すべて')}</div>
    ${menus.map(key => {
      const [r, menu] = key.split('|'), items = list.filter(a => a[1] === r && a[2] === menu), page = pageOf(r, menu);
      const parents = [...new Map(items.map(a => [a[3], a[4]])).entries()];
      return `<div class="card"><div class="card-head"><h2><span class="chip">${ROLES[r].label}</span> ${esc(menu)}</h2>${page ? `<button class="btn small ghost" data-a="go" data-v="${page}">画面を開く</button>` : ''}</div>
        <div class="table-wrap"><table class="table agents-table"><thead><tr><th style="width:56px">No</th><th style="width:26%">親エージェント</th><th style="width:30%">子エージェント</th><th>役割</th><th style="width:90px">状態</th></tr></thead><tbody>
        ${parents.map(([no, name]) => items.filter(a => a[3] === no).map((a, i) => `<tr><td>${a[0]}</td><td>${i === 0 ? `<b>${esc(name)}</b>` : ''}</td><td>${esc(a[5])}</td><td class="small-text">${esc(a[6])}</td>
          <td>${IMPL.has(a[0]) ? '<span class="st ok">擬似実装</span>' : '<span class="st off">未実装</span>'}</td></tr>`).join('')).join('')}
        </tbody></table></div></div>`;
    }).join('')}`;
}
PAGES.agents = { render: renderAgents, click(a, v) { if (a === 'agrole') { ui.agentRole = v; render(); } } };
