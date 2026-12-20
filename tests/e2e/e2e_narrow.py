"""窄螢幕手機（360 寬，很多 Android 是這個寬度）：訓練中的重量、目標設定的數字不會被切掉，休息計時不斷行；字體選特大也一樣"""
from playwright.sync_api import sync_playwright
SEED = open("seed_landing.js", encoding="utf-8").read()
URL = "http://127.0.0.1:8031/"; fails = []; er = []
def check(ok, m):
    print("ok  " if ok else "FAIL", m)
    if not ok: fails.append(m)
# 輸入框裡的字比框還寬（被切掉）的有哪些
CUT = "(sel)=>[...document.querySelectorAll(sel)].filter(i=>i.offsetParent&&i.scrollWidth>i.clientWidth+1).map(i=>i.value)"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    for w, fs, theme in ((360, "1.12", "light"), (360, "1.25", "light"), (360, "1.12", "cute"), (375, "1.12", "dark"), (390, "1.25", "light")):
        c = b.new_context(viewport={"width": w, "height": 780})
        c.add_init_script(f"localStorage.setItem('fitapp.welcome','off');localStorage.setItem('fitapp.theme','{theme}');localStorage.setItem('fitapp.fs','{fs}');sessionStorage.setItem('fitapp.meopen','all')")
        P = c.new_page(); P.on("pageerror", lambda e: er.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(400); P.evaluate(SEED)
        J = P.evaluate; tag = f"{w}/{fs}/{theme}"
        # 上次做 102.5 公斤：五個字的重量也要看得到
        J("(()=>{const id=prog().days[0].items[0][0];state.sessions.filter(s=>s.dayId===prog().days[0].id).forEach(s=>s.items.filter(i=>i.exId===id).forEach(i=>i.sets.forEach(x=>x.w=102.5)));saveState();setTab('train');startSession(prog().days[0].id)})()")
        P.wait_for_timeout(400)
        vals = J("[...document.querySelectorAll('.set input[data-field=w]')].filter(i=>i.offsetParent).map(i=>i.value)")
        check("102.5" in vals, f"{tag} 帶出上次的重量 {vals[:3]}")
        cut = J(CUT, ".set input"); check(not cut, f"{tag} 訓練中的重量、次數沒被切掉 {cut}")
        P.locator("[data-action=tick]:visible").first.click(); P.wait_for_timeout(500)
        r = J("(()=>{const l=document.querySelector('.rest-label'),t=document.querySelector('#rest-time').getBoundingClientRect(),b=document.querySelector('.rest-btn').getBoundingClientRect();return [l.getBoundingClientRect().height<parseFloat(getComputedStyle(l).fontSize)*1.9, t.right<=b.left+1]})()")
        check(r[0], f"{tag} 「組間休息」沒有斷行"); check(r[1], f"{tag} 休息時間沒有跟按鈕疊在一起")
        check(J("document.documentElement.scrollWidth<=document.documentElement.clientWidth"), f"{tag} 訓練中畫面沒有左右捲動")
        J("discardSession&&(state.active=null,stopRest(),saveState(),setTab('me'))"); P.wait_for_timeout(200)
        P.click("[data-action=diet-settings]"); P.wait_for_timeout(400)
        n = J("document.querySelectorAll('.goal-grid .inp').length"); cut = J(CUT, ".goal-grid .inp")
        check(n >= 15 and not cut, f"{tag} 目標設定的數字沒被切掉（{n} 格）{cut}")
        tops = J("[...document.querySelectorAll('.goal-grid')].map(g=>new Set([...g.querySelectorAll('.inp')].map(i=>Math.round(i.getBoundingClientRect().top))).size)")
        check(set(tops) == {1}, f"{tag} 目標設定五格對齊同一排 {tops}")
        J("closeModal()"); J("setTab('diet')"); P.wait_for_timeout(200)
        h = J("(()=>{const b=document.querySelector('.btn-weight');return b?b.getBoundingClientRect().height:0})()")
        check(0 < h < 70, f"{tag} 「記體重」沒有斷成兩行 {h}")
        c.close()
    # 最小的手機（320 寬）：每一頁都不會左右超出，一排三格的數字也不會被切掉
    OUTSIDE = """()=>{const W=innerWidth,o=[];for(const e of document.querySelectorAll('.stat, .stat .v, .icon-opt, .icon-opt span, .tabbar button')){const r=e.getBoundingClientRect();if(e.offsetParent&&(r.right>W+.5||(e.matches('.stat')&&e.scrollWidth>e.clientWidth+1)))o.push(e.className+' '+e.textContent.trim().slice(0,20))}return [document.documentElement.scrollWidth<=W,o]}"""
    PAGES = {"飲食": "setTab('diet')", "運動": "setTab('train')", "訓練紀錄": "dataView='train';setTab('data')", "動作進度": "dataView='ex';progressGroup=null;progressEx=null;setTab('data')", "好友": "setTab('friends')", "我的": "setTab('me')"}
    for fs, lang in (("1.12", "en-US"), ("1.25", "en-US"), ("1.25", "zh-TW")):
        c = b.new_context(viewport={"width": 320, "height": 640}, locale=lang)
        c.add_init_script(f"localStorage.setItem('fitapp.welcome','off');localStorage.setItem('fitapp.fs','{fs}');sessionStorage.setItem('fitapp.meopen','all')")
        P = c.new_page(); P.on("pageerror", lambda e: er.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(400); P.evaluate(SEED)
        for name, js in PAGES.items():
            P.evaluate(f"(()=>{{{js}}})()"); P.wait_for_timeout(200); r = P.evaluate(OUTSIDE)
            check(r[0] and not r[1], f"320/{fs}/{lang} {name} 沒有超出畫面 {r[1]}")
        c.close()
    # 電腦版：還沒有身體組成紀錄時，按鈕不會拉滿整張卡
    c = b.new_context(viewport={"width": 1280, "height": 800}, locale="zh-TW"); c.add_init_script("localStorage.setItem('fitapp.welcome','off')")
    P = c.new_page(); P.on("pageerror", lambda e: er.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function'"); P.wait_for_timeout(400)
    P.evaluate("(()=>{dataView='body';setTab('data')})()"); P.wait_for_timeout(200)
    w = P.evaluate("document.querySelector('.body-empty .btn-block').getBoundingClientRect().width")
    check(200 < w <= 360, f"電腦版身體組成空白頁的按鈕寬度 {w}")
    c.close()
print("errors", er, "FAILS", fails)
