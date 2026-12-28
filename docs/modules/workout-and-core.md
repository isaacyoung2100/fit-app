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
- **Service Worker（`sw.js`）與 iOS 限制**：快取名稱 `gymlog-v6`，HTML 導航僅對 `/` 與 `/index.html` 採 `cache: 'no-cache'` network-first 並寫回 `./` 快取（離線時退回 `./`），避免 `/privacy.html`、`/delete-account.html` 等獨立靜態頁覆蓋主程式快取；固定版本（13.4.0）的 Firebase CDN 模組亦會快取。自己網站上的圖（`.png`、`.webp`、`.svg`）先用存著的、同時在背景更新：Hosting 給的 `max-age` 只有一小時，不存的話離上次連線超過一小時、又沒訊號時，可愛主題的 Lulu、Mimi 會全部破圖。套用可愛主題時 `keepMascots()`（app.js）會先把四張圖抓一次，「我的」裡八張圖示縮圖在安裝時順便存。測試：`tests/e2e/e2e_offline_img.py`。因 iOS 會暫停背景網頁，組間休息推播交由後端 `POST /rest` 計時發送，App 回到前景或取消休息時透過寫入 Firestore `users/{uid}.rest` 中止推播。
- **`build.py` 靜態頁輸出**：除了將 5 支核心 JS 與 `style.css` 內嵌進 `dist/index.html`，`STATIC` 清單亦一併複製 `privacy.html` 與 `delete-account.html` 等靜態合規頁面至 `dist/`，並由 `app.js` 的「我的 → 其他」與「帳號與資料」清單提供連結。

## 注意事項
- **窄螢幕手機（360 寬，很多 Android）**：訓練中每一組那一排（`.set`）重量那格比次數寬（`1.3fr`／`1fr`），102.5 這種五個字的重量、字體選特大時才放得下；389px 以下再把組號、打勾縮小（`style.css` 休息計時那段後面的 `@media (max-width: 389px)`），休息計時和飲食頁的兩顆大按鈕也在那裡收窄。目標設定一排五格，四位數那兩格較寬。改這幾處要跑 `tests/e2e/e2e_narrow.py`（360／375／390 寬 × 大／特大字體）。
- **灰色小字的顏色（`--ink-3`）**：三個主題在卡片底色上的對比都要 4.5 以上（可愛主題 `#886b73`、電腦版簡約白 `#787068`）；可愛主題的文字連結用 `--accent-2`。調淡之前先算對比。
- **單檔內嵌要求**：任何新增的 JS/CSS 檔案若沒在 `index.html` 與 `build.py` 的 `replacements` 同步加入，正式打包出的 `dist/index.html` 會缺少該檔案。
- **「我的」的版面**：只有「運動」和「外觀與語言」直接展開，其他都收成一列，點開才看到（`<details class="me-fold">`，`meFold()` 產生）。順序：帳號與同步（收起來時顯示 Email 和同步狀態 `cloud.sumText()`；沒登入時預設展開，看得到登入按鈕）→ 運動 → 外觀與語言（主題、字體、語言、圖示同一張卡）→ 飲食目標 → 好友設定 → 其他（飲食開關、回饋、備份、隱私、介紹頁）→ 帳號與資料（登出 → 清除所有紀錄 → 刪除帳號；登出、刪除帳號由 `cloud.acctHtml('out'|'del')` 產生，放在 `#cloud-acct`、`#cloud-acct-del`，登入狀態變了 `refreshCard()` 會一起更新）。使用者點開或收起記在 sessionStorage `fitapp.meopen`（關掉 App 再開就回到收起來）；測試在 `common.py` 把它設成 `all`，全部展開。
- **電腦網頁版的外觀**：只在電腦寬度生效，手機和主畫面版完全不受影響。電腦沒自己選字體大小時用「標準」（`fsDefault()`），手機仍是「大」。
  - 版面和斷點見 `docs/modules/desktop.md`。電腦寬度（≥900px）：選單在最上面一條（深色，可愛主題淡粉，左邊有跟著主題換的 App 圖示、右邊是帳號），內容 1040px 置中。工作區是中性近白底、純白卡片、細線；統計的切換是底線式分頁；訓練中頁首固定在選單下面。
  - **飲食、運動**：換一套畫面（`desk.js` 的 `dietDeskHtml()`、`trainDeskHtml()`），「頁首（大標題＋日期，右邊是動作按鈕）→ 深色焦點卡 → 白色面板」往下排：
    - 飲食：頁首有日期切換（前一天／日曆／後一天；不是今天時有「回到今天」，`diet-today`）、記體重、新增飲食紀錄；四格數字（今天吃了是深色焦點卡、蛋白質／碳水／油脂用橫條）；下面左邊是當日餐點，右邊是熱量赤字、最近 7 天熱量（虛線是當天目標）、日子類型和體重。
    - 運動：頁首有補記訓練、記錄其他運動；深色焦點卡是下一個課表（左邊名稱、動作數、組數、開始訓練，右邊是動作表和目前重量）；下面三欄是本週（七天格子）、其他課表、最近訓練（「全部紀錄」→ 統計的訓練紀錄，`go-hist`）。
  - **統計、我的、好友**：手機畫面不改，`deskLayout()` 在最上面插入 `deskHeadHtml()`（desk.js）產生的頁首和焦點卡，下面分兩欄（好友單欄）。
    - 統計：副標是本週次數、已連續幾週達標（`weekStreak()`，2 週以上才寫）和本月次數；訓練紀錄手機上的「本週幾次＋分享」那一列（`.h-top`）在電腦上不顯示；訓練紀錄的頁首有「分享訓練成果」（原本的大按鈕在電腦上藏起來）；最上面一排數字（`#view > .stats`、`.an-stats`）第一格是深色焦點卡。
    - 我的：頁首有「我的課表」；焦點卡是帳號（`#dk-prof-id`，`paintSide()` 會跟著更新）和累計（次數、組數、飲食紀錄天數、用了幾天）；沒登入時有「登入，存到雲端」（`dk-signin`：打開帳號那一格並捲過去）。
    - 好友：沒登入時是深色介紹卡（四個功能、「先登入」也是 `dk-signin`）；登入後頁首寫好友人數、右邊「加好友」（原本的大按鈕藏起來）。點進某個好友用原本的頁首。
  - **電腦版的設計規則**（新增畫面照這幾條做）：
    1. 每頁最多一張深色焦點卡（`--deep`），放這頁最重要的數字或下一步；其他都是白色面板。
    2. 每個主題只用一個強調色（簡約白焦糖、黑金實心金 `--gold-flat`、可愛粉紅）；按鈕實心單色，不用漸層、金屬光和光暈。
    3. 課表和日子類型的顏色只當「身分」：左邊一條色條、小圓點、淡色標籤，不整塊上色。
    4. 介面文字不放 emoji：用 `emo()`（desk.js）包起來，電腦寬度不輸出，手機一字不差。貼紙、心情、運動種類是內容，不算。
    5. 動作按鈕放頁首右邊，不放在內容中間；點得下去的東西滑鼠移上去要有回饋，寫在 `@media (hover: hover)` 那段。
    6. 大字只給頁面標題和主要數字；面板標題 16px 粗體，標籤是小字灰色。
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

