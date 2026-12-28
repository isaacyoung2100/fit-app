"""胸肌改名；細分部位分類；分析照部位"""
from common import *  # noqa: F401,F403
CASES = [
 ("胸肌", "啞鈴上胸推", "胸大肌上束", "上胸"), ("胸肌", "啞鈴臥推", "", "中胸"), ("胸肌", "蝴蝶機夾胸", "", "中胸"),
 ("胸肌", "雙槓撐體", "", "下胸"), ("胸肌", "低位繩索夾胸", "", "上胸"), ("胸肌", "上斜啞鈴飛鳥", "", "上胸"),
 ("背部", "闊背滑輪下拉", "背闊肌", "背闊肌"), ("背部", "滑輪划船", "中背", "中背"), ("背部", "引體向上", "", "背闊肌"),
 ("背部", "啞鈴聳肩", "", "上斜方"), ("背部", "山羊挺身", "", "下背"), ("背部", "啞鈴划船", "背闊肌", "背闊肌"),
 ("肩膀", "啞鈴肩推", "前三角肌", "前三角"), ("肩膀", "上斜坐姿側平舉", "中三角肌", "中三角"), ("肩膀", "反向飛鳥", "", "後三角"), ("肩膀", "繩索面拉", "", "後三角"),
 ("二頭肌", "錘式彎舉", "", "肱肌"), ("二頭肌", "上斜啞鈴彎舉", "", "長頭"), ("二頭肌", "牧師椅彎舉", "", "短頭"), ("二頭肌", "啞鈴坐姿二頭彎舉", "二頭肌", ""),
 ("三頭肌", "過頭繩索伸展", "", "長頭"), ("三頭肌", "滑輪三頭屈伸", "三頭外側頭", "外側頭"), ("三頭肌", "反手下壓", "", "內側頭"),
 ("臀腿", "腿推機", "股四頭", "股四頭"), ("臀腿", "臀推機", "臀大肌", "臀部"), ("臀腿", "羅馬尼亞硬舉", "", "腿後"), ("臀腿", "坐姿腿彎舉", "", "腿後"), ("臀腿", "站姿提踵", "", "小腿"), ("臀腿", "保加利亞分腿蹲", "", "股四頭"),
 ("核心", "捲腹", "", "腹直肌"), ("核心", "側棒式", "", "腹斜肌"), ("核心", "棒式", "", "深層核心"),
]
SEED = open("seed_analysis.js", encoding="utf-8").read()
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear(); localStorage.setItem('fitapp.theme', 'dark')"); P.reload(); P.wait_for_timeout(300)
    bad = P.evaluate("(cs) => cs.filter(([g, name, muscle, want]) => exSub({ group: g, name, muscle }) !== want).map((x) => [...x, exSub({ group: x[0], name: x[1], muscle: x[2] })])", CASES)
    check(not bad, f"classifier {bad}")
    check(P.evaluate("exById('db-incline-press').group") == "胸肌", "default program uses 胸肌")
    # 舊名稱的課表
    P.evaluate("const q = structuredClone(prog()); q.exercises['db-incline-press'].group = '胸大肌'; state.program = cleanProgram(q); true")
    check(P.evaluate("exById('db-incline-press').group") == "胸肌", "old 胸大肌 migrated")
    check(P.evaluate("cleanProgram({ exercises: { a: { name: 'x', group: '胸肌', sub: '下胸' }, b: { name: 'y', group: '胸肌', sub: '亂寫' } }, days: [{ id: 'd', name: 'D', items: [['a', 1, 10]] }] }).exercises") == {"a": {"name": "x", "muscle": "", "group": "胸肌", "sub": "下胸"}, "b": {"name": "y", "muscle": "", "group": "胸肌"}}, "sub kept only if valid")
    P.evaluate(SEED)
    # 胸肌加兩個動作：臥推（中胸）、雙槓（下胸，課表有但沒練）
    P.evaluate("""(() => { const p = state.program = structuredClone(prog()); p.exercises['db-bench'] = { name: '啞鈴臥推', muscle: '', group: '胸肌' }; p.exercises['dips'] = { name: '雙槓撐體', muscle: '', group: '胸肌' };
      p.days[1].items.push(['db-bench', 2, 10], ['dips', 2, 10]);
      for (const s of state.sessions) if (s.dayId === p.days[1].id) s.items.push({ exId: 'db-bench', unit: 'kg', target: 10, sets: [{ w: 20, r: 10 }, { w: 20, r: 10 }] });
      saveState(); return true; })()""")
    P.reload(); P.wait_for_timeout(300)
    P.click("[data-tab=data]"); P.click("[data-action=data-view][data-v=ex]"); P.click("[data-action=pick-grp][data-v='胸肌']"); P.wait_for_timeout(300)
    P.click("[data-action=an-weeks][data-v='4']"); P.wait_for_timeout(300)  # 看近 4 週：預設的「本週」在週一還沒練到，會是空的
    check("胸肌" in P.inner_text(".grp-tabs") and "胸大肌" not in P.inner_text(".grp-tabs"), "tab says 胸肌")
    parts = P.locator(".an-part-head > b").all_inner_texts()
    check(parts == ["上胸", "中胸", "下胸"], f"chest parts {parts}")
    zero = P.locator(".an-part.zero .an-part-head > b").all_inner_texts()
    check(zero == ["下胸"], f"下胸 planned but not trained {zero}")
    A = P.evaluate("groupAnalysis('胸肌', 4).subs.map((x) => [x.n, x.sets, x.plan])")
    check(sum(x[1] for x in A) == P.evaluate("groupAnalysis('胸肌', 4).sets"), f"parts add up {A}")
    P.screenshot(path=OUT / "subs_chest.png", full_page=True)
    P.click("[data-action=pick-grp][data-v='肩膀']"); P.wait_for_timeout(300)
    check(P.locator(".an-part-head > b").all_inner_texts() == ["前三角", "中三角", "後三角"], "shoulder parts")
    P.screenshot(path=OUT / "subs_shoulder.png", full_page=True)
    # 換課表：同名動作沿用舊 id，分析接得上
    before = P.evaluate("groupAnalysis('胸肌', 4).sets")
    r = P.evaluate("""(() => { const old = prog().exercises;
      const p = { title: '新課表', exercises: { 'incline-db-press': { name: '啞鈴上胸推', muscle: '', group: '胸肌' }, 'cable-fly': { name: '繩索夾胸', muscle: '', group: '胸肌' } },
        days: [{ id: 'a', name: 'A', items: [['incline-db-press', 3, 10], ['cable-fly', 2, 12]] }], notes: [] };
      planImportDraft = p; applyPlanImport();
      return [prog().days[0].items.map((x) => x[0]), exById('db-incline-press').muscle, !!prog().exercises['incline-db-press']]; })()""")
    check(r == [["db-incline-press", "cable-fly"], "胸大肌上束", False], f"same-name exercise keeps old id {r}")
    check(P.evaluate("groupAnalysis('胸肌', 4).sets") == before, "analysis unchanged after switching program")
    check(P.evaluate("exById('db-bench').name") == "啞鈴臥推", "old exercises still named")
    P.evaluate("openModal(exFormHtml(exById('db-bench'))); true"); P.wait_for_timeout(200)
    check("自動（中胸）" in P.inner_text("#ef-sub"), "editor shows auto part")
    P.select_option("#ef-group", "肩膀"); P.wait_for_timeout(100)
    check("後三角" in P.inner_text("#ef-sub") and "上胸" not in P.inner_text("#ef-sub"), "part options follow group")
    P.select_option("#ef-group", "胸肌"); P.select_option("#ef-sub", "下胸")
    check(P.evaluate("readExForm().sub") == "下胸", "manual part saved")
    P.select_option("#ef-group", "其他")
    check(P.evaluate("document.querySelector('.ef-sub-row').hidden"), "no parts for 其他")
    c.close()
print("errors", errors)
