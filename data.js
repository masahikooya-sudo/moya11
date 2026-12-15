// ダミーのマスタデータ。実在の企業・取引とは関係ありません。

// 利用者の役割（「AIソーシング_要件と役割.xlsx」エージェント一覧シートのユーザー区分）
const ROLES = {
  BUY: { label: 'BUY', name: 'バイヤー（調達部門）' },
  SUP: { label: 'SUP', name: 'サプライヤ（取引先）' },
  ADMIN: { label: '管理', name: '管理者（P&D運営）' },
};

// 役割ごとのサイドメニュー。agent はエージェント一覧シートのメニュー名、jump はRFP作成の何番目の手順を開くか
const MENUS = {
  BUY: [
    { group: 'WORK', sections: [
      { label: '見積取得', items: [
        { id: 'rfp', label: 'RFP作成', agent: 'RFP作成' },
        { id: 'suppliers', label: '見積回答依頼先提案', agent: '見積回答依頼先提案', jump: 3 },
        { id: 'schedule', label: 'スケジュール提案', agent: 'スケジュール提案', jump: 4 },
        { id: 'compare', label: '比較表生成', agent: '比較表生成' },
      ]},
      { label: '決裁', items: [
        { id: 'ringi', label: '稟議作成支援', agent: '稟議作成支援' },
      ]},
    ]},
    { group: 'MANAGE', sections: [
      { label: 'チェック', items: [
        { id: 'process', label: 'プロセスチェック', agent: 'プロセスチェック' },
        { id: 'legal', label: '法令チェック', agent: '法令チェック' },
        { id: 'contract', label: '契約チェック', agent: '契約チェック' },
      ]},
    ]},
    { group: 'COMMUNICATION', sections: [
      { label: null, items: [
        { id: 'chat-sup', label: 'Chat for supplier', agent: 'Chat for supplier' },
        { id: 'chat-in', label: 'Chat for inside', agent: 'Chat for inside' },
      ]},
    ]},
    { group: 'SEARCH', sections: [
      { label: null, items: [
        { id: 'knowledge', label: 'Knowledge / How to', agent: 'Knowledge / How to' },
        { id: 'past', label: 'Past event', agent: 'Past event' },
        { id: 'trend', label: 'Trend / Market', agent: 'Trend / Market' },
      ]},
    ]},
    { group: 'REPORT', sections: [
      { label: null, items: [{ id: 'report', label: 'レポート出力', agent: 'レポート出力' }] },
    ]},
  ],
  SUP: [
    { group: 'WORK', sections: [
      { label: null, items: [
        { id: 'sup-answer', label: '見積回答', agent: '見積回答' },
        { id: 'sup-progress', label: '回答案件進捗', agent: '回答案件進捗' },
      ]},
    ]},
    { group: 'COMMUNICATION', sections: [
      { label: null, items: [{ id: 'sup-chat', label: 'チャット', agent: 'チャット' }] },
    ]},
    { group: 'SEARCH', sections: [
      { label: null, items: [{ id: 'sup-past', label: 'Past event', agent: 'Past event' }] },
    ]},
    { group: 'REPORT', sections: [
      { label: null, items: [{ id: 'sup-report', label: 'レポート出力', agent: 'レポート出力' }] },
    ]},
  ],
  ADMIN: [
    { group: 'MANAGE', sections: [
      { label: null, items: [
        { id: 'adm-todo', label: '要対応一覧', agent: '要対応一覧' },
        { id: 'adm-cases', label: '案件管理', agent: '案件管理' },
      ]},
    ]},
    { group: 'BILLING', sections: [
      { label: null, items: [
        { id: 'adm-billing', label: '課金・請求管理', agent: '課金・請求管理' },
        { id: 'adm-sales', label: '売上計上・入金確認', agent: '売上計上・入金確認' },
      ]},
    ]},
    { group: 'ACCOUNT', sections: [
      { label: null, items: [{ id: 'adm-companies', label: '企業・ユーザー管理', agent: '企業・ユーザー管理' }] },
    ]},
    { group: 'SEARCH', sections: [
      { label: null, items: [{ id: 'adm-past', label: 'Past event', agent: 'Past event' }] },
    ]},
  ],
};
// どの役割でも表示する共通メニュー
const GUIDE_MENU = { group: 'GUIDE', sections: [{ label: null, items: [{ id: 'agents', label: 'エージェント一覧' }] }] };

