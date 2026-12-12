/* =========================================================
 * 分享訓練成果（畫成一張圖，傳 LINE）＋ 好友
 * - 分享圖沿用 diet.js 的畫圖工具和 openShare / shareGo
 * - 好友的雲端讀寫在 cloud.js（window.cloud.social），這裡只有整理資料和畫面
 * ========================================================= */

/* ---------- 一段期間練了什麼 ---------- */
const SHARE_PERIODS = [['today', '今天'], ['yesterday', '昨天'], ['week', '本週'], ['month', '本月']];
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
    vol: sessions.reduce((n, s) => n + sessionVolume(s, unit), 0),
    groups: Object.entries(groups).sort((x, y) => y[1] - x[1]),
    prs: periodPrs(sessions, a),
  };
}

const mdWeek = (t) => `${md(t)} 週${WEEKDAY[new Date(t).getDay()]}`;
function periodTitle(S) {
  if (S.kind === 'week') return `${md(S.from)} – ${md(addDays(S.to, -1))}`;
  if (S.kind === 'month') return `${S.from.getFullYear()} 年 ${S.from.getMonth() + 1} 月`;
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
  text(S.kind === 'day' ? '訓練成果' : S.kind === 'week' ? '這週的訓練成果' : '這個月的訓練成果', IN, y, '--ink-3', 700, 34);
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
    S.kind === 'day' ? [String(S.sessions.reduce((n, s) => n + s.items.length, 0)), '動作'] : [String(S.sessions.length), S.kind === 'week' ? `次（目標 ${perWeek()}）` : '次'],
    [String(S.sets), '組'],
    [S.min >= 600 ? fmtW(Math.round(S.min / 6) / 10) : String(S.min), S.min >= 600 ? '小時' : '分鐘'],
    [fmtVolume(S.vol), `訓練量 ${S.unit}`],
  ] : [[String(S.acts.length), '次運動'], [String(acts), '分鐘']];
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
    ['一', '二', '三', '四', '五', '六', '日'].forEach((w, i) => text(w, IN + i * (size + cg) + size / 2, y + 30, '--ink-3', 700, 30, 'center'));
    y += 50;
    const first = S.kind === 'week' ? S.from : startOfWeek(S.from);
    let row = 0;
    for (let d = new Date(first), i = 0; d < S.to; d = addDays(d, 1), i++) {
      row = Math.floor(i / 7);
      if (d >= S.from) cell(IN + (i % 7) * (size + cg), y + row * (size + cg), size, d, String(d.getDate()));
    }
    y += (row + 1) * (size + cg) + 40;
  }

  // 新紀錄
  if (S.prs.length) {
    const list = S.prs.slice(0, 6);
    const h = 84 + list.length * 58 + (S.prs.length > 6 ? 50 : 0) + 14;
    box(IN, y, IW, h, 30, cssVar('--surface-2'));
    text(`🏆 新紀錄 ${S.prs.length} 個`, IN + 32, y + 62, '--accent', 800, 38);
    list.forEach((p, i) => {
      const py = y + 120 + i * 58;
      const val = `${fmtW(p.prev)} → ${fmtW(p.w)} ${exUnit(p.id)}`;
      text(val, W - IN - 32, py, '--ink', 800, 36, 'right');
      const vw = ctx.measureText(val).width;
      font(700, 36);
      text(fitText(ctx, exById(p.id).name, IW - 64 - vw - 24), IN + 32, py, '--ink-2', 700, 36);
    });
    if (S.prs.length > 6) text(`還有 ${S.prs.length - 6} 個`, IN + 32, y + 120 + 6 * 58, '--ink-3', 600, 30);
    y += h + 40;
  }

  if (S.kind === 'day') {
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
        text(`${it.sets.length} 組`, W - IN, y, '--ink-3', 700, 32, 'right');
        const u = exUnit(it.exId);
        const sets = it.sets.map((x) => setText(x, (w) => convert(w, itUnit(s, it), u)));
        sets[sets.length - 1] += ` ${u}`;
        y = wrap(sets, '、', IN, y + 52, IW, '--ink-2', 600, 34, 46) - 14;
      }
      y += 44;
    }
  } else if (S.groups.length) {
    text('各肌群組數', IN, y + 34, '--ink-3', 700, 34);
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
    const list = S.kind === 'day' ? S.acts.map((a) => [`${actType(a).ico} ${actName(a)}`, [a.min ? `${a.min} 分` : '', actDistText(a)].filter(Boolean).join(' · ')])
      : Object.values(S.acts.reduce((m, a) => { const k = actName(a); (m[k] = m[k] || { a, n: 0, min: 0 }).n++; m[k].min += a.min; return m; }, {}))
        .map((x) => [`${actType(x.a).ico} ${actName(x.a)}`, `${x.n} 次 · ${x.min} 分`]);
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
  const head = `${periodTitle(S)} 訓練成果`;
  const sum = S.sessions.length ? `${S.sessions.length} 次 · ${S.sets} 組 · ${S.min} 分鐘 · 訓練量 ${fmtVolume(S.vol)} ${S.unit}` : '';
  const acts = S.acts.length ? `其他運動 ${S.acts.length} 次 · ${S.acts.reduce((n, a) => n + a.min, 0)} 分` : '';
  const prs = S.prs.slice(0, 6).map((p) => `🏆 ${exById(p.id).name} ${fmtW(p.prev)} → ${fmtW(p.w)} ${exUnit(p.id)}`);
  return [head, sum, acts, ...prs, '（Fit App）'].filter(Boolean).join('\n');
}

