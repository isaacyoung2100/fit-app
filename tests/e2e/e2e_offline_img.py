"""沒訊號時可愛主題的圖還在：sw.js 把自己網站的圖存起來（瀏覽器自己只留一小時），Lulu、Mimi 有網路時會先全部抓好"""
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:8033/"; fails = []; er = []  # 建置好的 dist/：有 sw.js
def check(ok, m):
    print("ok  " if ok else "FAIL", m)
    if not ok: fails.append(m)
KEYS = "caches.keys().then(async ks=>{const o=[];for(const k of ks)for(const r of await (await caches.open(k)).keys())o.push(new URL(r.url).pathname);return o})"
IMGS = "[...document.querySelectorAll('#view img, .topbar img')].filter(i=>i.offsetParent).map(i=>[i.getAttribute('src'),i.complete&&i.naturalWidth>0])"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844})
    c.add_init_script("localStorage.setItem('fitapp.welcome','off');localStorage.getItem('fitapp.theme')||localStorage.setItem('fitapp.theme','cute')")
    P = c.new_page(); P.set_default_timeout(15000); P.on("pageerror", lambda e: er.append(str(e)))
    c.new_cdp_session(P).send("Network.setCacheDisabled", {"cacheDisabled": True})  # 當作瀏覽器留的那一份已經過期
    P.goto(URL); P.wait_for_function("typeof prog==='function'")
    # 正式站是 https 才會註冊，這裡自己註冊
    P.evaluate("navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).then(()=>1)")
    P.wait_for_function("!!navigator.serviceWorker.controller"); P.reload(); P.wait_for_function("typeof prog==='function'")
    # 只開過飲食這一頁，四張圖也要都存好
    want = ["/mascots/lulu.png", "/mascots/mimi.png", "/mascots/lulu-avatar.png", "/mascots/mimi-avatar.png"]
    try: P.wait_for_function(f"{KEYS}.then(k=>{want}.every(w=>k.includes(w)))", timeout=12000)
    except Exception: pass
    keys = P.evaluate(KEYS); check(all(w in keys for w in want), f"有網路時 Lulu、Mimi 四張圖都存起來 {[k for k in keys if 'mascot' in k]}")
    c.set_offline(True); P.reload(); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(500)
    seen = 0
    for t in ("train", "diet", "me"):
        P.evaluate(f"setTab('{t}')"); P.wait_for_timeout(500); im = P.evaluate(IMGS); seen += len(im)
        check(all(ok for _, ok in im), f"沒訊號：{t} 的圖都看得到 {[s for s, ok in im if not ok]}")
    check(seen >= 4, f"三頁一共看到 {seen} 張圖")
    # 換成別的主題再換回來，也不用網路
    P.evaluate("setTheme('light')"); P.wait_for_timeout(200); P.evaluate("setTheme('cute');setTab('train')"); P.wait_for_timeout(500)
    im = P.evaluate(IMGS); check(im and all(ok for _, ok in im), "沒訊號：換主題再換回來，圖還在")
    c.set_offline(False); P.reload(); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(600)
    check(P.evaluate("document.querySelector('meta[name=fitapp-build]').content") != "__BUILD__" and all(ok for _, ok in P.evaluate(IMGS)), "恢復網路後照常")
print("errors", er, "FAILS", fails)
