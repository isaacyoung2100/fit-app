/* =========================================================
 * 分享訓練成果（畫成一張圖，傳 LINE）＋ 好友
 * - 分享圖沿用 diet.js 的畫圖工具和 openShare / shareGo
 * - 好友的雲端讀寫在 cloud.js（window.cloud.social），這裡只有整理資料和畫面
 * ========================================================= */

/* ---------- 一段期間練了什麼 ---------- */
const SHARE_PERIODS = [['today', L('今天', 'Today')], ['yesterday', L('昨天', 'Yesterday')], ['week', L('本週', 'This week')], ['month', L('本月', 'This month')]];
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d; };
const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };

// period：today / yesterday / week / month，或某一天 'd:2026-12-01'
function periodRange(period, now = Date.now()) {
  const day0 = dayStart(now);
  if (period === 'week') { const from = startOfWeek(now); return { kind: 'week', from, to: addDays(from, 7) }; }
  if (period === 'month') return { kind: 'month', from: new Date(day0.getFullYear(), day0.getMonth(), 1), to: new Date(day0.getFullYear(), day0.getMonth() + 1, 1) };
  const from = period === 'yesterday' ? addDays(day0, -1) : period.startsWith('d:') ? dayStart(dateFromKey(period.slice(2))) : day0;
  return { kind: 'day', from, to: addDays(from, 1) };
}

// 這些訓練裡破了紀錄的動作：跟 from 以前的最重比（以前沒練過的不算）
function periodPrs(sessions, from) {
  const before = state.sessions.filter((s) => s.startedAt < from);
  const ids = [...new Set(sessions.flatMap((s) => s.items.map((it) => it.exId)))];
  return ids.map((id) => ({ id, old: bestWeight(id, before), now: bestWeight(id, sessions) }))
    .filter((x) => x.old && x.now && x.now.w > x.old.w)
    .map((x) => ({ id: x.id, prev: x.old.w, w: x.now.w }));
}

function periodStats(period) {
  const R = periodRange(period);
  const a = R.from.getTime(), b = R.to.getTime();
  const sessions = state.sessions.filter((s) => s.startedAt >= a && s.startedAt < b && s.items.length);
  const acts = (state.activities || []).filter((x) => x.date >= ymd(a) && x.date < ymd(b));
  const unit = sessions.filter((s) => volUnit(s) === 'lb').length * 2 > sessions.length ? 'lb' : 'kg';
  const groups = {};
  for (const s of sessions) for (const it of s.items) { const g = exById(it.exId).group; groups[g] = (groups[g] || 0) + it.sets.length; }
  return {
    ...R, sessions, acts, unit,
    min: sessions.reduce((n, s) => n + minutes(s.endedAt - s.startedAt), 0),
    sets: sessions.reduce((n, s) => n + sessionSetCount(s), 0),
    vol: sessions.reduce((n, s) => n + sessionVolume(s, unit, false), 0), // 分享圖用的，不含體重
    groups: Object.entries(groups).sort((x, y) => y[1] - x[1]),
    prs: periodPrs(sessions, a),
    changes: dayChanges(sessions),
  };
}
// 這些訓練裡每個動作跟上一次比（同一個動作只算一次）
function dayChanges(sessions) {
  const seen = new Set(), out = [];
  for (const s of sessions) for (const it of s.items) {
    if (seen.has(it.exId)) continue;
    const c = exChange(s, it.exId);
    if (c) { seen.add(it.exId); out.push(c); }
  }
  return out;
}
let shareAll = false; // 今天的分享圖：false 只放進步的、true 每個動作每一組

const mdWeek = (t) => `${L(`${md(t)} 週${WEEKDAY[new Date(t).getDay()]}`, `${md(t)} ${WEEKDAY[new Date(t).getDay()]}`)}`;
function periodTitle(S) {
  if (S.kind === 'week') return `${md(S.from)} – ${md(addDays(S.to, -1))}`;
  if (S.kind === 'month') return `${L(`${S.from.getFullYear()} 年 ${S.from.getMonth() + 1} 月`, `${MONTHS_EN[S.from.getMonth()]} ${S.from.getFullYear()}`)}`;
  return mdWeek(S.from);
}

/* ---------- 畫圖 ---------- */
const dayColor = (c) => cssVar(c == null ? '--dc-none' : `--dc-${c}`);

// 高度不固定：先在夠高的畫布上畫完，再裁成剛好的高度
async function trainCard(S) {
  const W = 1080, P = 48, IN = 96, IW = W - IN * 2;
  const c = document.createElement('canvas');
  const rowsH = S.kind === 'day' ? S.sessions.reduce((n, s) => n + 160 + s.items.length * 190, 0) : 0;
  c.width = W;
  c.height = Math.min(8000, 2200 + rowsH + S.prs.length * 60 + S.acts.length * 80);
  const ctx = c.getContext('2d');
  const font = (w, px) => { ctx.font = `${w} ${px}px ${SHARE_FONT}`; };
  const text = (t, x, y, color, w, px, align = 'left') => { font(w, px); ctx.fillStyle = cssVar(color); ctx.textAlign = align; ctx.fillText(t, x, y); ctx.textAlign = 'left'; };
  const box = (x, y, w, h, r, color) => { ctx.fillStyle = color; rrect(ctx, x, y, w, h, Math.min(r, w / 2, h / 2)); ctx.fill(); };
  const line = (y) => { ctx.strokeStyle = cssVar('--line'); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(IN, y); ctx.lineTo(W - IN, y); ctx.stroke(); };
  // 太長就換行（一組一組切），回傳下一行的 y
  const wrap = (parts, sep, x, y, max, color, w, px, lh) => {
    font(w, px);
    let cur = '';
    const lines = [];
    for (const p of parts) {
      const next = cur ? cur + sep + p : p;
      if (cur && ctx.measureText(next).width > max) { lines.push(cur); cur = p; } else cur = next;
    }
    if (cur) lines.push(cur);
    for (const l of lines) { text(fitText(ctx, l, max), x, y, color, w, px); y += lh; }
    return y;
  };

  ctx.fillStyle = cssVar('--bg'); ctx.fillRect(0, 0, W, c.height);
  box(P, P, W - P * 2, c.height, 48, cssVar('--surface'));

  // 標題
  let y = P + 92;
  text(S.kind === 'day' ? L('訓練成果', 'Workout results') : S.kind === 'week' ? L('這週的訓練成果', 'This week\'s workouts') : L('這個月的訓練成果', 'This month\'s workouts'), IN, y, '--ink-3', 700, 34);
  y += 84;
  text(periodTitle(S), IN, y, '--ink', 800, 68);
  if (document.documentElement.dataset.theme === 'cute') {
    const pets = await Promise.all(['mascots/lulu-avatar.png', 'mascots/mimi-avatar.png'].map((src) => new Promise((ok) => {
      const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src;
    })));
    pets.forEach((i, k) => { if (i) ctx.drawImage(i, W - IN - 260 + k * 134, P + 48, 126, 126); });
  }
  y += 48;

  // 四格數字
  const acts = S.acts.reduce((n, x) => n + x.min, 0);
  const tiles = S.sessions.length ? [
    S.kind === 'day' ? [String(S.sessions.reduce((n, s) => n + s.items.length, 0)), L('動作', 'exercises')] : [String(S.sessions.length + S.acts.filter((a) => a.dayId && a.programId === prog().id).length), S.kind === 'week' ? `${L(`次（目標 ${perWeek()}）`, `workouts (goal ${perWeek()})`)}` : L('次', 'workouts')],
    [String(S.sets), L('組', 'sets')],
    [S.min >= 600 ? fmtW(Math.round(S.min / 6) / 10) : String(S.min), S.min >= 600 ? L('小時', 'hours') : L('分鐘', 'min')],
    [fmtVolume(S.vol), `${L(`訓練量 ${S.unit}`, `Volume ${S.unit}`)}`],
  ] : [[String(S.acts.length), L('次運動', 'activities')], [String(acts), L('分鐘', 'min')]];
  const gap = 20, tw = (IW - gap) / 2, th = 168;
  tiles.forEach(([v, k], i) => {
    const tx = IN + (i % 2) * (tw + gap), ty = y + Math.floor(i / 2) * (th + gap);
    box(tx, ty, tw, th, 30, cssVar('--surface-2'));
    text(v, tx + 32, ty + 92, '--accent', 800, 76);
    text(k, tx + 32, ty + 140, '--ink-2', 700, 32);
  });
  y += Math.ceil(tiles.length / 2) * (th + gap) + 28;

  const colorsOn = (d) => {
    const key = ymd(d);
    return [
      ...S.sessions.filter((s) => ymd(s.startedAt) === key).map((s) => dayColor(sessionDay(s).color)),
      ...(S.acts.some((a) => a.date === key) ? [cssVar('--act')] : []),
    ];
  };
  // 一格一天：練了就填那天課表的顏色（同一天兩種就左右各一半）
  const cell = (x, cy, size, d, label) => {
    const cs = colorsOn(d).slice(0, 2);
    if (!cs.length) box(x, cy, size, size, size * 0.26, cssVar('--surface-2'));
    else {
      ctx.save(); rrect(ctx, x, cy, size, size, size * 0.26); ctx.clip();
      cs.forEach((col, i) => { ctx.fillStyle = col; ctx.fillRect(x + (size / cs.length) * i, cy, size / cs.length + 1, size); });
      ctx.restore();
    }
    font(800, 36);
    ctx.textAlign = 'center';
    ctx.fillStyle = cs.length ? '#fff' : cssVar('--ink-3');
    ctx.fillText(label, x + size / 2, cy + size / 2 + 13);
    ctx.textAlign = 'left';
  };
  const cg = 14, size = (IW - cg * 6) / 7;
  if (S.kind !== 'day') {
    [L('一', 'M'), L('二', 'T'), L('三', 'W'), L('四', 'T'), L('五', 'F'), L('六', 'S'), L('日', 'S')].forEach((w, i) => text(w, IN + i * (size + cg) + size / 2, y + 30, '--ink-3', 700, 30, 'center'));
    y += 50;
    const first = S.kind === 'week' ? S.from : startOfWeek(S.from);
    let row = 0;
    for (let d = new Date(first), i = 0; d < S.to; d = addDays(d, 1), i++) {
      row = Math.floor(i / 7);
      if (d >= S.from) cell(IN + (i % 7) * (size + cg), y + row * (size + cg), size, d, String(d.getDate()));
    }
    y += (row + 1) * (size + cg) + 40;
  }

  // 新紀錄（今天的精簡版併進「比上次進步」）
  const compact = S.kind === 'day' && !shareAll;
  if (S.prs.length && !compact) {
    const list = S.prs.slice(0, 6);
    const h = 84 + list.length * 58 + (S.prs.length > 6 ? 50 : 0) + 14;
    box(IN, y, IW, h, 30, cssVar('--surface-2'));
    text(`${L(`🏆 新紀錄 ${S.prs.length} 個`, `🏆 ${S.prs.length} new records`)}`, IN + 32, y + 62, '--accent', 800, 38);
    list.forEach((p, i) => {
      const py = y + 120 + i * 58;
      const val = `${fmtW(p.prev)} → ${fmtW(p.w)} ${exUnit(p.id)}`;
      text(val, W - IN - 32, py, '--ink', 800, 36, 'right');
      const vw = ctx.measureText(val).width;
      font(700, 36);
      text(fitText(ctx, exById(p.id).name, IW - 64 - vw - 24), IN + 32, py, '--ink-2', 700, 36);
    });
    if (S.prs.length > 6) text(`${L(`還有 ${S.prs.length - 6} 個`, `${S.prs.length - 6} more`)}`, IN + 32, y + 120 + 6 * 58, '--ink-3', 600, 30);
    y += h + 40;
  }

  if (compact) {
    const prIds = new Set(S.prs.map((p) => p.id));
    const up = S.changes.filter((c) => UP_KINDS.includes(c.kind));
    const rest = S.changes.filter((c) => !UP_KINDS.includes(c.kind));
    if (up.length) {
      const list = up.slice(0, 10);
      const h = 96 + list.length * 112 + (up.length > 10 ? 50 : 0);
      box(IN, y, IW, h, 30, cssVar('--surface-2'));
      text(`${L(`💪 比上次進步 ${up.length} 個`, `💪 Better than last time on ${up.length}`)}`, IN + 32, y + 66, '--accent', 800, 40);
      list.forEach((c, i) => {
        const py = y + 140 + i * 112;
        const g = (prIds.has(c.id) ? '🏆 ' : '') + gainText(c);
        text(g, W - IN - 32, py, '--good', 800, 38, 'right');
        const gw = ctx.measureText(g).width;
        font(800, 40);
        text(fitText(ctx, exById(c.id).name, IW - 64 - gw - 24), IN + 32, py, '--ink', 800, 40);
        text(fitText(ctx, fromToText(c), IW - 64), IN + 32, py + 46, '--ink-2', 600, 32);
      });
      if (up.length > 10) text(`${L(`還有 ${up.length - 10} 個`, `${up.length - 10} more`)}`, IN + 32, y + 140 + 10 * 112, '--ink-3', 600, 30);
      y += h + 36;
    } else {
      text(L('跟上次一樣穩穩的 👍', 'As steady as last time 👍'), IN, y + 44, '--ink', 800, 42);
      y += 92;
    }
    if (rest.length) {
      text(up.length ? L('也練了', 'Also trained') : L('練了', 'Trained'), IN, y + 30, '--ink-3', 700, 32);
      y = wrap(rest.map((c) => exById(c.id).name), '、', IN, y + 82, IW, '--ink-2', 700, 36, 52) + 8;
    }
  } else if (S.kind === 'day') {
    for (const s of S.sessions) {
      const d = sessionDay(s);
      box(IN, y, 14, 56, 7, dayColor(d.color));
      font(800, 48);
      text(fitText(ctx, d.name, IW - 40), IN + 36, y + 46, '--ink', 800, 48);
      y += 84;
      for (const it of s.items) {
        line(y);
        y += 58;
        font(700, 40);
        text(fitText(ctx, exById(it.exId).name, IW - 130), IN, y, '--ink', 700, 40);
        text(`${L(`${it.sets.length} 組`, `${it.sets.length} sets`)}`, W - IN, y, '--ink-3', 700, 32, 'right');
        const u = exUnit(it.exId);
        const sets = it.sets.map((x) => setText(x, (w) => convert(w, itUnit(s, it), u)));
        sets[sets.length - 1] += unitOf(it.sets, u);
        y = wrap(sets, '、', IN, y + 52, IW, '--ink-2', 600, 34, 46) - 14;
      }
      y += 44;
    }
  } else if (S.groups.length) {
    text(L('各肌群組數', 'Sets per muscle group'), IN, y + 34, '--ink-3', 700, 34);
    y += 66;
    const max = S.groups[0][1];
    for (const [g, n] of S.groups) {
      text(g, IN, y + 34, '--ink', 700, 36);
      box(IN + 170, y + 8, IW - 270, 30, 15, cssVar('--surface-2'));
      box(IN + 170, y + 8, Math.max(30, (IW - 270) * (n / max)), 30, 15, cssVar('--accent'));
      text(String(n), W - IN, y + 36, '--ink', 800, 38, 'right');
      y += 62;
    }
    y += 24;
  }

  // 其他運動
  if (S.acts.length) {
    const list = S.kind === 'day' ? S.acts.map((a) => [`${actType(a).ico} ${actName(a)}`, [a.min ? `${L(`${a.min} 分`, `${a.min} min`)}` : '', actDistText(a)].filter(Boolean).join(' · ')])
      : Object.values(S.acts.reduce((m, a) => { const k = actName(a); (m[k] = m[k] || { a, n: 0, min: 0 }).n++; m[k].min += a.min; return m; }, {}))
        .map((x) => [`${actType(x.a).ico} ${actName(x.a)}`, `${L(`${x.n} 次 · ${x.min} 分`, `${x.n}× · ${x.min} min`)}`]);
    for (const [k, v] of list.slice(0, 8)) {
      line(y);
      y += 58;
      text(v, W - IN, y, '--ink-2', 700, 34, 'right');
      font(700, 38);
      text(fitText(ctx, k, IW - 380), IN, y, '--ink', 700, 38);
      y += 26;
    }
    y += 20;
  }

  const H = Math.ceil(y + 66 + P);
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  const o = out.getContext('2d');
  o.fillStyle = cssVar('--bg'); o.fillRect(0, 0, W, H);
  o.fillStyle = cssVar('--surface'); rrect(o, P, P, W - P * 2, H - P * 2, 48); o.fill();
  // 內容貼上來（外框重畫過，下面的圓角才完整）
  o.drawImage(c, P + 24, P + 24, W - P * 2 - 48, H - P * 2 - 48, P + 24, P + 24, W - P * 2 - 48, H - P * 2 - 48);
  footer(o, W, H - P - 36);
  return out;
}

