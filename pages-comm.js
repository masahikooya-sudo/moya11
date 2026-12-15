// コミュニケーション: Chat for supplier / Chat for inside（BUY）、チャット（SUP）／検索
'use strict';

// ---------- チャット ----------
// スレッド: 社外＝「案件ID:取引先ID」（BUYとSUPが同じスレッドを見る）、社内＝「案件ID:in」
// メッセージの from: buy＝調達担当、sup＝取引先、in＝社内関係者
const CHAT_KEY = 'pd-ai-sourcing-chats-v1';
let chats = {};
try { chats = JSON.parse(localStorage.getItem(CHAT_KEY)) || {}; } catch (e) { chats = {}; }
const saveChats = () => { try { localStorage.setItem(CHAT_KEY, JSON.stringify(chats)); } catch (e) { /* 保存できなくても継続 */ } };
function resetChats() { chats = {}; saveChats(); }
const nowText = () => { const d = new Date(); return `${today()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const msgFrom = (m, t) => m.from || (m.me ? 'buy' : t.sid ? 'sup' : 'in'); // 旧版のデータにも対応

// 依頼先からの最初の質問（デモ用）
const FIRST_QUESTION = {
  'IT機器': 'キッティング時にインストールするソフトウェアの一覧をいただけますでしょうか？',
  'ソフトウェア・SaaS': 'SSO連携は、どの認証基盤（IdP）との連携を想定されていますか？',
  '業務委託・役務': '作業場所は貴社内での常駐を想定されていますか？',
  'オフィス什器・備品': '搬入作業は土日でも可能でしょうか？',
  '物流・配送': '配送先の一覧はいつ頃いただけますか？',
  '印刷・販促物': '入稿データの形式を教えていただけますか？',
};

function chatThreads(mode) {
  const list = [];
  for (const c of state.cases) {
    if (mode === 'in') { if (c.info) list.push({ id: c.id + ':in', c, who: '社内関係者', sub: STAKEHOLDERS.join('・') }); continue; }
    if (!c.sentAt) continue;
    for (const sid of c.selected) {
      if (mode === 'sup' && sid !== supCurrent()) continue;
      list.push({ id: c.id + ':' + sid, c, sid, who: mode === 'sup' ? `${c.dept || '調達部門'}（${c.owner || '担当者'}）` : supplier(sid).name, sub: mode === 'sup' ? c.title : '営業担当' });
    }
  }
  return list;
}
// 初めて開くスレッドには、案件の状況に応じたやり取りを入れておく
function threadMessages(t) {
  if (chats[t.id]) return chats[t.id];
  const owner = t.c.owner || '調達担当', m = [];
  if (t.sid) {
    const r = (t.c.responses || {})[t.sid] || {}, name = supplier(t.sid).name;
    m.push({ from: 'buy', name: owner, text: `お世話になっております。「${t.c.title.replace('【サンプル】', '')}」の見積依頼書と見積フォーマットをお送りしました。ご確認をお願いいたします。`, at: `${t.c.sentAt} 10:00` });
    if (t.c.selected[0] === t.sid) m.push({ from: 'sup', name, text: FIRST_QUESTION[t.c.info.category] || '仕様について確認させてください。', at: `${addDays(t.c.sentAt, 1)} 11:20` });
    if (r.status === '提出済') m.push({ from: 'sup', name, text: '見積回答を提出しました。ご確認をお願いいたします。', at: `${r.submittedAt} 15:20` });
  } else {
    m.push({ from: 'buy', name: owner, text: `「${t.c.title.replace('【サンプル】', '')}」の調達を進めています。要件に過不足があればこのスレッドでお知らせください。`, at: `${t.c.updated} 10:00` });
    if (t.c.ringi) t.c.ringi.stake.filter(s => s.comment).forEach((s, i) => m.push({ from: 'in', name: s.name, text: s.comment, at: `${t.c.updated} ${13 + i}:10` }));
  }
  return (chats[t.id] = m);
}

// 質問意図判定（㊺・㊸）
const INTENTS = [['仕様確認', /仕様|スペック|機能|ソフト|連携|認証|IdP|対応|形式|データ/], ['納期・日程', /納期|期限|いつ|日程|スケジュール|土日|搬入/], ['価格・数量', /価格|金額|値引|数量|単価|予算|費用/],
  ['提出方法', /提出|フォーマット|書式|回答方法|見積回答/], ['契約条件', /契約|支払|保証|条件|常駐/]];
const isQuestion = t => /[？?]|でしょうか|ますか|ください/.test(t);
const intentOf = t => (INTENTS.find(([, re]) => re.test(t)) || ['その他'])[0];

// 質問回答案作成（㊻）・バイヤー向け回答案作成（㊽）
function draftReply(t, q, mode) {
  const c = t.c, i = c.info, s = c.schedule || {}, it = intentOf(q.text);
  if (mode === 'sup') {
    const r = (c.responses || {})[t.sid] || {};
    if (it === '納期・日程') return `ご質問ありがとうございます。${r.lead ? `発注から${r.lead}日で納品可能です。` : '納期は社内で確認し、改めてご回答いたします。'}`;
    if (it === '価格・数量') return 'ご質問ありがとうございます。数量・期間による割引の可否を社内で確認し、改めてご回答いたします。';
    return `ご質問ありがとうございます。確認のうえ、${addBiz(today(), 2)}までにご回答いたします。`;
  }
  if (it === '仕様確認') return `ご質問ありがとうございます。仕様は見積依頼書の「3. 仕様」「4. 要件一覧」のとおりです。${i.spec ? `（${i.spec.split('\n')[0]}）` : ''}詳細は社内で確認し、追ってご連絡いたします。`;
  if (it === '納期・日程') return `ご質問ありがとうございます。希望納期は${i.deadline || '別途ご相談'}、見積回答期限は${s.answer || '依頼書記載のとおり'}です。`;
  if (it === '価格・数量') return `ご質問ありがとうございます。数量は${i.quantity || '依頼書記載のとおり'}です。金額は見積フォーマットに沿って税抜でご提示ください。`;
  if (it === '提出方法') return `ご質問ありがとうございます。見積回答画面から、見積フォーマットに沿ってご回答ください。期限は${s.answer || '依頼書記載のとおり'}です。`;
  return 'ご質問ありがとうございます。社内で確認し、追ってご連絡いたします。';
}

// 案件内協議内容要約（52）・決定事項・未決事項抽出（53）・社内関係者確認事項整理（51）
function insideDigest(t, ms) {
  const c = t.c, people = [...new Set(ms.map(m => m.name))];
  const decided = ms.filter(m => /承諾|問題ありません|決定|で進め|してください|とします/.test(m.text));
  const open = ms.filter(m => isQuestion(m.text) || /確認|検討|未定|調整/.test(m.text));
  const asks = [];
  if (c.ringi) c.ringi.stake.filter(s => s.status === '未回答').forEach(s => asks.push(`${s.name}：受入可否の回答をもらう`));
  if (c.quotes) {
    const st = quoteStats(c, c.quotes.adopt);
    if (st.mustNg || st.mustAsk) asks.push(`利用部門：採用予定先の未充足・要確認の要件（${st.mustNg + st.mustAsk}件）を許容できるか確認する`);
  }
  if (c.info && c.info.category === 'ソフトウェア・SaaS') asks.push('情報システム部：SSO・API連携の技術的な条件を確認する');
  if (!asks.length) asks.push('現時点で関係部門に確認すべき事項はありません');
  return { summary: `${people.length}名（${people.join('、')}）で${ms.length}件のやり取りがあります。最新は ${ms.length ? ms[ms.length - 1].at : '—'}。`, decided, open, asks };
}

function chatMode() { return state.page === 'chat-in' ? 'in' : state.page === 'sup-chat' ? 'sup' : 'ext'; }

function renderChat() {
  const mode = chatMode(), threads = chatThreads(mode), t = threads.find(x => x.id === ui.thread) || threads[0];
  const mine = mode === 'sup' ? 'sup' : 'buy';
  const title = { ext: 'Chat for supplier', in: 'Chat for inside', sup: 'チャット' }[mode];
  const lead = { ext: '依頼先ごとのやり取りです。AIが質問の意図を判定し、回答案を作り、他の依頼先にも共有すべきかを判断します。依頼先側の画面は上部の「SUP」で確認できます。',
    in: '案件に関わる社内関係者とのやり取りです。AIが協議内容を要約し、決定事項と未決事項を抽出します。',
    sup: 'バイヤーとのやり取りです。AIが質問の意図を判定し、回答案を作ります。' }[mode];
  if (!threads.length) return `<div class="page-head"><div><h1>${title}</h1><p class="muted">${lead}</p></div></div>` +
    emptyState(title, mode === 'in' ? '案件がありません。' : mode === 'sup' ? 'この取引先あての見積依頼はまだありません。' : 'RFPを送付した案件がありません。', mode === 'sup' ? '' : `<div class="actions center">${sampleButton}</div>`);
  const list = threads.map(x => {
    const ms = threadMessages(x), last = ms[ms.length - 1], lastFrom = last ? msgFrom(last, x) : '';
    const waiting = last && lastFrom !== mine && isQuestion(last.text) && mode !== 'in';
    return `<button class="thread${x === t ? ' on' : ''}" data-a="thread" data-v="${x.id}">
      <b>${esc(x.who)}${waiting ? ' <span class="st ng">未回答</span>' : ''}</b><span class="thread-case">${esc(mode === 'sup' ? x.c.title : x.c.title)}</span>
      <span class="thread-last">${last ? esc(last.text) : 'メッセージはまだありません'}</span></button>`;
  }).join('');
  const ms = threadMessages(t);
  const lastOther = [...ms].reverse().find(m => msgFrom(m, t) !== mine);
  const canDraft = mode !== 'in' && lastOther && isQuestion(lastOther.text);
  const msgsHtml = ms.map((m, n) => {
    const from = msgFrom(m, t), me = from === mine, q = !me && isQuestion(m.text) && mode !== 'in';
    const shareable = mode === 'ext' && me && n > 0 && !m.shared && t.c.selected.length > 1 && isQuestion(ms[n - 1].text) && msgFrom(ms[n - 1], t) === 'sup' && intentOf(ms[n - 1].text) !== 'その他';
    return `<div class="msg ${me ? 'me' : ''}">
      <div class="msg-meta">${esc(m.name)}・${esc(m.at)}${q ? ` <span class="intent">意図：${esc(intentOf(m.text))}</span>` : ''}${m.shared ? ' <span class="intent">全依頼先に共有済</span>' : ''}</div>
      <div class="bubble">${esc(m.text).replace(/\n/g, '<br>')}</div>
      ${shareable ? `<div class="share-hint"><span class="ai">✦ AI</span>仕様・条件に関する回答です。公平性のため、他の依頼先にも共有することをおすすめします。<button class="btn small ghost" data-a="share" data-v="${n}">全依頼先に共有</button></div>` : ''}
    </div>`;
  }).join('');
  let side = '';
  if (mode === 'in') {
    const d = ui.digest === t.id ? insideDigest(t, ms) : null;
    side = `<div class="card ai-panel"><div class="card-head"><h2><span class="ai">✦ AI</span> 協議内容の整理</h2><button class="btn small ghost" data-a="digest">✦ 要約・抽出する</button></div>
      ${d ? `<p>${esc(d.summary)}</p><div class="split even"><div><div class="label">決定事項</div><ul class="tight">${d.decided.length ? d.decided.map(m => `<li>${esc(m.name)}：${esc(m.text)}</li>`).join('') : '<li>まだありません</li>'}</ul>
        <div class="label">未決事項</div><ul class="tight">${d.open.length ? d.open.map(m => `<li>${esc(m.name)}：${esc(m.text)}</li>`).join('') : '<li>まだありません</li>'}</ul></div>
        <div><div class="label">関係部門への確認事項</div><ul class="checklist">${d.asks.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div></div>` : '<p class="muted">「要約・抽出する」を押すと、このスレッドのやり取りを整理します。</p>'}</div>`;
  }
  setTimeout(() => { const el = $('#msgs'); if (el) el.scrollTop = el.scrollHeight; });
  return `<div class="page-head"><div><h1>${title}</h1><p class="muted">${lead}</p></div></div>
    <div class="chat card"><div class="threads">${list}</div><div class="chat-pane">
      <div class="chat-head">
        <div><b>${esc(t.who)}</b> <span class="muted small-text">${esc(mode === 'sup' ? '' : t.sub)}</span><div class="small-text">案件：${mode === 'sup' ? esc(t.c.title) : `<button class="link" data-a="go" data-v="rfp:${t.c.id}">${esc(t.c.title)}</button>`}</div></div>
        <div class="chat-meta"><span class="chip">担当 ${esc(t.c.owner || '未設定')}</span><span class="chip ok">${esc(stageOf(t.c))}</span></div>
      </div>
      <div class="msgs" id="msgs">${msgsHtml || '<div class="empty">メッセージはまだありません。</div>'}</div>
      ${canDraft ? `<div class="draft-bar"><span class="ai">✦ AI</span><span>「${esc(intentOf(lastOther.text))}」の質問に未回答です。</span><button class="btn small ghost" data-a="draft">回答案を作成</button></div>` : ''}
      <div class="composer"><textarea id="chatInput" rows="2" placeholder="メッセージを入力（Ctrl+Enter で送信）" aria-label="メッセージ"></textarea>
        <button class="btn primary" data-a="send">送信</button></div>
    </div></div>${side}`;
}

function currentThread() { const th = chatThreads(chatMode()); return th.find(x => x.id === ui.thread) || th[0]; }
function sendChat() {
  const input = $('#chatInput'), text = input.value.trim();
  if (!text) return;
  const mode = chatMode(), t = currentThread();
  const from = mode === 'sup' ? 'sup' : 'buy', name = mode === 'sup' ? supplier(t.sid).name : (t.c.owner || '調達担当');
  threadMessages(t).push({ from, name, text, at: nowText() });
  saveChats(); render(); $('#chatInput').focus();
  if (mode === 'in') { // 社内関係者からの返信はデモ用の自動応答
    setTimeout(() => {
      chats[t.id].push({ from: 'in', name: STAKEHOLDERS[Math.floor(hash(text) * STAKEHOLDERS.length)], text: '確認しました。部内で検討して回答します。（自動応答）', at: nowText() });
      saveChats();
      if (state.page === 'chat-in') { const draft = $('#chatInput') ? $('#chatInput').value : ''; render(); if ($('#chatInput')) $('#chatInput').value = draft; }
    }, 1200);
  }
}
const chatPage = {
  render: renderChat,
  click(a, v) {
    const t = currentThread();
    if (a === 'thread') { ui.thread = v; render(); }
    else if (a === 'send') sendChat();
    else if (a === 'draft') {
      const mine = chatMode() === 'sup' ? 'sup' : 'buy', q = [...threadMessages(t)].reverse().find(m => msgFrom(m, t) !== mine);
      $('#chatInput').value = draftReply(t, q, chatMode()); $('#chatInput').focus();
    }
    else if (a === 'share') {
      const m = threadMessages(t)[+v];
      m.shared = true;
      t.c.selected.filter(id => id !== t.sid).forEach(id => {
        const other = { id: t.c.id + ':' + id, c: t.c, sid: id };
        threadMessages(other).push({ from: 'buy', name: m.name, text: `【全依頼先への共有】他社からのご質問への回答を共有します。\n${m.text}`, at: nowText(), shared: true });
      });
      saveChats(); render(); toast(`${t.c.selected.length - 1}社に共有しました`);
    }
    else if (a === 'digest') { ui.digest = t.id; render(); }
  },
};
PAGES['chat-sup'] = PAGES['chat-in'] = PAGES['sup-chat'] = chatPage;
document.addEventListener('keydown', e => {
  if (e.target.id === 'chatInput' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendChat(); }
  if (e.target.id === 'searchInput' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); PAGES[state.page].click('search'); }
});

// ---------- 検索 ----------
// 質問文を2文字ずつに区切り、タイトル・タグ・本文との一致で点数を付ける簡易検索
function searchKnowledge(query, sources) {
  const q = toHalf(query).toLowerCase().replace(/[\s、。？?！!「」]/g, '');
  const grams = new Set();
  for (let i = 0; i < q.length - 1; i++) { const g = q.slice(i, i + 2); if (!/^[ぁ-ん]+$/.test(g)) grams.add(g); }
  return KNOWLEDGE.filter(k => sources.includes(k.src)).map(k => {
    const title = k.title.toLowerCase(), body = k.body.toLowerCase();
    let score = 0;
    for (const tag of k.tags) if (q.includes(tag.toLowerCase())) score += 6;
    for (const g of grams) { if (title.includes(g)) score += 2; if (body.includes(g)) score += 1; }
    return { k, score };
  }).filter(x => x.score >= 3).sort((a, b) => b.score - a.score);
}

// 類似案件検索エージェント（Past event のみ）: このツールで扱った案件から近いものを探す
function similarCases(query) {
  if (state.page !== 'past') return '';
  const q = toHalf(query).toLowerCase();
  const hits = state.cases.filter(c => c.info).map(c => {
    const words = [...(CATEGORIES[c.info.category] || { words: [] }).words, c.info.category, c.info.item].filter(Boolean);
    return { c, score: words.filter(w => q.includes(String(w).toLowerCase())).length };
  }).filter(x => x.score).sort((a, b) => b.score - a.score);
  if (!hits.length) return '';
  return `<div class="card"><h2>このツールで扱った類似案件（${hits.length}件）</h2><div class="table-wrap"><table class="table"><thead><tr><th>案件</th><th>カテゴリ</th><th>進行状況</th><th>採用予定先・金額</th></tr></thead><tbody>
    ${hits.map(({ c }) => `<tr><td><button class="link" data-a="go" data-v="rfp:${c.id}">${esc(c.title)}</button></td><td>${esc(c.info.category)}</td><td><span class="chip">${esc(stageOf(c))}</span></td>
      <td>${c.quotes ? `${esc(supplier(c.quotes.adopt).name)}／${yen(c.quotes.items[c.quotes.adopt].amount)}` : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function renderSearch() {
  const def = SEARCH_PAGES[state.page], s = ui.search[state.page] || (ui.search[state.page] = { q: '', done: '' });
  const off = ui.srcOff[state.page] || (ui.srcOff[state.page] = Object.keys(SOURCES).filter(k => !def.src.includes(k)));
  const sources = Object.keys(SOURCES).filter(k => !off.includes(k));
  const card = k => `<div class="kcard"><div class="kcard-head"><span class="src src-${k.src}">${SOURCES[k.src]}</span><b>${esc(k.title)}</b></div>
    <p>${esc(k.body)}</p><div class="chips">${k.tags.slice(0, 4).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div></div>`;
  let body;
  if (!s.done) {
    const recs = KNOWLEDGE.filter(k => sources.includes(k.src)).slice(0, 6);
    body = `<div class="card"><h2>おすすめの参照先</h2>${recs.length ? `<div class="kcards">${recs.map(card).join('')}</div>` : '<div class="empty">検索対象が選択されていません。</div>'}</div>`;
  } else {
    const hits = searchKnowledge(s.done, sources), top = hits.slice(0, 3);
    body = hits.length ? `<div class="card ai-panel">
        <h2><span class="ai">✦ AI</span> 「${esc(s.done)}」の要点</h2>
        <div class="split even"><div><div class="label">要点</div><ul>${top.map(x => `<li>${esc(x.k.body)}</li>`).join('')}</ul></div>
          <div><div class="label">業務上のチェックポイント</div><ul class="checklist">${[...new Set(top.flatMap(x => x.k.points))].slice(0, 5).map(p => `<li>${esc(p)}</li>`).join('')}</ul></div></div>
        <p class="muted small-text">参照元：${top.map(x => `${SOURCES[x.k.src]}「${esc(x.k.title)}」`).join('、')}</p>
      </div>
      ${similarCases(s.done)}
      <div class="card"><h2>関連情報（${hits.length}件）</h2><div class="kcards">${hits.map(x => card(x.k)).join('')}</div></div>`
    : `<div class="card"><div class="empty">「${esc(s.done)}」に該当する情報は見つかりませんでした。検索対象を増やすか、別の言葉でお試しください。</div></div>`;
  }
  return `<div class="page-head"><div><h1>${def.title}</h1><p class="muted">${def.lead}</p></div></div>
    <div class="card">
      <div class="searchbar"><input id="searchInput" data-f="q" value="${esc(s.q)}" placeholder="質問を文章で入力してください" aria-label="検索する質問">
        <button class="btn primary" data-a="search">✦ 検索</button>${s.done ? '<button class="btn ghost" data-a="clear">クリア</button>' : ''}</div>
      <div class="filters"><span class="muted small-text">検索対象</span>${Object.keys(SOURCES).map(k => `<label class="check"><input type="checkbox" data-c="src:${k}" ${off.includes(k) ? '' : 'checked'}>${SOURCES[k]}</label>`).join('')}</div>
      <div class="filters"><span class="muted small-text">質問の例</span>${def.examples.map(x => `<button class="chip-btn" data-a="example" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>
    </div>${body}`;
}
const searchPage = {
  render: renderSearch,
  click(a, v) {
    const s = ui.search[state.page];
    if (a === 'example') { s.q = v; a = 'search'; }
    if (a === 'clear') { s.q = s.done = ''; render(); }
    else if (a === 'search') {
      if (!s.q.trim()) { toast('質問を入力してください'); return; }
      runBusy('情報を検索しています', ['質問の意図を解析', 'ノウハウ・過去案件を検索', 'AIが要点を整理'], () => { s.done = s.q.trim(); render(); });
    }
  },
  input(f, val) { ui.search[state.page].q = val; },
  change(k, val, t) {
    const key = k.split(':')[1], off = ui.srcOff[state.page];
    if (t.checked) off.splice(off.indexOf(key), 1); else off.push(key);
    render();
  },
};
PAGES.knowledge = PAGES.past = PAGES.trend = searchPage;
