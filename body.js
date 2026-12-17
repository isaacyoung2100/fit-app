/* =========================================================
 * 身體組成（InBody 報告）：拍報告 → AI 讀數字 → 自己核對 → 存起來看變化
 * - state.body：{ 'YYYY-MM-DD': { kg, smm, … } }，一天一筆；雲端也是一天一份文件（cloud.js）
 * - 照片只用來讀數字，不存手機也不存雲端（報告上有 ID、常常是電話）
 * ========================================================= */
// [代號, 名稱, 單位, 最小, 最大]
const BODY_MAIN = [['kg', '體重', 'kg', 20, 300], ['smm', '骨骼肌重', 'kg', 5, 100], ['fat', '體脂肪重', 'kg', 0.5, 200], ['pbf', '體脂率', '%', 1, 75]];
const BODY_MORE = [
  ['bmi', 'BMI', '', 8, 80], ['score', 'InBody 評分', '分', 1, 150], ['bmr', '基礎代謝率', 'kcal', 500, 5000], ['vfl', '內臟脂肪級別', '級', 1, 40],
  ['waist', '腰圍', 'cm', 30, 250], ['whr', '腰臀圍比', '', 0.4, 2], ['ffm', '除脂體重', 'kg', 10, 200], ['smi', 'SMI', 'kg/m²', 2, 20],
  ['water', '身體總水重', 'kg', 5, 150], ['protein', '蛋白質重', 'kg', 1, 50], ['mineral', '礦物質重', 'kg', 0.5, 15],
];
const BODY_PARTS = [['la', '左手臂'], ['ra', '右手臂'], ['tr', '軀幹'], ['ll', '左腿'], ['rl', '右腿']];
const BODY_SEG = BODY_PARTS.flatMap(([k, n]) => [[`m${k}`, `${n}肌肉`, 'kg', 0.2, 80], [`f${k}`, `${n}脂肪`, 'kg', 0.05, 80]]);
const BODY_FIELDS = [...BODY_MAIN, ...BODY_MORE, ...BODY_SEG];
const BODY_MAX = 300;        // 最多留幾筆
const BODY_IMG_MAX = 1100000; // 送去辨識的照片字數上限（報告字小，比餐點照片大）

function cleanBodyRec(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {};
  for (const [k, , , lo, hi] of BODY_FIELDS) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi) out[k] = Math.round(v * 100) / 100;
  }
  return out.kg ? out : null;
}
function cleanBody(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return {};
  const list = Object.entries(b)
    .filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && !Number.isNaN(Date.parse(k)))
    .map(([k, r]) => [k, cleanBodyRec(r)]).filter(([, r]) => r)
    .sort(([a], [c]) => a.localeCompare(c)).slice(-BODY_MAX);
  return Object.fromEntries(list);
}
const bodyList = () => Object.entries(state.body).sort(([a], [b]) => a.localeCompare(b));
const bodyDate = (k) => k.replace(/-/g, '/');
const bodyNum = (v) => String(Math.round(v * 100) / 100);

// 報告上的數字彼此算得出來：對不上就是讀錯了（手寫筆跡蓋到、反光）。回傳 [[要核對的欄位…], 說明]
function bodyIssues(v) {
  const out = [];
  const has = (...ks) => ks.every((k) => v[k] > 0);
  if (has('kg', 'fat', 'pbf')) {
    const p = (v.fat / v.kg) * 100;
    if (Math.abs(p - v.pbf) > 0.6) out.push([['kg', 'fat', 'pbf'], `體脂肪重 ÷ 體重應該是 ${p.toFixed(1)}%，跟體脂率 ${bodyNum(v.pbf)}% 對不上`]);
  }
  if (has('kg', 'fat', 'ffm') && Math.abs(v.kg - v.fat - v.ffm) > 0.35) out.push([['kg', 'fat', 'ffm'], `體重減體脂肪重應該是 ${(v.kg - v.fat).toFixed(1)} kg，跟除脂體重 ${bodyNum(v.ffm)} kg 對不上`]);
  if (has('kg', 'fat', 'water', 'protein', 'mineral')) {
    const t = v.fat + v.water + v.protein + v.mineral;
    if (Math.abs(t - v.kg) > 0.5) out.push([['water', 'protein', 'mineral', 'fat'], `水、蛋白質、礦物質、脂肪加起來是 ${t.toFixed(1)} kg，跟體重 ${bodyNum(v.kg)} kg 對不上`]);
  }
  const ffm = has('ffm') ? v.ffm : has('kg', 'fat') ? v.kg - v.fat : 0;
  if (has('smm') && ffm && (v.smm / ffm < 0.45 || v.smm / ffm > 0.66)) out.push([['smm'], `骨骼肌重 ${bodyNum(v.smm)} kg 看起來不太對`]);
  return out;
}

