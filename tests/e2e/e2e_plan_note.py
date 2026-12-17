"""編輯課表裡改備註"""
import nowelcome  # noqa: F401
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for th in ("dark", "light"):
        c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
        P.goto(URL); P.evaluate(f"localStorage.clear(); localStorage.setItem('fitapp.theme', '{th}')"); P.reload(); P.wait_for_timeout(400)
        P.evaluate("tab = 'me'; meView = 'plan'; render(); true"); P.wait_for_timeout(300)
        check("備註/2" in P.inner_text(".pe-note").replace("\n", ""), "plan shows 備註 label")
        P.locator(".pe-note").first.locator("xpath=ancestor::*[contains(@class,'pe-main')]/..").screenshot(path=OUT / f"pe_row_{th}.png")
        P.click("[data-action=plan-edit]") if P.locator("[data-action=plan-edit]").count() else P.evaluate("planEditing = true; render(); true")
        P.wait_for_timeout(300)
        n = P.locator(".edit-note").count()
        check(n == P.locator(".edit-ex").count() and n > 0, f"every exercise in the editor has a note control ({n})")
        btn = P.locator(".edit-note [data-action=ex-note]").nth(4)
        btn.scroll_into_view_if_needed()
        P.locator(".edit-ex").nth(4).screenshot(path=OUT / f"edit_note_{th}.png")
        eid = btn.get_attribute("data-id")
        btn.click(); P.wait_for_timeout(200)
        P.fill("#note-edit", "椅背第 2 格\n手肘往內收")
        P.click("[data-action=note-save]"); P.wait_for_timeout(300)
        check(P.evaluate("planEditing") and P.evaluate(f"prog().exercises['{eid}'].note") == "椅背第 2 格\n手肘往內收", "saved, still editing")
        btn2 = P.locator(f".edit-note [data-id='{eid}']").first
        check("椅背第 2 格" in btn2.inner_text(), "editor shows the new note")
        # 沒備註的：＋ 備註
        add = P.locator(".edit-note .ex-note-add").first
        aid = add.get_attribute("data-id"); add.click(); P.wait_for_timeout(200)
        P.fill("#note-edit", "插銷 5"); P.click("[data-action=note-save]"); P.wait_for_timeout(300)
        check(P.evaluate(f"prog().exercises['{aid}'] && prog().exercises['{aid}'].note") == "插銷 5", "added a note to one without")
        c.close()
print("errors", errors)
