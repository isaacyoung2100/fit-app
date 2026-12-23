"""每週目標：自己訂一週幾次、好友看得到、沒達標可以貼貼紙吐槽；互動改成一列一件事、貼紙點一下就送；飲食開關不用點開就看得到"""
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
# 上上週 2 次、上週 1 次、這週今天 1 次
SEED = """(() => { const p = prog(); const mon = startOfWeek(Date.now()).getTime(), D = 864e5;
  const mk = (k, at, di) => { const d = p.days[di]; return { id: 's' + k, dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: at, endedAt: at + 40 * 6e4, note: '', mood: null,
    items: d.items.map(([id, n, r], i) => ({ exId: id, target: r, sets: Array.from({ length: n }, () => ({ w: 20 + i * 5, r })) })) }; };
  const today = new Date(); today.setHours(9, 0, 0, 0);
  state.sessions = [mk(1, mon - 13 * D + 10 * 36e5, 0), mk(2, mon - 11 * D + 10 * 36e5, 1), mk(3, mon - 6 * D + 10 * 36e5, 0), mk(4, today.getTime(), 1)];
  saveState(); render(); return true; })()"""
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get() && window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(email, fold=True):
        c, P = device(b); P.on("pageerror", lambda e: errors.append(str(e))); sign_up(P, email); return c, P
    ca, A = dev("amy@test.dev"); cb, B = dev("bob@test.dev")
    A.evaluate(SEED); A.wait_for_timeout(400)
    days = A.evaluate("prog().days.length")
    # 1 預設跟課表一樣；訓練紀錄上面點「/ N 次」可以改
    check(A.evaluate("perWeek()") == days and A.evaluate("state.features.goal") is None, f"default goal follows the program ({days})")
    A.evaluate("tab='data'; dataView='train'; render(); true"); A.wait_for_timeout(200)
    check(f"/ {days} 次" in A.inner_text(".h-goal"), "history top shows the goal: " + A.inner_text(".h-week"))
    A.click(".h-goal"); A.wait_for_selector(".goal-pick")
    check(A.locator(".goal-opt").count() == 7 and A.inner_text(".goal-opt.active b") == str(days) and "跟課表的天數一樣" in A.inner_text("#modal"), "picker 1-7, current one marked")
    A.screenshot(path=OUT / "goal_modal.png")
    A.click(".goal-opt[data-v='4']"); A.wait_for_timeout(300)
    check(A.evaluate("perWeek()") == 4 and A.evaluate("state.features.goal") == 4 and "/ 4 次" in A.inner_text(".h-goal") and "每週目標：4 次" in A.inner_text("#toast"), "goal set to 4: " + A.inner_text(".h-week"))
    A.screenshot(path=OUT / "goal_history.png")
    # 2 「我的」：每週目標一列、飲食自己一區（開關直接看得到，不在摺疊裡）
    A.click("[data-tab=me]"); A.wait_for_selector("#cloud-status[data-s=synced]", timeout=20000); A.reload(); A.wait_for_load_state("load"); A.wait_for_timeout(1500); A.click("[data-tab=me]"); A.wait_for_timeout(800)
    check(A.evaluate("perWeek()") == 4, "goal survives a reload")
    check("一週 4 次" in A.inner_text("[data-action=goal-open]") and "這週練了 1 次" in A.inner_text("[data-action=goal-open]"), "Me row: " + A.inner_text("[data-action=goal-open]").replace("\n", " "))
    vis = A.evaluate("(()=>{const e=document.querySelector('#feat-diet');const r=e.getBoundingClientRect();return [!e.closest('details'), r.width>0&&r.height>0, [...document.querySelectorAll('#view .section-title')].map(x=>x.textContent)]})()")
    check(vis[0] and vis[1] and "飲食" in vis[2], f"diet switch is out in the open, own section {vis}")
    order = A.evaluate("(()=>{const y=s=>document.querySelector(s).getBoundingClientRect().top;return [y('#feat-diet'), y('[data-action=diet-settings]'), y('.theme-pick')]})()")
    check(order[0] < order[1] < order[2], f"switch, then diet goals, then look {order}")
    A.evaluate("document.querySelector('.feat-diet').scrollIntoView({block:'center'})"); A.wait_for_timeout(200); A.screenshot(path=OUT / "goal_me.png")
    A.uncheck("#feat-diet"); A.wait_for_timeout(300)
    check(A.locator("[data-action=diet-settings]").count() == 0 and A.locator("#feat-diet").count() == 1 and "關著" in A.inner_text(".feat-diet") and A.locator(".tabbar [data-tab=diet]").is_hidden(), "off: switch stays, says it's off, diet tab gone")
    A.check("#feat-diet"); A.wait_for_timeout(300)
    if A.locator("#setup").count() and A.locator("#setup").is_visible(): A.evaluate("closeSetup && closeSetup()")
    check(A.evaluate("state.features.goal") == 4 and A.evaluate("state.features.diet") is True, "toggling diet keeps the goal")
    # 3 加好友；bob 看 amy：目標和進度、上週沒達標可以吐槽
    A.click("[data-tab=friends]"); ka = code(A)
    B.goto(f"{URL}?add={ka}"); check(wait(lambda: B.locator("[data-confirm='1']").count() == 1), "bob asked to add amy"); B.click("[data-confirm='1']")
    check(wait(lambda: "想加你好友" in A.inner_text("#view")), "amy sees request"); A.click("[data-action=fr-accept]")
    check(wait(lambda: B.locator(".fr-row-btn .fr-wk").count() == 1 and "/4" in B.inner_text(".fr-row-btn .fr-wk").replace(" ", "")), "bob's list shows amy 1/4: " + B.inner_text(".fr-row-btn .fr-wk").replace("\n", ""))
    B.click(".fr-row-btn"); B.wait_for_selector(".frd-acts")
    t = B.inner_text(".frd-acts"); print(t)
    check("本週目標 1 / 4 次" in t and "還差 3 次" in t and B.locator(".fr-act-info .fr-goal-dots i").count() == 4 and B.locator(".fr-act-info .fr-goal-dots i.on").count() == 1, "goal progress with dots")
    check("上週沒達標" in t and "目標 4 次，只練了 1 次" in t and B.locator(".fr-act[data-kind=miss] .st-q").count() == 3, "missed last week: tease row")
    check([B.locator(".fr-act").nth(i).get_attribute("data-kind") for i in range(B.locator(".fr-act").count())] == ["goal", "miss", "poke"], "rows: goal, missed last week, poke (no row for the latest workout)")
    check("點一下就送出" in t and B.locator(".fr-act[data-kind=poke] .st-q").count() == 3 and "今天練過了" in B.inner_text(".fr-act[data-kind=poke]"), "stickers are laid out per row")
    B.screenshot(path=OUT / "goal_friend.png", full_page=True)
    # 一點就送，亮著；再點一次收回
    B.click(".fr-act[data-kind=miss] .st-q[data-s=target]")
    check(wait(lambda: B.locator(".fr-act[data-kind=miss] .st-q.on").count() == 1 and "已送出「目標呢？」" in B.inner_text(".fr-act[data-kind=miss]")), "one tap sends, stays lit")
    check("貼給amy了" in B.inner_text("#toast") and B.locator("#modal[open]").count() == 0, "no dialog needed: " + B.inner_text("#toast"))
    k = B.evaluate("window.cloud.social.get().out[Object.keys(window.cloud.social.get().out)[0]][0].k")
    check(k == "g" + B.evaluate("ymd(addDays(startOfWeek(Date.now()), -7))"), f"sticker is on last week's goal {k}")
    B.click(".fr-act[data-kind=poke] .st-q[data-s=go]"); check(wait(lambda: B.locator(".fr-act[data-kind=poke] .st-q.on[aria-pressed=true]").count() == 1 and "戳了amy一下" in B.inner_text("#toast")), "poke: second sticker, says poked")
    B.click(".fr-act[data-kind=poke] .st-q.on"); check(wait(lambda: B.locator(".fr-act[data-kind=poke] .st-q.on").count() == 0 and "拿掉了" in B.inner_text("#toast")), "tap again takes it back")
    # 「更多」挑別張：那張也會排出來
    B.click(".fr-act[data-kind=poke] .st-more"); B.wait_for_selector(".st-grid"); check("目標呢？" in B.inner_text("#modal") and "說好的呢？" in B.inner_text("#modal"), "new tease stickers in the picker")
    B.click(".st-pick[data-s=chicken]")
    check(wait(lambda: B.locator(".fr-act[data-kind=poke] .st-q.on").count() == 1 and "練完吃雞排" in B.inner_text(".fr-act[data-kind=poke] .st-q.on")), "sticker from More shows in the row")
    B.screenshot(path=OUT / "goal_friend_sent.png", full_page=True)
    # amy 看得到 bob 吐槽她的目標
    A.click("[data-tab=friends]")
    check(wait(lambda: A.locator(".fr-row-btn").count() == 1 and A.locator(".fr-row-news").count() == 1 and "貼紙" in A.inner_text(".fr-row-news")), "amy's list says bob sent stickers")
    A.click(".fr-row-btn"); A.wait_for_selector(".fr-got")
    check("那週的目標" in A.inner_text(".fr-got") and "戳了你一下" in A.inner_text(".fr-got"), "says it's on her goal: " + A.inner_text(".fr-got").replace("\n", " "))
    # bob 才剛開始（之前沒練過）：amy 那邊不會說他上週沒達標
    check(A.locator(".fr-act[data-kind=miss]").count() == 0 and "本週目標 0 /" in A.inner_text(".frd-acts"), "newcomer isn't teased for last week")
    A.screenshot(path=OUT / "goal_amy_got.png", full_page=True)
    # 4 amy 把目標改成 1：這週達標 → bob 可以誇；上週也不算沒達標了
    A.click("[data-tab=me]"); A.click("[data-action=goal-open]"); A.click(".goal-opt[data-v='1']")
    check(wait(lambda: "本週目標達標了" in B.inner_text(".frd-acts"), 25), "bob sees amy hit her goal")
    check(B.locator(".fr-act[data-kind=hit] .st-q").count() == 3 and B.locator(".fr-act[data-kind=miss]").count() == 0, "cheer row, no tease row")
    B.click(".fr-act[data-kind=hit] .st-q[data-s=king]"); check(wait(lambda: B.locator(".fr-act[data-kind=hit] .st-q.on").count() == 1), "cheer sent")
    # 跟課表一樣
    A.click("[data-action=goal-open]"); check("跟課表一樣" in A.inner_text("#modal"), "can go back to the program's days"); A.click("[data-action=goal-set][data-v='']")
    check(A.evaluate("perWeek()") == days and A.evaluate("state.features.goal") is None, "back to program days")
    # 預覽好友看到的我：有目標那列，沒有貼紙按鈕
    A.click("[data-action=fr-open][data-uid='@me']"); A.wait_for_selector(".frd-preview")
    check(A.locator(".fr-act-info").count() >= 1 and A.locator("#view .st-q").count() == 0, "preview shows my goal, no sticker buttons")
    # 5 英文、深色、窄螢幕不破版
    cc = b.new_context(viewport={"width": 320, "height": 700}, locale="en-US"); cc.add_init_script(EMU + "localStorage.setItem('fitapp.lang','en');localStorage.setItem('fitapp.theme','dark');")
    C = cc.new_page(); C.on("pageerror", lambda e: errors.append(str(e))); C.goto(URL); sign_up(C, "bob@test.dev", up=False)
    C.click("[data-tab=friends]"); C.wait_for_selector(".fr-row-btn", timeout=20000); C.click(".fr-row-btn"); C.wait_for_selector(".frd-acts")
    ov = C.evaluate("[document.documentElement.scrollWidth<=innerWidth+1, [...document.querySelectorAll('.st-q')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})]")
    check(ov == [True, True] and "Send amy a sticker" in C.inner_text(".frd-acts"), f"English, dark, 320px: no overflow {ov}")
    C.screenshot(path=OUT / "goal_friend_en_dark_320.png", full_page=True)
    C.evaluate("openGoalModal()"); C.wait_for_selector(".goal-pick"); gw = C.evaluate("[...document.querySelectorAll('.goal-opt')].every(e=>{const r=e.getBoundingClientRect();return r.right<=innerWidth&&e.scrollWidth<=e.clientWidth+1})")
    check(gw and "Weekly goal" in C.inner_text("#modal"), "goal picker fits at 320px"); C.screenshot(path=OUT / "goal_modal_en_dark_320.png")
    # 6 電腦版：互動卡和「我的」不破版
    cd = b.new_context(viewport={"width": 1280, "height": 800}); cd.add_init_script(EMU)
    D = cd.new_page(); D.on("pageerror", lambda e: errors.append(str(e))); D.goto(URL); sign_up(D, "bob@test.dev", up=False)
    D.click("[data-tab=friends]"); D.wait_for_selector(".fr-row-btn", timeout=20000); D.click(".fr-row-btn"); D.wait_for_selector(".frd-acts")
    dk = D.evaluate("[document.documentElement.scrollWidth<=innerWidth+1, [...document.querySelectorAll('.st-q')].every(e=>{const r=e.getBoundingClientRect(),c=e.closest('.frd-acts').getBoundingClientRect();return r.left>=c.left&&r.right<=c.right}), document.querySelectorAll('.st-q').length]")
    check(dk[0] and dk[1] and dk[2] >= 6, f"desktop friend page: stickers stay inside the card {dk}"); D.screenshot(path=OUT / "goal_friend_desktop.png")
    D.click("[data-tab=me]"); D.wait_for_selector("#feat-diet"); D.evaluate("document.querySelector('.feat-diet').scrollIntoView({block:'center'})"); D.wait_for_timeout(300)
    check(D.evaluate("document.documentElement.scrollWidth<=innerWidth+1") and D.locator("[data-action=goal-open]").is_visible() and D.locator("#feat-diet").is_visible(), "desktop Me: goal row and diet switch visible"); D.screenshot(path=OUT / "goal_me_desktop.png")
    cd.close()
    ca.close(); cb.close(); cc.close()
print("errors", errors, "FAILS", fails)
