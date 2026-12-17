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

### 需要先裝

- Python 套件：`pip install playwright pillow` 和 `ai/requirements.txt`
- Google Chrome（測試用 `channel="chrome"`）
- Node.js（用 `npx` 跑 firebase-tools 13.35.1）
- Java 21（Firebase 模擬器要用）

### 寫新的測試

檔名 `e2e_<名稱>.py`，開頭 `from common import *`，裡面有開一支手機（`device`）、註冊（`sign_up`）、讀雲端資料（`remote_docs`）、`check` 等。要用假的後端的話，在 `run.py` 的 `NEEDS` 加上測試名稱。

**不要放真的個人資料**（真的 email、匯出的紀錄、InBody 報告）：這個 repo 是公開的。帳號一律用 `@test.dev`。

### 還沒解決（2026-12-17 搬進專案時）

- `e2e_drop_ss`：超級組勾完一輪，偶爾沒開始休息計時。單獨跑都通過，整批跑時失敗過 2 次，原因還在查，可能是 App 真的有問題。
- `e2e_actday`：截圖那一刻畫面剛好重畫（Element is not attached to the DOM），是測試時機的問題。
- `e2e_welcome`：登入視窗沒出現，還沒看畫面確認是測試過時還是功能問題。
