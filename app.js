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

const GROUPS = ['胸大肌', '背部', '肩膀', '二頭肌', '三頭肌', '臀腿', '核心', '其他']; // 顯示順序：胸、背、肩、二頭、三頭、臀腿、核心
const DAY_COLORS = 6;      // style.css 的 --dc-0 ~ --dc-5
const HEAT_COLOR_MAX = 3;  // 一週超過 3 天，日曆改用單一顏色（太多顏色在格子上分不出來）

const DEFAULT_STATE = { version: 1, unit: 'kg', restSec: 90, sessions: [], activities: [], active: null, program: null, diet: null, features: null };

let state = loadState();
let planEditing = false;
let meView = 'main';     // 我的：main | plan 看課表
let openCards = new Set();   // 訓練中手動展開的動作卡
let tab = 'diet';
let dataView = 'diet';   // 統計頁：diet 飲食體重 | train 訓練紀錄 | ex 動作進度 | an 分析
let anWeeks = 4;         // 分析看最近幾週：4 或 12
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
  s.diet = cleanDiet(s.diet);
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
      group: GROUPS.includes(ex.group) ? ex.group : '其他',
      ...(ex.note ? { note: str(ex.note, 20) } : {}),
      ...(ex.unit === 'kg' || ex.unit === 'lb' ? { unit: ex.unit } : {}),
      ...(exWeight(ex.w) ? { w: exWeight(ex.w) } : {}),
    };
  }
  const days = p.days
    .filter((d) => d && safeId(d.id) && Array.isArray(d.items))
    .map((d, i) => ({
      id: d.id,
      color: int(d.color, 0, DAY_COLORS - 1, i % DAY_COLORS),
      name: str(d.name, 20) || `第 ${i + 1} 天`,
      focus: str(d.focus, 30),
      items: fixLastSs(d.items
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
const exById = (id) => prog().exercises[id] || { name: '已刪除的動作', muscle: '', group: '其他' };
const perWeek = () => prog().days.length;
const dayCls = (d) => (d.color == null ? 'dc-none' : `dc-${d.color}`);
// 紀錄存了當時的天名；天被刪掉或改名後，舊紀錄仍顯示當時的名字
function sessionDay(s) {
  const d = prog().days.find((x) => x.id === s.dayId);
  return { name: d ? d.name : (s.dayName || '已刪除的課表'), color: d ? d.color : null };
}

// 重量單位跟著動作走（課表編輯裡選）；沒選過的動作沿用舊版的全域單位
const exUnit = (exId) => { const u = prog().exercises[exId]?.unit; return u === 'kg' || u === 'lb' ? u : state.unit; };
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
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2200);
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
      return { session: s, sets: it.sets.map((x) => ({ w: conv(x.w), r: x.r, ...(x.d ? { d: x.d.map((d) => ({ w: conv(d.w), r: d.r })) } : {}) })) };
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

function nextDayId() {
  const last = state.sessions[state.sessions.length - 1];
  if (!last) return prog().days[0].id;
  const i = prog().days.findIndex((d) => d.id === last.dayId);
  return prog().days[(i + 1) % prog().days.length].id;
}

function thisWeekSessions() {
  const start = startOfWeek(Date.now()).getTime();
  return state.sessions.filter((s) => s.startedAt >= start);
}

/* =========================================================
 * 其他運動（游泳、跑步……）：跟課表的重訓分開存，記時間、距離、強度，估消耗熱量
 * ========================================================= */
// met：輕鬆 / 中等 / 激烈 的代謝當量（Compendium of Physical Activities 常見值）；dist：距離單位
const ACT_TYPES = {
  swim: { name: '游泳', ico: '🏊', met: [6, 8.3, 10], dist: 'm' },
  run: { name: '跑步', ico: '🏃', met: [7, 9.8, 11.5], dist: 'km' },
  bike: { name: '騎車', ico: '🚴', met: [4, 6.8, 10], dist: 'km' },
  walk: { name: '走路', ico: '🚶', met: [2.8, 3.5, 5], dist: 'km' },
  hike: { name: '爬山', ico: '⛰️', met: [5.3, 6, 7.8], dist: 'km' },
  yoga: { name: '瑜伽伸展', ico: '🧘', met: [2.5, 3, 4] },
  dance: { name: '有氧舞蹈', ico: '💃', met: [5, 7.3, 9] },
  ball: { name: '球類', ico: '🏸', met: [4.5, 6, 8] },
  other: { name: '其他', ico: '✨', met: [3.5, 5, 8] },
};
const ACT_LEVELS = ['輕鬆', '中等', '激烈'];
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

function openActivityForm(id) {
  const a = id ? (state.activities || []).find((x) => x.id === id) : null;
  const today = ymd(Date.now());
  actDraft = { type: a ? a.type : 'swim', level: a ? a.level : 1 };
  openModal(`
    <div class="row"><h2 style="margin:0">${a ? '編輯運動' : '其他運動'}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <div class="act-types" id="act-types">${Object.entries(ACT_TYPES).map(([k, t]) => `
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
  const data = {
    type: actDraft.type, ...(name ? { name } : {}), date, min, dist, level: actDraft.level,
    kcal: actKcal(actDraft.type, actDraft.level, min, date), note: $('#act-note').value.trim().slice(0, 500),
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
      const sets = Array.from({ length: n }, (_, i) => {
        const ls = last ? last.sets[Math.min(i, last.sets.length - 1)] : null;
        return {
          w: ls ? ls.w : (prog().exercises[exId]?.w || null),
          r: reps,
          done: false,
          // 遞減：重量先用上次遞減的，沒有就用課表上寫的
          ...(drops.length ? { d: drops.map((dp, k) => ({ w: ls && ls.d && ls.d[k] ? ls.d[k].w : (dp.w || null), r: dp.r })) } : {}),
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
  const days = prog().days.map((d) => `<button type="button" class="pick${d.id === next ? ' active' : ''}" data-action="bf-day" data-id="${esc(d.id)}" aria-pressed="${d.id === next}">${esc(d.name)}</button>`).join('');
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
}
function stopRest(keepPop = false) {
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
  if (document.hidden && restNotifyOn()) {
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
async function setRestNotify(input) {
  if (!input.checked) { localStorage.removeItem(NOTIFY_KEY); return; }
  let perm = Notification.permission;
  if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; } }
  if (perm !== 'granted') {
    input.checked = false;
    toast(perm === 'denied' ? '通知被關掉了，要到手機設定裡允許 Fit App 通知' : '沒有允許通知');
    return;
  }
  localStorage.setItem(NOTIFY_KEY, '1');
  toast('休息結束時會跳通知');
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
function restCardHtml() {
  const opts = [...new Set([...REST_OPTS, state.restSec])].sort((a, b) => a - b)
    .map((s) => `<option value="${s}"${s === state.restSec ? ' selected' : ''}>${restLabel(s)}</option>`).join('');
  return `
    <div class="card feat-card">
      <div class="feat-row">
        <label class="feat-main" for="rest-sec"><b>組間休息</b><small>打勾完成一組後開始倒數，時間到會跳提醒</small></label>
        <select id="rest-sec" class="btn btn-ghost rest-sel">${opts}</select>
      </div>
      ${canNotify() ? `<label class="feat-row">
        <span class="feat-main"><b>在背景也通知</b><small>切到別的 App 時跳系統通知。iPhone 要先「加入主畫面」，螢幕鎖住時可能收不到</small></span>
        <input type="checkbox" class="switch" id="rest-notify" role="switch"${restNotifyOn() ? ' checked' : ''}>
      </label>` : ''}
    </div>`;
}

/* 統計：訓練紀錄 / 動作進度 / 飲食體重 */
const DATA_VIEWS = [['diet', '飲食體重'], ['train', '訓練紀錄'], ['ex', '動作進度'], ['an', '分析']];
function renderData() {
  const views = DATA_VIEWS.filter(([v]) => v !== 'diet' || dietOn());
  if (!views.some(([v]) => v === dataView)) dataView = 'train';
  const body = dataView === 'ex' ? renderProgress() : dataView === 'diet' ? overviewHtml() : dataView === 'an' ? analysisHtml() : renderHistory();
  return `
    <div class="seg data-seg" role="tablist">
      ${views.map(([v, label]) => `<button type="button" role="tab" aria-selected="${dataView === v}" class="${dataView === v ? 'active' : ''}" data-action="data-view" data-v="${v}">${label}</button>`).join('')}
    </div>
    ${dataSayHtml()}
    ${body}`;
}

// 可愛動物：訓練紀錄是 Mimi、動作進度是 Lulu、飲食體重是 Mimi，依資料說一句話（其他主題不顯示）
function dataSayHtml() {
  let who = 'mimi', line = '';
  if (dataView === 'train') {
    if (!state.sessions.length && !(state.activities || []).length) return '';
    const done = thisWeekSessions().length, total = perWeek();
    line = done >= total ? `這週 ${done} 次全部練完了，超棒 ✨`
      : done ? `這週練了 ${done} 次，還差 ${total - done} 次，一起加油！`
        : '這週還沒練，今天來動一動吧～';
  } else if (dataView === 'an') {
    who = 'lulu';
    const tips = analysis(anWeeks).tips;
    line = tips.length ? tips[0].text : '練幾次之後，我幫你看各部位練得夠不夠～';
  } else if (dataView === 'ex') {
    who = 'lulu';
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
  const week = thisWeekSessions().length;
  const total = perWeek();
  const suggested = dayById(nextDayId());
  const now = new Date();
  const lastOf = (d) => [...state.sessions].reverse().find((s) => s.dayId === d.id);
  const sets = (d) => d.items.reduce((n, [, x]) => n + x, 0);
  const headline = week >= total ? '這週練完了，很棒 🎉' : state.sessions.length ? '今天繼續加油 💪' : '第一次訓練，開始吧！';
  const weekStart = ymd(startOfWeek(Date.now()));
  const weekActs = (state.activities || []).filter((a) => a.date >= weekStart).reverse();

  const last = lastOf(suggested);
  const hero = `
    <button type="button" class="hero ${dayCls(suggested)}" data-action="start" data-day="${suggested.id}">
      <div class="hero-top">
        <span class="hero-tag">下一個</span>
        <span class="hero-meta">${sets(suggested)} 組 · ${suggested.items.length} 個動作</span>
      </div>
      <div class="hero-name">${esc(suggested.name)}</div>
      <div class="hero-focus">${esc(suggested.focus) || '&nbsp;'}</div>
      <div class="hero-list">${suggested.items.map(([id, n, r]) => `<span>${esc(exById(id).name)}<b>${n}×${r}</b></span>`).join('')}</div>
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
        <span class="day-row-main"><b>${esc(d.name)}</b><span>${esc(d.focus)}${d.focus ? ' · ' : ''}${sets(d)} 組</span></span>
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
      <textarea id="note" placeholder="座椅格數、身體狀況…">${esc(a.note)}</textarea>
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
        ${info}
        <div class="sets">${roundsHtml}</div>
        <button type="button" class="link-btn small" data-action="add-round" data-a="${a}" data-b="${b}">＋ 加一輪</button>
      </div>`;
  }

  return `
    <div class="card ex-card ss-card${allDone ? ' done' : ''}${isCur ? ' is-current' : ''}${open ? ' open' : ''}" data-i="${a}" data-m="${members.map((_, m) => a + m).join(' ')}">
      <button type="button" class="ex-head" data-action="toggle-ex" data-i="${a}" aria-expanded="${open}">
        <span class="ex-num">${cardNum(a)}</span>
        <span class="ex-main">
          <b><span class="ss-badge">超級組</span>輪流做，一輪一個勾</b>
          <span class="ss-names">${names}</span>
          <span class="ex-sub num">${sub}</span>
        </span>
        ${status}
      </button>
      ${body}
    </div>`;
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
          <b>${esc(ex.name)}${ex.note ? ` <small>${esc(ex.note)}</small>` : ''}</b>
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
    <div class="btn-row"><button type="button" class="btn btn-primary" data-action="close-modal">好</button></div>`);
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
    ...sessions.filter((s) => histDay === 'all' || s.dayId === histDay).map((s) => ({ t: s.startedAt, s })),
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
      <div class="stat"><div class="v">${thisWeekSessions().length}<span class="muted" style="font-size:calc(14px * var(--fs))"> / ${perWeek()}</span></div><div class="k">本週重訓</div></div>
      <div class="stat"><div class="v">${weekActs}</div><div class="k">本週其他運動</div></div>
      <div class="stat"><div class="v">${totalSets}</div><div class="k">累計組數</div></div>
    </div>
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
    const cls = [s ? `on ${colored ? dayCls(sessionDay(s)) : ''}` : a ? 'on act' : '', s && a ? 'plus' : '', d > now ? 'future' : '', key === today ? 'today' : ''].join(' ');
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

function renderProgress() {
  // 目前課表裡的動作 + 有紀錄的動作
  const inPlan = new Set(prog().days.flatMap((d) => d.items.map(([id]) => id)));
  const ids = Object.keys(prog().exercises).filter((id) => inPlan.has(id) || progressPoints(id).length);
  if (progressEx && !ids.includes(progressEx)) progressEx = null;
  if (!ids.length) return `<div class="empty"><b>還沒有動作</b>先到「我的」→ 課表加動作</div>`;
  // 肌群：照 GROUPS 的順序，只列有動作的
  const groupOf = (id) => exById(id).group;
  const groups = GROUPS.filter((g) => ids.some((id) => groupOf(id) === g));
  if (progressEx && progressGroup && groupOf(progressEx) !== progressGroup) progressEx = null;
  if (!progressGroup || !groups.includes(progressGroup)) {
    progressGroup = progressEx ? groupOf(progressEx) : groupOf(ids.find((id) => progressPoints(id).length) || ids[0]);
  }
  const inGroup = ids.filter((id) => groupOf(id) === progressGroup);
  if (!progressEx) progressEx = inGroup.find((id) => progressPoints(id).length) || inGroup[0];
  const pts = progressPoints(progressEx);
  const unit = exUnit(progressEx);
  const best = bestWeight(progressEx);

  const tabs = groups.map((g) => `<button type="button" role="tab" aria-selected="${g === progressGroup}" class="grp${g === progressGroup ? ' active' : ''}" data-action="pick-grp" data-v="${esc(g)}">${esc(g)}<small class="num">${ids.filter((id) => groupOf(id) === g).length}</small></button>`).join('');
  const chips = inGroup.map((id) => `<button type="button" class="pick${id === progressEx ? ' active' : ''}${progressPoints(id).length ? '' : ' no-data'}" data-action="pick-ex" data-id="${id}">${esc(exById(id).name)}</button>`).join('');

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

  return `<div class="grp-tabs" role="tablist" aria-label="肌群">${tabs}</div><div class="chips chips-wrap">${chips}</div>${body}`;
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
 * 統計 → 分析：最近幾週各肌群練得夠不夠、訓練量趨勢、推拉平衡、進步
 * ========================================================= */
// 一般建議的每週組數（大肌群 10–20；二頭、三頭、核心在複合動作已經有練到，直接組數少一點也可以）
const GROUP_RANGE = { 胸大肌: [10, 20], 背部: [10, 20], 肩膀: [10, 20], 臀腿: [10, 20], 二頭肌: [6, 14], 三頭肌: [6, 14], 核心: [6, 14] };
const PUSH = ['胸大肌', '肩膀', '三頭肌'], PULL = ['背部', '二頭肌'];
const WEEK = 7 * 864e5;

function analysis(weeks) {
  const now = Date.now();
  const from = now - weeks * WEEK;
  const unit = state.unit;
  const inRange = (a, b) => state.sessions.filter((x) => x.startedAt >= a && x.startedAt < b);
  const cur = inRange(from, now + 1);
  const prev = inRange(from - weeks * WEEK, from);
  const setVol = (s, it, x) => convert(x.w || 0, itUnit(s, it), unit) * x.r + (x.d || []).reduce((n, d) => n + convert(d.w || 0, itUnit(s, it), unit) * d.r, 0);

  // 各肌群：組數、訓練量
  const groups = {};
  for (const g of GROUPS) groups[g] = { sets: 0, vol: 0 };
  for (const s of cur) {
    for (const it of s.items) {
      const g = groups[exById(it.exId).group] || groups['其他'];
      for (const x of it.sets) { g.sets++; g.vol += setVol(s, it, x); }
    }
  }
  // 課表每輪的組數（一週練一輪）
  const planned = Object.fromEntries(weeklyGroups());
  const rows = GROUPS.filter((g) => g !== '其他' || groups[g].sets).map((g) => {
    const avg = groups[g].sets / weeks;
    const [lo, hi] = GROUP_RANGE[g] || [0, 0];
    const status = !GROUP_RANGE[g] ? '' : avg < lo ? 'low' : avg > hi ? 'high' : 'ok';
    return { g, avg, lo, hi, plan: planned[g] || 0, status, vol: groups[g].vol };
  });

  // 每週訓練量（以週一為一週）
  const w0 = startOfWeek(now).getTime();
  const weekly = Array.from({ length: weeks }, (_, k) => {
    const a = w0 - (weeks - 1 - k) * WEEK;
    const list = inRange(a, a + WEEK);
    return { t: a, vol: list.reduce((n, x) => n + sessionVolume(x, unit), 0), n: list.length };
  });
  const vol = cur.reduce((n, x) => n + sessionVolume(x, unit), 0);
  const prevVol = prev.reduce((n, x) => n + sessionVolume(x, unit), 0);

  // 推拉、下肢
  const sum = (list) => list.reduce((n, g) => n + groups[g].sets, 0);
  const push = sum(PUSH), pull = sum(PULL), legs = groups['臀腿'].sets;
  const totalSets = GROUPS.reduce((n, g) => n + groups[g].sets, 0);

  // 出勤
  const perWeekDone = cur.length / weeks;
  const avgMin = cur.length ? cur.reduce((n, x) => n + minutes(x.endedAt - x.startedAt), 0) / cur.length : 0;
  const avgSets = cur.length ? totalSets / cur.length : 0;

  // 這段期間的進步：期間內最重 > 之前最重
  const before = state.sessions.filter((x) => x.startedAt < from);
  const prs = [];
  const seen = new Set(cur.flatMap((x) => x.items.map((it) => it.exId)));
  for (const id of seen) {
    const now_ = bestWeight(id, cur), old = bestWeight(id, before);
    if (now_ && old && now_.w > old.w) prs.push({ id, w: now_.w, prev: old.w });
  }
  prs.sort((a, b) => (b.w - b.prev) / b.prev - (a.w - a.prev) / a.prev);

  // 重點建議：最多 4 條，最重要的先講
  const tips = [];
  if (cur.length) {
    const low = rows.filter((r) => r.status === 'low').sort((a, b) => a.avg / a.lo - b.avg / b.lo);
    for (const r of low.slice(0, 2)) tips.push({ kind: 'warn', text: `${r.g}每週平均 ${fmtW(Math.round(r.avg * 10) / 10)} 組，低於建議的 ${r.lo} 組，可以多加一兩個動作或組數` });
    const high = rows.filter((r) => r.status === 'high');
    if (high.length) tips.push({ kind: 'warn', text: `${high.map((r) => r.g).join('、')}每週超過 ${high[0].hi} 組，恢復跟不上的話可以減一點` });
    if (push + pull >= 10) {
      const ratio = push / Math.max(1, pull);
      if (ratio > 1.3) tips.push({ kind: 'warn', text: `推的組數是拉的 ${ratio.toFixed(1)} 倍，多練一點背，肩膀比較健康` });
      else if (ratio < 0.77) tips.push({ kind: 'warn', text: `拉的組數是推的 ${(1 / ratio).toFixed(1)} 倍，胸、肩可以再多一點` });
    }
    if (totalSets >= 20 && legs / totalSets < 0.2) tips.push({ kind: 'warn', text: `臀腿只佔 ${Math.round((legs / totalSets) * 100)}% 的組數，下半身可以多練一點` });
    if (prevVol > 0) {
      const d = (vol - prevVol) / prevVol;
      if (d >= 0.05) tips.push({ kind: 'good', text: `總訓練量比前 ${weeks} 週多 ${Math.round(d * 100)}%，持續進步中` });
      else if (d <= -0.15) tips.push({ kind: 'warn', text: `總訓練量比前 ${weeks} 週少 ${Math.round(-d * 100)}%，是休息週還是比較忙？` });
    }
    if (perWeekDone < perWeek() * 0.75) tips.push({ kind: 'warn', text: `平均每週練 ${fmtW(Math.round(perWeekDone * 10) / 10)} 次，課表是每週 ${perWeek()} 次` });
    if (!tips.some((t) => t.kind === 'warn')) tips.unshift({ kind: 'good', text: '各部位都在建議範圍，推拉也平衡，照這樣練就對了 ✨' });
  }
  return { weeks, unit, cur, rows, weekly, vol, prevVol, push, pull, legs, totalSets, perWeekDone, avgMin, avgSets, prs: prs.slice(0, 5), tips: tips.slice(0, 4) };
}

function analysisHtml() {
  const A = analysis(anWeeks);
  const period = `<div class="seg an-weeks" role="group" aria-label="期間">${[4, 12].map((w) => `<button type="button" class="${anWeeks === w ? 'active' : ''}" aria-pressed="${anWeeks === w}" data-action="an-weeks" data-v="${w}">近 ${w} 週</button>`).join('')}</div>`;
  if (!A.cur.length) {
    return `${period}<div class="card empty"><b>近 ${anWeeks} 週還沒有重訓紀錄</b>練幾次之後，這裡會分析各部位練得夠不夠</div>`;
  }
  const r1 = (v) => fmtW(Math.round(v * 10) / 10);

  // 重點建議
  const tips = A.tips.map((t) => `<li class="an-tip ${t.kind}"><span aria-hidden="true">${t.kind === 'good' ? '✓' : '!'}</span>${esc(t.text)}</li>`).join('');

  // 每週各肌群組數：實際（長條）、建議範圍（底色區間）、課表（細線）
  const max = Math.max(22, ...A.rows.map((r) => Math.max(r.avg, r.plan, r.hi))) * 1.05;
  const pct = (v) => `${(v / max) * 100}%`;
  const label = { low: '不足', ok: '剛好', high: '偏多' };
  const groupRows = A.rows.map((r) => `
    <div class="an-row">
      <span class="an-g">${esc(r.g)}</span>
      <div class="an-track" role="img" aria-label="${esc(r.g)} 每週平均 ${r1(r.avg)} 組${r.hi ? `，建議 ${r.lo}–${r.hi} 組` : ''}${r.plan ? `，課表 ${r.plan} 組` : ''}">
        ${r.hi ? `<i class="an-band" style="left:${pct(r.lo)};width:${pct(r.hi - r.lo)}"></i>` : ''}
        <i class="an-bar ${r.status}" style="width:${pct(r.avg)}"></i>
        ${r.plan ? `<i class="an-plan" style="left:${pct(r.plan)}"></i>` : ''}
      </div>
      <span class="an-v num">${r1(r.avg)}</span>
      ${r.status ? `<span class="an-st ${r.status}">${label[r.status]}</span>` : '<span></span>'}
    </div>`).join('');

  // 每週訓練量
  const vmax = Math.max(1, ...A.weekly.map((w) => w.vol));
  const cols = A.weekly.map((w, k) => `
    <div class="an-col${k === A.weekly.length - 1 ? ' now' : ''}" title="${md(w.t)} 那週：${fmtVolume(w.vol)} ${A.unit}，${w.n} 次">
      <i style="height:${Math.max(w.vol ? 4 : 0, (w.vol / vmax) * 100)}%"></i>
      <span>${k === A.weekly.length - 1 ? '本週' : A.weekly.length <= 4 || k % 3 === 0 ? md(w.t) : ''}</span>
    </div>`).join('');
  const d = A.prevVol > 0 ? (A.vol - A.prevVol) / A.prevVol : null;
  const delta = d == null ? '<span class="pg-delta">前一段沒有紀錄可以比</span>'
    : `<span class="pg-delta ${d > 0.02 ? 'up' : d < -0.02 ? 'down' : ''}">${d > 0.02 ? '▲ +' : d < -0.02 ? '▼ ' : '持平 '}${Math.abs(d) > 0.02 ? `${Math.round(d * 100)}%` : ''} <small>比前 ${A.weeks} 週</small></span>`;

  // 推拉平衡
  const pp = A.push + A.pull;
  const pushPct = pp ? Math.round((A.push / pp) * 100) : 50;
  const legsPct = A.totalSets ? Math.round((A.legs / A.totalSets) * 100) : 0;

  // 進步
  const prs = A.prs.map((p) => `<div class="an-pr"><span>${esc(exById(p.id).name)}</span><span class="num">${fmtW(p.prev)} → <b>${fmtW(p.w)}</b> ${exUnit(p.id)}</span></div>`).join('');

  return `
    ${period}
    <div class="card an-tips"><div class="chart-head"><span>重點建議</span></div><ul>${tips}</ul></div>

    <div class="section-title">每週各肌群組數</div>
    <div class="card">
      <div class="an-rows">${groupRows}</div>
      <div class="an-legend"><span class="l-bar">每週平均</span><span class="l-band">一般建議</span><span class="l-plan">課表</span></div>
      <p class="small muted an-note">近 ${A.weeks} 週平均。二頭、三頭、核心在推拉的複合動作已經有練到，建議組數比較少。</p>
    </div>

    <div class="section-title">訓練量</div>
    <div class="card">
      <div class="row an-vol-head"><div><b class="num">${fmtVolume(A.vol)}</b> <small class="muted">${A.unit}</small><div class="small muted">近 ${A.weeks} 週總量</div></div><span class="spacer"></span>${delta}</div>
      <div class="an-cols${A.weeks > 4 ? ' many' : ''}">${cols}</div>
    </div>

    <div class="section-title">平衡</div>
    <div class="card">
      <div class="an-pp-head"><span>推 <b class="num">${A.push}</b> 組</span><span>拉 <b class="num">${A.pull}</b> 組</span></div>
      <div class="an-pp" role="img" aria-label="推 ${A.push} 組、拉 ${A.pull} 組"><i style="width:${pushPct}%"></i><i></i></div>
      <p class="small muted">推：胸、肩、三頭；拉：背、二頭。差不多一比一最好。</p>
      <div class="an-pp-head" style="margin-top:14px"><span>臀腿佔全部組數</span><b class="num">${legsPct}%</b></div>
      <div class="an-pp legs" role="img" aria-label="臀腿佔 ${legsPct}%"><i style="width:${legsPct}%"></i><i></i></div>
    </div>

    <div class="section-title">出勤</div>
    <div class="an-stats">
      <div class="stat"><div class="v num">${r1(A.perWeekDone)}<small> / ${perWeek()}</small></div><div class="k">每週次數</div></div>
      <div class="stat"><div class="v num">${Math.round(A.avgMin)}<small> 分</small></div><div class="k">每次時間</div></div>
      <div class="stat"><div class="v num">${Math.round(A.avgSets)}<small> 組</small></div><div class="k">每次組數</div></div>
    </div>

    ${prs ? `<div class="section-title">這段期間的進步</div><div class="card an-prs">${prs}</div>` : ''}`;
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
const ICON_OPTS = [['pets', 'Lulu&Mimi'], ['rose', '玫瑰'], ['gold', '黑金'], ['navy', '海軍藍'], ['forest', '森林綠'], ['lavender', '薰衣草'], ['red', '鮮紅'], ['graphite', '石墨'], ['cream', '奶油']];
const iconPref = () => { const k = localStorage.getItem(ICON_KEY); return ICON_OPTS.some(([x]) => x === k) ? k : 'rose'; };
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const iconUrl = (k) => `${location.origin}${location.pathname}?icon=${k}`;

function setAppIcon(k) {
  try { localStorage.setItem(ICON_KEY, k); } catch (e) { /* 存不了就只套這次 */ }
  window.applyIcon && window.applyIcon(k);
  // 還在瀏覽器裡：網址帶上顏色，等一下「加入主畫面」就是這個圖示
  if (!isStandalone()) history.replaceState(null, '', `${location.pathname}?icon=${k}${location.hash}`);
  render();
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
function planExHtml(ex, n, r, o = {}) {
  const sub = [ex.note, ex.muscle].filter(Boolean).map(esc).join(' · ');
  const u = ex.unit || state.unit;
  const drops = (o.drop || []).map((d) => `<span class="pe-drop">↳ 遞減${d.w ? ` ${fmtW(d.w)} ${u}` : ''} × ${d.r}</span>`).join('');
  return `<div class="plan-ex">
    <div class="pe-main"><b>${esc(ex.name)}</b>${sub ? `<span>${sub}</span>` : ''}</div>
    <div class="pe-num"><b>${n} 組 × ${r}</b>${ex.w ? `<span>${fmtW(ex.w)} ${u}</span>` : ''}${drops}</div>
  </div>`;
}
// 一天的動作清單：超級組用框框包起來
function planItemsHtml(items, exOf) {
  let html = '';
  for (let i = 0; i < items.length; i++) {
    const [a, b] = ssRange(items, i, planSs);
    const rows = items.slice(a, b + 1).map(([id, n, r, o]) => planExHtml(exOf(id), n, r, o)).join('');
    html += a === b ? rows : `<div class="ss-plan"><span class="ss-tag">超級組 · 輪流做</span>${rows}</div>`;
    i = b;
  }
  return html;
}
function dayHeadHtml(d) {
  return `<div class="day-head"><span class="chip">${esc(d.name)}</span><span class="dh-focus">${esc(d.focus)}</span><span class="dh-sets num">${d.items.reduce((n, [, x]) => n + x, 0)} 組</span></div>`;
}

function planViewHtml() {
  const sorted = weeklyGroups();
  const max = sorted.length ? sorted[0][1] : 1;
  const total = sorted.reduce((n, [, v]) => n + v, 0);
  const bars = sorted.map(([g, v]) => `
    <div class="bar-row"><span>${esc(g)}</span><div class="bar-track"><div class="bar" style="width:${(v / max) * 100}%"></div></div><span class="v">${v}</span></div>`).join('');

  const days = prog().days.map((d) => `
    <div class="card ${dayCls(d)}" style="border-left:6px solid var(--day)">
      ${dayHeadHtml(d)}
      <div style="margin-top:6px">${planItemsHtml(d.items, exById) || '<p class="small muted" style="padding:8px 0">還沒有動作</p>'}</div>
    </div>`).join('');

  const notes = prog().notes.filter((n) => n.title || n.body)
    .map((n) => `<div class="card note"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>`).join('');

  return `
    <div class="peek-wrap plan-wrap"><img class="mascot mascot-peek mascot-plan" src="mascots/lulu.png" alt="" aria-hidden="true">
    <div class="card plan-head">
      <div>
        <h2 style="font-size:calc(22px * var(--fs))">${esc(prog().title)}</h2>
        <p class="muted small">${esc(prog().subtitle)}</p>
      </div>
      <div class="plan-head-btns">
        <button type="button" class="btn btn-ghost" data-action="plan-import">匯入</button>
        <button type="button" class="btn btn-primary" data-action="plan-edit">編輯</button>
      </div>
    </div></div>
    ${days}
    ${total ? `<div class="section-title">每週各肌群組數（共 ${total} 組）</div><div class="card bars">${bars}</div>` : ''}
    ${notes}`;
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
        ${items}
        <div class="row" style="margin-top:6px">
          <button type="button" class="link-btn" data-action="item-add" data-d="${di}">＋ 加動作</button>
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
    ${p.days.length < DAY_COLORS ? '<button type="button" class="btn btn-ghost btn-block" data-action="day-add">＋ 新增一天</button>' : ''}
    <div class="section-title">課表說明</div>
    ${notes}
    <button type="button" class="btn btn-ghost btn-block" data-action="note-add">＋ 新增說明</button>
    <button type="button" class="btn btn-danger btn-block" data-action="plan-reset" style="margin-top:24px">還原成預設課表</button>
    <button type="button" class="btn btn-primary btn-block" data-action="plan-done" style="margin-top:10px">完成</button>`;
}

function exFormHtml(ex = {}) {
  const groups = GROUPS.map((g) => `<option${g === (ex.group || '其他') ? ' selected' : ''}>${g}</option>`).join('');
  return `
    <input class="inp" id="ef-name" value="${esc(ex.name || '')}" placeholder="動作名稱" maxlength="40">
    <div class="row" style="margin-top:8px">
      <input class="inp" id="ef-muscle" value="${esc(ex.muscle || '')}" placeholder="部位（選填）" maxlength="20" style="flex:1">
      <select class="inp" id="ef-group" style="flex:1" aria-label="肌群">${groups}</select>
    </div>
    <input class="inp" id="ef-note" value="${esc(ex.note || '')}" placeholder="備註（選填，例如 /2）" maxlength="20" style="margin-top:8px">
    <div class="row" style="margin-top:8px">
      <input class="inp" id="ef-w" type="number" inputmode="decimal" min="0" max="1000" step="any" value="${ex.w || ''}" placeholder="目前重量（選填，還沒練過時先填這個）" style="flex:1">
      <span class="small muted">${ex.unit || state.unit}</span>
    </div>`;
}

function readExForm() {
  const name = $('#ef-name').value.trim();
  if (!name) { $('#ef-name').focus(); toast('要填動作名稱'); return null; }
  const ex = { name, muscle: $('#ef-muscle').value.trim(), group: $('#ef-group').value };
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
    <div style="margin-top:12px">${exFormHtml(exById(id))}</div>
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

function resetProgram() {
  // 保留自己新增過的動作名稱，舊紀錄才不會變成「已刪除的動作」
  const fresh = structuredClone(DEFAULT_PROGRAM);
  fresh.exercises = { ...prog().exercises, ...fresh.exercises };
  state.program = fresh;
  saveState();
}

function settingsHtml() {
  return `
    <div class="section-title">備份與資料</div>
    <div class="card">
      <p class="small muted">${window.cloud && window.cloud.signedIn() ? '資料已存在雲端；備份檔是多一份保險。' : '沒登入時，紀錄只存在這支手機的瀏覽器，換手機前記得匯出。'}</p>
      <div class="btn-row">
        <button type="button" class="btn" data-action="export">匯出備份</button>
        <button type="button" class="btn" data-action="import">匯入備份</button>
      </div>
      <button type="button" class="btn btn-danger btn-block" data-action="wipe" style="margin-top:10px">清除所有紀錄</button>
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

// 「用自己的 AI 轉換」複製的指令：貼給 ChatGPT / Gemini，後面接上課表
const PLAN_PROMPT = `請把我貼在最後的健身課表轉成下面的 JSON 格式，只回 JSON，不要其他文字。
規則：
- exercises：每個動作一個。key 用英文小寫加連字號（例如 lat-pulldown）；name 動作名稱（照我的叫法）；muscle 主要肌肉；group 只能是 ${GROUPS.join('、')}；note 很短的備註，12 字內（例如 單邊、3-1-1 節奏），沒有就省略；unit 重量用磅填 "lb"，其他一律填 "kg"；w 這個動作目前用的重量（只填數字，寫了好幾個就填最重的），沒寫就省略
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
    : !aiReady ? 'AI 整理現在連不上，等一下再試。' : '';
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
    </div>`;
}

function showPlanPreview(raw) {
  const { program, kept } = adoptProgram(raw);
  planImportDraft = program;
  openModal(planPreviewHtml(program, kept));
  $('#modal').scrollTop = 0;
}

async function aiProgram(text) {
  const token = window.cloud && (await window.cloud.idToken());
  if (!token) throw Object.assign(new Error('login'), { status: 401 });
  let res;
  try {
    res = await fetch(`${AI_URL}/program`, {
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
  if (!aiReady) { say('AI 整理現在連不上，等一下再試，或用下面「用自己的 AI 轉換」'); return; }
  const btn = $('[data-action="plan-import-go"]');
  planImportBusy = true;
  btn.disabled = true; btn.textContent = '✨ AI 整理中…';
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
    const b = $('[data-action="plan-import-go"]');
    if (b) { b.disabled = false; b.textContent = '整理課表'; }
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

function applyPlanImport() {
  const p = planImportDraft;
  if (!p) return;
  // 舊動作留著：過去的紀錄才找得到名字
  state.program = { ...p, id: 'p' + Date.now().toString(36), exercises: { ...prog().exercises, ...p.exercises } };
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
  const goalsDiffer = !!(data.diet && data.diet.settings) && JSON.stringify(inDiet.settings) !== JSON.stringify(state.diet.settings);
  if (!added.length && !addedActs.length && !programDiffers && !newMeals.length && !newWeights.length && !goalsDiffer) { toast('沒有新的資料可以匯入'); return; }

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
  if (goalsDiffer) {
    const st = inDiet.settings;
    const lines = st.order.map((id) => `${st.types[id].name} ${st.types[id].kcal}`).join('、');
    if (await confirmDialog('也套用備份裡的飲食目標？', `${lines} kcal，還有每週哪天是什麼日子，會取代目前的設定。`, '套用')) {
      state.diet.settings = inDiet.settings;
      saveState();
    }
  }
  if (programDiffers && (await confirmDialog('也套用備份裡的課表？', `「${program.title}」會取代目前的課表。`, '套用'))) {
    program.exercises = { ...prog().exercises, ...program.exercises };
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
  if (!m.open) m.showModal();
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
  document.body.dataset.page = tab; // 可愛動物：標題旁邊換 Mimi / Lulu
  $$('.tabbar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tab);
    b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false');
  });
  updateSessionHead();
  if (tab === 'data') bindChart();
  if (tab === 'data' && dataView === 'diet') bindBarTips();
  hydratePhotos($('#view'));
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
    case 'an-weeks':
      anWeeks = +el.dataset.v === 12 ? 12 : 4;
      render();
      break;
    case 'start':
      startSession(el.dataset.day);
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
      if (rest) { rest.endsAt = Math.max(rest.endsAt, Date.now()) + 30000; rest.total += 30; rest.alerted = false; $('#rest').classList.remove('ended'); tickRest(); }
      break;
    case 'rest-skip':
      stopRest();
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
      progressGroup = exById(progressEx).group;
      render();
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
    case 'theme':
      setTheme(el.dataset.v);
      render();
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
      meView = el.dataset.v === 'plan' ? 'plan' : 'main';
      render();
      window.scrollTo(0, 0);
      break;
    case 'plan-import':
      openPlanImport();
      break;
    case 'plan-import-go':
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
    case 'ex-save': {
      const ex = readExForm();
      if (!ex) return;
      const old = prog().exercises[el.dataset.id];
      prog().exercises[el.dataset.id] = { ...ex, ...(old && old.unit ? { unit: old.unit } : {}) };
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
      if (!state.sessions.length && !state.diet.meals.length && !Object.keys(state.diet.weights).length) { toast('目前沒有紀錄'); return; }
      if (!(await confirmDialog('清除所有紀錄？', `會刪掉 ${state.sessions.length} 筆訓練、${state.diet.meals.length} 筆飲食和所有體重紀錄，無法復原。建議先匯出備份。`, '全部清除', true))) return;
      state.sessions = [];
      state.activities = [];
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
  saveState();
});

// 改了某一組的重量，後面還沒做的組數一起跟著改
document.addEventListener('change', (e) => {
  const input = e.target;
  if (input.id === 'rest-sec') { state.restSec = +input.value; saveState(); toast(`組間休息改為 ${restLabel(state.restSec)}`); return; }
  if (input.id === 'rest-notify') { setRestNotify(input); return; }
  if (input.id === 'feat-diet') {
    state.features.diet = input.checked;
    saveState();
    render();
    toast(input.checked ? '已開啟飲食紀錄' : '已關閉飲食紀錄，資料都還留著');
    return;
  }
  const f = input.dataset.field;
  if ((f !== 'w' && f !== 'dw') || !state.active) return;
  const row = input.closest('.set');
  const i = +row.dataset.i, s = +row.dataset.s, dk = +input.dataset.k;
  const sets = state.active.items[i].sets;
  const w = f === 'w' ? sets[s].w : sets[s].d && sets[s].d[dk] ? sets[s].d[dk].w : null;
  if (w == null) return;
  for (let k = s + 1; k < sets.length; k++) {
    if (sets[k].done) continue;
    if (f === 'w') sets[k].w = w;
    else if (sets[k].d && sets[k].d[dk]) sets[k].d[dk].w = w;
    else continue;
    const other = f === 'w' ? $(`.set[data-i="${i}"][data-s="${k}"] input[data-field="w"]`)
      : $(`.set-drop[data-i="${i}"][data-s="${k}"][data-k="${dk}"] input[data-field="dw"]`);
    if (other) other.value = fmtW(w);
  }
  saveState();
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

window.addEventListener('hashchange', () => setTab(location.hash.slice(1)));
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
    if ($('#modal').open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return; // 下次再試
    sessionStorage.setItem('fitapp.reloaded', m[1]);
    location.reload();
  } catch (e) { /* 沒網路就算了 */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
setInterval(checkUpdate, 10 * 60 * 1000);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
