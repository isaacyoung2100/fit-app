# Fit App

## 這個專案在做什麼
Fit App 是一個面向手機、可離線使用的重訓與飲食追蹤 PWA。以「推拉二分化」為預設課表，支援即時組間計時、遞減組與超級組、其他運動消耗估算、飲食與體重追蹤、統計分析，以及好友互動（邀請連結、便利貼、貼紙、戳一下與背景推播）。目前功能已完整上線，前端已由 GitHub Pages 全面遷移至 Firebase Hosting，後端 AI 與推播服務目前部署於 Vercel（並備妥 `ai/Dockerfile` 供日後商用遷移）。

## 技術堆疊
- **前端**：原生 HTML / CSS / ES6+ JavaScript（零框架、無 npm 建置鏈）、PWA + Service Worker（`sw.js`）、`localStorage` + `IndexedDB`。
- **建置與部署**：`build.py` 打包成單檔 `dist/index.html`；Firebase Hosting（專案 `fit-app-58275`，正式網址 `https://fit-app-58275.web.app`）。
- **認證與資料庫**：Firebase Auth（Google / Email）＋ Cloud Firestore（動態載入官方 CDN ESM 13.4.0 SDK）。
- **AI 與 Web Push 後端**：Python FastAPI（`ai/app.py`）、`google-genai`（Gemini API）、`pywebpush`、`cryptography`（AES-GCM）；部署在 Render 免費版（`render.yaml`＋`ai/Dockerfile`，閒置會休眠，見 `ai/README.md`）。

## 模組地圖
| 模組 | 職責 | 文件 |
|---|---|---|
| 核心、訓練與 PWA | 全域狀態、重訓流程、課表編輯/封存/匯入、統計分析、多主題、打包與離線快取 | [docs/modules/workout-and-core.md](modules/workout-and-core.md) |
| 飲食與 AI 估營養 | 餐點與體重紀錄、內建食物表（`foods.js`）、日子類型目標、IndexedDB 照片壓縮、AI 估營養與分享圖 | [docs/modules/diet.md](modules/diet.md) |
| 電腦版版面 | 寬螢幕選單在左、內容兩欄 | [docs/modules/desktop.md](modules/desktop.md) |
| 介紹頁與新手引導 | 第一次來的人看到的介紹頁、選課表、算熱量目標 | [docs/modules/welcome.md](modules/welcome.md) |
| 身體組成 | 拍 InBody 報告讓 AI 讀數字、核對、儲存與趨勢 | [docs/modules/body.md](modules/body.md) |
| 好友社交與訓練分享 | 好友頁、邀請連結、便利貼/貼紙/戳一下、好友紀錄明細、訓練分享圖 | [docs/modules/social.md](modules/social.md) |
| 雲端同步與安全規則 | Firestore 雙向同步、本機快取秒開機制、帳號刪除流程與 `firestore.rules` 權限邊界 | [docs/modules/cloud-sync.md](modules/cloud-sync.md) |
| AI 與推播後端 | Firebase Token 驗證、白名單與限流、Gemini 餐點/課表解析、休息與好友 Web Push | [docs/modules/ai-backend.md](modules/ai-backend.md) |

## 資料流
1. **本機優先儲存**：所有訓練與飲食異動先寫入 `state` → `localStorage`（`gymlog.v1` 或依帳號隔離 `gymlog.v1.u.<uid>`）；餐點照片則壓縮後存於 `IndexedDB`（`fitapp-photos`）。
2. **雲端雙向同步**：狀態變更時觸發 `window.cloud.changed()`（1.2 秒節流），將各文件序列化為 `{ v: JSON }` 批次寫入 `users/{uid}/{sessions,meals,data}`，同時重算給好友看的 `shared/{uid}` 摘要；另一端登入時透過 Firestore `onSnapshot` 即時合併。
3. **AI 與推播呼叫**：前端夾帶 Firebase `Bearer` Token 直接呼叫 `AI_URL`（預設 `https://fit-app-ai.onrender.com`，不走 Hosting rewrite）；後端驗證身分與 `ALLOWED_EMAILS`/`ALLOWED_UIDS` 後呼叫 Gemini 或透過 `pywebpush` 發送 Web Push。

## 如何跑起來
- **本機預覽前端**：
  ```powershell
  python -m http.server 8031
  ```
  開啟 `http://localhost:8031`（如需連本機後端，在瀏覽器執行 `localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8790')`）。
- **打包與部署前端**：
  ```powershell
  python build.py
  npx -y firebase-tools@latest deploy --only hosting
  ```
- **後端開發與測試（Python 3.11+）**：
  ```powershell
  cd ai
  pip install -r requirements.txt pytest httpx
  pytest test_app.py
  ```
  必要的後端環境變數：`GEMINI_API_KEY`、`ALLOWED_EMAILS`（或 `ALLOWED_UIDS`）、`VAPID_PRIVATE_KEY`（選填，開啟 Web Push 用）、`ALLOWED_ORIGINS`、`VAPID_SUB`。

## 目前狀態
- **已完成**：完整重訓/飲食/統計/雲端同步/好友互動與推播功能；前端已切換至 Firebase Hosting（`https://fit-app-58275.web.app`）且完成 GitHub Actions 自動部署（`.github/workflows/firebase-hosting.yml`）與 Vercel 新網域 CORS 驗證；免費版餐點照片已改純本機 `IndexedDB`；補齊 Google Play 合規用的 `privacy.html`、`delete-account.html` 與 App 內刪除帳號流程（聯絡信箱 `isaaclab.dev@gmail.com`）；後端備妥 `ai/Dockerfile`。
- **進行中**：
  - 手機端切換至 `https://fit-app-58275.web.app` 並重新加入主畫面日常使用。
  - **已調整方向（暫緩 Google Play TWA 上架與 Render 遷移）**：下一階段（寒假實習準備）將以自建後端為主軸——於 Linux Home Server 建置 FastAPI + PostgreSQL + Redis + Docker Compose、離線同步衝突處理、自動化測試 CI 與壓測。
- **已知限制**：
  - 前端沒有單元測試；瀏覽器測試在 `tests/e2e/`（Playwright + Firebase 模擬器，`python tests/e2e/run.py`，見 `tests/README.md`）。後端 `ai/test_app.py` 有 53 項 pytest。
  - 前端採用全域共享作用域，依賴 `index.html` 的 `<script>` 載入順序，且 `app.js` 單檔規模較大。
  - `firestore.rules` 含 `__ADMIN_EMAIL__` 佔位符，需手動貼至 Firebase Console 發布。
  - AI 每日次數存在 Firestore；休息提醒與好友通知的次數仍在記憶體，Render 休眠或重新部署後會歸零。
