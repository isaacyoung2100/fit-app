"""Diet tab on a phone viewport: day type, meals form, quick picks, weight, overview, backup round trip."""
import json
import sys
import time
from datetime import date, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:8031/"
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)

now = int(time.time() * 1000)
today = date.today()
k = lambda d: d.isoformat()

# 今天有一筆健身紀錄 → 今天自動是訓練日
SESSIONS = [{"id": "g1", "dayId": "push1", "programId": "20261201", "unit": "kg", "startedAt": now - 3600000,
             "endedAt": now - 1200000, "note": "", "mood": 3,
             "items": [{"exId": "leg-press", "target": 10, "sets": [{"w": 30, "r": 10}]}]}]
meals = []
weights = {}
for i in range(1, 7):
    d = k(today - timedelta(days=i))
    meals += [
        {"id": f"b{i}", "date": d, "meal": "早餐", "name": "燕麥優格", "kcal": 320, "p": 18, "c": 45, "f": 8, "note": "", "at": now - i * 86400000},
        {"id": f"l{i}", "date": d, "meal": "午餐", "name": "雞胸肉便當", "kcal": 620 + i * 20, "p": 42, "c": 70, "f": 16, "note": "", "at": now - i * 86400000 + 1000},
    ]
    weights[d] = 52.4 - i * 0.1
SEED = {"version": 1, "unit": "kg", "restSec": 90, "active": None, "sessions": SESSIONS,
        "diet": {"meals": meals, "weights": weights}}

errors = []


