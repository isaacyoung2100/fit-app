'use strict';

/* =========================================================
 * 飲食紀錄（搬自「食光日記」）
 * 這個檔案在 app.js 之前載入：頂層只放常數和函式宣告，
 * 用到 app.js 的工具（state、$、esc、render…）都在執行時才呼叫。
 * ========================================================= */
const MEALS = ['早餐', '午餐', '晚餐', '點心', '宵夜'];
// 日子類型可以自己新增、改名、改顏色（跟食光日記一樣）；這三個是一開始就有的
const DIET_TYPE_LABEL = { rest: '休息日', light: '輕運動日', train: '訓練日' };
const TYPE_COLORS = ['#7c8794', '#a8486a', '#d9653b', '#2e8b6e', '#3a78d4', '#8b5cc7', '#b8860b', '#c94f86'];
const TYPE_MAX = 8;
const WEEK_LABEL = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 畫面上從週一排到週日
const MACROS = [
  { k: 'p', label: '蛋白質', cls: 'm-p' },
  { k: 'c', label: '碳水', cls: 'm-c' },
  { k: 'f', label: '油脂', cls: 'm-f' },
];
const DEFAULT_DIET = {
  settings: {
    types: {
      rest: { name: '休息日', color: 0, tdee: 1700, kcal: 1350, p: 95, c: 120, f: 45 },
      light: { name: '輕運動日', color: 1, tdee: 1850, kcal: 1450, p: 95, c: 140, f: 45 },
      train: { name: '訓練日', color: 2, tdee: 2000, kcal: 1550, p: 100, c: 160, f: 45 },
    },
    order: ['rest', 'light', 'train'],
    week: ['light', 'light', 'light', 'light', 'light', 'light', 'light'], // 週日～週六各是什麼日子
    autoType: 'train', // 有運動紀錄的日子自動變成這個類型（'' = 不自動改）
  },
  dayTypes: {}, // 'YYYY-MM-DD' → 手動指定的類型
  meals: [],    // { id, date, meal, name, kcal, p, c, f, note, at }
  weights: {},  // 'YYYY-MM-DD' → kg
};

let mfPhoto = null;
let mfPhotoPending = null; // 照片還在壓縮中（按儲存時要等它）       // 表單裡新拍的照片 { pid, data }，或 'remove'（移除）
let dietDate = null;      // 目前看的日期（null = 今天）
let dietRange = 'week';   // 攝取總覽：week | month

