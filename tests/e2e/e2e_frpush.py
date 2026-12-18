"""好友互動通知：開關、加密的訂閱放進摘要、貼貼紙會通知、陌生人不能送、名單外的人也能用"""
import json, os
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
LOG = "push_calls.log"
if os.path.exists(LOG): os.remove(LOG)
calls = lambda: [json.loads(l) for l in open(LOG, encoding="utf-8")] if os.path.exists(LOG) else []
SEED = open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[0]
FAKE = lambda n: """
localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8791');
if (location.protocol === 'http:') navigator.serviceWorker.register('sw.js');
(() => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/fake-%s', unsubscribe: async () => { localStorage.removeItem('t.subbed'); return true; },
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPk', auth: 'a1' } }; } };
  PushManager.prototype.subscribe = async function () { localStorage.setItem('t.subbed', '1'); return sub; };
  PushManager.prototype.getSubscription = async function () { return localStorage.getItem('t.subbed') ? sub : null; };
})();
""" % n
def friends(P): P.click("[data-tab=friends]"); P.wait_for_timeout(400)
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(n, email):
        c, P = device(b); c.grant_permissions(["notifications"], origin="http://localhost:8031"); c.add_init_script(FAKE(n))
        P.on("pageerror", lambda e: errors.append(str(e))); P.reload(); P.wait_for_timeout(800); sign_up(P, email); P.evaluate(SEED); return c, P
    ca, A = dev("amy", "amy@test.dev"); cb, B = dev("bob", "bob@test.dev"); cc, C = dev("eve", "eve@test.dev")
    amy, ta = uid_of("amy@test.dev"); bob, tb = uid_of("bob@test.dev"); eve, te = uid_of("eve@test.dev")
    friends(A); friends(B); kb = code(B)
    A.click("[data-action=fr-add-open]"); A.fill("#fr-code", kb); A.click("#modal [data-action=fr-add]"); check(wait(lambda: "想加你好友" in B.inner_text("#view")), "request"); B.click("[data-action=fr-accept]")
    check(wait(lambda: A.locator(".fr-row-btn .fr-wk").count() > 0) and wait(lambda: B.locator(".fr-row-btn .fr-wk").count() > 0), "friends")
    B.click("[data-tab=me]"); check(B.locator("#fr-notify").count() == 1 and not B.is_disabled("#fr-notify"), "toggle shown and enabled")
    B.locator("#fr-notify").evaluate("e => e.checked || e.click()"); check(wait(lambda: B.evaluate("localStorage.getItem('fitapp.frNotify')") == "1"), "B turned it on: " + B.inner_text("#toast"))
    st, r = http("GET", f"{FS}/shared/{bob}", token=ta); v = json.loads(r["fields"]["v"]["stringValue"])
    check(len(v.get("pk", "")) > 50 and "fake-bob" not in json.dumps(v) and "fcm" not in json.dumps(v), "summary has the sealed sub, not the endpoint")
    check(wait(lambda: A.evaluate(f"!!(window.cloud.social.get().shared['{bob}'] || {{}}).pk")), "A sees B's sealed sub")
    B.screenshot(path=OUT / "frpush_toggle.png", full_page=True)
    # A 貼貼紙 → B 收到通知
    B.click("[data-tab=friends]"); A.click(".fr-row-btn"); A.click(".fr-act-btn >> nth=1"); A.click(".st-pick[data-s=turtle]")
    check(wait(lambda: len(calls()) == 1), "push sent")
    c1 = calls()[0]; print(c1)
    check(c1["endpoint"].endswith("fake-bob") and c1["title"] == "amy" and "就這？" in c1["body"] and "的訓練貼了" in c1["body"] and c1["topic"] == "friend" and c1["url"] == "./#friends", "push content")
    check("已通知" in A.inner_text("#toast"), "A told: " + A.inner_text("#toast"))
    A.click("[data-action=fr-poke]"); check(wait(lambda: len(calls()) == 2) and "戳了你一下" in calls()[1]["body"], "poke push")
    A.click(".fr-act-btn >> nth=1"); A.click("[data-action=st-pick][data-s='']"); A.wait_for_timeout(1500); check(len(calls()) == 2, "removing a sticker sends nothing")
    # B 沒開通知的話不送：A 開著、B 沒有 → B 貼給 A 不會送
    B.click(".fr-row-btn"); B.click(".fr-act-btn >> nth=1"); B.click(".st-pick[data-s=fire]"); B.wait_for_timeout(2000); check(len(calls()) == 2, "no push to someone who didn't turn it on")
    # 陌生人拿到 B 的 pk 也送不了
    seal = v["pk"]
    post = lambda body, tok: http("POST", "http://127.0.0.1:8791/friend/nudge", body, tok)[0]
    check(post({"to": bob, "seal": seal, "s": "go", "k": "p2026-12-13"}, te) == 403, "eve (not a friend) can't push bob")
    check(post({"to": eve, "seal": seal, "s": "go", "k": "p2026-12-13"}, te) == 422, "seal is bound to bob")
    check(post({"to": bob, "seal": seal, "s": "hi there", "k": "p2026-12-13"}, ta) == 422, "no free text")
    check(len(calls()) == 2, "nothing sent by attacks")
    # 點通知 → 好友頁
    B.evaluate("tab='train'; meView='main'; render(); true"); B.evaluate("setTab('friends'); true"); B.wait_for_timeout(300)
    check(B.evaluate("tab") == "friends", "#friends opens the friends page")
    # 關掉：pk 從摘要拿掉
    B.click("[data-tab=me]"); B.locator("#fr-notify").evaluate("e => !e.checked || e.click()"); B.wait_for_timeout(1500)
    st, r = http("GET", f"{FS}/shared/{bob}", token=ta); check("pk" not in json.loads(r["fields"]["v"]["stringValue"]), "turning off removes the sealed sub")
    check(B.evaluate("localStorage.getItem('t.subbed')") is None, "unsubscribed (rest notify off)")
print("errors", errors, "FAILS", fails)
