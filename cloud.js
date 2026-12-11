/* =========================================================
 * 雲端同步（Firebase）
 * - 登入（Google 或 Email）後，紀錄存在 Firestore 的 users/{uid} 底下，換手機也在。
 * - 本機 localStorage 仍是主要儲存：沒網路照樣能記，連上線再同步。
 * - 管理者（規則裡指定的帳號）可以切換查看其他人的紀錄。
 * 每筆資料存成一份文件 { v: JSON 字串 }，比對字串就知道有沒有改過。
 * ========================================================= */
(() => {
'use strict';
// Firebase 網頁設定（公開的識別碼，不是密碼；權限由 firestore.rules 把關）
const PROD_CONFIG = {
  apiKey: 'AIzaSyBF4ii9-TjVkpaO24w-VaDDT78s2TBpAQg',
  authDomain: 'fit-app-58275.firebaseapp.com',
  projectId: 'fit-app-58275',
  storageBucket: 'fit-app-58275.firebasestorage.app',
  messagingSenderId: '701752019077',
  appId: '1:701752019077:web:53adcd2cc1a07de2d901ec',
};
// 測試時（本機模擬器）由測試程式注入 window.FIREBASE_EMULATOR
const FIREBASE_CONFIG = (window.FIREBASE_EMULATOR && window.FIREBASE_EMULATOR.config) || PROD_CONFIG;

const SDK = 'https://www.gstatic.com/firebasejs/13.4.0/';
const VIEW_KEY = 'gymlog.view';         // 管理者目前查看的 uid
const SYNC_KEY = (uid) => `gymlog.sync.${uid}`; // 上次同步時雲端的樣子（用來判斷誰刪了什麼）
const COLS = { s: 'sessions', m: 'meals', d: 'data' };

let fb = null;        // Firebase 模組
let auth = null, db = null;
let user = null;      // 登入的人
let space = null;     // { uid, own, name }：目前同步的那一份資料
let synced = {};      // key → 雲端上的 v
let firstSnaps = 0;   // 三個集合都收到第一批資料後才開始上傳
let freshLocal = false; // 這台裝置第一次打開這份資料（本機沒東西）→ 雲端為準
let unsubs = [];
let status = 'off';   // off | loading | synced | syncing | offline | error
let others = null;    // 管理者才有：[{ uid, name }]
let pushTimer = null, pushing = false, dirty = false;
let pendingRender = false;
const PHOTOQ_KEY = 'gymlog.photoq'; // 還沒傳上雲端的照片 pid
let photoFlushing = false, photoAgain = false;
let photoDenied = false; // 雲端規則還不允許 photos（規則沒更新）

/* ---------- 本機資料 ↔ 雲端文件 ---------- */
function localDocs() {
  const out = {};
  for (const s of state.sessions) out[`s/${s.id}`] = JSON.stringify(s);
  for (const m of state.diet.meals) out[`m/${m.id}`] = JSON.stringify(m);
  out['d/main'] = JSON.stringify({ unit: state.unit, restSec: state.restSec, program: state.program, features: state.features });
  out['d/diet'] = JSON.stringify({ settings: state.diet.settings, dayTypes: state.diet.dayTypes, weights: state.diet.weights });
  out['d/active'] = JSON.stringify({ active: state.active });
  out['d/acts'] = JSON.stringify({ list: state.activities || [] });
  out['d/progs'] = JSON.stringify({ list: state.archived || [] }); // 以前的課表
  return out;
}

function ref(key) {
  const [k, id] = [key[0], key.slice(2)];
  return fb.doc(db, 'users', space.uid, COLS[k], id);
}

// 雲端來的一筆資料套進 state（都經過清理，跟備份檔一樣當外部資料看）
function applyRemote(key, v) {
  let o;
  try { o = JSON.parse(v); } catch (e) { return; }
  const id = key.slice(2);
  if (key[0] === 's') {
    const s = cleanSession(o);
    if (!s) return;
    const i = state.sessions.findIndex((x) => x.id === id);
    if (i >= 0) state.sessions[i] = s; else state.sessions.push(s);
    state.sessions.sort((a, b) => a.startedAt - b.startedAt);
  } else if (key[0] === 'm') {
    const m = cleanDiet({ meals: [o] }).meals[0];
    if (!m) return;
    const i = state.diet.meals.findIndex((x) => x.id === id);
    if (i >= 0) state.diet.meals[i] = m; else state.diet.meals.push(m);
  } else if (id === 'main') {
    if (o.unit === 'kg' || o.unit === 'lb') state.unit = o.unit;
    if (Number.isInteger(o.restSec) && o.restSec > 0 && o.restSec <= 600) state.restSec = o.restSec;
    if (o.features && typeof o.features === 'object') state.features = cleanFeatures(o.features);
    const p = cleanProgram(o.program);
    // 另一台裝置換了課表：這台原本的課表如果還沒封存，先收進以前的課表，不會因為同步弄丟
    if (p && !freshLocal && p.id !== state.program.id && programUsage(state.program.id).n
      && !(state.archived || []).some((x) => x.id === state.program.id)) archiveProgram();
    if (p) state.program = p;
  } else if (id === 'diet') {
    const d = cleanDiet({ ...o, meals: [] });
    state.diet.settings = d.settings;
    state.diet.dayTypes = d.dayTypes;
    state.diet.weights = d.weights;
  } else if (id === 'active') {
    state.active = cleanActive(o.active);
  } else if (id === 'acts') {
    state.activities = cleanActivities(o.list);
  } else if (id === 'progs') {
    state.archived = cleanArchived(o.list);
  }
}

// 進行中的訓練：只留認得的欄位，數字和字串都檢查過（跟 startSession 建出來的形狀一樣）
function cleanActive(a) {
  const safeId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
  const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
  if (!a || typeof a !== 'object' || !safeId(a.id) || !safeId(a.dayId) || !num(a.startedAt, 1e14) || !Array.isArray(a.items)) return null;
  const items = a.items
    .filter((it) => it && safeId(it.exId) && Array.isArray(it.sets))
    .slice(0, 30)
    .map((it) => ({
      exId: it.exId,
      ...(it.unit === 'kg' || it.unit === 'lb' ? { unit: it.unit } : {}),
      target: Math.round(num(it.target, 100) || 10),
      planned: Math.round(num(it.planned, 20) || it.sets.length),
      ...(it.ss === true ? { ss: true } : {}), // 超級組
      sets: it.sets.filter((x) => x && typeof x === 'object').slice(0, 20)
        .map((x) => ({
          w: num(x.w, 1000), r: num(x.r, 100) == null ? null : Math.round(x.r), done: x.done === true,
          // 遞減
          ...(Array.isArray(x.d) && x.d.length ? { d: x.d.filter((y) => y && typeof y === 'object').slice(0, 3)
            .map((y) => ({ w: num(y.w, 1000), r: num(y.r, 100) == null ? null : Math.round(y.r) })) } : {}),
        })),
    }));
  return {
    id: a.id,
    dayId: a.dayId,
    dayName: typeof a.dayName === 'string' ? a.dayName.slice(0, 20) : undefined,
    programId: safeId(a.programId) ? a.programId : state.program.id,
    unit: a.unit === 'lb' ? 'lb' : 'kg',
    startedAt: a.startedAt,
    ...(a.backfill === true ? { backfill: true, dur: Math.round(num(a.dur, 300) || 40) } : {}), // 補記
    note: typeof a.note === 'string' ? a.note.slice(0, 2000) : '',
    items,
  };
}

function mergeDiet(v) {
  let o;
  try { o = cleanDiet({ ...JSON.parse(v), meals: [] }); } catch (e) { return; }
  state.diet.weights = { ...o.weights, ...state.diet.weights };
  state.diet.dayTypes = { ...o.dayTypes, ...state.diet.dayTypes };
}

// 兩邊都新增過其他運動：用 id 合併（同一筆以本機為準）
function mergeActs(v) {
  let o;
  try { o = cleanActivities(JSON.parse(v).list); } catch (e) { return; }
  const mine = new Set((state.activities || []).map((a) => a.id));
  state.activities = cleanActivities([...(state.activities || []), ...o.filter((a) => !mine.has(a.id))]);
}

function removeLocal(key) {
  const id = key.slice(2);
  if (key[0] === 's') state.sessions = state.sessions.filter((x) => x.id !== id);
  else if (key[0] === 'm') state.diet.meals = state.diet.meals.filter((x) => x.id !== id);
}

function saveSynced() {
  try { localStorage.setItem(SYNC_KEY(space.uid), JSON.stringify(synced)); } catch (e) { /* 空間不足就下次全部重比 */ }
}

/* ---------- 收：雲端 → 本機 ---------- */
function listen() {
  const mine = space;
  for (const k of Object.keys(COLS)) {
    let first = true;
    const col = fb.collection(db, 'users', space.uid, COLS[k]);
    unsubs.push(fb.onSnapshot(col, { includeMetadataChanges: true }, (snap) => {
      // 只信伺服器來的資料：離線時的空快取不能拿來判斷「雲端被刪光了」
      if (space !== mine || snap.metadata.fromCache) return;
      let changed = false;
      const local = localDocs();
      const items = first ? snap.docs.map((d) => ({ type: 'added', doc: d })) : snap.docChanges();
      if (first) {
        // 上次同步時有、現在雲端沒有 → 別的裝置刪掉了
        const remote = new Set(snap.docs.map((d) => `${k}/${d.id}`));
        for (const key of Object.keys(synced)) {
          if (key[0] === k && !remote.has(key)) { delete synced[key]; removeLocal(key); changed = true; }
        }
      }
      for (const ch of items) {
        if (ch.doc.metadata.hasPendingWrites) continue; // 自己剛寫的
        const key = `${k}/${ch.doc.id}`;
        if (ch.type === 'removed') {
          delete synced[key];
          removeLocal(key);
          changed = true;
          continue;
        }
        const v = ch.doc.data().v;
        if (typeof v !== 'string') continue;
        // 本機離線時改過、雲端這筆沒變 → 留本機的，等一下上傳
        const localEdited = key in local && local[key] !== synced[key];
        const remoteSame = v === synced[key];
        synced[key] = v;
        if (localEdited && remoteSame) continue;
        if (localEdited && !freshLocal) {
          // 兩邊都改過：本機為準，飲食的體重 / 日子類型兩邊合併，等一下上傳
          if (key === 'd/diet') { mergeDiet(v); changed = true; }
          if (key === 'd/acts') { mergeActs(v); changed = true; }
          continue;
        }
        if (local[key] !== v) {
          applyRemote(key, v);
          changed = true;
          // 雲端那份有這一版不認得的欄位（新版 App 寫的）時，本機清理後會少東西：
          // 記成「已同步」，別把少了欄位的版本傳回去蓋掉雲端
          const now = localDocs()[key];
          if (now != null && now !== v) synced[key] = now;
        }
      }
      if (first) {
        first = false;
        firstSnaps += 1;
        if (firstSnaps === 3) hydratePhotos(); // 雲端連上了：補載入剛才找不到的照片
      }
      saveSynced();
      if (changed) { saveState(true); softRender(); }
      if (firstSnaps === 3) { push(); flushPhotos(); }
    }, (err) => {
      console.warn('sync listen', err);
      setStatus(err.code === 'permission-denied' ? 'error' : 'offline');
    }));
  }
}

// 正在打字時不要整頁重畫，等離開輸入框再畫
function softRender() {
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || $('#modal').open) {
    if (!pendingRender) {
      pendingRender = true;
      document.addEventListener('focusout', () => setTimeout(() => {
        pendingRender = false;
        if (!$('#modal').open) render(); else softRender();
      }, 50), { once: true });
    }
    return;
  }
  render();
}

/* ---------- 送：本機 → 雲端 ---------- */
function changed() {
  if (!space) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, 1200);
}

