# Fit App

A web page for logging workouts against the 推拉二分化 program (三天 · 40 min · 每天 10 組) and daily diet. It's built for phones and works offline. Signing in (Google or email) syncs records to Firebase so they survive a phone change.

Four tabs: **飲食** (today's meals and weight), **運動** (next workout and the live session), **統計** (訓練紀錄 / 動作進度 / 飲食體重) and **我的** (account, program, diet goals, settings, backup).

## 功能

- **運動**: Suggests which program day to do today by rotating through 跟推1 → 跟推2 → 跟拉2. The next-workout card lists each exercise with its sets × reps and current weight (heaviest set of the latest record, or the program's weight before the first workout). Weights and reps from last time fill in automatically, set by set, drop rows included (the first time: the weight saved in the program and the program's reps; after that always last time's reps, even if the program's target changed), so you just tap ✓ after each set. Changing a set's weight or reps changes the sets after it that aren't ticked yet, as you type. Each exercise can have a note of up to 200 characters (pin or seat settings, form cues); it shows on the exercise card during a workout, where tapping it edits it, and on the program page. Under 筆記, the 筆記 from the last time you did that day is shown. Drop sets show a 「↳ 遞減」 row under each set for the lighter weight and reps; one ✓ finishes the whole set, rest starts after it, and it still counts as one set (the drop's volume is included in totals). In 統計 → 動作進度, picking a muscle group opens 📊 分析 first: for the last 4 or 12 calendar weeks it shows weekly average sets (with the program's sets), total volume, how many workouts hit the group, bar charts of sets and volume per week, and each exercise's sets, volume and heaviest weight (tap one for its progress chart). 各部位 splits the group into parts (胸肌: 上胸, 中胸, 下胸; 背部: 背闊肌, 中背, 上斜方, 下背; 肩膀: 前、中、後三角; 二頭肌: 長頭, 短頭, 肱肌; 三頭肌: 長頭, 外側頭, 內側頭; 臀腿: 股四頭, 腿後, 臀部, 內收, 小腿; 核心: 腹直肌, 腹斜肌, 深層核心) with weekly sets against the program, volume and exercises; a part the program has but you didn't train shows 0. Each exercise's part is guessed from its 部位 and name, or set by hand under 細分部位 in the exercise editor. With 12 weeks only this week and the highest week are labelled; tap any column for its value. Muscle-group tabs wrap onto a second line instead of scrolling sideways. It shows numbers only, no advice. Switching programs keeps old exercises, and an imported exercise with the same name as an existing one reuses its id, so progress and analysis carry over. Switching programs (匯入, 還原成預設課表, or a backup's program) files the current one under 以前的課表 at the bottom of 我的課表; the 封存 button next to 匯入 (with the number of archived programs) does the same in one place: 封存，匯入新課表, 封存，改用預設課表 and the list, with the dates it was used and how many workouts; tap one to see it, 改回用這份 to switch back (the current one is filed in its place) or 移除 to drop it from the list. Records are never touched, so there's no need to clear data. Switching back to an archived program keeps its id, so the rotation picks up at the day after the last one you did with it, 上次 and the history filter only count that program's workouts (different programs may reuse day ids), progress curves continue, and weights prefill from your latest record of each exercise in any program. If another device switches programs, this device files its own program first so sync never drops one. The list syncs (`data/progs`) and is part of backups. Missed logging a workout? 補記之前的訓練 (under the program list) asks for the date, which day of the program and how many minutes; then you fill in sets as usual and 完成訓練 saves it on that date (at 18:00), in date order, without the rest timer. Weights prefill from the workouts before that date. Supersets become one 超級組 card: each round lists A and B with their weights and reps, and one ✓ finishes the whole round and starts the rest (tap again to undo); ＋ 加一輪 adds a set to every exercise in it.
  - Change the weight on one set and the remaining sets update to match.
  - Shows how last time went for each exercise and whether to try more weight (every set hit the target reps) or stay at the same weight.
  - 分享訓練成果 (統計 → 訓練紀錄, the finish screen, or 分享 inside any past session) draws the workout as one image in the current theme and opens the phone's share sheet (pick LINE). Choose 今天, 昨天, 本週 or 本月: a day lists every exercise and set; a week or month shows a calendar, sets per muscle group and totals. New records and other activities are included.
  - 我的 → 好友: add a friend with their 8-character code; they have to accept. Friends see which days you trained, the program day, sets, minutes, names of exercises with a new record, and other activities (last 35 days), never meals, body weight, photos, notes or the weight of each set. The data lives in `codes/{code}`, `links/{uidA_uidB}` and `shared/{uid}` (a summary the app writes only once you have a friend). `firestore.rules` must be published in the Firebase console first; until then the page says it isn't enabled and everything else works as before.
  - 便利貼 and stickers (好友 page): a short note (60 characters, gone after 24 hours) that friends see on your card, and a fixed set of 12 stickers (6 cheering, 6 teasing) to put on a friend's workout day, on their note, or as a poke (戳一下). There's no free-text messaging. Both are stored inside your own `shared/{uid}` summary (`note`, and `st[friendUid]`), so they need no extra rules. New ones show a toast, a red dot on 我的 and a 新 tag.
  - 其他運動日 in a program (編輯 → ＋ 其他運動日): pick which activities count (swim, dance, gym…) and optionally fix it to a weekday. On that day it is the suggested workout, logging it counts toward the weekly goal, and the rotation skips fixed days.
  - Checking off a set starts the rest timer. Set its length in 我的 → 運動 → 組間休息 (30 seconds to 5 minutes, 90 seconds by default). When it ends, a 休息結束 reminder pops up in the middle of the screen with the next set, beeps three times and vibrates; it stays until you tap it. 在背景也通知 (per phone) also sends a system notification if the app is in the background. iOS pauses a web app as soon as it goes to the background, so the app can't fire its own notification there. When the backend has a push key (`/health` says `"push": true`) and you're signed in to cloud sync with an account on the backend's `ALLOWED_EMAILS` list (checked via `POST /rest/check`), turning the switch on subscribes this phone to Web Push: each ✓ sends the rest length to the backend (`POST /rest`), which waits until the rest ends and pushes 休息結束，該上了！ with the next set; `sw.js` shows it and tapping it opens the workout. Skipping the rest, ticking again or ＋30 replaces the rest id stored in Firestore (`users/{uid}.rest`), and the backend only sends if the id still matches; if the app is open when the rest ends it cancels the push and shows its own reminder. On iPhone this needs iOS 16.4+ and the app opened from its home-screen icon (the switch says what's missing). Rests longer than 4 min 45 s are pushed at 4:45 (Vercel's free plan runs a request for at most 5 minutes). Without push, Android falls back to the app's own notification. With the switch on, 傳一則測試通知 checks permission, the service worker, the subscription and the account, asks the backend for a push in 10 seconds, and when you come back shows how far it got (the backend writes each step to `users/{uid}.restLog`: waiting, cancelled, sent or rejected with the push service's status).
  - Shows elapsed time against the 40-minute target, and the screen stays on during a workout.
  - New personal bests get highlighted when you finish, and you can tap how the workout felt.
- **飲食** (ported from 食光日記):
  - Daily calories against a target, today's and the weekly average deficit, and rings for protein, carbs and fat.
  - Day type sets the targets. In 我的 → 目標與日子類型 you can:
    - add, rename, recolor or delete day types (up to 8), each with its own TDEE, kcal and macro targets;
    - pick which type each weekday is;
    - choose what a day with a workout or other exercise becomes (or keep the weekday's type);
    - set specific future dates to a type.
  - Priority: a type picked by hand for that day > workout rule > weekday. Tap the day type on the 飲食 page to change one day.
  - Add or edit meals with meal type, name, sliders plus number boxes, and notes. Meals you've eaten before become quick picks, and it shows the calories implied by the macros.
  - Weight log: 記體重 sits next to 新增飲食紀錄; the summary card shows that day's weight (dashed when not logged).
  - Meal photos (camera or album), with a download button on the preview. **✨ AI 估算** under the photo fills in calories and macros from the picture (signed-in accounts only; the numbers stay editable).
  - The calorie slider moves in steps of 50 and the macro sliders in steps of 5. The number boxes accept any value.
- **其他運動** (運動 tab): log swimming, running, cycling, walking, hiking, yoga, dance, ball games or anything else with date, minutes, distance and intensity. Calories burned are estimated from MET × body weight × time. A day with any activity counts as a 訓練日 in the diet, and activities show up in 統計 · 訓練紀錄 and its calendar.
- **統計 · 訓練紀錄**: Sessions this week, a 12-week training calendar (columns are weeks, rows are weekdays, labeled with months and weekdays), and the details of each session (with delete).
- **統計 · 動作進度**: A line chart per exercise of the heaviest set or total volume, plus the best record and recent sessions.
- **統計 · 飲食體重**: Week or month overview: daily averages, calories against target, a stacked macro chart and a weight trend.
- **我的**: Account and sync, 我的課表 (program with editor, import, weekly sets per muscle group and design notes), 組間休息, 目標與日子類型 (diet goals), and backup export and import (import merges and never overwrites; paste the content or pick a file, and a program or program text goes to 匯入課表). The 運動 and 飲食 tabs only log; all setup lives here. 使用的功能 can turn 飲食紀錄 off for an account (synced): the 飲食 tab, the 飲食體重 stats and the diet goals disappear and the app opens on 運動; nothing is deleted, and turning it back on brings everything back. 外觀 switches between 簡約白 (warm white with a soft caramel glow at the top, white-edged cards with layered shadows and caramel buttons), 黑金 (black and metallic gold, with solid borders and bright text so it stays easy to read), 可愛動物 (cream and pink with paw prints and hearts, starring only Lulu the poodle and Mimi the cat (Lulu is on the left when they appear together). Section titles start with a paw, finished exercises get a paw stamp, and Mimi waits inside the rest timer ring. The mascots bob gently, and tapping one makes it hop and send up a heart. Mimi sits on today's workout card, their heads sit next to each page title and in messages, 我的 opens with a Lulu & Mimi banner, they take turns in the rest reminder and celebrate together when you finish a workout, and Lulu keeps empty pages company. On 飲食, Lulu sits on the day's summary card and Mimi says a line about how the day is going. On 統計, each view opens with a line from Mimi or Lulu based on your data (workouts left this week, the heaviest set of the chosen exercise, how many of the last 7 days have meals logged). During a workout, a line at the top follows your progress and Lulu sits on the 完成訓練 button. Lulu also sits on the 課表 title card. Their faces show as round avatars; images in `mascots/`, both PNGs), or 跟隨系統 (follows the phone's light or dark mode). In every theme the current tab sits in a small pill in the bottom bar. 字體大小 is 標準, 大 (default) or 特大. 主畫面圖示 picks 焦糖 (caramel dumbbell on white, the default), 黑金, Lulu & Mimi, or one of 5 colors (`icons/`); picking a theme switches it too (簡約白 → 焦糖, 黑金 → 黑金, 可愛動物 → Lulu & Mimi, 跟隨系統 leaves it). Old 玫瑰 and 奶油 choices and `?icon=rose`/`cream` links fall back to 焦糖. These three are saved on that phone only. Old links like `#today`, `#history` or `#plan` redirect to the new tabs.

## 加入主畫面

Once added to the home screen, it opens full-screen like an app.

To change the home-screen icon, pick a theme or an icon in 我的 → 外觀, then add the app to the home screen again (怎麼做 under the icons shows the steps). Phones don't let a web page change an icon that is already there. The color is also carried in the address (`?icon=gold`), so the new icon keeps it. On iPhone, each home-screen icon keeps its own data: sign in to cloud sync in the new one before deleting the old one. A service worker (`sw.js`) caches the page, so it still works offline in a gym with bad signal. When online, it always loads the latest version first.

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

Edit it in the app: 我的 → 我的課表 →「編輯」.

Or replace it with 我的 → 我的課表 →「匯入」:

- Paste a program in any format (notes, LINE, a web page) and tap 整理課表. The AI backend turns it into days, sets, reps, muscle groups and notes, and shows a preview before 套用課表 replaces the current program. This needs a signed-in account.
- Without signing in: 複製轉換指令 copies instructions and an example. Paste them into ChatGPT or Gemini with your program, then paste the JSON it returns back into the box. A program file, a backup file or a text file also works, here or with 匯入備份.
- Exercises with no unit get kg. Exercises with the same name as one in the current program keep its id, so progress carries on. Past records stay.
- The current weight of each exercise is kept (shown as a small tag in the preview). The first workout of an exercise starts at that weight; after that, last time's weights take over. On the 課表 page (and in archived programs) the tag shows the heaviest set of your latest record with its date, and drop rows show that record's drop weights; until an exercise has a record it shows the program's weight. In 編輯 (and 編輯動作) each exercise has a 目前重量 field filled with that weight; changing it makes the next workout start every set at the new weight (reps still from last time) and the 課表 page shows it tagged 已改, until a newer workout takes over. Re-importing a program keeps each same-name exercise's own note (the imported note is added after it) and a changed weight; notes the AI reads from the program (pin settings, form cues) go on the exercise, up to 200 characters. Notes lost to an earlier import are recovered once from 以前的課表. The import box has 📝 只補上動作備註（課表不換）, which shows a list of the notes it will add (the full preview also has the same option as 只更新動作備註): it copies the imported notes onto the matching exercises of the current program (same name, treating 測 and 側 as the same, or the same position on the matching day with a similar name), merges notes that differ by day, keeps your own notes first, and changes nothing else. Drop sets written like 6*8+2*10 and supersets come through too. If the program only lists muscle groups and set counts, the AI picks a common exercise for each and marks it 「AI 挑的動作」.

Each exercise has its own weight unit (kg / lb). Pick it next to the exercise in the editor, or tap the unit inside a weight field during a workout. If older records of that exercise used the other unit, the app asks once: they were really this unit (relabel, numbers unchanged) or the other one (keep them and convert for display).

- Add, remove or reorder days and exercises, adjust sets and reps, pick a color per day, and edit the program notes. Each exercise can get a drop set (＋ 遞減組, with its reps) or be paired with the next one as a superset (跟下一個做超級組). The 課表 page shows drops under the sets and frames supersets.
- Program items are `[exerciseId, sets, reps]` with an optional 4th element `{ drop: [{ r, w? }], ss: true }`; sessions store drop segments per set as `d: [{ w, r }]` and `ss: true` on superset items.
- Renaming an exercise applies everywhere, including past records. Picking an existing exercise from the library keeps its progress history connected.
- Changes save automatically. 「還原成預設課表」 restores the default program from `program.js` and keeps the names of exercises you added yourself.

`program.js` is only the default program loaded the first time the app opens. After that, the program lives on the phone, so each phone can have its own program.

## AI 估算後端

`ai/` is a small FastAPI backend on Vercel that holds the Gemini key and checks the Firebase login. Deployment steps and settings are in [ai/README.md](ai/README.md). Its tests: `cd ai && pytest test_app.py`.

## 資料

Records and the program are stored in the browser's `localStorage` under the key `gymlog.v1`. They live only in that browser on that phone, so export a backup regularly. A backup includes the program, and when importing you choose whether to apply it.
