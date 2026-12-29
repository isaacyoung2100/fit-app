"""定案前補的細節：取消不用問、單位鍵只留一個、按錯勾勾、平均只算過完的週、看過別天會回今天、窗口不會拖一下就關、沒登入也看得到登入鍵、邀請連不上先留著"""
from common import *  # noqa: F401,F403
SEED = """(() => { const p = programFromText(`課表\\n【推】胸\\n啞鈴臥推 3x8 32kg\\n啞鈴側平舉 3x12 8kg\\n滑輪三頭屈伸 3x12 15kg\\n【拉】背\\n滑輪划船 3x10 45kg`).program; state.program = p;
  p.days[0].items[1][3] = { ss: true }; const id = p.days[0].items[0][0], w0 = startOfWeek(Date.now()).getTime(), D = 864e5;
  // 過完的兩週各 6 組，本週 1 組（週一凌晨，哪天跑都算本週）
  const S = (at, n, w) => ({ id: 's' + at, dayId: p.days[0].id, dayName: '推', programId: p.id, unit: 'kg', startedAt: at, endedAt: at + 40 * 6e4, note: '', mood: null, items: [{ exId: id, target: 8, sets: Array.from({ length: n }, () => ({ w, r: 8 })) }] });
  state.sessions = [S(w0 - 13 * D, 6, 28), S(w0 - 6 * D, 6, 30), S(w0 + 1000, 1, 32)];
  saveState(); render(); return id; })()"""
