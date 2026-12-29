"""內建食物表：打名稱帶出熱量、改份量、再加一樣、自己填的留著、一道菜標「約」、英文、離線、320 寬不破版。"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

URL = "http://localhost:8031/"
OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
errors = []


def ok(msg, cond, got=""):
    print(("ok  " if cond else "FAIL ") + msg + ("" if cond else f"  → {got!r}"))
    if not cond:
        errors.append(msg)


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")

    def new(lang="zh-TW", w=390, h=844):
        ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=w < 900, has_touch=w < 900, locale=lang)
        ctx.add_init_script("localStorage.setItem('fitapp.welcome','off')")
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append("pageerror " + str(e)))
        page.goto(URL)
        page.evaluate("loadFoods()")
        page.click("[data-tab=diet]")
        page.click("[data-action=diet-add]")
        return ctx, page

    val = lambda k: page.input_value(f"#mf-{k}")
    meals = lambda: page.evaluate("JSON.parse(localStorage.getItem('gymlog.v1')).diet.meals")
    type_ = lambda sel, s: (page.fill(sel, ""), page.locator(sel).press_sequentially(s))

    ctx, page = new()

    # 表本身：每一列的大卡和營養素要對得起來（酒除外：酒精也有熱量）
    bad = page.evaluate("""() => FOODS.filter((f) => { const [k, p, c, fat, s] = f.slice(FD.vals, FD.vals + 5); const e = p * 4 + c * 4 + fat * 9;
      return ![12, 13].includes(f.length) || !(k >= 0) || s > c + 0.11 || !(f[FD.n] > 0) || (Math.abs(e - k) > Math.max(40, k * 0.25) && !(k > e && /酒|cocktail|whisky|irish coffee|sour|gin|mojito|highball/i.test(f.slice(0, 3).join(' ')))); }).map((f) => f[0])""")
    ok("表裡每樣的數字都合理", not bad, bad)

    # 打「茶葉蛋」→ 點 → 帶出數字
    ok("還沒打字不出現選項", not page.is_visible("#mf-hits"))
    type_("#mf-name", "茶葉")
    page.click("#mf-hits .pick:has-text('茶葉蛋')")
    ok("名稱填好、選項收起來", page.input_value("#mf-name") == "茶葉蛋" and not page.is_visible("#mf-hits"), page.input_value("#mf-name"))
    ok("一顆茶葉蛋的數字", [val(k) for k in ("kcal", "p", "f")] == ["74", "6.8", "4.4"], [val(k) for k in ("kcal", "p", "c", "f", "s")])
    page.screenshot(path=OUT / "1_pick.png")

    # 加到 2 顆；名稱跟著寫
    page.click("[data-action=diet-food-step][data-v='1']")
    ok("兩顆", val("kcal") == "147" and page.input_value("#mf-name") == "茶葉蛋 2 顆", (val("kcal"), page.input_value("#mf-name")))
    page.fill("[data-food=g]", "150")
    ok("改成 150 公克 = 3 顆", page.input_value("[data-food=n]") == "3" and val("kcal") in ("220", "221"), (page.input_value("[data-food=n]"), val("kcal")))
    page.fill("[data-food=n]", "2")
    ok("改回 2 顆", page.input_value("[data-food=g]") == "100" and val("kcal") == "147", val("kcal"))

    # 再加一樣
    type_("#mf-more", "白飯")
    page.locator("#mf-more-hits .pick").first.click()
    ok("兩樣加起來", page.input_value("#mf-name") == "茶葉蛋 2 顆、白飯" and val("kcal") == "429", (page.input_value("#mf-name"), val("kcal")))
    page.locator(".fd-row").nth(1).locator("[data-v='-1']").click()
    ok("半碗飯", page.input_value("#mf-name") == "茶葉蛋 2 顆、白飯 0.5 碗" and val("kcal") == "288", (page.input_value("#mf-name"), val("kcal")))

    # 自己多加的 50 大卡，之後改份量還在
    page.fill("#mf-kcal", str(int(val("kcal")) + 50))
    page.locator(".fd-row").nth(1).locator("[data-v='1']").click()
    ok("自己加的 50 大卡還在", val("kcal") == "479", val("kcal"))
    page.locator(".fd-x").nth(1).click()
    ok("拿掉白飯", page.input_value("#mf-name") == "茶葉蛋 2 顆" and val("kcal") == "197", (page.input_value("#mf-name"), val("kcal")))
    page.click("[data-action=diet-save]")
    m = meals()[-1]
    ok("存進去了", m["name"] == "茶葉蛋 2 顆" and m["kcal"] == 197, m)

    # 一道菜標「約」、沒有公克欄；名稱整個重打就換掉
    page.click("[data-action=diet-add]")
    type_("#mf-name", "雞腿便當")
    ok("一道菜標「約」", "約" in page.inner_text("#mf-hits .pick >> nth=0"), page.inner_text("#mf-hits"))
    page.locator("#mf-hits .pick").first.click()
    ok("一道菜沒有公克欄", page.locator("[data-food=g]").count() == 0 and "約" in page.inner_text(".fd-kcal"))
    type_("#mf-name", "水餃")
    page.locator("#mf-hits .pick").first.click()
    ok("重打就換掉，水餃預設 10 顆", page.locator(".fd-row").count() == 1 and page.input_value("#mf-name") == "水餃 10 顆" and val("kcal") == "490", (page.input_value("#mf-name"), val("kcal")))
    page.click("[data-action=diet-food-step][data-v='1']")
    ok("水餃一次加一顆", page.input_value("[data-food=n]") == "11")

    # 表裡沒有的：說一聲，照樣能存
    type_("#mf-name", "阿嬤的神祕料理")
    ok("沒有的會說明", page.locator("#mf-hits .pick").count() == 0 and "自己填一次" in page.inner_text("#mf-hits"), page.inner_text("#mf-hits"))
    # 使用者自己改過名稱：改份量不動名稱
    page.click("[data-action=diet-food-step][data-v='1']")
    ok("自己取的名稱不會被蓋掉", page.input_value("#mf-name") == "阿嬤的神祕料理")

    # 「常吃的」整筆帶入：食物表那幾列收掉
    page.click(".quick .pick:has-text('茶葉蛋')")
    ok("點常吃的就換成那一筆", page.locator(".fd-row").count() == 0 and val("kcal") == "197", val("kcal"))

    # 編輯舊的一筆：接著加一樣，原本的數字留著
    page.click("[data-action=close-modal]")
    page.click(".meal-item:has-text('茶葉蛋')")
    page.fill("#mf-name", "茶葉蛋 2 顆、")
    page.locator("#mf-name").press_sequentially("香蕉")
    page.locator("#mf-hits .pick").first.click()
    ok("舊的一筆接著加", page.input_value("#mf-name") == "茶葉蛋 2 顆、香蕉" and val("kcal") == "295", (page.input_value("#mf-name"), val("kcal")))
    page.click("[data-action=close-modal]")

    # 別名、一個字、長度上限
    page.click("[data-action=diet-add]")
    for q, want in (("珍奶", "珍珠奶茶"), ("魯肉飯", "滷肉飯"), ("牛奶", "鮮奶"), ("飯", "白飯"), ("cheese", "起司片"), ("便當", "雞腿便當"), ("蕃茄", "番茄")):
        page.fill("#mf-name", q)
        ok(f"打「{q}」找得到{want}", want in page.inner_text("#mf-hits"), page.inner_text("#mf-hits"))
    page.fill("#mf-name", "a")
    ok("一個英文字母不查", not page.is_visible("#mf-hits"))
    page.fill("#mf-name", "")
    ok("清空就收起來", not page.is_visible("#mf-hits"))
    page.fill("#mf-name", "白飯")
    page.locator("#mf-hits .pick").first.click()
    for q in ("珍珠奶茶", "雞胸肉便當", "奶油培根義大利麵", "黑巧克力（85%）", "滿福堡"):
        page.fill("#mf-more", q)
        page.locator("#mf-more-hits .pick").first.click()
    ok("寫不下有提醒", "寫不下" in page.inner_text("#toast"), page.inner_text("#toast"))
    ok("名稱不超過 40 字，熱量照加", len(page.input_value("#mf-name")) <= 40 and page.locator(".fd-row").count() == 6 and int(val("kcal")) > 2000, (page.input_value("#mf-name"), val("kcal")))
    ctx.close()

    # 改小的數字、換掉其中一段、同樣的點兩次、鍵盤操作
    ctx, page = new()
    page.fill("#mf-name", "雞腿便當")
    page.locator("#mf-hits .pick").first.click()
    page.fill("#mf-kcal", "600")
    page.fill("#mf-more", "茶葉蛋")
    page.locator("#mf-more-hits .pick").first.click()
    ok("自己改小的數字，再加一樣也留著", val("kcal") in ("673", "674"), val("kcal"))
    page.locator(".fd-x").nth(0).click()
    ok("拿掉便當，茶葉蛋的數字是對的", val("kcal") in ("73", "74") and page.input_value("#mf-name") == "茶葉蛋", (val("kcal"), page.input_value("#mf-name")))
    page.fill("#mf-name", "")
    page.fill("#mf-name", "茶葉蛋")
    page.locator("#mf-hits .pick").first.click()
    page.fill("#mf-more", "白飯")
    page.locator("#mf-more-hits .pick").first.click()
    page.locator("#mf-name").press("End")
    page.locator("#mf-name").press("Backspace")
    page.locator("#mf-name").press_sequentially("吐司")
    page.fill("#mf-name", "茶葉蛋、吐司")
    page.locator("#mf-hits .pick").first.click()
    ok("名稱裡換掉一樣，舊的就不算", page.locator(".fd-row").count() == 2 and val("kcal") in ("172", "173") and page.input_value("#mf-name") == "茶葉蛋、吐司", (page.locator(".fd-row").count(), val("kcal"), page.input_value("#mf-name")))
    page.fill("#mf-more", "茶葉蛋")
    page.locator("#mf-more-hits .pick").first.click()
    page.locator(".fd-row").nth(2).locator("[data-v='1']").click()
    ok("同樣的點兩次，改後面那個", page.input_value("#mf-name") == "茶葉蛋、吐司、茶葉蛋 2 顆", page.input_value("#mf-name"))
    page.locator(".fd-x").nth(0).click()
    ok("拿掉前面那個", page.input_value("#mf-name") == "吐司、茶葉蛋 2 顆", page.input_value("#mf-name"))
    # 從名稱前面刪掉一樣、再從名稱加別的：刪掉的不算，留著的還在
    page.fill("#mf-name", "茶葉蛋 2 顆、")
    page.locator("#mf-name").press_sequentially("香蕉")
    page.locator("#mf-hits .pick").first.click()
    ok("名稱裡刪掉的就不算", page.locator(".fd-row").count() == 2 and page.input_value("#mf-name") == "茶葉蛋 2 顆、香蕉" and val("kcal") in ("245", "246"), (page.locator(".fd-row").count(), page.input_value("#mf-name"), val("kcal")))
    # 改小之後重打份量（中間會變空的、變 0）
    page.fill("#mf-name", "")
    page.fill("#mf-name", "雞腿便當")
    page.locator("#mf-hits .pick").first.click()
    page.fill("#mf-kcal", "600")
    page.locator("[data-food=n]").press("End")
    page.locator("[data-food=n]").press("Backspace")
    ok("份量空著時名稱不寫 0", page.input_value("#mf-name") == "雞腿便當", page.input_value("#mf-name"))
    page.locator("[data-food=n]").press_sequentially("0.8")
    a = val("kcal")
    page.fill("[data-food=n]", "1")
    ok("重打份量，改小的還在", a in ("430", "431") and val("kcal") in ("599", "600"), (a, val("kcal")))
    page.fill("[data-food=n]", "")
    page.locator("#mf-note").focus()
    ok("空著離開就回到上次的份量", page.input_value("[data-food=n]") == "1" and val("kcal") in ("599", "600"), (page.input_value("[data-food=n]"), val("kcal")))
    page.fill("[data-food=n]", "1000")
    page.locator("#mf-note").focus()
    ok("打太大會改回上限", float(page.input_value("[data-food=n]")) <= 99 and int(val("kcal")) <= 9999, (page.input_value("[data-food=n]"), val("kcal")))
    page.fill("#mf-name", "白飯")
    page.locator("#mf-hits .pick").first.click()
    page.fill("[data-food=g]", "40")
    page.locator(".fd-row [data-v='-1']").click()
    ok("減號不會變多", page.input_value("[data-food=n]") == "0.2", page.input_value("[data-food=n]"))
    # 第三樣的選項不會被「儲存」蓋住
    for q in ("茶葉蛋", "香蕉"):
        page.fill("#mf-more", q)
        page.locator("#mf-more-hits .pick").first.click()
    page.locator("#mf-more").press_sequentially("雞")
    page.wait_for_timeout(300)
    ok("選項沒被儲存鈕蓋住", page.evaluate("document.querySelector('#mf-more-hits .pick').getBoundingClientRect().bottom < document.querySelector('.modal-stick').getBoundingClientRect().top"))
    page.screenshot(path=OUT / "7_more_hits.png")
    page.fill("#mf-more", "香蕉")
    page.locator("#mf-more-hits .pick").first.focus()
    page.keyboard.press("Enter")
    ok("鍵盤點完，焦點在「再加一樣」", page.evaluate("document.activeElement.id") == "mf-more", page.evaluate("document.activeElement.outerHTML.slice(0, 80)"))
    ctx.close()

    # 能點選的：便當的飯量和配菜
    ctx, page = new()
    page.fill("#mf-name", "雞腿便當")
    page.locator("#mf-hits .pick").first.click()
    opt = lambda g, s, row=0: page.locator(".fd-row").nth(row).locator(f".fd-opt[aria-label='{g}'] .pick").filter(has_text=s).first
    on = lambda: page.locator(".fd-opt[aria-label='配菜'] .pick.active").count()
    k = lambda: int(val("kcal"))
    base = k()
    ok("便當先勾好三樣、飯正常", on() == 3 and opt("飯", "正常").get_attribute("aria-pressed") == "true" and base == 848, (on(), base))
    bad = page.evaluate("""FOODS.filter((f) => f[FD.opt]).filter((f) => {
      const v = foodVals({ f, n: 1, picks: f[FD.opt][1].map((p) => p[1]) });
      return v.some((a, k) => Math.abs(a - f[FD.vals + k]) > 0.1) || f[FD.opt][1].some(([g, d]) => !FOOD_OPTS[g] || (FOOD_OPTS[g][2] && d.length !== 1) || d.some((j) => !FOOD_OPTS[g][3][j]));
    }).map((f) => f[0])""")
    ok("本體 + 預設勾的 = 總數（每一樣能點選的）", bad == [], bad)
    page.screenshot(path=OUT / "8_bento.png")
    opt("配菜", "滷蛋").click()
    ok("拿掉滷蛋", on() == 2 and base - k() in (95, 96), (on(), k()))
    opt("配菜", "番茄炒蛋").click()
    opt("飯", "半份").click()
    ok("飯只會選一個", page.locator(".fd-opt[aria-label='飯'] .pick.active").count() == 1)
    ok("加番茄炒蛋、飯半份", abs(k() - (base - 95.5 + 120.4 - 176)) <= 1.5 and "約 %s" % k() in page.inner_text(".fd-kcal"), (k(), page.inner_text(".fd-kcal")))
    page.click("[data-action=diet-food-step][data-v='1']")
    ok("份量照乘", abs(k() - 1.5 * (base - 95.5 + 120.4 - 176)) <= 2, k())
    page.click("[data-action=diet-food-step][data-v='-1']")
    page.click("[data-action=diet-save]")
    m = meals()[-1]
    ok("選過的寫進備註", m["name"] == "雞腿便當" and m["note"] == "飯：半份；配菜：炒高麗菜、炒青菜、番茄炒蛋", m)
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "自助餐")
    page.locator("#mf-hits .pick").first.click()
    opt("飯", "不要").click()
    while on():
        page.locator(".fd-opt[aria-label='配菜'] .pick.active").first.click()
    ok("全部不選就是 0，不出錯", k() == 0, k())
    opt("配菜", "燙青菜").click()
    page.fill("#mf-more", "滷雞腿")
    page.locator("#mf-more-hits .pick").first.click()
    ok("自助餐再加主菜", k() in (179, 180), k())
    page.fill("#mf-note", "自己寫的")
    page.click("[data-action=diet-save]")
    ok("自己寫的備註不蓋掉", meals()[-1]["note"] == "自己寫的", meals()[-1])
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "排骨便當")
    page.locator("#mf-hits .pick").first.click()
    page.click("[data-action=diet-save]")
    ok("沒動配菜就不寫備註", meals()[-1]["note"] == "", meals()[-1])

    # 手搖：甜度和加料；兩杯不同的各選各的
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "珍珠奶茶")
    page.locator("#mf-hits .pick").first.click()
    half = k()
    opt("甜度", "無糖").click()
    ok("無糖比半糖少", 100 < half - k() < 180, (half, k()))
    one = k()
    page.fill("#mf-more", "珍珠奶茶")
    page.locator("#mf-more-hits .pick").first.click()
    opt("加料", "珍珠", 1).click()
    ok("第二杯自己選，第一杯不變", opt("甜度", "無糖").get_attribute("aria-pressed") == "true" and opt("甜度", "半糖", 1).get_attribute("aria-pressed") == "true" and opt("加料", "珍珠").get_attribute("aria-pressed") == "true" and k() < one + half, (one, half, k()))
    page.screenshot(path=OUT / "9_tea.png")
    page.click("[data-action=diet-save]")
    ok("兩杯各寫一行備註", meals()[-1]["note"] == "甜度：無糖；加料：珍珠\n甜度：半糖", meals()[-1])

    # 表裡沒有的：自己填一次，下次打名稱就跳出來
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "阿嬤的神祕料理")
    for f, v in (("kcal", "432"), ("p", "21"), ("c", "50"), ("f", "16")):
        page.fill(f"#mf-{f}", v)
    page.click("[data-action=diet-save]")
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "神祕")
    hit = page.locator("#mf-hits .pick").first
    ok("吃過的跳出來", "阿嬤的神祕料理" in hit.inner_text() and "吃過" in hit.inner_text() and "432" in hit.inner_text(), page.inner_text("#mf-hits"))
    hit.click()
    ok("點了帶出上次的數字", [val(f) for f in ("kcal", "p", "c", "f")] == ["432", "21", "50", "16"] and page.input_value("#mf-name") == "阿嬤的神祕料理" and "約" not in page.inner_text(".fd-kcal"), [val(f) for f in ("kcal", "p", "c", "f")])
    page.fill("#mf-more", "茶葉蛋")
    page.locator("#mf-more-hits .pick").first.click()
    ok("可以跟別的一起算", k() in (505, 506), k())
    page.fill("#mf-more", "茶葉蛋")
    ok("表裡有的不重複跳", "吃過" not in page.inner_text("#mf-more-hits"), page.inner_text("#mf-more-hits"))
    page.click("[data-action=diet-save]")
    # 沒有完全一樣的：給類似的；店家沒公布糖要說
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "池上雞腿便當")
    ok("沒有的給類似的", "類似的有" in page.inner_text("#mf-hits") and "雞腿便當" in page.locator("#mf-hits .pick").first.inner_text(), page.inner_text("#mf-hits"))
    page.locator("#mf-hits .pick").first.click()
    ok("類似的能點", page.input_value("#mf-name") == "雞腿便當" and k() == 848, page.input_value("#mf-name"))
    ok("有糖的不提醒", page.locator(".fd-nosugar").count() == 0)
    page.fill("#mf-name", "")
    page.fill("#mf-name", "摩斯鱈魚堡")
    page.locator("#mf-hits .pick").first.click()
    ok("沒公布糖有說明", "沒公布糖" in page.inner_text(".fd-nosugar") and k() > 300, page.inner_text("#mf-foods"))
    page.click("[data-action=diet-food-step][data-v='1']")
    ok("沒公布糖改份量不出錯", page.input_value("#mf-s") in ("0", "") and k() > 450, (page.input_value("#mf-s"), k()))
    page.click("[data-action=close-modal]")
    # 名稱裡有特殊符號也不出事
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "<b>怪\"名'</b>")
    page.fill("#mf-kcal", "100")
    page.click("[data-action=diet-save]")
    page.click("[data-action=diet-add]")
    page.fill("#mf-name", "怪\"")
    page.locator("#mf-hits .pick").first.click()
    ok("怪名稱照樣能點", page.input_value("#mf-name") == "<b>怪\"名'</b>" and page.locator(".fd-row b b").count() == 0, page.input_value("#mf-name"))
    ctx.close()

    # 320 寬、離線
    ctx, page = new(w=320, h=640)
    ctx.set_offline(True)
    page.fill("#mf-name", "珍珠奶茶")
    page.screenshot(path=OUT / "2_320_hits.png")
    page.locator("#mf-hits .pick").first.click()
    page.fill("#mf-more", "雞胸肉")
    page.locator("#mf-more-hits .pick").first.click()
    page.fill("#mf-more", "排骨便當")
    page.locator("#mf-more-hits .pick").first.click()
    page.locator("#mf-foods").scroll_into_view_if_needed()
    page.screenshot(path=OUT / "3_320_picked.png")
    over = page.evaluate("() => { const d = document.querySelector('#modal').getBoundingClientRect(); return [...document.querySelectorAll('#modal *')].filter((e) => e.offsetParent && e.getBoundingClientRect().right > d.right + 1).map((e) => e.className || e.tagName); }")
    ok("320 寬不破版，離線也能查", not over and page.locator(".fd-row").count() == 3, over)
    ctx.close()

    # 英文
    ctx, page = new(lang="en-US")
    page.fill("#mf-name", "tea e")
    page.locator("#mf-hits .pick").first.click()
    page.click("[data-action=diet-food-step][data-v='1']")
    page.fill("#mf-more", "rice")
    page.locator("#mf-more-hits .pick").first.click()
    ok("英文介面", page.input_value("#mf-name") == "Tea egg ×2 + White rice" and val("kcal") == "429", (page.input_value("#mf-name"), val("kcal")))
    page.fill("#mf-more", "rice")
    en = page.inner_text("#mf-more-hits")
    ok("英文打 rice 先出飯", "Brown rice" in en and "Fried rice" in en and "bento" not in en, en)
    page.fill("#mf-more", "milk tea")
    ok("打 milk tea 找得到珍奶", "Bubble milk tea" in page.inner_text("#mf-more-hits"), page.inner_text("#mf-more-hits"))
    page.fill("#mf-more", "dumplings")
    ok("英文單位有複數", "10 pieces" in page.inner_text("#mf-more-hits"), page.inner_text("#mf-more-hits"))
    page.fill("#mf-more", "")
    import re
    ok("英文介面沒有中文", not re.search(r"[一-鿿]", page.inner_text("#mf-foods")), page.inner_text("#mf-foods"))
    page.screenshot(path=OUT / "4_en.png")
    ctx.close()

    # 電腦版
    ctx, page = new(w=1280, h=900)
    page.fill("#mf-name", "雞腿")
    page.screenshot(path=OUT / "5_desk_hits.png")
    page.locator("#mf-hits .pick").first.click()
    page.screenshot(path=OUT / "6_desk_picked.png")
    ctx.close()
    browser.close()

print("ERRORS:", errors)
sys.exit(1 if errors else 0)
