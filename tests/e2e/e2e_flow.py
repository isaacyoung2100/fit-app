"""Training flow on a phone viewport: home, focus mode, auto-collapse, rest ring, summary."""
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:8031/"
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

now = int(time.time() * 1000)
sessions = []
plan = [("push1", [("leg-press", 3, 10), ("hip-thrust", 2, 10), ("lat-pulldown", 3, 10), ("cable-row", 2, 10)]),
        ("push2", [("db-incline-press", 3, 10), ("db-shoulder-press", 3, 10), ("incline-lateral", 2, 12), ("cable-triceps", 2, 12)]),
        ("pull2", [("lat-pulldown", 2, 10), ("db-row", 3, 10), ("db-curl", 2, 12), ("hip-thrust", 3, 10)])]
for k in range(7):
    day, items = plan[k % 3]
    t = now - (20 - k * 2.5) * 86400000
    sessions.append({"id": f"s{k}", "dayId": day, "programId": "20261201", "unit": "kg", "startedAt": t,
                     "endedAt": t + 36 * 60000, "note": "", "mood": k % 5,
                     "items": [{"exId": ex, "target": r, "sets": [{"w": 20 + k, "r": r}] * n} for ex, n, r in items]})
SEED = {"version": 1, "unit": "kg", "restSec": 90, "active": None, "sessions": sessions}

errors = []


def shot(page, name, full=False):
    page.wait_for_timeout(450)
    page.screenshot(path=OUT / name, full_page=full)


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    for scheme in ["light", "dark"]:
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                                  is_mobile=True, has_touch=True, color_scheme=scheme)
        ctx.add_init_script("localStorage.setItem('fitapp.welcome','off')"); page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.goto(URL)
        page.evaluate("d => localStorage.setItem('gymlog.v1', JSON.stringify(d))", SEED)
        page.goto(URL + "#train"); page.reload()
        shot(page, f"{scheme}_1_home.png")
        if scheme == "dark":
            ctx.close()
            continue

        # 開始建議的那天（第 8 次 → push2）
        page.click(".hero")
        assert page.locator(".ex-card.open").count() == 1, "only current card open"
        assert page.locator(".ex-card.is-current").get_attribute("data-i") == "0"
        shot(page, "light_2_session.png")

        # 做完第一個動作的 3 組 → 收合，第二個變成目前
        for _ in range(3):
            page.locator(".ex-card.is-current .set:not(.is-done) .tick").first.click()
        page.wait_for_timeout(500)
        assert page.locator(".ex-card[data-i='0']").get_attribute("class").count("done") == 1
        assert "open" not in page.locator(".ex-card[data-i='0']").get_attribute("class")
        assert page.locator(".ex-card.is-current").get_attribute("data-i") == "1"
        assert page.is_visible("#rest")
        assert page.locator(".ex-card.is-current .ex-main b").inner_text() in page.inner_text("#rest-next")
        assert page.locator("#topbar-progress > div").evaluate("e => parseFloat(e.style.width)") > 0
        shot(page, "light_3_after_first.png")

        # 點收合的第一個動作可以展開回來看
        page.click(".ex-card[data-i='0'] .ex-head")
        assert "open" in page.locator(".ex-card[data-i='0']").get_attribute("class")
        page.click(".ex-card[data-i='0'] .ex-head")
        assert "open" not in page.locator(".ex-card[data-i='0']").get_attribute("class")

        # 切到別的分頁，上方顯示訓練中；點一下回來
        page.click("[data-tab=data]"); page.click("[data-action=data-view][data-v=train]")
        assert "訓練中" in page.inner_text("#topbar-sub")
        page.click("#topbar-sub")
        assert page.locator(".ex-card").count() == 4

        # 全部做完 → 完成
        while page.locator(".ex-card.is-current").count():
            page.locator(".ex-card.is-current .set:not(.is-done) .tick").first.click()
            page.wait_for_timeout(60)
        assert not page.is_visible("#rest")
        page.click("[data-action=finish]")
        page.wait_for_selector("dialog[open] .summary-grid")
        page.wait_for_timeout(300)
        shot(page, "light_4_summary.png")
        page.click("[data-action=mood][data-v='3']")
        page.click("[data-action=close-modal]")

        # 首頁現在建議下一天，本週圈圈有進度
        shot(page, "light_5_home_after.png")
        page.click("[data-tab=data]"); page.click("[data-action=data-view][data-v=train]")
        shot(page, "light_6_history.png", full=True)
        page.click("[data-tab=data]"); page.click("[data-action=data-view][data-v=ex]")
        shot(page, "light_7_progress.png")
        ctx.close()
    browser.close()

print("errors:", errors)
print("ALL OK" if not errors else "HAS ERRORS")
