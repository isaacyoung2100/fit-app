# 介紹頁與新手引導（`welcome.js`、`index.html` 的 `#welcome`／`#setup`）

## 職責
第一次來的人先看介紹頁，按「立即開始」後選課表、算熱量目標。已經在用的人直接進 App。

## 對外介面
- `showWelcome()`（網址 `#welcome`）、`openSetup('new' | 'diet')`
- 給 `cloud.js`：`welcomeSignedIn()`、`setupCloudReady(fresh)`、`setupUntouched('main' | 'diet')`
- 給 `app.js`：`dietNeverSet()`，打開飲食紀錄時還沒設過目標就先問
- `presetProgram(2 | 3 | 4)`、`setupGoals(...)`

## 關鍵設計
- **誰算第一次來**：localStorage 沒有任何 `gymlog.*`，也沒有 `fitapp.welcome`。在 `<head>` 就判斷並加上 `html.is-new`，App 才不會先閃一下。
- **不蓋掉舊帳號**：沒登入時做完引導會記下 `fitapp.setupSnap`。之後登入有資料的帳號，課表和目標沒改過就用雲端的。
- **新帳號**：登入後等雲端第一輪讀完，確定是空的才問；中途離開用 `fitapp.setupPend` 接著問。
- **熱量下限**：不低於基礎代謝，也不低於女 1200／男 1500／不想說 1350。未滿 18 歲或 BMI 低於 18.5 選減脂會改成維持；未滿 13 歲不提供。
- 年齡、身高、性別只用來計算，不儲存；體重記到當天。

## 注意事項
- `landing/*.webp` 是示範資料的截圖，畫面改版時要重拍。不要放真實紀錄。
- `DEFAULT_PROGRAM`（`program.js`）仍是「還原成預設課表」用的，跟新手課表不同。
- 自動測試設 `fitapp.welcome = 'off'` 可完全略過。
