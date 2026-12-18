"""電腦版：選單在最上面、內容一欄置中、飲食和運動的儀表板、各頁頁首、視窗拉寬拉窄、打字中不重畫、休息計時與介紹頁位置"""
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
    check(t == [0, 0, 1280, 64], f"選單在最上面一條 {t}")
    m = J("(()=>{const r=document.querySelector('#view > .dk-head').getBoundingClientRect();return [Math.round(r.left),Math.round(1280-r.right),Math.round(r.top)]})()")
    check(abs(m[0] - m[1]) < 2 and m[2] >= 64, f"內容置中、在選單下面 {m}")
    dk = "!!document.querySelector('#view > .dk-head')"
    check(J(dk) and J("document.querySelectorAll('.dk-kpi').length") == 4 and J(cols) == 0, "飲食：儀表板（頁首＋四格數字），不再分欄")
    check(not P.locator(".topbar").is_visible(), "儀表板自己有頁首，原本的頁首藏起來")
    P.click(".dk-head >> text=新增飲食紀錄"); P.wait_for_timeout(300); check(P.locator("#modal").is_visible(), "頁首的按鈕能按"); P.keyboard.press("Escape"); P.wait_for_timeout(300)
    P.click(".dk-pager [data-action=diet-prev]"); P.wait_for_timeout(200); check(J("document.querySelector('.dk-cal span').textContent") == "昨天", "前一天")
    P.click("[data-action=diet-today]"); P.wait_for_timeout(200); check(J("document.querySelector('.dk-cal span').textContent") == "今天", "回到今天")
    P.click("[data-tab=train]"); P.wait_for_timeout(200)
    check(J("document.querySelectorAll('.dk-ex tbody tr').length") > 0 and J("document.querySelectorAll('.dk-day').length") == 7, "運動：下一個課表的動作表、本週七天")
    P.click("[data-tab=me]"); P.wait_for_timeout(200); check(J(cols) == 0, "我的：一欄往下")
    check(J(dk) and J("document.querySelectorAll('#view > .dk-prof .dk-prof-stats > div').length") >= 3, "我的：頁首和帳號、累計的焦點卡")
    J("document.querySelector('details.me-fold[data-fold=acct]').open=false"); P.click(".dk-prof [data-action=dk-signin]"); P.wait_for_timeout(300)
    check(J("document.querySelector('details.me-fold[data-fold=acct]').open"), "焦點卡的「登入」打開帳號那一格")
    P.click("[data-tab=friends]"); P.wait_for_timeout(200); check(J(dk) and P.locator(".dk-fr-intro").is_visible(), "好友：沒登入時的介紹")
    P.click(".dk-fr-intro [data-action=dk-signin]"); P.wait_for_timeout(300); check(J("tab") == "me", "好友的「先登入」到我的")
    J("dataView='train';setTab('data')"); P.wait_for_timeout(200)
    check(J(dk) and P.locator(".dk-head [data-action=train-share]").is_visible() and not P.locator(".share-open").is_visible(), "統計：頁首有分享，原本的按鈕藏起來")
    # 圖表在電腦上畫寬一點：字不會被放大
    for js in ("dataView='diet';setTab('data')", "dataView='ex';progressGroup='臀腿';progressEx='leg-press';render()"):
        J(js); P.wait_for_timeout(200); vb = J("[...document.querySelectorAll('#view svg.chart')].map(s=>s.viewBox.baseVal.width)")
        check(vb and all(v == 700 for v in vb), f"圖表畫寬 {js[:20]} {vb}")
    for js in ("setTab('me')", "dataView='ex';progressGroup=null;progressEx=null;setTab('data')", "dataView='body';render()", "dataView='train';render()", "setTab('friends')"):
        J(js); P.wait_for_timeout(150); check(J(cols) == 0 and J(dk), f"一欄、有頁首 {js[:30]}")
    P.set_viewport_size({"width": 390, "height": 844}); P.wait_for_timeout(400)
    J("setTab('diet')"); P.wait_for_timeout(200); check(not J(dk) and J("!!document.querySelector('.diet-nav')"), "縮成手機：飲食變回手機版")
    J("dataView='diet';setTab('data')"); P.wait_for_timeout(200); check(J("[...document.querySelectorAll('#view svg.chart')].every(s=>s.viewBox.baseVal.width===340)"), "縮成手機：圖表照舊"); check(J("document.querySelector('.tabbar').getBoundingClientRect().top") > 700, "手機：選單在下面")
    P.set_viewport_size({"width": 844, "height": 390}); P.wait_for_timeout(300); check(J("document.querySelector('.tabbar').getBoundingClientRect().left+document.querySelector('.tabbar').getBoundingClientRect().width") == 844, "手機橫放：選單還在下面")
    P.set_viewport_size({"width": 1280, "height": 800}); P.wait_for_timeout(400); check(J(dk), "拉寬：變回儀表板")
    # 訓練中：單欄、打字時縮放視窗不會丟字
    P.click("[data-tab=train]"); P.locator("[data-action=start]").first.click(); P.wait_for_timeout(500)
    check(J("document.body.classList.contains('desk-one')") and not J(dk), "訓練中：窄一點置中，用原本的頁首"); i = P.locator("#view input[inputmode]:visible").first; i.fill("77")
    P.set_viewport_size({"width": 800, "height": 800}); P.wait_for_timeout(400); check(i.input_value() == "77", "打字時縮放跨過電腦版界線不會丟字")
    P.set_viewport_size({"width": 1280, "height": 800}); P.wait_for_timeout(300)
    P.locator("[data-action=tick]:visible").first.click(); P.wait_for_timeout(600)
    r = J("(()=>{const r=document.querySelector('.rest').getBoundingClientRect(),m=document.querySelector('#view .card').getBoundingClientRect();return [r.width,r.left+r.width/2,m.left+m.width/2]})()")
    check(r[0] > 0 and abs(r[1] - r[2]) < 12, f"休息計時對齊內容 {r}"); P.screenshot(path="out/desk_live.png")
    c2 = b.new_context(viewport={"width": 1280, "height": 800}); W = c2.new_page(); W.on("pageerror", lambda e: er.append(str(e))); W.goto(URL); W.wait_for_timeout(900)
    x = W.evaluate("(()=>{const r=document.querySelector('#welcome').getBoundingClientRect();return Math.abs(r.left-(document.documentElement.clientWidth-r.right))})()")
    check(x < 2 and not W.locator(".tabbar").is_visible(), f"介紹頁置中、沒有選單 {x}")
    W.locator("[data-action=wl-start]").first.click(); W.wait_for_timeout(300); x = W.evaluate("(()=>{const r=document.querySelector('.su-in').getBoundingClientRect();return Math.abs(r.left-(document.documentElement.clientWidth-r.right))})()"); check(x < 2, f"引導置中 {x}")
print("errors", er, "FAILS", fails)
