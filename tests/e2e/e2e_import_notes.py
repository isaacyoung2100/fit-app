"""匯入：只更新動作備註（課表不換）"""
from common import *  # noqa: F401,F403
CUR = {"id": "pcur", "title": "二分化", "exercises": {
  "leg-press": {"name": "腿推機", "muscle": "股四頭", "group": "臀腿"},
  "db-bench": {"name": "啞鈴臥推", "muscle": "胸大肌", "group": "胸肌"},
  "inc-lat": {"name": "上斜坐姿側平舉", "muscle": "中三角肌", "group": "肩膀", "note": "/4"},
  "skull": {"name": "W槓碎顱者", "muscle": "三頭肌", "group": "三頭肌", "note": "/1"},
  "quad": {"name": "分邊四頭屈伸", "muscle": "股四頭", "group": "臀腿"},
  "inc-press": {"name": "啞鈴上胸推", "muscle": "胸大肌上束", "group": "胸肌", "note": "/2"},
  "oh-ext": {"name": "繩索過頭屈伸", "muscle": "三頭長頭", "group": "三頭肌", "note": "我自己寫的：右手先"}},
  "days": [{"id": "push1", "name": "推1", "items": [["leg-press", 2, 10], ["db-bench", 3, 8], ["inc-lat", 2, 8], ["skull", 3, 8], ["quad", 2, 8]]},
           {"id": "push2", "name": "推2", "items": [["inc-press", 3, 9], ["inc-lat", 2, 9], ["oh-ext", 3, 11]]}], "notes": []}
NEW = {"title": "二分化", "exercises": {
  "a": {"name": "腿推機", "muscle": "股四頭", "group": "臀腿"},
  "b": {"name": "啞鈴臥推", "muscle": "胸大肌", "group": "胸肌"},
  "c": {"name": "上斜坐姿測平舉", "muscle": "中三角肌", "group": "肩膀", "note": "（1/2/0.5or2）/4"},
  "d": {"name": "W槓碎顱者", "muscle": "三頭肌", "group": "三頭肌", "note": "（1/1.5/0）/1［槓要超過坐墊］"},
  "e": {"name": "單邊四頭屈伸", "muscle": "股四頭", "group": "臀腿", "note": "/坐墊最靠內"},
  "f": {"name": "啞鈴上胸推", "muscle": "胸大肌上束", "group": "胸肌", "note": "/2"},
  "g": {"name": "上斜坐姿測平舉", "muscle": "中三角肌", "group": "肩膀", "note": "（1/2/0.5、2）/4［半握倒水］"},
  "h": {"name": "繩索過頭屈伸", "muscle": "三頭長頭", "group": "三頭肌", "note": "（1/2/1）/9［速度慢、跨一步、上身前傾45度、上臂不動不可太開］"}},
  "days": [{"id": "push1", "name": "12。推1", "items": [["a", 2, 10], ["b", 3, 8], ["c", 2, 8], ["d", 3, 8], ["e", 2, 8]]},
           {"id": "push2", "name": "13。推2", "items": [["f", 3, 9], ["g", 2, 9], ["h", 3, 11]]}], "notes": [{"title": "設計理念", "body": "..."}]}
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(500)
    P.evaluate("cur => { state.program = cleanProgram(cur); saveState(); render(); return true; }", CUR)
    P.evaluate("tab = 'me'; meView = 'plan'; render(); true"); P.wait_for_timeout(200)
    P.evaluate("n => { showPlanPreview(n); return true; }", NEW); P.wait_for_timeout(300)
    check(P.locator("[data-action=plan-import-notes]").count() == 1, "notes-only button shown")
    P.screenshot(path=OUT / "import_notes.png", full_page=False)
    P.click("[data-action=plan-import-notes]"); P.wait_for_timeout(300)
    ex = P.evaluate("Object.fromEntries(Object.entries(prog().exercises).map(([k, v]) => [k, v.note || '']))")
    print(ex)
    check(ex["inc-lat"] == "（1/2/0.5or2）/4\n（1/2/0.5、2）/4［半握倒水］", f"測→側 name match, both day notes kept {ex['inc-lat']!r}")
    check(ex["skull"] == "（1/1.5/0）/1［槓要超過坐墊］", "short note replaced by full one")
    check(ex["quad"] == "/坐墊最靠內", "分邊 vs 單邊 matched by day + position")
    check(ex["inc-press"] == "/2", "same note unchanged")
    check(ex["oh-ext"].startswith("我自己寫的：右手先\n（1/2/1）/9［速度慢"), "own note kept first")
    check(ex["leg-press"] == "" and P.evaluate("prog().id") == "pcur" and not P.evaluate("(state.archived || []).length"), "program not switched, nothing archived")
    check("更新了 4 個動作的備註" in P.inner_text("#toast"), P.inner_text("#toast"))
    # 從匯入畫面直接按「只補上動作備註」（貼 JSON，不用 AI）
    P.evaluate("cur => { state.program = cleanProgram(cur); saveState(); render(); return true; }", CUR)
    P.evaluate("openPlanImport(''); true"); P.wait_for_timeout(200)
    check(P.locator("[data-action=plan-import-notes-go]").is_visible(), "notes button on the import screen")
    P.screenshot(path=OUT / "import_notes_entry.png")
    import json as _j
    P.fill("#pi-text", _j.dumps(NEW, ensure_ascii=False))
    P.click("[data-action=plan-import-notes-go]"); P.wait_for_timeout(400)
    txt = P.inner_text("#modal")
    check("要補上的備註" in txt and "加上 4 個備註" in txt and "半握倒水" in txt and "（已經有了）" in txt, "notes preview lists them " + txt[:120])
    P.screenshot(path=OUT / "import_notes_preview.png")
    P.click("[data-action=plan-import-back]"); P.wait_for_timeout(200)
    check(P.locator("#pi-text").input_value().startswith("{"), "back keeps the text")
    P.click("[data-action=plan-import-notes-go]"); P.wait_for_timeout(400)
    P.click("[data-action=plan-import-notes]"); P.wait_for_timeout(300)
    ex2 = P.evaluate("Object.fromEntries(Object.entries(prog().exercises).map(([k, v]) => [k, v.note || '']))")
    check(ex2 == ex and P.evaluate("prog().id") == "pcur", "same result through the import screen")
    # 一般「整理課表」還是走原本的預覽
    P.evaluate("openPlanImport(''); true"); P.wait_for_timeout(200)
    P.fill("#pi-text", _j.dumps(NEW, ensure_ascii=False)); P.click("[data-action=plan-import-go]"); P.wait_for_timeout(400)
    check(P.locator("[data-action=plan-import-apply]").count() == 1, "整理課表 still shows the full preview")
    # 沒有對得上的備註：按鈕還在但不能按，說明原因
    P.evaluate("n => { const x = structuredClone(n); Object.values(x.exercises).forEach((e) => delete e.note); showPlanPreview(x); return true; }", NEW); P.wait_for_timeout(300)
    check(P.is_disabled("[data-action=plan-import-notes]") and "沒有讀到" in P.inner_text("#modal"), "no notes → button disabled with reason")
    P.evaluate("closeModal(); openPlanImport ? openPlanImport() : null; true")
    c.close()
print("errors", errors)
