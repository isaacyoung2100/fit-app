# 電腦版版面（`desk.js`、`style.css` 後段）

## 職責
電腦寬度把底部選單移到最上面一條，內容 960px 置中、一區一區往下排；飲食、運動換成儀表板，統計、我的、好友加上頁首和焦點卡。手機版和主畫面版不受影響。

## 斷點
- **≥ 900px 且高度 ≥ 480px**：電腦版（CSS 的 media query 和 `desk.js` 的 `deskMq` 同一條）。
- 高度不到 480px（手機橫放）維持手機版。
- 視窗跨過 900px 會重畫（`render()`）；正在打字或開著視窗時不重畫，以免丟掉輸入。

## 關鍵設計
- **上方選單**：`.tabbar` 在電腦上固定在最上面（`--nav` 64px）：左邊 App 圖示和名字、中間五個分頁、右邊帳號（`#side-acct`，`cloud.js` 的 `paintSide()` 更新）。內容寬 `--page`：一般 960px、「我的」760px、訓練中／編輯課表／看某個好友 680px（`body.desk-one`）。
- **飲食、運動**：`renderDiet()`、`pickerHtml()` 在 `deskView()` 為真時改輸出 `dietDeskHtml()`、`trainDeskHtml()`（desk.js）。
- **統計、我的、好友**：照手機的畫法，`deskLayout()` 在最上面插入 `deskHeadHtml()` 的頁首和焦點卡；有 `.dk-head` 時 body 加 `dk-page`，藏起原本的頁首。
- **圖表**：電腦上畫寬一點（`lineChartHtml` 和飲食長條圖的寬度 700，手機 340），字不會跟著放大。
- **emoji**：介面文字的 emoji 用 `emo()` 包起來，電腦上不輸出，手機一字不差。
- 設計規則見 `docs/modules/workout-and-core.md` 的「電腦網頁版的外觀」。

## 注意事項
- 改電腦版之後要確認手機沒變：把上一次提交 `git archive` 出來，兩邊用 390 寬和橫放 844 寬逐頁截圖比對，三個主題都要一樣。
- 測試：`tests/e2e/e2e_desk.py`、`tests/e2e/e2e_desk_friends.py`（其他測試都是手機尺寸）。
