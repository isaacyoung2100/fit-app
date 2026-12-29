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

## 注意事項
- **多處共用 `AI_URL`**：`AI_URL` 雖宣告於 `diet.js`，但 `app.js`（課表匯入、休息推播）與 `social.js`（好友推播封裝與發送）都直接共用它；日後搬遷後端網址時只需改 `diet.js` 這一處。
- **儲存前需等待壓縮**：`openMealForm` 拍照後若使用者立刻按儲存，`saveMeal` 必須先 `await mfPhotoPending`，否則會漏掉剛選的照片。
