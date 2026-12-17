'use strict';

/* =========================================================
 * 狀態與儲存
 * 資料存在 localStorage；登入後 cloud.js 會跟 Firebase 同步。
 * 沒登入用 STORE_KEY，登入後每個帳號一份：STORE_KEY + '.u.' + uid
 * ========================================================= */
const STORE_KEY = 'gymlog.v1';
const LAST_STORE = 'gymlog.store'; // 上次用的是哪一份（開 App 時先顯示它，不用等登入）
let storeKey = localStorage.getItem(LAST_STORE) || STORE_KEY;
const TARGET_MIN = 40;
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];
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
  swim: { name: '游泳', ico: '🏊', met: [6, 8.3, 10], dist: 'm' },
  run: { name: '跑步', ico: '🏃', met: [7, 9.8, 11.5], dist: 'km' },
  bike: { name: '騎車', ico: '🚴', met: [4, 6.8, 10], dist: 'km' },
  walk: { name: '走路', ico: '🚶', met: [2.8, 3.5, 5], dist: 'km' },
  hike: { name: '爬山', ico: '⛰️', met: [5.3, 6, 7.8], dist: 'km' },
  yoga: { name: '瑜伽伸展', ico: '🧘', met: [2.5, 3, 4] },
  dance: { name: '有氧舞蹈', ico: '💃', met: [5, 7.3, 9] },
  gym: { name: '健身', ico: '🏋️', met: [3.5, 5, 6] },
  ball: { name: '球類', ico: '🏸', met: [4.5, 6, 8] },
  other: { name: '其他', ico: '✨', met: [3.5, 5, 8] },
};
const ACT_LEVELS = ['輕鬆', '中等', '激烈'];
const DEFAULT_STATE = { version: 1, unit: 'kg', restSec: 90, sessions: [], activities: [], active: null, program: null, archived: [], diet: null, body: {}, features: null, fixes: [] };

let state = loadState();
let planEditing = false;
let meView = 'main';     // 我的：main | plan 看課表
let openCards = new Set();   // 訓練中手動展開的動作卡
let tab = 'diet';
let dataView = 'train';  // 統計頁：diet 飲食體重 | train 訓練紀錄 | ex 動作進度
let anWeeks = 1;         // 動作進度 → 分析看最近幾週：1（本週，預設）、4 或 12
const periodName = (w) => (w === 1 ? '本週' : `近 ${w} 週`);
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
function cleanFeatures(f) { return { diet: !(f && f.diet === false) }; }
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
      name: str(ex.name, 40) || '未命名動作',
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
      name: str(d.name, 20) || `第 ${i + 1} 天`,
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
    title: str(p.title, 40) || '我的課表',
    subtitle: str(p.subtitle, 80),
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
const WD_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

function saveState(fromCloud = false) {
  try {
    localStorage.setItem(storeKey, JSON.stringify(state));
  } catch (e) {
    toast('儲存失敗，瀏覽器空間可能不足');
  }
  if (!fromCloud && window.cloud) window.cloud.changed();
}

// 換到另一份資料（登入 / 登出 / 切換查看的人）。adopt：這份還沒有資料時，先把未登入時的資料搬進來
function switchStore(key, adopt = false) {
  if (adopt && localStorage.getItem(key) == null && localStorage.getItem(STORE_KEY) != null) {
    localStorage.setItem(key, localStorage.getItem(STORE_KEY));
    localStorage.removeItem(STORE_KEY);
  }
  storeKey = key;
  if (key === STORE_KEY) localStorage.removeItem(LAST_STORE); else localStorage.setItem(LAST_STORE, key);
  state = loadState(key);
  stopRest();
  render();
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
}
function setTheme(v) {
  try { localStorage.setItem(THEME_KEY, v); } catch (e) { /* 無痕模式存不了就只套這次 */ }
  const root = document.documentElement;
  if (!reducedMotion()) { root.classList.add('theme-anim'); setTimeout(() => root.classList.remove('theme-anim'), 500); }
  applyTheme();
}
darkMq.addEventListener('change', () => { if (themePref() === 'auto') applyTheme(); });
applyTheme();

const dayById = (id) => prog().days.find((d) => d.id === id) || { id, name: '已刪除的課表', focus: '', items: [], color: null };
const exById = (id) => prog().exercises[id]
  || (state.archived || []).map((p) => p.exercises[id]).find(Boolean)
  || { name: '已刪除的動作', muscle: '', group: '其他' };
const perWeek = () => prog().days.length;
const dayCls = (d) => (d.color == null ? 'dc-none' : `dc-${d.color}`);
// 紀錄存了當時的天名；天被刪掉或改名後，舊紀錄仍顯示當時的名字
// 紀錄是哪個課表的哪天：用那次練的課表（現在的或封存的）找，不同課表的天可能同 id
function sessionDay(s) {
  const p = s.programId === prog().id ? prog() : (state.archived || []).find((x) => x.id === s.programId);
  const d = p && p.days.find((x) => x.id === s.dayId);
  return { name: d ? d.name : (s.dayName || '已刪除的課表'), color: d ? d.color : null };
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
    const sample = w == null ? '' : `例如上次記的 ${fmtW(w)} ${from}：選「是」會變成 ${fmtW(w)} ${to}，選「不是」會換算成 ${fmtW(convert(w, from, to))} ${to}。`;
    const pick = await choiceDialog(`以前的${ex.name}也是 ${to} 嗎？`,
      `有 ${old.length} 次紀錄是用 ${from} 記的。${sample}`,
      [['same', `是，以前記的就是 ${to}`, 'btn-primary'], ['convert', `不是，以前真的是 ${from}`, '']]);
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
  toast(`${ex.name} 改用 ${to}`);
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
function setText(x, conv = (w) => w) {
  return `${fmtW(conv(x.w))}×${x.r}` + (x.d || []).map((d) => `+${fmtW(conv(d.w))}×${d.r}`).join('');
}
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
  return n === 0 ? '今天' : n === 1 ? '昨天' : `${n} 天前`;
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
function sessionVolume(s, unit = volUnit(s)) {
  let v = 0;
  for (const it of s.items) {
    for (const set of it.sets) {
      v += convert(set.w || 0, itUnit(s, it), unit) * set.r;
      for (const d of set.d || []) v += convert(d.w || 0, itUnit(s, it), unit) * d.r; // 遞減的也算進總量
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
    const it = s.items.find((x) => x.exId === exId && x.sets.length);
    if (it) {
      const conv = (w) => convert(w, itUnit(s, it), exUnit(exId));
      return { session: s, target: it.target, sets: it.sets.map((x) => ({ w: conv(x.w), r: x.r, ...(x.d ? { d: x.d.map((d) => ({ w: conv(d.w), r: d.r })) } : {}) })) };
    }
  }
  return null;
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
  return u && a.dist ? `${fmtW(a.dist)} ${u === 'm' ? '公尺' : '公里'}` : '';
}
function actMeta(a) {
  return [a.min ? `${a.min} 分` : '', actDistText(a), ACT_LEVELS[a.level], a.kcal ? `約 ${a.kcal} kcal` : ''].filter(Boolean).join(' · ');
}

let actDraft = null; // 表單裡選的種類和強度

// dayId：從課表的其他運動日打開（只列那天的運動，記下來算進本週的次數）
function openActivityForm(id, dayId = null) {
  const a = id ? (state.activities || []).find((x) => x.id === id) : null;
  const today = ymd(Date.now());
  const day = dayId ? dayById(dayId) : a && a.dayId && a.programId === prog().id ? dayById(a.dayId) : null;
  const plan = day && isActDay(day) ? day : null;
  const types = plan && !a ? [...plan.act.types, ...(plan.act.types.includes('other') ? [] : ['other'])] : Object.keys(ACT_TYPES);
  actDraft = { type: a ? a.type : types[0], level: a ? a.level : 1, dayId: a ? a.dayId || null : plan && plan.id };
  openModal(`
    <div class="row"><h2 style="margin:0">${a ? '編輯運動' : plan ? esc(plan.name) : '其他運動'}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    ${plan ? `<p class="small muted act-plan-note">算在課表「${esc(plan.name)}」，本週次數會加一</p>` : ''}
    <div class="act-types" id="act-types">${types.map((k) => [k, ACT_TYPES[k]]).map(([k, t]) => `
      <button type="button" class="act-type${k === actDraft.type ? ' active' : ''}" data-action="act-type" data-v="${k}"><span>${t.ico}</span>${t.name}</button>`).join('')}</div>
    <div id="act-name-row" style="margin-top:12px${actDraft.type === 'other' ? '' : ';display:none'}">
      <label class="small muted" for="act-name">運動名稱</label>
      <input class="inp" id="act-name" maxlength="20" placeholder="例如：攀岩、拳擊" value="${a && a.name ? esc(a.name) : ''}">
    </div>
    <div class="act-date-row"><label class="small muted" for="act-date">日期</label>
      <input class="inp" id="act-date" type="date" value="${a ? a.date : today}" max="${today}"></div>
    <div class="row act-fields">
      <div><label class="small muted" for="act-min">時間（分鐘）</label>
        <input class="inp" id="act-min" type="text" inputmode="numeric" value="${a ? a.min : ''}" placeholder="例如 45"></div>
      <div id="act-dist-box"><label class="small muted" for="act-dist" id="act-dist-label">距離</label>
        <input class="inp" id="act-dist" type="text" inputmode="decimal" value="${a && a.dist ? fmtW(a.dist) : ''}" placeholder="選填"></div>
    </div>
    <label class="small muted" style="display:block;margin-top:12px">強度</label>
    <div class="seg act-level" id="act-level">${ACT_LEVELS.map((l, i) => `<button type="button" class="${i === actDraft.level ? 'active' : ''}" data-action="act-level" data-v="${i}">${l}</button>`).join('')}</div>
    <div class="act-kcal" id="act-kcal"></div>
    <label class="small muted" for="act-note" style="display:block;margin-top:10px">備註</label>
    <textarea id="act-note" placeholder="選填" maxlength="500" style="min-height:56px">${a ? esc(a.note) : ''}</textarea>
    <div class="btn-row">
      ${a ? `<button type="button" class="btn btn-danger" data-action="act-del" data-id="${esc(a.id)}">刪除</button>` : ''}
      <button type="button" class="btn btn-primary" data-action="act-save" data-id="${a ? esc(a.id) : ''}" style="flex:2">儲存</button>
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
    $('#act-dist-label').textContent = t.dist === 'm' ? '距離（公尺）' : '距離（公里）';
  }
  const min = parseNum($('#act-min').value) || 0;
  const date = $('#act-date').value || ymd(Date.now());
  const w = actWeight(date);
  $('#act-kcal').innerHTML = min
    ? `大約消耗 <b class="num">${actKcal(actDraft.type, actDraft.level, min, date)}</b> kcal<small>依體重 ${fmtW(w.kg)} kg${w.guess ? '（還沒記過體重，先用 55 kg）' : ''}估算</small>`
    : '<small>填時間就會估算消耗的熱量</small>';
}

function saveActivity(id) {
  const min = Math.round(parseNum($('#act-min').value) || 0);
  if (!min || min > 1440) { $('#act-min').focus(); toast('填一下運動了幾分鐘'); return; }
  const date = $('#act-date').value;
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || date > ymd(Date.now())) { toast('日期不對'); return; }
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
  toast(`已記錄${actName(data)} ${min} 分鐘`);
}

function activityRowHtml(a) {
  const d = dateFromKey(a.date);
  return `
    <button type="button" class="card session act-row" data-action="act-edit" data-id="${esc(a.id)}">
      <div class="s-date">${d.getDate()}<small>週${WEEKDAY[d.getDay()]}</small></div>
      <div class="act-main"><span class="chip act-chip">${actType(a).ico} ${esc(actName(a))}</span><span class="act-meta num">${actMeta(a)}</span></div>
      <svg class="s-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
    </button>`;
}

/* =========================================================
 * 訓練流程
 * ========================================================= */
// bf：補記之前的訓練 { at: 那天幾點開始, min: 練了幾分鐘 }
function startSession(dayId, bf = null) {
  const day = dayById(dayId);
  if (!day.items.length) { toast('這天還沒有動作，先到「我的」→ 課表加動作'); return; }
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
    items: day.items.map(([exId, n, reps, o = {}], ii) => {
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
      return { exId, unit: exUnit(exId), target: reps, planned: n, sets, ...(o.ss && ii < day.items.length - 1 ? { ss: true } : {}) };
    }),
  };
  saveState();
  if (!bf) requestWakeLock();
  render();
  window.scrollTo(0, 0);
}

/* ---------- 補記之前的訓練 ---------- */
function openBackfill() {
  const today = ymd(Date.now());
  const next = nextDayId();
  const days = prog().days.filter((d) => !isActDay(d)).map((d) => `<button type="button" class="pick${d.id === next ? ' active' : ''}" data-action="bf-day" data-id="${esc(d.id)}" aria-pressed="${d.id === next}">${esc(d.name)}</button>`).join('');
  openModal(`
    <h2>補記訓練</h2>
    <p class="small muted">之前練過忘了記？選日期和課表，接著跟平常一樣填重量、打勾，最後按「完成訓練」就會記在那天。</p>
    <label class="bf-label" for="bf-date">哪一天</label>
    <input class="inp" id="bf-date" type="date" max="${today}" value="${ymd(Date.now() - 864e5)}">
    <div class="bf-label">練哪個課表</div>
    <div class="lib" id="bf-days">${days}</div>
    <label class="bf-label" for="bf-min">練了多久</label>
    <div class="row"><input class="inp" id="bf-min" type="number" inputmode="numeric" min="5" max="300" value="${TARGET_MIN}" style="flex:1"><span class="muted">分鐘</span></div>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" data-action="bf-go" style="flex:2">開始補記</button>
    </div>`);
}
function startBackfill() {
  const date = $('#bf-date').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > ymd(Date.now())) { toast('選今天或以前的日期'); return; }
  const id = $('#bf-days .pick.active')?.dataset.id;
  if (!id) { toast('選一個課表'); return; }
  const min = Math.min(300, Math.max(5, parseInt($('#bf-min').value, 10) || TARGET_MIN));
  const [y, m, d] = date.split('-').map(Number);
  // 那天傍晚 6 點開始（今天的話不能比現在晚）
  const at = Math.min(new Date(y, m - 1, d, 18).getTime(), Date.now() - min * 60000);
  closeModal();
  startSession(id, { at, min });
  toast(`補記 ${m}/${d} 的${dayById(id).name}`);
}

function activeCounts() {
  const a = state.active;
  let done = 0, planned = 0;
  for (const it of a.items) {
    planned += it.planned;
    done += it.sets.filter((s) => s.done).length;
  }
  return { done, planned };
}

function finishSession() {
  const a = state.active;
  const doneAts = a.items.flatMap((it) => it.sets.filter((s) => s.done).map((s) => s.doneAt || a.startedAt));
  const lastDone = Math.max(a.startedAt, ...doneAts);
  // 忘記按完成的話，以最後一組時間 + 2 分鐘當結束時間；補記就是開始 + 練了幾分鐘
  const endedAt = a.backfill ? a.startedAt + (a.dur || TARGET_MIN) * 60000
    : Date.now() - lastDone > 30 * 60000 ? lastDone + 2 * 60000 : Date.now();

  const session = {
    id: a.id,
    dayId: a.dayId,
    dayName: a.dayName,
    programId: a.programId,
    unit: a.unit,
    startedAt: a.startedAt,
    endedAt,
    note: a.note.trim(),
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

  const prs = [];
  for (const it of session.items) {
    const before = bestWeight(it.exId);
    const now = bestWeight(it.exId, [session]);
    if (before && now && now.w > before.w) prs.push({ exId: it.exId, w: now.w, prev: before.w });
  }

  state.sessions.push(session);
  state.sessions.sort((x, y) => x.startedAt - y.startedAt); // 補記的插回那天的位置
  state.active = null;
  openCards = new Set();
  stopRest();
  $('#toast').classList.remove('show');
  saveState();
  releaseWakeLock();
  render();
  showSummary(session, prs);
}

function discardSession() {
  state.active = null;
  stopRest();
  saveState();
  releaseWakeLock();
  render();
  toast('已放棄這次訓練');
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
// 超級組一輪一個勾：A、B 這一輪的組一起完成（或一起取消），做完才休息
function toggleRound(a, b, s) {
  const items = state.active.items;
  const sets = items.slice(a, b + 1).map((it) => it.sets[s]).filter(Boolean);
  const before = currentIndex();
  if (sets.every((x) => x.done)) {
    for (const x of sets) { x.done = false; delete x.doneAt; }
  } else {
    for (let m = a; m <= b; m++) {
      const x = items[m].sets[s];
      if (!x) continue;
      const k = (x.d || []).findIndex((d) => d.w == null || !d.r);
      const [sel, msg] = x.w == null ? [`.set[data-i="${m}"][data-s="${s}"]`, `先填${exById(items[m].exId).name}的重量喔`]
        : !x.r ? [`.set[data-i="${m}"][data-s="${s}"]`, '次數要大於 0']
        : k >= 0 ? [`.set-drop[data-i="${m}"][data-s="${s}"][data-k="${k}"]`, '先填遞減的重量喔'] : [];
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
  $('#ex-list').innerHTML = exListHtml();
  if (after !== before && (after < a || after > b)) {
    if (after >= 0) scrollToCard(after);
    else {
      toast('全部完成！🎉');
      setTimeout(() => $('[data-action=finish]')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' }), 150);
    }
  }
  if (sets.every((x) => x.done)) $(`.ss-round[data-a="${a}"][data-s="${s}"]`)?.classList.add('pop');
  updateSessionHead();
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
    set.done = false;
    delete set.doneAt;
  } else {
    if (set.w == null) {
      const input = $('input[data-field="w"]', rowEl);
      rowEl.classList.remove('shake'); void rowEl.offsetWidth; rowEl.classList.add('shake');
      input.focus();
      toast('先填重量喔');
      return;
    }
    if (!set.r) { toast('次數要大於 0'); return; }
    const k = (set.d || []).findIndex((d) => d.w == null || !d.r);
    if (k >= 0) {
      const drop = $(`.set-drop[data-i="${i}"][data-s="${s}"][data-k="${k}"]`);
      if (drop) { drop.classList.remove('shake'); void drop.offsetWidth; drop.classList.add('shake'); $('input', drop).focus(); }
      toast(set.d[k].w == null ? '先填遞減的重量喔' : '遞減的次數要大於 0');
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

  if (it.sets.filter((x) => x.done).length >= it.planned) openCards.delete(i);
  const after = currentIndex();
  if (after !== before) {
    // 換到下一個動作：整個清單重畫，捲到新的動作
    $('#ex-list').innerHTML = exListHtml();
    if (after >= 0) scrollToCard(after);
    else {
      toast('全部完成！🎉');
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

function nextSetText() {
  const a = state.active;
  if (!a) return '';
  const i = currentIndex();
  if (i < 0) return '';
  const it = a.items[i];
  const k = it.sets.findIndex((x) => !x.done);
  if (k < 0) return '';
  const [ga, gb] = ssRange(a.items, i, liveSs);
  if (ga !== gb) return `接著：超級組第 ${k + 1} 輪 · ${a.items.slice(ga, gb + 1).map((x) => exById(x.exId).name).join(' ＋ ')}`;
  const set = it.sets[k];
  return `接著：${exById(it.exId).name}${set.w != null ? ` · ${fmtW(set.w)}${a.unit} × ${set.r}` : ''}`;
}

function startRest(sec) {
  if (state.active && state.active.backfill) return; // 補記不用休息計時
  closeRestPop();
  rest = { endsAt: Date.now() + sec * 1000, total: sec, alerted: false };
  const el = $('#rest');
  el.hidden = false;
  el.classList.remove('ended');
  $('#rest-next').textContent = nextSetText();
  document.body.classList.add('has-rest');
  tickRest();
  scheduleRestPush();
}
function stopRest(keepPop = false) {
  cancelRestPush();
  rest = null;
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
      $('.rest-label', el).textContent = '休息結束';
      $('#rest-time').textContent = '上！';
      arc.style.strokeDashoffset = RING_C;
      beep();
      if (navigator.vibrate) navigator.vibrate([300, 120, 300, 120, 300]);
      restAlert();
    }
    if (left < -6) stopRest(true); // 提醒留著，等使用者點掉
    return;
  }
  $('.rest-label', el).textContent = '組間休息';
  $('#rest-time').textContent = clock(Math.ceil(left));
  arc.style.strokeDasharray = RING_C;
  arc.style.strokeDashoffset = RING_C * (1 - Math.min(1, left / rest.total));
}

// 休息結束：畫面中間跳提醒，點一下關掉；App 在背景就改發系統通知
function restAlert() {
  const next = nextSetText().replace(/^接著：/, '');
  if (document.hidden && restNotifyOn() && !pushOn()) {
    navigator.serviceWorker.ready.then((reg) => reg.showNotification('休息結束，該上了！', {
      body: next ? `下一組：${next}` : '', tag: 'rest', renotify: true, icon: 'icon-192.png', vibrate: [300, 120, 300],
    })).catch(() => {});
  }
  const pop = $('#rest-pop');
  restAlert.n = (restAlert.n || 0) + 1;
  $('.mascot-pop', pop).src = `mascots/${restAlert.n % 2 ? 'lulu' : 'mimi'}.png`;
  $('#rest-pop-next').textContent = next ? `下一組：${next}` : '';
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
    return;
  }
  let perm = Notification.permission;
  if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; } }
  if (perm !== 'granted') {
    input.checked = false;
    if (auto) localStorage.setItem(NOTIFY_KEY, 'off');
    say(perm === 'denied' ? '通知被關掉了，要到手機設定 → 通知 → Fit App 打開' : '沒有允許通知');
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
      say(st === 401 ? '登入過期了，到「我的」重新登入' : '連不上伺服器，等一下再試一次');
      return;
    }
    try {
      const reg = await swReg();
      if (!reg) throw new Error('no service worker');
      const sub = (await pushCurrent(reg)) || await pushSubscribe(reg);
      if (!sub) throw new Error('no sub');
    } catch (e) {
      input.checked = false;
      say('開不了推播，等一下再試一次');
      return;
    }
  } else if (isIos()) {
    input.checked = false;
    render();
    return;
  }
  localStorage.setItem(NOTIFY_KEY, '1');
  toast(auto ? '休息結束時會跳通知；不想要可以到「我的」關掉' : '休息結束時會跳通知，切到別的 App 也會');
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
  toast('休息通知失效了，到「我的」重新打開');
}
async function scheduleRestPush() {
  restPushId = null;
  if (!rest || !pushOn()) return;
  const id = uid();
  restPushId = id;
  try {
    const reg = await swReg();
    const sub = reg && await pushCurrent(reg);
    if (!sub) { if (reg) restNotifyLost(); restPushId = null; return; }
    const token = await window.cloud.idToken();
    await window.cloud.setRest(id);
    if (restPushId !== id || !rest || !token) return; // 已經跳過、又開始下一次，或沒登入
    const next = nextSetText().replace(/^接著：/, '');
    fetch(`${AI_URL}/rest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ sub: sub.toJSON(), id, ts: Date.now(), delay: Math.max(0, (rest.endsAt - Date.now()) / 1000), body: (next ? `下一組：${next}` : '').slice(0, 120) }),
    }).then((r) => { aiSeen = Date.now(); if (r.status === 410 || r.status === 403) restNotifyLost(); }).catch(() => { /* 沒網路：回到 App 時畫面上還是會提醒 */ });
  } catch (e) { restPushId = null; }
}
// 測試通知：10 秒後推一則，回到 App 時看伺服器記下的結果，找出哪一步沒過
let pushTest = null;
async function startPushTest() {
  const lines = [];
  const add = (ok, t) => lines.push(`<li class="${ok ? 'pt-ok' : 'pt-bad'}">${ok ? '✓' : '✗'} ${t}</li>`);
  add(Notification.permission === 'granted', `通知權限：${Notification.permission === 'granted' ? '已允許' : '沒有允許（設定 → 通知 → Fit App）'}`);
  const reg = await swReg();
  add(!!reg, reg ? 'App 的背景程式已裝好' : 'App 的背景程式沒裝好：把 App 完全關掉再打開');
  const sub = reg && await pushCurrent(reg).catch(() => null);
  add(!!sub, sub ? `推播訂閱：${new URL(sub.endpoint).hostname}` : '沒有推播訂閱：把開關關掉再打開');
  const token = await window.cloud.idToken();
  let st = 0;
  try { st = (await aiFetch('/rest/check', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).status; } catch (e) { st = 0; }
  add(st === 200, st === 200 ? '伺服器：這個帳號可以用推播' : st === 403 ? '伺服器：這個帳號不在名單上' : `伺服器連不上（${st || '沒網路'}）`);
  if (!sub || st !== 200) {
    openModal(`<h2>測試通知</h2><ul class="push-test">${lines.join('')}</ul><div class="btn-row"><button type="button" class="btn btn-primary" data-action="close-modal">好</button></div>`);
    return;
  }
  const id = 'test-' + uid();
  restPushId = null;
  await window.cloud.setRest(id);
  pushTest = { id, at: Date.now(), lines, res: null };
  fetch(`${AI_URL}/rest`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ sub: sub.toJSON(), id, delay: 10, body: '這是測試通知，看到就代表休息提醒可以用了' }),
  }).then((r) => { if (pushTest && pushTest.id === id) pushTest.res = r.status; }).catch((e) => { if (pushTest && pushTest.id === id) pushTest.res = 'cut'; });
  openModal(`<h2>測試通知</h2><ul class="push-test">${lines.join('')}</ul>
    <p><b>現在就鎖螢幕或切到別的 App</b>，10 秒後應該會跳通知。回到 Fit App 時這裡會告訴你結果。</p>
    <div class="btn-row"><button type="button" class="btn btn-ghost" data-action="close-modal">關閉</button></div>`);
}
async function showPushTestResult() {
  const t = pushTest;
  if (!t || Date.now() - t.at < 12000) return;
  pushTest = null;
  const log = await window.cloud.getRestLog();
  const mine = log && log.id === t.id ? log : null;
  const add = (ok, s) => t.lines.push(`<li class="${ok ? 'pt-ok' : 'pt-bad'}">${ok ? '✓' : '✗'} ${s}</li>`);
  let verdict;
  if (!mine) { add(false, '伺服器沒有收到這次的請求'); verdict = '請求在送出前就被擋住了（可能是網路），再試一次。'; }
  else if (mine.step === 'waiting') { add(true, '伺服器收到了'); add(false, '伺服器等到一半就被停掉，沒有送出'); verdict = 'App 切到背景時連線被 iPhone 切斷，伺服器也跟著停了。這個要改伺服器的做法，把這個畫面截圖給 Claude。'; }
  else if (mine.step === 'cancelled') { add(true, '伺服器收到了'); add(false, '被取消了（App 在時間到之前又排了別的休息）'); verdict = '再試一次，送出後不要在 App 裡按別的。'; }
  else if (mine.step === 'rejected') { add(true, '伺服器收到了'); add(false, `推播服務拒收（${mine.status}）`); verdict = '把開關關掉再打開重新訂閱，再試一次；還是不行就截圖給 Claude。'; }
  else { add(true, '伺服器收到了'); add(true, `已經送給推播服務（${mine.status}）`); verdict = '伺服器這邊都成功了。沒看到通知的話：檢查 設定 → 通知 → Fit App 是否允許「鎖定畫面」和「橫幅」，也確認沒有開專注模式。'; }
  if (t.res != null) t.lines.push(`<li class="pt-note">App 收到的回應：${t.res === 'cut' ? '連線中斷' : t.res}</li>`);
  openModal(`<h2>測試結果</h2><ul class="push-test">${t.lines.join('')}</ul><p>${verdict}</p>
    <div class="btn-row"><button type="button" class="btn btn-primary" data-action="close-modal">好</button></div>`);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && pushTest) setTimeout(showPushTestResult, 1500);
});

