"""iPhone 主畫面版：整頁不捲、只有 #app 裡面捲；底部選單和標題固定；打完字打勾會先收鍵盤；其他裝置照舊"""
from common import *  # noqa: F401,F403
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1"
SEED = """(() => { const p = prog(), D = 864e5, b = Date.now(); state.sessions = [9, 6, 3, 1].map((k, i) => { const d = p.days[i % p.days.length]; return { id: 's' + k, dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: b - k * D, endedAt: b - k * D + 24e5, note: '', mood: null,
  items: d.items.map(([id, n, r]) => ({ exId: id, target: r, sets: Array.from({ length: n }, () => ({ w: 20, r })) })) }; }); saveState(); render(); })()"""
BARS = """(() => { const b = document.querySelector('.tabbar').getBoundingClientRect(), t = document.querySelector('.topbar').getBoundingClientRect(); return { bar: Math.round(innerHeight - b.bottom), top: Math.round(t.top), win: Math.round(scrollY), app: Math.round(document.querySelector('#app').scrollTop) }; })()"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(ios, standalone, w=393, h=852):
        c = b.new_context(viewport={"width": w, "height": h}, has_touch=True, **({"user_agent": UA} if ios else {}))
        c.add_init_script(EMU + ("Object.defineProperty(navigator,'standalone',{get:()=>true});" if standalone else ""))
        P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function' && document.querySelector('#view').children.length>0"); P.evaluate(SEED); return c, P
    c, P = dev(True, True)
    check(P.evaluate("document.documentElement.classList.contains('frame')"), "home screen iPhone uses the frame")
    for t in ("train", "data", "me"):
        P.click(f"[data-tab={t}]"); P.wait_for_timeout(300); P.mouse.move(190, 400); P.mouse.wheel(0, 700); P.wait_for_timeout(900)  # 點完 80、350、800 毫秒各歸位一次（捲 1px 再捲回來），等做完再量
        r = P.evaluate(BARS); check(r["bar"] == 0 and r["top"] == 0 and r["win"] == 0 and r["app"] > 100, f"{t}: page scrolls inside, bars stay put {r}")
    P.evaluate("window.scrollTo(0, 300)"); check(P.evaluate("scrollY") == 0, "the page itself can't be pushed")
    last = P.evaluate("(() => { const a = document.querySelector('#app'); a.scrollTop = 1e6; return document.querySelector('#view').getBoundingClientRect().bottom <= document.querySelector('.tabbar').getBoundingClientRect().top; })()"); check(last, "the last line isn't hidden behind the bar")
    P.click("[data-tab=data]"); check(P.evaluate("document.querySelector('#app').scrollTop") == 0, "changing tabs starts at the top")
    # 訓練中：打字 → 打勾，輸入框先失焦（鍵盤正常收起來）
    P.evaluate("startSession(prog().days[0].id); setTab('train')"); P.wait_for_selector(".set input[data-field=w]")
    w = P.locator(".set input[data-field=w]").first; w.click(); w.fill("42.5"); check(P.evaluate("isField(document.activeElement)"), "typing")
    P.evaluate("window.__bl = 0; document.activeElement.addEventListener('blur', () => window.__bl++)")
    P.evaluate("document.querySelector('[data-action=tick]').dispatchEvent(new MouseEvent('click', { bubbles: true }))"); P.wait_for_timeout(1000)
    check(P.evaluate("window.__bl") == 1 and not P.evaluate("isField(document.activeElement)"), "tick closes the keyboard before redrawing")
    check(P.evaluate("[state.active.items[0].sets[0].w, state.active.items[0].sets[0].done]") == [42.5, True], "the typed weight is kept")
    r = P.evaluate(BARS); check(r["bar"] == 0 and r["win"] == 0, f"bars in place after typing {r}")
    rest = P.evaluate("(() => { const a = document.querySelector('.rest').getBoundingClientRect(), b = document.querySelector('.tabbar').getBoundingClientRect(); return b.top - a.bottom; })()"); check(8 <= rest <= 16, f"rest bar sits right above the menu {rest}")
    P.screenshot(path=OUT / "frame_live.png")
    # 收鍵盤後真的有捲一下（系統才會重算點的位置），而且捲完回到原位、裡面的位置不變
    P.evaluate("(() => { document.querySelector('#app').scrollTop = 120; window.__ys = []; addEventListener('scroll', () => window.__ys.push(scrollY)); })()")
    r = P.evaluate("(() => { const q = () => { const b = document.querySelector('#app').getBoundingClientRect(); return [b.top, b.height]; }; const a = q(); healViewport(); const m = [...q(), scrollY]; return [a, m]; })()")
    check(r[1][:2] == r[0] and r[1][2] == 1, f"nothing on screen moves during the nudge {r}"); P.wait_for_timeout(100)
    P.evaluate("healViewport()"); P.wait_for_timeout(300)
    r = P.evaluate("[Math.max(0, ...window.__ys), scrollY, document.documentElement.classList.contains('nudge'), Math.round(document.querySelector('#app').scrollTop), getComputedStyle(document.querySelector('#app')).position]")
    check(r == [1, 0, False, 120, "absolute"], f"closing the keyboard really nudges the page and puts it back {r}")
    # 打完字馬上點每一組的勾：勾到的就是點的那一組
    P.evaluate("document.querySelector('#app').scrollTop = 0")
    n = P.evaluate("state.active.items[0].sets.length")
    for k in range(1, n - 1):
        P.locator(f".set[data-i='0'][data-s='{k}'] input[data-field=r]").tap(); P.keyboard.type("9")
        P.locator(f".set[data-i='0'][data-s='{k}'] [data-action=tick]").tap(); P.wait_for_timeout(60)
        got = P.evaluate("state.active.items[0].sets.map((s) => !!s.done)")
        check(got == [j <= k for j in range(n)], f"ticking set {k + 1} right after typing ticks that set {got}")
        P.wait_for_timeout(120)
    P.evaluate("scrollToCard(state.active.items.length - 1)"); P.wait_for_timeout(900); r = P.evaluate(BARS); check(r["app"] > 100 and r["win"] == 0 and r["top"] == 0, f"jumping to a card scrolls inside {r}")
    P.click("[data-tab=me]"); P.evaluate("document.querySelector('.me-foot').scrollIntoView()")
    for _ in range(5): P.locator("[data-action=vp-report]").click()
    check(wait(lambda: "frame" in P.inner_text("#toast")), "tapping five times shows the numbers: " + P.inner_text("#toast"))
    # 介紹頁、第一次設定照樣能捲
    P.evaluate("showWelcome()"); P.wait_for_timeout(300); P.mouse.move(190, 400); P.mouse.wheel(0, 600); check(wait(lambda: P.evaluate("scrollY") > 200, 5), f"welcome page still scrolls {P.evaluate('[scrollY, innerHeight, document.documentElement.scrollHeight, document.documentElement.className, getComputedStyle(document.body).overflow]')}"); P.evaluate("healViewport()"); check(P.evaluate("scrollY") > 200, "the fix doesn't move the welcome page"); c.close()
    # 其他：Safari 直接開、Android、電腦都不用這個模式
    for name, ios, w, h in (("Safari", True, 393, 852), ("Android", False, 393, 852), ("desktop", False, 1280, 800)):
        c, P = dev(ios, False, w, h); P.click("[data-tab=me]"); P.wait_for_timeout(200); P.mouse.move(w // 2, 400); P.mouse.wheel(0, 600); P.wait_for_timeout(300)
        r = P.evaluate(BARS); check(not P.evaluate("document.documentElement.classList.contains('frame')") and r["win"] > 50 and r["app"] == 0 and (r["bar"] == 0 or w > 900), f"{name}: normal page scroll {r}")
        if ios: y = P.evaluate("scrollY"); P.evaluate("healViewport()"); check(P.evaluate("scrollY") == y, "the nudge ends where it started")
        c.close()
print("errors", errors, "FAILS", fails)
