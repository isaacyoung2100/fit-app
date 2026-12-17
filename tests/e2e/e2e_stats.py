"""統計：預設訓練紀錄；三個頁面各自顯示對的內容；通知開關永遠看得到；沒有重名的全域函式"""
import re, collections
from common import *  # noqa: F401,F403
SEED = open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[0]
R = Path(__file__).resolve().parents[2]
names = collections.Counter(n for f in ("program", "diet", "social", "app") for n in re.findall(r"^(?:async )?function (\w+)", (R / f"{f}.js").read_text(encoding="utf-8"), re.M))
check(not [n for n, c in names.items() if c > 1], f"no duplicate global functions {[n for n, c in names.items() if c > 1]}")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c, A = device(b); A.evaluate(SEED); A.wait_for_timeout(300)
    A.click("[data-tab=data]"); A.wait_for_timeout(300)
    check(A.inner_text(".data-seg .active") == "訓練紀錄", "default is 訓練紀錄: " + A.inner_text(".data-seg .active"))
    A.screenshot(path=OUT / "stats_train.png")
    A.click(".data-seg [data-v=diet]"); A.wait_for_timeout(300); t = A.inner_text("#view"); print(t[:300])
    check(A.locator(".grp-tabs").count() == 0 and "體重趨勢" in t and "日均大卡" in t, "diet view is the diet page")
    A.screenshot(path=OUT / "stats_diet.png", full_page=True)
    A.click(".data-seg [data-v=ex]"); A.wait_for_timeout(300); check(A.locator(".grp-ov.active").count() == 1, "ex view is the overview")
    A.click("[data-tab=me]"); check("切換 App 也通知" in A.inner_text("#view") and A.locator("#rest-notify").is_enabled(), "notify row")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")
    ctx.add_init_script(EMU + "delete window.Notification; delete window.PushManager;")
    X = ctx.new_page(); X.on("pageerror", lambda e: errors.append(str(e))); X.goto(URL); X.click("[data-tab=me]")
    check("切換 App 也通知" in X.inner_text("#view") and "從主畫面" in X.inner_text("#view") and X.locator("#rest-notify").is_disabled(), "iPhone Safari tab: row shown, says why")
print("errors", errors, "FAILS", fails)
