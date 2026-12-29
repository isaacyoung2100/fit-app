"""End-to-end check of the in-app program editor on a phone-sized viewport."""
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:8031/"
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

t = int(time.time() * 1000) - 3 * 86400000
OLD = {"version": 1, "unit": "kg", "restSec": 90, "active": None, "sessions": [
    {"id": "old1", "dayId": "push1", "programId": "20261201", "unit": "kg", "startedAt": t, "endedAt": t + 35 * 60000,
     "note": "", "mood": 3, "items": [{"exId": "leg-press", "target": 10, "sets": [{"w": 30, "r": 10}] * 3}]},
]}

errors = []
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              is_mobile=True, has_touch=True, color_scheme="light")
    ctx.add_init_script("localStorage.setItem('fitapp.welcome','off')"); page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.on("dialog", lambda d: d.accept())

    # 舊格式資料（沒有 program 欄位）
    page.goto(URL)
    page.evaluate("d => localStorage.setItem('gymlog.v1', JSON.stringify(d))", OLD)
    page.goto(URL + "#train")
    page.reload()
    assert page.locator("[data-action=me-view]").count() == 0, "運動頁不再有課表入口"
    page.click("[data-tab=me]")
    page.click("[data-action=me-view][data-v=plan]")
    assert page.inner_text("#title") == "課表"
    assert page.evaluate("state.sessions.length") == 1
    page.screenshot(path=OUT / "1_plan_view.png", full_page=True)

    page.click("[data-action=plan-edit]")
    page.screenshot(path=OUT / "2_editor.png", full_page=True)

    # 改第一天名稱、組數 +1、刪掉最後一個動作
    page.evaluate("meOpen = 'all'; render()")  # 編輯頁平常是收起來的，這裡全部展開來改
    page.fill("[data-pe=day-name][data-d='0']", "臀腿背日")
    page.click("[data-action=item-step][data-d='0'][data-i='0'][data-k='1'][data-v='1']")
    page.click("[data-action=item-del][data-d='0'][data-i='3']")
    page.click("[data-confirm='1']")

    # 新增一天 + 新動作
    page.click("[data-action=day-add]")
    page.click("[data-action=item-add][data-d='3']")
    page.screenshot(path=OUT / "3_add_modal.png")
    page.fill("#ef-name", "保加利亞分腿蹲")
    page.select_option("#ef-group", "臀腿")
    page.click("[data-action=item-new][data-d='3']")
    # 再從動作庫選一個既有動作
    page.click("[data-action=item-add][data-d='3']")
    page.click("[data-action=item-pick][data-d='3'][data-id='hip-thrust']")

    # 改動作名稱（全域）
    page.click("[data-action=ex-edit][data-id='leg-press']")
    page.fill("#ef-name", "腿推機（45度）")
    page.click("[data-action=ex-save]")
    page.screenshot(path=OUT / "4_editor_after.png", full_page=True)

    page.click("[data-action=plan-done] >> nth=0")
    page.screenshot(path=OUT / "5_plan_after.png", full_page=True)

    # 重新整理後仍在
    page.reload()
    prog = page.evaluate("JSON.parse(localStorage.getItem('gymlog.v1')).program")
    d0 = prog["days"][0]
    assert d0["name"] == "臀腿背日", d0
    assert d0["items"][0] == ["leg-press", 4, 10], d0["items"][0]
    assert len(d0["items"]) == 3, d0["items"]
    assert len(prog["days"]) == 4
    d3 = prog["days"][3]
    assert [prog["exercises"][i[0]]["name"] for i in d3["items"]] == ["保加利亞分腿蹲", "臀推機"], d3
    assert prog["exercises"]["leg-press"]["name"] == "腿推機（45度）"
    assert d3["color"] == 3, d3

    # 訓練頁：四張卡、本週 /4
    page.goto(URL + "#train")
    page.screenshot(path=OUT / "6_train.png", full_page=True)
    assert page.locator(".hero").count() + page.locator(".day-row").count() == 4
    assert page.locator(".week-ring").get_attribute("aria-label").endswith("/ 4 次")

    # 開新的一天來練：會出現新動作
    page.click("[data-action=start][data-day='%s']" % d3["id"])
    assert "保加利亞分腿蹲" in page.inner_text("#view")
    page.click("#si-cancel")  # 什麼都還沒填：直接取消，不用再問
    assert page.evaluate("state.active") is None

    # 紀錄：舊紀錄顯示改過的天名（天還在 → 用現在的名字）
    page.goto(URL + "#history")
    hist = page.inner_text("#view")
    assert "臀腿背日" in hist, hist[:300]
    assert "有訓練" in hist  # 4 天 > 3 → 日曆改單色
    page.screenshot(path=OUT / "7_history.png", full_page=True)

    # 刪掉第一天：舊紀錄改顯示當時的名字
    page.goto(URL + "#plan")
    page.click("[data-action=plan-edit]")
    page.evaluate("meOpen = 'all'; render()")
    page.click("[data-action=day-del][data-d='0']")
    page.click("[data-confirm='1']")
    page.click("[data-action=plan-done] >> nth=0")
    page.goto(URL + "#history")
    assert "跟推1" in page.inner_text("#view")

    # 進度頁：改名後的動作仍有舊紀錄
    page.goto(URL + "#progress")
    page.click(".grp[data-v='臀腿']")  # 進度頁預設先看總覽，點肌群才列出動作
    assert "腿推機（45度）" in page.inner_text("#view")

    # 備份 round-trip：匯出的 JSON 有 program
    exported = page.evaluate("JSON.stringify({...state, active: null})")
    assert "保加利亞分腿蹲" in exported

    # 幫我配一份新的
    page.goto(URL + "#plan")
    page.click("[data-action=plan-edit]")
    page.click("[data-action=plan-pick]")
    page.click("[data-action=su-next]")
    page.click("[data-action=su-finish]")
    prog = page.evaluate("JSON.parse(localStorage.getItem('gymlog.v1')).program")
    assert [d["name"] for d in prog["days"]] == ["全身 A", "全身 B", "全身 C"]
    assert "保加利亞分腿蹲" in json.dumps(prog["exercises"], ensure_ascii=False)  # 自訂動作名稱保留

    # 深色模式截一張編輯畫面
    dark = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                               is_mobile=True, has_touch=True, color_scheme="dark")
    dark.add_init_script("localStorage.setItem('fitapp.welcome','off')"); dp = dark.new_page()
    dp.goto(URL + "#plan")
    dp.click("[data-action=plan-edit]")
    dp.screenshot(path=OUT / "8_editor_dark.png")

    page.evaluate("localStorage.removeItem('gymlog.v1')")
    browser.close()

print("errors:", errors)
print("ALL OK" if not errors else "HAS ERRORS")
