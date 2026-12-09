// 預設課表：第一次打開時載入，之後在 App 的「課表 → 編輯」修改（存在手機裡）。
// 動作用 id 串起來，同一個動作出現在不同天（例如闊背下拉、臀推機）時，進度會合併計算。
const DEFAULT_PROGRAM = {
  id: '20261201',
  title: '推拉二分化',
  subtitle: '一週三練 · 每次 10 組 · 40 分鐘內',

  // group：計算每週肌群組數用
  exercises: {
    'leg-press':        { name: '腿推機',           muscle: '股四頭',   group: '臀腿' },
    'hip-thrust':       { name: '臀推機',           muscle: '臀大肌',   group: '臀腿' },
    'lat-pulldown':     { name: '闊背滑輪下拉',     muscle: '背闊肌',   group: '背部' },
    'cable-row':        { name: '滑輪划船',         muscle: '中背',     group: '背部' },
    'db-incline-press': { name: '啞鈴上胸推',       muscle: '胸大肌上束', group: '胸肌', note: '/2' },
    'db-shoulder-press':{ name: '啞鈴肩推',         muscle: '前三角肌', group: '肩膀' },
    'incline-lateral':  { name: '上斜坐姿側平舉',   muscle: '中三角肌', group: '肩膀' },
    'cable-triceps':    { name: '滑輪三頭屈伸',     muscle: '三頭外側頭', group: '三頭肌' },
    'db-row':           { name: '啞鈴划船',         muscle: '背闊肌',   group: '背部' },
    'db-curl':          { name: '啞鈴坐姿二頭彎舉', muscle: '二頭肌',   group: '二頭肌', sub: '短頭' },
  },

  // items: [動作 id, 組數, 目標次數]
  days: [
    {
      id: 'push1', color: 0, name: '跟推1', focus: '臀腿 ＋ 背部',
      items: [['leg-press', 3, 10], ['hip-thrust', 2, 10], ['lat-pulldown', 3, 10], ['cable-row', 2, 10]],
    },
    {
      id: 'push2', color: 1, name: '跟推2', focus: '上肢推',
      items: [['db-incline-press', 3, 10], ['db-shoulder-press', 3, 10], ['incline-lateral', 2, 12], ['cable-triceps', 2, 12]],
    },
    {
      id: 'pull2', color: 2, name: '跟拉2', focus: '拉 ＋ 臀',
      items: [['lat-pulldown', 2, 10], ['db-row', 3, 10], ['db-curl', 2, 12], ['hip-thrust', 3, 10]],
    },
  ],

  notes: [
    {
      title: '設計理念',
      body: '一週三練（跟推1、跟推2、跟拉2），每天精簡為 10 組、單次控制在 40 分鐘內，總計 30 組。以新手友善、雙人動線與組數同步、女性體態黃金比例為核心，優先強化臀腿與背部，改善圓肩駝背並緊實手臂線條。',
    },
    {
      title: '邏輯',
      body: '跟推1 改以臀腿與背部為主軸（移除了平板啞鈴臥推），因隔天休息擁有充足恢復期；連續兩天的跟推2（純上肢推）與跟拉2（純拉＋臀）徹底錯開，完全避免連續兩天重複訓練同一肌群。',
    },
  ],
};
