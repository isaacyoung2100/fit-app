"""匯入備份：貼上文字（備份 / 課表 JSON / 課表文字 / 空白）"""
import nowelcome  # noqa: F401
import json
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(500)
    d0 = P.evaluate("prog().days[0]")
    backup = {"version": 1, "unit": "kg", "sessions": [{"id": "pasted1", "dayId": d0["id"], "unit": "kg", "startedAt": 1765000000000, "endedAt": 1765001800000,
              "items": [{"exId": d0["items"][0][0], "target": 10, "sets": [{"w": 50, "r": 10}]}]}], "activities": []}
    def open_import():
        P.click("[data-tab=me]"); P.click("[data-action=import]"); P.wait_for_selector("#di-text")
    open_import()
    P.locator("#modal").screenshot(path=OUT / "paste_import.png")
    P.click("[data-action=data-import-go]")
    check("先把內容貼上來" in P.inner_text("#di-msg"), "empty paste message")
    P.fill("#di-text", json.dumps(backup)); P.click("[data-action=data-import-go]")
    P.wait_for_selector("[data-confirm='1']"); check("1 筆運動紀錄" in P.inner_text("#modal"), "backup paste asks to import")
    P.click("[data-confirm='1']"); P.wait_for_timeout(300)
    check(any(s["id"] == "pasted1" for s in P.evaluate("state.sessions")), "pasted backup imported")
    open_import()
    P.fill("#di-text", '```json\n{"title":"貼上的課表","exercises":{"sq":{"name":"深蹲","group":"臀腿"}},"days":[{"id":"a","name":"腿","items":[["sq",5,5]]}]}\n```')
    P.click("[data-action=data-import-go]"); P.wait_for_selector("[data-action=plan-import-apply]")
    check("貼上的課表" in P.inner_text("#modal h2"), "program JSON paste → preview")
    P.keyboard.press("Escape"); P.wait_for_timeout(200)
    open_import()
    P.fill("#di-text", "推1\n臥推 4×8\n側平舉 3×15"); P.click("[data-action=data-import-go]"); P.wait_for_selector("#pi-text")
    check(P.input_value("#pi-text").startswith("推1"), "text paste → 匯入課表")
    P.keyboard.press("Escape"); P.wait_for_timeout(200)
    open_import()
    P.fill("#di-text", "{亂碼"); P.click("[data-action=data-import-go]"); P.wait_for_timeout(300)
    check(P.locator("#pi-text").count() == 1, "short junk goes to 匯入課表 box (AI decides)")
    check(not errors, f"no errors {errors}")
print("FAILS:", fails)
