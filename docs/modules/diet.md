# 飲食與 AI 估營養（`diet.js`）

## 職責
管理每日餐點紀錄（含碳水中的糖 `s`）、體重紀錄、可自訂的日子類型目標（最多 8 種）、餐點照片壓縮與 `IndexedDB` 儲存、Canvas 單餐與單日分享圖卡、飲食統計圖表，以及透過後端進行照片 AI 營養估算。不負責飲食資料的雲端同步傳輸（僅產出 `state.diet` 由 `cloud.js` 同步；照片已改為純本機儲存，僅呼叫 `cloud.getPhoto` / `delPhoto` 讀取或清理舊版雲端遺留照片）。

## 對外介面
- `DEFAULT_DIET`、`cleanDiet(d)`、`renderDiet()`、`overviewHtml()`、`dayTypeFor(key)`、`totalsOn(key)`、`targetsFor(key)`、`mealsOn(key)`、`shiftDate(key, days)`、`dayLabel(key)`、`typeStyle(t)`、`typeName(t)`
- `AI_URL`、`aiReady`、`pushReady`（於 `aiCheck()` 查詢 `/health` 後更新，供 `app.js` 與 `social.js` 判斷後端與推播是否可用）
- `dietAction(...)`（在 `app.js` 事件分派中處理 `diet-*` 動作，與全域 `input`/`change`/`keydown` 監聽器配合）

## 依賴
- 依賴：`app.js` 的全域狀態 `state`、`$()`、`esc()`、`fmtW()`、`parseNum()`、`saveState()`、`render()`、`openModal()`、`toast()`；以及 `window.cloud`（`idToken`、`signedIn`、`getPhoto`、`delPhoto`）。
- 被依賴：`app.js`（`loadState`、飲食分頁、`統計 · 飲食體重`、`我的 → 目標與日子類型`）與 `social.js`（組裝分享給好友的近 21 天飲食摘要）。

## 關鍵設計
- **目標優先序**：單日目標採用 `手動指定 (dayTypes[date]) > 運動自動判定 (autoType，只要當天有重訓或其他運動) > 星期預設 (week[0..6])`，讓未規劃日子的使用者仍可依訓練自動切換熱量目標。
- **照片與主紀錄分離儲存（純本機）**：餐點照片壓縮為長邊 1024px 的 JPEG Data URL（限制 `PHOTO_MAX = 280000` 字元），只把 `pid` 存進 `state.diet.meals`，影像本體僅存在裝置本機的 `IndexedDB`（`fitapp-photos`），不再上傳至雲端 Firestore `users/{uid}/photos/{pid}`，避免 `gymlog.v1` 膨脹並控管 Firebase Spark 免費額度（僅先前版本曾上傳的舊照片仍可透過 `cloud.getPhoto` / `delPhoto` 讀取或刪除）。
- **AI 端點設定與本機除錯**：`AI_URL` 預設為 `https://fit-app-ai.onrender.com`，可透過 `localStorage['fitapp.aiurl']` 覆蓋以指向本機 FastAPI；在 `localhost`/`127.0.0.1` 未設定 `fitapp.aiurl` 時會跳過 `/health` 檢查。

- **赤字和平均不算還沒吃完的今天**：週均赤字、日均大卡和蛋白質只算過完的日子（只有今天有記才用今天）；當天一筆都沒記時，赤字顯示「—」，不顯示一大個綠色數字。
- **看過別天會回到今天**：`dietDate` 在離開飲食頁、再點一次「飲食」時清掉，免得隔天記到昨天。新增紀錄的標題在不是今天時會寫是哪天。
- **內建食物表（`foods.js`）**：新增紀錄時打名稱就跳出選項，點了帶出熱量和營養素，可以改份量、再加一樣。給所有人用、離線也能查，不經過 AI。
  - `foods.js` 不在頁面裡，`loadFoods()` 在打開 App 幾秒後背後載入，打開新增紀錄時還沒有就馬上載入。網址帶內容代號（`build.py` 換掉 `foods.js?v=dev`），`sw.js` 存著，離線能查；用到 `FOODS`、`FOOD_OPTS` 前要先看 `foodsReady()`。
  - 找不到完全一樣的，`nearHits()` 會拿掉大小、份量、甜度，再從前面一個字一個字拿掉，給類似的（大杯豆漿、民雄鵝肉）。
  - 連鎖店（50、51 檔）的菜單會變，數字是 2026-12-29 讀的；來源網址寫在各段上面。糖是 `null` 代表店家沒公布，畫面會說明。
  - `foods.js` 是產生的，不要直接改。清單和份量在 `tools/foods/*.txt`（一類一個檔，格式看同資料夾的 `README.txt`），跑 `python tools/build_foods.py` 產生；用到新的官方編號時要先下載官方 CSV，加 `--src`（用法寫在程式開頭）。
  - 單一食物用官方每 100 克的數字乘一般份量；一道菜（便當、麵、小吃）是食材加總，畫面標「約」、沒有公克欄。份量在 2026-12-29 對照過營養師和新聞公布的數字，差超過 25% 的調整過。
  - 欄位值 = 點選食物的合計 + 使用者自己填的部分（`mfFoodSum`、`mfOwn` 分開記，最少顯示 0）。改份量時只換合計那一部分，自己改的（加或減）留著，拿掉一樣時才放掉「減」的部分；從名稱裡刪掉一樣、再從名稱點別的，被刪的那樣就不算；名稱整個重打再點，才會整筆換掉。
  - 有些食物可以點選內容（便當的飯和配菜、手搖的甜度和加料、火鍋的湯底和料、滷味和炸物的品項…）：總數 = 本體 + 勾選的。先勾好常見的，不改也能直接存。組和選項在 `tools/foods/00_options.txt`，產生出來是 `FOOD_OPTS`；食物的第 13 格是本體的數字和預設勾哪些，畫面上勾了什麼記在 `x.picks`。
  - 表裡沒有的：自己填過一次，之後打名稱會跳出「吃過」（`mineHits`，直接從餐點紀錄找，沒有另外存）。
  - 存進紀錄的只有名稱和數字，沒有存點了哪幾樣，所以資料格式沒變。改過點選的內容、又沒寫備註時，會把選的寫進備註。
  - 官方資料的授權要求標示來源，寫在 `terms.html`「食物資料來源」，不能拿掉。

## 注意事項
- **多處共用 `AI_URL`**：`AI_URL` 雖宣告於 `diet.js`，但 `app.js`（課表匯入、休息推播）與 `social.js`（好友推播封裝與發送）都直接共用它；日後搬遷後端網址時只需改 `diet.js` 這一處。
- **儲存前需等待壓縮**：`openMealForm` 拍照後若使用者立刻按儲存，`saveMeal` 必須先 `await mfPhotoPending`，否則會漏掉剛選的照片。
