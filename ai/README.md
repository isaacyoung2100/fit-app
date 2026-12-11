# 「AI 估算」後端

也負責「匯入課表」（`POST /program`）和休息提醒推播（`POST /rest`：等到休息結束用 Web Push 送通知，iPhone 背景只能靠這個；跟 AI 一樣只給 `ALLOWED_EMAILS` 名單上的帳號，全站每天、同時在等的數量也有上限）：把使用者貼上的課表文字整理成 App 的課表格式，跟 AI 估算共用登入檢查和每天次數。

Fit App 新增餐點拍完照，照片下方有「✨ AI 估算」：手機把壓縮過的照片送到這裡，
這裡確認是登入 Fit App 的帳號，再用藏起來的金鑰請 Gemini 估熱量和三大營養素，送回去填進表單。

```
Fit App（GitHub Pages，手機瀏覽器）
  → 這個後端（FastAPI，Vercel：藏金鑰、確認登入、限制次數）
  → Gemini（免費方案）
```

- 金鑰只放在 Vercel 的 Environment Variables，不進 GitHub、不進網頁，使用者不用設定任何東西。
- 只有名單上的 Fit App 帳號能用；其他帳號、沒登入或後端沒開，App 不會顯示按鈕或會說沒開通。
- 照片不保存，也不寫進紀錄檔。

## 部署到 Vercel（免費的 Hobby 方案）

目前的網址：https://fit-app-ai.vercel.app （`/health` 回傳 `{"ok":true,"ai":true}` 就是正常）

1. 到 [Google AI Studio](https://aistudio.google.com/apikey) 建立一把 API 金鑰。建議選「在新專案建立」，
   免費額度是算在專案上的，才不會跟反霸凌遊戲搶。Billing 維持 **Free tier**（不要按 Set up billing）。
2. 到 [Vercel](https://vercel.com/new) → Import `fit-app`：
   - **Project Name** 填 `fit-app-ai`（網址就會是 fit-app-ai.vercel.app；被用走的話告訴 Claude 新網址）
   - **Root Directory** 選 `ai`
   - **Environment Variables** 新增兩個：
     - `GEMINI_API_KEY`：貼上金鑰
     - `ALLOWED_EMAILS`：可以用 AI 的人登入 Fit App 的 email，逗號分隔（例如 `a@gmail.com,b@gmail.com`）。
       Fit App 開放註冊，所以只給名單上的人用；沒設名單就誰都不能用。
       **名單上的 email 都要已經在 Fit App 註冊過**：用 email 註冊時 Fit App 不會寄驗證信，
       還沒註冊的 email 可能被別人搶先註冊來冒用（Google 登入的帳號沒有這個問題）
3. 按 Deploy。之後推到 GitHub 的 main，Vercel 會自動重新部署。

改了 Environment Variables 之後，要到 Deployments 按 Redeploy 才會生效。可以調整的設定：

| 名稱 | 預設 | 用途 |
|---|---|---|
| `VAPID_PRIVATE_KEY` | （選填） | 休息提醒推播的私密金鑰（P-256，base64url）。公開的那把寫在 App 的 `VAPID_PUBLIC`，兩把要成對；沒設就不能開背景推播 |
| `REST_MAX_WAIT` | `285` | 休息提醒最多等幾秒（免費方案一個請求最多跑 300 秒） |
| `REST_PER_USER` | `400` | 每個帳號每天最多排幾次休息提醒 |
| `REST_DAILY_LIMIT` | `3000` | 全站每天最多幾次休息提醒 |
| `REST_MAX_PENDING` | `40` | 同時在等的休息提醒最多幾個（每份程式） |
| `MODELS` | `gemini-flash-latest,gemini-flash-lite-latest` | 依序試的模型；前一個額度用完就換下一個 |
| `ALLOWED_EMAILS` | （必填） | 可以用的帳號 email，逗號分隔，不分大小寫；填 `*` 就是登入 Fit App 的人都可以（每人每天 `PER_USER` 次、全站 `DAILY_LIMIT` 次） |
| `ALLOWED_UIDS` | （空白） | 也可以用 Firebase 的 uid 指定，逗號分隔 |
| `PER_USER` | 30 | 每個帳號每天最多幾次（AI 出錯的那次不算，每個帳號每天最多退回 3 次） |
| `DAILY_LIMIT` | 200 | 全站每天最多幾次 |
| `TIMEOUT` | 25 | 等 Gemini 最多幾秒 |
| `PROGRAM_TIMEOUT` | 90 | 「匯入課表」整理課表時等 Gemini 最多幾秒；逾時、回來的內容不完整，都會換 `MODELS` 的下一個模型再試 |

Gemini 用的是免費方案，最壞的情況是當天額度用完、App 顯示「今天的 AI 次數用完了」，不會扣錢。

## 在自己的電腦上試

```bash
pip install -r requirements.txt pytest httpx
pytest test_app.py
GEMINI_API_KEY=你的金鑰 ALLOWED_EMAILS=你的email uvicorn app:app --port 8790
```

再在 App 的瀏覽器主控台執行 `localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8790')` 後重新整理
（要換回來就 `localStorage.removeItem('fitapp.aiurl')`）。
