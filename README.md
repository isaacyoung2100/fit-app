# 健身日誌 gym-log

A web page for logging workouts against the 推拉二分化 program (三天 · 40 min · 每天 10 組). It's built for phones and runs entirely in the browser: no backend, no account.

## 功能

- **訓練**: Suggests which program day to do today by rotating through 跟推1 → 跟推2 → 跟拉2. Weights from last time fill in automatically, so you just tap ✓ after each set.
  - Change the weight on one set and the remaining sets update to match.
  - Shows how last time went for each exercise and whether to try more weight (every set hit the target reps) or stay at the same weight.
  - Checking off a set starts the rest timer (90 seconds by default), which beeps and vibrates when it ends.
  - Shows elapsed time against the 40-minute target, and the screen stays on during a workout.
  - New personal bests get highlighted when you finish, and you can tap how the workout felt.
- **紀錄**: Sessions this week, a 12-week training calendar, and the details of each session (with delete).
- **進度**: A line chart per exercise of the heaviest set or total volume, plus the best record and recent sessions.
- **課表**: The program, the weekly set count per muscle group (calculated from the program automatically), and the design notes.
- **設定**: kg / lb, rest time, and backup export and import (import merges and never overwrites).

## 開發

```powershell
python -m http.server 8031
```

Then open http://localhost:8031.

## 打包成單一檔案

```powershell
python build.py
```

This writes `dist/index.html`, a single self-contained file. You can put it on GitHub Pages, Netlify or Cloudflare Pages, open it in the phone's browser and tap **加入主畫面**.

## 換課表

Edit `program.js` only:

- `exercises` lists the exercises. The ids tie them together, so if the same exercise appears on different days its progress is combined.
- `days` lists each day's `[動作 id, 組數, 目標次數]`.

## 資料

Data is stored in the browser's `localStorage` under the key `gymlog.v1`. It lives only in that browser on that phone, so export a backup regularly.
