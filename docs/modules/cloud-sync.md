# 雲端同步與安全規則（`cloud.js`、`firestore.rules`）

## 職責
以 IIFE 封裝並掛出 `window.cloud`，動態載入 Firebase 13.4.0 ESM SDK（Auth + Firestore），負責個人紀錄雙向同步（`users/{uid}/{sessions,meals,data}`）、管理者切換檢視其他帳號、帳號與全量雲端資料刪除（含 `?delete-account` 網頁入口）、舊版雲端照片讀取／清理（`photos`）、好友集合監聽（`codes`、`links`、`shared`、`stickers`）、好友頁本機快取秒開（`fitapp.socCache`），以及休息推播取消標記（`users/{uid}.rest` / `restLog`）。安全邊界由 `firestore.rules` 強制執行。

## 對外介面
透過 `window.cloud` 暴露給 `app.js`、`diet.js`、`social.js`：
- `social`（`get`、`open`、`photo`、`newCode`、`request`、`accept`、`remove`、`setNick`、`setNote`、`setPk`、`setShare`、`lookup`、`sticker`）
- `html()`、`changed()`、`signedIn()`、`idToken()`
- `getPhoto(pid)`、`delPhoto(pid)`（餐點照片已改為純本機存放，僅供讀取或刪除舊版曾上傳至 Firestore 的遺留照片）
- `setRest(id)`、`getRestLog()`

## 依賴
- 依賴：`app.js`（`state`、`saveState`、`render`、`openSpace` 切換 `storeKey`）、`diet.js`（`cleanDiet`、`photoIdb`、`PHOTO_RE`）、`social.js`（`sharedSummary`、`fullSummary`、`cleanShared`、`cleanMine`、`socialChanged`、`checkInvite`、`updateFrDot`）。
- 被依賴：`app.js`、`diet.js`、`social.js` 均透過 `window.cloud` 與雲端互動。

## 關鍵設計
- **單一 `{ v: JSON }` 字串文件與遠端清理**：每筆訓練、餐點與設定檔（`d/main`、`d/diet`、`d/active`、`d/acts`、`d/progs`，以及身體組成一天一份的 `d/body-YYYY-MM-DD`，避免兩台離線新增時整份互蓋）都序列化為 `{ v: string }`（規則限制 `< 500000` 字元），搭配 `gymlog.sync.<uid>` 紀錄上次同步版本來區分「本地刪除」與「遠端新增」，且所有遠端讀取進來都要經過本地的 `clean*` 函式驗證。
- **只抓有變動的（降低 Firestore 讀取量）**：每份文件除了 `v` 再存一個 `u`（`serverTimestamp()`，規則強制 `u == request.time`，不能自己填舊時間）。`gymlog.mark.<uid>` 記下「同步到哪一刻」（訓練、飲食、設定三個集合各記各的），下次打開改用 `where('u', '>', since)` 監聽，只有真的變動過的文件才會傳回來與計費。實測：雲端 125 份文件時，重新整理從 125 次讀取降到 **0 次**。
  - 用 `>` 而非 `>=`：剛好等於 `since` 的那幾份上次已經拿到了，用 `>=` 會讓整包補 `u` 時的最後一批（最多 400 份）每次打開都重抓。代價是兩台裝置剛好在同一毫秒各寫一筆時可能漏掉其中一筆，由下面的整包重讀補回來。
  - **刪除名單 `data/del`**：篩選過的查詢問不到「某份不見了」，所以刪掉誰另外記在 `{ ids: { 's/<id>': 刪掉的時間 }, from }`，保留 90 天（`TOMB_KEEP`）。
  - **整包重讀的時機**：第一次登入、沒有 `gymlog.mark.<uid>`、離線超過 90 天（刪除名單已清掉）、或距離上次整包重讀（`fullAt`，不是上次使用）超過 30 天（`FULL_EVERY`，保險用；這種只重讀，不重寫 `u`）。整包重讀完會把每份文件補寫一次 `u`（一次性），補完才記下刻度；中途失敗就維持整包重讀，下次再補。
  - **不用 `docChanges()`**：每次收到伺服器確認的快照，都跟自己上次處理到的內容（`seen`）比。開兩個分頁、斷線後恢復時，變動會先夾在 `fromCache` 的快照送來（我們跳過不處理），等伺服器確認的那次 `docChanges()` 已經是空的，紀錄就永遠漏掉（2026-12-18 查到，`e2e_sync_miss.py` 會重現）。
  - **從查詢結果消失不等於刪除**：只抓有變動的（`where u > since`）時，改一筆剛傳上去的資料，寫入完成的瞬間它會先從結果消失、馬上又回來。以前把這一下當成別台刪掉的，本機先拿掉，緊接著的上傳就把雲端那份真的刪了（2026-12-17 練完點心情，整筆訓練不見）。現在只有整包重讀時才看「不在清單裡」，平常的刪除一律以 `data/del` 名單為準。
  - **練完馬上上傳**：平常的改動等 1.2 秒一起送；完成訓練時 `changed(true)` 立刻送，切走或關掉 App 時還在等的也立刻送。
  - **本機快取存進 IndexedDB**：`initializeFirestore(..., persistentLocalCache({ tabManager: persistentMultipleTabManager() }))`。依 Firestore 計費規則，監聽中斷 30 分鐘內重新接上不會重算全部讀取；瀏覽器不支援（例如無痕模式）時退回 `getFirestore()` 的記憶體快取。