function cancelRestPush() {
  if (!restPushId) return;
  restPushId = null;
  if (window.cloud) window.cloud.setRest('');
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
    <button type="button" class="link-btn back-link" data-action="me-view" data-v="main">‹ 回到我的</button>
    ${planViewHtml()}`;
}

// 組間休息：我的 → 運動 直接改
const REST_OPTS = [30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300];
const restLabel = (sec) => (sec < 60 ? `${sec} 秒` : sec % 60 ? `${Math.floor(sec / 60)} 分 ${sec % 60} 秒` : `${sec / 60} 分鐘`);
const NOTIFY_KEY = 'fitapp.restNotify'; // 這支手機：休息結束時 App 在背景也跳通知
const canNotify = () => 'Notification' in window && 'serviceWorker' in navigator;
const restNotifyOn = () => canNotify() && localStorage.getItem(NOTIFY_KEY) === '1' && Notification.permission === 'granted';
function restNotifyHint() {
  if (!canNotify() && !isIos()) return '這個瀏覽器不支援通知';
  const signed = !!(window.cloud && window.cloud.signedIn());
  if (isIos()) {
    if (!canPush() || !isStandalone()) return 'iPhone 要從主畫面的 Fit App 圖示打開，才能開這個（iOS 16.4 以上）';
    if (!signed) return '要先在下面登入雲端同步才能開：休息結束由伺服器送通知過來';
    if (!pushReady) return '伺服器的推播還沒設定好，設好之後這裡就能開';
    return '切到別的 App 或鎖螢幕時，休息結束會跳通知（由伺服器送來，要有網路）';
  }
  return pushPossible() ? '切到別的 App 或鎖螢幕時，休息結束會跳通知（要有網路）' : '切到別的 App 時跳系統通知，螢幕鎖住時可能收不到';
}
function restCardHtml() {
  const opts = [...new Set([...REST_OPTS, state.restSec])].sort((a, b) => a - b)
    .map((s) => `<option value="${s}"${s === state.restSec ? ' selected' : ''}>${restLabel(s)}</option>`).join('');
  return `
    <div class="card feat-card">
      <div class="feat-row">
        <label class="feat-main" for="rest-sec"><b>組間休息</b><small>打勾完成一組後開始倒數，時間到會跳提醒</small></label>
        <select id="rest-sec" class="btn btn-ghost rest-sel">${opts}</select>
      </div>
      <label class="feat-row">
        <span class="feat-main"><b>切換 App 也通知</b><small>${restNotifyHint()}</small></span>
        <input type="checkbox" class="switch" id="rest-notify" role="switch"${restNotifyOn() && (!isIos() || pushPossible()) ? ' checked' : ''}${!canNotify() || (isIos() && !pushPossible()) ? ' disabled' : ''}>
      </label>
      ${pushOn() ? '<button type="button" class="btn btn-ghost btn-block push-test-btn" data-action="push-test">傳一則測試通知（10 秒後）</button>' : ''}
    </div>`;
}

/* 統計：訓練紀錄 / 動作進度 / 飲食體重 */
const DATA_VIEWS = [['diet', '飲食體重'], ['train', '訓練紀錄'], ['ex', '動作進度'], ['body', '身體組成']];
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
    line = done >= total ? `這週 ${done} 次全部練完了，超棒 ✨`
      : done ? `這週練了 ${done} 次，還差 ${total - done} 次，一起加油！`
        : '這週還沒練，今天來動一動吧～';
  } else if (dataView === 'ex') {
    who = 'lulu';
    if (progressGroup === OV || (!progressGroup && !progressEx)) {
      const O = overviewData();
      line = O.up.length ? `本週有 ${O.up.length} 個動作變強了，${exById(O.up[0].id).name} ${gainText(O.up[0])}！`
        : O.week.n ? '本週還沒有變重的動作，下次挑一個加點重量吧～' : '這週還沒練，練完我幫你看哪裡進步～';
      return `<div class="mascot mascot-say data-say" aria-hidden="true"><img src="mascots/lulu-avatar.png" alt=""><span>${esc(line)}</span></div>`;
    }
    if (progressEx === AN) {
      const A = groupAnalysis(progressGroup, anWeeks);
      line = !A.sets ? `${periodName(anWeeks)}還沒練到${progressGroup}喔`
        : anWeeks === 1 ? `本週${progressGroup}練了 ${A.sets} 組${A.plan ? `，課表排 ${A.plan} 組` : ''}`
        : `${periodName(anWeeks)}${progressGroup}練了 ${A.sets} 組，每週平均 ${fmtW(Math.round((A.sets / anWeeks) * 10) / 10)} 組`;
      return `<div class="mascot mascot-say data-say" aria-hidden="true"><img src="mascots/lulu-avatar.png" alt=""><span>${esc(line)}</span></div>`;
    }
    const best = progressEx && bestWeight(progressEx);
    line = best ? `${exById(progressEx).name}最重做到 ${fmtW(best.w)} ${exUnit(progressEx)} 了，好厲害！`
      : '練過之後，我幫你畫進步曲線～';
  } else {
    const days = Array.from({ length: 7 }, (_, i) => shiftDate(todayKey(), -i)).filter((k) => totalsOn(k).n).length;
    line = days >= 6 ? `這 7 天記了 ${days} 天，好認真 ♡`
      : days ? `這 7 天記了 ${days} 天，多記幾天比較看得出趨勢喔`
        : '記下吃的東西，我幫你看這週的趨勢～';
  }
  return `<div class="mascot mascot-say data-say" aria-hidden="true"><img src="mascots/${who}-avatar.png" alt=""><span>${esc(line)}</span></div>`;
}

function weekRingHtml(done, total) {
  const C = 2 * Math.PI * 22;
  const pct = Math.min(1, done / Math.max(1, total));
  return `
    <div class="week-ring" role="img" aria-label="本週 ${done} / ${total} 次">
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
  const actsOf = (d) => d.act.types.map((t) => `${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}`).join('、');
  const headline = week >= total ? '這週練完了，很棒 🎉' : state.sessions.length ? '今天繼續加油 💪' : '第一次訓練，開始吧！';
  const weekStart = ymd(startOfWeek(Date.now()));
  const weekActs = (state.activities || []).filter((a) => a.date >= weekStart).reverse();

  const last = lastOf(suggested);
  const hero = isActDay(suggested) ? `
    <button type="button" class="hero hero-act ${dayCls(suggested)}" data-action="start" data-day="${suggested.id}">
      <div class="hero-top">
        <span class="hero-tag">${suggested.act.wd === now.getDay() ? '今天' : '下一個'}</span>
        <span class="hero-meta">${suggested.act.wd != null ? `每週${WD_NAMES[suggested.act.wd]}` : '其他運動'}</span>
      </div>
      <div class="hero-name">${esc(suggested.name)}</div>
      <div class="hero-focus">${esc(suggested.focus) || '&nbsp;'}</div>
      <div class="hero-list">${suggested.act.types.map((t) => `<span>${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}</span>`).join('')}</div>
      <div class="hero-foot">
        <span>${last ? `上次 ${md(last.startedAt)} · ${daysAgo(last.startedAt)}` : '還沒記過'}</span>
        <span class="hero-cta">記錄運動 →</span>
      </div>
    </button>` : `
    <button type="button" class="hero ${dayCls(suggested)}" data-action="start" data-day="${suggested.id}">
      <div class="hero-top">
        <span class="hero-tag">下一個</span>
        <span class="hero-meta">${sets(suggested)} 組 · ${suggested.items.length} 個動作</span>
      </div>
      <div class="hero-name">${esc(suggested.name)}</div>
      <div class="hero-focus">${esc(suggested.focus) || '&nbsp;'}</div>
      <div class="hero-list">${suggested.items.map(([id, n, r]) => { const w = currentW(id); return `<span>${esc(exById(id).name)}<b>${n}×${r}</b>${w ? `<i class="num">${fmtW(w)} ${exUnit(id)}</i>` : ''}</span>`; }).join('')}</div>
      <div class="hero-foot">
        <span>${last ? `上次 ${md(last.startedAt)} · ${daysAgo(last.startedAt)}` : '還沒練過'}</span>
        <span class="hero-cta">開始訓練 →</span>
      </div>
    </button>`;

  const others = prog().days.filter((d) => d.id !== suggested.id).map((d) => {
    const l = lastOf(d);
    return `
      <button type="button" class="day-row ${dayCls(d)}" data-action="start" data-day="${d.id}">
        <span class="day-dot"></span>
        <span class="day-row-main"><b>${esc(d.name)}</b><span>${isActDay(d) ? `${d.act.wd != null ? `每週${WD_NAMES[d.act.wd]} · ` : ''}${actsOf(d)}` : `${esc(d.focus)}${d.focus ? ' · ' : ''}${sets(d)} 組`}</span></span>
        <span class="day-row-last">${l ? daysAgo(l.startedAt) : '未練'}</span>
        <span class="chev" aria-hidden="true">›</span>
      </button>`;
  }).join('');

  return `
    <div class="hello">
      <div>
        <div class="hello-date">${now.getMonth() + 1} 月 ${now.getDate()} 日 · 週${WEEKDAY[now.getDay()]}</div>
        <div class="hello-title">${headline}</div>
      </div>
      ${weekRingHtml(week, total)}
    </div>
    <div class="hero-wrap peek-wrap"><img class="mascot mascot-peek" src="mascots/mimi.png" alt="" aria-hidden="true">${hero}</div>
    ${others ? `<div class="section-title">其他課表</div><div class="card list-card">${others}</div>` : ''}
    <button type="button" class="card act-add bf-add" data-action="backfill">
      <span class="act-add-ico" aria-hidden="true">📝</span>
      <span class="plan-link-main"><b>補記之前的訓練</b><span>昨天、前天練了忘了記，在這裡補上</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>
    <div class="section-title">其他運動</div>
    <button type="button" class="card act-add" data-action="act-add">
      <span class="act-add-ico" aria-hidden="true">🏊</span>
      <span class="plan-link-main"><b>記錄其他運動</b><span>游泳、跑步、騎車、瑜伽……</span></span>
      <span class="act-add-plus" aria-hidden="true">＋</span>
    </button>
    ${weekActs.length ? `<div class="h-list act-week">${weekActs.map(activityRowHtml).join('')}</div>` : ''}`;
}

