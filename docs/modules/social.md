# 好友社交與訓練分享（`social.js`）

## 職責
處理兩大區塊：一是訓練成果 Canvas 分享圖卡（今天／昨天／本週／本月，預設僅展開進步動作，可切換全部動作）；二是「好友」第 5 分頁與「我的 → 好友設定」（邀請連結 `?add=CODE`、8 碼好友碼、24 小時便利貼、12 款固定貼紙、一鍵戳一下、好友訓練／進步／飲食明細頁、「預覽好友看到的我」、以及好友互動推播開關）。不直接讀寫 Firestore（全面透過 `window.cloud.social` 操作）。

## 對外介面
- `openTrainShare(period)`：從統計頁或完成訓練頁產生訓練分享圖。
- `sharedSummary(full)`、`sharedExtra(opts)`、`fullSummary(mine)`、`cleanShared(o)`、`cleanMine(o)`、`mineOut(mine)`：提供給 `cloud.js` 產生與清理 `shared/{uid}` 摘要。
- `friendsPageHtml()`、`renderFriends()`、`friendSettingsHtml()`、`socialAction(action, el)`、`socialChanged()`、`checkInvite()`、`updateFrDot()`。

## 依賴
- 依賴：`app.js`（`state`、`periodPrs`、`exById`、`exUnit`、`convert`、`render`、`openModal`、`toast`、`VAPID_PUBLIC`、`pushPossible`）、`diet.js`（`AI_URL`、`dietOn`、`mealsOn`、`totalsOn`、`targetsFor`）、`window.cloud.social`。
- 被依賴：`app.js`（分頁渲染、紅點提示、點擊事件分派）與 `cloud.js`（呼叫摘要產生／清理與 `socialChanged()` 觸發重繪）。

## 關鍵設計
- **隱私分層與大小縮減**：`shared/{uid}` 摘要預設限制 `SHARED_MAX = 90000` 字元（低於 `firestore.rules` 的 100KB 上限）；若超出，依序縮減 12 週進度點數、飲食天數、移除舊訓練的逐組明細。體重、動作與餐點備註，以及餐點照片永遠不會分享給好友（「分享餐點照片」開關已移除，摘要固定送出 `photos: false` / `ph: false`）。
- **iOS 主畫面與 Safari 儲存隔離對策**：iPhone 上從 LINE 點開 `?add=CODE` 會在 Safari 開啟，與主畫面 PWA 的 `localStorage` 與登入狀態隔離，因此未登入收到邀請時改顯示「複製邀請」，讓使用者貼回主畫面 App 的加好友輸入框。
- **不直接暴露推播端點（Seal 機制）**：開啟好友通知時將瀏覽器 `PushSubscription` 送到後端 `POST /friend/seal` 用伺服器端金鑰加密為字串 `pk` 後才放進 `shared/{uid}`，確保好友看得到互動功能卻拿不到對方的推播網址；發送通知則透過 `POST /friend/nudge` 傳固定貼紙代碼。
- **無自由文字聊天**：僅允許 60 字 24 小時過期的公開便利貼與 12 款固定貼紙（貼在訓練日、`n<ts>` 便利貼、或 `p<date>` 戳一下）。

## 注意事項
- **離線／快取唯讀保護**：當 `cloud.js` 先以手機本機快取（`soc.cached === true`）開啟好友頁時，`window.cloud.social` 的寫入方法會回傳「還在連線」，UI 需等 Firebase 連上線後才能送出貼紙或修改設定。
- **舊版 Firestore 規則降級**：若線上規則尚未支援 100KB `shared` 或 `stickers`，模組會自動退回精簡摘要或隱藏貼紙按鈕，不影響主功能。
