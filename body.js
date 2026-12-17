/* =========================================================
 * 身體組成（InBody 報告）：拍報告 → AI 讀數字 → 自己核對 → 存起來看變化
 * - state.body：{ 'YYYY-MM-DD': { kg, smm, … } }，一天一筆；雲端也是一天一份文件（cloud.js）
 * - 照片只用來讀數字，不存手機也不存雲端（報告上有 ID、常常是電話）
 * ========================================================= */
// [代號, 名稱, 單位, 最小, 最大]
const BODY_MAIN = [['kg', L('體重', 'Weight'), 'kg', 20, 300], ['smm', L('骨骼肌重', 'Skeletal muscle'), 'kg', 5, 100], ['fat', L('體脂肪重', 'Body fat mass'), 'kg', 0.5, 200], ['pbf', L('體脂率', 'Body fat %'), '%', 1, 75]];
const BODY_MORE = [
  ['bmi', 'BMI', '', 8, 80], ['score', L('InBody 評分', 'InBody score'), L('分', 'pts'), 1, 150], ['bmr', L('基礎代謝率', 'Basal metabolic rate'), 'kcal', 500, 5000], ['vfl', L('內臟脂肪級別', 'Visceral fat level'), L('級', 'lvl'), 1, 40],
  ['waist', L('腰圍', 'Waist'), 'cm', 30, 250], ['whr', L('腰臀圍比', 'Waist-hip ratio'), '', 0.4, 2], ['ffm', L('除脂體重', 'Fat-free mass'), 'kg', 10, 200], ['smi', 'SMI', 'kg/m²', 2, 20],
  ['water', L('身體總水重', 'Total body water'), 'kg', 5, 150], ['protein', L('蛋白質重', 'Protein'), 'kg', 1, 50], ['mineral', L('礦物質重', 'Minerals'), 'kg', 0.5, 15],
];
const BODY_PARTS = [['la', L('左手臂', 'Left arm')], ['ra', L('右手臂', 'Right arm')], ['tr', L('軀幹', 'Trunk')], ['ll', L('左腿', 'Left leg')], ['rl', L('右腿', 'Right leg')]];
const BODY_SEG = BODY_PARTS.flatMap(([k, n]) => [[`m${k}`, `${L(`${n}肌肉`, `${n} muscle`)}`, 'kg', 0.2, 80], [`f${k}`, `${L(`${n}脂肪`, `${n} fat`)}`, 'kg', 0.05, 80]]);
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
    if (Math.abs(p - v.pbf) > 0.6) out.push([['kg', 'fat', 'pbf'], `${L(`體脂肪重 ÷ 體重應該是 ${p.toFixed(1)}%，跟體脂率 ${bodyNum(v.pbf)}% 對不上`, `Body fat mass ÷ weight should be ${p.toFixed(1)}%, but body fat % is ${bodyNum(v.pbf)}%`)}`]);
  }
  if (has('kg', 'fat', 'ffm') && Math.abs(v.kg - v.fat - v.ffm) > 0.35) out.push([['kg', 'fat', 'ffm'], `${L(`體重減體脂肪重應該是 ${(v.kg - v.fat).toFixed(1)} kg，跟除脂體重 ${bodyNum(v.ffm)} kg 對不上`, `Weight minus body fat mass should be ${(v.kg - v.fat).toFixed(1)} kg, but fat-free mass is ${bodyNum(v.ffm)} kg`)}`]);
  if (has('kg', 'fat', 'water', 'protein', 'mineral')) {
    const t = v.fat + v.water + v.protein + v.mineral;
    if (Math.abs(t - v.kg) > 0.5) out.push([['water', 'protein', 'mineral', 'fat'], `${L(`水、蛋白質、礦物質、脂肪加起來是 ${t.toFixed(1)} kg，跟體重 ${bodyNum(v.kg)} kg 對不上`, `Water, protein, minerals and fat add up to ${t.toFixed(1)} kg, but weight is ${bodyNum(v.kg)} kg`)}`]);
  }
  const ffm = has('ffm') ? v.ffm : has('kg', 'fat') ? v.kg - v.fat : 0;
  if (has('smm') && ffm && (v.smm / ffm < 0.45 || v.smm / ffm > 0.66)) out.push([['smm'], `${L(`骨骼肌重 ${bodyNum(v.smm)} kg 看起來不太對`, `Skeletal muscle ${bodyNum(v.smm)} kg doesn't look right`)}`]);
  return out;
}

/* ---------- 統計 → 身體組成 ---------- */
let bodyMetric = 'smm';
function bodyPickBtns() {
  if (!aiOn()) {
    return `
    <button type="button" class="btn btn-primary btn-block" data-action="body-new" style="margin-top:10px">${L(`自己輸入`, `Enter it myself`)}</button>
    ${!aiUid() ? L('<p class="small muted body-ai-note">登入雲端同步後，可以拍報告讓 AI 讀數字（限開通的帳號）。</p>', '<p class="small muted body-ai-note">Sign in to cloud sync to let AI read the numbers from a photo (invited accounts only).</p>') : ''}`;
  }
  return `
    <div class="mf-photo-btns">
      <label class="btn btn-primary">${L(`📷 拍報告`, `📷 Take a photo`)}<input type="file" accept="image/*" capture="environment" class="vh" data-body-in></label>
      <label class="btn btn-ghost">${L(`🖼️ 相簿`, `🖼️ Photo library`)}<input type="file" accept="image/*" class="vh" data-body-in></label>
    </div>
    <button type="button" class="link-btn small body-manual" data-action="body-new">${L(`自己輸入`, `Enter it myself`)}</button>
    <p class="small muted body-ai-note">${L(`報告照片會送到 Google 的 AI 讀數字，讀完不保存。報告上的 ID 如果是電話，可以先遮住再拍。`, `The photo goes to Google's AI to read the numbers and isn't kept. If the ID on the report is a phone number, cover it before taking the photo.`)}</p>`;
}
// 變化：骨骼肌變多、脂肪變少是好的；體重不分好壞
function bodyDelta(k, now, prev) {
  if (!prev || !(now[k] > 0) || !(prev[k] > 0)) return '';
  const d = Math.round((now[k] - prev[k]) * 10) / 10;
  if (!d) return L('<small class="muted">持平</small>', '<small class="muted">No change</small>');
  const good = k === 'smm' ? d > 0 : k === 'fat' || k === 'pbf' ? d < 0 : null;
  return `<small class="${good == null ? 'muted' : good ? 'ov-up' : 'ov-down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}</small>`;
}
function bodyHtml() {
  const list = bodyList();
  if (!list.length) {
    return `<div class="card body-empty"><b>${L(`還沒有身體組成紀錄`, `No body composition records yet`)}</b>
      <p class="small muted">${L(`拍一張 InBody 報告，AI 會讀出體重、骨骼肌、體脂率這些數字，你核對過再存。量幾次之後就看得到變化。`, `Take a photo of an InBody report and AI reads weight, skeletal muscle, body fat % and more. Check them before saving. After a few scans you'll see how things change.`)}</p>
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
      <div class="row"><b>${bodyDate(date)}</b><span class="spacer"></span><button type="button" class="link-btn small" data-action="body-edit" data-date="${date}">${L(`修改`, `Edit`)}</button></div>
      <div class="body-stats">${tiles}</div>
      ${prev ? `<p class="small muted body-vs">${L(`▲▼ 跟上次 ${bodyDate(prevDate)} 比`, `▲▼ vs. last time (${bodyDate(prevDate)})`)}</p>` : ''}
    </div>
    <div class="card body-scan"><b>${L(`新增一份報告`, `Add a report`)}</b>${bodyPickBtns()}</div>
    <div class="section-title">${L(`變化`, `Changes`)}</div>
    <div class="card">
      <div class="seg body-seg" role="group" aria-label="${L(`看哪個數字`, `Which number`)}">${BODY_MAIN.map(([k, name]) => `<button type="button" class="${k === metric[0] ? 'active' : ''}" aria-pressed="${k === metric[0]}" data-action="body-metric" data-v="${k}">${name}</button>`).join('')}</div>
      ${series.length ? lineChartHtml(series) : L('<p class="chart-empty">還沒有這個數字</p>', '<p class="chart-empty">No data for this one yet</p>')}
      ${series.length === 1 ? L('<p class="small muted body-vs">再量一次就看得到變化</p>', '<p class="small muted body-vs">Measure once more to see a change</p>') : ''}
    </div>
    ${more ? `<div class="section-title">${L(`其他數字`, `Other numbers`)} <small class="an-sub">${bodyDate(date)}</small></div><div class="card body-more">${more}</div>` : ''}
    ${seg ? `<div class="section-title">${L(`各部位`, `By body part`)} <small class="an-sub">kg</small></div><div class="card"><table class="body-seg-t"><thead><tr><th></th><th>${L(`肌肉`, `Muscle`)}</th><th>${L(`脂肪`, `Fat`)}</th></tr></thead><tbody>${seg}</tbody></table></div>` : ''}
    <div class="section-title">${L(`所有紀錄`, `All records`)}</div>
    <div class="card list-card an-exs">${list.slice().reverse().map(([k, r]) => `
      <button type="button" class="an-ex" data-action="body-edit" data-date="${k}">
        <span class="an-ex-name">${bodyDate(k)}<small>${[r.smm && `${L(`骨骼肌 ${bodyNum(r.smm)} kg`, `Skeletal muscle ${bodyNum(r.smm)} kg`)}`, r.pbf && `${L(`體脂 ${bodyNum(r.pbf)}%`, `Body fat ${bodyNum(r.pbf)}%`)}`].filter(Boolean).join(' · ')}</small></span>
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
    <div class="row"><h2 style="margin:0">${f.old ? L('修改紀錄', 'Edit record') : f.img ? L('核對報告', 'Check the report') : L('輸入報告', 'Enter a report')}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    ${f.img ? `<button type="button" class="body-img" data-action="body-zoom" aria-label="${L(`放大或縮小報告照片`, `Zoom the report photo`)}"><img src="${f.img}" alt="${L(`報告照片`, `Report photo`)}"></button>
      <p class="small muted body-vs">${L(`點照片可以放大。照片只用來讀數字，不會存起來。`, `Tap the photo to zoom. It's only used to read the numbers and isn't saved.`)}</p>` : ''}
    ${f.busy ? L('<p class="body-busy" role="status">✨ AI 讀報告中，大約 10–30 秒…</p>', '<p class="body-busy" role="status">✨ AI is reading the report, about 10–30 seconds…</p>') : `
    <p class="small body-msg" id="body-msg" role="status">${esc(f.msg || '')}</p>
    <label class="body-f"><span>${L(`測量日期`, `Date measured`)}</span><input class="inp" type="date" id="body-date" value="${date}" max="${todayKey()}"></label>
    <div id="body-dup"></div>
    <div class="body-grid">${BODY_MAIN.map((x) => bodyInput(x, v)).join('')}</div>
    <div id="body-issues" role="status"></div>
    <details class="body-d"${moreOpen ? ' open' : ''}><summary>${L(`其他數字`, `Other numbers`)}</summary><div class="body-grid">${BODY_MORE.map((x) => bodyInput(x, v)).join('')}</div></details>
    <details class="body-d"${segOpen ? ' open' : ''}><summary>${L(`各部位肌肉、脂肪`, `Muscle and fat by body part`)}</summary><div class="body-grid">${BODY_SEG.map((x) => bodyInput(x, v)).join('')}</div></details>
    ${dietOn() ? '<label class="body-w"><input type="checkbox" id="body-weight"><span></span></label>' : ''}
    <div class="btn-row">
      ${f.old ? L('<button type="button" class="btn btn-danger" data-action="body-del">刪除</button>', '<button type="button" class="btn btn-danger" data-action="body-del">Delete</button>') : ''}
      <button type="button" class="btn btn-primary" data-action="body-save" style="flex:2">${L(`儲存`, `Save`)}</button>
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
  $('#body-dup').innerHTML = dup ? L('<p class="small body-warn">這天已經有一筆，儲存會取代它</p>', '<p class="small body-warn">There\'s already a record on this day. Saving replaces it</p>') : '';
  const box = $('#body-weight');
  if (!box) return;
  const had = diet().weights[d];
  box.checked = !had;
  box.nextElementSibling.textContent = had ? `${L(`也更新這天的體重（現在記的是 ${fmtW(had)} kg）`, `Also update this day's weight (now ${fmtW(had)} kg)`)}` : L('也記到飲食的體重', 'Also add to weight in Food');
}
function bodyCheck() {
  const v = bodyValues();
  const issues = bodyIssues(v);
  const bad = new Set(issues.flatMap(([ks]) => ks));
  for (const [k, , , lo, hi] of BODY_FIELDS) if (v[k] != null && (v[k] < lo || v[k] > hi)) bad.add(k);
  for (const el of $$('#modal .body-f[data-f]')) el.classList.toggle('bad', bad.has(el.dataset.f));
  $('#body-issues').innerHTML = issues.map(([, t]) => `<p class="small body-warn">${L(`⚠️ ${esc(t)}，請對一下報告`, `⚠️ ${esc(t)}. Please check the report`)}</p>`).join('');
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
    toast(!aiUid() ? L('登入雲端同步後才能用 AI 讀報告，也可以自己輸入', 'Sign in to cloud sync to let AI read reports, or enter it yourself') : aiMine() === false ? `${L(`${aiNoAccessMsg}，請按「自己輸入」`, `${aiNoAccessMsg}. Tap Enter it myself`)}` : L('AI 現在連不上，等一下再試，或按「自己輸入」', 'Can\'t reach the AI right now. Try again later or tap Enter it myself'));
    return;
  }
  const img = await bodyImage(file);
  if (!img) { toast(L('這張照片讀不了，換一張試試', 'Can\'t read this photo. Try another one')); return; }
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
    msg = `${L(`讀到 ${Object.keys(v).length} 個數字，對一下照片再儲存`, `Read ${Object.keys(v).length} numbers. Check them against the photo before saving`)}${date ? '' : L('。日期沒讀到，請自己選', '. No date found, please pick one')}`;
  } catch (e) {
    msg = (e.status === 429 ? L('今天的 AI 次數用完了，明天再試', 'You\'ve used today\'s AI scans. Try again tomorrow')
      : e.status === 401 ? L('登入過期了，到「我的」重新登入', 'You\'ve been signed out. Sign in again under Me')
      : e.status === 403 ? L('這個帳號沒有開通 AI', 'This account doesn\'t have AI')
      : e.status === 422 ? L('這張看不出是 InBody 報告，拍清楚、拍完整一點再試', 'This doesn\'t look like an InBody report. Take a clearer photo of the whole page')
      : !navigator.onLine ? L('沒有網路，等一下再試', 'No internet. Try again later') : L('AI 這次沒讀出來，再拍一次試試', 'The AI couldn\'t read it this time. Take the photo again')) + L('。也可以看著照片自己填', '. You can also type the numbers in from the photo');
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
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > todayKey()) { say(L('選一下測量日期', 'Pick the date measured')); return; }
      if (!v.kg) { say(L('至少要有體重', 'Weight is required')); return; }
      const wrong = BODY_FIELDS.find(([k, , , lo, hi]) => v[k] != null && (v[k] < lo || v[k] > hi));
      if (wrong) { say(`${L(`${wrong[1]} ${bodyNum(v[wrong[0]])} 看起來不太對`, `${wrong[1]} ${bodyNum(v[wrong[0]])} doesn't look right`)}`); return; }
      const next = { ...state.body };
      if (bodyForm.old) delete next[bodyForm.old];
      next[d] = v;
      state.body = cleanBody(next);
      if ($('#body-weight') && $('#body-weight').checked) diet().weights[d] = r1(v.kg);
      saveState();
      closeModal();
      render();
      toast(L('身體組成存好了', 'Body composition saved'));
      break;
    }
    case 'body-del': {
      const d = bodyForm.old;
      if (!(await confirmDialog(`${L(`刪除 ${bodyDate(d)} 的身體組成？`, `Delete the body composition from ${bodyDate(d)}?`)}`, L('刪除後無法復原。飲食裡記的體重不會動。', 'This can\'t be undone. Your weight in Food won\'t change.'), L('刪除', 'Delete'), true))) return;
      state.body = { ...state.body };
      delete state.body[d];
      saveState();
      render();
      toast(L('已刪除', 'Deleted'));
      break;
    }
  }
});
