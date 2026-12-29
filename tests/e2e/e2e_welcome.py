"""介紹頁和新手引導：新訪客、舊使用者、登出的人、登入新帳號 / 舊帳號、中途重開、安全下限"""
import json, re, collections
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
EMU_RAW = EMU.replace("localStorage.setItem('fitapp.welcome','off');", "")
assert "fitapp.welcome" not in EMU_RAW
R = Path(__file__).resolve().parents[2]
names = collections.Counter(n for f in ("i18n", "program", "diet", "body", "social", "app", "welcome") for n in re.findall(r"^(?:(?:async )?function|const|let) (\w+)", (R / f"{f}.js").read_text(encoding="utf-8"), re.M))
check(not [n for n, c in names.items() if c > 1], f"no duplicate globals {[n for n, c in names.items() if c > 1]}")
def fresh(b, w=390, h=844, url=URL, init=""):
    c = b.new_context(viewport={"width": w, "height": h}); c.add_init_script(EMU_RAW + init)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(url); P.wait_for_timeout(1200); return c, P
vis = lambda P, s: P.locator(s).first.is_visible()
def pick(P, k, v):
    if k == "days" and v != "own": P.click(f"[data-action=su-set][data-k=days][data-v='{v}']"); P.click("[data-action=su-next]"); return  # 天數和程度在同一頁，按「下一步」
    P.click(f"[data-action=su-pick][data-k={k}][data-v='{v}']")
def nums(P, sex, age, cm, kg):
    P.click(f"[data-action=su-sex][data-v={sex}]"); P.fill("#su-age", str(age)); P.fill("#su-cm", str(cm)); P.fill("#su-kg", str(kg)); P.click("[data-action=su-calc]")
def login(P, email, up):
    P.click("#modal [data-action=cloud-email]"); P.fill("#ce-email", email); P.fill("#ce-pass", "test-pass-123"); P.click(f"[data-action=cloud-email-{'up' if up else 'in'}]")
