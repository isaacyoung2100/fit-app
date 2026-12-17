"""存滿各種資料後重新打開，App 要起得來、資料都在"""
from common import *  # noqa: F401,F403
SEED = open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome"); c = b.new_context(viewport={"width": 390, "height": 844}); P = c.new_page()
    P.on("pageerror", lambda e: errors.append(str(e)))
    P.goto(URL); P.evaluate("localStorage.clear()"); P.reload(); P.wait_for_timeout(300)
    P.evaluate(SEED)
    P.evaluate("""(() => { state.activities.push({ id: 'a3', type: 'other', name: '攀岩', date: ymd(Date.now()), min: 60, level: 2, at: 3 });
      archiveProgram(); state.diet.weights[ymd(Date.now())] = 60; state.diet.meals.push(...cleanDiet({ meals: [{ id: 'm1', date: ymd(Date.now()), meal: '早餐', name: '蛋', kcal: 100, p: 1, c: 1, f: 1, at: Date.now() }] }).meals);
      saveState(); startSession(prog().days[0].id); saveState(); return true; })()""")
    before = P.evaluate("[state.sessions.length, state.activities.length, state.archived.length, state.diet.meals.length, !!state.active]")
    P.reload(); P.wait_for_timeout(800)
    after = P.evaluate("typeof state === 'undefined' ? null : [state.sessions.length, state.activities.length, state.archived.length, state.diet.meals.length, !!state.active]")
    check(after == before, f"boot with everything saved {before} → {after}")
    for h in ("diet", "train", "data", "me"):
        P.goto(URL + "#" + h); P.reload(); P.wait_for_timeout(300); check(len(P.inner_text("#view")) > 20, f"opens on #{h}")
print("errors", errors, "FAILS", fails)
