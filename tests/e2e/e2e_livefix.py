"""訓練中換動作 / 多練一個 / 不做、徒手不用填重量、存好的訓練可以修改、休息倒數重新整理後接著數"""
from common import *  # noqa: F401,F403
SEED = """(() => { const p = programFromText(`課表\\n【推】胸\\n槓鈴臥推 3x8 60kg\\n坐姿胸推機 3x10 40kg\\n捲腹 2x12\\n啞鈴側平舉 3x12 8kg\\n滑輪三頭屈伸 3x12 15kg\\n【拉】背\\n引體向上 3x8\\n滑輪划船 3x10 45kg`).program;
  const id = (n) => Object.keys(p.exercises).find((x) => p.exercises[x].name === n); state.program = p; const D = 864e5, b = Date.now();
  p.days[0].items[3][3] = { ss: true }; // 側平舉 + 三頭 是超級組
  state.sessions = [9, 2].map((k, i) => ({ id: 's' + k, dayId: p.days[0].id, dayName: '推', programId: p.id, unit: 'kg', startedAt: b - k * D, endedAt: b - k * D + 50 * 6e4, note: '', mood: null, items: [
    { exId: id('槓鈴臥推'), target: 8, sets: [{ w: 57.5 + i * 2.5, r: 8 }, { w: 57.5 + i * 2.5, r: 7 }] }, { exId: id('捲腹'), target: 12, sets: [{ w: 0, r: 12 + i }] }, { exId: id('坐姿胸推機'), target: 10, sets: [{ w: 40, r: 10 }] }] }));
  p.exercises[id('坐姿胸推機')].unit = 'lb'; state.sessions.forEach((s) => { s.items[2].unit = 'lb'; s.items[2].sets[0].w = 90; });
  saveState(); render(); return p.days.map((d) => d.items.length); })()"""