## 統計裡的數字分工（2026-12-20）
- **訓練紀錄只看「有沒有來練」**：最上面一列是本週幾次 / 目標、已連續幾週達標（`weekStreak()`：每週次數 ≥ 課表天數；本週還沒達標不歸零，中間空一整週才歸零；2 週以上才顯示）和分享按鈕。不再顯示「本週其他運動」「累計組數」。
- **動作進度的總覽只看「有沒有變強」**：最上面三格是本月破紀錄幾個、本週變重幾個動作、本月訓練量（跟上個月同一段日子比，`overviewData().month`）。不再顯示本週訓練次數、本週組數和「跟上週整週比」那行；各區標題旁的說明小字拿掉或縮短。
- **我的**：「組間休息與通知」（`rest`）和「字體、語言、圖示」（`look`）也收成一列，收起來時副標顯示目前的設定；課表和外觀四選一仍直接看得到。
- **好友的訓練頁**：三格是本週次數、連續達標幾週（從對方分享的最近 12 週算，全滿寫 12+）、本週訓練量；不再顯示本週組數。

## 貼上課表不用 AI（2026-12-23）
- 匯入課表按「整理課表」時的順序：JSON（`programFromJson`）→ **App 自己讀（`programFromText`，app.js）** → 讀不出來才走 AI（沒登入／沒開通時提示每行寫「動作 組數×次數」或用自己的 AI）。
- `programFromText` 讀得懂的（規則在 `PT_PATS`，由上往下先對到先算；全形、乘號、國字數字先由 `ptNorm` 轉掉）：
  - 訓練日：一行標題（括號、冒號、破折號後面是部位），也可以跟動作寫在同一行（「胸：臥推4x8、飛鳥3x12」「腿日 深蹲 4x8」）；`##`、`【】`、表情符號、編號、打勾框都會去掉。
  - 組數次數：`4x10`／`4×10`／`4*10`、`3組12下`、`四組十下`、`12下3組`、`12下x3`、`3 sets of 10`、`5x5 Squat`（寫在前面）、`8/8/6/6`（每組幾下）、`8RM 4組`、只寫 `4組`（次數先用 10）、Tab／`|` 表格（每天一張也行）。範圍取大的（`8-12`、`3-4組`）；`10x3` 當成 3 組 10 下。
  - 重量：`60kg×8×4`、`3x10x60kg`、`4x8 @ 135 lbs`、`102.5kg` → 目前重量和單位。
  - 寫進備註：`3組60秒`（次數存秒數，上限 50）、力竭／AMRAP、每邊、休息幾秒、RPE、節奏、百分比、括號裡的字、超過 50 下的真正次數；「備註：」或 `-` 開頭的下一行接到上一個動作。
  - 超級組：`A1`／`A2`、「超級組：甲 3x15 + 乙 3x15」、`甲 3x12 SS 乙 3x15` → `{ss:true}`。
  - 一行好幾個動作（頓號、逗號、斜線、＋ 分開）各算一個。
  - 不排進課表：休息日；熱身、收操、有氧放進課表說明；AI 回覆的開場白和結尾、整行 #標籤 直接丟掉；最上面一行短字當課表名稱。
  - 簡體字的動作名稱也猜得出肌群（`PT_S2T` 只拿來比對，不改名字）。
