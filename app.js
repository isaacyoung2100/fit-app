'use strict';

/* =========================================================
 * 狀態與儲存
 * 所有資料存在 localStorage（只存在這台裝置的這個瀏覽器）
 * ========================================================= */
const STORE_KEY = 'gymlog.v1';
const TARGET_MIN = 40;
const SESSIONS_PER_WEEK = PROGRAM.days.length;
const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];
const MOODS = ['😫', '😮‍💨', '🙂', '💪', '🔥'];
const KG_PER_LB = 0.45359237;

const DEFAULT_STATE = { version: 1, unit: 'kg', restSec: 90, sessions: [], active: null };

let state = loadState();
let tab = 'train';
let progressEx = null;
let progressMetric = 'top';
let rest = null;          // { endsAt, total, alerted }
let wakeLock = null;
let audioCtx = null;

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY));
    if (saved && saved.version === 1) return { ...DEFAULT_STATE, ...saved };
  } catch (e) { /* 壞掉的資料就從頭開始 */ }
  return structuredClone(DEFAULT_STATE);
}

function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    toast('儲存失敗，瀏覽器空間可能不足');
  }
}

/* =========================================================
 * 小工具
 * ========================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const dayById = (id) => PROGRAM.days.find((d) => d.id === id) || { id, name: id, focus: '', items: [] };
const exById = (id) => PROGRAM.exercises[id] || { name: id, muscle: '', group: '其他' };

function convert(w, from, to = state.unit) {
  if (w == null || from === to) return w;
  const v = from === 'kg' ? w / KG_PER_LB : w * KG_PER_LB;
  return Math.round(v * 2) / 2;
}
function fmtW(w) {
  if (w == null || Number.isNaN(w)) return '—';
  return String(Math.round(w * 100) / 100);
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
function sessionVolume(s, unit = state.unit) {
  let v = 0;
  for (const it of s.items) for (const set of it.sets) v += convert(set.w || 0, s.unit, unit) * set.r;
  return v;
}
function sessionSetCount(s) { return s.items.reduce((n, it) => n + it.sets.length, 0); }

// 某個動作最近一次的紀錄（不含正在練的這次）
function lastFor(exId) {
  for (let i = state.sessions.length - 1; i >= 0; i--) {
    const s = state.sessions[i];
    const it = s.items.find((x) => x.exId === exId && x.sets.length);
    if (it) return { session: s, sets: it.sets.map((x) => ({ w: convert(x.w, s.unit), r: x.r })) };
  }
  return null;
}

function bestWeight(exId, sessions = state.sessions) {
  let best = null;
  for (const s of sessions) {
    for (const it of s.items) {
      if (it.exId !== exId) continue;
      for (const set of it.sets) {
        const w = convert(set.w, s.unit);
        if (w != null && (best == null || w > best.w)) best = { w, r: set.r, t: s.startedAt };
      }
    }
  }
  return best;
}

function nextDayId() {
  const last = state.sessions[state.sessions.length - 1];
  if (!last) return PROGRAM.days[0].id;
  const i = PROGRAM.days.findIndex((d) => d.id === last.dayId);
  return PROGRAM.days[(i + 1) % PROGRAM.days.length].id;
}

function thisWeekSessions() {
  const start = startOfWeek(Date.now()).getTime();
  return state.sessions.filter((s) => s.startedAt >= start);
}

/* =========================================================
 * 訓練流程
 * ========================================================= */