function trainShareText(S) {
  const head = `${L(`${periodTitle(S)} 訓練成果`, `${periodTitle(S)} workout results`)}`;
  const sum = S.sessions.length ? `${L(`${S.sessions.length} 次 · ${S.sets} 組 · ${S.min} 分鐘 · 訓練量 ${fmtVolume(S.vol)} ${S.unit}`, `${S.sessions.length} workouts · ${S.sets} sets · ${S.min} min · volume ${fmtVolume(S.vol)} ${S.unit}`)}` : '';
  const acts = S.acts.length ? `${L(`其他運動 ${S.acts.length} 次 · ${S.acts.reduce((n, a) => n + a.min, 0)} 分`, `Other activities: ${S.acts.length}× · ${S.acts.reduce((n, a) => n + a.min, 0)} min`)}` : '';
  const prs = S.kind === 'day'
    ? S.changes.filter((c) => UP_KINDS.includes(c.kind)).slice(0, 8).map((c) => `💪 ${exById(c.id).name} ${fromToText(c)}（${gainText(c)}）`)
    : S.prs.slice(0, 6).map((p) => `🏆 ${exById(p.id).name} ${fmtW(p.prev)} → ${fmtW(p.w)} ${exUnit(p.id)}`);
  return [head, sum, acts, ...prs, '（Fit App）'].filter(Boolean).join('\n');
}

const hasTrained = (S) => S.sessions.length || S.acts.length;
let shareSeq = 0;
// 沒指定就挑最近有練的：今天 → 昨天 → 本週 → 本月
async function openTrainShare(period) {
  const seq = ++shareSeq;
  if (!period) period = (SHARE_PERIODS.find(([p]) => hasTrained(periodStats(p))) || ['today'])[0];
  const S = periodStats(period);
  const seg = `<div class="seg share-seg" role="group" aria-label="${L(`要分享的期間`, `Period to share`)}">${SHARE_PERIODS.map(([v, l]) => `<button type="button" class="${v === period ? 'active' : ''}" aria-pressed="${v === period}" data-action="train-share" data-v="${v}">${l}</button>`).join('')}</div>`;
  if (!hasTrained(S)) {
    const label = (SHARE_PERIODS.find(([v]) => v === period) || ['', L('這天', 'This day')])[1];
    openModal(`
      <div class="row"><h2 style="margin:0">${L(`分享`, `Share`)}</h2><span class="spacer"></span>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
      ${seg}
      <div class="empty"><b>${L(`${label}還沒有訓練紀錄`, `No workouts ${label}`)}</b>${L(`選別的期間看看`, `Try another period`)}</div>`);
    return;
  }
  const mode = S.kind === 'day' && S.sessions.length ? `<div class="seg share-seg share-mode" role="group" aria-label="${L(`要放哪些動作`, `Which exercises`)}">${[[0, L('只放進步的', 'Only improvements')], [1, L('全部動作', 'All exercises')]].map(([v, l]) => `<button type="button" class="${+shareAll === v ? 'active' : ''}" aria-pressed="${+shareAll === v}" data-action="train-share" data-v="${period}" data-all="${v}">${l}</button>`).join('')}</div>` : '';
  const canvas = await trainCard(S);
  if (seq !== shareSeq) return; // 已經點了別的期間
  await openShare(canvas, trainShareText(S), `${L(`FitApp_訓練_${ymd(S.from)}`, `FitApp_workout_${ymd(S.from)}`)}${S.kind === 'day' ? '' : `_${S.kind}`}.jpg`, false, seg + mode);
}

/* =========================================================
 * 好友：互加之後看得到彼此「什麼時候練、練哪天、幾組、幾分鐘、破紀錄的動作」
 * 不會給好友看：飲食、體重、照片、備註、每一組的重量
 * ========================================================= */
const SHARED_DAYS = 35, SHARED_RECENT = 12;

// 我要給好友看的摘要（寫進 shared/{uid}）。full：多了每一組的重量次數（規則還沒更新時只能放精簡版）
function sharedSummary(full = false) {
  const from = addDays(dayStart(Date.now()), -SHARED_DAYS).getTime();
  const list = [
    ...state.sessions.filter((s) => s.startedAt >= from && s.items.length).map((s) => ({
      t: s.startedAt, d: ymd(s.startedAt), k: 's', n: sessionDay(s).name, c: sessionDay(s).color,
      min: minutes(s.endedAt - s.startedAt), sets: sessionSetCount(s), pr: periodPrs([s], s.startedAt).map((p) => exById(p.id).name).slice(0, 5),
      ...(full ? { x: sessionSetsOut(s) } : {}),
    })),
    ...(state.activities || []).filter((a) => a.date >= ymd(from)).map((a) => ({ t: dateFromKey(a.date).getTime(), d: a.date, k: 'a', n: `${actType(a).ico} ${actName(a)}`, min: a.min, ...(a.dayId && a.programId === prog().id ? { p: 1 } : {}) })),
  ].sort((a, b) => b.t - a.t).slice(0, 60);
  // 重量目標：動作、單位、目標、訂的時候、現在、哪天達成
  const lg = liftGoals().map(liftInfo).map((g) => ({ n: g.name, u: g.u, w: g.target, f: g.from, c: g.cur, ...(g.doneAt ? { d: ymd(g.doneAt) } : {}) }));
  return { goal: perWeek(), list, ...(lg.length ? { lg } : {}) };
}

// 一次訓練的每個動作：[名稱, 單位, [[重量, 次數, [[遞減重量, 次數]]]]]
function sessionSetsOut(s) {
  return s.items.filter((it) => it.sets.length).slice(0, 20).map((it) => {
    const u = exUnit(it.exId);
    const w = (v) => r1(convert(v || 0, itUnit(s, it), u) ?? 0);
    return [exById(it.exId).name, u, it.sets.slice(0, 20).map((x) => [w(x.w), x.r || 0, ...(x.d && x.d.length ? [x.d.slice(0, 5).map((d) => [w(d.w), d.r || 0])] : [])])];
  });
}
const PROG_DAYS = 84, DIET_SHARE_DAYS = 21, WEEKS_SHARED = 12;
// 完整版另外給的：動作進步（12 週）、每週訓練量和各肌群組數、飲食（自己有打開才給）
function sharedExtra({ diet: withDiet = false, photos = false } = {}) {
  const from = addDays(dayStart(Date.now()), -PROG_DAYS).getTime();
  const recent = state.sessions.filter((s) => s.startedAt >= from);
  const exs = new Map();
  for (const s of recent) {
    for (const id of new Set(s.items.map((it) => it.exId))) {
      const sets = exSetsIn(s, id);
      if (!sets) continue;
      const top = topSet(sets);
      if (!exs.has(id)) exs.set(id, { n: exById(id).name, g: exById(id).group, u: exUnit(id), p: [] });
      exs.get(id).p.push([ymd(s.startedAt), r1(top.w), top.r]);
    }
  }
  const prog = [...exs.values()].map((e) => ({ ...e, p: e.p.slice(-40) })).slice(0, 60);
  const wk = [];
  const mon = startOfWeek(Date.now());
  for (let i = WEEKS_SHARED - 1; i >= 0; i--) {
    const a = addDays(mon, -7 * i).getTime(), b = addDays(mon, -7 * i + 7).getTime();
    const ss = state.sessions.filter((s) => s.startedAt >= a && s.startedAt < b);
    const g = {};
    for (const s of ss) for (const it of s.items) { const k = exById(it.exId).group; g[k] = (g[k] || 0) + it.sets.length; }
    wk.push({ w: ymd(a), n: ss.length + planActs().filter((x) => x.date >= ymd(a) && x.date < ymd(b)).length, sets: ss.reduce((n, s) => n + sessionSetCount(s), 0), vol: Math.round(ss.reduce((n, s) => n + sessionVolume(s, state.unit, false), 0)), g }); // 好友看的，不含體重
  }
  const out = { ver: 2, vu: state.unit, prog, wk };
  if (withDiet && typeof dietOn === 'function' && dietOn()) {
    const days = [];
    for (let i = 0; i < DIET_SHARE_DAYS; i++) {
      const k = shiftDate(todayKey(), -i);
      const ms = mealsOn(k);
      if (!ms.length) continue;
      const t = totalsOn(k);
      days.push({ d: k, t: Math.round(targetsFor(k).kcal || 0), k: Math.round(t.kcal), p: r1(t.p), c: r1(t.c), f: r1(t.f),
        m: ms.slice(0, 15).map((m) => [m.meal, m.name, Math.round(m.kcal), r1(m.p), r1(m.c), r1(m.f), ...(photos && m.pid ? [m.pid] : [])]) });
    }
    out.diet = { days, ...(photos ? { ph: 1 } : {}) };
  }
  return out;
}

