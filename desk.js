/* =========================================================
 * 電腦版：寬螢幕把一頁的內容分成兩欄（選單移到左邊是 style.css 做的）
 * 各頁照常畫成一長條（手機版就是這樣），畫完再由 render() 呼叫 deskLayout() 搬進兩欄，手機完全不受影響
 * ========================================================= */
const deskMq = matchMedia('(min-width: 1080px) and (min-height: 480px)');
// 電腦寬度（≥900px，選單在左邊）介面文字不放 emoji，比較有質感；手機照舊，輸出的文字跟以前一字不差
const deskWideMq = matchMedia('(min-width: 900px) and (min-height: 480px)');
const emo = (e) => (deskWideMq.matches ? '' : e);
// 留在最上面、橫跨兩欄的：切換列、日期、打招呼、數字摘要
const DESK_FULL = '.dk-head, .dk-prof, .data-seg, .diet-nav, .hello, .mascot-banner, .data-say, .grp-tabs, .chips-wrap, .an-weeks, .an-stats, .ov-vs, .back-link, .plan-wrap';
// 指定右欄從哪一塊開始；沒指定的頁面照高度對半分
const DESK_SPLIT = {
  diet: (b) => b.matches('.title-row'),
  train: (b) => b.matches('.section-title'),
  hist: (b) => b.matches('.section-title') && !b.nextElementSibling.querySelector('.heat, .heat-wrap, [class*="heat"]'),
  ex: (b) => b.matches('.section-title'),
  friend: (b) => b.matches('.frd-seg'), // 切換鈕跟它的內容放同一欄
};

function deskPage() {
  if (tab === 'train') return state.active ? '' : 'train';
  if (tab === 'data') return dataView === 'train' ? 'hist' : dataView === 'diet' ? 'dstat' : dataView === 'body' ? 'body' : progressEx && progressEx !== AN ? 'ex' : 'exov';
  if (tab === 'me') return planEditing ? '' : meView === 'plan' ? 'plan' : 'me';
  if (tab === 'friends') return frView ? 'friend' : '';
  return tab;
}

// 標題和它下面的內容算一塊，不會被拆到兩欄
function deskBlocks(nodes) {
  const out = [];
  for (const n of nodes) {
    const last = out[out.length - 1];
    if (last && last[0].matches('.section-title')) { if (!n.matches('.section-title')) { last.push(n); continue; } }
    out.push([n]);
  }
  return out;
}
function deskHalf(blocks) { // 由上往下切一刀，讓兩欄差不多高（閱讀順序不變）
  const h = blocks.map((b) => b[b.length - 1].offsetTop + b[b.length - 1].offsetHeight - b[0].offsetTop + 12);
  const all = h.reduce((a, x) => a + x, 0);
  let left = 0, best = 1, diff = Infinity;
  for (let i = 1; i < blocks.length; i++) {
    left += h[i - 1];
    if (Math.max(left, all - left) < diff) { diff = Math.max(left, all - left); best = i; }
  }
  return best;
}
function deskColumns(parent, left, right) {
  const box = document.createElement('div');
  box.className = `desk-cols desk-${deskPage()}`;
  for (const list of [left, right]) {
    const col = document.createElement('div');
    col.className = 'desk-col';
    col.append(...list);
    box.append(col);
  }
  parent.append(box);
}

function deskLayout() {
  const view = $('#view'), page = deskPage();
  document.body.classList.toggle('desk-one', !page); // 專心做一件事的畫面：單欄置中
  if (deskMq.matches && !$('#view > .dk-head')) view.insertAdjacentHTML('afterbegin', deskHeadHtml()); // 統計、我的、好友的頁首
  document.body.classList.toggle('dk-page', !!$('#view > .dk-head')); // 有自己的頁首：藏起原本的
  if (!deskMq.matches || !page || $('#view > .dk')) return; // 飲食、運動的儀表板不用分欄
  if (page === 'dstat') { // 整頁是一張大卡：圖表放左邊，數字和體重放右邊
    const card = $('.overview', view);
    const right = [$('.ov-stats', card), $('.w-trend', card)];
    deskColumns(card, [...card.children].slice(1).filter((n) => !right.includes(n)), right);
    return;
  }
  const rest = [...view.children].filter((n) => !n.matches(DESK_FULL) && !(page === 'hist' && n.matches('.stats')));
  if (rest.length < 2) return;
  const split = DESK_SPLIT[page];
  let blocks = deskBlocks(rest);
  let at = split ? blocks.findIndex((b) => split(b[0])) : deskHalf(blocks);
  if (at < 1) at = deskHalf(blocks);
  if (at < 1 || at >= blocks.length) return;
  deskColumns(view, blocks.slice(0, at).flat(), blocks.slice(at).flat());
}

