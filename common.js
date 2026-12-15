// RFP作成以外の画面で共通に使う処理
'use strict';

const ui = { caseId: null, tab: 'compare', edit: false, thread: null, search: {}, srcOff: {}, contract: { text: '', old: '', findings: null }, rfxTab: 'rfp', agentsOpen: false, supId: null, supCase: null };

const yen = n => '¥' + Math.round(n).toLocaleString('ja-JP');
const pct = n => (n > 0 ? '+' : '') + n.toFixed(1) + '%';
const supplier = id => SUPPLIERS.find(s => s.id === id);
// 文字列から 0〜1 の決まった値を作る（ダミー値を毎回同じにするため）
function hash(str) {
  let h = 2166136261;
  for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; // 似た文字列でも値が散らばるように混ぜる
  return (h >>> 0) / 4294967296;
}
function parseBudget(text) {
  const m = toHalf(text || '').match(/([\d,.]+)\s*(億|万|千)?円/);
  if (!m) return 0;
  return parseFloat(m[1].replace(/,/g, '')) * ({ 億: 1e8, 万: 1e4, 千: 1e3 }[m[2]] || 1);
}
const daysLeft = c => c.info && c.info.deadline ? Math.ceil((new Date(c.info.deadline) - new Date()) / 86400000) : null;