async function push() {
  if (!space || firstSnaps < 3) return;
  if (pushing) { dirty = true; return; }
  const mine = space;
  const local = localDocs();
  const writes = [];
  for (const [key, v] of Object.entries(local)) if (synced[key] !== v) writes.push([key, v]);
  for (const key of Object.keys(synced)) if (!(key in local) && key[0] !== 'd') writes.push([key, null]);
  if (!writes.length) { setStatus(navigator.onLine ? 'synced' : 'offline'); return; }
  pushing = true;
  setStatus(navigator.onLine ? 'syncing' : 'offline');
  try {
    for (let i = 0; i < writes.length; i += 400) {
      const batch = fb.writeBatch(db);
      const part = writes.slice(i, i + 400);
      for (const [key, v] of part) {
        if (v == null) batch.delete(ref(key)); else batch.set(ref(key), { v });
      }
      await batch.commit(); // 離線時會等到連上線
      if (space !== mine) return;
      for (const [key, v] of part) { if (v == null) delete synced[key]; else synced[key] = v; }
      saveSynced();
    }
    setStatus('synced');
  } catch (e) {
    console.warn('sync push', e);
    setStatus(e.code === 'permission-denied' ? 'error' : 'offline');
  } finally {
    pushing = false;
    if (dirty && space === mine) { dirty = false; push(); }
  }
}