function startSession(dayId) {
  const day = dayById(dayId);
  state.active = {
    id: uid(),
    dayId,
    programId: PROGRAM.id,
    unit: state.unit,
    startedAt: Date.now(),
    note: '',
    items: day.items.map(([exId, n, reps]) => {
      const last = lastFor(exId);
      const sets = Array.from({ length: n }, (_, i) => ({
        w: last ? last.sets[Math.min(i, last.sets.length - 1)].w : null,
        r: reps,
        done: false,
      }));
      return { exId, target: reps, planned: n, sets };
    }),
  };
  saveState();
  requestWakeLock();
  render();
  window.scrollTo(0, 0);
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
  // 忘記按完成的話，以最後一組時間 + 2 分鐘當結束時間
  const endedAt = Date.now() - lastDone > 30 * 60000 ? lastDone + 2 * 60000 : Date.now();

  const session = {
    id: a.id,
    dayId: a.dayId,
    programId: a.programId,
    unit: a.unit,
    startedAt: a.startedAt,
    endedAt,
    note: a.note.trim(),
    mood: null,
    items: a.items
      .map((it) => ({ exId: it.exId, target: it.target, sets: it.sets.filter((s) => s.done).map((s) => ({ w: s.w, r: s.r })) }))
      .filter((it) => it.sets.length),
  };

  const prs = [];
  for (const it of session.items) {
    const before = bestWeight(it.exId);
    const now = bestWeight(it.exId, [session]);
    if (before && now && now.w > before.w) prs.push({ exId: it.exId, w: now.w, prev: before.w });
  }

  state.sessions.push(session);
  state.active = null;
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

function toggleSet(i, s, rowEl) {
  const a = state.active;
  const set = a.items[i].sets[s];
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
    set.done = true;
    set.doneAt = Date.now();
    ensureAudio();
    const { done, planned } = activeCounts();
    if (done >= planned && a.items.every((it) => it.sets.every((x) => x.done))) {
      stopRest();
      toast('全部完成！記得按「完成訓練」🎉');
    } else {
      startRest(state.restSec);
    }
    if (navigator.vibrate) navigator.vibrate(30);
  }
  saveState();
  const card = $(`.ex-card[data-i="${i}"]`);
  card.outerHTML = exCardHtml(a.items[i], i);
  updateSessionHead();
}

/* ---------- 休息計時 ---------- */
function startRest(sec) {
  rest = { endsAt: Date.now() + sec * 1000, total: sec, alerted: false };
  $('#rest').hidden = false;
  $('#rest').classList.remove('ended');
  document.body.classList.add('has-rest');
  tickRest();
}
function stopRest() {
  rest = null;
  $('#rest').hidden = true;
  document.body.classList.remove('has-rest');
}
function tickRest() {
  if (!rest) return;
  const left = (rest.endsAt - Date.now()) / 1000;
  const el = $('#rest');
  if (left <= 0) {
    if (!rest.alerted) {
      rest.alerted = true;
      el.classList.add('ended');
      $('.rest-label', el).textContent = '休息結束，下一組！';
      $('#rest-time').textContent = '0:00';
      $('#rest-fill').style.width = '0%';
      beep();
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    }
    if (left < -5) stopRest();
    return;
  }
  $('.rest-label', el).textContent = '組間休息';
  $('#rest-time').textContent = clock(Math.ceil(left));
  $('#rest-fill').style.width = `${Math.min(100, (left / rest.total) * 100)}%`;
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
  [0, 0.22].forEach((offset) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t0 + offset);
    gain.gain.exponentialRampToValueAtTime(0.3, t0 + offset + 0.02);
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
  if (document.visibilityState === 'visible' && state.active) requestWakeLock();
});

/* =========================================================
 * 畫面：訓練
 * ========================================================= */
function renderTrain() {
  return state.active ? sessionHtml() : pickerHtml();
}

