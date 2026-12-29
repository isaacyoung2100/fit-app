"""重量目標：挑動作訂目標重量、看得到進度、做到那天慶祝；好友看得到進度，達成了可以誇"""
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
# 兩次訓練：第一個動作做到 60、62.5
SEED = """(() => { const p = prog(); const D = 864e5; const t0 = new Date(); t0.setHours(9, 0, 0, 0);
  const mk = (k, at, top) => { const d = p.days[0]; return { id: 's' + k, dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: at, endedAt: at + 40 * 6e4, note: '', mood: null,
    items: d.items.map(([id, n, r], i) => ({ exId: id, target: r, sets: Array.from({ length: n }, () => ({ w: i ? 20 : top, r })) })) }; };
  state.sessions = [mk(1, t0.getTime() - 9 * D, 60), mk(2, t0.getTime() - 2 * D, 62.5)];
  saveState(); render(); return [p.days[0].items[0][0], p.exercises[p.days[0].items[0][0]].name]; })()"""
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get() && window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(email):
        c, P = device(b); P.on("pageerror", lambda e: errors.append(str(e))); sign_up(P, email); return c, P
    ca, A = dev("amy@test.dev"); cb, B = dev("bob@test.dev")
    EX, NAME = A.evaluate(SEED); A.wait_for_timeout(300); print(EX, NAME)
    # 1 「我的 → 我的目標」：每週目標和重量目標在同一個視窗
    A.click("[data-tab=me]"); check("kg" not in A.inner_text("[data-action=goal-open]"), "Me row has no lift goal yet")
    A.click("[data-action=goal-open]"); A.wait_for_selector("#lift-ex")
    t = A.inner_text("#modal"); check("每週目標" in t and "重量目標" in t and A.locator(".goal-opt").count() == 7, "one window, both kinds of goal")
    check(A.locator("#lift-ex option").first.inner_text() == f"{NAME}（最重 62.5 kg）" and A.inner_text("#lift-u") == "kg", "exercise list shows current best: " + A.locator("#lift-ex option").first.inner_text())
    A.click("[data-action=lift-add]"); check("填一個目標重量" in A.inner_text("#toast") and A.evaluate("liftGoals().length") == 0, "needs a weight")
    A.fill("#lift-w", "60"); A.click("[data-action=lift-add]"); check("已經做到 62.5 kg" in A.inner_text("#toast") and A.evaluate("liftGoals().length") == 0, "must be heavier than now: " + A.inner_text("#toast"))
    A.fill("#lift-w", "70"); A.click("[data-action=lift-add]"); A.wait_for_selector(".lift-mine")
    g = A.evaluate("liftGoals()[0]"); check(g["ex"] == EX and g["w"] == 70 and g["u"] == "kg" and g["from"] == 62.5, f"saved {g}")
    row = A.inner_text(".lift-mine"); check(NAME in row and "70 kg" in row and "最重 62.5 kg，還差 7.5 kg" in row, "row: " + row.replace("\n", " "))
    check(A.evaluate("document.querySelector('.lift-mine .lift-bar i').style.width") == "0%" and A.locator(f"#lift-ex option[value='{EX}']").count() == 0, "bar starts at 0, exercise leaves the list")
    A.screenshot(path=OUT / "lift_modal.png")
    A.click("#modal [data-action=close-modal]"); check(f"{NAME} 70 kg" in A.inner_text("[data-action=goal-open]"), "Me row lists it: " + A.inner_text("[data-action=goal-open]").replace("\n", " "))
    # 重新打開還在；動作進度總覽上面有小卡
    A.wait_for_selector("#cloud-status[data-s=synced]", timeout=20000); A.reload(); A.wait_for_load_state("load"); A.wait_for_timeout(1500)
    check(A.evaluate("liftGoals().length") == 1 and not errors, f"survives a reload {errors}")
    A.evaluate("tab='data'; dataView='ex'; progressGroup=null; progressEx=null; render(); true"); A.wait_for_selector(".lift-card")
    check(NAME in A.inner_text(".lift-card") and "還差 7.5 kg" in A.inner_text(".lift-card"), "overview card"); A.screenshot(path=OUT / "lift_overview.png")
    # 2 好友看得到進度（還不能誇）
    A.click("[data-tab=friends]"); ka = code(A)
    B.goto(f"{URL}?add={ka}"); check(wait(lambda: B.locator("[data-confirm='1']").count() == 1), "bob asked to add amy"); B.click("[data-confirm='1']")
    check(wait(lambda: "想加你好友" in A.inner_text("#view")), "amy sees request"); A.click("[data-action=fr-accept]")
    check(wait(lambda: B.locator(".fr-row-btn").count() == 1), "friends"); B.click(".fr-row-btn"); B.wait_for_selector(".fr-act[data-kind=lift]")
    t = B.inner_text(".fr-act[data-kind=lift]"); check(f"{NAME} 70 kg" in t and "最重 62.5 kg，還差 7.5 kg" in t and B.locator(".fr-act[data-kind=lift] .st-q").count() == 0 and B.locator(".fr-act[data-kind=lift] .lift-bar").count() == 1, "bob sees amy's lift goal, nothing to send yet: " + t.replace("\n", " "))
    # 3 練到 67.5：進度一半多；再練到 70：慶祝，好友可以誇
    def train(w):
        A.evaluate(f"""(() => {{ const p = prog(), d = p.days[0]; state.active = {{ id: 'a' + Date.now(), dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: Date.now() - 30 * 6e4,
          items: d.items.map(([id, n, r], i) => ({{ exId: id, target: r, sets: Array.from({{ length: n }}, () => ({{ w: i ? 20 : {w}, r, done: true }})) }})) }}; finishSession(); return true; }})()"""); A.wait_for_timeout(500)
    train(67.5)
    check("達成重量目標" not in A.inner_text("#modal") and "新紀錄" in A.inner_text("#modal"), "67.5: a record but not the goal yet"); A.evaluate("closeModal()")
    i = A.evaluate("liftInfo(liftGoals()[0])"); check(i["cur"] == 67.5 and i["left"] == 2.5 and abs(i["pct"] - 2 / 3) < 0.01 and i["doneAt"] is None, f"progress two thirds {i}")
    check(wait(lambda: "還差 2.5 kg" in B.inner_text(".fr-act[data-kind=lift]"), 25), "bob sees the progress move")
    B.screenshot(path=OUT / "lift_friend_progress.png", full_page=True)
    train(70)
    m = A.inner_text("#modal"); check("達成重量目標" in m and f"{NAME} 70 kg" in m.replace("\n", " "), "reaching it is celebrated: " + m[:120].replace("\n", " ")); A.screenshot(path=OUT / "lift_reached.png"); A.evaluate("closeModal()")
    i = A.evaluate("liftInfo(liftGoals()[0])"); check(i["pct"] == 1 and i["doneAt"] and i["left"] == 0, "goal marked reached")
    A.evaluate("tab='me'; render(); true"); A.click("[data-action=goal-open]"); check("達成了" in A.inner_text(".lift-mine") and A.locator(".lift-mine .lift-bar.done").count() == 1, "goal window shows it's reached"); A.evaluate("closeModal()")
    check(wait(lambda: B.locator(".fr-act[data-kind=lift] .st-q").count() == 3 and "達成了" in B.inner_text(".fr-act[data-kind=lift]"), 25), "bob can cheer now")
    B.click(".fr-act[data-kind=lift] .st-q[data-s=king]"); check(wait(lambda: B.locator(".fr-act[data-kind=lift] .st-q.on").count() == 1 and "貼給amy了" in B.inner_text("#toast")), "cheer sent")
    B.screenshot(path=OUT / "lift_friend_reached.png", full_page=True)
    A.click("[data-tab=friends]"); check(wait(lambda: "健身之王" in A.inner_text("#view")), "amy gets the sticker")
    # 4 拿掉目標：好友那邊也不見
    A.evaluate("tab='me'; render(); true"); A.click("[data-action=goal-open]"); A.click("[data-action=lift-del]"); A.click("[data-confirm='1']"); A.wait_for_timeout(300)
    check(A.evaluate("liftGoals().length") == 0 and A.evaluate("'lifts' in state.features") is False and A.locator(".lift-mine").count() == 0 and A.locator(f"#lift-ex option[value='{EX}']").count() == 1, "removed; exercise is back in the list")
    A.evaluate("closeModal()"); check(wait(lambda: B.locator(".fr-act[data-kind=lift]").count() == 0, 25), "bob no longer sees it")
    # 最多 3 個
    A.evaluate("(() => { const ids = [...new Set(prog().days.flatMap(d => d.items.map(it => it[0])))].slice(0, 4); state.features = cleanFeatures({ ...state.features, lifts: ids.map((ex, i) => ({ ex, w: 100 + i, u: 'kg', from: 0, at: 1 })) }); return true; })()")
    check(A.evaluate("liftGoals().length") == 3, "at most 3 lift goals")
    A.click("[data-action=goal-open]"); check(A.locator("#lift-ex").count() == 0 and A.locator(".lift-mine").count() == 3, "no add form when full"); A.evaluate("closeModal()")
    # 5 英文、深色、窄螢幕
    cc = b.new_context(viewport={"width": 320, "height": 700}, locale="en-US"); cc.add_init_script(EMU + "localStorage.setItem('fitapp.lang','en');localStorage.setItem('fitapp.theme','dark');")
    C = cc.new_page(); C.on("pageerror", lambda e: errors.append(str(e))); C.goto(URL); sign_up(C, "amy@test.dev", up=False); C.wait_for_timeout(1500)
    C.evaluate("openGoalModal()"); C.wait_for_selector(".lift-mine")
    ov = C.evaluate("[...document.querySelectorAll('#modal .lift-row, #modal .goal-opt, #modal .lift-top > *')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1})")
    check(ov and "Lift goals" in C.inner_text("#modal"), "English, dark, 320px: goal window fits"); C.screenshot(path=OUT / "lift_modal_en_dark_320.png")
    ca.close(); cb.close(); cc.close()
print("errors", errors, "FAILS", fails)
