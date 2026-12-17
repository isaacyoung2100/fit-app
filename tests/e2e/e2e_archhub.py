"""課表上方的「封存」"""
import nowelcome  # noqa: F401
from common import *  # noqa: F401,F403
SEED = open("seed_analysis.js", encoding="utf-8").read()
NEW = """{ title: '新課表', exercises: { x: { name: '繩索夾胸', muscle: '', group: '胸肌' } }, days: [{ id: 'a', name: 'A', items: [['x', 2, 12]] }], notes: [] }"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for th in ("dark", "light"):
        c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
        P.goto(URL); P.evaluate(f"localStorage.clear(); localStorage.setItem('fitapp.theme', '{th}')"); P.reload(); P.wait_for_timeout(300)
        P.evaluate(SEED); P.evaluate("state.sessions.forEach((s) => s.programId = prog().id); saveState(); true")
        # 先換一次，讓預設課表進封存，再看
        P.evaluate(f"planImportDraft = {NEW}; applyPlanImport(); true")
        P.click("[data-tab=me]"); P.evaluate("meView = 'plan'; render(); true"); P.wait_for_timeout(300)
        check(P.locator(".plan-head [data-action=arch-hub]").is_visible() and "1" in P.inner_text("[data-action=arch-hub]"), f"{th} 封存 button with count")
        P.screenshot(path=OUT / f"hub_head_{th}.png")
        P.click("[data-action=arch-hub]"); P.wait_for_timeout(300)
        t = P.inner_text("#modal")
        check("新課表" in t and "推拉二分化" in t and "練了 17 次" in t and "改用預設課表" in t, f"{th} hub lists current and archived")
        P.screenshot(path=OUT / f"hub_{th}.png")
        P.click("#modal [data-action=arch-view]"); P.wait_for_timeout(200)
        check(P.locator("[data-action=arch-restore]").count() == 1, f"{th} open archived from hub")
        P.click("[data-action=arch-restore]"); P.wait_for_timeout(300)
        check(P.evaluate("prog().title") == "推拉二分化" and P.evaluate("state.archived.map((p) => p.title)") == ["新課表"], f"{th} restore from hub")
        P.evaluate("meView = 'plan'; render(); true"); P.click("[data-action=arch-hub]"); P.wait_for_timeout(200)
        check(P.locator("[data-action=arch-default]").count() == 0, f"{th} no 改用預設 when on default")
        P.click("[data-action=arch-import]"); P.wait_for_timeout(300)
        check(P.locator("[data-action=plan-import-go]").count() == 1, f"{th} 封存，匯入 opens import")
        c.close()
print("errors", errors)