function pickerHtml() {
  const week = thisWeekSessions();
  const suggested = nextDayId();
  const dots = Array.from({ length: SESSIONS_PER_WEEK }, (_, i) => `<span class="week-dot${i < week.length ? ' on' : ''}"></span>`).join('');

  const cards = PROGRAM.days.map((d) => {
    const lastS = [...state.sessions].reverse().find((s) => s.dayId === d.id);
    const total = d.items.reduce((n, [, sets]) => n + sets, 0);
    return `
      <button type="button" class="card day-card day-${d.id}${d.id === suggested ? ' suggested' : ''}" data-action="start" data-day="${d.id}">
        ${d.id === suggested ? '<span class="badge">今天練這個</span>' : ''}
        <span class="day-name">${esc(d.name)}</span><span class="day-focus">${esc(d.focus)} · ${total} 組</span>
        <ul>${d.items.map(([id, n, r]) => `<li><span>${esc(exById(id).name)}</span><span class="num">${n} × ${r}</span></li>`).join('')}</ul>
        <div class="last">${lastS ? `上次：${md(lastS.startedAt)}（${daysAgo(lastS.startedAt)}）` : '還沒練過'}</div>
      </button>`;
  }).join('');

  return `
    <div class="card row">
      <div>
        <div class="small muted">本週進度</div>
        <div><b class="num" style="font-size:20px">${week.length}</b> <span class="muted">/ ${SESSIONS_PER_WEEK} 次</span></div>
      </div>
      <div class="spacer"></div>
      <div class="week-strip" aria-hidden="true">${dots}</div>
    </div>
    <div class="section-title">選擇今天的課表</div>
    ${cards}
    <p class="small muted" style="text-align:center;margin-top:8px">點卡片開始 · 重量自動帶入上次</p>`;
}

function sessionHtml() {
  const a = state.active;
  const d = dayById(a.dayId);
  return `
    <div class="card day-${d.id}">
      <div class="session-head">
        <div>
          <span class="chip">${esc(d.name)}</span>
          <div class="small muted" style="margin-top:6px">${esc(d.focus)}</div>
        </div>
        <div class="spacer"></div>
        <div style="text-align:right">
          <div class="big" id="elapsed">0:00</div>
          <div class="small muted">目標 ${TARGET_MIN} 分鐘內</div>
        </div>
      </div>
      <div class="row small" style="margin-top:12px"><span class="muted">完成組數</span><span class="spacer"></span><b class="num" id="sets-count"></b></div>
      <div class="progress" id="sets-bar"><div></div></div>
    </div>

    ${a.items.map((it, i) => exCardHtml(it, i)).join('')}

    <div class="card">
      <label for="note" class="small muted">筆記</label>
      <textarea id="note" placeholder="座椅格數、身體狀況…">${esc(a.note)}</textarea>
    </div>
    <button type="button" class="btn btn-primary btn-block" data-action="finish" style="margin-top:4px">完成訓練</button>
    <button type="button" class="btn btn-danger btn-block" data-action="discard" style="margin-top:10px">放棄這次</button>`;
}

function exCardHtml(it, i) {
  const ex = exById(it.exId);
  const unit = state.active.unit;
  const last = lastFor(it.exId);
  const doneCount = it.sets.filter((s) => s.done).length;
  const allDone = doneCount >= it.planned;

  let lastLine = '<div class="ex-last">第一次做，先用輕重量找感覺</div>';
  let hint = '';
  if (last) {
    const sets = last.sets.map((s) => `${fmtW(convert(s.w, state.unit, unit))}×${s.r}`).join('、');
    lastLine = `<div class="ex-last">上次（${md(last.session.startedAt)}）：<span class="num">${sets}</span> ${unit}</div>`;
    const hitAll = last.sets.length >= Math.min(it.planned, 2) && last.sets.every((s) => s.r >= it.target);
    hint = hitAll
      ? '<div class="hint hint-up">上次全組達標 → 這次試著加重 💪</div>'
      : '<div class="hint hint-keep">上次有組沒做滿 → 先維持重量</div>';
  }

  const rows = it.sets.map((s, si) => `
    <div class="set${s.done ? ' is-done' : ''}${si >= it.planned ? ' extra' : ''}" data-i="${i}" data-s="${si}">
      <span class="set-no">${si + 1}</span>
      <div class="field"><input data-field="w" type="text" inputmode="decimal" autocomplete="off" aria-label="第 ${si + 1} 組重量" placeholder="重量" value="${s.w == null ? '' : fmtW(s.w)}"><span class="unit">${unit}</span></div>
      <span class="times">×</span>
      <div class="field"><input data-field="r" type="text" inputmode="numeric" autocomplete="off" aria-label="第 ${si + 1} 組次數" value="${s.r ?? ''}"><span class="unit">下</span></div>
      <button type="button" class="tick" data-action="tick" aria-label="${s.done ? '取消完成' : '完成這組'}">✓</button>
    </div>`).join('');

  return `
    <div class="card ex-card${allDone ? ' done' : ''}" data-i="${i}">
      <div class="ex-title">
        <h3>${esc(ex.name)}</h3>
        ${ex.note ? `<span class="small muted">${esc(ex.note)}</span>` : ''}
        <span class="ex-target">${it.planned} 組 × ${it.target}</span>
        ${allDone ? '<span class="ex-check">✓ 完成</span>' : `<span class="ex-check" style="color:var(--ink-3)">${doneCount}/${it.planned}</span>`}
      </div>
      ${lastLine}
      ${hint}
      <div class="sets">${rows}</div>
      <button type="button" class="link-btn small" data-action="add-set" data-i="${i}" style="margin-top:6px">＋ 加一組</button>
    </div>`;
}