// プロトタイプで擬似的に動かしているエージェントの No（それ以外は一覧に表示するのみ）
const IMPL = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,                 // RFP作成・依頼先提案・スケジュール提案
  12, 13, 14, 15, 16, 17, 19, 20, 21, 22, 23,        // 比較表生成
  24, 25, 26, 27, 28, 29,                            // 稟議作成支援
  30, 32, 33, 34, 35, 36, 37, 38,                    // プロセス・法令チェック
  39, 40, 41, 42, 43, 44,                            // 契約チェック
  45, 46, 47, 49, 51, 52, 53,                        // Chat for supplier / inside
  54, 58, 59, 64,                                    // 検索
  70, 71, 72, 73, 74, 75,                            // レポート出力
  76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86,        // SUP 見積回答・回答案件進捗
  87, 88, 90, 91, 92, 93, 94, 95,                    // SUP チャット・Past event・レポート
  97, 98, 99, 100, 101, 102, 103, 105,               // 管理 要対応一覧・案件管理
  106, 107, 109, 110, 111, 112, 113, 114, 115,       // 管理 課金・売上・企業・Past event
]);

// 対応力の辞書。要件マトリクスの文言にこれらの語が含まれると、取引先の対応力と照合する。
const CAPS = [
  { id: 'onsite',    label: 'オンサイト対応',     words: ['オンサイト', '現地', '訪問', '常駐'] },
  { id: 'support24', label: '24時間サポート',     words: ['24時間', '夜間', '休日対応'] },
  { id: 'helpdesk',  label: 'ヘルプデスク',       words: ['ヘルプデスク', '問い合わせ窓口', '問合せ窓口', 'サポート窓口'] },
  { id: 'warranty3', label: '3年以上保証',        words: ['3年保証', '3年以上', '長期保証', '延長保証'] },
  { id: 'kitting',   label: 'キッティング',       words: ['キッティング', '初期設定', 'セットアップ'] },
  { id: 'nationwide',label: '全国対応',           words: ['全国', '複数拠点', '各拠点'] },
  { id: 'isms',      label: 'ISMS/Pマーク',       words: ['ISMS', 'ISO27001', 'Pマーク', 'プライバシーマーク', '情報セキュリティ'] },
  { id: 'iso9001',   label: 'ISO9001',            words: ['ISO9001', '品質マネジメント', '品質管理体制'] },
  { id: 'sso',       label: 'SSO連携',            words: ['SSO', 'シングルサインオン', 'SAML'] },
  { id: 'api',       label: 'API連携',            words: ['API', 'システム連携', 'データ連携'] },
  { id: 'jpdc',      label: '国内データセンター', words: ['国内データセンター', '国内DC', '国内保管'] },
  { id: 'sla',       label: 'SLA提示',            words: ['SLA', '稼働率'] },
  { id: 'eco',       label: '環境配慮',           words: ['環境', 'グリーン購入', 'リサイクル', '回収'] },
  { id: 'install',   label: '搬入・設置',         words: ['搬入', '設置', '組立'] },
  { id: 'express',   label: '短納期対応',         words: ['短納期', '特急', '即納'] },
  { id: 'volume',    label: '数量割引',           words: ['ボリュームディスカウント', '数量割引', '一括購入'] },
  { id: 'pm',        label: 'PM体制',             words: ['プロジェクトマネージャ', 'PM', '進捗管理', '体制図'] },
  { id: 'nda',       label: '機密保持',           words: ['機密保持', 'NDA', '秘密保持'] },
  { id: 'tracking',  label: '配送追跡',           words: ['追跡', 'トラッキング'] },
  { id: 'design',    label: 'デザイン対応',       words: ['デザイン', '校正', '入稿'] },
];

