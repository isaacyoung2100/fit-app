# 設計決策紀錄

## 2026-12-13 前端從 GitHub Pages 全面遷移至 Firebase Hosting
- **決定**：移除 GitHub Pages 部署流程（`.github/workflows/pages.yml`），全面改用專案既有的 Firebase（`fit-app-58275`，網址 `https://fit-app-58275.web.app`）提供前端靜態託管，後端同步將預設 `ALLOWED_ORIGINS` 與 `VAPID_SUB` 切換至新網址。
- **原因**：Firebase Spark 免費方案允許商業用途、無須綁定信用卡、支援私密 GitHub repo（未來若想將 repo 轉 Private 不受 GitHub Free Pages 限制），且與既有的 Firebase Auth／Firestore 同專案、Auth 授權網域天生就包含 `.web.app`。
- **放棄的選項**：
  - 保留 GitHub Pages：若日後把 repo 改為 Private，免費方案無法使用 GitHub Pages。
  - 雙網域過渡並存：使用者選擇直接全面轉換，減少維護兩邊流程與 CORS 過期清理的複雜度。

## 2026-12-13 後端維持免綁信用卡原則，保留 Dockerfile 備用（暫不搬 Cloud Run、不走 Hosting rewrites）
- **決定**：後端 `ai/` 暫時維持在現有 Vercel 部署並補齊 `ai/Dockerfile` 與 `.dockerignore`；明確記錄「未來商用時在不綁信用卡前提下改遷 **Render 免費版**」的路線，且前端直接呼叫後端網域、不使用 Firebase Hosting `rewrites`。
- **原因**：
  - 使用者明確要求**不綁信用卡**且未來有**商用計畫**：Vercel Hobby 不可商用，而 Google Cloud Run（GCP Blaze）、Fly.io、Railway、Koyeb、Oracle Cloud 皆需綁信用卡驗證，故現階段暫不強制開通 GCP Blaze。
  - Render 免費版免綁卡且允許商用，可直接以本次備妥的 `ai/Dockerfile` 零改碼上線（僅有 15 分鐘閒置休眠冷啟動，且會被首頁開啟時的 `/health` 檢查提前喚醒）。
  - Firebase Hosting `rewrites` 轉發後端有 **60 秒**硬性逾時限制，會切斷最長需等待 285–300 秒的休息推播（`POST /rest`）與最長 90 秒的課表整理（`POST /program`），因此必須讓前端 `AI_URL` 直接連線後端網域。
- **放棄的選項**：
  - 立即遷移至 Google Cloud Run（`asia-east1`）：需要開通 GCP Blaze 綁信用卡。
  - 改寫為 Cloudflare Workers：雖免綁卡且可商用，但需將 Python FastAPI + `pywebpush` 整套重寫為 JS/TS，且請求內 `sleep` 等待數分鐘的休息推播架構不適用於 Workers 免費版限制。
