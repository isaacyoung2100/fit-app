"""好友頁秒開：手機裡存的資料先顯示；網路慢（Firebase 晚 2 秒才載到）也要 0.5 秒內看到好友"""
import json, sys, time
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
SEED = open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[0]
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get() && window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
DELAY = 2.0
def slow(route):
    time.sleep(DELAY); route.continue_()
def open_timed(P, label):
    t0 = time.time(); P.goto(URL + "#friends")
    P.wait_for_selector(".fr-row-btn .fr-wk", timeout=20000); ms = (time.time() - t0) * 1000
    print(f"{label}: friends visible after {ms:.0f} ms"); return ms
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(email):
        c, P = device(b); P.on("pageerror", lambda e: errors.append(str(e))); sign_up(P, email); return c, P
    ca, A = dev("amy@test.dev"); cb, B = dev("bob@test.dev")
    B.evaluate(SEED); B.wait_for_timeout(500)
    A.click("[data-tab=friends]"); B.click("[data-tab=friends]"); kb = code(B)
    A.click("[data-action=fr-add-open]"); A.fill("#fr-code", kb); A.click("#modal [data-action=fr-add]")
    B.click("[data-tab=friends]"); check(wait(lambda: "想加你好友" in B.inner_text("#view")), "request"); B.click("[data-action=fr-accept]")
    check(wait(lambda: A.locator(".fr-row-btn .fr-wk").count() == 1), "friends")
    A.wait_for_timeout(1500)
    check(A.evaluate("!!localStorage.getItem('fitapp.socCache')"), "cache saved")
    c = json.loads(A.evaluate("localStorage.getItem('fitapp.socCache')")); check(c["code"] and len(c["links"]) == 1 and len(c["shared"]) == 1, "cache has code, link, summary")
    INIT = "new MutationObserver(() => { if (!window.__frAt && document.querySelector('.fr-row-btn .fr-wk')) window.__frAt = performance.now(); }).observe(document, {subtree: true, childList: true});"
    A.add_init_script(INIT)
    def measure(label, n):
        t = []
        for i in range(n):
            A.goto(f"{URL}?n={time.time()}#friends"); A.wait_for_selector(".fr-row-btn .fr-wk", timeout=20000); t.append(A.evaluate("window.__frAt"))
        print(label, "ms from navigation start:", [round(x) for x in t]); return max(t)
    # Firebase 完全載不到（最慢的情況：還沒連上）
    A.route("https://www.gstatic.com/firebasejs/**", lambda r: r.abort())
    m = measure("firebase blocked", 3); check(m < 500, f"shown without Firebase in {m:.0f} ms")
    check(A.evaluate("window.cloud.social.get().cached === true"), "using cached data while connecting")
    A.click(".fr-row-btn"); A.wait_for_timeout(200); check("連續達標" in A.inner_text("#view"), "detail opens from cache")
    A.click(".fr-act[data-kind=poke] .st-q[data-s=go]"); check("還在連線" in A.inner_text("#toast"), "writes wait: " + A.inner_text("#toast"))
    A.unroute("https://www.gstatic.com/firebasejs/**")
    m = measure("normal", 5); check(m < 500, f"under 0.5 s: {m:.0f}")
    check(wait(lambda: A.evaluate("window.cloud.social.get().cached") is not True), "then connects")
    A.click(".fr-row-btn"); check(wait(lambda: A.locator(".fr-act[data-kind=poke] .st-q[data-s=go]").count() == 1), "poke button after connect")
    # 剛連上、寄件匣還沒讀完會說「還在載入，等一下再試一次」：照著等一下再按
    def poke(): A.click(".fr-act[data-kind=poke] .st-q[data-s=go]"); A.wait_for_timeout(700); return "戳了" in A.inner_text("#toast")
    check(wait(poke), "poke works after connecting: " + A.inner_text("#toast"))
    # 沒存過（第一次）的對照
    C2 = ca.new_page(); C2.goto(URL); C2.evaluate("localStorage.removeItem('fitapp.socCache')"); C2.close()
    A.goto(f"{URL}?n=nc#friends"); A.wait_for_selector(".fr-row-btn .fr-wk", timeout=20000); print("no cache (old behaviour), ms:", round(A.evaluate("window.__frAt")))
    # 登出：刪掉
    A.wait_for_timeout(1500); check(A.evaluate("!!localStorage.getItem('fitapp.socCache')"), "cache rebuilt")
    A.click("[data-tab=me]"); A.click("[data-action=cloud-out]"); A.click("[data-confirm='1']"); A.wait_for_timeout(1000)
    check(not A.evaluate("localStorage.getItem('fitapp.socCache')"), "sign-out removes cache")
    A.reload(); A.wait_for_timeout(800); A.click("[data-tab=friends]"); check("登入後才能加好友" in A.inner_text("#view"), "nothing shown after sign-out")
    # 移除好友：存的也拿掉
    sign_up(A, "amy@test.dev", up=False); A.click("[data-tab=friends]"); check(wait(lambda: A.locator(".fr-row-btn").count() == 1), "back in")
    A.click(".fr-row-btn"); A.click("[data-action=fr-remove]"); A.click("[data-confirm='1']"); A.wait_for_timeout(2000)
    c = json.loads(A.evaluate("localStorage.getItem('fitapp.socCache')")); check(not c["shared"] and not [l for l in c["links"] if l["ok"]], "removed friend dropped from cache")
print("errors", errors, "FAILS", fails)
