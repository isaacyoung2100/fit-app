"""主題 → 主畫面圖示"""
import nowelcome  # noqa: F401
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(300)
    check(P.evaluate("iconPref()") == "caramel", "default icon is 焦糖")
    check(P.evaluate("ICON_OPTS.map(([k]) => k)") == ["caramel", "gold", "pets", "navy", "forest", "lavender", "red", "graphite"], "order: 焦糖, 黑金, Lulu&Mimi … no 奶油")
    P.click("[data-tab=me]"); P.wait_for_timeout(200)
    icon = lambda: P.evaluate("document.querySelector('link[rel=apple-touch-icon]').href.split('/').pop()")
    for th, k in (("dark", "gold"), ("cute", "pets"), ("light", "caramel")):
        P.click(f"[data-action=theme][data-v={th}]"); P.wait_for_timeout(300)
        check(P.evaluate("iconPref()") == k and icon() == f"{k}-180.png" and P.locator("dialog[open]").count() == 0, f"{th} → {k} icon, no popup ({icon()})")
        check(f"icon={k}" in P.url, f"{th} address carries icon for 加入主畫面")
    P.click("[data-action=theme][data-v=auto]"); P.wait_for_timeout(200)
    check(P.evaluate("iconPref()") == "caramel", "跟隨系統 keeps icon")
    P.click("[data-action=app-icon][data-v=navy]"); P.wait_for_timeout(200)
    check(P.locator("dialog[open]").count() == 1, "picking an icon still explains re-adding")
    P.keyboard.press("Escape"); P.wait_for_timeout(200)
    P.click("[data-action=icon-steps]"); P.wait_for_timeout(200)
    check("海軍藍" in P.inner_text("#modal"), "怎麼做 opens steps")
    P.keyboard.press("Escape")
    P.screenshot(path=OUT / "icon_theme.png", full_page=True)
    # 舊的玫瑰 / 奶油
    for old in ("rose", "cream"):
        P.goto(URL + f"?icon={old}"); P.wait_for_timeout(300)
        check(P.evaluate("iconPref()") == "caramel", f"old ?icon={old} → 焦糖")
    P.evaluate("localStorage.setItem('fitapp.icon', 'rose')"); P.goto(URL); P.wait_for_timeout(300)
    check(P.evaluate("iconPref()") == "caramel" and icon() == "apple-touch-icon.png", "stored rose → default 焦糖")
    c.close()
print("errors", errors)
