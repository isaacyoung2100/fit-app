"""編輯動作：可以填目前重量、儲存不會弄丟單位"""
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844})
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(400)
    id0 = P.evaluate("const d = prog().days[0]; const id = d.items[0][0]; prog().exercises[id].unit = 'lb'; saveState(); id")
    P.evaluate(f"openEditExercise('{id0}'); true"); P.fill("#ef-w", "35.5"); P.click("[data-action=ex-save]"); P.wait_for_timeout(200)
    ex = P.evaluate(f"prog().exercises['{id0}']")
    check(ex.get("w") == 35.5 and ex.get("unit") == "lb", f"weight saved, unit kept {ex}")
    P.evaluate(f"openEditExercise('{id0}'); true")
    check(P.input_value("#ef-w") == "35.5" and "lb" in P.inner_text("#modal"), "form shows weight and unit")
    P.fill("#ef-w", ""); P.click("[data-action=ex-save]"); P.wait_for_timeout(200)
    check("w" not in P.evaluate(f"prog().exercises['{id0}']"), "cleared weight removed")
    c.close()
print("errors", errors)
