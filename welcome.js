/* =========================================================
 * 介紹頁（#welcome，內容在 index.html）和新手引導（#setup）
 * - 第一次來（這支手機沒有任何 gymlog.* 資料）：index.html 的 <head> 先加上 html.is-new，畫面一出來就是介紹頁
 * - 按「立即開始」→ 引導：一週練幾天、要不要記飲食、目標、身體數字 → 套用課表和熱量目標
 * - 從介紹頁登入：等雲端讀完，帳號裡有資料就直接進 App，是新帳號才問
 * ========================================================= */
const WL_FLAG = 'fitapp.welcome';      // '1' = 進過 App 了；'off' = 完全不顯示（自動測試用）
const SETUP_PEND = 'fitapp.setupPend'; // 引導做到一半：值是哪一份資料（storeKey），重開時接著問
const SETUP_SNAP = 'fitapp.setupSnap'; // 沒登入時引導設好的樣子：之後登入舊帳號，沒改過的就以雲端為準（cloud.js）
const rootCls = document.documentElement.classList;

/* ---------- 給新手的課表 ---------- */
const PRESET_EX = {
  'leg-press': { name: L('腿推機', 'Leg press'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'rdl': { name: L('啞鈴羅馬尼亞硬舉', 'Dumbbell Romanian deadlift'), muscle: L('腿後', 'Hamstrings'), group: '臀腿' },
  'hip-thrust': { name: L('臀推機', 'Hip thrust machine'), muscle: L('臀大肌', 'Glutes'), group: '臀腿' },
  'leg-curl': { name: L('坐姿腿彎舉', 'Seated leg curl'), muscle: L('腿後', 'Hamstrings'), group: '臀腿' },
  'goblet-squat': { name: L('啞鈴高腳杯深蹲', 'Dumbbell goblet squat'), muscle: L('股四頭', 'Quads'), group: '臀腿' },
  'chest-press': { name: L('坐姿胸推機', 'Seated chest press'), muscle: L('胸大肌', 'Chest'), group: '胸肌' },
  'db-incline-press': { name: L('啞鈴上胸推', 'Incline dumbbell press'), muscle: L('胸大肌上束', 'Upper chest'), group: '胸肌' },
  'lat-pulldown': { name: L('闊背滑輪下拉', 'Lat pulldown'), muscle: L('背闊肌', 'Lats'), group: '背部' },
  'cable-row': { name: L('滑輪划船', 'Cable row'), muscle: L('中背', 'Mid back'), group: '背部' },
  'db-shoulder-press': { name: L('啞鈴肩推', 'Dumbbell shoulder press'), muscle: L('前三角肌', 'Front delts'), group: '肩膀' },
  'lateral-raise': { name: L('啞鈴側平舉', 'Dumbbell lateral raise'), muscle: L('中三角肌', 'Side delts'), group: '肩膀' },
  'cable-triceps': { name: L('滑輪三頭屈伸', 'Cable triceps extension'), muscle: L('三頭外側頭', 'Triceps lateral head'), group: '三頭肌' },
  'db-curl': { name: L('啞鈴坐姿二頭彎舉', 'Seated dumbbell biceps curl'), muscle: L('二頭肌', 'Biceps'), group: '二頭肌', sub: L('短頭', 'Short head') },
  'crunch': { name: L('捲腹', 'Crunch'), muscle: L('腹直肌', 'Abs'), group: '核心' },
};
const PRESET_NOTE = { title: L('怎麼挑重量', 'How to pick a weight'), body: L('先從輕的開始，動作穩了再加。挑「做完目標次數後，大概還能再做 2 下」的重量。每一組都做到目標次數，下次就加一點點。會痛（不是痠）就停下來。', 'Start light and add weight once the movement feels steady. Pick a weight where you could do about 2 more reps after hitting the target. When every set reaches the target, add a little next time. Stop if it hurts (not just burns).') };
const PRESETS = {
  2: { id: 'fit-full-2', title: L('全身兩日', 'Full body, 2 days'), subtitle: L('一週兩練 · 每次都練全身', '2 days a week · full body each time'), days: [
    ['a', L('全身 A', 'Full body A'), L('腿 ＋ 胸 ＋ 背', 'Legs + chest + back'), [['leg-press', 3, 10], ['chest-press', 3, 10], ['cable-row', 3, 10], ['lateral-raise', 2, 12], ['crunch', 2, 12]]],
    ['b', L('全身 B', 'Full body B'), L('臀腿 ＋ 背 ＋ 肩', 'Glutes & legs + back + shoulders'), [['rdl', 3, 10], ['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-curl', 2, 12], ['cable-triceps', 2, 12]]],
  ] },
  3: { id: 'fit-full-3', title: L('全身三日', 'Full body, 3 days'), subtitle: L('一週三練 · 每次都練全身', '3 days a week · full body each time'), days: [
    ['a', L('全身 A', 'Full body A'), L('腿 ＋ 胸 ＋ 背', 'Legs + chest + back'), [['leg-press', 3, 10], ['chest-press', 3, 10], ['cable-row', 3, 10], ['crunch', 2, 12]]],
    ['b', L('全身 B', 'Full body B'), L('臀腿 ＋ 背 ＋ 肩', 'Glutes & legs + back + shoulders'), [['rdl', 3, 10], ['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-curl', 2, 12]]],
    ['c', L('全身 C', 'Full body C'), L('臀 ＋ 上胸 ＋ 手臂', 'Glutes + upper chest + arms'), [['hip-thrust', 3, 10], ['db-incline-press', 3, 10], ['lateral-raise', 3, 12], ['cable-triceps', 2, 12]]],
  ] },
  4: { id: 'fit-split-4', title: L('上下肢四日', 'Upper/lower, 4 days'), subtitle: L('一週四練 · 上半身、下半身輪流', '4 days a week · upper and lower body in turn'), days: [
    ['ua', L('上半身 A', 'Upper A'), L('胸 ＋ 背', 'Chest + back'), [['chest-press', 3, 10], ['cable-row', 3, 10], ['lateral-raise', 3, 12], ['cable-triceps', 2, 12]]],
    ['la', L('下半身 A', 'Lower A'), L('大腿前側 ＋ 腿後', 'Quads + hamstrings'), [['leg-press', 4, 10], ['leg-curl', 3, 10], ['crunch', 3, 12]]],
    ['ub', L('上半身 B', 'Upper B'), L('背 ＋ 肩', 'Back + shoulders'), [['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-incline-press', 3, 10], ['db-curl', 2, 12]]],
    ['lb', L('下半身 B', 'Lower B'), L('臀 ＋ 腿後', 'Glutes + hamstrings'), [['hip-thrust', 3, 10], ['rdl', 3, 10], ['goblet-squat', 3, 10]]],
  ] },
};
// 登入視窗：雲端同步的程式還沒載完就先顯示「載入中」，載好自動換成登入按鈕（網路慢的手機會遇到）
const loginBoxHtml = () => (window.cloud ? window.cloud.html() : L('<p class="small muted" data-loading>雲端同步載入中…</p>', '<p class="small muted" data-loading>Loading cloud sync…</p>'));
function fillLoginBox(t0) {
  const box = $('#wl-login-box');
  if (!box || !box.querySelector('[data-loading]')) return;
  const h = loginBoxHtml();
  if (!h.includes('data-loading')) box.innerHTML = h;
  else if (Date.now() - t0 < 60000) setTimeout(() => fillLoginBox(t0), 300);
}
function presetProgram(n) {
  const p = PRESETS[n];
  const ids = new Set(p.days.flatMap((d) => d[3].map((x) => x[0])));
  return cleanProgram({
    id: p.id, title: p.title, subtitle: p.subtitle, notes: [PRESET_NOTE],
    exercises: Object.fromEntries([...ids].map((id) => [id, PRESET_EX[id]])),
    days: p.days.map(([id, name, focus, items], i) => ({ id, name, focus, items, color: i })),
  });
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
  window.scrollTo(0, 0);
}
function leaveWelcome() {
  rootCls.remove('is-new');
  try { if (!localStorage.getItem(WL_FLAG)) localStorage.setItem(WL_FLAG, '1'); } catch (e) { /* 無痕模式 */ }
  if (location.hash === '#welcome') history.replaceState(null, '', `#${tab}`);
  window.scrollTo(0, 0);
}

/* ---------- 新手引導 ---------- */
let setup = null; // { step, mode: 'new' | 'diet', days, diet, goal, sex, age, cm, kg }
const SETUP_GOALS = [['cut', L('減脂', 'Lose fat'), L('比消耗少吃一點', 'Eat a little less than you burn')], ['bulk', L('增肌', 'Build muscle'), L('比消耗多吃一點', 'Eat a little more than you burn')], ['keep', L('維持', 'Maintain'), L('吃跟消耗差不多', 'Eat about what you burn')]];
const setupSteps = () => (setup.mode === 'diet' ? ['goal', 'body', 'done'] : ['days', 'diet', ...(setup.diet ? ['goal', 'body'] : []), 'done']);

function openSetup(mode = 'new') {
  setup = { mode, step: mode === 'diet' ? 'goal' : 'days', diet: mode === 'diet' ? true : null };
  if (mode === 'new') { try { localStorage.setItem(SETUP_PEND, storeKey); } catch (e) { /* 無痕模式 */ } }
  rootCls.add('is-setup');
  paintSetup();
}
function closeSetup() {
  setup = null;
  rootCls.remove('is-setup');
  try { localStorage.removeItem(SETUP_PEND); } catch (e) { /* 無痕模式 */ }
  $('#setup').innerHTML = '';
  window.scrollTo(0, 0);
}
const setupChoice = (k, v, title, sub, on) => `
  <button type="button" class="su-choice${on ? ' on' : ''}" data-action="su-pick" data-k="${k}" data-v="${v}"><b>${title}</b><small>${sub}</small></button>`;
function setupBody() {
  const s = setup;
  if (s.step === 'days') return `
    <h2>${L(`一週想練幾天？`, `How many days a week?`)}</h2><p class="muted">${L(`會先給你一份適合的課表，之後都能改。`, `We'll start you on a program that fits. You can change it any time.`)}</p>
    ${[['2', L('2 天', '2 days'), L('每次練全身', 'Full body each time')], ['3', L('3 天', '3 days'), L('每次練全身，剛開始練選這個', 'Full body each time. Pick this if you\'re new')], ['4', L('4 天', '4 days'), L('上半身、下半身輪流', 'Upper and lower body in turn')], ['own', L('我有自己的課表', 'I have my own program'), L('設定完就可以匯入', 'Import it after setup')]]
    .map(([v, t, d]) => setupChoice('days', v, t, d, s.days === v)).join('')}`;
  if (s.step === 'diet') return `
    <h2>${L(`要記飲食嗎？`, `Track what you eat?`)}</h2><p class="muted">${L(`之後在「我的」隨時可以打開或關掉。`, `You can turn this on or off any time in Me.`)}</p>
    ${setupChoice('diet', '1', L('要', 'Yes'), L('幫你算每天大概該吃多少', 'We\'ll work out roughly how much to eat each day'), s.diet === true)}
    ${setupChoice('diet', '0', L('先不用', 'Not now'), L('只記訓練，畫面比較簡單', 'Just training. A simpler app'), s.diet === false)}`;
  if (s.step === 'goal') return `
    <h2>${L(`你的目標是？`, `What's your goal?`)}</h2><p class="muted">${L(`用來估每天的熱量。`, `Used to estimate your daily calories.`)}</p>
    ${SETUP_GOALS.map(([v, t, d]) => setupChoice('goal', v, t, d, s.goal === v)).join('')}`;
  if (s.step === 'body') return `
    <h2>${L(`算一下你的熱量`, `Let's work out your calories`)}</h2><p class="muted">${L(`只用來計算，不會給好友看。`, `Only used for the calculation. Friends never see it.`)}</p>
    <div class="su-sex" role="group" aria-label="${L(`性別`, `Sex`)}">${[['f', L('女', 'Female')], ['m', L('男', 'Male')], ['x', L('不想說', 'Prefer not to say')]].map(([v, t]) => `<button type="button" class="${s.sex === v ? 'on' : ''}" aria-pressed="${s.sex === v}" data-action="su-sex" data-v="${v}">${t}</button>`).join('')}</div>
    ${[['age', L('年齡', 'Age'), L('歲', 'yrs'), 'numeric'], ['cm', L('身高', 'Height'), L('公分', 'cm'), 'decimal'], ['kg', L('體重', 'Weight'), L('公斤', 'kg'), 'decimal']].map(([k, t, u, m]) => `
      <label class="su-num"><span>${t}</span><input class="inp num" id="su-${k}" type="text" inputmode="${m}" maxlength="6" value="${esc(s[k] || '')}" autocomplete="off"><i>${u}</i></label>`).join('')}
    <p class="su-msg" id="su-msg" role="alert"></p>
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-calc">${L(`下一步`, `Next`)}</button>`;
  // done
  const p = s.mode === 'new' && s.days !== 'own' ? PRESETS[s.days] : null;
  const g = s.goals && s.goals.settings.types;
  return `
    <h2>${s.mode === 'diet' ? L('你的熱量目標', 'Your calorie target') : L('都準備好了', 'You\'re all set')}</h2>
    ${p ? `<div class="card su-sum"><small>${L(`你的課表`, `Your program`)}</small><b>${p.title}</b><p>${p.days.map((d) => `${d[1]}${L('：', ': ')}${d[2]}`).join('<br>')}</p></div>` : ''}
    ${s.mode === 'new' && s.days === 'own' ? L('<div class="card su-sum"><small>你的課表</small><b>等一下匯入</b><p>按「開始使用」之後，貼上課表文字或選檔案。</p></div>', '<div class="card su-sum"><small>Your program</small><b>Import it next</b><p>After you tap Start, paste your program or pick a file.</p></div>') : ''}
    ${g ? `<div class="card su-sum"><small>${L(`每天大概吃`, `About this much a day`)}</small><b class="num">${g.rest.kcal} kcal</b><p>${L(`有訓練的日子 ${g.train.kcal} kcal，蛋白質 ${g.rest.p} g`, `On training days ${g.train.kcal} kcal, protein ${g.rest.p} g`)}</p>
      ${s.goals.held ? `<p class="su-held">${s.goals.held === 'age' ? L('還在成長，不建議刻意少吃', 'You\'re still growing, so eating less on purpose isn\'t a good idea') : L('你的體重已經偏輕，不建議再少吃', 'Your weight is already on the low side, so eating less isn\'t a good idea')}${L(`，所以先用「維持」來算。`, `, so we'll use Maintain for now.`)}</p>` : ''}
      <p class="small muted">${L(`這是公式估的，不是醫療建議。有疾病、懷孕或飲食上的困擾，請先問醫師或營養師。`, `This is a formula estimate, not medical advice. If you have a health condition, are pregnant or struggle with eating, ask a doctor or dietitian first.`)}</p></div>` : ''}
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-finish">${s.mode === 'diet' ? L('套用', 'Apply') : L('開始使用', 'Start')}</button>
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
        ${i > 0 ? L('<button type="button" class="icon-btn" data-action="su-back" aria-label="上一步">‹</button>', '<button type="button" class="icon-btn" data-action="su-back" aria-label="Back">‹</button>') : ''}
        <div class="su-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${all}" aria-valuenow="${i + 1}" aria-label="${L(`進度`, `Progress`)}"><i style="width:${((i + 1) / all) * 100}%"></i></div>
        ${setup.step === 'done' ? '' : `<button type="button" class="link-btn small" data-action="su-skip">${setup.mode === 'diet' ? L('取消', 'Cancel') : L('略過', 'Skip')}</button>`}
      </div>
      ${setupBody()}
      ${i === 0 && setup.mode === 'new' && !signed ? L('<button type="button" class="link-btn su-login" data-action="wl-login">已經有帳號？登入</button>', '<button type="button" class="link-btn su-login" data-action="wl-login">Already have an account? Sign in</button>') : ''}
    </div>`;
  window.scrollTo(0, 0);
}
function setupGo(d) { const s = setupSteps(); setup.step = s[s.indexOf(setup.step) + d] || s[0]; paintSetup(); }

function applySetup(skip) {
  const s = setup;
  if (s.mode === 'new') {
    state.program = presetProgram(skip || s.days === 'own' ? 3 : s.days);
    state.features.diet = !skip && !!s.diet;
  }
  if (!skip && s.goals) {
    state.diet.settings = cleanDiet({ settings: s.goals.settings }).settings;
    if (!diet().weights[todayKey()]) diet().weights[todayKey()] = r1(s.kg);
  }
  saveState();
  if (s.mode === 'new' && storeKey === STORE_KEY) {
    try { localStorage.setItem(SETUP_SNAP, JSON.stringify({ program: state.program, features: state.features, settings: state.diet.settings })); } catch (e) { /* 無痕模式 */ }
  }
  closeSetup();
  if (s.mode === 'diet') { setTab('diet'); toast(L('熱量目標設好了，在「我的」可以再改', 'Calorie target set. You can change it under Me')); return; }
  setTab(localStorage.getItem(FR_INVITE) ? 'friends' : 'train');
  if (!skip && s.days === 'own') openPlanImport();
  else toast(skip ? L('先給你一份三日課表，在「我的」可以改', 'Here\'s a 3-day program to start. You can change it under Me') : L('設定好了，從這裡開始第一次訓練', 'All set. Start your first workout here'));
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
// 引導設好之後沒動過的課表 / 目標：登入有資料的帳號時用雲端的，不拿預設的去蓋掉
function setupUntouched(what) {
  try {
    const snap = JSON.parse(localStorage.getItem(SETUP_SNAP));
    if (!snap) return false;
    return what === 'diet' ? JSON.stringify(snap.settings) === JSON.stringify(state.diet.settings)
      : JSON.stringify([snap.program, snap.features]) === JSON.stringify([state.program, state.features]);
  } catch (e) { return false; }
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
    case 'su-pick': {
      const { k, v } = el.dataset;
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
    case 'su-skip': if (setup.mode === 'diet') closeSetup(); else applySetup(true); break;
    case 'su-finish': applySetup(false); break;
  }
});

/* ---------- 啟動 ---------- */
if (rootCls.contains('is-new')) {
  // 從主畫面圖示打開的：不用再介紹一次，直接開始設定
  if (isStandalone() && !wlKnown()) { leaveWelcome(); openSetup(); } else wlPaint();
} else if (localStorage.getItem(SETUP_PEND) && localStorage.getItem(SETUP_PEND) === storeKey) openSetup();