/* ---------- 換資料空間 ---------- */
function openSpace(uid, own, name) {
  for (const u of unsubs) u();
  unsubs = [];
  clearTimeout(pushTimer);
  pushing = false; dirty = false;
  space = { uid, own, name };
  try { synced = JSON.parse(localStorage.getItem(SYNC_KEY(uid))) || {}; } catch (e) { synced = {}; }
  firstSnaps = 0;
  setStatus('loading', false);
  const key = `${STORE_KEY}.u.${uid}`;
  freshLocal = localStorage.getItem(key) == null && !(own && localStorage.getItem(STORE_KEY) != null);
  switchStore(key, own);
  listen();
  showViewing();
}

function closeSpace() {
  for (const u of unsubs) u();
  unsubs = [];
  space = null;
  synced = {};
  setStatus('off', false);
  switchStore(STORE_KEY);
  showViewing();
}

async function onUser(u) {
  user = u;
  others = null;
  if (!u) { closeSpace(); return; }
  const name = u.displayName || (u.email || '').split('@')[0] || '我';
  fb.setDoc(fb.doc(db, 'users', u.uid), { name, email: u.email || '', seen: Date.now() }, { merge: true }).catch(() => {});
  const want = localStorage.getItem(VIEW_KEY);
  openSpace(u.uid, true, name);
  // 管理者才讀得到使用者列表；其他人讀不到就算了
  try {
    const snap = await fb.getDocs(fb.collection(db, 'users'));
    others = snap.docs.map((d) => ({ uid: d.id, name: d.data().name || d.data().email || d.id }));
  } catch (e) { others = null; }
  if (want && want !== u.uid && others && others.some((o) => o.uid === want)) {
    openSpace(want, false, others.find((o) => o.uid === want).name);
  }
  refreshCard();
}