function updateSessionHead() {
  if (!state.active) return;
  const { done, planned } = activeCounts();
  const count = $('#sets-count');
  if (count) count.textContent = `${done} / ${planned} 組`;
  const bar = $('#sets-bar > div');
  if (bar) bar.style.width = `${Math.min(100, (done / planned) * 100)}%`;
}

function tickClock() {
  if (state.active) {
    const sec = (Date.now() - state.active.startedAt) / 1000;
    const el = $('#elapsed');
    if (el) {
      el.textContent = clock(sec);
      el.style.color = sec > TARGET_MIN * 60 ? 'var(--warn)' : '';
    }
    $('#topbar-sub').textContent = `訓練中 ${clock(sec)}`;
  } else {
    $('#topbar-sub').textContent = '';
  }
  tickRest();
}

function showSummary(session, prs) {
  const d = dayById(session.dayId);
  const prHtml = prs.length
    ? `<div class="pr-banner">🏆 新紀錄！<br>${prs.map((p) => `<b>${esc(exById(p.exId).name)}</b> ${fmtW(p.prev)} → ${fmtW(p.w)} ${state.unit}`).join('<br>')}</div>`
    : '';
  openModal(`
    <h2>練完了！🎉</h2>
    <p class="muted">${esc(d.name)} · ${md(session.startedAt)} 週${WEEKDAY[new Date(session.startedAt).getDay()]}</p>
    <div class="summary-grid">
      <div><div class="v">${minutes(session.endedAt - session.startedAt)}</div><div class="k">分鐘</div></div>
      <div><div class="v">${sessionSetCount(session)}</div><div class="k">組</div></div>
      <div><div class="v">${fmtVolume(sessionVolume(session))}</div><div class="k">訓練量 ${state.unit}</div></div>
    </div>
    ${prHtml}
    <p class="small muted" style="margin-top:16px">今天感覺如何？</p>
    <div class="mood">${MOODS.map((m, i) => `<button type="button" data-action="mood" data-id="${session.id}" data-v="${i}">${m}</button>`).join('')}</div>
    <div class="btn-row"><button type="button" class="btn btn-primary" data-action="close-modal">好</button></div>`);
}

/* =========================================================
 * 畫面：紀錄
 * ========================================================= */
function renderHistory() {
  const sessions = state.sessions;
  if (!sessions.length) {
    return `<div class="empty"><b>還沒有紀錄</b>練完第一次之後，紀錄會出現在這裡</div>`;
  }
  const totalSets = sessions.reduce((n, s) => n + sessionSetCount(s), 0);
  const list = [...sessions].reverse().map(sessionDetailHtml).join('');

  return `
    <div class="stats">
      <div class="stat"><div class="v">${thisWeekSessions().length}<span class="muted" style="font-size:14px"> / ${SESSIONS_PER_WEEK}</span></div><div class="k">本週次數</div></div>
      <div class="stat"><div class="v">${sessions.length}</div><div class="k">累計次數</div></div>
      <div class="stat"><div class="v">${totalSets}</div><div class="k">累計組數</div></div>
    </div>
    <div class="section-title">最近 12 週</div>
    <div class="card">${heatHtml()}</div>
    <div class="section-title">每次紀錄</div>
    ${list}`;
}

