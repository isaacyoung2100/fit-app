# 測試

## 後端（不用開任何東西）

```
cd ai
python -m pytest -q test_app.py
```

不會真的呼叫 Gemini、Google 登入或推播服務。

## 瀏覽器測試（`tests/e2e/`）

用真的 Chrome 打開網站，在 Firebase 模擬器上註冊、記錄、同步、加好友、用 AI（假的）。

```
python tests/e2e/run.py              # 全部（約 30–60 分鐘）
python tests/e2e/run.py e2e_flow     # 只跑某幾個
```

`run.py` 會自己開好要用的東西，跑完全部關掉：

| 什麼 | 位置 |
|---|---|
| 網站（直接讀專案資料夾） | http://localhost:8031 |
| 建置好的 `dist/`（`e2e_sync_guard` 用） | http://127.0.0.1:8033 |
| Firebase 模擬器（登入、資料庫） | 9099、8089 |
| 假的 AI 後端（`ai_server.py`） | 8790 |
| 假的推播後端（`push_server.py`） | 8791 |

模擬器的規則就是專案的 `firestore.rules`，只把管理者換成 `admin@test.dev`、AI 次數的指紋換成假鑰匙的。

結果：每個測試一行 `ok` 或 `FAIL`，詳細輸出和截圖在 `tests/e2e/out/`（不進 git）。

### 沒過的時候先看這幾個

- **等不到「用 Email 登入」（`cloud-email`）**：登入元件每次都要從 Google 的網站下載，下載卡住時所有要登入的測試會一起沒過，紀錄裡會寫 `sign_up stuck: 雲端同步載入中…`。過一陣子重跑那幾個；換成本機的同一份檔案時，71 項全過。
- **`e2e_auto` 的「toast slides in」**：剛開的瀏覽器第一次畫面很慢，量不到動畫。單獨重跑；2026-12-29 比過新舊版，動畫一樣。
- 其他的不要當成偶發：2026-12-29 `e2e_review` 只差 1px，就是真的改壞了。

### 需要先裝

- Python 套件：`pip install playwright pillow` 和 `ai/requirements.txt`
- Google Chrome（測試用 `channel="chrome"`）
- Node.js（用 `npx` 跑 firebase-tools 13.35.1）
- Java 21（Firebase 模擬器要用）

### 寫新的測試

檔名 `e2e_<名稱>.py`，開頭 `from common import *`，裡面有開一支手機（`device`）、註冊（`sign_up`）、讀雲端資料（`remote_docs`）、`check` 等。要用假的後端的話，在 `run.py` 的 `NEEDS` 加上測試名稱。

**不要放真的個人資料**（真的 email、匯出的紀錄、InBody 報告）：這個 repo 是公開的。帳號一律用 `@test.dev`。

### 2026-12-17 搬進專案時修掉的三個

- `e2e_welcome`：App 真的有問題。網路慢時雲端同步的程式還沒載完，登入視窗一直停在「載入中」。現在會自己等載好再換成登入按鈕，測試也加了「cloud.js 晚 3 秒到」的情況。
- `e2e_actday`：截圖那一刻畫面剛好重畫，測試先等 0.3 秒再截。
- `e2e_drop_ss`：整批跑時偶爾休息計時還沒開始就檢查，改成最多等 3 秒。單獨跑 5 次都通過，沒找到 App 的問題。