// 規則允許的完整版（太大的話依序縮小）
const SHARED_MAX = 90000;
function fullSummary(mine) {
  const o = { ...sharedSummary(true), ...sharedExtra({ diet: mine.sd, photos: false }), ...mineOut(mine) }; // 餐點照片只存本機，不分享
  const len = () => JSON.stringify(o).length;
  if (len() > SHARED_MAX) o.prog = o.prog.map((e) => ({ ...e, p: e.p.slice(-12) }));
  if (len() > SHARED_MAX && o.diet) o.diet.days = o.diet.days.slice(0, 7);
  for (let i = o.list.length - 1; i >= 0 && len() > SHARED_MAX; i--) delete o.list[i].x; // 舊的訓練先不給每一組
  if (len() > SHARED_MAX) o.prog = o.prog.slice(0, 20);
  return o;
}

/* ---------- 便利貼和貼紙：不是聊天，便利貼 24 小時就消失，貼紙只能選固定的幾張 ----------
 * 便利貼存在自己的摘要（shared/{uid}）的 note：所有好友都看得到
 * 貼紙存在 stickers/{我}_{他}：只有我和他讀得到
 * 貼紙貼在：某一天的訓練（k = 日期）、便利貼（k = n + 便利貼的時間）、戳一下（k = p + 日期）、
 * 某一週的目標（k = g + 那週星期一的日期：達標了誇一下、沒達標吐槽） */
const STICKERS = {
  strong: ['💪', L('太強了', 'So strong'), 1], fire: ['🔥', L('好猛', 'Beast'), 1], clap: ['👏', L('拍拍手', 'Applause'), 1],
  proud: ['🥹', L('以你為榮', 'So proud'), 1], king: ['👑', L('健身之王', 'Gym king'), 1], love: ['❤️', L('愛你', 'Love you'), 1],
  turtle: ['🐢', L('就這？', 'That\'s it?'), 0], lazy: ['😴', L('又偷懶', 'Slacking again'), 0], leg: ['🦵', L('腿呢？', 'Skipped leg day?'), 0],
  chicken: ['🍗', L('練完吃雞排？', 'Fried chicken after?'), 0], watch: ['👀', L('我在看喔', 'I\'m watching'), 0], go: ['🏃', L('快去練！', 'Go train!'), 0],
  target: ['🎯', L('目標呢？', 'What about your goal?'), 0], promise: ['🤥', L('說好的呢？', 'You promised!'), 0],
};
const FR_NOTE_MAX = 60, NOTE_TTL = 864e5, ST_KEEP = 14 * 864e5, ST_PER = 20;
const ST_KEY = /^(\d{4}-\d{2}-\d{2}|n\d{1,15}|[pg]\d{4}-\d{2}-\d{2})$/;
const NOTE_IDEAS = [L('今天練腿 🦵', 'Leg day today 🦵'), L('休息日 😴', 'Rest day 😴'), L('要去游泳 🏊', 'Going swimming 🏊'), L('好痠 🥲', 'So sore 🥲'), L('誰要一起練？', 'Who wants to train together?'), L('今天不想動…', 'Don\'t feel like moving today…')];

function cleanNote(n, now = Date.now()) {
  if (!n || typeof n.t !== 'string' || !n.t.trim() || !Number.isFinite(n.at) || now - n.at > NOTE_TTL || n.at > now + 36e5) return null;
  return { t: n.t.trim().slice(0, FR_NOTE_MAX), at: Math.round(n.at) };
}
// 一個地方只留最新的一張；兩週前的不要
function cleanStickers(arr, now = Date.now()) {
  return (Array.isArray(arr) ? arr : [])
    .filter((x) => x && STICKERS[x.s] && typeof x.k === 'string' && ST_KEY.test(x.k) && Number.isFinite(x.at) && now - x.at < ST_KEEP && x.at < now + 36e5)
    .map((x) => ({ k: x.k, s: x.s, at: Math.round(x.at) }))
    .sort((a, b) => b.at - a.at)
    .filter((x, i, a) => a.findIndex((y) => y.k === x.k) === i)
    .slice(0, ST_PER);
}
// 自己的：從自己的摘要讀回來（st 是舊版放在摘要裡的貼紙，讀出來搬到 stickers）
function cleanMine(o) {
  const st = {};
  if (o && o.st && typeof o.st === 'object') {
    for (const [uid, arr] of Object.entries(o.st).slice(0, 50)) {
      const a = /^[\w-]{1,128}$/.test(uid) ? cleanStickers(arr) : [];
      if (a.length) st[uid] = a;
    }
  }
  const sd = !!(o && o.diet && typeof o.diet === 'object');
  return { note: cleanNote(o && o.note), st, pk: cleanPk(o && o.pk), sd, sp: sd && o.diet.ph === 1 };
}
// 好友通知：後端加密過的推播訂閱（只有後端解得開）
const cleanPk = (v) => (typeof v === 'string' && v.length >= 20 && v.length < 4000 && /^[\w-]+$/.test(v) ? v : null);
// 寫進摘要的：只有便利貼（過期的拿掉）。貼紙不放這裡，免得其他好友看到
function mineOut(mine) {
  const note = cleanNote(mine.note), pk = cleanPk(mine.pk);
  return { ...(note ? { note } : {}), ...(pk ? { pk } : {}) };
}

// 好友的摘要是外部資料：只留認得的欄位
function cleanShared(o) {
  const n = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : 0);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  if (!o || typeof o !== 'object' || !Array.isArray(o.list)) return null;
  return {
    goal: n(o.goal, 14),
    list: o.list.filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.d)).slice(0, 60).map((x) => ({
      d: x.d, k: x.k === 'a' ? 'a' : 's', n: str(x.n, 24) || L('訓練', 'Workout'), c: Number.isInteger(x.c) && x.c >= 0 && x.c < DAY_COLORS ? x.c : null,
      p: x.p === 1, min: n(x.min, 1440), sets: n(x.sets, 500), pr: Array.isArray(x.pr) ? x.pr.slice(0, 5).map((p) => str(p, 30)).filter(Boolean) : [],
    })),
    note: cleanNote(o.note),
    lg: (Array.isArray(o.lg) ? o.lg : []).filter((x) => x && typeof x.n === 'string' && typeof x.w === 'number' && x.w > 0 && x.w <= 2000).slice(0, 3)
      .map((x) => ({ n: str(x.n, 40), u: x.u === 'lb' ? 'lb' : 'kg', w: x.w, f: typeof x.f === 'number' && x.f >= 0 && x.f <= 2000 ? x.f : 0, c: typeof x.c === 'number' && x.c >= 0 && x.c <= 2000 ? x.c : 0, d: typeof x.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.d) ? x.d : null })),
    pk: cleanPk(o.pk),
    ...cleanExtra(o, n, str),
  };
}
// 完整版的欄位（舊版 App 沒有 ver）
function cleanExtra(o, n, str) {
  if (o.ver !== 2) return { ver: 1 };
  const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);
  const unit = (u) => (u === 'lb' ? 'lb' : 'kg');
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const sets = (v) => arr(v, 20).filter(Array.isArray).map((x) => [num(x[0], 2000), n(x[1], 300), arr(x[2], 5).filter(Array.isArray).map((d) => [num(d[0], 2000), n(d[1], 300)])]);
  const xOf = (x) => arr(x, 20).filter((e) => Array.isArray(e) && typeof e[0] === 'string').map((e) => [str(e[0], 40), unit(e[1]), sets(e[2])]);
  const list = o.list.filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.d)).slice(0, 60); // 跟 cleanShared 的 list 一樣
  const photoOk = (v) => typeof v === 'string' && PID_RE.test(v);
  const dietIn = o.diet && typeof o.diet === 'object' ? o.diet : null;
  return {
    ver: 2,
    vu: unit(o.vu),
    xs: list.map((x) => (x.k === 'a' ? null : xOf(x.x))), // 跟 list 一一對應
    prog: arr(o.prog, 60).filter((e) => e && typeof e.n === 'string').map((e) => ({
      n: str(e.n, 40), g: GROUPS.includes(e.g) ? e.g : '其他', u: unit(e.u),
      p: arr(e.p, 40).filter((q) => Array.isArray(q) && isDate(q[0])).map((q) => [q[0], num(q[1], 2000), n(q[2], 300)]),
    })),
    wk: arr(o.wk, 13).filter((w) => w && isDate(w.w)).map((w) => {
      const g = {};
      if (w.g && typeof w.g === 'object') for (const k of GROUPS) if (w.g[k]) g[k] = n(w.g[k], 1000);
      return { w: w.w, n: n(w.n, 50), sets: n(w.sets, 2000), vol: n(w.vol, 1e7), g };
    }),
    diet: dietIn ? {
      ph: dietIn.ph === 1,
      days: arr(dietIn.days, DIET_SHARE_DAYS).filter((d) => d && isDate(d.d)).map((d) => ({
        d: d.d, t: n(d.t, 20000), k: n(d.k, 20000), p: num(d.p, 2000), c: num(d.c, 2000), f: num(d.f, 2000),
        m: arr(d.m, 15).filter(Array.isArray).map((m) => ({ meal: MEALS.includes(m[0]) ? m[0] : '點心', name: str(m[1], 40) || L('餐點', 'Meal'), kcal: n(m[2], 9999), p: num(m[3], 999), c: num(m[4], 999), f: num(m[5], 999), ph: photoOk(m[6]) ? m[6] : '' })),
      })),
    } : null,
  };
}