/* ---------- 資料清理（手機儲存或備份檔都會經過這裡） ---------- */
/* ---------- 餐點照片 ----------
 * 手機上先壓縮成 JPEG（長邊 1024px，約 50–150KB），存在這支手機的 IndexedDB；
 * 登入時另存一份到雲端 users/{uid}/photos/{pid}，換手機或管理者查看時從雲端拿。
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
      // 找不到照片：通常是在別支手機拍的、還沒傳上雲端
      if (img.classList.contains('mf-photo') && !img.nextElementSibling?.classList.contains('photo-miss')) {
        img.insertAdjacentHTML('afterend', '<p class="photo-miss small">📷 這張照片不在這支手機上，也還沒傳到雲端。到拍照的那支手機打開 Fit App，連上網就會自動補傳。</p>');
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
  if (has) img = `<div class="mf-photo-wrap">${img}<button type="button" class="photo-dl" data-action="diet-photo-dl" aria-label="存到手機"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg></button></div>`;
  return `${img}
    ${!has && m ? '<div id="mf-orphans"></div>' : ''}
    <div class="mf-photo-btns">
      <label class="btn btn-ghost">📷 ${has ? '重拍' : '拍照'}<input type="file" accept="image/*" capture="environment" class="vh" data-photo-in></label>
      <label class="btn btn-ghost">🖼️ 相簿<input type="file" accept="image/*" class="vh" data-photo-in></label>
      ${has ? '<button type="button" class="link-btn small" data-action="diet-photo-del">移除</button>' : ''}
    </div>
    ${has && aiOn() ? `<button type="button" class="btn btn-block ai-btn" data-action="diet-ai"${aiBusy ? ' disabled' : ''}>${aiBusy ? '✨ AI 看照片中…' : '✨ AI 估算'}</button>` : ''}`;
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
  box.innerHTML = `<p class="small muted" style="margin:12px 0 6px">找回照片：這支手機上有 ${orphans.length} 張照片沒接在任何紀錄上，點一下放回這筆</p>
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
    if (!data || !PHOTO_RE.test(data)) { toast('這張照片讀不了，換一張試試'); return; }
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
function mdw(key) { const d = dateObj(key); return `${d.getMonth() + 1}/${d.getDate()} 週${'日一二三四五六'[d.getDay()]}`; }
const SHARE_MACROS = [['p', '蛋白質', '--dc-0'], ['c', '碳水', '--dc-2'], ['f', '油脂', '--dc-4']];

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
  ctx.fillText(`${m.meal} · ${mdw(m.date)}`, IN, y);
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
  ctx.fillText(`${mdw(key)} · 飲食紀錄`, IN, y);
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
    ctx.fillText(m.meal, IN + 136, ty + 40);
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
  return `${m.meal}｜${m.name}\n${fmtW(m.kcal)} kcal · 蛋白質 ${fmtW(m.p)}g · 碳水 ${fmtW(m.c)}g · 油脂 ${fmtW(m.f)}g\n${mdw(m.date)}（Fit App）`;
}
function dayShareText(key) {
  const tot = totalsOn(key), tg = targetsFor(key);
  const rows = mealsOn(key).map((m) => `${m.meal} ${m.name} ${fmtW(m.kcal)} kcal`).join('\n');
  return `${mdw(key)} 吃了 ${fmtW(Math.round(tot.kcal))} / ${tg.kcal} kcal\n${rows}\n（Fit App）`;
}

async function openShare(canvas, text, name, afterSave = false) {
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) { toast('圖片產生失敗'); return; }
  if (shareUrl) URL.revokeObjectURL(shareUrl);
  shareUrl = URL.createObjectURL(blob);
  shareFile = new File([blob], name.replace(/[\\/:*?"<>|\s]+/g, '_'), { type: 'image/jpeg' });
  shareText = text;
  const canFiles = !!(navigator.canShare && navigator.canShare({ files: [shareFile] }));
  openModal(`
    <div class="row"><h2 style="margin:0">${afterSave ? '已儲存 ✓ 要分享嗎？' : '分享'}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <img class="share-preview" src="${shareUrl}" alt="分享圖片預覽">
    <div class="btn-row" style="margin-top:0">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${afterSave ? '不用' : '取消'}</button>
      <button type="button" class="btn btn-primary share-go" data-action="diet-share-go" style="flex:2">${canFiles ? '分享圖片' : '下載圖片＋LINE 傳文字'}</button>
    </div>
    <p class="small muted" style="text-align:center;margin:8px 0 0">${canFiles ? '選 LINE 傳給對方；選「儲存影像」存到手機相簿。' : '這個瀏覽器不能直接分享圖片：先存圖，再開 LINE 傳文字。'}</p>`);
}

// 網頁不能直接寫進相簿：iPhone / Android 用分享選單的「儲存影像」，電腦直接下載
// ---------- AI 看照片估營養：照片送到我們的後端（ai/，Vercel），金鑰藏在那裡 ----------
// 後端網址；測試時可以用 localStorage 的 fitapp.aiurl 換掉
const AI_URL = (localStorage.getItem('fitapp.aiurl') || 'https://fit-app-ai.vercel.app').replace(/\/$/, '');
let aiReady = false; // 後端有開、而且有金鑰才顯示按鈕

async function aiCheck() {
  // 本機開發（模擬器登入）連不上正式後端：要測就用 fitapp.aiurl 指到本機後端
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && !localStorage.getItem('fitapp.aiurl')) return;
  try {
    const r = await fetch(`${AI_URL}/health`, { cache: 'no-store' });
    const ok = r.ok && (await r.json()).ai === true;
    if (ok !== aiReady) { aiReady = ok; if ($('#mf-photo-box')) refreshPhotoBox(); }
  } catch (e) { /* 沒網路或後端還沒開：不顯示按鈕 */ }
}
aiCheck();
window.addEventListener('online', aiCheck);

const aiOn = () => aiReady && !!(window.cloud && window.cloud.signedIn());