NAMES = "state.active.items.map((it) => [exById(it.exId).name, it.planned, doneCount(it), !!it.ss])"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="zh-TW", has_touch=True); c.add_init_script(EMU)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function' && document.querySelector('#view').children.length>0")
    check(P.evaluate(SEED) == [5, 2], "seed"); plan = P.evaluate("JSON.stringify(prog().days)")
    # 名稱判斷
    check(P.evaluate("['捲腹','引體向上','伏地挺身','棒式','徒手深蹲','Push-up'].every((n) => { prog().exercises.zz = { name: n, group: '其他' }; const r = isBw('zz'); delete prog().exercises.zz; return r; }) && !['捲腹機','滑輪捲腹','輔助引體向上機','槓鈴臥推','腿推機'].some((n) => { prog().exercises.zz = { name: n, group: '其他' }; const r = isBw('zz'); delete prog().exercises.zz; return r; })"), "bodyweight names")
    check(P.evaluate("['分邊四頭屈伸','股四頭伸展'].every((n) => ptGroup(n) === '臀腿') && ptGroup('滑輪三頭屈伸') === '三頭肌'"), "quads guessed as legs")
    P.evaluate("startSession(prog().days[0].id); tab = 'train'; render()")
    # 機器被佔走：還沒做就換掉，組數次數照舊、重量帶那個動作上次的
    P.locator(".ex-card.open [data-action=live-pick]").click(); t = P.inner_text("#modal"); picks = P.locator("#modal > .lib .pick").all_inner_texts()
    check("把「槓鈴臥推」換成" in t and "課表不會變" in t and "坐姿胸推機" not in t and "滑輪夾胸" in picks and "啞鈴上胸推" in picks and "腿推機" not in picks, f"same-muscle picks first {picks}"); P.screenshot(path=OUT / "swap.png")
    P.locator("#modal > .lib .pick", has_text="滑輪夾胸").click(); r = P.evaluate(NAMES); check(r[0] == ["滑輪夾胸", 3, 0, False] and len(r) == 5, f"swapped {r}")
    check(P.evaluate("JSON.stringify(prog().days)") == plan, "program days unchanged")
    # 做了一組才換：做過的留著，剩兩組換過去；自己打名稱
    P.locator(".ex-card.open .set input[data-field=w]").first.fill("12"); P.locator(".ex-card.open [data-action=tick]").first.click(); check(P.is_visible("#rest"), "rest started")
    P.locator(".ex-card.open [data-action=live-pick]").click(); check("做完的 1 組會留著" in P.inner_text("#modal"), "says done sets stay"); P.click("[data-action=live-new]"); check(P.evaluate("document.querySelector('#modal').open"), "empty name refused")
    P.fill("#lp-name", "史密斯臥推"); P.click("[data-action=live-new]"); r = P.evaluate(NAMES); check(r[0] == ["滑輪夾胸", 1, 1, False] and r[1] == ["史密斯臥推", 2, 0, False] and len(r) == 6, f"split {r}")
    check(P.evaluate("exById(state.active.items[1].exId).group") == "胸肌", "group guessed"); check("史密斯臥推" in P.inner_text("#rest-next"), "rest bar names the new one: " + P.inner_text("#rest-next"))
    # 不照順序做：接著的是正在做的那個，單位也對
    P.locator(".ex-card", has_text="坐姿胸推機").locator(".ex-head").click(); P.locator(".ex-card", has_text="坐姿胸推機").locator("[data-action=tick]").first.click()
    check("坐姿胸推機" in P.inner_text("#rest-next") and "90 lb" in P.inner_text("#rest-next"), "next set follows what you are doing, right unit: " + P.inner_text("#rest-next"))
    # 重新整理：休息接著數
    P.reload(); P.wait_for_function("typeof prog==='function' && document.querySelector('#view').children.length>0"); check(P.is_visible("#rest") and P.evaluate("rest && rest.total") == 90, "rest countdown survives a reload"); P.click("[data-action=rest-skip]"); P.reload(); P.wait_for_timeout(500); check(not P.is_visible("#rest"), "skipped rest stays skipped")
    P.click("[data-tab=train]")
    # 徒手：不用填重量
    card = P.locator(".ex-card", has_text="捲腹"); card.locator(".ex-head").click(); card = P.locator(".ex-card", has_text="捲腹"); check("自重×13" in card.inner_text() and card.locator("input[data-field=w]").first.get_attribute("placeholder") == "自重" and card.locator("input[data-field=w]").first.input_value() == "", "bodyweight shown as 自重: " + card.inner_text()[:60].replace("\n", " "))
    P.screenshot(path=OUT / "bw.png"); P.evaluate("state.active.items.find((x) => exById(x.exId).name === '捲腹').sets[0].w = null; render()"); P.locator(".ex-card", has_text="捲腹").locator("[data-action=tick]").first.click(); check(P.evaluate("(() => { const x = state.active.items.find((x) => exById(x.exId).name === '捲腹').sets[0]; return [x.w, x.done]; })()") == [0, True], "tick without a weight")
    # 超級組裡的一個今天不做 → 剩下的那個變一般動作
    i = P.evaluate("state.active.items.findIndex((x) => exById(x.exId).name === '滑輪三頭屈伸')"); check(P.evaluate(f"state.active.items[{i - 1}].ss") is True, "superset before"); P.evaluate(f"openLivePick({i})"); P.click("[data-action=live-skip]"); check(P.evaluate(f"!state.active.items[{i - 1}].ss && state.active.items.length === {i}"), "skipping one member ends the superset")
    # 多練一個：一般情況清單照部位分
    P.locator(".live-add").click(); t = P.inner_text("#modal"); check("今天多練一個動作" in t and "臀腿" in t and P.locator("[data-action=live-skip]").count() == 0, "add picker"); P.screenshot(path=OUT / "add.png")
    P.fill("#lp-name", "引體向上"); P.click("[data-action=live-new]"); r = P.evaluate(NAMES); check(r[-1] == ["引體向上", 3, 0, False] and P.evaluate("Object.values(prog().exercises).filter((e) => e.name === '引體向上').length") == 1, f"typing a known name reuses it {r[-1]}")
    # 雲端清理不會弄丟
    P.evaluate("saveState()"); check(P.evaluate("JSON.parse(localStorage.getItem('gymlog.v1')).active.items.length") == len(r), "saved")
    P.locator(".ex-card.open [data-action=tick]").first.scroll_into_view_if_needed(); P.click("[data-action=finish]"); P.click("[data-confirm='1']"); P.wait_for_timeout(400); s = P.evaluate("(() => { const s = state.sessions.at(-1); return s.items.map((it) => [exById(it.exId).name, it.sets.length]); })()"); check(s == [["滑輪夾胸", 1], ["坐姿胸推機", 1], ["捲腹", 1]], f"only done sets saved {s}"); P.evaluate("closeModal()")
    check(P.evaluate("nextDayId() === prog().days[1].id"), "next day still advances")
    # 修改存好的訓練
    P.evaluate("tab = 'data'; dataView = 'train'; render()"); row = P.locator("details.session[data-id=s2]"); row.locator("summary").click(); row.locator("[data-action=fix-session]").click(); check(P.locator(".fx-ex").count() == 3 and P.input_value("#fx-min") == "50", "edit window"); P.screenshot(path=OUT / "fix.png")
    P.locator("[data-fx=w]").first.fill("600"); P.click("[data-action=fix-save]"); P.wait_for_timeout(200); check(P.evaluate("state.sessions.find((x) => x.id === 's2').items[0].sets[0].w") == 600, "saved a typo"); 
    row = P.locator("details.session[data-id=s2]"); check(row.evaluate("e => e.open"), "row stays open"); row.locator("[data-action=fix-session]").click()
    P.locator("[data-fx=w]").first.fill("62.5"); P.locator("[data-fx=r]").first.fill("0"); P.click("[data-action=fix-save]"); check("次數看起來不太對" in P.inner_text("#fx-msg") and P.evaluate("document.querySelector('#modal').open"), "bad reps refused"); P.locator("[data-fx=r]").first.fill("9")
    P.locator("[data-action=fix-del]").nth(1).click(); P.locator("[data-action=fix-add]").nth(1).click(); old = P.evaluate("ymd(Date.now() - 4 * 864e5)"); P.fill("#fx-date", old); P.fill("#fx-min", "45"); P.click("[data-action=fix-save]"); P.wait_for_timeout(200)
    s = P.evaluate("(() => { const s = state.sessions.find((x) => x.id === 's2'); return [ymd(s.startedAt), minutes(s.endedAt - s.startedAt), s.items.map((it) => it.sets.map((x) => [x.w, x.r])), itUnit(s, s.items[2])]; })()"); check(s == [old, 45, [[[62.5, 9]], [[0, 13], [0, 13]], [[90, 10]]], "lb"], f"weight, reps, sets, date, minutes {s}")
    check(P.evaluate("state.sessions.every((x, i, a) => !i || a[i - 1].startedAt <= x.startedAt) && bestWeight(state.sessions[0].items[0].exId).w") == 62.5, "record is right again")
    row = P.locator("details.session[data-id=s2]"); row.locator("[data-action=fix-session]").click()
    for _ in range(4): P.locator("[data-action=fix-del]").first.click()
    P.click("[data-action=fix-save]"); check("再按「刪除」" in P.inner_text("#fx-msg"), "can't save an empty workout"); P.click("#modal [data-action=close-modal]"); check(P.evaluate("state.sessions.find((x) => x.id === 's2').items.length") == 3, "cancel changes nothing")
    # 徒手的進步曲線看次數
    P.evaluate("(() => { const id = Object.keys(prog().exercises).find((x) => prog().exercises[x].name === '捲腹'); dataView = 'ex'; progressGroup = '核心'; progressEx = id; render(); })()"); t = P.inner_text("#view"); check("每次最多做幾下" in t and "自重×12" in t and "最多紀錄" in t and "0 kg" not in t, "bodyweight progress in reps"); P.screenshot(path=OUT / "bwprog.png", full_page=True)
    # 小螢幕、英文
    c.close()
    for w, lang in ((320, "zh-TW"), (320, "en-US")):
        c = b.new_context(viewport={"width": w, "height": 640}, locale=lang, device_scale_factor=2); c.add_init_script(EMU); P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function'"); P.evaluate(SEED)
        P.evaluate("openFixSession('s2')"); P.wait_for_timeout(300); ok = P.evaluate("(() => { const m = document.querySelector('#modal'); return m.scrollWidth <= m.clientWidth + 1; })()"); check(ok, f"{w} {lang} edit window fits"); P.screenshot(path=OUT / f"fix_{lang[:2]}.png")
        P.evaluate("closeModal(); startSession(prog().days[0].id); openLivePick(0)"); P.wait_for_timeout(300); check(P.evaluate("(() => { const m = document.querySelector('#modal'); return m.scrollWidth <= m.clientWidth + 1; })()"), f"{w} {lang} picker fits"); P.screenshot(path=OUT / f"swap_{lang[:2]}.png"); c.close()
print("errors", errors, "FAILS", fails)
