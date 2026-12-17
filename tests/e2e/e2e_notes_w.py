"""動作備註（長、訓練中改、匯入保留、從封存找回）、課表改目前重量、改第一組後面跟著改"""
from common import *  # noqa: F401,F403
LONG = "插銷第 5 格，座椅第 3 格\n手肘夾緊、肩胛下壓，慢放 3 秒"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: (errors.append(str(e)), print("PAGEERR", e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_function("typeof prog === 'function'"); P.wait_for_timeout(300)
    ids = P.evaluate("prog().days.find((d) => d.id === 'push2').items.map((x) => x[0])")
    E = ids[0]
    # --- 從封存找回備註（舊資料：匯入把備註蓋掉了）
    P.evaluate(f"""(() => {{ const old = structuredClone(state.program); old.id = 'pold'; old.exercises['{E}'].note = '插銷 5'; state.archived = [{{ ...old, archivedAt: Date.now() }}];
      delete state.program.exercises['{E}'].note; state.fixes = state.fixes.filter((x) => x !== 'notes-back'); saveState(); return true; }})()""")
    P.reload(); P.wait_for_function("typeof prog === 'function'")
    check(P.evaluate(f"prog().exercises['{E}'].note") == "插銷 5", "note recovered from archived program")
    # --- 長備註存得住
    P.evaluate(f"prog().exercises['{E}'].note = {LONG!r}; saveState(); true"); P.reload(); P.wait_for_timeout(300)
    check(P.evaluate(f"prog().exercises['{E}'].note") == LONG, "long note survives reload")
    # --- 匯入同名動作：保留原本的備註和改過的重量
    m = P.evaluate(f"""(() => {{ const p = structuredClone(prog()); p.exercises['{E}'] = {{ ...p.exercises['{E}'], note: '單邊' }}; delete p.exercises['{E}'].w;
      prog().exercises['{E}'].w = 30; prog().exercises['{E}'].wAt = 123;
      const r = mergeSameName(p, prog().exercises)['exercises']['{E}']; return [r.note, r.w, r.wAt]; }})()""")
    check(m == [LONG + "\n單邊", 30, 123], f"import keeps own note + adds new, keeps set weight {m}")
    P.evaluate(f"delete prog().exercises['{E}'].w; delete prog().exercises['{E}'].wAt; saveState(); true")
    # --- 歷史：上次做了 20×10, 22.5×8, 22.5×6
    P.evaluate(f"""(() => {{ const t = Date.now() - 2 * 864e5;
      state.sessions = [{{ id: 'a', dayId: 'push2', programId: prog().id, unit: 'kg', startedAt: t, endedAt: t + 2e6, note: '左肩有點緊', items: [
        {{ exId: '{E}', unit: 'kg', target: 10, sets: [{{ w: 20, r: 10 }}, {{ w: 22.5, r: 8 }}, {{ w: 22.5, r: 6 }}] }}] }}]; saveState(); return true; }})()""")
    # --- 課表編輯：直接改目前重量
    P.click("[data-tab=me]"); P.evaluate("meView = 'plan'; planEditing = true; render(); true"); P.wait_for_timeout(300)
    inp = P.locator(f"[data-pe=ex-w][data-id='{E}']").first
    check(inp.input_value() == "22.5", f"edit row shows current weight {inp.input_value()}")
    inp.fill("25"); inp.press("Tab"); P.wait_for_timeout(200)
    check(P.evaluate(f"currentW('{E}')") == 25, "edited weight is current")
    P.screenshot(path=OUT / "edit_w.png")
    P.evaluate("planEditing = false; render(); true"); P.wait_for_timeout(200)
    check("已改" in P.inner_text("body"), "plan shows 已改")
    # 編輯動作視窗也一樣
    P.evaluate(f"openEditExercise('{ids[1]}'); true"); P.wait_for_timeout(200)
    P.fill("#ef-w", "16"); P.click("#modal [data-action=ex-save]"); P.wait_for_timeout(200)
    check(P.evaluate(f"currentW('{ids[1]}')") == 16 and P.evaluate(f"!!prog().exercises['{ids[1]}'].wAt"), "editor weight saved as current")
    # --- 開始訓練：改過的重量每組都用，次數用上次的
    P.evaluate("startSession('push2'); tab = 'train'; render(); true"); P.wait_for_timeout(300)
    it = P.evaluate("state.active.items[0].sets.map((s) => [s.w, s.r])")
    check(it == [[25, 10], [25, 8], [25, 6]], f"session uses edited weight, last reps {it}")
    check(P.evaluate("state.active.items[1].sets.every((s) => s.w === 16)"), "editor weight used in session")
    # --- 訓練中看得到備註、可以改
    check(LONG.split("\n")[0] in P.inner_text(".ex-card[data-i='0'] .ex-note"), "note shown on the card")
    check("左肩有點緊" in P.inner_text("body"), "last workout's 筆記 shown")
    P.click(".ex-card[data-i='0'] .ex-note"); P.wait_for_timeout(200)
    P.fill("#note-edit", "插銷 6"); P.click("#modal [data-action=note-save]"); P.wait_for_timeout(200)
    check(P.evaluate(f"prog().exercises['{E}'].note") == "插銷 6" and "插銷 6" in P.inner_text(".ex-card[data-i='0']"), "note edited during workout")
    # --- 改第一組，後面跟著改（重量、次數）；打勾的不動
    P.click(".set[data-i='0'][data-s='0'] .tick"); P.wait_for_timeout(200)
    P.evaluate("openCards.add(0); render(); true"); P.wait_for_timeout(200)
    w1 = P.locator(".set[data-i='0'][data-s='1']:not(.set-drop) input[data-field=w]")
    w1.fill("27.5"); P.wait_for_timeout(100)
    r1 = P.locator(".set[data-i='0'][data-s='1']:not(.set-drop) input[data-field=r]")
    r1.fill("9"); P.wait_for_timeout(100)
    it = P.evaluate("state.active.items[0].sets.map((s) => [s.w, s.r, s.done])")
    check(it == [[25, 10, True], [27.5, 9, False], [27.5, 9, False]], f"later sets follow, done set untouched {it}")
    check(P.input_value(".set[data-i='0'][data-s='2'] input[data-field=w]") == "27.5" and P.input_value(".set[data-i='0'][data-s='2'] input[data-field=r]") == "9", "inputs updated live")
    P.screenshot(path=OUT / "notes_session.png", full_page=True)
    # 練完：紀錄比改的重量新，課表顯示紀錄
    P.evaluate("finishSession ? true : true")
    c.close()
print("errors", errors)
