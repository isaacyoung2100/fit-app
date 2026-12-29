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

## 2026-12-14 Android 上架框架採用 TWA（Bubblewrap）
- **決定**：先以 TWA（Trusted Web Activity，使用 Google 官方 Bubblewrap 工具）包裝 `https://fit-app-58275.web.app` 產出 `.aab` 上架 Google Play，並於 TWA 層補上原生離線提示／重試頁以改善首次開啟無網路時的體驗。
- **原因**：
  - 前端已遷移至專屬 Firebase Hosting 網域 `fit-app-58275.web.app`，可直接於網域根目錄放置 `/.well-known/assetlinks.json` 驗證，沒有寄宿子路徑（如 GitHub Pages）的網域權限問題。
  - TWA 底層為系統 Chrome，現有的 Google OAuth 登入、相機拍照、IndexedDB 照片儲存與 `sw.js` 離線快取可直接沿用、零改寫。
  - 網頁功能更新或修錯只需執行 `firebase deploy`，Android 端即可同步取得新版，無須每次重新打包送 Google Play 審核，且 APK/AAB 體積僅約 1–2 MB，能最快進入 14 天封閉測試驗證市場。
- **放棄的選項**：
  - Capacitor：雖可將 `dist/` 打進本機解決「首次安裝即斷網」白屏問題並使用 `@capacitor/local-notifications`，但 Google 禁止於 WebView 內執行網頁版 Google OAuth 登入，必須額外串接原生 Google Sign-In 外掛，且每次更新皆需重包 `.aab` 送審。
  - 借鑑同工作區 `clinic_app`（Flutter）改為 Flutter 薄殼或全原生重寫：Flutter WebView 薄殼同樣有 Google OAuth 橋接成本；全原生重寫工期過長，留待市場驗證後或日後需接 Google Play 原生內購／訂閱時再評估。

## 2026-12-14 前期免費開放的零月費成本控管與上架合規策略
- **決定**：早期免費公開期間嚴格將雲端與 API 營運成本壓在每月 $0（僅支付一次性 Google Play 開發者註冊費 US$25），實作重點包括：
  1. **免費版餐點照片改為純本機（IndexedDB）**：停止上傳或同步至 Firestore `users/{uid}/photos`，僅保留文字、熱量與三大營養素紀錄同步於 `users/{uid}/meals`；本機檢視與 AI 拍照估熱量（`/estimate`）照常運作（取捨為換機不跨裝置同步照片，且好友無法查看餐點照片）。
  2. **補齊 Google Play 上架合規頁與刪帳號流程**：於 Firebase Hosting 新增靜態隱私權政策頁 `privacy.html` 與獨立網頁刪除帳號頁 `delete-account.html`，並於 `cloud.js` 加入 App 內刪除帳號流程（清除 Firestore 個人及社交資料並刪除 Firebase Auth 帳號）。
  3. **收緊 AI 免費限額與準備後端搬遷**：對外開放前調降 `ai/app.py` 每日配額（`PER_USER`、`DAILY_LIMIT`），並於正式商用前將 `ai/` 從 Vercel Hobby 遷往免綁信用卡的 Render 免費版。
  4. **隔離個人信箱**：另建一組不含私人識別資訊的工作室／開發者專用免費 Gmail，供多個 App 共用於 Google Play 聯絡信箱與 `privacy.html`。
- **原因**：餐點照片最容易耗盡 Firebase Spark 免費額度（1 GiB 儲存空間與每月 10 GiB 輸出流量），停用雲端照片同步可避免免費開放後快速觸頂；同時符合 Google Play 強制要求的資料安全與雙軌帳號刪除規範。
- **放棄的選項**：
  - 免費版保留全量或「近 7 天滾動」餐點照片上雲：使用者明確選擇純本機存放，進一步歸零 Firestore 照片儲存與流量消耗。
  - 直接於 Google Play 商店與隱私權政策頁公開主要私人 Gmail：容易暴露個人帳號識別並收到大量垃圾郵件／釣魚信。

## 2026-12-14 暫緩 Google Play 上架，轉向寒假自建後端實戰（Home Server + PostgreSQL + Redis）
- **決定**：暫緩 Android TWA 打包、Google Play 14 天封閉測試與 Render 遷移，維持 `fit-app` 以 Firebase Hosting PWA（`https://fit-app-58275.web.app`）日常使用；寒假工程重心改為在舊 Acer Linux Home Server 上自建企業級後端（FastAPI + PostgreSQL + Redis + Docker Compose + CI + k6/Locust 壓測，詳見 `../寒假實習與後端實戰規劃.md`）。
- **原因**：相較於花費數週處理商店素材與 12 人封閉測試，為目標實習（LINE TECH FRESH、外商與一線科技廠）補齊關聯式資料庫設計、快取、同步衝突處理、Linux 維運、自動化測試與量化壓測數據的投資報酬率明顯更高；現有 Firebase Hosting PWA 已可免費且穩定供日常健身房使用。
- **暫緩／放棄的選項**：
  - 立即完成 Bubblewrap TWA 打包、AI 公開限流與 Google Play 送審：保留現已完成的前置合規頁（`privacy.html`、`delete-account.html`、純本機照片與刪帳號流程），待日後有需要時再重啟上架。