const hasTrained = (S) => S.sessions.length || S.acts.length;
let shareSeq = 0;
// 沒指定就挑最近有練的：今天 → 昨天 → 本週 → 本月
async function openTrainShare(period) {
  const seq = ++shareSeq;
  if (!period) period = (SHARE_PERIODS.find(([p]) => hasTrained(periodStats(p))) || ['today'])[0];
  const S = periodStats(period);
  const seg = `<div class="seg share-seg" role="group" aria-label="要分享的期間">${SHARE_PERIODS.map(([v, l]) => `<button type="button" class="${v === period ? 'active' : ''}" aria-pressed="${v === period}" data-action="train-share" data-v="${v}">${l}</button>`).join('')}</div>`;
  if (!hasTrained(S)) {
    const label = (SHARE_PERIODS.find(([v]) => v === period) || ['', '這天'])[1];
    openModal(`
      <div class="row"><h2 style="margin:0">分享</h2><span class="spacer"></span>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
      ${seg}
      <div class="empty"><b>${label}還沒有訓練紀錄</b>選別的期間看看</div>`);
    return;
  }
  const canvas = await trainCard(S);
  if (seq !== shareSeq) return; // 已經點了別的期間
  await openShare(canvas, trainShareText(S), `FitApp_訓練_${ymd(S.from)}${S.kind === 'day' ? '' : `_${S.kind}`}.jpg`, false, seg);
}

/* =========================================================
 * 好友：互加之後看得到彼此「什麼時候練、練哪天、幾組、幾分鐘、破紀錄的動作」
 * 不會給好友看：飲食、體重、照片、備註、每一組的重量
 * ========================================================= */
const SHARED_DAYS = 35, SHARED_RECENT = 12;

// 我要給好友看的摘要（寫進 shared/{uid}）
function sharedSummary() {
  const from = addDays(dayStart(Date.now()), -SHARED_DAYS).getTime();
  const list = [
    ...state.sessions.filter((s) => s.startedAt >= from && s.items.length).map((s) => ({
      t: s.startedAt, d: ymd(s.startedAt), k: 's', n: sessionDay(s).name, c: sessionDay(s).color,
      min: minutes(s.endedAt - s.startedAt), sets: sessionSetCount(s), pr: periodPrs([s], s.startedAt).map((p) => exById(p.id).name).slice(0, 5),
    })),
    ...(state.activities || []).filter((a) => a.date >= ymd(from)).map((a) => ({ t: dateFromKey(a.date).getTime(), d: a.date, k: 'a', n: `${actType(a).ico} ${actName(a)}`, min: a.min })),
  ].sort((a, b) => b.t - a.t).slice(0, 60);
  return { goal: perWeek(), list };
}

// 好友的摘要是外部資料：只留認得的欄位
function cleanShared(o) {
  const n = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : 0);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  if (!o || typeof o !== 'object' || !Array.isArray(o.list)) return null;
  return {
    goal: n(o.goal, 14),
    list: o.list.filter((x) => x && /^\d{4}-\d{2}-\d{2}$/.test(x.d)).slice(0, 60).map((x) => ({
      d: x.d, k: x.k === 'a' ? 'a' : 's', n: str(x.n, 24) || '訓練', c: Number.isInteger(x.c) && x.c >= 0 && x.c < DAY_COLORS ? x.c : null,
      min: n(x.min, 1440), sets: n(x.sets, 500), pr: Array.isArray(x.pr) ? x.pr.slice(0, 5).map((p) => str(p, 30)).filter(Boolean) : [],
    })),
  };
}

const friendReqs = () => { const s = window.cloud && window.cloud.social.get(); return s ? s.links.filter((l) => !l.ok && !l.mine).length : 0; };

