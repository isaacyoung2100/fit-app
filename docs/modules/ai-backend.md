# AI 與推播後端（`ai/app.py`、`ai/Dockerfile`、`ai/test_app.py`）

## 職責
提供無狀態（限流計數除外）的 FastAPI HTTP API，代為保管 `GEMINI_API_KEY` 與 `VAPID_PRIVATE_KEY`：
- `GET /health`：回報 `{ ok, ai, push, key, saved, limits }` 供前端決定是否顯示 AI 與背景推播入口。
- `POST /inbody`：接收 InBody 報告 JPEG（上限比餐點大，字小），回傳 `{date, v}`；超出合理範圍或看不清楚的欄位不回傳，不是報告回 422。照片不保存，提示詞要求不輸出姓名、ID、電話。跟 `/estimate` 共用每日次數。
- `POST /ai/check`：這個帳號能不能用 AI（名單上回 200，不在回 403），前端登入後呼叫，決定要不要顯示 AI 入口。
- `POST /estimate`：接收壓縮後的餐點 JPEG Base64，呼叫 Gemini 進行逐項熱量／營養素／糖量估算並校驗熱量公式。
- `POST /program`：將任意文字課表轉為 `fit-app` 結構化 JSON（含遞減組與超級組）。
- `POST /rest/check`、`POST /rest`：檢查推播權限與等候指定秒數，確認 Firestore `users/{uid}.rest` 未被取消後以 Web Push 送出休息結束通知。
- `POST /friend/seal`、`POST /friend/nudge`：以 AES-GCM 加密推播訂閱（不外洩端點），發送時以發送者 Token 驗證 `links/{a_b}` 好友關係並僅送出固定貼紙文案。

## 對外介面
所有端點皆透過 CORS（`ALLOWED_ORIGINS`）與 Firebase ID Token（`Authorization: Bearer <token>`）保護，僅供前端 `diet.js`、`app.js`、`social.js` 呼叫。

## 依賴
- 依賴：Firebase Auth（JWT 驗證）、Google Gemini API（`google-genai` v1beta）、Firestore REST API（讀寫 `users/{uid}.rest` / `restLog`、驗證 `links/{a_b}`）、Web Push 服務（`pywebpush`，白名單限 `push.apple.com`、`fcm.googleapis.com`、`push.services.mozilla.com`、`notify.windows.com`）。
- 被依賴：`diet.js`（`/health`、`/estimate`）、`body.js`（`/inbody`）、`app.js`（`/rest/check`、`/rest`、`/program`）、`social.js`（`/friend/seal`、`/friend/nudge`）。

## 關鍵設計
- **語言（`lang`: `zh` | `en`）**：`/estimate`、`/program`、`/rest`、`/friend/seal` 都收 `lang`，預設 `zh`。英文時 AI 回英文的餐點和課表名稱（肌群 `group` 仍是中文代號），休息通知標題用英文。好友通知的語言存在收的人加密的訂閱字串裡（`l`），舊字串沒有就是中文。
- **雙層認證模式（Fail-Closed）**：`verify_token` 驗證任何已登入 Fit App 的 Firebase 帳號（供 `/friend/seal`、`/friend/nudge` 使用，因推播便宜且發送前會查好友關係）；`verify_user` 額外檢查 `ALLOWED_EMAILS` / `ALLOWED_UIDS` 白名單（沒設就全部拒絕，供 `/estimate`、`/program`、`/rest*` 使用）。
- **模型降級與出錯退次數**：`ask()` 依序嘗試 `MODELS`（預設 `gemini-flash-latest,gemini-flash-lite-latest`），遇到 429/逾時/截斷 JSON 自動切換下一個模型；AI 解析失敗會透過 `refund()` 退還當天次數（每人每天最多退 3 次）。
- **休息推播的取消驗證**：因前端可能按略過或提早打勾下一組，`POST /rest` 睡醒後會帶使用者 Token 查詢 Firestore `users/{uid}.rest`，若已不等於該次 `id` 就不發送，並將過程寫入 `users/{uid}.restLog` 供前端「測試通知」診斷。
- **端點加密金鑰衍生**：`seal_key()` 直接由 `VAPID_PRIVATE_KEY` 經 HMAC-SHA256 衍生 AES-GCM 金鑰，不需額外設定密鑰環境變數。

## 注意事項
- **AI 次數存在 Firestore**：`limits/{k}/days/{日期}_{uid}` 與 `{日期}_all`，`k` 由 `VAPID_PRIVATE_KEY` 經 HMAC 衍生，`firestore.rules` 只放 `sha256(k)`，使用者讀不到也改不了；用 `:commit` 的 increment 一次加兩份（同時很多請求也不會超過上限），超過就減回去。日期以台灣時間計，每天第一次用時刪掉舊的。資料庫連不上時退回記憶體計數。`/health` 的 `saved` 表示有沒有存進資料庫、`limits` 是規則要填的指紋（換推播私鑰就要換）。
- **同時處理上限**：每個帳號同時最多 `AI_USER_PENDING`（2）個 AI 請求、全站 `AI_MAX_PENDING`（20）個，超過回 503 `busy`、不算次數。請求超過 `REQUEST_MAX`（約 1.3 MB）在讀完前就回 413。
- **休息提醒、好友通知的次數仍在記憶體**：推播便宜，存進資料庫每次要多寫兩次；重新啟動會歸零。`restLog` 只記「測試通知」（id 以 `test-` 開頭），平常不寫資料庫。
- **為何不走 Firebase Hosting `rewrites`**：Hosting 轉發到後端有 60 秒硬性逾時，會切斷 `POST /rest` 與 `POST /program`；前端須直接呼叫後端 URL。
- **測試覆蓋**：`ai/test_app.py` 共有 51 項 pytest 測試（以 monkeypatch 取代真實 Gemini/Firebase/Push 網路呼叫，並包含真實 Web Push 加解密與 CORS 檢查）。
