// P&D AI Sourcing プロトタイプ: 共通の枠と BUY の RFP作成フロー
// AI処理はルールベースの擬似実装。データはブラウザの localStorage に保存する。
'use strict';

const STORE_KEY = 'pd-ai-sourcing-cases-v1';
const STEPS = ['依頼内容の入力', '要件確認', '要件マトリクス', '依頼先提案', 'スケジュール提案', 'RFx作成・送付'];
// 手順ごとに表示する担当エージェント（エージェント一覧のメニュー名）
const STEP_AGENT = ['RFP作成', 'RFP作成', 'RFP作成', '見積回答依頼先提案', 'スケジュール提案', 'RFP作成'];

const ROLE_KEY = 'pd-ai-sourcing-role-v1';
const state = { role: loadRole(), page: 'rfp', caseId: null, cases: loadCases(), busy: null };
state.page = firstPage(state.role);
const PAGES = {}; // RFP作成以外の画面は pages-*.js が登録する

function loadCases() {
  let cases = [];
  try { cases = JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch (e) { cases = []; }
  return cases.map(migrateCase);
}
// 旧版（手順5つ）で保存した案件を、現在の手順（6つ）に合わせる
function migrateCase(c) {
  if (c.v === 2) return c;
  const map = [0, 1, 2, 3, 5];
  c.step = map[c.step] ?? 0; c.maxStep = map[c.maxStep] ?? 0;
  c.v = 2; c.currentText = c.currentText || ''; c.answers = c.answers || {};
  c.filters = c.filters || {}; c.responses = c.responses || {};
  return c;
}
function loadRole() { try { return ROLES[localStorage.getItem(ROLE_KEY)] ? localStorage.getItem(ROLE_KEY) : 'BUY'; } catch (e) { return 'BUY'; } }
function firstPage(role) { return MENUS[role][0].sections[0].items[0].id; }
function saveCases() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state.cases)); } catch (e) { /* 保存できなくても動作は継続 */ }
}
const currentCase = () => state.cases.find(c => c.id === state.caseId) || null;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const today = () => new Date().toISOString().slice(0, 10);
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2400);
}
function findMenuItem(id, role = state.role) {
  for (const g of [...MENUS[role], GUIDE_MENU]) for (const s of g.sections) for (const it of s.items) if (it.id === id) return { g, s, it };
  return null;
}

// ---------- 擬似AI: 依頼文の構造化（FR-006, FR-007） ----------
function toHalf(s) { return s.replace(/[０-９，]/g, ch => ch === '，' ? ',' : String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)); }

function guessCategory(text) {
  let best = null, bestHits = 0;
  for (const [name, def] of Object.entries(CATEGORIES)) {
    const hits = def.words.filter(w => text.toLowerCase().includes(w.toLowerCase())).length;
    if (hits > bestHits) { best = name; bestHits = hits; }
  }
  return best;
}