function sessionHtml() {
  const a = state.active;
  const d = { ...dayById(a.dayId), ...sessionDay(a) };
  return `
    <div class="session-intro ${dayCls(d)}">
      <span class="chip">${esc(d.name)}</span>
      <span class="muted small">${esc(d.focus)}</span>
      <span class="spacer"></span>
      ${a.backfill ? '' : `<span class="muted small">目標 ${TARGET_MIN} 分內</span>`}
    </div>
    ${a.backfill ? `<div class="backfill-note">📝 補記 <b>${md(a.startedAt)}（週${WEEKDAY[new Date(a.startedAt).getDay()]}）</b>的訓練 · 練了 ${a.dur} 分鐘，打勾不會開始休息計時</div>` : sessionSayHtml()}
    <div id="ex-list">${exListHtml()}</div>
    <div class="card">
      <label for="note" class="small muted">筆記</label>
      <textarea id="note" placeholder="這次的身體狀況、感覺…">${esc(a.note)}</textarea>
      ${(() => {
        const prev = state.sessions.filter((x) => x.dayId === a.dayId && x.note && x.startedAt < a.startedAt).sort((x, y) => y.startedAt - x.startedAt)[0];
        return prev ? `<p class="small muted prev-note">上次（${md(prev.startedAt)}）的筆記：${esc(prev.note)}</p>` : '';
      })()}
      <p class="small muted prev-note">每個動作固定要記的（插銷格數、動作要點）寫在動作的「＋ 備註」，下次會自己出現。</p>
    </div>
    <div class="peek-wrap finish-wrap"><img class="mascot mascot-peek mascot-finish" src="mascots/lulu.png" alt="" aria-hidden="true">
    <button type="button" class="btn btn-primary btn-block btn-lg" data-action="finish">完成訓練</button></div>
    <button type="button" class="link-btn muted-link" data-action="discard">放棄這次</button>`;
}

// 可愛動物：訓練中 Mimi / Lulu 依進度說一句話（每打勾一組就更新）
function sessionSay() {
  const { done, planned } = activeCounts();
  if (done >= planned) return ['lulu', '全部完成！按最下面的「完成訓練」🎉'];
  if (!done) return ['mimi', '準備好了嗎？先熱身，再慢慢加重量喔'];
  if (done < planned / 2) return ['mimi', `第 ${done} 組完成，穩穩來，每一組都算數 💪`];
  return ['lulu', `過一半了！還剩 ${planned - done} 組，再撐一下～`];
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
  return `
      <div class="set${s.done ? ' is-done' : ''}${si >= it.planned ? ' extra' : ''}" data-i="${i}" data-s="${si}">
        <span class="set-no">${label}</span>
        <div class="field"><input data-field="w" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" aria-label="${esc(exById(it.exId).name)}第 ${si + 1} 組重量" placeholder="重量" value="${s.w == null ? '' : fmtW(s.w)}"><button type="button" class="unit unit-btn" data-action="set-unit" data-i="${i}" aria-label="單位 ${unit}，點一下換成 ${unit === 'kg' ? 'lb' : 'kg'}">${unit}</button></div>
        <span class="times">×</span>
        <div class="field"><input data-field="r" type="text" inputmode="numeric" autocomplete="off" enterkeyhint="done" aria-label="${esc(exById(it.exId).name)}第 ${si + 1} 組次數" value="${s.r ?? ''}"><span class="unit">下</span></div>
        ${end}
      </div>${(s.d || []).map((d, k) => `
      <div class="set set-drop${s.done ? ' is-done' : ''}" data-i="${i}" data-s="${si}" data-k="${k}">
        <span class="set-no" aria-hidden="true">↳</span>
        <div class="field"><input data-field="dw" data-k="${k}" type="text" inputmode="decimal" autocomplete="off" aria-label="第 ${si + 1} 組遞減${s.d.length > 1 ? ` ${k + 1}` : ''}重量" placeholder="重量" value="${d.w == null ? '' : fmtW(d.w)}"><span class="unit">${unit}</span></div>
        <span class="times">×</span>
        <div class="field"><input data-field="dr" data-k="${k}" type="text" inputmode="numeric" autocomplete="off" aria-label="第 ${si + 1} 組遞減${s.d.length > 1 ? ` ${k + 1}` : ''}次數" value="${d.r ?? ''}"><span class="unit">下</span></div>
        <span class="drop-tag">遞減</span>
      </div>`).join('')}`;
}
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
  if (allDone && !open) sub = members.map((it, m) => `${SS_LETTERS[m]} ${it.sets.filter((x) => x.done).map((x) => setText(x)).join('、')}`).join(' ＋ ');

  const status = allDone
    ? '<span class="ex-status ok" aria-label="完成">✓</span>'
    : `<span class="ex-status${doneRounds ? ' part' : ''}">${doneRounds}/${planned}</span>`;

  let body = '';
  if (open) {
    const info = members.map((it, m) => {
      const last = lastFor(it.exId, state.active.startedAt);
      const unit = itUnit(state.active, it);
      return `<div class="ex-last"><i class="ss-letter">${SS_LETTERS[m]}</i>${last
        ? `上次 ${md(last.session.startedAt)}：<span class="num">${last.sets.map((x) => setText(x, (w) => convert(w, exUnit(it.exId), unit))).join('、')}</span> ${unit}`
        : '第一次做，先用輕重量找感覺'}</div>`;
    }).join('');
    const notes = members.map((it, m) => exNoteHtml(it.exId, SS_LETTERS[m]));
    const info2 = info + (notes.some((h) => h.includes('ex-note"')) ? notes.join('') : `<div class="ex-note-adds">${notes.join('')}</div>`);
    const roundsHtml = Array.from({ length: rounds }, (_, k) => {
      const sets = roundSets(k);
      const done = sets.every((x) => x.done);
      const rows = members.map((it, m) => (it.sets[k] ? setRowHtml(it, a + m, it.sets[k], k, itUnit(state.active, it), `<i class="ss-letter">${SS_LETTERS[m]}</i>`, '') : '')).join('');
      return `
        <div class="ss-round${done ? ' is-done' : ''}${k >= planned ? ' extra' : ''}" data-a="${a}" data-s="${k}">
          <div class="ss-round-no">第 ${k + 1} 輪</div>
          <div class="ss-rows">${rows}</div>
          <button type="button" class="tick" data-action="tick-round" data-a="${a}" data-b="${b}" data-s="${k}" aria-label="${done ? '取消完成' : `完成第 ${k + 1} 輪`}">${TICK_SVG}</button>
        </div>`;
    }).join('');
    body = `
      <div class="ex-body">
        ${info2}
        <div class="sets">${roundsHtml}</div>
        <button type="button" class="link-btn small" data-action="add-round" data-a="${a}" data-b="${b}">＋ 加一輪</button>
      </div>`;
  }

  return `
    <div class="card ex-card ss-card${allDone ? ' done' : ''}${isCur ? ' is-current' : ''}${open ? ' open' : ''}" data-i="${a}" data-m="${members.map((_, m) => a + m).join(' ')}">
      <button type="button" class="ex-head" data-action="toggle-ex" data-i="${a}" aria-expanded="${open}">
        <span class="ex-num">${cardNum(a)}</span>
        <span class="ex-main">
          <b><span class="ss-badge">超級組</span><span class="ss-hint">一輪一個勾</span></b>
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
    ? `<button type="button" class="ex-note" data-action="ex-note" data-id="${esc(id)}"><span>📝 ${label ? `<b>${esc(label)}</b> ` : ''}${esc(note)}</span><i>改</i></button>`
    : `<button type="button" class="link-btn small ex-note-add" data-action="ex-note" data-id="${esc(id)}">＋ 備註${label ? `（${esc(label)}）` : ''}</button>`;
}
function openNoteEdit(id) {
  const ex = exById(id);
  openModal(`
    <h2>${esc(ex.name)} 的備註</h2>
    <p class="small muted">每次練這個動作都會看到，例如插銷格數、動作要點。</p>
    <textarea class="inp ef-note" id="note-edit" maxlength="${NOTE_MAX}" placeholder="例如 插銷第 5 格、手肘夾緊、慢放 3 秒">${esc(ex.note || '')}</textarea>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" data-action="note-save" data-id="${esc(id)}">儲存</button>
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
  const dropText = it.sets[0] && it.sets[0].d ? ` · 遞減 ${it.sets[0].d.length} 次` : '';
  if (allDone && !open) sub = doneSets.map((s) => setText(s)).join('、') + ` ${unit}`;
  else if (!open && last) sub = `${it.planned} 組 × ${it.target}${dropText} · 上次 ${fmtW(convert(last.sets[0].w, exUnit(it.exId), unit))}${unit}`;
  else sub = `${it.planned} 組 × ${it.target}${dropText}`;

  const status = allDone
    ? '<span class="ex-status ok" aria-label="完成">✓</span>'
    : `<span class="ex-status${doneSets.length ? ' part' : ''}">${doneSets.length}/${it.planned}</span>`;

  let body = '';
  if (open) {
    let info = '<div class="ex-last">第一次做，先用輕重量找感覺</div>';
    if (last) {
      const sets = last.sets.map((s) => setText(s, (w) => convert(w, exUnit(it.exId), unit))).join('、');
      const hitAll = last.sets.length >= Math.min(it.planned, 2) && last.sets.every((s) => s.r >= it.target);
      info = `
        <div class="ex-last">上次 ${md(last.session.startedAt)}：<span class="num">${sets}</span> ${unit}</div>
        ${hitAll ? '<div class="hint hint-up">上次全組達標 → 這次試著加重 💪</div>' : '<div class="hint hint-keep">上次有組沒做滿 → 先維持重量</div>'}`;
    }
    info += exNoteHtml(it.exId);
    const rows = it.sets.map((s, si) => setRowHtml(it, i, s, si, unit, si + 1,
      `<button type="button" class="tick" data-action="tick" aria-label="${s.done ? '取消完成' : '完成這組'}">${TICK_SVG}</button>`)).join('');
    body = `
      <div class="ex-body">
        ${info}
        <div class="sets">${rows}</div>
        <button type="button" class="link-btn small" data-action="add-set" data-i="${i}">＋ 加一組</button>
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

function updateSessionHead() {
  const bar = $('#topbar-progress > div');
  if (!state.active) { document.body.classList.remove('in-session'); return; }
  document.body.classList.add('in-session');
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
    sub.textContent = tab === 'train' ? `補記 ${md(state.active.startedAt)} · ${done}/${planned} 組` : `補記 ${md(state.active.startedAt)} 中`;
    sub.classList.remove('over');
  } else if (state.active) {
    const sec = (Date.now() - state.active.startedAt) / 1000;
    const { done, planned } = activeCounts();
    sub.textContent = tab === 'train' ? `${clock(sec)} · ${done}/${planned} 組` : `訓練中 ${clock(sec)}`;
    sub.classList.toggle('over', sec > TARGET_MIN * 60);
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

function showSummary(session, prs) {
  const d = sessionDay(session);
  const prHtml = prs.length
    ? `<div class="pr-banner">🏆 新紀錄！<br>${prs.map((p) => `<b>${esc(exById(p.exId).name)}</b> ${fmtW(p.prev)} → ${fmtW(p.w)} ${exUnit(p.exId)}`).join('<br>')}</div>`
    : '';
  openModal(`
    ${confettiHtml()}
    <div class="sum-head">
      <div class="sum-emoji">🎉</div>
      <div class="mascot mascot-duo" aria-hidden="true"><img src="mascots/lulu.png" alt=""><img src="mascots/mimi.png" alt=""></div>
      <h2>練完了！</h2>
      <p class="muted">${esc(d.name)} · ${md(session.startedAt)} 週${WEEKDAY[new Date(session.startedAt).getDay()]}</p>
    </div>
    <div class="summary-grid">
      <div><div class="v">${minutes(session.endedAt - session.startedAt)}</div><div class="k">分鐘</div></div>
      <div><div class="v">${sessionSetCount(session)}</div><div class="k">組</div></div>
      <div><div class="v">${fmtVolume(sessionVolume(session))}</div><div class="k">訓練量 ${volUnit(session)}</div></div>
    </div>
    ${prHtml}
    <p class="small muted" style="margin-top:18px;text-align:center">今天感覺如何？</p>
    <div class="mood">${MOODS.map((m, i) => `<button type="button" data-action="mood" data-id="${session.id}" data-v="${i}">${m}</button>`).join('')}</div>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="train-share" data-v="d:${ymd(session.startedAt)}">分享成果</button>
      <button type="button" class="btn btn-primary" data-action="close-modal" style="flex:1.4">好</button>
    </div>`);
}

/* =========================================================
 * 畫面：紀錄
 * ========================================================= */
function renderHistory() {
  const sessions = state.sessions;
  const acts = state.activities || [];
  if (!sessions.length && !acts.length) {
    return `<div class="empty"><b>還沒有紀錄</b>練完第一次之後，紀錄會出現在這裡</div>`;
  }
  const totalSets = sessions.reduce((n, s) => n + sessionSetCount(s), 0);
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
    const sets = ss.reduce((n, s) => n + sessionSetCount(s), 0);
    const parts = [
      ss.length ? `重訓 ${ss.length} 次 · ${sets} 組 · 平均 ${minutes(mins)} 分` : '',
      as.length ? `其他運動 ${as.length} 次 · ${as.reduce((n, a) => n + a.min, 0)} 分` : '',
    ].filter(Boolean).join('<br>');
    return `
      <div class="h-month">
        <div class="h-mhead"><b>${g.y !== thisYear ? `${g.y} 年 ` : ''}${g.m} 月</b><span>${parts}</span></div>
        <div class="h-list">${g.list.map((e) => (e.s ? sessionDetailHtml(e.s) : activityRowHtml(e.a))).join('')}</div>
      </div>`;
  }).join('');
  const restMonths = months.slice(histMonths);
  const restCount = restMonths.reduce((n, g) => n + g.list.length, 0);
  const more = restCount
    ? `<button type="button" class="btn btn-ghost btn-block h-more" data-action="hist-more">顯示更早的紀錄（還有 ${restCount} 筆）</button>`
    : '';
  const filter = days.length > 1 || acts.length ? `
    <div class="chips h-filter">
      <button type="button" class="pick ${histDay === 'all' ? 'active' : ''}" data-action="hist-day" data-v="all">全部</button>
      ${days.map((d) => `<button type="button" class="pick ${dayCls(d)} ${histDay === d.id ? 'active' : ''}" data-action="hist-day" data-v="${esc(d.id)}">${esc(d.name)}</button>`).join('')}
      ${acts.length ? `<button type="button" class="pick pick-act ${histDay === 'act' ? 'active' : ''}" data-action="hist-day" data-v="act">其他運動</button>` : ''}
    </div>` : '';
  const list = (shown.length ? monthHtml + more : `<div class="empty small">${histDay === 'act' ? '還沒有其他運動的紀錄' : '這個課表還沒有紀錄'}</div>`);
  const weekStart = ymd(startOfWeek(Date.now()));
  const weekActs = acts.filter((a) => a.date >= weekStart).length;

  return `
    <div class="stats">
      <div class="stat"><div class="v">${weekDone()}<span class="muted" style="font-size:calc(14px * var(--fs))"> / ${perWeek()}</span></div><div class="k">本週訓練</div></div>
      <div class="stat"><div class="v">${weekActs}</div><div class="k">本週其他運動</div></div>
      <div class="stat"><div class="v">${totalSets}</div><div class="k">累計組數</div></div>
    </div>
    <button type="button" class="btn btn-ghost btn-block share-open" data-action="train-share">分享訓練成果（今天、昨天、本週、本月）</button>
    <div class="section-title">最近 12 週</div>
    <div class="card">${heatHtml()}</div>
    <div class="section-title">每次紀錄</div>
    ${filter}
    ${list}`;
}

// 最近 12 週的訓練日曆：一直欄是一週（左舊右新），一橫列是星期幾；上面標月份，左邊標星期
function heatHtml() {
  const colored = perWeek() <= HEAT_COLOR_MAX;
  const byDate = new Map();
  for (const s of state.sessions) if (!byDate.has(ymd(s.startedAt))) byDate.set(ymd(s.startedAt), s);
  const actDays = new Map();
  for (const a of state.activities || []) if (!actDays.has(a.date)) actDays.set(a.date, a);
  const start = startOfWeek(Date.now());
  start.setDate(start.getDate() - 7 * 11);
  const today = ymd(Date.now());
  const now = new Date();
  // 本週那一欄：底色帶 + 下方「本週」字樣（放最前面，才會在格子後面）
  const out = ['<span class="heat-now" aria-hidden="true"></span><span class="heat-now-label">本週</span>'];
  // 星期標示（第 1 欄）
  ['一', '二', '三', '四', '五', '六', '日'].forEach((w, r) => out.push(`<span class="heat-wd" style="grid-row:${r + 2}">${w}</span>`));
  // 月份標示：這一週裡有某月 1 號就標那個月；第一欄標起始月份（下週馬上換月就不標，避免擠在一起）
  let lastMonth = -1;
  for (let w = 0; w < 12; w++) {
    const d0 = new Date(start); d0.setDate(start.getDate() + 7 * w);
    let m = -1;
    for (let k = 0; k < 7; k++) {
      const d = new Date(d0); d.setDate(d0.getDate() + k);
      if (d.getDate() === 1) { m = d.getMonth(); break; }
    }
    if (w === 0) {
      const next = new Date(d0); next.setDate(d0.getDate() + 7);
      const soon = [...Array(7)].some((_, k) => { const d = new Date(next); d.setDate(next.getDate() + k); return d.getDate() === 1; });
      if (m < 0 && !soon) m = d0.getMonth();
    }
    if (m >= 0 && m !== lastMonth) {
      out.push(`<span class="heat-mo" style="grid-column:${w + 2} / span 3">${m + 1}月</span>`);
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
    const label = `${d.getMonth() + 1}/${d.getDate()} 週${WEEKDAY[d.getDay()]}${s ? ' ' + sessionDay(s).name : ''}${a ? ' ' + actName(a) : ''}`;
    out.push(`<i class="${cls}" style="grid-column:${Math.floor(i / 7) + 2};grid-row:${(i % 7) + 2}" title="${esc(label)}"></i>`);
  }
  const legend = colored
    ? prog().days.map((d) => `<span class="${dayCls(d)}">${esc(d.name)}</span>`).join('')
    : '<span>有訓練</span>';
  const actLegend = (state.activities || []).length ? '<span class="act">其他運動</span>' : '';
  return `<div class="heat" role="img" aria-label="最近 12 週訓練日曆">${out.join('')}</div>
    <div class="heat-legend">${legend}${actLegend}<span class="heat-today">今天</span></div>`;
}

function sessionDetailHtml(s) {
  const d = sessionDay(s);
  const dt = new Date(s.startedAt);
  const exRows = s.items.map((it) => {
    const sets = it.sets.map((x) => setText(x, (w) => convert(w, itUnit(s, it), exUnit(it.exId)))).join('、');
    return `<div class="s-ex"><b>${esc(exById(it.exId).name)}${it.ss ? ' <small class="muted">超級組</small>' : ''}</b><span>${sets} <small class="muted">${exUnit(it.exId)}</small></span></div>`;
  }).join('');
  return `
    <details class="card session ${dayCls(d)}">
      <summary>
        <div class="s-date">${dt.getDate()}<small>週${WEEKDAY[dt.getDay()]}</small></div>
        <div class="s-name"><span class="chip">${esc(d.name)}</span>${s.mood != null ? `<span aria-label="心情">${MOODS[s.mood]}</span>` : ''}</div>
        <div class="s-meta">${minutes(s.endedAt - s.startedAt)} 分 · ${sessionSetCount(s)} 組</div>
        <svg class="s-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </summary>
      <div class="s-body">
        ${exRows}
        ${s.note ? `<div class="s-note">${esc(s.note)}</div>` : ''}
        <div class="row small muted" style="margin-top:8px">
          <span>訓練量 ${fmtVolume(sessionVolume(s))} ${volUnit(s)}</span>
          <span class="spacer"></span>
          <button type="button" class="link-btn" data-action="train-share" data-v="d:${ymd(s.startedAt)}">分享</button>
          <button type="button" class="link-btn" style="color:var(--danger)" data-action="delete-session" data-id="${s.id}">刪除</button>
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
    const it = s.items.find((x) => x.exId === exId && x.sets.length);
    if (!it) continue;
    const conv = (w) => convert(w, itUnit(s, it), exUnit(exId)) ?? 0;
    const sets = it.sets.map((x) => ({ w: conv(x.w), r: x.r, ...(x.d ? { d: x.d.map((d) => ({ w: conv(d.w), r: d.r })) } : {}) }));
    const top = sets.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.r > a.r) ? b : a));
    const vol = sets.reduce((n, x) => n + x.w * x.r + (x.d || []).reduce((m, d) => m + d.w * d.r, 0), 0);
    pts.push({ t: s.startedAt, top, vol, sets });
  }
  return pts;
}