def shot(page, name, full=False):
    page.wait_for_timeout(400)
    page.screenshot(path=OUT / name, full_page=full)


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                              is_mobile=True, has_touch=True, color_scheme="light", accept_downloads=True)
    ctx.add_init_script("localStorage.setItem('fitapp.welcome','off')"); page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: m.type == "error" and errors.append(m.text))
    page.goto(URL)
    page.evaluate("d => localStorage.setItem('gymlog.v1', JSON.stringify(d))", SEED)
    page.reload()
    page.click("[data-tab=diet]")
    view = lambda: page.inner_text("#view")

    # 今天有練 → 訓練日（自動），目標 1550
    assert "訓練日" in page.inner_text(".ds-type"), page.inner_text(".ds-type")
    assert "自動" in page.inner_text(".ds-type")
    assert "/ 1550 kcal" in view()
    assert "這天還沒有紀錄" in view()
    shot(page, "1_today_empty.png", full=True)

    # 新增：常吃快選帶入「雞胸肉便當」
    page.click("[data-action=diet-add]")
    assert page.locator(".quick .pick").count() == 2
    page.click(".quick .pick:has-text('雞胸肉便當')")
    assert page.input_value("#mf-name") == "雞胸肉便當"
    assert page.input_value("#mf-p") == "42"
    page.select_option("#mf-meal", "午餐")
    shot(page, "2_form_quick.png")
    page.click("[data-action=diet-save]")

    # 手動新增：滑桿 → 數字同步；營養素換算提示
    page.click("[data-action=diet-add]")
    page.select_option("#mf-meal", "晚餐")
    page.fill("#mf-name", "鮭魚飯")
    page.locator("#mf-kcal-r").fill("500")
    assert page.input_value("#mf-kcal") == "500"
    page.fill("#mf-p", "35")
    assert page.locator("#mf-p-r").input_value() == "35"
    page.fill("#mf-c", "60")
    page.fill("#mf-f", "18")  # 35*4+60*4+18*9 = 542
    assert "542" in page.inner_text("#mf-calc")
    page.click("[data-action=diet-apply-est]")
    assert page.input_value("#mf-kcal") == "542"
    page.fill("#mf-note", "少飯")
    page.click("[data-action=diet-save]")

    v = view()
    assert "雞胸肉便當" in v and "鮭魚飯" in v and "少飯" in v
    kcal_today = 640 + 542  # 雞胸肉便當取最新一次（i=1 → 640）
    assert f"{kcal_today}" in page.inner_text(".ds-head .pg-now"), page.inner_text(".ds-head .pg-now")
    assert f"{kcal_today - 2000}" in page.inner_text(".def-box"), page.inner_text(".def-box")  # 訓練日 TDEE 2000

    # 編輯：改大卡
    page.click(".meal-item:has-text('鮭魚飯')")
    page.fill("#mf-kcal", "560")
    page.click("[data-action=diet-save]")
    assert f"{640 + 560}" in page.inner_text(".ds-head .pg-now")

    # 體重
    assert "--" in page.inner_text(".w-chip") and "has" not in page.get_attribute(".w-chip", "class")
    page.click("[data-action=diet-weight-open]")
    page.fill("#w-input", "52.0")
    page.click("[data-action=diet-weight]")
    print("chip:", repr(page.inner_text(".w-chip"))); assert "52" in page.inner_text(".w-chip") and "kg" in page.inner_text(".w-chip")
    page.click("[data-action=diet-weight-open]")
    assert page.input_value("#w-input") == "52"
    page.click("[data-action=close-modal]")

    # 日子類型：改成休息日 → 目標 1350；再改回自動
    page.click("[data-action=diet-type]")
    page.click("[data-action=diet-settype][data-v=rest]")
    assert "休息日" in page.inner_text(".ds-type") and "自動" not in page.inner_text(".ds-type")
    assert "/ 1350 kcal" in view()
    page.click("[data-action=diet-type]")
    page.click("[data-action=diet-settype][data-v=auto]")
    assert "訓練日" in page.inner_text(".ds-type")

    # 目標設定：訓練日改 1600
    assert page.locator("[data-action=diet-settings]").count() == 0, "飲食頁不再有目標設定"
    page.click("[data-tab=me]")
    page.click("[data-action=diet-settings]")
    shot(page, "3_settings.png")
    page.fill("[data-goal='train.kcal']", "1600")
    page.click("[data-action=diet-settings-save]")
    page.click("[data-tab=diet]")
    assert "/ 1600 kcal" in view()

    shot(page, "4_today_filled.png", full=True)

    # 圖表 tooltip（攝取總覽在「數據 → 飲食體重」）
    page.click("[data-tab=data]"); page.click("[data-action=data-view][data-v=diet]")
    page.locator(".bar-chart").first.locator(".hit").last.dispatch_event("pointerover")
    assert "kcal" in page.locator(".bar-chart").first.locator(".tip").inner_text()
    page.locator(".bar-chart").first.scroll_into_view_if_needed()
    shot(page, "5_overview_week.png")
    page.click("[data-action=diet-range][data-v=month]")
    page.locator(".overview").scroll_into_view_if_needed()
    shot(page, "6_overview_month.png")

    # 日期切換：前一天 → 有燕麥優格；後一天回到今天；今天不能再往後
    page.click("[data-tab=diet]")
    page.click("[data-action=diet-prev]")
    assert "燕麥優格" in view() and "昨天" in view()
    assert "輕運動日" in page.inner_text(".ds-type")  # 昨天沒練 → 預設輕運動日
    page.click("[data-action=diet-next]")
    assert page.locator("[data-action=diet-next]").is_disabled()

    # 刪除一筆
    page.click(".meal-item:has-text('鮭魚飯')")
    page.click("[data-action=diet-del]")
    page.click("[data-confirm='1']")
    assert "鮭魚飯" not in view()

    # 備份 round-trip：匯出 → 清除 → 匯入
    page.click("[data-tab=me]")
    page.click("details[data-fold=more] > summary")  # 匯出、匯入在「其他」裡，要先點開
    with page.expect_download() as dl:
        page.click("[data-action=export]")
    path = dl.value.path()
    backup = json.loads(Path(path).read_text(encoding="utf-8"))
    assert len(backup["diet"]["meals"]) == 13 and k(today) in backup["diet"]["weights"]
    page.click("details[data-fold=data] > summary")  # 清除在最下面的「帳號與資料」
    page.click("[data-action=wipe]")
    page.click("[data-confirm='1']")
    assert page.evaluate("state.diet.meals.length") == 0
    assert page.evaluate("state.diet.settings.types.train.kcal") == 1600  # 目標設定保留
    page.set_input_files("#import-file", path)
    page.click("[data-confirm='1']")  # 訓練
    page.click("[data-confirm='1']")  # 飲食
    page.wait_for_timeout(300)
    assert page.evaluate("state.diet.meals.length") == 13
    assert page.evaluate("state.sessions.length") == 1

    # 重新整理後還在
    page.reload()
    page.click("[data-tab=diet]")
    assert "雞胸肉便當" in view()

    dark = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2,
                               is_mobile=True, has_touch=True, color_scheme="dark")
    dark.add_init_script("localStorage.setItem('fitapp.welcome','off')"); dp = dark.new_page()
    dp.goto(URL)
    dp.evaluate("d => localStorage.setItem('gymlog.v1', JSON.stringify(d))", SEED)
    dp.goto(URL + "#diet")
    dp.reload()
    dp.click("[data-action=diet-prev]")
    shot(dp, "7_dark_yesterday.png", full=True)
    browser.close()

print("errors:", errors)
print("ALL OK" if not errors else "HAS ERRORS")
