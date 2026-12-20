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
const MARK_KEY = (uid) => `gymlog.mark.${uid}`; // 上次同步到哪一刻（只抓之後有變動的）
const COLS = { s: 'sessions', m: 'meals', d: 'data' };
// 只抓有變動的：每份文件多存一個 u（伺服器寫入時間），開 App 時只問 u 比上次新的那些。
// 刪除沒有 u 可問，所以刪掉誰另外記在 data/del 這份名單裡（留 TOMB_KEEP 天）。
const DEL_KEY = 'd/del';
const TOMB_KEEP = 90 * 864e5;  // 刪除名單留這麼久：裝置離線超過這段時間就改成整包重讀
const FULL_EVERY = 30 * 864e5; // 保險：每隔這麼久整包重讀一次，修掉任何對不起來的地方

let fb = null;        // Firebase 模組
let sdkFailed = false; // Firebase 載入失敗（不是還在載）
let auth = null, db = null;
let user = null;      // 登入的人
let space = null;     // { uid, own, name }：目前同步的那一份資料
let synced = {};      // key → 雲端上的 v
let since = {};       // 上次同步到哪一刻（伺服器時間，毫秒），三個集合各記各的；沒有 = 這次整包重讀
let fullAt = 0;       // 這台裝置上次整包重讀的時間（每天都開的人也要定期對一次，所以不能看上次使用的時間）
let full = true;      // 這次是整包重讀（第一次登入、離線太久、或還沒補完 u）
let stamped = false;  // 本機這份資料的每份文件都補過 u 了
let tombs = {};       // 刪除名單：key → 刪掉的時間
let tombsFrom = 0;    // 刪除名單只從這一刻起算（更早的已經清掉了）
let needStamp = false; // 整包重讀完要把每份文件補上 u
let firstSnaps = 0;   // 三個集合都收到第一批資料後才開始上傳
let freshLocal = false; // 這台裝置第一次打開這份資料（本機沒東西）→ 雲端為準
let newHere = false;    // 這台還沒跟這份資料同步過：本機的設定都是沒登入時的，以雲端為準，再把沒登入時記的併進來
let unsubs = [];
let status = 'off';   // off | loading | synced | syncing | offline | error
let others = null;    // 管理者才有：[{ uid, name }]
let pushTimer = null, pushing = false, dirty = false;
let pendingRender = false;
localStorage.removeItem('gymlog.photoq'); // 舊版的「待上傳照片」佇列：照片改成只存本機，用不到了
localStorage.removeItem('fitapp.setupSnap'); // 舊版用來判斷課表有沒有改過：現在一律以帳號的為準

