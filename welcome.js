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
  'leg-press': { name: '腿推機', muscle: '股四頭', group: '臀腿' },
  'rdl': { name: '啞鈴羅馬尼亞硬舉', muscle: '腿後', group: '臀腿' },
  'hip-thrust': { name: '臀推機', muscle: '臀大肌', group: '臀腿' },
  'leg-curl': { name: '坐姿腿彎舉', muscle: '腿後', group: '臀腿' },
  'goblet-squat': { name: '啞鈴高腳杯深蹲', muscle: '股四頭', group: '臀腿' },
  'chest-press': { name: '坐姿胸推機', muscle: '胸大肌', group: '胸肌' },
  'db-incline-press': { name: '啞鈴上胸推', muscle: '胸大肌上束', group: '胸肌' },
  'lat-pulldown': { name: '闊背滑輪下拉', muscle: '背闊肌', group: '背部' },
  'cable-row': { name: '滑輪划船', muscle: '中背', group: '背部' },
  'db-shoulder-press': { name: '啞鈴肩推', muscle: '前三角肌', group: '肩膀' },
  'lateral-raise': { name: '啞鈴側平舉', muscle: '中三角肌', group: '肩膀' },
  'cable-triceps': { name: '滑輪三頭屈伸', muscle: '三頭外側頭', group: '三頭肌' },
  'db-curl': { name: '啞鈴坐姿二頭彎舉', muscle: '二頭肌', group: '二頭肌', sub: '短頭' },
  'crunch': { name: '捲腹', muscle: '腹直肌', group: '核心' },
};
const PRESET_NOTE = { title: '怎麼挑重量', body: '先從輕的開始，動作穩了再加。挑「做完目標次數後，大概還能再做 2 下」的重量。每一組都做到目標次數，下次就加一點點。會痛（不是痠）就停下來。' };
const PRESETS = {
  2: { id: 'fit-full-2', title: '全身兩日', subtitle: '一週兩練 · 每次都練全身', days: [
    ['a', '全身 A', '腿 ＋ 胸 ＋ 背', [['leg-press', 3, 10], ['chest-press', 3, 10], ['cable-row', 3, 10], ['lateral-raise', 2, 12], ['crunch', 2, 12]]],
    ['b', '全身 B', '臀腿 ＋ 背 ＋ 肩', [['rdl', 3, 10], ['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-curl', 2, 12], ['cable-triceps', 2, 12]]],
  ] },
  3: { id: 'fit-full-3', title: '全身三日', subtitle: '一週三練 · 每次都練全身', days: [
    ['a', '全身 A', '腿 ＋ 胸 ＋ 背', [['leg-press', 3, 10], ['chest-press', 3, 10], ['cable-row', 3, 10], ['crunch', 2, 12]]],
    ['b', '全身 B', '臀腿 ＋ 背 ＋ 肩', [['rdl', 3, 10], ['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-curl', 2, 12]]],
    ['c', '全身 C', '臀 ＋ 上胸 ＋ 手臂', [['hip-thrust', 3, 10], ['db-incline-press', 3, 10], ['lateral-raise', 3, 12], ['cable-triceps', 2, 12]]],
  ] },
  4: { id: 'fit-split-4', title: '上下肢四日', subtitle: '一週四練 · 上半身、下半身輪流', days: [
    ['ua', '上半身 A', '胸 ＋ 背', [['chest-press', 3, 10], ['cable-row', 3, 10], ['lateral-raise', 3, 12], ['cable-triceps', 2, 12]]],
    ['la', '下半身 A', '大腿前側 ＋ 腿後', [['leg-press', 4, 10], ['leg-curl', 3, 10], ['crunch', 3, 12]]],
    ['ub', '上半身 B', '背 ＋ 肩', [['lat-pulldown', 3, 10], ['db-shoulder-press', 3, 10], ['db-incline-press', 3, 10], ['db-curl', 2, 12]]],
    ['lb', '下半身 B', '臀 ＋ 腿後', [['hip-thrust', 3, 10], ['rdl', 3, 10], ['goblet-squat', 3, 10]]],
  ] },
};
// 登入視窗：雲端同步的程式還沒載完就先顯示「載入中」，載好自動換成登入按鈕（網路慢的手機會遇到）
const loginBoxHtml = () => (window.cloud ? window.cloud.html() : '<p class="small muted">雲端同步載入中…</p>');
function fillLoginBox(t0) {
  const box = $('#wl-login-box');
  if (!box || !box.textContent.includes('載入中')) return;
  const h = loginBoxHtml();
  if (!h.includes('載入中')) box.innerHTML = h;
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
  for (const [id, name, color, k] of [['rest', '休息日', 0, 1.3], ['light', '輕運動日', 1, 1.45], ['train', '訓練日', 2, 1.6]]) {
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
  for (const b of $$('#welcome [data-action="wl-start"]')) b.textContent = known ? '打開 App' : '立即開始';
  for (const b of $$('#welcome [data-action="wl-login"]')) b.hidden = !!(window.cloud && window.cloud.signedIn());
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
const SETUP_GOALS = [['cut', '減脂', '比消耗少吃一點'], ['bulk', '增肌', '比消耗多吃一點'], ['keep', '維持', '吃跟消耗差不多']];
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
    <h2>一週想練幾天？</h2><p class="muted">會先給你一份適合的課表，之後都能改。</p>
    ${[['2', '2 天', '每次練全身'], ['3', '3 天', '每次練全身，剛開始練選這個'], ['4', '4 天', '上半身、下半身輪流'], ['own', '我有自己的課表', '設定完就可以匯入']]
    .map(([v, t, d]) => setupChoice('days', v, t, d, s.days === v)).join('')}`;
  if (s.step === 'diet') return `
    <h2>要記飲食嗎？</h2><p class="muted">之後在「我的」隨時可以打開或關掉。</p>
    ${setupChoice('diet', '1', '要', '幫你算每天大概該吃多少', s.diet === true)}
    ${setupChoice('diet', '0', '先不用', '只記訓練，畫面比較簡單', s.diet === false)}`;
  if (s.step === 'goal') return `
    <h2>你的目標是？</h2><p class="muted">用來估每天的熱量。</p>
    ${SETUP_GOALS.map(([v, t, d]) => setupChoice('goal', v, t, d, s.goal === v)).join('')}`;
  if (s.step === 'body') return `
    <h2>算一下你的熱量</h2><p class="muted">只用來計算，不會給好友看。</p>
    <div class="su-sex" role="group" aria-label="性別">${[['f', '女'], ['m', '男'], ['x', '不想說']].map(([v, t]) => `<button type="button" class="${s.sex === v ? 'on' : ''}" aria-pressed="${s.sex === v}" data-action="su-sex" data-v="${v}">${t}</button>`).join('')}</div>
    ${[['age', '年齡', '歲', 'numeric'], ['cm', '身高', '公分', 'decimal'], ['kg', '體重', '公斤', 'decimal']].map(([k, t, u, m]) => `
      <label class="su-num"><span>${t}</span><input class="inp num" id="su-${k}" type="text" inputmode="${m}" maxlength="6" value="${esc(s[k] || '')}" autocomplete="off"><i>${u}</i></label>`).join('')}
    <p class="su-msg" id="su-msg" role="alert"></p>
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-calc">下一步</button>`;
  // done
  const p = s.mode === 'new' && s.days !== 'own' ? PRESETS[s.days] : null;
  const g = s.goals && s.goals.settings.types;
  return `
    <h2>${s.mode === 'diet' ? '你的熱量目標' : '都準備好了'}</h2>
    ${p ? `<div class="card su-sum"><small>你的課表</small><b>${p.title}</b><p>${p.days.map((d) => `${d[1]}：${d[2]}`).join('<br>')}</p></div>` : ''}
    ${s.mode === 'new' && s.days === 'own' ? '<div class="card su-sum"><small>你的課表</small><b>等一下匯入</b><p>按「開始使用」之後，貼上課表文字或選檔案。</p></div>' : ''}
    ${g ? `<div class="card su-sum"><small>每天大概吃</small><b class="num">${g.rest.kcal} kcal</b><p>有訓練的日子 ${g.train.kcal} kcal，蛋白質 ${g.rest.p} g</p>
      ${s.goals.held ? `<p class="su-held">${s.goals.held === 'age' ? '還在成長，不建議刻意少吃' : '你的體重已經偏輕，不建議再少吃'}，所以先用「維持」來算。</p>` : ''}
      <p class="small muted">這是公式估的，不是醫療建議。有疾病、懷孕或飲食上的困擾，請先問醫師或營養師。</p></div>` : ''}
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="su-finish">${s.mode === 'diet' ? '套用' : '開始使用'}</button>
    ${s.mode === 'new' && storeKey === STORE_KEY ? '<p class="small muted su-foot">紀錄會存在這支手機。在「我的」登入，換手機也不會不見。</p>' : ''}`;
}
function paintSetup() {
  const box = $('#setup');
  if (setup.step === 'wait') { box.innerHTML = '<div class="su-in su-wait" role="status"><p>正在讀取你的紀錄…</p></div>'; return; }
  const steps = setupSteps(), i = steps.indexOf(setup.step);
  const all = setup.mode === 'new' && setup.diet == null ? 5 : steps.length;
  const signed = window.cloud && window.cloud.signedIn();
  box.innerHTML = `
    <div class="su-in">
      <div class="su-top">
        ${i > 0 ? '<button type="button" class="icon-btn" data-action="su-back" aria-label="上一步">‹</button>' : ''}
        <div class="su-bar" role="progressbar" aria-valuemin="1" aria-valuemax="${all}" aria-valuenow="${i + 1}" aria-label="進度"><i style="width:${((i + 1) / all) * 100}%"></i></div>
        ${setup.step === 'done' ? '' : `<button type="button" class="link-btn small" data-action="su-skip">${setup.mode === 'diet' ? '取消' : '略過'}</button>`}
      </div>
      ${setupBody()}
      ${i === 0 && setup.mode === 'new' && !signed ? '<button type="button" class="link-btn su-login" data-action="wl-login">已經有帳號？登入</button>' : ''}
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
  if (s.mode === 'diet') { setTab('diet'); toast('熱量目標設好了，在「我的」可以再改'); return; }
  setTab(localStorage.getItem(FR_INVITE) ? 'friends' : 'train');
  if (!skip && s.days === 'own') openPlanImport();
  else toast(skip ? '先給你一份三日課表，在「我的」可以改' : '設定好了，從這裡開始第一次訓練');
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
  else if (waiting) { closeSetup(); setTab(localStorage.getItem(FR_INVITE) ? 'friends' : 'train'); toast('歡迎回來'); }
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
    case 'wl-start': {
      const known = wlKnown();
      leaveWelcome();
      if (!known) openSetup();
      break;
    }
    case 'wl-login':
      openModal(`<div class="row"><h2 style="margin:0">登入</h2><span class="spacer"></span>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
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
      if (!setup.sex) { say('選一下性別，或選「不想說」'); return; }
      if (age > 0 && age < 13) { say('熱量目標要 13 歲以上才能用，可以按「‹」改成先不記飲食', '#su-age'); return; }
      if (!(age >= 13 && age <= 100)) { say('年齡看起來不太對', '#su-age'); return; }
      if (!(cm >= 120 && cm <= 230)) { say('身高看起來不太對', '#su-cm'); return; }
      if (!(kg >= 30 && kg <= 250)) { say('體重看起來不太對', '#su-kg'); return; }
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