// カテゴリごとの要件マトリクス初期値と抽出ヒント
const CATEGORIES = {
  'IT機器': {
    words: ['PC', 'パソコン', 'ノート', 'サーバ', 'モニタ', 'ディスプレイ', 'タブレット', 'ネットワーク機器', 'ルータ', 'プリンタ', '複合機'],
    matrix: [
      ['仕様', '機器スペック', '指定スペック（CPU・メモリ・ストレージ）を満たすこと', '必須'],
      ['導入', 'キッティング', '初期設定（キッティング）済みで納品すること', '必須'],
      ['保守', '保証期間', '3年保証（延長保証を含む）を提供すること', '必須'],
      ['保守', '障害対応', 'オンサイトでの修理・交換に対応すること', '希望'],
      ['納入', '納入先', '複数拠点への分納に全国対応できること', '希望'],
      ['価格', '価格条件', '一括購入時のボリュームディスカウントを提示すること', '希望'],
      ['環境', '旧機器の扱い', '旧機器の回収・リサイクルに対応すること', '希望'],
    ],
  },
  'ソフトウェア・SaaS': {
    words: ['SaaS', 'ライセンス', 'クラウド', 'ソフトウェア', 'システム', 'ツール', 'アプリ', 'サブスクリプション'],
    matrix: [
      ['機能', '機能要件', '依頼内容に記載の機能を標準機能で満たすこと', '必須'],
      ['セキュリティ', '認証', 'SSO（SAML）連携に対応すること', '必須'],
      ['セキュリティ', '第三者認証', 'ISMS（ISO27001）認証を取得していること', '必須'],
      ['セキュリティ', 'データ保管', '国内データセンターでデータを保管すること', '希望'],
      ['連携', '外部連携', '既存システムとのAPI連携が可能であること', '希望'],
      ['運用', 'サービスレベル', 'SLA（稼働率）を提示すること', '必須'],
      ['運用', 'サポート', '日本語のヘルプデスクを提供すること', '希望'],
    ],
  },
  '業務委託・役務': {
    words: ['委託', 'コンサル', '開発', '運用', '保守', 'BPO', '派遣', '清掃', '警備', '研修', 'アウトソーシング'],
    matrix: [
      ['体制', '実施体制', 'プロジェクトマネージャを含む体制図を提示すること', '必須'],
      ['体制', '実施場所', '必要に応じて常駐（オンサイト）で対応できること', '希望'],
      ['品質', '品質管理', 'ISO9001等の品質マネジメント体制を有すること', '希望'],
      ['セキュリティ', '情報管理', 'ISMSまたはPマークを取得していること', '必須'],
      ['契約', '機密保持', '機密保持契約（NDA）を締結できること', '必須'],
      ['運用', '問い合わせ', '問い合わせ窓口（ヘルプデスク）を設置すること', '希望'],
    ],
  },
  'オフィス什器・備品': {
    words: ['デスク', '机', 'チェア', '椅子', '什器', 'キャビネット', 'ロッカー', '備品', '文具', '会議テーブル'],
    matrix: [
      ['仕様', '製品仕様', '指定のサイズ・仕様を満たすこと', '必須'],
      ['納入', '搬入設置', '搬入・組立・設置まで対応すること', '必須'],
      ['納入', '納入先', '複数拠点への納品に全国対応できること', '希望'],
      ['環境', '環境配慮', 'グリーン購入法適合品であること', '希望'],
      ['環境', '既存品の扱い', '既存什器の回収に対応すること', '希望'],
      ['価格', '価格条件', '数量割引を提示すること', '希望'],
    ],
  },
  '物流・配送': {
    words: ['配送', '輸送', '物流', '倉庫', '運送', '宅配', '保管'],
    matrix: [
      ['範囲', '対応エリア', '全国の拠点への配送に対応すること', '必須'],
      ['運用', '配送状況', '配送状況を追跡（トラッキング）できること', '必須'],
      ['運用', '緊急対応', '特急・短納期の配送に対応できること', '希望'],
      ['運用', '時間帯', '夜間・休日対応が可能であること', '希望'],
      ['品質', '品質管理', 'ISO9001等の品質管理体制を有すること', '希望'],
    ],
  },
  '印刷・販促物': {
    words: ['印刷', 'パンフレット', 'チラシ', 'ノベルティ', 'カタログ', 'ポスター', '名刺', '販促'],
    matrix: [
      ['仕様', '印刷仕様', '指定の用紙・色数・サイズで印刷できること', '必須'],
      ['制作', '制作対応', 'デザイン・校正まで対応できること', '希望'],
      ['納入', '納期', '短納期での納品に対応できること', '希望'],
      ['納入', '納入先', '複数拠点への分納に全国対応できること', '希望'],
      ['環境', '環境配慮', '環境配慮型の用紙・インクを使用できること', '希望'],
    ],
  },
};