/* ---------- 本機資料 ↔ 雲端文件 ---------- */
const BODY_DOC = 'body-'; // data/body-2026-03-05
const bodyKey = (key) => key.startsWith(`d/${BODY_DOC}`);
function localDocs() {
  const out = {};
  for (const s of state.sessions) out[`s/${s.id}`] = JSON.stringify(s);
  for (const m of state.diet.meals) out[`m/${m.id}`] = JSON.stringify(m);
  out['d/main'] = JSON.stringify({ unit: state.unit, restSec: state.restSec, program: state.program, features: state.features });
  out['d/diet'] = JSON.stringify({ settings: state.diet.settings, dayTypes: state.diet.dayTypes, weights: state.diet.weights });
  out['d/active'] = JSON.stringify({ active: state.active });
  out['d/acts'] = JSON.stringify({ list: state.activities || [] });
  for (const [k, r] of Object.entries(state.body)) out[`d/${BODY_DOC}${k}`] = JSON.stringify(r); // 身體組成：一天一份，兩台手機各自新增不會互相蓋掉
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
  } else if (bodyKey(key)) {
    state.body = cleanBody({ ...state.body, [id.slice(BODY_DOC.length)]: o });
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

// d/active 的內容 → 進行中的訓練（沒有就是 null）
function activeIn(v) {
  try { return cleanActive(JSON.parse(v).active); } catch (e) { return null; }
}
// 進行中的訓練兩邊都變過。was：上次同步時的。回傳該留哪一個
function pickActive(mine, theirs, was) {
  if (!theirs || workoutEnded(theirs.id)) return mine; // 那邊沒有、或這台已經收掉那一次了
  if (!mine || (was && was.id === mine.id && theirs.id !== mine.id)) return theirs; // 那邊收掉了這台的這一次，又開始新的
  return keepBothActive(mine, theirs);
}
function settleActive(theirs, was) {
  const next = pickActive(state.active, theirs, was);
  if (next === state.active) return false;
  state.active = next;
  return true;
}

// 把沒登入時記的併進帳號（登出後又練了幾次再登入；沒有這一步的話，那幾次會留在沒登入的那一份，看不到）
function mergeGuest() {
  if (localStorage.getItem(STORE_KEY) == null) return false;
  let n;
  try {
    const g = loadState(STORE_KEY);
    n = mergeStore({ ...g, active: cleanActive(g.active) });
  } catch (e) { console.warn('merge guest', e); return false; } // 那份壞了：不影響帳號的同步
  if (saveState(true)) localStorage.removeItem(STORE_KEY); // 存不下就先留著，下次再併（同一筆不會重複）
  const what = [n.s && L(`${n.s} 次訓練`, `${n.s} workout${n.s > 1 ? 's' : ''}`), n.m && L(`${n.m} 筆飲食`, `${n.m} meal${n.m > 1 ? 's' : ''}`)].filter(Boolean);
  if (what.length) toast(L(`沒登入時記的 ${what.join('、')}，已加進你的帳號`, `Added to your account from when you were signed out: ${what.join(', ')}`));
  return true;
}

function removeLocal(key) {
  const id = key.slice(2);
  if (key[0] === 's') state.sessions = state.sessions.filter((x) => x.id !== id);
  else if (key[0] === 'm') state.diet.meals = state.diet.meals.filter((x) => x.id !== id);
  else if (bodyKey(key)) delete state.body[id.slice(BODY_DOC.length)];
}

// 一定要跟本機存的 state 是同一個分頁寫的、成對的：別的分頁剛存過（state 可能比較舊）就先不寫。
// 不成對的話，重新整理後會把「比較舊」當成「這台改過」，傳上去蓋掉別台的
function saveSynced() {
  if (localStorage.getItem(storeKey) !== storeRaw) return;
  try { localStorage.setItem(SYNC_KEY(space.uid), JSON.stringify(synced)); } catch (e) { /* 空間不足就下次全部重比 */ }
  // 同步到哪一刻：下次打開只問這之後有變動的。stamped 還沒成立就不記，下次照樣整包重讀
  try {
    localStorage.setItem(MARK_KEY(space.uid), JSON.stringify(
      stamped && Object.values(since).some(Boolean) ? { since, at: Date.now(), fullAt, tombs, tombsFrom } : {}));
  } catch (e) { /* 空間不足就下次整包重讀 */ }
}

// 伺服器寫入時間 → 毫秒（還沒寫進伺服器時是 null）
function uAt(d) {
  const u = d && d.u;
  if (u && typeof u.toMillis === 'function') return u.toMillis();
  return typeof u === 'number' && Number.isFinite(u) ? u : 0;
}

// 刪除名單：雲端那份套進本機（別的裝置刪掉的，這裡也要跟著刪）
function applyTombs(v) {
  let o;
  try { o = JSON.parse(v); } catch (e) { return false; }
  if (!o || typeof o !== 'object' || !o.ids || typeof o.ids !== 'object') return false;
  tombsFrom = Math.max(tombsFrom, typeof o.from === 'number' ? o.from : 0);
  let changed = false;
  for (const [key, ts] of Object.entries(o.ids)) {
    if (typeof ts !== 'number' || !/^[smd]\/.+/.test(key)) continue;
    tombs[key] = Math.max(tombs[key] || 0, ts);
    if (key in synced) { delete synced[key]; removeLocal(key); changed = true; }
  }
  return changed;
}

// 刪除名單寫回雲端的樣子（太舊的清掉，免得越長越大）
function tombDoc() {
  const cut = Date.now() - TOMB_KEEP;
  for (const [key, ts] of Object.entries(tombs)) if (ts < cut) delete tombs[key];
  tombsFrom = Math.max(tombsFrom, cut);
  return JSON.stringify({ ids: tombs, from: tombsFrom });
}

/* ---------- 收：雲端 → 本機 ---------- */
function listen() {
  const mine = space;
  for (const k of Object.keys(COLS)) {
    let first = true;
    const seen = new Map(); // 這個集合處理到哪：文件 id → 那時的內容
    const col = fb.collection(db, 'users', space.uid, COLS[k]);
    // 整包重讀問全部；平常只問 u 比上次新的那些（Firestore 只算真的傳回來的那幾份）
    // 問「比上次那一刻更新的」。剛好同一毫秒的那幾份已經拿到了，所以用 > 不用 >=：
    // 用 >= 的話，整包補 u 時最後一批（最多 400 份）會每次打開都重抓一遍。
    // 代價是兩台裝置剛好在同一毫秒各寫一筆時，可能漏掉其中一筆；由 FULL_EVERY 的整包重讀補回來。
    const src = full ? col : fb.query(col, fb.where('u', '>', new Date(since[k] || 0)));
    unsubs.push(fb.onSnapshot(src, { includeMetadataChanges: true }, (snap) => {
      // 只信伺服器來的資料：離線時的空快取不能拿來判斷「雲端被刪光了」
      if (space !== mine || snap.metadata.fromCache) return;
      let changed = false;
      const mineFirst = k === 'd' && first && newHere ? structuredClone(state) : null; // 沒登入時的樣子：等雲端的設定套進來後再併回去
      const local = localDocs();
      // 跟自己上次處理到的比，不用 snap.docChanges()：開兩個分頁、斷線後恢復時，變動會先夾在 fromCache 的
      // 那一次送來（上面跳過了），等伺服器確認的這一次 docChanges() 已經是空的，紀錄就漏掉了
      const items = [];
      const there = new Set();
      for (const d of snap.docs) {
        there.add(d.id);
        if (d.metadata.hasPendingWrites) continue; // 自己剛寫的
        const x = d.data(), sig = `${uAt(x)}|${x.v}`;
        if (seen.get(d.id) === sig) continue;
        seen.set(d.id, sig);
        items.push({ id: d.id, data: x });
      }
      // 只有整包重讀時，「不在清單裡」才代表雲端刪掉了。只抓有變動的（where u > since）時不能這樣判斷：
      // 改一筆剛傳上去的（例如練完點心情），寫入完成的那一瞬間它會先從查詢結果消失、馬上又回來；
      // 當成刪除的話，緊接著的上傳會把它從雲端真的刪掉。這時的刪除只看 data/del 那份名單
      if (full) for (const id of [...seen.keys()]) if (!there.has(id)) { seen.delete(id); items.push({ id, data: null }); }
      if (first && full) {
        // 整包重讀：上次同步時有、現在雲端沒有 → 別的裝置刪掉了
        // （平常只問有變動的，問不到「沒有了」這件事，改看 data/del 那份刪除名單）
        const remote = new Set(snap.docs.map((d) => `${k}/${d.id}`));
        for (const key of Object.keys(synced)) {
          if (key[0] === k && !remote.has(key)) { delete synced[key]; removeLocal(key); changed = true; }
        }
      }
      for (const ch of items) {
        const key = `${k}/${ch.id}`;
        if (!ch.data) { // 雲端刪掉了
          delete synced[key];
          removeLocal(key);
          changed = true;
          continue;
        }
        const data = ch.data;
        // 同步到哪一刻：看伺服器寫上去的時間，各裝置的時鐘不準也不影響
        since[k] = Math.max(since[k] || 0, uAt(data));
        const v = data.v;
        if (typeof v !== 'string') continue;
        if (key === DEL_KEY) { // 刪除名單，不是訓練或飲食資料
          synced[key] = v;
          if (applyTombs(v)) changed = true;
          continue;
        }
        // 本機離線時改過、雲端這筆沒變 → 留本機的，等一下上傳
        const localEdited = key in local && local[key] !== synced[key];
        const remoteSame = v === synced[key];
        const was = key === 'd/active' ? activeIn(synced[key]) : null;
        synced[key] = v;
        if (localEdited && remoteSame) continue;
        if (localEdited && !freshLocal && !mineFirst) {
          // 兩邊都改過：本機為準，飲食的體重 / 日子類型兩邊合併，等一下上傳
          if (key === 'd/active' && settleActive(activeIn(v), was)) changed = true;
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
      if (mineFirst) { mergeStore(mineFirst); newHere = false; changed = true; }
      if (k === 'd' && first && space.own && mergeGuest()) changed = true;
      // 已經有這一次的紀錄 = 在別台完成了
      if (state.active && state.sessions.some((s) => s.id === state.active.id)) { state.active = null; changed = true; }
      if (first) {
        first = false;
        firstSnaps += 1;
        if (firstSnaps === 3 && full) fullAt = Date.now();
        // 整包重讀完：把每份文件補上 u（只做一次），之後才能只抓有變動的
        if (firstSnaps === 3 && full && space.own && !stamped) needStamp = true;
        if (firstSnaps === 3 && space.own) {
          setupCloudReady(freshLocal && !Object.keys(synced).length);
        }
        if (firstSnaps === 3) hydratePhotos(); // 雲端連上了：補載入剛才找不到的照片
      }
      if (!changed || saveState(true)) saveSynced();
      if (changed) softRender();
      if (firstSnaps === 3) push();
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
// now：練完一次訓練就馬上送，不等（很多人按完成就把 App 關掉）
function changed(now = false) {
  if (!space) return;
  saveSynced(); // 跟剛存好的 state 成對
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, now === true ? 0 : 1200);
}
// 切走或關掉 App：還在等的馬上送
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && pushTimer) { clearTimeout(pushTimer); push(); }
});

/* 進行中的訓練：先看雲端現在是什麼，跟上次同步時一樣才寫。
 * 一般的寫入離線時會排隊，一連上線就直接蓋過去；別台可能已經開始新的訓練，會被清掉。
 * 沒網路時會失敗、不排隊，連上線收到雲端的資料後再送 */
const ACTIVE = 'd/active';
async function pushActive(v, mine) {
  const was = synced[ACTIVE];
  const look = (x) => JSON.stringify(activeIn(x));
  const theirs = await fb.runTransaction(db, async (t) => {
    const d = await t.get(ref(ACTIVE));
    const now = d.exists() ? d.data().v : undefined;
    if (look(now) !== look(was) && now !== v) return { v: now };
    t.set(ref(ACTIVE), { v, u: fb.serverTimestamp() });
    return null;
  });
  if (space !== mine) return;
  if (!theirs) { if (synced[ACTIVE] === was) synced[ACTIVE] = v; return; }
  // 別台改過：兩邊對一次，再送
  if (settleActive(activeIn(theirs.v), activeIn(was))) { saveState(true); softRender(); }
  synced[ACTIVE] = theirs.v;
  dirty = true;
}

async function push() {
  pushTimer = null;
  if (!space || firstSnaps < 3) return;
  if (pushing) { dirty = true; return; }
  const mine = space;
  // 雲端有進行中的訓練，這台沒有、也沒有在這台完成或放棄過：是這台的資料比較舊，不能拿去清掉別台正在練的
  const was = activeIn(synced[ACTIVE]);
  if (was && !workoutEnded(was.id) && (!state.active || state.active.id !== was.id)) {
    state.active = keepBothActive(state.active, was);
    saveState(true);
    softRender();
  }
  const local = localDocs();
  const writes = [];
  // 第一次改用「只抓有變動的」：每份文件都要補上 u，所以這一輪全部重寫一次
  for (const [key, v] of Object.entries(local)) if (key !== ACTIVE && (needStamp || synced[key] !== v)) writes.push([key, v]);
  const sendActive = needStamp || synced[ACTIVE] !== local[ACTIVE];
  const gone = Object.keys(synced).filter((key) => !(key in local) && (key[0] !== 'd' || bodyKey(key)));
  for (const key of gone) writes.push([key, null]);
  // 刪掉的另外記進名單：別的裝置只問「有變動的」，問不到「沒有了」
  if (gone.length) {
    const now = Date.now();
    for (const key of gone) tombs[key] = now;
  }
  if (gone.length || (needStamp && Object.keys(tombs).length)) writes.push([DEL_KEY, tombDoc()]);
  socialShare(); // 好友看的摘要跟著更新
  if (!writes.length && !sendActive) { setStatus(navigator.onLine ? 'synced' : 'offline'); return; }
  pushing = true;
  setStatus(navigator.onLine ? 'syncing' : 'offline');
  try {
    const active = sendActive ? pushActive(local[ACTIVE], mine) : null;
    if (active) active.catch(() => {}); // 下面再等它；先離線的話別跳出沒接住的錯誤
    for (let i = 0; i < writes.length; i += 400) {
      const batch = fb.writeBatch(db);
      const part = writes.slice(i, i + 400);
      for (const [key, v] of part) {
        // u：伺服器寫上去的時間，別的裝置靠它判斷哪些要抓
        if (v == null) batch.delete(ref(key)); else batch.set(ref(key), { v, u: fb.serverTimestamp() });
      }
      await batch.commit(); // 離線時會等到連上線
      if (space !== mine) return;
      for (const [key, v] of part) { if (v == null) delete synced[key]; else synced[key] = v; }
      saveSynced();
    }
    if (active) { await active; if (space !== mine) return; saveSynced(); }
    // 全部補完 u 了，下次打開就能只抓有變動的（中途失敗就維持整包重讀，下次再補）
    if (needStamp) { needStamp = false; stamped = true; saveSynced(); }
    setStatus('synced');
  } catch (e) {
    console.warn('sync push', e);
    setStatus(e.code === 'permission-denied' ? 'error' : 'offline');
    // 進行中的訓練失敗不會自己重送：網路不穩（不是完全斷線）時過幾秒再試
    if (space === mine && e.code !== 'permission-denied' && navigator.onLine && !pushTimer) pushTimer = setTimeout(push, 5000);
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
  // 上次同步到哪一刻。沒有、或離線超過刪除名單保留期 → 這次整包重讀，並把每份補上 u
  let mark = null;
  try { mark = JSON.parse(localStorage.getItem(MARK_KEY(uid))); } catch (e) { mark = null; }
  const at = mark && typeof mark.since === 'number' ? { s: mark.since, m: mark.since, d: mark.since } : (mark && mark.since) || {}; // 舊版三個集合共用一個數字
  const fresh = mark && Object.values(at).some((x) => x > 0) && Date.now() - mark.at < TOMB_KEEP;
  since = fresh ? { ...at } : {};
  fullAt = fresh && mark.fullAt > 0 ? mark.fullAt : 0; // 舊版沒有記 → 更新後整包重讀一次，補回以前漏收的
  tombs = fresh && mark.tombs && typeof mark.tombs === 'object' ? mark.tombs : {};
  tombsFrom = fresh && typeof mark.tombsFrom === 'number' ? mark.tombsFrom : 0;
  full = !fresh;
  stamped = !!fresh;
  needStamp = false;
  firstSnaps = 0;
  setStatus('loading', false);
  const key = `${STORE_KEY}.u.${uid}`;
  freshLocal = localStorage.getItem(key) == null && !(own && localStorage.getItem(STORE_KEY) != null);
  newHere = own && !freshLocal && !('d/main' in synced);
  switchStore(key, own);
  // 太久沒整包對過也重讀一次。另外，上次同步過、本機卻不見了的紀錄：可能是空間不足沒存到，不一定是使用者刪的。
  // 只抓有變動的話問不到它們，等一下上傳時會被當成刪除、連雲端一起刪掉，所以這次整包重讀補回來
  if (!full) {
    const local = localDocs();
    full = Date.now() - fullAt > FULL_EVERY || Object.keys(synced).some((k) => !(k in local) && (k[0] !== 'd' || bodyKey(k)));
  }
  listen();
  showViewing();
}

function closeSpace() {
  for (const u of unsubs) u();
  unsubs = [];
  space = null;
  synced = {};
  since = {}; full = true; stamped = false; needStamp = false; tombs = {}; tombsFrom = 0;
  setStatus('off', false);
  switchStore(STORE_KEY);
  showViewing();
}

async function onUser(u) {
  user = u;
  others = null;
  if (!u) { const had = !!soc; socialStop(); socCacheClear(); closeSpace(); if (had) socTell(); return; }
  const name = u.displayName || (u.email || '').split('@')[0] || L('我', 'Me');
  fb.setDoc(fb.doc(db, 'users', u.uid), { name, email: u.email || '', seen: Date.now() }, { merge: true }).catch(() => {});
  const want = localStorage.getItem(VIEW_KEY);
  openSpace(u.uid, true, name);
  welcomeSignedIn();
  if (typeof aiAccess === 'function') aiAccess();
  socialStart(u, name);
  // 管理者才讀得到使用者列表；其他人讀不到就算了
  try {
    const snap = await fb.getDocs(fb.collection(db, 'users'));
    others = snap.docs.map((d) => ({ uid: d.id, name: d.data().name || d.data().email || d.id }));
  } catch (e) { others = null; }
  if (want && want !== u.uid && others && others.some((o) => o.uid === want)) {
    openSpace(want, false, others.find((o) => o.uid === want).name);
  }
  refreshCard();
  if (others) render(); // 管理者：「我的」多一個看回饋的按鈕
}

/* ---------- 畫面 ---------- */
const STATUS_TEXT = {
  off: '', loading: L('連線中…', 'Connecting…'), synced: L('已同步 ✓', 'Synced ✓'), syncing: L('同步中…', 'Syncing…'),
  offline: L('離線中，連上網路後會自動同步', 'Offline. Syncs automatically once you\'re back online'), error: L('同步失敗：沒有權限', 'Sync failed: no permission'),
};

function setStatus(s, refresh = true) {
  status = s;
  const el = $('#cloud-status');
  if (el) { el.textContent = STATUS_TEXT[s]; el.dataset.s = s; }
  const sum = $('#cloud-sum');
  if (sum) sum.innerHTML = sumText();
  paintSide();
  if (refresh && s === 'error') refreshCard();
}

function refreshCard() {
  const card = $('#cloud-card');
  if (card) card.innerHTML = html();
  const sum = $('#cloud-sum');
  if (sum) sum.innerHTML = sumText();
  paintSide();
  // 帳號那一列：使用者沒自己開關過的話，沒登入就展開（看得到登入按鈕），登入了就收起來
  const fold = $('details[data-fold=acct]');
  if (fold && typeof foldOpen === 'function') fold.open = foldOpen('acct', !!fb && !user);
  const acct = $('#cloud-acct');
  if (acct) acct.innerHTML = acctHtml('out');
  const del = $('#cloud-acct-del');
  if (del) del.innerHTML = acctHtml('del');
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
  bar.innerHTML = `${L(`正在看`, `Viewing`)} <b>${esc(space.name)}</b> ${L(`的紀錄`, `'s records`)} <button type="button" class="link-btn small" data-action="cloud-view" data-v="${esc(user.uid)}">${L(`回到我的`, `Back to mine`)}</button>`;
  document.body.classList.add('viewing-other');
}

function html() {
  if (!FIREBASE_CONFIG) return L('<p class="small muted">雲端同步還沒設定，紀錄只存在這支手機。</p>', '<p class="small muted">Cloud sync isn\'t set up. Records are only on this phone.</p>');
  if (!fb) return L('<p class="small muted" data-loading>雲端同步載入中…</p>', '<p class="small muted" data-loading>Loading cloud sync…</p>');
  if (!user) {
    return `
      <p class="small muted" style="margin:0 0 16px">${L(`登入後紀錄會存到雲端，換手機、清瀏覽器都不會不見。這支手機上現有的紀錄會一起帶上去。`, `Sign in to save your records to the cloud, so they're safe if you change phones or clear the browser. Records already on this phone come along.`)}</p>
      <button type="button" class="btn btn-primary btn-block" data-action="cloud-google">${L(`用 Google 登入`, `Sign in with Google`)}</button>
      <button type="button" class="btn btn-block" data-action="cloud-email" style="margin-top:10px">${L(`用 Email 登入`, `Sign in with email`)}</button>
      ${isIos() && !isStandalone() ? L('<p class="small muted" style="margin:12px 0 0">想放到 iPhone 主畫面：先按分享 →「加入主畫面」，再從主畫面的圖示打開登入。在 Safari 登入不會帶過去，要再登入一次。</p>', '<p class="small muted" style="margin:12px 0 0">To add it to your iPhone home screen: tap Share → Add to Home Screen, then open it from the home screen icon and sign in there. Signing in on Safari doesn\'t carry over.</p>') : ''}
      ${navigator.standalone ? L('<p class="small muted" style="margin:12px 0 0">從主畫面開的 App 如果 Google 登入沒反應，改用 Email 登入。</p>', '<p class="small muted" style="margin:12px 0 0">If Google sign-in doesn\'t respond in the home screen app, use email instead.</p>') : ''}`;
  }
  const pick = others && others.length > 1 ? `
    <label class="setting">
      <span style="flex:1;font-weight:600">${L(`查看誰的紀錄`, `Whose records`)}</span>
      <select class="inp" id="cloud-view" style="width:auto">
        ${others.map((o) => `<option value="${esc(o.uid)}"${space && space.uid === o.uid ? ' selected' : ''}>${esc(o.uid === user.uid ? `${L(`${o.name}（我）`, `${o.name} (me)`)}` : o.name)}</option>`).join('')}
      </select>
    </label>` : '';
  return `
    <div class="setting" style="border:0;padding-top:0">
      <div style="flex:1;min-width:0">
        <b>${esc(user.displayName || user.email || L('已登入', 'Signed in'))}</b>
        ${user.displayName && user.email ? `<div class="small muted" style="overflow:hidden;text-overflow:ellipsis">${esc(user.email)}</div>` : ''}
      </div>
    </div>
    <p class="small cloud-status" id="cloud-status" data-s="${status}">${STATUS_TEXT[status]}</p>
    ${pick}`;
}

// 「我的」帳號那一列收起來時顯示的一句話
function sumText() {
  if (!FIREBASE_CONFIG) return L('紀錄只存在這支手機', 'Records are only on this phone');
  if (!fb) return L('載入中…', 'Loading…');
  if (!user) return L('還沒登入 · 登入後紀錄存到雲端', 'Not signed in · sign in to save to the cloud');
  return `${esc(user.displayName || user.email || L('已登入', 'Signed in'))} · ${STATUS_TEXT[status]}`;
}

// 電腦版左側選單最下面的帳號方塊（手機不顯示）
function sideHtml() {
  const name = user ? (user.displayName || user.email || L('已登入', 'Signed in')) : '';
  const st = !FIREBASE_CONFIG ? L('只存在這台裝置', 'Only on this device') : !fb ? L('載入中…', 'Loading…') : !user ? L('登入後紀錄存到雲端', 'Sign in to save to the cloud') : STATUS_TEXT[status];
  return `<span class="av" aria-hidden="true">${user ? esc([...name][0].toUpperCase()) : '?'}</span>
    <span class="tx"><b>${user ? esc(name) : L('還沒登入', 'Not signed in')}</b><small data-s="${user ? status : ''}">${st}</small></span>`;
}
function paintSide() {
  const el = $('#side-acct');
  if (el) el.innerHTML = sideHtml();
  const p = $('#dk-prof-id'); // 電腦版「我的」的焦點卡
  if (p) p.innerHTML = sideHtml();
}

// 「我的」最下面：登出、刪除帳號（常用的放上面，這些放最後）
const ROW_CHEV = '<span class="chev" aria-hidden="true">›</span>';
function acctHtml(part) {
  if (!fb || !user) return '';
  return part === 'del'
    ? `<button type="button" class="me-row danger" data-action="cloud-del"><span>${L(`刪除帳號…`, `Delete account…`)}</span>${ROW_CHEV}</button>`
    : `<button type="button" class="me-row" data-action="cloud-out"><span>${L(`登出`, `Sign out`)}</span>${ROW_CHEV}</button>`;
}

function openEmailForm() {
  openModal(`
    <h2>${L(`用 Email 登入`, `Sign in with email`)}</h2>
    <p class="small muted">${L(`第一次用就按「註冊」，之後用同一組登入。`, `First time? Tap Sign up. After that, sign in with the same details.`)}</p>
    <label class="small muted" for="ce-email">Email</label>
    <input class="inp" id="ce-email" type="email" autocomplete="email" inputmode="email">
    <label class="small muted" for="ce-pass" style="display:block;margin-top:10px">${L(`密碼（至少 6 個字）`, `Password (at least 6 characters)`)}</label>
    <input class="inp" id="ce-pass" type="password" autocomplete="current-password">
    <p class="small" id="ce-msg" style="color:var(--danger, #c0392b);min-height:1.2em"></p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="cloud-email-up">${L(`註冊`, `Sign up`)}</button>
      <button type="button" class="btn btn-primary" data-action="cloud-email-in" style="flex:2">${L(`登入`, `Sign in`)}</button>
    </div>
    <button type="button" class="link-btn small" data-action="cloud-email-reset" style="margin-top:10px">${L(`忘記密碼`, `Forgot password`)}</button>`);
}

const AUTH_ERR = {
  'auth/invalid-email': L('Email 格式不對', 'That email doesn\'t look right'),
  'auth/missing-password': L('請輸入密碼', 'Enter a password'),
  'auth/weak-password': L('密碼至少 6 個字', 'Password must be at least 6 characters'),
  'auth/email-already-in-use': L('這個 Email 註冊過了，直接按登入', 'This email is already registered. Tap Sign in'),
  'auth/invalid-credential': L('Email 或密碼不對', 'Wrong email or password'),
  'auth/wrong-password': L('Email 或密碼不對', 'Wrong email or password'),
  'auth/user-not-found': L('還沒註冊，先按註冊', 'Not registered yet. Tap Sign up first'),
  'auth/too-many-requests': L('試太多次了，等一下再試', 'Too many tries. Wait a moment and try again'),
  'auth/network-request-failed': L('沒有網路', 'No internet'),
  'auth/popup-blocked': L('登入視窗被擋住了，改用 Email 登入', 'The sign-in window was blocked. Use email instead'),
  'auth/account-exists-with-different-credential': L('這個 Email 用別的方式登入過', 'This email was used with a different sign-in method'),
  'auth/configuration-not-found': L('Firebase 的登入功能還沒開（Authentication → 開始使用）', 'Firebase sign-in isn\'t turned on (Authentication → Get started)'),
  'auth/operation-not-allowed': L('這個登入方式還沒在 Firebase 開啟', 'This sign-in method isn\'t enabled in Firebase'),
  'auth/unauthorized-domain': L('這個網址還沒加進 Firebase 的授權網域', 'This site isn\'t in Firebase\'s authorized domains'),
  'auth/user-mismatch': L('要用目前登入的這個帳號確認', 'Confirm with the account that\'s signed in now'),
  'auth/requires-recent-login': L('請登出再登入一次後再刪除', 'Sign out and back in, then delete again'),
};

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action^="cloud-"]');
  if (!el || !fb) return;
  const msg = (t) => { const m = $('#ce-msg'); if (m) m.textContent = t; else toast(t); };
  const err = (x) => msg(AUTH_ERR[x.code] || `${L(`登入失敗（${x.code || x.message}）`, `Sign-in failed (${x.code || x.message})`)}`);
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
      if (!email) { msg(L('先填 Email', 'Enter your email first')); return; }
      try { await fb.sendPasswordResetEmail(auth, email); msg(L('已寄出重設密碼的信', 'Password reset email sent')); } catch (x) { err(x); }
      break;
    }
    case 'cloud-out':
      if (!(await confirmDialog(L('登出？', 'Sign out?'), L('登出後這支手機回到未登入的狀態；雲端的紀錄還在，再登入就會回來。', 'This phone goes back to signed out. Your records stay in the cloud and come back when you sign in.'), L('登出', 'Sign out')))) return;
      localStorage.removeItem(VIEW_KEY);
      await fb.signOut(auth);
      toast(L('已登出', 'Signed out'));
      break;
    case 'cloud-view':
      setView(el.dataset.v);
      break;
    case 'cloud-del':
      openDeleteForm();
      break;
    case 'cloud-del-cancel':
      closeModal();
      break;
    case 'cloud-del-go': {
      if (!user || deleting) return;
      if ($('#cd-confirm').value.trim() !== L('刪除', 'DELETE')) { msg(L('請在上面輸入「刪除」', 'Type DELETE above')); return; }
      const passEl = $('#cd-pass');
      if (passEl && !passEl.value) { msg(L('請輸入密碼確認身分', 'Enter your password to confirm it\'s you')); return; }
      if (navigator.onLine === false) { msg(L('沒有網路，連上再試', 'No internet. Try again once you\'re online')); return; }
      el.disabled = true;
      msg(L('刪除中…請不要關掉 App', 'Deleting… please don\'t close the app'));
      try {
        await deleteAccount(passEl ? passEl.value : null);
        closeModal();
        toast(L('帳號和雲端資料已永久刪除', 'Account and cloud data permanently deleted'));
      } catch (x) {
        el.disabled = false;
        if (x.code === 'auth/popup-closed-by-user' || x.code === 'auth/cancelled-popup-request') { msg(L('已取消', 'Cancelled')); return; }
        if (x.say) { msg(x.say); return; }
        if (String(x.code || '').startsWith('auth/')) { err(x); return; }
        console.warn('delete account', x);
        msg(`${L(`刪除失敗（${x.code || x.message}），檢查網路後再試一次`, `Delete failed (${x.code || x.message}). Check your connection and try again`)}`);
      }
      break;
    }
  }
});

/* ---------- 刪除帳號（Google Play 規定：App 內要能刪帳號和資料） ----------
 * 網址帶 ?delete-account（delete-account.html 連過來）：登入後直接跳出刪除確認。 */
let deleting = false;
let wantDelete = false;
(() => {
  const q = new URLSearchParams(location.search);
  if (!q.has('delete-account')) return;
  wantDelete = true;
  q.delete('delete-account');
  history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}#me`);
})();
function checkDeleteLink() {
  if (!wantDelete || !fb) return;
  if (typeof setTab === 'function' && tab !== 'me') setTab('me');
  if (!user) { toast(L('先登入要刪除的帳號，登入後會跳出刪除確認', 'Sign in to the account you want to delete. You\'ll be asked to confirm after signing in')); return; }
  wantDelete = false;
  openDeleteForm();
}

function openDeleteForm() {
  if (!user) return;
  const ids = user.providerData.map((p) => p.providerId);
  const usePass = ids.includes('password') && !ids.includes('google.com');
  openModal(`
    <h2>${L(`刪除帳號`, `Delete account`)}</h2>
    <p class="small">${L(`會永久刪除`, `This permanently deletes `)} <b>${esc(user.email || user.displayName || L('這個帳號', 'this account'))}</b> ${L(`和它在雲端的所有資料，`, ` and all its cloud data. It `)}<b>${L(`無法復原`, `can't be undone`)}</b>：</p>
    <ul class="small muted" style="margin:0 0 10px;padding-left:20px">
      <li>${L(`訓練、飲食、體重、課表與設定`, `Workouts, food, weight, programs and settings`)}</li>
      <li>${L(`好友關係、好友碼、給好友看的摘要、便利貼與貼紙`, `Friends, friend code, the summary friends see, notes and stickers`)}</li>
      <li>${L(`以前上傳過的餐點照片`, `Meal photos uploaded by older versions`)}</li>
      <li>${L(`這支手機上這個帳號的紀錄與餐點照片`, `This account's records and meal photos on this phone`)}</li>
    </ul>
    <p class="small muted">${L(`想留一份紀錄，先取消並到「我的」→ 備份與資料 → 匯出備份。`, `Want to keep a copy? Cancel and go to Me → Backup & data → Export backup.`)}</p>
    ${usePass
    ? L('<label class="small muted" for="cd-pass">密碼（確認是你本人）</label><input class="inp" id="cd-pass" type="password" autocomplete="current-password">', '<label class="small muted" for="cd-pass">Password (to confirm it\'s you)</label><input class="inp" id="cd-pass" type="password" autocomplete="current-password">')
    : L('<p class="small muted">按下刪除後會請你再用 Google 登入一次，確認是你本人。</p>', '<p class="small muted">After you tap Delete, you\'ll sign in with Google again to confirm it\'s you.</p>')}
    <label class="small muted" for="cd-confirm" style="display:block;margin-top:10px">${L(`輸入「刪除」確認`, `Type DELETE to confirm`)}</label>
    <input class="inp" id="cd-confirm" autocomplete="off">
    <p class="small" id="ce-msg" style="color:var(--danger, #c0392b);min-height:1.2em"></p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="cloud-del-cancel">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-danger" data-action="cloud-del-go" style="flex:2">${L(`永久刪除`, `Delete forever`)}</button>
    </div>`);
}

// pass：Email 帳號的密碼；null = 用 Google 重新登入確認
async function deleteAccount(pass) {
  const u = user, uid = u.uid;
  // 1. 先確認身分（Firebase 要求最近登入過才能刪帳號）。確認完才動資料，免得資料刪了、帳號卻刪不掉
  if (pass != null) await fb.reauthenticateWithCredential(u, fb.EmailAuthProvider.credential(u.email, pass));
  else await fb.reauthenticateWithPopup(u, new fb.GoogleAuthProvider());
  deleting = true;
  try {
    // 2. 停止同步：刪的時候不能又被傳回去
    const local = loadState(`${STORE_KEY}.u.${uid}`);
    const pids = ((local && local.diet && local.diet.meals) || []).map((m) => m.pid).filter(Boolean);
    socialStop();
    socCacheClear();
    for (const s of unsubs) s();
    unsubs = [];
    clearTimeout(pushTimer);
    space = null;
    // 3. 雲端資料（都是 firestore.rules 本人就能刪的）
    const refs = [];
    const links = await online(fb.getDocs(fb.query(fb.collection(db, 'links'), fb.where('members', 'array-contains', uid))));
    for (const d of links.docs) {
      const other = (Array.isArray(d.data().members) ? d.data().members : []).find((m) => m !== uid);
      if (other) refs.push(fb.doc(db, 'stickers', `${uid}_${other}`), fb.doc(db, 'stickers', `${other}_${uid}`));
      refs.push(d.ref);
    }
    const ud = await online(fb.getDoc(fb.doc(db, 'users', uid)));
    const code = ud.exists() ? ud.data().fcode : '';
    if (/^[A-Z0-9]{8}$/.test(code || '')) {
      const cd = await online(fb.getDoc(fb.doc(db, 'codes', code)));
      if (cd.exists() && cd.data().uid === uid) refs.push(cd.ref);
    }
    refs.push(fb.doc(db, 'shared', uid));
    for (const col of [...Object.values(COLS), 'photos']) {
      const snap = await online(fb.getDocs(fb.collection(db, 'users', uid, col)));
      refs.push(...snap.docs.map((d) => d.ref));
    }
    refs.push(fb.doc(db, 'users', uid));
    for (let i = 0; i < refs.length; i += 400) {
      const batch = fb.writeBatch(db);
      for (const r of refs.slice(i, i + 400)) batch.delete(r);
      await online(batch.commit());
    }
    // 4. 這支手機上這個帳號的資料
    closeSpace();
    localStorage.removeItem(`${STORE_KEY}.u.${uid}`);
    localStorage.removeItem(SYNC_KEY(uid));
    localStorage.removeItem(MARK_KEY(uid));
    localStorage.removeItem(VIEW_KEY);
    for (const pid of pids) photoDelLocal(pid);
    // 5. 帳號本身
    try { await fb.deleteUser(u); } catch (x) {
      await fb.signOut(auth).catch(() => {});
      throw sayErr(L('雲端資料已刪除，但帳號本身沒刪掉：請重新登入再刪一次，或寄信到 isaaclab.dev@gmail.com', 'Your cloud data was deleted, but the account itself wasn\'t. Sign in again and delete once more, or email isaaclab.dev@gmail.com'));
    }
  } finally {
    deleting = false;
  }
}

function setView(uid) {
  if (!user) return;
  if (uid === user.uid) { localStorage.removeItem(VIEW_KEY); openSpace(user.uid, true, user.displayName || L('我', 'Me')); }
  else {
    const o = others && others.find((x) => x.uid === uid);
    if (!o) return;
    localStorage.setItem(VIEW_KEY, uid);
    openSpace(uid, false, o.name);
  }
  toast(space.own ? L('回到你自己的紀錄', 'Back to your own records') : `${L(`正在看 ${space.name} 的紀錄`, `Viewing ${space.name}'s records`)}`);
}

document.addEventListener('change', (e) => {
  if (e.target.id === 'cloud-view') setView(e.target.value);
});
window.addEventListener('online', () => { if (space) push(); });

/* ---------- 照片：餐點照片只存本機（diet.js 的 IndexedDB），不再上傳 ----------
 * 這裡只處理以前版本傳上 users/{uid}/photos/{pid} 的舊照片：讀得到、刪得掉。 */
const photoRef = (pid) => fb.doc(db, 'users', space.uid, 'photos', pid);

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
/* ---------- 好友 ----------
 * codes/{好友碼} = { uid, name }：知道碼才查得到，不能列出來
 * links/{a_b}   = { members:[a,b], from, ok, names:{uid:名字}, at }：一方送出、另一方接受才算
 * shared/{uid}  = { v: JSON 摘要 }：只有自己能寫，接受過的好友能讀
 * ---------------------------------------- */
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 個，沒有 0/O、1/I
let soc = null;       // { uid, code, nick, links, shared, denied }
let socUnsub = null, socShareTimer = null, socSharedV = null;

/* 好友頁秒開：上次看到的好友資料存在這支手機，打開 App 先拿來顯示，連上之後再換成最新的。
   登出就刪掉；換帳號不會用到別人的 */
const SOC_CACHE = 'fitapp.socCache', SOC_CACHE_V = 1;
let socCacheTimer = null;
function socCacheSave() {
  clearTimeout(socCacheTimer);
  socCacheTimer = setTimeout(() => {
    const me = soc;
    if (!me || me.cached || me.denied || !me.linksReady) return;
    const pick = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
    const c = { cv: SOC_CACHE_V, uid: me.uid, code: me.code, nick: me.nick, links: me.links, shared: pick(me.shared), toMe: me.toMe, out: me.out, mine: me.mine, stDenied: me.stDenied, bigDenied: me.bigDenied };
    let s = JSON.stringify(c);
    if (s.length > 1500000) { // 太大：飲食先不存
      c.shared = Object.fromEntries(Object.entries(c.shared).map(([k, v]) => [k, { ...v, diet: undefined }]));
      s = JSON.stringify(c);
    }
    try { localStorage.setItem(SOC_CACHE, s); } catch (e) { localStorage.removeItem(SOC_CACHE); }
  }, 600);
}
function socCacheLoad(uid) {
  try {
    const c = JSON.parse(localStorage.getItem(SOC_CACHE));
    if (!c || c.cv !== SOC_CACHE_V || typeof c.uid !== 'string' || (uid && c.uid !== uid) || !Array.isArray(c.links)) return null;
    return c;
  } catch (e) { return null; }
}
const socCacheClear = () => { clearTimeout(socCacheTimer); localStorage.removeItem(SOC_CACHE); };
// 連上之前先用的：只能看，不能改（cached = true）
function socFromCache(c, base = {}) {
  const o = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  return { ...base, uid: c.uid, code: typeof c.code === 'string' ? c.code : '', nick: okName(c.nick), links: c.links, shared: o(c.shared), toMe: o(c.toMe), out: o(c.out), mine: c.mine && typeof c.mine === 'object' ? { note: null, st: {}, ...c.mine } : { note: null, st: {} }, stDenied: !!c.stDenied, bigDenied: !!c.bigDenied };
}
let socReadyResolve;
const socReady = new Promise((r) => { socReadyResolve = r; });

const sayErr = (say) => Object.assign(new Error(say), { say });
// Firestore 離線時寫入會一直等：先擋掉，並設上限
const online = (p) => (navigator.onLine === false ? Promise.reject(sayErr(L('沒有網路，連上再試', 'No internet. Try again once you\'re online')))
  : Promise.race([p, new Promise((ok, no) => setTimeout(() => no(sayErr(L('連線太慢，等一下再試一次', 'The connection is slow. Try again in a moment'))), 12000))]));
const linkId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
const okName = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 20) : L('朋友', 'Friend'));
const socTell = () => { socCacheSave(); if (typeof socialChanged === 'function') socialChanged(); };

function socialStop() {
  if (socUnsub) socUnsub();
  if (soc) for (const stop of [...Object.values(soc.subs), ...Object.values(soc.stSubs)]) stop();
  socUnsub = null;
  clearTimeout(socShareTimer);
  soc = null; socSharedV = null;
}

async function socialStart(u, name) {
  const watching = !!(soc && soc.watching);
  socialStop();
  let me = { uid: u.uid, code: '', nick: okName(name), links: [], shared: {}, denied: false, subs: {}, retry: {}, timers: {}, watching, mine: { note: null, st: {} }, mineReady: false, out: {}, outReady: {}, toMe: {}, stSubs: {}, stRetry: {}, stDenied: false, bigDenied: false, userRead: false, linksReady: false };
  // 上次的資料先放進來（同一個帳號才用），下面連上之後一樣樣換成最新的
  const c = socCacheLoad(u.uid);
  if (c) me = socFromCache(c, me);
  soc = me;
  socReadyResolve();
  // 名字、好友碼、好友名單、自己的摘要：同時去拿，不要一個等一個
  fb.getDoc(fb.doc(db, 'users', u.uid)).then((d) => {
    if (soc !== me) return;
    const x = d.exists() ? d.data() : {};
    if (typeof x.nick === 'string' && x.nick.trim()) me.nick = okName(x.nick);
    me.code = /^[A-Z0-9]{8}$/.test(x.fcode || '') ? x.fcode : '';
  }).catch(() => {}).finally(() => {
    if (soc !== me) return;
    me.userRead = true;
    socTell();
    if (me.watching && !me.code) socialOpen(); // 好友頁開著、還沒有好友碼：現在可以產生了
  });
  const q = fb.query(fb.collection(db, 'links'), fb.where('members', 'array-contains', u.uid));
  // 自己剛按的接受要等伺服器確認才算數，不然馬上去讀對方的摘要會被規則擋下來
  socUnsub = fb.onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    if (soc !== me) return;
    me.links = snap.docs.map((d) => {
      const x = d.data();
      const other = (Array.isArray(x.members) ? x.members : []).find((m) => m !== me.uid);
      return { id: d.id, uid: String(other || ''), ok: x.ok === true && !d.metadata.hasPendingWrites, mine: x.from === me.uid, name: okName(x.names && x.names[other]) };
    }).filter((l) => l.uid).sort((a, b) => a.name.localeCompare(b.name));
    if (!snap.metadata.fromCache) me.linksReady = true;
    socialWatch();
    socTell();
    socialShare();
  }, (e) => {
    if (soc !== me) return;
    console.warn('social', e);
    if (e.code === 'permission-denied') { me.denied = true; socTell(); }
  });
  socialLoadMine(me);
}

// 自己的便利貼、送出的貼紙：存在自己的摘要裡，從那裡讀回來（換手機也還在）。
// 讀到之前不寫摘要，免得蓋掉。只讀一次（打開好友頁再讀），不要一邊聽一邊寫同一份
async function socialLoadMine(me, n = 0) {
  try {
    const d = await fb.getDocFromServer(fb.doc(db, 'shared', me.uid));
    if (soc !== me) return;
    let o = null;
    try { if (d.exists()) o = JSON.parse(d.data().v); } catch (e) { /* 壞掉的當沒有 */ }
    me.mine = cleanMine(o);
    me.mineReady = true;
    socSharedV = d.exists() ? sharedKey(d.data()) : null;
    socTell();
    socialShare();
  } catch (e) {
    if (soc !== me || e.code === 'permission-denied') return;
    setTimeout(() => socialLoadMine(me, n + 1), Math.min(60000, 3000 * 2 ** n)); // 沒網路：等一下再讀
  }
}

// 產生好友碼：第一次打開好友頁才做
async function newCode() {
  const me = soc;
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const code = [...bytes].map((b) => CODE_CHARS[b % 32]).join('');
  const old = me.code;
  await online(fb.setDoc(fb.doc(db, 'codes', code), { uid: me.uid, name: me.nick }));
  await online(fb.setDoc(fb.doc(db, 'users', me.uid), { fcode: code }, { merge: true }));
  if (old) await online(fb.deleteDoc(fb.doc(db, 'codes', old)));
  me.code = code;
  socTell();
}

let codeBusy = false;
async function socialOpen() {
  const me = soc;
  if (!me || me.denied) return;
  me.watching = true;
  if (me.cached) return; // 還沒連上：連上後 socialStart 會接著做
  if (me.mineReady) socialLoadMine(me).then(() => { if (typeof frNotifyRefresh === 'function') frNotifyRefresh(); }); // 可能在別的手機改過便利貼
  for (const k of Object.keys(me.subs)) if (!me.shared[k]) socialPoll(me, k, 2, 0); // 打開好友頁：還沒有資料的再問一次
  socialWatch();
  if (me.code || codeBusy || !me.userRead) return; // 還沒讀到原本的好友碼前不要產生新的
  codeBusy = true;
  try { await newCode(); } catch (e) {
    if (e.code === 'permission-denied') { me.denied = true; socTell(); } else console.warn('social code', e);
  } finally { codeBusy = false; }
}

async function socialRequest(code) {
  const me = soc;
  const d = await online(fb.getDocFromServer(fb.doc(db, 'codes', code)));
  if (!d.exists()) throw sayErr(L('找不到這個好友碼，檢查一下有沒有打錯', 'That friend code wasn\'t found. Check for typos'));
  const { uid, name } = d.data();
  if (uid === me.uid) throw sayErr(L('這是你自己的好友碼', 'That\'s your own friend code'));
  const id = linkId(me.uid, uid);
  const had = me.links.find((l) => l.id === id);
  if (had && had.ok) throw sayErr(`${L(`你和${had.name}已經是好友了`, `You and ${had.name} are already friends`)}`);
  if (had && had.mine) throw sayErr(`${L(`已經送出過了，等${had.name}接受`, `Already sent. Waiting for ${had.name} to accept`)}`);
  if (had) { await socialAccept(id); return { ok: true, name: had.name }; } // 對方先加我了：直接成為好友
  await online(fb.setDoc(fb.doc(db, 'links', id), {
    members: [me.uid, uid].sort((a, b) => (a < b ? -1 : 1)), from: me.uid, ok: false, names: { [me.uid]: me.nick, [uid]: okName(name) }, at: Date.now(),
  }));
  return { ok: false, name: okName(name) };
}

// 好友碼是誰（邀請連結用）
async function lookupCode(code) {
  const d = await online(fb.getDocFromServer(fb.doc(db, 'codes', code)));
  if (!d.exists()) return null;
  const { uid, name } = d.data();
  return { uid: String(uid), name: okName(name) };
}

async function socialAccept(id) {
  const me = soc;
  await online(fb.updateDoc(fb.doc(db, 'links', id), new fb.FieldPath('ok'), true, new fb.FieldPath('names', me.uid), me.nick));
}
async function socialRemove(id) {
  const me = soc, l = me.links.find((x) => x.id === id);
  await online(fb.deleteDoc(fb.doc(db, 'links', id)));
  // 彼此貼的貼紙也拿掉，等刪完才回去（「已移除」出現時雲端已經清乾淨）；拿不掉也沒關係，不是好友就讀不到
  // 最多等 5 秒：剛好斷網時不要卡住（刪除會在連上後自己完成）
  if (l) await Promise.race([Promise.allSettled([`${me.uid}_${l.uid}`, `${l.uid}_${me.uid}`].map((d) => fb.deleteDoc(fb.doc(db, 'stickers', d)))), new Promise((r) => setTimeout(r, 5000))]);
}

async function setNick(v) {
  const me = soc;
  const nick = okName(v);
  await online(fb.setDoc(fb.doc(db, 'users', me.uid), { nick }, { merge: true }));
  me.nick = nick;
  if (me.code) await online(fb.setDoc(fb.doc(db, 'codes', me.code), { uid: me.uid, name: nick }));
  for (const l of me.links) await online(fb.updateDoc(fb.doc(db, 'links', l.id), new fb.FieldPath('names', me.uid), nick));
}

// 有好友才把自己的摘要放上去；等三個集合都同步完，免得新手機拿空的蓋掉。看別人的紀錄時不動
// force：按了貼紙、便利貼，要馬上寫，失敗要讓人知道
async function socialPublish(force = false) {
  const me = soc;
  const friends = me ? me.links.filter((l) => l.ok).map((l) => l.uid) : [];
  if (!me || me.denied || !me.mineReady || !space || !space.own || space.uid !== me.uid || firstSnaps < 3 || !friends.length) {
    if (force) throw sayErr(L('還在同步，等一下再試一次', 'Still syncing. Try again in a moment'));
    return;
  }
  // 完整版（每一組、進步、飲食）要新規則；被擋的話改放精簡版，這次開著 App 期間都用精簡版
  const write = async (big) => {
    // ph：餐點照片只存本機，不分享給好友
    const doc = big ? { v: JSON.stringify(fullSummary(me.mine)), ph: false } : { v: JSON.stringify({ ...sharedSummary(), ...mineOut(me.mine) }) };
    const key = sharedKey(doc);
    if (key === socSharedV) return;
    const p = fb.setDoc(fb.doc(db, 'shared', me.uid), doc);
    await (force ? online(p) : p);
    if (soc === me) socSharedV = key;
  };
  try {
    await write(!me.bigDenied);
  } catch (e) {
    if (e.code === 'permission-denied' && !me.bigDenied && soc === me) {
      me.bigDenied = true;
      socTell();
      return socialPublish(force);
    }
    if (force) throw e;
    console.warn('social share', e);
  }
}
const sharedKey = (d) => `${d.v}|${d.ph === true}`;
function socialShare() {
  clearTimeout(socShareTimer);
  socShareTimer = setTimeout(() => socialPublish(), 800);
}
// 改自己的便利貼 / 貼紙：先改，寫不上去就改回來
async function socialMine(fn) {
  const me = soc, old = me.mine;
  me.mine = fn(old);
  try { await socialPublish(true); } catch (e) { if (soc === me) me.mine = old; throw e; } finally { socTell(); }
}
const setNote = (t) => socialMine((m) => ({ ...m, note: t ? { t: t.slice(0, FR_NOTE_MAX), at: Date.now() } : null }));
const setPk = (pk) => socialMine((m) => ({ ...m, pk: cleanPk(pk) }));
// 分享飲食 / 照片：只有完整版放得下，規則還沒更新就不能開
async function setShare(f) {
  if (soc.bigDenied) throw sayErr(L('資料庫規則還沒更新，更新後才能分享飲食', 'The database rules need updating before you can share food'));
  await socialMine((m) => ({ ...m, ...f }));
  if (soc.bigDenied) { soc.mine = { ...soc.mine, sd: false, sp: false }; throw sayErr(L('資料庫規則還沒更新，更新後才能分享飲食', 'The database rules need updating before you can share food')); }
}
// 好友的餐點照片（對方有打開分享照片才讀得到）
async function friendPhoto(uid, pid) {
  await socReady; // 剛打開、還沒連上：等連上再拿
  if (!soc || !PID_RE.test(pid) || !/^[\w-]{1,128}$/.test(uid)) return null;
  try {
    const d = await fb.getDoc(fb.doc(db, 'users', uid, 'photos', pid));
    const v = d.exists() ? d.data().v : null;
    return typeof v === 'string' && PHOTO_RE.test(v) ? v : null;
  } catch (e) { return null; }
}

/* 貼紙：A 貼給 B 的放在 stickers/{A}_{B}，只有 A 和 B 讀得到（其他好友看不到） */
const stDoc = (from, to) => fb.doc(db, 'stickers', `${from}_${to}`);
const parseSt = (d) => { try { return d.exists() ? cleanStickers(JSON.parse(d.data().v)) : []; } catch (e) { return []; } };
async function giveSticker(uid, k, s) {
  const me = soc;
  if (me.stDenied) throw sayErr(L('貼紙要先更新資料庫規則', 'Stickers need the updated database rules'));
  if (!me.outReady[uid]) throw sayErr(L('還在載入，等一下再試一次', 'Still loading. Try again in a moment'));
  const old = me.out[uid] || [];
  const list = cleanStickers([...(s ? [{ k, s, at: Date.now() }] : []), ...old.filter((x) => x.k !== k)]);
  await online(fb.setDoc(stDoc(me.uid, uid), { v: JSON.stringify(list) }));
  if (soc === me) { me.out[uid] = list; socTell(); }
}
// 我貼給他的：讀一次（自己寫的不要一邊聽一邊寫）。舊版存在摘要裡的搬過來
async function loadOut(me, k, n = 0) {
  try {
    const d = await fb.getDocFromServer(stDoc(me.uid, k));
    if (soc !== me) return;
    me.out[k] = parseSt(d);
    me.outReady[k] = true;
    const old = d.exists() ? [] : cleanStickers(me.mine.st[k]);
    if (old.length) { me.out[k] = old; fb.setDoc(stDoc(me.uid, k), { v: JSON.stringify(old) }).catch(() => {}); }
    socTell();
  } catch (e) {
    if (soc !== me) return;
    if (e.code === 'permission-denied') { me.stDenied = true; socTell(); return; } // 規則還沒更新
    if (n < 4) setTimeout(() => loadOut(me, k, n + 1), 3000 * 2 ** n);
  }
}
function stickerWatch(me, want) {
  for (const [k, stop] of Object.entries(me.stSubs)) if (!want.has(k)) { stop(); delete me.stSubs[k]; delete me.toMe[k]; delete me.out[k]; delete me.outReady[k]; }
  for (const k of want) {
    if (me.stSubs[k] || me.stDenied) continue;
    if (!me.outReady[k]) loadOut(me, k);
    // 他貼給我的：即時
    me.stSubs[k] = fb.onSnapshot(stDoc(k, me.uid), (d) => {
      if (soc !== me || !me.stSubs[k]) return;
      if (!d.exists() && d.metadata.fromCache) return;
      me.toMe[k] = parseSt(d);
      socTell();
    }, () => {
      if (soc !== me) return;
      delete me.stSubs[k];
      if ((me.stRetry[k] = (me.stRetry[k] || 0) + 1) <= 3) setTimeout(() => { if (soc === me) socialWatch(); }, 2000 * me.stRetry[k]);
    });
  }
}

// 好友的摘要：即時更新（對方剛接受、剛練完、貼了貼紙都會自己出現）
function socialWatch() {
  const me = soc;
  if (!me || me.cached) return;
  const want = new Set(me.links.filter((l) => l.ok).map((l) => l.uid));
  stickerWatch(me, want);
  // 手機裡存的、已經不是好友的：拿掉
  if (me.linksReady) for (const o of [me.shared, me.toMe, me.out]) for (const k of Object.keys(o)) if (!want.has(k)) delete o[k];
  for (const [k, stop] of Object.entries(me.subs)) if (!want.has(k)) { stop(); delete me.subs[k]; delete me.shared[k]; clearTimeout(me.timers[k]); }
  for (const k of want) {
    if (me.subs[k]) continue;
    socialPoll(me, k);
    me.subs[k] = fb.onSnapshot(fb.doc(db, 'shared', k), (d) => {
      if (soc !== me || !me.subs[k]) return;
      if (!d.exists() && d.metadata.fromCache) return; // 還沒連上，不是真的沒有
      me.shared[k] = parseShared(d, me);
      socTell();
    }, () => { // 被移除好友時會讀不到：拿掉，之後重新加會再訂閱
      if (soc !== me) return;
      delete me.subs[k];
      if (me.shared[k] === undefined) { me.shared[k] = null; socTell(); }
      if ((me.retry[k] = (me.retry[k] || 0) + 1) <= 3) setTimeout(() => { if (soc === me) socialWatch(); }, 2000 * me.retry[k]);
    });
  }
}

const parseShared = (d, me) => {
  try { return d.exists() ? cleanShared(JSON.parse(d.data().v)) : null; } catch (e) { return null; } // 壞掉的當沒有
};
// 剛成為好友時，對方的摘要有時候放上去了這邊也收不到：還沒有的話，過一陣子直接去伺服器拿一次
function socialPoll(me, k, n = 0, wait = [3000, 10000, 30000][n]) {
  clearTimeout(me.timers[k]);
  me.timers[k] = setTimeout(async () => {
    if (soc !== me || !me.subs[k] || me.shared[k]) return;
    try {
      const d = await fb.getDocFromServer(fb.doc(db, 'shared', k));
      if (soc !== me || !me.subs[k] || me.shared[k]) return;
      const v = parseShared(d, me);
      if (v || me.shared[k] === undefined) { me.shared[k] = v; socTell(); }
      if (v) return;
    } catch (e) { /* 下一次再試 */ }
    if (n < 2) socialPoll(me, k, n + 1);
  }, wait);
}

const social = {
  get: () => soc, open: socialOpen, photo: friendPhoto,
  // 要寫資料的：還在用手機裡存的資料（還沒連上）時先不做
  ...Object.fromEntries(Object.entries({ newCode, request: socialRequest, accept: socialAccept, remove: socialRemove, setNick, setNote, setPk, setShare, lookup: lookupCode, sticker: giveSticker })
    .map(([k, fn]) => [k, (...a) => (soc && soc.cached ? Promise.reject(sayErr(L('還在連線，等一下再試一次', 'Still connecting. Try again in a moment'))) : fn(...a))])),
};
/* ---------- 意見回饋 ----------
 * 存在 feedback/{自動 id}：任何人都能新增（沒登入也可以，登不進去的人最需要回饋），只有管理者讀得到、刪得掉。
 * 不存帳號：只有內容、版本、裝置和使用者自己填的聯絡方式，刪帳號時不用另外清。 */
const FB_KINDS = [['bug', L('遇到問題', 'Something\'s wrong')], ['idea', L('想要的功能', 'Feature idea')], ['other', L('其他', 'Other')]];
const FB_TEXT_MAX = 1000;
let fbLastSent = 0;
let fbList = null; // 管理者看的回饋

function openFeedback() {
  openModal(`
    <h2>${L(`意見回饋`, `Feedback`)}</h2>
    <p class="small muted" style="margin-top:0">${L(`遇到問題、想要什麼功能，都可以跟我們說。`, `Tell us about problems or features you'd like.`)}</p>
    <div class="fb-kinds" role="radiogroup" aria-label="${L(`類型`, `Type`)}">
      ${FB_KINDS.map(([k, t], i) => `<button type="button" class="fs-opt fb-kind${i ? '' : ' active'}" role="radio" aria-checked="${!i}" data-action="cloud-fb-kind" data-v="${k}">${t}</button>`).join('')}
    </div>
    <label class="small muted" for="fb-text">${L(`想說的話`, `Your message`)}</label>
    <textarea class="inp" id="fb-text" rows="5" maxlength="${FB_TEXT_MAX}" placeholder="${L(`例如：按 AI 估算之後一直轉圈圈`, `e.g. the AI estimate keeps spinning`)}"></textarea>
    <label class="small muted" for="fb-contact" style="display:block;margin-top:10px">${L(`聯絡方式（選填，想收到回覆再填）`, `Contact (optional, if you'd like a reply)`)}</label>
    <input class="inp" id="fb-contact" maxlength="100" placeholder="${L(`Email 或 IG`, `Email or Instagram`)}" autocomplete="off">
    <p class="small muted" style="margin:10px 0 0">${L(`會一起送出：App 版本、手機和瀏覽器的型號，方便查問題。不會送出你的帳號和紀錄。`, `We also send the app version and your phone and browser model to help find problems. Never your account or records.`)}</p>
    <p class="small" id="fb-msg" style="color:var(--danger, #c0392b);min-height:1.2em"></p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-action="close-modal">${L(`取消`, `Cancel`)}</button>
      <button type="button" class="btn btn-primary" data-action="cloud-fb-send" style="flex:2">${L(`送出`, `Send`)}</button>
    </div>`);
  setTimeout(() => { const t = $('#fb-text'); if (t) t.focus(); }, 50);
}

async function sendFeedback(btn) {
  const text = ($('#fb-text').value || '').trim().slice(0, FB_TEXT_MAX);
  const say = (t) => { $('#fb-msg').textContent = t; };
  if (!text) { say(L('寫一點內容再送出', 'Write something first')); return; }
  if (Date.now() - fbLastSent < 30e3) { say(L('剛送出過，等一下再送', 'Just sent one. Wait a moment before sending again')); return; }
  const picked = $('.fb-kind.active');
  const doc = {
    t: text,
    k: picked ? picked.dataset.v : 'other',
    c: ($('#fb-contact').value || '').trim().slice(0, 100),
    v: String(typeof BUILD === 'string' ? BUILD : '').slice(0, 20),
    ua: navigator.userAgent.slice(0, 300),
    at: fb.serverTimestamp(),
  };
  btn.disabled = true;
  btn.textContent = L('送出中…', 'Sending…');
  const sent = fb.addDoc(fb.collection(db, 'feedback'), doc);
  // 沒網路時會排隊，連上網自動送出：不用一直等
  const res = await Promise.race([sent.then(() => 'sent', (e) => e), new Promise((r) => setTimeout(() => r('queued'), 6000))]);
  if (res !== 'sent' && res !== 'queued') {
    console.warn('feedback', res);
    btn.disabled = false;
    btn.textContent = L('送出', 'Send');
    say(L('送不出去，等一下再試，或寄信到 isaaclab.dev@gmail.com', 'Couldn\'t send. Try again later, or email isaaclab.dev@gmail.com'));
    return;
  }
  fbLastSent = Date.now();
  closeModal();
  toast(res === 'sent' ? L('收到了，謝謝你的回饋！', 'Got it. Thanks for the feedback!') : L('現在沒網路，連上網後會自動送出', 'You\'re offline. It\'ll send once you\'re back online'));
}

async function openFeedbackList() {
  openModal(L('<h2>大家的回饋</h2><p class="small muted">載入中…</p>', '<h2>Feedback from everyone</h2><p class="small muted">Loading…</p>'));
  try {
    const snap = await fb.getDocs(fb.query(fb.collection(db, 'feedback'), fb.orderBy('at', 'desc'), fb.limit(100)));
    fbList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.warn('feedback list', e);
    openModal(L('<h2>大家的回饋</h2><p class="small muted">讀不到（要用管理者帳號登入，而且規則要發布）。</p><button type="button" class="btn btn-block" data-action="close-modal">關閉</button>', '<h2>Feedback from everyone</h2><p class="small muted">Can\'t read it (sign in as the admin, and the rules must be published).</p><button type="button" class="btn btn-block" data-action="close-modal">Close</button>'));
    return;
  }
  showFeedbackList();
}

function showFeedbackList() {
  const kind = Object.fromEntries(FB_KINDS);
  const when = (x) => { const ms = uAt({ u: x.at }); return ms ? new Date(ms).toLocaleString(EN ? 'en' : 'zh-TW', { hour12: false }) : ''; };
  const device = (ua) => (/iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : L('其他', 'Other'))
    + (/CriOS|Chrome/.test(ua) ? ' · Chrome' : /Safari/.test(ua) ? ' · Safari' : /Firefox/.test(ua) ? ' · Firefox' : '');
  openModal(`
    <h2>${L(`大家的回饋（${fbList.length}）`, `Feedback from everyone (${fbList.length})`)}</h2>
    ${fbList.length ? '' : L('<p class="small muted">還沒有人回饋。</p>', '<p class="small muted">No feedback yet.</p>')}
    <div class="fb-list">
      ${fbList.map((x) => `<div class="card fb-item">
        <div class="small muted">${esc(kind[x.k] || L('其他', 'Other'))} · ${esc(when(x))} · ${esc(device(String(x.ua || '')))}</div>
        <p class="fb-body">${esc(String(x.t || ''))}</p>
        ${x.c ? `<div class="small">${L(`聯絡：${esc(String(x.c))}`, `Contact: ${esc(String(x.c))}`)}</div>` : ''}
        <button type="button" class="link-btn small" data-action="cloud-fb-del" data-v="${esc(x.id)}" style="color:var(--danger, #c0392b)">${L(`刪除`, `Delete`)}</button>
      </div>`).join('')}
    </div>
    <button type="button" class="btn btn-block" data-action="close-modal" style="margin-top:8px">${L(`關閉`, `Close`)}</button>`);
}

let fbWait = null;
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action^="cloud-fb"]');
  if (!el) return;
  e.preventDefault();
  if (!fb || !db) {
    // 還在載入（網路慢）：先說載入中，載好自動接著做；真的載不到才請對方寄信
    const dead = () => toast(L('連不上伺服器，請寄信到 isaaclab.dev@gmail.com', 'Can\'t reach the server. Please email isaaclab.dev@gmail.com'));
    if (sdkFailed || !FIREBASE_CONFIG) { dead(); return; }
    if (fbWait) return; // 已經在等了，連按不重複
    toast(L('載入中，請稍等…', 'Loading, one moment…'));
    const t0 = Date.now();
    fbWait = setInterval(() => {
      const ready = fb && db;
      if (!ready && !sdkFailed && Date.now() - t0 < 30000) return;
      clearInterval(fbWait); fbWait = null;
      if (ready) el.isConnected ? el.click() : (el.dataset.action === 'cloud-fb' && openFeedback()); else dead();
    }, 200);
    return;
  }
  switch (el.dataset.action) {
    case 'cloud-fb': openFeedback(); break;
    case 'cloud-fb-kind':
      for (const b of $$('.fb-kind')) { b.classList.toggle('active', b === el); b.setAttribute('aria-checked', String(b === el)); }
      break;
    case 'cloud-fb-send': sendFeedback(el); break;
    case 'cloud-fb-list': openFeedbackList(); break;
    case 'cloud-fb-del':
      if (!confirm(L('刪除這則回饋？刪了就找不回來。', 'Delete this feedback? It can\'t be recovered.'))) return;
      try {
        await fb.deleteDoc(fb.doc(db, 'feedback', el.dataset.v));
        fbList = fbList.filter((x) => x.id !== el.dataset.v);
        showFeedbackList();
      } catch (x) { toast(L('刪不掉，等一下再試', 'Couldn\'t delete. Try again later')); }
      break;
  }
});

window.cloud = { social, html, acctHtml, sumText, changed, signedIn: () => !!user, signedOut: () => !!fb && !user, uid: () => (user ? user.uid : ''), isAdmin: () => !!others, idToken, getPhoto, delPhoto, setRest, getRestLog };

/* ---------- 啟動 ---------- */
// 上次登入過：好友資料先用這支手機存的，不用等 Firebase 載入、登入、連線
if (FIREBASE_CONFIG && !soc) {
  const c = socCacheLoad();
  if (c) { soc = { ...socFromCache(c), cached: true, links: c.links, subs: {}, stSubs: {}, timers: {}, retry: {}, stRetry: {}, outReady: {}, mineReady: false, denied: false }; socTell(); }
}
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
    // 本機快取存進 IndexedDB：同一次連線斷掉再接上（切分頁、短暫沒網路）就不用重新抓一次
    try {
      db = f.initializeFirestore(fbApp, {
        localCache: f.persistentLocalCache({ tabManager: f.persistentMultipleTabManager() }),
      });
    } catch (e) {
      db = f.getFirestore(fbApp); // 瀏覽器不支援（例如無痕模式）就用記憶體快取
    }
    if (window.FIREBASE_EMULATOR) {
      const [h, p] = window.FIREBASE_EMULATOR.firestore.split(':');
      f.connectFirestoreEmulator(db, h, +p);
    }
    refreshCard();
    a.onAuthStateChanged(auth, (u) => { onUser(u).catch((x) => console.warn('sync user', x)); refreshCard(); checkDeleteLink(); });
  } catch (e) {
    console.warn('cloud load', e);
    sdkFailed = true;
    const card = $('#cloud-card');
    if (card) card.innerHTML = L('<p class="small muted">雲端同步載入失敗（可能沒網路），紀錄先存在這支手機，連上網重開就會同步。</p>', '<p class="small muted">Cloud sync didn\'t load (maybe no internet). Records are saved on this phone and will sync when you reopen online.</p>');
  }
})();
})();