- **沒登入時記的不會弄丟，也不會蓋掉帳號**（`app.js` 的 `mergeStore()`，`e2e_sync_keep.py`）：
  - 登出後又練了幾次再登入：第一次收到雲端設定後，`mergeGuest()` 把 `gymlog.v1` 併進帳號，存成功才刪掉那一份。
  - 新手機先試練才登入舊帳號（`newHere`：`gymlog.sync.<uid>` 裡還沒有 `d/main`）：設定一律先用雲端的，再把沒登入時的併回來。以前是「兩邊都改過、本機為準」，會把帳號的課表、以前的課表、目標和手機上練到一半的訓練蓋掉。
  - 規則：訓練、飲食、其他運動照代號全部加；體重、身體組成、日子類型同一天以剛記的為準；課表、目標、單位用帳號的；沒登入時練過或改過的課表收進以前的課表。
- **進行中的訓練 `d/active` 不會被舊資料清掉**：
  - 完成或放棄時記進 `gymlog.ended`（另外存，不跟著 state）。雲端有進行中的訓練、這台沒有、也沒在這台收掉過，代表是這台比較舊，改成接回來，不上傳 `null`。
  - 用交易寫（`pushActive()`）：先讀雲端，跟上次同步時一樣才寫。一般寫入離線時會排隊，一連上線就蓋過去，來不及比對。每次上傳多一次讀取。
  - 兩台各自開始一次：後開始的繼續，先開始的有做完的組就存成紀錄（`keepBothActive()`）。已經有同代號的紀錄，代表在別台完成了，本機跟著收掉。
- **`gymlog.sync` 和 state 一定成對寫**：`saveSynced()` 發現本機的 state 是別的分頁寫的就不寫。以前背景凍結的分頁醒來存了一次舊的 state、同步紀錄卻是新的，再開的分頁會把「比較舊」當成「這台改過」，傳上去蓋掉別台的修改。
- **三個集合收到初始快照前不上傳**：`firstSnaps < 3` 時禁止 `push()`，若為全新裝置（`freshLocal === true`）則以雲端為準，防止新手機一登入就把雲端舊紀錄清空。
- **好友頁本機快取秒開（`fitapp.socCache`）**：開啟 App 時在 Firebase SDK 載入前就先從 `localStorage` 載入上次登入帳號的好友列表、摘要、貼紙與好友碼（標記 `cached: true`），讓列表瞬間呈現；直到連線完成才解除唯讀並以即時監聽覆蓋，登出時清除快取。
- **`firestore.rules` 隱私設計**：
  - `codes/{code}` 只允許 `get`（知道 8 碼才能查，不能 `list` 全部人）。
  - `links/{uidA_uidB}` 強制文件 ID 為字典序拼接，只允許接收方把 `ok` 改為 `true`。
  - `shared/{uid}` 允許最多 100,000 字元與 `ph` 布林旗標；目前 `cloud.js` 寫入時固定將 `ph` 設為 `false`（餐點照片只存本機、不分享給好友）。
  - `stickers/{fromUid}_{toUid}` 僅雙向本人（且收件人需仍為好友）可讀，僅發送方在好友關係有效時可寫。
- **帳號與資料刪除流程（`deleteAccount`）**：支援由「我的 → 點開最下方帳號與資料 → 刪除帳號…」或外部 `?delete-account` 連結觸發；先執行 Firebase Auth 最近登入驗證（Email 密碼或 Google 彈窗重新登入）確認權限，才依序刪除 `links`、雙向 `stickers`、`codes`、`shared`、`users/{uid}/{sessions,meals,data,photos}`、`users/{uid}`、該帳號的本機 `localStorage` 與 `IndexedDB` 照片，最後呼叫 `deleteUser(u)`，避免資料先被清空卻因憑證過期刪不掉帳號。

## 注意事項
- **模擬器測試接點**：`FIREBASE_CONFIG` 優先讀取 `window.FIREBASE_EMULATOR`（如注入），可供本機 Emulator E2E 測試使用。本 repo 未放 `emulators` 設定；驗證「只抓有變動的」時是在專案外另建 `firebase.json` 以 `firebase-tools@14` 啟動（新版 firebase-tools 需要 JDK 21 以上，本機為 JDK 17）。
- **舊版分頁會被規則擋下**：規則改為要求 `u == request.time` 之後，還沒重新整理的舊版分頁寫入會收到 `permission-denied`，重整載入新版即可（見 `__BUILD__` 自動重整機制）。
- **`firestore.rules` 需手動發布**：檔案頂端的 `__ADMIN_EMAIL__` 需替換為真實管理者 Google 信箱後貼進 Firebase Console 發布，本 repo 未設定自動部署 Firestore Rules。
- **避免並發改動遺失**：因資料包在整包 JSON 字串裡，若舊版分頁未自動重整就寫回雲端，可能覆寫新版欄位（見 `workout-and-core.md` 的 `__BUILD__` 機制）。