const agoText = (at) => {
  const m = Math.floor((Date.now() - at) / 6e4);
  return m < 1 ? L('剛剛', 'just now') : m < 60 ? `${L(`${m} 分鐘前`, `${m} min ago`)}` : m < 1440 ? `${L(`${Math.floor(m / 60)} 小時前`, `${Math.floor(m / 60)} h ago`)}` : daysAgo(at);
};
const stChip = (s) => { const x = STICKERS[s]; return `<span class="st-chip ${x[2] ? 'st-up' : 'st-tease'}"><i aria-hidden="true">${x[0]}</i>${x[1]}</span>`; };
const myGiven = (uid, k) => { const s = window.cloud.social.get(); return ((s && s.out[uid]) || []).find((x) => x.k === k); };
const toMeOf = (uid) => { const s = window.cloud && window.cloud.social.get(); return (s && s.toMe[uid]) || []; };
// 貼紙按鈕：貼過就顯示那張，點了可以換
function stBtnHtml(uid, k, label = L('＋ 貼紙', '＋ Sticker')) {
  if (frPreview || window.cloud.social.get().stDenied) return '<span></span>'; // 預覽自己 / 規則還沒更新：不給貼
  const g = myGiven(uid, k);
  return `<button type="button" class="st-btn${g ? ' has' : ''}" data-action="st-open" data-uid="${esc(uid)}" data-k="${k}" aria-label="${g ? `${L(`換貼紙（現在是 ${STICKERS[g.s][1]}）`, `Change sticker (now ${STICKERS[g.s][1]})`)}` : L('貼一張貼紙', 'Add a sticker')}">${g ? stChip(g.s) : label}</button>`;
}
// 詳細頁的互動：一列是一件可以回應的事，下面直接排三張最常用的貼紙，點一下就送出；
// 貼過的那張會亮著（再點一次收回），其他的在「更多」
const ST_QUICK = { note: ['love', 'clap', 'watch'], poke: ['go', 'lazy', 'watch'], hit: ['king', 'proud', 'clap'], miss: ['target', 'lazy', 'turtle'] };
function actRowHtml(uid, k, kind, title, sub = '', tag = kind, extra = '') {
  const g = myGiven(uid, k);
  const ids = ST_QUICK[kind].slice();
  if (g && !ids.includes(g.s)) ids[ids.length - 1] = g.s; // 從「更多」挑的那張也排出來
  return `<div class="fr-act${g ? ' has' : ''}" data-kind="${tag}">
    <div class="fr-act-h"><div class="fr-act-t"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>
      <button type="button" class="link-btn small st-more" data-action="st-open" data-uid="${esc(uid)}" data-k="${k}">${L('更多貼紙', 'More')} ›</button></div>
    ${extra}
    <div class="fr-act-st">
      ${ids.map((id) => { const on = !!g && g.s === id; return `<button type="button" class="st-q${on ? ' on' : ''}${STICKERS[id][2] ? '' : ' tease'}" data-action="st-pick" data-uid="${esc(uid)}" data-k="${k}" data-s="${on ? '' : id}" aria-pressed="${on}"><i aria-hidden="true">${STICKERS[id][0]}</i>${STICKERS[id][1]}</button>`; }).join('')}
    </div>
    ${g ? `<small class="fr-act-done">${L(`✓ 已送出「${STICKERS[g.s][1]}」· ${agoText(g.at)}，再點一次收回`, `✓ Sent "${STICKERS[g.s][1]}" · ${agoText(g.at)}. Tap again to take it back`)}</small>` : ''}
  </div>`;
}
// 好友這週和上週各練了幾次（跟列表上的算法一樣：重訓、排進課表的其他運動）
function friendWeeks(sh, now = Date.now()) {
  const mon = ymd(startOfWeek(now)), last = ymd(addDays(startOfWeek(now), -7));
  const cnt = (from, to) => sh.list.filter((x) => (x.k === 's' || x.p) && x.d >= from && (!to || x.d < to)).length;
  // 之前有在練才算「上週沒達標」；才剛開始用的不算
  const before = sh.wk && sh.wk.length ? sh.wk.slice(0, -1).some((x) => x.n > 0) : sh.list.some((x) => x.d < mon);
  return { mon, last, done: cnt(mon), lastN: cnt(last, mon), before };
}
// 重量目標：進度條；最近達成的可以誇（貼紙貼在達成那天，跟貼在那天的訓練是同一個位置）
function liftRowsHtml(uid, sh, can) {
  return ((sh && sh.lg) || []).map((g) => {
    const pct = g.c >= g.w ? 1 : g.w > g.f ? Math.max(0, Math.min(1, (g.c - g.f) / (g.w - g.f))) : 0;
    const title = `${emo('🏋️ ')}${esc(g.n)} ${fmtW(g.w)} ${g.u}`;
    const bar = liftBarHtml(pct, !!g.d);
    if (g.d && can && Date.now() - dateFromKey(g.d).getTime() < ST_KEEP) return actRowHtml(uid, g.d, 'hit', L(`${title} 達成了`, `${title}: reached`), `${L(`重量目標，${md(dateFromKey(g.d))} 做到的。誇一下`, `Lift goal, hit on ${md(dateFromKey(g.d))}. Cheer them on`)}`, 'lift', bar);
    return `<div class="fr-act fr-act-info" data-kind="lift"><div class="fr-act-t"><b>${title}</b><small>${g.d ? L(`重量目標，${md(dateFromKey(g.d))} 達成了`, `Lift goal, reached on ${md(dateFromKey(g.d))}`) : g.c ? L(`重量目標：最重 ${fmtW(g.c)} ${g.u}，還差 ${fmtW(Math.round((g.w - g.c) * 100) / 100)} ${g.u}`, `Lift goal: best ${fmtW(g.c)} ${g.u}, ${fmtW(Math.round((g.w - g.c) * 100) / 100)} ${g.u} to go`) : L('重量目標：還沒有紀錄', 'Lift goal: no records yet')}</small></div>${bar}</div>`;
  }).join('');
}
// 目標那一列：這週達標 → 可以誇；上週沒達標 → 可以吐槽；都不是就只顯示進度
function goalRowsHtml(uid, name, sh, can) {
  if (!sh || !sh.goal || !sh.list) return '';
  const { mon, last, done, lastN, before } = friendWeeks(sh);
  const left = 7 - ((new Date().getDay() + 6) % 7); // 這週還剩幾天（含今天）
  const dots = `<span class="fr-goal-dots" aria-hidden="true">${Array.from({ length: Math.min(sh.goal, 14) }, (_, i) => `<i${i < done ? ' class="on"' : ''}></i>`).join('')}</span>`;
  const hit = done >= sh.goal, missed = before && lastN < sh.goal;
  const now = hit
    ? { t: L(`${emo('🎯 ')}本週目標達標了 ${dots}`, `${emo('🎯 ')}Hit this week's goal ${dots}`), s: L(`目標一週 ${sh.goal} 次，已經練了 ${done} 次`, `Goal: ${sh.goal} a week. Done ${done}`) }
    : { t: L(`${emo('🎯 ')}本週目標 ${done} / ${sh.goal} 次 ${dots}`, `${emo('🎯 ')}This week ${done} / ${sh.goal} ${dots}`), s: L(`還差 ${sh.goal - done} 次，這週剩 ${left} 天`, `${sh.goal - done} to go, ${left} day${left === 1 ? '' : 's'} left this week`) };
  const info = (o) => `<div class="fr-act fr-act-info" data-kind="goal"><div class="fr-act-t"><b>${o.t}</b><small>${o.s}</small></div></div>`;
  return (hit && can ? actRowHtml(uid, `g${mon}`, 'hit', now.t, now.s) : info(now))
    + (missed ? (can
      ? actRowHtml(uid, `g${last}`, 'miss', L(`${emo('😏 ')}上週沒達標`, `${emo('😏 ')}Missed last week's goal`), L(`目標 ${sh.goal} 次，只練了 ${lastN} 次。吐槽一下`, `Goal ${sh.goal}, did ${lastN}. Go on, tease them`))
      : info({ t: L(`${emo('😏 ')}上週沒達標`, `${emo('😏 ')}Missed last week's goal`), s: L(`目標 ${sh.goal} 次，只練了 ${lastN} 次`, `Goal ${sh.goal}, did ${lastN}`) })) : '');
}
function stWhere(k) {
  if (k[0] === 'p') return L('戳了你一下', 'poked you');
  if (k[0] === 'g') return `${L(`貼在你 ${md(dateFromKey(k.slice(1)))} 那週的目標`, `on your goal for the week of ${md(dateFromKey(k.slice(1)))}`)}`;
  if (k[0] === 'n') { const n = cleanNote(window.cloud.social.get().mine.note); return n && `n${n.at}` === k ? `${L(`貼在你的便利貼「${esc(n.t)}」`, `on your note "${esc(n.t)}"`)}` : L('貼在你之前的便利貼', 'on your earlier note'); }
  const names = [...state.sessions.filter((s) => ymd(s.startedAt) === k).map((s) => sessionDay(s).name), ...(state.activities || []).filter((a) => a.date === k).map(actName)];
  return `${L(`貼在你 ${md(dateFromKey(k))} 的`, `on your ${md(dateFromKey(k))} `)}${names.length ? esc(names.slice(0, 2).join(L('、', ', '))) : L('訓練', 'workout')}`;
}

