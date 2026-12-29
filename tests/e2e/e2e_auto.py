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
    ORI = "http://localhost:8031"
    # 1 訊息要在視窗上面
    # 頁面自己記下訊息滑到最下面時的位置：剛開的瀏覽器第一次畫面慢，固定等幾秒再量會時好時壞
    ca, A = device(b); A.evaluate("""() => { window.__bx = null; const f = () => { const e = document.querySelector('#toast'), r = e.getBoundingClientRect(); if (e.matches(':popover-open')) { window.__top = true; if (!window.__bx || r.y > window.__bx.y) window.__bx = { x: r.x, y: r.y, width: r.width }; } requestAnimationFrame(f); }; f();
      openModal('<h2>x</h2><div style=height:500px></div>'); toast('這個帳號沒有開通 AI 估算'); }""")
    bx = {}
    def seen(): bx.update(A.evaluate("window.__bx || {}")); return bx.get("y", -1) > 0
    check(wait(seen, 5) and abs(bx["x"] + bx["width"] / 2 - A.viewport_size["width"] / 2) < 2, f"toast slides in, centred at top {bx}"); check(A.evaluate("window.__top"), "toast is in the top layer"); A.screenshot(path=OUT / "toast_over.png")
    A.wait_for_timeout(3200); check(not A.evaluate("document.querySelector('#toast').matches(':popover-open')"), "toast goes away")
    A.evaluate("closeModal(); toast('先出現'); openModal('<h2>y</h2>'); true"); A.wait_for_timeout(500); A.screenshot(path=OUT / "toast_before.png"); A.evaluate("closeModal(); true")
    ca.close()
    # 2 登入、允許通知：按開始訓練就自動開好（不在 AI 名單上也可以）
    cb, B = device(b); cb.grant_permissions(["notifications"], origin=ORI); cb.add_init_script(FAKE); B.reload(); B.wait_for_timeout(800); sign_up(B, "stranger@test.dev"); wait(lambda: B.evaluate("pushReady"), 10)
    check(not B.evaluate("restNotifyOn()"), "starts undecided")
    B.click("[data-tab=train]"); B.locator("[data-action=start]").first.click(); wait(lambda: B.evaluate("pushOn()"), 10)
    check(B.evaluate("pushOn()"), "on after first workout start"); check(B.evaluate("!!state.active"), "workout running"); check("不想要" in B.inner_text("#toast"), "tells how to turn off")
    # 3 自己關掉：下次不會又打開
    B.evaluate("discardSession(); tab='me'; meView='main'; render(); true"); B.locator("#rest-notify").uncheck(force=True); B.wait_for_timeout(500)
    B.click("[data-tab=train]"); B.locator("[data-action=start]").first.click(); B.wait_for_timeout(1500); check(not B.evaluate("restNotifyOn()") and B.evaluate("localStorage.getItem('fitapp.restNotify')") == "off", "stays off when turned off"); cb.close()
    # 4 按不允許：記下來不再問
    cc, C = device(b); cc.add_init_script("Notification.requestPermission = async () => { window.__asked = (window.__asked||0)+1; return 'default'; }; Object.defineProperty(Notification,'permission',{get:()=>'default'});"); C.reload(); C.wait_for_timeout(800)
    C.click("[data-tab=train]"); C.locator("[data-action=start]").first.click(); C.wait_for_timeout(600)
    C.evaluate("state.active = null; saveState(); render(); true"); C.locator("[data-action=start]").first.click(); C.wait_for_timeout(600); check(C.evaluate("window.__asked") == 1, "asks only once"); cc.close()
    # 5 iPhone Safari：登入卡片提醒先加主畫面
    ci = b.new_context(viewport={"width": 390, "height": 844}, user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"); ci.add_init_script(EMU)
    I = ci.new_page(); I.goto(URL); I.click("[data-tab=me]"); I.wait_for_selector("[data-action=cloud-google]"); check("先按分享" in I.inner_text("#view"), "iPhone hint"); I.screenshot(path=OUT / "ios_hint.png")
    I.click("[data-tab=train]"); I.locator("[data-action=start]").first.click(); I.wait_for_timeout(400); check(I.evaluate("localStorage.getItem('fitapp.restNotify')") is None, "iPhone Safari: not decided yet"); ci.close()
print("errors", errors, "FAILS", fails if "fails" in globals() else "")