// 画面で扱う案件を選ぶ
function pickCase(filter) {
  const cases = state.cases.filter(filter);
  return { cases, c: cases.find(x => x.id === ui.caseId) || cases[0] || null };
}
function caseSelect(cases, c) {
  return `<label class="inline">案件<select data-c="case">${cases.map(x => `<option value="${x.id}"${x === c ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label>`;
}
function go(page, caseId) {
  // 別の役割のメニューにある画面なら、役割も切り替える
  if (!findMenuItem(page)) {
    const role = Object.keys(MENUS).find(r => findMenuItem(page, r));
    if (role) { state.role = role; try { localStorage.setItem(ROLE_KEY, role); } catch (e) { /* 継続 */ } }
  }
  state.page = page; state.caseId = null;
  if (caseId) { ui.caseId = caseId; if (page === 'rfp') state.caseId = caseId; }
  render();
}
function emptyState(title, text, btn) {
  return `<div class="card placeholder"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p>${btn || ''}</div>`;
}
function download(name, text, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
// 文書だけを印刷する（text 省略時は画面全体）
function printDoc(text) {
  if (text === undefined) { window.print(); return; }
  $('#printDoc').textContent = text;
  document.body.classList.add('printing-doc');
  window.print();
  document.body.classList.remove('printing-doc');
}

// 案件の進行状況（チャット・レポートで表示）
function stageOf(c) {
  if (c.ringi && c.ringi.doc) return '稟議作成済';
  if (c.ringi) return '決裁準備中';
  if (c.quotes) return '見積比較中';
  if (c.sentAt) return '見積回答待ち';
  if (c.rfp) return 'RFP作成済';
  return STEPS[c.step];
}

// ---------- 担当エージェントの表示 ----------
function agentsOf(menu, role = state.role) { return AGENTS.filter(a => a[1] === role && a[2] === menu); }
function agentPanel(menu, role = state.role) {
  const list = agentsOf(menu, role);
  if (!list.length) return '';
  const parents = [...new Map(list.map(a => [a[3], a[4]])).entries()];
  const impl = list.filter(a => IMPL.has(a[0])).length;
  return `<details class="agents card" data-agents ${ui.agentsOpen ? 'open' : ''}>
    <summary><span class="ai">✦ AI</span> この画面を担当するエージェント <span class="muted">${parents.map(p => esc(p[1])).join('／')}（子${list.length}体・うち${impl}体を擬似実装）</span></summary>
    ${parents.map(([no, name]) => `<div class="ag-parent"><div class="ag-head"><span class="ag-no">親${no}</span><b>${esc(name)}</b></div>
      <ul>${list.filter(a => a[3] === no).map(a => `<li><span class="ag-no">${a[0]}</span><span class="ag-name">${esc(a[5])}</span><span class="ag-role">${esc(a[6])}</span>
        ${IMPL.has(a[0]) ? '<span class="st ok">擬似実装</span>' : '<span class="st off">未実装</span>'}</li>`).join('')}</ul></div>`).join('')}
    <p class="muted small-text">「擬似実装」はこのプロトタイプでルールベースの簡易処理として動かしているもの、「未実装」は一覧に載せているだけのものです。</p>
  </details>`;
}
document.addEventListener('toggle', e => { if (e.target.dataset && 'agents' in e.target.dataset) ui.agentsOpen = e.target.open; }, true);

// ---------- 見積回答（SUPの回答）と比較 ----------
// 基準金額（⑯現行コスト算出）: 現行契約の年間費用 → 予算 → 仮の値 の順に使う
function baseOf(c) {
  if (c.info.currentCost) return { base: c.info.currentCost, src: '現行契約の年間費用' };
  const b = parseBudget(c.info.budget);
  return b ? { base: b, src: '予算' } : { base: 10000000, src: '仮の値（予算・現行費用が未入力）' };
}
const isMonthly = c => c.info.category === 'ソフトウェア・SaaS';
// ⑮見積条件統一: 月額は契約期間を掛けて総額にそろえる
const respTotal = r => (r.lines || []).reduce((a, v) => a + (+v || 0), 0);
const normalized = r => respTotal(r) * (r.priceType === '月額' ? (+r.months || 12) : 1);

// デモ用の回答（取引先マスタの対応力から作る）
function dummyResponse(c, sid) {
  const s = supplier(sid), cand = c.candidates.find(x => x.id === sid) || { checks: [] };
  const monthly = isMonthly(c), base = baseOf(c).base, f = 0.82 + hash(c.id + sid) * 0.22;
  const total = Math.round(base * f / (monthly ? 12 : 1) / 1000) * 1000;
  return {
    status: '提出済', submittedAt: today(), demo: true,
    priceType: monthly ? '月額' : '一括', months: monthly ? 12 : '',
    lines: [Math.round(total * 0.86 / 1000) * 1000, Math.round(total * 0.09 / 1000) * 1000, 0].map((v, i, arr) => i === 2 ? total - arr[0] - arr[1] : v),
    lead: s.lead + Math.round(hash(sid + 'lead') * 4),
    support: s.caps.includes('support24') ? '24時間365日' : s.caps.includes('helpdesk') ? '平日9〜18時' : '平日10〜17時（メールのみ）',
    warranty: s.caps.includes('warranty3') ? '3年' : '1年',
    pay: ['月末締め翌月末払い', '月末締め翌々月末払い', '納品後30日以内'][Math.floor(hash(sid + 'pay') * 3)],
    resp: c.matrix.map((r, n) => {
      const k = cand.checks[n] || 'na', h = hash(c.id + sid + n);
      return k === 'ok' ? '充足' : k === 'ng' ? (h < 0.6 ? '不充足' : '要確認') : (h < 0.7 ? '充足' : '要確認');
    }),
    notes: c.matrix.map(() => ''), alt: '',
  };
}

// ⑫見積内容抽出: 提出済の回答（fill のときは未回答をデモ用回答で補う）から比較用データを作る
function genQuotes(c, fill) {
  const { base, src } = c.quotes && c.quotes.base ? { base: c.quotes.base, src: c.quotes.baseSrc } : baseOf(c);
  const items = {};
  for (const sid of c.selected) {
    let r = (c.responses || {})[sid], from = 'SUP回答';
    if (!r || r.status !== '提出済') { if (!fill) continue; r = dummyResponse(c, sid); from = 'デモ補完'; }
    else if (r.demo) from = 'SUP回答（デモ）';
    items[sid] = {
      amount: normalized(r), orig: normalized(r), priceType: r.priceType, months: r.months, monthly: respTotal(r),
      lead: +r.lead || 0, support: r.support || '', warranty: r.warranty || '', pay: r.pay || '',
      resp: c.matrix.map((m, n) => (r.resp || [])[n] || '要確認'), notes: c.matrix.map((m, n) => (r.notes || [])[n] || ''), alt: r.alt || '', from,
    };
  }
  if (!Object.keys(items).length) return false;
  c.quotes = { base, baseSrc: src, items, adopt: null };
  c.quotes.adopt = recommend(c);
  return true;
}

// ⑬見積回答不備チェック
function quoteDefects(c, sid) {
  const q = c.quotes.items[sid], out = [];
  if (!q.amount) out.push('金額が未記入です');
  if (!q.lead) out.push('納期が未記入です');
  ['support', 'warranty', 'pay'].forEach(k => { if (!q[k]) out.push(`${{ support: 'サポート対応時間', warranty: '保証期間', pay: '支払条件' }[k]}が未記入です`); });
  if (q.priceType === '月額' && !q.months) out.push('月額ですが契約期間が未記入のため、12か月として換算しました');
  c.matrix.forEach((m, n) => { if (q.resp[n] === '要確認' && !q.notes[n]) out.push(`「${m.req}」が要確認で、補足がありません`); });
  return out;
}

// 必須要件の未充足が少なく、金額と要件充足のバランスが良い取引先を推奨とする
function quoteStats(c, sid) {
  const q = c.quotes.items[sid];
  const must = c.matrix.map((r, n) => r.level === '必須' ? q.resp[n] : null);
  return { q, mustNg: must.filter(x => x === '不充足').length, mustAsk: must.filter(x => x === '要確認').length,
    ng: q.resp.filter(x => x === '不充足').length, ask: q.resp.filter(x => x === '要確認').length };
}
function recommend(c) {
  return Object.keys(c.quotes.items).sort((a, b) => {
    const A = quoteStats(c, a), B = quoteStats(c, b);
    // 金額（基準比）に、未充足1件につき3ポイント・要確認1件につき1ポイントを上乗せして比べる
    const cost = (S) => S.q.amount / c.quotes.base * 100 + S.ng * 3 + S.ask;
    return A.mustNg - B.mustNg || cost(A) - cost(B);
  })[0];
}

// ---------- プロセスチェック（管理・レポートで共用） ----------
function ensureRingi(c) {
  if (c.ringi) return c.ringi;
  c.ringi = {
    subject: `${c.title.replace('【サンプル】', '')}の件`, dept: c.dept || '', author: c.owner || '', reason: '', route: '',
    attach: { 見積書: true, 比較表: true, RFP: true, 契約書案: false },
    stake: STAKEHOLDERS.map(name => ({ name, status: '未回答', comment: '' })), summary: '', doc: '',
  };
  return c.ringi;
}

function processChecks(c) {
  const out = [];
  const add = (label, status, where, finding, action, page) => out.push({ label, status, where, finding, action, page });
  const now = today(), s = c.schedule, resp = c.responses || {};
  add('依頼情報の整理', c.info ? '完了' : '未実施', '依頼内容', c.info ? '' : '依頼内容がまだ整理されていません。', '依頼内容を入力し、AIで整理する', 'rfp');
  if (!c.matrix.length) add('要件マトリクスの確定', '未実施', '要件マトリクス', '要件マトリクスが未作成です。', '要件マトリクスを作成して確定する', 'rfp');
  else add('要件マトリクスの確定', c.matrixFixed ? '完了' : '要確認', '要件マトリクス', c.matrixFixed ? '' : '要件が未確定のままです。確定前の要件で見積を依頼すると、比較条件がそろいません。', '内容を確認して確定する', 'rfp');
  const n = c.selected.length;
  add('相見積（3社以上）', n >= 3 ? '完了' : n > 0 ? '注意' : '未実施', '候補選定',
    n >= 3 ? '' : n > 0 ? `見積依頼先が${n}社です。価格の妥当性を示す根拠が弱くなります。` : '見積依頼先が選択されていません。', n > 0 ? '依頼先を追加するか、3社未満とする理由を稟議に記載する' : '候補企業を選択する', 'rfp');
  add('RFP・見積フォーマットの送付', c.sentAt ? '完了' : c.rfp ? '要確認' : '未実施', 'RFx作成', c.sentAt ? '' : c.rfp ? 'RFPは作成済みですが、まだ送付していません。' : 'RFPが未作成です。', c.rfp ? '内容を確認して送付する' : 'RFPを作成する', 'rfp');
  // ㉗案件進捗・遅延検知
  if (c.sentAt && s) {
    const wait = c.selected.filter(id => !resp[id] || resp[id].status !== '提出済');
    if (wait.length && now > s.answer) add('見積回答期限', '注意', '見積回答', `回答期限（${s.answer}）を過ぎて、${wait.map(id => supplier(id).name).join('、')}が未回答です。`, '依頼先に催促するか、回答済みの企業で比較を進める', 'chat-sup');
    else if (wait.length) add('見積回答期限', '要確認', '見積回答', `${wait.length}社が未回答です（期限 ${s.answer}）。`, '期限までの回答を待つ', 'compare');
    else add('見積回答期限', '完了', '見積回答', '', '', 'compare');
    if (now > s.approve && !(c.ringi && c.ringi.doc)) add('決裁スケジュール', '注意', 'スケジュール', `稟議・決裁の予定日（${s.approve}）を過ぎていますが、稟議書が未作成です。`, 'スケジュールを見直すか、稟議書の作成を急ぐ', 'ringi');
  }
  add('見積の回収・比較', c.quotes ? '完了' : '未実施', '比較表', c.quotes ? '' : '比較表が未作成です。', '見積を取り込み、比較表を作成する', 'compare');
  if (c.quotes) {
    const sid = c.quotes.adopt, st = quoteStats(c, sid), name = supplier(sid).name;
    add('必須要件の充足', st.mustNg ? '注意' : st.mustAsk ? '要確認' : '完了', `比較表／${name}`,
      st.mustNg ? `採用予定の${name}に、必須要件の未充足が${st.mustNg}件あります。` : st.mustAsk ? `採用予定の${name}に、回答が不明確な必須要件が${st.mustAsk}件あります。` : '',
      st.mustNg ? '代替策を確認するか、採用予定先を見直す' : '取引先に追加確認する', 'compare');
    const over = st.q.amount - c.quotes.base;
    add('基準金額との比較', over > 0 ? '注意' : '完了', `比較表／${name}`, over > 0 ? `採用予定額が基準金額を${yen(over)}上回っています。` : '', '価格交渉を行うか、超過理由を稟議に記載する', 'compare');
  }
  if (c.ringi) {
    const no = c.ringi.stake.filter(s => s.status === '不可').length, wait = c.ringi.stake.filter(s => s.status === '未回答').length;
    add('社内調整', no ? '注意' : wait ? '要確認' : '完了', '稟議／社内調整',
      no ? `関係者${no}名が「不可」と回答しています。` : wait ? `関係者${wait}名が未回答です。` : '', no ? '条件を再調整する' : '未回答の関係者に回答を依頼する', 'ringi');
    add('稟議書の作成', c.ringi.doc ? '完了' : '未実施', '稟議', c.ringi.doc ? '' : '稟議書が未作成です。', '稟議書を作成する', 'ringi');
  } else if (c.quotes) {
    add('社内調整', '未実施', '稟議／社内調整', '関係者への確認が始まっていません。', '関係者の意見を入力する', 'ringi');
  }
  // ㉖必要書類過不足チェック
  if (c.ringi) {
    const docs = [['RFP', !!c.rfp], ['全依頼先の見積書', c.selected.every(id => resp[id] && resp[id].status === '提出済')], ['比較表', !!c.quotes], ['稟議書', !!c.ringi.doc], ['契約書案', !!c.ringi.attach['契約書案']]];
    const lack = docs.filter(d => !d[1]).map(d => d[0]);
    add('必要書類', lack.length ? '要確認' : '完了', '稟議／添付資料', lack.length ? `不足している書類：${lack.join('、')}` : '', '不足書類をそろえる（見積未回答の場合は理由を記載する）', 'ringi');
  }
  if (c.quotes) {
    const vals = LEGAL_ITEMS.map(i => (c.legal || {})[i.id] || '未確認');
    const todo = vals.filter(v => v === '要対応').length, un = vals.filter(v => v === '未確認').length;
    add('法令チェック', todo ? '注意' : un === vals.length ? '未実施' : un ? '要確認' : '完了', '法令チェック',
      todo ? `「要対応」の項目が${todo}件あります。` : un ? `未確認の項目が${un}件あります。` : '', '法令チェックの各項目を確認する', 'legal');
  }
  return out;
}
function checkSummary(c) {
  const list = processChecks(c), count = s => list.filter(x => x.status === s).length;
  return { list, done: count('完了'), warn: count('注意'), ask: count('要確認'), todo: count('未実施'), rate: Math.round(count('完了') / list.length * 100) };
}
const statusChip = s => `<span class="st ${{ 完了: 'ok', 注意: 'ng', 要確認: 'na', 未実施: 'off' }[s]}">${{ 完了: '✓', 注意: '！', 要確認: '？', 未実施: '−' }[s]} ${s}</span>`;

// ---------- サンプル案件 ----------
function makeSampleCase(def, n) {
  const c = newCase();
  Object.assign(c, { id: 'c' + (Date.now() + n), title: def.title, category: def.category, dept: def.dept, owner: def.owner, requestText: def.text, currentText: def.current || '' });
  c.info = structureRequest(c);
  const cur = parseCurrentTerms(c.currentText); c.info.currentCost = cur && cur.annual ? cur.annual : 0;
  c.matrix = buildMatrix(c); c.step = c.maxStep = 2;
  if (def.stage === 'matrix') return c;
  c.matrixFixed = true;
  c.candidates = evaluateSuppliers(c);
  c.selected = c.candidates.slice(0, def.pick).map(x => x.id);
  c.sentAt = addDays(today(), -def.sentAgo);
  c.schedule = proposeSchedule(c);
  c.rfp = buildRfp(c); c.letter = buildLetter(c); c.step = c.maxStep = 5; c.done = true;
  c.selected.forEach((sid, k) => { c.responses[sid] = k < def.answered ? Object.assign(dummyResponse(c, sid), { submittedAt: addDays(c.sentAt, 3 + k) }) : { status: '未回答' }; });
  if (def.stage === 'sent') return c;
  genQuotes(c, true);
  if (def.stage === 'ringi') {
    const r = ensureRingi(c);
    r.stake[0] = { name: '利用部門', status: '承諾', comment: '仕様・納期とも問題ありません。' };
    r.stake[1] = { name: '経理部', status: '条件付き', comment: '支払条件は月末締め翌月末払いとしてください。' };
    r.stake[2] = { name: '法務部', status: '承諾', comment: '契約書は当社ひな形を使用してください。' };
  }
  return c;
}
function seedSamples(force) {
  let first = false;
  try { first = localStorage.getItem(STORE_KEY) === null; } catch (e) { first = !state.cases.length; }
  if (!first && !force) return;
  state.cases.push(...SAMPLE_CASES.map(makeSampleCase));
  saveCases();
}
function resetDemo() {
  if (!confirm('すべての案件とチャットを削除し、サンプル案件を作り直します。よろしいですか？')) return;
  state.cases = []; state.caseId = null; ui.caseId = null; ui.thread = null; ui.supCase = null;
  if (typeof resetChats === 'function') resetChats();
  seedSamples(true); render(); toast('デモデータを初期化しました');
}
const sampleButton = '<button class="btn ghost" data-a="seed">サンプル案件を作成</button>';

// ---------- イベント（各画面の click / input / change に振り分ける） ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-a]');
  if (!t || state.busy) return;
  const a = t.dataset.a, v = t.dataset.v;
  if (a === 'go') { const [page, id] = v.split(':'); go(page, id); }
  else if (a === 'seed') { seedSamples(true); render(); toast('サンプル案件を作成しました'); }
  else if (a === 'reset-demo') resetDemo();
  else if (a === 'rfxtab') { ui.rfxTab = v; render(); }
  else if (PAGES[state.page] && PAGES[state.page].click) PAGES[state.page].click(a, v, t);
});
document.addEventListener('input', e => {
  const f = e.target.dataset.f, P = PAGES[state.page];
  if (f && P && P.input) P.input(f, e.target.value, e.target);
});
document.addEventListener('change', e => {
  const k = e.target.dataset.c, P = PAGES[state.page];
  if (!k) return;
  if (k === 'case') { ui.caseId = e.target.value; ui.edit = false; ui.thread = null; render(); }
  else if (k === 'sup') { ui.supId = e.target.value; ui.supCase = null; ui.thread = null; render(); }
  else if (P && P.change) P.change(k, e.target.value, e.target);
});