// 新的貼紙和便利貼（since 之後的）
const FR_SEEN = 'fitapp.frSeen';
const frSeen = () => +localStorage.getItem(FR_SEEN) || 0;
// 每個好友各自：點進去看過才算看過（列表上的「新」）
const FR_SEEN_BY = 'fitapp.frSeenBy';
const FR_SEEN0 = frSeen(); // 還沒記過的好友，從這版開始前看過的都算看過
const seenBy = () => { try { return JSON.parse(localStorage.getItem(FR_SEEN_BY)) || {}; } catch (e) { return {}; } };
const frSeenOf = (uid) => (typeof seenBy()[uid] === 'number' ? seenBy()[uid] : FR_SEEN0);
let frDetailBase = 0;
function markFrSeen(uid) {
  const m = seenBy(); m[uid] = Date.now();
  try { localStorage.setItem(FR_SEEN_BY, JSON.stringify(Object.fromEntries(Object.entries(m).slice(-100)))); } catch (e) { /* 空間不足 */ }
}
function frNews(since) {
  const S = window.cloud && window.cloud.social.get();
  const out = [];
  if (S) {
    for (const l of S.links.filter((x) => x.ok)) {
      const sh = S.shared[l.uid];
      for (const x of toMeOf(l.uid)) if (x.at > since) out.push({ at: x.at, text: `${L(`${l.name} 貼了 ${STICKERS[x.s][0]} ${STICKERS[x.s][1]}`, `${l.name} sent ${STICKERS[x.s][0]} ${STICKERS[x.s][1]}`)}` });
      if (sh && sh.note && sh.note.at > since) out.push({ at: sh.note.at, text: `${L(`${l.name} 的便利貼：${sh.note.t}`, `${l.name}'s note: ${sh.note.t}`)}` });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
let frBase = null; // 打開好友頁時，上次看到哪裡（比它新的標「新」）
let frToasted = frSeen();
// 「我的」分頁上的紅點：有人加好友、有新的貼紙或便利貼
function updateFrDot() {
  const b = document.querySelector('.tabbar [data-tab=friends]');
  if (b) b.classList.toggle('has-dot', friendReqs() + frNews(frSeen()).length > 0 && tab !== 'friends');
}
function openStickerPicker(uid, k) {
  const S = window.cloud.social.get();
  const l = S && S.links.find((x) => x.uid === uid && x.ok);
  if (!l || !ST_KEY.test(k)) return;
  const cur = myGiven(uid, k);
  const what = k[0] === 'g' ? `${L(`貼在${esc(l.name)} ${md(dateFromKey(k.slice(1)))} 那週的目標`, `On ${esc(l.name)}'s goal, week of ${md(dateFromKey(k.slice(1)))}`)}` : k[0] === 'p' ? `${L(`戳${esc(l.name)}一下`, `Poke ${esc(l.name)}`)}` : k[0] === 'n' ? `${L(`貼在${esc(l.name)}的便利貼`, `On ${esc(l.name)}'s note`)}` : `${L(`貼在${esc(l.name)} ${md(dateFromKey(k))} 的訓練`, `On ${esc(l.name)}'s ${md(dateFromKey(k))} workout`)}`;
  const grid = (up) => Object.entries(STICKERS).filter(([, x]) => !!x[2] === up).map(([id, x]) => `
    <button type="button" class="st-pick${cur && cur.s === id ? ' active' : ''}" data-action="st-pick" data-uid="${esc(uid)}" data-k="${k}" data-s="${id}" aria-pressed="${!!(cur && cur.s === id)}"><i aria-hidden="true">${x[0]}</i>${x[1]}</button>`).join('');
  openModal(`
    <div class="row"><h2 style="margin:0">${what}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <p class="small muted" style="margin:6px 0 0">${L(`只有對方看得到，其他好友看不到。一個地方貼一張，再選一次會換掉。`, `Only they can see it, not your other friends. One sticker per spot. Picking again replaces it.`)}</p>
    <div class="st-sec">${L(`加油`, `Cheer`)}</div><div class="st-grid">${grid(true)}</div>
    <div class="st-sec">${L(`吐槽`, `Tease`)}</div><div class="st-grid">${grid(false)}</div>
    ${cur ? `<button type="button" class="btn btn-ghost btn-block" style="margin-top:14px" data-action="st-pick" data-uid="${esc(uid)}" data-k="${k}" data-s="">${L(`拿掉貼紙`, `Remove sticker`)}</button>` : ''}`);
}
function openNoteEditor() {
  const n = cleanNote(window.cloud.social.get().mine.note);
  openModal(`
    <div class="row"><h2 style="margin:0">${L(`我的便利貼`, `My note`)}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <p class="small muted" style="margin:6px 0 10px">${L(`好友都看得到，24 小時後自動消失。好友只能回你貼紙，不能留言。`, `All your friends can see it. It disappears after 24 hours. Friends can only reply with stickers.`)}</p>
    <textarea id="fr-note-t" maxlength="${FR_NOTE_MAX}" placeholder="${L(`現在在想什麼？`, `What's on your mind?`)}" style="min-height:72px">${n ? esc(n.t) : ''}</textarea>
    <div class="note-ideas">${NOTE_IDEAS.map((t) => `<button type="button" class="opt-btn" data-action="frnote-idea">${esc(t)}</button>`).join('')}</div>
    <div class="btn-row">
      ${n ? L('<button type="button" class="btn btn-danger" data-action="frnote-del">拿掉</button>', '<button type="button" class="btn btn-danger" data-action="frnote-del">Remove</button>') : ''}
      <button type="button" class="btn btn-primary" data-action="frnote-save" style="flex:2">${L(`貼上`, `Post`)}</button>
    </div>`);
}

const friendReqs = () => { const s = window.cloud && window.cloud.social.get(); return s ? s.links.filter((l) => !l.ok && !l.mine).length : 0; };

const codeText = (c) => `${c.slice(0, 4)} ${c.slice(4)}`;

// 好友有沒有新東西（新的便利貼、貼給我的貼紙）
function frNewOf(uid, base) {
  const sh = window.cloud.social.get().shared[uid];
  const note = sh && sh.note && Date.now() - sh.note.at < NOTE_TTL && sh.note.at > base;
  return { note, st: toMeOf(uid).filter((x) => x.at > base) };
}
function friendRowHtml(l, shared, base) {
  const name = esc(l.name);
  const ava = `<span class="fr-ava" aria-hidden="true">${esc([...l.name][0] || '？')}</span>`;
  let sub = L('載入中…', 'Loading…'), wk = '';
  if (shared === null) sub = L('還沒有資料', 'No data yet');
  else if (shared) {
    const mon = ymd(startOfWeek(Date.now()));
    const done = shared.list.filter((x) => (x.k === 's' || x.p) && x.d >= mon).length;
    const last = shared.list[0];
    sub = last ? `${daysAgo(dateFromKey(last.d))} ${shared.list.filter((x) => x.d === last.d).map((x) => esc(x.n)).join(L('、', ', '))}` : `${L(`最近 ${SHARED_DAYS} 天沒練`, `No workouts in ${SHARED_DAYS} days`)}`;
    wk = `<span class="fr-wk${shared.goal && done >= shared.goal ? ' ok' : ''}"><b class="num">${done}</b><small class="num">/${shared.goal}</small><em>${L(`本週`, `this week`)}</em></span>`;
  }
  const note = shared && shared.note && Date.now() - shared.note.at < NOTE_TTL ? shared.note : null;
  const nw = frNewOf(l.uid, base);
  const news = (nw.st.length ? 1 : 0) + (nw.note ? 1 : 0);
  return `
    <button type="button" class="card fr-row-btn" data-action="fr-open" data-uid="${esc(l.uid)}" aria-label="${L(`看${name}`, `View ${name}`)}">
      ${ava}
      <span class="fr-name"><b>${name}${news ? L('<i class="fr-new">新</i>', '<i class="fr-new">New</i>') : ''}</b><small>${sub}</small>
        ${nw.st.length ? `<small class="fr-row-news">${stChip(nw.st[0].s)} ${nw.st.length > 1 ? `${L(`等 ${nw.st.length} 張貼紙`, `and ${nw.st.length} more stickers`)}` : stWhere(nw.st[0].k)}</small>` : note ? `<small class="fr-row-note">💬 ${esc(note.t)}</small>` : ''}</span>
      ${wk}<span class="fr-chev" aria-hidden="true">›</span>
    </button>`;
}

function friendsPageHtml() {
  const s = window.cloud && window.cloud.social.get();
  const inv = localStorage.getItem(FR_INVITE);
  // 從邀請連結打開、但這裡沒登入（iPhone 的 Safari 跟主畫面的 App 是分開的）
  if (!s && inv) return `<div class="card fr-invite"><b>${L(`你收到一個好友邀請 👋`, `You got a friend invite 👋`)}</b>
    <button type="button" class="btn btn-primary btn-block" data-action="dk-signin">${L(`登入，加好友`, `Sign in to add them`)}</button>
    <p class="small muted" style="margin:14px 0 8px">${L(`主畫面已經有 Fit App？複製邀請，到那裡的「好友」→「加好友」貼上。`, `Already have Fit App on your home screen? Copy the invite and paste it there under Friends → Add friend.`)}</p>
    <button type="button" class="btn btn-ghost btn-block" data-action="fr-copy-invite">${L(`複製邀請`, `Copy invite`)}</button></div>`;
  if (!s) return `<div class="card empty"><b>${L(`登入後才能加好友`, `Sign in to add friends`)}</b>${L(`對方也要登入`, `Your friend needs to sign in too`)}<button type="button" class="btn btn-primary btn-block fr-signin" data-action="dk-signin">${L(`登入`, `Sign in`)}</button></div>`;
  if (s.denied) return `<div class="card empty"><b>${L(`好友功能還沒開通`, `Friends aren't available yet`)}</b>${L(`資料庫的規則（firestore.rules）還沒更新，更新後重新打開 App 就能用`, `The database rules (firestore.rules) haven't been updated. Reopen the app after they're updated`)}</div>`;
  const reqs = s.links.filter((l) => !l.ok && !l.mine), sent = s.links.filter((l) => !l.ok && l.mine), ok = s.links.filter((l) => l.ok);
  if (frBase == null) frBase = frSeen();
  localStorage.setItem(FR_SEEN, String(Date.now()));
  const n = cleanNote(s.mine.note);
  const onNote = n ? ok.map((l) => [l, toMeOf(l.uid).find((x) => x.k === `n${n.at}`)]).filter(([, x]) => x) : [];
  const mine = `
    <button type="button" class="fr-bubble fr-bubble-mine${n ? '' : ' empty'}" data-action="frnote-edit">
      ${n ? `<p>${esc(n.t)}</p><div class="fr-bubble-foot"><small>${L(`✏️ 我的便利貼 · 還有 ${Math.max(1, Math.ceil((n.at + NOTE_TTL - Date.now()) / 36e5))} 小時消失`, `✏️ My note · disappears in ${Math.max(1, Math.ceil((n.at + NOTE_TTL - Date.now()) / 36e5))} h`)}</small>${onNote.map(([, x]) => stChip(x.s)).join('')}</div>`
    : L('<p>✏️ 寫一張便利貼</p><div class="fr-bubble-foot"><small>好友都看得到，24 小時後消失</small></div>', '<p>✏️ Write a note</p><div class="fr-bubble-foot"><small>All your friends can see it. Gone in 24 hours</small></div>')}
    </button>`;
  return `
    ${reqs.length ? `<div class="card fr-reqs"><div class="fr-reqs-t">${L(`想加你好友`, `Want to be your friend`)}</div>${reqs.map((l) => `
      <div class="fr-req"><b>${esc(l.name)}</b><span class="spacer"></span>
        <button type="button" class="btn btn-ghost" data-action="fr-decline" data-id="${esc(l.id)}">${L(`拒絕`, `Decline`)}</button>
        <button type="button" class="btn btn-primary" data-action="fr-accept" data-id="${esc(l.id)}">${L(`接受`, `Accept`)}</button></div>`).join('')}</div>` : ''}
    ${ok.length ? mine : ''}
    ${ok.length ? `<div class="section-title">${L(`好友`, `Friends`)}</div>${ok.map((l) => friendRowHtml(l, s.shared[l.uid], frSeenOf(l.uid))).join('')}`
    : reqs.length || sent.length ? '' : L('<div class="card empty fr-empty"><b>還沒有好友</b>按下面的「加好友」，把邀請連結傳給朋友</div>', '<div class="card empty fr-empty"><b>No friends yet</b>Tap Add friend below and send the invite link to a friend</div>')}
    ${sent.length ? `<div class="card fr-sent">${sent.map((l) => `<div class="fr-req"><span><b>${esc(l.name)}</b> <small class="muted">${L(`等對方接受`, `waiting for them to accept`)}</small></span><span class="spacer"></span><button type="button" class="link-btn small" data-action="fr-decline" data-id="${esc(l.id)}">${L(`取消`, `Cancel`)}</button></div>`).join('')}</div>` : ''}
    ${ok.length && s.stDenied ? L('<p class="small muted fr-note">貼紙要先更新資料庫規則（firestore.rules）才能用，便利貼可以先用。</p>', '<p class="small muted fr-note">Stickers need the updated database rules (firestore.rules). Notes work already.</p>') : ''}
    <button type="button" class="btn btn-primary btn-block fr-add-btn" data-action="fr-add-open">${L(`＋ 加好友`, `＋ Add friend`)}</button>
    ${ok.length ? `<button type="button" class="link-btn small fr-set-link" data-action="go-friend-set">${L(`好友設定`, `Friend settings`)} ›</button>` : ''}`;
}

// 加好友：邀請連結、好友碼、輸入
function inviteUrl(code) { return `${location.origin}${location.pathname}?add=${code}`; }
function openAddFriend() {
  const s = window.cloud.social.get();
  openModal(`
    <div class="row"><h2 style="margin:0">${L(`加好友`, `Add friend`)}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <div class="fr-add">
      <p class="small muted" style="margin:6px 0 10px">${L(`把邀請連結傳給朋友，對方點開、按「加好友」，你這邊按接受就好了。`, `Send the invite link to a friend. They open it and tap Add friend, then you tap Accept.`)}</p>
      <button type="button" class="btn btn-primary btn-block" data-action="fr-send"${s.code ? '' : ' disabled'}>${L(`📨 傳邀請連結給朋友`, `📨 Send an invite link`)}</button>
      <div class="fr-add-mine"><span class="small muted">${L(`或給他看你的好友碼`, `Or show them your friend code`)}</span><b class="fr-code num">${s.code ? codeText(s.code) : L('產生中…', 'Creating…')}</b>
        <button type="button" class="btn btn-ghost" data-action="fr-copy"${s.code ? '' : ' disabled'}>${L(`複製`, `Copy`)}</button></div>
      <label class="small muted" for="fr-code" style="display:block;margin-top:14px">${L(`朋友傳來的好友碼或連結`, `Friend code or link from your friend`)}</label>
      <div class="row">
        <input class="inp" id="fr-code" maxlength="400" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${L(`例如 ABCD 2345`, `e.g. ABCD 2345`)}">
        <button type="button" class="btn" data-action="fr-add">${L(`加好友`, `Add friend`)}</button>
      </div>
      <p class="small fr-msg" id="fr-msg" role="status"></p>
    </div>`);
}

// 點了邀請連結（?add=好友碼）：先記下來，登入、好友功能好了再問要不要加
const FR_INVITE = 'fitapp.invite';
(() => {
  const q = new URLSearchParams(location.search);
  const c = (q.get('add') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length === 8) {
    localStorage.setItem(FR_INVITE, c);
    q.delete('add');
    history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}#friends`);
  }
})();
let inviteAsked = false;
async function checkInvite() {
  const code = localStorage.getItem(FR_INVITE);
  const S = window.cloud && window.cloud.social;
  if (!code || inviteAsked || !S || !S.get() || S.get().denied || !S.get().mineReady || $('#modal').open) return;
  inviteAsked = true;
  const used = () => localStorage.removeItem(FR_INVITE);
  if (code === S.get().code) { used(); return; }
  let who = null;
  // 沒網路、伺服器忙：邀請先留著，下次打開再問
  try { who = await S.lookup(code); } catch (e) { toast((e && e.say) || L('連不上，等一下再打開 App 就會再問你要不要加好友', 'Can\'t connect. Reopen the app in a moment and we\'ll ask again')); return; }
  if (!who) { used(); toast(L('邀請連結的好友碼找不到了，請朋友再傳一次', 'That invite\'s friend code wasn\'t found. Ask your friend to send it again')); return; }
  if (S.get().links.some((l) => l.uid === who.uid && l.ok)) { used(); toast(`${L(`你和${who.name}已經是好友了`, `You and ${who.name} are already friends`)}`); return; }
  // 之前就送出了、對方還沒接受：不用再問
  if (S.get().links.some((l) => l.uid === who.uid && l.mine)) { used(); toast(L(`已經送出了，等${who.name}接受`, `Already sent. Waiting for ${who.name} to accept`)); return; }
  if (!(await confirmDialog(`${L(`加「${who.name}」為好友？`, `Add ${who.name} as a friend?`)}`, L('加了之後，你們看得到彼此的訓練紀錄。', 'Once added, you can see each other\'s workouts.'), L('加好友', 'Add friend')))) { used(); return; }
  try {
    const r = await S.request(code);
    used();
    toast(r.ok ? `${L(`你和${r.name}是好友了`, `You and ${r.name} are now friends`)}` : `${L(`已送出，等${r.name}接受`, `Sent. Waiting for ${r.name} to accept`)}`);
    if (tab !== 'friends') setTab('friends'); else render();
  } catch (e) { toast((e && e.say) || L('沒有成功，等一下再試一次', 'That didn\'t work. Try again in a moment')); }
}

// 「我的」裡的好友設定：通知、分享什麼、預覽、名字、好友碼
function friendSettingsHtml() {
  const s = window.cloud && window.cloud.signedIn() && window.cloud.social.get();
  if (!s || s.denied) return '';
  const ok = s.links.some((l) => l.ok);
  return meFold('friends', L(`好友設定`, `Friend settings`), L(`通知、分享內容、好友碼`, `Notifications, sharing, friend code`), `
    <div class="feat-card fr-settings">
      ${ok ? frNotifyHtml() : ''}
      ${shareSettingsHtml(s)}
      <button type="button" class="btn btn-ghost fr-preview-btn" data-action="fr-open" data-uid="${FR_ME}"${s.mineReady ? '' : ' disabled'}>${L(`👀 預覽好友看到的我`, `👀 Preview what friends see`)}</button>
      <label class="setting fr-nick"><span>${L(`好友看到的名字`, `Name friends see`)}</span><input class="inp" id="fr-nick" maxlength="20" value="${esc(s.nick)}"></label>
      <div class="fr-set-links">
        <button type="button" class="link-btn small" data-action="fr-copy"${s.code ? '' : ' disabled'}>${L(`複製好友碼`, `Copy friend code`)}</button>
        <button type="button" class="link-btn small" data-action="fr-newcode">${L(`換一個好友碼`, `Get a new friend code`)}</button>
      </div>
      <p class="small muted fr-note">${L(`移除好友：在「好友」點進對方的紀錄，最下面。移除後雙方馬上看不到對方。`, `To remove a friend: open their records under Friends and scroll to the bottom. Once removed, neither of you can see the other.`)}</p>
    </div>`);
}

// 好友碼給人看的時候中間有空格；0/O、1/I 這種容易看錯的字本來就不會出現
const normCode = (v) => { const m = String(v || '').match(/[?&]add=([A-Za-z0-9]{8})/); return (m ? m[1] : String(v || '')).toUpperCase().replace(/[^A-Z0-9]/g, ''); };

async function socialAction(action, el) {
  const S = window.cloud && window.cloud.social;
  if (action === 'fr-copy-invite') { // 還沒登入也能按
    try { await navigator.clipboard.writeText(inviteUrl(localStorage.getItem(FR_INVITE) || '')); toast(L('複製好了，到主畫面的 Fit App 貼上', 'Copied. Paste it in Fit App on your home screen')); } catch (e) { toast(L('不能自動複製：好友碼是 ', 'Couldn\'t copy. Your friend code is ') + codeText(localStorage.getItem(FR_INVITE) || '')); }
    return;
  }
  if (!S || !S.get()) { toast(L('先登入雲端同步', 'Sign in to cloud sync first')); return; }
  // 剛打開、還在用手機裡存的資料：可以看，要改的等連上
  if (S.get().cached && !['fr-open', 'fr-back', 'fr-sub', 'fr-copy'].includes(action)) { toast(L('還在連線，等一下再試一次', 'Still connecting. Try again in a moment')); return; }
  const say = (m) => { const e = $('#fr-msg'); if (e) e.textContent = m; else toast(m); };
  const fail = (e) => (e && e.say) || (navigator.onLine ? L('沒有成功，等一下再試一次', 'That didn\'t work. Try again in a moment') : L('沒有網路，連上再試', 'No internet. Try again once you\'re online'));
  const link = S.get().links.find((l) => l.id === el.dataset.id);
  try {
    if (action === 'fr-add') {
      const code = normCode($('#fr-code').value);
      if (code.length !== 8) { say(L('好友碼是 8 個英文和數字', 'Friend codes are 8 letters and numbers')); return; }
      el.disabled = true;
      const r = await S.request(code);
      toast(r.ok ? `${L(`你和${r.name}是好友了`, `You and ${r.name} are now friends`)}` : `${L(`已送出，等${r.name}接受`, `Sent. Waiting for ${r.name} to accept`)}`);
      if ($('#modal').open) closeModal();
      socialChanged();
    } else if (action === 'fr-accept' && link) {
      el.disabled = true;
      await S.accept(link.id);
      toast(`${L(`你和${link.name}是好友了`, `You and ${link.name} are now friends`)}`);
    } else if (action === 'fr-decline' && link) {
      el.disabled = true;
      await S.remove(link.id);
    } else if (action === 'fr-remove' && link) {
      if (!(await confirmDialog(`${L(`移除好友「${link.name}」？`, `Remove ${link.name} as a friend?`)}`, L('移除後雙方都看不到對方的訓練，要再加一次好友才會恢復。', 'Neither of you will see the other\'s workouts until you add each other again.'), L('移除', 'Remove'), true))) return;
      await S.remove(link.id);
      toast(L('已移除', 'Removed'));
    } else if (action === 'fr-newcode') {
      if (!(await confirmDialog(L('換一個好友碼？', 'Get a new friend code?'), L('舊的好友碼會馬上失效，已經加的好友不受影響。', 'Your old friend code stops working right away. Existing friends aren\'t affected.'), L('換新的', 'Get a new one')))) return;
      await S.newCode();
      toast(L('換好了', 'Done'));
    } else if (action === 'fr-copy') {
      try { await navigator.clipboard.writeText(codeText(S.get().code)); toast(L('已複製好友碼', 'Friend code copied')); } catch (e) { toast(L('不能自動複製，長按好友碼來複製', 'Couldn\'t copy. Long-press the friend code to copy it')); }
    } else if (action === 'fr-add-open') {
      openAddFriend();
    } else if (action === 'fr-open') {
      frView = el.dataset.uid; frSub = 'train';
      if (frView !== FR_ME) { frDetailBase = frSeenOf(frView); markFrSeen(frView); }
      if (tab !== 'friends') setTab('friends'); else render(); // 從「我的」按預覽
      toTop();
    } else if (action === 'fr-back') {
      frView = null; render(); toTop();
    } else if (action === 'fr-sub') {
      frSub = el.dataset.v; render();
    } else if (action === 'st-open') {
      openStickerPicker(el.dataset.uid, el.dataset.k);
    } else if (action === 'st-pick' || action === 'fr-poke') {
      const l = S.get().links.find((x) => x.uid === el.dataset.uid);
      const poke = action === 'fr-poke';
      if (poke) { el.disabled = true; el.dataset.k = `p${ymd(Date.now())}`; el.dataset.s = 'go'; } else closeModal();
      const poked = (el.dataset.k || '')[0] === 'p'; // 戳一下那列的貼紙：訊息寫「戳了」
      const rowEl = el.closest('.fr-act');
      if (rowEl) rowEl.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      const s = STICKERS[el.dataset.s] ? el.dataset.s : null;
      await S.sticker(el.dataset.uid, el.dataset.k, s);
      const sh = S.get().shared[el.dataset.uid];
      if (s) nudgeFriend(el.dataset.uid, el.dataset.k, s, sh && sh.pk);
      toast(EN
        ? (poked && s ? `Poked ${l ? l.name : 'your friend'}${sh && sh.pk ? '. They got a notification' : ''}` : s ? `Sent to ${l ? l.name : 'your friend'}${sh && sh.pk ? '. They got a notification' : ''}` : 'Removed')
        : (poked && s ? `戳了${l ? l.name : '好友'}一下${sh && sh.pk ? '，已通知' : ''}` : s ? `貼給${l ? l.name : '好友'}了${sh && sh.pk ? '，已通知' : ''}` : '拿掉了'));
    } else if (action === 'frnote-edit') {
      openNoteEditor();
    } else if (action === 'frnote-idea') {
      const t = $('#fr-note-t'); t.value = el.textContent; t.focus();
    } else if (action === 'frnote-save' || action === 'frnote-del') {
      const t = action === 'frnote-del' ? '' : $('#fr-note-t').value.trim();
      if (action === 'frnote-save' && !t) { toast(L('寫點什麼再貼', 'Write something first')); return; }
      el.disabled = true;
      await S.setNote(t);
      closeModal();
      toast(t ? L('貼上了，好友都看得到', 'Posted. All your friends can see it') : L('拿掉了', 'Removed'));
    } else if (action === 'fr-send') {
      const text = `${L(`加我 Fit App 好友！點這個連結就能加：\n${inviteUrl(S.get().code)}\n\n（iPhone 已經把 Fit App 加到主畫面的話：打開 Fit App →「好友」→「加好友」，貼上這段訊息也可以）`, `Add me on Fit App! Tap this link to add me:
${inviteUrl(S.get().code)}

(If you've added Fit App to your iPhone home screen: open Fit App → Friends → Add friend and paste this message.)`)}`;
      if (navigator.share) { try { await navigator.share({ text }); } catch (e) { /* 取消 */ } } else window.open(`https://line.me/R/share?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    }
  } catch (e) {
    if (!e || !e.say) console.warn('social', e);
    if (el.isConnected) el.disabled = false;
    if (action === 'fr-add') say(fail(e)); else toast(fail(e));
  }
}

document.addEventListener('change', (e) => {
  if (e.target.id !== 'fr-nick' || !window.cloud) return;
  const v = e.target.value.trim().slice(0, 20);
  if (!v) { e.target.value = window.cloud.social.get().nick; return; }
  window.cloud.social.setNick(v).then(() => toast(L('名字改好了', 'Name updated')), () => toast(L('沒有改成功，等一下再試一次', 'That didn\'t save. Try again in a moment')));
});

// cloud.js 的好友資料有變：在「我的」才需要重畫；正在打好友碼 / 名字、開著視窗時先不動
function socialChanged() {
  checkInvite();
  const news = frNews(frToasted);
  if (news.length) {
    frToasted = news[0].at;
    if (tab !== 'friends') toast(news.length > 1 ? `${L(`${news[0].text}（還有 ${news.length - 1} 則）`, `${news[0].text} (and ${news.length - 1} more)`)}` : news[0].text);
  }
  updateFrDot();
  if (tab !== 'friends' && !(tab === 'me' && !planEditing && meView === 'main')) return;
  const a = document.activeElement;
  // 打字中、開著視窗（加好友的輸入框在視窗裡）就先不重畫
  if ((a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || $('#modal').open) { socialChanged.wait = true; return; }
  render();
}
const socialRetry = () => setTimeout(() => { if (socialChanged.wait) { socialChanged.wait = false; socialChanged(); } }, 400); // 等點擊先做完再重畫
document.addEventListener('focusout', socialRetry);
document.addEventListener('close', socialRetry, true); // 視窗關掉

/* ---------- 好友通知：好友貼貼紙、戳我時，鎖螢幕也跳通知 ----------
 * 推播訂閱交給後端加密（/friend/seal），加密後的字串（pk）放在我的摘要裡；
 * 好友貼貼紙時把 pk 送到後端（/friend/nudge），後端確認是好友才送。好友看不到真正的推播網址 */
const FR_NOTIFY = 'fitapp.frNotify';
const frNotifyOn = () => localStorage.getItem(FR_NOTIFY) === '1' && 'Notification' in window && Notification.permission === 'granted';
function frNotifyHtml() {
  if (!canNotify()) return '';
  const blocked = !pushPossible();
  const hint = blocked ? (isIos() && !isStandalone() ? L('要從主畫面的 Fit App 打開才能開', 'Open Fit App from your home screen to turn this on') : L('連不上通知伺服器，等一下再試', 'Can\'t reach the notification server. Try again later'))
    : frNotifyOn() ? L('好友貼貼紙、戳你一下時，鎖螢幕也會跳通知', 'Notifies you on the lock screen when friends send a sticker or poke you') : L('打開後，好友貼貼紙、戳你一下時會跳通知', 'Turn on to get notified when friends send a sticker or poke you');
  return `
    <label class="feat-row fr-set-row">
      <span class="feat-main"><b>${L(`好友互動通知`, `Friend notifications`)}</b><small>${hint}</small></span>
      <input type="checkbox" class="switch" id="fr-notify" role="switch"${frNotifyOn() && !blocked ? ' checked' : ''}${blocked ? ' disabled' : ''}>
    </label>`;
}
async function pushSub() {
  const reg = await swReg();
  if (!reg) throw new Error('no service worker');
  return (await pushCurrent(reg)) || pushSubscribe(reg);
}
// 把這支手機的推播訂閱交給後端加密，放進摘要
async function frSeal() {
  const sub = await pushSub();
  const token = await window.cloud.idToken();
  const r = await aiFetch('/friend/seal', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ sub: sub.toJSON(), lang: LANG }),
  });
  if (!r.ok) throw new Error(`seal ${r.status}`);
  const { seal } = await r.json();
  await window.cloud.social.setPk(seal);
  localStorage.setItem(FR_NOTIFY + '.ep', sub.endpoint);
  localStorage.setItem(FR_NOTIFY + '.lang', LANG); // 換語言後重新加密，好友的通知才會用新的語言
}
async function setFrNotify(input) {
  if (!input.checked) {
    localStorage.removeItem(FR_NOTIFY);
    try { await window.cloud.social.setPk(null); } catch (e) { /* 下次發布時就會拿掉 */ }
    if (!restNotifyOn()) { try { const sub = await (await swReg()).pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) { /* 沒訂閱 */ } }
    toast(L('好友互動通知關掉了', 'Friend notifications are off'));
    return;
  }
  let perm = Notification.permission;
  if (perm === 'default') { try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; } }
  if (perm !== 'granted') {
    input.checked = false;
    toast(perm === 'denied' ? L('通知被關掉了，要到手機設定 → 通知 → Fit App 打開', 'Notifications are blocked. Turn them on in your phone\'s Settings → Notifications → Fit App') : L('沒有允許通知', 'Notifications weren\'t allowed'));
    return;
  }
  input.disabled = true;
  try {
    await frSeal();
    localStorage.setItem(FR_NOTIFY, '1');
    toast(L('好了，好友貼貼紙、戳你時會通知你', 'Done. You\'ll be notified when friends send stickers or poke you'));
  } catch (e) {
    console.warn('friend notify', e);
    input.checked = false;
    toast(e && e.say ? e.say : L('開不起來，等一下再試一次', 'Couldn\'t turn it on. Try again in a moment'));
  }
  input.disabled = false;
  socialChanged();
}
// 打開好友頁時：通知開著但訂閱換了（或摘要裡沒有），重新交一次
async function frNotifyRefresh() {
  const S = window.cloud && window.cloud.social.get();
  if (!frNotifyOn() || !S || !S.mineReady || !pushPossible()) return;
  try {
    const sub = await pushCurrent(await swReg());
    if (!sub) { localStorage.removeItem(FR_NOTIFY); toast(L('好友通知失效了，到「我的」重新打開', 'Friend notifications stopped working. Turn them on again under Me')); return; }
    if (S.mine.pk && localStorage.getItem(FR_NOTIFY + '.ep') === sub.endpoint && (localStorage.getItem(FR_NOTIFY + '.lang') || 'zh') === LANG) return;
    await frSeal();
  } catch (e) { /* 下次再試 */ }
}
// 貼了貼紙：請後端通知對方（對方沒開通知就不送）
async function nudgeFriend(to, k, s, seal) {
  if (!seal || !window.cloud) return;
  try {
    const token = await window.cloud.idToken();
    await aiFetch('/friend/nudge', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ to, seal, s, k }),
    }, true);
  } catch (e) { /* 沒送到就算了，對方打開 App 還是看得到 */ }
}
document.addEventListener('change', (e) => { if (e.target.id === 'fr-notify') setFrNotify(e.target); });

/* =========================================================
 * 好友分頁：列表、一個好友的詳細紀錄（訓練 / 進步 / 飲食）、分享設定
 * ========================================================= */
let frView = null;   // 正在看哪個好友（uid）
let frSub = 'train'; // train | prog | diet
const FR_ME = '@me';  // frView 是這個 = 預覽好友看到的我
let frPreview = false;

function renderFriends() {
  frPreview = frView === FR_ME;
  return frView ? friendDetailHtml(frView) : friendsPageHtml();
}

function shareSettingsHtml(s) {
  return `
    <label class="feat-row fr-set-row">
      <span class="feat-main"><b>${L(`分享飲食`, `Share food`)}</b><small>${L(`最近 ${DIET_SHARE_DAYS} 天吃了什麼、熱量和三大營養素`, `What you ate in the last ${DIET_SHARE_DAYS} days, calories and macros`)}</small></span>
      <input type="checkbox" class="switch" id="fr-share-diet" role="switch"${s.mine.sd ? ' checked' : ''}${s.mineReady ? '' : ' disabled'}>
    </label>
    <p class="small muted fr-set-note">${L(`訓練一定會分享（每一組、進步、每週訓練量）。體重、備註和餐點照片不會分享（照片只存在你的手機）。`, `Workouts are always shared (every set, improvements, weekly volume). Weight, notes and meal photos are never shared (photos stay on your phone).`)}</p>
    ${s.bigDenied ? L('<p class="small fr-warn">資料庫規則還沒更新：好友現在只看得到精簡版（哪天練、幾組、幾分鐘）。更新規則後重新打開 App 就會補上。</p>', '<p class="small fr-warn">The database rules haven\'t been updated, so friends only see a summary (which days, sets and minutes). Reopen the app after the rules are updated.</p>') : ''}`;
}

document.addEventListener('change', (e) => {
  const id = e.target.id;
  if (id !== 'fr-share-diet' && id !== 'fr-share-photo') return;
  const S = window.cloud && window.cloud.social;
  if (!S) return;
  const on = e.target.checked;
  const fields = id === 'fr-share-diet' ? { sd: on, ...(on ? {} : { sp: false }) } : { sp: on };
  e.target.disabled = true;
  S.setShare(fields).then(() => {
    toast(id === 'fr-share-diet' ? (on ? L('好友看得到你的飲食了', 'Friends can see your food now') : L('好友看不到你的飲食了', 'Friends can\'t see your food now')) : (on ? L('好友看得到餐點照片了', 'Friends can see meal photos now') : L('好友看不到餐點照片了', 'Friends can\'t see meal photos now')));
    socialChanged();
  }, (err) => { e.target.checked = !on; e.target.disabled = false; toast(err && err.say ? err.say : L('沒有改成功，等一下再試一次', 'That didn\'t save. Try again in a moment')); });
});

const wkLabel = (key) => { const d = dateFromKey(key); return `${d.getMonth() + 1}/${d.getDate()}`; };
const setsText = (sets, u) => sets.map(([w, r, d]) => `${w ? `${fmtW(w)}×` : ''}${r}${d && d.length ? `（${d.map(([dw, dr]) => `${dw ? `${fmtW(dw)}×` : ''}${dr}`).join(L('、', ', '))}）` : ''}`).join(L('、', ', ')) + (sets.some(([w]) => w) ? ` ${u}` : '');

function friendDetailHtml(uid) {
  const S = window.cloud && window.cloud.social.get();
  const me = uid === FR_ME;
  // 預覽：用跟放上去的一模一樣的摘要，經過好友那邊同樣的清理
  const l = !S ? null : me ? (S.mineReady ? { uid: S.uid, name: S.nick } : null) : S.links.find((x) => x.ok && x.uid === uid);
  if (!l) { frView = null; frPreview = false; return friendsPageHtml(); }
  const sh = me ? cleanShared(JSON.parse(JSON.stringify(S.bigDenied ? { ...sharedSummary(), ...mineOut(S.mine) } : fullSummary(S.mine)))) : S.shared[uid];
  const name = esc(l.name);
  const back = backBtnHtml('fr-back', me ? L('好友', 'Friends') : L('所有好友', 'All friends'))
    + (me ? `<div class="card frd-preview"><b>${L(`👀 這是好友看到的你`, `👀 This is what friends see`)}</b><p class="small">${L(`所有好友看到的都一樣。看不到：體重、餐點和動作的備註`, `Every friend sees the same thing. Hidden: weight, and notes on meals and exercises`)}${sh && sh.diet ? (sh.diet.ph ? '' : L('、餐點照片', ', meal photos')) : L('、飲食', ', food')}${L(`。要改分享什麼：「我的」→ 好友設定。`, `. To change what you share: Me → Friend settings.`)}</p></div>` : '');
  const note = sh && sh.note && Date.now() - sh.note.at < NOTE_TTL ? sh.note : null;
  const base = frDetailBase;
  const lastDay = sh && sh.list && sh.list.find((x) => x.k === 's' || x.k === 'a');
  const can = !(me || frPreview || S.stDenied);
  // 多久沒練了：戳一下那列用
  const idle = !lastDay ? L(`最近 ${SHARED_DAYS} 天都沒練`, `No workouts in ${SHARED_DAYS} days`) : lastDay.d === ymd(Date.now()) ? L('今天練過了', 'Trained today') : L(`上次練是${daysAgo(dateFromKey(lastDay.d))}`, `Last workout: ${daysAgo(dateFromKey(lastDay.d)).toLowerCase()}`);
  const goalRows = goalRowsHtml(l.uid, name, sh, can) + liftRowsHtml(l.uid, sh, can);
  const acts = !can ? (goalRows ? `<div class="card frd-acts">${goalRows}</div>` : '') : `
    <div class="card frd-acts">
      <div class="frd-acts-t">${L(`給${name}貼貼紙`, `Send ${name} a sticker`)} <small class="muted">${L(`點一下就送出，只有對方看得到`, `One tap sends it. Only they can see it`)}${sh && sh.pk ? L('，對方會收到通知', '. They\'ll get a notification') : ''}</small></div>
      ${goalRows}
      ${note ? actRowHtml(l.uid, `n${note.at}`, 'note', `${emo('💬 ')}${L('便利貼', 'Their note')}`, esc(note.t)) : ''}
      ${actRowHtml(l.uid, `p${ymd(Date.now())}`, 'poke', `${emo('👉 ')}${lastDay && lastDay.d === ymd(Date.now()) ? L('戳一下', 'Poke') : L('戳一下，提醒去練', 'Poke them to go train')}`, idle)}
    </div>`;
  const got = me ? [] : toMeOf(l.uid);
  const head = `
    <div class="frd-head"><span class="fr-ava" aria-hidden="true">${esc([...l.name][0] || '？')}</span><b>${name}</b></div>
    ${note ? `<div class="fr-bubble${note.at > base ? ' new' : ''}"><p>${esc(note.t)}</p><div class="fr-bubble-foot"><small>${me ? L('我的便利貼', 'My note') : L('便利貼', 'Note')} · ${agoText(note.at)}</small></div></div>` : ''}
    ${acts}
    ${got.length ? `<div class="card fr-got"><div class="fr-got-t">${L(`${name}給你的貼紙`, `Stickers from ${name}`)}</div>${got.slice(0, 3).map((x) => `<div class="fr-got-row${x.at > base ? ' new' : ''}">${stChip(x.s)}<small>${stWhere(x.k)} · ${agoText(x.at)}</small></div>`).join('')}${got.length > 3 ? `<details class="fr-got-more"><summary>${L(`還有 ${got.length - 3} 張`, `${got.length - 3} more`)}</summary>${got.slice(3).map((x) => `<div class="fr-got-row${x.at > base ? ' new' : ''}">${stChip(x.s)}<small>${stWhere(x.k)} · ${agoText(x.at)}</small></div>`).join('')}</details>` : ''}</div>` : ''}`;
  if (sh === undefined) return `${back}${head}<div class="card empty"><b>${L(`載入中…`, `Loading…`)}</b></div>${me ? '' : delBtn(l)}`;
  if (!sh) return `${back}${head}<div class="card empty"><b>${L(`還沒有資料`, `No data yet`)}</b>${L(`對方下次打開 Fit App 就會有`, `It'll show up next time they open Fit App`)}</div>${me ? '' : delBtn(l)}`;
  if (sh.ver !== 2 && me) return `${back}${head}<div class="card empty"><b>${L(`好友現在只看得到精簡版`, `Friends only see a summary for now`)}</b>${L(`資料庫規則還沒更新：好友只看得到哪天練了什麼、幾組、幾分鐘`, `The database rules haven't been updated, so friends only see which days, what, how many sets and minutes`)}</div>`;
  if (sh.ver !== 2) return `${back}${head}<div class="card empty"><b>${L(`還看不到${name}的詳細紀錄`, `Can't see ${name}'s details yet`)}</b>${S.bigDenied ? L('資料庫規則還沒更新，更新後兩邊都重新打開 App', 'The database rules haven\'t been updated. After updating, reopen the app on both phones') : L('請對方把 Fit App 完全關掉再打開一次', 'Ask them to fully close Fit App and open it again')}</div>${delBtn(l)}`;
  const subs = [['train', L('訓練', 'Workouts')], ['prog', L('進步', 'Progress')], ...(sh.diet ? [['diet', L('飲食', 'Food')]] : [])];
  if (!subs.some(([k]) => k === frSub)) frSub = 'train';
  const seg = `<div class="seg frd-seg" role="tablist">${subs.map(([k, t]) => `<button type="button" role="tab" aria-selected="${k === frSub}" class="${k === frSub ? 'active' : ''}" data-action="fr-sub" data-v="${k}">${t}</button>`).join('')}</div>`;
  const body = frSub === 'prog' ? friendProgHtml(sh) : frSub === 'diet' ? friendDietHtml(l.uid, sh) : friendTrainHtml(l.uid, l, sh);
  return `${back}${head}${seg}${body}${sh.diet || !me ? '' : `<p class="small muted frd-foot">${L('你', 'You')}${L(`沒有分享飲食。`, ` didn't share food.`)}</p>`}${me ? '' : delBtn(l)}`;
}

const delBtn = (l) => `<div class="frd-del"><button type="button" class="link-btn small fr-del" data-action="fr-remove" data-id="${esc(l.id)}">${L(`移除好友 ${esc(l.name)}`, `Remove friend ${esc(l.name)}`)}</button></div>`;
function friendTrainHtml(uid, l, sh) {
  const w = sh.wk[sh.wk.length - 1] || { n: 0, sets: 0, vol: 0, g: {} };
  const mon = ymd(startOfWeek(Date.now()));
  const done = sh.list.filter((x) => (x.k === 's' || x.p) && x.d >= mon).length;
  // 已經連續幾週達標：本週達標才算本週，往前看到沒達標那週為止（對方只分享最近 12 週）
  let streak = sh.goal && done >= sh.goal ? 1 : 0, full = !!sh.goal;
  for (let i = sh.wk.length - 2; i >= 0 && full; i--) { if (sh.wk[i].n >= sh.goal) streak++; else full = false; }
  const maxSets = Math.max(1, ...sh.wk.map((x) => x.sets));
  const weeks = sh.wk.map((x, i) => `<div class="frd-wk${i === sh.wk.length - 1 ? ' now' : ''}" title="${L(`${wkLabel(x.w)} 那週 ${x.sets} 組`, `Week of ${wkLabel(x.w)}: ${x.sets} sets`)}"><span class="num">${x.sets || ''}</span><i style="height:${Math.round((x.sets / maxSets) * 100)}%"></i><small>${i === sh.wk.length - 1 ? L('本週', 'This week') : wkLabel(x.w)}</small></div>`).join('');
  const g4 = {};
  for (const x of sh.wk.slice(-4)) for (const [k, v] of Object.entries(x.g)) g4[k] = (g4[k] || 0) + v;
  const groups = Object.entries(g4).sort((a, b) => b[1] - a[1]);
  const gmax = groups.length ? groups[0][1] : 1;
  const bars = groups.map(([g, v]) => `<div class="bar-row"><span>${esc(groupName(g))}</span><div class="bar-track"><div class="bar" style="width:${(v / gmax) * 100}%"></div></div><span class="v">${v}</span></div>`).join('');
  return `
    <div class="stats frd-stats${sh.goal ? ' two' : ''}">
      ${sh.goal ? '' : `<div class="stat"><div class="v num">${done}<span class="muted" style="font-size:calc(14px * var(--fs))"></span></div><div class="k">${L(`本週次數`, `Workouts this week`)}</div></div>`}
      <div class="stat"><div class="v num">${streak}${full && streak >= 12 ? '+' : ''}<span class="muted" style="font-size:calc(14px * var(--fs))"> ${L(`週`, `wk`)}</span></div><div class="k">${L(`連續達標`, `Weeks on target`)}</div></div>
      <div class="stat"><div class="v num">${w.vol >= 10000 ? `${r1(w.vol / 1000)}k` : w.vol}</div><div class="k">${L(`本週訓練量 ${sh.vu}`, `Volume this week ${sh.vu}`)}</div></div>
    </div>
    <div class="section-title">${L(`最近 12 週的組數`, `Sets in the last 12 weeks`)}</div>
    <div class="card frd-weeks">${weeks}</div>
    ${bars ? `<div class="section-title">${L(`近 4 週各肌群組數`, `Sets per muscle group, last 4 weeks`)}</div><div class="card bars">${bars}</div>` : ''}`;
}

function sparkSvg(p) {
  if (p.length < 2) return '';
  const ws = p.map((q) => q[1]), lo = Math.min(...ws), hi = Math.max(...ws), span = hi - lo || 1;
  const W = 300, H = 60;
  const xy = p.map((q, i) => [(i / (p.length - 1)) * (W - 12) + 6, H - 8 - ((q[1] - lo) / span) * (H - 22)]);
  return `<svg class="frd-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy.map((c) => c.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>${xy.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5"/>`).join('')}</svg>`;
}
function friendProgHtml(sh) {
  if (!sh.prog.length) return L('<div class="card empty"><b>最近 12 週沒有重訓紀錄</b></div>', '<div class="card empty"><b>No weight training in the last 12 weeks</b></div>');
  const rows = sh.prog.filter((e) => e.p.length).map((e) => {
    const last = e.p[e.p.length - 1], first = e.p[0];
    const bw = e.p.every((q) => !q[1]), i = bw ? 2 : 1; // 徒手的動作比次數
    return { e, last, first, bw, i, diff: r1(last[i] - first[i]) };
  }).sort((a, b) => b.last[0].localeCompare(a.last[0]) || b.diff - a.diff);
  const up = rows.filter((r) => r.diff > 0 && !r.bw).length;
  // 最近一次練這個動作的每一組（從訓練紀錄找）
  const setsOf = (name) => {
    for (let i = 0; i < sh.list.length; i++) {
      const ex = (sh.xs[i] || []).filter(([n]) => n === name);
      if (ex.length) return { d: sh.list[i].d, sets: ex.flatMap((x) => x[2]), u: ex[0][1] };
    }
    return null;
  };
  const items = rows.map(({ e, last, first, diff, bw, i }) => {
    const s = setsOf(e.n), u = bw ? L('下', 'reps') : e.u;
    return `
      <details class="frd-prog">
        <summary>
          <span class="frd-prog-name"><b>${esc(e.n)}</b><small class="muted">${md(dateFromKey(last[0]))}</small></span>
          <span class="frd-prog-now num">${last[1] ? `<b>${fmtW(last[1])}</b> ${e.u} × ${last[2]}` : `<b>${last[2]}</b> ${L('下', 'reps')}`}</span>
          <span class="frd-diff num${diff > 0 ? ' up' : diff < 0 ? ' down' : ''}">${e.p.length < 2 ? L('新', 'New') : diff > 0 ? `+${fmtW(diff)}` : diff < 0 ? fmtW(diff) : L('持平', 'Same')}</span><span class="chev" aria-hidden="true">›</span>
        </summary>
        <div class="frd-prog-more">
          ${s ? `<p class="small"><b>${L(`${md(dateFromKey(s.d))} 每一組`, `${md(dateFromKey(s.d))} every set`)}</b><br><span class="num">${esc(setsText(s.sets, s.u))}</span></p>` : ''}
          ${e.p.length > 1 ? `${sparkSvg(e.p.map((q) => [q[0], q[i]]))}<p class="small muted num">${L(`${md(dateFromKey(first[0]))} ${fmtW(first[i])} ${u} → 現在 ${fmtW(last[i])} ${u}，練了 ${e.p.length} 次`, `${md(dateFromKey(first[0]))} ${fmtW(first[i])} ${u} → now ${fmtW(last[i])} ${u}, trained ${e.p.length} times`)}</p>` : ''}
        </div>
      </details>`;
  }).join('');
  return `
    <div class="card frd-prog-sum"><b class="num">${up}</b><span>${L(`個動作最近 12 週變重了${up ? ' 💪' : ''}`, ` exercises got heavier in the last 12 weeks${up ? ' 💪' : ''}`)}</span></div>
    <div class="card list-card frd-prog-list">${items}</div>`;
}

function friendDietHtml(uid, sh) {
  const d = sh.diet;
  if (!d || !d.days.length) return `<div class="card empty"><b>${L(`最近 ${DIET_SHARE_DAYS} 天沒有飲食紀錄`, `No food logged in the last ${DIET_SHARE_DAYS} days`)}</b></div>`;
  return d.days.map((day) => {
    const pct = day.t ? Math.min(100, Math.round((day.k / day.t) * 100)) : 0;
    const meals = day.m.map((m) => `
      <div class="frd-meal">
        ${d.ph && m.ph ? `<img class="frd-ph" data-fuid="${esc(uid)}" data-fpid="${esc(m.ph)}" alt="">` : ''}
        <span class="frd-meal-main"><small class="muted">${esc(mealName(m.meal))}</small><b>${esc(m.name)}</b></span>
        <span class="num frd-meal-k">${m.kcal}<small> kcal</small></span>
      </div>`).join('');
    return `
      <div class="card frd-day">
        <div class="frd-day-head"><b>${esc(dayLabel(day.d))}</b><span class="num"><b>${day.k}</b>${day.t ? ` / ${day.t}` : ''} kcal</span></div>
        ${day.t ? `<div class="frd-kbar"><i style="width:${pct}%"></i></div>` : ''}
        <div class="small muted num frd-macro">${L(`蛋白質 ${fmtW(day.p)} g · 碳水 ${fmtW(day.c)} g · 脂肪 ${fmtW(day.f)} g`, `Protein ${fmtW(day.p)} g · Carbs ${fmtW(day.c)} g · Fat ${fmtW(day.f)} g`)}</div>
        ${meals}
      </div>`;
  }).join('');
}
// 好友的餐點照片：用到才去拿（對方沒分享照片的話規則會擋）
const frPhotoCache = new Map();
function hydrateFriendPhotos(root = document) {
  for (const img of root.querySelectorAll('img[data-fpid]:not([src])')) {
    const key = `${img.dataset.fuid}/${img.dataset.fpid}`;
    if (!frPhotoCache.has(key)) frPhotoCache.set(key, window.cloud.social.photo(img.dataset.fuid, img.dataset.fpid));
    frPhotoCache.get(key).then((v) => { if (v) img.src = v; else { img.classList.add('missing'); frPhotoCache.delete(key); } });
  }
}
