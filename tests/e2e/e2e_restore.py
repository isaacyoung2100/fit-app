"""改回封存的課表：輪到哪天、上次、紀錄篩選、進度接續"""
import nowelcome  # noqa: F401
from common import *  # noqa: F401,F403
# 新課表的天故意用跟預設一樣的 id（push1），測不同課表同 id 不會混
NEW = """{ title: '新課表', exercises: { 'db-incline-press': { name: '啞鈴上胸推', muscle: '胸大肌上束', group: '胸肌' }, fly: { name: '繩索夾胸', muscle: '', group: '胸肌' } },
  days: [{ id: 'push1', name: '新A', items: [['db-incline-press', 3, 10], ['fly', 2, 12]] }, { id: 'nb', name: '新B', items: [['fly', 3, 12]] }], notes: [] }"""
def finish(P, day, w):
    P.evaluate(f"startSession('{day}'); state.active.items.forEach((it) => it.sets.forEach((s) => {{ s.w = {w}; s.done = true; s.doneAt = Date.now(); }})); saveState(); true")
    P.evaluate("finishSession ? 0 : 0")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844})
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(300)
    # 舊課表練到 push2（下一個應該是 pull2）
    P.evaluate("""(() => { const t = Date.now() - 20 * 864e5; const mk = (id, day, k, ex, w) => ({ id, dayId: day, dayName: day, programId: prog().id, unit: 'kg', startedAt: t + k * 864e5, endedAt: t + k * 864e5 + 2400000,
      items: [{ exId: ex, unit: 'kg', target: 10, sets: [{ w, r: 10 }] }] });
      state.sessions = [mk('o1', 'push1', 0, 'leg-press', 100), mk('o2', 'push2', 2, 'db-incline-press', 20)]; saveState(); return true; })()""")
    oldId = P.evaluate("prog().id")
    check(P.evaluate("nextDayId()") == "pull2", "old program: next is pull2")
    P.evaluate(f"planImportDraft = {NEW}; applyPlanImport(); true")
    newId = P.evaluate("prog().id")
    check(P.evaluate("nextDayId()") == "push1", "new program starts at its first day")
    P.click("[data-tab=train]"); P.wait_for_timeout(200)
    check("還沒練過" in P.inner_text(".hero"), "new 新A (id push1) doesn't show old 跟推1 as 上次")
    # 新課表練兩次，上胸推 25
    P.evaluate("""(() => { const t = Date.now() - 5 * 864e5; const p = prog().id;
      state.sessions.push({ id: 'n1', dayId: 'push1', dayName: '新A', programId: p, unit: 'kg', startedAt: t, endedAt: t + 2400000, items: [{ exId: 'db-incline-press', unit: 'kg', target: 10, sets: [{ w: 25, r: 10 }] }] },
                          { id: 'n2', dayId: 'nb', dayName: '新B', programId: p, unit: 'kg', startedAt: t + 864e5, endedAt: t + 864e5 + 2400000, items: [{ exId: 'fly', unit: 'kg', target: 12, sets: [{ w: 10, r: 12 }] }] });
      saveState(); return true; })()""")
    # 改回舊課表
    P.evaluate(f"restoreProgram('{oldId}'); render(); true")
    check(P.evaluate("prog().id") == oldId and P.evaluate("state.archived.map((p) => p.id)") == [newId], "restored, new one archived")
    check(P.evaluate("nextDayId()") == "pull2", "rotation continues where the old program stopped")
    P.click("[data-tab=train]"); P.wait_for_timeout(200)
    t = P.inner_text("main")
    check("跟推1" in t, "old day names back")
    check(P.evaluate("(() => { const s = [...state.sessions].reverse().find((s) => s.programId === prog().id && s.dayId === 'push1'); return s.id; })()") == "o1", "上次 for 跟推1 is the old session, not 新A")
    # 開始跟推2：上胸推帶最新的 25（新課表練的），進度曲線一條
    P.evaluate("startSession('push2'); true"); P.wait_for_timeout(200)
    check(P.evaluate("state.active.items.find((i) => i.exId === 'db-incline-press').sets[0].w") == 25, "weight prefilled from latest record (25)")
    check(P.evaluate("progressPoints('db-incline-press').length") == 2, "one progress line across programs")
    P.evaluate("discardSession(); true")
    # 紀錄篩選：跟推1 只出現舊課表的那次
    P.click("[data-tab=data]"); P.evaluate("dataView = 'train'; histDay = 'push1'; render(); true"); P.wait_for_timeout(200)
    check("新A" not in P.inner_text("main"), "history filter keeps programs apart")
    P.evaluate("histDay = 'all'; render(); true")
    check("新A" in P.inner_text("main") and "新B" in P.inner_text("main"), "全部 still shows everything")
    # 再換回新課表：從新B之後接（新A）
    P.evaluate(f"restoreProgram('{newId}'); true")
    check(P.evaluate("nextDayId()") == "push1" and P.evaluate("state.archived.map((p) => p.id)") == [oldId], "swap back and forth")
    c.close()
print("errors", errors)
