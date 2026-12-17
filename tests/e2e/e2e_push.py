"""休息提醒推播：開關訂閱、打勾排推播、跳過就不送、App 關掉照送、service worker 跳通知"""
import json, os, time
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
LOG = "push_calls.log"
if os.path.exists(LOG): os.remove(LOG)
calls = lambda: [json.loads(l) for l in open(LOG, encoding="utf-8")] if os.path.exists(LOG) else []
FAKE = """
localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8791');
if (location.protocol === 'http:') navigator.serviceWorker.register('sw.js');
(() => {
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/fake-1', unsubscribe: async () => { window.__subbed = false; return true; },
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'BPk', auth: 'a1' } }; } };
  PushManager.prototype.subscribe = async function (o) { window.__subOpts = o && o.applicationServerKey && o.applicationServerKey.length; window.__subbed = true; return sub; };
  PushManager.prototype.getSubscription = async function () { return window.__subbed || localStorage.getItem('t.subbed') ? sub : null; };
})();
"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b); ca.grant_permissions(["notifications"], origin="http://localhost:8031"); ca.add_init_script(FAKE)
    A.reload(); A.wait_for_timeout(800)
    sign_up(A, "me@test.dev"); A.wait_for_timeout(800)
    A.evaluate("meView = 'main'; render(); true") if A.evaluate("typeof meView") == "string" else None
    A.wait_for_selector("#rest-notify", state="attached", timeout=10000)
    check(A.evaluate("pushReady"), "health says push ready")
    check(not A.is_disabled("#rest-notify"), f"switch enabled: {A.evaluate('restNotifyHint()')}")
    A.locator("#rest-notify").check(force=True); A.wait_for_timeout(1500)
    print("DBG0", A.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => 'ready'), new Promise((r) => setTimeout(() => r('timeout'), 2000))])"), A.evaluate("navigator.serviceWorker.getRegistrations().then((l) => l.length)"), A.evaluate("document.querySelector('#rest-notify').checked"))
    print("DBG", A.evaluate("[window.__subOpts, localStorage.getItem('fitapp.restNotify'), Notification.permission, restNotifyOn(), pushPossible(), document.querySelector('#toast') && document.querySelector('#toast').innerText]"))
    check(A.evaluate("window.__subOpts") == 65 and A.evaluate("pushOn()"), "subscribed with the 65-byte public key")
    A.evaluate("localStorage.setItem('t.subbed', '1')")
    # --- 打勾 → 排推播 → 3 秒後送出
    A.evaluate("startSession('push2'); state.active.items.forEach((it) => it.sets.forEach((s) => { s.w = 20; })); tab = 'train'; render(); true"); A.wait_for_timeout(1500)
    A.click(".set[data-i='0'][data-s='0'] .tick"); A.wait_for_timeout(500)
    A.screenshot(path=OUT / "push_dbg.png")
    print("DBG2", A.evaluate("[!!state.active, state.active && state.active.items[0].sets[0].done, !!rest, restPushId, pushOn(), tab, document.querySelectorAll('.tick').length]"))
    rid = A.evaluate("restPushId")
    check(bool(rid), "push scheduled on tick")
    wait(lambda: len(calls()) == 1, 10)
    c1 = calls()
    check(len(c1) == 1 and c1[0]["id"] == rid and c1[0]["endpoint"].endswith("fake-1") and c1[0]["body"].startswith("下一組："), f"push sent {c1}")
    # --- 打勾後馬上跳過休息 → 不送
    A.click(".set[data-i='0'][data-s='1'] .tick"); A.wait_for_timeout(600)
    A.click("[data-action=rest-skip]"); A.wait_for_timeout(5000)
    check(len(calls()) == 1, f"skipped rest → no push ({len(calls())})")
    # --- 又打勾再打勾：只有最後一次會送
    A.click(".set[data-i='0'][data-s='2'] .tick"); A.wait_for_timeout(400)
    A.click("[data-action=rest-add]"); A.wait_for_timeout(5500)
    c3 = calls()
    check(len(c3) == 2 and c3[-1]["id"] == A.evaluate("restPushId"), f"+30 秒 reschedules, only the newest sends ({len(c3)})")
    # --- 打勾後 App 直接關掉（像 iPhone 切到背景）→ 伺服器照送
    A.evaluate("stopRest(); true")
    A.click(".ex-card[data-i='1'] .ex-head"); A.wait_for_timeout(200)
    A.click(".set[data-i='1'][data-s='0'] .tick"); A.wait_for_timeout(800)
    ca.close()
    wait(lambda: len(calls()) == 3, 10)
    check(len(calls()) == 3, "app closed after tick → still pushed")
    # --- service worker 收到推播 → 跳通知
    cb = b.new_context(); cb.grant_permissions(["notifications"], origin="http://localhost:8031")
    cb.add_init_script("if (location.protocol === 'http:') navigator.serviceWorker.register('sw.js');")
    B = cb.new_page(); B.goto(URL); B.wait_for_timeout(1500)
    print("SW", B.evaluate("navigator.serviceWorker.getRegistrations().then((l) => l.length)"))
    cdp = cb.new_cdp_session(B); regs = []
    cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: regs.extend(e["registrations"]))
    cdp.send("ServiceWorker.enable"); B.wait_for_timeout(800)
    reg = [r for r in regs if r["scopeURL"].startswith("http://localhost:8031")][0]
    cdp.send("ServiceWorker.deliverPushMessage", {"origin": "http://localhost:8031", "registrationId": reg["registrationId"], "data": json.dumps({"title": "休息結束，該上了！", "body": "下一組：臥推 60kg × 8", "id": "r1"})})
    B.wait_for_timeout(1000)
    n = B.evaluate("navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((x) => [x.title, x.body, x.tag]))")
    check(n == [["休息結束，該上了！", "下一組：臥推 60kg × 8", "rest"]], f"service worker shows the notification {n}")
    cb.close()
    # --- 不在名單上的帳號：開關打不開
    cn, N = device(b); cn.grant_permissions(["notifications"], origin="http://localhost:8031"); cn.add_init_script(FAKE)
    N.reload(); N.wait_for_timeout(800); sign_up(N, "stranger@test.dev"); N.wait_for_timeout(800)
    N.wait_for_selector("#rest-notify", state="attached", timeout=10000)
    N.locator("#rest-notify").check(force=True); N.wait_for_timeout(1500)
    check(N.evaluate("restNotifyOn()") and N.is_checked("#rest-notify"), "any signed-in account can turn push on")
    cn.close()
    # --- iPhone 沒從主畫面打開：開關鎖住並說明
    ci = b.new_context(user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")
    I = ci.new_page(); I.goto(URL); I.evaluate("localStorage.clear()"); I.reload(); I.wait_for_timeout(500)
    I.evaluate("tab = 'me'; meView = 'main'; render(); true"); I.wait_for_timeout(300)
    if I.locator("#rest-notify").count():
        check(I.is_disabled("#rest-notify") and "主畫面" in I.evaluate("restNotifyHint()"), "iPhone in Safari: switch disabled, says open from home screen")
    ci.close()
print("errors", errors)