/* ---------- 畫面 ---------- */
const STATUS_TEXT = {
  off: '', loading: '連線中…', synced: '已同步 ✓', syncing: '同步中…',
  offline: '離線中，連上網路後會自動同步', error: '同步失敗：沒有權限',
};

function setStatus(s, refresh = true) {
  status = s;
  const el = $('#cloud-status');
  if (el) { el.textContent = STATUS_TEXT[s]; el.dataset.s = s; }
  if (refresh && s === 'error') refreshCard();
}

function refreshCard() {
  const card = $('#cloud-card');
  if (card) card.innerHTML = html();
}

function showViewing() {
  let bar = $('#viewing');
  const show = space && !space.own;
  if (!show) { if (bar) bar.remove(); document.body.classList.remove('viewing-other'); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'viewing';
    bar.className = 'viewing-bar';
    document.body.appendChild(bar);
  }
  bar.innerHTML = `正在看 <b>${esc(space.name)}</b> 的紀錄 <button type="button" class="link-btn small" data-action="cloud-view" data-v="${esc(user.uid)}">回到我的</button>`;
  document.body.classList.add('viewing-other');
}

function html() {
  if (!FIREBASE_CONFIG) return '<p class="small muted">雲端同步還沒設定，紀錄只存在這支手機。</p>';
  if (!fb) return '<p class="small muted">雲端同步載入中…</p>';
  if (!user) {
    return `
      <p class="small muted" style="margin:0 0 16px">登入後紀錄會存到雲端，換手機、清瀏覽器都不會不見。這支手機上現有的紀錄會一起帶上去。</p>
      <button type="button" class="btn btn-primary btn-block" data-action="cloud-google">用 Google 登入</button>
      <button type="button" class="btn btn-block" data-action="cloud-email" style="margin-top:10px">用 Email 登入</button>
      ${navigator.standalone ? '<p class="small muted" style="margin:12px 0 0">從主畫面開的 App 如果 Google 登入沒反應，改用 Email 登入。</p>' : ''}`;
  }
  const pick = others && others.length > 1 ? `
    <label class="setting">
      <span style="flex:1;font-weight:600">查看誰的紀錄</span>
      <select class="inp" id="cloud-view" style="width:auto">
        ${others.map((o) => `<option value="${esc(o.uid)}"${space && space.uid === o.uid ? ' selected' : ''}>${esc(o.uid === user.uid ? `${o.name}（我）` : o.name)}</option>`).join('')}
      </select>
    </label>` : '';
  return `
    <div class="setting" style="border:0;padding-top:0">
      <div style="flex:1;min-width:0">
        <b>${esc(user.displayName || user.email || '已登入')}</b>
        <div class="small muted" style="overflow:hidden;text-overflow:ellipsis">${esc(user.email || '')}</div>
      </div>
      <button type="button" class="btn btn-ghost" data-action="cloud-out">登出</button>
    </div>
    <p class="small cloud-status" id="cloud-status" data-s="${status}">${STATUS_TEXT[status]}</p>
    ${photoNote()}
    ${pick}`;
}

