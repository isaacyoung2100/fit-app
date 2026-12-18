# 核心、訓練與 PWA（`index.html`、`app.js`、`program.js`、`sw.js`、`build.py`）

## 職責
負責 App 主狀態管理、課表輪替與即時重訓計時（含遞減組、超級組、組間休息推播、補記與其他運動）、統計圖表與肌群細分分析、課表編輯器與封存／AI 匯入、多主題與字體設定、JSON 備份匯出匯入、「我的」頁面（常用的在上、登出／清除／刪除帳號在最下面）與合規頁面入口，以及單檔打包與離線快取。不負責飲食紀錄細節（由 `diet.js` 處理）、好友系統 UI（由 `social.js` 處理）與 Firestore 連線實作（由 `cloud.js` 處理）。

## 對外介面
本模組直接操作全域變數與函式供 `diet.js`、`social.js`、`cloud.js` 呼叫：
- `state`、`saveState()`、`render()`、`setTab(next)`、`openModal(html)`、`closeModal()`、`confirmDialog(...)`、`toast(...)`、`esc(...)`、`$(sel)`
- `prog()`、`exById(id)`、`exUnit(id)`、`dietOn()`、`perWeek()`、`sessionSetCount(s)`、`sessionVolume(s, unit)`、`periodPrs(sessions, from)`
- `AI_URL`（定義於 `diet.js`，本模組在 `/rest/check`、`/rest`、`/program` 共用）、`VAPID_PUBLIC`、`pushPossible()`、`swReg()`、`b64uBytes()`

## 依賴
- 依賴：`program.js`（`DEFAULT_PROGRAM`）、`diet.js`（`cleanDiet`、`renderDiet`、`overviewHtml`、`dayTypeFor`、`typeStyle`、`typeName`）、`social.js`（`renderFriends`、`friendSettingsHtml`、`checkInvite`、`updateFrDot`、`openTrainShare`）、`window.cloud`（`cloud.js` 提供，可能尚未載入或未登入）。
- 被依賴：`diet.js`、`social.js`、`cloud.js` 均在執行期呼叫本模組的全域工具與 `state`。

## 關鍵設計
- **嚴格的 `<script>` 載入順序**：`index.html` 依序載入 `i18n.js`（語言，其他檔都會用到 `L()`）→ `program.js` → `diet.js` → `body.js` → `social.js` → `desk.js` → `app.js` → `welcome.js` → `cloud.js`。`diet.js` 與 `social.js` 頂層只放常數與函式宣告，確保在 `app.js` 執行 `loadState()` 與 `setTab()` 時所有函式已就緒。
- **帳號隔離與無閃爍啟動**：未登入用 `gymlog.v1`，登入後改用 `gymlog.v1.u.<uid>`，並以 `gymlog.store` 記住上次開啟的儲存空間，讓重開 App 不需等 Firebase 回應就能立刻顯示畫面；主題（`fitapp.theme`）、字體（`fitapp.fs`）與主畫面圖示（`fitapp.icon` / `?icon=`）在 `index.html` `<head>` 內先套用，避免深色模式閃爍。
- **版本自動更新檢查**：`build.py` 在打包時把 `<meta name="fitapp-build" content="__BUILD__">` 替換為 UNIX 時間戳；`app.js` 的 `checkUpdate()` 於頁面切回前景與每 10 分鐘以 `cache: 'no-store'` 抓首頁比對，若版本不同且使用者沒有正在輸入或開啟對話框，即自動 reload（避免舊分頁把新版欄位覆寫遺失）。
- **Service Worker（`sw.js`）與 iOS 限制**：快取名稱 `gymlog-v6`，HTML 導航僅對 `/` 與 `/index.html` 採 `cache: 'no-cache'` network-first 並寫回 `./` 快取（離線時退回 `./`），避免 `/privacy.html`、`/delete-account.html` 等獨立靜態頁覆蓋主程式快取；固定版本（13.4.0）的 Firebase CDN 模組亦會快取。因 iOS 會暫停背景網頁，組間休息推播交由後端 `POST /rest` 計時發送，App 回到前景或取消休息時透過寫入 Firestore `users/{uid}.rest` 中止推播。
- **`build.py` 靜態頁輸出**：除了將 5 支核心 JS 與 `style.css` 內嵌進 `dist/index.html`，`STATIC` 清單亦一併複製 `privacy.html` 與 `delete-account.html` 等靜態合規頁面至 `dist/`，並由 `app.js` 的「我的 → 其他」與「帳號與資料」清單提供連結。