// 拉寬、拉窄視窗跨過界線：重畫（正在打字或開著視窗時等下一次）
deskMq.addEventListener('change', () => {
  const a = document.activeElement;
  if ($('#modal').open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  render();
});
deskWideMq.addEventListener('change', () => {
  const a = document.activeElement;
  if ($('#modal').open || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  render();
});

/* =========================================================
 * 電腦版專屬畫面（≥1080px）：飲食、運動兩頁改成儀表板
 * 手機版的畫面是一長條卡片；電腦上改成「頁首（標題＋動作按鈕）→ 一排數字 → 分欄面板」
 * renderDiet()、pickerHtml() 在電腦寬度改呼叫這裡（手機完全不經過）
 * ========================================================= */
const deskView = () => deskMq.matches;
const dkBar = (v, max, cls = '') => `<div class="dk-bar ${cls}"><i style="width:${Math.min(100, (v / Math.max(1, max)) * 100)}%"></i></div>`;
const DK_ICO = {
  weight: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0L5 8zM19 8l-2.5 6a3 3 0 0 0 5 0L19 8z"/></svg>',
  cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  past: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15h6M12 12v6"/></svg>',
  run: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="14.5" cy="4.5" r="2"/><path d="M7 21l3-6 3 2v5M13 17l-1.5-5.5 4.5 1.5 2.5 2.5M11.5 11.5L8 13 6 10.5M15.5 9.5l-4 2"/></svg>',
};
const dkDateLine = (d) => L(`${d.getMonth() + 1} 月 ${d.getDate()} 日 · 週${WEEKDAY[d.getDay()]}`, `${WEEKDAY[d.getDay()]}, ${MONTHS_EN[d.getMonth()]} ${d.getDate()}`);

function dietDeskHtml(o) {
  const { key, today, dt, tg, tot, over, deficit, weekDef, w, meals, mealRows } = o;
  const left = tg.kcal - tot.kcal;
  const sign = (n) => `${n > 0 ? '+' : ''}${fmtW(n)}`;
  // 最近 7 天的熱量（虛線是當天目標）
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(key, i - 6));
  const mx = Math.max(1, ...days.map((k) => Math.max(totalsOn(k).kcal, targetsFor(k).kcal))) * 1.08;
  const week = days.map((k) => {
    const t = totalsOn(k), g = targetsFor(k), d = dateObj(k);
    return `<div class="dk-wcol${k === key ? ' on' : ''}" title="${d.getMonth() + 1}/${d.getDate()} · ${fmtW(Math.round(t.kcal))} / ${g.kcal} kcal">
      <div class="dk-wbar"><i style="height:${(t.kcal / mx) * 100}%"></i><u style="bottom:${(g.kcal / mx) * 100}%"></u></div>
      <small>${WEEKDAY[d.getDay()]}</small></div>`;
  }).join('');
  const macros = MACROS.map(({ k, label, cls }) => {
    const lf = tg[k] - tot[k];
    return `
      <div class="dk-kpi ${cls}">
        <span class="dk-label"><i class="dk-dot"></i>${label}</span>
        <div class="dk-val"><b class="num">${fmtW(r1(tot[k]))}</b><small>/ ${tg[k]} g</small></div>
        ${dkBar(tot[k], tg[k])}
        <span class="dk-foot">${lf > 0 ? L(`還差 ${fmtW(r1(lf))} g`, `${fmtW(r1(lf))} g to go`) : L('已達標', 'Target reached')}${k === 'c' && tot.s ? L(` · 其中糖 ${fmtW(r1(tot.s))} g`, ` · sugar ${fmtW(r1(tot.s))} g`) : ''}</span>
      </div>`;
  }).join('');
  return `
    <div class="dk-head">
      <div class="dk-title"><h1>${L('飲食', 'Food')}</h1><p>${dkDateLine(dateObj(key))}${key === today ? '' : ` · <button type="button" class="link-btn" data-action="diet-today">${L('回到今天', 'Back to today')}</button>`}</p></div>
      <div class="dk-acts">
        <div class="dk-pager">
          <button type="button" class="icon-btn" data-action="diet-prev" aria-label="${L('前一天', 'Previous day')}">‹</button>
          <label class="cal-btn dk-cal" aria-label="${L('選擇日期', 'Pick a date')}">${DK_ICO.cal}<span>${dayLabel(key)}</span><input type="date" id="diet-date-input" value="${key}" max="${today}"></label>
          <button type="button" class="icon-btn" data-action="diet-next" aria-label="${L('後一天', 'Next day')}"${key >= today ? ' disabled' : ''}>›</button>
        </div>
        <button type="button" class="btn" data-action="diet-weight-open">${DK_ICO.weight}${L('記體重', 'Log weight')}</button>
        <button type="button" class="btn btn-primary" data-action="diet-add">${DK_ICO.plus}${L('新增飲食紀錄', 'Add food')}</button>
      </div>
    </div>
    <div class="dk">
      <div class="dk-kpis">
        <div class="dk-kpi dk-focus">
          <span class="dk-label">${key === today ? L('今天吃了', 'Eaten today') : L('這天吃了', 'Eaten this day')}</span>
          <div class="dk-val"><b class="num${over ? ' over' : ''}">${fmtW(Math.round(tot.kcal))}</b><small>/ ${fmtW(tg.kcal)} kcal</small></div>
          ${dkBar(tot.kcal, tg.kcal, over ? 'over' : '')}
          <span class="dk-foot">${over ? L(`超過 <b class="num">${fmtW(Math.round(-left))}</b> kcal`, `<b class="num">${fmtW(Math.round(-left))}</b> kcal over`) : L(`還可以吃 <b class="num">${fmtW(Math.round(left))}</b> kcal`, `<b class="num">${fmtW(Math.round(left))}</b> kcal left`)}</span>
        </div>
        ${macros}
      </div>
      <div class="dk-grid">
        <section class="dk-panel">
          <div class="dk-panel-h"><h2>${L('當日餐點', 'Meals')}</h2>${meals.length ? `<span class="dk-panel-sub">${L(`${meals.length} 筆`, `${meals.length} items`)}</span><span class="spacer"></span><button type="button" class="link-btn" data-action="diet-share-day">${L('分享這天', 'Share this day')}</button>` : ''}</div>
          ${meals.length ? `<div class="meal-list dk-meals">${mealRows}</div>`
            : `<div class="dk-empty"><b>${L('這天還沒有紀錄', 'Nothing logged this day')}</b><span>${L('拍照或輸入吃了什麼，熱量和營養素會自動算好', 'Snap a photo or type what you ate; calories and macros are worked out for you')}</span><button type="button" class="btn btn-primary" data-action="diet-add">${DK_ICO.plus}${L('新增第一筆', 'Add the first one')}</button></div>`}
        </section>
        <div class="dk-side">
          <section class="dk-panel">
            <div class="dk-panel-h"><h2>${L('熱量赤字', 'Calorie deficit')}</h2></div>
            <div class="dk-pair">
              <div><span class="dk-label">${L('今天', 'Today')}</span><b class="num ${deficit <= 0 ? 'good' : 'warn'}">${sign(deficit)}</b><small>kcal</small></div>
              <div><span class="dk-label">${L('7 天平均', '7-day avg.')}</span>${weekDef == null ? '<b class="muted">—</b>' : `<b class="num ${weekDef <= 0 ? 'good' : 'warn'}">${sign(weekDef)}</b><small>kcal</small>`}</div>
            </div>
          </section>
          <section class="dk-panel">
            <div class="dk-panel-h"><h2>${L('最近 7 天', 'Last 7 days')}</h2><span class="spacer"></span><span class="dk-panel-sub">${L('虛線是目標', 'Dashes = target')}</span></div>
            <div class="dk-week">${week}</div>
          </section>
          <section class="dk-panel dk-daycard" style="${typeStyle(dt.type)}">
            <div class="dk-row">
              <div><span class="dk-label">${L('日子類型', 'Day type')}</span>
                <button type="button" class="dk-type" data-action="diet-type"><i></i>${esc(typeName(dt.type))}${dt.auto ? `<small>${L('自動', 'auto')}</small>` : ''}<span aria-hidden="true">›</span></button></div>
              <div class="dk-wt"><span class="dk-label">${L('體重', 'Weight')}</span>
                <button type="button" class="dk-type" data-action="diet-weight-open">${w ? `<b class="num">${fmtW(w)}</b> kg` : `<span class="muted">${L('還沒記', 'Not logged')}</span>`}<span aria-hidden="true">›</span></button></div>
            </div>
            <div class="dk-targets"><span>${L('目標', 'Targets')}</span><b class="num">${fmtW(tg.kcal)}</b> kcal · ${L('蛋白質', 'P')} <b class="num">${tg.p}</b> · ${L('碳水', 'C')} <b class="num">${tg.c}</b> · ${L('油脂', 'F')} <b class="num">${tg.f}</b> g</div>
          </section>
        </div>
      </div>
    </div>`;
}

function trainDeskHtml(o) {
  const { week, total, suggested, now, last, sets, others, weekActs } = o;
  const act = isActDay(suggested);
  const startLabel = act ? L('記錄運動', 'Log activity') : L('開始訓練', 'Start workout');
  const lastLine = last ? L(`上次 ${md(last.startedAt)}（${daysAgo(last.startedAt)}）`, `Last ${md(last.startedAt)} (${daysAgo(last.startedAt)})`) : (act ? L('還沒記過', 'Not logged yet') : L('還沒練過', 'Not trained yet'));
  const exRows = act
    ? suggested.act.types.map((t) => `<tr><td>${ACT_TYPES[t].ico} ${ACT_TYPES[t].name}</td><td></td><td></td></tr>`).join('')
    : suggested.items.map(([id, n, r]) => { const w = currentW(id); return `<tr><td>${esc(exById(id).name)}</td><td class="num">${n} × ${r}</td><td class="num">${w ? `${fmtW(w)} <small>${exUnit(id)}</small>` : '<span class="muted">—</span>'}</td></tr>`; }).join('');
  // 這週七天：哪天練了什麼
  const ws = startOfWeek(Date.now());
  const todayK = ymd(Date.now());
  const byDay = {};
  for (const s of thisWeekSessions()) (byDay[ymd(s.startedAt)] = byDay[ymd(s.startedAt)] || []).push(dayCls(sessionDay(s)));
  for (const a of weekActs) (byDay[a.date] = byDay[a.date] || []).push('dk-act');
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(ws); d.setDate(d.getDate() + i); return d; }).map((d) => {
    const k = ymd(d), hit = byDay[k];
    return `<div class="dk-day${hit ? ` done ${hit[0]}` : ''}${k === todayK ? ' today' : ''}${k > todayK ? ' later' : ''}"><i></i><small>${WEEKDAY[d.getDay()]}</small></div>`;
  }).join('');
  const recent = state.sessions.slice(-4).reverse();
  return `
    <div class="dk-head">
      <div class="dk-title"><h1>${L('運動', 'Training')}</h1><p>${dkDateLine(now)} · ${L(`本週 ${week} / ${total} 次`, `${week} / ${total} this week`)}</p></div>
      <div class="dk-acts">
        <button type="button" class="btn" data-action="backfill">${DK_ICO.past}${L('補記訓練', 'Log a past workout')}</button>
        <button type="button" class="btn" data-action="act-add">${DK_ICO.run}${L('記錄其他運動', 'Log activity')}</button>
      </div>
    </div>
    <div class="dk">
      <section class="dk-next ${dayCls(suggested)}">
        <div class="dk-next-main">
          <span class="dk-tag">${suggested.act && suggested.act.wd === now.getDay() ? L('今天', 'Today') : L('下一個', 'Up next')}</span>
          <h2>${esc(suggested.name)}</h2>
          <p class="dk-next-focus">${esc(suggested.focus) || '&nbsp;'}</p>
          <div class="dk-next-stats">
            ${act ? '' : `<div><b class="num">${suggested.items.length}</b><small>${L('個動作', 'exercises')}</small></div><div><b class="num">${sets(suggested)}</b><small>${L('組', 'sets')}</small></div>`}
            <div><b>${last ? daysAgo(last.startedAt) : '—'}</b><small>${L('上次', 'last time')}</small></div>
          </div>
          <button type="button" class="btn btn-primary dk-start" data-action="start" data-day="${suggested.id}">${startLabel}<span aria-hidden="true">→</span></button>
          <p class="dk-next-last">${lastLine}</p>
        </div>
        <table class="dk-ex">
          <thead><tr><th>${act ? L('運動', 'Activity') : L('動作', 'Exercise')}</th><th>${act ? '' : L('組 × 次', 'Sets × reps')}</th><th>${act ? '' : L('目前重量', 'Working weight')}</th></tr></thead>
          <tbody>${exRows}</tbody>
        </table>
      </section>
      <div class="dk-grid3">
        <section class="dk-panel">
          <div class="dk-panel-h"><h2>${L('本週', 'This week')}</h2></div>
          <div class="dk-val"><b class="num">${week}</b><small>/ ${total} ${L('次', 'workouts')}</small></div>
          ${dkBar(week, total)}
          <div class="dk-days">${days}</div>
          ${weekActs.length ? `<div class="h-list act-week dk-acts-list">${weekActs.map(activityRowHtml).join('')}</div>` : ''}
        </section>
        <section class="dk-panel">
          <div class="dk-panel-h"><h2>${L('其他課表', 'Other program days')}</h2><span class="spacer"></span><button type="button" class="link-btn" data-action="me-view" data-v="plan">${L('編輯課表', 'Edit program')}</button></div>
          ${others ? `<div class="dk-list">${others}</div>` : `<p class="dk-empty-s">${L('課表只有這一天', 'Your program has just this day')}</p>`}
        </section>
        <section class="dk-panel">
          <div class="dk-panel-h"><h2>${L('最近訓練', 'Recent workouts')}</h2><span class="spacer"></span>${recent.length ? `<button type="button" class="link-btn" data-action="go-hist">${L('全部紀錄', 'All workouts')}</button>` : ''}</div>
          ${recent.length ? `<div class="dk-sess">${recent.map(sessionDetailHtml).join('')}</div>` : `<p class="dk-empty-s">${L('練完的紀錄會出現在這裡', 'Finished workouts show up here')}</p>`}
        </section>
      </div>
    </div>`;
}