/* ---------- 統計 → 身體組成 ---------- */
let bodyMetric = 'smm';
function bodyPickBtns() {
  if (!aiOn()) {
    return `
    <button type="button" class="btn btn-primary btn-block" data-action="body-new" style="margin-top:10px">自己輸入</button>
    ${!aiUid() ? '<p class="small muted body-ai-note">登入雲端同步後，可以拍報告讓 AI 讀數字（限開通的帳號）。</p>' : ''}`;
  }
  return `
    <div class="mf-photo-btns">
      <label class="btn btn-primary">📷 拍報告<input type="file" accept="image/*" capture="environment" class="vh" data-body-in></label>
      <label class="btn btn-ghost">🖼️ 相簿<input type="file" accept="image/*" class="vh" data-body-in></label>
    </div>
    <button type="button" class="link-btn small body-manual" data-action="body-new">自己輸入</button>
    <p class="small muted body-ai-note">報告照片會送到 Google 的 AI 讀數字，讀完不保存。報告上的 ID 如果是電話，可以先遮住再拍。</p>`;
}
// 變化：骨骼肌變多、脂肪變少是好的；體重不分好壞
function bodyDelta(k, now, prev) {
  if (!prev || !(now[k] > 0) || !(prev[k] > 0)) return '';
  const d = Math.round((now[k] - prev[k]) * 10) / 10;
  if (!d) return '<small class="muted">持平</small>';
  const good = k === 'smm' ? d > 0 : k === 'fat' || k === 'pbf' ? d < 0 : null;
  return `<small class="${good == null ? 'muted' : good ? 'ov-up' : 'ov-down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}</small>`;
}
function bodyHtml() {
  const list = bodyList();
  if (!list.length) {
    return `<div class="card body-empty"><b>還沒有身體組成紀錄</b>
      <p class="small muted">拍一張 InBody 報告，AI 會讀出體重、骨骼肌、體脂率這些數字，你核對過再存。量幾次之後就看得到變化。</p>
      ${bodyPickBtns()}</div>`;
  }
  const [date, now] = list[list.length - 1];
  const [prevDate, prev] = list.length > 1 ? list[list.length - 2] : [null, null];
  const tiles = BODY_MAIN.map(([k, name, unit]) => `
    <div class="stat"><div class="v num">${now[k] ? bodyNum(now[k]) : '–'}<small> ${unit}</small></div><div class="k">${name} ${bodyDelta(k, now, prev)}</div></div>`).join('');
  const metric = BODY_MAIN.find(([k]) => k === bodyMetric) || BODY_MAIN[1];
  const series = list.filter(([, r]) => r[metric[0]]).map(([k, r]) => ({ t: dateFromKey(k).getTime(), v: r[metric[0]], tip: `<b>${bodyNum(r[metric[0]])} ${metric[2]}</b>`, label: bodyNum(r[metric[0]]) }));
  const more = BODY_MORE.filter(([k]) => now[k]).map(([k, name, unit]) => `<div><span>${name}</span><b class="num">${bodyNum(now[k])}<small> ${unit}</small></b></div>`).join('');
  const seg = BODY_PARTS.filter(([k]) => now[`m${k}`] || now[`f${k}`]).map(([k, name]) => `
    <tr><th scope="row">${name}</th><td class="num">${now[`m${k}`] ? bodyNum(now[`m${k}`]) : '–'}</td><td class="num">${now[`f${k}`] ? bodyNum(now[`f${k}`]) : '–'}</td></tr>`).join('');
  return `
    <div class="card">
      <div class="row"><b>${bodyDate(date)}</b><span class="spacer"></span><button type="button" class="link-btn small" data-action="body-edit" data-date="${date}">修改</button></div>
      <div class="body-stats">${tiles}</div>
      ${prev ? `<p class="small muted body-vs">▲▼ 跟上次 ${bodyDate(prevDate)} 比</p>` : ''}
    </div>
    <div class="card body-scan"><b>新增一份報告</b>${bodyPickBtns()}</div>
    <div class="section-title">變化</div>
    <div class="card">
      <div class="seg body-seg" role="group" aria-label="看哪個數字">${BODY_MAIN.map(([k, name]) => `<button type="button" class="${k === metric[0] ? 'active' : ''}" aria-pressed="${k === metric[0]}" data-action="body-metric" data-v="${k}">${name}</button>`).join('')}</div>
      ${series.length ? lineChartHtml(series) : '<p class="chart-empty">還沒有這個數字</p>'}
      ${series.length === 1 ? '<p class="small muted body-vs">再量一次就看得到變化</p>' : ''}
    </div>
    ${more ? `<div class="section-title">其他數字 <small class="an-sub">${bodyDate(date)}</small></div><div class="card body-more">${more}</div>` : ''}
    ${seg ? `<div class="section-title">各部位 <small class="an-sub">kg</small></div><div class="card"><table class="body-seg-t"><thead><tr><th></th><th>肌肉</th><th>脂肪</th></tr></thead><tbody>${seg}</tbody></table></div>` : ''}
    <div class="section-title">所有紀錄</div>
    <div class="card list-card an-exs">${list.slice().reverse().map(([k, r]) => `
      <button type="button" class="an-ex" data-action="body-edit" data-date="${k}">
        <span class="an-ex-name">${bodyDate(k)}<small>${[r.smm && `骨骼肌 ${bodyNum(r.smm)} kg`, r.pbf && `體脂 ${bodyNum(r.pbf)}%`].filter(Boolean).join(' · ')}</small></span>
        <span class="an-ex-w num">${bodyNum(r.kg)} kg</span><span class="chev" aria-hidden="true">›</span>
      </button>`).join('')}</div>`;
}

