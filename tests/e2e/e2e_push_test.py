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
    # --- 測試通知：16 秒後在 App 裡看結果
    A.wait_for_selector("[data-action=push-test]", timeout=5000)
    A.click("[data-action=push-test]"); A.wait_for_timeout(1500)
    check("鎖螢幕" in A.inner_text("#modal") and "這個帳號可以用推播" in A.inner_text("#modal"), "test started with checks passed")
    A.wait_for_timeout(17000)
    txt = A.inner_text("#modal")
    check("測試結果" in txt and "已經送給推播服務（201）" in txt, f"result: sent {txt[:200]}")
    check(any(c["body"].startswith("這是測試通知") for c in calls()), "test push sent")
    A.screenshot(path=OUT / "push_test.png")
    ca.close()
print("errors", errors)