## 注意事項
- **單檔內嵌要求**：任何新增的 JS/CSS 檔案若沒在 `index.html` 與 `build.py` 的 `replacements` 同步加入，正式打包出的 `dist/index.html` 會缺少該檔案。
- **「我的」的版面**：只有「運動」和「外觀與語言」直接展開，其他都收成一列，點開才看到（`<details class="me-fold">`，`meFold()` 產生）。順序：帳號與同步（收起來時顯示 Email 和同步狀態 `cloud.sumText()`；沒登入時預設展開，看得到登入按鈕）→ 運動 → 外觀與語言（主題、字體、語言、圖示同一張卡）→ 飲食目標 → 好友設定 → 其他（飲食開關、回饋、備份、隱私、介紹頁）→ 帳號與資料（登出 → 清除所有紀錄 → 刪除帳號；登出、刪除帳號由 `cloud.acctHtml('out'|'del')` 產生，放在 `#cloud-acct`、`#cloud-acct-del`，登入狀態變了 `refreshCard()` 會一起更新）。使用者點開或收起記在 sessionStorage `fitapp.meopen`（關掉 App 再開就回到收起來）；測試在 `common.py` 把它設成 `all`，全部展開。
- **電腦網頁版的外觀**：`style.css` 的「電腦網頁版的外觀（≥900px）」一段，只在電腦寬度生效，手機和主畫面版完全不受影響。平的底色、白卡片細邊框淡陰影、圓角 16px；頁首不鋪色帶、平常跟著內容捲走，訓練中才固定在上面；左側選單有跟著主題換的 App 圖示，最下面是帳號方塊（`#side-acct`，由 `cloud.js` 的 `paintSide()` 跟著登入和同步狀態更新）；統計的切換鈕照字寬。電腦沒自己選字體大小時用「標準」（`fsDefault()`），手機仍是「大」。
  - **電腦版的設計規則**（`style.css` 的「電腦版的收斂」一段；新增畫面照這幾條做）：
    1. 每個主題只用一個強調色（簡約白焦糖、黑金實心金 `--gold-flat`、可愛粉紅）；按鈕實心單色，不用漸層、金屬光和光暈。
    2. 課表和日子類型的顏色只當「身分」：左邊一條色條、小圓點、淡色標籤。不整塊上色（「下一個」卡和飲食摘要在電腦上是白卡片）。
    3. 介面文字不放 emoji：用 `emo()`（desk.js）包起來，電腦寬度不輸出，手機一字不差。貼紙、心情、運動種類是內容，不算。
    4. 點得下去的東西滑鼠移上去要有回饋（邊框或底色變深一點），寫在 `@media (hover: hover)` 那段。
    5. 大字只給頁面標題和主要數字；區塊標題是小字、字距拉開、灰色。
  - **只在電腦版出現的區塊**用 `class="desk-only"`（手機 `display: none`，畫面不變）。目前有運動頁的「最近訓練」（最近 3 次，「全部紀錄」→ 統計的訓練紀錄，`go-hist`）。
  - 改電腦版的樣式後要確認手機沒變：把上一次提交 `git archive` 出來，兩邊用 390 寬和橫放 844 寬逐頁截圖比對，三個主題都要一樣（介紹頁在 844 寬本來就是電腦版版面）。
- **說明頁與介紹頁的返回**：`privacy.html`、`terms.html`、`delete-account.html` 共用同一段樣式與小程式（各自內嵌，改一頁要三頁一起改）：上方固定的返回列（從 App 點進來就 `history.back()`，直接打開就回 `./#me`）、中英文切換，電腦上（≥960px）左邊有目錄，只列正在看的語言。「我的」裡的連結在同一個視窗打開，英文模式直接跳到 `#en`。介紹頁（`#welcome`）對已經在用的人顯示「返回」（`wl-back`），按瀏覽器上一頁也會離開介紹頁。電腦版（≥800px）的介紹頁見 `docs/modules/welcome.md`。
- **雙語（`i18n.js`）**：畫面文字一律寫成 `L('中文', 'English')`，兩種語言放在一起。語言跟著瀏覽器（中文顯示中文，其他顯示英文），在「我的 → 外觀與語言」切換，存在 `localStorage` 的 `fitapp.lang`，切換後重新載入。
  - 存進紀錄的分類維持中文代號（肌群 `GROUPS`、細分部位、餐別 `MEALS`、`其他`），顯示時才翻：`groupName()`、`subName()`、`mealName()`。`<select>` 的 `value` 放中文代號、文字放翻譯。
  - `index.html` 寫死的文字用 `data-en`、`data-en-html`、`data-en-alt`、`data-en-aria`、`data-en-href`、`data-en-src`，`i18n.js` 載入時換掉。介紹頁的英文畫面是 `landing/*-en.webp`。
  - 不要在函式裡把變數取名叫 `L`、`EN`、`LANG`，會蓋掉全域的翻譯函式。
  - 呼叫後端（`/estimate`、`/program`、`/rest`、`/friend/seal`）都帶 `lang`；好友通知用收的人加密時的語言，換語言後會重新加密。
  - 測試：`tests/e2e/e2e_english.py` 用英文走過每個畫面，畫面上不能留中文。
- **全域命名衝突風險**：`i18n.js`、`program.js`、`diet.js`、`body.js`、`social.js`、`desk.js`、`app.js`、`welcome.js` 共享頂層作用域（僅 `cloud.js` 使用 IIFE），新增頂層變數或函式時需避免跨檔撞名。
- **靜態資源與 Hosting 設定**：`firebase.json` 對 `/`、`/index.html`、`/sw.js`、`/manifest.webmanifest` 設 `Cache-Control: no-cache`，切勿加入全域 `"**" -> "/index.html"` rewrite，以免影響靜態資源 404 與 `?icon=`/`?add=` 行為。