/* ---------- 核對 / 輸入的視窗 ---------- */
let bodyForm = null; // { old: 修改哪一天, img, busy, msg }
function bodyInput([k, name, unit], v) {
  return `<label class="body-f" data-f="${k}"><span>${name}</span><input class="inp num" type="text" inputmode="decimal" data-body="${k}" value="${v[k] ? bodyNum(v[k]) : ''}" placeholder="–"><i>${unit}</i></label>`;
}
function openBodyForm(f, v = {}) {
  bodyForm = f;
  const date = f.date || todayKey();
  const segOpen = BODY_SEG.some(([k]) => v[k]), moreOpen = BODY_MORE.some(([k]) => v[k]);
  openModal(`
    <div class="row"><h2 style="margin:0">${f.old ? '修改紀錄' : f.img ? '核對報告' : '輸入報告'}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    ${f.img ? `<button type="button" class="body-img" data-action="body-zoom" aria-label="放大或縮小報告照片"><img src="${f.img}" alt="報告照片"></button>
      <p class="small muted body-vs">點照片可以放大。照片只用來讀數字，不會存起來。</p>` : ''}
    ${f.busy ? '<p class="body-busy" role="status">✨ AI 讀報告中，大約 10–30 秒…</p>' : `
    <p class="small body-msg" id="body-msg" role="status">${esc(f.msg || '')}</p>
    <label class="body-f"><span>測量日期</span><input class="inp" type="date" id="body-date" value="${date}" max="${todayKey()}"></label>
    <div id="body-dup"></div>
    <div class="body-grid">${BODY_MAIN.map((x) => bodyInput(x, v)).join('')}</div>
    <div id="body-issues" role="status"></div>
    <details class="body-d"${moreOpen ? ' open' : ''}><summary>其他數字</summary><div class="body-grid">${BODY_MORE.map((x) => bodyInput(x, v)).join('')}</div></details>
    <details class="body-d"${segOpen ? ' open' : ''}><summary>各部位肌肉、脂肪</summary><div class="body-grid">${BODY_SEG.map((x) => bodyInput(x, v)).join('')}</div></details>
    ${dietOn() ? '<label class="body-w"><input type="checkbox" id="body-weight"><span></span></label>' : ''}
    <div class="btn-row">
      ${f.old ? '<button type="button" class="btn btn-danger" data-action="body-del">刪除</button>' : ''}
      <button type="button" class="btn btn-primary" data-action="body-save" style="flex:2">儲存</button>
    </div>`}`);
  if (!f.busy) { bodyDateChanged(); bodyCheck(); }
}
function bodyValues() {
  const v = {};
  for (const el of $$('#modal [data-body]')) { const n = parseNum(el.value); if (n != null) v[el.dataset.body] = n; }
  return v;
}
// 日期換了：這天有沒有紀錄、體重要不要一起記
function bodyDateChanged() {
  const d = $('#body-date').value;
  const dup = d !== bodyForm.old && state.body[d];
  $('#body-dup').innerHTML = dup ? '<p class="small body-warn">這天已經有一筆，儲存會取代它</p>' : '';
  const box = $('#body-weight');
  if (!box) return;
  const had = diet().weights[d];
  box.checked = !had;
  box.nextElementSibling.textContent = had ? `也更新這天的體重（現在記的是 ${fmtW(had)} kg）` : '也記到飲食的體重';
}
function bodyCheck() {
  const v = bodyValues();
  const issues = bodyIssues(v);
  const bad = new Set(issues.flatMap(([ks]) => ks));
  for (const [k, , , lo, hi] of BODY_FIELDS) if (v[k] != null && (v[k] < lo || v[k] > hi)) bad.add(k);
  for (const el of $$('#modal .body-f[data-f]')) el.classList.toggle('bad', bad.has(el.dataset.f));
  $('#body-issues').innerHTML = issues.map(([, t]) => `<p class="small body-warn">⚠️ ${esc(t)}，請對一下報告</p>`).join('');
}