/* ---------- 跟上次比：進步了沒 ---------- */
// 一次訓練裡這個動作的每一組（換成動作的單位）
function exSetsIn(s, exId) {
  const it = s.items.find((x) => x.exId === exId && x.sets.length);
  if (!it) return null;
  const u = exUnit(exId);
  return it.sets.map((x) => ({ w: convert(x.w || 0, itUnit(s, it), u) ?? 0, r: x.r || 0 }));
}
const topSet = (sets) => sets.reduce((m, x) => (x.w > m.w + 1e-9 || (Math.abs(x.w - m.w) < 1e-9 && x.r > m.r) ? x : m));
const setsVol = (sets) => sets.reduce((n, x) => n + x.w * x.r, 0);
// now / prev：兩次的每一組。回傳 kind：w 變重、r 同重量多做幾下、v 總量變多、same、down、new
function compareSets(now, prev) {
  const T = topSet(now);
  if (!prev) return { kind: 'new', top: T };
  const P = topSet(prev);
  const kind = T.w > P.w + 1e-9 ? 'w'
    : Math.abs(T.w - P.w) < 1e-9 && T.r > P.r ? 'r'
      : T.w >= P.w - 1e-9 && setsVol(now) > setsVol(prev) * 1.04 ? 'v'
        : T.w < P.w - 1e-9 || (Math.abs(T.w - P.w) < 1e-9 && T.r < P.r) ? 'down' : 'same';
  return { kind, top: T, prevTop: P, vol: setsVol(now), prevVol: setsVol(prev) };
}
const UP_KINDS = ['w', 'r', 'v'];
// 這一次（s）的這個動作，跟上一次練它比
function exChange(s, exId) {
  const now = exSetsIn(s, exId);
  if (!now) return null;
  let prev = null;
  for (const x of state.sessions) if (x.startedAt < s.startedAt && (!prev || x.startedAt > prev.startedAt) && exSetsIn(x, exId)) prev = x;
  return { id: exId, u: exUnit(exId), prevAt: prev && prev.startedAt, ...compareSets(now, prev && exSetsIn(prev, exId)) };
}
// 進步了多少（短字）：+2.5 kg、+2 下、總量 +8%
function gainText(c) {
  if (c.kind === 'w') return `+${fmtW(Math.round((c.top.w - c.prevTop.w) * 100) / 100)} ${c.u}`;
  if (c.kind === 'r') return `+${c.top.r - c.prevTop.r} 下`;
  if (c.kind === 'v') return `總量 +${Math.round((c.vol / c.prevVol - 1) * 100)}%`;
  return '';
}
// 從多少到多少
function fromToText(c) {
  const t = (x) => (x.w ? `${fmtW(x.w)}${c.u === 'kg' || c.u === 'lb' ? '' : ''} × ${x.r}` : `${x.r} 下`);
  if (c.kind === 'w') return c.top.w && c.prevTop.w ? `${fmtW(c.prevTop.w)} → ${fmtW(c.top.w)} ${c.u}` : `${t(c.prevTop)} → ${t(c.top)}`;
  if (c.kind === 'r') return c.top.w ? `${fmtW(c.top.w)} ${c.u}：${c.prevTop.r} → ${c.top.r} 下` : `${c.prevTop.r} → ${c.top.r} 下`;
  if (c.kind === 'v') return `${fmtVolume(c.prevVol)} → ${fmtVolume(c.vol)} ${c.u}`;
  return c.top.w ? `${fmtW(c.top.w)} ${c.u} × ${c.top.r}` : `${c.top.r} 下`;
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
    const nowSets = week.map((s) => exSetsIn(s, id)).filter(Boolean).flat();
    let prev = null;
    for (const s of before) if (exSetsIn(s, id) && (!prev || s.startedAt > prev.startedAt)) prev = s;
    return { id, u: exUnit(id), pr: prs.has(id), ...compareSets(nowSets, prev && exSetsIn(prev, id)) };
  });
  const order = { w: 0, r: 1, v: 2 };
  const up = changes.filter((c) => UP_KINDS.includes(c.kind)).sort((a, b) => order[a.kind] - order[b.kind]);
  const down = changes.filter((c) => c.kind === 'down');
  // 每個動作最近幾次
  const hist = (id) => all.filter((s) => exSetsIn(s, id)).sort((a, b) => a.startedAt - b.startedAt);
  const planIds = [...new Set(prog().days.flatMap((d) => d.items.map(([id]) => id)))];
  // 該加重了：最近一次每組都做到課表的次數
  const ready = [], stuck = [], idle = [];
  for (const id of planIds) {
    const h = hist(id);
    if (!h.length) continue;
    const last = h[h.length - 1];
    const day = prog().days.find((d) => d.items.some(([x]) => x === id));
    const target = day && (day.items.find(([x]) => x === id) || [])[2];
    const sets = exSetsIn(last, id);
    if (target && sets.length >= 2 && sets.every((x) => x.r >= target) && sets[0].w) ready.push({ id, u: exUnit(id), top: topSet(sets), target });
    // 卡關：最近 4 次最重那組都沒變重、也沒多做
    if (h.length >= 4) {
      const tops = h.slice(-4).map((s) => topSet(exSetsIn(s, id)));
      if (tops.every((t) => t.w <= tops[0].w + 1e-9 && (t.w < tops[0].w - 1e-9 || t.r <= tops[0].r))) stuck.push({ id, u: exUnit(id), top: tops[3], n: 4 });
    }
    const days = Math.floor((now - last.startedAt) / 864e5);
    if (days >= 14) idle.push({ id, days });
  }
  // 近 4 週進步最多（最重那組，照百分比）
  const from4 = addDays(mon, -21).getTime();
  const best4 = planIds.concat(ids).filter((v, i, a) => a.indexOf(v) === i).map((id) => {
    const h = hist(id).filter((s) => s.startedAt >= from4);
    if (h.length < 2) return null;
    const a = topSet(exSetsIn(h[0], id)), b = topSet(exSetsIn(h[h.length - 1], id));
    return a.w && b.w > a.w ? { id, u: exUnit(id), from: a.w, to: b.w, pct: (b.w / a.w - 1) * 100 } : null;
  }).filter(Boolean).sort((a, b) => b.pct - a.pct).slice(0, 3);
  // 肌群：本週組數 vs 前 4 週平均
  const grp = (ss) => { const g = {}; for (const s of ss) for (const it of s.items) { const k = exById(it.exId).group; g[k] = (g[k] || 0) + it.sets.length; } return g; };
  const gw = grp(week), g4 = grp(all.filter((s) => s.startedAt >= addDays(mon, -28).getTime() && s.startedAt < mon));
  const groups = GROUPS.filter((g) => gw[g] || g4[g]).map((g) => ({ g, now: gw[g] || 0, avg: (g4[g] || 0) / 4 }));
  return { week: sum(week), lastWeek: sum(lastWeek), up, down, ready: ready.filter((r) => !up.some((u) => u.id === r.id && u.kind === 'w')), stuck, idle, best4, groups, goal: perWeek(), acts: (state.activities || []).filter((a) => a.date >= ymd(mon)).length };
}

function exOverviewHtml() { // 不能叫 overviewHtml：diet.js 的飲食體重頁已經用了（共用全域）
  const O = overviewData();
  const exBtn = (id, right, sub = '') => `
    <button type="button" class="an-ex" data-action="pick-ex" data-id="${esc(id)}">
      <span class="an-ex-name">${esc(exById(id).name)}${sub ? `<small>${sub}</small>` : ''}</span>
      <span class="an-ex-w num">${right}</span><span class="chev" aria-hidden="true">›</span>
    </button>`;
  const delta = (a, b, fmt = (v) => v) => (b ? (a > b ? `<small class="ov-up">▲ ${fmt(a - b)}</small>` : a < b ? `<small class="ov-down">▼ ${fmt(b - a)}</small>` : '<small class="muted">持平</small>') : '');
  const W = O.week, L = O.lastWeek;
  const head = `
    <div class="an-stats ov-stats">
      <div class="stat"><div class="v num">${W.n}<small> / ${O.goal} 次</small></div><div class="k">本週訓練 ${delta(W.n, L.n)}</div></div>
      <div class="stat"><div class="v num">${W.sets}<small> 組</small></div><div class="k">本週組數 ${delta(W.sets, L.sets)}</div></div>
      <div class="stat"><div class="v num">${fmtVolume(W.vol)}<small> ${state.unit}</small></div><div class="k">本週訓練量 ${delta(W.vol, L.vol, fmtVolume)}</div></div>
    </div>
    <p class="small muted ov-vs">▲▼ 跟上週整週比${L.n ? `（上週 ${L.n} 次、${L.sets} 組）` : ''}</p>`;
  const up = O.up.length ? `
    <div class="section-title">本週變強的動作 <small class="an-sub">跟本週以前最後一次比</small></div>
    <div class="card list-card an-exs ov-up-list">${(() => {
      const row = (c) => exBtn(c.id, `<b>${gainText(c)}</b>`, `${c.pr ? '🏆 新紀錄 · ' : ''}${fromToText(c)}`);
      return O.up.slice(0, 6).map(row).join('') + (O.up.length > 6 ? `<details class="ov-more"><summary>還有 ${O.up.length - 6} 個</summary>${O.up.slice(6).map(row).join('')}</details>` : '');
    })()}</div>`
    : W.n ? '<div class="card empty ov-empty"><b>本週還沒有變重的動作</b>上次全組做滿的，這次試著加一點重量</div>' : '';
  const sec = (title, sub, list) => (list.length ? `<div class="section-title">${title}${sub ? ` <small class="an-sub">${sub}</small>` : ''}</div><div class="card list-card an-exs">${list.join('')}</div>` : '');
  const gmax = Math.max(1, ...O.groups.map((x) => Math.max(x.now, x.avg)));
  const groups = O.groups.length ? `
    <div class="section-title">各肌群 <small class="an-sub">本週組數 · 直線是前 4 週平均</small></div>
    <div class="card ov-groups">${O.groups.map((x) => `
      <button type="button" class="ov-g" data-action="pick-grp" data-v="${esc(x.g)}">
        <span>${esc(x.g)}</span>
        <span class="ov-g-track"><i style="width:${(x.now / gmax) * 100}%"></i>${x.avg ? `<u style="left:${(x.avg / gmax) * 100}%"></u>` : ''}</span>
        <b class="num">${x.now}</b>
      </button>`).join('')}</div>` : '';
  if (!state.sessions.some((s) => s.items.length)) return '<div class="card empty"><b>還沒有訓練紀錄</b>練過之後，這裡會整理每週的進步</div>';
  return head + up
    + sec('下次可以加重', '上次每組都做到課表的次數', O.ready.slice(0, 6).map((r) => exBtn(r.id, `${fmtW(r.top.w)} ${r.u} × ${r.top.r}`, `目標 ${r.target} 下都做到了 → 試試加重`)))
    + sec('近 4 週進步最多', '最重那組', O.best4.map((b) => exBtn(b.id, `<b>+${Math.round(b.pct)}%</b>`, `${fmtW(b.from)} → ${fmtW(b.to)} ${b.u}`)))
    + groups
    + sec('卡關了', '最近 4 次都沒變重', O.stuck.slice(0, 5).map((x) => exBtn(x.id, `${fmtW(x.top.w)} ${x.u} × ${x.top.r}`, '試試多做 1 下、加 1 組，或換個變化式')))
    + sec('好一陣子沒練', '課表裡有、14 天以上沒練', O.idle.slice(0, 5).map((x) => exBtn(x.id, `${x.days} 天`)))
    + sec('本週退步的', '可能是累了，注意休息', O.down.map((c) => exBtn(c.id, fromToText(c))));
}