// 取引先マスタ（P&D保有データを想定したダミー）
const SUPPLIERS = [
  { id: 's01', name: '東都システムサプライ', cats: ['IT機器'], sub: ['ソフトウェア・SaaS'], lead: 14, deals: 12, rating: 4.6, area: '全国',
    caps: ['onsite', 'warranty3', 'kitting', 'nationwide', 'volume', 'isms', 'helpdesk', 'eco'], note: '法人向けPC・周辺機器の大口導入に強い' },
  { id: 's02', name: 'ミナトテクノ販売', cats: ['IT機器'], sub: [], lead: 10, deals: 5, rating: 4.1, area: '関東・中部',
    caps: ['kitting', 'warranty3', 'volume', 'express', 'helpdesk'], note: '在庫保有による短納期が強み' },
  { id: 's03', name: '北斗インフラ', cats: ['IT機器'], sub: ['業務委託・役務'], lead: 21, deals: 8, rating: 4.3, area: '全国',
    caps: ['onsite', 'support24', 'nationwide', 'isms', 'warranty3', 'pm', 'install'], note: 'サーバ・ネットワークの設計から保守まで一貫対応' },
  { id: 's04', name: 'あおぞらIT商会', cats: ['IT機器'], sub: ['オフィス什器・備品'], lead: 18, deals: 1, rating: 3.6, area: '関西',
    caps: ['volume', 'eco', 'install'], note: '価格競争力が高いが取引実績は少ない' },
  { id: 's05', name: 'クラウドブリッジ', cats: ['ソフトウェア・SaaS'], sub: [], lead: 7, deals: 9, rating: 4.5, area: '全国',
    caps: ['sso', 'api', 'isms', 'jpdc', 'sla', 'helpdesk', 'support24'], note: '国内DC運用の業務SaaSを多数提供' },
  { id: 's06', name: 'ネクストレイヤー', cats: ['ソフトウェア・SaaS'], sub: ['業務委託・役務'], lead: 14, deals: 4, rating: 4.0, area: '全国',
    caps: ['sso', 'api', 'sla', 'pm', 'nda', 'isms'], note: 'カスタマイズ・導入支援まで対応' },
  { id: 's07', name: 'グローバルソフト・ジャパン', cats: ['ソフトウェア・SaaS'], sub: [], lead: 5, deals: 2, rating: 3.8, area: '全国',
    caps: ['sso', 'api', 'sla', 'isms'], note: '海外製品の国内代理店。データ保管は海外リージョン' },
  { id: 's08', name: '明和ビジネスパートナーズ', cats: ['業務委託・役務'], sub: [], lead: 20, deals: 15, rating: 4.4, area: '全国',
    caps: ['pm', 'onsite', 'isms', 'nda', 'helpdesk', 'iso9001', 'nationwide'], note: 'BPO・運用保守の長期受託実績が豊富' },
  { id: 's09', name: 'ワークス・リンク', cats: ['業務委託・役務'], sub: [], lead: 14, deals: 3, rating: 3.9, area: '関東',
    caps: ['pm', 'onsite', 'nda'], note: '少人数体制で柔軟に対応' },
  { id: 's10', name: 'オフィスデザイン三栄', cats: ['オフィス什器・備品'], sub: [], lead: 21, deals: 7, rating: 4.3, area: '全国',
    caps: ['install', 'nationwide', 'eco', 'volume'], note: 'レイアウト提案から設置まで対応' },
  { id: 's11', name: 'ファニチャーベース', cats: ['オフィス什器・備品'], sub: [], lead: 12, deals: 2, rating: 3.9, area: '関東・関西',
    caps: ['install', 'express', 'volume'], note: '在庫品の短納期出荷に対応' },
  { id: 's12', name: '全日ロジスティクス', cats: ['物流・配送'], sub: [], lead: 5, deals: 11, rating: 4.5, area: '全国',
    caps: ['nationwide', 'tracking', 'express', 'support24', 'iso9001'], note: '全国ネットワークと追跡システムを保有' },
  { id: 's13', name: 'カナメ運輸', cats: ['物流・配送'], sub: [], lead: 3, deals: 4, rating: 4.0, area: '関東',
    caps: ['tracking', 'express'], note: '関東圏の当日・翌日配送が強み' },
  { id: 's14', name: '彩光プリント', cats: ['印刷・販促物'], sub: [], lead: 7, deals: 6, rating: 4.2, area: '全国',
    caps: ['design', 'express', 'nationwide', 'eco'], note: 'デザインから発送まで一括対応' },
  { id: 's15', name: 'スピード印刷工房', cats: ['印刷・販促物'], sub: [], lead: 3, deals: 2, rating: 3.8, area: '関東',
    caps: ['express', 'volume'], note: '小ロット・短納期に特化' },
];

