# 身體組成（`body.js`）

## 職責
統計 → 身體組成：拍 InBody 報告、AI 讀數字、使用者核對後儲存，看最近一次、跟上次的差異與趨勢；也能手動輸入、修改、刪除。

## 對外介面
- `cleanBody(b)`、`bodyList()`、`bodyHtml()`、`bodyIssues(v)`，資料在 `state.body`：`{ 'YYYY-MM-DD': { kg, smm, fat, pbf, … } }`，一天一筆。
- `body-*` 動作由本檔自己的監聽器處理。

## 依賴
- `diet.js`（`AI_URL`、`aiOn`、`diet`、`todayKey`）、`app.js`（`state`、`lineChartHtml`、`openModal` 等）、後端 `POST /inbody`。
- 被依賴：`app.js`（統計分頁、備份匯入、清除）、`cloud.js`（同步）。

## 關鍵設計
- **AI 的結果一定要核對才存**：`bodyIssues()` 用報告數字彼此的關係（脂肪重÷體重＝體脂率、體重−脂肪＝除脂體重、四項加總＝體重）找出讀錯的欄位並標紅。
- **照片不存**：只在核對視窗裡顯示，不進 IndexedDB、localStorage 或雲端。報告上的 ID 常是電話。
- **一天一份雲端文件**：整包存一份時，兩台離線新增後會互相蓋掉。
- **不分享給好友**：`social.js` 的摘要不含 `state.body`。

- **貼上文字自動填（不用我們的 AI、不用登入）**：多數人是把報告丟給自己常用的 AI，再整段貼上來。`parseBodyText()` 在手機上直接認名稱和數字：`BODY_WORDS` 是各欄位的各種寫法（中英文），`null` 那一列是「長得像但不是」的（目標體重、體重控制、身高…），要先認走才不會被當成體重；各部位用 `BODY_PART_WORDS`，同一行有「肌肉／脂肪」就照字認，沒有就看前面標題或表頭的欄位順序；後面接 % 的數字不當公斤。貼上的文字不保存，也一樣要核對才存。`BODY_PROMPT` 是給使用者複製去問 AI 的指令（要求不列 ID、姓名、電話）。新增寫法時在 `tests/e2e/e2e_body.py` 補例子。

- **變化圖與對照**：圖上面一句話（現在多少、跟第一次比、最高最低），8 個點以內每個點都寫數字（`lineChartHtml` 的 `labels`）。`bodyMetric` 可以是任何欄位：「其他數字」「各部位」有兩筆以上的數字是按鈕，點了換成看它的圖。好壞方向在 `BODY_UP`／`BODY_DOWN`（肌肉類變多、脂肪類變少是綠的；體重、BMI 不分）。「所有紀錄」一列一次、四個主要數字並排，▲▼ 是跟前一次比。

## 注意事項
- 欄位的合理範圍在 `body.js` 的 `BODY_FIELDS` 和 `ai/app.py` 的 `BODY_RANGE` 各有一份，要一起改。
- repo 是公開的：測試與文件不要放真實的報告數字。
