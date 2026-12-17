"""課表頁的重量＝最近一次紀錄"""
from common import *  # noqa: F401,F403
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear(); localStorage.setItem('fitapp.theme', 'dark')"); P.reload(); P.wait_for_timeout(300)
    P.evaluate("""(() => { const p = state.program; p.exercises['leg-press'].w = 120; p.exercises['hip-thrust'].w = 80; p.exercises['db-incline-press'].unit = 'lb';
      p.days[1].items[2] = ['incline-lateral', 2, 12, { drop: [{ r: 10, w: 2 }] }];
      const t = (d) => Date.now() - d * 864e5;
      state.sessions = [
        { id: 'a', dayId: 'push1', programId: p.id, unit: 'kg', startedAt: t(10), endedAt: t(10) + 2e6, items: [{ exId: 'leg-press', unit: 'kg', target: 10, sets: [{ w: 110, r: 10 }, { w: 115, r: 8 }] }] },
        { id: 'b', dayId: 'push1', programId: p.id, unit: 'kg', startedAt: t(3), endedAt: t(3) + 2e6, items: [{ exId: 'leg-press', unit: 'kg', target: 10, sets: [{ w: 125, r: 10 }, { w: 130, r: 8 }] }] },
        { id: 'c', dayId: 'push2', programId: p.id, unit: 'kg', startedAt: t(2), endedAt: t(2) + 2e6, items: [
          { exId: 'db-incline-press', unit: 'kg', target: 10, sets: [{ w: 20, r: 10 }] },
          { exId: 'incline-lateral', unit: 'kg', target: 12, sets: [{ w: 6, r: 12, d: [{ w: 3, r: 10 }] }] },
          { exId: 'cable-triceps', unit: 'kg', target: 12, sets: [{ w: 0, r: 12 }] }] }];
      saveState(); return true; })()""")
    P.reload(); P.wait_for_timeout(300)
    P.click("[data-tab=me]"); P.evaluate("meView = 'plan'; render(); true"); P.wait_for_timeout(300)
    rows = P.evaluate("[...document.querySelectorAll('.plan-ex')].map((r) => [r.querySelector('.pe-main b').textContent, r.querySelector('.pe-num').innerText.replace(/\s+/g, ' ')])")
    d = dict(rows)
    check("130 kg" in d["腿推機"] and "120" not in d["腿推機"], f"latest top set, not the plan weight: {d['腿推機']}")
    check("80 kg" in d["臀推機"], f"no record → plan weight: {d['臀推機']}")
    check("44.1 lb" in d["啞鈴上胸推"] or "44 lb" in d["啞鈴上胸推"], f"converted to exercise unit: {d['啞鈴上胸推']}")
    check("遞減 3 kg" in d["上斜坐姿側平舉"] and "6 kg" in d["上斜坐姿側平舉"], f"drop weight from record: {d['上斜坐姿側平舉']}")
    check("kg" not in d["滑輪三頭屈伸"], f"bodyweight/0 shows no chip: {d['滑輪三頭屈伸']}")
    P.screenshot(path=OUT / "planw.png")
    # 運動頁的「下一個」卡片也有重量
    P.evaluate("tab = 'train'; render(); true"); P.wait_for_timeout(200)
    chips = P.evaluate("[...document.querySelectorAll('.hero-list > span')].map((x) => x.innerText.replace(/\s+/g, ' '))")
    check(chips and all(("kg" in x or "lb" in x) == bool(P.evaluate(f"currentW(prog().days.find((d) => d.id === nextDayId()).items[{i}][0])")) for i, x in enumerate(chips)), f"hero chips {chips}")
    P.screenshot(path=OUT / "hero_w.png")
    # 匯入預覽仍顯示課表寫的重量
    html = P.evaluate("planItemsHtml([['leg-press', 2, 10]], exById)")
    check("120 kg" in html, "import preview keeps program weight")
    c.close()
print("errors", errors)