// カテゴリ別の確認事項（④不足情報確認）と、1単位あたり価格の目安（⑤要件妥当性チェック。ダミーの目安）
const CATEGORY_HINTS = {
  'IT機器': { ask: ['OS・Officeなどソフトウェアの指定はありますか', '旧機器の台数と、データ消去・処分の方法はどうしますか', '資産管理ラベルの貼付は必要ですか'], unit: [60000, 400000], unitLabel: '1台' },
  'ソフトウェア・SaaS': { ask: ['契約期間は年契約と月契約のどちらを想定していますか', '連携する既存システムの名称を教えてください', '現行データの移行は必要ですか'], unit: [3000, 60000], unitLabel: '1ユーザー・年' },
  '業務委託・役務': { ask: ['業務の範囲と成果物を教えてください', '委託期間と稼働の想定（人月など）を教えてください', '個人情報を取り扱いますか'], unit: [300000, 2500000], unitLabel: '1人月' },
  'オフィス什器・備品': { ask: ['設置場所の図面やサイズの制約はありますか', '搬入できる曜日・時間帯の制限はありますか', '色・素材の指定はありますか'], unit: [5000, 300000], unitLabel: '1点' },
  '物流・配送': { ask: ['月あたりの配送件数と1件あたりの重量を教えてください', '配送先の拠点数を教えてください', '温度管理などの特殊条件はありますか'], unit: [300, 5000], unitLabel: '1件' },
  '印刷・販促物': { ask: ['部数・サイズ・用紙の指定を教えてください', '入稿データはご用意済みですか', '校正は何回まで想定していますか'], unit: [10, 2000], unitLabel: '1部' },
};

// サプライヤのプロフィールシート用（ダミー）
const SUPPLIER_PROFILE = {
  s01: { hq: '東京都港区', size: '従業員 850名', since: 1988 }, s02: { hq: '神奈川県横浜市', size: '従業員 120名', since: 2004 },
  s03: { hq: '東京都千代田区', size: '従業員 1,400名', since: 1979 }, s04: { hq: '大阪府大阪市', size: '従業員 45名', since: 2015 },
  s05: { hq: '東京都渋谷区', size: '従業員 300名', since: 2010 }, s06: { hq: '福岡県福岡市', size: '従業員 210名', since: 2008 },
  s07: { hq: '東京都中央区', size: '従業員 60名', since: 2017 }, s08: { hq: '東京都新宿区', size: '従業員 2,300名', since: 1972 },
  s09: { hq: '埼玉県さいたま市', size: '従業員 25名', since: 2019 }, s10: { hq: '愛知県名古屋市', size: '従業員 380名', since: 1965 },
  s11: { hq: '大阪府吹田市', size: '従業員 90名', since: 2001 }, s12: { hq: '東京都江東区', size: '従業員 5,200名', since: 1958 },
  s13: { hq: '千葉県船橋市', size: '従業員 140名', since: 1996 }, s14: { hq: '京都府京都市', size: '従業員 160名', since: 1983 },
  s15: { hq: '東京都豊島区', size: '従業員 30名', since: 2012 },
};

const SAMPLE_REQUEST = '来年4月入社の新入社員向けに、ノートPCを120台調達したい。CPUはCore i5相当以上、メモリ16GB、SSD 256GB以上。初期設定を済ませた状態で、3月20日までに本社と大阪支社へ納品してほしい。予算は1,800万円以内。故障時はオンサイトで対応してもらいたい。';
