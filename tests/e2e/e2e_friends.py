"""好友：加、接受、看到對方摘要、移除；規則擋陌生人"""
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
exec(open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[0].split("exec(")[0])
SEED = '"""'.join(open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[:1])
S = lambda v: {"stringValue": v}
def friends(P): P.click("[data-tab=friends]"); P.evaluate("frView = null; render(); true"); P.wait_for_timeout(300)
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b); friends(A); check("登入後才能加好友" in A.inner_text("#view"), "signed out: told to sign in")
    A.click("[data-tab=me]")
    sign_up(A, "amy@test.dev"); A.evaluate(SEED); A.evaluate("state.sessions[6].note='秘密備註'; saveState(); true")
    cb, B = device(b); sign_up(B, "bob@test.dev"); B.evaluate(SEED.replace("mk(2, 1, 2), ", ""))
    cc, C = device(b); sign_up(C, "eve@test.dev")
    ids = {n: uid_of(f"{n}@test.dev") for n in ("amy", "bob", "eve")}
    amy, bob, eve = (ids[n][0] for n in ("amy", "bob", "eve")); ta, tb, te = (ids[n][1] for n in ("amy", "bob", "eve"))
    friends(A); friends(B)
    ka, kb = code(A), code(B); check(ka != kb and len(ka) == 8, f"codes {ka} {kb}")
    A.wait_for_timeout(500); A.screenshot(path=OUT / "fr_empty.png", full_page=True)
    def add(P, v):
        if not P.locator("#modal[open] #fr-code").count(): P.click("[data-action=fr-add-open]")
        P.fill("#fr-code", v); P.click("#modal [data-action=fr-add]"); P.wait_for_timeout(900)
    add(A, "abc"); check("8 個" in A.inner_text("#fr-msg"), "short code message")
    add(A, "ZZZZZZZZ"); check("找不到" in A.inner_text("#fr-msg"), "unknown code message")
    add(A, ka); check("你自己" in A.inner_text("#fr-msg"), "own code message")
    # 名字
    B.click("[data-tab=me]"); B.fill("#fr-nick", "小寶 <b>"); B.locator("#fr-nick").blur(); B.wait_for_timeout(900)
    check(B.evaluate("window.cloud.social.get().nick") == "小寶 <b>", "nickname saved")
    friends(B)
    add(A, kb[:4].lower() + " " + kb[4:])
    check(wait(lambda: "等對方接受" in A.inner_text("#view")), "A: pending")
    check("小寶 <b>" in A.inner_text("#view"), "A sees B's chosen name, escaped")
    check(wait(lambda: "想加你好友" in B.inner_text("#view")), "B: request shows live")
    lid = "_".join(sorted([amy, bob]))
    st, _ = http("GET", f"{FS}/shared/{bob}", token=ta); check(st == 403, f"pending: A can't read B ({st})")
    # 送出的一方不能自己接受
    st, _ = http("PATCH", f"{FS}/links/{lid}?updateMask.fieldPaths=ok", {"fields": {"ok": {"booleanValue": True}}}, ta); check(st == 403, f"sender can't accept ({st})")
    B.click("[data-tab=diet]"); check(wait(lambda: B.evaluate("document.querySelector('.tabbar [data-tab=friends]').classList.contains('has-dot')")), "dot on 好友 tab for request"); B.screenshot(path=OUT / "fr_badge.png")
    friends(B); B.click("[data-action=fr-accept]")
    check(wait(lambda: A.locator(".fr-row-btn").count() == 1 and B.locator(".fr-row-btn").count() == 1), "both see a friend card")
    check(wait(lambda: A.locator(".fr-row-btn .fr-wk").count() > 0) and wait(lambda: B.locator(".fr-row-btn .fr-wk").count() > 0), "summaries load")
    B.reload(); B.wait_for_timeout(1500); friends(B)
    check(wait(lambda: B.locator(".fr-wk").count() == 1), "B after reload")
    # 這週練了幾次照當下算：假資料是「今天、昨天、前天」，週一、週二跑的時候有幾筆會落在上週
    na, nb = A.evaluate("weekDone()"), B.evaluate("weekDone()")
    check(na >= 1 and nb >= 1 and B.inner_text(".fr-wk").replace("\n", "").startswith(str(na)), f"B sees A's {na} this week: " + B.inner_text(".fr-wk"))
    check(wait(lambda: A.locator(".fr-wk").count() == 1) and A.inner_text(".fr-wk").startswith(str(nb)), f"A sees B's {nb}: " + A.inner_text(".fr-wk"))
    st, r = http("GET", f"{FS}/shared/{amy}", token=tb); v = r["fields"]["v"]["stringValue"]
    check(st == 200 and "秘密" not in v and "amy" not in v and '"weights"' not in v and '61.' not in v, f"shared doc has no note / email / weights ({len(v)} chars)")
    print(v[:300])
    # 規則：陌生人
    T = lambda m, path, body=None, tok=te: http(m, f"{FS}/{path}", body, tok)[0]
    check(T("GET", f"shared/{amy}") == 403, "stranger can't read shared")
    check(T("GET", f"links/{lid}") == 403, "stranger can't read link")
    check(T("DELETE", f"links/{lid}") == 403, "stranger can't delete link")
    check(T("GET", "codes") == 403 and T("GET", "links") == 403 and T("GET", "shared") == 403, "no listing")
    check(T("GET", f"users/{amy}", tok=tb) == 403 and T("GET", f"users/{amy}/sessions", tok=tb) == 403, "a friend still can't read raw records")
    check(T("GET", f"codes/{ka}", tok=None) == 403, "signed out can't look up codes")
    def link(a, c, frm, ok, extra=None): 
        m = sorted([a, c]); return {"fields": {"members": {"arrayValue": {"values": [S(x) for x in m]}}, "from": S(frm), "ok": {"booleanValue": ok}, "at": {"integerValue": "1"}, "names": {"mapValue": {"fields": {m[0]: S("x"), m[1]: S("y")}}}, **(extra or {})}}
    ae = "_".join(sorted([amy, eve]))
    check(T("PATCH", f"links/{ae}", link(amy, eve, eve, True)) == 403, "can't create an already accepted link")
    check(T("PATCH", f"links/{ae}", link(amy, eve, amy, False)) == 403, "can't create a link pretending the other asked")
    check(T("PATCH", f"links/{lid}x", link(amy, bob, eve, False)) == 403, "can't create links for others")
    check(T("PATCH", f"links/wrong", link(amy, eve, eve, False)) == 403, "link id must match members")
    check(T("PATCH", f"links/{ae}", link(amy, eve, eve, False)) == 200, "a normal request is allowed")
    check(T("PATCH", f"links/{ae}?updateMask.fieldPaths=from", {"fields": {"from": S(amy)}}) == 403, "can't change who asked")
    check(T("GET", f"shared/{amy}") == 403, "pending stranger can't read")
    check(T("PATCH", f"codes/{ka}", {"fields": {"uid": S(eve), "name": S("x")}}) == 403, "can't take over a code")
    check(T("PATCH", "codes/ABCDEFGH", {"fields": {"uid": S(amy), "name": S("x")}}) == 403, "can't make a code for someone else")
    check(T("PATCH", f"shared/{amy}", {"fields": {"v": S("x")}}) == 403, "can't write someone's shared")
    friends(A); check(wait(lambda: "想加你好友" in A.inner_text("#view")), "A sees eve's request"); 
    A.evaluate("document.querySelectorAll('.fr-more').forEach(d => d.open = true); true"); A.screenshot(path=OUT / "fr_page.png", full_page=True)
    A.click("[data-action=fr-decline]"); check(wait(lambda: "想加你好友" not in A.inner_text("#view")), "declined")
    # 同時互加：對方先加我 → 輸入對方的碼就直接成為好友
    friends(C); kc = code(C); add(C, ka); A.wait_for_timeout(500); friends(A); add(A, kc)
    check(wait(lambda: A.locator(".fr-row-btn").count() == 2), "entering the code of someone who asked = accept")
    # 打到一半的碼不會被重畫清掉
    A.click("[data-action=fr-add-open]"); A.fill("#fr-code", "AB"); C.evaluate("state.sessions=[]; true"); C.click(".fr-row-btn >> nth=0"); C.click("[data-action=fr-remove]"); C.click("[data-confirm='1']"); A.wait_for_timeout(1500)
    check(A.input_value("#fr-code") == "AB", "typing is kept during updates"); A.click("#modal [data-action=close-modal]")
    check(wait(lambda: A.locator(".fr-row-btn").count() == 1), "removed on the other side too")
    check(T("GET", f"shared/{amy}") == 403, "after removal can't read")
    # 換好友碼
    A.click("[data-tab=me]"); A.click("[data-action=fr-newcode]"); A.click("[data-confirm='1']"); check(wait(lambda: code(A) != ka), "new code")
    check(T("GET", f"codes/{ka}") == 404, "old code gone")
    # 更新：B 多練一次，A 重新打開看得到
    B.evaluate("state.sessions = state.sessions.filter(s => s.id !== 's0'); saveState(); true"); B.wait_for_timeout(3500); friends(A)
    nb2 = B.evaluate("weekDone()")
    check(nb2 == nb - 1 and wait(lambda: A.inner_text(".fr-wk").startswith(str(nb2))), f"A sees the update {nb} -> {nb2}: " + A.inner_text(".fr-wk"))
    A.click("[data-action=cloud-out]") if False else None
    A.click("[data-tab=me]"); A.click("[data-action=cloud-out]"); A.click("[data-confirm='1']"); A.wait_for_timeout(800); friends(A)
    check("登入後才能加好友" in A.inner_text("#view") and A.evaluate("window.cloud.social.get()") is None, "sign-out clears friends")
print("errors", errors, "FAILS", fails)
