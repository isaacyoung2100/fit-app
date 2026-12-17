from playwright.sync_api import Browser as _B
_orig = _B.new_context
def _wl_off(self, *a, **k):
    c = _orig(self, *a, **k); c.add_init_script("try{localStorage.setItem('fitapp.welcome','off')}catch(e){}"); return c
_B.new_context = _wl_off
"""我的 → 使用的功能：關掉飲食紀錄"""
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(400)
    P.evaluate("state.diet.meals.push({id:'m1', date: todayKey(), at: Date.now(), meal:'午餐', name:'便當', kcal: 700, p: 30, c: 80, f: 20, note:''}); state.diet.weights[todayKey()] = 70; saveState(); true")
    check(P.evaluate("state.features.diet") is True and P.locator(".tabbar [data-tab=diet]").is_visible(), "default on")
    P.click("[data-tab=diet]"); P.click("[data-tab=me]")
    check(P.locator("[data-action=diet-settings]").count() == 1, "goals link shown when on")
    P.uncheck("#feat-diet"); P.wait_for_timeout(300)
    check(P.evaluate("state.features.diet") is False, "turned off")
    check(P.locator(".tabbar [data-tab=diet]").is_hidden() and P.locator(".tabbar button:visible").count() == 4, "diet tab hidden")
    check(P.locator("[data-action=diet-settings]").count() == 0, "goals link hidden")
    P.screenshot(path=OUT / "feat_me_off.png", full_page=True)
    P.click("[data-tab=data]")
    views = P.locator("[data-action=data-view]").all_inner_texts()
    check(views == ["訓練紀錄", "動作進度", "身體組成"], f"data views {views}")
    P.screenshot(path=OUT / "feat_data_off.png", clip={"x": 0, "y": 0, "width": 390, "height": 300})
    # 開啟 App / #diet 都落在運動
    P.goto(URL + "#diet"); P.reload(); P.wait_for_timeout(400)
    check(P.evaluate("tab") == "train" and "#train" in P.url, "opening lands on 運動")
    P.evaluate("dataView = 'diet'; setTab('data'); true")
    check(P.evaluate("dataView") == "train", "stale 飲食體重 view falls back")
    # 打開：資料都在
    P.click("[data-tab=me]"); P.check("#feat-diet"); P.wait_for_timeout(300)
    check(P.locator(".tabbar [data-tab=diet]").is_visible(), "diet tab back")
    check(P.evaluate("state.diet.meals.length") == 1 and P.evaluate("state.diet.weights[todayKey()]") == 70, "data kept")
    P.evaluate("document.documentElement.dataset.theme = 'dark'"); P.wait_for_timeout(500)
    P.locator(".feat-card:has(#feat-diet)").screenshot(path=OUT / "feat_switch_dark.png")
    b.close()
print("errors:", errors, "FAILS:", fails)