- **不要用 lookbehind（`(?<!`、`(?<=`）**：iOS 16.4 以前不支援，整支 app.js 會載不起來。
- 肌群照動作名稱的關鍵字猜（`PT_GROUPS`，先對到先算），猜不到放「其他」，預覽會說有幾個。跟現在／以前的課表或內建動作同名的，沿用它的代號和肌群，進度接著算。
- 判定讀不出來（回 `null`）：動作不到 2 個，或一段一段的文字比動作還多；動作名稱像在講話（有「然後、再來、記得」或夾著幾組幾下）的那一行不算動作。
- 預覽上會寫「App 直接讀出來的，沒有用 AI」；登入而且 AI 可用時多一個「改用 AI 整理」（`plan-import-ai`）。只補備註的模式要真的讀到對得上的備註才用 App 讀的結果。
- 測試：`e2e_plantext.py`（60 幾種寫法，含 ChatGPT／Gemini 的回覆、教練訊息、社群貼文，以及不該讀出來的東西）、`e2e_import.py`（畫面流程）。

## 課表頁的整理（2026-12-28）
- **匯出**：課表頁多一顆「匯出」（`openPlanExport`）。文字用 `programText()`，一行一個動作「名稱 組x次 重量（備註）」，訓練日寫成「【名稱】重點」，超級組寫成 A1、A2，遞減組寫在備註裡「遞減 8 下」；檔案用 `programFile()`（只有課表加每個動作現在的重量，不含訓練紀錄）。兩種都能從「匯入」直接讀回來，不用 AI：`programFromText` 認得「【名稱】重點」和「遞減 N 下」，`programFromJson` 讀檔案。改 `programText` 的寫法時要一起顧讀回來那一邊，`e2e_planedit` 有比對。
- **編輯課表**（`planEditorHtml`）：每個動作平常是一行（`.pe-row`：名稱、幾組幾下、重量），點一下展開成可以改的那塊（`.edit-ex.pe-edit`），一次只開一個（`peOpen` = 「訓練日 id:動作 id」，順序怎麼搬都跟著）；每一天的名稱、重點、顏色、順序、刪除收在「設定」（`peDay`）。新加的動作、新加的一天會自動打開。按鈕的 `data-action`／`data-pe` 都沒變。測試用的 `fitapp.meopen='all'` 會把這些全部展開，所以舊測試不用改；要看收起來的樣子（`e2e_planedit`）得先把那個旗標拿掉。
- **返回鍵**：`backBtnHtml(action, label)`，我的課表和好友詳細頁共用（`.back-link`，圓角框加箭頭圖示）。在「我的」裡面再點一次底下的「我的」會回到最上層（`setTab`）。
- 訓練中動作卡上的「上次全組達標 → 這次試著加重」「先維持重量」提示拿掉了，只留上次做了什麼。