/* 統計、我的、好友：頁首（標題＋動作按鈕）和深色焦點卡由 deskLayout() 加在最上面，各頁的手機畫面不用改 */
const dkHead = (title, sub, acts = '', cls = '') => `
  <div class="dk-head${cls}">
    <div class="dk-title"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
    ${acts ? `<div class="dk-acts">${acts}</div>` : ''}
  </div>`;
const DK_ICO2 = {
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M8 8l4-4 4 4M5 13v5.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V13"/></svg>',
  plan: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4.5V3h6v1.5M8.5 10h7M8.5 14h7M8.5 18h4"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
};
function deskHeadHtml() {
  if (tab === 'data') {
    const sets = state.sessions.reduce((n, s) => n + sessionSetCount(s), 0);
    return dkHead(L('統計', 'Stats'), L(`本週 ${weekDone()} / ${perWeek()} 次 · 累計 ${state.sessions.length} 次訓練、${sets} 組`, `${weekDone()} / ${perWeek()} this week · ${state.sessions.length} workouts, ${sets} sets in total`),
      dataView === 'train' && (state.sessions.length || (state.activities || []).length) ? `<button type="button" class="btn" data-action="train-share">${DK_ICO2.share}${L('分享訓練成果', 'Share results')}</button>` : '', ' dk-flat');
  }
  if (tab === 'me' && !planEditing && meView !== 'plan') {
    const ss = state.sessions, sets = ss.reduce((n, s) => n + sessionSetCount(s), 0);
    const mealDays = new Set(diet().meals.map((m) => m.date)).size;
    const first = Math.min(...ss.map((s) => s.startedAt), ...(state.activities || []).map((a) => dateFromKey(a.date).getTime()), ...diet().meals.map((m) => dateFromKey(m.date).getTime()));
    const signedOut = !window.cloud || !window.cloud.signedIn();
    const stat = (v, k) => `<div><b class="num">${v}</b><small>${k}</small></div>`;
    return dkHead(L('我的', 'Me'), L('帳號、課表、外觀和各種設定', 'Account, program, look and settings'),
      `<button type="button" class="btn" data-action="me-view" data-v="plan">${DK_ICO2.plan}${L('我的課表', 'My program')}</button>`)
      + `<section class="dk-prof">
        <div class="dk-prof-id side-acct" id="dk-prof-id">${$('#side-acct') ? $('#side-acct').innerHTML : ''}</div>
        <div class="dk-prof-stats">
          ${stat(ss.length + (state.activities || []).length, L('次運動', 'sessions'))}
          ${stat(sets, L('組', 'sets'))}
          ${dietOn() ? stat(mealDays, L('天飲食紀錄', 'days of food logs')) : ''}
          ${Number.isFinite(first) ? stat(Math.round((dateFromKey(todayKey()) - dateFromKey(ymd(first))) / 864e5) + 1, L(`天（${ymdSlash(first)} 開始）`, `days (since ${ymdSlash(first)})`)) : ''}
        </div>
        ${signedOut ? `<button type="button" class="btn btn-primary dk-start" data-action="dk-signin">${L('登入，存到雲端', 'Sign in to sync')}<span aria-hidden="true">→</span></button>` : ''}
      </section>`;
  }
  if (tab === 'friends' && !frView) {
    const s = window.cloud && window.cloud.social.get();
    if (!s) {
      const pt = (b, t) => `<li><b>${b}</b><span>${t}</span></li>`;
      return dkHead(L('好友', 'Friends'), L('和朋友互相看到訓練，一起變強', 'See each other\'s training and get stronger together'))
        + `<section class="dk-prof dk-fr-intro">
          <div><h2>${L('和朋友一起練', 'Train with friends')}</h2><p>${L('登入之後，把邀請連結傳給朋友，就能互相看到紀錄。', 'Sign in, send an invite link to a friend, and you\'ll see each other\'s records.')}</p>
          <button type="button" class="btn btn-primary dk-start" data-action="dk-signin">${L('先登入', 'Sign in first')}<span aria-hidden="true">→</span></button></div>
          <ul>${pt(L('看彼此的訓練', 'See each other\'s workouts'), L('每一組、進步、每週訓練量', 'Every set, improvements, weekly volume'))}${pt(L('貼貼紙、戳一下', 'Stickers and pokes'), L('對方會收到通知', 'They get a notification'))}${pt(L('便利貼', 'Notes'), L('好友都看得到，24 小時後消失', 'All friends see it, gone in 24 hours'))}${pt(L('體重和照片不分享', 'Weight and photos stay private'), L('分享什麼在「我的」裡設定', 'Choose what to share under Me'))}</ul>
        </section>`;
    }
    const n = s.links ? s.links.filter((l) => l.ok).length : 0;
    return dkHead(L('好友', 'Friends'), n ? L(`${n} 位好友`, `${n} friend${n > 1 ? 's' : ''}`) : L('還沒有好友', 'No friends yet'),
      s.denied ? '' : `<button type="button" class="btn btn-primary" data-action="fr-add-open">${DK_ICO.plus}${L('加好友', 'Add friend')}</button>`);
  }
  return '';
}