S = lambda P: P.evaluate("JSON.parse(JSON.stringify(state))")
def cloud_doc(u, d):
    st, r = http("GET", f"{FS}/users/{u}/data/{d}", token="owner"); return json.loads(r["fields"]["v"]["stringValue"]) if st == 200 else None
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    # 新訪客
    c, A = fresh(b)
    check(vis(A, "#welcome h1") and not vis(A, ".tabbar") and not vis(A, "#view"), "new visitor sees landing only")
    check(A.evaluate("document.documentElement.scrollWidth <= innerWidth"), "no sideways scroll")
    A.evaluate("document.querySelectorAll('#welcome img').forEach(i => i.loading='eager')"); A.wait_for_timeout(700)
    check(A.evaluate("[...document.querySelectorAll('#welcome img')].every(i => i.complete && i.naturalWidth > 0)"), "images load")
    A.screenshot(path=OUT / "wl_mobile.png", full_page=True)
    A.reload(); A.wait_for_timeout(800); check(vis(A, "#welcome h1"), "still landing after reload without starting")
    A.locator("[data-action=wl-start]").first.click(); check(vis(A, "#setup h2") and not vis(A, "#welcome"), "start → setup"); A.screenshot(path=OUT / "su_days.png")
    A.reload(); A.wait_for_timeout(800); check(vis(A, "#setup h2"), "reload mid-setup continues")
    pick(A, "days", "3"); pick(A, "diet", "1"); pick(A, "goal", "cut"); A.click("[data-action=su-calc]"); check("性別" in A.inner_text("#su-msg"), "sex asked")
    nums(A, "f", 9, 160, 55); check("13 歲" in A.inner_text("#su-msg"), "under 13 refused")
    nums(A, "f", 30, 16, 55); check("身高" in A.inner_text("#su-msg"), "height checked"); A.screenshot(path=OUT / "su_body.png")
    nums(A, "f", 30, 165, 60); t = A.inner_text("#setup"); check("全身 3 日" in t and "腿 ＋ 胸 ＋ 背" in t and "kcal" in t, "summary"); A.screenshot(path=OUT / "su_done.png")
    A.click("[data-action=su-back]"); check(A.input_value("#su-cm") == "165", "back keeps numbers"); A.click("[data-action=su-calc]")
    A.click("[data-action=su-finish]"); A.wait_for_timeout(400); s = S(A)
    check(s["program"]["id"] == "fit-full-3" and len(s["program"]["days"]) == 3 and s["features"]["diet"], "program applied")
    check(vis(A, ".tabbar") and "全身 A" in A.inner_text("#view"), "lands on training"); ty = s["diet"]["settings"]["types"]; print({k: (v["tdee"], v["kcal"], v["p"], v["c"], v["f"]) for k, v in ty.items()})
    check(list(s["diet"]["weights"].values()) == [60], "weight saved"); A.screenshot(path=OUT / "su_after.png")
    A.reload(); A.wait_for_timeout(800); check(not vis(A, "#welcome") and not vis(A, "#setup") and vis(A, ".tabbar"), "second visit: straight to app")
    A.click("[data-tab=me]"); A.click("a[href='#welcome']"); A.wait_for_timeout(300); check(vis(A, "#welcome h1") and A.locator("[data-action=wl-start]").first.inner_text() == "打開 App", "peek from 我的")
    A.locator("[data-action=wl-start]").first.click(); check(vis(A, ".tabbar") and not vis(A, "#setup") and S(A)["program"] == s["program"], "peek back, nothing changed")
    # 所有組合的目標都合理
    bad = A.evaluate("""(() => { const bad = []; for (const sex of ['f','m','x']) for (const age of [13,17,18,40,100]) for (const cm of [120,150,175,230]) for (const kg of [30,50,80,250]) for (const goal of ['cut','bulk','keep']) {
      const g = setupGoals({sex,age,cm,kg,goal}); const lo = sex==='m'?1500:sex==='f'?1200:1350; for (const t of Object.values(g.settings.types)) { if (t.kcal < lo || !(t.c >= 0) || !(t.tdee > 0) || (goal==='cut' && age<18 && !g.held)) bad.push([sex,age,cm,kg,goal,t]); } }
      return bad.slice(0,5); })()"""); check(not bad, f"goal sanity {bad}")
    for d in "234": check(A.evaluate(f"(() => {{ const q = presetProgram('{d}'); return q.days.length === {d} && q.days.every(x => x.items.length >= 3) }})()"), f"preset {d}")
    # 未成年減脂 → 維持；不記飲食
    c2, B = fresh(b); B.locator("[data-action=wl-start]").first.click(); pick(B, "days", "2"); pick(B, "diet", "1"); pick(B, "goal", "cut"); nums(B, "m", 16, 170, 70)
    check("不建議刻意少吃" in B.inner_text("#setup"), "minor: no deficit"); B.click("[data-action=su-back]"); B.click("[data-action=su-back]"); B.click("[data-action=su-back]"); pick(B, "diet", "0"); check("kcal" not in B.inner_text("#setup"), "diet off summary")
    B.click("[data-action=su-finish]"); B.wait_for_timeout(300); s = S(B); check(not s["features"]["diet"] and not s["diet"]["weights"] and not vis(B, ".tabbar [data-tab=diet]"), "diet off applied")
    B.click("[data-tab=me]"); B.locator("#feat-diet").evaluate("e => e.click()"); B.wait_for_timeout(300); check("目標" in B.inner_text("#setup"), "turning diet on asks goals")
    pick(B, "goal", "keep"); nums(B, "x", 40, 170, 70); B.click("[data-action=su-finish]"); B.wait_for_timeout(300); s2 = S(B)
    check(s2["features"]["diet"] and s2["program"]["id"] == "fit-full-2" and s2["diet"]["settings"]["types"]["rest"]["tdee"] != 1700, "diet-only setup keeps program")
    # 略過、自己的課表
    c3, C = fresh(b); C.locator("[data-action=wl-start]").first.click(); C.click("[data-action=su-skip]"); C.wait_for_timeout(300); s = S(C); check(s["program"]["id"] == "fit-full-3" and not s["features"]["diet"], "skip")
    c4, D4 = fresh(b); D4.locator("[data-action=wl-start]").first.click(); pick(D4, "days", "own"); pick(D4, "diet", "0"); D4.click("[data-action=su-finish]"); D4.wait_for_timeout(300); check(D4.evaluate("document.querySelector('#modal').open") and "匯入" in D4.inner_text("#modal"), "own program opens import")
    # 舊使用者（沒登入、有紀錄 / 登出過）
    for k, v in (("gymlog.v1", json.dumps(S(A))), ("gymlog.sync.abc", "{}")):
        cx, X = fresh(b, init=f"localStorage.setItem({json.dumps(k)}, {json.dumps(v)});"); check(not vis(X, "#welcome") and vis(X, ".tabbar") and not vis(X, "#setup"), "existing user skips landing: " + k)
    # 網路慢：雲端同步還沒載完就按登入 → 先顯示載入中，載好自動換成登入按鈕
    cs = b.new_context(viewport={"width": 390, "height": 844}); cs.add_init_script(EMU_RAW)
    cs.route("**/cloud.js*", lambda r: (time.sleep(3), r.continue_()))
    SL = cs.new_page(); SL.goto(URL, wait_until="commit"); SL.wait_for_selector(".wl-nav [data-action=wl-login]")
    SL.click(".wl-nav [data-action=wl-login]")
    check("載入中" in SL.inner_text("#modal"), "slow network: login shows loading")
    check(wait(lambda: SL.locator("#modal [data-action=cloud-email]").count() > 0, 15), "slow network: login buttons appear by themselves")
    cs.close()
    # 從介紹頁註冊新帳號 → 引導 → 上傳
    c5, N = fresh(b); N.click(".wl-nav [data-action=wl-login]"); N.wait_for_selector("#modal [data-action=cloud-email]"); login(N, "new@test.dev", True)
    N.wait_for_selector("[data-action=su-next]", timeout=15000); check(not N.evaluate("document.querySelector('#modal').open"), "new account → setup"); pick(N, "days", "4"); pick(N, "diet", "0"); N.click("[data-action=su-finish]")
    nu, _ = uid_of("new@test.dev"); check(wait(lambda: (cloud_doc(nu, "main") or {}).get("program", {}).get("id") == "fit-ul-4"), "new account: program synced")
    N.reload(); N.wait_for_timeout(2500); check(vis(N, ".tabbar") and not vis(N, "#setup"), "signed-in reload: app")
    N.evaluate("state.program.title='我改過的'; state.features.diet=true; state.diet.settings.types.rest.kcal=1777; saveState()"); check(wait(lambda: cloud_doc(nu, "main")["program"]["title"] == "我改過的" and cloud_doc(nu, "diet")["settings"]["types"]["rest"]["kcal"] == 1777), "edited")
    # 舊帳號在新手機：直接登入
    c6, M = fresh(b); M.click(".wl-nav [data-action=wl-login]"); M.wait_for_selector("#modal [data-action=cloud-email]"); login(M, "new@test.dev", False)
    M.wait_for_timeout(3500); check(vis(M, ".tabbar") and not vis(M, "#setup") and S(M)["program"]["title"] == "我改過的", "returning user: no questions")
    # 舊帳號在新手機：先做完引導才登入 → 用帳號原本的課表和目標，不能蓋掉
    c7, O = fresh(b); O.locator("[data-action=wl-start]").first.click(); pick(O, "days", "2"); pick(O, "diet", "1"); pick(O, "goal", "bulk"); nums(O, "m", 30, 180, 80); O.click("[data-action=su-finish]"); O.wait_for_timeout(300)
    O.click("[data-tab=me]"); O.click("#cloud-card [data-action=cloud-email]"); O.fill("#ce-email", "new@test.dev"); O.fill("#ce-pass", "test-pass-123"); O.click("[data-action=cloud-email-in]"); O.wait_for_timeout(4500)
    s = S(O); check(s["program"]["title"] == "我改過的" and s["diet"]["settings"]["types"]["rest"]["kcal"] == 1777, "setup then login: account data kept here")
    check(cloud_doc(nu, "main")["program"]["title"] == "我改過的" and cloud_doc(nu, "diet")["settings"]["types"]["rest"]["kcal"] == 1777, "…and in the cloud"); check(list(s["diet"]["weights"].values()) == [80], "weight merged")
    # 先引導才註冊新帳號：帶上去、不再問
    c8, Q = fresh(b); Q.locator("[data-action=wl-start]").first.click(); pick(Q, "days", "2"); pick(Q, "diet", "0"); Q.click("[data-action=su-finish]"); Q.wait_for_timeout(300)
    Q.click("[data-tab=me]"); Q.click("#cloud-card [data-action=cloud-email]"); Q.fill("#ce-email", "q@test.dev"); Q.fill("#ce-pass", "test-pass-123"); Q.click("[data-action=cloud-email-up]"); Q.wait_for_timeout(4000); qu, _ = uid_of("q@test.dev")
    check(not vis(Q, "#setup") and cloud_doc(qu, "main")["program"]["id"] == "fit-full-2", "setup then sign-up: kept, not asked again")
    # 同一支手機換另一個新帳號：要再問
    Q.click("[data-tab=me]"); Q.click("[data-action=cloud-out]"); Q.click("[data-confirm='1']"); Q.wait_for_timeout(1000); check(not vis(Q, "#welcome"), "sign-out: no landing")
    Q.click("#cloud-card [data-action=cloud-email]"); Q.fill("#ce-email", "r@test.dev"); Q.fill("#ce-pass", "test-pass-123"); Q.click("[data-action=cloud-email-up]"); Q.wait_for_timeout(4000); check(vis(Q, "[data-action=su-next]"), "another new account on same phone is asked")
    # 邀請連結
    c9, I = fresh(b, url=URL.rstrip("/") + "/?add=ABCD2345"); check(vis(I, "#wl-invite"), "invite banner"); I.locator("[data-action=wl-start]").first.click(); I.click("[data-action=su-skip]"); I.wait_for_timeout(300); check(I.inner_text("#title") == "好友", "invite → friends page")
    # 雲端連不上
    c10, K = fresh(b, 1280, 800); K.evaluate("document.querySelectorAll('#welcome img').forEach(i => i.loading='eager')"); K.wait_for_timeout(600); K.screenshot(path=OUT / "wl_desktop.png", full_page=True); check(K.evaluate("document.documentElement.scrollWidth <= innerWidth"), "desktop width ok")
print("errors", errors, "FAILS", fails)