function renderProgress() {
  // 目前課表裡的動作 + 有紀錄的動作
  const inPlan = new Set(prog().days.flatMap((d) => d.items.map(([id]) => id)));
  const ids = Object.keys(prog().exercises).filter((id) => inPlan.has(id) || progressPoints(id).length);
  if (progressEx && progressEx !== AN && !ids.includes(progressEx)) progressEx = null;
  if (!ids.length) return `<div class="empty"><b>還沒有動作</b>先到「我的」→ 課表加動作</div>`;
  // 肌群：照 GROUPS 的順序，只列有動作的
  const groupOf = (id) => exById(id).group;
  const groups = GROUPS.filter((g) => ids.some((id) => groupOf(id) === g));
  if (!progressGroup && !progressEx) progressGroup = OV; // 預設先看總覽
  const ovTab = `<button type="button" role="tab" aria-selected="${progressGroup === OV}" class="grp grp-ov${progressGroup === OV ? ' active' : ''}" data-action="pick-grp" data-v="${OV}">📈 總覽</button>`;
  if (progressGroup === OV) {
    const tabsOv = groups.map((g) => `<button type="button" role="tab" aria-selected="false" class="grp" data-action="pick-grp" data-v="${esc(g)}">${esc(g)}<small class="num">${ids.filter((id) => groupOf(id) === g).length}</small></button>`).join('');
    return `<div class="grp-tabs" role="tablist" aria-label="肌群">${ovTab}${tabsOv}</div>${exOverviewHtml()}`;
  }
  if (progressEx && progressEx !== AN && progressGroup && groupOf(progressEx) !== progressGroup) progressEx = null;
  if (!progressGroup || !groups.includes(progressGroup)) {
    progressGroup = progressEx && progressEx !== AN ? groupOf(progressEx) : groupOf(ids.find((id) => progressPoints(id).length) || ids[0]);
  }
  const inGroup = ids.filter((id) => groupOf(id) === progressGroup);
  if (!progressEx) progressEx = AN; // 選了肌群，先看這個肌群的分析
  const tabs = groups.map((g) => `<button type="button" role="tab" aria-selected="${g === progressGroup}" class="grp${g === progressGroup ? ' active' : ''}" data-action="pick-grp" data-v="${esc(g)}">${esc(g)}<small class="num">${ids.filter((id) => groupOf(id) === g).length}</small></button>`).join('');
  const chips = `<button type="button" class="pick pick-an${progressEx === AN ? ' active' : ''}" data-action="pick-ex" data-id="${AN}">📊 分析</button>`
    + inGroup.map((id) => `<button type="button" class="pick${id === progressEx ? ' active' : ''}${progressPoints(id).length ? '' : ' no-data'}" data-action="pick-ex" data-id="${id}">${esc(exById(id).name)}</button>`).join('');
  const head = `<div class="grp-tabs" role="tablist" aria-label="肌群">${ovTab}${tabs}</div><div class="chips chips-wrap">${chips}</div>`;
  if (progressEx === AN) return head + groupAnalysisHtml(progressGroup);
  const pts = progressPoints(progressEx);
  const unit = exUnit(progressEx);
  const best = bestWeight(progressEx);

  let body;
  if (!pts.length) {
    body = `<div class="card empty"><b>還沒有這個動作的紀錄</b>練過之後就會畫出進步曲線</div>`;
  } else {
    const series = pts.map((p) => ({
      t: p.t,
      v: progressMetric === 'top' ? p.top.w : p.vol,
      tip: progressMetric === 'top' ? `<b>${fmtW(p.top.w)} ${unit}</b> × ${p.top.r}` : `<b>${fmtVolume(p.vol)}</b> ${unit}`,
      label: progressMetric === 'top' ? `${fmtW(p.top.w)}` : fmtVolume(p.vol),
    }));
    const d0 = series[0].v, d1 = series[series.length - 1].v;
    const diff = d1 - d0;
    const deltaHtml = series.length < 2 ? '' : `<span class="pg-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲ +' : diff < 0 ? '▼ ' : '持平 '}${diff ? (progressMetric === 'top' ? fmtW(Math.round(diff * 10) / 10) : fmtVolume(diff)) + ' ' + unit : ''} <small>從 ${md(series[0].t)} 起</small></span>`;
    const recent = [...pts].reverse().slice(0, 8).map((p) => `
      <div class="pr-row"><span>${md(p.t)}</span><span class="muted">${p.sets.map((x) => setText(x)).join('、')}</span></div>`).join('');

    body = `
      <div class="card">
        <div class="row pg-head">
          <div>
            <div class="small muted">${progressMetric === 'top' ? '每次最重的一組' : '每次總訓練量（重量 × 次數）'}</div>
            <div class="pg-now"><b class="num">${series[series.length - 1].label}</b><small>${unit}</small>${deltaHtml}</div>
          </div>
          <span class="spacer"></span>
          <div class="seg">
            <button type="button" class="${progressMetric === 'top' ? 'active' : ''}" data-action="metric" data-v="top">重量</button>
            <button type="button" class="${progressMetric === 'vol' ? 'active' : ''}" data-action="metric" data-v="vol">訓練量</button>
          </div>
        </div>
        ${lineChartHtml(series, { pr: true })}
        ${pts.length > 1 ? '<div class="pg-key"><i></i>突破紀錄</div>' : ''}
      </div>
      <div class="stats" style="grid-template-columns:1fr 1fr">
        <div class="stat"><div class="v">${best ? fmtW(best.w) : '—'}<span class="muted" style="font-size:calc(14px * var(--fs))"> ${unit}</span></div><div class="k">最重紀錄${best ? `（${md(best.t)}，${best.r} 下）` : ''}</div></div>
        <div class="stat"><div class="v">${pts.length}</div><div class="k">練過次數</div></div>
      </div>
      <div class="section-title">最近紀錄</div>
      <div class="card pr-list">${recent}</div>`;
  }

  return head + body;
}