function friendsLinkHtml() {
  const s = window.cloud && window.cloud.social.get();
  const reqs = friendReqs(), n = s ? s.links.filter((l) => l.ok).length : 0;
  return `
    <button type="button" class="card plan-link me-link" data-action="me-view" data-v="friends">
      <span class="plan-link-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M15.5 5.3a3.5 3.5 0 010 6.4M17.8 15c2 .8 3.3 2.500 3.700 5"/></svg></span>
      <span class="plan-link-main"><b>好友</b><span>${reqs ? `${reqs} 個人想加你好友` : n ? `${n} 位好友 · 看看大家這週練了沒` : '互加好友，看到彼此的訓練'}</span></span>
      ${reqs ? `<span class="fr-badge num">${reqs}</span>` : ''}
      <span class="chev" aria-hidden="true">›</span>
    </button>`;
}

const codeText = (c) => `${c.slice(0, 4)} ${c.slice(4)}`;

function friendCardHtml(l, shared) {
  const name = esc(l.name);
  const head = (sub) => `<div class="fr-head"><span class="fr-ava" aria-hidden="true">${esc([...l.name][0] || '？')}</span><div class="fr-name"><b>${name}</b><small>${sub}</small></div>
    <button type="button" class="link-btn small fr-del" data-action="fr-remove" data-id="${esc(l.id)}" aria-label="移除好友 ${name}">移除</button></div>`;
  if (shared === undefined) return `<div class="card fr-card">${head('載入中…')}</div>`;
  if (!shared) return `<div class="card fr-card">${head('還沒有資料，對方下次打開 Fit App 就會有')}</div>`;
  const mon = startOfWeek(Date.now());
  const today = ymd(Date.now());
  const days = Array.from({ length: 7 }, (_, i) => ymd(addDays(mon, i)));
  const done = shared.list.filter((x) => x.k === 's' && x.d >= days[0] && x.d <= days[6]).length;
  const last = shared.list[0];
  const dots = days.map((d, i) => {
    const x = shared.list.find((y) => y.d === d && y.k === 's') || shared.list.find((y) => y.d === d);
    const cls = !x ? '' : x.k === 'a' ? 'on act' : `on ${dayCls({ color: x.c })}`;
    return `<li><i class="${cls}${d === today ? ' today' : ''}" title="${esc(x ? x.n : '沒練')}"></i><span>${'一二三四五六日'[i]}</span></li>`;
  }).join('');
  const rows = shared.list.slice(0, SHARED_RECENT).map((x) => `
    <div class="fr-row"><span class="muted num">${md(dateFromKey(x.d))}</span><b>${esc(x.n)}</b><span class="muted num">${x.k === 's' ? `${x.sets} 組 · ` : ''}${x.min} 分</span>${x.pr.length ? `<small>🏆 ${x.pr.map(esc).join('、')}</small>` : ''}</div>`).join('');
  return `
    <div class="card fr-card">
      ${head(last ? `最近一次：${daysAgo(dateFromKey(last.d))} ${esc(last.n)}` : `最近 ${SHARED_DAYS} 天沒有紀錄`)}
      <div class="fr-week"><span>本週</span><b class="num">${done}</b><span class="num">/ ${shared.goal} 次</span>${shared.goal && done >= shared.goal ? '<em>達標 ✓</em>' : ''}</div>
      <ul class="fr-dots">${dots}</ul>
      ${rows ? `<details class="fr-more"><summary>最近的訓練</summary>${rows}</details>` : ''}
    </div>`;
}