// 還有照片沒傳上去時，在帳號卡片上說明
function photoNote() {
  const n = space ? photoQueue().filter((pid) => state.diet.meals.some((m) => m.pid === pid)).length : 0;
  if (!n) return '';
  return `<p class="small photo-note">📷 還有 ${n} 張照片沒傳上雲端${photoDenied
    ? '：Firebase 的 Firestore 規則還沒更新（要允許 photos），更新後重新打開就會補傳。'
    : '，連上網路後會自動補傳。'}</p>`;
}

function openEmailForm() {
  openModal(`
    <h2>用 Email 登入</h2>
    <p class="small muted">第一次用就按「註冊」，之後用同一組登入。</p>
    <label class="small muted" for="ce-email">Email</label>
    <input class="inp" id="ce-email" type="email" autocomplete="email" inputmode="email">
    <label class="small muted" for="ce-pass" style="display:block;margin-top:10px">密碼（至少 6 個字）</label>
    <input class="inp" id="ce-pass" type="password" autocomplete="current-password">
    <p class="small" id="ce-msg" style="color:var(--danger, #c0392b);min-height:1.2em"></p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="cloud-email-up">註冊</button>
      <button type="button" class="btn btn-primary" data-action="cloud-email-in" style="flex:2">登入</button>
    </div>
    <button type="button" class="link-btn small" data-action="cloud-email-reset" style="margin-top:10px">忘記密碼</button>`);
}

