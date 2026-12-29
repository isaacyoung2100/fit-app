"""英文版：語言設成 English，從介紹頁、新手引導一路走過每個畫面和常用的視窗，畫面上不能留中文。
也確認切回中文、存進紀錄的分類（肌群、餐別）還是中文的代號。"""
import re
from common import *  # noqa: F401,F403

http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
EN_INIT = EMU.replace("localStorage.setItem('fitapp.welcome','off');", "") + "if (!localStorage.getItem('fitapp.lang')) localStorage.setItem('fitapp.lang','en');"
# 中文字和全形標點（＋ ✕ 這些符號不算）
CJK = re.compile(r"[、-〿一-鿿！-＊，-？]")
leftover = {}

SCAN = """() => {
  const out = [];
  const seen = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const root = document.querySelector('#modal[open]') || document.body;
  out.push(root.innerText);
  for (const el of root.querySelectorAll('[placeholder],[aria-label],[title],img[alt]')) {
    if (!seen(el)) continue;
    for (const a of ['placeholder', 'aria-label', 'title', 'alt']) if (el.getAttribute(a)) out.push(el.getAttribute(a));
  }
  return out.join('\\n');
}"""


def scan(P, where):
    P.wait_for_timeout(350)
    text = P.evaluate(SCAN)
    bad = [line.strip() for line in text.split("\n") if CJK.search(line) and line.strip() not in ("語言 · Language", "中文")]  # 語言切換本來就寫兩種
    if bad:
        leftover[where] = bad[:6]
    check(not bad, f"no Chinese on {where}" + (f": {bad[:3]}" if bad else ""))
    P.screenshot(path=OUT / f"{'X_' if bad else ''}{where.replace(' ', '_')}.png")


def close_modal(P):
    if P.locator("#modal[open]").count():
        P.keyboard.press("Escape")
        P.wait_for_timeout(250)