function parseDeadline(text) {
  const now = new Date();
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const nextYear = (m, d) => { // 年の指定がなければ、今日以降で最も近い日付とみなす
    let y = now.getFullYear();
    if (new Date(y, m - 1, d) < now) y += 1;
    return y;
  };
  let m;
  if ((m = text.match(/(\d{4})[\/年\-](\d{1,2})[\/月\-](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = text.match(/(\d{1,2})月(\d{1,2})日/))) return iso(nextYear(+m[1], +m[2]), +m[1], +m[2]);
  if ((m = text.match(/(\d{1,2})月末/))) {
    const y = nextYear(+m[1], 28);
    return iso(y, +m[1], new Date(y, +m[1], 0).getDate());
  }
  if ((m = text.match(/(\d{1,2})月(上旬|中旬|下旬)/))) {
    const d = { 上旬: 10, 中旬: 20, 下旬: 28 }[m[2]];
    return iso(nextYear(+m[1], d), +m[1], d);
  }
  if ((m = text.match(/(\d+)\s*(週間|ヶ月|か月|カ月|ヵ月|日)以内/))) {
    const days = +m[1] * (m[2] === '週間' ? 7 : m[2] === '日' ? 1 : 30);
    const d = new Date(now.getTime() + days * 86400000);
    return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  return '';
}

function structureRequest(c) {
  const text = toHalf(c.requestText || '');
  const sentences = text.split(/[。\n]/).map(s => s.trim()).filter(Boolean);
  const pick = re => (text.match(re) || [])[0] || '';
  const category = c.category || guessCategory(text) || 'IT機器';
  const def = CATEGORIES[category];
  const itemWord = def.words.find(w => text.toLowerCase().includes(w.toLowerCase()));
  const itemPhrase = itemWord ? (text.match(new RegExp(`[ァ-ヶーA-Za-z0-9・]*${itemWord}[ァ-ヶーA-Za-z0-9・]*`, 'i')) || [itemWord])[0] : '';
  const specs = sentences.filter(s => /以上|以下|相当|GB|TB|インチ|サイズ|仕様|スペック/.test(s) && !/予算|納品|納期/.test(s));
  const purpose = sentences.find(s => /ため|向け|目的|に伴|したい|更新|入れ替え|新設/.test(s)) || sentences[0] || '';
  const places = [...new Set(text.match(/[一-龥ァ-ヶA-Za-z]{1,6}(?:本社|支社|支店|工場|営業所|事業所|センター|オフィス)|本社/g) || [])];
  return {
    category,
    item: itemPhrase || c.title || '',
    purpose,
    quantity: pick(/\d[\d,]*\s*(?:台|個|本|名|式|ライセンス|セット|部|枚|脚|ユーザー|ID|件|箱)/),
    spec: specs.join('\n'),
    deadline: parseDeadline(text),
    budget: pick(/\d[\d,.]*\s*(?:億|万|千)?円(?:以内|以下|程度)?/),
    place: places.join('、'),
    other: sentences.filter(s => /してほしい|してもらいたい|希望|必須|こと$/.test(s) && !specs.includes(s) && s !== purpose).join('\n'),
  };
}

function buildMatrix(c) {
  const rows = CATEGORIES[c.info.category].matrix.map(r => ({ cat: r[0], req: r[1], cond: r[2], level: r[3] }));
  if (c.info.spec) rows[0].cond = c.info.spec.replace(/\n/g, ' / ');
  if (c.info.deadline) rows.push({ cat: '納入', req: '納期', cond: `${c.info.deadline} までに納品すること`, level: '必須' });
  // 予算は社内情報のため、取引先に渡る要件マトリクス・RFPには載せない
  // 依頼文に出てくる対応力キーワードが初期値に無ければ、行として追加する
  const all = `${c.requestText}\n${c.info.other}`;
  for (const cap of CAPS) {
    const word = cap.words.find(w => all.includes(w));
    if (word && !rows.some(r => capsOfRow(r).includes(cap.id))) {
      rows.push({ cat: 'その他', req: cap.label, cond: `${word}に対応すること`, level: '希望' });
    }
  }
  return rows;
}

// ---------- 擬似AI: 候補探索と評価（FR-011〜016） ----------
function capsOfRow(row) {
  const text = `${row.req} ${row.cond}`;
  return CAPS.filter(cap => cap.words.some(w => text.includes(w))).map(cap => cap.id);
}

function evaluateSuppliers(c) {
  const rows = c.matrix.map(r => ({ ...r, caps: capsOfRow(r) }));
  const daysLeft = c.info.deadline ? Math.ceil((new Date(c.info.deadline) - new Date()) / 86400000) : null;
  const results = [];
  for (const s of SUPPLIERS) {
    const primary = s.cats.includes(c.info.category);
    if (!primary && !s.sub.includes(c.info.category)) continue;
    let total = 0, got = 0;
    const checks = rows.map(r => {
      if (r.req === '納期' && daysLeft !== null) {
        const ok = s.lead <= daysLeft;
        total += 2; if (ok) got += 2;
        return ok ? 'ok' : 'ng';
      }
      if (!r.caps.length) return 'na'; // マスタで照合できない要件は「要確認」
      const w = r.level === '必須' ? 2 : 1;
      const ok = r.caps.some(id => s.caps.includes(id));
      total += w; if (ok) got += w;
      return ok ? 'ok' : 'ng';
    });
    const fit = total ? got / total : 0.5;
    const leadScore = daysLeft === null ? 0.7 : s.lead <= daysLeft ? 1 : Math.max(0, 1 - (s.lead - daysLeft) / 30);
    const score = Math.round((fit * 50 + (s.rating / 5) * 20 + leadScore * 12 + Math.min(s.deals, 10) / 10 * 10 + (primary ? 8 : 2)));
    const okRows = rows.filter((r, i) => checks[i] === 'ok');
    const ngMust = rows.filter((r, i) => checks[i] === 'ng' && r.level === '必須');
    const reasons = [];
    if (okRows.length) reasons.push(`「${okRows.slice(0, 3).map(r => r.req).join('」「')}」など${okRows.length}件の要件に適合`);
    reasons.push(s.deals >= 5 ? `過去${s.deals}件の取引実績があり、社内評価は${s.rating.toFixed(1)}` : `取引実績は${s.deals}件と少なく、社内評価は${s.rating.toFixed(1)}`);
    if (daysLeft !== null) reasons.push(s.lead <= daysLeft ? `標準リードタイム${s.lead}日で希望納期に間に合う見込み` : `標準リードタイム${s.lead}日では希望納期（残り${daysLeft}日）に間に合わない可能性`);
    if (!primary) reasons.push('当カテゴリは主力領域ではない');
    results.push({
      id: s.id, score: Math.min(score, 99), fit: Math.round(fit * 100), checks,
      reasons, risks: ngMust.map(r => `必須要件「${r.req}」に未対応`),
    });
  }
  return results.sort((a, b) => b.score - a.score);
}

// ---------- ②現行契約・取引条件整理 ----------
// 請求書・契約書の抜粋から、金額・期間・更新条件を読み取る
function parseCurrentTerms(text) {
  const t = toHalf(text || '');
  if (!t.trim()) return null;
  const money = t.match(/(月額|年額|年間|毎月|総額|合計)?[^\d\n]{0,6}([\d,.]+)\s*(億|万|千)?円/);
  const unit = money ? ({ 億: 1e8, 万: 1e4, 千: 1e3 }[money[3]] || 1) : 1;
  const amount = money ? parseFloat(money[2].replace(/,/g, '')) * unit : 0;
  const monthly = money && /月額|毎月/.test(money[1] || '') || /月額|毎月/.test(t.slice(0, (money ? money.index : 0) + 12));
  const term = (t.match(/(\d{4})[\/年\-](\d{1,2})[\/月\-]?(\d{1,2})?日?\s*(?:まで|満了)/) || [])[0] || '';
  return {
    amount, monthly,
    annual: monthly ? amount * 12 : amount,
    term,
    renew: /自動更新|自動的に更新/.test(t) ? '自動更新あり' : /更新/.test(t) ? '更新条項あり' : '記載なし',
    supplier: (t.match(/(?:株式会社|㈱)\s*[^\s、。,]+|[^\s、。,]+(?:株式会社|㈱)/) || [])[0] || '',
  };
}

// ---------- ④不足情報確認・⑤要件妥当性チェック ----------
function reviewRequest(c) {
  const i = c.info, hint = CATEGORY_HINTS[i.category] || { ask: [], unit: null };
  const missing = [];
  const need = (key, label, q) => { if (!String(i[key] || '').trim()) missing.push({ key, label, q }); };
  need('quantity', '数量', '数量（台数・人数・部数など）を教えてください');
  need('deadline', '希望納期', 'いつまでに必要ですか');
  need('place', '納入場所', '納入先（拠点）を教えてください');
  need('spec', '仕様', '必要な仕様・スペックを教えてください');
  need('budget', '予算', '予算の目安を教えてください（取引先には開示しません）');
  const asks = hint.ask.map((q, n) => ({ id: 'q' + n, q, a: (c.answers || {})['q' + n] || '' }));

  const issues = [];
  const left = i.deadline ? Math.ceil((new Date(i.deadline) - new Date()) / 86400000) : null;
  if (left !== null && left < 0) issues.push({ level: 'ng', text: `希望納期（${i.deadline}）が過去の日付です。` });
  else if (left !== null) {
    const leads = SUPPLIERS.filter(s => s.cats.includes(i.category)).map(s => s.lead);
    const minLead = leads.length ? Math.min(...leads) : 0;
    // 見積取得〜発注までの標準期間（約4週間）と、最短リードタイムを足して比べる
    if (left < 28 + minLead) issues.push({ level: 'na', text: `希望納期まで残り${left}日です。見積取得から発注までの標準期間（約28日）と最短リードタイム（${minLead}日）を考えると余裕がありません。` });
  }
  const qty = parseFloat(toHalf(i.quantity || '').replace(/,/g, '')), budget = parseBudget(i.budget);
  if (hint.unit && qty > 0 && budget > 0) {
    const per = budget / qty, [lo, hi] = hint.unit;
    if (per < lo) issues.push({ level: 'ng', text: `予算から見た単価は約${yen(per)}／${hint.unitLabel}で、目安（${yen(lo)}〜${yen(hi)}）を下回ります。仕様か予算の見直しが必要かもしれません。` });
    else if (per > hi) issues.push({ level: 'na', text: `予算から見た単価は約${yen(per)}／${hint.unitLabel}で、目安（${yen(lo)}〜${yen(hi)}）を上回ります。仕様の過剰がないか確認してください。` });
    else issues.push({ level: 'ok', text: `予算から見た単価は約${yen(per)}／${hint.unitLabel}で、目安の範囲内です。` });
  }
  const cur = parseCurrentTerms(c.currentText);
  if (cur && cur.annual && budget && i.category === 'ソフトウェア・SaaS' && budget > cur.annual * 1.3) {
    issues.push({ level: 'na', text: `予算（${yen(budget)}）が現行の年間費用（${yen(cur.annual)}）を大きく上回っています。` });
  }
  if (/オンサイト|訪問/.test(c.requestText) && /全国|複数拠点/.test(c.requestText) === false && (i.place || '').split('、').length > 1) {
    issues.push({ level: 'na', text: '複数拠点への納入とオンサイト対応を求めています。対応エリアを要件に含めてください。' });
  }
  if (!issues.some(x => x.level !== 'ok')) issues.push({ level: 'ok', text: '条件どうしの矛盾は見つかりませんでした。' });
  return { missing, asks, issues, cur };
}

// ---------- ⑩見積取得スケジュール提案 ----------
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
function addBiz(iso, n) { // 土日を除いて n 営業日後
  let d = iso;
  while (n > 0) { d = addDays(d, 1); const w = new Date(d + 'T00:00:00').getDay(); if (w !== 0 && w !== 6) n--; }
  return d;
}
const SCHEDULE_STEPS = [
  ['send', 'RFP送付'], ['qa', '質問受付期限'], ['answer', '見積回答期限'], ['eval', '比較・評価'], ['approve', '稟議・決裁'], ['order', '発注'], ['delivery', '納品'],
];
function proposeSchedule(c, short) {
  const start = c.sentAt || today(), g = short ? [1, 3, 5, 2, 3, 1] : [1, 4, 8, 3, 5, 2];
  const s = { send: addBiz(start, g[0]) };
  s.qa = addBiz(s.send, g[1]); s.answer = addBiz(s.send, g[2]); s.eval = addBiz(s.answer, g[3]);
  s.approve = addBiz(s.eval, g[4]); s.order = addBiz(s.approve, g[5]);
  s.delivery = c.info.deadline || addDays(s.order, maxLead(c));
  s.short = !!short;
  return s;
}
function maxLead(c) { const l = c.selected.map(id => SUPPLIERS.find(s => s.id === id).lead); return l.length ? Math.max(...l) : 14; }
function scheduleRisk(c) {
  const s = c.schedule;
  if (!s || !c.info.deadline) return null;
  const arrive = addDays(s.order, maxLead(c));
  return arrive > c.info.deadline ? { arrive, over: Math.ceil((new Date(arrive) - new Date(c.info.deadline)) / 86400000) } : null;
}

// ---------- ⑥RFP・⑦見積フォーマット・⑪依頼文 ----------
function buildFormat(c) {
  const i = c.info, saas = i.category === 'ソフトウェア・SaaS';
  return {
    lines: [
      { name: i.item || c.title, qty: i.quantity || '一式', note: '本体・基本料金' },
      { name: '付帯作業', qty: '一式', note: saas ? '初期設定・データ移行' : '設定・搬入・設置など' },
      { name: '保守・サポート', qty: '一式', note: saas ? 'サポート費用（月額に含む場合は0円）' : '保証期間内の保守' },
    ],
    conds: [
      ['金額区分', '一括／月額 から選択'], ['契約期間（月）', saas ? '例：12' : '一括の場合は空欄'], ['納期（発注からの日数）', '数字で記入'],
      ['サポート対応時間', '例：平日9〜18時'], ['保証期間', '例：3年'], ['支払条件', '例：月末締め翌月末払い'],
    ],
    reqs: c.matrix.map(r => ({ level: r.level, req: r.req, cond: r.cond })),
  };
}

function buildRfp(c) {
  const i = c.info, s = c.schedule || proposeSchedule(c);
  const sel = c.selected.map(id => SUPPLIERS.find(x => x.id === id).name);
  const reqLines = c.matrix.map((r, n) => `  ${n + 1}. [${r.level}] ${r.cat}／${r.req}：${r.cond}`).join('\n');
  return `見積依頼書（RFP）

発行日：${s.send}
案件名：${c.title.replace('【サンプル】', '')}
依頼先：${sel.join('、')}　御中

1. 依頼の趣旨
  ${i.purpose || '下記の調達について、お見積りをお願いいたします。'}

2. 調達概要
  カテゴリ：${i.category}
  品目　　：${i.item || '—'}
  数量　　：${i.quantity || '—'}
  納入場所：${i.place || '—'}
  希望納期：${i.deadline || '—'}

3. 仕様
${(i.spec || '別途協議').split('\n').map(l => '  ' + l).join('\n')}

4. 要件一覧（各項目について対応可否をご回答ください）
${reqLines}

5. その他の要望
${(i.other || '特になし').split('\n').map(l => '  ' + l).join('\n')}

6. 回答方法
  ・添付の見積フォーマットに沿って、本ツールの「見積回答」画面からご回答ください。
  ・金額は税抜でご記入ください。月額の場合は契約期間もご記入ください。
  ・要件を満たせない項目は、代替案があればあわせてご提案ください。

7. スケジュール
  質問受付期限：${s.qa}（チャットでお問い合わせください）
  見積回答期限：${s.answer}
  選定結果の連絡：${s.approve} 頃

8. 留意事項
  ・本依頼は発注を確約するものではありません。
  ・本依頼書の内容は第三者へ開示しないでください。
`;
}

function buildLetter(c) {
  const s = c.schedule || proposeSchedule(c);
  return `件名：【見積のご依頼】${c.title.replace('【サンプル】', '')}

ご担当者様

いつもお世話になっております。${c.dept || '調達部門'}の${c.owner || '担当者'}です。
下記の件につきまして、お見積りをお願いしたくご連絡いたしました。

■ 案件：${c.title.replace('【サンプル】', '')}
■ 内容：添付の見積依頼書（RFP）をご確認ください
■ 回答方法：見積フォーマットに沿って、本ツールの見積回答画面からご回答ください
■ 質問受付期限：${s.qa}
■ 見積回答期限：${s.answer}

ご不明な点は、案件チャットからお問い合わせください。
よろしくお願いいたします。
`;
}

// ---------- 描画 ----------
function navActive(it) {
  const c = currentCase(), wizardStep = state.page === 'rfp' && c ? c.step : -1;
  if (it.jump !== undefined) return wizardStep === it.jump;
  if (it.id === 'rfp') return state.page === 'rfp' && wizardStep !== 3 && wizardStep !== 4;
  return it.id === state.page;
}
function renderSidebar() {
  $('#sidebar').innerHTML = `
    <div class="brand"><span class="brand-mark">P&amp;D</span><span>AI Sourcing</span></div>
    <div class="side-role">${esc(ROLES[state.role].name)}</div>
    <nav>${[...MENUS[state.role], GUIDE_MENU].map(g => `
      <div class="nav-group">
        <div class="nav-group-title">${g.group}</div>
        ${g.sections.map(s => `
          ${s.label ? `<div class="nav-section">${esc(s.label)}</div>` : ''}
          ${s.items.map(it => `<button class="nav-item${navActive(it) ? ' active' : ''}${s.label ? ' sub' : ''}" data-nav="${it.id}">
            <span>${esc(it.label)}</span></button>`).join('')}
        `).join('')}
      </div>`).join('')}
    </nav>`;
}

function renderRoleSwitch() {
  const sup = state.role === 'SUP' && typeof supIdentity === 'function' ? supIdentity() : '';
  $('#roleSwitch').innerHTML = `<div class="seg" role="group" aria-label="利用者の役割">${Object.entries(ROLES).map(([k, r]) =>
    `<button class="${state.role === k ? 'on' : ''}" data-role="${k}" title="${esc(r.name)}">${esc(r.label)}</button>`).join('')}</div>${sup}`;
}

function render() {
  renderSidebar();
  renderRoleSwitch();
  const found = findMenuItem(state.page) || findMenuItem(firstPage(state.role));
  const c = currentCase();
  const stepItem = state.page === 'rfp' && c ? MENUS.BUY[0].sections[0].items.find(it => it.jump === c.step) : null;
  $('#crumb').innerHTML = [ROLES[state.role].label, found.g.group, found.s.label, (stepItem || found.it).label, c && state.page === 'rfp' ? c.title : null]
    .filter(Boolean).map(esc).join(' <span class="sep">›</span> ');
  const view = $('#view');
  let html;
  if (PAGES[state.page]) html = PAGES[state.page].render();
  else if (!c) html = renderCaseList();
  else html = renderWizard(c);
  const agentKey = state.page === 'rfp' && c ? STEP_AGENT[c.step] : found.it.agent;
  view.innerHTML = html + (agentKey && typeof agentPanel === 'function' && !state.busy ? agentPanel(agentKey) : '');
  const key = state.role + ':' + state.page + ':' + (state.caseId || '') + ':' + (c ? c.step : '');
  if (render.lastKey !== key) view.scrollTop = 0;
  render.lastKey = key;
}

function caseStatus(c) {
  if (c.sentAt) return { text: `RFP送付済（${c.sentAt}）`, cls: 'ok' };
  return { text: `${c.step + 1}. ${STEPS[c.step]}`, cls: '' };
}

function renderCaseList() {
  const rows = state.cases.map(c => {
    const st = caseStatus(c);
    return `<tr>
      <td><button class="link" data-open="${c.id}">${esc(c.title || '（無題）')}</button></td>
      <td>${esc(c.info ? c.info.category : (c.category || '未設定'))}</td>
      <td><span class="chip ${st.cls}">${esc(st.text)}</span></td>
      <td>${esc(c.updated)}</td>
      <td class="right"><button class="btn small ghost" data-delete="${c.id}" aria-label="${esc(c.title)}を削除">削除</button></td>
    </tr>`;
  }).join('');
  return `
    <div class="page-head">
      <div><h1>RFP作成</h1><p class="muted">希望や課題を文章で入力すると、AIが要件を確認・整理し、依頼先の提案、スケジュール提案、RFPと見積フォーマットの作成、送付までを支援します。</p></div>
      <div class="actions no-margin"><button class="btn ghost" data-a="reset-demo">デモデータを初期化</button><button class="btn primary" data-new>＋ 新規見積依頼</button></div>
    </div>
    <div class="card">
      <h2>見積依頼案件</h2>
      ${state.cases.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>案件名</th><th>カテゴリ</th><th>状況</th><th>更新日</th><th></th></tr></thead>
        <tbody>${rows}</tbody></table></div>`
      : `<div class="empty">まだ案件がありません。「新規見積依頼」から作成してください。</div>`}
    </div>`;
}

function renderWizard(c) {
  const stepper = STEPS.map((s, i) => `
    <li class="${i === c.step ? 'current' : i < c.step ? 'done' : ''}">
      <button ${i <= c.maxStep ? `data-step="${i}"` : 'disabled'}><span class="num">${i < c.step ? '✓' : i + 1}</span><span>${s}</span></button>
    </li>`).join('');
  const body = [stepInput, stepInfo, stepMatrix, stepCandidates, stepSchedule, stepRfx][c.step](c);
  return `<ol class="stepper">${stepper}</ol>${state.busy ? renderBusy() : body}`;
}

function renderBusy() {
  return `<div class="card busy"><div class="spinner"></div><div><strong>${esc(state.busy.title)}</strong>
    <ul>${state.busy.lines.map((l, i) => `<li class="${i < state.busy.at ? 'done' : i === state.busy.at ? 'now' : ''}">${esc(l)}</li>`).join('')}</ul></div></div>`;
}

// 手順1: 希望要件相談（①）と現行契約の入力（②）
function stepInput(c) {
  return `<div class="card">
    <h2>新規見積依頼</h2>
    <div class="grid2">
      <label>案件名<span class="req">必須</span><input id="f-title" value="${esc(c.title)}" placeholder="例：新入社員向けノートPC調達"></label>
      <label>対象カテゴリ<select id="f-category">
        <option value="">AIに判定させる</option>
        ${Object.keys(CATEGORIES).map(k => `<option${c.category === k ? ' selected' : ''}>${k}</option>`).join('')}
      </select></label>
      <label>依頼部門<input id="f-dept" value="${esc(c.dept)}" placeholder="例：情報システム部"></label>
      <label>担当者<input id="f-owner" value="${esc(c.owner)}" placeholder="例：調達 太郎"></label>
    </div>
    <label class="block">希望・課題（調達の目的や条件を自由に記入）<span class="req">必須</span>
      <textarea id="f-text" rows="6" placeholder="何を、いくつ、いつまでに、どこへ、どんな条件で調達したいか、困っていることなどを文章で入力してください。">${esc(c.requestText)}</textarea>
    </label>
    <label class="block">現行の契約・請求の内容（任意）<span class="opt">請求書や契約書の該当部分を貼り付け</span>
      <textarea id="f-current" rows="3" placeholder="例：株式会社〇〇と契約中。月額45万円、2027年3月31日まで、自動更新あり。">${esc(c.currentText)}</textarea>
    </label>
    <div class="actions">
      <button class="btn ghost" data-sample>サンプル文を入れる</button>
      <span class="spacer"></span>
      <button class="btn ghost" data-back-list>一覧へ戻る</button>
      <button class="btn primary" data-act="structure">✦ AIで要件を確認する</button>
    </div>
  </div>`;
}

// 手順2: 必要要件項目抽出（③）・不足情報確認（④）・要件妥当性チェック（⑤）
function stepInfo(c) {
  const i = c.info, r = reviewRequest(c);
  const field = (key, label, multi) => `<label class="${r.missing.some(m => m.key === key) ? 'miss' : ''}">${label}${multi
    ? `<textarea data-info="${key}" rows="3">${esc(i[key])}</textarea>`
    : `<input data-info="${key}" value="${esc(i[key])}">`}</label>`;
  const lv = { ok: '✓', na: '？', ng: '！' };
  return `<div class="split">
    <div>
      <div class="card">
        <h2>入力した希望・課題</h2>
        <p class="quote">${esc(c.requestText)}</p>
        <button class="btn small ghost" data-step="0">入力内容を修正する</button>
      </div>
      ${r.cur ? `<div class="card">
        <h2><span class="ai">✦ AI</span> 現行の取引条件</h2>
        <dl class="dl">
          <dt>現行の取引先</dt><dd>${esc(r.cur.supplier || '読み取れませんでした')}</dd>
          <dt>金額</dt><dd>${r.cur.amount ? `${r.cur.monthly ? '月額 ' : ''}${yen(r.cur.amount)}${r.cur.monthly ? `（年間 ${yen(r.cur.annual)}）` : ''}` : '読み取れませんでした'}</dd>
          <dt>契約期間</dt><dd>${esc(r.cur.term || '読み取れませんでした')}</dd>
          <dt>更新</dt><dd>${esc(r.cur.renew)}</dd>
        </dl>
        <p class="muted small-text">年間費用は比較表の基準金額（現行コスト）に使います。</p>
      </div>` : ''}
      <div class="card ai-panel">
        <h2><span class="ai">✦ AI</span> 要件の妥当性チェック</h2>
        <ul class="issues">${r.issues.map(x => `<li class="lv-${x.level}"><span class="st ${x.level}">${lv[x.level]}</span>${esc(x.text)}</li>`).join('')}</ul>
      </div>
    </div>
    <div>
      <div class="card">
        <h2><span class="ai">✦ AI</span> 依頼情報（必要項目）</h2>
        <p class="muted">カテゴリに応じて、見積依頼に必要な項目を抜き出しました。色付きの欄は読み取れなかった項目です。</p>
        <div class="grid2">
          <label>カテゴリ<select data-info="category">${Object.keys(CATEGORIES).map(k => `<option${i.category === k ? ' selected' : ''}>${k}</option>`).join('')}</select></label>
          ${field('item', '品目')}
          ${field('quantity', '数量')}
          <label class="${r.missing.some(m => m.key === 'deadline') ? 'miss' : ''}">希望納期<input type="date" data-info="deadline" value="${esc(i.deadline)}"></label>
          ${field('budget', '予算（社内用・RFPには記載しません）')}
          ${field('place', '納入場所')}
        </div>
        ${field('purpose', '目的', true)}
        ${field('spec', '仕様', true)}
        ${field('other', 'その他の要望', true)}
      </div>
      <div class="card">
        <h2><span class="ai">✦ AI</span> 確認したいこと</h2>
        ${r.missing.length ? `<div class="label">読み取れなかった項目</div><ul class="tight">${r.missing.map(m => `<li>${esc(m.label)}：${esc(m.q)}</li>`).join('')}</ul>` : ''}
        <div class="label">${esc(i.category)}の見積で確認しておきたいこと</div>
        ${r.asks.map(a => `<label>${esc(a.q)}<input data-ans="${a.id}" value="${esc(a.a)}" placeholder="回答を入力（RFPの「その他の要望」に反映）"></label>`).join('')}
        <div class="actions"><span class="spacer"></span>
          <button class="btn primary" data-act="matrix">✦ 要件マトリクスを作成</button></div>
      </div>
    </div>
  </div>`;
}

// 手順3: 必要要件項目抽出（③）の結果を要件マトリクスとして確定
function stepMatrix(c) {
  const cats = [...new Set(c.matrix.map(r => r.cat))];
  const must = c.matrix.filter(r => r.level === '必須').length;
  return `<div class="card">
    <div class="card-head">
      <h2><span class="ai">✦ AI</span> 要件マトリクス</h2>
      <div class="chips"><span class="chip">全${c.matrix.length}件</span><span class="chip must">必須 ${must}</span><span class="chip">希望 ${c.matrix.length - must}</span>
        ${c.matrixFixed ? '<span class="chip ok">確定済</span>' : '<span class="chip warn">未確定</span>'}</div>
    </div>
    <p class="muted">要件をカテゴリ別・条件別に整理しました。行の追加・修正・削除ができます。確定すると依頼先の提案に進みます。</p>
    <div class="table-wrap"><table class="table matrix">
      <thead><tr><th style="width:13%">カテゴリ</th><th style="width:17%">要件</th><th>条件</th><th style="width:96px">区分</th><th style="width:60px"></th></tr></thead>
      <tbody>${c.matrix.map((r, n) => `<tr>
        <td><input data-m="${n}:cat" value="${esc(r.cat)}" list="catlist" aria-label="カテゴリ"></td>
        <td><input data-m="${n}:req" value="${esc(r.req)}" aria-label="要件"></td>
        <td><input data-m="${n}:cond" value="${esc(r.cond)}" aria-label="条件"></td>
        <td><select data-m="${n}:level" class="${r.level === '必須' ? 'must' : ''}" aria-label="区分"><option${r.level === '必須' ? ' selected' : ''}>必須</option><option${r.level === '希望' ? ' selected' : ''}>希望</option></select></td>
        <td class="right"><button class="btn small ghost" data-mdel="${n}" aria-label="行を削除">✕</button></td>
      </tr>`).join('')}</tbody>
    </table></div>
    <datalist id="catlist">${cats.map(k => `<option value="${esc(k)}">`).join('')}</datalist>
    <div class="actions">
      <button class="btn ghost" data-madd>＋ 行を追加</button>
      <button class="btn ghost" data-act="rematrix">↻ 再生成</button>
      <span class="spacer"></span>
      <button class="btn primary" data-act="search">要件を確定して依頼先を提案</button>
    </div>
  </div>`;
}

// 手順4: 見積依頼先調査結果FB（⑧）・見積依頼先選定（⑨）
function filteredCandidates(c) {
  const f = c.filters || {}, left = daysLeft(c);
  return c.candidates.filter(x => {
    const s = SUPPLIERS.find(k => k.id === x.id);
    if (f.deals && s.deals === 0) return false;
    if (f.nation && s.area !== '全国') return false;
    if (f.lead && left !== null && s.lead > left) return false;
    if (f.min && x.score < +f.min) return false;
    return true;
  });
}
function profileSheet(s) {
  const p = SUPPLIER_PROFILE[s.id] || {};
  return `<details class="profile"><summary>プロフィールシート</summary><dl class="dl">
    <dt>所在地</dt><dd>${esc(p.hq || '—')}</dd><dt>規模</dt><dd>${esc(p.size || '—')}</dd><dt>創業</dt><dd>${p.since || '—'}年</dd>
    <dt>主な取扱</dt><dd>${esc([...s.cats, ...s.sub].join('、'))}</dd><dt>対応エリア</dt><dd>${esc(s.area)}</dd>
    <dt>対応できること</dt><dd>${esc(s.caps.map(id => (CAPS.find(k => k.id === id) || {}).label).join('、'))}</dd>
    <dt>当社との取引</dt><dd>${s.deals}件（社内評価 ${s.rating.toFixed(1)}）</dd></dl></details>`;
}
function stepCandidates(c) {
  if (!c.candidates.length) {
    return `<div class="card"><h2>依頼先の候補</h2><div class="empty">カテゴリ「${esc(c.info.category)}」に該当する取引先がマスタに見つかりませんでした。</div></div>`;
  }
  const sup = id => SUPPLIERS.find(s => s.id === id), f = c.filters || {};
  const list = filteredCandidates(c);
  const top = c.candidates[0];
  const avgFit = Math.round(c.candidates.reduce((a, x) => a + x.fit, 0) / c.candidates.length);
  const minLead = Math.min(...c.candidates.map(x => sup(x.id).lead));
  const cards = list.map(x => {
    const s = sup(x.id), on = c.selected.includes(x.id);
    const tone = x.score >= 80 ? 'hi' : x.score >= 65 ? 'mid' : 'lo';
    return `<div class="cand ${on ? 'on' : ''}">
      <div class="cand-head">
        <div class="score ${tone}" title="AI評価スコア"><b>${x.score}</b><span>スコア</span></div>
        <div class="cand-title"><h3>${esc(s.name)}${x.id === top.id ? '<span class="chip ok">AI推奨</span>' : ''}</h3><p class="muted">${esc(s.note)}</p></div>
        <label class="pick"><input type="checkbox" data-pick="${x.id}" ${on ? 'checked' : ''}> 見積を依頼</label>
      </div>
      <div class="kpis">
        <div><span>条件適合率</span><b>${x.fit}%</b><div class="bar"><i style="width:${x.fit}%"></i></div></div>
        <div><span>リードタイム</span><b>${s.lead}日</b></div>
        <div><span>取引実績</span><b>${s.deals}件</b></div>
        <div><span>社内評価</span><b>${s.rating.toFixed(1)}</b></div>
        <div><span>対応エリア</span><b>${esc(s.area)}</b></div>
      </div>
      <div class="reasons"><div class="label"><span class="ai">✦ AI</span> 推奨根拠</div>
        <ul>${x.reasons.map(r => `<li>${esc(r)}</li>`).join('')}${x.risks.map(r => `<li class="risk">注意：${esc(r)}</li>`).join('')}</ul></div>
      ${profileSheet(s)}
    </div>`;
  }).join('');
  const mark = { ok: '<span class="st ok">○ 充足</span>', ng: '<span class="st ng">× 未対応</span>', na: '<span class="st na">— 要確認</span>' };
  const shown = c.selected.length ? c.candidates.filter(x => c.selected.includes(x.id)) : list;
  const fb = c.selected.length < 3 ? `相見積の目安は3社以上です。現在${c.selected.length}社を選択しています。` : `${c.selected.length}社を選択しています。相見積の社数は十分です。`;
  return `
    <div class="kpi-row">
      <div class="card kpi"><span>候補企業</span><b>${c.candidates.length}社</b><small>絞り込み後 ${list.length}社</small></div>
      <div class="card kpi"><span>最高スコア</span><b>${top.score}</b><small>${esc(sup(top.id).name)}</small></div>
      <div class="card kpi"><span>平均 条件適合率</span><b>${avgFit}%</b><small>要件マトリクスに対して</small></div>
      <div class="card kpi"><span>最短リードタイム</span><b>${minLead}日</b><small>${c.info.deadline ? `希望納期 ${esc(c.info.deadline)}` : '希望納期 未設定'}</small></div>
    </div>
    <div class="card">
      <div class="card-head"><h2><span class="ai">✦ AI</span> 見積回答依頼先の提案</h2><button class="btn small ghost" data-act="search">↻ 再調査</button></div>
      <p class="muted">P&amp;D保有データから候補を抽出し、スコアを付けました。スコア＝条件適合率（50）＋社内評価（20）＋納期適合（12）＋取引実績（10）＋カテゴリ適合（8）。</p>
      <div class="filters"><span class="muted small-text">調査の絞り込み</span>
        <label class="check"><input type="checkbox" data-filter="deals" ${f.deals ? 'checked' : ''}>取引実績あり</label>
        <label class="check"><input type="checkbox" data-filter="nation" ${f.nation ? 'checked' : ''}>全国対応</label>
        <label class="check"><input type="checkbox" data-filter="lead" ${f.lead ? 'checked' : ''}>希望納期に間に合う</label>
        <label class="check">最低スコア<select data-filter="min" class="mini">${['', 60, 70, 80].map(v => `<option value="${v}"${String(f.min || '') === String(v) ? ' selected' : ''}>${v || '指定なし'}</option>`).join('')}</select></label>
      </div>
      <div class="cands">${cards || '<div class="empty">条件に合う候補がありません。絞り込みを緩めてください。</div>'}</div>
    </div>
    <div class="card">
      <h2>条件・評価情報の確認${c.selected.length ? '（選択中の企業）' : '（候補）'}</h2>
      <div class="table-wrap"><table class="table compare">
        <thead><tr><th>要件</th><th>区分</th>${shown.map(x => `<th>${esc(sup(x.id).name)}</th>`).join('')}</tr></thead>
        <tbody>${c.matrix.map((r, n) => `<tr><td><b>${esc(r.req)}</b><div class="muted small-text">${esc(r.cond)}</div></td>
          <td><span class="chip ${r.level === '必須' ? 'must' : ''}">${r.level}</span></td>
          ${shown.map(x => `<td>${mark[x.checks[n]] || mark.na}</td>`).join('')}</tr>`).join('')}
          <tr class="total"><td colspan="2">AI評価スコア</td>${shown.map(x => `<td><b>${x.score}</b></td>`).join('')}</tr>
        </tbody></table></div>
      <p class="muted small-text">「要確認」は取引先マスタでは判定できない要件です。見積回答で確認してください。</p>
      <div class="actions"><span class="chip ${c.selected.length >= 3 ? 'ok' : 'warn'}">${esc(fb)}</span><span class="spacer"></span>
        <button class="btn primary" data-act="toSchedule" ${c.selected.length ? '' : 'disabled'}>選択した企業でスケジュールを提案</button></div>
    </div>`;
}

// 手順5: 見積取得スケジュール提案（⑩）
function stepSchedule(c) {
  const s = c.schedule, risk = scheduleRisk(c);
  const span = Math.max(1, (new Date(s.delivery) - new Date(s.send)) / 86400000);
  const pos = d => Math.max(0, Math.min(100, (new Date(d) - new Date(s.send)) / 86400000 / span * 100));
  return `<div class="card">
    <div class="card-head"><h2><span class="ai">✦ AI</span> 見積取得スケジュールの提案</h2>
      <div class="chips">${s.short ? '<span class="chip warn">短縮案</span>' : '<span class="chip">標準案</span>'}</div></div>
    <p class="muted">希望納期（${esc(c.info.deadline || '未設定')}）と依頼先のリードタイム（最長${maxLead(c)}日）から逆算しました。日付は変更できます。</p>
    ${risk ? `<div class="notice ng">このスケジュールでは、発注（${s.order}）から最長リードタイムで納品が ${risk.arrive} になり、希望納期を${risk.over}日超えます。短縮案を検討してください。</div>`
      : c.info.deadline ? `<div class="notice ok">発注から最長リードタイムでも、希望納期に間に合う見込みです。</div>` : ''}
    <div class="timeline">${SCHEDULE_STEPS.map(([k, label]) => `<div class="tl-item" style="left:${pos(s[k])}%"><i></i><span>${label}</span></div>`).join('')}</div>
    <div class="table-wrap"><table class="table sched">
      <thead><tr><th>工程</th><th>日付</th><th>内容</th></tr></thead>
      <tbody>${SCHEDULE_STEPS.map(([k, label]) => `<tr><td><b>${label}</b></td>
        <td><input type="date" data-sched="${k}" value="${esc(s[k])}" aria-label="${label}"></td>
        <td class="small-text muted">${{ send: '依頼先へRFP・見積フォーマットを送付', qa: '依頼先からの質問を受け付ける期限', answer: '見積回答の提出期限', eval: '比較表を作成し、評価する', approve: '稟議を起案し、決裁を得る', order: '採用先へ発注する', delivery: c.info.deadline ? '希望納期' : '想定納期（最長リードタイムから算出）' }[k]}</td></tr>`).join('')}</tbody>
    </table></div>
    <div class="actions">
      <button class="btn ghost" data-act="reschedule">↻ 標準案に戻す</button>
      <button class="btn ghost" data-act="shortSchedule">短縮案を作る</button>
      <span class="spacer"></span>
      <button class="btn primary" data-act="rfx">RFPと見積フォーマットを作成</button>
    </div>
  </div>`;
}

// 手順6: 要件化資料作成（⑥）・見積フォーマット作成（⑦）・依頼文作成（⑪）
function stepRfx(c) {
  const tab = ui.rfxTab || 'rfp', fmt = buildFormat(c);
  const tabBtn = (id, label) => `<button class="tab${tab === id ? ' on' : ''}" data-a="rfxtab" data-v="${id}">${label}</button>`;
  let body;
  if (tab === 'rfp') body = `<textarea id="f-rfp" class="doc" rows="26" spellcheck="false" aria-label="RFP">${esc(c.rfp)}</textarea>`;
  else if (tab === 'letter') body = `<textarea id="f-letter" class="doc" rows="18" spellcheck="false" aria-label="依頼文">${esc(c.letter)}</textarea>`;
  else body = `<p class="muted">確定した要件に対応する見積回答の書式です。依頼先はこの書式に沿って「見積回答」画面から回答します。</p>
    <div class="table-wrap"><table class="table fmt">
      <thead><tr><th colspan="4">A. 見積明細（税抜）</th></tr><tr><th>項目</th><th>数量</th><th>単価・金額</th><th>備考</th></tr></thead>
      <tbody>${fmt.lines.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.qty)}</td><td class="blank">（記入）</td><td class="small-text muted">${esc(l.note)}</td></tr>`).join('')}</tbody>
      <thead><tr><th colspan="4">B. 条件</th></tr></thead>
      <tbody>${fmt.conds.map(([k, v]) => `<tr><td>${esc(k)}</td><td colspan="2" class="blank">（記入）</td><td class="small-text muted">${esc(v)}</td></tr>`).join('')}</tbody>
      <thead><tr><th colspan="4">C. 要件への回答（充足／不充足／要確認 と補足）</th></tr></thead>
      <tbody>${fmt.reqs.map(r => `<tr><td>${esc(r.req)} <span class="chip ${r.level === '必須' ? 'must' : ''}">${r.level}</span></td><td colspan="2" class="blank">（選択・補足）</td><td class="small-text muted">${esc(r.cond)}</td></tr>`).join('')}</tbody>
    </table></div>`;
  const sent = !!c.sentAt;
  return `<div class="card">
    <div class="card-head"><h2><span class="ai">✦ AI</span> RFx作成</h2>
      <div class="chips">${c.selected.map(id => `<span class="chip">${esc(SUPPLIERS.find(s => s.id === id).name)}</span>`).join('')}</div></div>
    ${sent ? `<div class="notice ok">${c.sentAt} に${c.selected.length}社へ送付しました。回答状況は「比較表生成」で確認できます。依頼先の画面は、上部の「SUP」に切り替えると確認できます。</div>`
      : '<p class="muted">生成結果は編集できます。内容を確認してから送付してください。</p>'}
    <div class="tabs">${tabBtn('rfp', 'RFP（見積依頼書）')}${tabBtn('fmt', '見積フォーマット')}${tabBtn('letter', '依頼文')}</div>
    ${body}
    <div class="actions">
      <button class="btn ghost" data-act="rerfx">↻ 再生成</button>
      <span class="spacer"></span>
      <button class="btn ghost" data-copy>コピー</button>
      <button class="btn ghost" data-download>${tab === 'fmt' ? 'CSVで保存' : 'テキストで保存'}</button>
      <button class="btn primary" data-act="send">${sent ? '一覧へ戻る' : `${c.selected.length}社へ送付する`}</button>
    </div>
  </div>`;
}

// ---------- 操作 ----------
function touch(c) { c.updated = today(); saveCases(); }

function goStep(c, n) { c.step = n; c.maxStep = Math.max(c.maxStep, n); touch(c); render(); }

// 擬似的なAI処理中表示を出してから次の処理を行う。lines にはエージェント名を入れる
function runBusy(title, lines, done) {
  state.busy = { title, lines, at: 0 };
  render();
  const tick = () => {
    state.busy.at += 1;
    if (state.busy.at >= lines.length) { state.busy = null; done(); return; }
    render(); setTimeout(tick, 420);
  };
  setTimeout(tick, 420);
}

function readInputForm(c) {
  c.title = $('#f-title').value.trim();
  c.category = $('#f-category').value;
  c.dept = $('#f-dept').value.trim();
  c.owner = $('#f-owner').value.trim();
  c.requestText = $('#f-text').value.trim();
  c.currentText = $('#f-current').value.trim();
}
// 確認事項への回答を「その他の要望」に反映する
function mergeAnswers(c) {
  const r = reviewRequest(c), lines = r.asks.filter(a => a.a.trim()).map(a => `${a.q.replace(/[？?]$/, '')}：${a.a.trim()}`);
  const base = (c.info.other || '').split('\n').filter(l => !r.asks.some(a => l.startsWith(a.q.replace(/[？?]$/, '') + '：')));
  c.info.other = [...base.filter(Boolean), ...lines].join('\n');
}
function newCase() {
  return { id: 'c' + Date.now(), v: 2, title: '', category: '', dept: '', owner: '', requestText: '', currentText: '', answers: {}, info: null,
    matrix: [], matrixFixed: false, candidates: [], selected: [], filters: {}, schedule: null, rfp: '', letter: '', sentAt: '', responses: {},
    step: 0, maxStep: 0, done: false, updated: today() };
}

const actions = {
  structure(c) {
    readInputForm(c);
    if (!c.title || !c.requestText) { toast('案件名と希望・課題を入力してください'); saveCases(); return; }
    runBusy('要件確認エージェントが内容を確認しています', ['①希望要件相談エージェント：希望と課題を読み取り', '②現行契約・取引条件整理エージェント：現行条件を整理',
      '③必要要件項目抽出エージェント：見積に必要な項目を抽出', '④不足情報確認エージェント：不足している情報を確認', '⑤要件妥当性チェックエージェント：矛盾や実現性を確認'], () => {
      c.info = structureRequest(c);
      const cur = parseCurrentTerms(c.currentText);
      c.info.currentCost = cur && cur.annual ? cur.annual : 0;
      c.matrix = []; c.matrixFixed = false; c.candidates = []; c.selected = []; c.schedule = null; c.rfp = ''; c.letter = ''; c.done = false;
      c.maxStep = 1; goStep(c, 1);
    });
  },
  matrix(c) {
    mergeAnswers(c);
    if (c.matrix.length) { goStep(c, 2); return; }
    actions.rematrix(c);
  },
  rematrix(c) {
    runBusy('要件マトリクスを作成しています', ['③必要要件項目抽出エージェント：カテゴリ別の標準要件を参照', '依頼情報を条件に反映', '必須／希望を区分'], () => {
      c.matrix = buildMatrix(c); c.matrixFixed = false; goStep(c, 2);
    });
  },
  search(c) {
    c.matrix = c.matrix.filter(r => r.req.trim() || r.cond.trim());
    if (!c.matrix.length) { toast('要件を1件以上入力してください'); render(); return; }
    c.matrixFixed = true;
    runBusy('依頼先提案エージェントが候補を調査しています', ['確定した調達条件を読み込み', 'P&D保有の取引先データと照合', '⑧見積依頼先調査結果FBエージェント：スコアリング案を作成', '⑨見積依頼先選定エージェント：適合性を評価'], () => {
      c.candidates = evaluateSuppliers(c);
      c.selected = c.selected.filter(id => c.candidates.some(x => x.id === id));
      goStep(c, 3);
    });
  },
  toSchedule(c) {
    if (c.schedule && c.maxStep >= 4) { goStep(c, 4); return; }
    runBusy('スケジュール提案エージェントが日程を組んでいます', ['希望納期と依頼先のリードタイムを確認', '⑩見積取得スケジュール提案エージェント：依頼・回答期限を逆算'], () => {
      c.schedule = proposeSchedule(c); goStep(c, 4);
    });
  },
  reschedule(c) { c.schedule = proposeSchedule(c); touch(c); render(); },
  shortSchedule(c) { c.schedule = proposeSchedule(c, true); touch(c); render(); toast('各工程を短縮した案を作成しました'); },
  rfx(c) {
    if (c.rfp && !confirm('作成済みのRFPを、現在の内容で作り直しますか？\n（キャンセルすると作成済みのRFPを開きます）')) { goStep(c, 5); return; }
    actions.rerfx(c);
  },
  rerfx(c) {
    runBusy('RFx作成エージェントが資料を作成しています', ['⑥要件化資料作成エージェント：RFPにまとめる', '⑦見積フォーマット作成エージェント：回答書式を作成', '⑪見積依頼文作成エージェント：依頼文を作成'], () => {
      c.rfp = buildRfp(c); c.letter = buildLetter(c); goStep(c, 5);
    });
  },
  send(c) {
    if (c.sentAt) { state.caseId = null; render(); return; }
    if (!confirm(`${c.selected.length}社へRFPと見積フォーマットを送付します。よろしいですか？\n（プロトタイプのため、実際には送信されません）`)) return;
    c.sentAt = today(); c.done = true;
    c.responses = c.responses || {};
    for (const id of c.selected) if (!c.responses[id]) c.responses[id] = { status: '未回答' };
    touch(c); render(); toast(`${c.selected.length}社へ送付しました`);
  },
};

// サイドメニューの「依頼先提案」「スケジュール提案」は、該当する手順まで進んだ直近の案件を開く
function jumpTo(step) {
  const c = state.cases.find(x => x.maxStep >= step && !x.sentAt) || state.cases.find(x => x.maxStep >= step);
  state.page = 'rfp';
  if (!c) { state.caseId = null; render(); toast(step === 3 ? '要件マトリクスを確定した案件がありません' : '依頼先を選んだ案件がありません'); return; }
  state.caseId = c.id; c.step = step; render();
}

document.addEventListener('click', e => {
  const t = e.target.closest('button, [data-nav]');
  if (!t || state.busy) return;
  const d = t.dataset, c = currentCase();
  if (t.id === 'menuBtn') { document.body.classList.toggle('nav-open'); return; }
  if (d.role) {
    state.role = d.role; state.page = firstPage(d.role); state.caseId = null;
    try { localStorage.setItem(ROLE_KEY, d.role); } catch (err) { /* 保存できなくても継続 */ }
    render(); return;
  }
  if (d.nav) {
    document.body.classList.remove('nav-open');
    const it = findMenuItem(d.nav).it;
    if (it.jump !== undefined) { jumpTo(it.jump); return; }
    state.page = d.nav; state.caseId = null; render();
  }
  else if ('new' in d) { const nc = newCase(); state.cases.unshift(nc); state.caseId = nc.id; saveCases(); render(); }
  else if (d.open) { state.caseId = d.open; render(); }
  else if (d.delete) {
    const target = state.cases.find(x => x.id === d.delete);
    if (confirm(`案件「${target.title || '（無題）'}」を削除しますか？`)) { state.cases = state.cases.filter(x => x !== target); saveCases(); render(); }
  }
  else if (!c || state.page !== 'rfp') return;
  else if ('backList' in d) { readInputForm(c); if (!c.title && !c.requestText) state.cases = state.cases.filter(x => x !== c); saveCases(); state.caseId = null; render(); }
  else if ('sample' in d) { if (!$('#f-title').value) $('#f-title').value = '新入社員向けノートPC調達'; $('#f-text').value = SAMPLE_REQUEST; }
  else if (d.step !== undefined) { if (c.step === 0) readInputForm(c); if (c.step === 1) mergeAnswers(c); goStep(c, +d.step); }
  else if (d.act) actions[d.act](c);
  else if ('madd' in d) { c.matrix.push({ cat: 'その他', req: '', cond: '', level: '希望' }); c.matrixFixed = false; touch(c); render(); }
  else if (d.mdel !== undefined) { c.matrix.splice(+d.mdel, 1); c.matrixFixed = false; touch(c); render(); }
  else if ('copy' in d) {
    const el = $('#f-rfp') || $('#f-letter'), text = el ? el.value : fmtCsv(c);
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('コピーしました'), () => { if (el) el.select(); toast('コピーできませんでした。選択して Ctrl+C でコピーしてください'); });
  }
  else if ('download' in d) {
    const tab = ui.rfxTab || 'rfp', name = c.title.replace('【サンプル】', '') || '見積依頼';
    if (tab === 'fmt') download(`見積フォーマット_${name}.csv`, '﻿' + fmtCsv(c), 'text/csv');
    else download(`${tab === 'rfp' ? 'RFP' : '依頼文'}_${name}.txt`, (tab === 'rfp' ? $('#f-rfp') : $('#f-letter')).value);
  }
});

