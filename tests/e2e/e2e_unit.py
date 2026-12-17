from playwright.sync_api import Browser as _B
_orig = _B.new_context
def _wl_off(self, *a, **k):
    c = _orig(self, *a, **k); c.add_init_script("try{localStorage.setItem('fitapp.welcome','off')}catch(e){}"); return c
_B.new_context = _wl_off
"""每個動作自己的 kg / lb：課表編輯切換、訓練中、紀錄、進度、舊紀錄換算"""
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(400)
    d0 = P.evaluate("prog().days[0]")
    ex0, ex1 = d0["items"][0][0], d0["items"][1][0]
    # 舊紀錄：整次 kg；另一次整次 lb
    P.evaluate(f"""(() => {{ const t = Date.now() - 3*864e5;
      state.sessions = [
        cleanSession({{ id: 'old1', dayId: '{d0["id"]}', unit: 'kg', startedAt: t - 864e5, endedAt: t - 864e5 + 36e5, items: [{{ exId: '{ex0}', target: 10, sets: [{{ w: 20, r: 10 }}] }}, {{ exId: '{ex1}', target: 10, sets: [{{ w: 10, r: 10 }}] }}] }}),
        cleanSession({{ id: 'old2', dayId: '{d0["id"]}', unit: 'lb', startedAt: t, endedAt: t + 36e5, items: [{{ exId: '{ex1}', target: 10, sets: [{{ w: 30, r: 10 }}] }}] }}),
      ]; saveState(); render(); return true; }})()""")
    check(P.evaluate(f"exUnit('{ex0}')") == "kg", "default unit kg")
    P.click("[data-tab=me]")
    check(P.locator("text=重量單位").count() == 0, "global unit setting removed")
    P.click("[data-action=me-view][data-v=plan]"); P.click("[data-action=plan-edit]")
    P.click(f"[data-action=ex-unit][data-id={ex0}][data-v=lb]")
    check("以前的" in P.inner_text("#modal h2") and "44 lb" in P.inner_text("#modal"), "editor asks about old records")
    P.locator("#modal").screenshot(path=OUT / "unit_ask.png")
    P.click("[data-choice=convert]"); P.wait_for_timeout(200)
    check(P.evaluate(f"prog().exercises['{ex0}'].unit") == "lb", "exercise switched to lb")
    check(P.locator(f"[data-action=ex-unit][data-id={ex0}][data-v=lb]").first.get_attribute("aria-pressed") == "true", "toggle shows lb")
    P.locator(".edit-ex").first.screenshot(path=OUT / "unit_editor_row.png")
    P.screenshot(path=OUT / "unit_editor.png")
    P.click("[data-action=plan-done] >> nth=0")
    # 換算：20kg → 44lb；ex1 的 lb 紀錄 30lb → 13.5kg
    check(P.evaluate(f"lastFor('{ex0}').sets[0].w") == 44, "history converted to lb")
    check(P.evaluate(f"bestWeight('{ex1}').w") == 13.5, "lb session converted to kg exercise")
    # 訓練：ex0 欄位 lb、預填 44；ex1 kg、預填 13.5
    P.click("[data-tab=train]"); P.evaluate(f"startSession('{d0['id']}'); true")
    check(P.evaluate("state.active.items[0].unit") == "lb" and P.evaluate("state.active.items[1].unit") == "kg", "active items carry unit")
    check(P.inner_text(".ex-card[data-i='0'] .field .unit >> nth=0") == "lb" and P.input_value(".ex-card[data-i='0'] input[data-field=w] >> nth=0") == "44", "lb field prefilled 44")
    P.click(".ex-card[data-i='1'] .ex-head")
    check(P.inner_text(".ex-card[data-i='1'] .field .unit >> nth=0") == "kg", "kg field for other exercise")
    P.evaluate("state.active.items.forEach((it) => it.sets.forEach((s) => { s.done = true; if (s.w == null) s.w = 10; })); state.active.items[0].sets[0].w = 50; saveState(); true")
    P.screenshot(path=OUT / "unit_session.png")
    P.evaluate("finishSession(); true"); P.wait_for_timeout(300)
    check("44 → 50 lb" in P.inner_text("#modal"), "PR banner in lb")
    s = P.evaluate("state.sessions[state.sessions.length-1]")
    check(s["items"][0]["unit"] == "lb" and s["items"][1]["unit"] == "kg", "saved session keeps item units")
    check(P.evaluate("cleanSession(JSON.parse(JSON.stringify(state.sessions.at(-1)))).items[0].unit") == "lb", "cleanSession keeps unit")
    P.click("[data-action=close-modal]")
    # 進度頁用動作的單位
    P.click("[data-tab=data]"); P.click("[data-action=data-view][data-v=ex]")
    P.evaluate(f"progressGroup = null; progressEx = '{ex0}'; render(); true")
    check("lb" in P.inner_text(".pg-now"), "progress shows lb")
    # 紀錄明細
    P.click("[data-action=data-view][data-v=train]")
    P.locator("details.session").first.evaluate("e => e.open = true")
    txt = P.inner_text("details.session >> nth=0")
    check("lb" in txt and "kg" in txt, "history detail shows per-exercise units")
    # 切回 kg：50lb → 22.5kg（顯示換算，資料不變）
    P.evaluate(f"prog().exercises['{ex0}'].unit = 'kg'; true")
    check(P.evaluate(f"bestWeight('{ex0}').w") == 22.5 and P.evaluate("state.sessions.at(-1).items[0].sets[0].w") == 50, "switch back converts display only")
    # ---- 訓練中點單位 ----
    P.evaluate("state.sessions = []; state.active = null; for (const e of Object.values(prog().exercises)) delete e.unit; saveState(); true")
    P.click("[data-tab=train]"); P.evaluate(f"startSession('{d0['id']}'); true")
    P.fill(".ex-card[data-i='0'] input[data-field=w] >> nth=0", "50")
    P.click(".ex-card[data-i='0'] [data-action=set-unit] >> nth=0"); P.wait_for_timeout(200)
    check(P.locator("#modal[open] [data-choice]").count() == 0, "no history: no question")
    check(P.evaluate("state.active.items[0].unit") == "lb" and P.evaluate("state.active.items[0].sets[0].w") == 50, "no history: relabel keeps 50")
    check(P.evaluate(f"exUnit('{ex0}')") == "lb", "exercise default follows")
    P.locator(".ex-card[data-i='0']").screenshot(path=OUT / "unit_session_btn.png")
    # 有 kg 紀錄 → 問；取消不動
    t0 = "Date.now() - 2*864e5"
    P.evaluate(f"state.active = null; state.sessions = [cleanSession({{ id: 'h1', dayId: '{d0['id']}', unit: 'kg', startedAt: {t0}, endedAt: {t0} + 36e5, items: [{{ exId: '{ex0}', target: 10, sets: [{{ w: 50, r: 10 }}] }}] }})]; delete prog().exercises['{ex0}'].unit; saveState(); startSession('{d0['id']}'); true")
    check(P.input_value(".ex-card[data-i='0'] input[data-field=w] >> nth=0") == "50", "prefill 50 kg")
    P.click(".ex-card[data-i='0'] [data-action=set-unit] >> nth=0")
    check(P.locator("#modal [data-choice=same]").count() == 1, "history: asks")
    P.click("#modal [data-choice='']"); P.wait_for_timeout(200)
    check(P.evaluate("state.active.items[0].unit") == "kg" and P.evaluate(f"exUnit('{ex0}')") == "kg", "cancel changes nothing")
    # 選「是」：紀錄改標，數字不變
    P.click(".ex-card[data-i='0'] [data-action=set-unit] >> nth=0"); P.click("#modal [data-choice=same]"); P.wait_for_timeout(200)
    check(P.evaluate("state.sessions[0].items[0].unit") == "lb" and P.evaluate("state.sessions[0].items[0].sets[0].w") == 50, "same: history relabeled")
    check(P.evaluate("state.active.items[0].unit") == "lb" and P.input_value(".ex-card[data-i='0'] input[data-field=w] >> nth=0") == "50", "same: current stays 50 lb")
    check(P.inner_text(".ex-card[data-i='0'] [data-action=set-unit] >> nth=0") == "lb", "button shows lb")
    # 再切回 kg，選「不是」：換算，紀錄不動
    P.click(".ex-card[data-i='0'] [data-action=set-unit] >> nth=0"); P.click("#modal [data-choice=convert]"); P.wait_for_timeout(200)
    check(P.evaluate("state.active.items[0].sets[0].w") == 22.5 and P.evaluate("state.sessions[0].items[0].unit") == "lb", "convert: current 50lb→22.5kg, history kept")
    check(P.evaluate(f"lastFor('{ex0}').sets[0].w") == 22.5, "history shown converted")
    b.close()
print("errors:", errors, "FAILS:", fails)
