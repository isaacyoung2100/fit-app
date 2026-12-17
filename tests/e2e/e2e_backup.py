from playwright.sync_api import Browser as _B
_orig = _B.new_context
def _wl_off(self, *a, **k):
    c = _orig(self, *a, **k); c.add_init_script("try{localStorage.setItem('fitapp.welcome','off')}catch(e){}"); return c
_B.new_context = _wl_off
"""匯入備份：自訂日子類型（沒有休息日）也能匯入；食光日記入口已移除"""
import json
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844})
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(400)
    # 匯出一份「休息日被刪、多了放縱日」的備份
    data = P.evaluate("""(() => { const st = state.diet.settings;
      delete st.types.rest; st.order = st.order.filter(x => x !== 'rest'); st.week = st.week.map(w => w === 'rest' ? 'light' : w);
      st.types.cheat = { name: '放縱日', color: 4, tdee: 2000, kcal: 2200, p: 90, c: 250, f: 80 }; st.order.push('cheat');
      state.diet.meals.push({id:'mb', date: todayKey(), at: Date.now(), meal:'晚餐', name:'火鍋', kcal: 900, p: 50, c: 60, f: 40, note:''});
      return JSON.parse(JSON.stringify({ ...state, active: null, exportedAt: Date.now() })); })()""")
    Path("backup_custom.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(400)
    P.click("[data-tab=me]")
    check(P.locator("text=食光日記").count() == 0, "no 食光日記 button in 我的")
    P.click("[data-tab=diet]")
    check(P.locator("[data-action=diet-import-b44]").count() == 0 and P.locator("#import-b44").count() == 0, "no b44 link on empty day")
    P.click("[data-tab=me]")
    P.set_input_files("#import-file", "backup_custom.json")
    P.wait_for_selector("#modal[open] [data-confirm='1']"); txt1 = P.inner_text("#modal"); P.click("#modal [data-confirm='1']"); P.wait_for_timeout(250)
    P.wait_for_selector("#modal[open] [data-confirm='1']"); txt2 = P.inner_text("#modal")
    check("放縱日 2200" in txt2 and "休息日" not in txt2, f"goals prompt lists custom types: {txt2[:80]}")
    P.click("#modal [data-confirm='1']"); P.wait_for_timeout(300)
    st = P.evaluate("state.diet.settings")
    check("cheat" in st["types"] and "rest" not in st["types"], "custom types applied")
    check(P.evaluate("state.diet.meals.some(m => m.id === 'mb')"), "meal imported")
    b.close()
print("errors:", errors, "FAILS:", fails)
