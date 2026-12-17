"""電腦版：選單在左、兩欄、單欄畫面、視窗拉寬拉窄、打字中不重畫、休息計時與介紹頁位置"""
from playwright.sync_api import sync_playwright
SEED = open("seed_landing.js", encoding="utf-8").read()
URL = "http://127.0.0.1:8031/"; fails = []; er = []
def check(ok, m):
    print("ok  " if ok else "FAIL", m)
    if not ok: fails.append(m)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 1280, "height": 800})
    c.add_init_script("localStorage.setItem('fitapp.welcome','off')")
    P = c.new_page(); P.on("pageerror", lambda e: er.append(str(e))); P.goto(URL); P.wait_for_timeout(900); P.evaluate(SEED)
    J = P.evaluate
    cols = "document.querySelectorAll('.desk-cols').length"
    P.click("[data-tab=diet]"); t = J("(()=>{const r=document.querySelector('.tabbar').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    check(t == [0, 0, 216, 800], f"選單在左邊整條 {t}"); check(J(cols) == 1, "飲食兩欄")
    P.click("text=新增飲食紀錄"); P.wait_for_timeout(300); check(P.locator("#modal").is_visible(), "兩欄裡的按鈕能按"); P.keyboard.press("Escape"); P.wait_for_timeout(300)
    P.click("[data-tab=me]"); P.wait_for_timeout(200); check(J(cols) == 1, "我的兩欄")
    n = J("[...document.querySelectorAll('.desk-col')].map(c=>c.children.length)"); check(min(n) > 0, f"兩欄都有東西 {n}")
    # 標題不會單獨留在欄尾
    for js in ("setTab('me')", "dataView='ex';progressGroup=null;progressEx=null;setTab('data')", "dataView='body';render()", "dataView='train';render()"):
        J(js); P.wait_for_timeout(150); check(not J("[...document.querySelectorAll('.desk-col')].some(c=>c.lastElementChild.matches('.section-title'))"), f"標題跟著內容 {js[:30]}")
    P.set_viewport_size({"width": 390, "height": 844}); P.wait_for_timeout(400)
    check(J(cols) == 0, "縮成手機：變回一欄"); check(J("document.querySelector('.tabbar').getBoundingClientRect().top") > 700, "手機：選單在下面")
    P.set_viewport_size({"width": 844, "height": 390}); P.wait_for_timeout(300); check(J("document.querySelector('.tabbar').getBoundingClientRect().left+document.querySelector('.tabbar').getBoundingClientRect().width") == 844, "手機橫放：選單還在下面")
    P.set_viewport_size({"width": 1280, "height": 800}); P.wait_for_timeout(400); check(J(cols) == 1, "拉寬：變兩欄")
    # 訓練中：單欄、打字時縮放視窗不會丟字
    P.click("[data-tab=train]"); P.locator("[data-action=start]").first.click(); P.wait_for_timeout(500)
    check(J(cols) == 0, "訓練中單欄"); i = P.locator("#view input[inputmode]:visible").first; i.fill("77")
    P.set_viewport_size({"width": 1000, "height": 800}); P.wait_for_timeout(400); check(i.input_value() == "77", "打字時縮放不會丟字")
    P.set_viewport_size({"width": 1280, "height": 800}); P.wait_for_timeout(300)
    P.locator("[data-action=tick]:visible").first.click(); P.wait_for_timeout(600)
    r = J("(()=>{const r=document.querySelector('.rest').getBoundingClientRect(),m=document.querySelector('#view .card').getBoundingClientRect();return [r.width,r.left+r.width/2,m.left+m.width/2]})()")
    check(r[0] > 0 and abs(r[1] - r[2]) < 12, f"休息計時對齊內容 {r}"); P.screenshot(path="out/desk_live.png")
    c2 = b.new_context(viewport={"width": 1280, "height": 800}); W = c2.new_page(); W.on("pageerror", lambda e: er.append(str(e))); W.goto(URL); W.wait_for_timeout(900)
    x = W.evaluate("(()=>{const r=document.querySelector('#welcome').getBoundingClientRect();return Math.abs(r.left-(document.documentElement.clientWidth-r.right))})()")
    check(x < 2 and not W.locator(".tabbar").is_visible(), f"介紹頁置中、沒有選單 {x}")
    W.locator("[data-action=wl-start]").first.click(); W.wait_for_timeout(300); x = W.evaluate("(()=>{const r=document.querySelector('.su-in').getBoundingClientRect();return Math.abs(r.left-(document.documentElement.clientWidth-r.right))})()"); check(x < 2, f"引導置中 {x}")
print("errors", er, "FAILS", fails)