const AUTH_ERR = {
  'auth/invalid-email': 'Email 格式不對',
  'auth/missing-password': '請輸入密碼',
  'auth/weak-password': '密碼至少 6 個字',
  'auth/email-already-in-use': '這個 Email 註冊過了，直接按登入',
  'auth/invalid-credential': 'Email 或密碼不對',
  'auth/wrong-password': 'Email 或密碼不對',
  'auth/user-not-found': '還沒註冊，先按註冊',
  'auth/too-many-requests': '試太多次了，等一下再試',
  'auth/network-request-failed': '沒有網路',
  'auth/popup-blocked': '登入視窗被擋住了，改用 Email 登入',
  'auth/account-exists-with-different-credential': '這個 Email 用別的方式登入過',
  'auth/configuration-not-found': 'Firebase 的登入功能還沒開（Authentication → 開始使用）',
  'auth/operation-not-allowed': '這個登入方式還沒在 Firebase 開啟',
  'auth/unauthorized-domain': '這個網址還沒加進 Firebase 的授權網域',
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action^="cloud-"]');
  if (!el || !fb) return;
  const msg = (t) => { const m = $('#ce-msg'); if (m) m.textContent = t; else toast(t); };
  const err = (x) => msg(AUTH_ERR[x.code] || `登入失敗（${x.code || x.message}）`);
  switch (el.dataset.action) {
    case 'cloud-google':
      try { await fb.signInWithPopup(auth, new fb.GoogleAuthProvider()); } catch (x) {
        if (x.code !== 'auth/popup-closed-by-user' && x.code !== 'auth/cancelled-popup-request') err(x);
      }
      break;
    case 'cloud-email':
      openEmailForm();
      break;
    case 'cloud-email-in':
    case 'cloud-email-up': {
      const email = $('#ce-email').value.trim(), pass = $('#ce-pass').value;
      try {
        if (el.dataset.action === 'cloud-email-up') await fb.createUserWithEmailAndPassword(auth, email, pass);
        else await fb.signInWithEmailAndPassword(auth, email, pass);
        closeModal();
      } catch (x) { err(x); }
      break;
    }
    case 'cloud-email-reset': {
      const email = $('#ce-email').value.trim();
      if (!email) { msg('先填 Email'); return; }
      try { await fb.sendPasswordResetEmail(auth, email); msg('已寄出重設密碼的信'); } catch (x) { err(x); }
      break;
    }
    case 'cloud-out':
      if (!(await confirmDialog('登出？', '登出後這支手機回到未登入的狀態；雲端的紀錄還在，再登入就會回來。', '登出'))) return;
      localStorage.removeItem(VIEW_KEY);
      await fb.signOut(auth);
      toast('已登出');
      break;
    case 'cloud-view':
      setView(el.dataset.v);
      break;
  }
});

function setView(uid) {
  if (!user) return;
  if (uid === user.uid) { localStorage.removeItem(VIEW_KEY); openSpace(user.uid, true, user.displayName || '我'); }
  else {
    const o = others && others.find((x) => x.uid === uid);
    if (!o) return;
    localStorage.setItem(VIEW_KEY, uid);
    openSpace(uid, false, o.name);
  }
  toast(space.own ? '回到你自己的紀錄' : `正在看 ${space.name} 的紀錄`);
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'cloud-view') setView(e.target.value);
});
window.addEventListener('online', () => { if (space) { push(); flushPhotos(); } });

/* ---------- 照片：users/{uid}/photos/{pid} = { v: data URL } ---------- */
function photoQueue() {
  try { const q = JSON.parse(localStorage.getItem(PHOTOQ_KEY)); return Array.isArray(q) ? q : []; } catch (e) { return []; }
}
function setPhotoQueue(q) {
  try { localStorage.setItem(PHOTOQ_KEY, JSON.stringify([...new Set(q)].slice(-500))); } catch (e) { /* 空間不足 */ }
}
const photoRef = (pid) => fb.doc(db, 'users', space.uid, 'photos', pid);

// 照片先排隊，有登入、有網路就上傳（沒登入時拍的，登入後會補傳）
function putPhoto(pid) {
  setPhotoQueue([...photoQueue(), pid]);
  flushPhotos();
}