async function aiEstimate(dataUrl, hint) {
  const token = window.cloud && (await window.cloud.idToken());
  if (!token) throw Object.assign(new Error('login'), { status: 401 });
  const res = await fetch(`${AI_URL}/estimate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ image: dataUrl.split(',')[1], hint: hint.slice(0, 40) }),
  });
  if (!res.ok) throw Object.assign(new Error('ai'), { status: res.status });
  return res.json();
}

let aiBusy = false;
async function runAi() {
  if (aiBusy) return;
  if (!aiOn()) { toast('登入雲端同步後才能用 AI 估算'); return; }
  if (mfPhotoPending) await mfPhotoPending;
  const img = $('#mf-photo-box img.mf-photo');
  const src = img && img.getAttribute('src');
  if (!src || !src.startsWith('data:image/jpeg')) { toast('先拍一張照片'); return; }
  const btn = $('[data-action="diet-ai"]');
  aiBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = '✨ AI 看照片中…'; }
  try {
    const r = await aiEstimate(src, $('#mf-name').value.trim());
    if (!$('#mf-name')) return; // 表單已經關了
    const num = (x, max) => Math.max(0, Math.min(max, Math.round((+x || 0) * 10) / 10));
    if (!$('#mf-name').value.trim() && r.name) $('#mf-name').value = String(r.name).slice(0, 40);
    setField('kcal', Math.round(num(r.kcal, 9999)));
    setField('p', num(r.p, 999)); setField('c', num(r.c, 999)); setField('f', num(r.f, 999));
    updateCalc();
    const note = $('#mf-note');
    if (r.note && note && !note.value.trim()) note.value = 'AI：' + String(r.note).slice(0, 200);
    toast('AI 估好了，數字可以自己改');
  } catch (e) {
    toast(e.status === 429 ? '今天的 AI 次數用完了，明天再試，或先自己填'
      : e.status === 401 ? '登入過期了，到「我的」重新登入'
      : e.status === 403 ? '這個帳號沒有開通 AI 估算'
      : !navigator.onLine ? '沒有網路，等一下再試' : 'AI 這次沒估出來，再按一次試試');
  } finally {
    aiBusy = false;
    const b = $('[data-action="diet-ai"]');
    if (b) { b.disabled = false; b.textContent = '✨ AI 估算'; }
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
  const name = ($('#mf-name') && $('#mf-name').value.trim()) || '照片';
  const fname = `FitApp_${name}.jpg`;
  if (mfPhoto && mfPhoto !== 'remove' && mfPhoto.file && /^image\//.test(mfPhoto.file.type)) return saveOriginal(mfPhoto.file, fname);
  if (src && src.startsWith('data:')) return saveOriginal(dataUrlBlob(src), fname);
  toast('照片還在載入，稍等一下再按');
}

async function saveOriginal(blob, fname) {
  if (!blob) return;
  const f = new File([blob], (fname || blob.name || 'FitApp照片.jpg').replace(/[\\/:*?"<>|\s]+/g, '_'), { type: blob.type || 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); toast('選「儲存影像」就會存進相簿'); } catch (e) { /* 取消 */ }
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
      if (e.name !== 'AbortError') toast('分享沒有成功，再試一次');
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
      const t = { name: str(src.name, 12).trim() || DIET_TYPE_LABEL[id] || `日子 ${i + 1}`,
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
        name: str(m.name, 40) || '未命名',
        kcal: num(m.kcal, 9999) ?? 0,
        p: num(m.p, 999) ?? 0,
        c: num(m.c, 999) ?? 0,
        f: num(m.f, 999) ?? 0,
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
  if (st.autoType && st.types[st.autoType] && trainedOn(key)) return { type: st.autoType, why: '這天有運動紀錄' };
  const w = st.week[dateObj(key).getDay()];
  return { type: st.types[w] ? w : st.order[0], why: `${WEEK_LABEL[dateObj(key).getDay()]}的設定` };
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
  const t = { kcal: 0, p: 0, c: 0, f: 0, n: 0 };
  for (const m of diet().meals) {
    if (m.date !== key) continue;
    t.kcal += m.kcal; t.p += m.p; t.c += m.c; t.f += m.f; t.n += 1;
  }
  return t;
}
const r1 = (v) => Math.round(v * 10) / 10;

function dayLabel(key) {
  const today = todayKey();
  if (key === today) return '今天';
  if (key === shiftDate(today, -1)) return '昨天';
  const d = dateObj(key);
  return `${d.getMonth() + 1}/${d.getDate()} 週${WEEKDAY[d.getDay()]}`;
}

// 最近 n 天中「有飲食紀錄」的那幾天的平均赤字
function avgDeficit(endKey, n) {
  const vals = [];
  for (let i = 0; i < n; i++) {
    const k = shiftDate(endKey, -i);
    const t = totalsOn(k);
    if (t.n) vals.push(t.kcal - targetsFor(k).tdee);
  }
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
        <div class="m-ring-label">${label}</div>
      </div>`;
  }).join('');

  const meals = mealsOn(key);
  let lastMeal = '';
  const mealRows = meals.map((m) => {
    const head = m.meal !== lastMeal ? `<div class="meal-group">${m.meal}</div>` : '';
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

  return `
    <div class="diet-nav">
      <button type="button" class="icon-btn" data-action="diet-prev" aria-label="前一天">‹</button>
      <div class="diet-date"><b>${dayLabel(key)}</b><span class="num">${key}</span></div>
      <label class="icon-btn cal-btn" aria-label="選擇日期">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
        <input type="date" id="diet-date-input" value="${key}" max="${today}">
      </label>
      <button type="button" class="icon-btn" data-action="diet-next" aria-label="後一天"${key >= today ? ' disabled' : ''}>›</button>
    </div>

    <div class="card diet-sum">
      <div class="ds-hero" style="${typeStyle(dt.type)}">
      <div class="row ds-head">
        <div>
          <div class="small muted">${key === today ? '今天' : '這天'}吃了</div>
          <div class="pg-now"><b class="num${over ? ' over' : ''}">${fmtW(Math.round(tot.kcal))}</b><small>/ ${tg.kcal} kcal</small></div>
        </div>
        <span class="spacer"></span>
        <div class="ds-chips">
          <div class="w-chip${w ? ' has' : ''}" aria-label="${w ? `體重 ${fmtW(w)} kg` : '這天還沒記體重'}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0L5 8zM19 8l-2.5 6a3 3 0 0 0 5 0L19 8z"/></svg>
            <span><b class="num">${w ? fmtW(w) : '--'}</b> kg</span></div>
        </div>
      </div>
      <div class="kcal-bar${over ? ' over' : ''}"><div style="width:${pct}%"></div></div>
      <div class="row ds-foot">
        <button type="button" class="ds-type" data-action="diet-type" aria-label="日子類型：${esc(typeName(dt.type))}，點一下更改">${esc(typeName(dt.type))}${dt.auto ? '<small>自動</small>' : ''}<span aria-hidden="true">›</span></button>
        <span class="spacer"></span>
        <div class="kcal-left small">${over ? `超過 <b class="num">${fmtW(Math.round(tot.kcal - tg.kcal))}</b> kcal` : `還可以吃 <b class="num">${fmtW(Math.round(tg.kcal - tot.kcal))}</b> kcal`}</div>
      </div>
      </div>
      <div class="def-box">
        <div class="def-tile"><span>今日赤字</span><b class="num ${deficit <= 0 ? 'good' : 'warn'}">${deficit > 0 ? '+' : ''}${deficit}<small>kcal</small></b></div>
        <div class="def-tile"><span>週均赤字</span>${weekDef == null ? '<b class="muted">—</b>' : `<b class="num ${weekDef <= 0 ? 'good' : 'warn'}">${weekDef > 0 ? '+' : ''}${weekDef}<small>kcal</small></b>`}</div>
      </div>
      <div class="m-rings">${rings}</div>
      <button type="button" class="link-btn small diet-goal-btn" data-action="diet-settings">目標設定 ›</button>
    </div>

    <div class="diet-actions">
      <button type="button" class="btn btn-primary btn-lg" data-action="diet-add">＋ 新增飲食紀錄</button>
      <button type="button" class="btn btn-lg btn-weight" data-action="diet-weight-open">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0L5 8zM19 8l-2.5 6a3 3 0 0 0 5 0L19 8z"/></svg>記體重</button>
    </div>

    <div class="section-title title-row">當日餐點${meals.length ? '<button type="button" class="link-btn small" data-action="diet-share-day">分享這天 ›</button>' : ''}</div>
    ${meals.length
      ? `<div class="card meal-list">${mealRows}</div>`
      : `<div class="card empty diet-empty"><span class="empty-ico">🥗</span><b>這天還沒有紀錄</b>新增第一筆吧！
          ${diet().meals.length ? '' : '<button type="button" class="link-btn small" data-action="diet-import-b44" style="display:block;margin:8px auto 0">從食光日記搬資料 ›</button>'}</div>`}

`;
}

// 記體重：摘要卡右上角的小按鈕打開
function openWeightForm(key) {
  const w = diet().weights[key];
  const prev = Object.keys(diet().weights).filter((k) => k < key).sort().pop();
  openModal(`
    <div class="row"><h2 style="margin:0">${dayLabel(key)}的體重</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <div class="row w-form">
      <input class="inp" id="w-input" type="text" inputmode="decimal" placeholder="${prev ? fmtW(diet().weights[prev]) : '輸入體重'}" value="${w ? fmtW(w) : ''}" aria-label="體重">
      <span class="muted">kg</span>
    </div>
    ${prev ? `<p class="small muted" style="margin:8px 2px 0">上次 ${prev.slice(5).replace('-', '/')}：${fmtW(diet().weights[prev])} kg</p>` : ''}
    <div class="btn-row">
      ${w ? '<button type="button" class="btn btn-danger" data-action="diet-weight-del">刪除</button>' : ''}
      <button type="button" class="btn btn-primary" data-action="diet-weight" style="flex:2">${w ? '更新' : '記錄'}</button>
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
  const avg = (f) => (logged.length ? logged.reduce((a, r) => a + f(r), 0) / logged.length : 0);
  const mealCount = rows.reduce((a, r) => a + r.t.n, 0);
  const avgTarget = Math.round(rows.reduce((a, r) => a + r.tg.kcal, 0) / rows.length);

  const weights = Object.entries(diet().weights).filter(([k]) => k >= days[0] && k <= end).sort(([a], [b]) => a.localeCompare(b));
  const weightChart = weights.length
    ? lineChartHtml(weights.map(([k, v]) => ({ t: dateObj(k).getTime(), v, tip: `<b>${fmtW(v)} kg</b>`, label: `${fmtW(v)}` })))
    : '<p class="chart-empty">持續記錄體重以顯示趨勢</p>';

  return `
    <div class="card overview">
      <div class="row">
        <b>攝取總覽</b>
        <span class="spacer"></span>
        <div class="seg">
          <button type="button" class="${dietRange === 'week' ? 'active' : ''}" data-action="diet-range" data-v="week">本週</button>
          <button type="button" class="${dietRange === 'month' ? 'active' : ''}" data-action="diet-range" data-v="month">本月</button>
        </div>
      </div>
      <div class="ov-stats">
        <div class="ov-stat ov-kcal"><span>日均大卡</span><b class="num">${Math.round(avg((r) => r.t.kcal))}</b></div>
        <div class="ov-stat ov-p"><span>日均蛋白質</span><b class="num">${Math.round(avg((r) => r.t.p))}<small>g</small></b></div>
        <div class="ov-stat"><span>總紀錄數</span><b class="num">${mealCount}</b></div>
      </div>

      <div class="chart-head">
        <span>大卡趨勢</span>
        <span class="lg"><i class="lg-target"></i>目標 ${avgTarget}</span>
        <span class="lg"><i class="lg-intake"></i>攝取</span>
      </div>
      ${kcalChartHtml(rows)}

      <div class="chart-head" style="margin-top:18px">
        <span>三大營養素</span>
        ${MACROS.map((m) => `<span class="lg"><i class="lg-sw ${m.cls}"></i>${m.label}</span>`).join('')}
      </div>
      ${macroChartHtml(rows)}

      <div class="w-trend">
        <div class="chart-head"><span>體重趨勢</span></div>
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
    const text = n <= 7 ? `週${WEEKDAY[d.getDay()]}` : `${d.getMonth() + 1}/${d.getDate()}`;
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
      <svg class="chart" viewBox="0 0 ${CH.W} ${CH.H}" role="img" aria-label="每日攝取大卡與目標">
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
      <svg class="chart" viewBox="0 0 ${CH.W} ${CH.H}" role="img" aria-label="每日三大營養素克數">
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
  { k: 'kcal', label: '大卡', unit: 'kcal', max: 2000, step: 50 },
  { k: 'p', label: '蛋白質', unit: 'g', max: 200, step: 5 },
  { k: 'c', label: '碳水', unit: 'g', max: 200, step: 5 },
  { k: 'f', label: '油脂', unit: 'g', max: 200, step: 5 },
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

function openMealForm(id) {
  const m = id ? diet().meals.find((x) => x.id === id) : null;
  const v = m || { meal: guessMeal(), name: '', kcal: 0, p: 0, c: 0, f: 0, note: '' };
  const quick = !m ? quickPicks() : [];
  mfPhoto = null;
  mfPhotoPending = null;
  const fields = MF_FIELDS.map((f) => `
    <div class="mf-field">
      <div class="row">
        <label for="mf-${f.k}">${f.label}</label>
        <span class="spacer"></span>
        <input class="inp mf-num" id="mf-${f.k}" data-sync="${f.k}" type="text" inputmode="decimal" value="${fmtW(v[f.k])}">
        <span class="mf-unit">${f.unit}</span>
      </div>
      <input type="range" class="mf-range" id="mf-${f.k}-r" data-sync="${f.k}" min="0" max="${Math.max(f.max, v[f.k])}" step="${f.step}" value="${v[f.k]}" aria-label="${f.label}">
    </div>`).join('');

  openModal(`
    <div class="row"><h2 style="margin:0">${m ? '編輯紀錄' : '新增紀錄'}</h2><span class="spacer"></span>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="關閉">✕</button></div>
    <div id="mf-photo-box" data-id="${m ? esc(m.id) : ''}">${mfPhotoHtml(m)}</div>
    ${quick.length ? `<p class="small muted" style="margin-top:12px">常吃的</p>
      <div class="lib quick">${quick.map((q) => `<button type="button" class="pick" data-action="diet-quick" data-id="${esc(q.id)}">${esc(q.name)} <small>${fmtW(q.kcal)}</small></button>`).join('')}</div>` : ''}
    <div class="row" style="margin-top:14px;align-items:flex-end">
      <div style="flex:1"><label class="small muted" for="mf-meal">餐別</label>
        <select class="inp" id="mf-meal">${MEALS.map((x) => `<option${x === v.meal ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
      <div style="flex:1.6"><label class="small muted" for="mf-name">餐點名稱</label>
        <input class="inp" id="mf-name" value="${esc(v.name)}" placeholder="例如：雞胸肉便當" maxlength="40"></div>
    </div>
    ${fields}
    <div class="mf-calc small" id="mf-calc"></div>
    <label class="small muted" for="mf-note" style="display:block;margin-top:10px">備註</label>
    <textarea id="mf-note" placeholder="選填" maxlength="500" style="min-height:56px">${esc(v.note)}</textarea>
    <div class="btn-row">
      ${m ? `<button type="button" class="btn btn-danger" data-action="diet-del" data-id="${esc(m.id)}">刪除</button>
      <button type="button" class="btn btn-ghost" data-action="diet-share-meal" data-id="${esc(m.id)}">分享</button>` : ''}
      <button type="button" class="btn btn-primary" data-action="diet-save" data-id="${m ? esc(m.id) : ''}" style="flex:2">儲存</button>
    </div>`);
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
    ? `依營養素換算約 <b class="num">${est}</b> kcal <button type="button" class="link-btn small" data-action="diet-apply-est" data-v="${est}">套用</button>`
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
    if (btn) { btn.disabled = true; btn.textContent = '照片處理中…'; }
    await mfPhotoPending;
    if (btn) { btn.disabled = false; btn.textContent = '儲存'; }
  }
  const name = $('#mf-name').value.trim();
  const vals = {};
  for (const f of MF_FIELDS) vals[f.k] = Math.min(f.k === 'kcal' ? 9999 : 999, parseNum($(`#mf-${f.k}`).value) || 0);
  if (!name && !vals.kcal) { $('#mf-name').focus(); toast('填一下餐點名稱或大卡'); return; }
  const data = { meal: $('#mf-meal').value, name: name || '未命名', ...vals, note: $('#mf-note').value.trim() };
  let tm;
  if (id) {
    tm = diet().meals.find((x) => x.id === id);
    if (!tm) return;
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
      photoPutLocal(pid, img).then(() => { if (window.cloud && cloud.putPhoto) cloud.putPhoto(pid); });
    }
    if (old && old !== tm.pid) dropPhoto(old);
    mfPhoto = null;
  }
  saveState();
  render();
  toast(id ? '已更新' : `已加入 ${data.name}`);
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
    <h2>${dayLabel(key)}是…</h2>
    <div class="type-list">
      ${st.order.map((t) => {
        const tg = st.types[t];
        return `<button type="button" class="type-opt${!dt.auto && dt.type === t ? ' active' : ''}" style="${typeStyle(t)}" data-action="diet-settype" data-v="${esc(t)}">
          <b>${esc(tg.name)}</b><span class="num">${tg.kcal} kcal · 消耗 ${tg.tdee}</span></button>`;
      }).join('')}
      <button type="button" class="type-opt${dt.auto ? ' active' : ''}" data-action="diet-settype" data-v="auto">
        <b>自動判斷</b><span>${esc(typeName(au.type))}（${au.why}）</span></button>
    </div>
    <div class="btn-row"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button></div>`);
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
  return n <= 0 ? '今天' : n === 1 ? '明天' : `${n} 天後`;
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
  const cols = [['tdee', '每日消耗'], ['kcal', '熱量目標'], ['p', '蛋白質 g'], ['c', '碳水 g'], ['f', '油脂 g']];
  const opts = (sel, extra = '') => extra + g.order.map((t) => `<option value="${esc(t)}"${sel === t ? ' selected' : ''}>${esc(g.types[t].name || '未命名')}</option>`).join('');
  const dot = (t) => `<span class="goal-dot" style="--tc:${TYPE_COLORS[(g.types[t] || {}).color || 0]}"></span>`;
  const ov = Object.keys(g.overrides).sort();
  box.innerHTML = `
    <h2>目標設定</h2>
    <p class="small muted">赤字 = 吃進的熱量 − 每日消耗。</p>

    <div class="goal-sec"><b>日子類型與目標</b>
      ${g.order.length < TYPE_MAX ? '<button type="button" class="link-btn small" data-action="diet-goal-addtype">＋ 新增類型</button>' : ''}</div>
    ${g.order.map((t) => {
      const tp = g.types[t];
      return `
      <div class="goal-block" style="--tc:${TYPE_COLORS[tp.color]}">
        <div class="row goal-name">
          <button type="button" class="goal-color" data-action="diet-goal-color" data-t="${esc(t)}" aria-label="換顏色"></button>
          <input class="inp" data-gname="${esc(t)}" value="${esc(tp.name)}" maxlength="12" placeholder="類型名稱">
          ${g.order.length > 1 ? `<button type="button" class="icon-btn goal-del" data-action="diet-goal-deltype" data-t="${esc(t)}" aria-label="刪除這個類型"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>` : ''}
        </div>
        <div class="goal-grid">
          ${cols.map(([k, label]) => `<label><span>${label}</span><input class="inp num" data-goal="${esc(t)}.${k}" type="text" inputmode="numeric" value="${tp[k]}"></label>`).join('')}
        </div>
      </div>`;
    }).join('')}

    <div class="goal-sec"><b>星期幾是什麼日子</b></div>
    <div class="goal-week">
      ${WEEK_ORDER.map((d) => `<label class="setting"><span style="flex:1;font-weight:600">${WEEK_LABEL[d]}</span>
        ${dot(g.week[d])}<select class="inp" data-gweek="${d}">${opts(g.week[d])}</select></label>`).join('')}
    </div>

    <label class="setting goal-auto"><span style="flex:1;font-weight:600">有運動紀錄的日子<small>練重訓或記錄其他運動時</small></span>
      <select class="inp" id="goal-auto">${opts(g.autoType, `<option value=""${g.autoType ? '' : ' selected'}>照星期幾</option>`)}</select></label>

    <div class="goal-sec"><b>特定日期</b><button type="button" class="link-btn small" data-action="diet-goal-addday">＋ 新增日期</button></div>
    ${ov.length ? `<div class="goal-days">${ov.map((k) => `
      <div class="row goal-day">
        <span class="goal-day-date">${dayLabel(k)}<small>${daysAway(k)}</small></span>
        ${dot(g.overrides[k])}<select class="inp" data-gday="${k}">${opts(g.overrides[k])}</select>
        <button type="button" class="icon-btn goal-del" data-action="diet-goal-delday" data-k="${k}" aria-label="刪除這天"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg></button>
      </div>`).join('')}</div>`
    : '<p class="small muted" style="margin:4px 2px 0">例如聚餐、放假的日子，可以先指定成別的類型。</p>'}
    <div class="row goal-addday" id="goal-addday" hidden>
      <input class="inp" type="date" id="goal-newday" min="${todayKey()}">
      <select class="inp" id="goal-newtype">${opts(g.order[0])}</select>
      <button type="button" class="btn btn-primary" data-action="diet-goal-addday-ok">加入</button>
    </div>

    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
      <button type="button" class="btn btn-primary" data-action="diet-settings-save">儲存</button>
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
  for (const t of g.order) if (!g.types[t].name) { toast('每個類型都要有名稱'); return; }
  const names = g.order.map((t) => g.types[t].name);
  if (new Set(names).size !== names.length) { toast('類型名稱不能重複'); return; }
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
  toast('目標已更新');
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
      if (key < todayKey()) { dietDate = shiftDate(key, 1); render(); }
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
      $('#mf-name').value = q.name;
      for (const f of MF_FIELDS) setField(f.k, q[f.k]);
      $('#mf-note').value = q.note;
      $$('.quick .pick').forEach((b) => b.classList.toggle('active', b === el));
      updateCalc();
      break;
    }
    case 'diet-apply-est':
      setField('kcal', +el.dataset.v);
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
      if (!data) { toast('這張照片讀不到了'); break; }
      mfPhoto = { pid, data, reattach: true };
      refreshPhotoBox();
      toast('按儲存就會放回這筆紀錄');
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
      if (!(await confirmDialog(`刪除「${m ? m.name : ''}」？`, '刪除後無法復原。', '刪除', true))) return;
      diet().meals = diet().meals.filter((x) => x.id !== id);
      if (m && m.pid) dropPhoto(m.pid);
      saveState();
      render();
      toast('已刪除');
      break;
    }
    case 'diet-weight-open':
      openWeightForm(key);
      break;
    case 'diet-weight': {
      const raw = $('#w-input').value.trim();
      if (!raw) {
        if (diet().weights[key]) { delete diet().weights[key]; saveState(); closeModal(); render(); toast('已刪除這天的體重'); }
        return;
      }
      const v = parseNum(raw);
      if (!v || v < 20 || v > 300) { toast('體重看起來不太對'); return; }
      diet().weights[key] = r1(v);
      saveState();
      closeModal();
      render();
      toast(`已記錄 ${fmtW(r1(v))} kg`);
      break;
    }
    case 'diet-weight-del':
      delete diet().weights[key]; saveState(); closeModal(); render(); toast('已刪除這天的體重');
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
    case 'diet-import-b44':
      $('#import-b44').click();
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
      const ok = await confirmDialog(`刪除「${g.types[t].name || '未命名'}」？`, usedDays ? `有 ${usedDays} 天指定成這個類型，那些日子會改回自動判斷。按儲存後才會真的刪除。` : '按儲存後才會真的刪除。', '刪除', true);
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
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k) || k < todayKey()) { toast('選今天以後的日期'); return; }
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

// 滑桿與數字框同步
document.addEventListener('input', (e) => {
  const k = e.target.dataset && e.target.dataset.sync;
  if (!k) return;
  const v = parseNum(e.target.value) || 0;
  if (e.target.type === 'range') { const n = $(`#mf-${k}`); if (n) n.value = fmtW(v); }
  else { const r = $(`#mf-${k}-r`); if (r) { if (v > +r.max) r.max = v; r.value = v; } }
  updateCalc();
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'diet-date-input' && e.target.value) {
    dietDate = e.target.value > todayKey() ? todayKey() : e.target.value;
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'w-input') $('[data-action=diet-weight]')?.click();
});

