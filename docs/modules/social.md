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
- **iOS 主畫面與 Safari 儲存隔離對策**：iPhone 上從 LINE 點開 `?add=CODE` 會在 Safari 開啟，與主畫面 PWA 的 `localStorage` 與登入狀態隔離，因此未登入收到邀請時顯示「登入，加好友」，下面再給「複製邀請」，讓使用者貼回主畫面 App 的加好友輸入框。邀請碼（`fitapp.invite`）要等加好友有結果才清掉；連不上網路就留著，下次打開再問。
- **不直接暴露推播端點（Seal 機制）**：開啟好友通知時將瀏覽器 `PushSubscription` 送到後端 `POST /friend/seal` 用伺服器端金鑰加密為字串 `pk` 後才放進 `shared/{uid}`，確保好友看得到互動功能卻拿不到對方的推播網址；發送通知則透過 `POST /friend/nudge` 傳固定貼紙代碼。
- **無自由文字聊天**：僅允許 60 字 24 小時過期的公開便利貼與 12 款固定貼紙（貼在訓練日、`n<ts>` 便利貼、或 `p<date>` 戳一下）。

## 注意事項
- **離線／快取唯讀保護**：當 `cloud.js` 先以手機本機快取（`soc.cached === true`）開啟好友頁時，`window.cloud.social` 的寫入方法會回傳「還在連線」，UI 需等 Firebase 連上線後才能送出貼紙或修改設定。
- **舊版 Firestore 規則降級**：若線上規則尚未支援 100KB `shared` 或 `stickers`，模組會自動退回精簡摘要或隱藏貼紙按鈕，不影響主功能。

## 每週目標、吐槽、一點就送的貼紙（2026-12-23）
- **每週目標**：`state.features.goal`（1–7，沒訂就照課表：`planWeek()`，有寫 `week` 用它，不然是天數；跟著 `d/main` 同步），`perWeek()` 回傳它；設定在「我的 → 每週目標」和訓練紀錄上面的「/ N 次」（`openGoalModal` / `setGoal`，app.js）。好友摘要的 `goal` 本來就有，所以好友不用更新就看得到。`GOAL_MAX` 要放在 app.js 最上面：`loadState()` 一開機就會用到，放後面有訂目標的人會整個打不開。
- **好友詳細頁的互動卡**（`friendDetailHtml`）：一列是一件可以回應的事（`actRowHtml`），依序是目標、上週沒達標、便利貼、戳一下（「最近的訓練」那列使用者說不要，拿掉了；以前貼在某天訓練的貼紙還是顯示得出來）。每列直接排三張貼紙（`ST_QUICK`），點一下就送出、亮著；再點一次收回；「更多貼紙」才開整個選單。舊的 `pokeBtnHtml` / `actBtnHtml`（要先開視窗選）拿掉了。
- **目標那幾列**（`goalRowsHtml` / `friendWeeks`）：這週達標 → 可以誇（鍵 `g` + 這週一）；上週沒達標 → 可以吐槽（鍵 `g` + 上週一）；都不是就只顯示進度和圓點。之前沒練過的新朋友不會被說上週沒達標。達標與否是拿「現在的目標」比。
- **貼紙鍵多一種 `g<那週星期一>`**（`ST_KEY`、後端 `NudgeIn.k` 都要認得）；多兩張吐槽貼紙 `target`（目標呢？）、`promise`（說好的呢？），前後端的表都要有。還沒更新的舊版 App 讀到不認得的鍵或貼紙會直接略過。
- 飲食紀錄的開關從「其他」移到「我的 → 飲食」那一區（`dietCardHtml`，app.js），不用點開就看得到。
- 測試：`e2e_goal.py`。

## 重量目標（2026-12-23）
- 存在 `state.features.lifts`（最多 `LIFT_MAX` = 3 個，一個動作一個）：`{ ex 動作, w 目標重量, u 單位, from 訂的時候最重做到多少, at }`，跟每週目標一樣跟著 `d/main` 同步，`cleanFeatures` 會清理。
- `liftInfo(g)`（app.js）算現在的狀況：最重做到多少（`bestWeight`）、還差多少、進度（從 `from` 到目標）、第一次做到的那次訓練（`doneAt`）。達成與否是當場算的，不另外存。
- 設定：「我的 → 我的目標」同一個視窗裡（上面每週目標、下面重量目標；`addLiftGoal` / `delLiftGoal`）。只能選現在課表裡的動作，目標要比現在重。動作進度總覽最上面有小卡（`liftCardHtml`）。
- 練完那次第一次做到：`finishSession` 算出 `hits`，結算視窗多一條「達成重量目標」。
- 好友：摘要多一個 `lg`（名稱、單位、目標、起點、現在、達成日；`cleanShared` 會清理，舊版 App 直接忽略）。好友詳細頁互動卡裡每個目標一列（`liftRowsHtml`）：沒達成只顯示進度條；達成後 14 天內可以誇，貼紙貼在達成那天（日期鍵，後端不用改）。重量目標沒有期限，所以不能吐槽。
- 測試：`e2e_lift.py`。