function heatHtml() {
  const byDate = new Map();
  for (const s of state.sessions) if (!byDate.has(ymd(s.startedAt))) byDate.set(ymd(s.startedAt), s);
  const start = startOfWeek(Date.now());
  start.setDate(start.getDate() - 7 * 11);
  const today = ymd(Date.now());
  const cells = [];
  for (let i = 0; i < 84; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const key = ymd(d);
    const s = byDate.get(key);
    const future = d > new Date();
    const cls = [s ? `on day-${s.dayId}` : '', future ? 'future' : '', key === today ? 'today' : ''].join(' ');
    const label = `${d.getMonth() + 1}/${d.getDate()}${s ? ' ' + dayById(s.dayId).name : ''}`;
    cells.push(`<i class="${cls}" title="${esc(label)}"></i>`);
  }
  const legend = PROGRAM.days.map((d) => `<span class="day-${d.id}">${esc(d.name)}</span>`).join('');
  return `<div class="heat" role="img" aria-label="最近 12 週訓練日曆">${cells.join('')}</div><div class="heat-legend">${legend}</div>`;
}

function sessionDetailHtml(s) {
  const d = dayById(s.dayId);
  const dt = new Date(s.startedAt);
  const exRows = s.items.map((it) => {
    const sets = it.sets.map((x) => `${fmtW(convert(x.w, s.unit))}×${x.r}`).join('、');
    return `<div class="s-ex"><b>${esc(exById(it.exId).name)}</b><span>${sets}</span></div>`;
  }).join('');
  return `
    <details class="card session day-${d.id}">
      <summary>
        <div class="s-date">${md(s.startedAt)}<small>週${WEEKDAY[dt.getDay()]}</small></div>
        <span class="chip">${esc(d.name)}</span>
        ${s.mood != null ? `<span aria-label="心情">${MOODS[s.mood]}</span>` : ''}
        <div class="s-meta">${minutes(s.endedAt - s.startedAt)} 分<br>${sessionSetCount(s)} 組</div>
      </summary>
      <div class="s-body">
        ${exRows}
        ${s.note ? `<div class="s-note">${esc(s.note)}</div>` : ''}
        <div class="row small muted" style="margin-top:8px">
          <span>訓練量 ${fmtVolume(sessionVolume(s))} ${state.unit}</span>
          <span class="spacer"></span>
          <button type="button" class="link-btn" style="color:#c0392b" data-action="delete-session" data-id="${s.id}">刪除</button>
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
    const sets = it.sets.map((x) => ({ w: convert(x.w, s.unit) ?? 0, r: x.r }));
    const top = sets.reduce((a, b) => (b.w > a.w || (b.w === a.w && b.r > a.r) ? b : a));
    const vol = sets.reduce((n, x) => n + x.w * x.r, 0);
    pts.push({ t: s.startedAt, top, vol, sets });
  }
  return pts;
}

function renderProgress() {
  const ids = Object.keys(PROGRAM.exercises);
  if (!progressEx) progressEx = ids.find((id) => progressPoints(id).length) || ids[0];
  const pts = progressPoints(progressEx);
  const unit = state.unit;
  const best = bestWeight(progressEx);

  const chips = ids.map((id) => `<button type="button" class="pick${id === progressEx ? ' active' : ''}" data-action="pick-ex" data-id="${id}">${esc(exById(id).name)}</button>`).join('');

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
    const recent = [...pts].reverse().slice(0, 8).map((p) => `
      <div class="pr-row"><span>${md(p.t)}</span><span class="muted">${p.sets.map((x) => `${fmtW(x.w)}×${x.r}`).join('、')}</span></div>`).join('');

    body = `
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <div>
            <div class="small muted">${progressMetric === 'top' ? `每次最重的一組（${unit}）` : `每次總訓練量（重量 × 次數，${unit}）`}</div>
          </div>
          <span class="spacer"></span>
          <div class="seg">
            <button type="button" class="${progressMetric === 'top' ? 'active' : ''}" data-action="metric" data-v="top">重量</button>
            <button type="button" class="${progressMetric === 'vol' ? 'active' : ''}" data-action="metric" data-v="vol">訓練量</button>
          </div>
        </div>
        ${lineChartHtml(series)}
      </div>
      <div class="stats" style="grid-template-columns:1fr 1fr">
        <div class="stat"><div class="v">${best ? fmtW(best.w) : '—'}<span class="muted" style="font-size:14px"> ${unit}</span></div><div class="k">最重紀錄${best ? `（${md(best.t)}，${best.r} 下）` : ''}</div></div>
        <div class="stat"><div class="v">${pts.length}</div><div class="k">練過次數</div></div>
      </div>
      <div class="section-title">最近紀錄</div>
      <div class="card pr-list">${recent}</div>`;
  }

  return `<div class="chips">${chips}</div>${body}`;
}

// 單一序列折線圖：一條 2px 線、圓點、十字準線 + 提示框，最新一點直接標數字
function lineChartHtml(series) {
  const W = 340, H = 190, L = 34, R = 18, T = 18, B = 24;
  const vals = series.map((p) => p.v);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= Math.max(1, lo * 0.1); hi += Math.max(1, hi * 0.1); }
  const step = niceStep((hi - lo) / 3);
  const yMin = Math.max(0, Math.floor(lo / step) * step);
  const yMax = Math.ceil(hi / step) * step;
  const t0 = series[0].t, t1 = series[series.length - 1].t;
  const x = (t) => (t1 === t0 ? (L + W - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = (v) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);

  const grid = [];
  for (let v = yMin; v <= yMax + step / 2; v += step) {
    grid.push(`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`);
    grid.push(`<text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmtVolume(v)}</text>`);
  }
  const pts = series.map((p) => [x(p.t), y(p.v)]);
  const path = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
  const area = series.length > 1 ? `<path class="area" d="${path}L${pts[pts.length - 1][0]},${H - B}L${pts[0][0]},${H - B}Z"/>` : '';
  const last = pts[pts.length - 1];
  const xLabels = t1 === t0
    ? `<text x="${x(t0)}" y="${H - 6}" text-anchor="middle">${md(t0)}</text>`
    : `<text x="${L}" y="${H - 6}" text-anchor="start">${md(t0)}</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${md(t1)}</text>`;

  lineChartHtml.data = { series, pts, W, H };
  return `
    <div class="chart-wrap" id="chart-wrap">
      <svg class="chart" id="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="進步曲線">
        <g class="grid">${grid.filter((g) => g.startsWith('<line')).join('')}</g>
        <g class="axis">${grid.filter((g) => g.startsWith('<text')).join('')}${xLabels}</g>
        ${area}
        <path class="series" d="${path}"/>
        ${pts.map(([px, py]) => `<circle class="dot" cx="${px}" cy="${py}" r="4"/>`).join('')}
        <text class="label" x="${last[0]}" y="${last[1] - 10}" text-anchor="end">${esc(series[series.length - 1].label)}</text>
        <line class="cross" id="cross" y1="${T}" y2="${H - B}" visibility="hidden"/>
        <circle class="dot" id="hover-dot" r="6" visibility="hidden"/>
      </svg>
      <div class="tip" id="tip" hidden></div>
    </div>`;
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
function renderPlan() {
  const groups = {};
  for (const d of PROGRAM.days) for (const [id, n] of d.items) {
    const g = exById(id).group;
    groups[g] = (groups[g] || 0) + n;
  }
  const sorted = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  const max = sorted[0][1];
  const total = sorted.reduce((n, [, v]) => n + v, 0);
  const bars = sorted.map(([g, v]) => `
    <div class="bar-row"><span>${esc(g)}</span><div class="bar-track"><div class="bar" style="width:${(v / max) * 100}%"></div></div><span class="v">${v}</span></div>`).join('');

  const days = PROGRAM.days.map((d) => `
    <div class="card day-${d.id}" style="border-left:6px solid var(--day)">
      <div class="row"><span class="chip">${esc(d.name)}</span><span class="small muted">${esc(d.focus)}</span><span class="spacer"></span><span class="small muted num">${d.items.reduce((n, [, s]) => n + s, 0)} 組</span></div>
      <div style="margin-top:6px">${d.items.map(([id, n, r]) => {
        const ex = exById(id);
        return `<div class="plan-ex"><span>${esc(ex.name)}${ex.note ? ` <span class="m">${esc(ex.note)}</span>` : ''}</span><span class="m">${esc(ex.muscle)}</span><span class="sr">${n} 組 × ${r}</span></div>`;
      }).join('')}</div>
    </div>`).join('');

  const notes = PROGRAM.notes.map((n) => `<div class="card note"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p></div>`).join('');
  const restOpts = [60, 75, 90, 120, 150, 180].map((s) => `<option value="${s}"${s === state.restSec ? ' selected' : ''}>${s} 秒</option>`).join('');

  return `
    <div class="card">
      <div class="small muted">課表 ${esc(PROGRAM.id)}</div>
      <h2 style="font-size:22px">${esc(PROGRAM.title)}</h2>
      <p class="muted">${esc(PROGRAM.subtitle)}</p>
    </div>
    ${days}
    <div class="section-title">每週各肌群組數（共 ${total} 組）</div>
    <div class="card bars">${bars}</div>
    ${notes}

    <div class="section-title">設定</div>
    <div class="card">
      <div class="setting">
        <label>重量單位</label>
        <div class="seg">
          <button type="button" class="${state.unit === 'kg' ? 'active' : ''}" data-action="unit" data-v="kg">kg</button>
          <button type="button" class="${state.unit === 'lb' ? 'active' : ''}" data-action="unit" data-v="lb">lb</button>
        </div>
      </div>
      <div class="setting">
        <label for="rest-sec">組間休息</label>
        <select id="rest-sec" class="btn btn-ghost" style="min-height:36px;padding:6px 10px">${restOpts}</select>
      </div>
    </div>

    <div class="section-title">備份</div>
    <div class="card">
      <p class="small muted">資料只存在這支手機的瀏覽器，換手機前記得匯出。</p>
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
  a.download = `健身日誌備份_${ymd(Date.now()).replaceAll('-', '')}.json`;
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
      target: num(it.target) || 10,
      sets: it.sets.filter((x) => x && num(x.r)).map((x) => ({ w: num(x.w), r: Math.round(x.r) })),
    }))
    .filter((it) => it.sets.length);
  return {
    id: s.id,
    dayId: s.dayId,
    programId: safeId(s.programId) || PROGRAM.id,
    unit: s.unit === 'lb' ? 'lb' : 'kg',
    startedAt: s.startedAt,
    endedAt: num(s.endedAt) && s.endedAt >= s.startedAt ? s.endedAt : s.startedAt,
    note: typeof s.note === 'string' ? s.note.slice(0, 2000) : '',
    mood: Number.isInteger(s.mood) && s.mood >= 0 && s.mood < MOODS.length ? s.mood : null,
    items,
  };
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || data.version !== 1 || !Array.isArray(data.sessions)) throw new Error('format');
    const known = new Set(state.sessions.map((s) => s.id));
    const added = data.sessions.map(cleanSession).filter((s) => s && !known.has(s.id));
    if (!added.length) { toast('沒有新的紀錄可以匯入'); return; }
    const ok = await confirmDialog('匯入備份', `會新增 ${added.length} 筆紀錄（已存在的不會重複）。`, '匯入');
    if (!ok) return;
    state.sessions = [...state.sessions, ...added].sort((a, b) => a.startedAt - b.startedAt);
    saveState();
    render();
    toast(`已匯入 ${added.length} 筆紀錄`);
  } catch (e) {
    toast('這不是健身日誌的備份檔');
  }
}