with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    c = b.new_context(viewport={"width": 390, "height": 844})
    c.add_init_script(EN_INIT)
    P = c.new_page()
    P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL)
    P.wait_for_timeout(1200)
    check(P.evaluate("document.documentElement.lang") == "en", "html lang is en")
    scan(P, "welcome")
    P.click("[data-action=wl-login]")
    P.wait_for_selector("#modal [data-action=cloud-email]", timeout=15000)
    scan(P, "login box")
    close_modal(P)

    # 新手引導
    P.locator("[data-action=wl-start]").first.click()
    scan(P, "setup days")
    P.click("[data-action=su-set][data-k=days][data-v='6']")
    scan(P, "setup days tip")
    P.click("[data-action=su-next]")
    scan(P, "setup diet")
    P.click("[data-action=su-pick][data-k=diet][data-v='1']")
    scan(P, "setup goal")
    P.locator("[data-action=su-pick][data-k=goal]").first.click()
    scan(P, "setup body")
    P.click("[data-action=su-calc]")
    scan(P, "setup body message")
    P.click("[data-action=su-sex][data-v=f]")
    P.fill("#su-age", "25"); P.fill("#su-cm", "165"); P.fill("#su-kg", "58")
    P.click("[data-action=su-calc]")
    scan(P, "setup done")
    P.click("[data-action=su-finish]")
    P.wait_for_timeout(600)

    # 運動
    P.click("[data-tab=train]")
    scan(P, "train home")
    names = P.evaluate("prog().days.map((d) => d.name).concat(Object.values(prog().exercises).map((e) => e.name))")
    check(not [n for n in names if CJK.search(n)], f"default program is in English {names[:4]}")
    P.locator("[data-action=start]").first.click()
    scan(P, "workout")
    P.locator("input[data-field=w]").first.fill("20")
    P.locator("[data-action=tick]").first.click()
    scan(P, "workout resting")
    P.click("[data-action=rest-skip]")
    P.locator("[data-action=ex-note]").first.click()
    scan(P, "exercise note")
    close_modal(P)
    P.click("[data-action=finish]")
    if P.locator("#modal [data-confirm='1']").count():
        scan(P, "finish confirm")
        P.click("#modal [data-confirm='1']")
    P.wait_for_timeout(500)
    scan(P, "workout summary")
    close_modal(P)
    P.click("[data-action=backfill]")
    scan(P, "backfill")
    close_modal(P)
    P.click("[data-action=act-add]")
    scan(P, "activity")
    close_modal(P)

    # 飲食
    P.click("[data-tab=diet]")
    scan(P, "diet home")
    P.click("[data-action=diet-add]")
    scan(P, "meal form")
    P.fill("#mf-name", "Chicken salad"); P.fill("#mf-kcal", "450")
    meal_opts = P.evaluate("[...document.querySelectorAll('#mf-meal option')].map((o) => [o.value, o.textContent])")
    check(all(not CJK.search(t) and CJK.search(v) for v, t in meal_opts), f"meal options show English, keep Chinese keys {meal_opts[:2]}")
    P.click("[data-action=diet-save]")
    P.wait_for_timeout(500)
    close_modal(P)
    scan(P, "diet with a meal")
    check(all(CJK.search(m["meal"]) for m in st_of(P)["diet"]["meals"]), "saved meal keeps the Chinese key")

    # 統計
    P.click("[data-tab=data]")
    scan(P, "stats")
    for v in P.evaluate("[...document.querySelectorAll('[data-action=data-view]')].map((b) => b.dataset.v)"):
        P.click(f"[data-action=data-view][data-v='{v}']")
        scan(P, f"stats {v}")
        if P.locator(".grp[data-action=pick-grp]").count() > 1:
            P.locator(".grp[data-action=pick-grp]").nth(1).click()
            scan(P, f"stats {v} group")
        if P.locator("[data-action=pick-ex]").count():
            P.locator("[data-action=pick-ex]").first.click()
            scan(P, f"stats {v} exercise")

    # 好友
    P.click("[data-tab=friends]")
    scan(P, "friends")

    # 我的
    P.click("[data-tab=me]")
    scan(P, "me")
    P.click("[data-action=me-view][data-v=plan]")
    scan(P, "program")
    P.click("[data-action=plan-edit]")
    scan(P, "program edit")
    P.locator("[data-action=item-add]").first.click()
    scan(P, "add exercise")
    P.locator("#modal [data-action=item-new]").click()
    scan(P, "new exercise form")
    groups = P.evaluate("[...document.querySelectorAll('#ef-group option')].map((o) => [o.value, o.textContent])")
    check(all(not CJK.search(t) and CJK.search(v) for v, t in groups), f"group options show English, keep Chinese keys {groups[:2]}")
    close_modal(P)
    P.locator("[data-action=plan-done]").first.click()
    P.click("[data-action=plan-import]")
    scan(P, "program import")
    close_modal(P)
    P.click("[data-action=arch-hub]")
    scan(P, "archive")
    close_modal(P)
    P.click("[data-action=me-view][data-v=main]")
    P.click("[data-action=wipe]")
    scan(P, "wipe confirm")
    close_modal(P)
    P.click("[data-action=import]")
    scan(P, "import backup")
    close_modal(P)

    # 登入後的帳號卡片
    sign_up(P, "english@test.dev")
    scan(P, "me signed in")

    # 切回中文：畫面變中文，紀錄沒動
    n = len(st_of(P)["sessions"])
    P.click("[data-action=set-lang][data-v=zh]")
    P.wait_for_load_state()
    P.wait_for_timeout(1200)
    check(P.evaluate("document.documentElement.lang") == "zh-Hant" and "我的" in P.inner_text(".tabbar"), "switch back to Chinese")
    check(len(st_of(P)["sessions"]) == n, "records untouched by switching")

    for k, v in leftover.items():
        print("  leftover", k, v)
print("errors", errors, "FAILS", fails)
