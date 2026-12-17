"""開始訓練：重量、次數帶上次的"""
import nowelcome  # noqa: F401
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844})
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(300)
    P.evaluate("""(() => { const p = state.program; p.days[1].items[2] = ['incline-lateral', 2, 12, { drop: [{ r: 10, w: 2 }] }];
      const t = Date.now() - 2 * 864e5;
      state.sessions = [{ id: 'a', dayId: 'push2', programId: p.id, unit: 'kg', startedAt: t, endedAt: t + 2e6, items: [
        { exId: 'db-incline-press', unit: 'kg', target: 10, sets: [{ w: 20, r: 10 }, { w: 22.5, r: 8 }, { w: 22.5, r: 6 }] },
        { exId: 'db-shoulder-press', unit: 'kg', target: 8, sets: [{ w: 14, r: 8 }, { w: 14, r: 7 }] },
        { exId: 'incline-lateral', unit: 'kg', target: 12, sets: [{ w: 6, r: 11, d: [{ w: 3, r: 9 }] }] }] }];
      saveState(); return true; })()""")
    P.evaluate("startSession('push2'); true"); P.wait_for_timeout(200)
    it = P.evaluate("state.active.items.map((i) => i.sets.map((s) => [s.w, s.r, s.d ? s.d.map((d) => [d.w, d.r]) : null]))")
    check(it[0] == [[20, 10, None], [22.5, 8, None], [22.5, 6, None]], f"weights and reps from last time {it[0]}")
    check(it[1] == [[14, 8, None], [14, 7, None], [14, 7, None]], f"target changed 8→10: still last time reps {it[1]}")
    check(it[2] == [[6, 11, [[3, 9]]], [6, 11, [[3, 9]]]], f"drop weight and reps from last time {it[2]}")
    check(P.evaluate("state.active.items[3].sets.map((s) => s.r)") == [12, 12], "never done → program reps")
    P.click('[data-tab=train]'); P.wait_for_timeout(200)
    check(P.input_value(".set[data-i='0'][data-s='2'] input[data-field=r]") == "6", "shown in the input")
    c.close()
print("errors", errors)
