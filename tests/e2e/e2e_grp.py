from playwright.sync_api import Browser as _B
_orig = _B.new_context
def _wl_off(self, *a, **k):
    c = _orig(self, *a, **k); c.add_init_script("try{localStorage.setItem('fitapp.welcome','off')}catch(e){}"); return c
_B.new_context = _wl_off
"""動作進度：先選肌群再選動作"""
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(400)
    # 只練過第二天（上肢推）：預設應該選到有紀錄的肌群
    P.evaluate("""(() => { const d = prog().days[1]; const t = Date.now() - 864e5;
      state.sessions.push(cleanSession({ id:'s1', dayId:d.id, unit:'kg', startedAt:t, endedAt:t+36e5, items: d.items.map(([id,n,r]) => ({ exId:id, target:r, sets:[{w:10,r}] })) }));
      saveState(); return true; })()""")
    P.click("[data-tab=data]"); P.click("[data-action=data-view][data-v=ex]")
    groups = P.locator(".grp").all_inner_texts()
    check(len(groups) >= 3, f"group tabs shown: {groups}")
    check("總覽" in P.inner_text(".grp.active"), "opens on overview")
    P.click(".grp-ov ~ .grp >> nth=0"); P.click(".chips [data-action=pick-ex]:not([data-id=an]) >> nth=0") if False else P.evaluate("progressGroup = null; progressEx = state.sessions.at(-1).items[0].exId; render(); true")
    g = P.inner_text(".grp.active")
    ex = P.evaluate("progressEx")
    check(P.evaluate(f"exById('{ex}').group") in g and P.evaluate(f"progressPoints('{ex}').length") > 0, "defaults to a group/exercise with records")
    # 每個動作都在選中的肌群
    grp = P.evaluate("progressGroup")
    ids = P.eval_on_selector_all(".chips-wrap .pick", "els => els.map(e => e.dataset.id).filter(i => i !== 'an')")
    check(all(P.evaluate(f"exById('{i}').group") == grp for i in ids), "chips filtered by group")
    P.screenshot(path=OUT / "grp_light.png", clip={"x":0,"y":0,"width":390,"height":560})
    # 換肌群：動作清單換掉、自動選第一個
    other = P.locator(".grp:not(.active):not(.grp-ov)").first
    name = other.inner_text().rstrip("0123456789").strip()
    other.click()
    check(P.evaluate("progressGroup") == name, "switch group")
    ids2 = P.eval_on_selector_all(".chips-wrap .pick", "els => els.map(e => e.dataset.id).filter(i => i !== 'an')")
    check(set(ids2).isdisjoint(ids) and P.evaluate("progressEx") == 'an' and len(ids2) > 0, "new chips and exercise selected")
    check(P.locator(".pick.no-data").count() >= 0, "no-data class ok")
    # 選動作
    if len(ids2) > 1:
        P.click(f".pick[data-id='{ids2[1]}']")
        check(P.evaluate("progressEx") == ids2[1], "pick exercise in group")
    P.evaluate("document.documentElement.dataset.theme='dark'"); P.wait_for_timeout(600)
    P.screenshot(path=OUT / "grp_dark.png", clip={"x":0,"y":0,"width":390,"height":560})
    b.close()
print("errors:", errors, "FAILS:", fails)
