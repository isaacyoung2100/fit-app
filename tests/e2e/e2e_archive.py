"""封存課表、改回來、雲端/備份；二頭彎舉短頭"""
from common import *  # noqa: F401,F403
SEED = open("seed_analysis.js", encoding="utf-8").read()
NEW = """{ title: '新課表', subtitle: '一週四練', exercises: { 'incline-db-press': { name: '啞鈴上胸推', muscle: '', group: '胸肌' }, 'cable-fly': { name: '繩索夾胸', muscle: '', group: '胸肌' } },
  days: [{ id: 'a', name: 'A', items: [['incline-db-press', 3, 10], ['cable-fly', 2, 12]] }], notes: [] }"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear(); localStorage.setItem('fitapp.theme', 'light')"); P.reload(); P.wait_for_timeout(300)
    check(P.evaluate("exById('db-curl').sub") == "短頭" and P.evaluate("exSub(exById('db-curl'))") == "短頭", "default curl is 短頭")
    # 舊資料：沒指定的二頭彎舉 → 短頭（只做一次）
    P.evaluate("""(() => { saveState(); const s = JSON.parse(localStorage.getItem(storeKey)); s.fixes = []; s.program.exercises['db-curl'].sub = undefined;
      s.program.exercises['hammer'] = { name: '錘式二頭彎舉', muscle: '', group: '二頭肌' }; s.program.days[0].items.push(['hammer', 2, 10]);
      localStorage.setItem(storeKey, JSON.stringify(s)); return true; })()"""); P.reload(); P.wait_for_timeout(300)
    check(P.evaluate("[exById('db-curl').sub, exSub(exById('hammer'))]") == ["短頭", "肱肌"], "migration sets curl 短頭, hammer untouched")
    P.evaluate("state.program.exercises['db-curl'].sub = undefined; saveState(); true"); P.reload(); P.wait_for_timeout(300)
    check(P.evaluate("exById('db-curl').sub") is None, "migration runs once (自動 stays)")
    P.evaluate(SEED); P.reload(); P.wait_for_timeout(300)
    oldId = P.evaluate("prog().id"); n = P.evaluate("state.sessions.length")
    P.evaluate("state.sessions.forEach((s) => s.programId = prog().id); saveState(); true")
    P.click("[data-tab=me]"); P.evaluate("meView = 'plan'; render(); true"); P.wait_for_timeout(200)
    check("練了 17 次" in P.inner_text("main") and P.locator(".arch-list").count() == 0, "usage on plan page, no archive yet")
    before = P.evaluate("groupAnalysis('胸肌', 4).sets")
    P.evaluate(f"planImportDraft = {NEW}; applyPlanImport(); true"); P.wait_for_timeout(300)
    arch = P.evaluate("state.archived.map((p) => [p.id, p.title, Object.keys(p.exercises).length])")
    check(len(arch) == 1 and arch[0][0] == oldId and arch[0][1] == "推拉二分化", f"old program archived {arch}")
    check(P.evaluate("state.sessions.length") == n and P.evaluate("groupAnalysis('胸肌', 4).sets") == before, "records and analysis kept")
    P.evaluate("meView = 'plan'; render(); true"); P.wait_for_timeout(200)
    check(P.locator(".arch-row").count() == 1 and "練了 17 次" in P.inner_text(".arch-list"), "archive list shows usage")
    P.screenshot(path=OUT / "arch_plan.png", full_page=True)
    P.click("[data-action=arch-view]"); P.wait_for_timeout(300)
    check("跟推1" in P.inner_text("#modal") and "腿推機" in P.inner_text("#modal"), "view archived program")
    P.screenshot(path=OUT / "arch_view.png")
    P.click("[data-action=arch-restore]"); P.wait_for_timeout(300)
    check(P.evaluate("prog().id") == oldId and P.evaluate("state.archived.map((p) => p.title)") == ["新課表"], "restore swaps programs")
    check(P.evaluate("exById('cable-fly').name") == "繩索夾胸", "names found in archive")
    # 移除
    P.evaluate("meView = 'plan'; render(); true"); P.click("[data-action=arch-view]"); P.wait_for_timeout(200)
    P.click("[data-action=arch-del]"); P.wait_for_timeout(200); P.click("dialog .btn-danger:has-text('移除'), dialog button:has-text('移除') >> nth=-1"); P.wait_for_timeout(300)
    check(P.evaluate("state.archived.length") == 0 and P.evaluate("state.sessions.length") == n, "remove keeps records")
    # 改用起始課表也會封存
    P.evaluate(f"planImportDraft = {NEW}; applyPlanImport(); openSetup('plan'); applySetup(false); true")
    check(P.evaluate("state.archived.map((p) => p.title)") == ["新課表", "推拉二分化"] or P.evaluate("state.archived.map((p) => p.title)")[0] == "新課表", f"reset archives {P.evaluate('state.archived.map((p) => p.title)')}")
    # 雲端文件、備份
    docs = P.evaluate("typeof localDocs === 'function' ? Object.keys(localDocs()) : []")
    if docs: check("d/progs" in docs, "cloud doc for archive")
    P.evaluate("window._bk = JSON.stringify({ ...state }); state.archived = []; saveState(); true")
    P.evaluate("importText(window._bk); true"); P.wait_for_timeout(500)
    for _ in range(3):
        if P.locator("dialog[open] .btn-primary").count(): P.locator("dialog[open] .btn-primary").last.click(); P.wait_for_timeout(300)
    check(P.evaluate("state.archived.length") >= 1, "backup import brings archive back")
    check(P.evaluate("cleanArchived([{ junk: 1 }, null, 5]).length") == 0, "bad archive data dropped")
    c.close()
print("errors", errors)
