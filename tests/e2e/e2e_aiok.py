import sys
sys.argv = ["x", "out/aiok"]
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
fails = []
def ck(ok, m):
    print("ok  " if ok else "FAIL", m)
    ok or fails.append(m)

AIURL = "localStorage.setItem('fitapp.aiurl','http://127.0.0.1:8790')"
def open_meal(P):
    P.click("[data-tab=diet]"); P.click("[data-action=diet-add]"); P.wait_for_timeout(300)
    P.locator("[data-photo-in]").nth(1).set_input_files(IMG); P.wait_for_timeout(1200)

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    # 名單上的人
    ca, A = device(b); ca.add_init_script(AIURL); A.reload(); A.wait_for_timeout(800); sign_up(A, "her@test.dev")
    ck(wait(lambda: A.evaluate("aiMine()") is True, 20), "listed: allowed")
    open_meal(A); ck(A.locator(".ai-btn").count() == 1, "listed: AI button shown")
    A.click(".ai-btn"); A.wait_for_timeout(2500); ck(A.input_value("#mf-name") != "", "listed: estimate works")
    A.click("[data-action=close-modal]")
    ca.close()
    # 不在名單上
    cb, B = device(b); cb.add_init_script(AIURL); B.reload(); B.wait_for_timeout(800); sign_up(B, "stranger@test.dev")
    ck(wait(lambda: B.evaluate("aiMine()") is False, 20), "stranger: not allowed")
    open_meal(B); ck(B.locator(".ai-btn").count() == 0 and B.locator(".ai-tip").count() == 0, "stranger: no AI button or tip")
    B.screenshot(path=OUT / "stranger_meal.png"); B.click("[data-action=close-modal]")
    ck(B.evaluate("bodyPickBtns()").count("拍報告") == 0 and "自己輸入" in B.evaluate("bodyPickBtns()"), "stranger: InBody is manual only")
    ck("部分帳號" in B.evaluate("planImportHtml()"), "stranger: import explains")
    # 還沒登入：不顯示，說要登入
    cc, C = device(b); cc.add_init_script(AIURL); C.reload(); C.wait_for_timeout(1500)
    ck(C.evaluate("aiOn()") is False and "登入雲端同步後" in C.evaluate("bodyPickBtns()"), "signed out: prompt to sign in")
    # 同一支手機換帳號：記的是各自的
    B.click("[data-tab=me]"); B.click("[data-action=cloud-out]"); B.click("#modal .btn-primary"); B.wait_for_timeout(800)
    sign_up(B, "me@test.dev")
    ck(wait(lambda: B.evaluate("aiMine()") is True, 20), "switch account on same phone: allowed")
print("errors", errors, "FAILS", fails)