function friendsPageHtml() {
  const back = '<button type="button" class="link-btn back-link" data-action="me-view" data-v="main">‹ 回到我的</button>';
  const s = window.cloud && window.cloud.social.get();
  if (!s) return `${back}<div class="card empty"><b>登入後才能加好友</b>到「我的」用 Google 或 Email 登入，對方也要登入</div>`;
  if (s.denied) return `${back}<div class="card empty"><b>好友功能還沒開通</b>資料庫的規則（firestore.rules）還沒更新，更新後重新打開 App 就能用</div>`;
  const reqs = s.links.filter((l) => !l.ok && !l.mine), sent = s.links.filter((l) => !l.ok && l.mine), ok = s.links.filter((l) => l.ok);
  return `
    ${back}
    ${reqs.length ? `<div class="section-title">想加你好友</div>
    <div class="card">${reqs.map((l) => `
      <div class="fr-req"><b>${esc(l.name)}</b><span class="spacer"></span>
        <button type="button" class="btn btn-ghost" data-action="fr-decline" data-id="${esc(l.id)}">拒絕</button>
        <button type="button" class="btn btn-primary" data-action="fr-accept" data-id="${esc(l.id)}">接受</button></div>`).join('')}</div>` : ''}
    ${ok.length ? `<div class="section-title">好友</div>${ok.map((l) => friendCardHtml(l, s.shared[l.uid])).join('')}` : ''}
    <div class="section-title">加好友</div>
    <div class="card fr-add">
      <label for="fr-code"><b>輸入對方的好友碼</b></label>
      <div class="row">
        <input class="inp" id="fr-code" maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="例如 ABCD 2345">
        <button type="button" class="btn btn-primary" data-action="fr-add">加好友</button>
      </div>
      <p class="small fr-msg" id="fr-msg" role="status"></p>
      ${sent.map((l) => `<div class="fr-req"><span><b>${esc(l.name)}</b> <small class="muted">等對方接受</small></span><span class="spacer"></span><button type="button" class="link-btn small" data-action="fr-decline" data-id="${esc(l.id)}">取消</button></div>`).join('')}
    </div>
    <div class="section-title">我的好友碼</div>
    <div class="card fr-mine">
      <div class="fr-code num">${s.code ? codeText(s.code) : '產生中…'}</div>
      <div class="btn-row">
        <button type="button" class="btn" data-action="fr-copy"${s.code ? '' : ' disabled'}>複製</button>
        <button type="button" class="btn btn-primary" data-action="fr-send"${s.code ? '' : ' disabled'}>傳給朋友</button>
      </div>
      <label class="setting fr-nick"><span>好友看到的名字</span><input class="inp" id="fr-nick" maxlength="20" value="${esc(s.nick)}"></label>
      <button type="button" class="link-btn small" data-action="fr-newcode">換一個好友碼</button>
    </div>
    <p class="small muted fr-note">好友看得到：哪天練、練哪個課表、幾組、幾分鐘、破紀錄的動作名稱，還有其他運動。<br>看不到：飲食、體重、照片、備註、每組的重量。移除好友後，雙方馬上看不到對方。</p>`;
}

// 好友碼給人看的時候中間有空格；0/O、1/I 這種容易看錯的字本來就不會出現
const normCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function socialAction(action, el) {
  const S = window.cloud && window.cloud.social;
  if (!S || !S.get()) { toast('先登入雲端同步'); return; }
  const say = (m) => { const e = $('#fr-msg'); if (e) e.textContent = m; else toast(m); };
  const fail = (e) => (e && e.say) || (navigator.onLine ? '沒有成功，等一下再試一次' : '沒有網路，連上再試');
  const link = S.get().links.find((l) => l.id === el.dataset.id);
  try {
    if (action === 'fr-add') {
      const code = normCode($('#fr-code').value);
      if (code.length !== 8) { say('好友碼是 8 個英文和數字'); return; }
      el.disabled = true;
      const r = await S.request(code);
      toast(r.ok ? `你和${r.name}是好友了` : `已送出，等${r.name}接受`);
      const box = $('#fr-code'); if (box) { box.value = ''; box.blur(); }
      socialChanged();
    } else if (action === 'fr-accept' && link) {
      el.disabled = true;
      await S.accept(link.id);
      toast(`你和${link.name}是好友了`);
    } else if (action === 'fr-decline' && link) {
      el.disabled = true;
      await S.remove(link.id);
    } else if (action === 'fr-remove' && link) {
      if (!(await confirmDialog(`移除好友「${link.name}」？`, '移除後雙方都看不到對方的訓練，要再加一次好友才會恢復。', '移除', true))) return;
      await S.remove(link.id);
      toast('已移除');
    } else if (action === 'fr-newcode') {
      if (!(await confirmDialog('換一個好友碼？', '舊的好友碼會馬上失效，已經加的好友不受影響。', '換新的'))) return;
      await S.newCode();
      toast('換好了');
    } else if (action === 'fr-copy') {
      try { await navigator.clipboard.writeText(codeText(S.get().code)); toast('已複製好友碼'); } catch (e) { toast('不能自動複製，長按好友碼來複製'); }
    } else if (action === 'fr-send') {
      const text = `加我 Fit App 好友！\n好友碼：${codeText(S.get().code)}\n打開 Fit App →「我的」→「好友」→ 輸入好友碼\n${location.origin}${location.pathname}`;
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
  window.cloud.social.setNick(v).then(() => toast('名字改好了'), () => toast('沒有改成功，等一下再試一次'));
});

// cloud.js 的好友資料有變：在「我的」才需要重畫；正在打好友碼 / 名字、開著視窗時先不動
function socialChanged() {
  if (tab !== 'me' || planEditing || meView === 'plan') return;
  const a = document.activeElement;
  const typed = $('#fr-code') && $('#fr-code').value; // 打到一半的好友碼不能被重畫清掉
  if (typed || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || $('#modal').open) { socialChanged.wait = true; return; }
  render();
}
const socialRetry = () => setTimeout(() => { if (socialChanged.wait) { socialChanged.wait = false; socialChanged(); } }, 400); // 等點擊先做完再重畫
document.addEventListener('focusout', socialRetry);
document.addEventListener('close', socialRetry, true); // 視窗關掉