def ready(P): P.wait_for_function("typeof prog==='function' && document.querySelector('#view').children.length>0")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-TW", has_touch=True); c.add_init_script(EMU)
    P = c.new_page(); J = P.evaluate; P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); ready(P); ex = J(SEED)
    # 訓練：還沒開始填就能直接取消
    J("startSession(prog().days[0].id); tab = 'train'; render()"); P.click("#si-cancel"); check(J("state.active") is None and not J("document.querySelector('#modal').open"), "cancel an untouched workout without a question")
    J("startSession(prog().days[0].id); render()"); check(P.locator(".ex-card.open [data-action=set-unit]").count() == 1, "unit button only on the first set")
    P.locator(".ex-card.open [data-action=tick]").first.click(); check(P.is_visible("#rest") and P.locator("#si-cancel").count() == 0, "cancel link goes away after the first tick")
    check(P.inner_text("#rest-next").startswith("32 kg × 8"), "rest bar starts with the weight: " + P.inner_text("#rest-next"))
    # 打勾的那組不小心清空：數字會回來
    f = P.locator(".ex-card.open .set input[data-field=w]").first; f.fill(""); f.blur(); check(J("state.active.items[0].sets[0].w") == 32 and P.locator(".ex-card.open .set input[data-field=w]").first.input_value() == "32", "cleared a ticked set → number comes back")
    P.locator(".ex-card.open [data-action=tick]").first.click(); check(wait(lambda: not P.is_visible("#rest"), 3), "untick → rest stops")
    P.click(".ex-card.open [data-action=add-set]"); check(J("[state.active.items[0].sets.length, state.active.items[0].planned]") == [4, 4] and "0/4" in P.locator(".ex-card.open").inner_text(), "one more set counts in the total")
    # 練完：回到最上面，標題會講
    J("(() => { state.active.items.forEach((it) => it.sets.forEach((s) => { s.done = true; s.doneAt = Date.now(); if (s.w == null) s.w = 10; })); render(); })()"); P.click("[data-action=finish]"); 
    if P.locator("[data-confirm='1']").count(): P.click("[data-confirm='1']")
    check(wait(lambda: "練完了" in P.inner_text("#modal"), 5), "summary"); J("closeModal()"); check("週練完了" in P.inner_text("#view") and J("Math.round(document.querySelector('#app').scrollTop + scrollY)") == 0, "headline says done, back at the top")
    J("state.sessions.pop(); saveState()")
    # 統計：平均只算過完的週
    A = J("(() => { const g = exById('%s').group; const r = (w) => { const a = groupAnalysis(g, w); return [a.sets, a.avg]; }; return [r(1), r(4)]; })()" % ex); check(A == [[1, 1], [13, 6]], f"averages use finished weeks only {A}")
    J("(() => { state.sessions = state.sessions.filter((s) => s.startedAt >= startOfWeek(Date.now()).getTime()); })()"); check(J("groupAnalysis(exById('%s').group, 4).avg" % ex) == 1, "first week: this week's own number"); J(SEED)
    J("tab = 'data'; dataView = 'train'; render()"); n = J("(() => { const d = new Date(); const next = L(`${(d.getMonth() + 1) % 12 + 1}月`, ''); return [...document.querySelectorAll('.heat *')].filter((e) => !e.children.length && e.textContent.trim() === next).length; })()"); check(n == 0, "no month label for days that haven't come")
    d = J("(() => { const D = 864e5, b = new Date(2026, 5, 1).getTime(); const h = lineChartHtml([0, 1, 2, 30].map((k, i) => ({ t: b + k * D, v: 50 + i }))); return [...h.matchAll(/>(\\d+\\/\\d+)<\\/text>/g)].map((m) => m[1]); })()"); check(d[0] == "6/1" and d[-1] == "7/1" and len(set(d)) == len(d) and set(d) <= {"6/1", "6/2", "6/3", "7/1"}, f"chart dates are days with records {d}")
    # 飲食：沒吃東西不顯示赤字；看過昨天，離開再回來是今天；標題寫清楚記到哪天
    J("state.diet.meals = []; setTab('diet')"); check("今日赤字" in P.inner_text("#view") and "—" in P.inner_text("#view") and P.locator("#view b.good").count() == 0, "nothing eaten yet → no big green deficit")
    P.click("[data-action=diet-prev]"); y = J("dietDate"); check(y == J("shiftDate(todayKey(), -1)") and "這天赤字" in P.inner_text("#view"), "yesterday")
    J("openMealForm()"); check("昨天" in P.inner_text("#modal h2"), "entry window says which day: " + P.inner_text("#modal h2")); J("closeModal()")
    P.click("[data-tab=train]"); P.click("[data-tab=diet]"); check(J("dietDate") is None and "今日赤字" in P.inner_text("#view"), "back on today")
    P.click("#view .w-chip"); check(P.locator("#w-input").count() == 1, "weight chip opens the weight window"); P.click("#modal [data-action=diet-weight]"); check(wait(lambda: "先填體重" in P.inner_text("#toast"), 3) and J("document.querySelector('#modal').open"), "empty weight says what is missing"); J("closeModal()")
    # 窗口：從裡面拖到外面放開，不會把填一半的關掉；點外面才關
    J("openActivityForm()"); P.wait_for_timeout(350); r = J("(() => { const r = document.querySelector('#modal').getBoundingClientRect(); return [r.left + r.width / 2, r.top]; })()")
    P.mouse.move(r[0], r[1] + 60); P.mouse.down(); P.mouse.move(r[0], max(2, r[1] - 30)); P.mouse.up(); check(J("document.querySelector('#modal').open"), "dragging out of a window keeps it open")
    if r[1] > 12: P.mouse.click(r[0], r[1] / 2); check(wait(lambda: not J("document.querySelector('#modal').open"), 3), "tapping outside closes it")
    J("document.querySelector('#modal').open && closeModal()")
    # 課表：打名稱就猜好肌群；同名的不會多出一份；移除前先問，取消就留著
    J("tab = 'me'; meView = 'plan'; planEditing = true; render()"); n = J("Object.keys(prog().exercises).length"); P.locator("[data-action=item-add]").nth(1).click(); P.fill("#ef-name", "啞鈴臥推"); check(P.input_value("#ef-group") == "胸肌" and P.locator("#ef-muscle, #ef-note, #ef-w").count() == 0, "name fills in the muscle group; only two things to fill")
    P.click("[data-action=item-new]"); check(J("[prog().days[1].items.at(-1)[0], Object.keys(prog().exercises).length]") == [ex, n], "same name reuses the exercise")
    m = J("prog().days[1].items.length"); 
    if not P.locator(".edit-ex").count(): P.locator(".pe-row").first.click()
    P.locator(".edit-ex [data-action=item-del]").first.click(); P.click("[data-confirm='0']"); check(J("prog().days.map((d) => d.items.length)") == [3, m], "asks before removing an exercise")
    # 舊資料裡歸到「其他」的動作補一次肌群，只做一次
    r = J("(() => { state.fixes = state.fixes.filter((x) => x !== 'regroup-1'); const e = prog().exercises; e.q1 = { name: '分邊四頭屈伸', group: '其他' }; e.q2 = { name: '怪怪的動作', group: '其他' }; regroupOnce(); const a = [e.q1.group, e.q2.group]; e.q1.group = '其他'; regroupOnce(); a.push(e.q1.group); delete e.q1; delete e.q2; return a; })()"); check(r == ["臀腿", "其他", "其他"], f"old exercises regrouped once {r}")
    # 好友：沒登入也有登入鍵；邀請連不上先留著，找不到才丟掉
    J("planEditing = false; setTab('friends')"); P.click("#view .fr-signin"); check(J("tab") == "me" and J("document.querySelector('details[data-fold=acct]').open"), "sign-in button goes to the account section")
    J("(() => { window.__cloud = window.cloud; const get = () => ({ code: 'AAAA2222', mineReady: true, links: [], shared: {}, mine: {} }); window.cloud = { social: { get, open() {}, lookup: async () => { throw new Error('offline'); } } }; localStorage.setItem(FR_INVITE, 'BBBB3333'); })()")
    J("checkInvite()"); check(J("localStorage.getItem(FR_INVITE)") == "BBBB3333", "no connection → the invite is kept")
    J("(() => { inviteAsked = false; window.cloud.social.lookup = async () => null; return checkInvite(); })()"); check(J("localStorage.getItem(FR_INVITE)") is None, "unknown code → the invite is dropped"); J("window.cloud = window.__cloud")
    # 電腦版：沒有重複的那一行
    c.close(); c = b.new_context(viewport={"width": 1440, "height": 900}, locale="zh-TW"); c.add_init_script(EMU); P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); ready(P); P.evaluate(SEED); P.evaluate("setTab('train')"); t = P.inner_text("#view"); check(t.count("上次") == 1, "desktop shows last time once")
    P.screenshot(path=OUT / "desk.png")
    # 全新的人：介紹頁開著一陣子，不會自己存檔；按「立即開始」一定要進到第一次設定
    c.close(); c = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-TW"); c.add_init_script(EMU.replace("localStorage.setItem('fitapp.welcome','off');", "")); P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); ready(P); P.wait_for_function("window.cloud && !window.cloud.signedIn()"); P.wait_for_timeout(1500)
    check(not P.evaluate("Object.keys(localStorage).some((k) => k.startsWith('gymlog.'))"), "nothing saved for someone who only looked")
    P.locator("[data-action=wl-start]").first.click(); check(wait(lambda: P.locator("[data-action=su-next]").count() == 1, 5), "Get started opens the setup")
print("errors", errors, "FAILS", fails)
