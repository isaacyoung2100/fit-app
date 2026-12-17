"""遞減組、超級組"""
import nowelcome  # noqa: F401
import json
from common import *  # noqa: F401,F403
E = lambda n, g, w=0: {"name": n, "muscle": "", "group": g, "unit": "kg", **({"w": w} if w else {})}
PROG = {"title": "測試課表", "subtitle": "", "exercises": {
  "raise": E("上斜坐姿側平舉", "肩膀", 6), "pullup": E("引體向上", "背部"), "curl": E("啞鈴彎舉", "二頭肌", 10), "row": E("划船", "背部", 40)},
  "days": [{"id": "d1", "name": "推1", "focus": "肩", "items": [
    ["raise", 2, 8, {"drop": [{"r": 10, "w": 2}]}], ["pullup", 2, 6, {"ss": True}], ["curl", 2, 10], ["row", 1, 10, {"ss": True}]]}],
  "notes": []}
J = json.dumps(json.dumps(PROG, ensure_ascii=False), ensure_ascii=False)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for theme in ("cute", "light"):
        c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2 if theme == "cute" else 1)
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
        P.goto(URL); P.evaluate(f"localStorage.clear(); localStorage.setItem('fitapp.theme', '{theme}')"); P.reload(); P.wait_for_timeout(400)
        P.evaluate(f"showPlanPreview(programFromJson({J})); true"); P.wait_for_timeout(300)
        pv = P.inner_text("#modal")
        if theme == "cute":
            check("遞減 2 kg × 10" in pv and "超級組" in pv, "preview shows drop and superset")
            row = P.evaluate("prog().days")  # not applied yet
        P.click("[data-action=plan-import-apply]"); P.wait_for_timeout(300)
        d = P.evaluate("prog().days[0].items")
        if theme == "cute":
            check(d[0][3] == {"drop": [{"r": 10, "w": 2}]} and d[1][3] == {"ss": True} and len(d[2]) == 3 and len(d[3]) == 3, f"program keeps opts, last ss dropped {d}")
        P.evaluate("window.scrollTo(0,0)"); P.wait_for_timeout(200)
        P.screenshot(path=OUT / f"ds_plan_{theme}.png", full_page=True)
        # 開始訓練
        P.click("[data-tab=train]"); P.evaluate("startSession('d1'); true"); P.wait_for_timeout(400)
        a = P.evaluate("state.active.items")
        if theme == "cute":
            check(a[0]["sets"][0]["w"] == 6 and a[0]["sets"][0]["d"] == [{"w": 2, "r": 10}], "drop prefilled from program")
            check(a[1].get("ss") and not a[2].get("ss") and not a[3].get("ss"), "live superset flags")
            check(P.locator(".ss-card").count() == 1 and P.locator(".ex-card").count() == 3 and P.locator(".ex-num").all_inner_texts() == ["1", "2", "3"], "superset is one card, numbered in order")
            check(P.locator(".set-drop").count() == 2, "drop rows shown")
        P.screenshot(path=OUT / f"ds_session_{theme}.png", full_page=True)
        if theme != "cute":
            c.close(); continue
        # 遞減沒填重量 → 不給打勾
        P.fill(".set-drop[data-i='0'][data-s='0'] input[data-field=dw]", "")
        P.dispatch_event(".set-drop[data-i='0'][data-s='0'] input[data-field=dw]", "input")
        P.click(".set[data-i='0'][data-s='0'] .tick"); P.wait_for_timeout(200)
        check(not P.evaluate("state.active.items[0].sets[0].done") and "遞減的重量" in P.inner_text("#toast"), "drop weight required")
        P.fill(".set-drop[data-i='0'][data-s='0'] input[data-field=dw]", "3")
        P.dispatch_event(".set-drop[data-i='0'][data-s='0'] input[data-field=dw]", "input")
        P.dispatch_event(".set-drop[data-i='0'][data-s='0'] input[data-field=dw]", "change")
        check(P.evaluate("state.active.items[0].sets[1].d[0].w") == 3, "drop weight carries to later sets")
        for s in (0, 1):
            P.click(f".set[data-i='0'][data-s='{s}'] .tick"); P.wait_for_timeout(200)
        P.evaluate("stopRest(); true")
        # 超級組：一張卡、每一輪一個勾
        check(P.locator(".ss-card").count() == 1 and P.locator(".ss-card .ss-round").count() == 2
              and P.locator(".ss-card .tick").count() == 2, "superset: one card, one tick per round")
        P.evaluate("state.active.items[1].sets.forEach((s) => s.w = 0); saveState(); $('#ex-list').innerHTML = exListHtml(); true")
        P.click("[data-action=tick-round][data-s='0']"); P.wait_for_timeout(300)
        wait(lambda: P.evaluate("rest !== null"), 3)  # 電腦忙的時候畫面會慢一點
        st = P.evaluate("[state.active.items[1].sets[0].done, state.active.items[2].sets[0].done, rest !== null]")
        check(st == [True, True, True], f"one tick finishes A1 and B1, then rest {st}")
        check("超級組第 2 輪" in P.inner_text("#rest-next"), "rest shows next round")
        P.click("[data-action=tick-round][data-s='0']"); P.wait_for_timeout(300)
        check(P.evaluate("[state.active.items[1].sets[0].done, state.active.items[2].sets[0].done]") == [False, False], "tick again undoes the round")
        P.click("[data-action=tick-round][data-s='0']"); P.wait_for_timeout(300)
        P.evaluate("stopRest(); state.active.items[2].sets[1].w = null; saveState(); $('#ex-list').innerHTML = exListHtml(); true")
        P.click("[data-action=tick-round][data-s='1']"); P.wait_for_timeout(300)
        check(not P.evaluate("state.active.items[1].sets[1].done") and "啞鈴彎舉" in P.inner_text("#toast"), "round needs every weight")
        P.evaluate("stopRest(); true")
        P.screenshot(path=OUT / "ds_session_mid.png")
        P.fill(".set[data-i='2'][data-s='1'] input[data-field=w]", "10"); P.dispatch_event(".set[data-i='2'][data-s='1'] input[data-field=w]", "input")
        P.click("[data-action=tick-round][data-s='1']"); P.wait_for_timeout(300)
        check(P.evaluate("currentIndex()") == 3, "superset done → next exercise")
        P.evaluate("stopRest(); true")
        # 雲端同步的進行中訓練保留遞減、超級組
        ok = P.evaluate("typeof cleanActive === 'function' ? (() => { const x = cleanActive(JSON.parse(JSON.stringify(state.active))); return !!(x.items[1].ss && x.items[0].sets[0].d && x.items[0].sets[0].d[0].w === 3); })() : 'na'")
        check(ok in (True, "na"), f"cloud active keeps drop/ss ({ok})")
        P.click("[data-action=finish]"); P.wait_for_timeout(300)
        if P.locator(".btn-primary:has-text('結束')").count(): P.click(".btn-primary:has-text('結束')"); P.wait_for_timeout(400)
        s = P.evaluate("state.sessions[state.sessions.length - 1]")
        check(s["items"][0]["sets"][0] == {"w": 6, "r": 8, "d": [{"w": 3, "r": 10}]} and s["items"][1].get("ss"), f"saved with drop and superset {s['items'][:2]}")
        vol = P.evaluate("sessionVolume(state.sessions[state.sessions.length - 1], 'kg')")
        check(vol == (6 * 8 + 3 * 10) * 2 + 10 * 10 * 2, f"volume counts drops {vol}")
        P.keyboard.press("Escape"); P.wait_for_timeout(200)
        P.click("[data-tab=data]"); P.click("[data-action=data-view][data-v=train]"); P.wait_for_timeout(300)
        P.locator("details.session summary").first.click(); P.wait_for_timeout(200)
        check("6×8+3×10" in P.inner_text("details.session"), "history shows drop")
        # 下次：遞減重量用上次的
        P.click("[data-tab=train]"); P.evaluate("startSession('d1'); true"); P.wait_for_timeout(300)
        check(P.evaluate("state.active.items[0].sets[0].d[0].w") == 3, "next time drop weight from last time")
        P.evaluate("discardSession(); true")
        # 編輯：開關遞減、超級組
        P.click("[data-tab=me]"); P.click("[data-action=me-view][data-v=plan]"); P.click("[data-action=plan-edit]"); P.wait_for_timeout(300)
        P.click("[data-action=item-drop-on][data-i='2']"); P.wait_for_timeout(200)
        P.click("[data-action=item-drop][data-i='2'][data-v='1']"); P.wait_for_timeout(200)
        P.click("[data-action=item-ss][data-i='0']"); P.wait_for_timeout(200)
        d = P.evaluate("prog().days[0].items")
        check(d[2][3] == {"drop": [{"r": 11}]} and d[0][3] == {"drop": [{"r": 10, "w": 2}], "ss": True}, f"editor toggles {d}")
        P.screenshot(path=OUT / "ds_editor.png", full_page=True)
        P.click("[data-action=item-drop-off][data-i='2']"); P.wait_for_timeout(200)
        P.click("[data-action=item-move][data-i='2'][data-v='1']"); P.wait_for_timeout(200)
        d = P.evaluate("prog().days[0].items")
        check(len(d[2]) == 3 and d[3][0] == "curl" and len(d[3]) == 3, f"drop off; moved-to-last loses ss {d}")
        c.close()
print("errors", errors)
