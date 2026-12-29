'use strict';

/* =========================================================
 * 飲食紀錄（搬自「食光日記」）
 * 這個檔案在 app.js 之前載入：頂層只放常數和函式宣告，
 * 用到 app.js 的工具（state、$、esc、render…）都在執行時才呼叫。
 * ========================================================= */
const MEALS = ['早餐', '午餐', '晚餐', '點心', '宵夜'];
// 日子類型可以自己新增、改名、改顏色（跟食光日記一樣）；這三個是一開始就有的
const DIET_TYPE_LABEL = { rest: L('休息日', 'Rest day'), light: L('輕運動日', 'Light day'), train: L('訓練日', 'Training day') };
const TYPE_COLORS = ['#7c8794', '#a8486a', '#d9653b', '#2e8b6e', '#3a78d4', '#8b5cc7', '#b8860b', '#c94f86'];
const TYPE_MAX = 8;
const WEEK_LABEL = [L('週日', 'Sun'), L('週一', 'Mon'), L('週二', 'Tue'), L('週三', 'Wed'), L('週四', 'Thu'), L('週五', 'Fri'), L('週六', 'Sat')];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 畫面上從週一排到週日
const MACROS = [
  { k: 'p', label: L('蛋白質', 'Protein'), cls: 'm-p' },
  { k: 'c', label: L('碳水', 'Carbs'), cls: 'm-c' },
  { k: 'f', label: L('油脂', 'Fat'), cls: 'm-f' },
];
const DEFAULT_DIET = {
  settings: {
    types: {
      rest: { name: L('休息日', 'Rest day'), color: 0, tdee: 1700, kcal: 1350, p: 95, c: 120, f: 45 },
      light: { name: L('輕運動日', 'Light day'), color: 1, tdee: 1850, kcal: 1450, p: 95, c: 140, f: 45 },
      train: { name: L('訓練日', 'Training day'), color: 2, tdee: 2000, kcal: 1550, p: 100, c: 160, f: 45 },
    },
    order: ['rest', 'light', 'train'],
    week: ['light', 'light', 'light', 'light', 'light', 'light', 'light'], // 週日～週六各是什麼日子
    autoType: 'train', // 有運動紀錄的日子自動變成這個類型（'' = 不自動改）
  },
  dayTypes: {}, // 'YYYY-MM-DD' → 手動指定的類型
  meals: [],    // { id, date, meal, name, kcal, p, c, f, s?（其中糖，含在碳水裡）, note, at }
  weights: {},  // 'YYYY-MM-DD' → kg
};

let mfPhoto = null;
let mfPhotoPending = null; // 照片還在壓縮中（按儲存時要等它）       // 表單裡新拍的照片 { pid, data }，或 'remove'（移除）
let dietDate = null;      // 目前看的日期（null = 今天）
let dietRange = 'week';   // 攝取總覽：week | month

/* ---------- 資料清理（手機儲存或備份檔都會經過這裡） ---------- */
/* ---------- 餐點照片 ----------
 * 手機上先壓縮成 JPEG（長邊 1024px，約 50–150KB），只存在這支手機的 IndexedDB，不上傳雲端
 * （控管 Firebase 免費額度）。以前版本傳上雲端 users/{uid}/photos/{pid} 的舊照片仍讀得到。
 * 餐點紀錄只存照片代號 pid。 */
const PID_RE = /^p[\w-]{6,40}$/;
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/;
const PHOTO_MAX = 280000;   // data URL 長度上限（雲端規則限 500000）
const photoMem = new Map(); // pid → data URL
const photoMiss = new Map(); // pid → 上次雲端也找不到的時間（避免一直重讀）
let photoDbP = null;

