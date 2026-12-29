'use strict';

/* =========================================================
 * 狀態與儲存
 * 資料存在 localStorage；登入後 cloud.js 會跟 Firebase 同步。
 * 沒登入用 STORE_KEY，登入後每個帳號一份：STORE_KEY + '.u.' + uid
 * ========================================================= */
const STORE_KEY = 'gymlog.v1';
const LAST_STORE = 'gymlog.store'; // 上次用的是哪一份（開 App 時先顯示它，不用等登入）
let storeKey = localStorage.getItem(LAST_STORE) || STORE_KEY;
let storeRaw = localStorage.getItem(storeKey); // 這個分頁上次讀到 / 寫進去的樣子：不一樣 = 別的分頁寫過（cloud.js 用）
const TARGET_MIN = 40;
const WEEKDAY = [L('日', 'Sun'), L('一', 'Mon'), L('二', 'Tue'), L('三', 'Wed'), L('四', 'Thu'), L('五', 'Fri'), L('六', 'Sat')];
const MOODS = ['😫', '😮‍💨', '🙂', '💪', '🔥'];
const KG_PER_LB = 0.45359237;

const GROUPS = ['胸肌', '背部', '肩膀', '二頭肌', '三頭肌', '臀腿', '核心', '其他']; // 顯示順序：胸、背、肩、二頭、三頭、臀腿、核心
const GROUP_ALIAS = { 胸大肌: '胸肌' }; // 舊名稱

// 每個肌群的細分部位；動作沒指定時，照「部位」和動作名稱的關鍵字猜（由上往下，先對到先算）
const SUBS = {
  胸肌: [['上胸', /上胸|上束|鎖骨|上斜|由下往上|低位|incline/i], ['下胸', /下胸|下束|下斜|雙槓|撐體|由上往下|高位|dip|decline/i], ['中胸', /中胸|胸|臥推|夾胸|飛鳥|伏地挺身|蝴蝶|bench|fly|press/i]],
  背部: [['下背', /下背|豎脊|背伸|山羊|羅馬椅/], ['上斜方', /斜方|聳肩|shrug/i], ['背闊肌', /背闊|下拉|引體|直臂|拉背|pull ?down|pull-?up|pullover/i], ['中背', /中背|菱形|划船|row/i]],
  肩膀: [['後三角', /後三角|後束|反向飛鳥|面拉|俯身|後肩|rear|face ?pull/i], ['中三角', /中三角|中束|側平舉|側舉|直立划船|lateral/i], ['前三角', /前三角|前束|前平舉|肩推|推舉|阿諾|press/i]],
  二頭肌: [['肱肌', /肱肌|肱橈|錘|hammer/i], ['長頭', /長頭|上斜|貝氏|拜耳|bayesian|incline/i], ['短頭', /短頭|牧師|集中|蜘蛛|preacher|concentration|spider/i]],
  三頭肌: [['長頭', /長頭|過頭|頭上|頭後|法式|仰臥|overhead|skull/i], ['內側頭', /內側頭|反手|反握|reverse/i], ['外側頭', /外側頭|下壓|窄握|撐體|雙槓|pushdown|dip/i]],
  臀腿: [['小腿', /小腿|提踵|calf/i], ['腿後', /腿後|膕繩|股二頭|腿彎|羅馬尼亞|直腿硬舉|硬舉|RDL|curl/i], ['內收', /內收|adduct/i], ['臀部', /臀|髖|橋|外展|abduct|glute|hip/i], ['股四頭', /股四|腿伸|深蹲|腿推|蹬腿|弓箭|分腿|保加利亞|哈克|squat|lunge|leg press|extension/i]],
  核心: [['腹斜肌', /斜|側棒|轉體|俄羅斯|伐木|oblique|twist/i], ['深層核心', /棒式|死蟲|真空|鳥狗|plank|dead ?bug/i], ['腹直肌', /腹直|捲腹|仰臥起坐|舉腿|腹|crunch|sit-?up|leg raise/i]],
};
// 顯示順序（上到下、前到後）；SUBS 的順序是比對的優先順序
const SUB_ORDER = {
  胸肌: ['上胸', '中胸', '下胸'], 背部: ['背闊肌', '中背', '上斜方', '下背'], 肩膀: ['前三角', '中三角', '後三角'],
  二頭肌: ['長頭', '短頭', '肱肌'], 三頭肌: ['長頭', '外側頭', '內側頭'], 臀腿: ['股四頭', '腿後', '臀部', '內收', '小腿'], 核心: ['腹直肌', '腹斜肌', '深層核心'],
};
const subNames = (g) => SUB_ORDER[g] || [];
// 動作屬於哪個細分部位：有指定（ex.sub）用指定的，不然照關鍵字猜；猜不到回傳 ''
function exSub(ex) {
  const list = SUBS[ex.group];
  if (!list) return '';
  if (ex.sub && subNames(ex.group).includes(ex.sub)) return ex.sub;
  const text = `${ex.muscle || ''} ${ex.name || ''}`;
  for (const [n, re] of list) if (re.test(ex.muscle || '')) return n; // 先看「部位」
  for (const [n, re] of list) if (re.test(text)) return n;
  return '';
}
const ARCHIVE_MAX = 30;      // 以前的課表最多留幾份
const DAY_COLORS = 6;      // style.css 的 --dc-0 ~ --dc-5
const HEAT_COLOR_MAX = 3;  // 一週超過 3 天，日曆改用單一顏色（太多顏色在格子上分不出來）

const NOTE_MAX = 200; // 動作備註：插銷格數、動作要點…
// 放在 loadState 之前：一打開就要用來清理存過的運動紀錄
// met：輕鬆 / 中等 / 激烈 的代謝當量（Compendium of Physical Activities 常見值）；dist：距離單位
const ACT_TYPES = {
  swim: { name: L('游泳', 'Swimming'), short: L('游泳', 'Swim'), ico: '🏊', met: [6, 8.3, 10], dist: 'm' },
  run: { name: L('跑步', 'Running'), ico: '🏃', met: [7, 9.8, 11.5], dist: 'km' },
  bike: { name: L('騎車', 'Cycling'), ico: '🚴', met: [4, 6.8, 10], dist: 'km' },
  walk: { name: L('走路', 'Walking'), ico: '🚶', met: [2.8, 3.5, 5], dist: 'km' },
  hike: { name: L('爬山', 'Hiking'), ico: '⛰️', met: [5.3, 6, 7.8], dist: 'km' },
  yoga: { name: L('瑜伽伸展', 'Yoga & stretching'), short: L('瑜伽', 'Yoga'), ico: '🧘', met: [2.5, 3, 4] },
  dance: { name: L('有氧舞蹈', 'Dance cardio'), short: L('舞蹈', 'Dance'), ico: '💃', met: [5, 7.3, 9] },
  gym: { name: L('健身', 'Gym'), ico: '🏋️', met: [3.5, 5, 6] },
  ball: { name: L('球類', 'Ball sports'), short: L('球類', 'Ball'), ico: '🏸', met: [4.5, 6, 8] },
  other: { name: L('其他', 'Other'), ico: '✨', met: [3.5, 5, 8] },
};
const ACT_LEVELS = [L('輕鬆', 'Easy'), L('中等', 'Moderate'), L('激烈', 'Hard')];
const GOAL_MAX = 7, LIFT_MAX = 3; // 每週目標最多幾次、重量目標最多幾個（放最上面：一開機讀存檔就會用到）
const DEFAULT_STATE = { version: 1, unit: 'kg', restSec: 90, sessions: [], activities: [], active: null, program: null, archived: [], diet: null, body: {}, features: null, fixes: [] };

let state = loadState();
let planEditing = false;
let meView = 'main';     // 我的：main | plan 看課表
let openCards = new Set();   // 訓練中手動展開的動作卡
let tab = 'diet';
let dataView = 'train';  // 統計頁：diet 飲食體重 | train 訓練紀錄 | ex 動作進度
let anWeeks = 1;         // 動作進度 → 分析看最近幾週：1（本週，預設）、4 或 12
const periodName = (w) => (w === 1 ? L('本週', 'This week') : `${L(`近 ${w} 週`, `Last ${w} weeks`)}`);
const AN = 'an';         // progressEx 是這個值 = 這個肌群的分析
let progressEx = null;
let progressGroup = null; // 動作進度：先選肌群再選動作
let progressMetric = 'top';
let histDay = 'all';     // 訓練紀錄篩選：all 或某個課表日 id
let histMonths = 3;      // 訓練紀錄先顯示幾個月，按「更早」再加
let rest = null;          // { endsAt, total, alerted }
let wakeLock = null;
let audioCtx = null;

function loadState(key = storeKey) {
  let s = null;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && saved.version === 1) s = { ...DEFAULT_STATE, ...saved };
  } catch (e) { /* 壞掉的資料就從頭開始 */ }
  s = s || structuredClone(DEFAULT_STATE);
  s.program = cleanProgram(s.program) || structuredClone(DEFAULT_PROGRAM);
  s.archived = cleanArchived(s.archived);
  s.fixes = Array.isArray(s.fixes) ? s.fixes.filter((x) => typeof x === 'string').slice(0, 50) : [];
  // 一次性：沒寫長頭短頭的二頭彎舉設成短頭（之後可以在編輯動作改）
  if (!s.fixes.includes('curl-short')) {
    for (const ex of Object.values(s.program.exercises)) {
      if (ex.group === '二頭肌' && /二頭彎舉/.test(ex.name) && !ex.sub && !exSub(ex)) ex.sub = '短頭';
    }
    s.fixes.push('curl-short');
  }
  if (!s.fixes.includes('notes-back')) {
    const key = (n) => String(n || '').replace(/\s+/g, '').toLowerCase();
    for (const ex of Object.values(s.program.exercises)) {
      if (ex.note) continue;
      const old = s.archived.map((p) => Object.values(p.exercises).find((x) => x.note && key(x.name) === key(ex.name))).find(Boolean);
      if (old) ex.note = old.note;
    }
    s.fixes.push('notes-back');
  }
  s.diet = cleanDiet(s.diet);
  s.body = cleanBody(s.body);
  s.activities = cleanActivities(s.activities);
  s.features = cleanFeatures(s.features);
  for (const x of s.sessions) {
    if (x.dayName) continue;
    const d = s.program.days.find((y) => y.id === x.dayId);
    if (d) x.dayName = d.name;
  }
  return s;
}

const prog = () => state.program;

// 要用哪些功能（跟著帳號同步）。飲食紀錄關掉時：沒有飲食分頁、飲食體重統計、飲食目標；資料都留著
// goal：自己訂的每週目標（1–7 次）；沒訂就跟課表的天數一樣
function cleanFeatures(f) {
  const g = f ? Math.round(+f.goal) : 0;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 2000 ? Math.round(v * 100) / 100 : null);
  // lifts：重量目標 { ex 動作, w 目標重量, u 單位, from 訂的時候最重做到多少, at 什麼時候訂的 }
  const lifts = (f && Array.isArray(f.lifts) ? f.lifts : [])
    .filter((x) => x && typeof x.ex === 'string' && /^[\w-]{1,40}$/.test(x.ex) && num(x.w) > 0)
    .filter((x, i, a) => a.findIndex((y) => y.ex === x.ex) === i).slice(0, LIFT_MAX)
    .map((x) => ({ ex: x.ex, w: num(x.w), u: x.u === 'lb' ? 'lb' : 'kg', from: num(x.from) || 0, at: Number.isFinite(x.at) ? Math.round(x.at) : 0 }));
  return { diet: !(f && f.diet === false), ...(g >= 1 && g <= GOAL_MAX ? { goal: g } : {}), ...(lifts.length ? { lifts } : {}) };
}
const dietOn = () => state.features.diet;

// 課表可能來自手機儲存或備份檔：只留下認得的欄位
// 動作目前用的重量（課表裡記的，第一次練就先填這個）
function exWeight(v) {
  const w = typeof v === 'string' ? parseFloat(v) : v;
  return typeof w === 'number' && w > 0 && w <= 1000 ? Math.round(w * 100) / 100 : 0;
}

// 課表裡一個動作的附加設定（第 4 格）：
//   drop：遞減，每組做完接著降重再做，最多 3 段 [{ r: 次數, w: 第一次練的重量 }]
//   ss：跟下一個動作做超級組（輪流做，一輪做完才休息）
function cleanItemOpts(o) {
  if (!o || typeof o !== 'object') return null;
  const drop = (Array.isArray(o.drop) ? o.drop : [])
    .map((d) => d && { r: Math.round(Number(d.r)), w: exWeight(d.w) })
    .filter((d) => d && d.r >= 1 && d.r <= 50).slice(0, 3)
    .map((d) => (d.w ? d : { r: d.r }));
  const out = { ...(drop.length ? { drop } : {}), ...(o.ss === true ? { ss: true } : {}) };
  return Object.keys(out).length ? out : null;
}
const itemOpts = (item) => item[3] || {};
// 超級組最後一個動作不能再接下一個
function fixLastSs(items) {
  const last = items[items.length - 1];
  if (last && last[3] && last[3].ss) {
    const { ss, ...rest } = last[3];
    if (Object.keys(rest).length) last[3] = rest; else last.length = 3;
  }
  return items;
}
// 超級組：連續幾個動作（前面的都標了 ss）算一組，回傳 i 所在那組的頭尾 [a, b]
function ssRange(items, i, isSs) {
  let a = i, b = i;
  while (a > 0 && isSs(items[a - 1])) a--;
  while (b < items.length - 1 && isSs(items[b])) b++;
  return [a, b];
}
const planSs = (item) => !!itemOpts(item).ss;
const liveSs = (it) => !!it.ss;

function cleanProgram(p) {
  const safeId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const int = (v, lo, hi, dflt) => (Number.isInteger(v) && v >= lo && v <= hi ? v : dflt);
  if (!p || typeof p !== 'object' || !p.exercises || !Array.isArray(p.days)) return null;
  const exercises = {};
  for (const [id, ex] of Object.entries(p.exercises)) {
    if (!safeId(id) || !ex) continue;
    exercises[id] = {
      name: str(ex.name, 40) || L('未命名動作', 'Untitled exercise'),
      muscle: str(ex.muscle, 20),
      group: GROUPS.includes(GROUP_ALIAS[ex.group] || ex.group) ? GROUP_ALIAS[ex.group] || ex.group : '其他',
      ...(ex.sub && subNames(GROUP_ALIAS[ex.group] || ex.group).includes(ex.sub) ? { sub: ex.sub } : {}),
      ...(ex.note ? { note: str(ex.note, NOTE_MAX) } : {}),
      ...(ex.unit === 'kg' || ex.unit === 'lb' ? { unit: ex.unit } : {}),
      ...(exWeight(ex.w) ? { w: exWeight(ex.w), ...(Number.isFinite(ex.wAt) && ex.wAt > 0 ? { wAt: ex.wAt } : {}) } : {}),
    };
  }
  const days = p.days
    .filter((d) => d && safeId(d.id) && Array.isArray(d.items))
    .map((d, i) => ({
      id: d.id,
      color: int(d.color, 0, DAY_COLORS - 1, i % DAY_COLORS),
      name: str(d.name, 20) || `${L(`第 ${i + 1} 天`, `Day ${i + 1}`)}`,
      focus: str(d.focus, 30),
      ...(d.act && typeof d.act === 'object' ? { act: cleanDayAct(d.act) } : {}),
      items: d.act ? [] : fixLastSs(d.items
        .filter((it) => Array.isArray(it) && exercises[it[0]])
        .map(([id, n, r, o]) => {
          const opts = cleanItemOpts(o);
          return [id, int(n, 1, 10, 3), int(r, 1, 50, 10), ...(opts ? [opts] : [])];
        })),
    }));
  if (!days.length) return null;
  return {
    id: safeId(p.id) ? p.id : 'p' + Date.now().toString(36),
    title: str(p.title, 40) || L('我的課表', 'My program'),
    subtitle: str(p.subtitle, 80),
    ...(int(p.week, 1, GOAL_MAX, 0) ? { week: p.week } : {}),
    exercises,
    days,
    notes: Array.isArray(p.notes)
      ? p.notes.filter((n) => n).map((n) => ({ title: str(n.title, 30), body: str(n.body, 2000) }))
      : [],
  };
}

// 課表裡的「其他運動日」：可以選的運動種類、固定星期幾（null = 跟其他天一起輪）
function cleanDayAct(a) {
  const types = (Array.isArray(a.types) ? a.types : []).filter((t, i, arr) => ACT_TYPES[t] && arr.indexOf(t) === i).slice(0, 10);
  return { types: types.length ? types : ['swim'], wd: Number.isInteger(a.wd) && a.wd >= 0 && a.wd <= 6 ? a.wd : null };
}
const isActDay = (d) => !!(d && d.act);
const WD_NAMES = [L('日', 'Sunday'), L('一', 'Monday'), L('二', 'Tuesday'), L('三', 'Wednesday'), L('四', 'Thursday'), L('五', 'Friday'), L('六', 'Saturday')];

// 回傳有沒有存成功
function saveState(fromCloud = false) {
  weighDays = null;
  let ok = true;
  try {
    const raw = JSON.stringify(state);
    localStorage.setItem(storeKey, raw);
    storeRaw = raw;
  } catch (e) {
    ok = false;
    storeRaw = false; // 存著的比現在舊，同步紀錄先不要跟著更新
    toast(L('儲存失敗，瀏覽器空間可能不足', 'Couldn\'t save. The browser may be out of space'));
  }
  if (!fromCloud && window.cloud) window.cloud.changed();
  return ok;
}

// 換到另一份資料（登入 / 登出 / 切換查看的人）。adopt：這份還沒有資料時，先把未登入時的資料搬進來
function switchStore(key, adopt = false) {
  if (adopt && localStorage.getItem(key) == null && localStorage.getItem(STORE_KEY) != null) {
    localStorage.setItem(key, localStorage.getItem(STORE_KEY));
    localStorage.removeItem(STORE_KEY);
  }
  storeKey = key;
  if (key === STORE_KEY) localStorage.removeItem(LAST_STORE); else localStorage.setItem(LAST_STORE, key);
  storeRaw = localStorage.getItem(key);
  state = loadState(key);
  // 打開 App 確認完登入也會走到這裡：還是同一次訓練的話，休息繼續倒數
  if (!rest || !state.active || state.active.id !== rest.id) stopRest();
  render();
}

// 課表的內容（天、動作名稱）寫成一串字，比較兩份是不是一樣；textHash 再壓成短代號
const programShape = (p) => JSON.stringify([p.days, Object.entries(p.exercises).map(([id, x]) => [id, x.name])]);
function textHash(s) {
  let h = 5381;
  for (const ch of s) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return h.toString(36);
}
/* ---------- 把另一份資料併進現在這一份 ----------
 * 沒登入時記的 → 登入後的帳號（cloud.js）。紀錄全部加進來；課表、目標這些設定以帳號的為準。
 * g：loadState() 讀出來的樣子。回傳加了幾筆 { s: 訓練, m: 飲食 } */
function mergeStore(g) {
  // 1. 課表：帳號用自己的。那份練過、或自己改過的，收進以前的課表，紀錄才找得到動作和天的名字
  const known = (id) => id === prog().id || (state.archived || []).some((x) => x.id === id);
  const hasEx = (id) => !!prog().exercises[id] || (state.archived || []).some((x) => x.exercises[id]);
  const shape = programShape;
  const gActive = g.active && Array.isArray(g.active.items) ? g.active : null;
  const trained = [...g.sessions, ...(gActive ? [gActive] : [])].filter((s) => s && Array.isArray(s.items));
  const usedEx = new Set(trained.flatMap((s) => s.items.map((it) => it.exId)));
  state.archived = cleanArchived([...(state.archived || []), ...(g.archived || []).filter((x) => !known(x.id))]);
  const p = g.program;
  const inUse = trained.some((s) => s.programId === p.id) || (g.activities || []).some((a) => a.programId === p.id);
  const own = !isPreset(p) && shape(cleanProgram(DEFAULT_PROGRAM)) !== shape(p);
  const same = [prog(), ...state.archived].some((x) => x.id === p.id && shape(x) === shape(p));
  let newId = p.id;
  if (!same && ([...usedEx].some((id) => p.exercises[id] && !hasEx(id)) || (inUse && !known(p.id)) || own)) {
    // 帳號也有同代號的課表、但內容不一樣：換一個代號（從內容算出來，重做一次也不會多一份）
    if (known(p.id)) {
      newId = `p${textHash(shape(p))}`;
    }
    if (!known(newId)) {
      archiveProgram({ ...p, id: newId });
      const copy = state.archived[0];
      for (const id of usedEx) if (p.exercises[id] && !copy.exercises[id]) copy.exercises[id] = p.exercises[id];
    }
  }
  const moved = (x) => (x.programId === p.id ? { ...x, programId: newId } : x);
  // 2. 紀錄：代號沒有的才加
  const add = (list, more) => { const ids = new Set(list.map((x) => x.id)); return more.filter((x) => x && !ids.has(x.id)); };
  const ses = add(state.sessions, g.sessions.map(cleanSession)).map(moved);
  const meals = add(state.diet.meals, g.diet.meals);
  state.sessions = [...state.sessions, ...ses].sort((a, b) => a.startedAt - b.startedAt);
  state.diet.meals.push(...meals);
  state.activities = cleanActivities([...(state.activities || []), ...add(state.activities || [], g.activities || []).map(moved)]);
  // 3. 一天一筆的：同一天兩邊都有就用剛記的
  state.diet.weights = { ...state.diet.weights, ...g.diet.weights };
  for (const [k, v] of Object.entries(g.diet.dayTypes)) if (v in state.diet.settings.types) state.diet.dayTypes[k] = v;
  state.body = cleanBody({ ...state.body, ...g.body });
  // 4. 練到一半的
  if (gActive && !workoutEnded(gActive.id)) state.active = keepBothActive(state.active, moved(gActive));
  return { s: ses.length, m: meals.length };
}
// 兩邊各有一次進行中的訓練：後開始的繼續，先開始的有練就存成紀錄，不會弄丟
function keepBothActive(a, b) {
  if (!a || !b || a.id === b.id) return a || b;
  const [old, now] = a.startedAt <= b.startedAt ? [a, b] : [b, a];
  if (doneSets(old) && !state.sessions.some((s) => s.id === old.id)) {
    state.sessions.push(sessionFrom(old));
    state.sessions.sort((x, y) => x.startedAt - y.startedAt);
    toast(L('另一台也開始了一次訓練，先練的那次已經存成紀錄', 'Another device started a workout too. The earlier one was saved to your records'));
  }
  markEnded(old.id);
  return now;
}

/* =========================================================
 * 小工具
 * ========================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 外觀：簡約白 / 黑金 / 跟隨系統（存在這支手機，不同步） ---------- */
const THEME_KEY = 'fitapp.theme';
const darkMq = matchMedia('(prefers-color-scheme: dark)');
function themePref() {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'dark' || t === 'auto' || t === 'cute' ? t : 'light'; } catch (e) { return 'light'; }
}
function applyTheme() {
  const p = themePref();
  const t = p === 'auto' ? (darkMq.matches ? 'dark' : 'light') : p;
  document.documentElement.dataset.theme = t;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0a0908' : t === 'cute' ? '#fff3ea' : '#e6e0d9');
  const fav = $('link[rel="icon"]'); // 瀏覽器分頁的小圖示：跟選單上的 App 圖示一樣
  if (fav) fav.setAttribute('href', `icons/${t === 'dark' ? 'gold' : t === 'cute' ? 'pets' : 'caramel'}-180.png`);
  if (t === 'cute') keepMascots();
}
// 可愛主題的 Lulu、Mimi：有網路時先全部抓一次，sw.js 會存起來，沒訊號時每一頁的圖才都在
function keepMascots() {
  if (keepMascots.done || !navigator.onLine || !('serviceWorker' in navigator)) return;
  keepMascots.done = true;
  navigator.serviceWorker.ready.then(() => setTimeout(() => {
    for (const n of ['lulu', 'mimi', 'lulu-avatar', 'mimi-avatar']) new Image().src = `mascots/${n}.png`;
  }, 2500)).catch(() => {});
}
function setTheme(v) {
  try { localStorage.setItem(THEME_KEY, v); } catch (e) { /* 無痕模式存不了就只套這次 */ }
  const root = document.documentElement;
  if (!reducedMotion()) { root.classList.add('theme-anim'); setTimeout(() => root.classList.remove('theme-anim'), 500); }
  applyTheme();
}
darkMq.addEventListener('change', () => { if (themePref() === 'auto') applyTheme(); });
applyTheme();

const dayById = (id) => prog().days.find((d) => d.id === id) || { id, name: L('已刪除的課表', 'Deleted program day'), focus: '', items: [], color: null };
const exById = (id) => prog().exercises[id]
  || (state.archived || []).map((p) => p.exercises[id]).find(Boolean)
  || { name: L('已刪除的動作', 'Deleted exercise'), muscle: '', group: '其他' };
const planWeek = () => prog().week || prog().days.length; // 這份課表一週練幾次：輪著練的（四天份、一週練五天）會寫 week
const perWeek = () => (state.features && state.features.goal) || planWeek(); // 每週目標：自己訂的優先，沒訂就照課表
const dayCls = (d) => (d.color == null ? 'dc-none' : `dc-${d.color}`);
// 紀錄存了當時的天名；天被刪掉或改名後，舊紀錄仍顯示當時的名字
// 紀錄是哪個課表的哪天：用那次練的課表（現在的或封存的）找，不同課表的天可能同 id
function sessionDay(s) {
  const p = s.programId === prog().id ? prog() : (state.archived || []).find((x) => x.id === s.programId);
  const d = p && p.days.find((x) => x.id === s.dayId);
  return { name: d ? d.name : (s.dayName || L('已刪除的課表', 'Deleted program day')), color: d ? d.color : null };
}

// 重量單位跟著動作走（課表編輯裡選）；沒選過的動作沿用舊版的全域單位
const exUnit = (exId) => { const u = exById(exId).unit; return u === 'kg' || u === 'lb' ? u : state.unit; };
// 紀錄裡每個動作當時用的單位（舊紀錄整次只有一個單位）
const itUnit = (s, it) => it.unit || s.unit;
// 一次訓練的總量用多數動作的單位
function volUnit(s) {
  const lb = s.items.filter((it) => exUnit(it.exId) === 'lb').length;
  return lb * 2 > s.items.length ? 'lb' : 'kg';
}

// 換某個動作的單位。以前有用另一個單位記的紀錄時問一次：
// 以前其實就是這個單位（只是標錯）→ 改標；真的是另一個單位 → 照換算顯示
async function switchExUnit(exId, to) {
  const ex = prog().exercises[exId];
  if (!ex || (to !== 'kg' && to !== 'lb')) return;
  const a = state.active;
  const live = a ? a.items.filter((it) => it.exId === exId && itUnit(a, it) !== to) : [];
  if (exUnit(exId) === to && !live.length) return;
  const from = to === 'kg' ? 'lb' : 'kg';
  const old = state.sessions.filter((s) => s.items.some((it) => it.exId === exId && it.sets.length && itUnit(s, it) !== to));
  let relabel = true;
  if (old.length) {
    const recent = old[old.length - 1];
    const w = recent.items.find((it) => it.exId === exId && it.sets.length).sets[0].w;
    const sample = w == null ? '' : `${L(`例如上次記的 ${fmtW(w)} ${from}：選「是」會變成 ${fmtW(w)} ${to}，選「不是」會換算成 ${fmtW(convert(w, from, to))} ${to}。`, `For example, the last ${fmtW(w)} ${from}: Yes keeps it as ${fmtW(w)} ${to}, No converts it to ${fmtW(convert(w, from, to))} ${to}.`)}`;
    const pick = await choiceDialog(`${L(`以前的${ex.name}也是 ${to} 嗎？`, `Were the earlier ${ex.name} records in ${to} too?`)}`,
      `${L(`有 ${old.length} 次紀錄是用 ${from} 記的。${sample}`, `${old.length} records were logged in ${from}. ${sample}`)}`,
      [['same', `${L(`是，以前記的就是 ${to}`, `Yes, they were in ${to}`)}`, 'btn-primary'], ['convert', `${L(`不是，以前真的是 ${from}`, `No, they really were ${from}`)}`, '']]);
    if (!pick) return;
    relabel = pick === 'same';
  }
  if (relabel) {
    for (const s of old) for (const it of s.items) if (it.exId === exId) it.unit = to;
  }
  // 正在練的：改標就是數字不動；換算就連同已填的重量一起換
  for (const it of live) {
    if (!relabel) {
      for (const set of it.sets) {
        set.w = convert(set.w, itUnit(a, it), to);
        for (const d of set.d || []) d.w = convert(d.w, itUnit(a, it), to);
      }
    }
    it.unit = to;
  }
  ex.unit = to;
  saveState();
  render();
  toast(`${L(`${ex.name} 改用 ${to}`, `${ex.name} now uses ${to}`)}`);
}

function convert(w, from, to = state.unit) {
  if (w == null || from === to) return w;
  const v = from === 'kg' ? w / KG_PER_LB : w * KG_PER_LB;
  return Math.round(v * 2) / 2;
}
function fmtW(w) {
  if (w == null || Number.isNaN(w)) return '—';
  return String(Math.round(w * 100) / 100);
}
// 一組的寫法：6×8，有遞減就接著寫 +2×10
// 徒手的動作：重量可以不填，打勾就當 0（顯示「自重」）
const BW_RE = /徒手|捲腹|卷腹|仰臥起坐|棒式|棒撐|平板支撐|死蟲|鳥狗|抬腿|舉腿|伏地挺身|引體|單槓|雙槓|撐體|俄羅斯轉體|波比|登山者|山羊挺身|bodyweight|crunch|sit-?up|plank|dead ?bug|bird ?dog|leg raise|push-?up|pull-?up|chin-?up|\bdips?\b|burpee/i;
const isBw = (id) => BW_RE.test(exById(id).name) && !/機|滑輪|繩索|輔助|machine|cable|assisted/i.test(exById(id).name);
// 引體、雙槓撐體：每一下都是舉起整個人，算訓練量和進步要加上那天的體重。
// 伏地挺身、捲腹只舉起身體的一部分，不知道多少，照舊只看次數；輔助機、彈力帶會幫忙出力，也不算
const countsBody = (id) => /引體|雙槓|撐體|拉單槓|^單槓$|pull[- ]?ups?\b|chin[- ]?ups?\b|\bchins\b|\bdips?\b/i.test(exById(id).name)
  && !/機|滑輪|繩索|輔助|助力(?!帶)|彈力|彈性|阻力|棒|平板|椅|凳|箱|反向撐|側撐|支撐$|伏地|澳式|斜身|水平|肩胛|舉腿|抬腿|收腿|雙槓屈膝|[提抬收舉]膝|[捲卷]|划船|machine|cable|assist|band|loop|counterbalance|bench|chair|box|plank|austral|invert|\bhip|push|scap|\b(leg|knee)s?[- ]?(raise|lift|tuck|up)|\brow/i.test(exById(id).name);
// 那天的體重（kg）：用那天以前最近一次的；更早的紀錄用第一次記的。沒記過回傳 0
// 有記體重的日子先排好，同一輪畫面重複用（saveState 和下一輪會清掉），紀錄多年也不會變慢
let weighDays = null;
function bodyOn(t) {
  const ws = (state.diet && state.diet.weights) || {};
  if (!weighDays) { weighDays = Object.keys(ws).filter((k) => ws[k] > 0).sort(); queueMicrotask(() => { weighDays = null; }); }
  const day = ymd(t);
  let lo = 0, hi = weighDays.length; // 找第一個比那天晚的
  while (lo < hi) { const m = (lo + hi) >> 1; if (weighDays[m] <= day) lo = m + 1; else hi = m; }
  return ws[weighDays[lo - 1] || weighDays[0]] || 0;
}
const bodyLoad = (exId, t, unit) => (countsBody(exId) ? convert(bodyOn(t), 'kg', unit) || 0 : 0);
const wText = (w) => (w === 0 ? L('自重', 'BW') : fmtW(w));
function setText(x, conv = (w) => w) {
  return `${wText(conv(x.w))}×${x.r}` + (x.d || []).map((d) => `+${fmtW(conv(d.w))}×${d.r}`).join('');
}
const unitOf = (sets, unit) => (sets.some((x) => x.w) ? ` ${unit}` : ''); // 全部是自重就不寫單位
function fmtVolume(v) {
  return v >= 10000 ? (v / 1000).toFixed(1) + 'k' : String(Math.round(v));
}
function parseNum(str) {
  const v = parseFloat(String(str).replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? v : null;
}
function pad2(n) { return String(n).padStart(2, '0'); }
function ymd(t) { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function md(t) { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; }
function clock(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}
function minutes(ms) { return Math.max(1, Math.round(ms / 60000)); }
function startOfWeek(t) {
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // 週一開始
  return d;
}
function daysAgo(t) {
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(t); b.setHours(0, 0, 0, 0);
  const n = Math.round((a - b) / 86400000);
  return n === 0 ? L('今天', 'Today') : n === 1 ? L('昨天', 'Yesterday') : `${L(`${n} 天前`, `${n} days ago`)}`;
}

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  toastOnTop();
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    el.classList.remove('show');
    toast.timer = setTimeout(() => { if (el.matches(':popover-open')) el.hidePopover(); }, 350);
  }, Math.max(2200, msg.length * 130)); // 字多的留久一點才看得完
}
// 疊到最上面：開著的視窗（dialog）會蓋住一般元素，重新打開 popover 才會在它上面。舊瀏覽器沒有 popover 就照原本的
function toastOnTop() {
  const el = $('#toast');
  if (!el.showPopover) return;
  if (el.matches(':popover-open')) el.hidePopover();
  el.showPopover();
  void el.offsetHeight; // 先排好位置，滑進來的動畫才會跑
}

/* =========================================================
 * 紀錄查詢
 * ========================================================= */
// body = false：不加體重。給別人看的（好友、分享圖）一律用這個，不然從訓練量就能反推體重
function sessionVolume(s, unit = volUnit(s), body = true) {
  let v = 0;
  for (const it of s.items) {
    const b = body ? bodyLoad(it.exId, s.startedAt, unit) : 0;
    for (const set of it.sets) {
      v += (convert(set.w || 0, itUnit(s, it), unit) + b) * set.r;
      for (const d of set.d || []) v += (convert(d.w || 0, itUnit(s, it), unit) + b) * d.r; // 遞減的也算進總量
    }
  }
  return v;
}
function sessionSetCount(s) { return s.items.reduce((n, it) => n + it.sets.length, 0); }

// 某個動作最近一次的紀錄（不含正在練的這次）
function lastFor(exId, before = Infinity) {
  for (let i = state.sessions.length - 1; i >= 0; i--) {
    const s = state.sessions[i];
    if (s.startedAt >= before) continue; // 補記：只看那天以前的
    const sets = setsIn(s, exId);
    if (sets.length) return { session: s, target: s.items.find((x) => x.exId === exId && x.sets.length).target, sets };
  }
  return null;
}
// 一次訓練裡這個動作的每一組（換成動作的單位）。訓練中換過動作的話，同一個動作可能分成兩段，要合起來看
function setsIn(s, exId) {
  return s.items.filter((x) => x.exId === exId).flatMap((it) => {
    const conv = (w) => convert(w, itUnit(s, it), exUnit(exId));
    return it.sets.map((x) => ({ w: conv(x.w), r: x.r, ...(x.d ? { d: x.d.map((d) => ({ w: conv(d.w), r: d.r })) } : {}) }));
  });
}

function bestWeight(exId, sessions = state.sessions) {
  let best = null;
  for (const s of sessions) {
    for (const it of s.items) {
      if (it.exId !== exId) continue;
      for (const set of it.sets) {
        const w = convert(set.w, itUnit(s, it), exUnit(exId));
        if (w != null && (best == null || w > best.w)) best = { w, r: set.r, t: s.startedAt };
      }
    }
  }
  return best;
}

// 下一個輪到哪天：看這份課表最後一次練的是哪天（改回以前的課表時，從當時停下來的地方接著輪）
const ofProg = (s) => s.programId === prog().id;
// 這份課表的其他運動日記下的運動
const planActs = () => (state.activities || []).filter((a) => a.dayId && a.programId === prog().id);
function nextDayId() {
  const days = prog().days;
  const today = ymd(Date.now()), wd = new Date().getDay();
  // 今天是固定星期幾的其他運動日，而且今天還沒記：就是今天
  const fixed = days.find((d) => isActDay(d) && d.act.wd === wd && !planActs().some((a) => a.dayId === d.id && a.date === today));
  if (fixed) return fixed.id;
  // 其他照順序輪流；固定星期幾的那天不參加輪流
  const lastS = [...state.sessions].reverse().find(ofProg);
  const lastA = planActs().filter((a) => days.some((d) => d.id === a.dayId && d.act.wd == null)).pop();
  // 運動當天記的就用記錄的時間，補記以前的用那天中午
  const actT = (x) => (ymd(x.at) === x.date ? x.at : dateFromKey(x.date).getTime());
  const last = lastS && lastA ? (actT(lastA) > lastS.startedAt ? lastA.dayId : lastS.dayId) : (lastS || lastA || {}).dayId;
  const i = days.findIndex((d) => d.id === last);
  for (let k = 1; k <= days.length; k++) {
    const d = days[(Math.max(i, -1) + k + days.length) % days.length];
    if (!(isActDay(d) && d.act.wd != null)) return d.id;
  }
  return days[0].id;
}

function thisWeekSessions() {
  const start = startOfWeek(Date.now()).getTime();
  return state.sessions.filter((s) => s.startedAt >= start);
}
// 本週練了幾次：重訓 + 課表裡其他運動日記的運動
// 已經連續幾週達標（每週次數 ≥ 課表天數）：本週達標了就算進去，還沒達標不會歸零
function weekStreak(now = Date.now()) {
  const goal = perWeek();
  if (!goal) return 0;
  const cnt = new Map();
  const add = (t) => { const k = startOfWeek(t).getTime(); cnt.set(k, (cnt.get(k) || 0) + 1); };
  for (const s of state.sessions) add(s.startedAt);
  for (const a of planActs()) add(dateFromKey(a.date).getTime());
  let k = startOfWeek(now), n = (cnt.get(k.getTime()) || 0) >= goal ? 1 : 0;
  for (;;) {
    k = startOfWeek(k.getTime() - 3 * 864e5); // 往前一週（減 3 天再對齊週一，不怕日光節約時間）
    if ((cnt.get(k.getTime()) || 0) < goal) return n;
    n++;
  }
}
function weekDone() {
  const from = ymd(startOfWeek(Date.now()));
  return thisWeekSessions().length + planActs().filter((a) => a.date >= from).length;
}

/* =========================================================
 * 其他運動（游泳、跑步……）：跟課表的重訓分開存，記時間、距離、強度，估消耗熱量
 * ========================================================= */
const actType = (a) => ACT_TYPES[a.type] || ACT_TYPES.other;
const actName = (a) => (a.type === 'other' && a.name) || actType(a).name;

function cleanActivities(list) {
  if (!Array.isArray(list)) return [];
  const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
  return list
    .filter((a) => a && typeof a.id === 'string' && /^[\w-]{1,40}$/.test(a.id) && /^\d{4}-\d\d-\d\d$/.test(a.date || ''))
    .slice(-5000)
    .map((a) => ({
      id: a.id,
      type: ACT_TYPES[a.type] ? a.type : 'other',
      ...(a.type === 'other' && typeof a.name === 'string' && a.name.trim() ? { name: a.name.trim().slice(0, 20) } : {}),
      date: a.date,
      at: num(a.at, 1e14) || dateFromKey(a.date).getTime(),
      min: Math.round(num(a.min, 1440)),
      dist: Math.round(num(a.dist, 100000) * 100) / 100,
      level: [0, 1, 2].includes(a.level) ? a.level : 1,
      kcal: Math.round(num(a.kcal, 20000)),
      note: typeof a.note === 'string' ? a.note.slice(0, 500) : '',
      ...(typeof a.dayId === 'string' && /^[\w-]{1,40}$/.test(a.dayId) ? { dayId: a.dayId } : {}),
      ...(typeof a.programId === 'string' && /^[\w-]{1,40}$/.test(a.programId) ? { programId: a.programId } : {}),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
}
function dateFromKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

// 估算消耗：MET × 體重（kg）× 小時；用那天以前最近一次的體重，沒記過就用 55 kg
function actWeight(date) {
  const ws = Object.entries((state.diet && state.diet.weights) || {}).filter(([k]) => k <= date).sort((a, b) => a[0].localeCompare(b[0]));
  return ws.length ? { kg: ws[ws.length - 1][1], guess: false } : { kg: 55, guess: true };
}
function actKcal(type, level, min, date) {
  const met = (ACT_TYPES[type] || ACT_TYPES.other).met[level] || 5;
  return Math.round(met * actWeight(date).kg * (min / 60));
}
const activitiesOn = (key) => (state.activities || []).filter((a) => a.date === key);

function actDistText(a) {
  const u = actType(a).dist;
  return u && a.dist ? `${fmtW(a.dist)} ${u === 'm' ? L('公尺', 'm') : L('公里', 'km')}` : '';
}
function actMeta(a) {
  return [a.min ? `${L(`${a.min} 分`, `${a.min} min`)}` : '', actDistText(a), ACT_LEVELS[a.level], a.kcal ? `${L(`約 ${a.kcal} kcal`, `about ${a.kcal} kcal`)}` : ''].filter(Boolean).join(' · ');
}

let actDraft = null; // 表單裡選的種類和強度

// dayId：從課表的其他運動日打開（只列那天的運動，記下來算進本週的次數）
function openActivityForm(id, dayId = null) {
  const a = id ? (state.activities || []).find((x) => x.id === id) : null;
  const today = ymd(Date.now());
  const day = dayId ? dayById(dayId) : a && a.dayId && a.programId === prog().id ? dayById(a.dayId) : null;
  const plan = day && isActDay(day) ? day : null;
  const lastAct = (state.activities || []).slice(-1)[0];
  const types = plan && !a ? [...plan.act.types, ...(plan.act.types.includes('other') ? [] : ['other'])] : Object.keys(ACT_TYPES);
  actDraft = { type: a ? a.type : !plan && lastAct && types.includes(lastAct.type) ? lastAct.type : types[0], level: a ? a.level : 1, dayId: a ? a.dayId || null : plan && plan.id };
  openModal(`
    <div class="row"><h2 style="margin:0">${a ? L('編輯運動', 'Edit activity') : plan ? esc(plan.name) : L('其他運動', 'Other activity')}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    ${plan ? `<p class="small muted act-plan-note">${L(`算在課表「${esc(plan.name)}」，本週次數會加一`, `Counts toward "${esc(plan.name)}" in your program, adding one to this week`)}</p>` : ''}
    <div class="act-types${types.length >= 9 ? ' act-types-5' : ''}" id="act-types">${types.map((k) => [k, ACT_TYPES[k]]).map(([k, t]) => `
      <button type="button" class="act-type${k === actDraft.type ? ' active' : ''}" data-action="act-type" data-v="${k}"><span>${t.ico}</span>${t.short || t.name}</button>`).join('')}</div>
    <div id="act-name-row" style="margin-top:12px${actDraft.type === 'other' ? '' : ';display:none'}">
      <label class="small muted" for="act-name">${L(`運動名稱`, `Activity`)}</label>
      <input class="inp" id="act-name" maxlength="20" placeholder="${L(`例如：攀岩、拳擊`, `e.g. climbing, boxing`)}" value="${a && a.name ? esc(a.name) : ''}">
    </div>
    <div class="act-date-row"><label class="small muted" for="act-date">${L(`日期`, `Date`)}</label>
      <input class="inp" id="act-date" type="date" value="${a ? a.date : today}" max="${today}"></div>
    <div class="row act-fields">
      <div><label class="small muted" for="act-min">${L(`時間（分鐘）`, `Time (minutes)`)}</label>
        <input class="inp" id="act-min" type="text" inputmode="numeric" value="${a ? a.min : ''}" placeholder="${L(`例如 45`, `e.g. 45`)}"></div>
      <div id="act-dist-box"><label class="small muted" for="act-dist" id="act-dist-label">${L(`距離`, `Distance`)}</label>
        <input class="inp" id="act-dist" type="text" inputmode="decimal" value="${a && a.dist ? fmtW(a.dist) : ''}" placeholder="${L(`選填`, `Optional`)}"></div>
    </div>
    <label class="small muted" style="display:block;margin-top:12px">${L(`強度`, `Intensity`)}</label>
    <div class="seg act-level" id="act-level">${ACT_LEVELS.map((l, i) => `<button type="button" class="${i === actDraft.level ? 'active' : ''}" data-action="act-level" data-v="${i}">${l}</button>`).join('')}</div>
    <div class="act-kcal" id="act-kcal"></div>
    <label class="small muted" for="act-note" style="display:block;margin-top:10px">${L(`備註`, `Notes`)}</label>
    <textarea id="act-note" placeholder="${L(`選填`, `Optional`)}" maxlength="500" style="min-height:56px">${a ? esc(a.note) : ''}</textarea>
    <div class="btn-row modal-stick">
      ${a ? `<button type="button" class="btn btn-danger" data-action="act-del" data-id="${esc(a.id)}">${L(`刪除`, `Delete`)}</button>` : ''}
      <button type="button" class="btn btn-primary" data-action="act-save" data-id="${a ? esc(a.id) : ''}" style="flex:2">${L(`儲存`, `Save`)}</button>
    </div>`);
  updateActForm();
}

function updateActForm() {
  const t = ACT_TYPES[actDraft.type];
  document.querySelectorAll('#act-types .act-type').forEach((b) => b.classList.toggle('active', b.dataset.v === actDraft.type));
  document.querySelectorAll('#act-level button').forEach((b) => b.classList.toggle('active', +b.dataset.v === actDraft.level));
  const nameRow = $('#act-name-row');
  if (nameRow) nameRow.style.display = actDraft.type === 'other' ? '' : 'none';
  const distBox = $('#act-dist-box');
  if (distBox) {
    distBox.style.display = t.dist ? '' : 'none';
    $('#act-dist-label').textContent = t.dist === 'm' ? L('距離（公尺）', 'Distance (m)') : L('距離（公里）', 'Distance (km)');
  }
  const min = parseNum($('#act-min').value) || 0;
  const date = $('#act-date').value || ymd(Date.now());
  const w = actWeight(date);
  $('#act-kcal').hidden = !min;
  $('#act-kcal').innerHTML = min
    ? `${L(`大約消耗`, `Burned about `)} <b class="num">${actKcal(actDraft.type, actDraft.level, min, date)}</b> kcal<small>${L(`依體重 ${fmtW(w.kg)} kg`, `based on ${fmtW(w.kg)} kg`)}${w.guess ? L('（還沒記過體重，先用 55 kg）', ' (no weight logged yet, using 55 kg)') : ''}${L(`估算`, ``)}</small>`
    : L('<small>填時間就會估算消耗的熱量</small>', '<small>Enter the time to estimate calories burned</small>');
}

function saveActivity(id) {
  const min = Math.round(parseNum($('#act-min').value) || 0);
  if (!min || min > 1440) { $('#act-min').focus(); toast(L('填一下運動了幾分鐘', 'Enter how many minutes you worked out')); return; }
  const date = $('#act-date').value;
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || date > ymd(Date.now())) { toast(L('日期不對', 'That date isn\'t right')); return; }
  const t = ACT_TYPES[actDraft.type];
  const dist = t.dist ? Math.min(100000, parseNum($('#act-dist').value) || 0) : 0;
  const name = actDraft.type === 'other' ? $('#act-name').value.trim().slice(0, 20) : '';
  const old0 = id && (state.activities || []).find((x) => x.id === id);
  const data = {
    type: actDraft.type, ...(name ? { name } : {}), date, min, dist, level: actDraft.level,
    kcal: actKcal(actDraft.type, actDraft.level, min, date), note: $('#act-note').value.trim().slice(0, 500),
    ...(actDraft.dayId ? { dayId: actDraft.dayId, programId: (old0 && old0.programId) || prog().id } : {}),
  };
  state.activities = state.activities || [];
  const old = id && state.activities.find((x) => x.id === id);
  if (old) {
    delete old.name;
    Object.assign(old, data);
  } else {
    state.activities.push({ id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), ...data });
  }
  state.activities = cleanActivities(state.activities);
  saveState();
  closeModal();
  render();
  toast(`${L(`已記錄${actName(data)} ${min} 分鐘`, `Logged ${actName(data)} ${min} min`)}`);
}

function activityRowHtml(a) {
  const d = dateFromKey(a.date);
  return `
    <button type="button" class="card session act-row" data-action="act-edit" data-id="${esc(a.id)}">
      <div class="s-date">${d.getDate()}<small>${L(`週${WEEKDAY[d.getDay()]}`, `${WEEKDAY[d.getDay()]}`)}</small></div>
      <div class="act-main"><span class="chip act-chip">${actType(a).ico} ${esc(actName(a))}</span><span class="act-meta num">${actMeta(a)}</span></div>
      <svg class="s-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
    </button>`;
}

/* =========================================================
 * 訓練流程
 * ========================================================= */
// bf：補記之前的訓練 { at: 那天幾點開始, min: 練了幾分鐘 }
// 訓練中的一個動作：n 組，重量和次數先帶上次的
function liveItem(exId, n, reps, startedAt, o = {}, bf = null) {
  const last = lastFor(exId, startedAt);
  const drops = o.drop || [];
  const setWeight = bf ? null : setW(exId, last); // 在課表改過重量：每組都從這個重量開始
  const sets = Array.from({ length: n }, (_, i) => {
    const ls = last ? last.sets[Math.min(i, last.sets.length - 1)] : null;
    return {
      w: setWeight || (ls ? ls.w : (prog().exercises[exId]?.w || null)),
      r: ls && ls.r ? ls.r : reps, // 次數也帶上次的（沒練過才用課表的目標次數）
      done: false,
      // 遞減：重量、次數先用上次遞減的，沒有就用課表上寫的
      ...(drops.length ? { d: drops.map((dp, k) => {
        const ld = ls && ls.d && ls.d[k];
        return { w: ld ? ld.w : (dp.w || null), r: ld && ld.r ? ld.r : dp.r };
      }) } : {}),
    };
  });
  return { exId, unit: exUnit(exId), target: reps, planned: n, sets };
}
// 這天的動作照課表排好（開始訓練時的樣子）
const dayItems = (day, startedAt, bf) => day.items.map(([exId, n, reps, o = {}], ii) => ({ ...liveItem(exId, n, reps, startedAt, o, bf), ...(o.ss && ii < day.items.length - 1 ? { ss: true } : {}) }));
// 開始之後什麼都還沒動：沒打字、沒勾、沒換動作、沒加組。看不出來就當成動過
function activeUntouched(a) {
  const shape = (items) => JSON.stringify(items.map((it) => [it.exId, it.unit, it.planned, !!it.ss, it.sets.map((x) => [x.w, x.r, !!x.done, (x.d || []).map((d) => [d.w, d.r])])]));
  return a.programId === prog().id && !(a.note || '').trim() && shape(a.items) === shape(dayItems(dayById(a.dayId), a.startedAt, a.backfill ? { min: a.dur } : null));
}
function startSession(dayId, bf = null) {
  const day = dayById(dayId);
  if (!day.items.length) { toast(L('這天還沒有動作，先到「我的」→ 課表加動作', 'This day has no exercises yet. Add some under Me → Program')); return; }
  openCards = new Set();
  const startedAt = bf ? bf.at : Date.now();
  state.active = {
    id: uid(),
    dayId,
    dayName: day.name,
    programId: prog().id,
    unit: state.unit,
    startedAt,
    ...(bf ? { backfill: true, dur: bf.min } : {}),
    note: '',
    items: dayItems(day, startedAt, bf),
  };
  saveState();
  if (!bf) requestWakeLock();
  render();
  toTop();
}

/* ---------- 補記之前的訓練 ---------- */
function openBackfill() {
  const today = ymd(Date.now());
  const next = nextDayId();
  const days = prog().days.filter((d) => !isActDay(d)).map((d) => `<button type="button" class="pick${d.id === next ? ' active' : ''}" data-action="bf-day" data-id="${esc(d.id)}" aria-pressed="${d.id === next}">${esc(d.name)}</button>`).join('');
  openModal(`
    <h2>${L(`補記訓練`, `Log a past workout`)}</h2>
    <p class="small muted">${L(`之前練過忘了記？選日期和課表，接著跟平常一樣填重量、打勾，最後按「完成訓練」就會記在那天。`, `Trained before but forgot to log it? Pick the date and program, then fill in weights and tick sets as usual. Tap Finish workout and it's saved on that day.`)}</p>
    <label class="bf-label" for="bf-date">${L(`哪一天`, `Which day`)}</label>
    <input class="inp" id="bf-date" type="date" max="${today}" value="${ymd(Date.now() - 864e5)}">
    <div class="bf-label">${L(`練哪個課表`, `Which program day`)}</div>
    <div class="lib" id="bf-days">${days}</div>
    <label class="bf-label" for="bf-min">${L(`練了多久`, `How long`)}</label>
    <div class="row"><input class="inp" id="bf-min" type="number" inputmode="numeric" min="5" max="300" value="${TARGET_MIN}" style="flex:1"><span class="muted">${L(`分鐘`, `min`)}</span></div>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="bf-go" style="flex:2">${L(`開始補記`, `Start logging`)}</button>
    </div>`);
}
function startBackfill() {
  const date = $('#bf-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > ymd(Date.now())) { toast(L('選今天或以前的日期', 'Pick today or an earlier date')); return; }
  const id = $('#bf-days .pick.active')?.dataset.id;
  if (!id) { toast(L('選一個課表', 'Pick a program day')); return; }
  const min = Math.min(300, Math.max(5, parseInt($('#bf-min').value, 10) || TARGET_MIN));
  const [y, m, d] = date.split('-').map(Number);
  // 那天傍晚 6 點開始（今天的話不能比現在晚）
  const at = Math.min(new Date(y, m - 1, d, 18).getTime(), Date.now() - min * 60000);
  closeModal();
  startSession(id, { at, min });
}

function activeCounts() {
  const a = state.active;
  let done = 0, planned = 0;
  for (const it of a.items) {
    planned += it.planned;
    done += Math.min(it.planned, it.sets.filter((s) => s.done).length); // 多做的不能拿去補別的動作
  }
  return { done, planned };
}

/* 在這台完成或放棄過的訓練：同步時才知道「沒有進行中的訓練」是真的收掉了，還是這台的資料比較舊（cloud.js）。
 * 另外存一份，不跟著 state：舊分頁把 state 存回去時不會一起蓋掉 */
const ENDED_KEY = 'gymlog.ended';
function endedList() {
  try { const l = JSON.parse(localStorage.getItem(ENDED_KEY)); return Array.isArray(l) ? l : []; } catch (e) { return []; }
}
function markEnded(id) {
  try { localStorage.setItem(ENDED_KEY, JSON.stringify([id, ...endedList().filter((x) => x !== id)].slice(0, 30))); } catch (e) { /* 空間不足 */ }
}
const workoutEnded = (id) => endedList().includes(id) || state.sessions.some((s) => s.id === id);
const doneSets = (a) => a.items.reduce((n, it) => n + it.sets.filter((s) => s.done).length, 0);

// 進行中的訓練 → 一筆紀錄（只留做完的組）
function sessionFrom(a) {
  const doneAts = a.items.flatMap((it) => it.sets.filter((s) => s.done).map((s) => s.doneAt || a.startedAt));
  const lastDone = Math.max(a.startedAt, ...doneAts);
  // 忘記按完成的話，以最後一組時間 + 2 分鐘當結束時間；補記就是開始 + 練了幾分鐘
  const endedAt = a.backfill ? a.startedAt + (a.dur || TARGET_MIN) * 60000
    : Date.now() - lastDone > 30 * 60000 ? lastDone + 2 * 60000 : Date.now();

  return {
    id: a.id,
    dayId: a.dayId,
    dayName: a.dayName,
    programId: a.programId,
    unit: a.unit,
    startedAt: a.startedAt,
    endedAt,
    note: (a.note || '').trim(),
    mood: null,
    items: a.items
      .map((it) => ({
        exId: it.exId, ...(it.unit ? { unit: it.unit } : {}), target: it.target, ...(it.ss ? { ss: true } : {}),
        sets: it.sets.filter((s) => s.done).map((s) => {
          const d = (s.d || []).filter((x) => x.w != null && x.r);
          return { w: s.w, r: s.r, ...(d.length ? { d: d.map((x) => ({ w: x.w, r: x.r })) } : {}) };
        }),
      }))
      .filter((it) => it.sets.length),
  };
}

function finishSession() {
  const session = sessionFrom(state.active);
  const prs = [];
  for (const exId of new Set(session.items.map((it) => it.exId))) { // 分成兩段的動作只算一次
    const before = bestWeight(exId);
    const now = bestWeight(exId, [session]);
    if (before && now && now.w > before.w) prs.push({ exId, w: now.w, prev: before.w });
  }
  // 這次第一次做到重量目標的
  const hits = liftGoals().map(liftInfo).filter((g) => {
    const now = bestWeight(g.ex, [session]);
    return !g.doneAt && now && now.w >= g.target;
  });

  state.sessions.push(session);
  state.sessions.sort((x, y) => x.startedAt - y.startedAt); // 補記的插回那天的位置
  markEnded(session.id);
  state.active = null;
  openCards = new Set();
  stopRest();
  $('#toast').classList.remove('show');
  saveState();
  if (window.cloud) window.cloud.changed(true); // 馬上送上雲端
  releaseWakeLock();
  render();
  toTop();
  showSummary(session, prs, hits);
}

function discardSession() {
  if (state.active) markEnded(state.active.id);
  state.active = null;
  stopRest();
  saveState();
  releaseWakeLock();
  render();
  toast(L('已放棄這次訓練', 'Workout discarded'));
}

const doneCount = (it) => it.sets.filter((x) => x.done).length;
// 第一個還沒做完的動作（-1 = 全部完成）。超級組裡做最少的先做：A1 → B1 → A2 → B2
function currentIndex() {
  const items = state.active.items;
  const i = items.findIndex((it) => doneCount(it) < it.planned);
  if (i < 0) return -1;
  const [a, b] = ssRange(items, i, liveSs);
  let best = -1;
  for (let k = a; k <= b; k++) {
    if (doneCount(items[k]) >= items[k].planned) continue;
    if (best < 0 || doneCount(items[k]) < doneCount(items[best])) best = k;
  }
  return best;
}
// 是不是最後打勾的那一組（只有它的休息還在倒數）
const isLastTick = (set) => !!set.doneAt && state.active.items.every((it) => it.sets.every((x) => !(x.doneAt > set.doneAt)));
// 超級組一輪一個勾：A、B 這一輪的組一起完成（或一起取消），做完才休息
function toggleRound(a, b, s) {
  const items = state.active.items;
  const sets = items.slice(a, b + 1).map((it) => it.sets[s]).filter(Boolean);
  const before = currentIndex();
  if (sets.every((x) => x.done)) {
    if (sets.some(isLastTick)) stopRest();
    for (const x of sets) { x.done = false; delete x.doneAt; }
  } else {
    for (let m = a; m <= b; m++) {
      const x = items[m].sets[s];
      if (!x) continue;
      if (x.w == null && isBw(items[m].exId)) x.w = 0;
      const k = (x.d || []).findIndex((d) => d.w == null || !d.r);
      const [sel, msg] = x.w == null ? [`.set[data-i="${m}"][data-s="${s}"]`, `${L(`先填${exById(items[m].exId).name}的重量喔`, `Enter the weight for ${exById(items[m].exId).name} first`)}`]
        : !x.r ? [`.set[data-i="${m}"][data-s="${s}"]`, L('次數要大於 0', 'Reps must be more than 0')]
        : k >= 0 ? [`.set-drop[data-i="${m}"][data-s="${s}"][data-k="${k}"]`, L('先填遞減的重量喔', 'Enter the drop set weight first')] : [];
      if (sel) {
        const row = $(sel);
        if (row) { row.classList.remove('shake'); void row.offsetWidth; row.classList.add('shake'); $('input', row).focus(); }
        toast(msg);
        return;
      }
    }
    const t = Date.now();
    for (const x of sets) { x.done = true; x.doneAt = t; }
    ensureAudio();
    if (currentIndex() === -1) stopRest();
    else startRest(state.restSec);
    if (navigator.vibrate) navigator.vibrate(30);
  }
  saveState();
  if (items.slice(a, b + 1).every((it) => doneCount(it) >= it.planned)) openCards.delete(a);
  const after = currentIndex();
  dropFocus($('#ex-list'));
  $('#ex-list').innerHTML = exListHtml();
  if (after !== before && (after < a || after > b)) {
    if (after >= 0) scrollToCard(after);
    else {
      toast(L('全部完成！🎉', 'All done! 🎉'));
      setTimeout(() => $('[data-action=finish]')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' }), 150);
    }
  }
  if (sets.every((x) => x.done)) $(`.ss-round[data-a="${a}"][data-s="${s}"]`)?.classList.add('pop');
  updateSessionHead();
}
function redrawList() {
  dropFocus($('#ex-list'));
  $('#ex-list').innerHTML = exListHtml();
  updateSessionHead();
  if (rest) $('#rest-next').textContent = nextSetText();
}
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function scrollToCard(i) {
  const el = $(`.ex-card[data-i="${i}"], .ex-card[data-m~="${i}"]`);
  if (el) setTimeout(() => el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }), 150);
}

function toggleSet(i, s, rowEl) {
  const a = state.active;
  const it = a.items[i];
  const set = it.sets[s];
  const before = currentIndex();
  if (set.done) {
    if (isLastTick(set)) stopRest(); // 按錯取消：不用休息了
    set.done = false;
    delete set.doneAt;
  } else {
    if (set.w == null && isBw(it.exId)) set.w = 0;
    if (set.w == null) {
      const input = $('input[data-field="w"]', rowEl);
      rowEl.classList.remove('shake'); void rowEl.offsetWidth; rowEl.classList.add('shake');
      input.focus();
      toast(L('先填重量喔，徒手就填 0', 'Enter a weight first. Bodyweight? Enter 0'));
      return;
    }
    if (!set.r) { toast(L('次數要大於 0', 'Reps must be more than 0')); return; }
    const k = (set.d || []).findIndex((d) => d.w == null || !d.r);
    if (k >= 0) {
      const drop = $(`.set-drop[data-i="${i}"][data-s="${s}"][data-k="${k}"]`);
      if (drop) { drop.classList.remove('shake'); void drop.offsetWidth; drop.classList.add('shake'); $('input', drop).focus(); }
      toast(set.d[k].w == null ? L('先填遞減的重量喔', 'Enter the drop set weight first') : L('遞減的次數要大於 0', 'Drop set reps must be more than 0'));
      return;
    }
    set.done = true;
    set.doneAt = Date.now();
    ensureAudio();
    if (currentIndex() === -1) stopRest();
    else startRest(state.restSec);
    if (navigator.vibrate) navigator.vibrate(30);
  }
  saveState();
  dropFocus($('#ex-list'));

  if (it.sets.filter((x) => x.done).length >= it.planned) openCards.delete(i);
  const after = currentIndex();
  if (after !== before) {
    // 換到下一個動作：整個清單重畫，捲到新的動作
    $('#ex-list').innerHTML = exListHtml();
    if (after >= 0) scrollToCard(after);
    else {
      toast(L('全部完成！🎉', 'All done! 🎉'));
      setTimeout(() => $('[data-action=finish]')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' }), 150);
    }
  } else {
    $(`.ex-card[data-i="${i}"]`).outerHTML = cardHtml(i);
  }
  if (set.done) $(`.set[data-i="${i}"][data-s="${s}"]`)?.classList.add('pop');
  updateSessionHead();
}

/* ---------- 休息計時 ---------- */
const RING_C = 2 * Math.PI * 19;

function nextSetText() { // 「32 kg × 8 · 啞鈴臥推」：重量在前面，名字長也不會被切掉
  const a = state.active;
  if (!a) return '';
  // 不照順序做的時候，接著的是剛剛打勾的那個動作（超級組就是那一組），做完了才照清單的順序
  const at = (it) => Math.max(0, ...it.sets.map((x) => (x.done && x.doneAt) || 0));
  const latest = Math.max(0, ...a.items.map(at));
  let i = currentIndex();
  if (latest) {
    const [ga, gb] = ssRange(a.items, a.items.findIndex((it) => at(it) === latest), liveSs);
    let best = -1;
    for (let k = ga; k <= gb; k++) if (doneCount(a.items[k]) < a.items[k].planned && (best < 0 || doneCount(a.items[k]) < doneCount(a.items[best]))) best = k;
    if (best >= 0) i = best;
  }
  if (i < 0) return '';
  const it = a.items[i];
  const k = it.sets.findIndex((x) => !x.done);
  if (k < 0) return '';
  const [ga, gb] = ssRange(a.items, i, liveSs);
  if (ga !== gb) return L(`超級組第 ${k + 1} 輪 · ${a.items.slice(ga, gb + 1).map((x) => exById(x.exId).name).join(' ＋ ')}`, `Superset round ${k + 1} · ${a.items.slice(ga, gb + 1).map((x) => exById(x.exId).name).join(' ＋ ')}`);
  const set = it.sets[k];
  const w = set.w ? `${fmtW(set.w)} ${itUnit(a, it)}` : set.w === 0 || isBw(it.exId) ? L('自重', 'Bodyweight') : '';
  return `${w ? `${w} × ${set.r}` : `${set.r} ${L('下', 'reps')}`} · ${exById(it.exId).name}`;
}

function startRest(sec) {
  if (state.active && state.active.backfill) return; // 補記不用休息計時
  closeRestPop();
  rest = { id: state.active.id, endsAt: Date.now() + sec * 1000, total: sec, alerted: false };
  keepRest();
  const el = $('#rest');
  el.hidden = false;
  el.classList.remove('ended');
  $('#rest-next').textContent = nextSetText();
  document.body.classList.add('has-rest');
  tickRest();
  scheduleRestPush();
}
// 倒數到一半 App 被系統關掉、重新整理：打開時接著數
const REST_KEY = 'fitapp.rest';
function keepRest() {
  try { if (rest) localStorage.setItem(REST_KEY, JSON.stringify({ id: rest.id, endsAt: rest.endsAt, total: rest.total, push: restPushId })); else localStorage.removeItem(REST_KEY); } catch (e) { /* 無痕模式 */ }
}
function resumeRest() {
  let k = null;
  try { k = JSON.parse(localStorage.getItem(REST_KEY)); } catch (e) { /* 壞掉就算了 */ }
  if (!k || !state.active || state.active.id !== k.id || !(k.endsAt > Date.now() && k.endsAt < Date.now() + 36e5)) { rest = null; keepRest(); return; }
  rest = { id: k.id, endsAt: k.endsAt, total: k.total > 0 ? k.total : 90, alerted: false };
  restPushId = typeof k.push === 'string' ? k.push : null; // 按略過才取消得掉之前排的通知
  $('#rest').hidden = false;
  $('#rest-next').textContent = nextSetText();
  document.body.classList.add('has-rest');
  tickRest();
}
function stopRest(keepPop = false) {
  cancelRestPush();
  rest = null;
  keepRest();
  if (!keepPop) closeRestPop();
  $('#rest').hidden = true;
  document.body.classList.remove('has-rest');
}
function tickRest() {
  if (!rest) return;
  const left = (rest.endsAt - Date.now()) / 1000;
  const el = $('#rest');
  const arc = $('#rest-arc');
  // 快到了還在 App 裡：畫面上會跳提醒，叫後端不用再推
  if (left <= 2 && !document.hidden) cancelRestPush();
  if (left <= 0) {
    if (!rest.alerted) {
      rest.alerted = true;
      el.classList.add('ended');
      $('.rest-label', el).textContent = L('休息結束', 'Rest\'s over');
      $('#rest-time').textContent = L('上！', 'Go!');
      arc.style.strokeDashoffset = RING_C;
      beep();
      if (navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]);
      restAlert();
    }
    if (left < -6) stopRest(true); // 提醒留著，等使用者點掉
    return;
  }
  $('.rest-label', el).textContent = L('組間休息', 'Rest');
  $('#rest-time').textContent = clock(Math.ceil(left));
  arc.style.strokeDasharray = RING_C;
  arc.style.strokeDashoffset = RING_C * (1 - Math.min(1, left / rest.total));
}

// 休息結束：畫面中間跳提醒，點一下關掉；App 在背景就改發系統通知
function restAlert() {
  const next = nextSetText();
  if (document.hidden && restNotifyOn() && !pushOn()) {
    navigator.serviceWorker.ready.then((reg) => reg.showNotification(L('休息結束，該上了！', 'Rest\'s over. Time for the next set!'), {
      body: next ? `${L(`下一組：${next}`, `Next set: ${next}`)}` : '', tag: 'rest', renotify: true, icon: 'icon-192.png', vibrate: [300, 120, 300],
    })).catch(() => {});
  }
  const pop = $('#rest-pop');
  restAlert.n = (restAlert.n || 0) + 1;
  $('.mascot-pop', pop).src = `mascots/${restAlert.n % 2 ? 'lulu' : 'mimi'}.png`;
  $('#rest-pop-next').textContent = next ? `${L(`下一組：${next}`, `Next set: ${next}`)}` : '';
  pop.hidden = false;
  requestAnimationFrame(() => pop.classList.add('show'));
}
function closeRestPop() {
  const pop = $('#rest-pop');
  if (pop.hidden) return;
  pop.classList.remove('show');
  pop.hidden = true;
}
// 預設開啟：瀏覽器規定要使用者按了才能問，所以第一次按「開始訓練」時問；不要的就記下來，不再問
function autoRestNotify() {
  if (localStorage.getItem(NOTIFY_KEY) || !canNotify() || Notification.permission === 'denied' || (isIos() && !pushPossible())) return;
  setRestNotify({ checked: true }, true);
}
async function setRestNotify(input, auto = false) {
  const say = (m) => { if (!auto) toast(m); };
  if (!input.checked) {
    localStorage.setItem(NOTIFY_KEY, 'off');
    cancelRestPush();
    if (!frNotifyOn()) { try { const reg = await swReg(); const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { /* 沒訂閱 */ } }
    showRestSum();
    return;
  }
  let perm = Notification.permission;
  if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; } }
  if (perm !== 'granted') {
    input.checked = false;
    if (auto) localStorage.setItem(NOTIFY_KEY, 'off');
    say(perm === 'denied' ? L('通知被關掉了，要到手機設定 → 通知 → Fit App 打開', 'Notifications are blocked. Turn them on in your phone\'s Settings → Notifications → Fit App') : L('沒有允許通知', 'Notifications weren\'t allowed'));
    return;
  }
  // 能用伺服器推播就用（iPhone 只能這樣）；不行的話 Android 還是可以 App 自己跳
  if (pushPossible()) {
    // 先問後端能不能用
    let st = 0;
    try {
      const token = await window.cloud.idToken();
      st = (await aiFetch('/rest/check', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).status;
    } catch (e) { st = 0; }
    if (st !== 200) {
      input.checked = false;
      say(st === 401 ? L('登入過期了，到「我的」重新登入', 'You\'ve been signed out. Sign in again under Me') : L('連不上伺服器，等一下再試一次', 'Can\'t reach the server. Try again in a moment'));
      return;
    }
    try {
      const reg = await swReg();
      if (!reg) throw new Error('no service worker');
      const sub = (await pushCurrent(reg)) || await pushSubscribe(reg);
      if (!sub) throw new Error('no sub');
    } catch (e) {
      input.checked = false;
      say(L('開不了推播，等一下再試一次', 'Couldn\'t turn on push notifications. Try again in a moment'));
      return;
    }
  } else if (isIos()) {
    input.checked = false;
    render();
    return;
  }
  localStorage.setItem(NOTIFY_KEY, '1');
  toast(auto ? L('休息結束時會跳通知；不想要可以到「我的」關掉', 'You\'ll get a notification when rest ends. Turn it off under Me if you don\'t want it') : L('休息結束時會跳通知，切到別的 App 也會', 'You\'ll get a notification when rest ends, even in another app'));
  if (!auto) render();
}

/* ---------- 休息提醒推播：iPhone 會暫停背景的 App，改由後端在休息結束時推通知 ---------- */
const VAPID_PUBLIC = 'BKyA7krPARd10hN-Cgxj_N0q3PzrsSgNxCYcnBqWV29LuKSqRO8CdnnArqCoA6MUI8PMpxR7GwblBq4EHZ7m5S0';
const b64uBytes = (s) => Uint8Array.from(atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const canPush = () => 'PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window;
const pushSubscribe = (reg) => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(VAPID_PUBLIC) });
// 這支手機現在的推播訂閱；是用換掉之前的金鑰訂的就重新訂（舊的新後端送不出去），訂不了回傳 null
async function pushCurrent(reg) {
  const sub = await reg.pushManager.getSubscription();
  const key = sub && sub.options && sub.options.applicationServerKey;
  if (!key) return sub;
  const a = new Uint8Array(key), b = b64uBytes(VAPID_PUBLIC);
  if (a.length === b.length && a.every((x, i) => x === b[i])) return sub;
  try { await sub.unsubscribe(); return await pushSubscribe(reg); } catch (e) { console.warn('push renew', e); return null; }
}
// 現在開得起來嗎：後端有設好、有登入、iPhone 要從主畫面打開
const pushPossible = () => canPush() && pushReady && !!(window.cloud && window.cloud.signedIn()) && (!isIos() || isStandalone());
const pushOn = () => restNotifyOn() && pushPossible();
let restPushId = null; // 這次休息排的推播代號
// service worker 沒裝好（例如不是 https）就不要一直等
const swReg = () => Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 3000))]);

// 這支手機的推播失效了：關掉開關，也要講，不然會以為還開著
function restNotifyLost() {
  localStorage.removeItem(NOTIFY_KEY);
  toast(L('休息通知失效了，到「我的」重新打開', 'Rest notifications stopped working. Turn them on again under Me'));
}
async function scheduleRestPush() {
  if (!rest || !pushOn()) { cancelRestPush(); return; } // 還沒登入好：之前排的那則也要取消
  restPushId = null;
  const id = uid();
  restPushId = id;
  keepRest();
  try {
    const reg = await swReg();
    const sub = reg && await pushCurrent(reg);
    if (!sub) { if (reg) restNotifyLost(); restPushId = null; return; }
    const token = await window.cloud.idToken();
    await window.cloud.setRest(id);
    if (restPushId !== id || !rest || !token) return; // 已經跳過、又開始下一次，或沒登入
    const next = nextSetText();
    fetch(`${AI_URL}/rest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ lang: LANG, sub: sub.toJSON(), id, ts: Date.now(), delay: Math.max(0, (rest.endsAt - Date.now()) / 1000), body: (next ? `${L(`下一組：${next}`, `Next set: ${next}`)}` : '').slice(0, 120) }),
    }).then((r) => { aiSeen = Date.now(); if (r.status === 410 || r.status === 403) restNotifyLost(); }).catch(() => { /* 沒網路：回到 App 時畫面上還是會提醒 */ });
  } catch (e) { restPushId = null; }
}
// 測試通知：10 秒後推一則，回到 App 時看伺服器記下的結果，找出哪一步沒過
let pushTest = null;
async function startPushTest() {
  const lines = [];
  const add = (ok, t) => lines.push(`<li class="${ok ? 'pt-ok' : 'pt-bad'}">${ok ? '✓' : '✗'} ${t}</li>`);
  add(Notification.permission === 'granted', `${L(`通知權限：`, `Notification permission: `)}${Notification.permission === 'granted' ? L('已允許', 'allowed') : L('沒有允許（設定 → 通知 → Fit App）', 'not allowed (Settings → Notifications → Fit App)')}`);
  const reg = await swReg();
  add(!!reg, reg ? L('App 的背景程式已裝好', 'The app\'s background worker is installed') : L('App 的背景程式沒裝好：把 App 完全關掉再打開', 'The app\'s background worker isn\'t installed: fully close the app and open it again'));
  const sub = reg && await pushCurrent(reg).catch(() => null);
  add(!!sub, sub ? `${L(`推播訂閱：${new URL(sub.endpoint).hostname}`, `Push subscription: ${new URL(sub.endpoint).hostname}`)}` : L('沒有推播訂閱：把開關關掉再打開', 'No push subscription: turn the switch off and on again'));
  const token = await window.cloud.idToken();
  let st = 0;
  try { st = (await aiFetch('/rest/check', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).status; } catch (e) { st = 0; }
  add(st === 200, st === 200 ? L('伺服器：這個帳號可以用推播', 'Server: this account can use push') : st === 403 ? L('伺服器：這個帳號不在名單上', 'Server: this account isn\'t on the list') : `${L(`伺服器連不上（`, `Can't reach the server (`)}${st || L('沒網路', 'no internet')}）`);
  if (!sub || st !== 200) {
    openModal(`<h2>${L(`測試通知`, `Test notification`)}</h2><ul class="push-test">${lines.join('')}</ul><div class="btn-row"><button type="button" class="btn btn-primary" data-action="close-modal">${L(`好`, `OK`)}</button></div>`);
    return;
  }
  const id = 'test-' + uid();
  restPushId = null;
  await window.cloud.setRest(id);
  pushTest = { id, at: Date.now(), lines, res: null };
  fetch(`${AI_URL}/rest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ lang: LANG, sub: sub.toJSON(), id, delay: 10, body: L('這是測試通知，看到就代表休息提醒可以用了', 'This is a test notification. If you see it, rest reminders work') }),
  }).then((r) => { if (pushTest && pushTest.id === id) pushTest.res = r.status; }).catch((e) => { if (pushTest && pushTest.id === id) pushTest.res = 'cut'; });
  openModal(`<h2>${L(`測試通知`, `Test notification`)}</h2><ul class="push-test">${lines.join('')}</ul>
    <p><b>${L(`現在就鎖螢幕或切到別的 App`, `Lock your screen or switch to another app now`)}</b>${L(`，10 秒後應該會跳通知。回到 Fit App 時這裡會告訴你結果。`, `. A notification should appear in 10 seconds. Come back to Fit App and you'll see the result here.`)}</p>
    <div class="btn-row"><button type="button" class="btn btn-ghost" data-action="close-modal">${L(`關閉`, `Close`)}</button></div>`);
}
async function showPushTestResult() {
  const t = pushTest;
  if (!t || Date.now() - t.at < 12000) return;
  pushTest = null;
  const log = await window.cloud.getRestLog();
  const mine = log && log.id === t.id ? log : null;
  const add = (ok, s) => t.lines.push(`<li class="${ok ? 'pt-ok' : 'pt-bad'}">${ok ? '✓' : '✗'} ${s}</li>`);
  let verdict;
  if (!mine) { add(false, L('伺服器沒有收到這次的請求', 'The server didn\'t get this request')); verdict = L('請求在送出前就被擋住了（可能是網路），再試一次。', 'The request was blocked before it was sent (maybe the network). Try again.'); }
  else if (mine.step === 'waiting') { add(true, L('伺服器收到了', 'The server got it')); add(false, L('伺服器等到一半就被停掉，沒有送出', 'The server stopped halfway and didn\'t send it')); verdict = L('App 切到背景時連線被 iPhone 切斷，伺服器也跟著停了。這個要改伺服器的做法，把這個畫面截圖給 Claude。', 'The iPhone cut the connection when the app went to the background, and the server stopped too. This needs a server change. Send a screenshot of this screen to the developer.'); }
  else if (mine.step === 'cancelled') { add(true, L('伺服器收到了', 'The server got it')); add(false, L('被取消了（App 在時間到之前又排了別的休息）', 'Cancelled (the app scheduled another rest before time was up)')); verdict = L('再試一次，送出後不要在 App 裡按別的。', 'Try again, and don\'t tap anything else in the app after sending.'); }
  else if (mine.step === 'rejected') { add(true, L('伺服器收到了', 'The server got it')); add(false, `${L(`推播服務拒收（${mine.status}）`, `The push service refused it (${mine.status})`)}`); verdict = L('把開關關掉再打開重新訂閱，再試一次；還是不行就截圖給 Claude。', 'Turn the switch off and on to subscribe again, then retry. If it still fails, send a screenshot to the developer.'); }
  else { add(true, L('伺服器收到了', 'The server got it')); add(true, `${L(`已經送給推播服務（${mine.status}）`, `Sent to the push service (${mine.status})`)}`); verdict = L('伺服器這邊都成功了。沒看到通知的話：檢查 設定 → 通知 → Fit App 是否允許「鎖定畫面」和「橫幅」，也確認沒有開專注模式。', 'Everything worked on the server side. If you didn\'t see it: check Settings → Notifications → Fit App allows Lock Screen and Banners, and that Focus mode is off.'); }
  if (t.res != null) t.lines.push(`<li class="pt-note">${L(`App 收到的回應：`, `Response the app got: `)}${t.res === 'cut' ? L('連線中斷', 'connection lost') : t.res}</li>`);
  openModal(`<h2>${L(`測試結果`, `Test result`)}</h2><ul class="push-test">${t.lines.join('')}</ul><p>${verdict}</p>
    <div class="btn-row"><button type="button" class="btn btn-primary" data-action="close-modal">${L(`好`, `OK`)}</button></div>`);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && pushTest) setTimeout(showPushTestResult, 1500);
});

function cancelRestPush() {
  if (!restPushId) return;
  restPushId = null;
  // 剛重新打開、雲端還沒登入好：等一下再取消；這時又排了新的就不用了
  const send = (n) => { if (window.cloud && window.cloud.signedIn()) window.cloud.setRest(''); else if (n) setTimeout(() => { if (!restPushId) send(n - 1); }, 500); };
  send(20);
}

function ensureAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { audioCtx = null; }
}
function beep() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  [0, 0.22, 0.44].forEach((offset) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t0 + offset);
    gain.gain.exponentialRampToValueAtTime(0.5, t0 + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.16);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0 + offset);
    osc.stop(t0 + offset + 0.18);
  });
}

/* ---------- 螢幕常亮（訓練中） ---------- */
async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) { /* 不支援就算了 */ }
}
function releaseWakeLock() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.active && !state.active.backfill) requestWakeLock();
});

/* =========================================================
 * 畫面：訓練
 * ========================================================= */
/* 運動：要練的課；訓練中整頁只顯示訓練 */
function renderTrain() {
  if (state.active) return sessionHtml();
  return pickerHtml();
}

// 我的 → 課表：看課表、編輯、匯入
function planPageHtml() {
  return `
    ${backBtnHtml('me-view', L('我的', 'Me'), ' data-v="main"')}
    ${planViewHtml()}`;
}

// 組間休息：我的 → 運動 直接改
const REST_OPTS = [30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300];
const restLabel = (sec) => (sec < 60 ? `${L(`${sec} 秒`, `${sec} sec`)}` : sec % 60 ? `${L(`${Math.floor(sec / 60)} 分 ${sec % 60} 秒`, `${Math.floor(sec / 60)} min ${sec % 60} sec`)}` : `${L(`${sec / 60} 分鐘`, `${sec / 60} min`)}`);
const NOTIFY_KEY = 'fitapp.restNotify'; // 這支手機：休息結束時 App 在背景也跳通知
const canNotify = () => 'Notification' in window && 'serviceWorker' in navigator;
const restNotifyOn = () => canNotify() && localStorage.getItem(NOTIFY_KEY) === '1' && Notification.permission === 'granted';
function restNotifyHint() {
  if (!canNotify() && !isIos()) return L('這個瀏覽器不支援通知', 'This browser doesn\'t support notifications');
  const signed = !!(window.cloud && window.cloud.signedIn());
  if (isIos()) {
    if (!canPush() || !isStandalone()) return L('iPhone 要從主畫面的 Fit App 圖示打開，才能開這個（iOS 16.4 以上）', 'On iPhone, open Fit App from its home screen icon to turn this on (iOS 16.4 or later)');
    if (!signed) return L('要先登入雲端同步才能開：休息結束由伺服器送通知過來', 'Sign in to cloud sync first: the server sends the notification when rest ends');
    if (!pushReady) return L('伺服器的推播還沒設定好，設好之後這裡就能開', 'The server\'s push isn\'t set up yet. You can turn this on once it is');
    return L('切到別的 App 或鎖螢幕時，休息結束會跳通知（由伺服器送來，要有網路）', 'When you switch apps or lock the screen, you get a notification when rest ends (sent by the server, needs internet)');
  }
  return pushPossible() ? L('切到別的 App 或鎖螢幕時，休息結束會跳通知（要有網路）', 'When you switch apps or lock the screen, you get a notification when rest ends (needs internet)') : L('切到別的 App 時跳系統通知，螢幕鎖住時可能收不到', 'Shows a notification when you switch apps. You may not get it when the screen is locked');
}
const restSum = () => L(`休息 ${restLabel(state.restSec)}`, `${restLabel(state.restSec)} rest`) + (restNotifyOn() && (!isIos() || pushPossible()) ? L(' · 切到別的 App 也提醒', ' · alerts in other apps') : '');
const showRestSum = () => { const el = $('details[data-fold="rest"] .plan-link-main span'); if (el) el.textContent = restSum(); };
function restCardHtml() {
  const opts = [...new Set([...REST_OPTS, state.restSec])].sort((a, b) => a - b)
    .map((s) => `<option value="${s}"${s === state.restSec ? ' selected' : ''}>${restLabel(s)}</option>`).join('');
  return `
    <div class="feat-card">
      <div class="feat-row">
        <label class="feat-main" for="rest-sec"><b>${L(`組間休息`, `Rest between sets`)}</b><small>${L(`打勾完成一組後開始倒數，時間到會跳提醒`, `Counts down after you tick a set and alerts you when time's up`)}</small></label>
        <select id="rest-sec" class="btn btn-ghost rest-sel">${opts}</select>
      </div>
      <label class="feat-row">
        <span class="feat-main"><b>${L(`切換 App 也通知`, `Notify in other apps`)}</b><small>${restNotifyHint()}</small></span>
        <input type="checkbox" class="switch" id="rest-notify" role="switch"${restNotifyOn() && (!isIos() || pushPossible()) ? ' checked' : ''}${!canNotify() || (isIos() && !pushPossible()) ? ' disabled' : ''}>
      </label>
      ${pushOn() ? L('<button type="button" class="btn btn-ghost btn-block push-test-btn" data-action="push-test">傳一則測試通知（10 秒後）</button>', '<button type="button" class="btn btn-ghost btn-block push-test-btn" data-action="push-test">Send a test notification (in 10 seconds)</button>') : ''}
    </div>`;
}

/* 統計：訓練紀錄 / 動作進度 / 飲食體重 */
const DATA_VIEWS = [['diet', L('飲食體重', 'Food')], ['train', L('訓練紀錄', 'Workouts')], ['ex', L('動作進度', 'Progress')], ['body', L('身體組成', 'Body')]];
function renderData() {
  const views = DATA_VIEWS.filter(([v]) => v !== 'diet' || dietOn());
  if (!views.some(([v]) => v === dataView)) dataView = 'train';
  const body = dataView === 'ex' ? renderProgress() : dataView === 'diet' ? overviewHtml() : dataView === 'body' ? bodyHtml() : renderHistory();
  return `
    <div class="seg data-seg" role="tablist">
      ${views.map(([v, label]) => `<button type="button" role="tab" aria-selected="${dataView === v}" class="${dataView === v ? 'active' : ''}" data-action="data-view" data-v="${v}">${label}</button>`).join('')}
    </div>
    ${dataSayHtml()}
    ${body}`;
}

// 可愛動物：訓練紀錄是 Mimi、動作進度是 Lulu、飲食體重是 Mimi，依資料說一句話（其他主題不顯示）
function dataSayHtml() {
  if (dataView === 'body') return '';
  let who = 'mimi', line = '';
  if (dataView === 'train') {
    if (!state.sessions.length && !(state.activities || []).length) return '';
    const done = weekDone(), total = perWeek();
    line = done >= total ? `${L(`這週 ${done} 次全部練完了，超棒 ✨`, `All ${done} workouts done this week. Amazing ✨`)}`
      : done ? `${L(`這週練了 ${done} 次，還差 ${total - done} 次，一起加油！`, `${done} workouts this week, ${total - done} to go. You've got this!`)}`
        : L('這週還沒練，今天來動一動吧～', 'No workouts yet this week. Let\'s move today~');
  } else if (dataView === 'ex') {
    who = 'lulu';
    if (progressGroup === OV || (!progressGroup && !progressEx)) {
      const O = overviewData();
      line = O.up.length ? `${L(`本週有 ${O.up.length} 個動作變強了，${exById(O.up[0].id).name} ${gainText(O.up[0])}！`, `${O.up.length} exercises got stronger this week. ${exById(O.up[0].id).name} ${gainText(O.up[0])}!`)}`
        : O.week.n ? L('本週還沒有變重的動作，下次挑一個加點重量吧～', 'Nothing got heavier this week yet. Pick one to add a little weight next time~') : L('這週還沒練，練完我幫你看哪裡進步～', 'No workouts yet this week. Train and I\'ll show you what improved~');
      return `<div class="mascot mascot-say data-say" aria-hidden="true"><img src="mascots/lulu-avatar.png" alt=""><span>${esc(line)}</span></div>`;
    }
    if (progressEx === AN) {
      const A = groupAnalysis(progressGroup, anWeeks);
      line = !A.sets ? `${L(`${periodName(anWeeks)}還沒練到${progressGroup}喔`, `${periodName(anWeeks)}: no ${groupName(progressGroup)} sets yet`)}`
        : anWeeks === 1 ? `${L(`本週${progressGroup}練了 ${A.sets} 組`, `${groupName(progressGroup)} this week: ${A.sets} sets`)}${A.plan ? `${L(`，課表排 ${A.plan} 組`, `, ${A.plan} planned`)}` : ''}`
        : `${L(`${periodName(anWeeks)}${progressGroup}練了 ${A.sets} 組，每週平均 ${fmtW(Math.round(A.avg * 10) / 10)} 組`, `${groupName(progressGroup)}, ${periodName(anWeeks)}: ${A.sets} sets, ${fmtW(Math.round(A.avg * 10) / 10)} a week on average`)}`;
      return `<div class="mascot mascot-say data-say" aria-hidden="true"><img src="mascots/lulu-avatar.png" alt=""><span>${esc(line)}</span></div>`;
    }
    const best = progressEx && bestWeight(progressEx);
    const most = best && !best.w ? Math.max(...progressPoints(progressEx).map((x) => x.top.r || 0)) : 0; // 徒手的動作講次數
    line = most ? L(`${exById(progressEx).name}一組做到 ${most} 下了，好厲害！`, `${exById(progressEx).name}: ${most} reps in a set. Impressive!`)
      : best && best.w ? `${L(`${exById(progressEx).name}最重做到 ${fmtW(best.w)} ${exUnit(progressEx)} 了，好厲害！`, `${exById(progressEx).name} is up to ${fmtW(best.w)} ${exUnit(progressEx)}. Impressive!`)}`
      : L('練過之後，我幫你畫進步曲線～', 'Train a bit and I\'ll draw your progress curve~');
  } else {
    const days = Array.from({ length: 7 }, (_, i) => shiftDate(todayKey(), -i)).filter((k) => totalsOn(k).n).length;
    line = days >= 6 ? `${L(`這 7 天記了 ${days} 天，好認真 ♡`, `Logged ${days} of the last 7 days. So dedicated ♡`)}`
      : days ? `${L(`這 7 天記了 ${days} 天，多記幾天比較看得出趨勢喔`, `Logged ${days} of the last 7 days. A few more days makes the trend clearer`)}`
        : L('記下吃的東西，我幫你看這週的趨勢～', 'Log what you eat and I\'ll show you this week\'s trend~');
  }
  return `<div class="mascot mascot-say data-say" aria-hidden="true"><img src="mascots/${who}-avatar.png" alt=""><span>${esc(line)}</span></div>`;
}

function weekRingHtml(done, total) {
  const C = 2 * Math.PI * 22;
  const pct = Math.min(1, done / Math.max(1, total));
  return `
    <div class="week-ring" role="img" aria-label="${L(`本週 ${done} / ${total} 次`, `${done} / ${total} this week`)}">
      <svg viewBox="0 0 52 52"><circle class="wr-track" cx="26" cy="26" r="22"/>
        <circle class="wr-arc" cx="26" cy="26" r="22" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pct)}"/></svg>
      <span><b class="num">${done}</b><small>/${total}</small></span>
    </div>`;
}

function pickerHtml() {
  const week = weekDone();
  const total = perWeek();
  const suggested = dayById(nextDayId());
  const now = new Date();
  const lastOf = (d) => (isActDay(d)
    ? (() => { const a = planActs().filter((x) => x.dayId === d.id).pop(); return a && { startedAt: dateFromKey(a.date).getTime() }; })()
    : [...state.sessions].reverse().find((s) => ofProg(s) && s.dayId === d.id)); // 不同課表的天可能同 id
  const sets = (d) => d.items.reduce((n, [, x]) => n + x, 0);
  const actsOf = (d) => d.act.types.map((t) => `${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}`).join(L('、', ', '));
  const headline = week >= total ? L(`這週練完了，很棒${emo(' 🎉')}`, `All done this week. Great job${emo(' 🎉')}`) : state.sessions.some((s) => ymd(s.startedAt) === ymd(Date.now())) ? L('今天練完了', 'Done for today') : state.sessions.length ? L(`今天繼續加油${emo(' 💪')}`, `Keep it up today${emo(' 💪')}`) : L('第一次訓練，開始吧！', 'Your first workout. Let\'s go!');
  const weekStart = ymd(startOfWeek(Date.now()));
  const weekActs = (state.activities || []).filter((a) => a.date >= weekStart).reverse();

  const last = lastOf(suggested);
  const hero = isActDay(suggested) ? `
    <button type="button" class="hero hero-act ${dayCls(suggested)}" data-action="start" data-day="${suggested.id}">
      <div class="hero-top">
        <span class="hero-tag">${suggested.act.wd === now.getDay() ? L('今天', 'Today') : L('下一個', 'Next')}</span>
        <span class="hero-meta">${suggested.act.wd != null ? `${L(`每週${WD_NAMES[suggested.act.wd]}`, `Every ${WD_NAMES[suggested.act.wd]}`)}` : L('其他運動', 'Other activity')}</span>
      </div>
      <div class="hero-name">${esc(suggested.name)}</div>
      <div class="hero-focus">${esc(suggested.focus) || '&nbsp;'}</div>
      <div class="hero-list">${suggested.act.types.map((t) => `<span>${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}</span>`).join('')}</div>
      <div class="hero-foot">
        <span>${last ? `${L(`上次 ${md(last.startedAt)} · ${daysAgo(last.startedAt)}`, `Last ${md(last.startedAt)} · ${daysAgo(last.startedAt)}`)}` : L('還沒記過', 'Not logged yet')}</span>
        <span class="hero-cta">${L(`記錄運動 →`, `Log activity →`)}</span>
      </div>
    </button>` : `
    <button type="button" class="hero ${dayCls(suggested)}" data-action="start" data-day="${suggested.id}">
      <div class="hero-top">
        <span class="hero-tag">${L(`下一個`, `Next`)}</span>
        <span class="hero-meta">${L(`${sets(suggested)} 組 · ${suggested.items.length} 個動作`, `${sets(suggested)} sets · ${suggested.items.length} exercises`)}</span>
      </div>
      <div class="hero-name">${esc(suggested.name)}</div>
      <div class="hero-focus">${esc(suggested.focus) || '&nbsp;'}</div>
      <div class="hero-list">${suggested.items.map(([id, n, r]) => { const w = currentW(id); return `<span>${esc(exById(id).name)}<b>${n}×${r}</b>${w ? `<i class="num">${fmtW(w)} ${exUnit(id)}</i>` : ''}</span>`; }).join('')}</div>
      <div class="hero-foot">
        <span>${last ? `${L(`上次 ${md(last.startedAt)} · ${daysAgo(last.startedAt)}`, `Last ${md(last.startedAt)} · ${daysAgo(last.startedAt)}`)}` : L('還沒練過', 'Not trained yet')}</span>
        <span class="hero-cta">${L(`開始訓練 →`, `Start →`)}</span>
      </div>
    </button>`;

  const others = prog().days.filter((d) => d.id !== suggested.id).map((d) => {
    const l = lastOf(d);
    return `
      <button type="button" class="day-row ${dayCls(d)}" data-action="start" data-day="${d.id}">
        <span class="day-dot"></span>
        <span class="day-row-main"><b>${esc(d.name)}</b><span>${isActDay(d) ? `${d.act.wd != null ? `${L(`每週${WD_NAMES[d.act.wd]} ·`, `Every ${WD_NAMES[d.act.wd]} ·`)} ` : ''}${actsOf(d)}` : `${L(`${esc(d.focus)}${d.focus ? ' · ' : ''}${sets(d)} 組`, `${esc(d.focus)}${d.focus ? ' · ' : ''}${sets(d)} sets`)}`}</span></span>
        <span class="day-row-last">${l ? daysAgo(l.startedAt) : L('未練', 'Not yet')}</span>
        <span class="chev" aria-hidden="true">›</span>
      </button>`;
  }).join('');

  if (deskView()) return trainDeskHtml({ week, total, suggested, now, last, sets, others, weekActs }); // 電腦版儀表板（desk.js）
  return `
    <div class="hello">
      <div>
        <div class="hello-date">${L(`${now.getMonth() + 1} 月 ${now.getDate()} 日 · 週${WEEKDAY[now.getDay()]}`, `${WEEKDAY[now.getDay()]}, ${MONTHS_EN[now.getMonth()]} ${now.getDate()}`)}</div>
        <div class="hello-title">${headline}</div>
      </div>
      ${weekRingHtml(week, total)}
    </div>
    <div class="hero-wrap peek-wrap"><img class="mascot mascot-peek" src="mascots/mimi.png" alt="" aria-hidden="true">${hero}</div>
    ${others ? `<div class="section-title">${L(`其他課表`, `Other program days`)}</div><div class="card list-card">${others}</div>` : ''}
    <button type="button" class="card act-add bf-add" data-action="backfill">
      <span class="act-add-ico" aria-hidden="true">📝</span>
      <span class="plan-link-main"><b>${L(`補記之前的訓練`, `Log a past workout`)}</b><span>${L(`昨天、前天練了忘了記，在這裡補上`, `Trained yesterday or the day before but forgot? Add it here`)}</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>
    <div class="section-title">${L(`其他運動`, `Other activities`)}</div>
    <button type="button" class="card act-add" data-action="act-add">
      <span class="act-add-ico" aria-hidden="true">🏊</span>
      <span class="plan-link-main"><b>${L(`記錄其他運動`, `Log another activity`)}</b><span>${L(`游泳、跑步、騎車、瑜伽……`, `Swimming, running, cycling, yoga…`)}</span></span>
      <span class="act-add-plus" aria-hidden="true">＋</span>
    </button>
    ${weekActs.length ? `<div class="h-list act-week">${weekActs.map(activityRowHtml).join('')}</div>` : ''}`;
}

function sessionHtml() {
  const a = state.active;
  const d = { ...dayById(a.dayId), ...sessionDay(a) };
  return `
    <div class="session-intro ${dayCls(d)}">
      <span class="muted small">${esc(d.focus)}</span>
      <span class="spacer"></span>
      ${doneSets(a) ? '' : `<button type="button" class="link-btn small" id="si-cancel" data-action="discard">${L(`取消`, `Cancel`)}</button>`}
    </div>
    ${a.backfill ? `<div class="backfill-note">${L(`📝 補記`, `📝 Logging`)} <b>${L(`${md(a.startedAt)}（週${WEEKDAY[new Date(a.startedAt).getDay()]}）`, `${md(a.startedAt)} (${WEEKDAY[new Date(a.startedAt).getDay()]})`)}</b>${L(` · ${a.dur} 分鐘`, ` · ${a.dur} min`)}</div>` : sessionSayHtml()}
    <div id="ex-list">${exListHtml()}</div>
    <button type="button" class="link-btn live-add" data-action="live-pick">${L(`＋ 今天多練一個動作`, `＋ Add an exercise today`)}</button>
    <div class="card">
      <label for="note" class="small muted">${L(`筆記`, `Notes`)}</label>
      <textarea id="note" placeholder="${L(`這次的身體狀況、感覺…`, `How you felt today…`)}">${esc(a.note)}</textarea>
      ${(() => {
        const prev = state.sessions.filter((x) => x.dayId === a.dayId && x.note && x.startedAt < a.startedAt).sort((x, y) => y.startedAt - x.startedAt)[0];
        return prev ? `<p class="small muted prev-note">${L(`上次（${md(prev.startedAt)}）的筆記：${esc(prev.note)}`, `Notes from last time (${md(prev.startedAt)}): ${esc(prev.note)}`)}</p>` : '';
      })()}
    </div>
    <div class="peek-wrap finish-wrap"><img class="mascot mascot-peek mascot-finish" src="mascots/lulu.png" alt="" aria-hidden="true">
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="finish">${L(`完成訓練`, `Finish workout`)}</button></div>
    <button type="button" class="link-btn muted-link" data-action="discard">${L(`放棄這次`, `Discard this workout`)}</button>`;
}

// 可愛動物：訓練中 Mimi / Lulu 依進度說一句話（每打勾一組就更新）
function sessionSay() {
  const { done, planned } = activeCounts();
  if (done >= planned) return ['lulu', L('全部完成！按最下面的「完成訓練」🎉', 'All done! Tap Finish workout at the bottom 🎉')];
  if (!done) return ['mimi', L('準備好了嗎？先熱身，再慢慢加重量喔', 'Ready? Warm up first, then add weight slowly')];
  if (done < planned / 2) return ['mimi', `${L(`第 ${done} 組完成，穩穩來，每一組都算數 💪`, `Set ${done} done. Steady now, every set counts 💪`)}`];
  return ['lulu', `${L(`過一半了！還剩 ${planned - done} 組，再撐一下～`, `Over halfway! ${planned - done} sets to go, hang in there~`)}`];
}
function sessionSayHtml() {
  const [who, line] = sessionSay();
  return `<div id="session-say" class="mascot mascot-say" aria-hidden="true"><img src="mascots/${who}-avatar.png" alt=""><span>${esc(line)}</span></div>`;
}

function exListHtml() {
  const items = state.active.items;
  let html = '';
  for (let i = 0; i < items.length; i++) {
    const [a, b] = ssRange(items, i, liveSs);
    if (a === b) { html += exCardHtml(items[i], i); continue; }
    html += ssCardHtml(a, b);
    i = b;
  }
  return html;
}

// 卡片的編號（超級組整張算一個）
function cardNum(i) {
  const items = state.active.items;
  let n = 0;
  for (let k = 0; k <= i; k++) if (ssRange(items, k, liveSs)[0] === k) n++;
  return n;
}
// 第 i 個動作所在的卡片（超級組是同一張）
function cardHtml(i) {
  const [a, b] = ssRange(state.active.items, i, liveSs);
  return a === b ? exCardHtml(state.active.items[i], i) : ssCardHtml(a, b);
}

// 一組的輸入列（重量 × 次數），後面接遞減的幾列；end 是最右邊那格（勾或標籤）
function setRowHtml(it, i, s, si, unit, label, end) {
  const bw = isBw(it.exId); // 徒手：0 不顯示，空格裡寫「自重」
  return `
      <div class="set${s.done ? ' is-done' : ''}" data-i="${i}" data-s="${si}">
        <span class="set-no">${label}</span>
        <div class="field"><input data-field="w" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" aria-label="${L(`${esc(exById(it.exId).name)}第 ${si + 1} 組重量`, `${esc(exById(it.exId).name)} set ${si + 1} weight`)}" placeholder="${bw ? L(`自重`, `BW`) : L(`重量`, `Wt`)}" value="${s.w == null || (bw && s.w === 0) ? '' : fmtW(s.w)}">${si === 0 ? `<button type="button" class="unit unit-btn" data-action="set-unit" data-i="${i}" aria-label="${L(`單位 ${unit}，點一下換成 ${unit === 'kg' ? 'lb' : 'kg'}`, `Unit ${unit}. Tap to change to ${unit === 'kg' ? 'lb' : 'kg'}`)}">${unit}</button>` : `<span class="unit">${unit}</span>`}</div>
        <span class="times">×</span>
        <div class="field"><input data-field="r" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" aria-label="${L(`${esc(exById(it.exId).name)}第 ${si + 1} 組次數`, `${esc(exById(it.exId).name)} set ${si + 1} reps`)}" value="${s.r ?? ''}"><span class="unit">${L(`下`, ``)}</span></div>
        ${end}
      </div>${(s.d || []).map((d, k) => `
      <div class="set set-drop${s.done ? ' is-done' : ''}" data-i="${i}" data-s="${si}" data-k="${k}">
        <span class="set-no" aria-hidden="true">↳</span>
        <div class="field"><input data-field="dw" data-k="${k}" type="text" inputmode="decimal" autocomplete="off" aria-label="${L(`第 ${si + 1} 組遞減`, `Set ${si + 1} drop`)}${s.d.length > 1 ? ` ${k + 1}` : ''}${L(`重量`, ` weight`)}" placeholder="${L(`重量`, `Wt`)}" value="${d.w == null ? '' : fmtW(d.w)}"><span class="unit">${unit}</span></div>
        <span class="times">×</span>
        <div class="field"><input data-field="dr" data-k="${k}" type="text" inputmode="numeric" autocomplete="off" aria-label="${L(`第 ${si + 1} 組遞減`, `Set ${si + 1} drop`)}${s.d.length > 1 ? ` ${k + 1}` : ''}${L(`次數`, ` reps`)}" value="${d.r ?? ''}"><span class="unit">${L(`下`, ``)}</span></div>
        <span class="drop-tag">${L(`遞減`, `Drop`)}</span>
      </div>`).join('')}`;
}
const BACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>';
// 子頁最上面的返回鍵（我的課表、好友詳細頁共用）
const backBtnHtml = (action, label, attrs = '') => `<button type="button" class="back-link" data-action="${action}"${attrs}>${BACK_SVG}<span>${label}</span></button>`;
const TICK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const SS_LETTERS = 'ABCDE';

// 超級組：幾個動作合成一張卡，每一輪列出 A、B，整輪一個勾
function ssCardHtml(a, b) {
  const items = state.active.items;
  const members = items.slice(a, b + 1);
  const rounds = Math.max(...members.map((it) => it.sets.length));
  const planned = Math.max(...members.map((it) => it.planned));
  const roundSets = (k) => members.map((it) => it.sets[k]).filter(Boolean);
  const doneRounds = Array.from({ length: rounds }, (_, k) => roundSets(k).every((x) => x.done)).filter(Boolean).length;
  const allDone = members.every((it) => doneCount(it) >= it.planned);
  const cur = currentIndex();
  const isCur = cur >= a && cur <= b;
  const open = isCur || openCards.has(a);
  const names = members.map((it, m) => `<span class="ss-name"><i class="ss-letter">${SS_LETTERS[m]}</i>${esc(exById(it.exId).name)}</span>`).join('');

  let sub = members.map((it, m) => `${SS_LETTERS[m]} ${it.planned}×${it.target}`).join(' ＋ ');
  if (allDone && !open) sub = members.map((it, m) => `${SS_LETTERS[m]} ${it.sets.filter((x) => x.done).map((x) => setText(x)).join(L('、', ', '))}`).join(' ＋ ');

  const status = allDone
    ? L('<span class="ex-status ok" aria-label="完成">✓</span>', '<span class="ex-status ok" aria-label="Done">✓</span>')
    : `<span class="ex-status${doneRounds ? ' part' : ''}">${doneRounds}/${planned}</span>`;

  let body = '';
  if (open) {
    const info = members.map((it, m) => {
      const last = lastFor(it.exId, state.active.startedAt);
      const unit = itUnit(state.active, it);
      return `<div class="ex-last"><i class="ss-letter">${SS_LETTERS[m]}</i>${last
        ? `${L(`上次 ${md(last.session.startedAt)}：`, `Last time ${md(last.session.startedAt)}: `)}<span class="num">${last.sets.map((x) => setText(x, (w) => convert(w, exUnit(it.exId), unit))).join(L('、', ', '))}</span>${unitOf(last.sets, unit)}`
        : L('第一次做，先用輕重量找感覺', 'First time. Start light to get a feel for it')}</div>`;
    }).join('');
    const notes = members.map((it, m) => exNoteHtml(it.exId, SS_LETTERS[m]));
    const info2 = info + (notes.some((h) => h.includes('ex-note"')) ? notes.join('') : `<div class="ex-note-adds">${notes.join('')}</div>`);
    const roundsHtml = Array.from({ length: rounds }, (_, k) => {
      const sets = roundSets(k);
      const done = sets.every((x) => x.done);
      const rows = members.map((it, m) => (it.sets[k] ? setRowHtml(it, a + m, it.sets[k], k, itUnit(state.active, it), `<i class="ss-letter">${SS_LETTERS[m]}</i>`, '') : '')).join('');
      return `
        <div class="ss-round${done ? ' is-done' : ''}" data-a="${a}" data-s="${k}">
          <div class="ss-round-no">${L(`第 ${k + 1} 輪`, `Round ${k + 1}`)}</div>
          <div class="ss-rows">${rows}</div>
          <button type="button" class="tick" data-action="tick-round" data-a="${a}" data-b="${b}" data-s="${k}" aria-label="${done ? L('取消完成', 'Undo') : `${L(`完成第 ${k + 1} 輪`, `Finish round ${k + 1}`)}`}">${TICK_SVG}</button>
        </div>`;
    }).join('');
    body = `
      <div class="ex-body">
        ${info2}
        <div class="sets">${roundsHtml}</div>
        <div class="ex-foot">
          <button type="button" class="link-btn small" data-action="add-round" data-a="${a}" data-b="${b}">${L(`＋ 加一輪`, `＋ Add a round`)}</button>
          <span>${members.map((_, m) => `<button type="button" class="link-btn small" data-action="live-pick" data-i="${a + m}">${m ? SS_LETTERS[m] : L(`換 ${SS_LETTERS[m]}`, `Swap ${SS_LETTERS[m]}`)}</button>`).join(' / ')}</span>
        </div>
      </div>`;
  }

  return `
    <div class="card ex-card ss-card${allDone ? ' done' : ''}${isCur ? ' is-current' : ''}${open ? ' open' : ''}" data-i="${a}" data-m="${members.map((_, m) => a + m).join(' ')}">
      <button type="button" class="ex-head" data-action="toggle-ex" data-i="${a}" aria-expanded="${open}">
        <span class="ex-num">${cardNum(a)}</span>
        <span class="ex-main">
          <b><span class="ss-badge">${L(`超級組`, `Superset`)}</span><span class="ss-hint">${L(`一輪一個勾`, `One tick per round`)}</span></b>
          <span class="ss-names">${names}</span>
          <span class="ex-sub num">${sub}</span>
        </span>
        ${status}
      </button>
      ${body}
    </div>`;
}

// 動作備註（插銷格數、動作要點），訓練中點一下就能改，改的是課表裡這個動作的備註
function exNoteHtml(id, label = '') {
  const note = exById(id).note;
  return note
    ? `<button type="button" class="ex-note" data-action="ex-note" data-id="${esc(id)}"><span>📝 ${label ? `<b>${esc(label)}</b> ` : ''}${esc(note)}</span><i>${L(`改`, `Edit`)}</i></button>`
    : `<button type="button" class="link-btn small ex-note-add" data-action="ex-note" data-id="${esc(id)}">${L(`＋ 備註`, `＋ Note`)}${label ? `（${esc(label)}）` : ''}</button>`;
}
function openNoteEdit(id) {
  const ex = exById(id);
  openModal(`
    <h2>${L(`${esc(ex.name)} 的備註`, `Note for ${esc(ex.name)}`)}</h2>
    <p class="small muted">${L(`每次練這個動作都會看到，例如插銷格數、動作要點。`, `You'll see this every time you do this exercise, e.g. seat pin, form cues.`)}</p>
    <textarea class="inp ef-note" id="note-edit" maxlength="${NOTE_MAX}" placeholder="${L(`例如 插銷第 5 格、手肘夾緊、慢放 3 秒`, `e.g. seat pin 5, elbows in, 3-second lower`)}">${esc(ex.note || '')}</textarea>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="note-save" data-id="${esc(id)}">${L(`儲存`, `Save`)}</button>
    </div>`);
  setTimeout(() => { const t = $('#note-edit'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 50);
}
function exCardHtml(it, i) {
  const ex = exById(it.exId);
  const unit = itUnit(state.active, it);
  const last = lastFor(it.exId, state.active.startedAt);
  const doneSets = it.sets.filter((s) => s.done);
  const allDone = doneSets.length >= it.planned;
  const cur = currentIndex();
  const open = i === cur || openCards.has(i);

  let sub;
  const dropText = it.sets[0] && it.sets[0].d ? ` ${L(`· 遞減 ${it.sets[0].d.length} 次`, ` · ${it.sets[0].d.length} drop${it.sets[0].d.length > 1 ? 's' : ''}`)}` : '';
  if (allDone && !open) sub = doneSets.map((s) => setText(s)).join(L('、', ', ')) + unitOf(doneSets, unit);
  else if (!open && last) { const w = last.sets[0].w, lw = w ? `${fmtW(convert(w, exUnit(it.exId), unit))}${unit}` : L('自重', 'bodyweight'); sub = L(`${it.planned} 組 × ${it.target}${dropText} · 上次 ${lw}`, `${it.planned} sets × ${it.target}${dropText} · last ${lw}`); }
  else sub = `${L(`${it.planned} 組 × ${it.target}${dropText}`, `${it.planned} sets × ${it.target}${dropText}`)}`;

  const status = allDone
    ? L('<span class="ex-status ok" aria-label="完成">✓</span>', '<span class="ex-status ok" aria-label="Done">✓</span>')
    : `<span class="ex-status${doneSets.length ? ' part' : ''}">${doneSets.length}/${it.planned}</span>`;

  let body = '';
  if (open) {
    let info = L('<div class="ex-last">第一次做，先用輕重量找感覺</div>', '<div class="ex-last">First time. Start light to get a feel for it</div>');
    if (last) {
      const sets = last.sets.map((s) => setText(s, (w) => convert(w, exUnit(it.exId), unit))).join(L('、', ', '));
      info = `
        <div class="ex-last">${L(`上次 ${md(last.session.startedAt)}：`, `Last time ${md(last.session.startedAt)}: `)}<span class="num">${sets}</span>${unitOf(last.sets, unit)}</div>`;
    }
    info += exNoteHtml(it.exId);
    const rows = it.sets.map((s, si) => setRowHtml(it, i, s, si, unit, si + 1,
      `<button type="button" class="tick" data-action="tick" aria-label="${s.done ? L('取消完成', 'Undo') : L('完成這組', 'Finish this set')}">${TICK_SVG}</button>`)).join('');
    body = `
      <div class="ex-body">
        ${info}
        <div class="sets">${rows}</div>
        <div class="ex-foot">
          <button type="button" class="link-btn small" data-action="add-set" data-i="${i}">${L(`＋ 加一組`, `＋ Add a set`)}</button>
          <button type="button" class="link-btn small" data-action="live-pick" data-i="${i}">${L(`換動作`, `Swap`)}</button>
        </div>
      </div>`;
  }

  return `
    <div class="card ex-card${allDone ? ' done' : ''}${i === cur ? ' is-current' : ''}${open ? ' open' : ''}" data-i="${i}">
      <button type="button" class="ex-head" data-action="toggle-ex" data-i="${i}" aria-expanded="${open}">
        <span class="ex-num">${cardNum(i)}</span>
        <span class="ex-main">
          <b>${esc(ex.name)}</b>
          <span class="ex-sub num">${sub}</span>
        </span>
        ${status}
      </button>
      ${body}
    </div>`;
}

/* ---------- 訓練中換動作 / 多練一個（機器被佔走、哪裡不舒服）：只改今天，課表不動 ---------- */
// 可以選的動作：自己有的在前面，再補起始課表裡常見的；同名的只出現一次
function liveChoices() {
  const seen = new Set(state.active.items.map((it) => ptKey(exById(it.exId).name)));
  const out = [];
  const add = (id, ex, own) => { const k = ptKey(ex.name); if (!seen.has(k) && !seen.has(PRESET_ALT[k])) { seen.add(k); out.push({ id, ex, own }); } };
  for (const p of [prog(), ...(state.archived || [])]) for (const [id, ex] of Object.entries(p.exercises)) add(id, ex, true);
  for (const [id, ex] of Object.entries(PRESET_EX)) add(id, ex, false);
  return out;
}
const livePicks = (list) => `<div class="lib">${list.map(({ id, ex }) => `<button type="button" class="pick" data-action="live-use" data-id="${esc(id)}" data-n="${esc(ex.name)}">${esc(ex.name)}</button>`).join('')}</div>`;
let livePickAt = -1; // 要換第幾個動作；-1 = 多練一個
function openLivePick(i) {
  livePickAt = i;
  const it = i >= 0 ? state.active.items[i] : null;
  const cur = it && exById(it.exId);
  const all = liveChoices();
  const same = it ? all.filter((x) => x.ex.group === cur.group) : [];
  // 換動作：同一個細分部位的排前面（臥推被佔走，先看到別的推胸）
  const sub = cur && exSub(cur);
  same.sort((a, b) => (exSub(b.ex) === sub) - (exSub(a.ex) === sub));
  const rest = all.filter((x) => !same.includes(x));
  const byGroup = GROUPS.map((g) => [g, rest.filter((x) => x.ex.group === g)]).filter(([, l]) => l.length)
    .map(([g, l]) => `<div class="lp-g">${esc(groupName(g))}</div>${livePicks(l)}`).join('');
  const done = it ? doneCount(it) : 0;
  openModal(`
    <h2 tabindex="-1" autofocus>${it ? L(`把「${esc(cur.name)}」換成`, `Swap ${esc(cur.name)} for`) : L('今天多練一個動作', 'Add an exercise today')}</h2>
    <p class="small muted">${done ? L(`做完的 ${done} 組會留著。`, `The ${done} sets you finished stay. `) : ''}${L(`只有今天這樣練，課表不會變。`, `Only for today. Your program doesn't change.`)}</p>
    ${same.length ? livePicks(same) : ''}
    ${it && byGroup ? `<details class="lp-more"><summary>${L(`其他部位的動作`, `Other muscle groups`)}</summary>${byGroup}</details>` : byGroup}
    <label class="ef-l" for="lp-name">${L(`沒有的話，自己打名稱`, `Not listed? Type a name`)}</label>
    <div class="row"><input class="inp" id="lp-name" maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="${L(`例如 史密斯臥推`, `e.g. Smith machine bench press`)}" style="flex:1"><button type="button" class="btn btn-primary" data-action="live-new">${L(`用這個`, `Use`)}</button></div>
    ${it && state.active.items.length > 1 ? `<button type="button" class="btn btn-ghost btn-block" data-action="live-skip" style="margin-top:14px">${done ? L('剩下的組數今天不做', 'Skip the remaining sets today') : L('這個動作今天不做', 'Skip this exercise today')}</button>` : ''}
    <button type="button" class="btn btn-ghost btn-block" data-action="close-modal" style="margin-top:8px">${L(`取消`, `Cancel`)}</button>`);
}
// 名字一樣，或是同一個起始動作的中文名和英文名（換過語言）
const sameEx = (a, b) => ptKey(a) === ptKey(b) || (!!PRESET_ALT[ptKey(a)] && PRESET_ALT[ptKey(a)] === ptKey(b));
// 這個代號已經是別的動作了（例如把「腿推機」改名成「哈克深蹲」）：再用同一個代號，舊紀錄會變成新動作的
const idTaken = (id, name) => [prog(), ...(state.archived || [])].some((p) => p.exercises[id] && !sameEx(p.exercises[id].name, name));
// 選了哪個動作 → 課表的動作清單裡的代號（沒有就加進去，紀錄和進步曲線才找得到名字）
function ownExercise(id, ex) {
  const mine = prog().exercises, ids = Object.keys(mine);
  const same = ids.find((x) => ptKey(mine[x].name) === ptKey(ex.name)) || ids.find((x) => sameEx(mine[x].name, ex.name));
  if (same) return same;
  const free = id && !idTaken(id, ex.name) ? id : `x${uid()}`;
  mine[free] = structuredClone(ex);
  return free;
}
function useLive(exId) {
  const a = state.active, items = a.items, bf = a.backfill ? { min: a.dur } : null;
  let at = livePickAt;
  if (at < 0) {
    at = items.push(liveItem(exId, 3, 10, a.startedAt, {}, bf)) - 1;
  } else {
    const it = items[at], done = doneCount(it), n = Math.max(1, it.planned - done);
    const next = liveItem(exId, n, it.target, a.startedAt, {}, bf);
    const [ga, gb] = ssRange(items, at, liveSs);
    if (ga !== gb && items.slice(ga, gb + 1).some(doneCount)) { // 超級組做到一半：做完的輪數留著，剩下的輪數變成另一個超級組
      const restOf = [];
      for (let k = ga; k <= gb; k++) {
        const left = items[k].sets.filter((x) => !x.done), ss = k < gb ? { ss: true } : {};
        if (k === at) restOf.push({ ...next, ...ss }); else if (left.length) restOf.push({ ...items[k], sets: left, planned: left.length, ...ss });
        items[k].sets = items[k].sets.filter((x) => x.done); items[k].planned = items[k].sets.length;
      }
      if (restOf.length) delete restOf[restOf.length - 1].ss;
      items.splice(gb + 1, 0, ...restOf); at = gb + 1;
      for (let k = gb; k >= ga; k--) if (!items[k].sets.length) { items.splice(k, 1); at -= 1; }
      if (at > ga) delete items[at - 1].ss;
    } else if (done) { // 做過的組留在原本的動作，剩下的換過去
      it.sets = it.sets.filter((x) => x.done); it.planned = it.sets.length;
      items.splice(at + 1, 0, next); at += 1;
    } else items[at] = { ...next, ...(it.ss ? { ss: true } : {}) };
  }
  liveChanged(at);
  toast(livePickAt < 0 ? L(`多加了「${exById(exId).name}」`, `Added ${exById(exId).name}`) : L(`今天換成「${exById(exId).name}」`, `Swapped to ${exById(exId).name} for today`));
}
function skipLive() {
  const items = state.active.items, i = livePickAt, it = items[i];
  if (doneCount(it)) { it.sets = it.sets.filter((x) => x.done); it.planned = it.sets.length; } else {
    if (!it.ss && items[i - 1]) delete items[i - 1].ss; // 超級組的最後一個拿掉：前一個不再接下去
    items.splice(i, 1);
  }
  liveChanged(-1);
}
function liveChanged(i) {
  openCards = new Set(i >= 0 ? [ssRange(state.active.items, i, liveSs)[0]] : []);
  saveState();
  closeModal();
  render();
  if (i >= 0) scrollToCard(i);
  if (rest) $('#rest-next').textContent = nextSetText();
}

/* ---------- 改一筆存好的訓練：重量、次數、漏勾的組、日期、時間 ---------- */
let fixDraft = null;
function openFixSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  fixDraft = { id, items: s.items.map((it) => ({ ...structuredClone(it), unit: itUnit(s, it) })) };
  openModal(`
    <h2 tabindex="-1" autofocus>${L(`修改這次訓練`, `Edit this workout`)}</h2>
    <div class="ef-two">
      <div><label class="ef-l" for="fx-date">${L(`日期`, `Date`)}</label><input class="inp" id="fx-date" type="date" max="${ymd(Date.now())}" value="${ymd(s.startedAt)}"></div>
      <div><label class="ef-l" for="fx-min">${L(`分鐘`, `Minutes`)}</label><input class="inp" id="fx-min" type="text" inputmode="numeric" maxlength="3" value="${minutes(s.endedAt - s.startedAt)}"></div>
    </div>
    <div id="fx-list">${fixListHtml()}</div>
    <p class="body-warn small" id="fx-msg" role="alert"></p>
    <div class="btn-row modal-stick">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="fix-save" style="flex:2">${L(`儲存`, `Save`)}</button>
    </div>`);
  $('#modal').scrollTop = 0;
}
function fixListHtml() {
  const inp = (i, k, f, v, d, mode, ph = '') => `<input class="inp num" type="text" inputmode="${mode}" autocomplete="off" maxlength="6" data-fx="${f}" data-i="${i}" data-s="${k}"${d == null ? '' : ` data-k="${d}"`} value="${v}" placeholder="${ph}" aria-label="${f === 'w' ? L('重量', 'Weight') : L('次數', 'Reps')}">`;
  return fixDraft.items.map((it, i) => {
    const bw = isBw(it.exId), val = (w) => (w == null || (bw && w === 0) ? '' : fmtW(w)), ph = bw ? L('自重', 'BW') : L('重量', 'Wt');
    const line = (k, x, d, label, end) => `<div class="fx-set"><span class="set-no">${label}</span>${inp(i, k, 'w', val(x.w), d, 'decimal', ph)}<i>${bw && !x.w ? '' : `${it.unit} `}×</i>${inp(i, k, 'r', x.r ?? '', d, 'numeric')}<i class="fx-r">${L('下', 'reps')}</i>${end}</div>`;
    return `<div class="fx-ex"><b>${esc(exById(it.exId).name)}</b>${it.sets.map((x, k) => line(k, x, null, k + 1, `<button type="button" class="icon-btn" data-action="fix-del" data-i="${i}" data-s="${k}" aria-label="${L(`刪掉第 ${k + 1} 組`, `Delete set ${k + 1}`)}">✕</button>`)
      + (x.d || []).map((d, m) => line(k, d, m, '↳', '<span></span>')).join('')).join('')}
      <button type="button" class="link-btn small" data-action="fix-add" data-i="${i}">${L(`＋ 加一組`, `＋ Add a set`)}</button></div>`;
  }).join('');
}
function readFix() { // 畫面上的字 → 草稿
  for (const el of $$('#fx-list [data-fx]')) {
    const x = fixDraft.items[+el.dataset.i].sets[+el.dataset.s], t = el.dataset.k == null ? x : x.d[+el.dataset.k];
    const v = el.value.trim() === '' ? null : parseNum(el.value);
    t[el.dataset.fx] = el.dataset.fx === 'r' ? (v == null ? null : Math.round(v)) : v == null && el.value.trim() === '' && isBw(fixDraft.items[+el.dataset.i].exId) ? 0 : v;
  }
}
function saveFix() {
  readFix();
  const say = (t, sel) => { $('#fx-msg').textContent = t; const el = sel && $(sel); if (el) el.focus(); };
  const s = state.sessions.find((x) => x.id === fixDraft.id);
  if (!s) { closeModal(); return; }
  const date = $('#fx-date').value, min = parseNum($('#fx-min').value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > ymd(Date.now())) { say(L('日期選今天或以前的', 'Pick today or an earlier date'), '#fx-date'); return; }
  if (!(min >= 1 && min <= 600)) { say(L('分鐘數看起來不太對', 'Those minutes don\'t look right'), '#fx-min'); return; }
  for (const [i, it] of fixDraft.items.entries()) for (const [k, x] of it.sets.entries()) for (const [m, y] of [[null, x], ...(x.d || []).entries()]) {
    const at = (f) => `#fx-list [data-fx="${f}"][data-i="${i}"][data-s="${k}"]${m == null ? ':not([data-k])' : `[data-k="${m}"]`}`;
    const name = exById(it.exId).name;
    if (y.w == null || y.w > 1000) { say(L(`「${name}」第 ${k + 1} 組的重量看起來不太對`, `Check the weight of ${name}, set ${k + 1}`), at('w')); return; }
    if (!(y.r >= 1 && y.r <= 100)) { say(L(`「${name}」第 ${k + 1} 組的次數看起來不太對`, `Check the reps of ${name}, set ${k + 1}`), at('r')); return; }
  }
  const items = fixDraft.items.filter((it) => it.sets.length);
  if (!items.length) { say(L('全部的組都刪掉了。整筆不要的話，按「取消」再按「刪除」', 'All sets are gone. To remove the whole workout, tap Cancel, then Delete')); return; }
  if (date !== ymd(s.startedAt)) { // 換日期：同一個時間點，搬到那一天（不會變成未來）
    const [y, m, d] = date.split('-').map(Number), t = new Date(s.startedAt);
    s.startedAt = Math.min(new Date(y, m - 1, d, t.getHours(), t.getMinutes(), t.getSeconds()).getTime(), Date.now() - min * 60000);
  }
  if (min !== minutes(s.endedAt - s.startedAt) || s.endedAt < s.startedAt) s.endedAt = s.startedAt + min * 60000;
  s.items = items;
  state.sessions.sort((x, y) => x.startedAt - y.startedAt);
  saveState();
  if (window.cloud) window.cloud.changed(true);
  closeModal();
  render();
  const row = $(`details.session[data-id="${s.id}"]`);
  if (row) row.open = true;
  toast(L('改好了', 'Saved'));
}

function updateSessionHead() {
  const bar = $('#topbar-progress > div');
  if (!state.active) { document.body.classList.remove('in-session'); return; }
  document.body.classList.add('in-session');
  if (doneSets(state.active)) $('#si-cancel')?.remove();
  const { done, planned } = activeCounts();
  if (bar) bar.style.width = `${Math.min(100, (done / planned) * 100)}%`;
  const say = $('#session-say');
  if (say) {
    const [who, line] = sessionSay();
    $('img', say).src = `mascots/${who}-avatar.png`;
    $('span', say).textContent = line;
  }
}

function tickClock() {
  const sub = $('#topbar-sub');
  if (state.active && state.active.backfill) {
    const { done, planned } = activeCounts();
    sub.textContent = tab === 'train' ? `${L(`補記 ${md(state.active.startedAt)} · ${done}/${planned} 組`, `Logging ${md(state.active.startedAt)} · ${done}/${planned} sets`)}` : `${L(`補記 ${md(state.active.startedAt)} 中`, `Logging ${md(state.active.startedAt)}`)}`;
    sub.classList.remove('over');
  } else if (state.active) {
    const sec = (Date.now() - state.active.startedAt) / 1000;
    const { done, planned } = activeCounts();
    sub.textContent = tab === 'train' ? `${L(`${clock(sec)} · ${done}/${planned} 組`, `${clock(sec)} · ${done}/${planned} sets`)}` : `${L(`訓練中 ${clock(sec)}`, `Training ${clock(sec)}`)}`;
    sub.classList.remove('over');
  } else {
    sub.textContent = '';
  }
  tickRest();
}

function confettiHtml() {
  if (reducedMotion()) return '';
  const bits = Array.from({ length: 28 }, (_, i) => {
    const x = Math.round(Math.random() * 100);
    const delay = (Math.random() * 0.4).toFixed(2);
    const rot = Math.round(Math.random() * 360);
    return `<i class="dc-${i % DAY_COLORS}" style="left:${x}%;animation-delay:${delay}s;transform:rotate(${rot}deg)"></i>`;
  }).join('');
  return `<div class="confetti" aria-hidden="true">${bits}</div>`;
}

function showSummary(session, prs, hits = []) {
  const d = sessionDay(session);
  const hitHtml = hits.length ? `<div class="pr-banner lift-hit">${L(`🎯 達成重量目標！`, `🎯 Lift goal reached!`)}<br>${hits.map((g) => `<b>${esc(g.name)}</b> ${fmtW(g.target)} ${g.u}`).join('<br>')}</div>` : '';
  const prHtml = prs.length
    ? `<div class="pr-banner">${L(`🏆 新紀錄！`, `🏆 New record!`)}<br>${prs.map((p) => `<b>${esc(exById(p.exId).name)}</b> ${fmtW(p.prev)} → ${fmtW(p.w)} ${exUnit(p.exId)}`).join('<br>')}</div>`
    : '';
  openModal(`
    ${confettiHtml()}
    <div class="sum-head">
      <div class="sum-emoji">🎉</div>
      <div class="mascot mascot-duo" aria-hidden="true"><img src="mascots/lulu.png" alt=""><img src="mascots/mimi.png" alt=""></div>
      <h2>${L(`練完了！`, `Done!`)}</h2>
      <p class="muted">${L(`${esc(d.name)} · ${md(session.startedAt)} 週${WEEKDAY[new Date(session.startedAt).getDay()]}`, `${esc(d.name)} · ${md(session.startedAt)} ${WEEKDAY[new Date(session.startedAt).getDay()]}`)}</p>
    </div>
    <div class="summary-grid">
      <div><div class="v">${minutes(session.endedAt - session.startedAt)}</div><div class="k">${L(`分鐘`, `min`)}</div></div>
      <div><div class="v">${sessionSetCount(session)}</div><div class="k">${L(`組`, `sets`)}</div></div>
      <div><div class="v">${fmtVolume(sessionVolume(session))}</div><div class="k">${L(`訓練量 ${volUnit(session)}`, `Volume ${volUnit(session)}`)}</div></div>
    </div>
    ${hitHtml}
    ${prHtml}
    <p class="small muted" style="margin-top:18px;text-align:center">${L(`感覺如何？`, `How did it feel?`)}</p>
    <div class="mood">${MOODS.map((m, i) => `<button type="button" data-action="mood" data-id="${session.id}" data-v="${i}">${m}</button>`).join('')}</div>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="train-share" data-v="d:${ymd(session.startedAt)}">${L(`分享成果`, `Share results`)}</button>
      <button type="button" class="btn btn-primary" data-action="close-modal" style="flex:1.4">${L(`好`, `OK`)}</button>
    </div>`);
}

/* =========================================================
 * 畫面：紀錄
 * ========================================================= */
function renderHistory() {
  const sessions = state.sessions;
  const acts = state.activities || [];
  if (!sessions.length && !acts.length) {
    return `<div class="empty"><b>${L(`還沒有紀錄`, `No records yet`)}</b>${L(`練完第一次之後，紀錄會出現在這裡`, `Your records show up here after your first workout`)}</div>`;
  }

  const days = prog().days;
  if (histDay !== 'all' && histDay !== 'act' && !days.some((d) => d.id === histDay)) histDay = 'all';
  // 重訓和其他運動混在一起，依時間排（新到舊）；其他運動用那天中午當時間
  const entries = [
    ...sessions.filter((s) => histDay === 'all' || (s.dayId === histDay && ofProg(s))).map((s) => ({ t: s.startedAt, s })),
    ...(histDay === 'all' || histDay === 'act' ? acts.map((a) => ({ t: dateFromKey(a.date).getTime(), a })) : []),
  ].sort((x, y) => y.t - x.t);
  const shown = entries;
  // 依月份分組（新到舊）
  const months = [];
  for (const e of shown) {
    const dt = new Date(e.t);
    const key = dt.getFullYear() * 12 + dt.getMonth();
    if (!months.length || months[months.length - 1].key !== key) months.push({ key, y: dt.getFullYear(), m: dt.getMonth() + 1, list: [] });
    months[months.length - 1].list.push(e);
  }
  const thisYear = new Date().getFullYear();
  const monthHtml = months.slice(0, histMonths).map((g) => {
    const ss = g.list.filter((e) => e.s).map((e) => e.s);
    const as = g.list.filter((e) => e.a).map((e) => e.a);
    const mins = ss.length ? ss.reduce((n, s) => n + (s.endedAt - s.startedAt), 0) / ss.length : 0;
    const parts = [
      ss.length ? L(`重訓 ${ss.length} 次 · 平均 ${minutes(mins)} 分`, `${ss.length} workouts · avg ${minutes(mins)} min`) : '',
      as.length && !ss.length ? `${L(`其他運動 ${as.length} 次 · ${as.reduce((n, a) => n + a.min, 0)} 分`, `Other activities: ${as.length}× · ${as.reduce((n, a) => n + a.min, 0)} min`)}` : '',
    ].filter(Boolean).join('<br>');
    return `
      <div class="h-month">
        <div class="h-mhead"><b>${g.y !== thisYear ? `${L(`${g.y} 年`, `${g.y} `)} ` : ''}${L(`${g.m} 月`, `${MONTHS_EN[g.m - 1]}`)}</b><span>${parts}</span></div>
        <div class="h-list">${g.list.map((e) => (e.s ? sessionDetailHtml(e.s) : activityRowHtml(e.a))).join('')}</div>
      </div>`;
  }).join('');
  const restMonths = months.slice(histMonths);
  const restCount = restMonths.reduce((n, g) => n + g.list.length, 0);
  const more = restCount
    ? `<button type="button" class="btn btn-ghost btn-block h-more" data-action="hist-more">${L(`顯示更早的紀錄（還有 ${restCount} 筆）`, `Show earlier records (${restCount} more)`)}</button>`
    : '';
  const filter = days.length > 1 || acts.length ? `
    <div class="chips h-filter">
      <button type="button" class="pick ${histDay === 'all' ? 'active' : ''}" data-action="hist-day" data-v="all">${L(`全部`, `All`)}</button>
      ${days.map((d) => `<button type="button" class="pick ${dayCls(d)} ${histDay === d.id ? 'active' : ''}" data-action="hist-day" data-v="${esc(d.id)}">${esc(d.name)}</button>`).join('')}
      ${acts.length ? `<button type="button" class="pick pick-act ${histDay === 'act' ? 'active' : ''}" data-action="hist-day" data-v="act">${L(`其他運動`, `Other activities`)}</button>` : ''}
    </div>` : '';
  const list = (shown.length ? monthHtml + more : `<div class="empty small">${histDay === 'act' ? L('還沒有其他運動的紀錄', 'No other activities yet') : L('這個課表還沒有紀錄', 'Nothing logged for this program day yet')}</div>`);

  return `
    <div class="h-top">
      <div class="h-week"><div><span>${L(`本週訓練`, `This week`)}</span><b class="num">${weekDone()}</b><button type="button" class="h-goal" data-action="goal-open" aria-label="${L(`每週目標 ${perWeek()} 次，點一下修改`, `Weekly goal ${perWeek()}. Tap to change`)}">/ ${perWeek()}${L(` 次`, ``)}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg></button></div>${weekStreak() >= 2 ? `<em>${L(`🔥 已連續 ${weekStreak()} 週達標`, `🔥 ${weekStreak()}-week streak`)}</em>` : ''}</div>
      <button type="button" class="btn btn-ghost share-open" data-action="train-share">${L(`分享訓練成果`, `Share results`)}</button>
    </div>
    <div class="section-title">${L(`最近 12 週`, `Last 12 weeks`)}</div>
    <div class="card">${heatHtml()}</div>
    <div class="section-title">${L(`每次紀錄`, `Every workout`)}</div>
    ${filter}
    ${list}`;
}

// 最近 12 週的訓練日曆：一直欄是一週（左舊右新），一橫列是星期幾；上面標月份，左邊標星期
function heatHtml() {
  const colored = prog().days.length <= HEAT_COLOR_MAX;
  const byDate = new Map();
  for (const s of state.sessions) if (!byDate.has(ymd(s.startedAt))) byDate.set(ymd(s.startedAt), s);
  const actDays = new Map();
  for (const a of state.activities || []) if (!actDays.has(a.date)) actDays.set(a.date, a);
  const start = startOfWeek(Date.now());
  start.setDate(start.getDate() - 7 * 11);
  const today = ymd(Date.now());
  const now = new Date();
  // 本週那一欄：底色帶 + 下方「本週」字樣（放最前面，才會在格子後面）
  const out = [L('<span class="heat-now" aria-hidden="true"></span><span class="heat-now-label">本週</span>', '<span class="heat-now" aria-hidden="true"></span><span class="heat-now-label">Now</span>')];
  // 星期標示（第 1 欄）
  [L('一', 'M'), L('二', 'T'), L('三', 'W'), L('四', 'T'), L('五', 'F'), L('六', 'S'), L('日', 'S')].forEach((w, r) => out.push(`<span class="heat-wd" style="grid-row:${r + 2}">${w}</span>`));
  // 月份標示：這一週裡有某月 1 號就標那個月；第一欄標起始月份（下週馬上換月就不標，避免擠在一起）
  let lastMonth = -1;
  for (let w = 0; w < 12; w++) {
    const d0 = new Date(start); d0.setDate(start.getDate() + 7 * w);
    let m = -1;
    for (let k = 0; k < 7; k++) {
      const d = new Date(d0); d.setDate(d0.getDate() + k);
      if (d > now) break; // 還沒到的日子不算
      if (d.getDate() === 1) { m = d.getMonth(); break; }
    }
    if (w === 0) {
      const next = new Date(d0); next.setDate(d0.getDate() + 7);
      const soon = [...Array(7)].some((_, k) => { const d = new Date(next); d.setDate(next.getDate() + k); return d.getDate() === 1; });
      if (m < 0 && !soon) m = d0.getMonth();
    }
    if (m >= 0 && m !== lastMonth) {
      out.push(`<span class="heat-mo" style="grid-column:${w + 2} / span 3">${L(`${m + 1}月`, `${MONTHS_EN[m]}`)}</span>`);
      lastMonth = m;
    }
  }
  for (let i = 0; i < 84; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = ymd(d);
    const s = byDate.get(key);
    const a = actDays.get(key);
    const planDay = a && a.dayId && a.programId === prog().id && isActDay(dayById(a.dayId)) ? dayById(a.dayId) : null; // 課表的其他運動日：用那天的顏色
    const cls = [s ? `on ${colored ? dayCls(sessionDay(s)) : ''}` : planDay ? `on ${colored ? dayCls(planDay) : ''}` : a ? 'on act' : '', s && a ? 'plus' : '', d > now ? 'future' : '', key === today ? 'today' : ''].join(' ');
    const label = `${L(`${d.getMonth() + 1}/${d.getDate()} 週${WEEKDAY[d.getDay()]}${s ? ' ' + sessionDay(s).name : ''}${a ? ' ' + actName(a) : ''}`, `${d.getMonth() + 1}/${d.getDate()} ${WEEKDAY[d.getDay()]}${s ? ' ' + sessionDay(s).name : ''}${a ? ' ' + actName(a) : ''}`)}`;
    out.push(`<i class="${cls}" style="grid-column:${Math.floor(i / 7) + 2};grid-row:${(i % 7) + 2}" title="${esc(label)}"></i>`);
  }
  const legend = colored
    ? prog().days.map((d) => `<span class="${dayCls(d)}">${esc(d.name)}</span>`).join('')
    : L('<span>有訓練</span>', '<span>Trained</span>');
  const actLegend = (state.activities || []).length ? L('<span class="act">其他運動</span>', '<span class="act">Other activity</span>') : '';
  return `<div class="heat" role="img" aria-label="${L(`最近 12 週訓練日曆`, `Training calendar, last 12 weeks`)}">${out.join('')}</div>
    <div class="heat-legend">${legend}${actLegend}<span class="heat-today">${L(`今天`, `Today`)}</span></div>`;
}

function sessionDetailHtml(s) {
  const d = sessionDay(s);
  const dt = new Date(s.startedAt);
  const exRows = s.items.map((it) => {
    const sets = it.sets.map((x) => setText(x, (w) => convert(w, itUnit(s, it), exUnit(it.exId)))).join(L('、', ', '));
    return `<div class="s-ex"><b>${esc(exById(it.exId).name)}${it.ss ? L(' <small class="muted">超級組</small>', ' <small class="muted">superset</small>') : ''}</b><span>${sets}<small class="muted">${unitOf(it.sets, exUnit(it.exId))}</small></span></div>`;
  }).join('');
  return `
    <details class="card session ${dayCls(d)}" data-id="${esc(s.id)}">
      <summary>
        <div class="s-date">${dt.getDate()}<small>${L(`週${WEEKDAY[dt.getDay()]}`, `${WEEKDAY[dt.getDay()]}`)}</small></div>
        <div class="s-name"><span class="chip">${esc(d.name)}</span>${s.mood != null ? `<span aria-label="${L(`心情`, `Mood`)}">${MOODS[s.mood]}</span>` : ''}</div>
        <div class="s-meta">${L(`${minutes(s.endedAt - s.startedAt)} 分 · ${sessionSetCount(s)} 組`, `${minutes(s.endedAt - s.startedAt)} min · ${sessionSetCount(s)} sets`)}</div>
        <svg class="s-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </summary>
      <div class="s-body">
        ${exRows}
        ${s.note ? `<div class="s-note">${esc(s.note)}</div>` : ''}
        <div class="row small muted" style="margin-top:8px">
          <span>${L(`訓練量 ${fmtVolume(sessionVolume(s))} ${volUnit(s)}`, `Volume ${fmtVolume(sessionVolume(s))} ${volUnit(s)}`)}</span>
          <span class="spacer"></span>
          <button type="button" class="link-btn" data-action="train-share" data-v="d:${ymd(s.startedAt)}">${L(`分享`, `Share`)}</button>
          <button type="button" class="link-btn" data-action="fix-session" data-id="${esc(s.id)}">${L(`修改`, `Edit`)}</button>
          <button type="button" class="link-btn" style="color:var(--danger)" data-action="delete-session" data-id="${s.id}">${L(`刪除`, `Delete`)}</button>
        </div>
      </div>
    </details>`;
}

/* =========================================================
 * 畫面：進度
 * ========================================================= */
function progressPoints(exId) {
  const pts = [];
  for (const s of state.sessions) {
    const sets = setsIn(s, exId).map((x) => ({ ...x, w: x.w ?? 0, ...(x.d ? { d: x.d.map((d) => ({ ...d, w: d.w ?? 0 })) } : {}) }));
    if (!sets.length) continue;
    const top = sets.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.r > a.r) ? b : a));
    const b = bodyLoad(exId, s.startedAt, exUnit(exId));
    const vol = sets.reduce((n, x) => n + (x.w + b) * x.r + (x.d || []).reduce((m, d) => m + (d.w + b) * d.r, 0), 0);
    pts.push({ t: s.startedAt, top, vol: Math.round(vol * 10) / 10, sets }); // 體重有小數：不取整的話，一樣的量會差 0.0000000000001
  }
  return pts;
}

/* ---------- 跟上次比：進步了沒 ---------- */
// 比較用：沒填的重量、次數當 0；那次沒練這個動作回傳 null。引體這類另外帶 b（沒記過體重是 0）：
// 兩次都用最近的體重比，不然光是變胖就算進步、變瘦就算退步（訓練量才用那天的體重）
function exSetsIn(s, exId) {
  const sets = setsIn(s, exId);
  if (!sets.length) return null;
  const b = countsBody(exId) ? { b: bodyLoad(exId, Date.now(), exUnit(exId)) } : {};
  return sets.map((x) => ({ w: x.w || 0, r: x.r || 0, ...b }));
}
const topSet = (sets) => sets.reduce((m, x) => (x.w > m.w + 1e-9 || (Math.abs(x.w - m.w) < 1e-9 && x.r > m.r) ? x : m));
const setsVol = (sets, body) => sets.reduce((n, x) => n + (x.w + ((body && x.b) || 0)) * x.r, 0);
// 引體這類最強的一組：（體重＋加重）和次數一起看（估計只做一下能舉多重），加重少一點但多做幾下才比得出來
const bodyPower = (x) => (x.w + x.b) * (1 + x.r / 30);
const bestBody = (sets) => sets.reduce((m, x) => (bodyPower(x) > bodyPower(m) ? x : m));
// now / prev：兩次的每一組。回傳 kind：w 變重、r 同重量多做幾下、v 總量變多、same、down、new
// body = false：完全不看體重（要分享出去的用這個）
function compareSets(now, prev, body = true) {
  const T = topSet(now);
  if (!prev) return { kind: 'new', top: T };
  const P = topSet(prev);
  if (body && T.b && P.b && T.w < P.w - 1e-9) { // 引體這類加重變少：看有沒有用次數補回來
    const A = bestBody(now), B = bestBody(prev), g = bodyPower(A) / bodyPower(B);
    return g > 1.01 && A.r > B.r ? { kind: 'r', top: A, prevTop: B } : { kind: g < 0.99 ? 'down' : 'same', top: T, prevTop: P };
  }
  const vol = setsVol(now, body), prevVol = setsVol(prev, body);
  const kind = T.w > P.w + 1e-9 ? 'w'
    : Math.abs(T.w - P.w) < 1e-9 && T.r > P.r ? 'r'
      : T.w >= P.w - 1e-9 && vol > prevVol * 1.04 ? 'v'
        : T.w < P.w - 1e-9 || (Math.abs(T.w - P.w) < 1e-9 && T.r < P.r) ? 'down' : 'same';
  return { kind, top: T, prevTop: P, vol, prevVol, body: !!(body && T.b) };
}
const UP_KINDS = ['w', 'r', 'v'];
// 這一次（s）的這個動作，跟上一次練它比。分享圖和分享文字用的，所以不看體重
function exChange(s, exId) {
  const now = exSetsIn(s, exId);
  if (!now) return null;
  let prev = null;
  for (const x of state.sessions) if (x.startedAt < s.startedAt && (!prev || x.startedAt > prev.startedAt) && exSetsIn(x, exId)) prev = x;
  return { id: exId, u: exUnit(exId), prevAt: prev && prev.startedAt, ...compareSets(now, prev && exSetsIn(prev, exId), false) };
}
// 進步了多少（短字）：+2.5 kg、+2 下、總量 +8%
function gainText(c) {
  if (c.kind === 'w') return `+${fmtW(Math.round((c.top.w - c.prevTop.w) * 100) / 100)} ${c.u}`;
  if (c.kind === 'r') return `${L(`+${c.top.r - c.prevTop.r} 下`, `+${c.top.r - c.prevTop.r} reps`)}`;
  if (c.kind === 'v') return `${L(`總量 +${Math.round((c.vol / c.prevVol - 1) * 100)}%`, `Volume +${Math.round((c.vol / c.prevVol - 1) * 100)}%`)}`;
  return '';
}
// 從多少到多少
function fromToText(c) {
  const t = (x) => (x.w ? `${fmtW(x.w)}${c.u === 'kg' || c.u === 'lb' ? '' : ''} × ${x.r}` : `${L(`${x.r} 下`, `${x.r} reps`)}`);
  if (c.kind === 'w') return c.top.w && c.prevTop.w ? `${fmtW(c.prevTop.w)} → ${fmtW(c.top.w)} ${c.u}` : `${t(c.prevTop)} → ${t(c.top)}`;
  if (c.kind === 'r' && Math.abs(c.top.w - c.prevTop.w) > 1e-9) return [c.prevTop, c.top].map((x) => `${x.w ? `${fmtW(x.w)} ${c.u}` : wText(0)} × ${x.r}`).join(' → ');
  if (c.kind === 'r') return c.top.w ? `${L(`${fmtW(c.top.w)} ${c.u}：${c.prevTop.r} → ${c.top.r} 下`, `${fmtW(c.top.w)} ${c.u}: ${c.prevTop.r} → ${c.top.r} reps`)}` : `${L(`${c.prevTop.r} → ${c.top.r} 下`, `${c.prevTop.r} → ${c.top.r} reps`)}`;
  if (c.kind === 'v' && c.body) return c.top.w === c.prevTop.w && c.top.r === c.prevTop.r ? L('最好的一組一樣，其他組做更多', 'Same best set, more in the others') : L('每組加起來做得更多', 'More work across all sets'); // 不寫公斤：圖上是用那天的體重算，數字會差一點
  if (c.kind === 'v') return `${fmtVolume(c.prevVol)} → ${fmtVolume(c.vol)} ${c.u}`;
  return c.top.w ? `${fmtW(c.top.w)} ${c.u} × ${c.top.r}` : `${L(`${c.top.r} 下`, `${c.top.r} reps`)}`;
}

/* ---------- 動作進度 → 總覽 ---------- */
const OV = '總覽';
function overviewData(now = Date.now()) {
  const mon = startOfWeek(now).getTime(), lastMon = addDays(mon, -7).getTime();
  const all = state.sessions.filter((s) => s.items.length);
  const week = all.filter((s) => s.startedAt >= mon);
  const lastWeek = all.filter((s) => s.startedAt >= lastMon && s.startedAt < mon);
  const sum = (ss) => ({ n: ss.length, sets: ss.reduce((n, s) => n + sessionSetCount(s), 0), vol: ss.reduce((n, s) => n + sessionVolume(s, state.unit), 0) });
  // 本週練過的每個動作：本週最好的一次 vs 本週以前最後一次
  const ids = [...new Set(week.flatMap((s) => s.items.filter((it) => it.sets.length).map((it) => it.exId)))];
  const before = all.filter((s) => s.startedAt < mon);
  const prs = new Set(periodPrs(week, mon).map((p) => p.id));
  const changes = ids.map((id) => {
    let prev = null;
    for (const s of before) if (exSetsIn(s, id) && (!prev || s.startedAt > prev.startedAt)) prev = s;
    const p = prev && exSetsIn(prev, id), rank = ['new', 'down', 'same', 'v', 'r', 'w'];
    // 一次一次比，不能把一週的組數加起來：一週練兩次的話，總量永遠比上次多
    const best = week.map((s) => exSetsIn(s, id)).filter(Boolean).map((x) => compareSets(x, p))
      .reduce((a, c) => (rank.indexOf(c.kind) > rank.indexOf(a.kind) || (c.kind === a.kind && (c.kind === 'v' ? c.vol > a.vol : topSet([a.top, c.top]) === c.top)) ? c : a));
    return { id, u: exUnit(id), pr: prs.has(id), ...best };
  });
  const order = { w: 0, r: 1, v: 2 };
  const up = changes.filter((c) => UP_KINDS.includes(c.kind)).sort((a, b) => order[a.kind] - order[b.kind]);
  const down = changes.filter((c) => c.kind === 'down');
  // 每個動作最近幾次
  const hist = (id) => all.filter((s) => exSetsIn(s, id)).sort((a, b) => a.startedAt - b.startedAt);
  const planIds = [...new Set(prog().days.flatMap((d) => d.items.map(([id]) => id)))];
  const stuck = [], idle = [], upIds = new Set(up.map((c) => c.id)); // 剛列在變強的，不能又說卡關
  for (const id of planIds) {
    const h = hist(id);
    if (!h.length) continue;
    const last = h[h.length - 1];
    // 卡關：最近 4 次最重那組都沒變重、也沒多做
    if (h.length >= 4 && !upIds.has(id)) {
      const four = h.slice(-4).map((s) => exSetsIn(s, id)), tops = four.map(topSet);
      const power = four.map((x) => (x[0].b ? bodyPower(bestBody(x)) : 0)); // 引體這類：加重少一點但多做很多下，不算卡關
      if (power.every((v) => v <= power[0] * 1.01) && tops.every((t) => t.w <= tops[0].w + 1e-9 && (t.w < tops[0].w - 1e-9 || t.r <= tops[0].r))) stuck.push({ id, u: exUnit(id), top: tops[3], n: 4 });
    }
    const days = Math.floor((now - last.startedAt) / 864e5);
    if (days >= 14) idle.push({ id, days });
  }
  // 近 4 週各肌群進步：每個動作拿這 4 週第一次和最近一次最重那組比，同一個肌群的取平均。
  // 引體這類比（體重＋加重）和次數；沒記過體重就不列，只比加重的話 5 → 10 kg 會變成 +100%
  const from4 = addDays(mon, -21).getTime();
  const byG = {};
  for (const id of planIds.concat(ids).filter((v, i, a) => a.indexOf(v) === i)) {
    const h = hist(id).filter((s) => s.startedAt >= from4);
    if (h.length < 2) continue;
    const A = exSetsIn(h[0], id), B = exSetsIn(h[h.length - 1], id), a = topSet(A), b = topSet(B);
    if (a.b != null) {
      if (!a.b) continue;
      // 方向跟「變強／退步」一致：變強不會是負的，退步不會是正的
      const k = compareSets(B, A).kind, pct = (bodyPower(bestBody(B)) / bodyPower(bestBody(A)) - 1) * 100;
      (byG[exById(id).group] ||= []).push({ id, up: k === 'w' || k === 'r', pct: UP_KINDS.includes(k) ? Math.max(0, pct) : k === 'down' ? Math.min(0, pct) : 0 });
    } else if (a.w && b.w) (byG[exById(id).group] ||= []).push({ id, up: b.w > a.w || (b.w === a.w && b.r > a.r), pct: (b.w / a.w - 1) * 100 });
  }
  const gain4 = GROUPS.filter((g) => byG[g]).map((g) => {
    const l = byG[g].sort((a, b) => b.pct - a.pct);
    return { g, n: l.length, up: l.filter((x) => x.up).length, pct: l.reduce((n, x) => n + x.pct, 0) / l.length, best: l[0] };
  }).sort((a, b) => b.pct - a.pct);
  // 肌群：本週組數 vs 前 4 週平均
  const grp = (ss) => { const g = {}; for (const s of ss) for (const it of s.items) { const k = exById(it.exId).group; g[k] = (g[k] || 0) + it.sets.length; } return g; };
  const gw = grp(week), g4 = grp(all.filter((s) => s.startedAt >= addDays(mon, -28).getTime() && s.startedAt < mon));
  const g4n = Math.max(1, Math.min(4, Math.round((mon - startOfWeek(Math.min(+mon, ...all.map((s) => s.startedAt)))) / WEEK))); // 剛開始練的人不用除以 4
  const groups = GROUPS.filter((g) => gw[g] || g4[g]).map((g) => ({ g, now: gw[g] || 0, avg: (g4[g] || 0) / g4n }));
  // 本月：破紀錄的動作數、訓練量（跟上個月同一段日子比，月中才不會永遠輸給整個上月）
  const d0 = new Date(now), m0 = new Date(d0.getFullYear(), d0.getMonth(), 1).getTime(), pm0 = new Date(d0.getFullYear(), d0.getMonth() - 1, 1).getTime();
  const inMonth = all.filter((s) => s.startedAt >= m0);
  const vol = (ss) => ss.reduce((n, s) => n + sessionVolume(s, state.unit), 0);
  const month = { n: inMonth.length, prs: periodPrs(inMonth, m0).length, vol: vol(inMonth), lastVol: vol(all.filter((s) => s.startedAt >= pm0 && s.startedAt < Math.min(m0, pm0 + (now - m0)))) };
  return { month, week: sum(week), lastWeek: sum(lastWeek), up, down, stuck, idle, gain4, groups, goal: perWeek(), acts: (state.activities || []).filter((a) => a.date >= ymd(mon)).length };
}

function exOverviewHtml() { // 不能叫 overviewHtml：diet.js 的飲食體重頁已經用了（共用全域）
  const O = overviewData();
  const exBtn = (id, right, sub = '') => `
    <button type="button" class="an-ex" data-action="pick-ex" data-id="${esc(id)}">
      <span class="an-ex-name">${esc(exById(id).name)}${sub ? `<small>${sub}</small>` : ''}</span>
      <span class="an-ex-w num">${right}</span><span class="chev" aria-hidden="true">›</span>
    </button>`;
  const W = O.week, M = O.month;
  const mPct = M.lastVol ? Math.round((M.vol / M.lastVol - 1) * 100) : null;
  const mDelta = mPct == null ? '' : `<small class="${mPct > 0 ? 'ov-up' : mPct < 0 ? 'ov-down' : 'muted'}">${L(`比上月同期 ${mPct > 0 ? '+' : mPct < 0 ? '−' : ''}${Math.abs(mPct)}%`, `${mPct > 0 ? '+' : mPct < 0 ? '−' : ''}${Math.abs(mPct)}% vs ${MONTHS_EN[(new Date().getMonth() + 11) % 12]}`)}</small>`;
  const head = `
    ${liftCardHtml()}
    <div class="an-stats ov-stats">
      <div class="stat" data-ov="prs"><div class="v num">${M.prs}<small> ${L(`個`, ``)}</small></div><div class="k">${L(`本月破紀錄`, `PRs this month`)}</div></div>
      <div class="stat" data-ov="up"><div class="v num">${O.up.length}<small> ${L(`個動作`, ``)}</small></div><div class="k">${L(`本週變強`, `Stronger this week`)}</div></div>
      <div class="stat" data-ov="vol"><div class="v num">${fmtVolume(M.vol)}<small> ${state.unit}</small></div><div class="k">${L(`本月訓練量`, `Month volume`)} ${mDelta}</div></div>
    </div>`;
  const up = O.up.length ? `
    <div class="section-title">${L(`本週變強的動作`, `Got stronger this week`)}</div>
    <div class="card list-card an-exs ov-up-list">${(() => {
      const row = (c) => exBtn(c.id, `<b>${gainText(c)}</b>`, `${c.pr ? L('🏆 新紀錄 · ', '🏆 New record · ') : ''}${fromToText(c)}`);
      return O.up.slice(0, 6).map(row).join('') + (O.up.length > 6 ? `<details class="ov-more"><summary>${L(`還有 ${O.up.length - 6} 個`, `${O.up.length - 6} more`)}</summary>${O.up.slice(6).map(row).join('')}</details>` : '');
    })()}</div>`
    : W.n ? L('<div class="card empty ov-empty"><b>本週還沒有變強的動作</b>上次全組做滿的，這次試著加一點重量</div>', '<div class="card empty ov-empty"><b>Nothing got stronger this week yet</b>If you hit every set last time, try adding a little weight</div>') : '';
  const sec = (title, sub, list) => (list.length ? `<div class="section-title">${title}${sub ? ` <small class="an-sub">${sub}</small>` : ''}</div><div class="card list-card an-exs">${list.join('')}</div>` : '');
  // 刻度：挑一個好讀的間隔（1、2、5、10…），分成 3～6 格
  const gtop = Math.max(1, ...O.groups.map((x) => Math.max(x.now, x.avg)));
  const gstep = [1, 2, 5, 10, 20, 50, 100].find((v) => gtop / v <= 6) || 200;
  const gn = Math.max(2, Math.ceil(gtop / gstep)), gmax = gn * gstep;
  const avgText = (v) => fmtW(Math.round(v * 10) / 10);
  const groups = O.groups.length ? `
    <div class="section-title">${L(`各肌群本週組數`, `Sets this week by muscle group`)}</div>
    <div class="card ov-groups" style="--n:${gn}">${O.groups.map((x) => `
      <button type="button" class="ov-g" data-action="pick-grp" data-v="${esc(x.g)}" aria-label="${esc(groupName(x.g))}${L(`：本週 ${x.now} 組，前 4 週平均 ${avgText(x.avg)} 組`, `: ${x.now} sets this week, ${avgText(x.avg)} on average over the previous 4 weeks`)}">
        <span>${esc(groupName(x.g))}</span>
        <span class="ov-g-track"><i style="width:${(x.now / gmax) * 100}%"></i>${x.avg ? `<u style="left:${(x.avg / gmax) * 100}%"></u>` : ''}</span>
        <span class="ov-g-n num"><b>${x.now}</b><small>${L(`平均 ${avgText(x.avg)}`, `avg ${avgText(x.avg)}`)}</small></span>
      </button>`).join('')}
      <div class="ov-g ov-g-axis" aria-hidden="true"><span></span><span class="ov-g-ticks num">${Array.from({ length: gn + 1 }, (_, k) => `<em style="left:${(k / gn) * 100}%">${k * gstep}</em>`).join('')}</span><span class="ov-g-n"><small>${L(`組`, `sets`)}</small></span></div>
      <div class="an-legend ov-g-legend"><span class="l-bar">${L(`本週`, `This week`)}</span><span class="l-plan">${L(`前 4 週平均`, `Previous 4-week average`)}</span></div>
    </div>` : '';
  const pctText = (v) => (Math.abs(v) < 0.5 ? L('持平', 'No change') : `${v > 0 ? '+' : '−'}${Math.round(Math.abs(v))}%`);
  const gain = sec(L('近 4 週各肌群進步', 'Progress by muscle group, last 4 weeks'), '', O.gain4.map((x) => `
    <button type="button" class="an-ex" data-action="pick-grp" data-v="${esc(x.g)}">
      <span class="an-ex-name">${esc(groupName(x.g))}<small>${L(`${x.n} 個動作，${x.up} 個進步`, `${x.up} of ${x.n} exercises improved`)}</small></span>
      <span class="an-ex-w num"><b class="${x.pct >= 0.5 ? 'ov-up' : x.pct <= -0.5 ? 'ov-down' : 'ov-flat'}">${pctText(x.pct)}</b></span><span class="chev" aria-hidden="true">›</span>
    </button>`));
  if (!state.sessions.some((s) => s.items.length)) return L('<div class="card empty"><b>還沒有訓練紀錄</b>練過之後，這裡會整理每週的進步</div>', '<div class="card empty"><b>No workouts yet</b>After you train, your weekly progress shows up here</div>');
  return head + up
    + gain
    + groups
    + sec(L('卡關了', 'Stuck'), L('最近 4 次沒變重，試著多做 1 下', 'No heavier in 4 workouts. Try 1 more rep'), O.stuck.slice(0, 5).map((x) => exBtn(x.id, x.top.w ? `${fmtW(x.top.w)} ${x.u} × ${x.top.r}` : L(`${x.top.r} 下`, `${x.top.r} reps`))))
    + sec(L('好一陣子沒練', 'Not trained in a while'), L('14 天以上沒練', '14+ days'), O.idle.slice(0, 5).map((x) => exBtn(x.id, `${L(`${x.days} 天`, `${x.days} days`)}`)))
    + sec(L('本週退步的', 'Went down this week'), '', O.down.map((c) => exBtn(c.id, fromToText(c))));
}

function renderProgress() {
  // 目前課表裡的動作 + 有紀錄的動作
  const inPlan = new Set(prog().days.flatMap((d) => d.items.map(([id]) => id)));
  const ids = Object.keys(prog().exercises).filter((id) => inPlan.has(id) || progressPoints(id).length);
  if (progressEx && progressEx !== AN && !ids.includes(progressEx)) progressEx = null;
  if (!ids.length) return `<div class="empty"><b>${L(`還沒有動作`, `No exercises yet`)}</b>${L(`先到「我的」→ 課表加動作`, `Add exercises under Me → Program first`)}</div>`;
  // 肌群：照 GROUPS 的順序，只列有動作的
  const groupOf = (id) => exById(id).group;
  const groups = GROUPS.filter((g) => ids.some((id) => groupOf(id) === g));
  if (!progressGroup && !progressEx) progressGroup = OV; // 預設先看總覽
  const ovTab = `<button type="button" role="tab" aria-selected="${progressGroup === OV}" class="grp grp-ov${progressGroup === OV ? ' active' : ''}" data-action="pick-grp" data-v="${OV}">${L(`${emo('📈 ')}總覽`, `${emo('📈 ')}Overview`)}</button>`;
  if (progressGroup === OV) {
    const tabsOv = groups.map((g) => `<button type="button" role="tab" aria-selected="false" class="grp" data-action="pick-grp" data-v="${esc(g)}">${esc(groupName(g))}<small class="num">${ids.filter((id) => groupOf(id) === g).length}</small></button>`).join('');
    return `<div class="grp-tabs" role="tablist" aria-label="${L(`肌群`, `Muscle groups`)}">${ovTab}${tabsOv}</div>${exOverviewHtml()}`;
  }
  if (progressEx && progressEx !== AN && progressGroup && groupOf(progressEx) !== progressGroup) progressEx = null;
  if (!progressGroup || !groups.includes(progressGroup)) {
    progressGroup = progressEx && progressEx !== AN ? groupOf(progressEx) : groupOf(ids.find((id) => progressPoints(id).length) || ids[0]);
  }
  const inGroup = ids.filter((id) => groupOf(id) === progressGroup);
  if (!progressEx) progressEx = AN; // 選了肌群，先看這個肌群的分析
  const tabs = groups.map((g) => `<button type="button" role="tab" aria-selected="${g === progressGroup}" class="grp${g === progressGroup ? ' active' : ''}" data-action="pick-grp" data-v="${esc(g)}">${esc(groupName(g))}<small class="num">${ids.filter((id) => groupOf(id) === g).length}</small></button>`).join('');
  const chips = `<button type="button" class="pick pick-an${progressEx === AN ? ' active' : ''}" data-action="pick-ex" data-id="${AN}">${L(`${emo('📊 ')}分析`, `${emo('📊 ')}Analysis`)}</button>`
    + inGroup.map((id) => `<button type="button" class="pick${id === progressEx ? ' active' : ''}${progressPoints(id).length ? '' : ' no-data'}" data-action="pick-ex" data-id="${id}">${esc(exById(id).name)}</button>`).join('');
  const head = `<div class="grp-tabs" role="tablist" aria-label="${L(`肌群`, `Muscle groups`)}">${ovTab}${tabs}</div><div class="chips chips-wrap">${chips}</div>`;
  if (progressEx === AN) return head + groupAnalysisHtml(progressGroup);
  const pts = progressPoints(progressEx);
  const unit = exUnit(progressEx);
  const bw = pts.length > 0 && pts.every((p) => p.top.w === 0); // 徒手：重量都是 0，改看最多做幾下
  const kg = countsBody(progressEx) ? bodyOn(Date.now()) : 0; // 引體這類記過體重：次數之外也能看訓練量
  const byReps = bw && !(kg && progressMetric === 'vol');
  const top = !bw && progressMetric === 'top', pUnit = byReps ? L('下', 'reps') : unit;
  const best = bestWeight(progressEx);

  let body;
  if (!pts.length) {
    body = `<div class="card empty"><b>${L(`還沒有這個動作的紀錄`, `No records for this exercise yet`)}</b>${L(`練過之後就會畫出進步曲線`, `Your progress curve appears after you train`)}</div>`;
  } else {
    const series = pts.map((p) => ({
      t: p.t,
      v: byReps ? p.top.r : top ? p.top.w : p.vol,
      tip: byReps ? `<b>${p.top.r}</b> ${L('下', 'reps')}` : top ? `<b>${fmtW(p.top.w)} ${unit}</b> × ${p.top.r}` : `<b>${fmtVolume(p.vol)}</b> ${unit}`,
      label: byReps ? String(p.top.r) : top ? `${fmtW(p.top.w)}` : fmtVolume(p.vol),
    }));
    const d0 = series[0].v, d1 = series[series.length - 1].v;
    const diff = d1 - d0;
    const deltaHtml = series.length < 2 ? '' : `<span class="pg-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲ +' : diff < 0 ? '▼ ' : L('持平 ', 'No change ')}${diff ? (byReps ? Math.round(diff) : top ? fmtW(Math.round(diff * 10) / 10) : fmtVolume(diff)) + ' ' + pUnit : ''} <small>${L(`從 ${md(series[0].t)} 起`, `since ${md(series[0].t)}`)}</small></span>`;
    const recent = [...pts].reverse().slice(0, 8).map((p) => `
      <div class="pr-row"><span>${md(p.t)}</span><span class="muted">${p.sets.map((x) => setText(x)).join(L('、', ', '))}</span></div>`).join('');

    body = `
      <div class="card">
        <div class="row pg-head">
          <div>
            <div class="small muted">${byReps ? L('每次最多做幾下', 'Most reps in a set each time') : top ? L('每次最重的一組', 'Heaviest set each time') : kg ? L('每次總訓練量（含體重）', 'Total volume each time (with bodyweight)') : L('每次總訓練量（重量 × 次數）', 'Total volume each time (weight × reps)')}</div>
            <div class="pg-now"><b class="num">${series[series.length - 1].label}</b><small>${pUnit}</small>${deltaHtml}</div>
          </div>
          <span class="spacer"></span>
          ${bw && !kg ? '' : `<div class="seg">
            <button type="button" class="${progressMetric === 'top' ? 'active' : ''}" data-action="metric" data-v="top">${bw ? L(`次數`, `Reps`) : L(`重量`, `Weight`)}</button>
            <button type="button" class="${progressMetric === 'vol' ? 'active' : ''}" data-action="metric" data-v="vol">${L(`訓練量`, `Volume`)}</button>
          </div>`}
        </div>
        ${lineChartHtml(series, { pr: true })}
        ${pts.length > 1 ? L('<div class="pg-key"><i></i>突破紀錄</div>', '<div class="pg-key"><i></i>New best</div>') : ''}
        ${!countsBody(progressEx) ? '' : `<p class="small muted" style="margin:8px 0 0">${kg ? L(`訓練量用那天的體重算，最近記的是 ${fmtW(kg)} kg`, `Volume uses your weight on that day. Latest: ${fmtW(kg)} kg`) : L('記過體重之後，訓練量會把體重算進去', 'Log your weight and it will count toward volume')}</p>`}
      </div>
      <div class="stats" style="grid-template-columns:1fr 1fr">
        <div class="stat"><div class="v">${bw ? Math.max(...pts.map((p) => p.top.r)) : best ? fmtW(best.w) : '—'}<span class="muted" style="font-size:calc(14px * var(--fs))"> ${bw ? L('下', 'reps') : unit}</span></div><div class="k">${bw ? L('最多紀錄', 'Best') : `${L(`最重紀錄`, `Best`)}${best ? `${L(`（${md(best.t)}，${best.r} 下）`, ` (${md(best.t)}, ${best.r} reps)`)}` : ''}`}</div></div>
        <div class="stat"><div class="v">${pts.length}</div><div class="k">${L(`練過次數`, `Times trained`)}</div></div>
      </div>
      <div class="section-title">${L(`最近紀錄`, `Recent records`)}</div>
      <div class="card pr-list">${recent}</div>`;
  }

  return head + body;
}

// 單一序列折線圖：2px 線、漸層底色、十字準線 + 提示框。opts.pr：突破之前最高的點加大標示
function lineChartHtml(series, opts = {}) {
  const W = 340, H = 196, PL = 34, R = 20, T = 22, B = 26;
  const vals = series.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 1e-6) { lo -= Math.max(1, lo * 0.1); hi += Math.max(1, hi * 0.1); }
  const pad = (hi - lo) * 0.18; // 上下留白，線不會貼著邊
  lo = Math.max(0, lo - pad); hi += pad;
  const step = niceStep((hi - lo) / 3);
  const yMin = Math.max(0, Math.floor(lo / step) * step);
  const yMax = Math.ceil(hi / step) * step;
  const t0 = series[0].t, t1 = series[series.length - 1].t;
  const x = (t) => (t1 === t0 ? (PL + W - R) / 2 : PL + ((t - t0) / (t1 - t0)) * (W - PL - R));
  const y = (v) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);

  const grid = [], yText = [];
  for (let v = yMin; v <= yMax + step / 2; v += step) {
    grid.push(`<line x1="${PL}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`);
    yText.push(`<text x="${PL - 7}" y="${y(v) + 4}" text-anchor="end">${step < 1 ? v.toFixed(1) : fmtVolume(v)}</text>`);
  }
  // 時間軸：最多 4 個日期，都是真的有紀錄的那天（挑離平均位置最近的；太擠的不寫）
  let xText = '';
  if (t1 === t0) xText = `<text x="${x(t0)}" y="${H - 6}" text-anchor="middle">${md(t0)}</text>`;
  else {
    const n = Math.min(4, series.length), at = [t0];
    for (let k = 1; k < n - 1; k++) {
      const want = t0 + ((t1 - t0) * k) / (n - 1);
      const t = series.reduce((m, p) => (Math.abs(p.t - want) < Math.abs(m - want) ? p.t : m), t0);
      const room = (o, need) => Math.abs(x(t) - x(o)) >= need;
      if (room(at[at.length - 1], at.length === 1 ? 50 : 40) && room(t1, 50)) at.push(t);
    }
    at.push(t1);
    xText = at.map((t, k) => `<text x="${x(t)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === at.length - 1 ? 'end' : 'middle'}">${md(t)}</text>`).join('');
  }
  const pts = series.map((p) => [x(p.t), y(p.v)]);
  const path = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
  const area = series.length > 1 ? `<path class="area" d="${path}L${pts[pts.length - 1][0]},${H - B}L${pts[0][0]},${H - B}Z" fill="url(#lc-grad)"/>` : '';
  // 突破紀錄的點（第一次之後，比之前都高）
  let best = -Infinity;
  const isPr = series.map((p, i) => { const r = opts.pr && i > 0 && p.v > best; best = Math.max(best, p.v); return r; });
  const dots = pts.map(([px, py], i) => isPr[i]
    ? `<circle class="dot pr" cx="${px}" cy="${py}" r="5.5"/>`
    : `<circle class="dot" cx="${px}" cy="${py}" r="4"/>`).join('');
  // 點不多的時候每個點都寫數字（最後一點有黑底標籤，不重複寫）；往上放不下就放下面
  const ptLabels = opts.labels && series.length <= 8 ? pts.slice(0, -1).map(([px, py], i) => `<text class="pt-label" x="${Math.max(PL + 12, px)}" y="${py - 9 < T - 8 ? py + 17 : py - 9}" text-anchor="middle">${esc(series[i].label)}</text>`).join('') : '';
  const last = pts[pts.length - 1];
  const lastLabel = esc(series[series.length - 1].label);
  const lw = lastLabel.length * 7.5 + 14;
  const lx = Math.min(W - lw / 2, Math.max(PL + lw / 2, last[0]));
  const ly = last[1] - 22 < 2 ? last[1] + 12 : last[1] - 22;

  lineChartHtml.data = { series, pts, W, H };
  return `
    <div class="chart-wrap" id="chart-wrap">
      <svg class="chart" id="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${L(`進步曲線`, `Progress curve`)}">
        <defs><linearGradient id="lc-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" class="g0"/><stop offset="1" class="g1"/></linearGradient></defs>
        <g class="grid">${grid.join('')}</g>
        <g class="axis">${yText.join('')}${xText}</g>
        ${area}
        <path class="series" d="${path}"/>
        ${dots}
        ${ptLabels}
        <g class="label-pill"><rect x="${lx - lw / 2}" y="${ly - 2}" width="${lw}" height="19" rx="9.5"/>
          <text x="${lx}" y="${ly + 12}" text-anchor="middle">${lastLabel}</text></g>
        <line class="cross" id="cross" y1="${T}" y2="${H - B}" visibility="hidden"/>
        <circle class="dot hover" id="hover-dot" r="6" visibility="hidden"/>
      </svg>
      <div class="tip" id="tip" hidden></div>
    </div>`;
}

/* =========================================================
 * 動作進度 → 分析：某個肌群最近幾週練了多少（只放數字，不給建議）
 * ========================================================= */
const WEEK = 7 * 864e5;

function groupAnalysis(g, weeks) {
  // 期間 = 最近 weeks 個日曆週（週一開始，含本週），平均才會跟長條對得起來
  const unit = state.unit;
  const w0 = startOfWeek(Date.now()).getTime();
  const weekly = Array.from({ length: weeks }, (_, k) => ({ t: w0 - (weeks - 1 - k) * WEEK, sets: 0, vol: 0 }));
  const from = weekly[0].t;
  // 平均只算過完的週：本週才過幾天，算進去永遠像沒練夠。還沒有過完的週就看本週
  const first = Math.min(Infinity, ...state.sessions.map((s) => s.startedAt));
  const past = weekly.slice(0, -1).filter((w) => w.t + WEEK > first).length;
  const avgWeeks = Math.max(1, weeks === 1 ? 1 : past), counts = (t) => !past || weeks === 1 || t < w0;
  const ex = {};
  let sets = 0, vol = 0, days = 0, avgSets = 0;
  for (const s of state.sessions) {
    if (s.startedAt < from) continue;
    let hit = false;
    for (const it of s.items) {
      if (exById(it.exId).group !== g || !it.sets.length) continue;
      hit = true;
      const e = ex[it.exId] || (ex[it.exId] = { sets: 0, vol: 0, avgSets: 0, sub: exSub(exById(it.exId)) });
      const b = bodyLoad(it.exId, s.startedAt, unit);
      const wk = weekly.find((w) => s.startedAt >= w.t && s.startedAt < w.t + WEEK);
      for (const x of it.sets) {
        const v = [x, ...(x.d || [])].reduce((n, y) => n + ((convert(y.w || 0, itUnit(s, it), unit) || 0) + b) * (y.r || 0), 0);
        sets++; vol += v; e.sets++; e.vol += v;
        if (counts(s.startedAt)) { avgSets++; e.avgSets++; }
        if (wk) { wk.sets++; wk.vol += v; }
      }
    }
    if (hit) days++;
  }
  const before = state.sessions.filter((x) => x.startedAt < from);
  const cur = state.sessions.filter((x) => x.startedAt >= from);
  const list = Object.entries(ex).map(([id, e]) => {
    const now_ = bestWeight(id, cur), old = bestWeight(id, before);
    return { id, ...e, best: now_ && now_.w, prev: old && old.w };
  }).sort((a, b) => b.sets - a.sets);
  const plan = (Object.fromEntries(weeklyGroups()))[g] || 0;
  // 細分部位：每個部位的組數、訓練量、動作；課表裡排了但沒練的部位也列出來
  const planSub = {};
  for (const d of prog().days) for (const [id, n] of d.items) {
    const e = exById(id);
    if (e.group === g) { const k = exSub(e) || '未細分'; planSub[k] = (planSub[k] || 0) + n; }
  }
  const subs = [...subNames(g), '未細分'].map((n) => {
    const mine = list.filter((e) => (e.sub || '未細分') === n);
    return { n, sets: mine.reduce((a, e) => a + e.sets, 0), avg: mine.reduce((a, e) => a + e.avgSets, 0) / avgWeeks, vol: mine.reduce((a, e) => a + e.vol, 0), ex: mine, plan: planSub[n] || 0 };
  }).filter((x) => x.n !== '未細分' || x.sets || x.plan);
  return { g, weeks, unit, sets, avg: avgSets / avgWeeks, vol, days, weekly, list, plan, subs };
}

function groupAnalysisHtml(g) {
  const A = groupAnalysis(g, anWeeks);
  const r1 = (v) => fmtW(Math.round(v * 10) / 10);
  const period = `<div class="seg an-weeks" role="group" aria-label="${L(`期間`, `Period`)}">${[1, 4, 12].map((w) => `<button type="button" class="${anWeeks === w ? 'active' : ''}" aria-pressed="${anWeeks === w}" data-action="an-weeks" data-v="${w}">${periodName(w)}</button>`).join('')}</div>`;
  if (!A.sets) return `${period}<div class="card empty"><b>${L(`${periodName(anWeeks)}還沒練到${esc(g)}`, `${periodName(anWeeks)}: no ${esc(groupName(g))} sets yet`)}</b>${L(`練過之後，這裡會整理${esc(g)}的組數和訓練量`, `After you train, sets and volume for ${esc(groupName(g))} show up here`)}</div>`;
  const one = A.weeks === 1; // 本週：數字就是這週練的，不用平均，也不畫只有一根的每週長條

  const cols = (key, fmt) => {
    const max = Math.max(1, ...A.weekly.map((w) => w[key]));
    return A.weekly.map((w, k) => {
      const last = k === A.weekly.length - 1;
      // 12 週時欄太窄：數字只標本週和最高的那週，其他點一下看
      const many = A.weekly.length > 4;
      const showV = w[key] && (!many || last || w[key] === max);
      const tip = `${L(`${md(w.t)} 那週：`, `Week of ${md(w.t)}: `)}${key === 'sets' ? `${L(`${w.sets} 組`, `${w.sets} sets`)}` : `${fmtVolume(w.vol)} ${A.unit}`}`;
      return `
      <button type="button" class="an-col${last ? ' now' : ''}" data-action="an-col" data-tip="${esc(tip)}" aria-label="${esc(tip)}">
        <b class="num">${showV ? fmt(w[key]) : ''}</b>
        <em><i style="height:${w[key] ? Math.max(3, (w[key] / max) * 100) : 0}%"></i></em>
        <span>${last ? L('本週', 'This week') : !many || k % 3 === 0 ? md(w.t) : ''}</span>
      </button>`;
    }).join('');
  };
  const rows = A.list.map((e) => `
    <button type="button" class="an-ex" data-action="pick-ex" data-id="${esc(e.id)}">
      <span class="an-ex-name">${esc(exById(e.id).name)}<small>${e.sub ? `<i class="an-tag">${esc(subName(e.sub))}</i>` : ''}<span>${L(`${e.sets} 組`, `${e.sets} sets`)}</span> · <span>${fmtVolume(e.vol)} ${A.unit}</span></small></span>
      <span class="an-ex-w num">${e.best == null ? '—' : e.prev != null && e.best !== e.prev ? `${wText(e.prev)}${e.best === 0 ? ` <small>${exUnit(e.id)}</small>` : ''} → <b>${wText(e.best)}</b>` : `<b>${wText(e.best)}</b>`} <small>${e.best === 0 ? '' : exUnit(e.id)}</small></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`).join('');

  return `
    ${period}
    <div class="an-stats">
      <div class="stat"><div class="v num">${r1(A.avg)}<small> ${L(`組`, `sets`)}</small></div><div class="k">${one ? L('本週組數', 'Sets this week') : L('每週平均', 'Weekly average')}${A.plan ? `<br><small>${L(`課表 ${A.plan} 組`, `Program ${A.plan} sets`)}</small>` : ''}</div></div>
      <div class="stat"><div class="v num">${fmtVolume(A.vol)}<small> ${A.unit}</small></div><div class="k">${L(`總訓練量`, `Total volume`)}</div></div>
      <div class="stat"><div class="v num">${A.days}<small> ${L(`次`, `×`)}</small></div><div class="k">${L(`訓練次數`, `Workouts`)}</div></div>
    </div>
    ${A.subs.length ? `<div class="section-title">${L(`各部位`, `By part`)}<small class="an-sub">${one ? L('本週組數', 'sets this week') : L('每週平均組數', 'avg sets per week')}</small></div>
    <div class="card an-parts">${(() => {
      const max = Math.max(1, ...A.subs.map((x) => Math.max(x.avg, x.plan)));
      return A.subs.map((x) => `
        <div class="an-part${x.sets ? '' : ' zero'}">
          <div class="an-part-head"><b>${esc(subName(x.n))}</b><span class="num"><b>${r1(x.avg)}</b> ${one ? L('組', 'sets') : L('組/週', 'sets/wk')}${x.plan ? ` <small>${L(`課表 ${x.plan}`, `plan ${x.plan}`)}</small>` : ''}</span></div>
          <div class="an-part-track"><i style="width:${(x.avg / max) * 100}%"></i>${x.plan ? `<u style="left:${(x.plan / max) * 100}%" title="${L(`課表每週排 ${x.plan} 組`, `${x.plan} sets a week in your program`)}"></u>` : ''}</div>
          <div class="an-part-sub">${x.sets ? x.ex.map((e) => esc(exById(e.id).name)).join(L('、', ', ')) : one ? L('本週還沒練到', 'Not trained this week') : L('這段期間沒練到', 'Not trained in this period')}</div>
        </div>`).join('');
    })()}
    <div class="an-legend"><span class="l-bar">${one ? L('本週實際練的', 'Actual this week') : L('實際每週平均', 'Actual weekly average')}</span>${A.subs.some((x) => x.plan) ? L('<span class="l-plan">課表每週排的組數</span>', '<span class="l-plan">Sets per week in your program</span>') : ''}</div>
    </div>` : ''}
    ${one ? '' : `<div class="section-title">${L(`每週組數`, `Sets per week`)}</div>
    <div class="card"><div class="an-cols${A.weeks > 4 ? ' many' : ''}">${cols('sets', (v) => v)}</div></div>
    <div class="section-title">${L(`每週訓練量（${A.unit}）`, `Volume per week (${A.unit})`)}</div>
    <div class="card"><div class="an-cols${A.weeks > 4 ? ' many' : ''}">${cols('vol', fmtVolume)}</div></div>`}
    <div class="section-title">${L(`各動作`, `By exercise`)}<small class="an-sub">${L(`組數 · 訓練量 · 最重`, `sets · volume · heaviest`)}</small></div>
    <div class="card list-card an-exs">${rows}</div>`;
}

function niceStep(raw) {
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

function bindChart() {
  const svg = $('#chart');
  if (!svg) return;
  const { series, pts, W, H } = lineChartHtml.data;
  const tip = $('#tip'), cross = $('#cross'), dot = $('#hover-dot');
  const show = (e) => {
    const rect = svg.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    let k = 0;
    pts.forEach(([px], i) => { if (Math.abs(px - vx) < Math.abs(pts[k][0] - vx)) k = i; });
    const [px, py] = pts[k];
    cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px); dot.setAttribute('cy', py); dot.setAttribute('visibility', 'visible');
    tip.innerHTML = `${md(series[k].t)}<br>${series[k].tip}`;
    tip.hidden = false;
    const left = (px / W) * rect.width;
    tip.style.left = `${Math.min(rect.width - 50, Math.max(50, left))}px`;
    tip.style.top = `${(py / H) * rect.height - 10}px`;
  };
  const hide = () => {
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', hide);
}

/* =========================================================
 * 畫面：課表 + 設定
 * ========================================================= */
/* 我的：課表、外觀直接看得到；帳號、休息與通知、字體語言圖示、好友、其他、帳號與資料收成一列，點開才看到 */
// 這次開過或關過的記在 sessionStorage：重畫、切語言重新載入都維持；關掉 App 再開就回到收起來
const ME_OPEN_KEY = 'fitapp.meopen';
let meOpen = (() => {
  try { const v = sessionStorage.getItem(ME_OPEN_KEY); return v === 'all' ? 'all' : new Set(JSON.parse(v || '[]')); } catch (e) { return new Set(); }
})();
// 使用者自己點過就照他的；沒點過用預設（帳號：沒登入時展開，讓人看到登入按鈕）
function foldOpen(id, dflt = false) {
  if (meOpen === 'all' || meOpen.has(id)) return true;
  return meOpen.has('-' + id) ? false : dflt;
}
const ME_ICO = {
  acct: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5"/>',
  friends: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.5c.9-3 3.3-4.7 6.5-4.7s5.6 1.7 6.5 4.7M15.5 5.2a3.4 3.4 0 0 1 0 6.6M17.5 14.9c2 .6 3.4 2.2 4 4.6"/>',
  more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  data: '<path d="M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6z"/>',
  rest: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/>',
  look: '<path d="M4 19l4.5-12h1L14 19M5.8 15h6.4M16 12.5c.6-.9 1.5-1.3 2.6-1.3 1.5 0 2.4.8 2.4 2.3V19M21 15.2c-3.2-.3-5 .4-5 2.1 0 1.1.8 1.8 2 1.8 1.4 0 2.6-.8 3-2"/>',
};
function meFold(id, title, sub, body, dflt = false) {
  return `
    <details class="card me-fold" data-fold="${id}"${foldOpen(id, dflt) ? ' open' : ''}>
      <summary class="plan-link"><span class="plan-link-ico" aria-hidden="true"><svg viewBox="0 0 24 24">${ME_ICO[id]}</svg></span><span class="plan-link-main"><b>${title}</b><span${id === 'acct' ? ' id="cloud-sum"' : ''}>${sub}</span></span><span class="chev" aria-hidden="true">›</span></summary>
      <div class="me-fold-body">${body}</div>
    </details>`;
}
// 只記使用者點的（程式改 open 不算），所以聽 summary 的點擊，不聽 toggle
document.addEventListener('click', (e) => {
  const sum = e.target.closest('details.me-fold > summary');
  if (!sum || meOpen === 'all') return;
  const id = sum.parentElement.dataset.fold, open = !sum.parentElement.open;
  meOpen.delete(id); meOpen.delete('-' + id); meOpen.add(open ? id : '-' + id);
  try { sessionStorage.setItem(ME_OPEN_KEY, JSON.stringify([...meOpen])); } catch (x) { /* 無痕模式 */ }
});

function renderMe() {
  if (planEditing) return planEditorHtml();
  if (meView === 'plan') return planPageHtml();
  return `
    <div class="mascot mascot-banner" aria-hidden="true">
      <img src="mascots/lulu.png" alt="">
      <div><b>Lulu &amp; Mimi</b><span>${L(`陪你一起變強 ♡`, `Getting stronger with you ♡`)}</span></div>
      <img src="mascots/mimi.png" alt="">
    </div>
    ${meFold('acct', L(`帳號與同步`, `Account & sync`), window.cloud ? window.cloud.sumText() : L('載入中…', 'Loading…'),
      `<div id="cloud-card">${window.cloud ? window.cloud.html() : L('<p class="small muted">雲端同步載入中…（沒網路時只存在這支手機）</p>', '<p class="small muted">Loading cloud sync… (without internet, records stay on this phone)</p>')}</div>`,
      !!(window.cloud && window.cloud.signedOut()))}

    <div class="section-title">${L(`運動`, `Training`)}</div>
    <button type="button" class="card plan-link me-link" data-action="me-view" data-v="plan">
      <span class="plan-link-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4.5V3h6v1.5M8.5 10h7M8.5 14h7M8.5 18h4"/></svg></span>
      <span class="plan-link-main"><b>${L(`我的課表`, `My program`)}</b><span>${L(`${esc(prog().title)} · ${prog().days.length} 天`, `${esc(prog().title)} · ${prog().days.length} days`)}</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>
    <button type="button" class="card plan-link me-link" data-action="goal-open">
      <span class="plan-link-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 21V4M6 5h11l-2.5 4 2.5 4H6"/></svg></span>
      <span class="plan-link-main"><b>${L(`我的目標`, `My goals`)}</b><span>${L(`一週 ${perWeek()} 次`, `${perWeek()} a week`)}${liftGoals().length ? ` · ${liftGoals().map((g) => `${esc(exById(g.ex).name)} ${fmtW(g.w)} ${g.u}`).join(L('、', ', '))}` : ''}</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>
    ${meFold('rest', L(`組間休息與通知`, `Rest timer & alerts`), restSum(), restCardHtml())}

    <div class="section-title">${L(`飲食`, `Food`)}</div>
    ${dietCardHtml()}

    <div class="section-title">${L(`外觀與語言`, `Look & language`)}</div>
    <div class="theme-pick" role="radiogroup" aria-label="${L(`外觀`, `Appearance`)}">
      ${[['light', L('簡約白', 'Clean white'), 'sw-light'], ['dark', L('黑金', 'Black gold'), 'sw-dark'], ['cute', L('可愛動物', 'Cute animals'), 'sw-cute'], ['auto', L('跟隨系統', 'Match system'), 'sw-auto']].map(([v, label, sw]) => `
        <button type="button" class="theme-opt${themePref() === v ? ' active' : ''}" role="radio" aria-checked="${themePref() === v}" data-action="theme" data-v="${v}">
          <span class="theme-sw ${sw}" aria-hidden="true"><i></i><i></i><i></i></span><b>${label}</b>
        </button>`).join('')}
    </div>
    ${meFold('look', L(`字體、語言、圖示`, `Text size, language, icon`), `${FS_OPTS.find(([v]) => v === fsPref())[1]} · ${EN ? 'English' : '中文'} · ${ICON_OPTS.find(([k]) => k === iconPref())[1]}`, `
    <div class="me-opts">
      <div class="me-opt">
        <b>${L(`字體大小`, `Text size`)}</b>
        <div class="fs-pick" role="radiogroup" aria-label="${L(`字體大小`, `Text size`)}">
          ${FS_OPTS.map(([v, label]) => `<button type="button" class="fs-opt${fsPref() === v ? ' active' : ''}" role="radio" aria-checked="${fsPref() === v}" data-action="font-size" data-v="${v}" style="font-size:calc(15px * ${v})">${label}</button>`).join('')}
        </div>
      </div>
      <div class="me-opt">
        <b>語言 · Language</b>
        <div class="seg lang-pick" role="radiogroup" aria-label="Language">
          ${[['zh', '中文'], ['en', 'English']].map(([v, t]) => `<button type="button" role="radio" aria-checked="${LANG === v}" class="${LANG === v ? 'active' : ''}" data-action="set-lang" data-v="${v}">${t}</button>`).join('')}
        </div>
      </div>
      <div class="me-opt">
        <b>${L(`主畫面圖示`, `Home screen icon`)}</b>
        <div class="icon-pick" role="radiogroup" aria-label="${L(`主畫面圖示顏色`, `Home screen icon color`)}">
          ${ICON_OPTS.map(([k, label]) => `<button type="button" class="icon-opt${iconPref() === k ? ' active' : ''}" role="radio" aria-checked="${iconPref() === k}" aria-label="${label}" data-action="app-icon" data-v="${k}"><img src="icons/${k}-180.png" alt=""><span>${label}</span></button>`).join('')}
        </div>
        <p class="small muted icon-note">${L(`預設跟著外觀換。已在主畫面上的要重新加入才會變。`, `Follows the theme unless you pick one. An icon already on your home screen changes only after you add it again.`)}<button type="button" class="link-btn small" data-action="icon-steps">${L(`怎麼做`, `How`)}</button></p>
      </div>
    </div>`)}
    ${settingsHtml()}`;
}

// 字體大小、主畫面圖示：跟著這支手機（像外觀一樣不同步）
const FS_KEY = 'fitapp.fs';
const FS_OPTS = [[1, L('標準', 'Standard')], [1.12, L('大', 'Large')], [1.25, L('特大', 'Extra large')]];
const fsDefault = () => (matchMedia('(min-width: 900px) and (min-height: 480px)').matches ? 1 : 1.12);
const fsPref = () => { const v = parseFloat(localStorage.getItem(FS_KEY)); return FS_OPTS.some(([x]) => x === v) ? v : fsDefault(); };
function setFontSize(v) {
  try { localStorage.setItem(FS_KEY, String(v)); } catch (e) { /* 存不了就只套這次 */ }
  document.documentElement.style.setProperty('--fs', v);
}
const ICON_KEY = 'fitapp.icon';
const ICON_OPTS = [['caramel', L('焦糖', 'Caramel')], ['gold', L('黑金', 'Black gold')], ['pets', 'Lulu&Mimi'], ['navy', L('海軍藍', 'Navy')], ['forest', L('森林綠', 'Forest green')], ['lavender', L('薰衣草', 'Lavender')], ['red', L('鮮紅', 'Red')], ['graphite', L('石墨', 'Graphite')]];
const iconPref = () => { const k = localStorage.getItem(ICON_KEY); return ICON_OPTS.some(([x]) => x === k) ? k : 'caramel'; }; // 舊的玫瑰、奶油 → 焦糖
// 選主題時，主畫面圖示跟著換（跟隨系統不換）
const THEME_ICON = { light: 'caramel', dark: 'gold', cute: 'pets' };
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const iconUrl = (k) => `${location.origin}${location.pathname}?icon=${k}`;

// quiet：跟著主題換的，不跳出說明（設定頁會提示要重新加入主畫面）
function setAppIcon(k, quiet = false) {
  try { localStorage.setItem(ICON_KEY, k); } catch (e) { /* 存不了就只套這次 */ }
  window.applyIcon && window.applyIcon(k);
  // 還在瀏覽器裡：網址帶上顏色，等一下「加入主畫面」就是這個圖示
  if (!isStandalone()) history.replaceState(null, '', `${location.pathname}?icon=${k}${location.hash}`);
  render();
  if (!quiet) iconSteps(k);
}
function iconSteps(k = iconPref()) {
  const name = ICON_OPTS.find(([x]) => x === k)[1];
  const steps = isIos()
    ? (isStandalone()
      ? [L('按下面「複製網址」，打開 Safari 貼上前往', 'Tap Copy link below, then open Safari and paste it'), L('按分享 → 加入主畫面', 'Tap Share → Add to Home Screen'), L('打開新的圖示，到「我的」登入雲端同步，紀錄會同步回來', 'Open the new icon and sign in to cloud sync under Me. Your records sync back'), L('確定紀錄都在了，再刪掉舊的圖示', 'Once your records are all there, delete the old icon')]
      : [L('按 Safari 的分享 → 加入主畫面', 'Tap Share in Safari → Add to Home Screen'), L('打開新的圖示，到「我的」登入雲端同步，紀錄會同步回來', 'Open the new icon and sign in to cloud sync under Me. Your records sync back'), L('確定紀錄都在了，再刪掉舊的圖示', 'Once your records are all there, delete the old icon')])
    : [L('長按主畫面上舊的圖示，移除', 'Long-press the old icon on your home screen and remove it'), L('按下面「複製網址」，用 Chrome 打開', 'Tap Copy link below and open it in Chrome'), L('Chrome 選單 → 加到主畫面（或安裝應用程式）', 'Chrome menu → Add to Home screen (or Install app)')];
  openModal(`
    <h2>${L(`圖示換成「${esc(name)}」`, `Change the icon to ${esc(name)}`)}</h2>
    <div class="icon-preview"><img src="icons/${k}-180.png" alt=""></div>
    <p class="muted small">${L(`手機不讓網頁直接改主畫面上的圖示，要重新加入一次：`, `Phones don't let websites change home screen icons, so add it again:`)}</p>
    <ol class="icon-steps">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>
    ${isIos() ? L('<p class="small" style="margin:8px 0 0">iPhone 每個主畫面圖示的資料是分開的：還沒登入雲端同步的話，先到「我的」匯出備份，不然刪掉舊圖示會連紀錄一起刪掉。</p>', '<p class="small" style="margin:8px 0 0">On iPhone each home screen icon keeps its own data. If you haven\'t signed in to cloud sync, export a backup under Me first, or deleting the old icon deletes your records too.</p>') : ''}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`好`, `OK`)}</button>
      ${!isIos() || isStandalone() ? `<button type="button" class="btn btn-primary" data-action="copy-icon-url" data-v="${k}" style="flex:2">${L(`複製網址`, `Copy link`)}</button>` : ''}
    </div>`);
}

function weeklyGroups() {
  const groups = {};
  for (const d of prog().days) for (const [id, n] of d.items) {
    const g = exById(id).group;
    groups[g] = (groups[g] || 0) + n;
  }
  return Object.entries(groups).sort((a, b) => b[1] - a[1]);
}

// 課表裡的一個動作：左邊名稱（下面小字備註、部位），右邊組數 × 次數（下面目前重量）
// 最近一次紀錄裡最重的一組（重量已換成這個動作的單位）：{ last, top }
function lastTop(id) {
  const last = lastFor(id);
  return { last, top: last && last.sets.reduce((a, x) => (x.w != null && (!a || x.w > a.w) ? x : a), null) };
}
// 在課表改過的重量，比最近一次紀錄新才算數（之後練了就換成紀錄）
function setW(id, last = lastFor(id)) {
  const ex = exById(id);
  return ex.w && ex.wAt && (!last || ex.wAt > last.session.startedAt) ? ex.w : null;
}
// 動作現在的重量：在課表改過就用改的，不然是最近一次紀錄最重的一組，沒練過用課表填的；0 或沒有回傳 null
function currentW(id) {
  const { last, top } = lastTop(id);
  const set = setW(id, last);
  if (set) return set;
  if (last) return top && top.w ? top.w : null;
  return exById(id).w || null;
}
// 在課表改目前重量（下次訓練每組從這個重量開始）
function changeW(id, v) {
  const ex = prog().exercises[id];
  if (!ex) return false;
  const w = exWeight(v);
  if (w === currentW(id)) return false;
  if (w) { ex.w = w; ex.wAt = Date.now(); } else { delete ex.w; delete ex.wAt; }
  return true;
}

// id 有給：重量顯示最近一次紀錄（那次最重的一組），沒練過才顯示課表裡填的重量
function planExHtml(ex, n, r, o = {}, id = null) {
  const sub = esc(ex.muscle || '');
  const u = ex.unit || state.unit;
  const { last, top } = id ? lastTop(id) : {};
  let weight = ex.w ? `<span>${fmtW(ex.w)} ${u}</span>` : '';
  let dropW = (o.drop || []).map((d) => d.w);
  const set = id ? setW(id, last) : null;
  if (set) weight = `<span title="${L(`在課表改的重量`, `Weight changed in your program`)}">${fmtW(set)} ${u}<small>${L(`已改`, `edited`)}</small></span>`;
  else if (last) {
    weight = top && top.w ? `<span title="${L(`最近一次紀錄`, `Most recent`)}">${fmtW(top.w)} ${u}<small>${md(last.session.startedAt)}</small></span>` : '';
    if (top && top.d) dropW = (o.drop || []).map((d, k) => (top.d[k] && top.d[k].w ? top.d[k].w : d.w));
  }
  const drops = (o.drop || []).map((d, k) => `<span class="pe-drop">${L(`↳ 遞減`, `↳ Drop`)}${dropW[k] ? ` ${fmtW(dropW[k])} ${u}` : ''} × ${d.r}</span>`).join('');
  return `<div class="plan-ex">
    <div class="pe-main"><b>${esc(ex.name)}</b>${sub ? `<span>${sub}</span>` : ''}${ex.note ? `<span class="pe-note"><em>${L(`備註`, `Note`)}</em>${esc(ex.note)}</span>` : ''}</div>
    <div class="pe-num"><b>${L(`${n} 組 × ${r}`, `${n} sets × ${r}`)}</b>${weight}${drops}</div>
  </div>`;
}
// 一天的動作清單：超級組用框框包起來
// live：重量顯示最近一次紀錄（課表頁、封存的課表）；匯入預覽顯示課表裡寫的
function planItemsHtml(items, exOf, live = false) {
  let html = '';
  for (let i = 0; i < items.length; i++) {
    const [a, b] = ssRange(items, i, planSs);
    const rows = items.slice(a, b + 1).map(([id, n, r, o]) => planExHtml(exOf(id), n, r, o, live ? id : null)).join('');
    html += a === b ? rows : `<div class="ss-plan"><span class="ss-tag">${L(`超級組 · 輪流做`, `Superset · alternate`)}</span>${rows}</div>`;
    i = b;
  }
  return html;
}
function dayHeadHtml(d) {
  const right = isActDay(d) ? (d.act.wd != null ? `${L(`每週${WD_NAMES[d.act.wd]}`, `Every ${WD_NAMES[d.act.wd]}`)}` : L('其他運動', 'Other activity')) : `${L(`${d.items.reduce((n, [, x]) => n + x, 0)} 組`, `${d.items.reduce((n, [, x]) => n + x, 0)} sets`)}`;
  return `<div class="day-head"><span class="chip">${esc(d.name)}</span><span class="dh-focus">${esc(d.focus)}</span><span class="dh-sets num">${right}</span></div>`;
}
const dayActsHtml = (d) => `<div class="act-day-types">${d.act.types.map((t) => `<span>${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}</span>`).join('')}</div>`;

function planViewHtml() {
  const sorted = weeklyGroups();
  const max = sorted.length ? sorted[0][1] : 1;
  const total = sorted.reduce((n, [, v]) => n + v, 0);
  const bars = sorted.map(([g, v]) => `
    <div class="bar-row"><span>${esc(groupName(g))}</span><div class="bar-track"><div class="bar" style="width:${(v / max) * 100}%"></div></div><span class="v">${v}</span></div>`).join('');

  const days = prog().days.map((d) => `
    <div class="card ${dayCls(d)}" style="border-left:6px solid var(--day)">
      ${dayHeadHtml(d)}
      <div style="margin-top:6px">${isActDay(d) ? dayActsHtml(d) : planItemsHtml(d.items, exById, true) || L('<p class="small muted" style="padding:8px 0">還沒有動作</p>', '<p class="small muted" style="padding:8px 0">No exercises yet</p>')}</div>
    </div>`).join('');

  const notes = prog().notes.filter((n) => n.title || n.body)
    .map((n) => `<div class="card note"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>`).join('');

  return `
    <div class="peek-wrap plan-wrap"><img class="mascot mascot-peek mascot-plan" src="mascots/lulu.png" alt="" aria-hidden="true">
    <div class="card plan-head">
      <div>
        <h2 style="font-size:calc(22px * var(--fs))">${esc(prog().title)}</h2>
        <p class="muted small">${esc(planSub(prog()))}</p>
        <p class="small muted plan-usage">${(() => { const u = programUsage(prog().id); return u.n ? `${L(`${ymdSlash(u.from)} 開始 · 練了 ${u.n} 次`, `Since ${ymdSlash(u.from)} · trained ${u.n} times`)}` : L('還沒用這份課表練過', 'Not used for training yet'); })()}</p>
      </div>
      <div class="plan-head-btns">
        <button type="button" class="btn btn-ghost" data-action="arch-hub">${L(`封存`, `Archive`)}${(state.archived || []).length ? `<small class="num arch-n">${state.archived.length}</small>` : ''}</button>
        <button type="button" class="btn btn-ghost" data-action="plan-import">${L(`匯入`, `Import`)}</button>
        <button type="button" class="btn btn-ghost" data-action="plan-export">${L(`匯出`, `Export`)}</button>
        <button type="button" class="btn btn-primary" data-action="plan-edit">${L(`編輯`, `Edit`)}</button>
      </div>
    </div></div>
    ${days}
    ${total ? `<div class="section-title">${L(`每週各肌群組數（共 ${total} 組）`, `Weekly sets per muscle group (${total} in total)`)}</div><div class="card bars">${bars}</div>` : ''}
    ${notes}
    ${archiveListHtml()}
    <p class="small muted arch-hint">${L(`要換課表：按上面的「封存」。現在這份會收進「以前的課表」，過去的紀錄、進步曲線和分析都會留著，之後也可以改回來用。`, `To switch programs, tap Archive above. This one moves to Past programs, and its records, progress curves and analysis stay. You can switch back later.`)}</p>`;
}

function stepperHtml(d, i, k, v, label) {
  return `
    <div class="stepper">
      <span class="small muted">${label}</span>
      <button type="button" class="icon-btn" data-action="item-step" data-d="${d}" data-i="${i}" data-k="${k}" data-v="-1" aria-label="${L(`${label}減一`, `${label} minus one`)}">−</button>
      <b class="num">${v}</b>
      <button type="button" class="icon-btn" data-action="item-step" data-d="${d}" data-i="${i}" data-k="${k}" data-v="1" aria-label="${L(`${label}加一`, `${label} plus one`)}">＋</button>
    </div>`;
}

/* 編輯課表：每個動作平常只有一行（名稱、幾組幾下、重量），點一下才展開來改；一次只開一個。
 * 每一天的名稱、顏色、順序、刪除收在「設定」裡。 */
let peOpen = null; // 展開的動作：「哪一天的 id:動作 id」
let peDay = null;  // 展開「設定」的那一天的 id
const peKey = (d, id) => `${d.id}:${id}`;
const peIsOpen = (k) => meOpen === 'all' || peOpen === k;
const peDayIsOpen = (d) => meOpen === 'all' || peDay === d.id;

function planEditorHtml() {
  const p = prog();
  const days = p.days.map((d, di) => {
    const items = d.items.map(([id, n, r, opt = {}], ii) => {
      const ex = exById(id), key = peKey(d, id), w = currentW(id);
      const inSs = opt.ss || (ii > 0 && itemOpts(d.items[ii - 1]).ss);
      if (!peIsOpen(key)) {
        const tags = [opt.drop ? L('遞減組', 'drop set') : '', inSs ? L('超級組', 'superset') : '', ex.note ? L('有備註', 'note') : ''].filter(Boolean);
        return `
        <button type="button" class="pe-row${inSs ? ' in-ss' : ''}" data-action="pe-open" data-k="${esc(key)}" aria-expanded="false">
          <span class="pe-row-main"><b>${esc(ex.name)}</b>${tags.length ? `<small>${tags.join(' · ')}</small>` : ''}</span>
          <span class="pe-row-num"><b class="num">${L(`${n} 組 × ${r}`, `${n} × ${r}`)}</b>${w ? `<small class="num">${fmtW(w)} ${exUnit(id)}</small>` : ''}</span>
          <span class="chev" aria-hidden="true">›</span>
        </button>`;
      }
      return `
        <div class="edit-ex pe-edit">
          <div class="pe-edit-head">
            <button type="button" class="ex-name-btn" data-action="ex-edit" data-id="${esc(id)}">${esc(ex.name)} <span class="m">✎</span></button>
            <button type="button" class="pe-close" data-action="pe-open" data-k="${esc(key)}" aria-expanded="true">${L(`收起來`, `Close`)}</button>
          </div>
          <div class="pe-grid">${stepperHtml(di, ii, 1, n, L('組數', 'Sets'))}${stepperHtml(di, ii, 2, r, L('次數', 'Reps'))}</div>
          <div class="pe-field">
            <label class="row edit-w"><span class="small muted">${L(`目前重量`, `Current weight`)}</span><input class="inp num" data-pe="ex-w" data-id="${esc(id)}" type="text" inputmode="decimal" autocomplete="off" value="${w ? fmtW(w) : ''}" placeholder="${L(`未設定`, `Not set`)}" aria-label="${L(`${esc(ex.name)} 目前重量`, `Current weight for ${esc(ex.name)}`)}"></label>
            <div class="seg ex-unit" role="group" aria-label="${L(`${esc(ex.name)} 的重量單位`, `Weight unit for ${esc(ex.name)}`)}">${['kg', 'lb'].map((u) => `<button type="button" class="${exUnit(id) === u ? 'active' : ''}" aria-pressed="${exUnit(id) === u}" data-action="ex-unit" data-id="${esc(id)}" data-v="${u}">${u}</button>`).join('')}</div>
          </div>
          <div class="edit-note">${exNoteHtml(id)}</div>
          <div class="row edit-opts">
            ${opt.drop ? `
              <div class="stepper">
                <span class="small muted">${L(`遞減次數`, `Drop set reps`)}</span>
                <button type="button" class="icon-btn" data-action="item-drop" data-d="${di}" data-i="${ii}" data-v="-1" aria-label="${L(`遞減次數減一`, `Drop set reps minus one`)}">−</button>
                <b class="num">${opt.drop[0].r}</b>
                <button type="button" class="icon-btn" data-action="item-drop" data-d="${di}" data-i="${ii}" data-v="1" aria-label="${L(`遞減次數加一`, `Drop set reps plus one`)}">＋</button>
              </div>
              <button type="button" class="link-btn small" data-action="item-drop-off" data-d="${di}" data-i="${ii}">${L(`取消遞減`, `Remove drop set`)}</button>`
              : `<button type="button" class="opt-btn" data-action="item-drop-on" data-d="${di}" data-i="${ii}">${L(`＋ 遞減組`, `＋ Drop set`)}</button>`}
            ${ii < d.items.length - 1 ? `<button type="button" class="opt-btn${opt.ss ? ' on' : ''}" data-action="item-ss" data-d="${di}" data-i="${ii}" aria-pressed="${!!opt.ss}">${L(`${opt.ss ? '✓ ' : ''}跟下一個做超級組`, `${opt.ss ? '✓ ' : ''}Superset with the next one`)}</button>` : ''}
          </div>
          <div class="pe-acts">
            <button type="button" class="pe-act" data-action="item-move" data-d="${di}" data-i="${ii}" data-v="-1"${ii === 0 ? ' disabled' : ''}>↑ ${L(`上移`, `Up`)}</button>
            <button type="button" class="pe-act" data-action="item-move" data-d="${di}" data-i="${ii}" data-v="1"${ii === d.items.length - 1 ? ' disabled' : ''}>↓ ${L(`下移`, `Down`)}</button>
            <button type="button" class="pe-act danger" data-action="item-del" data-d="${di}" data-i="${ii}">${L(`移除`, `Remove`)}</button>
          </div>
        </div>`;
    }).join('');
    const colors = Array.from({ length: DAY_COLORS }, (_, c) =>
      `<button type="button" class="color-dot dc-${c}${d.color === c ? ' active' : ''}" data-action="day-color" data-d="${di}" data-v="${c}" aria-label="${L(`顏色 ${c + 1}`, `Color ${c + 1}`)}"></button>`).join('');
    const setOpen = peDayIsOpen(d);
    const count = isActDay(d) ? L('其他運動', 'Activity') : L(`${d.items.length} 個動作`, `${d.items.length} exercises`);
    return `
      <div class="card pe-day ${dayCls(d)}" data-d="${di}" style="border-left:6px solid var(--day)">
        <div class="pe-day-head">
          <span class="chip pe-day-name">${esc(d.name) || L('（沒名稱）', '(no name)')}</span><span class="dh-focus pe-day-focus">${esc(d.focus)}</span><span class="dh-sets">${count}</span>
          <button type="button" class="pe-day-set${setOpen ? ' on' : ''}" data-action="pe-day" data-id="${esc(d.id)}" aria-expanded="${setOpen}">${L(`設定`, `Settings`)}</button>
        </div>
        ${setOpen ? `
        <div class="pe-day-panel">
          <div class="pe-two">
            <label><span class="small muted">${L(`名稱`, `Name`)}</span><input class="inp" data-pe="day-name" data-d="${di}" value="${esc(d.name)}" placeholder="${L(`名稱`, `Name`)}" maxlength="20"></label>
            <label><span class="small muted">${L(`重點（選填）`, `Focus (optional)`)}</span><input class="inp" data-pe="day-focus" data-d="${di}" value="${esc(d.focus)}" placeholder="${L(`例如 胸 + 肩`, `e.g. chest + shoulders`)}" maxlength="30"></label>
          </div>
          <div class="pe-color"><span class="small muted">${L(`顏色`, `Color`)}</span><div class="color-dots">${colors}</div></div>
          <div class="pe-acts">
            <button type="button" class="pe-act" data-action="day-move" data-d="${di}" data-v="-1"${di === 0 ? ' disabled' : ''}>↑ ${L(`往前排`, `Earlier`)}</button>
            <button type="button" class="pe-act" data-action="day-move" data-d="${di}" data-v="1"${di === p.days.length - 1 ? ' disabled' : ''}>↓ ${L(`往後排`, `Later`)}</button>
            <button type="button" class="pe-act danger" data-action="day-del" data-d="${di}">${L(`刪除這天`, `Delete day`)}</button>
          </div>
        </div>` : ''}
        ${isActDay(d) ? `
        <div class="act-day-edit">
          <div class="small muted">${L(`可以選的運動（記錄時再挑當天做哪個）`, `Activities to choose from (pick one when you log it)`)}</div>
          <div class="act-types act-types-sm">${Object.entries(ACT_TYPES).filter(([k]) => k !== 'other').map(([k, t]) => `<button type="button" class="act-type${d.act.types.includes(k) ? ' active' : ''}" aria-pressed="${d.act.types.includes(k)}" data-action="day-act-type" data-d="${di}" data-v="${k}"><span>${t.ico}</span>${t.name}</button>`).join('')}</div>
          <label class="setting act-day-wd"><span>${L(`哪一天`, `Which day`)}</span>
            <select class="inp" data-pe="day-wd" data-d="${di}">
              <option value=""${d.act.wd == null ? ' selected' : ''}>${L(`跟其他天一起輪流`, `Rotate with the other days`)}</option>
              ${[1, 2, 3, 4, 5, 6, 0].map((w) => `<option value="${w}"${d.act.wd === w ? ' selected' : ''}>${L(`固定每週${WD_NAMES[w]}`, `Every ${WD_NAMES[w]}`)}</option>`).join('')}
            </select></label>
        </div>` : `<div class="pe-list">${items || `<p class="small muted pe-empty">${L(`還沒有動作`, `No exercises yet`)}</p>`}</div>
        <button type="button" class="pe-add" data-action="item-add" data-d="${di}">${L(`＋ 加動作`, `＋ Add exercise`)}</button>`}
      </div>`;
  }).join('');

  const notes = p.notes.map((n, ni) => `
    <div class="card">
      <div class="row">
        <input class="inp" data-pe="note-title" data-n="${ni}" value="${esc(n.title)}" placeholder="${L(`標題`, `Title`)}" aria-label="${L(`標題`, `Title`)}" maxlength="30" style="flex:1">
        <button type="button" class="icon-btn danger" data-action="note-del" data-n="${ni}" aria-label="${L(`刪除說明`, `Delete note`)}">✕</button>
      </div>
      <textarea data-pe="note-body" data-n="${ni}" placeholder="${L(`內容`, `Text`)}" aria-label="${L(`內容`, `Text`)}" style="margin-top:8px;min-height:140px">${esc(n.body)}</textarea>
    </div>`).join('');

  return `
    <div class="pe-top">
      <div><b>${L(`編輯課表`, `Edit program`)}</b><small>${L(`改了會自動儲存，過去的紀錄不受影響`, `Changes save automatically. Past records aren't affected`)}</small></div>
      <button type="button" class="btn btn-primary" data-action="plan-done">${L(`完成`, `Done`)}</button>
    </div>
    <div class="card pe-meta">
      <label><span class="small muted">${L(`課表名稱`, `Program name`)}</span><input class="inp" data-pe="title" value="${esc(p.title)}" placeholder="${L(`課表名稱`, `Program name`)}" maxlength="40"></label>
      <label><span class="small muted">${L(`說明（選填）`, `Description (optional)`)}</span><input class="inp" data-pe="subtitle" value="${esc(p.subtitle)}" placeholder="${L(`例如 一週四練`, `e.g. four days a week`)}" maxlength="80"></label>
    </div>
    <div class="section-title">${L(`訓練日（依順序輪流）· 點動作就能改`, `Training days (in rotation) · tap an exercise to edit`)}</div>
    ${days}
    ${p.days.length < DAY_COLORS ? `<div class="btn-row day-add-row">
      <button type="button" class="btn btn-ghost" data-action="day-add">${L(`＋ 新增一天`, `＋ Add a day`)}</button>
      <button type="button" class="btn btn-ghost" data-action="day-add-act">${L(`＋ 其他運動日`, `＋ Activity day`)}</button>
    </div>
    <p class="small muted" style="margin:6px 4px 0">${L(`其他運動日：游泳、跳舞、和朋友去健身……可以固定每週哪一天，記下來會算進本週的次數。`, `Activity days: swimming, dancing, going to the gym with friends… You can fix them to a day of the week, and logging one counts toward this week.`)}</p>` : ''}
    <div class="section-title">${L(`課表說明`, `Program notes`)}</div>
    ${notes}
    <button type="button" class="btn btn-ghost btn-block" data-action="note-add">${L(`＋ 新增說明`, `＋ Add a note`)}</button>
    <button type="button" class="btn btn-ghost btn-block" data-action="plan-pick" style="margin-top:24px">${L(`幫我配一份新的課表`, `Pick a new program for me`)}</button>
    <button type="button" class="btn btn-primary btn-block" data-action="plan-done" style="margin-top:10px">${L(`完成`, `Done`)}</button>`;
}

// 課表名稱下面那行：自己寫的說明；沒寫（或是以前匯入時自動寫的）就照現在的天數和動作數
const planSub = (p) => (p.subtitle && !/^(一週 \d+ 練 · \d+ 個動作|\d+ days a week · \d+ exercises)$/.test(p.subtitle) ? p.subtitle
  : L(`${p.days.length} 天 · ${new Set(p.days.flatMap((d) => d.items.map((it) => it[0]))).size} 個動作`, `${p.days.length} days · ${new Set(p.days.flatMap((d) => d.items.map((it) => it[0]))).size} exercises`));
function subOptions(g, ex = {}) {
  const auto = exSub({ ...ex, group: g, sub: '' });
  return `<option value="">${L(`自動`, `Automatic`)}${auto ? L(`（${subName(auto)}）`, ` (${subName(auto)})`) : ''}</option>` + subNames(g).map((n) => `<option value="${n}"${n === ex.sub ? ' selected' : ''}>${subName(n)}</option>`).join('');
}
function exFormHtml(ex = {}, id = null) {
  const groups = GROUPS.map((g) => `<option${g === (ex.group || '其他') ? ' selected' : ''} value="${g}">${groupName(g)}</option>`).join('');
  const g0 = ex.group || '其他';
  return `
    <label class="ef-l" for="ef-name">${L(`動作名稱`, `Exercise name`)}</label>
    <input class="inp" id="ef-name" value="${esc(ex.name || '')}" placeholder="${L(`例如 啞鈴臥推`, `e.g. dumbbell bench press`)}" maxlength="40">
    <div class="ef-two">
      <div><label class="ef-l" for="ef-group">${L(`肌群`, `Muscle group`)}</label><select class="inp" id="ef-group">${groups}</select></div>
      <div class="ef-sub-row"${SUBS[g0] ? '' : ' hidden'}><label class="ef-l" for="ef-sub">${L(`細分部位`, `Specific part`)}</label><select class="inp" id="ef-sub">${subOptions(g0, ex)}</select></div>
    </div>
${id ? `    <label class="ef-l" for="ef-muscle">${L(`部位說明`, `Muscles `)} <small>${L(`選填`, `optional`)}</small></label>
    <input class="inp" id="ef-muscle" value="${esc(ex.muscle || '')}" placeholder="${L(`例如 胸大肌上束`, `e.g. upper chest`)}" maxlength="20">
    <label class="ef-l" for="ef-note">${L(`備註`, `Note `)} <small>${L(`選填`, `optional`)}</small></label>
    <textarea class="inp ef-note" id="ef-note" placeholder="${L(`例如 插銷第 5 格、手肘夾緊、慢放 3 秒`, `e.g. seat pin 5, elbows in, 3-second lower`)}" maxlength="${NOTE_MAX}">${esc(ex.note || '')}</textarea>
    <label class="ef-l" for="ef-w">${L(`目前重量`, `Current weight `)} <small>${id ? L('改了下次訓練就從這個重量開始', 'Your next workout starts from this weight') : L('選填，還沒練過時先填', 'Optional. Fill in if you haven\'t trained it yet')}</small></label>
    <div class="row">
      <input class="inp" id="ef-w" type="number" inputmode="decimal" min="0" max="1000" step="any" value="${(id ? currentW(id) : ex.w) || ''}" placeholder="${L(`重量`, `Wt`)}" style="flex:1">
      <span class="small muted">${ex.unit || state.unit}</span>
    </div>` : ''}`;
}

function syncExSub() { // 換了肌群，細分部位的選項跟著換
  const g = $('#ef-group').value, row = $('.ef-sub-row');
  if (row) { row.hidden = !SUBS[g]; $('#ef-sub').innerHTML = subOptions(g, { name: $('#ef-name').value, muscle: $('#ef-muscle')?.value || '' }); }
}
function readExForm() {
  const name = $('#ef-name').value.trim();
  if (!name) { $('#ef-name').focus(); toast(L('要填動作名稱', 'Enter an exercise name')); return null; }
  const ex = { name, muscle: $('#ef-muscle')?.value.trim() || '', group: $('#ef-group').value };
  const sub = $('#ef-sub') && $('#ef-sub').value;
  if (sub && subNames(ex.group).includes(sub)) ex.sub = sub;
  const note = $('#ef-note')?.value.trim();
  if (note) ex.note = note;
  const w = exWeight($('#ef-w')?.value);
  if (w) ex.w = w;
  return ex;
}

function openAddExercise(di) {
  const day = prog().days[di];
  const lib = Object.entries(prog().exercises).filter(([id]) => !day.items.some((it) => it[0] === id))
    .sort((a, b) => GROUPS.indexOf(a[1].group) - GROUPS.indexOf(b[1].group))
    .map(([id, ex]) => `<button type="button" class="pick" data-action="item-pick" data-d="${di}" data-id="${esc(id)}">${esc(ex.name)}</button>`).join('');
  openModal(`
    <h2>${L(`加動作到「${esc(day.name)}」`, `Add an exercise to ${esc(day.name)}`)}</h2>
    ${lib ? `<div class="lib">${lib}</div>
    <p class="small muted" style="margin-top:16px">${L(`或新增一個動作`, `Or add a new exercise`)}</p>` : ''}
    ${exFormHtml()}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="item-new" data-d="${di}">${L(`新增`, `Add`)}</button>
    </div>`);
}

function openEditExercise(id) {
  openModal(`
    <h2>${L(`編輯動作`, `Edit exercise`)}</h2>
    <p class="small muted">${L(`改名會套用到每一天和過去的紀錄。`, `Renaming applies to every day and to past records.`)}</p>
    <div style="margin-top:12px">${exFormHtml(exById(id), id)}</div>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="ex-save" data-id="${esc(id)}">${L(`儲存`, `Save`)}</button>
    </div>`);
}

// 重畫之後，把 find() 找到的那個東西留在畫面上原本的高度（不然連按「下移」會按到別的按鈕）
function renderInPlace(y, find) {
  render();
  const el = find();
  if (!el || y == null) return;
  const d = el.getBoundingClientRect().top - y;
  if (Math.abs(d) < 1) return;
  if (document.documentElement.classList.contains('frame')) $('#app').scrollTop += d; else window.scrollBy({ top: d, behavior: 'instant' });
}
function addItem(di, exId) {
  if (prog().days[di].items.some((it) => it[0] === exId)) { toast(L(`這天已經有「${exById(exId).name}」了`, `${exById(exId).name} is already in this day`)); return; }
  prog().days[di].items.push([exId, 3, 10]);
  peOpen = peKey(prog().days[di], exId); // 新加的直接展開，接著改組數和重量
  saveState();
  closeModal();
  render();
}

function moveIn(arr, i, delta) {
  const j = i + delta;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
}

/* ---------- 以前的課表：換課表時自動封存，紀錄不動，可以改回來 ---------- */
function cleanArchived(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  return list.slice(0, ARCHIVE_MAX).map((x) => {
    const p = x && cleanProgram(x);
    if (!p || seen.has(p.id)) return null;
    seen.add(p.id);
    return { ...p, archivedAt: Number.isFinite(x.archivedAt) && x.archivedAt > 0 ? x.archivedAt : Date.now() };
  }).filter(Boolean);
}
// 把目前的課表收進「以前的課表」（只留這份課表用到的動作）
function archiveProgram(p = prog()) {
  if (!p || !p.days.length) return;
  const used = new Set(p.days.flatMap((d) => d.items.map(([id]) => id)));
  const copy = structuredClone(p);
  copy.exercises = Object.fromEntries(Object.entries(copy.exercises).filter(([id]) => used.has(id)));
  state.archived = [{ ...copy, archivedAt: Date.now() }, ...(state.archived || []).filter((x) => x.id !== p.id)].slice(0, ARCHIVE_MAX);
}
function restoreProgram(id) {
  const a = (state.archived || []).find((x) => x.id === id);
  if (!a) return;
  archiveProgram();
  const { archivedAt, ...p } = a;
  state.archived = state.archived.filter((x) => x.id !== id);
  state.program = { ...p, exercises: { ...prog().exercises, ...p.exercises } };
  saveState();
}
// 這份課表用了多久、練了幾次
function programUsage(id) {
  const list = state.sessions.filter((x) => x.programId === id);
  return { n: list.length, from: list.length ? list[0].startedAt : null, to: list.length ? list[list.length - 1].startedAt : null };
}
const usageText = (u) => (u.n ? `${ymdSlash(u.from)}${u.to !== u.from ? ` – ${ymdSlash(u.to)}` : ''} ${L(`· 練了 ${u.n} 次`, ` · trained ${u.n} times`)}` : L('沒有用這份課表練過', 'Never used for training'));
function ymdSlash(t) { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; }

function archiveListHtml() {
  const list = state.archived || [];
  if (!list.length) return '';
  return `
    <div class="section-title">${L(`以前的課表`, `Past programs`)}</div>
    <div class="card list-card arch-list">${list.map((p) => `
      <div class="arch-row">
        <button type="button" class="arch-main" data-action="arch-view" data-id="${esc(p.id)}">
          <b>${esc(p.title)}</b>
          <span>${usageText(programUsage(p.id))}</span>
          <span>${L(`封存於 ${ymdSlash(p.archivedAt)}`, `Archived ${ymdSlash(p.archivedAt)}`)}</span>
        </button>
        <span class="chev" aria-hidden="true">›</span>
      </div>`).join('')}
    </div>`;
}
// 課表上方的「封存」：封存目前這份並換課表，下面是以前的課表
function openArchiveHub() {
  const list = state.archived || [];
  openModal(`
    <h2>${L(`封存課表`, `Archive program`)}</h2>
    <div class="arch-now"><b>${esc(prog().title)}</b><span>${usageText(programUsage(prog().id))}</span></div>
    <p class="small muted">${L(`封存後換成新的課表。這份課表練的紀錄、進步曲線和分析都會留著，之後也可以改回來用。`, `Archive this and switch to a new program. Its records, progress curves and analysis stay, and you can switch back later.`)}</p>
    <div class="choice-list">
      <button type="button" class="btn btn-primary btn-block" data-action="arch-import">${L(`封存，匯入新課表`, `Archive and import a new program`)}</button>
      <button type="button" class="btn btn-block" data-action="plan-pick">${L(`封存，幫我配一份新的`, `Archive and pick a new one for me`)}</button>
    </div>
    <div class="section-title" style="margin-top:18px">${L(`以前的課表`, `Past programs`)}</div>
    ${list.length ? `<div class="arch-list arch-in-modal">${list.map((p) => `
      <div class="arch-row">
        <button type="button" class="arch-main" data-action="arch-view" data-id="${esc(p.id)}">
          <b>${esc(p.title)}</b><span>${usageText(programUsage(p.id))}</span><span>${L(`封存於 ${ymdSlash(p.archivedAt)}`, `Archived ${ymdSlash(p.archivedAt)}`)}</span>
        </button>
        <span class="chev" aria-hidden="true">›</span>
      </div>`).join('')}</div>` : L('<p class="small muted">還沒有封存的課表</p>', '<p class="small muted">No archived programs</p>')}
    <button type="button" class="btn btn-ghost btn-block" data-action="close-modal" style="margin-top:12px">${L(`關閉`, `Close`)}</button>`);
}

function openArchived(id) {
  const p = (state.archived || []).find((x) => x.id === id);
  if (!p) return;
  const exOf = (x) => p.exercises[x] || exById(x);
  const days = p.days.map((d) => `<div class="arch-day ${dayCls(d)}">${dayHeadHtml(d)}${isActDay(d) ? dayActsHtml(d) : planItemsHtml(d.items, exOf, true)}</div>`).join('');
  openModal(`
    <h2>${esc(p.title)}</h2>
    <p class="small muted">${esc(planSub(p))}<br>${usageText(programUsage(p.id))}</p>
    <div class="arch-days">${days}</div>
    <p class="small muted">${L(`改回用這份課表時，現在的課表會收進「以前的課表」。紀錄都不會動。`, `Switching back moves your current program to Past programs. Your records stay as they are.`)}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-danger" data-action="arch-del" data-id="${esc(p.id)}">${L(`移除`, `Remove`)}</button>
      <button type="button" class="btn btn-primary" data-action="arch-restore" data-id="${esc(p.id)}" style="flex:2">${L(`改回用這份`, `Use this one again`)}</button>
    </div>
    <button type="button" class="btn btn-ghost btn-block" data-action="close-modal" style="margin-top:8px">${L(`關閉`, `Close`)}</button>`);
}

// 「我的」的飲食區：開關直接看得到（不用點開「其他」），開著的時候下面接飲食目標
function dietCardHtml() {
  const st = diet().settings;
  const today = dayTypeFor(todayKey()).type;
  return `
    <div class="card feat-card feat-diet">
      <label class="feat-row">
        <span class="feat-main"><b>${L(`飲食紀錄`, `Food tracking`)}</b><small>${dietOn() ? L(`開著。關掉後只剩運動，資料都會留著`, `On. Turn off to keep only training. Your data stays`) : L(`關著，現在只記運動。打開就多一個飲食分頁`, `Off, so only training is tracked. Turn on to get the Food tab`)}</small></span>
        <input type="checkbox" class="switch" id="feat-diet" role="switch"${dietOn() ? ' checked' : ''}>
      </label>
    </div>
    ${dietOn() ? `<button type="button" class="card plan-link me-link" data-action="diet-settings" style="${typeStyle(today)}">
      <span class="plan-link-ico me-goal-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8"/></svg></span>
      <span class="plan-link-main"><b>${L(`飲食目標與日子類型`, `Food targets & day types`)}</b><span>${L(`${st.order.length} 種日子 · 今天${esc(typeName(today))} ${st.types[today].kcal} kcal`, `${st.order.length} day types · today ${esc(typeName(today))} ${st.types[today].kcal} kcal`)}</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>` : ''}`;
}

/* ---------- 目標：每週幾次、某個動作想做到多重 ---------- */
const liftGoals = () => (state.features && state.features.lifts) || [];
// 一個重量目標現在的狀況（重量都換成那個動作現在用的單位）
function liftInfo(g) {
  const u = exUnit(g.ex);
  const target = Math.round((convert(g.w, g.u, u) ?? g.w) * 100) / 100, from = convert(g.from, g.u, u) ?? 0;
  const best = bestWeight(g.ex), cur = best ? best.w : 0;
  let doneAt = null; // 第一次做到目標重量的那次訓練
  if (cur >= target) {
    const hit = state.sessions.find((s) => s.items.some((it) => it.exId === g.ex && it.sets.some((x) => (convert(x.w, itUnit(s, it), u) ?? 0) >= target)));
    doneAt = hit ? hit.startedAt : null;
  }
  const pct = cur >= target ? 1 : target > from ? Math.max(0, Math.min(1, (cur - from) / (target - from))) : 0;
  return { ex: g.ex, name: exById(g.ex).name, u, target, from, cur, left: Math.max(0, Math.round((target - cur) * 100) / 100), pct, doneAt };
}
const liftBarHtml = (pct, done) => `<div class="lift-bar${done ? ' done' : ''}" aria-hidden="true"><i style="width:${Math.round(pct * 100)}%"></i></div>`;
const liftText = (g) => (g.doneAt ? L(`${md(g.doneAt)} 達成了`, `Reached on ${md(g.doneAt)}`) : g.cur ? L(`最重 ${fmtW(g.cur)} ${g.u}，還差 ${fmtW(g.left)} ${g.u}`, `Best ${fmtW(g.cur)} ${g.u}, ${fmtW(g.left)} ${g.u} to go`) : L(`還沒有紀錄`, `No records yet`));
// 動作進度總覽最上面的小卡：有訂重量目標才出現
function liftCardHtml() {
  const gs = liftGoals().map(liftInfo);
  if (!gs.length) return '';
  return `<button type="button" class="card lift-card" data-action="goal-open">
    <span class="lift-card-t">${L(`重量目標`, `Lift goals`)}<span class="chev" aria-hidden="true">›</span></span>
    ${gs.map((g) => `<span class="lift-row"><span class="lift-top"><b>${esc(g.name)}</b><span class="num">${fmtW(g.target)} ${g.u}</span></span>${liftBarHtml(g.pct, g.doneAt)}<small>${g.doneAt ? emo('🎯 ') : ''}${liftText(g)}</small></span>`).join('')}
  </button>`;
}
function openGoalModal() {
  const cur = perWeek(), days = planWeek(), own = !!state.features.goal;
  const friends = !!(window.cloud && window.cloud.signedIn() && window.cloud.social.get() && window.cloud.social.get().links.some((l) => l.ok));
  const gs = liftGoals().map(liftInfo);
  // 可以選的動作：現在課表裡的（照課表順序）、還沒訂目標的
  const ids = [...new Set(prog().days.flatMap((d) => d.items.map((it) => it[0])))].filter((id) => prog().exercises[id] && !gs.some((g) => g.ex === id));
  const opt = (id) => { const b = bestWeight(id); return `<option value="${esc(id)}">${esc(exById(id).name)}${b && b.w ? `（${L('最重', 'best')} ${fmtW(b.w)} ${exUnit(id)}）` : ''}</option>`; };
  openModal(`
    <div class="row"><h2 style="margin:0">${L(`我的目標`, `My goals`)}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <div class="goal-sec">${L(`每週目標`, `Weekly goal`)}</div>
    <p class="small muted" style="margin:2px 0 10px">${L(`一週想練幾次？重訓和其他運動都算。`, `How many workouts a week? Lifting and other activities both count.`)}</p>
    <div class="goal-pick" role="radiogroup" aria-label="${L(`每週幾次`, `Times a week`)}">
      ${Array.from({ length: GOAL_MAX }, (_, i) => i + 1).map((n) => `<button type="button" role="radio" aria-checked="${n === cur}" class="goal-opt${n === cur ? ' active' : ''}" data-action="goal-set" data-v="${n}"><b class="num">${n}</b>${EN ? '' : '<small>次</small>'}</button>`).join('')}
    </div>
    ${days && cur !== days ? `<button type="button" class="btn btn-ghost btn-block" style="margin-top:12px" data-action="goal-set" data-v="">${L(`跟課表一樣（${days} 次）`, `Same as my program (${days})`)}</button>` : `<p class="small muted" style="margin:10px 0 0">${L(`現在跟課表的天數一樣（${days} 次）。`, `Currently the same as your program (${days} days).`)}</p>`}
    <div class="goal-sec">${L(`重量目標`, `Lift goals`)}</div>
    <p class="small muted" style="margin:2px 0 10px">${L(`挑一個動作，訂一個想做到的重量（最多 ${LIFT_MAX} 個）。做到的那天會幫你慶祝。`, `Pick an exercise and a weight you want to reach (up to ${LIFT_MAX}). We'll celebrate the day you hit it.`)}</p>
    ${gs.map((g) => `<div class="lift-row lift-mine"><div class="lift-top"><b>${esc(g.name)}</b><span class="num">${fmtW(g.target)} ${g.u}</span><button type="button" class="icon-btn" data-action="lift-del" data-id="${esc(g.ex)}" aria-label="${L(`拿掉 ${esc(g.name)} 的目標`, `Remove the ${esc(g.name)} goal`)}">✕</button></div>${liftBarHtml(g.pct, g.doneAt)}<small>${liftText(g)}</small></div>`).join('')}
    ${gs.length >= LIFT_MAX ? '' : ids.length ? `<div class="lift-add">
      <select class="inp" id="lift-ex" aria-label="${L(`動作`, `Exercise`)}">${ids.map(opt).join('')}</select>
      <div class="lift-add-w"><input class="inp num" id="lift-w" type="number" inputmode="decimal" min="1" max="2000" step="0.5" placeholder="${L(`目標重量`, `Target weight`)}" aria-label="${L(`目標重量`, `Target weight`)}"><span id="lift-u">${exUnit(ids[0])}</span>
        <button type="button" class="btn btn-primary" data-action="lift-add">${L(`加入`, `Add`)}</button></div>
    </div>` : `<p class="small muted">${L(`課表裡沒有可以選的動作了。`, `No more exercises in your program to pick.`)}</p>`}
    <p class="small muted goal-note">${friends ? L(`好友看得到你的每週目標、這週練了幾次和重量目標的進度；每週沒達標的話，他們可以貼貼紙吐槽你。`, `Friends can see your weekly goal, how many you've done this week and your lift goal progress. Miss a week and they can tease you with a sticker.`) : L(`達標的那幾週會算進「連續達標」。`, `Weeks you hit it count toward your streak.`)}</p>`);
}
function addLiftGoal() {
  const id = $('#lift-ex').value, w = Math.round(+$('#lift-w').value * 100) / 100;
  const u = exUnit(id), best = bestWeight(id), cur = best ? best.w : 0;
  if (!prog().exercises[id]) return;
  if (!(w > 0 && w <= 2000)) { toast(L('填一個目標重量', 'Enter a target weight')); $('#lift-w').focus(); return; }
  if (w <= cur) { toast(L(`你已經做到 ${fmtW(cur)} ${u} 了，訂重一點`, `You've already done ${fmtW(cur)} ${u}. Aim higher`)); $('#lift-w').focus(); return; }
  state.features.lifts = [...liftGoals().filter((g) => g.ex !== id), { ex: id, w, u, from: cur, at: Date.now() }].slice(-LIFT_MAX);
  saveState();
  render();
  openGoalModal();
  toast(L(`重量目標：${exById(id).name} ${fmtW(w)} ${u}`, `Lift goal: ${exById(id).name} ${fmtW(w)} ${u}`));
}
function delLiftGoal(id) {
  state.features.lifts = liftGoals().filter((g) => g.ex !== id);
  if (!state.features.lifts.length) delete state.features.lifts;
  saveState();
  render();
  openGoalModal();
}
document.addEventListener('change', (e) => { if (e.target.id === 'lift-ex') $('#lift-u').textContent = exUnit(e.target.value); });
function setGoal(v) {
  const n = Math.round(+v);
  if (n >= 1 && n <= GOAL_MAX) state.features.goal = n; else delete state.features.goal;
  saveState();
  closeModal();
  render();
  toast(L(`每週目標：${perWeek()} 次`, `Weekly goal: ${perWeek()}`));
}

// 「我的」下半部：少用的功能收成清單，清除、刪除帳號放最下面
function settingsHtml() {
  const row = (attrs, label, sub = '', cls = '') => `<button type="button" class="me-row${cls}" ${attrs}><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><span class="chev" aria-hidden="true">›</span></button>`;
  // 說明頁在同一個視窗打開（頁首有返回鍵）；英文直接跳到英文那段
  const link = (href, label) => `<a class="me-row" href="${href}${EN ? '#en' : ''}"><span>${label}</span><span class="chev" aria-hidden="true">›</span></a>`;
  const signedIn = window.cloud && window.cloud.signedIn();
  return `
    <div class="me-folds">
    ${friendSettingsHtml()}
    ${meFold('more', L(`其他`, `More`), L(`意見回饋、備份`, `Feedback, backup`), `
    <div class="me-list">
      ${row('data-action="cloud-fb"', L('意見回饋', 'Send feedback'))}
      ${window.cloud && window.cloud.isAdmin && window.cloud.isAdmin() ? row('data-action="cloud-fb-list"', L('看大家的回饋（管理者）', 'See everyone\'s feedback (admin)')) : ''}
      ${row('data-action="export"', L('匯出備份', 'Export backup'), signedIn ? '' : L('沒登入時紀錄只在這支手機，換手機前記得匯出', 'Not signed in: records are only on this phone. Export before changing phones'))}
      ${row('data-action="import"', L('匯入備份', 'Import backup'))}
      ${link('privacy.html', L('隱私權政策', 'Privacy policy'))}
      <a class="me-row" href="#welcome"><span>${L('看介紹頁', 'See the intro page')}</span><span class="chev" aria-hidden="true">›</span></a>
    </div>`)}
    ${meFold('data', L(`帳號與資料`, `Account & data`), signedIn ? L(`清除紀錄、刪除帳號`, `Delete records or account`) : L(`清除所有紀錄`, `Delete all records`), `
    <div class="me-list">
      ${row('data-action="wipe"', L('清除所有紀錄', 'Delete all records'), '', ' danger')}
      <div id="cloud-acct-del">${window.cloud ? window.cloud.acctHtml() : ''}</div>
      ${link('delete-account.html', L('刪除帳號說明', 'About deleting your account'))}
    </div>`)}
    </div>
    <p class="small muted me-foot"><span data-action="vp-report">Isaac Lab</span> · <a href="mailto:isaaclab.dev@gmail.com" style="color:inherit">isaaclab.dev@gmail.com</a></p>`;
}

/* ---------- 匯出課表：文字（貼給朋友、自己留底）或檔案；兩種都能從「匯入」讀回來 ---------- */
// 每行「動作 組數x次數 重量（備註）」，跟 programFromText 讀得懂的寫法一樣
function programText(p = prog()) {
  const out = [p.title];
  if (p.subtitle && planSub(p) === p.subtitle) out.push(p.subtitle);
  for (const d of p.days) {
    out.push('', `【${d.name}】${d.focus || ''}`);
    if (isActDay(d)) { out.push(d.act.types.map((t) => ACT_TYPES[t].name).join('、') + (d.act.wd != null ? `（${L(`每週${WD_NAMES[d.act.wd]}`, `every ${WD_NAMES[d.act.wd]}`)}）` : '')); continue; }
    let chain = -1, pos = 0; // 超級組寫成 A1、A2（同一個字母輪流做）
    d.items.forEach(([id, n, r, o], i) => {
      const ex = exById(id), w = currentW(id);
      const inSs = (o && o.ss) || (i > 0 && itemOpts(d.items[i - 1]).ss);
      if (inSs) { if (i > 0 && itemOpts(d.items[i - 1]).ss) pos++; else { chain++; pos = 1; } }
      const label = inSs ? `${String.fromCharCode(65 + (chain % 26))}${pos} ` : '';
      const drop = o && o.drop ? `；${L(`遞減 ${o.drop[0].r} 下`, `drop set ${o.drop[0].r}`)}` : '';
      const note = `${(ex.note || '').replace(/\s*\n\s*/g, '；')}${drop}`.replace(/^；/, '');
      out.push(`${label}${ex.name} ${n}x${r}${w ? ` ${fmtW(w)}${exUnit(id)}` : ''}${note ? `（${note}）` : ''}`);
    });
  }
  for (const n of p.notes) if (n.title || n.body) out.push('', n.title, n.body);
  return out.join('\n').trim() + '\n';
}
// 檔案：課表本身加上每個動作現在的重量，別人匯入後從同樣的重量開始
function programFile(p = prog()) {
  const exercises = Object.fromEntries(Object.entries(p.exercises).filter(([id]) => p.days.some((d) => d.items.some((it) => it[0] === id)))
    .map(([id, ex]) => [id, { ...ex, unit: exUnit(id), ...(currentW(id) ? { w: currentW(id) } : {}) }]));
  return JSON.stringify({ app: 'fit-app', kind: 'program', exportedAt: Date.now(), program: { ...p, exercises } }, null, 1);
}
function openPlanExport() {
  openModal(`
    <div class="row"><h2 style="margin:0">${L(`匯出課表`, `Export program`)}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <p class="small muted" style="margin:6px 0 12px">${L(`傳給朋友或自己留一份。對方在「我的課表 → 匯入」貼上或選檔案就能用，不需要 AI。只有課表，不含你的訓練紀錄。`, `Send it to a friend or keep a copy. They paste it or pick the file under My program → Import. No AI needed. It's just the program, without your workout records.`)}</p>
    <textarea class="inp px-text" id="px-text" readonly aria-label="${L(`課表文字`, `Program text`)}">${esc(programText())}</textarea>
    <div class="btn-row" style="margin-top:12px">
      <button type="button" class="btn btn-ghost" data-action="plan-export-file">${L(`下載檔案`, `Download file`)}</button>
      <button type="button" class="btn btn-primary" data-action="plan-export-copy" style="flex:2">${L(`複製文字`, `Copy text`)}</button>
    </div>`);
}
async function copyPlanText(btn) {
  const box = $('#px-text');
  try { await navigator.clipboard.writeText(box.value); btn.textContent = L('已複製 ✓', 'Copied ✓'); toast(L('課表複製好了', 'Program copied')); }
  catch (e) { box.focus(); box.select(); toast(L('不能自動複製，文字已經全選，請自己按複製', 'Couldn\'t copy automatically. The text is selected, copy it yourself')); }
}
function downloadPlanFile() {
  const blob = new Blob([programFile()], { type: 'application/json' });
  const a = document.createElement('a');
  const name = prog().title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30) || 'program';
  a.href = URL.createObjectURL(blob);
  a.download = `${L(`課表_${name}.json`, `Program_${name}.json`)}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(L('課表檔下載好了', 'Program file downloaded'));
}

function exportData() {
  const blob = new Blob([JSON.stringify({ ...state, active: null, exportedAt: Date.now() }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${L(`FitApp備份_${ymd(Date.now()).replaceAll('-', '')}.json`, `FitApp-backup_${ymd(Date.now()).replaceAll('-', '')}.json`)}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(L('已匯出備份檔', 'Backup exported'));
}

// 備份檔是外部資料：只留下認得的欄位，id 類欄位限制成安全字元
function cleanSession(s) {
  const safeId = (v) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : null);
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
  if (!s || !safeId(s.id) || !safeId(s.dayId) || !num(s.startedAt) || !Array.isArray(s.items)) return null;
  const items = s.items
    .filter((it) => it && safeId(it.exId) && Array.isArray(it.sets))
    .map((it) => ({
      exId: it.exId,
      ...(it.unit === 'kg' || it.unit === 'lb' ? { unit: it.unit } : {}),
      target: num(it.target) || 10,
      ...(it.ss === true ? { ss: true } : {}),
      sets: it.sets.filter((x) => x && num(x.r)).map((x) => {
        const d = Array.isArray(x.d) ? x.d.filter((y) => y && num(y.r)).slice(0, 3).map((y) => ({ w: num(y.w), r: Math.round(y.r) })) : [];
        return { w: num(x.w), r: Math.round(x.r), ...(d.length ? { d } : {}) };
      }),
    }))
    .filter((it) => it.sets.length);
  return {
    id: s.id,
    dayId: s.dayId,
    dayName: typeof s.dayName === 'string' ? s.dayName.slice(0, 20) : undefined,
    programId: safeId(s.programId) || prog().id,
    unit: s.unit === 'lb' ? 'lb' : 'kg',
    startedAt: s.startedAt,
    endedAt: num(s.endedAt) && s.endedAt >= s.startedAt ? s.endedAt : s.startedAt,
    note: typeof s.note === 'string' ? s.note.slice(0, 2000) : '',
    mood: Number.isInteger(s.mood) && s.mood >= 0 && s.mood < MOODS.length ? s.mood : null,
    items,
  };
}

/* ---------- 匯入課表：貼上任何格式的文字，AI 整理成課表；或貼上別的 AI 轉好的 JSON ---------- */
const PLAN_TEXT_MAX = 8000;
let planImportText = '';
let planImportDraft = null;
let planImportMode = ''; // 'notes'：只補備註

// 「用自己的 AI 轉換」複製的指令：貼給 ChatGPT / Gemini，後面接上課表
const PLAN_PROMPT = `${L(`請把我貼在最後的健身課表轉成下面的 JSON 格式，只回 JSON，不要其他文字。`, `Turn the workout program I paste at the end into the JSON format below. Reply with JSON only, no other text.`)}
${L(`規則：`, `Rules:`)}
${L(`- exercises：每個動作一個。key 用英文小寫加連字號（例如 lat-pulldown）；name 動作名稱（照我的叫法）；muscle 主要肌肉，盡量寫到部位（例如 胸大肌上束、背闊肌、後三角肌、二頭肌長頭）；group 只能是 ${GROUPS.join(L('、', ', '))}；note 這個動作的備註（插銷或座椅格數、動作要點、單邊、節奏等，照我寫的，100 字內），沒有就省略；unit 重量用磅填 "lb"，其他一律填 "kg"；w 這個動作目前用的重量（只填數字，寫了好幾個就填最重的），沒寫就省略`, `- exercises: one per exercise. key in lowercase English with hyphens (e.g. lat-pulldown); name the exercise name (as I call it); muscle the main muscle, as specific as possible (e.g. upper chest, lats, rear delts, biceps long head); group must be one of ${GROUPS.map(groupName).join(', ')}; note any note for this exercise (seat or pin setting, form cues, one side, tempo, as I wrote it, under 100 characters), omit if none; unit "lb" if the weight is in pounds, otherwise "kg"; w the weight currently used (number only; if several, the heaviest), omit if not given`)}
${L(`- days：每個訓練日一個，照順序。id 用英文小寫（例如 push1）；name 這天的名稱；focus 練的部位；items 是 [動作 key, 組數, 次數]，組數 1–10、次數 1–50，次數寫範圍（8-12）就填較大的數字；遞減組（例如 6×8 接著 2×10）在後面加第 4 格 {"drop":[{"r":10,"w":2}]}（遞減那段的次數、重量，可以有好幾段）；跟下一個動作做超級組（輪流做）就在第 4 格加 "ss":true`, `- days: one per training day, in order. id in lowercase English (e.g. push1); name the day's name; focus the body parts; items are [exercise key, sets, reps], sets 1–10, reps 1–50, for a range (8-12) use the larger number; for a drop set (e.g. 6×8 then 2×10) add a 4th item {"drop":[{"r":10,"w":2}]} (reps and weight of each drop, can be several); for a superset with the next exercise (alternating) add "ss":true to the 4th item`)}
${L(`- 同一個動作出現在不同天，用同一個 key`, `- Use the same key when an exercise appears on different days`)}
${L(`- notes：設計理念、動作要點等說明，格式 [{"title": "標題", "body": "內容"}]，不要丟掉原文的說明`, `- notes: explanations like design rationale or form cues, as [{"title": "Title", "body": "Text"}]. Don't drop any explanation from the original`)}
${L(`- 不要自己新增我沒寫的動作或訓練日`, `- Don't add exercises or training days I didn't write`)}
${L(`範例：`, `Example:`)}
${L(`{"title":"推拉二分化","subtitle":"一週四練 · 每次 12 組","exercises":{"lat-pulldown":{"name":"闊背下拉","muscle":"背闊肌","group":"背部","unit":"kg"},"lateral-raise":{"name":"側平舉","muscle":"中三角肌","group":"肩膀","note":"慢放","unit":"kg","w":6}},"days":[{"id":"pull1","name":"拉1","focus":"背 ＋ 二頭","items":[["lat-pulldown",4,12]]},{"id":"push1","name":"推1","focus":"胸 ＋ 肩","items":[["lateral-raise",2,8,{"drop":[{"r":10,"w":2}]}]]}],"notes":[{"title":"設計理念","body":"……"}]}`, `{"title":"Push/pull split","subtitle":"4 days a week · 12 sets each","exercises":{"lat-pulldown":{"name":"Lat pulldown","muscle":"Lats","group":"Back","unit":"kg"},"lateral-raise":{"name":"Lateral raise","muscle":"Side delts","group":"Shoulders","note":"Slow lowering","unit":"kg","w":6}},"days":[{"id":"pull1","name":"Pull 1","focus":"Back + biceps","items":[["lat-pulldown",4,12]]},{"id":"push1","name":"Push 1","focus":"Chest + shoulders","items":[["lateral-raise",2,8,{"drop":[{"r":10,"w":2}]}]]}],"notes":[{"title":"Design","body":"…"}]}`)}

${L(`我的課表：`, `My program:`)}
`;

// 貼上的是 JSON（別的 AI 轉好的、課表檔、備份檔）就直接讀，不用 AI
function programFromJson(text) {
  const t = text.trim().replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let o;
  try { o = JSON.parse(t.slice(a, b + 1)); } catch (e) { return null; }
  if (o && o.program && typeof o.program === 'object') o = o.program; // 備份檔
  if (!o || typeof o !== 'object') return null;
  // 有些 AI 會把 exercises 寫成陣列
  if (Array.isArray(o.exercises)) {
    o.exercises = Object.fromEntries(o.exercises.filter((x) => x && (x.key || x.id)).map((x) => [x.key || x.id, x]));
  }
  if (Array.isArray(o.days)) {
    o.days = o.days.map((d, i) => d && {
      ...d,
      id: typeof d.id === 'string' && /^[\w-]{1,40}$/.test(d.id) ? d.id : `d${i + 1}`,
      items: Array.isArray(d.items) ? d.items.map((it) => (Array.isArray(it) ? it : it && [it.key || it.id, it.sets, it.reps, it.opts || { drop: it.drop, ss: it.ss }])) : [],
    });
  }
  return cleanProgram(o);
}

// 套用前整理：跟目前課表同名的動作沿用原本的代號（進度接著算），撞名的代號換掉；沒寫單位的動作用公斤
function adoptProgram(p) {
  const cur = prog();
  const byName = new Map(Object.entries(cur.exercises).map(([id, ex]) => [ex.name.trim(), id]));
  const taken = new Set(Object.keys(cur.exercises));
  const fresh = (id, used) => { let k = id, n = 2; while (used.has(k)) k = `${id.slice(0, 36)}-${n++}`; return k; };
  const exMap = {};
  const exercises = {};
  let kept = 0;
  for (const [id, ex] of Object.entries(p.exercises)) {
    const same = byName.get(ex.name.trim()) || Object.keys(cur.exercises).find((x) => ptKey(cur.exercises[x].name) === ptKey(ex.name)) || Object.keys(cur.exercises).find((x) => sameEx(cur.exercises[x].name, ex.name)); // 跟 mergeSameName 同一套
    const nid = same && !exercises[same] ? same : fresh(id, new Set([...taken, ...Object.keys(exercises)]));
    if (nid === same) kept++;
    exMap[id] = nid;
    exercises[nid] = { ...ex, unit: ex.unit || (same && cur.exercises[same].unit) || 'kg' };
  }
  const dayByName = new Map(cur.days.map((d) => [d.name.trim(), d.id]));
  const usedDays = new Set(cur.days.map((d) => d.id));
  const newDays = new Set();
  const days = p.days.map((d) => {
    const same = dayByName.get(d.name.trim());
    const id = same && !newDays.has(same) ? same : fresh(d.id, new Set([...usedDays, ...newDays]));
    newDays.add(id);
    return { ...d, id, items: d.items.map(([x, ...rest]) => [exMap[x], ...rest]) };
  });
  return { program: { ...p, exercises, days }, kept };
}

/* ---------- 課表文字 → 課表（App 自己讀，不用 AI） ----------
   讀得懂的寫法：一行標題是訓練日，下面每行一個動作加組數次數。組數次數可以寫成
   4x10、4×10、4*10、3組12下、四組十下、12下3組、12下x3、3 sets of 10、60kg×8×4（重量×次數×組數）、3x10x60kg、
   8/8/6/6（每組幾下）、3組60秒、3組力竭，或用 Tab／| 分開的表格；一行可以寫好幾個動作（用頓號、逗號、＋分開）。
   讀不出來（動作不到 2 個、或一段一段的文字比動作多）回傳 null，交給 AI。 */
const PT_GROUPS = [ // 由上往下，先對到先算
  ['背部', /直臂|聳肩|straight-?arm|shrug/i],
  ['核心', /核心|腹|棒式|平板支撐|仰臥起坐|舉腿|抬腿|死蟲|鳥狗|俄羅斯|登山|懸垂|側平板|伐木|轉體|V字(?!.*(?:划船|下拉))|plank|crunch|sit-?ups?|\babs?\b|leg raise|dead ?bug|russian|mountain climber|hollow/i],
  ['肩膀', /肩|三角|過頭推舉|軍推|直立划船|反向蝴蝶|俯身飛鳥|後束|upright row|側平舉|側舉|前平舉|面拉|臉拉|反向飛鳥|阿諾|shoulder|lateral raise|front raise|face ?pull|rear delt|reverse fl|delt|overhead press|\bohp\b|arnold|military/i],
  ['三頭肌', /三頭/],
  ['臀腿', /臀|驢踢|後踢|glute/i],
  ['三頭肌', /碎顱|過頭(?!.*蹲)|下壓|法式|臂屈伸|撐體|雙槓|窄握(?!.*(?:下拉|划船|引體))|triceps?|push-?down|skull|\bdips?\b|kickback|close-?grip/i],
  ['臀腿', /腿|臀|蹲|四頭|哈克|保加利亞|箭步|弓步|外展|內收|舉踵|早安|硬舉|弓箭|提踵|髖|橋|登階|蚌殼|squat|deadlift|\brdl\b|lunge|\blegs?\b|glute|hip|calf|calves|hamstring|quad|step-?up/i],
  ['二頭肌', /二頭|彎舉|牧師椅|槌舉|錘舉|curl|biceps?|preacher/i],
  ['背部', /背|划船|下拉|引體|山羊|羅馬椅|\brows?\b|pull-?ups?|chin-?ups?|pull ?downs?|pullover|\blats?\b|back/i],
  ['胸肌', /胸|臥推|飛鳥|伏地挺身|俯臥撐|平板|蝴蝶機|上斜|下斜|bench|chest|fly|flies|flye|push-?ups?|\bpec|incline|decline|press/i],
  ['肩膀', /推舉/],
];
// 簡體字的動作名稱也猜得出肌群（只拿來比對，不改使用者寫的名字）
const PT_S2T = { 卧: '臥', 飞: '飛', 鸟: '鳥', 体: '體', 举: '舉', 头: '頭', 弯: '彎', 压: '壓', 绳: '繩', 杠: '槓', 铃: '鈴', 哑: '啞', 双: '雙', 侧: '側', 桥: '橋', 机: '機', 卷: '捲', 夹: '夾', 悬: '懸', 轮: '輪', 撑: '撐', 髋: '髖', 后: '後', 锤: '錘', 罗: '羅', 亚: '亞', 驴: '驢', 蚌: '蚌', 壳: '殼', 阶: '階', 耸: '聳', 臂: '臂', 练: '練', 训: '訓' };
const ptS2t = (s) => String(s).replace(/[\u4e00-\u9fff]/g, (c) => PT_S2T[c] || c);
// 以前猜不出來、存成「其他」的動作，現在猜得到就歸好（只做一次；登入的等雲端讀完才做，不會蓋掉另一台剛改的課表）
function regroupOnce() {
  if (state.fixes.includes('regroup-1')) return;
  state.fixes.push('regroup-1');
  let n = 0;
  for (const p of [prog(), ...(state.archived || [])]) for (const ex of Object.values(p.exercises)) {
    const g = ex.group === '其他' ? ptGroup(ex.name) : '其他';
    if (g !== '其他') { ex.group = g; n++; }
  }
  if (n) { saveState(); render(); } // 沒東西要改就別存：全新的人一存檔，會被當成用過的人，跳過第一次設定
}
const ptGroup = (name) => (PT_GROUPS.find(([, re]) => re.test(ptS2t(name))) || ['其他'])[0];
const ptKey = (n) => String(n || '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const PT_CN = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function ptCn(s) { // 四 → 4、十二 → 12、二十 → 20
  const i = s.indexOf('十');
  if (i < 0) return s.length === 1 ? PT_CN[s] : null;
  const a = i === 0 ? 1 : PT_CN[s.slice(0, i)], b = i === s.length - 1 ? 0 : PT_CN[s.slice(i + 1)];
  return a != null && b != null ? a * 10 + b : null;
}
// 全形轉半形、各種乘號都變 x、「四組十下」的國字變數字
const ptNorm = (raw) => String(raw).normalize('NFKC').replace(/[\uFE0E\uFE0F\u200B-\u200D]/g, '').replace(/\*\*|__/g, '').replace(/[×✕✖]/g, 'x').replace(/组/g, '組')
  .replace(/(\d{1,2})\s*[-~–]\s*(\d{1,2})(?=\s*(?:組|sets?\b))/gi, (m, a, b) => Math.max(a, b)) // 3-4組 → 4組
  .replace(/(\S)\s*\*\s*(?=\d)/g, '$1x')
  .replace(/(^|[^最後每第這那前同上下一二兩三四五六七八九十])([一二兩三四五六七八九十]{1,3})(?=\s*(?:組|下(?![拉壓斜背肢半胸])|次))/g, (m, p, n) => p + (ptCn(n) || n)); // 不用 lookbehind：舊版 iPhone 不支援
const PT_R = '(\\d{1,3})(?:\\s*(?:[-~–—到至]|to)\\s*(\\d{1,3}))?'; // 次數，可以是範圍（8-12 取大的）
const PT_DOWN = '下(?![拉壓斜背肢半胸])'; // 「10 下」的下，不是「下拉」「下壓」的下
const PT_U = '(kg|公斤|lbs?|磅)';
const PT_GLUE = '(?:[x,、\\s]|每組|各|of)*';
const ptUnit = (u) => (/lb|磅/i.test(u) ? 'lb' : 'kg');
const ptHi = (a, b) => Math.max(+a, +(b || 0));
const ptFlip = (s, r) => (s > r && s >= 6 && r <= 6 ? [r, s] : [s, r]); // 「10x3」是 3 組 10 下
const PT_PATS = [ // 由上往下試，先對到先算；每個回傳 { sets, reps, w?, unit?, tnote? }
  [new RegExp(`(?:^|[^\\d.])(\\d{1,2})\\s*x\\s*${PT_R}\\s*x\\s*(\\d+(?:\\.\\d+)?)\\s*${PT_U}`, 'i'), (m) => ({ sets: +m[1], reps: ptHi(m[2], m[3]), w: +m[4], unit: ptUnit(m[5]) })], // 3x10x60kg
  [new RegExp(`(?:^|[^\\d.x])(\\d+(?:\\.\\d+)?)\\s*${PT_U}?\\s*x\\s*(\\d{1,2})\\s*x\\s*(\\d{1,2})(?![\\d.])`, 'i'), (m) => { // 60kg x 8 x 4：重量 × 次數 × 組數
    const [reps, sets] = +m[3] <= 6 && +m[4] > +m[3] ? [+m[4], +m[3]] : [+m[3], +m[4]];
    return { sets, reps, w: +m[1], unit: m[2] ? ptUnit(m[2]) : undefined };
  }],
  [new RegExp(`(\\d{1,2})\\s*(?:組|sets?|x)\\s*${PT_GLUE}(\\d{1,3})\\s*(秒鐘?|secs?|s|分鐘?|mins?)(?![a-z])`, 'i'), (m) => ({ sets: +m[1], reps: Math.min(+m[2], 50), tnote: `${L('每組 ', '')}${m[2]} ${/分|min/i.test(m[3]) ? L('分鐘', 'min') : L('秒', 'sec')}` })], // 3組60秒
  [new RegExp(`(\\d{1,2})\\s*(?:組|sets?|x)\\s*${PT_GLUE}(力竭|amrap|max|最大)`, 'i'), (m) => ({ sets: +m[1], reps: 10, tnote: /力竭|最大/.test(m[2]) ? L('做到力竭', 'To failure') : 'AMRAP' })],
  [new RegExp(`${PT_R}\\s*rm\\s*[x,、\\s]*(\\d{1,2})\\s*(?:組|sets?)`, 'i'), (m) => ({ sets: +m[3], reps: ptHi(m[1], m[2]) })], // 8RM 4組
  [new RegExp(`(\\d{1,2})\\s*組\\s*${PT_GLUE}${PT_R}\\s*(?:${PT_DOWN}|次|reps?|rm)?`, 'i'), (m) => ({ sets: +m[1], reps: ptHi(m[2], m[3]) })], // 3組12下
  [new RegExp(`${PT_R}\\s*(?:${PT_DOWN}|次|reps?)\\s*[x,、\\s]*(\\d{1,2})\\s*(?:組|sets?)`, 'i'), (m) => ({ sets: +m[3], reps: ptHi(m[1], m[2]) })], // 12下3組
  [new RegExp(`${PT_R}\\s*(?:${PT_DOWN}|次|reps?)\\s*x\\s*(\\d{1,2})(?![\\d.])`, 'i'), (m) => ({ sets: +m[3], reps: ptHi(m[1], m[2]) })], // 12下x3
  [new RegExp(`(\\d{1,2})\\s*sets?\\s*(?:of|x|,)?\\s*${PT_R}\\s*(?:reps?)?`, 'i'), (m) => ({ sets: +m[1], reps: ptHi(m[2], m[3]) })], // 3 sets of 10
  [new RegExp(`(?:^|[^\\d.])(\\d{1,2})\\s*[-~–]\\s*(\\d{1,2})\\s*x\\s*${PT_R}`, 'i'), (m) => (+m[2] <= 6 ? { sets: +m[2], reps: ptHi(m[3], m[4]) } : { sets: +m[3], reps: +m[2] })], // 2-3x15（組數是範圍）、8-12x3（次數是範圍）
  [new RegExp(`(?:^|[^\\d.])(\\d{1,2})\\s*x\\s*${PT_R}\\s*(?:${PT_DOWN}|次|reps?|rm)?`, 'i'), (m) => { const [sets, reps] = ptFlip(+m[1], ptHi(m[2], m[3])); return { sets, reps }; }], // 4x10
  [/(\d{1,2})((?:\s*[/,、]\s*\d{1,2}){2,}|(?:\s*-\s*\d{1,2}){2,})\s*(?:下|次|reps?)?\s*$/i, (m) => { const n = m[0].match(/\d+/g).map(Number); return { sets: n.length, reps: Math.max(...n) }; }], // 8/8/6/6
];
const PT_DAY = /^(?:day|d)\s*[\da-d]\b|第\s*[一二三四五六七\d]\s*[天日]|^(?:週|周|星期|禮拜)[一二三四五六日天]|^(?:mon|tue|wed|thu|fri|sat|sun)|推|拉|腿|胸|背|肩|臂|臀|上肢|下肢|上半身|下半身|全身|核心|訓練|push|pull|\blegs?\b|upper|lower|full|chest|back|arms?|shoulders?|glutes?|workout|^[a-d]$/i;
const PT_BULLET = /^\s*(?:\[[ xX✓✔]?\]\s*|[-–—•·●○▪■◆▶>#*]+\s*|\(?\d{1,2}[.)、:](?!\d)\s*|[①-⑳]\s*)+/;
const PT_EDGE = '[\\s:：\\-—–|,，、@/+;；]+';
const ptTrim = (s) => s.replace(PT_BULLET, '').replace(/^[^\p{L}\p{N}([]+/u, '').replace(new RegExp(`^${PT_EDGE}|${PT_EDGE}$`, 'g'), '');
// 一行動作 → { name, sets, reps, tnote, rest, w, unit, label, ss }；不是動作回傳 null
function ptExercise(raw, strict = false) { // strict：一定要有完整的組數和次數（一行裡第二個以後的動作用）
  const line = ptNorm(raw);
  let hit, before, after;
  for (const [re, fn] of strict ? PT_PATS.slice(0, -1) : PT_PATS) { // 「8/8/6/6」排最後，一行裡第二個以後的動作不看它（「節奏 3-1-1」不是動作）
    const m = re.exec(line);
    if (!m) continue;
    const at = m.index + (/^\d/.test(m[0]) ? 0 : 1);
    hit = fn(m); before = line.slice(0, at); after = line.slice(m.index + m[0].length);
    break;
  }
  const cells = line.split(/\t+|\s*\|\s*/).map((c) => c.trim()).filter(Boolean);
  if (!hit && !strict && cells.length >= 3 && /^\d{1,2}$/.test(cells[1]) && new RegExp(`^${PT_R}\\s*(?:下|次|reps?)?$`, 'i').test(cells[2])) { // 表格：動作｜組數｜次數
    const r = new RegExp(PT_R).exec(cells[2]);
    hit = { sets: +cells[1], reps: ptHi(r[1], r[2]) }; before = cells[0]; after = cells.slice(3).join(' ');
  }
  if (!hit) { // 只寫了幾組：次數先用 10
    const m = !strict && /(\d{1,2})\s*(?:組|sets?\b)/i.exec(line);
    if (!m || /最後|每|共|總|last|total|each/i.test(line.slice(0, m.index))) return null;
    hit = { sets: +m[1], reps: 10 }; before = line.slice(0, m.index); after = line.slice(m.index + m[0].length);
  }
  let { sets, reps, w, unit } = hit;
  if (!(sets >= 1 && sets <= 10 && reps >= 1 && reps <= 999)) return null;
  if (reps > 50) { hit.tnote = L(`每組 ${reps} 下`, `${reps} reps a set`); reps = 50; } // 課表的次數上限是 50：真正的數字寫在備註
  let name = before.replace(/\|/g, ' '), rest = after.replace(/\|/g, ' ');
  const pull = (s) => s.replace(new RegExp(`@?\\s*(\\d+(?:\\.\\d+)?)\\s*${PT_U}(?![a-z])`, 'i'), (_, n, u) => { if (w == null) { w = +n; unit = ptUnit(u); } return ' '; });
  name = pull(name); rest = pull(rest);
  name = ptTrim(name.replace(/[([]\s*$/, '')); rest = rest.replace(/^\s*[)\]]/, '');
  const ss = /^(?:超級組|super ?set)\s*[:：]?\s*/i.test(name);
  if (ss) name = ptTrim(name.replace(/^(?:超級組|super ?set)\s*[:：]?\s*/i, ''));
  const lab = /^([A-Z])(\d)[.)、:]?\s+(?=\S)/.exec(name); // A1、A2：同一個字母的是超級組
  if (lab) name = name.slice(lab[0].length);
  if (!name) { name = ptTrim(rest); rest = ''; }
  const paren = /^(.*?)\s*\((.+)\)\s*$/.exec(name.trim()); // 「腿推機（插銷第 5 格）」：括號裡的當備註
  let tnote = hit.tnote || '';
  if (paren && paren[1].trim()) { name = paren[1]; tnote = `${tnote} ${paren[2]}`.trim(); }
  name = ptTrim(name.replace(/\s+/g, ' '));
  rest = ptTrim(rest.replace(/^\s*\((.*)\)\s*$/, '$1').replace(/\s+/g, ' ')).replace(/^邊$/, L('每邊', 'each side')).replace(/[()]$/, (c) => (c === '(' ? '' : c));
  if (!name || name.length > 40 || !/[a-z\u3400-\u9fff]/i.test(name)) return null;
  if (/^(?:節奏|tempo|rpe|rir)\b|然後|再來|接著|之後|記得|今天|(?:^|[^\d.])\d{1,2}\s*(?:組|下|次|sets?\b|reps?\b)/i.test(name)) return null; // 像在講話的句子，不是一個動作
  return { name, sets, reps, tnote, rest, w, unit, ss, label: lab ? [lab[1], +lab[2]] : null };
}
function programFromText(text) {
  const head = (raw) => ptTrim(ptNorm(raw).replace(/[【】\[\]「」『』《》]/g, ' ').replace(/^#+/g, '')).trim();
  const rows = [];
  for (const raw0 of String(text || '').replace(/\r/g, '').split('\n')) {
    let raw = raw0;
    if (!raw.trim()) { rows.push({ blank: true }); continue; }
    if (/^[\s|:\-–—=_*#~.]+$/.test(raw)) continue; // 分隔線
    if (/組數|次數|\bsets\b|\breps\b/i.test(raw) && !/\d/.test(raw)) continue; // 表格的欄位名稱
    if (/^\s*(?:#[^\s#]+\s*){2,}$/.test(raw)) continue; // 整行都是 #標籤
    // 「胸：臥推4x8、飛鳥3x12」：冒號前面是訓練日，後面才是動作（「臥推：4組8下」冒號後面直接是數字，不算）
    const inl = /^([^:：]{1,12})[:：]\s*(\S.*)$/.exec(ptNorm(raw));
    if (inl && PT_DAY.test(head(inl[1])) && !/^\d/.test(inl[2]) && ptExercise(inl[2])) { rows.push({ raw: inl[1], header: true }); raw = inl[2]; }
    let ex = ptExercise(raw);
    // 「腿日 深蹲 4x8」：前面是訓練日
    const sp = ex && /^(\S{1,5}[日天]|(?:週|周|星期|禮拜)[一二三四五六日天]|day\s*\d+)\s+(\S.*)$/i.exec(ex.name);
    if (sp) { rows.push({ raw: sp[1], header: true }); ex.name = sp[2]; }
    rows.push({ raw, ex });
    // 一行寫了好幾個動作（「划船 4x10、下拉 4x12」）：後面的各算一個；整行是超級組就連起來
    const chain = [ex];
    let joined = false;
    for (let more; ex && ex.rest && (more = ptExercise(ex.rest, true)); ex = more) {
      ex.rest = '';
      const j = /^(?:ss|super ?set(?: with)?)\s+(?=\S)/i.exec(more.name); // 「下壓 3x12 SS 側平舉 3x15」
      if (j) { more.name = more.name.slice(j[0].length); joined = true; }
      more.ss = false; rows.push({ raw: '', ex: more }); chain.push(more);
    }
    if (chain[0] && (chain[0].ss || joined || /超級組|super ?set/i.test(raw)) && chain.length > 1) chain.forEach((e, i) => { e.ss = i < chain.length - 1; }); else chain.forEach((e) => { if (e) e.ss = false; });
  }
  const nextRow = (i) => { for (let k = i + 1; k < rows.length; k++) if (!rows[k].blank) return rows[k]; return null; };
  // 已經認得的動作（現在和以前的課表、內建的）：沿用它的代號和肌群，進度才接得起來
  const known = new Map();
  const learn = (exs) => { for (const [id, ex] of Object.entries(exs || {})) if (ex && ex.name && !known.has(ptKey(ex.name))) known.set(ptKey(ex.name), [id, ex]); };
  learn(prog().exercises); (state.archived || []).forEach((p) => learn(p.exercises)); learn(DEFAULT_PROGRAM.exercises);
  if (typeof PRESET_EX !== 'undefined') learn(PRESET_EX);
  const exercises = {}, byKey = new Map(), days = [], stray = [];
  let title = '', day = null, lastEx = null, lastItem = null, lastLabel = null, gap = true, nEx = 0;
  const addNote = (ex, t) => { if (t && !(ex.note || '').includes(t)) ex.note = `${ex.note ? `${ex.note}；` : ''}${t}`.slice(0, NOTE_MAX); };
  const newDay = (name, focus = '') => { day = { id: `d${days.length + 1}`, name: name.slice(0, 20), focus: focus.slice(0, 30), items: [] }; days.push(day); lastEx = lastItem = lastLabel = null; gap = false; };
  const splitHead = (h) => {
    const m = /^(.*?)\s*\(\s*(.+?)\s*\)\s*$/.exec(h) || /^(.+?)\s*[:：|—–]\s*(.+)$/.exec(h) || /^(.+?)\s+-\s+(.+)$/.exec(h)
      || /^((?:day|d)\s*[\da-d]+|第\s*\S\s*[天日]|(?:週|周|星期|禮拜)\S)\s+(.+)$/i.exec(h);
    return m && m[1].trim() ? [m[1].trim(), m[2].trim()] : [h, ''];
  };
  rows.forEach((row, i) => {
    if (row.blank) { gap = true; return; }
    if (row.header) { newDay(...splitHead(head(row.raw))); return; }
    if (row.ex) {
      const e = row.ex, key = ptKey(e.name);
      if (!day) newDay('');
      let id = byKey.get(key);
      if (!id) {
        const k = known.get(key);
        id = k && !exercises[k[0]] ? k[0] : `x${byKey.size + 1}`;
        while (exercises[id]) id += 'a';
        exercises[id] = { name: e.name, muscle: k ? k[1].muscle || '' : '', group: k ? k[1].group : ptGroup(e.name), ...(k && k[1].sub ? { sub: k[1].sub } : {}), ...(e.unit ? { unit: e.unit } : {}), ...(e.w ? { w: e.w } : {}) };
        byKey.set(key, id);
      }
      // 「遞減 8 下」：App 匯出的遞減組，讀回來還是遞減組（其他寫法照舊當備註）
      const DROP = /(?:^|[;；]\s*)(?:遞減|drop set)\s*(\d{1,2})\s*下?(?=$|[;；])/i;
      const dm = DROP.exec(e.rest || '') || DROP.exec(e.tnote || '');
      const dropR = dm && +dm[1] >= 1 && +dm[1] <= 50 ? +dm[1] : 0;
      const noDrop = (t) => (dropR && t ? t.replace(DROP, '').replace(/^[;；\s]+/, '') : t);
      addNote(exercises[id], noDrop(e.tnote)); addNote(exercises[id], noDrop(e.rest));
      if (lastItem && lastLabel && e.label && e.label[0] === lastLabel[0] && e.label[1] === lastLabel[1] + 1) lastItem[3] = { ...lastItem[3], ss: true };
      const opt = { ...(e.ss ? { ss: true } : {}), ...(dropR ? { drop: [{ r: dropR }] } : {}) };
      const item = [id, e.sets, e.reps, ...(Object.keys(opt).length ? [opt] : [])];
      day.items.push(item);
      lastEx = exercises[id]; lastItem = item; lastLabel = e.label; gap = false; nEx++;
      return;
    }
    const bh = /^\s*【\s*([^】]+?)\s*】\s*(.*)$/.exec(row.raw); // App 自己匯出的寫法：【名稱】重點
    if (bh) { newDay(bh[1], bh[2].trim()); return; }
    const h = head(row.raw), nx = nextRow(i), norm = ptNorm(row.raw);
    if (/^(?:.{0,6}\s)?(?:休息|rest|off)(?:\s*日|\s*day)?$/i.test(h)) { gap = true; return; } // 休息日不用排進課表
    if (/熱身|暖身|收操|緩和|伸展|有氧|跑步|飛輪|滑步|分鐘|warm|cool ?down|stretch|cardio|treadmill|\bmins?\b/i.test(h)) { stray.push(row.raw.trim()); gap = true; return; } // 熱身、有氧：放進說明
    if (/^(?:以下是|好的|當然|沒問題|這是(?:你|您|一|為)|here(?:'s| is| are)|sure\b|of course|certainly)/i.test(h) && /[:：,，。!！]$|課表|菜單|計畫|plan|program|routine|split/i.test(h)) { gap = true; return; } // AI 回覆的開場白
    if (/祝你|祝您|希望(?:這|對)|如果.{0,12}(?:需要|問題|想).{0,24}(?:告訴我|跟我說|問我)|let me know|good luck|hope this helps|feel free/i.test(h)) { gap = true; return; } // AI 回覆的結尾
    const marked = /^\s*(?:[-–—•·*※>→(]|備註|註|注意|ps\b|p\.s|note|tips?)/i.test(norm);
    if (lastEx && !gap && marked) { addNote(lastEx, h.replace(/^(?:備註|註|注意|ps|p\.s\.?|note|tips?)\s*[:：]?\s*/i, '').replace(/^\((.*)\)$/, '$1')); return; }
    if (h && h.length <= 30 && nx && nx.ex && (gap || PT_DAY.test(h))) { newDay(...splitHead(h)); return; } // 訓練日的標題
    if (!days.length && !title && h && h.length <= 40 && nx && !nx.ex) { title = h.split(/[:：]/).pop().trim() || h; gap = true; return; } // 最上面一行是課表名稱
    stray.push(row.raw.trim()); gap = true;
  });
  const kept = days.filter((d) => d.items.length);
  const prose = stray.filter((s) => s.length > 12).length;
  if (nEx < 2 || !kept.length || prose > nEx) return null;
  kept.forEach((d, i) => { d.id = `d${i + 1}`; if (!d.name) d.name = kept.length === 1 ? L('訓練日', 'Workout') : L(`第 ${i + 1} 天`, `Day ${i + 1}`); });
  const used = new Set(kept.flatMap((d) => d.items.map((it) => it[0])));
  for (const id of Object.keys(exercises)) if (!used.has(id)) delete exercises[id];
  const program = cleanProgram({
    title: title || L('我的課表', 'My program'),
    subtitle: '',
    exercises, days: kept, notes: stray.length ? [{ title: L('說明', 'Notes'), body: stray.join('\n') }] : [],
  });
  return program && { program, other: Object.values(program.exercises).filter((x) => x.group === '其他').length };
}

function planImportHtml(msg = '') {
  return `
    <h2>${L(`匯入課表`, `Import a program`)}</h2>
    <p class="muted small" style="margin:0 0 10px">${L(`貼上課表，每行寫「動作 組數×次數」。會先給你看過再套用。`, `Paste your program, one "exercise sets×reps" per line. You'll see it before it's applied.`)}</p>
    <textarea id="pi-text" rows="9" maxlength="${PLAN_TEXT_MAX}" placeholder="${L(`例如：&#10;推1（胸＋肩＋三頭）&#10;啞鈴上胸推 4×10&#10;側平舉 3×12-15&#10;&#10;拉1（背＋二頭）&#10;闊背下拉 4×10`, `e.g.&#10;Push 1 (chest + shoulders + triceps)&#10;Incline dumbbell press 4×10&#10;Lateral raise 3×12-15&#10;&#10;Pull 1 (back + biceps)&#10;Lat pulldown 4×10`)}">${esc(planImportText)}</textarea>
    <button type="button" class="link-btn small pi-file" data-action="plan-import-file">${L(`或選擇檔案`, `Or choose a file`)}</button>
    <p id="pi-msg" class="small pi-msg${msg ? ' show' : ''}" role="status">${esc(msg)}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="plan-import-go" style="flex:2">${L(`整理課表`, `Convert program`)}</button>
    </div>
    <button type="button" class="btn btn-ghost btn-block" data-action="plan-import-notes-go" style="margin-top:10px">${L(`📝 只補上動作備註（課表不換）`, `📝 Only add exercise notes (keep the program)`)}</button>
    <details class="pi-alt">
      <summary>${L(`用自己的 AI 轉換`, `Convert with your own AI`)}</summary>
      <p class="small muted">${L(`寫法比較隨興、App 讀不出來時用：複製指令，貼到 ChatGPT 或 Gemini，後面接上你的課表，再把它回的內容整段貼回上面。`, `For looser formats the app can't read: copy the instructions into ChatGPT or Gemini, add your program after them, then paste its whole reply back above.`)}</p>
      <button type="button" class="btn btn-ghost btn-block" data-action="plan-import-copy">${L(`複製轉換指令`, `Copy instructions`)}</button>
    </details>`;
}

function openPlanImport(text) {
  if (typeof text === 'string') planImportText = text.slice(0, PLAN_TEXT_MAX);
  planImportMode = '';
  openModal(planImportHtml());
}

function planPreviewHtml(p, kept) {
  const L0 = planImportLocal;
  const canAi = window.cloud && window.cloud.signedIn() && aiMine() !== false && aiOn();
  const local = L0 ? `<div class="pi-local"><p class="small">${L(`App 直接讀出來的，沒有用 AI。`, `Read by the app itself, no AI.`)}${L0.other ? L(`有 ${L0.other} 個動作看不出練哪裡，先放在「其他」，套用後可以到「編輯」裡改。`, ` ${L0.other} exercise(s) couldn't be matched to a muscle group and are under "Other". You can change that under Edit after applying.`) : ''}</p>${canAi ? `<button type="button" class="link-btn small" data-action="plan-import-ai">${L(`讀得不對？改用 AI 整理`, `Not right? Convert with AI instead`)}</button>` : ''}</div>` : '';
  const days = p.days.map((d) => `
    <div class="card ${dayCls(d)} pi-day" style="border-left:6px solid var(--day)">
      ${dayHeadHtml(d)}
      ${planItemsHtml(d.items, (id) => p.exercises[id])}
    </div>`).join('');
  const notes = p.notes.filter((n) => n.title || n.body);
  return `
    <h2>${esc(p.title)}</h2>
    <p class="muted small" style="margin:0 0 10px">${esc(p.subtitle) || `${L(`${p.days.length} 天 · ${Object.keys(p.exercises).length} 個動作`, `${p.days.length} days · ${Object.keys(p.exercises).length} exercises`)}`}</p>
    ${local}
    ${days}
    ${notes.length ? `<p class="small muted" style="margin:8px 2px">${L(`另有說明：`, `Also has notes: `)}${notes.map((n) => esc(n.title || L('說明', 'Note'))).join(L('、', ', '))}</p>` : ''}
    <p class="small" style="margin:10px 2px 0">${L(`套用後會取代目前的「${esc(prog().title)}」，過去的訓練紀錄都會留著。`, `Applying replaces your current "${esc(prog().title)}". Past workouts are kept.`)}${kept ? `${L(`有 ${kept} 個動作跟現在的同名，進度會接著算。`, ` ${kept} exercises have the same name as now, so their progress continues.`)}` : ''}${L(`套用後也可以再按「編輯」調整。`, ` You can tap Edit to adjust it afterwards.`)}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="plan-import-back">${L(`回去修改`, `Go back`)}</button>
      <button type="button" class="btn btn-primary" data-action="plan-import-apply" style="flex:2">${L(`套用課表`, `Apply program`)}</button>
    </div>
    <button type="button" class="btn btn-ghost btn-block" data-action="plan-import-notes" style="margin-top:8px"${notesFor(p).length ? '' : ' disabled'}>${L(`只更新動作備註（課表不換）`, `Only update exercise notes (keep the program)`)}</button>
    <p class="small muted" style="margin:6px 2px 0">${notesFor(p).length
      ? `${L(`同一份課表只是要補上備註就按這個：會把上面 ${notesFor(p).length} 個動作的備註加到現在課表裡對應的動作，其他都不動。`, `Same program and just want the notes? This adds the notes for the ${notesFor(p).length} exercises above to the matching ones in your program. Nothing else changes.`)}`
      : L('這份課表裡沒有讀到能對上現在課表的動作備註。', 'No notes in this program match exercises in your current one.')}</p>`;
}

// 匯入的課表裡每個有備註的動作，對到現在課表的哪個動作：先比名字（測／側 當成一樣），再比同一天同一個位置、名字有一半以上的字一樣
function notesFor(p) {
  const key = (n) => String(n || '').replace(/\s+/g, '').replace(/測/g, '側').toLowerCase();
  const alike = (a, b) => { const x = key(a), y = key(b); const same = [...new Set(x)].filter((c) => y.includes(c)).length; return same * 2 >= Math.min(x.length, y.length); };
  const cur = prog();
  const byName = {};
  for (const [id, ex] of Object.entries(cur.exercises)) if (!byName[key(ex.name)]) byName[key(ex.name)] = id;
  const out = [];
  p.days.forEach((d, di) => d.items.forEach(([nid], ii) => {
    const ex = p.exercises[nid];
    if (!ex || !ex.note) return;
    let id = byName[key(ex.name)];
    if (!id) {
      const cd = cur.days.find((x) => key(x.name).includes(key(d.name)) || key(d.name).includes(key(x.name))) || cur.days[di];
      const it = cd && cd.items[ii];
      if (it && alike(exById(it[0]).name, ex.name)) id = it[0];
    }
    if (!id || !cur.exercises[id]) return;
    const o = out.find((x) => x.id === id); // 同一個動作在不同天有不同的備註：都留著
    if (o) o.note = mergeNote(o.note, ex.note); else out.push({ id, note: ex.note });
  }));
  return out;
}
function notesPreviewHtml(p) {
  const list = notesFor(p);
  const rows = list.map(({ id, note }) => {
    const ex = prog().exercises[id];
    const merged = mergeNote(ex.note, note);
    const same = merged === (ex.note || '');
    return `<li class="np-row${same ? ' np-same' : ''}"><b>${esc(ex.name)}</b>${same ? L(' <span class="muted small">（已經有了）</span>', ' <span class="muted small">(already there)</span>') : ''}<div class="np-note">📝 ${esc(merged).replace(/\n/g, '<br>')}</div></li>`;
  }).join('');
  const n = list.filter(({ id, note }) => mergeNote(prog().exercises[id].note, note) !== (prog().exercises[id].note || '')).length;
  return `
    <h2>${L(`要補上的備註`, `Notes to add`)}</h2>
    <p class="muted small" style="margin:0 0 10px">${list.length ? `${L(`加到「${esc(prog().title)}」裡這些動作，課表、重量、紀錄都不動。你原本寫的備註會留在前面。`, `These go on the exercises in "${esc(prog().title)}". Program, weights and records stay the same. Notes you already wrote stay first.`)}` : L('這份課表裡沒有讀到能對上現在課表的動作備註。', 'No notes in this program match exercises in your current one.')}</p>
    ${list.length ? `<ul class="np-list">${rows}</ul>` : ''}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="plan-import-back">${L(`回去修改`, `Go back`)}</button>
      <button type="button" class="btn btn-primary" data-action="plan-import-notes" style="flex:2"${n ? '' : ' disabled'}>${n ? `${L(`加上 ${n} 個備註`, `Add ${n} notes`)}` : L('沒有要加的', 'Nothing to add')}</button>
    </div>`;
}
function applyImportNotes() {
  const p = planImportDraft;
  if (!p) return;
  let n = 0;
  for (const { id, note } of notesFor(p)) {
    const ex = prog().exercises[id];
    const merged = mergeNote(ex.note, note);
    if (merged !== (ex.note || '')) { ex.note = merged; n++; }
  }
  planImportDraft = null;
  planImportText = '';
  saveState();
  closeModal();
  render();
  toast(n ? `${L(`更新了 ${n} 個動作的備註`, `Updated notes for ${n} exercises`)}` : L('備註都已經是最新的了', 'Notes are already up to date'));
}

function showPlanPreview(raw) {
  const { program, kept } = adoptProgram(raw);
  planImportDraft = program;
  if (planImportMode === 'notes') { openModal(notesPreviewHtml(program)); $('#modal').scrollTop = 0; return; }
  openModal(planPreviewHtml(program, kept));
  $('#modal').scrollTop = 0;
}

async function aiProgram(text) {
  const token = window.cloud && (await window.cloud.idToken());
  if (!token) throw Object.assign(new Error('login'), { status: 401 });
  let res;
  try {
    res = await aiFetch('/program', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ text, lang: LANG }),
    });
  } catch (err) {
    throw Object.assign(new Error('net'), { net: true }); // 連線被切斷（例如切到別的 App）
  }
  if (!res.ok) throw Object.assign(new Error('ai'), { status: res.status });
  return res.json();
}

let planImportBusy = false;
let planImportLocal = null; // 這次的預覽是 App 自己讀的（不是 AI）：{ other: 幾個動作猜不出肌群 }
async function runPlanImport(forceAi = false) {
  if (planImportBusy) return;
  const box = $('#pi-text');
  const text = box.value.trim();
  planImportText = box.value;
  const say = (m) => { const el = $('#pi-msg'); if (el) { el.textContent = m; el.classList.toggle('show', !!m); } };
  if (!text) { say(L('先把課表貼上來', 'Paste your program first')); box.focus(); return; }
  planImportLocal = null;
  const fromJson = programFromJson(text);
  if (fromJson) { showPlanPreview(fromJson); return; }
  // 先自己讀：每行「動作 組數×次數」這種寫法不用 AI（只補備註時，要真的讀到備註才算）
  const local = forceAi ? null : programFromText(text);
  if (local && (planImportMode !== 'notes' || notesFor(adoptProgram(local.program).program).length)) { planImportLocal = { other: local.other }; showPlanPreview(local.program); return; }
  const how = L('App 讀不懂這個寫法（每行寫「動作 組數×次數」，例如「深蹲 4×10」，就能直接讀）。', 'The app couldn\'t read this format (one "exercise sets×reps" per line, e.g. "Squat 4×10", works without AI). ');
  if (text.length < 10) { say(L('內容太短了，看不出是課表', 'That\'s too short to be a program')); return; }
  if (!(window.cloud && window.cloud.signedIn())) { say(how + L('要用 AI 整理得先在「我的」登入雲端同步；也可以用下面「用自己的 AI 轉換」', 'AI import needs you signed in to cloud sync under Me. You can also use "Convert with your own AI" below')); return; }
  if (aiMine() === false) { say(`${how}${L(`${aiNoAccessMsg}，可以用下面「用自己的 AI 轉換」`, `${aiNoAccessMsg}. You can use "Convert with your own AI" below`)}`); return; }
  if (!aiOn()) { say(how + L('AI 整理現在連不上，等一下再試，或用下面「用自己的 AI 轉換」', 'AI import can\'t connect right now. Try again later, or use "Convert with your own AI" below')); return; }
  const btn = $(planImportMode === 'notes' ? '[data-action="plan-import-notes-go"]' : '[data-action="plan-import-go"]');
  const label = btn.textContent;
  planImportBusy = true;
  document.querySelectorAll('[data-action="plan-import-go"],[data-action="plan-import-notes-go"]').forEach((b) => { b.disabled = true; });
  btn.textContent = L('✨ AI 整理中…', '✨ AI is converting…');
  say(L('大約要 10～30 秒，先不要關掉', 'About 10–30 seconds. Please don\'t close it'));
  try {
    const raw = cleanProgram(await aiProgram(text));
    if (!$('#pi-text')) return; // 已經關掉了
    if (!raw) throw Object.assign(new Error('empty'), { status: 422 });
    showPlanPreview(raw);
  } catch (e) {
    say(e.status === 429 ? L('今天的 AI 次數用完了，明天再試，或用下面「用自己的 AI 轉換」', 'You\'ve used today\'s AI imports. Try again tomorrow, or use "Convert with your own AI" below')
      : e.status === 422 ? L('看不出這是課表，檢查一下內容再試', 'That doesn\'t look like a program. Check it and try again')
      : e.status === 401 ? L('登入過期了，到「我的」重新登入', 'You\'ve been signed out. Sign in again under Me')
      : e.status === 403 ? L('這個帳號沒有開通 AI', 'This account doesn\'t have AI')
      : !navigator.onLine ? L('沒有網路，等一下再試', 'No internet. Try again later')
      : e.net ? L('連線中斷了（整理時先停在這個畫面，不要切到別的 App），再按一次試試', 'The connection dropped (stay on this screen while it converts, don\'t switch apps). Try again')
      : L('AI 這次沒整理好，再按一次試試；一直不行就用下面「用自己的 AI 轉換」', 'The AI didn\'t get it right this time. Try again. If it keeps failing, use "Convert with your own AI" below'));
  } finally {
    planImportBusy = false;
    document.querySelectorAll('[data-action="plan-import-go"],[data-action="plan-import-notes-go"]').forEach((b) => { b.disabled = false; });
    const b = $(planImportMode === 'notes' ? '[data-action="plan-import-notes-go"]' : '[data-action="plan-import-go"]');
    if (b) b.textContent = label;
  }
}

async function copyPlanPrompt() {
  const say = (m) => { const el = $('#pi-msg'); if (el) { el.textContent = m; el.classList.add('show'); } };
  try {
    await navigator.clipboard.writeText(PLAN_PROMPT);
  } catch (e) {
    // 舊瀏覽器：用隱藏的文字框複製
    const ta = document.createElement('textarea');
    ta.value = PLAN_PROMPT; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0';
    $('#modal').appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) { say(L('這個瀏覽器不能自動複製', 'This browser can\'t copy automatically')); return; }
  }
  say(L('已複製轉換指令。貼到 ChatGPT 或 Gemini，後面接上你的課表送出，再把它回的內容整段貼到上面', 'Instructions copied. Paste them into ChatGPT or Gemini followed by your program, send it, then paste its whole reply above'));
}

// 新課表裡跟舊課表同名的動作，改用舊的 id（沒寫的部位、肌群、重量沿用舊的）
// 原本自己寫的備註在前，匯入的不一樣就接在後面
function mergeNote(a, b) {
  if (!a || !b) return a || b || '';
  if (a.includes(b)) return a;
  if (b.includes(a)) return b;
  return `${a}\n${b}`.slice(0, NOTE_MAX);
}
function mergeSameName(p, old) {
  const byName = {};
  for (const [id, ex] of Object.entries(old)) if (!byName[ptKey(ex.name)]) byName[ptKey(ex.name)] = id;
  const map = {}, exercises = {};
  for (const [id, ex] of Object.entries(p.exercises)) {
    const k = ptKey(ex.name);
    const oid = old[id] && sameEx(old[id].name, ex.name) ? id : byName[k] || byName[PRESET_ALT[k]];
    let nid = oid && !exercises[oid] && !(oid !== id && p.exercises[oid] && sameEx(p.exercises[oid].name, ex.name)) ? oid : id;
    if (nid !== oid && idTaken(id, ex.name)) { // 代號被別的動作用掉了：換一個
      let n = 2;
      do nid = `${id.slice(0, 36)}-${n++}`; while (old[nid] || p.exercises[nid] || exercises[nid] || idTaken(nid));
    }
    map[id] = nid;
    const prev = old[nid] || {}, unit = ex.unit || prev.unit; // 沒寫單位：沿用本來的；換了單位，重量跟著換算
    const note = mergeNote(prev.note, ex.note);
    exercises[nid] = {
      ...ex, muscle: ex.muscle || prev.muscle || '', ...(ex.sub || prev.sub ? { sub: ex.sub || prev.sub } : {}),
      ...(note ? { note } : {}),
      ...(unit ? { unit } : {}),
      ...(!ex.w && prev.w ? { w: convert(prev.w, prev.unit || state.unit, unit || state.unit), ...(prev.wAt ? { wAt: prev.wAt } : {}) } : {}),
    };
  }
  const days = p.days.map((d) => ({ ...d, items: d.items.map(([id, ...rest]) => [map[id] || id, ...rest]) }));
  return { ...p, exercises, days };
}

function applyPlanImport() {
  const p = planImportDraft;
  if (!p) return;
  // 舊動作留著：過去的紀錄才找得到名字；同名的動作沿用舊的 id，換課表後進度和分析才接得上
  const merged = mergeSameName(p, prog().exercises);
  archiveProgram(); // 舊課表收進「以前的課表」
  state.program = { ...merged, id: 'p' + Date.now().toString(36), exercises: { ...prog().exercises, ...merged.exercises } };
  planImportDraft = null;
  planImportText = '';
  saveState();
  closeModal();
  planEditing = false;
  meView = 'plan';
  if (tab !== 'me') setTab('me'); else render();
  toTop();
  toast(`${L(`已換成「${p.title}」`, `Switched to "${p.title}"`)}`);
}

async function importData(file) {
  // iPhone 的檔案選單不篩副檔名（不然 .json 會變灰色選不了），所以這裡自己檢查
  if (file.size > 30e6) { toast(L('這不是 Fit App 的備份檔', 'This isn\'t a Fit App backup file')); return; }
  let text = '';
  try { text = await file.text(); } catch (e) { /* 讀不到就當成不是備份檔 */ }
  return importText(text);
}

// 匯入：選檔案或直接貼上文字都走這裡
function openDataImport(msg = '') {
  openModal(`
    <h2>${L(`匯入`, `Import`)}</h2>
    <p class="muted small" style="margin:0 0 10px">${L(`把內容貼在下面，或選擇檔案。可以是 Fit App 的備份、別的 AI 轉好的課表，或課表文字（會交給「匯入課表」整理）。已存在的紀錄不會重複。`, `Paste below or choose a file. It can be a Fit App backup, a program converted by another AI, or program text (sent to Import a program). Existing records aren't duplicated.`)}</p>
    <textarea id="di-text" rows="8" placeholder="${L(`在這裡貼上…`, `Paste here…`)}"></textarea>
    <p id="di-msg" class="small pi-msg${msg ? ' show' : ''}" role="status">${esc(msg)}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="data-import-file">${L(`選擇檔案`, `Choose file`)}</button>
      <button type="button" class="btn btn-primary" data-action="data-import-go" style="flex:2">${L(`匯入`, `Import`)}</button>
    </div>`);
}

async function importText(text) {
  let data;
  try {
    data = JSON.parse(text.trim());
    if (!data || data.version !== 1 || !Array.isArray(data.sessions)) throw new Error('format');
  } catch (e) {
    // 不是備份檔：是課表檔就直接預覽，是文字就交給「匯入課表」整理
    const p = text && programFromJson(text);
    if (p) { showPlanPreview(p); return; }
    if (text && text.length < 40000 && !/[\u0000-\u0008]/.test(text.slice(0, 2000))) { openPlanImport(text); return; }
    toast(L('這不是 Fit App 的備份檔', 'This isn\'t a Fit App backup file'));
    return;
  }
  const known = new Set(state.sessions.map((s) => s.id));
  const added = data.sessions.map(cleanSession).filter((s) => s && !known.has(s.id));
  const knownActs = new Set((state.activities || []).map((a) => a.id));
  const addedActs = cleanActivities(data.activities).filter((a) => !knownActs.has(a.id));
  const program = cleanProgram(data.program);
  const programDiffers = program && JSON.stringify(program) !== JSON.stringify(prog());
  const inDiet = cleanDiet(data.diet);
  const knownMeals = new Set(state.diet.meals.map((m) => m.id));
  const newMeals = inDiet.meals.filter((m) => !knownMeals.has(m.id));
  const newWeights = Object.entries(inDiet.weights).filter(([k]) => !(k in state.diet.weights));
  const newBody = Object.entries(cleanBody(data.body)).filter(([k]) => !state.body[k]);
  const goalsDiffer = !!(data.diet && data.diet.settings) && JSON.stringify(inDiet.settings) !== JSON.stringify(state.diet.settings);
  const hasNewArch = cleanArchived(data.archived).some((p) => !(state.archived || []).some((x) => x.id === p.id) && p.id !== prog().id);
  if (!added.length && !addedActs.length && !programDiffers && !newMeals.length && !newWeights.length && !newBody.length && !goalsDiffer && !hasNewArch) { toast(L('沒有新的資料可以匯入', 'Nothing new to import')); return; }

  if (added.length || addedActs.length) {
    if (!(await confirmDialog(L('匯入紀錄', 'Import records'), `${L(`會新增 ${added.length + addedActs.length} 筆運動紀錄（已存在的不會重複）。`, `Adds ${added.length + addedActs.length} workout records (existing ones aren't duplicated).`)}`, L('匯入', 'Import')))) return;
    state.sessions = [...state.sessions, ...added].sort((a, b) => a.startedAt - b.startedAt);
    state.activities = cleanActivities([...(state.activities || []), ...addedActs]);
    saveState();
  }
  if ((newMeals.length || newWeights.length)
    && (await confirmDialog(L('匯入飲食紀錄', 'Import food records'), `${L(`會新增 ${newMeals.length} 筆餐點、${newWeights.length} 天體重（已存在的不會重複）。`, `Adds ${newMeals.length} meals and ${newWeights.length} days of weight (existing ones aren't duplicated).`)}`, L('匯入', 'Import')))) {
    state.diet.meals.push(...newMeals);
    for (const [k, v] of newWeights) state.diet.weights[k] = v;
    for (const [k, v] of Object.entries(inDiet.dayTypes)) if (!(k in state.diet.dayTypes)) state.diet.dayTypes[k] = v;
    saveState();
  }
  if (newBody.length && (await confirmDialog(L('匯入身體組成', 'Import body composition'), `${L(`會新增 ${newBody.length} 筆 InBody 紀錄（已存在的不會重複）。`, `Adds ${newBody.length} InBody records (existing ones aren't duplicated).`)}`, L('匯入', 'Import')))) {
    state.body = cleanBody({ ...Object.fromEntries(newBody), ...state.body });
    saveState();
  }
  if (goalsDiffer) {
    const st = inDiet.settings;
    const lines = st.order.map((id) => `${st.types[id].name} ${st.types[id].kcal}`).join(L('、', ', '));
    if (await confirmDialog(L('也套用備份裡的飲食目標？', 'Also use the food targets in the backup?'), `${L(`${lines} kcal，還有每週哪天是什麼日子，會取代目前的設定。`, `${lines} kcal, and which day of the week is which type. This replaces your current settings.`)}`, L('套用', 'Apply'))) {
      state.diet.settings = inDiet.settings;
      saveState();
    }
  }
  const inArch = cleanArchived(data.archived).filter((p) => !(state.archived || []).some((x) => x.id === p.id) && p.id !== prog().id);
  if (inArch.length) {
    state.archived = [...(state.archived || []), ...inArch].sort((a, b) => b.archivedAt - a.archivedAt).slice(0, ARCHIVE_MAX);
    saveState();
  }
  if (programDiffers && (await confirmDialog(L('也套用備份裡的課表？', 'Also use the program in the backup?'), `${L(`「${program.title}」會取代目前的課表。`, `"${program.title}" will replace your current program.`)}`, L('套用', 'Apply')))) {
    program.exercises = { ...prog().exercises, ...program.exercises };
    if (program.id !== prog().id) archiveProgram();
    state.program = program;
    saveState();
  }
  render();
  toast(L('匯入完成', 'Import complete'));
}

/* =========================================================
 * 對話框
 * ========================================================= */
function openModal(html) {
  const m = $('#modal');
  m.innerHTML = html;
  if (!m.open) { m.showModal(); if ($('#toast').classList.contains('show')) toastOnTop(); }
  hydratePhotos(m);
}
function closeModal() { $('#modal').close(); }
// 幾個選項擇一；關掉或按取消回傳 null
function choiceDialog(title, body, choices) {
  return new Promise((resolve) => {
    openModal(`
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(body)}</p>
      <div class="choice-list">
        ${choices.map(([v, label, cls]) => `<button type="button" class="btn btn-block ${cls || ''}" data-choice="${esc(v)}">${esc(label)}</button>`).join('')}
        <button type="button" class="btn btn-ghost btn-block" data-choice="">${L(`取消`, `Cancel`)}</button>
      </div>`);
    const m = $('#modal');
    const done = (v) => { m.removeEventListener('click', onClick); m.removeEventListener('close', onClose); if (m.open) m.close(); resolve(v || null); };
    const onClick = (e) => { const b = e.target.closest('[data-choice]'); if (b) done(b.dataset.choice); };
    const onClose = () => { if (!m.open) done(null); };
    m.addEventListener('click', onClick);
    m.addEventListener('close', onClose);
  });
}

function confirmDialog(title, body, okText = L('確定', 'OK'), danger = false) {
  return new Promise((resolve) => {
    // 從另一個視窗裡問的：沒按確定（取消、點外面、返回鍵）就回到那個視窗，剛打的字都還在
    const m0 = $('#modal'), kept = m0.open ? [...m0.childNodes] : null, top = m0.scrollTop;
    openModal(`
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(body)}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-ghost" data-confirm="0">${L(`取消`, `Cancel`)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="1">${esc(okText)}</button>
      </div>`);
    const m = $('#modal');
    const done = (v) => { m.removeEventListener('click', onClick); m.removeEventListener('close', onClose); if (m.open) m.close(); resolve(v); };
    const no = () => {
      if (!kept) { done(false); return; }
      m.removeEventListener('click', onClick); m.removeEventListener('close', onClose);
      m.replaceChildren(...kept);
      if (!m.open) m.showModal();
      m.scrollTop = top;
      resolve(false);
    };
    const onClick = (e) => {
      const b = e.target.closest('[data-confirm]');
      if (b) { if (b.dataset.confirm === '1') done(true); else no(); }
    };
    // 前一個對話框關閉的 close 事件可能晚到；對話框還開著就不是在關這一個
    const onClose = () => { if (!m.open) no(); };
    m.addEventListener('click', onClick);
    m.addEventListener('close', onClose);
  });
}

/* =========================================================
 * 主畫面切換與事件
 * ========================================================= */
const TABS = {
  diet: { title: L('飲食', 'Food'), render: renderDiet },
  train: { title: L('運動', 'Training'), render: renderTrain },
  data: { title: L('統計', 'Stats'), render: renderData },
  friends: { title: L('好友', 'Friends'), render: renderFriends },
  me: { title: L('我的', 'Me'), render: renderMe },
};
// 舊網址（#train、#diet…）導到新的分頁
const OLD_TABS = { today: ['diet'], history: ['data', 'train'], progress: ['data', 'ex'], plan: ['me', 'plan'] };

function render() {
  // 飲食紀錄關掉了（或從雲端同步過來關掉）：離開飲食分頁
  if (!dietOn() && tab === 'diet') { tab = 'train'; history.replaceState(null, '', '#train'); }
  $('.tabbar [data-tab=diet]').hidden = !dietOn();
  $('#title').textContent = tab === 'train' && state.active ? sessionDay(state.active).name
    : tab === 'me' && (planEditing || meView === 'plan') ? L('課表', 'Program') : TABS[tab].title;
  dropFocus($('#view'));
  $('#view').innerHTML = TABS[tab].render();
  deskLayout();
  document.body.dataset.page = tab; // 可愛動物：標題旁邊換 Mimi / Lulu
  $$('.tabbar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  });
  updateSessionHead();
  updateFrDot();
  if (tab === 'data') bindChart();
  if (tab === 'data' && dataView === 'diet') bindBarTips();
  hydratePhotos($('#view'));
  if (tab === 'friends' && window.cloud) hydrateFriendPhotos($('#view'));
  tickClock();
}

/* ---------- iPhone 主畫面版：底部選單不要浮到畫面中間 ----------
 * iOS 26 起的系統問題（WebKit 297779、300523）：打完字、鍵盤收起來之後，系統沒把整頁往上推的距離歸零，
 * 貼在畫面底部的選單就停在中間、上面的標題跑到畫面外。做法：
 * 1. html.frame：整頁不捲，改成只有 #app 裡面捲（style.css），系統就沒有東西可以推歪
 * 2. 輸入框要被重畫掉之前先正常收鍵盤（dropFocus）
 * 3. 鍵盤收起後把整頁拉回原位（healViewport）；用 Safari 直接開的沒有第 1 項，靠這個
 * 同一個問題還會讓「看到的」和「點到的」差一截：點第 2 組的勾，勾到第 3 組。只有固定定位（fixed）的東西會這樣，
 * 所以 #app 用 absolute；拉回原位也要真的捲動 1px 系統才會重算，整頁不能捲的時候先讓它能捲（nudge） */
function toTop() { window.scrollTo(0, 0); $('#app').scrollTop = 0; }
const isField = (a) => !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|radio|range|file|button)$/.test(a.type);
let dropping = false;
function dropFocus(box) {
  const a = document.activeElement;
  if (dropping || !isField(a) || (box && !box.contains(a))) return;
  dropping = true;
  try { a.blur(); } finally { dropping = false; }
}
function healViewport() {
  if (isField(document.activeElement) || (window.visualViewport && visualViewport.scale > 1.01)) return; // 還在打字、放大看：不要動
  const root = document.documentElement;
  if (root.matches('.frame:not(.is-new):not(.is-setup)')) { // 介紹頁和第一次設定是整頁捲的
    root.classList.add('nudge');
    window.scrollTo(0, 1);
    setTimeout(() => { window.scrollTo(0, 0); root.classList.remove('nudge'); }, 30);
    return;
  }
  const y = window.scrollY, d = y > 0 ? -1 : 1;
  window.scrollTo(0, y + d);
  window.scrollTo(0, y);
}
function watchViewport() {
  if (!isIos()) return;
  document.documentElement.classList.toggle('frame', isStandalone());
  let ts = [];
  const soon = () => { ts.forEach(clearTimeout); ts = [80, 350, 800].map((t) => setTimeout(healViewport, t)); };
  document.addEventListener('focusout', soon);
  window.addEventListener('pageshow', soon);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(); });
}
// 「我的」最下面的 Isaac Lab 連點五下：顯示畫面位置的數字（選單又跑掉時截圖給開發者看）
let vpTaps = [];
function viewportReport() {
  const v = window.visualViewport || {}, r = (x) => Math.round(x * 10) / 10, box = $('.tabbar').getBoundingClientRect();
  return `win ${innerHeight} · vv ${r(v.height)} / ${r(v.offsetTop)} / ${r(v.pageTop)} · y ${r(scrollY)} · bar ${r(box.bottom)} · scr ${screen.height} · ${document.documentElement.classList.contains('frame') ? 'frame' : 'page'}`;
}

function setTab(next) {
  if (OLD_TABS[next]) {
    const [t, sub] = OLD_TABS[next];
    if (sub && t === 'data') dataView = sub;
    if (sub && t === 'me') meView = sub;
    next = t;
  }
  if (!TABS[next]) next = 'diet';
  if (next !== 'me' || tab === 'me') { planEditing = false; meView = 'main'; } // 再點一次「我的」：從課表回到我的
  if (next !== 'diet' || tab === 'diet') dietDate = null; // 飲食看過別天：離開或再點一次「飲食」就回到今天
  if (next === 'friends' && tab === 'friends') frView = null; // 再點一次「好友」：回到好友列表
  if (next !== 'friends') { frView = null; frBase = null; }
  if (next === 'friends' && tab !== 'friends' && window.cloud) setTimeout(() => window.cloud.social.open()); // 產生好友碼、重讀自己的便利貼
  const changed = tab !== next;
  tab = next;
  if (location.hash.slice(1) !== next) history.replaceState(null, '', `#${next}`);
  render();
  toTop();
  if (changed && !reducedMotion()) {
    const v = $('#view');
    v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter');
  }
}

/* 可愛動物主題：點一下吉祥物，牠會跳起來、冒一顆愛心 */
document.addEventListener('click', (e) => {
  if (document.documentElement.dataset.theme !== 'cute' || reducedMotion()) return;
  const m = e.target.closest('.mascot-peek, .mascot-banner img, .mascot-say img, .mascot-duo img, .mascot-pop');
  if (!m) return;
  m.animate([
    { translate: '0 0', scale: '1' },
    { translate: '0 -14px', scale: '1.06 .96', offset: .3 },
    { translate: '0 0', scale: '.96 1.04', offset: .6 },
    { translate: '0 0', scale: '1' },
  ], { duration: 550, easing: 'ease-out' });
  const r = m.getBoundingClientRect();
  const h = document.createElement('span');
  h.className = 'mascot-heart'; h.textContent = '♥'; h.setAttribute('aria-hidden', 'true');
  h.style.left = `${r.left + r.width / 2}px`; h.style.top = `${r.top}px`;
  document.body.appendChild(h);
  setTimeout(() => h.remove(), 950);
});

document.addEventListener('click', async (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { setTab(tabBtn.dataset.tab); return; }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;

  switch (act) {
    case 'data-view':
      dataView = el.dataset.v;
      render();
      break;
    case 'dk-signin': case 'go-friend-set': { // 到「我的」，打開帳號（或好友設定）那一格
      const fold = act === 'dk-signin' ? 'acct' : 'friends';
      meView = 'main'; meOpen = meOpen === 'all' ? meOpen : new Set([...meOpen].filter((x) => x !== `-${fold}`)).add(fold); setTab('me');
      requestAnimationFrame(() => { const f = $(`details.me-fold[data-fold="${fold}"]`); if (f) { f.open = true; f.scrollIntoView({ block: 'center', behavior: 'smooth' }); } });
      break;
    }
    case 'go-hist': // 電腦版運動頁「最近訓練」→ 統計的訓練紀錄
      dataView = 'train';
      setTab('data');
      break;
    case 'an-col':
      toast(el.dataset.tip);
      break;
    case 'an-weeks':
      anWeeks = [1, 4, 12].includes(+el.dataset.v) ? +el.dataset.v : 4;
      render();
      break;
    case 'start':
      if (isActDay(dayById(el.dataset.day))) openActivityForm(null, el.dataset.day);
      else { startSession(el.dataset.day); if (state.active) autoRestNotify(); }
      break;
    case 'tick': {
      const row = el.closest('.set');
      toggleSet(+row.dataset.i, +row.dataset.s, row);
      break;
    }
    case 'toggle-ex': {
      const i = +el.dataset.i;
      const [ga, gb] = ssRange(state.active.items, i, liveSs);
      const cur = currentIndex();
      if (cur >= ga && cur <= gb) return; // 目前這個動作一直展開
      if (openCards.has(i)) openCards.delete(i); else openCards.add(i);
      $(`.ex-card[data-i="${i}"]`).outerHTML = cardHtml(i);
      break;
    }
    case 'backfill':
      openBackfill();
      break;
    case 'bf-day':
      for (const b of $$('#bf-days .pick')) { b.classList.toggle('active', b === el); b.setAttribute('aria-pressed', b === el); }
      break;
    case 'bf-go':
      startBackfill();
      break;
    case 'tick-round':
      toggleRound(+el.dataset.a, +el.dataset.b, +el.dataset.s);
      break;
    case 'add-round': {
      const a = +el.dataset.a, b = +el.dataset.b;
      for (let m = a; m <= b; m++) {
        const it = state.active.items[m];
        const prev = it.sets[it.sets.length - 1];
        if (it.sets.length < 20) it.sets.push({ w: prev ? prev.w : null, r: prev ? prev.r : it.target, done: false, ...(prev && prev.d ? { d: prev.d.map((d) => ({ ...d })) } : {}) });
        it.planned = it.sets.length; // 加的也算今天要做的，做完才換下一個動作
      }
      saveState();
      openCards.add(a);
      redrawList();
      break;
    }
    case 'add-set': {
      const i = +el.dataset.i;
      const it = state.active.items[i];
      const prev = it.sets[it.sets.length - 1];
      if (it.sets.length < 20) it.sets.push({ w: prev ? prev.w : null, r: prev ? prev.r : it.target, done: false, ...(prev && prev.d ? { d: prev.d.map((d) => ({ ...d })) } : {}) });
      it.planned = it.sets.length; // 加的也算今天要做的，做完才換下一個動作
      saveState();
      openCards.add(i);
      redrawList();
      break;
    }
    case 'live-pick': openLivePick(el.dataset.i == null ? -1 : +el.dataset.i); break;
    case 'live-use': {
      const x = liveChoices().find((c) => c.id === el.dataset.id && c.ex.name === el.dataset.n); // 代號可能重複（改過名），要連名字一起對
      if (x) useLive(ownExercise(x.id, x.ex));
      break;
    }
    case 'live-new': {
      const name = $('#lp-name').value.trim();
      if (!name) { $('#lp-name').focus(); toast(L('先打動作名稱', 'Type a name first')); break; }
      const known = liveChoices().find((x) => sameEx(x.ex.name, name)); // 打的名字清單上就有：用那一個，紀錄才接得上
      const g = ptGroup(name), was = livePickAt >= 0 ? exById(state.active.items[livePickAt].exId).group : '其他';
      useLive(known ? ownExercise(known.id, known.ex) : ownExercise('', { name, muscle: '', group: g === '其他' ? was : g }));
      break;
    }
    case 'live-skip': skipLive(); break;
    case 'fix-session': openFixSession(el.dataset.id); break;
    case 'fix-add': case 'fix-del': {
      readFix();
      const sets = fixDraft.items[+el.dataset.i].sets;
      if (act === 'fix-del') sets.splice(+el.dataset.s, 1);
      else sets.push(sets.length ? structuredClone(sets[sets.length - 1]) : { w: null, r: null });
      $('#fx-list').innerHTML = fixListHtml();
      break;
    }
    case 'fix-save': saveFix(); break;
    case 'finish': {
      const { done, planned } = activeCounts();
      if (!done) { toast(L('還沒有完成任何一組喔', 'You haven\'t finished any sets yet')); return; }
      if (done < planned && !(await confirmDialog(L('結束訓練？', 'Finish workout?'), `${L(`還有 ${planned - done} 組沒做完，沒打勾的組數不會被記錄。`, `${planned - done} sets aren't done. Sets you didn't tick won't be saved.`)}`, L('結束', 'Finish')))) return;
      finishSession();
      break;
    }
    case 'discard':
      if (activeUntouched(state.active)) { discardSession(); break; } // 還沒開始做，直接回去；打過字就先問
      if (await confirmDialog(L('放棄這次訓練？', 'Discard this workout?'), L('這次填的內容都不會被儲存。', 'Nothing you entered this time will be saved.'), L('放棄', 'Discard'), true)) discardSession();
      break;
    case 'rest-add':
      if (rest) { rest.endsAt = Math.max(rest.endsAt, Date.now()) + 30000; rest.total += 30; rest.alerted = false; keepRest(); $('#rest').classList.remove('ended'); tickRest(); scheduleRestPush(); }
      break;
    case 'rest-skip':
      stopRest();
      break;
    case 'goal-open': openGoalModal(); break;
    case 'vp-report': vpTaps = vpTaps.filter((t) => Date.now() - t < 3000).concat(Date.now()); if (vpTaps.length >= 5) { vpTaps = []; toast(viewportReport()); } break;
    case 'goal-set': setGoal(el.dataset.v); break;
    case 'lift-add': addLiftGoal(); break;
    case 'lift-del':
      if (await confirmDialog(L(`拿掉「${exById(el.dataset.id).name}」的目標？`, `Remove the ${exById(el.dataset.id).name} goal?`), L('訓練紀錄不受影響。', 'Your workout records aren\'t affected.'), L('拿掉', 'Remove'), true)) delLiftGoal(el.dataset.id);
      break;
    case 'train-share':
      if (el.dataset.all) shareAll = el.dataset.all === '1';
      openTrainShare(el.dataset.v);
      break;
    case 'fr-add-open': case 'fr-copy-invite': case 'fr-poke':
    case 'fr-add': case 'fr-accept': case 'fr-decline': case 'fr-remove': case 'fr-newcode': case 'fr-copy': case 'fr-send':
    case 'fr-open': case 'fr-back': case 'fr-sub':
    case 'st-open': case 'st-pick': case 'frnote-edit': case 'frnote-idea': case 'frnote-save': case 'frnote-del':
      socialAction(el.dataset.action, el);
      break;
    case 'push-test':
      startPushTest();
      setTimeout(() => { if (pushTest && !document.hidden) showPushTestResult(); }, 16000);
      break;
    case 'mood': {
      const s = state.sessions.find((x) => x.id === el.dataset.id);
      if (s) { s.mood = +el.dataset.v; saveState(); }
      $$('.mood button').forEach((b) => b.classList.toggle('active', b === el));
      break;
    }
    case 'close-modal':
      closeModal();
      break;
    case 'act-add':
      openActivityForm();
      break;
    case 'act-edit':
      openActivityForm(el.dataset.id);
      break;
    case 'act-type':
      actDraft.type = el.dataset.v;
      updateActForm();
      break;
    case 'act-level':
      actDraft.level = +el.dataset.v;
      updateActForm();
      break;
    case 'act-save':
      saveActivity(el.dataset.id);
      break;
    case 'act-del': {
      if (!(await confirmDialog(L('刪除這筆運動？', 'Delete this activity?'), L('刪除後無法復原。', 'This can\'t be undone.'), L('刪除', 'Delete'), true))) return;
      state.activities = (state.activities || []).filter((a) => a.id !== el.dataset.id);
      saveState();
      closeModal();
      render();
      toast(L('已刪除', 'Deleted'));
      break;
    }
    case 'delete-session': {
      if (!(await confirmDialog(L('刪除這筆紀錄？', 'Delete this record?'), L('刪除後無法復原。', 'This can\'t be undone.'), L('刪除', 'Delete'), true))) return;
      state.sessions = state.sessions.filter((s) => s.id !== el.dataset.id);
      saveState();
      render();
      toast(L('已刪除', 'Deleted'));
      break;
    }
    case 'pick-grp':
      progressGroup = el.dataset.v;
      progressEx = null;
      render();
      if (el.getAttribute('role') !== 'tab') toTop(); // 從總覽點進來的，從頭看起
      break;
    case 'pick-ex':
      progressEx = el.dataset.id;
      if (progressEx !== AN) progressGroup = exById(progressEx).group;
      render();
      if (el.closest('.an-exs')) toTop();
      break;
    case 'hist-day':
      histDay = el.dataset.v;
      histMonths = 3;
      render();
      break;
    case 'hist-more':
      histMonths += 6;
      render();
      break;
    case 'set-lang':
      if (el.dataset.v !== LANG) setLang(el.dataset.v);
      break;
    case 'metric':
      progressMetric = el.dataset.v;
      render();
      break;
    case 'theme': {
      setTheme(el.dataset.v);
      const k = THEME_ICON[el.dataset.v];
      if (k && k !== iconPref()) {
        setAppIcon(k, true);
        toast(`${L(`主畫面圖示也換成「${ICON_OPTS.find(([x]) => x === k)[1]}」`, `Home screen icon also set to ${ICON_OPTS.find(([x]) => x === k)[1]}`)}`);
      } else render();
      break;
    }
    case 'icon-steps':
      iconSteps();
      break;
    case 'font-size':
      setFontSize(+el.dataset.v);
      render();
      break;
    case 'app-icon':
      setAppIcon(el.dataset.v);
      break;
    case 'copy-icon-url': {
      const url = iconUrl(el.dataset.v);
      try { await navigator.clipboard.writeText(url); el.textContent = L('已複製 ✓', 'Copied ✓'); } catch (e) { el.outerHTML = `<input class="inp" readonly value="${esc(url)}" style="flex:2" onfocus="this.select()">`; }
      break;
    }
    case 'ex-unit':
      await switchExUnit(el.dataset.id, el.dataset.v);
      break;
    case 'set-unit': {
      const it = state.active && state.active.items[+el.dataset.i];
      if (it) await switchExUnit(it.exId, itUnit(state.active, it) === 'kg' ? 'lb' : 'kg');
      break;
    }
    case 'export':
      exportData();
      break;

    /* ---- 課表編輯 ---- */
    case 'me-view':
      if (el.dataset.v === 'friends') { setTab('friends'); break; } // 舊的連結
      meView = el.dataset.v === 'plan' ? 'plan' : 'main';
      render();
      toTop();
      break;
    case 'plan-export': openPlanExport(); break;
    case 'plan-export-copy': copyPlanText(el); break;
    case 'plan-export-file': downloadPlanFile(); break;
    case 'plan-import':
      openPlanImport();
      break;
    case 'plan-import-go':
      planImportMode = '';
      runPlanImport();
      break;
    case 'plan-import-notes-go':
      planImportMode = 'notes';
      runPlanImport();
      break;
    case 'plan-import-copy':
      copyPlanPrompt();
      break;
    case 'plan-import-file':
      planImportText = $('#pi-text') ? $('#pi-text').value : planImportText;
      $('#import-file').click();
      break;
    case 'plan-import-back':
      openPlanImport();
      break;
    case 'plan-import-ai':
      openPlanImport();
      runPlanImport(true);
      break;
    case 'plan-import-notes':
      applyImportNotes();
      break;
    case 'plan-import-apply':
      applyPlanImport();
      break;
    case 'pe-open': {
      const y = (el.closest('.pe-edit') || el).getBoundingClientRect().top, k = el.dataset.k;
      peOpen = peOpen === k ? null : k;
      renderInPlace(y, () => { const b = $(`[data-action="pe-open"][data-k="${CSS.escape(k)}"]`); return b && (b.closest('.pe-edit') || b); });
      break;
    }
    case 'pe-day': {
      const y = el.getBoundingClientRect().top, id = el.dataset.id;
      peDay = peDay === id ? null : id;
      renderInPlace(y, () => $(`[data-action="pe-day"][data-id="${CSS.escape(id)}"]`));
      break;
    }
    case 'plan-edit':
      planEditing = true; peOpen = peDay = null;
      render();
      toTop();
      break;
    case 'plan-done':
      planEditing = false;
      state.program = cleanProgram(prog()) || prog(); // 空白名稱補上預設值
      saveState();
      render();
      toTop();
      toast(L('課表已儲存', 'Program saved'));
      break;
    case 'arch-hub':
      openArchiveHub();
      break;
    case 'arch-import':
      if (state.active) { toast(L('先結束目前的訓練，再換課表', 'Finish the current workout before switching programs')); break; }
      openPlanImport(); // 套用新課表時，目前這份會自動封存
      toast(L('匯入新課表後，目前這份會自動封存', 'After you import a new program, this one is archived automatically'));
      break;
    case 'plan-pick': // 幫我配一份：跟第一次設定同一套（welcome.js），套用後目前這份自動封存
      if (state.active) { toast(L('先結束目前的訓練，再換課表', 'Finish the current workout before switching programs')); break; }
      if ($('#modal').open) closeModal();
      openSetup('plan');
      break;
    case 'arch-view':
      openArchived(el.dataset.id);
      break;
    case 'arch-restore': {
      const p = (state.archived || []).find((x) => x.id === el.dataset.id);
      if (!p) break;
      if (state.active) { toast(L('先結束目前的訓練，再換課表', 'Finish the current workout before switching programs')); break; }
      restoreProgram(p.id);
      closeModal();
      render();
      toast(`${L(`改回用「${p.title}」，原本的課表收進以前的課表`, `Switched back to "${p.title}". Your previous program moved to Past programs`)}`);
      break;
    }
    case 'arch-del': {
      const p = (state.archived || []).find((x) => x.id === el.dataset.id);
      if (!p) break;
      if (!(await confirmDialog(L('從清單移除？', 'Remove from the list?'), `${L(`「${p.title}」不會再出現在以前的課表，用它練過的紀錄都會留著。`, `"${p.title}" won't appear in Past programs anymore. Records trained with it stay.`)}`, L('移除', 'Remove'), true))) break;
      state.archived = state.archived.filter((x) => x.id !== p.id);
      saveState();
      closeModal();
      render();
      break;
    }
    case 'day-add': {
      const used = new Set(prog().days.map((d) => d.color));
      const color = [...Array(DAY_COLORS).keys()].find((c) => !used.has(c)) ?? prog().days.length % DAY_COLORS;
      if (prog().week <= prog().days.length + 1) delete prog().week; // 天數追上每週次數了：以後跟著天數
      prog().days.push({ id: 'd' + uid(), color, name: `${L(`第 ${prog().days.length + 1} 天`, `Day ${prog().days.length + 1}`)}`, focus: '', items: [] });
      peDay = prog().days[prog().days.length - 1].id; // 新的一天先打開設定，讓人取名字
      saveState();
      render();
      break;
    }
    case 'day-add-act': {
      const used = new Set(prog().days.map((d) => d.color));
      const color = [...Array(DAY_COLORS).keys()].find((c) => !used.has(c)) ?? prog().days.length % DAY_COLORS;
      if (prog().week <= prog().days.length + 1) delete prog().week; // 天數追上每週次數了：以後跟著天數
      prog().days.push({ id: 'd' + uid(), color, name: L('其他運動', 'Other activity'), focus: '', items: [], act: { types: ['swim', 'dance', 'gym'], wd: null } });
      saveState();
      render();
      break;
    }
    case 'day-act-type': {
      const d = prog().days[+el.dataset.d];
      const t = el.dataset.v;
      if (d.act.types.includes(t)) {
        if (d.act.types.length === 1) { toast(L('至少留一種', 'Keep at least one')); return; }
        d.act.types = d.act.types.filter((x) => x !== t);
      } else d.act.types = [...d.act.types, t].sort((a, b) => Object.keys(ACT_TYPES).indexOf(a) - Object.keys(ACT_TYPES).indexOf(b));
      saveState();
      render();
      break;
    }
    case 'day-del': {
      const di = +el.dataset.d;
      if (prog().days.length <= 1) { toast(L('至少要留一天', 'Keep at least one day')); return; }
      if (!(await confirmDialog(`${L(`刪除「${prog().days[di].name}」？`, `Delete "${prog().days[di].name}"?`)}`, L('過去這天的紀錄會保留。', 'Past records for this day are kept.'), L('刪除', 'Delete'), true))) return;
      delete prog().week;
      prog().days.splice(di, 1);
      saveState();
      render();
      break;
    }
    case 'day-move':
      moveIn(prog().days, +el.dataset.d, +el.dataset.v);
      saveState();
      renderInPlace(el.getBoundingClientRect().top, () => $(`[data-action="day-move"][data-d="${+el.dataset.d + +el.dataset.v}"][data-v="${el.dataset.v}"]`));
      break;
    case 'day-color':
      prog().days[+el.dataset.d].color = +el.dataset.v;
      saveState();
      render();
      break;
    case 'item-add':
      openAddExercise(+el.dataset.d);
      break;
    case 'item-pick':
      addItem(+el.dataset.d, el.dataset.id);
      break;
    case 'item-new': {
      const ex = readExForm();
      if (!ex) return;
      const same = Object.keys(prog().exercises).find((x) => ptKey(prog().exercises[x].name) === ptKey(ex.name));
      if (same) { addItem(+el.dataset.d, same); break; } // 打的名字本來就有：用同一個，紀錄才接得上
      const id = 'x' + uid();
      prog().exercises[id] = ex;
      addItem(+el.dataset.d, id);
      break;
    }
    case 'item-drop-on':
    case 'item-drop-off':
    case 'item-drop':
    case 'item-ss': {
      const items = prog().days[+el.dataset.d].items;
      const item = items[+el.dataset.i];
      const o = { ...itemOpts(item) };
      if (act === 'item-drop-on') o.drop = [{ r: item[2] }];
      else if (act === 'item-drop-off') delete o.drop;
      else if (act === 'item-drop') o.drop = o.drop.map((d, k) => (k ? d : { ...d, r: Math.min(50, Math.max(1, d.r + +el.dataset.v)) }));
      else if (o.ss) delete o.ss; else o.ss = true;
      if (Object.keys(o).length) item[3] = o; else item.length = 3;
      fixLastSs(items);
      saveState();
      render();
      break;
    }
    case 'item-del':
      if (!(await confirmDialog(L(`移除「${exById(prog().days[+el.dataset.d].items[+el.dataset.i][0]).name}」？`, `Remove ${exById(prog().days[+el.dataset.d].items[+el.dataset.i][0]).name}?`), L('過去的紀錄會保留。', 'Past records are kept.'), L('移除', 'Remove'), true))) return;
      prog().days[+el.dataset.d].items.splice(+el.dataset.i, 1);
      fixLastSs(prog().days[+el.dataset.d].items);
      saveState();
      render();
      break;
    case 'item-move':
      moveIn(prog().days[+el.dataset.d].items, +el.dataset.i, +el.dataset.v);
      fixLastSs(prog().days[+el.dataset.d].items);
      saveState();
      renderInPlace(el.getBoundingClientRect().top, () => $(`[data-action="item-move"][data-d="${el.dataset.d}"][data-i="${+el.dataset.i + +el.dataset.v}"][data-v="${el.dataset.v}"]`));
      break;
    case 'item-step': {
      const item = prog().days[+el.dataset.d].items[+el.dataset.i];
      const k = +el.dataset.k;
      const [lo, hi] = k === 1 ? [1, 10] : [1, 50];
      item[k] = Math.min(hi, Math.max(lo, item[k] + +el.dataset.v));
      saveState();
      render();
      break;
    }
    case 'ex-edit':
      openEditExercise(el.dataset.id);
      break;
    case 'ex-note':
      openNoteEdit(el.dataset.id);
      break;
    case 'note-save': {
      const ex = prog().exercises[el.dataset.id] || exById(el.dataset.id);
      const v = $('#note-edit').value.trim().slice(0, NOTE_MAX);
      if (v) ex.note = v; else delete ex.note;
      saveState();
      closeModal();
      render();
      toast(v ? L('備註已存，下次也看得到', 'Note saved. You\'ll see it next time') : L('備註已刪掉', 'Note deleted'));
      break;
    }
    case 'ex-save': {
      const ex = readExForm();
      if (!ex) return;
      const id = el.dataset.id;
      const old = prog().exercises[id];
      const w = ex.w;
      delete ex.w;
      prog().exercises[id] = { ...ex, ...(old && old.unit ? { unit: old.unit } : {}), ...(old && old.w ? { w: old.w } : {}), ...(old && old.wAt ? { wAt: old.wAt } : {}) };
      changeW(id, w);
      saveState();
      closeModal();
      render();
      break;
    }
    case 'note-add':
      prog().notes.push({ title: '', body: '' });
      saveState();
      render();
      break;
    case 'note-del':
      if ((prog().notes[+el.dataset.n].title + prog().notes[+el.dataset.n].body).trim() && !(await confirmDialog(L('刪除這段說明？', 'Delete this note?'), L('刪除後無法復原。', 'This can\'t be undone.'), L('刪除', 'Delete'), true))) return;
      prog().notes.splice(+el.dataset.n, 1);
      saveState();
      render();
      break;
    case 'import':
      openDataImport();
      break;
    case 'data-import-file':
      $('#import-file').click();
      break;
    case 'data-import-go': {
      const text = $('#di-text').value.trim();
      if (!text) { const m = $('#di-msg'); m.textContent = L('先把內容貼上來，或按「選擇檔案」', 'Paste something first, or tap Choose file'); m.classList.add('show'); $('#di-text').focus(); return; }
      closeModal();
      importText(text);
      break;
    }
    case 'wipe':
      if (!state.sessions.length && !state.diet.meals.length && !Object.keys(state.diet.weights).length && !bodyList().length) { toast(L('目前沒有紀錄', 'No records yet')); return; }
      if (!(await confirmDialog(L('清除所有紀錄？', 'Delete all records?'), `${L(`會刪掉 ${state.sessions.length} 筆訓練、${state.diet.meals.length} 筆飲食、所有體重和身體組成紀錄，無法復原。建議先匯出備份。`, `This deletes ${state.sessions.length} workouts, ${state.diet.meals.length} meals and all weight and body composition records. It can't be undone. Export a backup first.`)}`, L('全部清除', 'Delete everything'), true))) return;
      state.sessions = [];
      state.activities = [];
      state.body = {};
      state.diet = { ...cleanDiet(null), settings: state.diet.settings };
      saveState();
      render();
      toast(L('已清除所有紀錄', 'All records deleted'));
      break;
  }
});

// 訓練中輸入重量 / 次數
document.addEventListener('input', (e) => {
  const input = e.target;
  if (input.id === 'ef-name' && $('#modal [data-action="item-new"]') && !$('#ef-group').dataset.touched) { // 新增動作：打名稱就先猜好肌群
    const g = ptGroup(input.value);
    if ($('#ef-group').value !== g) { $('#ef-group').value = g; syncExSub(); }
    return;
  }
  if (input.id === 'note' && state.active) { state.active.note = input.value; saveState(); return; }
  if ((input.id === 'act-min' || input.id === 'act-date') && actDraft) { updateActForm(); return; }
  const pe = input.dataset && input.dataset.pe;
  if (pe) {
    const p = prog();
    const v = input.value;
    if (pe === 'title') p.title = v;
    else if (pe === 'subtitle') p.subtitle = v;
    else if (pe === 'day-name' || pe === 'day-focus') {
      p.days[+input.dataset.d][pe === 'day-name' ? 'name' : 'focus'] = v;
      const lab = input.closest('.pe-day').querySelector(pe === 'day-name' ? '.pe-day-name' : '.pe-day-focus'); // 上面那行標題跟著變
      if (lab) lab.textContent = v || (pe === 'day-name' ? L('（沒名稱）', '(no name)') : '');
    }
    else if (pe === 'day-wd') p.days[+input.dataset.d].act.wd = input.value === '' ? null : +input.value;
    else if (pe === 'note-title') p.notes[+input.dataset.n].title = v;
    else if (pe === 'note-body') p.notes[+input.dataset.n].body = v;
    saveState();
    return;
  }
  if (!input.dataset.field || !state.active) return;
  const row = input.closest('.set');
  const set = state.active.items[+row.dataset.i].sets[+row.dataset.s];
  const v = parseNum(input.value);
  const f = input.dataset.field;
  const drop = set.d && set.d[+input.dataset.k];
  if (f === 'w') set.w = v;
  else if (f === 'r') set.r = v == null ? null : Math.round(v);
  else if (f === 'dw' && drop) drop.w = v;
  else if (f === 'dr' && drop) drop.r = v == null ? null : Math.round(v);
  syncLaterSets(+row.dataset.i, +row.dataset.s, f, +input.dataset.k);
  saveState();
  if (rest) $('#rest-next').textContent = nextSetText();
});

// 改了某一組的重量或次數，後面還沒做的組跟著改
function syncLaterSets(i, s, f, dk) {
  const sets = state.active.items[i].sets;
  const src = f === 'w' || f === 'r' ? sets[s] : sets[s].d && sets[s].d[dk];
  const key = f === 'w' || f === 'dw' ? 'w' : 'r';
  if (!src || src[key] == null) return;
  for (let k = s + 1; k < sets.length; k++) {
    if (sets[k].done) continue;
    const dst = f === 'w' || f === 'r' ? sets[k] : sets[k].d && sets[k].d[dk];
    if (!dst) continue;
    dst[key] = src[key];
    const other = f === 'w' || f === 'r' ? $(`.set[data-i="${i}"][data-s="${k}"]:not(.set-drop) input[data-field="${f}"]`)
      : $(`.set-drop[data-i="${i}"][data-s="${k}"][data-k="${dk}"] input[data-field="${f}"]`);
    if (other) other.value = key === 'w' ? fmtW(src.w) : src.r;
  }
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'ef-group') {
    e.target.dataset.touched = '1'; // 自己選過就不再猜
    syncExSub();
  }
  const input = e.target;
  if (input.dataset.field && state.active) { // 打過勾的組不能是空的：清掉就放回原本的數字
    const row = input.closest('.set'), set = row && state.active.items[+row.dataset.i]?.sets[+row.dataset.s];
    if (set && set.done && parseNum(input.value) == null && !(input.dataset.field === 'w' && isBw(state.active.items[+row.dataset.i].exId))) {
      input.value = input.dataset.was ?? input.defaultValue;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (set && set.done && set.w == null) { set.w = 0; saveState(); }
    input.dataset.was = input.value;
    return;
  }
  if (input.id === 'rest-sec') { state.restSec = +input.value; saveState(); toast(`${L(`組間休息改為 ${restLabel(state.restSec)}`, `Rest between sets set to ${restLabel(state.restSec)}`)}`); showRestSum(); return; }
  if (input.id === 'rest-notify') { setRestNotify(input); return; }
  if (input.id === 'feat-diet') {
    state.features.diet = input.checked;
    saveState();
    render();
    if (input.checked && dietNeverSet()) { openSetup('diet'); return; }
    toast(input.checked ? L('已開啟飲食紀錄', 'Food tracking on') : L('已關閉飲食紀錄，資料都還留著', 'Food tracking off. Your data is still there'));
    return;
  }
  if (input.dataset.pe === 'ex-w') {
    if (changeW(input.dataset.id, input.value)) { saveState(); toast(`${L(`${exById(input.dataset.id).name}：下次從 ${fmtW(currentW(input.dataset.id)) || '—'} ${exUnit(input.dataset.id)} 開始`, `${exById(input.dataset.id).name}: next time starts at ${fmtW(currentW(input.dataset.id)) || '—'} ${exUnit(input.dataset.id)}`)}`); }
  }
});

document.addEventListener('focusin', (e) => {
  if (e.target.dataset && e.target.dataset.field) setTimeout(() => e.target.select(), 0);
});

$('#import-file').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (f) importData(f);
  e.target.value = '';
});

// 點視窗外面關閉；視窗裡的留白、從裡面拖到外面都不算（不然打到一半的字會不見）
const outsideModal = (e) => { const r = $('#modal').getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let downOutside = false;
$('#modal').addEventListener('pointerdown', (e) => { downOutside = e.target === e.currentTarget && outsideModal(e); });
$('#modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget && downOutside && outsideModal(e)) closeModal();
});
$('#rest-pop').addEventListener('click', closeRestPop);

window.addEventListener('hashchange', () => {
  if (location.hash === '#welcome') { showWelcome(); return; }
  // 從介紹頁按瀏覽器的上一頁：已經在用的人回到 App
  if (document.documentElement.classList.contains('is-new') && wlKnown()) leaveWelcome();
  setTab(location.hash.slice(1));
});
$('#topbar-sub').addEventListener('click', () => { if (state.active && tab !== 'train') setTab('train'); });

/* ---------- 啟動 ---------- */
setInterval(tickClock, 500);
if (state.active && !state.active.backfill) requestWakeLock();
resumeRest();
watchViewport();
setTab(location.hash.slice(1) || 'diet');

// 加入主畫面後可離線使用（只在正式網址啟用，本機開發不快取）
/* ---------- 自動更新 ----------
 * 開著很久的舊版分頁會用舊程式同步，把新版才有的欄位（例如照片）弄丟。
 * 回到畫面時（和每 10 分鐘）看一下網站上的版本，不一樣就重新整理；正在輸入或開著視窗時先不動。 */
const BUILD = ($('meta[name="fitapp-build"]') || {}).content || '';
async function checkUpdate() {
  if (!/^\d+$/.test(BUILD)) return; // 本機開發版不檢查
  try {
    const res = await fetch(`${location.pathname}?v=${Date.now()}`, { cache: 'no-store' });
    const m = (await res.text()).match(/name="fitapp-build" content="(\d+)"/);
    if (!m || m[1] === BUILD) return;
    if (sessionStorage.getItem('fitapp.reloaded') === m[1]) return; // 重新整理過還是舊的（快取），別一直重來
    const a = document.activeElement;
    if ($('#modal').open || setup || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return; // 下次再試
    sessionStorage.setItem('fitapp.reloaded', m[1]);
    location.reload();
  } catch (e) { /* 沒網路就算了 */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
setInterval(checkUpdate, 10 * 60 * 1000);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // 點了好友的通知：App 已經開著的話，切到好友頁
  navigator.serviceWorker.addEventListener('message', (e) => {
    const go = e.data && e.data.go;
    if (typeof go === 'string' && /^[a-z]{1,12}$/.test(go) && !state.active) setTab(go);
  });
}
