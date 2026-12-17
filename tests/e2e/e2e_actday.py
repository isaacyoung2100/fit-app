"""課表的其他運動日：新增、選種類、固定週幾、記錄、算次數、輪流"""
import nowelcome  # noqa: F401
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for th in ("cute", "dark"):
        c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
        P.goto(URL); P.evaluate(f"localStorage.clear(); localStorage.setItem('fitapp.theme', '{th}')"); P.reload(); P.wait_for_timeout(400)
        n0 = P.evaluate("prog().days.length")
        P.evaluate("tab='me'; meView='plan'; planEditing=true; render(); true")
        P.click("[data-action=day-add-act]"); P.wait_for_timeout(200)
        check(P.evaluate("prog().days.length") == n0 + 1 and P.evaluate("isActDay(prog().days.at(-1))"), "act day added")
        card = P.locator(".act-day-edit").last
        card.locator("[data-v=gym]").click(); P.wait_for_timeout(100)   # 關掉健身
        P.locator(".act-day-edit").last.locator("[data-v=yoga]").click(); P.wait_for_timeout(100)
        check(P.evaluate("prog().days.at(-1).act.types") == ["swim", "yoga", "dance"], "types toggled " + str(P.evaluate("prog().days.at(-1).act.types")))
        P.locator("[data-pe=day-name]").last.fill("和朋友運動")
        wd = P.evaluate("new Date().getDay()")
        P.locator("[data-pe=day-wd]").last.select_option(str(wd)); P.wait_for_timeout(100)
        check(P.evaluate("prog().days.at(-1).act.wd") == wd, "weekday saved")
        P.wait_for_timeout(300); P.locator(".act-day-edit").last.scroll_into_view_if_needed(); P.locator(".act-day-edit").last.locator("xpath=..").screenshot(path=OUT / f"actday_edit_{th}.png")  # 等改完的畫面重畫好再截
        P.reload(); P.wait_for_timeout(400)
        check(P.evaluate("prog().days.at(-1).act") == {"types": ["swim", "yoga", "dance"], "wd": wd}, "survives reload")
        # 今天就是那天 → 首頁建議它
        P.evaluate("tab='train'; render(); true"); P.wait_for_timeout(200)
        check("和朋友運動" in P.inner_text(".hero") and "今天" in P.inner_text(".hero-tag"), "hero suggests it today")
        P.screenshot(path=OUT / f"actday_hero_{th}.png")
        P.click(".hero"); P.wait_for_timeout(200)
        types = P.eval_on_selector_all("#act-types .act-type", "els => els.map(e => e.dataset.v)")
        check(types == ["swim", "yoga", "dance", "other"], f"form lists the day's types {types}")
        P.click("#act-types [data-v=dance]"); P.fill("#act-min", "60"); P.screenshot(path=OUT / f"actday_form_{th}.png")
        P.click("[data-action=act-save]"); P.wait_for_timeout(200)
        a = P.evaluate("state.activities.at(-1)")
        check(a["dayId"] == P.evaluate("prog().days.at(-1).id") and a["programId"] == P.evaluate("prog().id") and a["type"] == "dance", "activity tied to the day")
        check(P.evaluate("weekDone()") == 1 and "和朋友運動" not in P.inner_text(".hero"), "counts this week; hero moves on")
        check(P.evaluate("nextDayId()") == P.evaluate("prog().days[0].id"), "rotation skips the fixed day")
        # 輪流：重訓一次之後到下一天
        P.evaluate("state.sessions.push({ id: 'x1', dayId: prog().days[0].id, programId: prog().id, unit: 'kg', startedAt: Date.now() - 3e6, endedAt: Date.now() - 1e6, items: [{ exId: prog().days[0].items[0][0], target: 10, sets: [{ w: 20, r: 10 }] }] }); saveState(); render(); true")
        check(P.evaluate("nextDayId()") == P.evaluate("prog().days[1].id") and P.evaluate("weekDone()") == 2, "next lifting day; count 2")
        # 不固定：一起輪
        P.evaluate("prog().days.at(-1).act.wd = null; state.sessions.push({ id: 'x2', dayId: prog().days.at(-2).id, programId: prog().id, unit: 'kg', startedAt: Date.now() + 1000, endedAt: Date.now() + 2000, items: [{ exId: prog().days.at(-2).items[0][0], target: 10, sets: [{ w: 20, r: 10 }] }] }); saveState(); render(); true")
        check(P.evaluate("nextDayId()") == P.evaluate("prog().days.at(-1).id"), "unfixed act day joins the rotation")
        # 統計：日曆的顏色、訓練紀錄
        P.evaluate("tab='data'; dataView='train'; render(); true")
        check(P.locator(".heat i.today.on.act").count() == 0 and P.locator(".heat i.today.on").count() == 1, "calendar uses the day color")
        check(P.inner_text(".stats .stat").replace("\n", "").startswith("3"), "本週訓練 " + P.inner_text(".stats .stat").replace("\n", ""))
        # 課表頁
        P.evaluate("tab='me'; meView='plan'; planEditing=false; render(); true"); P.wait_for_timeout(200)
        P.locator(".act-day-types").scroll_into_view_if_needed(); P.locator(".act-day-types").locator("xpath=..").locator("xpath=..").screenshot(path=OUT / f"actday_plan_{th}.png")
        check("💃" in P.inner_text("#view"), "plan page shows the types")
        # 補記不列它
        P.evaluate("tab='train'; render(); openBackfill(); true")
        check("和朋友運動" not in P.inner_text("#bf-days"), "backfill lists lifting days only")
        P.evaluate("closeModal(); true")
        # 舊的其他運動：不受影響
        P.evaluate("openActivityForm(); true"); check(P.locator("#act-types .act-type").count() == 10, "plain form lists all types incl 健身")
        c.close()
print("errors", errors, "FAILS", fails)
