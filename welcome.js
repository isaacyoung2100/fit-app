/* =========================================================
 * 介紹頁（#welcome，內容在 index.html）和新手引導（#setup）
 * - 第一次來（這支手機沒有任何 gymlog.* 資料）：index.html 的 <head> 先加上 html.is-new，畫面一出來就是介紹頁
 * - 按「立即開始」→ 引導：一週練幾天、要不要記飲食、目標、身體數字 → 套用課表和熱量目標
 * - 從介紹頁登入：等雲端讀完，帳號裡有資料就直接進 App，是新帳號才問
 * ========================================================= */
const WL_FLAG = 'fitapp.welcome';      // '1' = 進過 App 了；'off' = 完全不顯示（自動測試用）
const SETUP_PEND = 'fitapp.setupPend'; // 引導做到一半：值是哪一份資料（storeKey），重開時接著問
const rootCls = document.documentElement.classList;

/* ---------- 起始課表用的動作 ---------- */
// 中文名 ↔ 英文名：換過語言，還認得是同一個動作
const PRESET_ALT = {};
const exName = (zh, en) => { PRESET_ALT[ptKey(zh)] = ptKey(en); PRESET_ALT[ptKey(en)] = ptKey(zh); return L(zh, en); };
const PRESET_EX = {
  'leg-press': { name: exName('腿推機', 'Leg press'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'rdl': { name: exName('啞鈴羅馬尼亞硬舉', 'Dumbbell Romanian deadlift'), muscle: L('腿後', 'Hamstrings'), group: '臀腿' },
  'hip-thrust': { name: exName('臀推機', 'Hip thrust machine'), muscle: L('臀大肌', 'Glutes'), group: '臀腿' },
  'leg-curl': { name: exName('坐姿腿彎舉', 'Seated leg curl'), muscle: L('腿後', 'Hamstrings'), group: '臀腿' },
  'goblet-squat': { name: exName('啞鈴高腳杯深蹲', 'Dumbbell goblet squat'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'chest-press': { name: exName('坐姿胸推機', 'Seated chest press'), muscle: L('胸大肌', 'Chest'), group: '胸肌' },
  'db-incline-press': { name: exName('啞鈴上胸推', 'Incline dumbbell press'), muscle: L('胸大肌上束', 'Upper chest'), group: '胸肌' },
  'lat-pulldown': { name: exName('闊背滑輪下拉', 'Lat pulldown'), muscle: L('背闊肌', 'Lats'), group: '背部' },
  'cable-row': { name: exName('滑輪划船', 'Cable row'), muscle: L('中背', 'Mid back'), group: '背部' },
  'db-shoulder-press': { name: exName('啞鈴肩推', 'Dumbbell shoulder press'), muscle: L('前三角肌', 'Front delts'), group: '肩膀' },
  'lateral-raise': { name: exName('啞鈴側平舉', 'Dumbbell lateral raise'), muscle: L('中三角肌', 'Side delts'), group: '肩膀' },
  'cable-triceps': { name: exName('滑輪三頭屈伸', 'Cable triceps extension'), muscle: L('三頭外側頭', 'Triceps lateral head'), group: '三頭肌' },
  'db-curl': { name: exName('啞鈴坐姿二頭彎舉', 'Seated dumbbell biceps curl'), muscle: L('二頭肌', 'Biceps'), group: '二頭肌', sub: L('短頭', 'Short head') },
  'crunch': { name: exName('捲腹', 'Crunch'), muscle: L('腹直肌', 'Abs'), group: '核心' },
  // 中手、老手才排的
  'squat': { name: exName('槓鈴深蹲', 'Barbell squat'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'bb-rdl': { name: exName('槓鈴羅馬尼亞硬舉', 'Barbell Romanian deadlift'), muscle: L('腿後', 'Hamstrings'), group: '臀腿' },
  'leg-ext': { name: exName('腿伸展機', 'Leg extension'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'split-squat': { name: exName('保加利亞分腿蹲', 'Bulgarian split squat'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'calf': { name: exName('站姿提踵', 'Standing calf raise'), muscle: L('小腿', 'Calves'), group: '臀腿' },
  'bench': { name: exName('槓鈴臥推', 'Barbell bench press'), muscle: L('胸大肌', 'Chest'), group: '胸肌' },
  'cable-fly': { name: exName('滑輪夾胸', 'Cable fly'), muscle: L('胸大肌', 'Chest'), group: '胸肌' },
  'pull-up': { name: exName('引體向上', 'Pull-up'), muscle: L('背闊肌', 'Lats'), group: '背部' },
  'bb-row': { name: exName('槓鈴划船', 'Barbell row'), muscle: L('中背', 'Mid back'), group: '背部' },
  'db-row': { name: exName('啞鈴划船', 'Dumbbell row'), muscle: L('背闊肌', 'Lats'), group: '背部' },
  'rear-delt': { name: exName('反向飛鳥', 'Reverse fly'), muscle: L('後三角肌', 'Rear delts'), group: '肩膀' },
  'oh-triceps': { name: exName('滑輪過頭三頭伸展', 'Overhead cable triceps extension'), muscle: L('三頭長頭', 'Triceps long head'), group: '三頭肌' },
  'hammer-curl': { name: exName('啞鈴錘式彎舉', 'Dumbbell hammer curl'), muscle: L('肱肌', 'Brachialis'), group: '二頭肌' },
  'leg-raise': { name: exName('仰臥抬腿', 'Lying leg raise'), muscle: L('腹直肌', 'Abs'), group: '核心' },
};
const PRESET_NOTE = { title: L('怎麼挑重量', 'How to pick a weight'), body: L('先從輕的開始，動作穩了再加。挑「做完目標次數後，大概還能再做 2 下」的重量。每一組都做到目標次數，下次就加一點點。會痛（不是痠）就停下來。', 'Start light and add weight once the movement feels steady. Pick a weight where you could do about 2 more reps after hitting the target. When every set reaches the target, add a little next time. Stop if it hurts (not just burns).') };
/* ---------- 起始課表 ----------
 * 問兩件事：練多久了（LEVELS）、一週幾天 → presetSplits() 給適合的分法，第一個是推薦的。
 * 課表 = 分法用到的訓練日（PRESET_SPLITS）＋ 每天的動作（PRESET_DAYS）。
 * 動作寫成 [動作, 組數, 次數]，三種程度用 / 隔開（新手/中手/老手），只寫一個就是都一樣，0 組 = 這個程度不排。
 * 份量照研究抓：每個大肌群一週 新手約 6～10 組、中手 10～15 組、老手 12～20 組（天數少的會低一點）。 */
const LEVELS = [['new', L('新手', 'New'), L('不到 1 年', '< 1 year')], ['mid', L('中手', 'Regular'), L('1～3 年', '1–3 years')], ['pro', L('老手', 'Veteran'), L('3 年以上', '3+ years')]];
// 訓練日的中文、英文成對記下來：換過語言，isPreset 還認得
const DAY_PAIRS = new Set();
const dayTxt = (zh, en) => { DAY_PAIRS.add(`${zh}\n${en}`); return L(zh, en); };
const PRESET_DAYS = {
  fa: [dayTxt('全身 A', 'Full body A'), dayTxt('腿 ＋ 胸 ＋ 背', 'Legs + chest + back'), [['leg-press/squat/squat', '3/4/4', '10/8/6'], ['chest-press/bench/bench', '3/4/4', '10/8/6'], ['cable-row/cable-row/bb-row', '3/3/4', '10/10/8'], ['lateral-raise', '0/3/3', 12], ['cable-triceps', '0/0/3', 12], ['crunch', '2/2/3', 12]]],
  fb: [dayTxt('全身 B', 'Full body B'), dayTxt('臀腿 ＋ 背 ＋ 肩', 'Glutes + back + shoulders'), [['rdl/bb-rdl/bb-rdl', '3/3/4', '10/8/8'], ['lat-pulldown/lat-pulldown/pull-up', '3/4/4', '10/10/8'], ['db-shoulder-press', '3/3/3', '10/10/8'], ['leg-ext', '0/3/3', 12], ['cable-fly', '0/0/3', 12], ['db-curl', '2/2/3', 12]]],
  fc: [dayTxt('全身 C', 'Full body C'), dayTxt('臀腿 ＋ 上胸 ＋ 手臂', 'Glutes + upper chest + arms'), [['goblet-squat/leg-press/leg-press', '2/3/4', 10], ['hip-thrust', '3/3/4', 10], ['db-incline-press', '3/4/4', '10/10/8'], ['cable-row/lat-pulldown/lat-pulldown', '0/3/4', 10], ['lateral-raise', '3/3/3', 12], ['cable-triceps', '2/3/3', 12]]],
  // 只練兩天的版本：一天要多帶一點，每個大肌群才夠
  fb2: [dayTxt('全身 B', 'Full body B'), dayTxt('臀腿 ＋ 背 ＋ 上胸', 'Glutes + back + upper chest'), [['rdl/bb-rdl/bb-rdl', '3/3/4', '10/8/8'], ['lat-pulldown/lat-pulldown/pull-up', '3/4/4', '10/10/8'], ['db-incline-press', '3/3/4', 10], ['goblet-squat/leg-press/leg-press', '2/3/4', 10], ['db-shoulder-press', '0/2/3', 10], ['db-curl', '2/2/2', 12], ['cable-triceps', '2/2/2', 12]]],
  ua: [dayTxt('上半身 A', 'Upper A'), dayTxt('胸 ＋ 背', 'Chest + back'), [['chest-press/bench/bench', '3/4/4', '10/8/6'], ['cable-row/cable-row/bb-row', '3/4/4', '10/10/8'], ['cable-fly', '0/2/3', 12], ['lateral-raise', '3/3/4', 12], ['cable-triceps', '2/3/3', 12], ['hammer-curl', '0/0/3', 12]]],
  la: [dayTxt('下半身 A', 'Lower A'), dayTxt('大腿前側 ＋ 腿後', 'Quads + hamstrings'), [['leg-press/squat/squat', '4/4/4', '10/8/6'], ['leg-curl', '3/3/4', 10], ['leg-ext', '0/3/3', 12], ['calf', '0/3/4', 15], ['crunch', '3/3/3', 12]]],
  ub: [dayTxt('上半身 B', 'Upper B'), dayTxt('背 ＋ 肩', 'Back + shoulders'), [['lat-pulldown/lat-pulldown/pull-up', '3/4/4', '10/10/8'], ['db-incline-press', '3/4/4', '10/10/8'], ['cable-row', '0/2/4', 10], ['db-shoulder-press', '3/3/3', 10], ['rear-delt', '0/0/3', 15], ['db-curl', '2/3/3', 12]]],
  lb: [dayTxt('下半身 B', 'Lower B'), dayTxt('臀 ＋ 腿後', 'Glutes + hamstrings'), [['rdl/bb-rdl/bb-rdl', '3/3/4', '10/8/8'], ['hip-thrust', '3/4/4', 10], ['goblet-squat/leg-press/leg-press', '3/3/4', 10], ['split-squat', '0/0/3', 10], ['leg-raise', '0/3/3', 12]]],
  p0: [dayTxt('推', 'Push'), dayTxt('胸 ＋ 肩 ＋ 三頭 ＋ 大腿前側', 'Upper push + quads'), [['chest-press/bench/bench', '3/4/4', '10/8/6'], ['leg-press/squat/squat', '4/4/4', '10/8/6'], ['db-incline-press', '2/3/4', 10], ['db-shoulder-press', '0/2/3', 10], ['lateral-raise', '2/3/3', 12], ['cable-triceps', '2/2/3', 12]]],
  l0: [dayTxt('拉', 'Pull'), dayTxt('背 ＋ 二頭 ＋ 臀腿後側', 'Back, biceps, glutes, hams'), [['lat-pulldown/lat-pulldown/pull-up', '3/4/4', '10/10/8'], ['rdl/bb-rdl/bb-rdl', '3/3/4', '10/8/8'], ['cable-row/cable-row/bb-row', '3/3/4', '10/10/8'], ['hip-thrust', '0/3/4', 10], ['db-curl', '2/3/3', 12], ['crunch', '2/2/3', 12]]],
  p1: [dayTxt('推 1', 'Push 1'), dayTxt('胸 ＋ 肩 ＋ 三頭 ＋ 大腿前側', 'Upper push + quads'), [['chest-press/bench/bench', '3/4/4', '10/8/6'], ['leg-press/squat/squat', '3/4/4', '10/8/6'], ['db-shoulder-press', '2/3/3', 10], ['lateral-raise', '2/2/3', 12], ['cable-triceps', '2/2/3', 12]]],
  l1: [dayTxt('拉 1', 'Pull 1'), dayTxt('背 ＋ 二頭 ＋ 腿後', 'Back, biceps + hamstrings'), [['lat-pulldown/lat-pulldown/pull-up', '3/4/4', '10/10/8'], ['rdl/bb-rdl/bb-rdl', '3/3/4', '10/8/8'], ['cable-row', '2/3/4', 10], ['db-curl', '2/3/3', 12], ['crunch', '2/2/3', 12]]],
  p2: [dayTxt('推 2', 'Push 2'), dayTxt('上胸 ＋ 肩 ＋ 三頭 ＋ 大腿前側', 'Upper chest, delts + quads'), [['db-incline-press', '3/4/4', '10/10/8'], ['goblet-squat/leg-press/leg-press', '3/4/4', 10], ['cable-fly', '0/2/4', 12], ['leg-ext', '0/2/3', 12], ['lateral-raise', '3/3/3', 12], ['oh-triceps', '2/2/3', 12]]],
  l2: [dayTxt('拉 2', 'Pull 2'), dayTxt('背 ＋ 二頭 ＋ 臀', 'Back, biceps + glutes'), [['cable-row/cable-row/bb-row', '3/4/4', '10/10/8'], ['hip-thrust', '3/4/4', 10], ['lat-pulldown', '2/2/4', 10], ['leg-curl', '2/3/3', 10], ['hammer-curl', '2/3/3', 12]]],
  xp1: [dayTxt('推 A', 'Push A'), dayTxt('胸 ＋ 肩 ＋ 三頭', 'Chest + shoulders + triceps'), [['chest-press/bench/bench', '3/4/4', '10/8/6'], ['db-shoulder-press', '3/3/4', '10/10/8'], ['db-incline-press', '2/3/4', 10], ['lateral-raise', '2/3/4', 12], ['cable-triceps', '2/3/3', 12]]],
  xl1: [dayTxt('拉 A', 'Pull A'), dayTxt('背 ＋ 二頭', 'Back + biceps'), [['lat-pulldown/lat-pulldown/pull-up', '3/4/4', '10/10/8'], ['cable-row/cable-row/bb-row', '3/4/4', '10/10/8'], ['rear-delt', '2/3/3', 15], ['db-curl', '2/3/3', 12], ['hammer-curl', '0/0/3', 12]]],
  xg1: [dayTxt('腿 A', 'Legs A'), dayTxt('大腿前側 ＋ 腿後', 'Quads + hamstrings'), [['leg-press/squat/squat', '4/4/4', '10/8/6'], ['rdl/bb-rdl/bb-rdl', '3/3/4', '10/8/8'], ['leg-ext', '0/3/3', 12], ['leg-curl', '2/3/3', 10], ['calf', '0/2/3', 15], ['crunch', '2/2/3', 12]]],
  xp2: [dayTxt('推 B', 'Push B'), dayTxt('上胸 ＋ 肩 ＋ 三頭', 'Upper chest, delts, triceps'), [['db-incline-press', '3/4/4', '10/10/8'], ['cable-fly', '2/3/4', 12], ['db-shoulder-press', '2/2/3', 10], ['lateral-raise', '3/3/4', 12], ['oh-triceps', '2/3/3', 12]]],
  xl2: [dayTxt('拉 B', 'Pull B'), dayTxt('背 ＋ 二頭', 'Back + biceps'), [['cable-row', '3/4/4', 10], ['lat-pulldown', '3/3/4', 10], ['rear-delt', '2/3/3', 15], ['hammer-curl', '2/3/4', 12]]],
  xg2: [dayTxt('腿 B', 'Legs B'), dayTxt('臀 ＋ 大腿前側', 'Glutes + quads'), [['hip-thrust', '3/4/4', 10], ['goblet-squat/leg-press/leg-press', '3/4/4', 10], ['split-squat', '0/2/3', 10], ['leg-curl', '2/3/3', 10], ['leg-raise', '2/3/3', 12]]],
  q1: [dayTxt('胸', 'Chest'), dayTxt('胸 ＋ 三頭', 'Chest + triceps'), [['chest-press/bench/bench', '4/4/5', '10/8/6'], ['db-incline-press', '3/4/4', '10/10/8'], ['cable-fly', '2/3/4', 12], ['cable-triceps', '2/3/3', 12], ['oh-triceps', '2/2/3', 12]]],
  q2: [dayTxt('背', 'Back'), dayTxt('背 ＋ 二頭', 'Back + biceps'), [['lat-pulldown/lat-pulldown/pull-up', '4/4/4', '10/10/8'], ['cable-row/cable-row/bb-row', '3/4/4', '10/10/8'], ['db-row', '2/3/4', 10], ['db-curl', '2/3/4', 12], ['hammer-curl', '2/2/3', 12]]],
  b1: [dayTxt('胸', 'Chest'), dayTxt('胸 ＋ 腹', 'Chest + abs'), [['chest-press/bench/bench', '4/4/5', '10/8/6'], ['db-incline-press', '3/4/4', '10/10/8'], ['cable-fly', '3/3/4', 12], ['crunch', '2/3/3', 12]]],
  b2: [dayTxt('背', 'Back'), dayTxt('背闊肌 ＋ 中背', 'Lats + mid back'), [['lat-pulldown/lat-pulldown/pull-up', '4/4/4', '10/10/8'], ['cable-row/cable-row/bb-row', '3/4/4', '10/10/8'], ['db-row', '2/3/4', 10], ['lat-pulldown', '0/0/3', 12]]],
  b3: [dayTxt('腿', 'Legs'), dayTxt('大腿 ＋ 臀 ＋ 小腿', 'Thighs + glutes + calves'), [['leg-press/squat/squat', '4/4/5', '10/8/6'], ['rdl/bb-rdl/bb-rdl', '3/4/4', '10/8/8'], ['leg-ext', '2/3/4', 12], ['leg-curl', '2/3/4', 10], ['calf', '0/2/3', 15]]],
  b4: [dayTxt('肩', 'Shoulders'), dayTxt('前、中、後三角', 'All three delt heads'), [['db-shoulder-press', '4/4/4', '10/10/8'], ['lateral-raise', '4/4/5', 12], ['rear-delt', '3/3/4', 15], ['leg-raise', '2/3/3', 12]]],
  b5: [dayTxt('手臂', 'Arms'), dayTxt('二頭 ＋ 三頭', 'Biceps + triceps'), [['db-curl', '3/4/4', 12], ['cable-triceps', '3/4/4', 12], ['hammer-curl', '2/3/4', 12], ['oh-triceps', '2/3/4', 12]]],
};
// 分法：[名稱, 一句白話, { 課表有幾天: 用到的訓練日 }]
const PRESET_SPLITS = {
  full: [L('全身', 'Full body'), L('每次都練到全身，少去一天也不會漏掉哪個部位。', 'Train everything each time, so missing a day never skips a muscle.'), { 2: 'fa fb2', 3: 'fa fb fc' }],
  ul: [L('上下肢二分化', 'Upper / lower'), L('一天上半身、一天下半身，輪流練。', 'Upper body one day, lower body the next, in turn.'), { 4: 'ua la ub lb' }],
  pp: [L('推拉二分化', 'Push / pull'), L('一天練推的（胸、肩、三頭、大腿前側），一天練拉的（背、二頭、臀腿後側）。', 'One day of pushes (chest, shoulders, triceps, quads), one day of pulls (back, biceps, glutes, hamstrings).'), { 2: 'p0 l0', 4: 'p1 l1 p2 l2' }],
  ppl: [L('推拉腿三分化', 'Push / pull / legs'), L('推（胸肩三頭）、拉（背二頭）、腿，各練一天。', 'Pushes (chest, shoulders, triceps), pulls (back, biceps) and legs, a day each.'), { 3: 'xp1 xl1 xg1', 6: 'xp1 xl1 xg1 xp2 xl2 xg2' }],
  mix: [L('推拉腿＋上下肢', 'PPL + upper / lower'), L('前三天推、拉、腿，後兩天上半身、下半身，每個部位一週練兩次。', 'Push, pull, legs, then upper and lower: every muscle twice a week.'), { 5: 'xp1 xl1 xg1 ub lb' }],
  four: [L('四分化', 'Body part split'), L('胸和三頭、背和二頭、腿、肩，各練一天，每個部位一週一次。', 'Chest and triceps, back and biceps, legs, shoulders: a day each, once a week.'), { 4: 'q1 q2 b3 b4' }],
  bro: [L('五分化', 'One muscle a day'), L('胸、背、腿、肩、手臂，一天專心練一個，每個部位一週一次。', 'Chest, back, legs, shoulders, arms: one a day, each once a week.'), { 5: 'b1 b2 b3 b4 b5' }],
};
// 一週幾天 → 適合的分法，第一個是推薦的。ul 只有四天份，練 5、6 天就接著輪
const PRESET_FOR = { 2: ['full', 'pp'], 3: ['full', 'ppl'], 4: ['ul', 'pp', 'four'], 5: ['mix', 'ul', 'bro'], 6: ['ppl', 'ul'] };
// 第幾種程度的值：'3/4/4' → 新手 3、中手 4、老手 4
const presetAt = (v, i) => { const a = String(v).split('/'); return a[i] || a[0]; };
// 四分化每個部位一週只練一次，新手練兩次比較好，所以不給新手選
const presetSplits = (n, level) => (PRESET_FOR[n] || PRESET_FOR[3]).filter((k) => k !== 'four' || level !== 'new');
// n：一週幾天；split：分法（沒給就用推薦的）；level：new / mid / pro
function presetProgram(n = 3, split = '', level = 'new') {
  const key = PRESET_SPLITS[split] ? split : presetSplits(n, level)[0];
  const [name, , packs] = PRESET_SPLITS[key];
  const len = packs[n] ? +n : Math.max(...Object.keys(packs).filter((d) => +d <= n));
  const lv = Math.max(0, LEVELS.findIndex(([k]) => k === level));
  const days = packs[len].split(' ').map((id, i) => {
    const [dn, focus, rows] = PRESET_DAYS[id];
    return { id, name: dn, focus, color: i, items: rows.map(([ex, sets, reps]) => [presetAt(ex, lv), +presetAt(sets, lv), +presetAt(reps, lv)]).filter((x) => x[1] > 0) };
  });
  const ids = new Set(days.flatMap((d) => d.items.map((x) => x[0])));
  return cleanProgram({
    id: `fit-${key}-${len}${lv ? `-${level}` : ''}`,
    title: key === 'bro' || (key === 'four' && !EN) ? name : L(`${name} ${len} 日`, `${name}, ${len} days`),
    subtitle: L(`一週 ${n} 練 · ${LEVELS[lv][1]}`, `${n} days a week · ${LEVELS[lv][1]}`),
    notes: [PRESET_NOTE], days,
    ...(+n !== len ? { week: +n } : {}), // 四天份、一週練五天：輪著練，每週目標是五次
    exercises: Object.fromEntries([...ids].map((id) => [id, PRESET_EX[id]])),
  });
}
// 是不是完全沒改過的起始課表（併進帳號時，沒改過、沒練過的就不用留）
// 2026/12 以前的三份起始課表（全身兩日、全身三日、上下肢四日；中文、英文各一）：內容的代號
const OLD_PRESETS = ['8cn2es', 'cww3of', 'ht477y', '5qoxdm', 'jftaln', '9chbi5'];
function isPreset(p) {
  if (OLD_PRESETS.includes(textHash(programShape(p)))) return true;
  const m = /^fit-([a-z]+)-(\d)(?:-([a-z]+))?$/.exec(p.id);
  if (!m || !PRESET_SPLITS[m[1]] || !PRESET_SPLITS[m[1]][2][m[2]]) return false;
  const q = presetProgram(+m[2], m[1], m[3] || 'new'), ids = Object.keys(q.exercises);
  const txt = (a, b) => a === b || DAY_PAIRS.has(`${a}\n${b}`) || DAY_PAIRS.has(`${b}\n${a}`);
  return p.days.length === q.days.length && p.days.every((d, i) => {
    const x = q.days[i];
    return !d.act && d.id === x.id && d.color === x.color && txt(d.name, x.name) && txt(d.focus, x.focus) && JSON.stringify(d.items) === JSON.stringify(x.items);
  }) && Object.keys(p.exercises).join() === ids.join() && ids.every((id) => sameEx(p.exercises[id].name, q.exercises[id].name));
}
// 登入視窗：雲端同步的程式還沒載完就先顯示「載入中」，載好自動換成登入按鈕（網路慢的手機會遇到）
const loginBoxHtml = () => (window.cloud ? window.cloud.html() : L('<p class="small muted" data-loading>雲端同步載入中…</p>', '<p class="small muted" data-loading>Loading cloud sync…</p>'));
function fillLoginBox(t0) {
  const box = $('#wl-login-box');
  if (!box || !box.querySelector('[data-loading]')) return;
  const h = loginBoxHtml();
  if (!h.includes('data-loading')) box.innerHTML = h;
  else if (Date.now() - t0 < 60000) setTimeout(() => fillLoginBox(t0), 300);
}
/* ---------- 熱量目標 ---------- */
// 基礎代謝用 Mifflin-St Jeor；不建議吃太少的人（未滿 18 歲、體重已經偏輕）改成維持
function setupGoals({ sex, age, cm, kg, goal }) {
  const m2 = (cm / 100) ** 2, bmi = kg / m2;
  const held = goal === 'cut' && (age < 18 ? 'age' : bmi < 18.5 ? 'thin' : '');
  const g = held ? 'keep' : goal;
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === 'm' ? 5 : sex === 'f' ? -161 : -78);
  const floor = Math.ceil(Math.max(bmr, sex === 'm' ? 1500 : sex === 'f' ? 1200 : 1350) / 10) * 10; // 再怎麼減也不低於這個
  const r10 = (v) => Math.round(v / 10) * 10, r5 = (v) => Math.round(v / 5) * 5;
  const p = r5(Math.min(kg, 27 * m2) * (g === 'cut' ? 1.8 : 1.6));
  const types = {};
  for (const [id, name, color, k] of [['rest', L('休息日', 'Rest day'), 0, 1.3], ['light', L('輕運動日', 'Light day'), 1, 1.45], ['train', L('訓練日', 'Training day'), 2, 1.6]]) {
    const tdee = r10(bmr * k);
    const kcal = Math.max(floor, r10(tdee * (g === 'cut' ? 0.85 : g === 'bulk' ? 1.08 : 1)));
    const f = r5((kcal * 0.27) / 9);
    types[id] = { name, color, tdee, kcal, p, f, c: Math.max(0, r5((kcal - p * 4 - f * 9) / 4)) };
  }
  return { held, settings: { types, order: ['rest', 'light', 'train'], week: Array(7).fill('rest'), autoType: 'train' } };
}

/* ---------- 介紹頁 ---------- */
const wlKnown = () => { try { return !!localStorage.getItem(WL_FLAG) || Object.keys(localStorage).some((k) => k.startsWith('gymlog.')); } catch (e) { return true; } };
function wlPaint() { // 已經在用的人也能從「我的」打開來看：按鈕換成「打開 App」
  const known = wlKnown();
  for (const b of $$('#welcome [data-action="wl-start"], #welcome [data-action="wl-go"]')) b.textContent = known ? L('打開 App', 'Open the app') : L('立即開始', 'Get started');
  for (const b of $$('#welcome [data-action="wl-login"]')) b.hidden = !!(window.cloud && window.cloud.signedIn());
  $('#welcome [data-action="wl-back"]').hidden = !known;
  $('#wl-invite').hidden = known || !localStorage.getItem(FR_INVITE);
}
function showWelcome() {
  rootCls.add('is-new');
  wlPaint();
  toTop();
}
function leaveWelcome() {
  rootCls.remove('is-new');
  try { if (!localStorage.getItem(WL_FLAG)) localStorage.setItem(WL_FLAG, '1'); } catch (e) { /* 無痕模式 */ }
  if (location.hash === '#welcome') history.replaceState(null, '', `#${tab}`);
  toTop();
}

/* ---------- 新手引導 ---------- */
let setup = null; // { step, mode: 'new' | 'diet' | 'plan'（已經在用、想換一份現成的課表）, level, days, split, more, diet, goal, sex, age, cm, kg }
const SETUP_GOALS = [['cut', L('減脂', 'Lose fat'), L('比消耗少吃一點', 'Eat a little less than you burn')], ['bulk', L('增肌', 'Build muscle'), L('比消耗多吃一點', 'Eat a little more than you burn')], ['keep', L('維持', 'Maintain'), L('吃跟消耗差不多', 'Eat about what you burn')]];
const setupSteps = () => (setup.mode === 'diet' ? ['goal', 'body', 'done'] : setup.mode === 'plan' ? ['days', 'done'] : ['days', 'diet', ...(setup.diet ? ['goal', 'body'] : []), 'done']);

function openSetup(mode = 'new') {
  setup = { mode, step: mode === 'diet' ? 'goal' : 'days', level: 'new', days: '3', split: '', diet: mode === 'diet' ? true : null };
  if (mode === 'new') { try { localStorage.setItem(SETUP_PEND, storeKey); } catch (e) { /* 無痕模式 */ } }
  rootCls.add('is-setup');
  paintSetup();
}
function closeSetup() {
  setup = null;
  rootCls.remove('is-setup');
  try { localStorage.removeItem(SETUP_PEND); } catch (e) { /* 無痕模式 */ }
  $('#setup').innerHTML = '';
  toTop();
}
const setupSeg = (k, v, html, label) => { const on = String(setup[k]) === v; return `<button type="button" class="${on ? 'on' : ''}" aria-pressed="${on}"${label ? ` aria-label="${label}"` : ''} data-action="su-set" data-k="${k}" data-v="${v}">${html}</button>`; };
const setupSplit = () => (presetSplits(setup.days, setup.level).includes(setup.split) ? setup.split : presetSplits(setup.days, setup.level)[0]);
// 配好的課表；不喜歡推薦的分法，點「換一種」才展開其他的
function setupPlanHtml() {
  const s = setup, key = setupSplit(), p = presetProgram(+s.days, key, s.level);
  const sets = p.days.map((d) => d.items.reduce((a, x) => a + x[1], 0));
  const lo = Math.min(...sets), hi = Math.max(...sets);
  return `<div class="card su-sum">
    <div class="row"><small>${L(`你的課表`, `Your program`)}</small><span class="spacer"></span><button type="button" class="link-btn small" data-action="su-more" aria-expanded="${!!s.more}">${s.more ? L('收起來', 'Close') : L('換一種分法', 'Change split')}</button></div>
    ${s.more ? presetSplits(s.days, s.level).map((k, i) => setupChoice('split', k, `${PRESET_SPLITS[k][0]}${i ? '' : ` <i class="su-rec">${L('推薦', 'Recommended')}</i>`}`, PRESET_SPLITS[k][1], k === key)).join('') : `
    <b>${p.title}</b><p>${PRESET_SPLITS[key][1]}</p>
    <div class="su-days">${p.days.map((d) => `<details class="${dayCls(d)}"><summary><span class="day-dot"></span><strong>${d.name}</strong><span>${d.focus}</span></summary>
      <p>${d.items.map(([id, n, r]) => `${p.exercises[id].name} <i class="num">${n}×${r}</i>`).join('<br>')}</p></details>`).join('')}</div>
    <p class="small muted">${L(`點一天看有哪些動作。每次 ${lo === hi ? lo : `${lo}～${hi}`} 組`, `Tap a day to see its exercises. ${lo === hi ? lo : `${lo}–${hi}`} sets each time`)}${+s.days > p.days.length ? L(`，${p.days.length} 天輪流練，一週練 ${s.days} 次`, `. The ${p.days.length} days repeat in turn, ${s.days} times a week`) : ''}</p>`}
  </div>`;
}
const setupChoice = (k, v, title, sub, on) => `
  <button type="button" class="su-choice${on ? ' on' : ''}" data-action="su-pick" data-k="${k}" data-v="${v}"><b>${title}</b><small>${sub}</small></button>`;
function setupBody() {
  const s = setup;
  if (s.step === 'days' && s.days === 'own') s.days = '3'; // 選了「我有自己的課表」又按上一步
  if (s.step === 'days') return `
    <h2>${L(`先幫你配一份課表`, `Let's set up your program`)}</h2><p class="muted">${L(`選兩個就好，之後都能改。`, `Just two choices. You can change everything later.`)}</p>
    <p class="su-l" id="su-l1">${L(`重訓練多久了？`, `How long have you been lifting?`)}</p>
    <div class="su-seg" role="group" aria-labelledby="su-l1">${LEVELS.map(([v, t, d]) => setupSeg('level', v, `<b>${t}</b><small>${d}</small>`)).join('')}</div>
    <p class="su-l" id="su-l2">${L(`一週想練幾天？`, `How many days a week?`)}</p>
    <div class="su-seg" role="group" aria-labelledby="su-l2">${Object.keys(PRESET_FOR).map((v) => setupSeg('days', v, `<b class="num">${v}</b>`, L(`${v} 天`, `${v} days`))).join('')}</div>
    <p class="su-tip" role="status">${s.level === 'new' && +s.days > 4 ? L('剛開始練，一週 2～4 天就很夠，身體需要時間恢復。', 'When you\'re new, 2–4 days is plenty. Your body needs time to recover.') : ''}</p>
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-next">${L(`下一步`, `Next`)}</button>
    ${s.mode === 'plan' ? '' : `<button type="button" class="link-btn su-own" data-action="su-pick" data-k="days" data-v="own">${L(`我有自己的課表，等一下匯入`, `I have my own program to import`)}</button>`}`;
  if (s.step === 'diet') return `
    <h2>${L(`要記飲食嗎？`, `Track what you eat?`)}</h2><p class="muted">${L(`之後在「我的」隨時可以打開或關掉。`, `You can turn this on or off any time in Me.`)}</p>
    ${setupChoice('diet', '1', L('要', 'Yes'), L('幫你算每天大概該吃多少', 'We\'ll work out roughly how much to eat each day'), s.diet === true)}
    ${setupChoice('diet', '0', L('先不用', 'Not now'), L('只記訓練，畫面比較簡單', 'Just training. A simpler app'), s.diet === false)}`;
  if (s.step === 'goal') return `
    <h2>${L(`你的目標是？`, `What's your goal?`)}</h2><p class="muted">${L(`用來估每天的熱量。`, `Used to estimate your daily calories.`)}</p>
    ${SETUP_GOALS.map(([v, t, d]) => setupChoice('goal', v, t, d, s.goal === v)).join('')}`;
  if (s.step === 'body') return `
    <h2>${L(`算一下你的熱量`, `Let's work out your calories`)}</h2><p class="muted">${L(`用來算熱量，體重會記成今天的體重。好友看不到。`, `Used to work out calories. Your weight is saved as today's weight. Friends never see it.`)}</p>
    <div class="su-sex" role="group" aria-label="${L(`性別`, `Sex`)}">${[['f', L('女', 'Female')], ['m', L('男', 'Male')], ['x', L('不想說', 'Prefer not to say')]].map(([v, t]) => `<button type="button" class="${s.sex === v ? 'on' : ''}" aria-pressed="${s.sex === v}" data-action="su-sex" data-v="${v}">${t}</button>`).join('')}</div>
    ${[['age', L('年齡', 'Age'), L('歲', 'yrs'), 'numeric'], ['cm', L('身高', 'Height'), L('公分', 'cm'), 'decimal'], ['kg', L('體重', 'Weight'), L('公斤', 'kg'), 'decimal']].map(([k, t, u, m]) => `
      <label class="su-num"><span>${t}</span><input class="inp num" id="su-${k}" type="text" inputmode="${m}" maxlength="6" value="${esc(s[k] || '')}" autocomplete="off"><i>${u}</i></label>`).join('')}
    <p class="su-msg" id="su-msg" role="alert"></p>
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-calc">${L(`下一步`, `Next`)}</button>`;
  // done
  const g = s.goals && s.goals.settings.types;
  return `
    <h2>${s.mode === 'diet' ? L('你的熱量目標', 'Your calorie target') : s.mode === 'plan' ? L('換成這份課表？', 'Switch to this program?') : L('都準備好了', 'You\'re all set')}</h2>
    ${s.mode === 'plan' ? `<p class="muted">${L(`現在的「${esc(prog().title)}」會收進以前的課表，紀錄都會留著。`, `Your current "${esc(prog().title)}" moves to Past programs. Your records stay.`)}</p>` : ''}
    ${s.mode !== 'diet' && s.days !== 'own' ? setupPlanHtml() : ''}
    ${s.mode === 'new' && s.days === 'own' ? L('<div class="card su-sum"><small>你的課表</small><b>等一下匯入</b><p>按「開始使用」之後，貼上課表文字或選檔案。</p></div>', '<div class="card su-sum"><small>Your program</small><b>Import it next</b><p>After you tap Start, paste your program or pick a file.</p></div>') : ''}
    ${g ? `<div class="card su-sum"><small>${L(`每天大概吃`, `About this much a day`)}</small><b class="num">${g.rest.kcal} kcal</b><p>${L(`有訓練的日子 ${g.train.kcal} kcal，蛋白質 ${g.rest.p} g`, `On training days ${g.train.kcal} kcal, protein ${g.rest.p} g`)}</p>
      ${s.goals.held ? `<p class="su-held">${s.goals.held === 'age' ? L('還在成長，不建議刻意少吃', 'You\'re still growing, so eating less on purpose isn\'t a good idea') : L('你的體重已經偏輕，不建議再少吃', 'Your weight is already on the low side, so eating less isn\'t a good idea')}${L(`，所以先用「維持」來算。`, `, so we'll use Maintain for now.`)}</p>` : ''}
      <p class="small muted">${L(`這是公式估的，不是醫療建議。有疾病、懷孕或飲食上的困擾，請先問醫師或營養師。`, `This is a formula estimate, not medical advice. If you have a health condition, are pregnant or struggle with eating, ask a doctor or dietitian first.`)}</p></div>` : ''}
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-finish">${s.mode === 'new' ? L('開始使用', 'Start') : L('套用', 'Apply')}</button>
    ${s.mode === 'new' && storeKey === STORE_KEY ? L('<p class="small muted su-foot">紀錄會存在這支手機。在「我的」登入，換手機也不會不見。</p>', '<p class="small muted su-foot">Your records are saved on this phone. Sign in under Me so they\'re safe if you change phones.</p>') : ''}`;
}
function paintSetup() {
  const box = $('#setup');
  if (setup.step === 'wait') { box.innerHTML = L('<div class="su-in su-wait" role="status"><p>正在讀取你的紀錄…</p></div>', '<div class="su-in su-wait" role="status"><p>Loading your records…</p></div>'); return; }
  const steps = setupSteps(), i = steps.indexOf(setup.step);
  const all = setup.mode === 'new' && setup.diet == null ? 5 : steps.length;
  const signed = window.cloud && window.cloud.signedIn();
  box.innerHTML = `
    <div class="su-in">
      <div class="su-top">
        ${i > 0 ? L('<button type="button" class="icon-btn" data-action="su-back" aria-label="上一步">', '<button type="button" class="icon-btn" data-action="su-back" aria-label="Back">') + BACK_SVG + '</button>' : ''}
        <div class="su-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${all}" aria-valuenow="${i + 1}" aria-label="${L(`進度`, `Progress`)}"><i style="width:${((i + 1) / all) * 100}%"></i></div>
        ${setup.step === 'done' && setup.mode !== 'plan' ? '' : `<button type="button" class="link-btn small" data-action="su-skip">${setup.mode !== 'new' ? L('取消', 'Cancel') : L('略過', 'Skip')}</button>`}
      </div>
      ${setupBody()}
      ${i === 0 && setup.mode === 'new' && !signed ? L('<button type="button" class="link-btn su-login" data-action="wl-login">已經有帳號？登入</button>', '<button type="button" class="link-btn su-login" data-action="wl-login">Already have an account? Sign in</button>') : ''}
    </div>`;
  toTop();
}
function setupGo(d) { const s = setupSteps(); setup.step = s[s.indexOf(setup.step) + d] || s[0]; paintSetup(); }

function applySetup(skip) {
  const setupKey = setupSplit();
  const s = setup;
  if (s.mode === 'plan') { closeSetup(); planImportDraft = presetProgram(+s.days, setupKey, s.level); delete state.features.goal; applyPlanImport(); return; } // 剛選了一週幾天：每週目標照新課表
  if (s.mode === 'new') {
    const own = skip || s.days === 'own';
    state.program = own ? presetProgram() : presetProgram(+s.days, setupKey, s.level);
    state.features.diet = !skip && !!s.diet;
  }
  if (!skip && s.goals) {
    state.diet.settings = cleanDiet({ settings: s.goals.settings }).settings;
    if (!diet().weights[todayKey()]) diet().weights[todayKey()] = r1(s.kg);
  }
  saveState();
  closeSetup();
  if (s.mode === 'diet') { setTab('diet'); toast(L('熱量目標設好了，在「我的」可以再改', 'Calorie target set. You can change it under Me')); return; }
  setTab(localStorage.getItem(FR_INVITE) ? 'friends' : 'train');
  if (!skip && s.days === 'own') openPlanImport();
  else if (skip) toast(L('先給你一份三天的課表，在「我的」可以改', 'Here\'s a 3-day program to start. You can change it under Me'));
}

/* ---------- 跟雲端同步配合（cloud.js 呼叫） ---------- */
let setupWaitT = null;
// 登入了：介紹頁 / 引導先收起來，等雲端讀完再決定
function welcomeSignedIn() {
  const onWelcome = rootCls.contains('is-new'), inSetup = setup && setup.mode === 'new';
  if (!onWelcome && !inSetup) return;
  if ($('#modal').open) closeModal();
  if (onWelcome) leaveWelcome();
  setup = { mode: 'new', step: 'wait' };
  rootCls.add('is-setup');
  paintSetup();
  clearTimeout(setupWaitT);
  setupWaitT = setTimeout(() => { if (setup && setup.step === 'wait') closeSetup(); }, 10000); // 網路太慢：先進 App，讀到再說
}
// 雲端讀完第一輪：fresh = 這個帳號完全沒有資料
function setupCloudReady(fresh) {
  clearTimeout(setupWaitT);
  const waiting = setup && setup.step === 'wait';
  const unused = !state.sessions.length && !state.active && !state.diet.meals.length;
  if (fresh && unused && localStorage.getItem(WL_FLAG) !== 'off' && (waiting || !setup)) openSetup();
  else if (waiting) { closeSetup(); setTab(localStorage.getItem(FR_INVITE) ? 'friends' : 'train'); toast(L('歡迎回來', 'Welcome back')); }
}
// 「我的」打開飲食紀錄：從來沒設過目標就先算一次
function dietNeverSet() {
  return localStorage.getItem(WL_FLAG) !== 'off' && !state.diet.meals.length && JSON.stringify(state.diet.settings) === JSON.stringify(cleanDiet(null).settings);
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action^="wl-"], [data-action^="su-"]');
  if (!el) return;
  const keep = () => { for (const k of ['age', 'cm', 'kg']) setup[k] = $(`#su-${k}`).value.trim(); };
  switch (el.dataset.action) {
    case 'wl-go': // 電腦版頁首的按鈕（另取名字：測試點的是內文第一顆「立即開始」）
    case 'wl-start': {
      const known = wlKnown();
      leaveWelcome();
      if (!known) openSetup();
      break;
    }
    case 'wl-back': // 從「我的」打開介紹頁：回到「我的」
      leaveWelcome();
      setTab('me');
      break;
    case 'wl-login':
      openModal(`<div class="row"><h2 style="margin:0">${L(`登入`, `Sign in`)}</h2><span class="spacer"></span>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
        <div id="wl-login-box" style="margin-top:12px">${loginBoxHtml()}</div>`);
      fillLoginBox(Date.now());
      break;
    case 'su-set': { // 練多久、幾天：只換選項，不跳頁
      const { k, v } = el.dataset;
      setup[k] = v;
      paintSetup();
      const b = $(`[data-action=su-set][data-k="${k}"][data-v="${v}"]`);
      if (b) b.focus({ preventScroll: true });
      break;
    }
    case 'su-next': setup.split = ''; setup.more = false; setupGo(1); break;
    case 'su-more': setup.more = !setup.more; paintSetup(); break;
    case 'su-pick': {
      const { k, v } = el.dataset;
      if (k === 'split') { setup.split = v; setup.more = false; paintSetup(); break; }
      setup[k] = k === 'diet' ? v === '1' : v;
      if (k === 'diet' && !setup.diet) setup.goals = null;
      setupGo(1);
      break;
    }
    case 'su-sex':
      keep();
      setup.sex = el.dataset.v;
      for (const b of $$('.su-sex button')) { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
      break;
    case 'su-calc': {
      keep();
      const say = (t, id) => { $('#su-msg').textContent = t; if (id) $(id).focus(); };
      const age = parseNum(setup.age), cm = parseNum(setup.cm), kg = parseNum(setup.kg);
      if (!setup.sex) { say(L('選一下性別，或選「不想說」', 'Pick a sex, or Prefer not to say')); return; }
      if (age > 0 && age < 13) { say(L('熱量目標要 13 歲以上才能用，可以按「‹」改成先不記飲食', 'Calorie targets are for ages 13 and up. Tap ‹ to skip food tracking for now'), '#su-age'); return; }
      if (!(age >= 13 && age <= 100)) { say(L('年齡看起來不太對', 'That age doesn\'t look right'), '#su-age'); return; }
      if (!(cm >= 120 && cm <= 230)) { say(L('身高看起來不太對', 'That height doesn\'t look right'), '#su-cm'); return; }
      if (!(kg >= 30 && kg <= 250)) { say(L('體重看起來不太對', 'That weight doesn\'t look right'), '#su-kg'); return; }
      Object.assign(setup, { age, cm, kg });
      setup.goals = setupGoals(setup);
      setupGo(1);
      break;
    }
    case 'su-back': if (setup.step === 'body') keep(); setupGo(-1); break;
    case 'su-skip': if (setup.mode !== 'new') closeSetup(); else applySetup(true); break;
    case 'su-finish': applySetup(false); break;
  }
});

/* ---------- 啟動 ---------- */
if (rootCls.contains('is-new')) {
  // 從主畫面圖示打開的：不用再介紹一次，直接開始設定
  if (isStandalone() && !wlKnown()) { leaveWelcome(); openSetup(); } else wlPaint();
} else if (localStorage.getItem(SETUP_PEND) && localStorage.getItem(SETUP_PEND) === storeKey) openSetup();