/* ---------- 拍照 → AI ---------- */
async function bodyImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    for (const [side, q] of [[2000, 0.85], [2000, 0.7], [1600, 0.7], [1400, 0.55]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL('image/jpeg', q);
      if (d.length < BODY_IMG_MAX) return d;
    }
    return null;
  } catch (e) { return null; } finally { URL.revokeObjectURL(url); }
}
async function bodyScan(file) {
  if (!aiOn()) {
    toast(!aiUid() ? '登入雲端同步後才能用 AI 讀報告，也可以自己輸入' : aiMine() === false ? `${aiNoAccessMsg}，請按「自己輸入」` : 'AI 現在連不上，等一下再試，或按「自己輸入」');
    return;
  }
  const img = await bodyImage(file);
  if (!img) { toast('這張照片讀不了，換一張試試'); return; }
  const f = { img, busy: true };
  openBodyForm(f);
  let v = {}, date = '', msg = '';
  try {
    const token = await window.cloud.idToken();
    if (!token) throw Object.assign(new Error('login'), { status: 401 });
    const res = await aiFetch('/inbody', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ image: img.split(',')[1] }),
    });
    if (!res.ok) throw Object.assign(new Error('ai'), { status: res.status });
    const r = await res.json();
    v = cleanBodyRec({ ...r.v, kg: (r.v && r.v.kg) || 20 }) || {};
    if (!(r.v && r.v.kg)) delete v.kg;
    if (/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && r.date <= todayKey()) date = r.date;
    msg = `讀到 ${Object.keys(v).length} 個數字，對一下照片再儲存${date ? '' : '。日期沒讀到，請自己選'}`;
  } catch (e) {
    msg = (e.status === 429 ? '今天的 AI 次數用完了，明天再試'
      : e.status === 401 ? '登入過期了，到「我的」重新登入'
      : e.status === 403 ? '這個帳號沒有開通 AI'
      : e.status === 422 ? '這張看不出是 InBody 報告，拍清楚、拍完整一點再試'
      : !navigator.onLine ? '沒有網路，等一下再試' : 'AI 這次沒讀出來，再拍一次試試') + '。也可以看著照片自己填';
  }
  if (bodyForm !== f || !$('#modal').open) return; // 已經關掉了
  openBodyForm({ img, date, msg }, v);
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'body-date') { bodyDateChanged(); return; }
  if (!e.target.matches('[data-body-in]')) return;
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (file) bodyScan(file);
});
document.addEventListener('input', (e) => { if (e.target.matches('[data-body]')) bodyCheck(); });

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action^="body-"]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'body-metric':
      bodyMetric = el.dataset.v;
      render();
      break;
    case 'body-new':
      openBodyForm({});
      break;
    case 'body-edit':
      if (state.body[el.dataset.date]) openBodyForm({ old: el.dataset.date, date: el.dataset.date }, state.body[el.dataset.date]);
      break;
    case 'body-zoom':
      el.classList.toggle('zoom');
      break;
    case 'body-save': {
      const d = $('#body-date').value, v = bodyValues();
      const say = (t) => { const m = $('#body-msg'); m.textContent = t; m.classList.add('body-warn'); m.scrollIntoView({ block: 'center' }); };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > todayKey()) { say('選一下測量日期'); return; }
      if (!v.kg) { say('至少要有體重'); return; }
      const wrong = BODY_FIELDS.find(([k, , , lo, hi]) => v[k] != null && (v[k] < lo || v[k] > hi));
      if (wrong) { say(`${wrong[1]} ${bodyNum(v[wrong[0]])} 看起來不太對`); return; }
      const next = { ...state.body };
      if (bodyForm.old) delete next[bodyForm.old];
      next[d] = v;
      state.body = cleanBody(next);
      if ($('#body-weight') && $('#body-weight').checked) diet().weights[d] = r1(v.kg);
      saveState();
      closeModal();
      render();
      toast('身體組成存好了');
      break;
    }
    case 'body-del': {
      const d = bodyForm.old;
      if (!(await confirmDialog(`刪除 ${bodyDate(d)} 的身體組成？`, '刪除後無法復原。飲食裡記的體重不會動。', '刪除', true))) return;
      state.body = { ...state.body };
      delete state.body[d];
      saveState();
      render();
      toast('已刪除');
      break;
    }
  }
});