// 單一序列折線圖：2px 線、漸層底色、十字準線 + 提示框。opts.pr：突破之前最高的點加大標示
function lineChartHtml(series, opts = {}) {
  const W = 340, H = 196, L = 34, R = 20, T = 22, B = 26;
  const vals = series.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= Math.max(1, lo * 0.1); hi += Math.max(1, hi * 0.1); }
  const pad = (hi - lo) * 0.18; // 上下留白，線不會貼著邊
  lo = Math.max(0, lo - pad); hi += pad;
  const step = niceStep((hi - lo) / 3);
  const yMin = Math.max(0, Math.floor(lo / step) * step);
  const yMax = Math.ceil(hi / step) * step;
  const t0 = series[0].t, t1 = series[series.length - 1].t;
  const x = (t) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = (v) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);

  const grid = [], yText = [];
  for (let v = yMin; v <= yMax + step / 2; v += step) {
    grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`);
    yText.push(`<text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${step < 1 ? v.toFixed(1) : fmtVolume(v)}</text>`);
  }
  // 時間軸：最多 4 個日期，平均分布
  let xText = '';
  if (t1 === t0) xText = `<text x="${x(t0)}" y="${H - 6}" text-anchor="middle">${md(t0)}</text>`;
  else {
    const n = Math.min(4, series.length);
    for (let k = 0; k < n; k++) {
      const t = t0 + ((t1 - t0) * k) / (n - 1);
      const anchor = k === 0 ? 'start' : k === n - 1 ? 'end' : 'middle';
      xText += `<text x="${x(t)}" y="${H - 6}" text-anchor="${anchor}">${md(t)}</text>`;
    }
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
  const last = pts[pts.length - 1];
  const lastLabel = esc(series[series.length - 1].label);
  const lw = lastLabel.length * 7.5 + 14;
  const lx = Math.min(W - lw / 2, Math.max(L + lw / 2, last[0]));
  const ly = last[1] - 22 < 2 ? last[1] + 12 : last[1] - 22;

  lineChartHtml.data = { series, pts, W, H };
  return `
    <div class="chart-wrap" id="chart-wrap">
      <svg class="chart" id="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="進步曲線">
        <defs><linearGradient id="lc-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" class="g0"/><stop offset="1" class="g1"/></linearGradient></defs>
        <g class="grid">${grid.join('')}</g>
        <g class="axis">${yText.join('')}${xText}</g>
        ${area}
        <path class="series" d="${path}"/>
        ${dots}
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
  const ex = {};
  let sets = 0, vol = 0, days = 0;
  for (const s of state.sessions) {
    if (s.startedAt < from) continue;
    let hit = false;
    for (const it of s.items) {
      if (exById(it.exId).group !== g || !it.sets.length) continue;
      hit = true;
      const e = ex[it.exId] || (ex[it.exId] = { sets: 0, vol: 0, sub: exSub(exById(it.exId)) });
      const wk = weekly.find((w) => s.startedAt >= w.t && s.startedAt < w.t + WEEK);
      for (const x of it.sets) {
        const v = [x, ...(x.d || [])].reduce((n, y) => n + (convert(y.w || 0, itUnit(s, it), unit) || 0) * (y.r || 0), 0);
        sets++; vol += v; e.sets++; e.vol += v;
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
    return { n, sets: mine.reduce((a, e) => a + e.sets, 0), vol: mine.reduce((a, e) => a + e.vol, 0), ex: mine, plan: planSub[n] || 0 };
  }).filter((x) => x.n !== '未細分' || x.sets || x.plan);
  return { g, weeks, unit, sets, vol, days, weekly, list, plan, subs };
}

function groupAnalysisHtml(g) {
  const A = groupAnalysis(g, anWeeks);
  const r1 = (v) => fmtW(Math.round(v * 10) / 10);
  const period = `<div class="seg an-weeks" role="group" aria-label="期間">${[1, 4, 12].map((w) => `<button type="button" class="${anWeeks === w ? 'active' : ''}" aria-pressed="${anWeeks === w}" data-action="an-weeks" data-v="${w}">${periodName(w)}</button>`).join('')}</div>`;
  if (!A.sets) return `${period}<div class="card empty"><b>${periodName(anWeeks)}還沒練到${esc(g)}</b>練過之後，這裡會整理${esc(g)}的組數和訓練量</div>`;
  const one = A.weeks === 1; // 本週：數字就是這週練的，不用平均，也不畫只有一根的每週長條

  const cols = (key, fmt) => {
    const max = Math.max(1, ...A.weekly.map((w) => w[key]));
    return A.weekly.map((w, k) => {
      const last = k === A.weekly.length - 1;
      // 12 週時欄太窄：數字只標本週和最高的那週，其他點一下看
      const many = A.weekly.length > 4;
      const showV = w[key] && (!many || last || w[key] === max);
      const tip = `${md(w.t)} 那週：${key === 'sets' ? `${w.sets} 組` : `${fmtVolume(w.vol)} ${A.unit}`}`;
      return `
      <button type="button" class="an-col${last ? ' now' : ''}" data-action="an-col" data-tip="${esc(tip)}" aria-label="${esc(tip)}">
        <b class="num">${showV ? fmt(w[key]) : ''}</b>
        <em><i style="height:${w[key] ? Math.max(3, (w[key] / max) * 100) : 0}%"></i></em>
        <span>${last ? '本週' : !many || k % 3 === 0 ? md(w.t) : ''}</span>
      </button>`;
    }).join('');
  };
  const rows = A.list.map((e) => `
    <button type="button" class="an-ex" data-action="pick-ex" data-id="${esc(e.id)}">
      <span class="an-ex-name">${esc(exById(e.id).name)}<small>${e.sub ? `<i class="an-tag">${e.sub}</i>` : ''}<span>${e.sets} 組</span> · <span>${fmtVolume(e.vol)} ${A.unit}</span></small></span>
      <span class="an-ex-w num">${e.best == null ? '—' : e.prev != null && e.best !== e.prev ? `${fmtW(e.prev)} → <b>${fmtW(e.best)}</b>` : `<b>${fmtW(e.best)}</b>`} <small>${exUnit(e.id)}</small></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>`).join('');

  return `
    ${period}
    <div class="an-stats">
      <div class="stat"><div class="v num">${r1(A.sets / A.weeks)}<small> 組</small></div><div class="k">${one ? '本週組數' : '每週平均'}${A.plan ? `<br><small>課表 ${A.plan} 組</small>` : ''}</div></div>
      <div class="stat"><div class="v num">${fmtVolume(A.vol)}<small> ${A.unit}</small></div><div class="k">總訓練量</div></div>
      <div class="stat"><div class="v num">${A.days}<small> 次</small></div><div class="k">訓練次數</div></div>
    </div>
    ${A.subs.length ? `<div class="section-title">各部位<small class="an-sub">${one ? '本週組數' : '每週平均組數'} · 訓練量</small></div>
    <div class="card an-parts">${(() => {
      const max = Math.max(1, ...A.subs.map((x) => Math.max(x.sets / A.weeks, x.plan)));
      return A.subs.map((x) => `
        <div class="an-part${x.sets ? '' : ' zero'}">
          <div class="an-part-head"><b>${esc(x.n)}</b><span class="num"><b>${r1(x.sets / A.weeks)}</b> ${one ? '組' : '組/週'}${x.plan ? ` <small>目標 ${x.plan}</small>` : ''}</span></div>
          <div class="an-part-track"><i style="width:${(x.sets / A.weeks / max) * 100}%"></i>${x.plan ? `<u style="left:${(x.plan / max) * 100}%" title="目標：課表每週排 ${x.plan} 組"></u>` : ''}</div>
          <div class="an-part-sub">${x.sets ? `${x.sets} 組 · ${fmtVolume(x.vol)} ${A.unit} · ${x.ex.map((e) => esc(exById(e.id).name)).join('、')}` : one ? '本週還沒練到' : '這段期間沒練到'}</div>
        </div>`).join('');
    })()}
    <div class="an-legend"><span class="l-bar">${one ? '本週實際練的' : '實際每週平均'}</span>${A.subs.some((x) => x.plan) ? '<span class="l-plan">目標（課表每週排的組數）</span>' : ''}</div>
    ${A.subs.some((x) => x.plan) ? '<p class="an-legend-tip">長條碰到直線，就是有照課表練到；沒碰到代表比課表少練。</p>' : ''}</div>` : ''}
    ${one ? '' : `<div class="section-title">每週組數</div>
    <div class="card"><div class="an-cols${A.weeks > 4 ? ' many' : ''}">${cols('sets', (v) => v)}</div></div>
    <div class="section-title">每週訓練量（${A.unit}）</div>
    <div class="card"><div class="an-cols${A.weeks > 4 ? ' many' : ''}">${cols('vol', fmtVolume)}</div></div>`}
    <div class="section-title">各動作<small class="an-sub">組數 · 訓練量 · 最重</small></div>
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
/* 我的：帳號、課表、飲食目標、設定、備份 */
function renderMe() {
  if (planEditing) return planEditorHtml();
  if (meView === 'plan') return planPageHtml();
  const st = diet().settings;
  const today = dayTypeFor(todayKey()).type;
  return `
    <div class="mascot mascot-banner" aria-hidden="true">
      <img src="mascots/lulu.png" alt="">
      <div><b>Lulu &amp; Mimi</b><span>陪你一起變強 ♡</span></div>
      <img src="mascots/mimi.png" alt="">
    </div>
    <div class="section-title" style="margin-top:4px">帳號與同步</div>
    <div class="card" id="cloud-card">${window.cloud ? window.cloud.html() : '<p class="small muted">雲端同步載入中…（沒網路時只存在這支手機）</p>'}</div>
    ${friendSettingsHtml()}


    <div class="section-title">運動</div>
    <button type="button" class="card plan-link me-link" data-action="me-view" data-v="plan">
      <span class="plan-link-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4.5V3h6v1.5M8.5 10h7M8.5 14h7M8.5 18h4"/></svg></span>
      <span class="plan-link-main"><b>我的課表</b><span>${esc(prog().title)} · ${prog().days.length} 天 · 編輯、匯入</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>
    ${restCardHtml()}

    ${dietOn() ? `<div class="section-title">飲食</div>
    <button type="button" class="card plan-link me-link" data-action="diet-settings" style="${typeStyle(today)}">
      <span class="plan-link-ico me-goal-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="0.8"/></svg></span>
      <span class="plan-link-main"><b>目標與日子類型</b><span>${st.order.length} 種日子 · 今天${esc(typeName(today))} ${st.types[today].kcal} kcal</span></span>
      <span class="chev" aria-hidden="true">›</span>
    </button>` : ''}

    <div class="section-title">使用的功能</div>
    <div class="card feat-card">
      <label class="feat-row">
        <span class="feat-main"><b>飲食紀錄</b><small>餐點、熱量、體重、飲食目標。關掉後只剩運動，資料都會留著</small></span>
        <input type="checkbox" class="switch" id="feat-diet" role="switch"${dietOn() ? ' checked' : ''}>
      </label>
    </div>

    <div class="section-title">外觀</div>
    <div class="theme-pick" role="radiogroup" aria-label="外觀">
      ${[['light', '簡約白', 'sw-light'], ['dark', '黑金', 'sw-dark'], ['cute', '可愛動物', 'sw-cute'], ['auto', '跟隨系統', 'sw-auto']].map(([v, label, sw]) => `
        <button type="button" class="theme-opt${themePref() === v ? ' active' : ''}" role="radio" aria-checked="${themePref() === v}" data-action="theme" data-v="${v}">
          <span class="theme-sw ${sw}" aria-hidden="true"><i></i><i></i><i></i></span><b>${label}</b>
        </button>`).join('')}
    </div>
    <div class="card me-sub-card">
      <b>字體大小</b>
      <div class="fs-pick" role="radiogroup" aria-label="字體大小">
        ${FS_OPTS.map(([v, label]) => `<button type="button" class="fs-opt${fsPref() === v ? ' active' : ''}" role="radio" aria-checked="${fsPref() === v}" data-action="font-size" data-v="${v}" style="font-size:calc(15px * ${v})">${label}</button>`).join('')}
      </div>
    </div>
    <div class="card me-sub-card">
      <b>主畫面圖示</b>
      <div class="icon-pick" role="radiogroup" aria-label="主畫面圖示顏色">
        ${ICON_OPTS.map(([k, label]) => `<button type="button" class="icon-opt${iconPref() === k ? ' active' : ''}" role="radio" aria-checked="${iconPref() === k}" aria-label="${label}" data-action="app-icon" data-v="${k}"><img src="icons/${k}-180.png" alt=""><span>${label}</span></button>`).join('')}
      </div>
      <p class="small muted icon-note">換主題時圖示會跟著換（簡約白 → 焦糖、黑金 → 黑金、可愛動物 → Lulu&amp;Mimi），也可以自己選。已經在主畫面上的圖示要重新加入一次才會變。<button type="button" class="link-btn small" data-action="icon-steps">怎麼做</button></p>
    </div>
    ${settingsHtml()}`;
}

// 字體大小、主畫面圖示：跟著這支手機（像外觀一樣不同步）
const FS_KEY = 'fitapp.fs';
const FS_OPTS = [[1, '標準'], [1.12, '大'], [1.25, '特大']];
const fsPref = () => { const v = parseFloat(localStorage.getItem(FS_KEY)); return FS_OPTS.some(([x]) => x === v) ? v : 1.12; };
function setFontSize(v) {
  try { localStorage.setItem(FS_KEY, String(v)); } catch (e) { /* 存不了就只套這次 */ }
  document.documentElement.style.setProperty('--fs', v);
}
const ICON_KEY = 'fitapp.icon';
const ICON_OPTS = [['caramel', '焦糖'], ['gold', '黑金'], ['pets', 'Lulu&Mimi'], ['navy', '海軍藍'], ['forest', '森林綠'], ['lavender', '薰衣草'], ['red', '鮮紅'], ['graphite', '石墨']];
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
      ? ['按下面「複製網址」，打開 Safari 貼上前往', '按分享 → 加入主畫面', '打開新的圖示，到「我的」登入雲端同步，紀錄會同步回來', '確定紀錄都在了，再刪掉舊的圖示']
      : ['按 Safari 的分享 → 加入主畫面', '打開新的圖示，到「我的」登入雲端同步，紀錄會同步回來', '確定紀錄都在了，再刪掉舊的圖示'])
    : ['長按主畫面上舊的圖示，移除', '按下面「複製網址」，用 Chrome 打開', 'Chrome 選單 → 加到主畫面（或安裝應用程式）'];
  openModal(`
    <h2>圖示換成「${esc(name)}」</h2>
    <div class="icon-preview"><img src="icons/${k}-180.png" alt=""></div>
    <p class="muted small">手機不讓網頁直接改主畫面上的圖示，要重新加入一次：</p>
    <ol class="icon-steps">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>
    ${isIos() ? '<p class="small" style="margin:8px 0 0">iPhone 每個主畫面圖示的資料是分開的：還沒登入雲端同步的話，先到「我的」匯出備份，不然刪掉舊圖示會連紀錄一起刪掉。</p>' : ''}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">好</button>
      ${!isIos() || isStandalone() ? `<button type="button" class="btn btn-primary" data-action="copy-icon-url" data-v="${k}" style="flex:2">複製網址</button>` : ''}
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
  if (set) weight = `<span title="在課表改的重量">${fmtW(set)} ${u}<small>已改</small></span>`;
  else if (last) {
    weight = top && top.w ? `<span title="最近一次紀錄">${fmtW(top.w)} ${u}<small>${md(last.session.startedAt)}</small></span>` : '';
    if (top && top.d) dropW = (o.drop || []).map((d, k) => (top.d[k] && top.d[k].w ? top.d[k].w : d.w));
  }
  const drops = (o.drop || []).map((d, k) => `<span class="pe-drop">↳ 遞減${dropW[k] ? ` ${fmtW(dropW[k])} ${u}` : ''} × ${d.r}</span>`).join('');
  return `<div class="plan-ex">
    <div class="pe-main"><b>${esc(ex.name)}</b>${sub ? `<span>${sub}</span>` : ''}${ex.note ? `<span class="pe-note"><em>備註</em>${esc(ex.note)}</span>` : ''}</div>
    <div class="pe-num"><b>${n} 組 × ${r}</b>${weight}${drops}</div>
  </div>`;
}
// 一天的動作清單：超級組用框框包起來
// live：重量顯示最近一次紀錄（課表頁、封存的課表）；匯入預覽顯示課表裡寫的
function planItemsHtml(items, exOf, live = false) {
  let html = '';
  for (let i = 0; i < items.length; i++) {
    const [a, b] = ssRange(items, i, planSs);
    const rows = items.slice(a, b + 1).map(([id, n, r, o]) => planExHtml(exOf(id), n, r, o, live ? id : null)).join('');
    html += a === b ? rows : `<div class="ss-plan"><span class="ss-tag">超級組 · 輪流做</span>${rows}</div>`;
    i = b;
  }
  return html;
}
function dayHeadHtml(d) {
  const right = isActDay(d) ? (d.act.wd != null ? `每週${WD_NAMES[d.act.wd]}` : '其他運動') : `${d.items.reduce((n, [, x]) => n + x, 0)} 組`;
  return `<div class="day-head"><span class="chip">${esc(d.name)}</span><span class="dh-focus">${esc(d.focus)}</span><span class="dh-sets num">${right}</span></div>`;
}
const dayActsHtml = (d) => `<div class="act-day-types">${d.act.types.map((t) => `<span>${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}</span>`).join('')}</div>`;

function planViewHtml() {
  const sorted = weeklyGroups();
  const max = sorted.length ? sorted[0][1] : 1;
  const total = sorted.reduce((n, [, v]) => n + v, 0);
  const bars = sorted.map(([g, v]) => `
    <div class="bar-row"><span>${esc(g)}</span><div class="bar-track"><div class="bar" style="width:${(v / max) * 100}%"></div></div><span class="v">${v}</span></div>`).join('');

  const days = prog().days.map((d) => `
    <div class="card ${dayCls(d)}" style="border-left:6px solid var(--day)">
      ${dayHeadHtml(d)}
      <div style="margin-top:6px">${isActDay(d) ? dayActsHtml(d) : planItemsHtml(d.items, exById, true) || '<p class="small muted" style="padding:8px 0">還沒有動作</p>'}</div>
    </div>`).join('');

  const notes = prog().notes.filter((n) => n.title || n.body)
    .map((n) => `<div class="card note"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>`).join('');

  return `
    <div class="peek-wrap plan-wrap"><img class="mascot mascot-peek mascot-plan" src="mascots/lulu.png" alt="" aria-hidden="true">
    <div class="card plan-head">
      <div>
        <h2 style="font-size:calc(22px * var(--fs))">${esc(prog().title)}</h2>
        <p class="muted small">${esc(prog().subtitle)}</p>
        <p class="small muted plan-usage">${(() => { const u = programUsage(prog().id); return u.n ? `${ymdSlash(u.from)} 開始 · 練了 ${u.n} 次` : '還沒用這份課表練過'; })()}</p>
      </div>
      <div class="plan-head-btns">
        <button type="button" class="btn btn-ghost" data-action="arch-hub">封存${(state.archived || []).length ? `<small class="num arch-n">${state.archived.length}</small>` : ''}</button>
        <button type="button" class="btn btn-ghost" data-action="plan-import">匯入</button>
        <button type="button" class="btn btn-primary" data-action="plan-edit">編輯</button>
      </div>
    </div></div>
    ${days}
    ${total ? `<div class="section-title">每週各肌群組數（共 ${total} 組）</div><div class="card bars">${bars}</div>` : ''}
    ${notes}
    ${archiveListHtml()}
    <p class="small muted arch-hint">要換課表：按上面的「封存」。現在這份會收進「以前的課表」，過去的紀錄、進步曲線和分析都會留著，之後也可以改回來用。</p>`;
}

function stepperHtml(d, i, k, v, label) {
  return `
    <div class="stepper">
      <span class="small muted">${label}</span>
      <button type="button" class="icon-btn" data-action="item-step" data-d="${d}" data-i="${i}" data-k="${k}" data-v="-1" aria-label="${label}減一">−</button>
      <b class="num">${v}</b>
      <button type="button" class="icon-btn" data-action="item-step" data-d="${d}" data-i="${i}" data-k="${k}" data-v="1" aria-label="${label}加一">＋</button>
    </div>`;
}

function planEditorHtml() {
  const p = prog();
  const days = p.days.map((d, di) => {
    const items = d.items.map(([id, n, r, opt = {}], ii) => {
      const ex = exById(id);
      return `
        <div class="edit-ex">
          <div class="row">
            <button type="button" class="ex-name-btn" data-action="ex-edit" data-id="${esc(id)}">${esc(ex.name)} <span class="m">✎</span></button>
            <span class="spacer"></span>
            <div class="seg ex-unit" role="group" aria-label="${esc(ex.name)} 的重量單位">${['kg', 'lb'].map((u) => `<button type="button" class="${exUnit(id) === u ? 'active' : ''}" aria-pressed="${exUnit(id) === u}" data-action="ex-unit" data-id="${esc(id)}" data-v="${u}">${u}</button>`).join('')}</div>
            <button type="button" class="icon-btn" data-action="item-move" data-d="${di}" data-i="${ii}" data-v="-1" aria-label="上移"${ii === 0 ? ' disabled' : ''}>↑</button>
            <button type="button" class="icon-btn" data-action="item-move" data-d="${di}" data-i="${ii}" data-v="1" aria-label="下移"${ii === d.items.length - 1 ? ' disabled' : ''}>↓</button>
            <button type="button" class="icon-btn danger" data-action="item-del" data-d="${di}" data-i="${ii}" aria-label="移除">✕</button>
          </div>
          <div class="row" style="gap:16px;margin-top:6px">${stepperHtml(di, ii, 1, n, '組數')}${stepperHtml(di, ii, 2, r, '次數')}</div>
          <label class="row edit-w"><span class="small muted">目前重量</span><input class="inp num" data-pe="ex-w" data-id="${esc(id)}" type="text" inputmode="decimal" autocomplete="off" value="${currentW(id) ? fmtW(currentW(id)) : ''}" placeholder="未設定" aria-label="${esc(ex.name)} 目前重量"><span class="small muted">${exUnit(id)}</span></label>
          <div class="edit-note">${exNoteHtml(id)}</div>
          <div class="row edit-opts">
            ${opt.drop ? `
              <div class="stepper">
                <span class="small muted">遞減次數</span>
                <button type="button" class="icon-btn" data-action="item-drop" data-d="${di}" data-i="${ii}" data-v="-1" aria-label="遞減次數減一">−</button>
                <b class="num">${opt.drop[0].r}</b>
                <button type="button" class="icon-btn" data-action="item-drop" data-d="${di}" data-i="${ii}" data-v="1" aria-label="遞減次數加一">＋</button>
              </div>
              <button type="button" class="link-btn small" data-action="item-drop-off" data-d="${di}" data-i="${ii}">取消遞減</button>`
              : `<button type="button" class="opt-btn" data-action="item-drop-on" data-d="${di}" data-i="${ii}">＋ 遞減組</button>`}
            ${ii < d.items.length - 1 ? `<button type="button" class="opt-btn${opt.ss ? ' on' : ''}" data-action="item-ss" data-d="${di}" data-i="${ii}" aria-pressed="${!!opt.ss}">${opt.ss ? '✓ ' : ''}跟下一個做超級組</button>` : ''}
          </div>
        </div>`;
    }).join('');
    const colors = Array.from({ length: DAY_COLORS }, (_, c) =>
      `<button type="button" class="color-dot dc-${c}${d.color === c ? ' active' : ''}" data-action="day-color" data-d="${di}" data-v="${c}" aria-label="顏色 ${c + 1}"></button>`).join('');
    return `
      <div class="card ${dayCls(d)}" style="border-left:6px solid var(--day)">
        <div class="row">
          <input class="inp" data-pe="day-name" data-d="${di}" value="${esc(d.name)}" placeholder="名稱" maxlength="20" style="flex:1.2">
          <input class="inp" data-pe="day-focus" data-d="${di}" value="${esc(d.focus)}" placeholder="重點（選填）" maxlength="30" style="flex:1.5">
        </div>
        <div class="row" style="margin-top:8px">
          <div class="color-dots">${colors}</div>
          <span class="spacer"></span>
          <button type="button" class="icon-btn" data-action="day-move" data-d="${di}" data-v="-1" aria-label="這天往前"${di === 0 ? ' disabled' : ''}>↑</button>
          <button type="button" class="icon-btn" data-action="day-move" data-d="${di}" data-v="1" aria-label="這天往後"${di === p.days.length - 1 ? ' disabled' : ''}>↓</button>
        </div>
        ${isActDay(d) ? `
        <div class="act-day-edit">
          <div class="small muted">可以選的運動（記錄時再挑當天做哪個）</div>
          <div class="act-types act-types-sm">${Object.entries(ACT_TYPES).filter(([k]) => k !== 'other').map(([k, t]) => `<button type="button" class="act-type${d.act.types.includes(k) ? ' active' : ''}" aria-pressed="${d.act.types.includes(k)}" data-action="day-act-type" data-d="${di}" data-v="${k}"><span>${t.ico}</span>${t.name}</button>`).join('')}</div>
          <label class="setting act-day-wd"><span>哪一天</span>
            <select class="inp" data-pe="day-wd" data-d="${di}">
              <option value=""${d.act.wd == null ? ' selected' : ''}>跟其他天一起輪流</option>
              ${[1, 2, 3, 4, 5, 6, 0].map((w) => `<option value="${w}"${d.act.wd === w ? ' selected' : ''}>固定每週${WD_NAMES[w]}</option>`).join('')}
            </select></label>
        </div>` : items}
        <div class="row" style="margin-top:6px">
          ${isActDay(d) ? '' : `<button type="button" class="link-btn" data-action="item-add" data-d="${di}">＋ 加動作</button>`}
          <span class="spacer"></span>
          <button type="button" class="link-btn danger-text" data-action="day-del" data-d="${di}">刪除這天</button>
        </div>
      </div>`;
  }).join('');

  const notes = p.notes.map((n, ni) => `
    <div class="card">
      <div class="row">
        <input class="inp" data-pe="note-title" data-n="${ni}" value="${esc(n.title)}" placeholder="標題" maxlength="30" style="flex:1">
        <button type="button" class="icon-btn danger" data-action="note-del" data-n="${ni}" aria-label="刪除說明">✕</button>
      </div>
      <textarea data-pe="note-body" data-n="${ni}" placeholder="內容" style="margin-top:8px;min-height:140px">${esc(n.body)}</textarea>
    </div>`).join('');

  return `
    <div class="card">
      <div class="row">
        <b>編輯課表</b>
        <span class="spacer"></span>
        <button type="button" class="btn btn-primary" data-action="plan-done">完成</button>
      </div>
      <p class="small muted" style="margin:6px 0 10px">修改會自動儲存，過去的紀錄不受影響。</p>
      <input class="inp" data-pe="title" value="${esc(p.title)}" placeholder="課表名稱" maxlength="40">
      <input class="inp" data-pe="subtitle" value="${esc(p.subtitle)}" placeholder="說明（選填）" maxlength="80" style="margin-top:8px">
    </div>
    <div class="section-title">訓練日（依順序輪流）</div>
    ${days}
    ${p.days.length < DAY_COLORS ? `<div class="btn-row day-add-row">
      <button type="button" class="btn btn-ghost" data-action="day-add">＋ 新增一天</button>
      <button type="button" class="btn btn-ghost" data-action="day-add-act">＋ 其他運動日</button>
    </div>
    <p class="small muted" style="margin:6px 4px 0">其他運動日：游泳、跳舞、和朋友去健身……可以固定每週哪一天，記下來會算進本週的次數。</p>` : ''}
    <div class="section-title">課表說明</div>
    ${notes}
    <button type="button" class="btn btn-ghost btn-block" data-action="note-add">＋ 新增說明</button>
    <button type="button" class="btn btn-danger btn-block" data-action="plan-reset" style="margin-top:24px">還原成預設課表</button>
    <button type="button" class="btn btn-primary btn-block" data-action="plan-done" style="margin-top:10px">完成</button>`;
}

function subOptions(g, ex = {}) {
  const auto = exSub({ ...ex, group: g, sub: '' });
  return `<option value="">自動${auto ? `（${auto}）` : ''}</option>` + subNames(g).map((n) => `<option${n === ex.sub ? ' selected' : ''}>${n}</option>`).join('');
}
function exFormHtml(ex = {}, id = null) {
  const groups = GROUPS.map((g) => `<option${g === (ex.group || '其他') ? ' selected' : ''}>${g}</option>`).join('');
  const g0 = ex.group || '其他';
  return `
    <label class="ef-l" for="ef-name">動作名稱</label>
    <input class="inp" id="ef-name" value="${esc(ex.name || '')}" placeholder="例如 啞鈴臥推" maxlength="40">
    <div class="ef-two">
      <div><label class="ef-l" for="ef-group">肌群</label><select class="inp" id="ef-group">${groups}</select></div>
      <div class="ef-sub-row"${SUBS[g0] ? '' : ' hidden'}><label class="ef-l" for="ef-sub">細分部位</label><select class="inp" id="ef-sub">${subOptions(g0, ex)}</select></div>
    </div>
    <label class="ef-l" for="ef-muscle">部位說明 <small>選填</small></label>
    <input class="inp" id="ef-muscle" value="${esc(ex.muscle || '')}" placeholder="例如 胸大肌上束" maxlength="20">
    <label class="ef-l" for="ef-note">備註 <small>選填</small></label>
    <textarea class="inp ef-note" id="ef-note" placeholder="例如 插銷第 5 格、手肘夾緊、慢放 3 秒" maxlength="${NOTE_MAX}">${esc(ex.note || '')}</textarea>
    <label class="ef-l" for="ef-w">目前重量 <small>${id ? '改了下次訓練就從這個重量開始' : '選填，還沒練過時先填'}</small></label>
    <div class="row">
      <input class="inp" id="ef-w" type="number" inputmode="decimal" min="0" max="1000" step="any" value="${(id ? currentW(id) : ex.w) || ''}" placeholder="重量" style="flex:1">
      <span class="small muted">${ex.unit || state.unit}</span>
    </div>`;
}

function readExForm() {
  const name = $('#ef-name').value.trim();
  if (!name) { $('#ef-name').focus(); toast('要填動作名稱'); return null; }
  const ex = { name, muscle: $('#ef-muscle').value.trim(), group: $('#ef-group').value };
  const sub = $('#ef-sub') && $('#ef-sub').value;
  if (sub && subNames(ex.group).includes(sub)) ex.sub = sub;
  const note = $('#ef-note').value.trim();
  if (note) ex.note = note;
  const w = exWeight($('#ef-w').value);
  if (w) ex.w = w;
  return ex;
}

function openAddExercise(di) {
  const day = prog().days[di];
  const lib = Object.entries(prog().exercises)
    .sort((a, b) => GROUPS.indexOf(a[1].group) - GROUPS.indexOf(b[1].group))
    .map(([id, ex]) => `<button type="button" class="pick" data-action="item-pick" data-d="${di}" data-id="${esc(id)}">${esc(ex.name)}</button>`).join('');
  openModal(`
    <h2>加動作到「${esc(day.name)}」</h2>
    <p class="small muted">選一個做過的動作（紀錄會接續）</p>
    <div class="lib">${lib}</div>
    <p class="small muted" style="margin-top:16px">或新增一個動作</p>
    ${exFormHtml()}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" data-action="item-new" data-d="${di}">新增</button>
    </div>`);
}

function openEditExercise(id) {
  openModal(`
    <h2>編輯動作</h2>
    <p class="small muted">改名會套用到每一天和過去的紀錄。</p>
    <div style="margin-top:12px">${exFormHtml(exById(id), id)}</div>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" data-action="ex-save" data-id="${esc(id)}">儲存</button>
    </div>`);
}

function addItem(di, exId) {
  prog().days[di].items.push([exId, 3, 10]);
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
const usageText = (u) => (u.n ? `${ymdSlash(u.from)}${u.to !== u.from ? ` – ${ymdSlash(u.to)}` : ''} · 練了 ${u.n} 次` : '沒有用這份課表練過');
function ymdSlash(t) { const d = new Date(t); return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; }

function archiveListHtml() {
  const list = state.archived || [];
  if (!list.length) return '';
  return `
    <div class="section-title">以前的課表</div>
    <div class="card list-card arch-list">${list.map((p) => `
      <div class="arch-row">
        <button type="button" class="arch-main" data-action="arch-view" data-id="${esc(p.id)}">
          <b>${esc(p.title)}</b>
          <span>${usageText(programUsage(p.id))}</span>
          <span>封存於 ${ymdSlash(p.archivedAt)}</span>
        </button>
        <span class="chev" aria-hidden="true">›</span>
      </div>`).join('')}
    </div>`;
}
// 課表上方的「封存」：封存目前這份並換課表，下面是以前的課表
function openArchiveHub() {
  const list = state.archived || [];
  const isDefault = prog().id === DEFAULT_PROGRAM.id;
  openModal(`
    <h2>封存課表</h2>
    <div class="arch-now"><b>${esc(prog().title)}</b><span>${usageText(programUsage(prog().id))}</span></div>
    <p class="small muted">封存後換成新的課表。這份課表練的紀錄、進步曲線和分析都會留著，之後也可以改回來用。</p>
    <div class="choice-list">
      <button type="button" class="btn btn-primary btn-block" data-action="arch-import">封存，匯入新課表</button>
      ${isDefault ? '' : '<button type="button" class="btn btn-block" data-action="arch-default">封存，改用預設課表</button>'}
    </div>
    <div class="section-title" style="margin-top:18px">以前的課表</div>
    ${list.length ? `<div class="arch-list arch-in-modal">${list.map((p) => `
      <div class="arch-row">
        <button type="button" class="arch-main" data-action="arch-view" data-id="${esc(p.id)}">
          <b>${esc(p.title)}</b><span>${usageText(programUsage(p.id))}</span><span>封存於 ${ymdSlash(p.archivedAt)}</span>
        </button>
        <span class="chev" aria-hidden="true">›</span>
      </div>`).join('')}</div>` : '<p class="small muted">還沒有封存的課表</p>'}
    <button type="button" class="btn btn-ghost btn-block" data-action="close-modal" style="margin-top:12px">關閉</button>`);
}

function openArchived(id) {
  const p = (state.archived || []).find((x) => x.id === id);
  if (!p) return;
  const exOf = (x) => p.exercises[x] || exById(x);
  const days = p.days.map((d) => `<div class="arch-day ${dayCls(d)}">${dayHeadHtml(d)}${isActDay(d) ? dayActsHtml(d) : planItemsHtml(d.items, exOf, true)}</div>`).join('');
  openModal(`
    <h2>${esc(p.title)}</h2>
    <p class="small muted">${esc(p.subtitle)}${p.subtitle ? '<br>' : ''}${usageText(programUsage(p.id))}</p>
    <div class="arch-days">${days}</div>
    <p class="small muted">改回用這份課表時，現在的課表會收進「以前的課表」。紀錄都不會動。</p>
    <div class="btn-row">
      <button type="button" class="btn btn-danger" data-action="arch-del" data-id="${esc(p.id)}">移除</button>
      <button type="button" class="btn btn-primary" data-action="arch-restore" data-id="${esc(p.id)}" style="flex:2">改回用這份</button>
    </div>
    <button type="button" class="btn btn-ghost btn-block" data-action="close-modal" style="margin-top:8px">關閉</button>`);
}

function resetProgram() {
  // 保留自己新增過的動作名稱，舊紀錄才不會變成「已刪除的動作」
  const fresh = structuredClone(DEFAULT_PROGRAM);
  if (fresh.id !== prog().id) archiveProgram();
  fresh.exercises = { ...prog().exercises, ...fresh.exercises };
  state.program = fresh;
  saveState();
}

function settingsHtml() {
  return `
    <div class="section-title">意見回饋</div>
    <div class="card">
      <p class="small muted" style="margin:0 0 10px">遇到問題、想要什麼功能，都可以跟我們說。</p>
      <button type="button" class="btn btn-block" data-action="cloud-fb">寫意見回饋</button>
      ${window.cloud && window.cloud.isAdmin && window.cloud.isAdmin() ? '<button type="button" class="btn btn-ghost btn-block" data-action="cloud-fb-list" style="margin-top:8px">看大家的回饋（管理者）</button>' : ''}
    </div>

    <div class="section-title">備份與資料</div>
    <div class="card">
      <p class="small muted">${window.cloud && window.cloud.signedIn() ? '資料已存在雲端；備份檔是多一份保險。' : '沒登入時，紀錄只存在這支手機的瀏覽器，換手機前記得匯出。'}</p>
      <div class="btn-row">
        <button type="button" class="btn" data-action="export">匯出備份</button>
        <button type="button" class="btn" data-action="import">匯入備份</button>
      </div>
      <button type="button" class="btn btn-danger btn-block" data-action="wipe" style="margin-top:10px">清除所有紀錄</button>
    </div>

    <div class="section-title">關於與隱私</div>
    <div class="card">
      <div class="btn-row">
        <a class="btn" href="privacy.html" target="_blank" rel="noopener" style="text-align:center;text-decoration:none">隱私權政策</a>
        <a class="btn" href="delete-account.html" target="_blank" rel="noopener" style="text-align:center;text-decoration:none">刪除帳號說明</a>
      </div>
      <a class="btn btn-ghost btn-block" href="#welcome" style="display:flex;align-items:center;justify-content:center;margin-top:8px;text-decoration:none">看介紹頁</a>
      <p class="small muted" style="margin:10px 0 0">Isaac Lab · <a href="mailto:isaaclab.dev@gmail.com" style="color:inherit">isaaclab.dev@gmail.com</a></p>
    </div>`;
}

function exportData() {
  const blob = new Blob([JSON.stringify({ ...state, active: null, exportedAt: Date.now() }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `FitApp備份_${ymd(Date.now()).replaceAll('-', '')}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('已匯出備份檔');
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
const PLAN_PROMPT = `請把我貼在最後的健身課表轉成下面的 JSON 格式，只回 JSON，不要其他文字。
規則：
- exercises：每個動作一個。key 用英文小寫加連字號（例如 lat-pulldown）；name 動作名稱（照我的叫法）；muscle 主要肌肉，盡量寫到部位（例如 胸大肌上束、背闊肌、後三角肌、二頭肌長頭）；group 只能是 ${GROUPS.join('、')}；note 這個動作的備註（插銷或座椅格數、動作要點、單邊、節奏等，照我寫的，100 字內），沒有就省略；unit 重量用磅填 "lb"，其他一律填 "kg"；w 這個動作目前用的重量（只填數字，寫了好幾個就填最重的），沒寫就省略
- days：每個訓練日一個，照順序。id 用英文小寫（例如 push1）；name 這天的名稱；focus 練的部位；items 是 [動作 key, 組數, 次數]，組數 1–10、次數 1–50，次數寫範圍（8-12）就填較大的數字；遞減組（例如 6×8 接著 2×10）在後面加第 4 格 {"drop":[{"r":10,"w":2}]}（遞減那段的次數、重量，可以有好幾段）；跟下一個動作做超級組（輪流做）就在第 4 格加 "ss":true
- 同一個動作出現在不同天，用同一個 key
- notes：設計理念、動作要點等說明，格式 [{"title": "標題", "body": "內容"}]，不要丟掉原文的說明
- 不要自己新增我沒寫的動作或訓練日
範例：
{"title":"推拉二分化","subtitle":"一週四練 · 每次 12 組","exercises":{"lat-pulldown":{"name":"闊背下拉","muscle":"背闊肌","group":"背部","unit":"kg"},"lateral-raise":{"name":"側平舉","muscle":"中三角肌","group":"肩膀","note":"慢放","unit":"kg","w":6}},"days":[{"id":"pull1","name":"拉1","focus":"背 ＋ 二頭","items":[["lat-pulldown",4,12]]},{"id":"push1","name":"推1","focus":"胸 ＋ 肩","items":[["lateral-raise",2,8,{"drop":[{"r":10,"w":2}]}]]}],"notes":[{"title":"設計理念","body":"……"}]}

我的課表：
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
    const same = byName.get(ex.name.trim());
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

function planImportHtml(msg = '') {
  const aiHint = !(window.cloud && window.cloud.signedIn()) ? '要先在「我的」登入雲端同步才能用 AI 整理。'
    : aiMine() === false ? `${aiNoAccessMsg}。` : !aiOn() ? 'AI 整理現在連不上，等一下再試。' : '';
  return `
    <h2>匯入課表</h2>
    <p class="muted small" style="margin:0 0 10px">把課表貼在下面，格式不拘（從記事本、LINE、網頁複製都可以），AI 會整理成 App 的課表，先給你看過再套用。</p>
    <textarea id="pi-text" rows="9" maxlength="${PLAN_TEXT_MAX}" placeholder="例如：&#10;推1（胸＋肩＋三頭）&#10;啞鈴上胸推 4×10&#10;側平舉 3×12-15&#10;&#10;拉1（背＋二頭）&#10;闊背下拉 4×10">${esc(planImportText)}</textarea>
    <p id="pi-msg" class="small pi-msg${msg ? ' show' : ''}" role="status">${esc(msg)}</p>
    ${aiHint ? `<p class="small muted" style="margin:6px 0 0">${aiHint}也可以用下面「用自己的 AI 轉換」。</p>` : ''}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" data-action="plan-import-go" style="flex:2">整理課表</button>
    </div>
    <button type="button" class="btn btn-ghost btn-block" data-action="plan-import-notes-go" style="margin-top:10px">📝 只補上動作備註（課表不換）</button>
    <p class="small muted" style="margin:6px 2px 0">貼上整份課表按這個：只把裡面的備註（插銷格數、動作要點）加到現在課表對應的動作，會先給你看要加哪些。</p>
    <div class="pi-alt">
      <b>用自己的 AI 轉換</b>
      <p class="small muted">複製轉換指令，貼到 ChatGPT 或 Gemini，後面接上你的課表；再把它回的內容整段貼到上面，按「整理課表」。</p>
      <div class="row" style="gap:8px">
        <button type="button" class="btn btn-ghost" data-action="plan-import-copy">複製轉換指令</button>
        <button type="button" class="btn btn-ghost" data-action="plan-import-file">選擇檔案</button>
      </div>
    </div>`;
}

function openPlanImport(text) {
  if (typeof text === 'string') planImportText = text.slice(0, PLAN_TEXT_MAX);
  planImportMode = '';
  openModal(planImportHtml());
}

function planPreviewHtml(p, kept) {
  const days = p.days.map((d) => `
    <div class="card ${dayCls(d)} pi-day" style="border-left:6px solid var(--day)">
      ${dayHeadHtml(d)}
      ${planItemsHtml(d.items, (id) => p.exercises[id])}
    </div>`).join('');
  const notes = p.notes.filter((n) => n.title || n.body);
  return `
    <h2>${esc(p.title)}</h2>
    <p class="muted small" style="margin:0 0 10px">${esc(p.subtitle) || `${p.days.length} 天 · ${Object.keys(p.exercises).length} 個動作`}</p>
    ${days}
    ${notes.length ? `<p class="small muted" style="margin:8px 2px">另有說明：${notes.map((n) => esc(n.title || '說明')).join('、')}</p>` : ''}
    <p class="small" style="margin:10px 2px 0">套用後會取代目前的「${esc(prog().title)}」，過去的訓練紀錄都會留著。${kept ? `有 ${kept} 個動作跟現在的同名，進度會接著算。` : ''}套用後也可以再按「編輯」調整。</p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="plan-import-back">回去修改</button>
      <button type="button" class="btn btn-primary" data-action="plan-import-apply" style="flex:2">套用課表</button>
    </div>
    <button type="button" class="btn btn-ghost btn-block" data-action="plan-import-notes" style="margin-top:8px"${notesFor(p).length ? '' : ' disabled'}>只更新動作備註（課表不換）</button>
    <p class="small muted" style="margin:6px 2px 0">${notesFor(p).length
      ? `同一份課表只是要補上備註就按這個：會把上面 ${notesFor(p).length} 個動作的備註加到現在課表裡對應的動作，其他都不動。`
      : '這份課表裡沒有讀到能對上現在課表的動作備註。'}</p>`;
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
    return `<li class="np-row${same ? ' np-same' : ''}"><b>${esc(ex.name)}</b>${same ? ' <span class="muted small">（已經有了）</span>' : ''}<div class="np-note">📝 ${esc(merged).replace(/\n/g, '<br>')}</div></li>`;
  }).join('');
  const n = list.filter(({ id, note }) => mergeNote(prog().exercises[id].note, note) !== (prog().exercises[id].note || '')).length;
  return `
    <h2>要補上的備註</h2>
    <p class="muted small" style="margin:0 0 10px">${list.length ? `加到「${esc(prog().title)}」裡這些動作，課表、重量、紀錄都不動。你原本寫的備註會留在前面。` : '這份課表裡沒有讀到能對上現在課表的動作備註。'}</p>
    ${list.length ? `<ul class="np-list">${rows}</ul>` : ''}
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="plan-import-back">回去修改</button>
      <button type="button" class="btn btn-primary" data-action="plan-import-notes" style="flex:2"${n ? '' : ' disabled'}>${n ? `加上 ${n} 個備註` : '沒有要加的'}</button>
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
  toast(n ? `更新了 ${n} 個動作的備註` : '備註都已經是最新的了');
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
      body: JSON.stringify({ text }),
    });
  } catch (err) {
    throw Object.assign(new Error('net'), { net: true }); // 連線被切斷（例如切到別的 App）
  }
  if (!res.ok) throw Object.assign(new Error('ai'), { status: res.status });
  return res.json();
}

let planImportBusy = false;
async function runPlanImport() {
  if (planImportBusy) return;
  const box = $('#pi-text');
  const text = box.value.trim();
  planImportText = box.value;
  const say = (m) => { const el = $('#pi-msg'); if (el) { el.textContent = m; el.classList.toggle('show', !!m); } };
  if (!text) { say('先把課表貼上來'); box.focus(); return; }
  const fromJson = programFromJson(text);
  if (fromJson) { showPlanPreview(fromJson); return; }
  if (text.length < 10) { say('內容太短了，看不出是課表'); return; }
  if (!(window.cloud && window.cloud.signedIn())) { say('AI 整理要先在「我的」登入雲端同步；也可以用下面「用自己的 AI 轉換」'); return; }
  if (aiMine() === false) { say(`${aiNoAccessMsg}，可以用下面「用自己的 AI 轉換」`); return; }
  if (!aiOn()) { say('AI 整理現在連不上，等一下再試，或用下面「用自己的 AI 轉換」'); return; }
  const btn = $(planImportMode === 'notes' ? '[data-action="plan-import-notes-go"]' : '[data-action="plan-import-go"]');
  const label = btn.textContent;
  planImportBusy = true;
  document.querySelectorAll('[data-action="plan-import-go"],[data-action="plan-import-notes-go"]').forEach((b) => { b.disabled = true; });
  btn.textContent = '✨ AI 整理中…';
  say('大約要 10～30 秒，先不要關掉');
  try {
    const raw = cleanProgram(await aiProgram(text));
    if (!$('#pi-text')) return; // 已經關掉了
    if (!raw) throw Object.assign(new Error('empty'), { status: 422 });
    showPlanPreview(raw);
  } catch (e) {
    say(e.status === 429 ? '今天的 AI 次數用完了，明天再試，或用下面「用自己的 AI 轉換」'
      : e.status === 422 ? '看不出這是課表，檢查一下內容再試'
      : e.status === 401 ? '登入過期了，到「我的」重新登入'
      : e.status === 403 ? '這個帳號沒有開通 AI'
      : !navigator.onLine ? '沒有網路，等一下再試'
      : e.net ? '連線中斷了（整理時先停在這個畫面，不要切到別的 App），再按一次試試'
      : 'AI 這次沒整理好，再按一次試試；一直不行就用下面「用自己的 AI 轉換」');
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
    if (!ok) { say('這個瀏覽器不能自動複製'); return; }
  }
  say('已複製轉換指令。貼到 ChatGPT 或 Gemini，後面接上你的課表送出，再把它回的內容整段貼到上面');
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
  const key = (n) => String(n || '').replace(/\s+/g, '').toLowerCase();
  const byName = {};
  for (const [id, ex] of Object.entries(old)) if (!byName[key(ex.name)]) byName[key(ex.name)] = id;
  const map = {}, exercises = {};
  for (const [id, ex] of Object.entries(p.exercises)) {
    const oid = old[id] && key(old[id].name) === key(ex.name) ? id : byName[key(ex.name)];
    const nid = oid && !exercises[oid] && !(oid !== id && p.exercises[oid]) ? oid : id;
    map[id] = nid;
    const prev = old[nid] || {};
    const note = mergeNote(prev.note, ex.note);
    exercises[nid] = {
      ...ex, muscle: ex.muscle || prev.muscle || '', ...(ex.sub || prev.sub ? { sub: ex.sub || prev.sub } : {}),
      ...(note ? { note } : {}),
      ...(!ex.w && prev.w ? { w: prev.w, ...(prev.wAt ? { wAt: prev.wAt } : {}) } : {}),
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
  window.scrollTo(0, 0);
  toast(`已換成「${p.title}」`);
}

async function importData(file) {
  // iPhone 的檔案選單不篩副檔名（不然 .json 會變灰色選不了），所以這裡自己檢查
  if (file.size > 30e6) { toast('這不是 Fit App 的備份檔'); return; }
  let text = '';
  try { text = await file.text(); } catch (e) { /* 讀不到就當成不是備份檔 */ }
  return importText(text);
}

// 匯入：選檔案或直接貼上文字都走這裡
function openDataImport(msg = '') {
  openModal(`
    <h2>匯入</h2>
    <p class="muted small" style="margin:0 0 10px">把內容貼在下面，或選擇檔案。可以是 Fit App 的備份、別的 AI 轉好的課表，或課表文字（會交給「匯入課表」整理）。已存在的紀錄不會重複。</p>
    <textarea id="di-text" rows="8" placeholder="在這裡貼上…"></textarea>
    <p id="di-msg" class="small pi-msg${msg ? ' show' : ''}" role="status">${esc(msg)}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="data-import-file">選擇檔案</button>
      <button type="button" class="btn btn-primary" data-action="data-import-go" style="flex:2">匯入</button>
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
    toast('這不是 Fit App 的備份檔');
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
  if (!added.length && !addedActs.length && !programDiffers && !newMeals.length && !newWeights.length && !newBody.length && !goalsDiffer && !hasNewArch) { toast('沒有新的資料可以匯入'); return; }

  if (added.length || addedActs.length) {
    if (!(await confirmDialog('匯入紀錄', `會新增 ${added.length + addedActs.length} 筆運動紀錄（已存在的不會重複）。`, '匯入'))) return;
    state.sessions = [...state.sessions, ...added].sort((a, b) => a.startedAt - b.startedAt);
    state.activities = cleanActivities([...(state.activities || []), ...addedActs]);
    saveState();
  }
  if ((newMeals.length || newWeights.length)
    && (await confirmDialog('匯入飲食紀錄', `會新增 ${newMeals.length} 筆餐點、${newWeights.length} 天體重（已存在的不會重複）。`, '匯入'))) {
    state.diet.meals.push(...newMeals);
    for (const [k, v] of newWeights) state.diet.weights[k] = v;
    for (const [k, v] of Object.entries(inDiet.dayTypes)) if (!(k in state.diet.dayTypes)) state.diet.dayTypes[k] = v;
    saveState();
  }
  if (newBody.length && (await confirmDialog('匯入身體組成', `會新增 ${newBody.length} 筆 InBody 紀錄（已存在的不會重複）。`, '匯入'))) {
    state.body = cleanBody({ ...Object.fromEntries(newBody), ...state.body });
    saveState();
  }
  if (goalsDiffer) {
    const st = inDiet.settings;
    const lines = st.order.map((id) => `${st.types[id].name} ${st.types[id].kcal}`).join('、');
    if (await confirmDialog('也套用備份裡的飲食目標？', `${lines} kcal，還有每週哪天是什麼日子，會取代目前的設定。`, '套用')) {
      state.diet.settings = inDiet.settings;
      saveState();
    }
  }
  const inArch = cleanArchived(data.archived).filter((p) => !(state.archived || []).some((x) => x.id === p.id) && p.id !== prog().id);
  if (inArch.length) {
    state.archived = [...(state.archived || []), ...inArch].sort((a, b) => b.archivedAt - a.archivedAt).slice(0, ARCHIVE_MAX);
    saveState();
  }
  if (programDiffers && (await confirmDialog('也套用備份裡的課表？', `「${program.title}」會取代目前的課表。`, '套用'))) {
    program.exercises = { ...prog().exercises, ...program.exercises };
    if (program.id !== prog().id) archiveProgram();
    state.program = program;
    saveState();
  }
  render();
  toast('匯入完成');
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
        <button type="button" class="btn btn-ghost btn-block" data-choice="">取消</button>
      </div>`);
    const m = $('#modal');
    const done = (v) => { m.removeEventListener('click', onClick); m.removeEventListener('close', onClose); if (m.open) m.close(); resolve(v || null); };
    const onClick = (e) => { const b = e.target.closest('[data-choice]'); if (b) done(b.dataset.choice); };
    const onClose = () => { if (!m.open) done(null); };
    m.addEventListener('click', onClick);
    m.addEventListener('close', onClose);
  });
}

function confirmDialog(title, body, okText = '確定', danger = false) {
  return new Promise((resolve) => {
    openModal(`
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(body)}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-ghost" data-confirm="0">取消</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="1">${esc(okText)}</button>
      </div>`);
    const m = $('#modal');
    const done = (v) => { m.removeEventListener('click', onClick); m.removeEventListener('close', onClose); if (m.open) m.close(); resolve(v); };
    const onClick = (e) => { const b = e.target.closest('[data-confirm]'); if (b) done(b.dataset.confirm === '1'); };
    // 前一個對話框關閉的 close 事件可能晚到；對話框還開著就不是在關這一個
    const onClose = () => { if (!m.open) done(false); };
    m.addEventListener('click', onClick);
    m.addEventListener('close', onClose);
  });
}

/* =========================================================
 * 主畫面切換與事件
 * ========================================================= */
const TABS = {
  diet: { title: '飲食', render: renderDiet },
  train: { title: '運動', render: renderTrain },
  data: { title: '統計', render: renderData },
  friends: { title: '好友', render: renderFriends },
  me: { title: '我的', render: renderMe },
};
// 舊網址（#train、#diet…）導到新的分頁
const OLD_TABS = { today: ['diet'], history: ['data', 'train'], progress: ['data', 'ex'], plan: ['me', 'plan'] };

function render() {
  // 飲食紀錄關掉了（或從雲端同步過來關掉）：離開飲食分頁
  if (!dietOn() && tab === 'diet') { tab = 'train'; history.replaceState(null, '', '#train'); }
  $('.tabbar [data-tab=diet]').hidden = !dietOn();
  $('#title').textContent = tab === 'train' && state.active ? sessionDay(state.active).name
    : tab === 'me' && (planEditing || meView === 'plan') ? '課表' : TABS[tab].title;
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

function setTab(next) {
  if (OLD_TABS[next]) {
    const [t, sub] = OLD_TABS[next];
    if (sub && t === 'data') dataView = sub;
    if (sub && t === 'me') meView = sub;
    next = t;
  }
  if (!TABS[next]) next = 'diet';
  if (next !== 'me') { planEditing = false; meView = 'main'; }
  if (next === 'friends' && tab === 'friends') frView = null; // 再點一次「好友」：回到好友列表
  if (next !== 'friends') { frView = null; frBase = null; }
  if (next === 'friends' && tab !== 'friends' && window.cloud) setTimeout(() => window.cloud.social.open()); // 產生好友碼、重讀自己的便利貼
  const changed = tab !== next;
  tab = next;
  if (location.hash.slice(1) !== next) history.replaceState(null, '', `#${next}`);
  render();
  window.scrollTo(0, 0);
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
        it.sets.push({ w: prev ? prev.w : null, r: prev ? prev.r : it.target, done: false, ...(prev && prev.d ? { d: prev.d.map((d) => ({ ...d })) } : {}) });
      }
      saveState();
      $(`.ex-card[data-i="${a}"]`).outerHTML = cardHtml(a);
      break;
    }
    case 'add-set': {
      const i = +el.dataset.i;
      const it = state.active.items[i];
      const prev = it.sets[it.sets.length - 1];
      it.sets.push({ w: prev ? prev.w : null, r: prev ? prev.r : it.target, done: false, ...(prev && prev.d ? { d: prev.d.map((d) => ({ ...d })) } : {}) });
      saveState();
      $(`.ex-card[data-i="${i}"]`).outerHTML = cardHtml(i);
      break;
    }
    case 'finish': {
      const { done, planned } = activeCounts();
      if (!done) { toast('還沒有完成任何一組喔'); return; }
      if (done < planned && !(await confirmDialog('結束訓練？', `還有 ${planned - done} 組沒做完，沒打勾的組數不會被記錄。`, '結束'))) return;
      finishSession();
      break;
    }
    case 'discard':
      if (await confirmDialog('放棄這次訓練？', '這次填的內容都不會被儲存。', '放棄', true)) discardSession();
      break;
    case 'rest-add':
      if (rest) { rest.endsAt = Math.max(rest.endsAt, Date.now()) + 30000; rest.total += 30; rest.alerted = false; $('#rest').classList.remove('ended'); tickRest(); scheduleRestPush(); }
      break;
    case 'rest-skip':
      stopRest();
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
      if (!(await confirmDialog('刪除這筆運動？', '刪除後無法復原。', '刪除', true))) return;
      state.activities = (state.activities || []).filter((a) => a.id !== el.dataset.id);
      saveState();
      closeModal();
      render();
      toast('已刪除');
      break;
    }
    case 'delete-session': {
      if (!(await confirmDialog('刪除這筆紀錄？', '刪除後無法復原。', '刪除', true))) return;
      state.sessions = state.sessions.filter((s) => s.id !== el.dataset.id);
      saveState();
      render();
      toast('已刪除');
      break;
    }
    case 'pick-grp':
      progressGroup = el.dataset.v;
      progressEx = null;
      render();
      break;
    case 'pick-ex':
      progressEx = el.dataset.id;
      if (progressEx !== AN) progressGroup = exById(progressEx).group;
      render();
      if (el.closest('.an-exs')) window.scrollTo(0, 0);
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
    case 'metric':
      progressMetric = el.dataset.v;
      render();
      break;
    case 'theme': {
      setTheme(el.dataset.v);
      const k = THEME_ICON[el.dataset.v];
      if (k && k !== iconPref()) {
        setAppIcon(k, true);
        toast(`主畫面圖示也換成「${ICON_OPTS.find(([x]) => x === k)[1]}」`);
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
      try { await navigator.clipboard.writeText(url); el.textContent = '已複製 ✓'; } catch (e) { el.outerHTML = `<input class="inp" readonly value="${esc(url)}" style="flex:2" onfocus="this.select()">`; }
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
      window.scrollTo(0, 0);
      break;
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
    case 'plan-import-notes':
      applyImportNotes();
      break;
    case 'plan-import-apply':
      applyPlanImport();
      break;
    case 'plan-edit':
      planEditing = true;
      render();
      window.scrollTo(0, 0);
      break;
    case 'plan-done':
      planEditing = false;
      state.program = cleanProgram(prog()) || prog(); // 空白名稱補上預設值
      saveState();
      render();
      window.scrollTo(0, 0);
      toast('課表已儲存');
      break;
    case 'arch-hub':
      openArchiveHub();
      break;
    case 'arch-import':
      if (state.active) { toast('先結束目前的訓練，再換課表'); break; }
      openPlanImport(); // 套用新課表時，目前這份會自動封存
      toast('匯入新課表後，目前這份會自動封存');
      break;
    case 'arch-default':
      if (state.active) { toast('先結束目前的訓練，再換課表'); break; }
      if (!(await confirmDialog('封存並改用預設課表？', `「${prog().title}」會收進以前的課表，紀錄都會留著。`, '封存'))) break;
      resetProgram();
      render();
      toast('已封存，改用預設課表');
      break;
    case 'arch-view':
      openArchived(el.dataset.id);
      break;
    case 'arch-restore': {
      const p = (state.archived || []).find((x) => x.id === el.dataset.id);
      if (!p) break;
      if (state.active) { toast('先結束目前的訓練，再換課表'); break; }
      restoreProgram(p.id);
      closeModal();
      render();
      toast(`改回用「${p.title}」，原本的課表收進以前的課表`);
      break;
    }
    case 'arch-del': {
      const p = (state.archived || []).find((x) => x.id === el.dataset.id);
      if (!p) break;
      if (!(await confirmDialog('從清單移除？', `「${p.title}」不會再出現在以前的課表，用它練過的紀錄都會留著。`, '移除', true))) break;
      state.archived = state.archived.filter((x) => x.id !== p.id);
      saveState();
      closeModal();
      render();
      break;
    }
    case 'plan-reset':
      if (!(await confirmDialog('還原成預設課表？', '目前的修改會消失，過去的紀錄不受影響。', '還原', true))) return;
      resetProgram();
      render();
      toast('已還原預設課表');
      break;
    case 'day-add': {
      const used = new Set(prog().days.map((d) => d.color));
      const color = [...Array(DAY_COLORS).keys()].find((c) => !used.has(c)) ?? prog().days.length % DAY_COLORS;
      prog().days.push({ id: 'd' + uid(), color, name: `第 ${prog().days.length + 1} 天`, focus: '', items: [] });
      saveState();
      render();
      break;
    }
    case 'day-add-act': {
      const used = new Set(prog().days.map((d) => d.color));
      const color = [...Array(DAY_COLORS).keys()].find((c) => !used.has(c)) ?? prog().days.length % DAY_COLORS;
      prog().days.push({ id: 'd' + uid(), color, name: '其他運動', focus: '', items: [], act: { types: ['swim', 'dance', 'gym'], wd: null } });
      saveState();
      render();
      break;
    }
    case 'day-act-type': {
      const d = prog().days[+el.dataset.d];
      const t = el.dataset.v;
      if (d.act.types.includes(t)) {
        if (d.act.types.length === 1) { toast('至少留一種'); return; }
        d.act.types = d.act.types.filter((x) => x !== t);
      } else d.act.types = [...d.act.types, t].sort((a, b) => Object.keys(ACT_TYPES).indexOf(a) - Object.keys(ACT_TYPES).indexOf(b));
      saveState();
      render();
      break;
    }
    case 'day-del': {
      const di = +el.dataset.d;
      if (prog().days.length <= 1) { toast('至少要留一天'); return; }
      if (!(await confirmDialog(`刪除「${prog().days[di].name}」？`, '過去這天的紀錄會保留。', '刪除', true))) return;
      prog().days.splice(di, 1);
      saveState();
      render();
      break;
    }
    case 'day-move':
      moveIn(prog().days, +el.dataset.d, +el.dataset.v);
      saveState();
      render();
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
      prog().days[+el.dataset.d].items.splice(+el.dataset.i, 1);
      fixLastSs(prog().days[+el.dataset.d].items);
      saveState();
      render();
      break;
    case 'item-move':
      moveIn(prog().days[+el.dataset.d].items, +el.dataset.i, +el.dataset.v);
      fixLastSs(prog().days[+el.dataset.d].items);
      saveState();
      render();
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
      toast(v ? '備註已存，下次也看得到' : '備註已刪掉');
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
      if (!text) { const m = $('#di-msg'); m.textContent = '先把內容貼上來，或按「選擇檔案」'; m.classList.add('show'); $('#di-text').focus(); return; }
      closeModal();
      importText(text);
      break;
    }
    case 'wipe':
      if (!state.sessions.length && !state.diet.meals.length && !Object.keys(state.diet.weights).length && !bodyList().length) { toast('目前沒有紀錄'); return; }
      if (!(await confirmDialog('清除所有紀錄？', `會刪掉 ${state.sessions.length} 筆訓練、${state.diet.meals.length} 筆飲食、所有體重和身體組成紀錄，無法復原。建議先匯出備份。`, '全部清除', true))) return;
      state.sessions = [];
      state.activities = [];
      state.body = {};
      state.diet = { ...cleanDiet(null), settings: state.diet.settings };
      saveState();
      render();
      toast('已清除所有紀錄');
      break;
  }
});