/* =========================================================
 * 匯入「食光日記」（Base44 匯出的 CSV）
 * FoodLog / WeightLog / DietGoal / CheatDay 可以一次選多個檔；其他表會略過。
 * ========================================================= */
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0]);
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), r[i] ?? ''])));
}

// Base44 的時間是 UTC、沒有時區記號、小數到微秒（Safari 不吃），自己拆
function b44Time(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d{1,3}))?/.exec(s || '');
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6], +(m[7] || '0').padEnd(3, '0')) : 0;
}

const B44_TYPE_BY_NAME = { 一般日: 'rest', 休息日: 'rest', 輕運動日: 'light', 重訓日: 'train', 訓練日: 'train' };
const B44_TYPE_BY_INDEX = ['rest', 'train', 'light']; // 食光日記預設順序：一般日、重訓日、輕運動日

async function importBase44(files) {
  const tables = { food: [], weight: [], goal: [], cheat: [] };
  for (const f of files) {
    let rows;
    try { rows = parseCsv(await f.text()); } catch (e) { continue; }
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    if (cols.includes('log_date') && cols.includes('calories')) tables.food.push(...rows);
    else if (cols.includes('weight_date')) tables.weight.push(...rows);
    else if (cols.includes('day_types')) tables.goal.push(...rows);
    else if (cols.includes('cheat_date')) tables.cheat.push(...rows);
  }
  if (!tables.food.length && !tables.weight.length && !tables.goal.length) {
    toast('沒找到食光日記的資料（要選 FoodLog、WeightLog 等 CSV）');
    return;
  }
  const real = (r) => r.is_sample !== 'true';
  for (const k of Object.keys(tables)) tables[k] = tables[k].filter(real);

  // 只收主要使用者（記最多餐的那個帳號）的資料，略過別人測試用的
  const count = {};
  for (const r of tables.food.length ? tables.food : [...tables.weight, ...tables.goal]) count[r.created_by_id] = (count[r.created_by_id] || 0) + 1;
  const owner = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
  const mine = (r) => !owner || !r.created_by_id || r.created_by_id === owner;
  const n = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.round(x * 10) / 10 : 0; };

  // 目標：同一帳號有多筆就用最新那筆
  const goalRow = tables.goal.filter(mine).sort((a, b) => b.updated_date.localeCompare(a.updated_date))[0];
  let goalTypes = [], schedule = null, tdee = 0;
  if (goalRow) {
    try { goalTypes = JSON.parse(goalRow.day_types); } catch (e) { goalTypes = []; }
    try { schedule = JSON.parse(goalRow.weekday_types); } catch (e) { schedule = null; }
    tdee = n(goalRow.tdee);
  }
  if (!Array.isArray(goalTypes)) goalTypes = [];
  // 食光日記的第 i 個日別 → 這裡的類型：名稱一樣的優先，其次照預設對應
  const typeAt = (i) => {
    const g = goalTypes[i];
    const st = diet().settings;
    const same = g && st.order.find((t) => st.types[t].name === g.name);
    const id = same || (g && B44_TYPE_BY_NAME[g.name]) || B44_TYPE_BY_INDEX[i] || null;
    return id && st.types[id] ? id : null;
  };

  const meals = tables.food.filter(mine).map((r) => ({
    id: 'b44-' + String(r.id).replace(/[^\w-]/g, '').slice(0, 30),
    date: r.log_date,
    meal: r.meal_type,
    name: (r.meal_name || '').trim(),
    kcal: n(r.calories), p: n(r.protein), c: n(r.carbs), f: n(r.fat),
    note: (r.notes || '').trim(),
    at: b44Time(r.created_date),
    photo: r.photo,
  }));
  const weights = {};
  const wStamp = {};
  for (const r of tables.weight.filter(mine)) {
    const t = r.updated_date || '';
    if (!(r.weight_date in wStamp) || t > wStamp[r.weight_date]) { wStamp[r.weight_date] = t; weights[r.weight_date] = n(r.weight); }
  }
  // 那些舊日子當時是什麼日：有特別指定就照指定，否則照每週排程
  const dayTypes = {};
  const cheat = {};
  for (const r of tables.cheat.filter(mine)) { const t = typeAt(parseInt(r.day_type_index, 10)); if (t) cheat[r.cheat_date] = t; }
  const dates = new Set([...meals.map((m) => m.date), ...Object.keys(weights)]);
  for (const k of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    const t = cheat[k] || (Array.isArray(schedule) ? typeAt(schedule[dateObj(k).getDay()]) : null);
    if (t) dayTypes[k] = t;
  }

  const inDiet = cleanDiet({ meals, weights, dayTypes, settings: diet().settings });
  const knownMeals = new Set(diet().meals.map((m) => m.id));
  const newMeals = inDiet.meals.filter((m) => !knownMeals.has(m.id));
  const newWeights = Object.entries(inDiet.weights).filter(([k]) => !(k in diet().weights));
  const days = new Set(newMeals.map((m) => m.date)).size;

  const goals = {};
  goalTypes.forEach((g, i) => {
    const t = typeAt(i);
    if (!t || !g || goals[t]) return;
    goals[t] = { ...(g.name ? { name: String(g.name).trim().slice(0, 12) } : {}), tdee: tdee || diet().settings.types[t].tdee, kcal: n(g.calories), p: n(g.protein), c: n(g.carbs), f: n(g.fat) };
  });
  const weekFrom = Array.isArray(schedule) && schedule.length === 7 ? schedule.map((i) => typeAt(i)) : null;
  const typeIds = Object.keys(goals);
  const goalsDiffer = typeIds.some((t) => ['tdee', 'kcal', 'p', 'c', 'f'].some((k) => goals[t][k] !== diet().settings.types[t][k]))
    || (weekFrom && weekFrom.every(Boolean) && weekFrom.join() !== diet().settings.week.join());

  if (!newMeals.length && !newWeights.length && !goalsDiffer) { toast('食光日記的資料都已經匯入過了'); return; }

  if ((newMeals.length || newWeights.length)
    && (await confirmDialog('匯入食光日記', `會新增 ${days} 天共 ${newMeals.length} 筆餐點、${newWeights.length} 天體重（已存在的不會重複）。`, '匯入'))) {
    diet().meals.push(...newMeals);
    for (const [k, v] of newWeights) diet().weights[k] = v;
    for (const [k, v] of Object.entries(inDiet.dayTypes)) {
      if (!(k in diet().dayTypes) && !trainedOn(k)) diet().dayTypes[k] = v;
    }
    saveState();
  }
  if (goalsDiffer) {
    const lines = typeIds.map((t) => `${goals[t].name || typeName(t)} ${goals[t].kcal} kcal`).join('、');
    if (await confirmDialog('也套用食光日記的目標？', `${lines}，每日消耗 ${tdee || '不變'}${weekFrom && weekFrom.every(Boolean) ? '，還有每週哪天是什麼日子' : ''}。目前的設定會被取代。`, '套用')) {
      const st = diet().settings;
      for (const t of typeIds) st.types[t] = { ...st.types[t], ...goals[t] };
      if (weekFrom && weekFrom.every(Boolean)) st.week = weekFrom;
      diet().settings = cleanDiet({ settings: st }).settings;
      saveState();
    }
  }
  render();
  toast('匯入完成');
}

document.addEventListener('change', (e) => {
  if (e.target.id !== 'import-b44') return;
  const files = [...e.target.files];
  e.target.value = '';
  if (files.length) importBase44(files);
});