/* =========================================================
 * 對話框
 * ========================================================= */
function openModal(html) {
  const m = $('#modal');
  m.innerHTML = html;
  if (!m.open) m.showModal();
}
function closeModal() { $('#modal').close(); }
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
    const onClose = () => done(false);
    m.addEventListener('click', onClick);
    m.addEventListener('close', onClose);
  });
}

/* =========================================================
 * 主畫面切換與事件
 * ========================================================= */
const TABS = {
  train: { title: '訓練', render: renderTrain },
  history: { title: '紀錄', render: renderHistory },
  progress: { title: '進度', render: renderProgress },
  plan: { title: '課表', render: renderPlan },
};

function render() {
  $('#title').textContent = tab === 'train' ? '健身日誌' : TABS[tab].title;
  $('#view').innerHTML = TABS[tab].render();
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  if (tab === 'train' && state.active) updateSessionHead();
  if (tab === 'progress') bindChart();
  tickClock();
}

function setTab(next) {
  if (!TABS[next]) next = 'train';
  tab = next;
  if (location.hash.slice(1) !== next) history.replaceState(null, '', `#${next}`);
  render();
  window.scrollTo(0, 0);
}

document.addEventListener('click', async (e) => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { setTab(tabBtn.dataset.tab); return; }

  const el = e.target.closest('[data-action]');
  if (!el) return;
  const act = el.dataset.action;

  switch (act) {
    case 'start':
      startSession(el.dataset.day);
      break;
    case 'tick': {
      const row = el.closest('.set');
      toggleSet(+row.dataset.i, +row.dataset.s, row);
      break;
    }
    case 'add-set': {
      const i = +el.dataset.i;
      const it = state.active.items[i];
      const prev = it.sets[it.sets.length - 1];
      it.sets.push({ w: prev ? prev.w : null, r: prev ? prev.r : it.target, done: false });
      saveState();
      $(`.ex-card[data-i="${i}"]`).outerHTML = exCardHtml(it, i);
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
    case 'delete-session': {
      if (!(await confirmDialog('刪除這筆紀錄？', '刪除後無法復原。', '刪除', true))) return;
      state.sessions = state.sessions.filter((s) => s.id !== el.dataset.id);
      saveState();
      render();
      toast('已刪除');
      break;
    }
    case 'pick-ex':
      progressEx = el.dataset.id;
      render();
      break;
    case 'metric':
      progressMetric = el.dataset.v;
      render();
      break;
    case 'unit':
      state.unit = el.dataset.v;
      saveState();
      render();
      break;
    case 'export':
      exportData();
      break;
    case 'import':
      $('#import-file').click();
      break;
    case 'wipe':
      if (!state.sessions.length) { toast('目前沒有紀錄'); return; }
      if (!(await confirmDialog('清除所有紀錄？', `會刪掉全部 ${state.sessions.length} 筆紀錄，無法復原。建議先匯出備份。`, '全部清除', true))) return;
      state.sessions = [];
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
  if (!input.dataset.field || !state.active) return;
  const row = input.closest('.set');
  const set = state.active.items[+row.dataset.i].sets[+row.dataset.s];
  const v = parseNum(input.value);
  if (input.dataset.field === 'w') set.w = v;
  else set.r = v == null ? null : Math.round(v);
  saveState();
});

// 改了某一組的重量，後面還沒做的組數一起跟著改
document.addEventListener('change', (e) => {
  const input = e.target;
  if (input.id === 'rest-sec') { state.restSec = +input.value; saveState(); toast(`組間休息改為 ${input.value} 秒`); return; }
  if (input.dataset.field !== 'w' || !state.active) return;
  const row = input.closest('.set');
  const i = +row.dataset.i, s = +row.dataset.s;
  const sets = state.active.items[i].sets;
  const w = sets[s].w;
  if (w == null) return;
  for (let k = s + 1; k < sets.length; k++) {
    if (sets[k].done) continue;
    sets[k].w = w;
    const other = $(`.set[data-i="${i}"][data-s="${k}"] input[data-field="w"]`);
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

window.addEventListener('hashchange', () => setTab(location.hash.slice(1)));

/* ---------- 啟動 ---------- */
setInterval(tickClock, 500);
if (state.active) requestWakeLock();
setTab(location.hash.slice(1) || 'train');