// 訓練中輸入重量 / 次數
document.addEventListener('input', (e) => {
  const input = e.target;
  if (input.id === 'note' && state.active) { state.active.note = input.value; saveState(); return; }
  if ((input.id === 'act-min' || input.id === 'act-date') && actDraft) { updateActForm(); return; }
  const pe = input.dataset && input.dataset.pe;
  if (pe) {
    const p = prog();
    const v = input.value;
    if (pe === 'title') p.title = v;
    else if (pe === 'subtitle') p.subtitle = v;
    else if (pe === 'day-name') p.days[+input.dataset.d].name = v;
    else if (pe === 'day-focus') p.days[+input.dataset.d].focus = v;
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
    const g = e.target.value, row = $('.ef-sub-row');
    if (row) { row.hidden = !SUBS[g]; $('#ef-sub').innerHTML = subOptions(g, { name: $('#ef-name').value, muscle: $('#ef-muscle').value }); }
  }
  const input = e.target;
  if (input.id === 'rest-sec') { state.restSec = +input.value; saveState(); toast(`組間休息改為 ${restLabel(state.restSec)}`); return; }
  if (input.id === 'rest-notify') { setRestNotify(input); return; }
  if (input.id === 'feat-diet') {
    state.features.diet = input.checked;
    saveState();
    render();
    if (input.checked && dietNeverSet()) { openSetup('diet'); return; }
    toast(input.checked ? '已開啟飲食紀錄' : '已關閉飲食紀錄，資料都還留著');
    return;
  }
  if (input.dataset.pe === 'ex-w') {
    if (changeW(input.dataset.id, input.value)) { saveState(); toast(`${exById(input.dataset.id).name}：下次從 ${fmtW(currentW(input.dataset.id)) || '—'} ${exUnit(input.dataset.id)} 開始`); }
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

$('#modal').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeModal(); // 點背景關閉
});
$('#rest-pop').addEventListener('click', closeRestPop);

window.addEventListener('hashchange', () => (location.hash === '#welcome' ? showWelcome() : setTab(location.hash.slice(1))));
$('#topbar-sub').addEventListener('click', () => { if (state.active && tab !== 'train') setTab('train'); });

/* ---------- 啟動 ---------- */
setInterval(tickClock, 500);
if (state.active && !state.active.backfill) requestWakeLock();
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