function photoDb() {
  if (!photoDbP) {
    photoDbP = new Promise((res, rej) => {
      const r = indexedDB.open('fitapp-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return photoDbP;
}
async function photoIdb(mode, fn) {
  const db = await photoDb();
  return new Promise((res, rej) => {
    const tx = db.transaction('p', mode);
    const req = fn(tx.objectStore('p'));
    tx.oncomplete = () => res(req.result);
    tx.onerror = () => rej(tx.error);
  });
}
const photoGetLocal = (pid) => photoIdb('readonly', (st) => st.get(pid)).catch(() => null);
const photoPutLocal = (pid, data) => photoIdb('readwrite', (st) => st.put(data, pid)).catch(() => {});
const photoDelLocal = (pid) => photoIdb('readwrite', (st) => st.delete(pid)).catch(() => {});

async function loadPhoto(pid) {
  if (photoMem.has(pid)) return photoMem.get(pid);
  let data = await photoGetLocal(pid);
  if (!data && window.cloud && cloud.getPhoto && !(Date.now() - (photoMiss.get(pid) || 0) < 60000)) {
    data = await cloud.getPhoto(pid); // undefined = 雲端還沒連上；null = 雲端沒有
    if (data === null) photoMiss.set(pid, Date.now());
    if (typeof data === 'string' && PHOTO_RE.test(data)) photoPutLocal(pid, data);
  }
  if (typeof data === 'string' && PHOTO_RE.test(data)) { photoMem.set(pid, data); return data; }
  return null;
}

// 把畫面上還沒載入的照片（<img data-pid>）補上
function hydratePhotos(root = document) {
  for (const img of root.querySelectorAll('img[data-pid]:not([src])')) {
    loadPhoto(img.dataset.pid).then((d) => {
      if (d) { img.src = d; img.classList.remove('missing'); return; }
      img.classList.add('missing');
      // 找不到照片：在別支手機拍的（照片只存在拍照的那支手機）
      if (img.classList.contains('mf-photo') && !img.nextElementSibling?.classList.contains('photo-miss')) {
        img.insertAdjacentHTML('afterend', L('<p class="photo-miss small">📷 這張照片只存在拍照的那支手機上（餐點照片不會上傳雲端），文字和營養紀錄都已同步。</p>', '<p class="photo-miss small">📷 This photo is only on the phone that took it (meal photos aren\'t uploaded). The text and nutrition are synced.</p>'));
      }
    });
  }
}

function dropPhoto(pid) {
  photoMem.delete(pid);
  photoDelLocal(pid);
  if (window.cloud && cloud.delPhoto) cloud.delPhoto(pid);
}

// 照片檔 → 縮小的 JPEG data URL（太大就降畫質）
async function compressPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.75, 0.6, 0.45, 0.3]) {
      const d = c.toDataURL('image/jpeg', q);
      if (d.length < PHOTO_MAX) return d;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function mfPhotoHtml(m) {
  const fresh = mfPhoto && mfPhoto !== 'remove' ? mfPhoto.data : null;
  const kept = !mfPhoto && m && (m.pid || m.photo);
  let img = '';
  if (fresh) img = `<img class="mf-photo" src="${fresh}" alt="">`;
  else if (kept && m.pid) img = `<img class="mf-photo" data-pid="${esc(m.pid)}" alt="">`;
  else if (kept) img = `<img class="mf-photo" src="${esc(m.photo)}" alt="" referrerpolicy="no-referrer">`;
  const has = !!img;
  if (has) img = `<div class="mf-photo-wrap">${img}<button type="button" class="photo-dl" data-action="diet-photo-dl" aria-label="${L(`存到手機`, `Save to phone`)}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button></div>`;
  return `${img}
    ${!has && m ? '<div id="mf-orphans"></div>' : ''}
    <div class="mf-photo-btns">
      <label class="btn btn-ghost">📷 ${has ? L('重拍', 'Retake') : L('拍照', 'Take photo')}<input type="file" accept="image/*" capture="environment" class="vh" data-photo-in></label>
      <label class="btn btn-ghost">${L(`🖼️ 相簿`, `🖼️ Photo library`)}<input type="file" accept="image/*" class="vh" data-photo-in></label>
      ${has ? L('<button type="button" class="link-btn small" data-action="diet-photo-del">移除</button>', '<button type="button" class="link-btn small" data-action="diet-photo-del">Remove</button>') : ''}
    </div>
    ${has && aiOn() ? `<button type="button" class="btn btn-block ai-btn" data-action="diet-ai"${aiBusy ? ' disabled' : ''}>${aiBusy ? L('✨ AI 看照片中…', '✨ AI is looking…') : L('✨ AI 估算', '✨ AI estimate')}</button>` : ''}
    ${aiOn() ? `<p class="small muted ai-tip">${L(`有包裝的話，拍背面的`, `For packaged food, a photo of the `)}<b>${L(`營養標示`, `nutrition label`)}</b>${L(`最準`, ` on the back works best`)}${has ? L('；算好之後可以再換成餐點照片', '. You can swap in a meal photo after') : ''}</p>` : ''}`;
}

function refreshPhotoBox() {
  const box = $('#mf-photo-box');
  if (!box) return;
  const m = box.dataset.id ? diet().meals.find((x) => x.id === box.dataset.id) : null;
  box.innerHTML = mfPhotoHtml(m);
  hydratePhotos(box);
  fillOrphans();
}

// 找回照片：這支手機上有、但沒有任何紀錄用到的照片（例如被舊版 App 同步弄掉連結的）
const pidTime = (pid) => parseInt(pid.slice(1, -5), 36) || 0;
async function fillOrphans() {
  const box = $('#mf-orphans');
  const id = $('#mf-photo-box') && $('#mf-photo-box').dataset.id;
  const m = id && diet().meals.find((x) => x.id === id);
  if (!box || !m) return;
  let keys = [];
  try { keys = await photoIdb('readonly', (st) => st.getAllKeys()); } catch (e) { return; }
  const used = new Set(diet().meals.map((x) => x.pid).filter(Boolean));
  const near = (pid) => Math.abs(pidTime(pid) - (m.at || dateObj(m.date).getTime()));
  const orphans = keys.filter((k) => typeof k === 'string' && PID_RE.test(k) && !used.has(k))
    .sort((a, b) => near(a) - near(b)).slice(0, 6);
  if (!orphans.length || !box.isConnected) return;
  box.innerHTML = `<p class="small muted" style="margin:12px 0 6px">${L(`找回照片：這支手機上有 ${orphans.length} 張照片沒接在任何紀錄上，點一下放回這筆`, `Recover a photo: this phone has ${orphans.length} photos not attached to any record. Tap one to put it back here`)}</p>
    <div class="orphans">${orphans.map((pid) => `<button type="button" class="orphan" data-action="diet-photo-reattach" data-pid="${esc(pid)}"><img data-pid="${esc(pid)}" alt=""><small>${md(pidTime(pid))} ${new Date(pidTime(pid)).toTimeString().slice(0, 5)}</small></button>`).join('')}</div>`;
  hydratePhotos(box);
}

document.addEventListener('change', async (e) => {
  const inp = e.target.closest('[data-photo-in]');
  if (!inp || !inp.files || !inp.files[0]) return;
  const file = inp.files[0];
  const box = $('#mf-photo-box');
  if (box) box.classList.add('busy');
  const job = (async () => {
    let data = null;
    try { data = await compressPhoto(file); } catch (x) { data = null; }
    inp.value = '';
    if (!data || !PHOTO_RE.test(data)) { toast(L('這張照片讀不了，換一張試試', 'Can\'t read this photo. Try another one')); return; }
    mfPhoto = { pid: 'p' + uid(), data, file };
  })();
  mfPhotoPending = job;
  await job;
  if (mfPhotoPending === job) mfPhotoPending = null;
  if (box) box.classList.remove('busy');
  refreshPhotoBox();
});

/* ---------- 分享（LINE 等）：把餐點 / 一天的紀錄畫成一張圖 ---------- */
let shareFile = null, shareText = '', shareUrl = null;

function cssVar(n) { return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
const SHARE_FONT = '-apple-system, BlinkMacSystemFont, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function fitText(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
function drawCover(ctx, img, x, y, w, h, r) {
  const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / k, sh = h / k;
  ctx.save();
  rrect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
  ctx.restore();
}
// 餐點照片 → Image（自己拍的從 IndexedDB / 雲端拿；食光日記的網址要能跨網域讀才畫得上去）
async function mealImage(m) {
  let src = null;
  if (m.pid) src = await loadPhoto(m.pid);
  else if (m.photo) src = m.photo;
  if (!src) return null;
  return new Promise((res) => {
    const i = new Image();
    if (!src.startsWith('data:')) i.crossOrigin = 'anonymous';
    const t = setTimeout(() => res(null), 6000);
    i.onload = () => { clearTimeout(t); res(i); };
    i.onerror = () => { clearTimeout(t); res(null); };
    i.src = src;
  });
}
function mdw(key) { const d = dateObj(key); return `${d.getMonth() + 1}/${d.getDate()} ${L('週' + '日一二三四五六'[d.getDay()], WEEKDAY[d.getDay()])}`; }
const SHARE_MACROS = [['p', L('蛋白質', 'Protein'), '--dc-0'], ['c', L('碳水', 'Carbs'), '--dc-2'], ['f', L('油脂', 'Fat'), '--dc-4']];

function macroTiles(ctx, vals, x, y, w) {
  const gap = 20, tw = (w - gap * 2) / 3;
  SHARE_MACROS.forEach(([k, label, color], i) => {
    const tx = x + i * (tw + gap);
    ctx.fillStyle = cssVar('--surface-2');
    rrect(ctx, tx, y, tw, 150, 28); ctx.fill();
    ctx.fillStyle = cssVar(color);
    ctx.beginPath(); ctx.arc(tx + 40, y + 48, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = cssVar('--ink-2');
    ctx.font = `700 30px ${SHARE_FONT}`;
    ctx.fillText(label, tx + 62, y + 59);
    ctx.fillStyle = cssVar('--ink');
    ctx.font = `800 52px ${SHARE_FONT}`;
    const v = fmtW(r1(vals[k] || 0));
    ctx.fillText(v, tx + 30, y + 122);
    ctx.fillStyle = cssVar('--ink-3');
    ctx.font = `600 30px ${SHARE_FONT}`;
    ctx.fillText('g', tx + 36 + measureW(ctx, v, 52), y + 122);
    if (k === 'c' && vals.s) { // 碳水裡面的糖
      ctx.font = `700 26px ${SHARE_FONT}`;
      ctx.fillText(`${L(`糖 ${fmtW(r1(vals.s))}`, `Sugar ${fmtW(r1(vals.s))}`)}`, tx + 36 + measureW(ctx, v, 52) + 34, y + 122);
    }
  });
}
function footer(ctx, W, y) {
  ctx.fillStyle = cssVar('--accent');
  ctx.font = `800 30px ${SHARE_FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('Fit App', W - 96, y);
  ctx.textAlign = 'left';
}

async function mealCard(m) {
  const img = await mealImage(m);
  const W = 1080, P = 48, IN = 96;
  const photoH = img ? Math.round((W - P * 2 - 48) * 0.75) + 24 : 0;
  const H = P + photoH + 610 + (m.note ? 70 : 0) + P;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = cssVar('--bg'); ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = cssVar('--surface'); rrect(ctx, P, P, W - P * 2, H - P * 2, 48); ctx.fill();
  if (img) drawCover(ctx, img, P + 24, P + 24, W - P * 2 - 48, photoH - 24, 32);
  let y = P + photoH + 90;
  ctx.fillStyle = cssVar('--ink-3');
  ctx.font = `700 32px ${SHARE_FONT}`;
  ctx.fillText(`${mealName(m.meal)} · ${mdw(m.date)}`, IN, y);
  y += 78;
  ctx.fillStyle = cssVar('--ink');
  ctx.font = `800 60px ${SHARE_FONT}`;
  ctx.fillText(fitText(ctx, m.name, W - IN * 2), IN, y);
  y += 110;
  ctx.font = `800 96px ${SHARE_FONT}`;
  const k = fmtW(m.kcal);
  ctx.fillText(k, IN, y);
  ctx.fillStyle = cssVar('--ink-2');
  ctx.font = `700 40px ${SHARE_FONT}`;
  ctx.fillText('kcal', IN + measureW(ctx, k, 96) + 14, y);
  y += 50;
  macroTiles(ctx, m, IN, y, W - IN * 2);
  y += 150;
  if (m.note) {
    y += 62;
    ctx.fillStyle = cssVar('--ink-2');
    ctx.font = `500 32px ${SHARE_FONT}`;
    ctx.fillText(fitText(ctx, m.note.replace(/\s+/g, ' '), W - IN * 2), IN, y);
  }
  footer(ctx, W, H - P - 40);
  return c;
}
function measureW(ctx, text, size) {
  const f = ctx.font;
  ctx.font = `800 ${size}px ${SHARE_FONT}`;
  const w = ctx.measureText(text).width;
  ctx.font = f;
  return w;
}

async function dayCard(key) {
  const meals = mealsOn(key).slice(0, 12);
  const imgs = await Promise.all(meals.map(mealImage));
  const tot = totalsOn(key), tg = targetsFor(key);
  const W = 1080, P = 48, IN = 96, ROW = 150;
  const H = P + 520 + meals.length * ROW + 90 + P;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = cssVar('--bg'); ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = cssVar('--surface'); rrect(ctx, P, P, W - P * 2, H - P * 2, 48); ctx.fill();
  let y = P + 96;
  ctx.fillStyle = cssVar('--ink-3');
  ctx.font = `700 32px ${SHARE_FONT}`;
  ctx.fillText(`${L(`${mdw(key)} · 飲食紀錄`, `${mdw(key)} · Food log`)}`, IN, y);
  y += 112;
  ctx.fillStyle = cssVar('--ink');
  ctx.font = `800 96px ${SHARE_FONT}`;
  const k = fmtW(Math.round(tot.kcal));
  ctx.fillText(k, IN, y);
  ctx.fillStyle = cssVar('--ink-2');
  ctx.font = `700 40px ${SHARE_FONT}`;
  ctx.fillText(`/ ${tg.kcal} kcal`, IN + measureW(ctx, k, 96) + 14, y);
  y += 36;
  ctx.fillStyle = cssVar('--surface-2'); rrect(ctx, IN, y, W - IN * 2, 20, 10); ctx.fill();
  const pct = Math.min(1, tot.kcal / Math.max(1, tg.kcal));
  if (pct > 0) { ctx.fillStyle = cssVar(tot.kcal > tg.kcal ? '--warn' : '--accent'); rrect(ctx, IN, y, Math.max(20, (W - IN * 2) * pct), 20, 10); ctx.fill(); }
  y += 56;
  macroTiles(ctx, tot, IN, y, W - IN * 2);
  y += 150 + 40;
  meals.forEach((m, i) => {
    const ry = y + i * ROW;
    ctx.strokeStyle = cssVar('--line'); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(IN, ry); ctx.lineTo(W - IN, ry); ctx.stroke();
    const ty = ry + 21;
    if (imgs[i]) drawCover(ctx, imgs[i], IN, ty, 108, 108, 22);
    else { ctx.fillStyle = cssVar('--surface-2'); rrect(ctx, IN, ty, 108, 108, 22); ctx.fill(); ctx.font = `48px ${SHARE_FONT}`; ctx.fillText('🍽️', IN + 26, ty + 72); }
    ctx.fillStyle = cssVar('--ink-3');
    ctx.font = `700 28px ${SHARE_FONT}`;
    ctx.fillText(mealName(m.meal), IN + 136, ty + 40);
    ctx.fillStyle = cssVar('--ink');
    ctx.font = `700 40px ${SHARE_FONT}`;
    ctx.fillText(fitText(ctx, m.name, W - IN * 2 - 136 - 230), IN + 136, ty + 92);
    ctx.textAlign = 'right';
    ctx.font = `800 44px ${SHARE_FONT}`;
    ctx.fillText(fmtW(m.kcal), W - IN - 70, ty + 78);
    ctx.fillStyle = cssVar('--ink-3');
    ctx.font = `600 26px ${SHARE_FONT}`;
    ctx.fillText('kcal', W - IN, ty + 78);
    ctx.textAlign = 'left';
  });
  footer(ctx, W, H - P - 40);
  return c;
}

function mealShareText(m) {
  return `${L(`${mealName(m.meal)}｜${m.name}\n${fmtW(m.kcal)} kcal · 蛋白質 ${fmtW(m.p)}g · 碳水 ${fmtW(m.c)}g`, `${mealName(m.meal)} | ${m.name}
${fmtW(m.kcal)} kcal · Protein ${fmtW(m.p)}g · Carbs ${fmtW(m.c)}g`)}${m.s ? `${L(`（糖 ${fmtW(m.s)}g）`, ` (sugar ${fmtW(m.s)}g)`)}` : ''} ${L(`· 油脂 ${fmtW(m.f)}g\n${mdw(m.date)}（Fit App）`, ` · Fat ${fmtW(m.f)}g
${mdw(m.date)} (Fit App)`)}`;
}
function dayShareText(key) {
  const tot = totalsOn(key), tg = targetsFor(key);
  const rows = mealsOn(key).map((m) => `${mealName(m.meal)} ${m.name} ${fmtW(m.kcal)} kcal`).join('\n');
  return `${L(`${mdw(key)} 吃了 ${fmtW(Math.round(tot.kcal))} / ${tg.kcal} kcal\n${rows}\n（Fit App）`, `${mdw(key)} ate ${fmtW(Math.round(tot.kcal))} / ${tg.kcal} kcal
${rows}
(Fit App)`)}`;
}

// top：放在預覽上面的東西（訓練分享的期間選單）
async function openShare(canvas, text, name, afterSave = false, top = '') {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) { toast(L('圖片產生失敗', 'Couldn\'t make the image')); return; }
  if (shareUrl) URL.revokeObjectURL(shareUrl);
  shareUrl = URL.createObjectURL(blob);
  shareFile = new File([blob], name.replace(/[\\/:*?"<>|\s]+/g, '_'), { type: 'image/jpeg' });
  shareText = text;
  const canFiles = !!(navigator.canShare && navigator.canShare({ files: [shareFile] }));
  openModal(`
    <div class="row"><h2 style="margin:0">${afterSave ? L('已儲存 ✓ 要分享嗎？', 'Saved ✓ Share it?') : L('分享', 'Share')}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    ${top}
    <img class="share-preview" src="${shareUrl}" alt="${L(`分享圖片預覽`, `Share image preview`)}">
    <div class="btn-row" style="margin-top:0">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${afterSave ? L('不用', 'No thanks') : L('取消', 'Cancel')}</button>
      <button type="button" class="btn btn-primary share-go" data-action="diet-share-go" style="flex:2">${canFiles ? L('分享圖片', 'Share image') : L('下載圖片＋LINE 傳文字', 'Download image + text via LINE')}</button>
    </div>
    <p class="small muted" style="text-align:center;margin:8px 0 0">${canFiles ? L('選 LINE 傳給對方；選「儲存影像」存到手機相簿。', 'Pick an app to send it, or Save Image to keep it in your photos.') : L('這個瀏覽器不能直接分享圖片：先存圖，再開 LINE 傳文字。', 'This browser can\'t share images directly. Save the image first, then send the text in LINE.')}</p>`);
}

// 網頁不能直接寫進相簿：iPhone / Android 用分享選單的「儲存影像」，電腦直接下載
// ---------- AI 看照片估營養：照片送到我們的後端（ai/），金鑰藏在那裡 ----------
// 後端網址；測試時可以用 localStorage 的 fitapp.aiurl 換掉
const AI_URL = (localStorage.getItem('fitapp.aiurl') || 'https://fit-app-ai.onrender.com').replace(/\/$/, '');
// 後端閒置 15 分鐘會休眠，醒來約一分鐘：先用上次問到的結果，按鈕才不會晚一分鐘才出現
const AI_HEALTH = 'fitapp.aihealth';
const AI_AWAKE = 10 * 60e3; // 這麼久以內回應過就當作還醒著
const aiLast = (() => { try { return JSON.parse(localStorage.getItem(AI_HEALTH)) || {}; } catch (e) { return {}; } })();
let aiReady = aiLast.url === AI_URL && aiLast.ai === true; // 後端有開、而且有金鑰才顯示按鈕
let pushReady = aiLast.url === AI_URL && aiLast.push === true; // 後端設好推播金鑰：休息結束可以從伺服器推通知（iPhone 背景唯一的辦法）
let aiSeen = 0;      // 後端上次回應的時間
let aiWaking = null; // 正在叫醒後端

// 問後端醒了沒；沒醒就一直問到醒（最多兩分鐘）。回傳有沒有醒
function aiWake() {
  if (Date.now() - aiSeen < AI_AWAKE) return Promise.resolve(true);
  if (!aiWaking) aiWaking = aiWakeLoop().finally(() => { aiWaking = null; });
  return aiWaking;
}
async function aiWakeLoop() {
  const end = Date.now() + 120e3;
  for (let wait = 2000; ; wait = Math.min(wait * 1.5, 8000)) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 75e3);
    try {
      const r = await fetch(`${AI_URL}/health`, { cache: 'no-store', signal: stop.signal });
      const h = r.ok ? await r.json() : null; // 休眠中也可能回「載入中」的網頁，不是我們的回應就再問
      if (h && h.ok === true) {
        aiSeen = Date.now();
        localStorage.setItem(AI_HEALTH, JSON.stringify({ url: AI_URL, ai: h.ai === true, push: h.push === true }));
        if ((h.ai === true) !== aiReady) { aiReady = h.ai === true; if ($('#mf-photo-box')) refreshPhotoBox(); }
        if ((h.push === true) !== pushReady) { pushReady = h.push === true; if ($('#rest-notify')) render(); }
        if (aiReady) aiAccess(); // 名單可能改過：醒來時順便再問一次
        return true;
      }
    } catch (e) { /* 還沒醒或沒網路 */ } finally { clearTimeout(timer); }
    if (!navigator.onLine || Date.now() + wait > end) return false;
    await new Promise((ok) => setTimeout(ok, wait));
  }
}
// 呼叫後端一律走這裡（休息提醒除外：要馬上送出去）：先確定醒了再送；等比較久就說一聲
async function aiFetch(path, opts, quiet) {
  const hint = quiet ? 0 : setTimeout(() => toast(L('伺服器剛醒來，大約要等 1 分鐘', 'The server is waking up. About a minute')), 4000);
  try { if (!(await aiWake())) throw Object.assign(new Error('asleep'), { net: true }); } finally { clearTimeout(hint); }
  const res = await fetch(AI_URL + path, opts);
  aiSeen = Date.now();
  return res;
}
function aiCheck() {
  // 本機開發（模擬器登入）連不上正式後端：要測就用 fitapp.aiurl 指到本機後端
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !localStorage.getItem('fitapp.aiurl')) return;
  aiWake();
}
aiCheck();
window.addEventListener('online', aiCheck);
// 回到 App、或訓練中太久沒用到後端：先叫醒，休息提醒才會準時
document.addEventListener('visibilitychange', () => { if (!document.hidden) aiCheck(); });
setInterval(() => { if (!document.hidden && state.active && pushOn()) aiCheck(); }, 60e3);

// AI 只給名單上的帳號（Gemini 免費版的條款：不能給未成年、歐洲的人用，也不能送個人資料）。
// 每個帳號問一次後端記起來；還沒問過就先不顯示，不讓不能用的人按了才發現
const AI_OK = 'fitapp.aiok';
const aiOkMap = (() => { try { return JSON.parse(localStorage.getItem(AI_OK)) || {}; } catch (e) { return {}; } })();
const aiUid = () => (window.cloud && window.cloud.signedIn() && window.cloud.uid ? window.cloud.uid() : '');
const aiMine = () => { const u = aiUid(); return u ? aiOkMap[u] : undefined; };
let aiAsking = false;
async function aiAccess() {
  const uid = aiUid();
  if (!uid || !aiReady || aiAsking) return;
  aiAsking = true;
  try {
    const token = await window.cloud.idToken();
    if (!token) return;
    const res = await aiFetch('/ai/check', { method: 'POST', headers: { authorization: `Bearer ${token}` } }, true);
    if (res.status !== 200 && res.status !== 403) return; // 連不上、登入過期：下次再問
    const ok = res.status === 200;
    if (aiOkMap[uid] === ok) return;
    aiOkMap[uid] = ok;
    try { localStorage.setItem(AI_OK, JSON.stringify(aiOkMap)); } catch (e) { /* 存不了就下次再問 */ }
    render();
    if ($('#mf-photo-box')) refreshPhotoBox();
  } catch (e) { /* 沒網路：下次再問 */ } finally { aiAsking = false; }
}
const aiOn = () => aiReady && aiMine() === true;
// 登入了、但還不知道能不能用 AI（或名單改過）：問一次
const aiNoAccessMsg = L('AI 功能目前只開放給部分帳號', 'AI features are only open to some accounts for now');

async function aiEstimate(dataUrl, hint) {
  const token = window.cloud && (await window.cloud.idToken());
  if (!token) throw Object.assign(new Error('login'), { status: 401 });
  const res = await aiFetch('/estimate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ image: dataUrl.split(',')[1], hint: hint.slice(0, 40), lang: LANG }),
  });
  if (!res.ok) throw Object.assign(new Error('ai'), { status: res.status });
  return res.json();
}

let aiBusy = false;
async function runAi() {
  if (aiBusy) return;
  if (!aiOn()) { toast(!aiUid() ? L('登入雲端同步後才能用 AI 估算', 'Sign in to cloud sync to use AI estimates') : aiMine() === false ? aiNoAccessMsg : L('AI 現在連不上，等一下再試', 'Can\'t reach the AI right now. Try again later')); return; }
  if (mfPhotoPending) await mfPhotoPending;
  const img = $('#mf-photo-box img.mf-photo');
  const src = img && img.getAttribute('src');
  if (!src || !src.startsWith('data:image/jpeg')) { toast(L('先拍一張照片', 'Take a photo first')); return; }
  const btn = $('[data-action="diet-ai"]');
  aiBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = L('✨ AI 看照片中…', '✨ AI is looking…'); }
  try {
    const r = await aiEstimate(src, $('#mf-name').value.trim());
    if (!$('#mf-name')) return; // 表單已經關了
    const num = (x, max) => Math.max(0, Math.min(max, Math.round((+x || 0) * 10) / 10));
    if (!$('#mf-name').value.trim() && r.name) $('#mf-name').value = String(r.name).slice(0, 40);
    resetFoods(); // 整筆換成 AI 估的
    setField('kcal', Math.round(num(r.kcal, 9999)));
    setField('p', num(r.p, 999)); setField('c', num(r.c, 999)); setField('f', num(r.f, 999)); setField('s', Math.min(num(r.s, 999), num(r.c, 999)));
    syncOwn();
    updateCalc();
    const note = $('#mf-note');
    // 備註放 AI 拆開估的每一樣（再估一次就換新的；自己寫的不蓋掉）
    if (r.note && note && (!note.value.trim() || note.value.startsWith('AI：'))) note.value = 'AI：' + String(r.note).slice(0, 400);
    toast(r.label ? L('照包裝標示填好了，對一下數字', 'Filled in from the label. Check the numbers') : L('AI 估好了，數字可以自己改', 'AI estimate done. You can edit the numbers'));
  } catch (e) {
    toast(e.status === 429 ? L('今天的 AI 次數用完了，明天再試，或先自己填', 'You\'ve used today\'s AI estimates. Try again tomorrow, or fill it in yourself')
      : e.status === 401 ? L('登入過期了，到「我的」重新登入', 'You\'ve been signed out. Sign in again under Me')
      : e.status === 403 ? L('這個帳號沒有開通 AI 估算', 'This account doesn\'t have AI estimates')
      : !navigator.onLine ? L('沒有網路，等一下再試', 'No internet. Try again later') : L('AI 這次沒估出來，再按一次試試', 'The AI couldn\'t estimate it this time. Tap again'));
  } finally {
    aiBusy = false;
    const b = $('[data-action="diet-ai"]');
    if (b) { b.disabled = false; b.textContent = L('✨ AI 估算', '✨ AI estimate'); }
  }
}

function dataUrlBlob(d) {
  const [head, b64] = d.split(',');
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg' });
}

// 編輯畫面照片右上角的下載鈕：剛拍的用原始檔（全畫質），已存的用 App 裡那張
function savePhotoInForm() {
  const box = $('#mf-photo-box');
  const img = box && box.querySelector('img.mf-photo');
  const src = img && img.getAttribute('src');
  const name = ($('#mf-name') && $('#mf-name').value.trim()) || L('照片', 'Photo');
  const fname = `FitApp_${name}.jpg`;
  if (mfPhoto && mfPhoto !== 'remove' && mfPhoto.file && /^image\//.test(mfPhoto.file.type)) return saveOriginal(mfPhoto.file, fname);
  if (src && src.startsWith('data:')) return saveOriginal(dataUrlBlob(src), fname);
  toast(L('照片還在載入，稍等一下再按', 'The photo is still loading. Tap again in a moment'));
}

async function saveOriginal(blob, fname) {
  if (!blob) return;
  const f = new File([blob], (fname || blob.name || L('FitApp照片.jpg', 'FitApp-photo.jpg')).replace(/[\\/:*?"<>|\s]+/g, '_'), { type: blob.type || 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); toast(L('選「儲存影像」就會存進相簿', 'Pick Save Image to put it in your photos')); } catch (e) { /* 取消 */ }
    return;
  }
  const url = URL.createObjectURL(f);
  const a = document.createElement('a');
  a.href = url; a.download = f.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function shareGo() {
  if (!shareFile) return;
  if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
    // 只傳圖片：LINE 收到「圖片＋文字」時常常只留文字
    try { await navigator.share({ files: [shareFile] }); closeModal(); } catch (e) {
      if (e.name !== 'AbortError') toast(L('分享沒有成功，再試一次', 'Sharing didn\'t work. Try again'));
    }
    return;
  }
  const a = document.createElement('a');
  a.href = shareUrl; a.download = shareFile.name;
  document.body.appendChild(a); a.click(); a.remove();
  window.open(`https://line.me/R/share?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
}

function cleanDiet(d) {
  const out = structuredClone(DEFAULT_DIET);
  if (!d || typeof d !== 'object') return out;
  const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

  const st = d.settings;
  if (st && typeof st === 'object' && st.types && typeof st.types === 'object') {
    const safeId = (v) => typeof v === 'string' && /^[\w-]{1,24}$/.test(v);
    const types = {};
    // 順序：照 order，沒列到的補在後面（舊版資料沒有 order）
    const ids = [...(Array.isArray(st.order) ? st.order : []), ...Object.keys(st.types)]
      .filter((id, i, a) => safeId(id) && st.types[id] && typeof st.types[id] === 'object' && a.indexOf(id) === i)
      .slice(0, TYPE_MAX);
    ids.forEach((id, i) => {
      const src = st.types[id];
      const base = DEFAULT_DIET.settings.types[id] || DEFAULT_DIET.settings.types.light;
      const t = { name: str(src.name, 12).trim() || DIET_TYPE_LABEL[id] || `${L(`日子 ${i + 1}`, `Day ${i + 1}`)}`,
        color: Number.isInteger(src.color) && src.color >= 0 && src.color < TYPE_COLORS.length ? src.color : (base === DEFAULT_DIET.settings.types[id] ? base.color : i % TYPE_COLORS.length) };
      for (const k of ['tdee', 'kcal', 'p', 'c', 'f']) t[k] = num(src[k], 9999) ?? base[k];
      types[id] = t;
    });
    if (ids.length) {
      out.settings.types = types;
      out.settings.order = ids;
      const ok = (v) => typeof v === 'string' && v in types;
      // 舊版只有「沒練的日子預設」：整週都用它
      const fallback = ok(st.defaultType) ? st.defaultType : ok('light') ? 'light' : ids[0];
      out.settings.week = [0, 1, 2, 3, 4, 5, 6].map((i) => (Array.isArray(st.week) && ok(st.week[i]) ? st.week[i] : fallback));
      out.settings.autoType = st.autoType === '' ? '' : ok(st.autoType) ? st.autoType : ok('train') ? 'train' : '';
    }
  }
  if (d.dayTypes && typeof d.dayTypes === 'object') {
    for (const [k, v] of Object.entries(d.dayTypes)) if (isDate(k) && typeof v === 'string' && v in out.settings.types) out.dayTypes[k] = v;
  }
  if (Array.isArray(d.meals)) {
    out.meals = d.meals
      .filter((m) => m && typeof m.id === 'string' && /^[\w-]{1,40}$/.test(m.id) && isDate(m.date))
      .map((m) => ({
        id: m.id,
        date: m.date,
        meal: MEALS.includes(m.meal) ? m.meal : '點心',
        name: str(m.name, 40) || L('未命名', 'Untitled'),
        kcal: num(m.kcal, 9999) ?? 0,
        p: num(m.p, 999) ?? 0,
        c: num(m.c, 999) ?? 0,
        f: num(m.f, 999) ?? 0,
        ...(num(m.s, 999) ? { s: num(m.s, 999) } : {}),
        note: str(m.note, 500),
        at: num(m.at, 1e14) ?? 0,
        // 只收 https 圖片網址（從食光日記匯入的照片）
        // 自己拍的照片：只存代號，照片本身在 IndexedDB / 雲端 photos
        ...(typeof m.pid === 'string' && PID_RE.test(m.pid) ? { pid: m.pid } : {}),
        ...(typeof m.photo === 'string' && /^https:\/\/[\w.-]+\/[^\s"'<>\\]{1,500}$/.test(m.photo) ? { photo: m.photo } : {}),
      }));
  }
  if (d.weights && typeof d.weights === 'object') {
    for (const [k, v] of Object.entries(d.weights)) {
      const w = num(v, 500);
      if (isDate(k) && w) out.weights[k] = w;
    }
  }
  return out;
}

/* ---------- 查詢 ---------- */
const diet = () => state.diet;
const todayKey = () => ymd(Date.now());
const curDate = () => dietDate || todayKey();

function shiftDate(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  return ymd(new Date(y, m - 1, d + days));
}
function dateObj(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function trainedOn(key) {
  return state.sessions.some((s) => ymd(s.startedAt) === key) || (state.active && ymd(state.active.startedAt) === key)
    || (state.activities || []).some((a) => a.date === key);
}
// 手動指定 > 那天有運動紀錄（自動類型） > 星期幾的設定
function autoTypeFor(key) {
  const st = diet().settings;
  if (st.autoType && st.types[st.autoType] && trainedOn(key)) return { type: st.autoType, why: L('這天有運動紀錄', 'You worked out this day') };
  const w = st.week[dateObj(key).getDay()];
  return { type: st.types[w] ? w : st.order[0], why: `${L(`${WEEK_LABEL[dateObj(key).getDay()]}的設定`, `Set for ${WEEK_LABEL[dateObj(key).getDay()]}`)}` };
}
function dayTypeFor(key) {
  const manual = diet().dayTypes[key];
  if (manual && diet().settings.types[manual]) return { type: manual, auto: false };
  return { type: autoTypeFor(key).type, auto: true };
}
const typeName = (id) => (diet().settings.types[id] || {}).name || '';
const typeColor = (id) => TYPE_COLORS[(diet().settings.types[id] || {}).color || 0];
const typeStyle = (id) => `--tc:${typeColor(id)}`;
const targetsFor = (key) => diet().settings.types[dayTypeFor(key).type];
const mealsOn = (key) => diet().meals.filter((m) => m.date === key).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.at - b.at);

function totalsOn(key) {
  const t = { kcal: 0, p: 0, c: 0, f: 0, s: 0, n: 0 };
  for (const m of diet().meals) {
    if (m.date !== key) continue;
    t.kcal += m.kcal; t.p += m.p; t.c += m.c; t.f += m.f; t.s += m.s || 0; t.n += 1;
  }
  return t;
}
const r1 = (v) => Math.round(v * 10) / 10;

function dayLabel(key) {
  const today = todayKey();
  if (key === today) return L('今天', 'Today');
  if (key === shiftDate(today, -1)) return L('昨天', 'Yesterday');
  const d = dateObj(key);
  return `${L(`${d.getMonth() + 1}/${d.getDate()} 週${WEEKDAY[d.getDay()]}`, `${d.getMonth() + 1}/${d.getDate()} ${WEEKDAY[d.getDay()]}`)}`;
}

// 最近 n 天中「有飲食紀錄」的那幾天的平均赤字
function avgDeficit(endKey, n) {
  const vals = [];
  for (let i = 0; i < n; i++) {
    const k = shiftDate(endKey, -i);
    const t = totalsOn(k);
    if (t.n && k !== todayKey()) vals.push(t.kcal - targetsFor(k).tdee); // 今天還沒吃完，先不算
  }
  if (!vals.length && endKey === todayKey() && totalsOn(endKey).n) vals.push(totalsOn(endKey).kcal - targetsFor(endKey).tdee); // 只有今天有記
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
}

/* =========================================================
 * 畫面
 * ========================================================= */
function renderDiet() {
  const key = curDate();
  const today = todayKey();
  const dt = dayTypeFor(key);
  const tg = targetsFor(key);
  const tot = totalsOn(key);
  const pct = Math.min(100, (tot.kcal / Math.max(1, tg.kcal)) * 100);
  const over = tot.kcal > tg.kcal;
  const deficit = Math.round(tot.kcal - tg.tdee);
  const weekDef = avgDeficit(key, 7);
  const w = diet().weights[key];

  const rings = MACROS.map(({ k, label, cls }) => {
    const C = 2 * Math.PI * 30;
    const frac = Math.min(1, tot[k] / Math.max(1, tg[k]));
    return `
      <div class="m-ring ${cls}">
        <div class="m-ring-svg">
          <svg viewBox="0 0 72 72"><circle class="mr-track" cx="36" cy="36" r="30"/>
            <circle class="mr-arc" cx="36" cy="36" r="30" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - frac)}"/></svg>
          <span><b class="num">${fmtW(r1(tot[k]))}</b><small>/ ${tg[k]}g</small></span>
        </div>
        <div class="m-ring-label">${label}${k === 'c' && tot.s ? `<small class="m-sugar num">${L(`其中糖 ${fmtW(r1(tot.s))}g`, `incl. sugar ${fmtW(r1(tot.s))}g`)}</small>` : ''}</div>
      </div>`;
  }).join('');

  const meals = mealsOn(key);
  let lastMeal = '';
  const mealRows = meals.map((m) => {
    const head = m.meal !== lastMeal ? `<div class="meal-group">${mealName(m.meal)}</div>` : '';
    lastMeal = m.meal;
    return `${head}
      <button type="button" class="meal-item" data-action="diet-edit" data-id="${esc(m.id)}">
        ${m.pid ? `<img class="meal-thumb" data-pid="${esc(m.pid)}" alt="">` : m.photo ? `<img class="meal-thumb" src="${esc(m.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}
        <span class="meal-main"><b>${esc(m.name)}</b>
          <span class="meal-macros num"><i class="m-p"></i>${fmtW(m.p)} <i class="m-c"></i>${fmtW(m.c)} <i class="m-f"></i>${fmtW(m.f)} g</span>
          ${m.note ? `<span class="meal-note">${esc(m.note)}</span>` : ''}
        </span>
        <span class="meal-kcal num">${fmtW(m.kcal)}<small> kcal</small></span>
      </button>`;
  }).join('');

  if (deskView()) return dietDeskHtml({ key, today, dt, tg, tot, over, deficit, weekDef, w, meals, mealRows }); // 電腦版儀表板（desk.js）
  return `
    <div class="diet-nav">
      <button type="button" class="icon-btn" data-action="diet-prev" aria-label="${L(`前一天`, `Previous day`)}">‹</button>
      <div class="diet-date"><b>${dayLabel(key)}</b><span class="num">${key}</span></div>
      <label class="icon-btn cal-btn" aria-label="${L(`選擇日期`, `Pick a date`)}">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
        <input type="date" id="diet-date-input" value="${key}" max="${today}">
      </label>
      <button type="button" class="icon-btn" data-action="diet-next" aria-label="${L(`後一天`, `Next day`)}"${key >= today ? ' disabled' : ''}>›</button>
    </div>

    <div class="peek-wrap"><img class="mascot mascot-peek mascot-ds" src="mascots/lulu.png" alt="" aria-hidden="true">
    <div class="card diet-sum">
      <div class="ds-hero" style="${typeStyle(dt.type)}">
      <div class="row ds-head">
        <div>
          <div class="small muted">${key === today ? L('今天', 'Eaten today') : L('這天', 'Eaten this day')}${L(`吃了`, ``)}</div>
          <div class="pg-now"><b class="num${over ? ' over' : ''}">${fmtW(Math.round(tot.kcal))}</b><small>/ ${tg.kcal} kcal</small></div>
        </div>
        <span class="spacer"></span>
        <div class="ds-chips">
          <button type="button" data-action="diet-weight-open" class="w-chip${w ? ' has' : ''}" aria-label="${w ? `${L(`體重 ${fmtW(w)} kg`, `Weight ${fmtW(w)} kg`)}` : L('這天還沒記體重', 'No weight logged this day')}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0L5 8zM19 8l-2.5 6a3 3 0 0 0 5 0L19 8z"/></svg>
            <span><b class="num">${w ? fmtW(w) : '--'}</b> kg</span></button>
        </div>
      </div>
      <div class="kcal-bar${over ? ' over' : ''}"><div style="width:${pct}%"></div></div>
      <div class="row ds-foot">
        <button type="button" class="ds-type" data-action="diet-type" aria-label="${L(`日子類型：${esc(typeName(dt.type))}，點一下更改`, `Day type: ${esc(typeName(dt.type))}. Tap to change`)}">${esc(typeName(dt.type))}${dt.auto ? L('<small>自動</small>', '<small>auto</small>') : ''}<span aria-hidden="true">›</span></button>
        <span class="spacer"></span>
        <div class="kcal-left small">${over ? `${L(`超過`, `Over by`)} <b class="num">${fmtW(Math.round(tot.kcal - tg.kcal))}</b> kcal` : `${L(`還可以吃`, `Left:`)} <b class="num">${fmtW(Math.round(tg.kcal - tot.kcal))}</b> kcal`}</div>
      </div>
      </div>
      <div class="def-box">
        <div class="def-tile"><span>${key === today ? L('今日赤字', 'Today\'s deficit') : L('這天赤字', 'That day\'s deficit')}</span>${tot.n ? `<b class="num ${deficit <= 0 ? 'good' : 'warn'}">${deficit > 0 ? '+' : ''}${deficit}<small>kcal</small></b>` : '<b class="muted">—</b>'}</div>
        <div class="def-tile"><span>${L(`週均赤字`, `7-day avg.`)}</span>${weekDef == null ? '<b class="muted">—</b>' : `<b class="num ${weekDef <= 0 ? 'good' : 'warn'}">${weekDef > 0 ? '+' : ''}${weekDef}<small>kcal</small></b>`}</div>
      </div>
      <div class="m-rings">${rings}</div>
    </div>
    </div>

    <div class="diet-actions">
      <button type="button" class="btn btn-primary btn-lg" data-action="diet-add">${L(`＋ 新增飲食紀錄`, `＋ Add food`)}</button>
      <button type="button" class="btn btn-lg btn-weight" data-action="diet-weight-open">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0L5 8zM19 8l-2.5 6a3 3 0 0 0 5 0L19 8z"/></svg>${L(`記體重`, `Weight`)}</button>
    </div>

    <div class="mascot mascot-say" aria-hidden="true"><img src="mascots/mimi-avatar.png" alt=""><span>${
      !meals.length ? L('今天吃什麼呢？記下來給我看看～', 'What are you eating today? Log it so I can see~')
        : over ? L('吃超過一點點，明天再平衡回來就好 ♡', 'A little over. Just balance it out tomorrow ♡')
        : tg.kcal - tot.kcal < 300 ? L('快達標了，吃得剛剛好！', 'Almost there. Just right!')
        : L('記得吃飽飽，才有力氣練 💪', 'Eat well so you have energy to train 💪')}</span></div>

    <div class="section-title title-row">${L(`當日餐點`, `Meals`)}${meals.length ? L('<button type="button" class="link-btn small" data-action="diet-share-day">分享這天 ›</button>', '<button type="button" class="link-btn small" data-action="diet-share-day">Share this day ›</button>') : ''}</div>
    ${meals.length
      ? `<div class="card meal-list">${mealRows}</div>`
      : `<div class="card empty diet-empty"><span class="empty-ico">🥗</span><b>${L(`這天還沒有紀錄`, `Nothing logged this day`)}</b>${L(`新增第一筆吧！`, `Add the first one!`)}</div>`}

`;
}

// 記體重：摘要卡右上角的小按鈕打開
function openWeightForm(key) {
  const w = diet().weights[key];
  const prev = Object.keys(diet().weights).filter((k) => k < key).sort().pop();
  openModal(`
    <div class="row"><h2 style="margin:0">${L(`${dayLabel(key)}的體重`, `Weight on ${dayLabel(key)}`)}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <div class="row w-form">
      <input class="inp" id="w-input" type="text" inputmode="decimal" placeholder="${L('輸入體重', 'Enter weight')}" value="${w ? fmtW(w) : ''}" aria-label="${L(`體重`, `Weight`)}">
      <span class="muted">kg</span>
    </div>
    ${prev ? `<p class="small muted" style="margin:8px 2px 0">${L(`上次 ${prev.slice(5).replace('-', '/')}：${fmtW(diet().weights[prev])} kg`, `Last time (${prev.slice(5).replace('-', '/')}): ${fmtW(diet().weights[prev])} kg`)}</p>` : ''}
    <div class="btn-row">
      ${w ? L('<button type="button" class="btn btn-danger" data-action="diet-weight-del">刪除</button>', '<button type="button" class="btn btn-danger" data-action="diet-weight-del">Delete</button>') : ''}
      <button type="button" class="btn btn-primary" data-action="diet-weight" style="flex:2">${w ? L('更新', 'Update') : L('記錄', 'Log')}</button>
    </div>`);
  setTimeout(() => { const i = $('#w-input'); if (i) i.focus(); }, 50);
}

/* ---------- 攝取總覽 ---------- */
function overviewHtml() {
  const n = dietRange === 'week' ? 7 : 30;
  const end = todayKey();
  const days = Array.from({ length: n }, (_, i) => shiftDate(end, i - n + 1));
  const rows = days.map((k) => ({ k, t: totalsOn(k), tg: targetsFor(k) }));
  const logged = rows.filter((r) => r.t.n);
  const whole = logged.filter((r) => r.k !== end), base = whole.length ? whole : logged; // 平均不算還沒吃完的今天
  const avg = (f) => (base.length ? base.reduce((a, r) => a + f(r), 0) / base.length : 0);

  const weights = Object.entries(diet().weights).filter(([k]) => k >= days[0] && k <= end).sort(([a], [b]) => a.localeCompare(b));
  const weightChart = weights.length
    ? lineChartHtml(weights.map(([k, v]) => ({ t: dateObj(k).getTime(), v, tip: `<b>${fmtW(v)} kg</b>`, label: `${fmtW(v)}` })))
    : L('<p class="chart-empty">持續記錄體重以顯示趨勢</p>', '<p class="chart-empty">Keep logging your weight to see the trend</p>');

  return `
    <div class="card overview">
      <div class="row">
        <b>${L(`攝取總覽`, `Intake overview`)}</b>
        <span class="spacer"></span>
        <div class="seg">
          <button type="button" class="${dietRange === 'week' ? 'active' : ''}" data-action="diet-range" data-v="week">${L(`近 7 天`, `7 days`)}</button>
          <button type="button" class="${dietRange === 'month' ? 'active' : ''}" data-action="diet-range" data-v="month">${L(`近 30 天`, `30 days`)}</button>
        </div>
      </div>
      <div class="ov-stats ov-stats-2">
        <div class="ov-stat ov-kcal"><span>${L(`日均大卡`, `Kcal / day`)}</span><b class="num">${Math.round(avg((r) => r.t.kcal))}</b></div>
        <div class="ov-stat ov-p"><span>${L(`日均蛋白質`, `Protein`)}</span><b class="num">${Math.round(avg((r) => r.t.p))}<small>g</small></b></div>
      </div>

      <div class="chart-head">
        <span>${L(`大卡趨勢`, `Calorie trend`)}</span>
        <span class="lg"><i class="lg-target"></i>${L('目標', 'Target')}</span>
        <span class="lg"><i class="lg-intake"></i>${L(`攝取`, `Intake`)}</span>
      </div>
      ${kcalChartHtml(rows)}

      <div class="chart-head" style="margin-top:18px">
        <span>${L(`三大營養素`, `Macros`)}</span>
        ${MACROS.map((m) => `<span class="lg"><i class="lg-sw ${m.cls}"></i>${m.label}</span>`).join('')}
      </div>
      ${macroChartHtml(rows)}

      <div class="w-trend">
        <div class="chart-head"><span>${L(`體重趨勢`, `Weight trend`)}</span></div>
        ${weightChart}
      </div>
    </div>`;
}

const CH = { W: 340, H: 160, L: 34, R: 8, T: 12, B: 22 };

function xAxisLabels(rows, x, bw) {
  const n = rows.length;
  return rows.map((r, i) => {
    const d = dateObj(r.k);
    const show = n <= 7 || i % 7 === (n - 1) % 7;
    if (!show) return '';
    const text = n <= 7 ? `${L(`週${WEEKDAY[d.getDay()]}`, `${WEEKDAY[d.getDay()]}`)}` : `${d.getMonth() + 1}/${d.getDate()}`;
    return `<text x="${x(i) + bw / 2}" y="${CH.H - 6}" text-anchor="middle">${text}</text>`;
  }).join('');
}

function yGrid(maxV, fmt = (v) => v) {
  const step = niceStep(maxV / 3);
  const top = Math.max(step, Math.ceil(maxV / step) * step);
  const y = (v) => CH.T + (1 - v / top) * (CH.H - CH.T - CH.B);
  let g = '';
  for (let v = 0; v <= top + step / 2; v += step) {
    g += `<line x1="${CH.L}" x2="${CH.W - CH.R}" y1="${y(v)}" y2="${y(v)}"/>`;
    g += `<text x="${CH.L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
  }
  return { y, grid: g };
}

function barGeom(n) {
  const slot = (CH.W - CH.L - CH.R) / n;
  const bw = Math.max(3, slot * (n <= 7 ? 0.5 : 0.62));
  return { slot, bw, x: (i) => CH.L + i * slot + (slot - bw) / 2 };
}

// 頂端圓角、底部貼齊基準線的長條
function barPath(x, y0, w, h, r = 4) {
  if (h <= 0) return '';
  r = Math.min(r, w / 2, h);
  return `M${x},${y0}V${y0 - h + r}Q${x},${y0 - h} ${x + r},${y0 - h}H${x + w - r}Q${x + w},${y0 - h} ${x + w},${y0 - h + r}V${y0}Z`;
}

function kcalChartHtml(rows) {
  const maxV = Math.max(500, ...rows.map((r) => Math.max(r.t.kcal, r.tg.kcal)));
  const { y, grid } = yGrid(maxV);
  const { slot, bw, x } = barGeom(rows.length);
  const base = y(0);
  let bars = '', target = '', hits = '';
  rows.forEach((r, i) => {
    bars += `<path class="kc-bar${r.t.kcal > r.tg.kcal ? ' over' : ''}" d="${barPath(x(i), base, bw, base - y(r.t.kcal))}"/>`;
    const tx0 = CH.L + i * slot + 1, tx1 = CH.L + (i + 1) * slot - 1;
    target += `<line class="kc-target" x1="${tx0}" x2="${tx1}" y1="${y(r.tg.kcal)}" y2="${y(r.tg.kcal)}"/>`;
    const tip = `${dayLabel(r.k)}<br><b>${Math.round(r.t.kcal)}</b> / ${r.tg.kcal} kcal`;
    hits += `<rect class="hit" x="${CH.L + i * slot}" y="${CH.T}" width="${slot}" height="${CH.H - CH.T - CH.B}" data-tip="${esc(tip)}" data-cx="${x(i) + bw / 2}" data-cy="${Math.min(y(r.t.kcal), y(r.tg.kcal))}"/>`;
  });
  return `
    <div class="chart-wrap bar-chart">
      <svg class="chart" viewBox="0 0 ${CH.W} ${CH.H}" role="img" aria-label="${L(`每日攝取大卡與目標`, `Daily calories vs. target`)}">
        <g class="grid">${grid.replace(/<text[^>]*>[^<]*<\/text>/g, '')}</g>
        <g class="axis">${grid.replace(/<line[^>]*\/>/g, '')}${xAxisLabels(rows, x, bw)}</g>
        ${bars}${target}${hits}
      </svg>
      <div class="tip" hidden></div>
    </div>`;
}

function macroChartHtml(rows) {
  const maxV = Math.max(50, ...rows.map((r) => r.t.p + r.t.c + r.t.f));
  const { y, grid } = yGrid(maxV);
  const { slot, bw, x } = barGeom(rows.length);
  const base = y(0);
  let bars = '', hits = '';
  rows.forEach((r, i) => {
    let acc = 0;
    const segs = MACROS.map((m) => ({ ...m, v: r.t[m.k] })).filter((s) => s.v > 0);
    segs.forEach((s, j) => {
      const y0 = y(acc), y1 = y(acc + s.v);
      acc += s.v;
      const top = j === segs.length - 1;
      // 疊起來的段之間留 2px 縫；只有最上面那段是圓角
      const h = Math.max(0, y0 - y1 - (top ? 0 : 2));
      bars += top
        ? `<path class="mc-seg ${s.cls}" d="${barPath(x(i), y0, bw, h)}"/>`
        : `<rect class="mc-seg ${s.cls}" x="${x(i)}" y="${y0 - h}" width="${bw}" height="${h}"/>`;
    });
    const tip = `${dayLabel(r.k)}<br>${MACROS.map((m) => `${m.label} <b>${Math.round(r.t[m.k])}</b>g`).join('<br>')}`;
    hits += `<rect class="hit" x="${CH.L + i * slot}" y="${CH.T}" width="${slot}" height="${CH.H - CH.T - CH.B}" data-tip="${esc(tip)}" data-cx="${x(i) + bw / 2}" data-cy="${y(acc)}"/>`;
  });
  return `
    <div class="chart-wrap bar-chart">
      <svg class="chart" viewBox="0 0 ${CH.W} ${CH.H}" role="img" aria-label="${L(`每日三大營養素克數`, `Daily macros in grams`)}">
        <g class="grid">${grid.replace(/<text[^>]*>[^<]*<\/text>/g, '')}</g>
        <g class="axis">${grid.replace(/<line[^>]*\/>/g, '')}${xAxisLabels(rows, x, bw)}</g>
        ${bars}${hits}
      </svg>
      <div class="tip" hidden></div>
    </div>`;
}

function bindBarTips() {
  for (const wrap of $$('.bar-chart')) {
    const svg = $('svg', wrap);
    const tip = $('.tip', wrap);
    const show = (e) => {
      const hit = e.target.closest('.hit');
      if (!hit) return;
      $$('.hit.on', svg).forEach((h) => h.classList.remove('on'));
      hit.classList.add('on');
      const rect = svg.getBoundingClientRect();
      const sx = rect.width / CH.W, sy = rect.height / CH.H;
      tip.innerHTML = hit.dataset.tip;
      tip.hidden = false;
      tip.style.left = `${Math.min(rect.width - 60, Math.max(60, +hit.dataset.cx * sx))}px`;
      tip.style.top = `${Math.max(36, +hit.dataset.cy * sy - 8)}px`;
    };
    svg.addEventListener('pointerover', show);
    svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; $$('.hit.on', svg).forEach((h) => h.classList.remove('on')); });
  }
}

/* =========================================================
 * 新增 / 編輯餐點
 * ========================================================= */
const MF_FIELDS = [
  // 拖曳有段數（跟食光日記一樣）；數字框仍可輸入任意值
  { k: 'kcal', label: L('大卡', 'Calories'), unit: 'kcal', max: 2000, step: 50 },
  { k: 'p', label: L('蛋白質', 'Protein'), unit: 'g', max: 200, step: 5 },
  { k: 'c', label: L('碳水', 'Carbs'), unit: 'g', max: 200, step: 5 },
  { k: 'f', label: L('油脂', 'Fat'), unit: 'g', max: 200, step: 5 },
  { k: 's', label: L('其中糖', 'incl. sugar'), unit: 'g', max: 100, step: 1, sub: true }, // 含在碳水裡，不另外算熱量
];

function guessMeal() {
  const h = new Date().getHours();
  return h < 10 ? '早餐' : h < 14 ? '午餐' : h < 17 ? '點心' : h < 21 ? '晚餐' : '宵夜';
}

// 常吃的：吃過的餐點依最近一次排序，同名只留最新
function quickPicks() {
  const seen = new Set();
  const out = [];
  for (const m of [...diet().meals].sort((a, b) => b.at - a.at)) {
    if (seen.has(m.name)) continue;
    seen.add(m.name);
    out.push(m);
    if (out.length >= 12) break;
  }
  return out;
}

/* ---------- 食物表（foods.js）：打名稱就帶出熱量 ---------- */
// 食物表有四千樣，不跟著頁面一起下載：打開 App 幾秒後在背後載入，打開「新增紀錄」時還沒有就馬上載入。
// 存在手機裡（sw.js），之後沒網路也能查
let foodsLoading;
const foodsReady = () => typeof FOODS !== 'undefined';
function loadFoods() {
  if (foodsReady()) return Promise.resolve(true);
  return foodsLoading || (foodsLoading = new Promise((done) => {
    const s = document.createElement('script');
    s.src = 'foods.js?v=dev';
    s.onload = () => done(foodsReady());
    s.onerror = () => { s.remove(); foodsLoading = null; done(false); };
    document.head.appendChild(s);
  }));
}
window.addEventListener('load', () => setTimeout(() => { if (dietOn() && !document.documentElement.classList.contains('is-new')) loadFoods(); }, 2500));

const FD = { zh: 0, en: 1, alias: 2, unit: 3, unitEn: 4, g: 5, n: 6, vals: 7, opt: 12 };
const foodName = (f) => f[EN ? FD.en : FD.zh];
// 英文的單位超過 1 要加複數（2 eggs、10 pieces）；括號前面那個字才加
function foodUnit(f, n = 1) {
  if (!EN) return f[FD.unit];
  if (n <= 1 || /^(shrimp|fish|tbsp|tsp|medium|large)\b/.test(f[FD.unitEn])) return f[FD.unitEn];
  return f[FD.unitEn].replace(/^[a-z ]*[a-z]/, (w) => w + (/(x|ch|sh|ss)$/.test(w) ? 'es' : 's'));
}
const foodKcal = (f, n) => aboutKcal(f, f[FD.vals] * n);
// 能點選的（便當的飯和配菜、手搖的甜度和加料…）：x.picks 是每一組勾了哪幾樣
const optGroups = (f) => (f[FD.opt] ? f[FD.opt][1].map(([g]) => FOOD_OPTS[g]) : []);
const foodVals = (x) => (x.picks
  ? x.f[FD.opt][0].map((v, k) => v + optGroups(x.f).reduce((a, g, i) => a + x.picks[i].reduce((b, j) => b + g[3][j][2 + k], 0), 0))
  : x.f.slice(FD.vals, FD.vals + 5));
const aboutKcal = (f, kcal) => `${!f.mine && (!f[FD.g] || f[FD.opt]) ? L('約 ', '~') : ''}${Math.round(kcal)} ${L('大卡', 'kcal')}`; // 用食材加總的標「約」
const rowKcal = (x) => aboutKcal(x.f, foodVals(x)[0] * x.n);
const FOOD_SEP = /[、，,+＋]/;
let mfFoods = []; // 這張表單點了哪些：{ f, n, label, seg }，能點選的再加 picks（label 是寫進名稱的字，seg 是在名稱的第幾段，不在就是 -1）
let mfFoodSum = {}; // 點選食物的合計
let mfOwn = {}; // 使用者自己加減的部分（可以是負的）；欄位值 = 合計 + 這個，最少 0

// 查詢用的小寫名稱，第一次查的時候準備好（兩千多樣，每打一個字都重算手機會頓）
let foodIndex;
const foodKeys = () => foodIndex || (foodIndex = FOODS.map((f) => {
  const zh = f[FD.zh].toLowerCase(), en = f[FD.en].toLowerCase(), alias = f[FD.alias].toLowerCase();
  return { zh, en, alias: alias.split(' '), words: ` ${en} ${alias}`, starts: ` ${zh}\n ${en}`, tail: ` ${en.replace(/ *\(.*\)| with .*/g, '')}` };
}));

// 名稱或俗名完全一樣的在前，再來是開頭符合的，最後是中間有的；同一級照表裡的順序（常見的在前）
function foodHits(text, max = 8) {
  const q = text.split(FOOD_SEP).pop().trim().toLowerCase();
  const ascii = /^[\x00-\x7f]+$/.test(q);
  if (!q || (ascii && q.length < 2) || !foodsReady()) return [];
  const words = q.split(/\s+/);
  const score = (f) => {
    if (f.zh === q || f.en === q) return 0;
    if (ascii && f.tail.endsWith(' ' + q)) return 0.5; // 英文的主角在最後：egg → Boiled egg 比 Egg crepe 前面
    if (f.alias.includes(q)) return 1; // 俗名完全一樣：打「牛奶」先給鮮奶
    if (f.starts.includes(' ' + q)) return ascii ? 1 : 2; // 開頭；英文每個字的開頭都算（rice → Brown rice），跟俗名同一級，常見的才會在前
    if (f.zh.includes(q)) return 3;
    if (words.length > 1 && words.every((w) => f.words.includes(' ' + w))) return 3;
    return f.alias.some((s) => s.startsWith(q)) ? 4 : 9;
  };
  return foodKeys().map((f, i) => [score(f), i]).filter((x) => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, max).map((x) => x[1]);
}

// 完全找不到時找類似的：中文的主角在後面，從前面一個字一個字拿掉（池上便當 → 便當），
// 剩下的要是食物的最後幾個字才算（大麥克 ≠ 麥克雞塊）
function nearHits(text) {
  let q = text.split(FOOD_SEP).pop().trim();
  const en = /^[\x00-\x7f]+$/.test(q);
  // 先拿掉大小、份量、甜度、溫度：大杯豆漿、溏心蛋兩顆、珍奶半糖、豆花加珍珠
  const UNIT = '(?:杯|碗|份|盤|顆|個|片|包|瓶|罐|塊|條|支|串|根|盒|球|匙)';
  const plain = q.replace(/(?:無|微|半|少|全|正常)糖|去冰|少冰|微冰|加熱|(?:冰|熱|溫)的/g, '').trim()
    .replace(new RegExp(`^(?:[特超]?[大中小]|迷你|[\\d.]+|[半一二兩三四五六七八九十]+)${UNIT}`), '')
    .replace(new RegExp(`(?:[大中小]|[\\d.]+|[半一二兩三四五六七八九十]+) *${UNIT}$`), '').replace(/(.{2,}?) *加.*$/, '$1').trim();
  if (plain !== q && plain) {
    const hits = foodHits(plain, 6);
    if (hits.length) return hits;
    q = `　${plain}`; // 下面會先拿掉一個字
  }
  for (;;) {
    q = en ? q.replace(/^\S+\s*/, '') : q.slice(1).trim();
    if (q.length < (en ? 3 : 2)) return [];
    const tail = (s) => s.replace(/（.*）|\(.*\)/, '').trim().toLowerCase().endsWith(q.toLowerCase());
    const hits = foodHits(q, 99).filter((i) => tail(foodName(FOODS[i])) || FOODS[i][FD.alias].split(' ').some(tail));
    if (hits.length) return hits.slice(0, 6);
  }
}

// 自己記過、表裡沒有的：打名稱一樣跳出來。寫成跟食物表同樣的格式
function mineHits(text) {
  const q = text.split(FOOD_SEP).pop().trim().toLowerCase();
  if (q.length < 2) return [];
  const seen = new Set();
  return [...diet().meals].sort((a, b) => b.at - a.at).filter((m) => {
    if (!m.kcal || seen.has(m.name) || FOOD_SEP.test(m.name) || !m.name.toLowerCase().includes(q)) return false;
    seen.add(m.name);
    return !foodsReady() || !FOODS.some((f) => m.name === foodName(f) || m.name.startsWith(foodName(f) + ' '));
  }).slice(0, 3);
}
const mineFood = (m) => Object.assign([m.name, m.name, '', L('份', 'serving'), 'serving', 0, 1, m.kcal, m.p, m.c, m.f, m.s || 0], { mine: true });

function hitsHtml(text) {
  const btn = (id, f, tag) => `<button type="button" class="pick" data-action="diet-food" data-i="${esc(id)}">${esc(foodName(f))} <small>${tag} · ${foodKcal(f, f[FD.n])}</small></button>`;
  const food = (i) => btn(i, FOODS[i], `${fmtW(FOODS[i][FD.n])} ${esc(foodUnit(FOODS[i], FOODS[i][FD.n]))}`);
  const html = mineHits(text).map((m) => btn('m:' + m.id, mineFood(m), L('吃過', 'Eaten before'))).join('')
    + foodHits(text).map(food).join('');
  const q = text.split(FOOD_SEP).pop().trim();
  if (html || q.length < (/^[\x00-\x7f]+$/.test(q) ? 3 : 2)) return html;
  if (!foodsReady()) return `<p class="small muted fd-none">${foodsLoading ? L('食物表載入中…', 'Loading the food list…') : L('現在連不上網路，還查不到。可以先自己填', 'You are offline, so the list isn\'t available yet. You can type the numbers yourself')}</p>`;
  const near = nearHits(text).map(food).join('');
  return `<p class="small muted fd-none">${near ? L('沒有完全一樣的，類似的有：', 'No exact match. Similar:')
    : L('表裡沒有這個。自己填一次，下次打名稱就會跳出來', 'Not in the list. Enter it once and it will show up next time')}</p>${near}`;
}

// 寫進餐點名稱的樣子：茶葉蛋、茶葉蛋 2 顆
function foodLabel(f, n) {
  if (EN) return n === 1 ? foodName(f) : `${foodName(f)} ×${fmtW(n)}`;
  return n === 1 ? foodName(f) : `${foodName(f)} ${fmtW(n)} ${foodUnit(f).replace(/（.*）/, '')}`;
}

function foodsHtml() {
  if (!mfFoods.length) return '';
  return `<div class="fd-list">${mfFoods.map((x, i) => `
      <div class="fd-row" data-i="${i}">
        <b class="fd-name">${esc(foodName(x.f))}</b><span class="fd-kcal num">${rowKcal(x)}</span>
        <button type="button" class="icon-btn fd-x" data-action="diet-food-del" data-i="${i}" aria-label="${L(`拿掉 ${esc(foodName(x.f))}`, `Remove ${esc(foodName(x.f))}`)}">✕</button>
        <div class="fd-amt"><span class="fd-grp">
          <button type="button" class="icon-btn" data-action="diet-food-step" data-i="${i}" data-v="-1" aria-label="${L('少一點', 'Less')}">−</button>
          <input class="inp num" data-food="n" data-i="${i}" type="text" inputmode="decimal" value="${fmtW(x.n)}" aria-label="${L('份量', 'Amount')}">
          <span class="fd-unit">${esc(foodUnit(x.f, x.n))}</span>
          <button type="button" class="icon-btn" data-action="diet-food-step" data-i="${i}" data-v="1" aria-label="${L('多一點', 'More')}">＋</button></span>
          ${x.f[FD.g] ? `<span class="fd-grp fd-g"><input class="inp num" data-food="g" data-i="${i}" type="text" inputmode="decimal" value="${fmtW(Math.round(x.n * x.f[FD.g]))}" aria-label="${L('公克', 'Grams')}"><span class="fd-unit">g</span></span>` : ''}
        </div>
        ${x.f[FD.vals + 4] === null ? `<p class="small muted fd-nosugar">${L('店家沒公布糖，所以糖沒有算進去', 'Sugar is not published, so it is not counted')}</p>` : ''}
        ${optGroups(x.f).map((g, k) => `<div class="fd-opt" role="group" aria-label="${esc(g[EN ? 1 : 0])}"><span class="fd-unit">${esc(g[EN ? 1 : 0])}</span>${g[3].map((o, j) => {
          const on = x.picks[k].includes(j);
          return `<button type="button" class="pick${on ? ' active' : ''}" aria-pressed="${on}" data-action="diet-food-opt" data-i="${i}" data-g="${k}" data-v="${j}">${esc(o[EN ? 1 : 0])}${g[2] ? '' : ` <small>${Math.round(o[2])}</small>`}</button>`;
        }).join('')}</div>`).join('')}
      </div>`).join('')}
    <input class="inp" id="mf-more" placeholder="${L('＋ 再加一樣', '+ Add another food')}" autocomplete="off" maxlength="40" aria-label="${L('再加一樣食物', 'Add another food')}">
    <div class="lib quick fd-hits" id="mf-more-hits" hidden></div>
    <p class="small muted fd-src">${L('數字是大概值 · 資料：衛福部食藥署、店家公布', 'Approximate values · Data: Taiwan FDA, restaurants')}</p></div>`;
}

function showHits(box, text) {
  const html = hitsHtml(text);
  box.innerHTML = html;
  box.hidden = !html;
}

// 使用者動了欄位（或整筆換掉）之後，記下跟合計差多少
function syncOwn(k) {
  for (const fd of MF_FIELDS) if (!k || k === fd.k) mfOwn[fd.k] = (parseNum($(`#mf-${fd.k}`).value) || 0) - (mfFoodSum[fd.k] || 0);
}

// 把點的食物加總填進欄位，自己改的那部分留著
// removed：剛拿掉一樣。改小的多半是針對它，跟著不算，免得剩下的被扣成 0
function applyFoods(removed) {
  MF_FIELDS.forEach((fd, k) => {
    if (removed) mfOwn[fd.k] = Math.max(0, mfOwn[fd.k] || 0);
    const sum = mfFoods.reduce((a, x) => a + foodVals(x)[k] * x.n, 0);
    mfFoodSum[fd.k] = fd.k === 'kcal' ? Math.round(sum) : Math.round(sum * 10) / 10;
    setField(fd.k, Math.max(0, Math.round(((mfOwn[fd.k] || 0) + mfFoodSum[fd.k]) * 10) / 10));
  });
  updateCalc();
}

function pickFood(id, more) {
  const mine = id.startsWith('m:') && diet().meals.find((m) => 'm:' + m.id === id);
  const f = mine ? mineFood(mine) : FOODS[id];
  if (!f) return;
  const n = f[FD.n], input = $('#mf-name');
  const label = foodLabel(f, n), parts = input.value.split(/([、，,+＋])/);
  // 從名稱欄點的：換掉正在打的那一段；從「再加一樣」點的：接在後面
  const sofar = input.value.replace(/[、，,+＋\s]+$/, '').trim();
  const head = more ? (sofar ? sofar + (EN ? ' + ' : '、') : '') : parts.slice(0, -1).join('') + (EN && parts.length > 1 ? ' ' : '');
  if (!more && !head.trim()) { // 名稱整個重打 → 之前的數字不算
    mfFoods = []; mfFoodSum = {}; mfOwn = {};
  }
  const had = mfFoods.length;
  if (!more) mfFoods = mfFoods.filter((x) => x.seg < 0 || head.includes(foodName(x.f))); // 原本寫在名稱裡、被刪掉或改成別的 → 那樣不算了
  const removed = mfFoods.length < had;
  mfFoods.push({ f, n, label, seg: -1, ...(f[FD.opt] ? { picks: f[FD.opt][1].map(([, on]) => [...on]) } : {}) });
  if ((head + label).length <= 40) input.value = head + label;
  else toast(L('名稱太長寫不下，熱量有加進去', 'The name is full, but the calories were added'));
  markSegs();
  $$('.quick .pick.active').forEach((b) => b.classList.remove('active'));
  drawFoods();
  applyFoods(removed);
  $$('.fd-row').pop().scrollIntoView({ block: 'nearest' });
}

const nameSegs = () => $('#mf-name').value.split(FOOD_SEP).map((s) => s.trim());
// 記下每樣食物在名稱的第幾段（同樣的食物點兩次，各占一段）
function markSegs() {
  const segs = nameSegs();
  for (const x of mfFoods) {
    x.seg = segs.indexOf(x.label);
    if (x.seg >= 0) segs[x.seg] = null;
  }
}

function drawFoods() {
  $('#mf-foods').innerHTML = foodsHtml();
  showHits($('#mf-hits'), '');
}

function resetFoods() {
  mfFoods = [];
  mfFoodSum = {};
  mfOwn = {};
  if ($('#mf-foods')) drawFoods();
}

// 改份量：from 是正在打字的那格（'n' 或 'g'），不要蓋掉它
function setFoodN(i, n, from) {
  const x = mfFoods[i], row = $(`.fd-row[data-i="${i}"]`);
  if (!x || !row) return;
  x.n = Math.min(99, Math.floor(9999 / Math.max(1, foodVals(x)[0])), Math.max(0, n)); // 一筆最多存 9999 大卡
  if (x.n) x.ok = x.n;
  const g = x.f[FD.g];
  if (from !== 'n') $('[data-food=n]', row).value = fmtW(x.n);
  if (g && from !== 'g') $('[data-food=g]', row).value = fmtW(Math.round(x.n * g));
  $('.fd-kcal', row).textContent = rowKcal(x);
  $('.fd-unit', row).textContent = foodUnit(x.f, x.n);
  if (x.n) renameFood(x, foodLabel(x.f, x.n)); // 打字打到一半是空的，名稱先不動
  applyFoods();
}

// 名稱裡那一段跟著換；使用者自己改過就找不到，不動
function renameFood(x, label) {
  const input = $('#mf-name');
  const parts = input.value.split(/([、，,+＋])/);
  const same = (i) => i >= 0 && parts[i] != null && parts[i].trim() === x.label;
  const at = same(x.seg * 2) ? x.seg * 2 : parts.findIndex((s) => s.trim() === x.label); // 中間夾著分隔號，所以乘 2
  if (at < 0) return;
  const old = parts[at];
  if (label) parts[at] = old.replace(x.label, () => label);
  else parts.splice(at ? at - 1 : 0, 2); // 連同一個分隔號拿掉
  if (parts.join('').trim().length > 40) { label = foodName(x.f); parts[at] = old.replace(x.label, () => label); } // 寫不下份量就只留名稱
  const v = parts.join('').trim();
  if (v.length > 40) return;
  input.value = v;
  x.label = label;
  markSegs();
}

// 點選：單選換一個，複選點一下加、再點一下拿掉
function pickOpt(i, k, j) {
  const x = mfFoods[i], row = $(`.fd-row[data-i="${i}"]`);
  if (!x || !x.picks || !row) return;
  const was = x.picks[k];
  x.picks[k] = optGroups(x.f)[k][2] ? [j] : was.includes(j) ? was.filter((v) => v !== j) : [...was, j].sort((a, b) => a - b);
  x.picked = true; // 自己選過才寫進備註
  $$(`[data-action=diet-food-opt][data-g="${k}"]`, row).forEach((b) => {
    const on = x.picks[k].includes(+b.dataset.v);
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on);
  });
  setFoodN(i, x.n);
}

// 點選過的寫成一行備註，之後翻紀錄看得到：飯：半份；配菜：炒高麗菜、滷蛋
const optNote = () => mfFoods.filter((x) => x.picked).map((x) => optGroups(x.f).map((g, k) => (x.picks[k].length
  ? `${g[EN ? 1 : 0]}${L('：', ': ')}${x.picks[k].map((j) => g[3][j][EN ? 1 : 0]).join(L('、', ', '))}` : '')).filter(Boolean).join(L('；', '; '))).filter(Boolean).join('\n').slice(0, 500);

// 一顆一顆數的（蛋、水餃）一次加 1，其他一次 0.5
function stepFood(i, dir) {
  const x = mfFoods[i];
  if (!x || (dir < 0 && x.n <= 0.5)) return;
  const step = /^[顆片隻塊]$/.test(x.f[FD.unit]) && (dir > 0 ? x.n >= 1 : x.n > 1) ? 1 : 0.5;
  setFoodN(i, Math.max(0.5, Math.round((x.n + dir * step) * 100) / 100));
}

function openMealForm(id) {
  if (!foodsReady()) loadFoods().then(() => {
    for (const [inp, box] of [['#mf-name', '#mf-hits'], ['#mf-more', '#mf-more-hits']]) if ($(inp) && document.activeElement === $(inp) && $(inp).value) showHits($(box), $(inp).value);
  });
  const m = id ? diet().meals.find((x) => x.id === id) : null;
  const v = m || { meal: guessMeal(), name: '', kcal: 0, p: 0, c: 0, f: 0, note: '' };
  const quick = !m ? quickPicks() : [];
  mfPhoto = null;
  mfPhotoPending = null;
  mfFoods = [];
  mfFoodSum = {};
  mfOwn = {};
  const fields = MF_FIELDS.map((f) => `
    <div class="mf-field${f.sub ? ' mf-sub' : ''}">
      <div class="row">
        <label for="mf-${f.k}">${f.label}${f.sub ? L('<small class="muted">（含在碳水裡）</small>', '<small class="muted"> (part of carbs)</small>') : ''}</label>
        <span class="spacer"></span>
        <input class="inp mf-num" id="mf-${f.k}" data-sync="${f.k}" type="text" inputmode="decimal" value="${fmtW(v[f.k] || 0)}">
        <span class="mf-unit">${f.unit}</span>
      </div>
      <input type="range" class="mf-range" id="mf-${f.k}-r" data-sync="${f.k}" min="0" max="${Math.max(f.max, v[f.k] || 0)}" step="${f.step}" value="${v[f.k] || 0}" aria-label="${f.label}">
    </div>`).join('');

  openModal(`
    <div class="row"><h2 style="margin:0">${m ? L('編輯紀錄', 'Edit entry') : `${L('新增紀錄', 'New entry')}${curDate() === todayKey() ? '' : ` · ${dayLabel(curDate())}`}`}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="${L(`關閉`, `Close`)}">✕</button></div>
    <div id="mf-photo-box" data-id="${m ? esc(m.id) : ''}">${mfPhotoHtml(m)}</div>
    ${quick.length ? `<p class="small muted" style="margin-top:12px">${L(`常吃的`, `Frequent`)}</p>
      <div class="lib quick">${quick.map((q) => `<button type="button" class="pick" data-action="diet-quick" data-id="${esc(q.id)}">${esc(q.name)} <small>${fmtW(q.kcal)}</small></button>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:14px;align-items:flex-end">
      <div style="flex:1"><label class="small muted" for="mf-meal">${L(`餐別`, `Meal`)}</label>
        <select class="inp" id="mf-meal">${MEALS.map((x) => `<option value="${x}"${x === v.meal ? ' selected' : ''}>${mealName(x)}</option>`).join('')}</select></div>
      <div style="flex:1.6"><label class="small muted" for="mf-name">${L(`名稱（可查熱量）`, `Food (look up)`)}</label>
        <input class="inp" id="mf-name" value="${esc(v.name)}" placeholder="${L(`例如：茶葉蛋`, `e.g. tea egg`)}" autocomplete="off" maxlength="40"></div>
    </div>
    <div class="lib quick fd-hits" id="mf-hits" hidden></div>
    <div id="mf-foods"></div>
    ${fields}
    <div class="mf-calc small" id="mf-calc"></div>
    <label class="small muted" for="mf-note" style="display:block;margin-top:10px">${L(`備註`, `Notes`)}</label>
    <textarea id="mf-note" placeholder="${L(`選填`, `Optional`)}" maxlength="500" style="min-height:56px">${esc(v.note)}</textarea>
    <div class="btn-row modal-stick">
      ${m ? `<button type="button" class="btn btn-danger" data-action="diet-del" data-id="${esc(m.id)}">${L(`刪除`, `Delete`)}</button>
      <button type="button" class="btn btn-ghost" data-action="diet-share-meal" data-id="${esc(m.id)}">${L(`分享`, `Share`)}</button>` : ''}
      <button type="button" class="btn btn-primary" data-action="diet-save" data-id="${m ? esc(m.id) : ''}" style="flex:2">${L(`儲存`, `Save`)}</button>
    </div>`);
  syncOwn();
  updateCalc();
  fillOrphans();
}

function updateCalc() {
  const el = $('#mf-calc');
  if (!el) return;
  const g = (k) => parseNum($(`#mf-${k}`).value) || 0;
  const est = Math.round(g('p') * 4 + g('c') * 4 + g('f') * 9);
  const kcal = g('kcal');
  el.innerHTML = est && Math.abs(est - kcal) >= 20
    ? `${L(`依營養素換算約`, `From the macros, about `)} <b class="num">${est}</b> kcal <button type="button" class="link-btn small" data-action="diet-apply-est" data-v="${est}">${L(`套用`, `Use it`)}</button>`
    : '';
}

function setField(k, v) {
  const num = $(`#mf-${k}`), range = $(`#mf-${k}-r`);
  if (num) num.value = fmtW(v);
  if (range) {
    if (v > +range.max) range.max = v;
    range.value = v;
  }
}

async function saveMeal(id) {
  // 照片還在處理就先等它，不然剛拍的照片會漏存
  if (mfPhotoPending) {
    const btn = $('[data-action="diet-save"]');
    if (btn) { btn.disabled = true; btn.textContent = L('照片處理中…', 'Processing photo…'); }
    await mfPhotoPending;
    if (btn) { btn.disabled = false; btn.textContent = L('儲存', 'Save'); }
  }
  const name = $('#mf-name').value.trim();
  const vals = {};
  for (const f of MF_FIELDS) vals[f.k] = Math.min(f.k === 'kcal' ? 9999 : 999, parseNum($(`#mf-${f.k}`).value) || 0);
  if (!name && !vals.kcal) { $('#mf-name').focus(); toast(L('填一下餐點名稱或大卡', 'Enter a food name or calories')); return; }
  if (vals.s > vals.c) vals.s = vals.c; // 糖是碳水的一部分
  if (!vals.s) delete vals.s;
  const data = { meal: $('#mf-meal').value, name: name || L('未命名', 'Untitled'), ...vals, note: $('#mf-note').value.trim() || optNote() };
  let tm;
  if (id) {
    tm = diet().meals.find((x) => x.id === id);
    if (!tm) return;
    delete tm.s;
    Object.assign(tm, data);
  } else {
    tm = { id: 'm' + uid(), date: curDate(), at: Date.now(), ...data };
    diet().meals.push(tm);
  }
  const newPhoto = !!(mfPhoto && mfPhoto !== 'remove' && !mfPhoto.reattach);
  if (mfPhoto) {
    const old = tm.pid;
    delete tm.pid;
    delete tm.photo;
    if (mfPhoto !== 'remove') {
      const { pid, data: img } = mfPhoto;
      tm.pid = pid;
      photoMem.set(pid, img);
      photoPutLocal(pid, img);
    }
    if (old && old !== tm.pid) dropPhoto(old);
    mfPhoto = null;
  }
  saveState();
  render();
  toast(id ? L('已更新', 'Updated') : `${L(`已加入 ${data.name}`, `Added ${data.name}`)}`);
  // 剛存了照片 → 直接跳出分享（可以傳 LINE，也可以存到手機相簿）
  if (newPhoto) openShare(await mealCard(tm), mealShareText(tm), `FitApp_${tm.date}_${tm.name}.jpg`, true);
  else closeModal();
}

/* ---------- 日子類型 / 目標設定 ---------- */
function openTypePicker() {
  const key = curDate();
  const dt = dayTypeFor(key);
  const st = diet().settings;
  const au = autoTypeFor(key);
  openModal(`
    <h2>${L(`${dayLabel(key)}是…`, `${dayLabel(key)} is…`)}</h2>
    <div class="type-list">
      ${st.order.map((t) => {
        const tg = st.types[t];
        return `<button type="button" class="type-opt${!dt.auto && dt.type === t ? ' active' : ''}" style="${typeStyle(t)}" data-action="diet-settype" data-v="${esc(t)}">
          <b>${esc(tg.name)}</b><span class="num">${L(`${tg.kcal} kcal · 消耗 ${tg.tdee}`, `${tg.kcal} kcal · burns ${tg.tdee}`)}</span></button>`;
      }).join('')}
      <button type="button" class="type-opt${dt.auto ? ' active' : ''}" data-action="diet-settype" data-v="auto">
        <b>${L(`自動判斷`, `Automatic`)}</b><span>${esc(typeName(au.type))}（${au.why}）</span></button>
    </div>
    <div class="btn-row"><button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button></div>`);
}

/* 目標設定：日子類型（可新增、改名、換顏色）、星期幾是什麼日子、有運動時自動換成哪種、特定日期 */
let goalDraft = null;

function openDietSettings() {
  const st = diet().settings;
  const today = todayKey();
  goalDraft = {
    types: structuredClone(st.types),
    order: [...st.order],
    week: [...st.week],
    autoType: st.autoType,
    // 特定日期：今天以後手動指定過的（以前的日子在飲食頁點日子類型改）
    overrides: Object.fromEntries(Object.entries(diet().dayTypes).filter(([k]) => k >= today)),
  };
  showGoalModal();
}

function daysAway(key) {
  const n = Math.round((dateObj(key) - dateObj(todayKey())) / 864e5);
  return n <= 0 ? L('今天', 'Today') : n === 1 ? L('明天', 'Tomorrow') : `${L(`${n} 天後`, `In ${n} days`)}`;
}

// 確認對話框會借用同一個 modal，回來時用草稿重開設定
function showGoalModal() {
  openModal('<div id="goal-body"></div>');
  renderGoalBody();
}

function renderGoalBody() {
  const g = goalDraft;
  const box = $('#goal-body');
  if (!box) return;
  const cols = [['tdee', L('每日消耗', 'Daily burn')], ['kcal', L('熱量目標', 'Calorie target')], ['p', L('蛋白質 g', 'Protein g')], ['c', L('碳水 g', 'Carbs g')], ['f', L('油脂 g', 'Fat g')]];
  const opts = (sel, extra = '') => extra + g.order.map((t) => `<option value="${esc(t)}"${sel === t ? ' selected' : ''}>${esc(g.types[t].name || L('未命名', 'Untitled'))}</option>`).join('');
  const dot = (t) => `<span class="goal-dot" style="--tc:${TYPE_COLORS[(g.types[t] || {}).color || 0]}"></span>`;
  const ov = Object.keys(g.overrides).sort();
  box.innerHTML = `
    <h2>${L(`目標設定`, `Targets`)}</h2>
    <p class="small muted">${L(`赤字 = 吃進的熱量 − 每日消耗。`, `Deficit = calories eaten − daily burn.`)}</p>

    <div class="goal-sec"><b>${L(`日子類型與目標`, `Day types and targets`)}</b>
      ${g.order.length < TYPE_MAX ? L('<button type="button" class="link-btn small" data-action="diet-goal-addtype">＋ 新增類型</button>', '<button type="button" class="link-btn small" data-action="diet-goal-addtype">＋ Add type</button>') : ''}</div>
    ${g.order.map((t) => {
      const tp = g.types[t];
      return `
      <div class="goal-block" style="--tc:${TYPE_COLORS[tp.color]}">
        <div class="row goal-name">
          <button type="button" class="goal-color" data-action="diet-goal-color" data-t="${esc(t)}" aria-label="${L(`換顏色`, `Change color`)}"></button>
          <input class="inp" data-gname="${esc(t)}" value="${esc(tp.name)}" maxlength="12" placeholder="${L(`類型名稱`, `Type name`)}" aria-label="${L(`類型名稱`, `Type name`)}">
          ${g.order.length > 1 ? `<button type="button" class="icon-btn goal-del" data-action="diet-goal-deltype" data-t="${esc(t)}" aria-label="${L(`刪除這個類型`, `Delete this type`)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>` : ''}
        </div>
        <div class="goal-grid">
          ${cols.map(([k, label]) => `<label><span>${label}</span><input class="inp num" data-goal="${esc(t)}.${k}" type="text" inputmode="numeric" value="${tp[k]}"></label>`).join('')}
        </div>
      </div>`;
    }).join('')}

    <div class="goal-sec"><b>${L(`星期幾是什麼日子`, `Day of the week`)}</b></div>
    <div class="goal-week">
      ${WEEK_ORDER.map((d) => `<label class="setting"><span style="flex:1;font-weight:600">${WEEK_LABEL[d]}</span>
        ${dot(g.week[d])}<select class="inp" data-gweek="${d}">${opts(g.week[d])}</select></label>`).join('')}
    </div>

    <label class="setting goal-auto"><span style="flex:1;font-weight:600">${L(`有運動紀錄的日子`, `Days you work out`)}<small>${L(`練重訓或記錄其他運動時`, `When you log weights or another activity`)}</small></span>
      <select class="inp" id="goal-auto">${opts(g.autoType, `<option value=""${g.autoType ? '' : ' selected'}>${L(`照星期幾`, `By day of the week`)}</option>`)}</select></label>

    <div class="goal-sec"><b>${L(`特定日期`, `Specific dates`)}</b><button type="button" class="link-btn small" data-action="diet-goal-addday">${L(`＋ 新增日期`, `＋ Add date`)}</button></div>
    ${ov.length ? `<div class="goal-days">${ov.map((k) => `
      <div class="row goal-day">
        <span class="goal-day-date">${dayLabel(k)}<small>${daysAway(k)}</small></span>
        ${dot(g.overrides[k])}<select class="inp" data-gday="${k}">${opts(g.overrides[k])}</select>
        <button type="button" class="icon-btn goal-del" data-action="diet-goal-delday" data-k="${k}" aria-label="${L(`刪除這天`, `Delete this day`)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>
      </div>`).join('')}</div>`
    : L('<p class="small muted" style="margin:4px 2px 0">例如聚餐、放假的日子，可以先指定成別的類型。</p>', '<p class="small muted" style="margin:4px 2px 0">For dinners out or days off, you can set a different type ahead of time.</p>')}
    <div class="row goal-addday" id="goal-addday" hidden>
      <input class="inp" type="date" id="goal-newday" min="${todayKey()}">
      <select class="inp" id="goal-newtype">${opts(g.order[0])}</select>
      <button type="button" class="btn btn-primary" data-action="diet-goal-addday-ok">${L(`加入`, `Add`)}</button>
    </div>

    <div class="btn-row modal-stick">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="diet-settings-save">${L(`儲存`, `Save`)}</button>
    </div>`;
}

// 表單裡打的字先收進草稿（重畫時才不會不見）
function collectGoalInputs() {
  const g = goalDraft;
  if (!g) return;
  for (const inp of $$('[data-goal]')) {
    const [t, k] = inp.dataset.goal.split('.');
    const v = parseNum(inp.value);
    if (g.types[t] && v != null && v >= 0 && v <= 9999) g.types[t][k] = Math.round(v);
  }
  for (const inp of $$('[data-gname]')) if (g.types[inp.dataset.gname]) g.types[inp.dataset.gname].name = inp.value.trim().slice(0, 12);
  for (const sel of $$('[data-gweek]')) g.week[+sel.dataset.gweek] = sel.value;
  for (const sel of $$('[data-gday]')) g.overrides[sel.dataset.gday] = sel.value;
  const au = $('#goal-auto');
  if (au) g.autoType = au.value;
}

function saveGoals() {
  collectGoalInputs();
  const g = goalDraft;
  for (const t of g.order) if (!g.types[t].name) { toast(L('每個類型都要有名稱', 'Every type needs a name')); return; }
  const names = g.order.map((t) => g.types[t].name);
  if (new Set(names).size !== names.length) { toast(L('類型名稱不能重複', 'Type names must be different')); return; }
  const today = todayKey();
  const dt = diet();
  // 刪掉的類型：用到它的日子改回自動
  for (const [k, v] of Object.entries(dt.dayTypes)) if (!g.types[v]) delete dt.dayTypes[k];
  for (const k of Object.keys(dt.dayTypes)) if (k >= today && !(k in g.overrides)) delete dt.dayTypes[k];
  Object.assign(dt.dayTypes, g.overrides);
  dt.settings = cleanDiet({ settings: { types: g.types, order: g.order, week: g.week, autoType: g.autoType } }).settings;
  goalDraft = null;
  saveState();
  closeModal();
  render();
  toast(L('目標已更新', 'Targets updated'));
}

/* =========================================================
 * 事件
 * ========================================================= */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action^="diet-"]');
  if (!el) return;
  const key = curDate();
  switch (el.dataset.action) {
    case 'diet-prev':
      dietDate = shiftDate(key, -1);
      render();
      break;
    case 'diet-next':
      if (key < todayKey()) { dietDate = shiftDate(key, 1); if (dietDate >= todayKey()) dietDate = null; render(); }
      break;
    case 'diet-today': // 電腦版頁首「回到今天」
      dietDate = null;
      render();
      break;
    case 'diet-range':
      dietRange = el.dataset.v;
      render();
      break;
    case 'diet-add':
      openMealForm(null);
      break;
    case 'diet-edit':
      openMealForm(el.dataset.id);
      break;
    case 'diet-quick': {
      const q = diet().meals.find((x) => x.id === el.dataset.id);
      if (!q) return;
      resetFoods();
      $('#mf-name').value = q.name;
      for (const f of MF_FIELDS) setField(f.k, q[f.k] || 0);
      syncOwn();
      $('#mf-note').value = q.note;
      $$('.quick .pick').forEach((b) => b.classList.toggle('active', b === el));
      updateCalc();
      break;
    }
    case 'diet-food':
      pickFood(el.dataset.i, !!el.closest('#mf-more-hits'));
      if (!e.detail) $('#mf-more').focus(); // 用鍵盤點的：按鈕不見了，焦點移到下一步（手指點的不動，免得鍵盤跳出來）
      break;
    case 'diet-food-step':
      stepFood(+el.dataset.i, +el.dataset.v);
      break;
    case 'diet-food-opt':
      pickOpt(+el.dataset.i, +el.dataset.g, +el.dataset.v);
      break;
    case 'diet-food-del': {
      const [x] = mfFoods.splice(+el.dataset.i, 1);
      if (!x) return;
      renameFood(x, '');
      drawFoods();
      markSegs();
      applyFoods(true);
      if (!e.detail) $(mfFoods.length ? '#mf-more' : '#mf-name').focus();
      break;
    }
    case 'diet-apply-est':
      setField('kcal', +el.dataset.v);
      syncOwn('kcal');
      updateCalc();
      break;
    case 'diet-share-meal': {
      const m = diet().meals.find((x) => x.id === el.dataset.id);
      if (m) openShare(await mealCard(m), mealShareText(m), `FitApp_${m.date}_${m.name}.jpg`);
      break;
    }
    case 'diet-share-day':
      openShare(await dayCard(key), dayShareText(key), `FitApp_${key}.jpg`);
      break;
    case 'diet-photo-dl':
      savePhotoInForm();
      break;
    case 'diet-ai':
      runAi();
      break;
    case 'diet-share-go':
      shareGo();
      break;
    case 'diet-photo-reattach': {
      const pid = el.dataset.pid;
      const data = await loadPhoto(pid);
      if (!data) { toast(L('這張照片讀不到了', 'Can\'t read this photo anymore')); break; }
      mfPhoto = { pid, data, reattach: true };
      refreshPhotoBox();
      toast(L('按儲存就會放回這筆紀錄', 'Tap Save to put it back on this entry'));
      break;
    }
    case 'diet-photo-del':
      mfPhoto = 'remove';
      refreshPhotoBox();
      break;
    case 'diet-save':
      saveMeal(el.dataset.id || null);
      break;
    case 'diet-del': {
      const id = el.dataset.id;
      const m = diet().meals.find((x) => x.id === id);
      if (!(await confirmDialog(`${L(`刪除「${m ? m.name : ''}」？`, `Delete "${m ? m.name : ''}"?`)}`, L('刪除後無法復原。', 'This can\'t be undone.'), L('刪除', 'Delete'), true))) return;
      diet().meals = diet().meals.filter((x) => x.id !== id);
      if (m && m.pid) dropPhoto(m.pid);
      saveState();
      render();
      toast(L('已刪除', 'Deleted'));
      break;
    }
    case 'diet-weight-open':
      openWeightForm(key);
      break;
    case 'diet-weight': {
      const raw = $('#w-input').value.trim();
      if (!raw) {
        if (diet().weights[key]) { delete diet().weights[key]; saveState(); closeModal(); render(); toast(L('已刪除這天的體重', 'Deleted this day\'s weight')); }
        else { $('#w-input').focus(); toast(L('先填體重', 'Enter your weight first')); }
        return;
      }
      const v = parseNum(raw);
      if (!v || v < 20 || v > 300) { toast(L('體重看起來不太對', 'That weight doesn\'t look right')); return; }
      diet().weights[key] = r1(v);
      saveState();
      closeModal();
      render();
      toast(`${L(`已記錄 ${fmtW(r1(v))} kg`, `Logged ${fmtW(r1(v))} kg`)}`);
      break;
    }
    case 'diet-weight-del':
      delete diet().weights[key]; saveState(); closeModal(); render(); toast(L('已刪除這天的體重', 'Deleted this day\'s weight'));
      break;
    case 'diet-type':
      openTypePicker();
      break;
    case 'diet-settype':
      if (el.dataset.v === 'auto') delete diet().dayTypes[key];
      else diet().dayTypes[key] = el.dataset.v;
      saveState();
      closeModal();
      render();
      break;
    case 'diet-settings':
      openDietSettings();
      break;
    case 'diet-settings-save':
      saveGoals();
      break;
    case 'diet-goal-addtype': {
      collectGoalInputs();
      const g = goalDraft;
      if (g.order.length >= TYPE_MAX) return;
      const id = 't' + Date.now().toString(36).slice(-6);
      const used = new Set(g.order.map((t) => g.types[t].color));
      const color = TYPE_COLORS.findIndex((_, i) => !used.has(i));
      const base = g.types[g.order[g.order.length - 1]];
      g.types[id] = { ...base, name: '', color: color < 0 ? 0 : color };
      g.order.push(id);
      renderGoalBody();
      const inp = $(`[data-gname="${id}"]`);
      if (inp) inp.focus();
      break;
    }
    case 'diet-goal-deltype': {
      collectGoalInputs();
      const g = goalDraft;
      const t = el.dataset.t;
      if (g.order.length <= 1) return;
      const usedDays = Object.values(diet().dayTypes).filter((v) => v === t).length;
      const ok = await confirmDialog(L(`刪除「${g.types[t].name || '未命名'}」？`, `Delete "${g.types[t].name || 'Untitled'}"?`), usedDays ? `${L(`有 ${usedDays} 天指定成這個類型，那些日子會改回自動判斷。按儲存後才會真的刪除。`, `${usedDays} days are set to this type and will go back to automatic. It's only deleted when you tap Save.`)}` : L('按儲存後才會真的刪除。', 'It\'s only deleted when you tap Save.'), L('刪除', 'Delete'), true);
      showGoalModal();
      if (!ok) break;
      g.order = g.order.filter((x) => x !== t);
      delete g.types[t];
      const first = g.order[0];
      g.week = g.week.map((w) => (w === t ? first : w));
      if (g.autoType === t) g.autoType = '';
      for (const [k, v] of Object.entries(g.overrides)) if (v === t) delete g.overrides[k];
      renderGoalBody();
      break;
    }
    case 'diet-goal-color': {
      collectGoalInputs();
      const tp = goalDraft.types[el.dataset.t];
      tp.color = (tp.color + 1) % TYPE_COLORS.length;
      renderGoalBody();
      break;
    }
    case 'diet-goal-addday': {
      const row = $('#goal-addday');
      row.hidden = !row.hidden;
      if (!row.hidden) $('#goal-newday').focus();
      break;
    }
    case 'diet-goal-addday-ok': {
      const k = $('#goal-newday').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || k < todayKey()) { toast(L('選今天以後的日期', 'Pick today or a later date')); return; }
      collectGoalInputs();
      goalDraft.overrides[k] = $('#goal-newtype').value;
      renderGoalBody();
      break;
    }
    case 'diet-goal-delday':
      collectGoalInputs();
      delete goalDraft.overrides[el.dataset.k];
      renderGoalBody();
      break;
  }
});

// 滑桿與數字框同步；打名稱查食物表；改份量
document.addEventListener('input', (e) => {
  if (e.target.id === 'mf-name') { showHits($('#mf-hits'), e.target.value); return; }
  if (e.target.id === 'mf-more') {
    showHits($('#mf-more-hits'), e.target.value);
    if (!$('#mf-more-hits').hidden) e.target.scrollIntoView({ block: 'start' }); // 選項在下面，別被「儲存」蓋住
    return;
  }
  if (e.target.dataset && e.target.dataset.food) {
    const i = +e.target.dataset.i, x = mfFoods[i], v = parseNum(e.target.value) || 0;
    if (x) setFoodN(i, e.target.dataset.food === 'g' ? v / x.f[FD.g] : v, e.target.dataset.food);
    return;
  }
  const k = e.target.dataset && e.target.dataset.sync;
  if (!k) return;
  const v = parseNum(e.target.value) || 0;
  if (e.target.type === 'range') { const n = $(`#mf-${k}`); if (n) n.value = fmtW(v); }
  else { const r = $(`#mf-${k}-r`); if (r) { if (v > +r.max) r.max = v; r.value = v; } }
  syncOwn(k);
  updateCalc();
});

document.addEventListener('change', (e) => {
  if (e.target.dataset.food) { // 離開份量那格：空的或 0 就回到上次的份量，超過上限的也改回實際用的數字
    const i = +e.target.dataset.i, x = mfFoods[i];
    if (x) setFoodN(i, x.n || x.ok || x.f[FD.n]);
    return;
  }
  if (e.target.id === 'diet-date-input' && e.target.value) {
    dietDate = e.target.value >= todayKey() ? null : e.target.value;
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'w-input') $('[data-action=diet-weight]')?.click();
});
