import sys, json, time, urllib.request, urllib.error
sys.argv = ["x", "out/feedback"]
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
fails = []
def ck(ok, m):
    print("ok  " if ok else "FAIL", m)
    ok or fails.append(m)

BASE = "http://127.0.0.1:8089/v1/projects/demo-gymlog/databases/(default)/documents"
def rest(method, path, body=None, tok=None):
    h = {"Content-Type": "application/json"}
    if tok: h["Authorization"] = "Bearer " + tok
    try:
        with urllib.request.urlopen(urllib.request.Request(BASE + path, data=json.dumps(body).encode() if body is not None else None, headers=h, method=method)) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, None

def all_feedback():
    st, d = rest("GET", "/feedback", tok="owner")
    return (d or {}).get("documents", [])

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    # 0 網路慢：登入用的程式還沒載完就按，先說載入中，載好自己打開；真的載不到才請對方寄信
    cs = b.new_context(viewport={"width": 390, "height": 844}); cs.add_init_script(EMU)
    held = []  # 把登入用的程式扣住不放行，模擬還在下載；檢查完「載入中」再放行（不靠真的網路快慢）
    S = cs.new_page(); S.route("**/firebase-firestore.js", lambda r: held.append(r))
    S.goto(URL + "#welcome"); S.wait_for_selector("#welcome [data-action=cloud-fb]")
    S.locator("#welcome [data-action=cloud-fb]").click(); S.wait_for_timeout(300)
    ck("載入中" in S.inner_text("#toast") and S.locator("#fb-text").count() == 0, "slow: says loading " + S.inner_text("#toast"))
    S.locator("#welcome [data-action=cloud-fb]").click()  # 等的時候再按一次不會開兩個
    ck(len(held) == 1, f"slow: library request held {len(held)}"); [r.continue_() for r in held]
    S.wait_for_selector("#fb-text", timeout=20000); S.wait_for_timeout(600)
    ck(S.locator("#fb-text").count() == 1, "slow: opens by itself once loaded")
    cs.close()
    cs = b.new_context(viewport={"width": 390, "height": 844}); cs.add_init_script(EMU)
    S = cs.new_page(); S.route("**/firebase-firestore.js", lambda r: r.abort())
    S.goto(URL + "#welcome"); S.wait_for_timeout(1500)
    S.locator("#welcome [data-action=cloud-fb]").click(); S.wait_for_timeout(300)
    ck("連不上伺服器" in S.inner_text("#toast"), "load failed: asks to email " + S.inner_text("#toast"))
    cs.close()
    # 1 沒登入，從首頁的連結送出
    c0 = b.new_context(viewport={"width": 390, "height": 844}); c0.add_init_script(EMU)
    L = c0.new_page(); L.goto(URL + "#welcome"); L.wait_for_timeout(1500)
    L.locator("#welcome [data-action=cloud-fb]").click(); L.wait_for_selector("#fb-text")
    L.screenshot(path=OUT / "form.png")
    L.click("[data-action=cloud-fb-send]"); ck("寫一點" in L.inner_text("#fb-msg"), "empty text blocked")
    L.click("[data-action=cloud-fb-kind][data-v=idea]"); L.fill("#fb-text", "希望可以有深色<b>模式</b>"); L.fill("#fb-contact", "ig: tester")
    L.click("[data-action=cloud-fb-send]"); L.wait_for_timeout(2500)
    ck("謝謝" in L.inner_text("#toast"), "landing: sent without login")
    docs = all_feedback(); ck(len(docs) == 1, f"one doc stored ({len(docs)})")
    f = docs[0]["fields"] if docs else {}
    ck(f.get("k", {}).get("stringValue") == "idea" and f.get("c", {}).get("stringValue") == "ig: tester" and "uid" not in f, "fields right, no account")
    # 再送一次：30 秒內擋
    L.locator("#welcome [data-action=cloud-fb]").click(); L.wait_for_selector("#fb-text"); L.fill("#fb-text", "again"); L.click("[data-action=cloud-fb-send]")
    ck("剛送出" in L.inner_text("#fb-msg"), "throttled"); c0.close()

    # 2 一般使用者：從「我的」送，讀不到列表，看不到管理者按鈕
    ca, A = device(b); sign_up(A, "her@test.dev"); A.wait_for_timeout(1500)
    A.evaluate("tab='me'; meView='main'; render(); true"); A.wait_for_timeout(300)
    ck(A.locator("[data-action=cloud-fb-list]").count() == 0, "normal user: no admin button")
    A.locator("#view [data-action=cloud-fb]").click(); A.fill("#fb-text", "按 AI 一直轉圈"); A.click("[data-action=cloud-fb-send]"); A.wait_for_timeout(2500)
    ck(len(all_feedback()) == 2, "signed-in user can send")
    tok = A.evaluate("window.cloud.idToken()")
    st, _ = rest("GET", "/feedback", tok=tok); ck(st == 403, f"user cannot list ({st})")
    did = all_feedback()[0]["name"].rsplit("/", 1)[1]
    st, _ = rest("GET", f"/feedback/{did}", tok=tok); ck(st == 403, "user cannot read one")
    st, _ = rest("DELETE", f"/feedback/{did}", tok=tok); ck(st == 403, "user cannot delete")
    st, _ = rest("PATCH", f"/feedback/{did}", {"fields": {"t": {"stringValue": "x"}, "k": {"stringValue": "bug"}}}, tok=tok); ck(st == 403, "user cannot edit")
    # 直接用 REST 亂塞（沒登入）
    def make(fields):
        st, _ = rest("POST", "/feedback", {"fields": fields}); return st
    ok_fields = {"t": {"stringValue": "hi"}, "k": {"stringValue": "bug"}}
    ck(make(ok_fields) == 403, "without server time: rejected")  # at 一定要是伺服器時間
    ck(make({**ok_fields, "t": {"stringValue": "x" * 1001}}) == 403, "too long rejected")
    ck(make({**ok_fields, "uid": {"stringValue": "someone"}}) == 403, "extra field rejected")
    ca.close()

    # 3 管理者：看得到列表，可以刪
    cm, M = device(b); sign_up(M, "admin@test.dev")
    admin, _ = uid_of("admin@test.dev")
    http("POST", f"{AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-gymlog/accounts:update", {"localId": admin, "emailVerified": True}, token="owner")
    M.click("[data-action=cloud-out]"); M.click("#modal .btn-primary"); sign_up(M, "admin@test.dev", up=False); M.wait_for_selector("#cloud-view", timeout=15000)
    M.evaluate("tab='me'; meView='main'; render(); true"); M.wait_for_timeout(500)
    ck(M.locator("[data-action=cloud-fb-list]").count() == 1, "admin button shown")
    M.click("[data-action=cloud-fb-list]"); M.wait_for_selector(".fb-item")
    t = M.inner_text("#modal")
    ck("（2）" in t and "<b>模式</b>" in t and "ig: tester" in t and "想要的功能" in t, "admin sees both, text escaped")
    M.screenshot(path=OUT / "list.png")
    M.once("dialog", lambda d: d.accept())
    M.locator("[data-action=cloud-fb-del]").first.click(); M.wait_for_timeout(1500)
    ck(len(all_feedback()) == 1 and "（1）" in M.inner_text("#modal"), "admin deleted one")
    cm.close()
print("errors", errors, "FAILS", fails)
