// 預設課表：第一次打開時載入，之後在 App 的「課表 → 編輯」修改（存在手機裡）。
// 動作用 id 串起來，同一個動作出現在不同天（例如闊背下拉、臀推機）時，進度會合併計算。
const DEFAULT_PROGRAM = {
  id: '20261201',
  title: L('推拉二分化', 'Push/pull split'),
  subtitle: L('一週三練 · 每次 10 組 · 40 分鐘內', '3 days a week · 10 sets each · under 40 min'),

  // group：計算每週肌群組數用
  exercises: {
    'leg-press':        { name: L('腿推機', 'Leg press'),           muscle: L('股四頭', 'Quads'),   group: '臀腿' },
    'hip-thrust':       { name: L('臀推機', 'Hip thrust machine'),           muscle: L('臀大肌', 'Glutes'),   group: '臀腿' },
    'lat-pulldown':     { name: L('闊背滑輪下拉', 'Lat pulldown'),     muscle: L('背闊肌', 'Lats'),   group: '背部' },
    'cable-row':        { name: L('滑輪划船', 'Cable row'),         muscle: L('中背', 'Mid back'),     group: '背部' },
    'db-incline-press': { name: L('啞鈴上胸推', 'Incline dumbbell press'),       muscle: L('胸大肌上束', 'Upper chest'), group: '胸肌', note: '/2' },
    'db-shoulder-press':{ name: L('啞鈴肩推', 'Dumbbell shoulder press'),         muscle: L('前三角肌', 'Front delts'), group: '肩膀' },
    'incline-lateral':  { name: L('上斜坐姿側平舉', 'Incline seated lateral raise'),   muscle: L('中三角肌', 'Side delts'), group: '肩膀' },
    'cable-triceps':    { name: L('滑輪三頭屈伸', 'Cable triceps extension'),     muscle: L('三頭外側頭', 'Triceps lateral head'), group: '三頭肌' },
    'db-row':           { name: L('啞鈴划船', 'Dumbbell row'),         muscle: L('背闊肌', 'Lats'),   group: '背部' },
    'db-curl':          { name: L('啞鈴坐姿二頭彎舉', 'Seated dumbbell biceps curl'), muscle: L('二頭肌', 'Biceps'),   group: '二頭肌', sub: L('短頭', 'Short head') },
  },

  // items: [動作 id, 組數, 目標次數]
  days: [
    {
      id: 'push1', color: 0, name: L('跟推1', 'Push 1'), focus: L('臀腿 ＋ 背部', 'Glutes & legs + back'),
      items: [['leg-press', 3, 10], ['hip-thrust', 2, 10], ['lat-pulldown', 3, 10], ['cable-row', 2, 10]],
    },
    {
      id: 'push2', color: 1, name: L('跟推2', 'Push 2'), focus: L('上肢推', 'Upper-body push'),
      items: [['db-incline-press', 3, 10], ['db-shoulder-press', 3, 10], ['incline-lateral', 2, 12], ['cable-triceps', 2, 12]],
    },
    {
      id: 'pull2', color: 2, name: L('跟拉2', 'Pull 2'), focus: L('拉 ＋ 臀', 'Pull + glutes'),
      items: [['lat-pulldown', 2, 10], ['db-row', 3, 10], ['db-curl', 2, 12], ['hip-thrust', 3, 10]],
    },
  ],

  notes: [
    {
      title: L('設計理念', 'Design'),
      body: L('一週三練（跟推1、跟推2、跟拉2），每天精簡為 10 組、單次控制在 40 分鐘內，總計 30 組。以新手友善、雙人動線與組數同步、女性體態黃金比例為核心，優先強化臀腿與背部，改善圓肩駝背並緊實手臂線條。', 'Three days a week (Push 1, Push 2, Pull 2), 10 sets a day, under 40 minutes each, 30 sets in total. Built to be beginner-friendly, easy to share with a partner, and focused on glutes, legs and back to fix rounded shoulders and tone the arms.'),
    },
    {
      title: L('邏輯', 'Logic'),
      body: L('跟推1 改以臀腿與背部為主軸（移除了平板啞鈴臥推），因隔天休息擁有充足恢復期；連續兩天的跟推2（純上肢推）與跟拉2（純拉＋臀）徹底錯開，完全避免連續兩天重複訓練同一肌群。', 'Push 1 focuses on glutes, legs and back (flat dumbbell bench press removed) because the next day is a rest day. Push 2 (pure upper-body push) and Pull 2 (pull + glutes) fall on back-to-back days and never train the same muscles twice in a row.'),
    },
  ],
};
