"""食物表另外載入：打開 App 後在背後抓、載入中和沒網路有說明、存起來離線能查、換版本只留新的、第一次來的人不抓"""
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:8033/"  # 建置好的 dist/：有 sw.js
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
errors = []


def ok(msg, cond, got=""):
    print(("ok  " if cond else "FAIL ") + msg + ("" if cond else f"  → {got!r}"))
    if not cond:
        errors.append(msg)


READY = "typeof FOODS !== 'undefined'"
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")

    def new(known=True):
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="zh-TW")
        if known:
            ctx.add_init_script("localStorage.setItem('fitapp.welcome','off')")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append("pageerror " + str(e)))
        return ctx, page

    def form(page):
        page.click("[data-tab=diet]")
        page.click("[data-action=diet-add]")

    ctx, page = new()
    page.goto(URL)
    html = page.content()
    ok("食物表沒有塞在頁面裡，網址有內容代號", "const FOODS" not in html and re.search(r"foods\.js\?v=[0-9a-f]{10}'", html), len(html))
    page.wait_for_function(READY, timeout=15000)
    ok("打開 App 就會在背後載入", True)
    page.evaluate("navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => 1)")
    page.wait_for_function("!!navigator.serviceWorker.controller")
    page.reload()
    page.wait_for_function(READY, timeout=15000)
    keys = """caches.open('gymlog-v6').then((c) => c.keys()).then((k) => k.map((r) => r.url).filter((u) => u.includes('foods.js')))"""
    page.wait_for_timeout(300)
    ok("存在手機裡", len(page.evaluate(keys)) == 1, page.evaluate(keys))
    ctx.set_offline(True)
    page.reload()
    form(page)
    page.fill("#mf-name", "茶葉蛋")
    page.wait_for_selector("#mf-hits .pick")
    ok("沒網路重開也能查", "茶葉蛋" in page.inner_text("#mf-hits"), page.inner_text("#mf-hits"))
    got = page.evaluate("fetch('foods.js?v=other').then((r) => r.ok)")
    ok("沒網路又換了版本，先用舊的", got is True, got)
    ctx.set_offline(False)
    page.evaluate("fetch('foods.js?v=newer').then((r) => r.text()).then(() => 1)")
    page.wait_for_timeout(300)
    k = page.evaluate(keys)
    ok("換版本後只留新的", len(k) == 1 and k[0].endswith("v=newer"), k)
    ctx.close()

    # 載入很慢：先說載入中，好了自動跳出來
    ctx, page = new()
    held = []
    page.route("**/foods.js*", lambda r: held.append(r))
    page.goto(URL)
    form(page)
    page.locator("#mf-name").press_sequentially("茶葉蛋")
    page.wait_for_function("document.querySelector('#mf-hits').innerText.includes('載入中')")
    ok("載入中有說明，只抓一次", len(held) == 1, len(held))
    page.screenshot(path=OUT / "1_loading.png")
    held[0].continue_()
    page.wait_for_selector("#mf-hits .pick")
    ok("載好了自動跳出選項", "茶葉蛋" in page.inner_text("#mf-hits"), page.inner_text("#mf-hits"))
    ctx.close()

    # 從來沒下載過又沒網路：說明，照樣能自己填；之後連上了再開就有
    ctx, page = new()
    page.route("**/foods.js*", lambda r: r.abort())
    page.goto(URL)
    form(page)
    page.locator("#mf-name").press_sequentially("茶葉蛋")
    page.wait_for_function("document.querySelector('#mf-hits').innerText.includes('連不上')")
    page.fill("#mf-kcal", "74")
    page.click("[data-action=diet-save]")
    m = page.evaluate("JSON.parse(localStorage.getItem('gymlog.v1')).diet.meals.pop()")
    ok("沒網路照樣能自己記", m["name"] == "茶葉蛋" and m["kcal"] == 74, m)
    page.unroute("**/foods.js*")
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "白飯")
    page.wait_for_selector("#mf-hits .pick")
    ok("連上之後再開就有", "白飯" in page.inner_text("#mf-hits"), page.inner_text("#mf-hits"))
    ctx.close()

    # 第一次來、還在看介紹頁的人：不抓
    ctx, page = new(known=False)
    seen = []
    page.on("request", lambda r: seen.append(r.url) if "foods.js" in r.url else None)
    page.goto(URL)
    page.wait_for_timeout(4000)
    ok("看介紹頁時不下載", not seen, seen)
    ctx.close()
    browser.close()

print("ERRORS:", errors)
sys.exit(1 if errors else 0)