## 2026-12-16 只做網頁版，不上架 App Store / Google Play
- **決定**：Fit App 以網站形式公開，打開網址就能用。不做 TWA、不送審，上面 2026-12-14 的 Android 上架規劃不再進行。
- **影響**：電腦與手機瀏覽器都是正式版面；寬螢幕選單在左、內容兩欄（`desk.js`）。

## 2026-12-16 後端從 Vercel 搬到 Render 免費版
- **決定**：`ai/` 改用 `render.yaml` 部署到 Render 免費版（新加坡），取代上面「暫緩 Render 遷移」。
- **原因**：網站要開放給所有人用，Vercel Hobby 禁止商用。
- **取捨**：閒置 15 分鐘會休眠、醒來約 1 分鐘，前後端都加了處理；Render 不建議正式服務用免費版，人多了要升級。

## 2026-12-17 AI 功能維持名單制，不開放給大眾（Gemini 免費版）
- **決定**：AI 估算、InBody 辨識、AI 整理課表只給後端 `ALLOWED_EMAILS` 名單上的帳號；其他功能開放給所有人。不在名單上的人看不到 AI 入口（前端登入後呼叫 `POST /ai/check`，結果依帳號記在 `fitapp.aiok`）。
- **原因**：Gemini API 條款（https://aistudio.google.com/docs/terms，2026-03-23 版）對免費版規定：
  - 提供給歐洲經濟區、瑞士、英國的使用者時只能用付費版。
  - 不可送出敏感、機密或個人資料；內容會被用來改進 Google 產品，可能有人工審閱。
  - 使用者須滿 18 歲，API 用戶端不能以未成年人為對象或很可能被未成年人使用。
  開放給大眾（含國際生、可能的高中生）會違反前兩條和第三條；網站也無法真正查證年齡和所在地。
- **放棄的選項**：
  - 免費開放並在隱私權政策寫清楚：仍違反條款。
  - 付費開放：會產生費用，等有實際使用量再決定。
- **注意**：InBody 報告是健康資料，即使只給名單上的人，送進免費版也不符合「不可送個人資料」。要完全符合就得換付費版。

## 2026-12-29 起始課表用固定規則挑，不問地點、不用 AI
- **決定**：第一次設定只問「練多久」和「一週幾天」，App 用寫死的規則挑一種分法，想換再點「換一種」。
- **原因**：這個 App 要簡單、方便、好追蹤。固定規則每次結果一樣、離線能用、不花錢，也不受 AI 名單限制。
- **放棄的選項**：
  - 讓使用者一開始就選幾分化：新手看不懂名詞。
  - 問在哪裡練、有什麼器材：多一題，而大多數人在健身房；器材不同可以在訓練中「換動作」。

## 2026-12-29 每個動作各自的休息時間：先不做
- **決定**：整個 App 用同一個休息時間，訓練中可以 +30 秒或略過。
- **原因**：多一層設定，好處有限，跟「簡單」牴觸。

## 2026-12-29 內建常見食物表，不做條碼
- **決定**：App 內建約 4,100 樣台灣吃得到的食物，打名稱帶出熱量；便當、手搖、火鍋這類可以點選內容。表裡沒有的自己填一次，之後會跳出來。資料用衛福部食藥署的開放資料，便當、小吃這類用食材加總、標「約」。
- **原因**：拍照估熱量只有 AI 名單上的人能用，其他人只能自己填數字。內建表免費、離線能用、所有人都有。
- **放棄的選項**：
  - 掃條碼：台灣商品沒有免費又齊全的資料庫，掃不到的比掃到的多。
  - 塞在頁面裡一起下載：食物表有 600 KB，開 App 會變慢，所以另外在背後載入、存在手機裡。
  - 自己估連鎖店的數字：連鎖店只收店家公布的；只公布熱量的，蛋白質、碳水、脂肪依成分分配，寫在 `tools/foods/51_chains_more.txt` 的註解。
  - 把官方兩千多筆全放進去：名稱是檢驗用的（例如「小白菜(土植)(3月取樣)」），不好找，檔案也大。

## 2026-12-29 定案：不加新功能，只修問題
- **決定**：這一版之後只修使用者回報的問題。內建食物表是定案後唯一加的功能。
- **原因**：這個 App 要簡單、方便、好追蹤，再加會變繁瑣。

## 2026-12-30 引體、雙槓撐體把體重算進訓練量和進步
- **決定**：用（那天的體重＋加重）× 次數算訓練量；肌群進步把體重、加重和次數一起看。
- **原因**：只看加重的話，引體的訓練量是 0，多做幾下也不會反映在背部的進步。
- **取捨**：以前的紀錄也照新算法重算，所以本月訓練量會變大。給好友看的數字不含體重，跟自己看到的會不一樣。
- **放棄的選項**：伏地挺身、捲腹也算：只舉起一部分體重，比例要用猜的。