async function flushPhotos() {
  if (!space || !fb || firstSnaps < 3) return;
  if (photoFlushing) { photoAgain = true; return; }
  photoFlushing = true;
  const mine = space;
  try {
    for (const pid of photoQueue()) {
      if (space !== mine) break;
      // 只傳目前這份資料裡用到的照片（切換查看別人時，別份的先留著）
      if (!state.diet.meals.some((m) => m.pid === pid)) continue;
      const data = await photoGetLocal(pid);
      if (typeof data !== 'string' || !PHOTO_RE.test(data)) { setPhotoQueue(photoQueue().filter((x) => x !== pid)); continue; }
      await fb.setDoc(photoRef(pid), { v: data }); // 離線時會等到連上線
      setPhotoQueue(photoQueue().filter((x) => x !== pid));
      if (photoDenied) { photoDenied = false; refreshCard(); }
    }
  } catch (e) {
    console.warn('photo push', e);
    if (e.code === 'permission-denied' && !photoDenied) {
      photoDenied = true;
      toast('照片傳不上雲端：Firebase 規則還沒更新');
    }
  } finally {
    refreshCard();
    photoFlushing = false;
    if (photoAgain && space === mine) { photoAgain = false; flushPhotos(); }
  }
}

// 回傳 data URL；null = 雲端沒有；undefined = 雲端還沒連上
async function getPhoto(pid) {
  if (!space || !fb || !PID_RE.test(pid)) return undefined;
  try {
    const d = await fb.getDoc(photoRef(pid));
    const v = d.exists() ? d.data().v : null;
    return typeof v === 'string' && PHOTO_RE.test(v) ? v : null;
  } catch (e) { return undefined; }
}

function delPhoto(pid) {
  setPhotoQueue(photoQueue().filter((x) => x !== pid));
  if (space && fb) fb.deleteDoc(photoRef(pid)).catch(() => {});
}

// 給 AI 估算的後端確認是誰（Firebase 會自動換新）
const idToken = async () => { try { return user ? await user.getIdToken() : null; } catch (e) { return null; } };
// 休息提醒推播：這次休息的代號寫在 users/{uid} 的 rest；後端送之前會看，跳過休息（清掉）就不送
const setRest = (id) => (user && fb
  ? Promise.race([fb.setDoc(fb.doc(db, 'users', user.uid), { rest: id }, { merge: true }).catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))])
  : Promise.resolve());
// 測試通知：後端把推播走到哪一步寫在 users/{uid} 的 restLog
const getRestLog = async () => {
  if (!user || !fb) return null;
  try {
    const d = await fb.getDocFromServer(fb.doc(db, 'users', user.uid));
    return JSON.parse((d.exists() && d.data().restLog) || 'null');
  } catch (e) { return undefined; }
};
window.cloud = { html, changed, signedIn: () => !!user, idToken, putPhoto, getPhoto, delPhoto, setRest, getRestLog };

/* ---------- 啟動 ---------- */
(async () => {
  if (!FIREBASE_CONFIG) { refreshCard(); return; }
  try {
    const [app, a, f] = await Promise.all([
      import(`${SDK}firebase-app.js`), import(`${SDK}firebase-auth.js`), import(`${SDK}firebase-firestore.js`),
    ]);
    fb = { ...a, ...f };
    const fbApp = app.initializeApp(FIREBASE_CONFIG);
    auth = a.initializeAuth(fbApp, {
      persistence: [a.indexedDBLocalPersistence, a.browserLocalPersistence],
      popupRedirectResolver: a.browserPopupRedirectResolver,
    });
    if (window.FIREBASE_EMULATOR) {
      a.connectAuthEmulator(auth, `http://${window.FIREBASE_EMULATOR.auth}`, { disableWarnings: true });
    }
    db = f.getFirestore(fbApp);
    if (window.FIREBASE_EMULATOR) {
      const [h, p] = window.FIREBASE_EMULATOR.firestore.split(':');
      f.connectFirestoreEmulator(db, h, +p);
    }
    refreshCard();
    a.onAuthStateChanged(auth, (u) => { onUser(u).catch((x) => console.warn('sync user', x)); refreshCard(); });
  } catch (e) {
    console.warn('cloud load', e);
    const card = $('#cloud-card');
    if (card) card.innerHTML = '<p class="small muted">雲端同步載入失敗（可能沒網路），紀錄先存在這支手機，連上網重開就會同步。</p>';
  }
})();
})();
