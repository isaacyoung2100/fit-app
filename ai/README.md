# 「AI 估算」後端

也負責「匯入課表」（`POST /program`）、休息提醒推播（`POST /rest`：等到休息結束用 Web Push 送通知，iPhone 背景只能靠這個；登入就能用，不看 AI 名單；每人和全站的每天次數、同時在等的數量都有上限），以及好友互動推播（`POST /friend/seal`、`/friend/nudge`）：把使用者貼上的課表文字整理成 App 的課表格式，跟 AI 估算共用登入檢查和每天次數。

Fit App 新增餐點拍完照，照片下方有「✨ AI 估算」：手機把壓縮過的照片送到這裡，
這裡確認是登入 Fit App 的帳號，再用藏起來的金鑰請 Gemini 估熱量和三大營養素，送回去填進表單。

```
Fit App（Firebase Hosting，https://fit-app-58275.web.app，手機瀏覽器）
  → 這個後端（FastAPI，Render：藏金鑰、確認登入、限制次數）
  → Gemini（免費方案）
```

- 金鑰只放在部署平台的 Environment Variables，不進 GitHub、不進網頁，使用者不用設定任何東西。
- 只有名單上的 Fit App 帳號能用；其他帳號、沒登入或後端沒開，App 不會顯示按鈕或會說沒開通。
- 照片不保存，也不寫進紀錄檔。

## 部署：Render 免費版

設定都在根目錄的 `render.yaml`（Docker、新加坡、`/health` 檢查、`ai/` 有變動才重新部署）。

1. [Google AI Studio](https://aistudio.google.com/apikey) 的 Gemini 金鑰（Free tier）。
2. 到 [Render](https://dashboard.render.com/) 用 GitHub 登入 → **New → Blueprint** → 選 `fit-app`。
3. 填三個值（只填在 Render，不要寫進 repo 或聊天）：`GEMINI_API_KEY`、`ALLOWED_EMAILS`、`VAPID_PRIVATE_KEY`。
   **`VAPID_PRIVATE_KEY` 要跟原本的一樣**，換掉的話大家的通知都要重新打開。
   **名單上的 email 都要已經在 Fit App 註冊過**：用 email 註冊時不會寄驗證信，還沒註冊的 email 可能被別人搶先註冊來冒用（Google 登入沒有這個問題）。
4. 打開 `https://<服務網址>/health`，看到 `ai`、`push` 都是 `true`，而且 `key` 跟 `app.js` 的 `VAPID_PUBLIC` 一樣就是正常（`ai` 是 `false` = 名單裡沒有有效的 email 或沒有 Gemini 金鑰；`key` 是空的 = 推播私鑰格式不對），再把 `diet.js` 的 `AI_URL` 換成這個網址。

### 免費版的限制
- 閒置 15 分鐘會休眠，醒來約 1 分鐘；Render 也可能隨時重新啟動。0.1 顆 CPU、512 MB 記憶體，每月 750 小時。官方不建議正式服務用免費版，人多了要升級付費版。
- App 的處理：按鈕先照上次的結果顯示，呼叫前先用 `/health` 叫醒（`diet.js` 的 `aiFetch`）。休息提醒會帶送出的時間，剛醒來時扣掉在門外等的秒數（`waited()`）。
- 重新啟動時，正在等的休息提醒會不見，當天次數也會歸零。
- 不要用 Firebase Hosting `rewrites` 轉發：有 60 秒逾時，會切斷 `POST /rest` 和 `POST /program`。

## 環境變數一覽

| 名稱 | 預設 | 用途 |
|---|---|---|
| `GEMINI_API_KEY` | （必填） | Google AI Studio 的 Gemini API 金鑰 |
| `ALLOWED_EMAILS` | （必填） | 可以用的帳號 email，逗號分隔，不分大小寫；填 `*` 就是登入 Fit App 的人都可以（每人每天 `PER_USER` 次、全站 `DAILY_LIMIT` 次） |
| `ALLOWED_UIDS` | （空白） | 也可以用 Firebase 的 uid 指定，逗號分隔 |
| `VAPID_PRIVATE_KEY` | （選填） | 休息提醒與好友推播的私密金鑰（P-256，base64url）。公開的那把寫在 App 的 `VAPID_PUBLIC`，兩把要成對；沒設就不能開背景推播 |
| `VAPID_SUB` | `https://fit-app-58275.web.app` | Web Push 聯絡網址或 `mailto:` |
| `ALLOWED_ORIGINS` | `https://fit-app-58275.web.app,https://fit-app-58275.firebaseapp.com,http://localhost:8031,http://127.0.0.1:8031` | 允許呼叫的瀏覽器來源（CORS） |
| `REST_MAX_WAIT` | `600` | 休息提醒最多等幾秒（以前在 Vercel 上一個請求最多 300 秒，所以是 285） |
| `REST_PER_USER` | `400` | 每個帳號每天最多排幾次休息提醒 |
| `REST_DAILY_LIMIT` | `3000` | 全站每天最多幾次休息提醒 |
| `REST_MAX_PENDING` | `200` | 同時在等的休息提醒最多幾個（全站） |
| `REST_USER_PENDING` | `5` | 每個帳號同時在等的休息提醒最多幾個 |
| `AI_USER_PENDING` | `2` | 每個帳號同時最多處理幾個 AI 請求 |
| `AI_MAX_PENDING` | `20` | 全站同時最多處理幾個 AI 請求 |
| `FRIEND_PER_USER` | `100` | 好友互動推播：每個帳號每天最多送幾次 |
| `FRIEND_DAILY_LIMIT` | `3000` | 好友互動推播：全站每天最多送幾次 |
| `MODELS` | `gemini-flash-latest,gemini-flash-lite-latest` | 依序試的模型；前一個額度用完就換下一個 |
| `PER_USER` | `30` | 每個帳號每天最多幾次（AI 出錯的那次不算，每個帳號每天最多退回 3 次） |
| `DAILY_LIMIT` | `200` | 全站每天最多幾次 |
| `TIMEOUT` | `25` | 等 Gemini 最多幾秒 |
| `PROGRAM_TIMEOUT` | `90` | 「匯入課表」整理課表時等 Gemini 最多幾秒；逾時、回來的內容不完整，都會換 `MODELS` 的下一個模型再試 |

Gemini 用的是免費方案，最壞的情況是當天額度用完、App 顯示「今天的 AI 次數用完了」，不會扣錢。

## 在自己的電腦上試

```bash
pip install -r requirements.txt pytest httpx
pytest test_app.py
GEMINI_API_KEY=你的金鑰 ALLOWED_EMAILS=你的email uvicorn app:app --port 8790
```

再在 App 的瀏覽器主控台執行 `localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8790')` 後重新整理
（要換回來就 `localStorage.removeItem('fitapp.aiurl')`）。