function fmtCsv(c) {
  const f = buildFormat(c), q = v => `"${String(v).replace(/"/g, '""')}"`, rows = [['区分', '項目', '数量・条件', '回答欄', '備考']];
  f.lines.forEach(l => rows.push(['見積明細', l.name, l.qty, '', l.note]));
  f.conds.forEach(([k, v]) => rows.push(['条件', k, '', '', v]));
  f.reqs.forEach(r => rows.push([`要件（${r.level}）`, r.req, r.cond, '', '充足／不充足／要確認']));
  return rows.map(r => r.map(q).join(',')).join('\r\n');
}

// 入力内容は画面を作り直さずに保存する
document.addEventListener('input', e => {
  const c = currentCase(), d = e.target.dataset;
  if (!c || state.page !== 'rfp') return;
  if (d.info) { c.info[d.info] = e.target.value; touch(c); }
  else if (d.ans) { c.answers = c.answers || {}; c.answers[d.ans] = e.target.value; touch(c); }
  else if (d.m) {
    const [n, key] = d.m.split(':');
    c.matrix[+n][key] = e.target.value; c.matrixFixed = false; touch(c);
    if (key === 'level') e.target.classList.toggle('must', e.target.value === '必須');
  }
  else if (e.target.id === 'f-rfp') { c.rfp = e.target.value; touch(c); }
  else if (e.target.id === 'f-letter') { c.letter = e.target.value; touch(c); }
});

document.addEventListener('change', e => {
  const c = currentCase(), d = e.target.dataset;
  if (!c || state.page !== 'rfp') return;
  if (d.pick) {
    c.selected = e.target.checked ? [...c.selected, d.pick] : c.selected.filter(id => id !== d.pick);
    touch(c); render();
  } else if (d.filter) {
    c.filters = c.filters || {};
    c.filters[d.filter] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    touch(c); render();
  } else if (d.sched) {
    c.schedule[d.sched] = e.target.value; touch(c); render();
  } else if (d.info === 'category') {
    // カテゴリを変えたら、要件マトリクス以降は作り直す
    c.matrix = []; c.candidates = []; c.selected = []; c.maxStep = 1; touch(c); render();
  } else if (d.info === 'deadline' || d.info === 'budget' || d.info === 'quantity') render();
});

// 各画面のスクリプトを読み込み終えてから最初の描画を行う
document.addEventListener('DOMContentLoaded', () => { if (typeof seedSamples === 'function') seedSamples(); render(); });
