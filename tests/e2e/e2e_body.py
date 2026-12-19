"""身體組成：沒登入自己輸入；登入後 AI 讀報告；對不上要標紅；同步、合併、舊版升級；備份、清除、刪除"""
import json, os, re, collections
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
for f in ("ai_calls.log", "ai_mode.txt"):
    if os.path.exists(f): os.remove(f)
def mode(m): open("ai_mode.txt", "w").write(m)
AIURL = "localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8790');"
R = Path(__file__).resolve().parents[2]
names = collections.Counter(n for f in ("program", "diet", "body", "social", "app") for n in re.findall(r"^(?:(?:async )?function|const|let) (\w+)", (R / f"{f}.js").read_text(encoding="utf-8"), re.M))
check(not [n for n, c in names.items() if c > 1], f"no duplicate globals {[n for n, c in names.items() if c > 1]}")
def opn(P):
    P.click("[data-tab=data]"); P.click(".data-seg [data-v=body]"); P.wait_for_timeout(250)
def body(P): return st_of(P).get("body")
def scan(P):
    P.locator("[data-body-in]").nth(1).set_input_files(IMG)
def cloud_body(u):
    st, r = http("GET", f"{FS}/users/{u}/data?pageSize=100", token="owner")
    return {d["name"].split("/body-")[1]: json.loads(d["fields"]["v"]["stringValue"]) for d in r.get("documents", []) if "/body-" in d["name"]}
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    # 沒登入
    c, A = device(b); c.add_init_script(AIURL); opn(A)
    check("還沒有身體組成紀錄" in A.inner_text("#view"), "empty state")
    A.screenshot(path=OUT / "body_empty.png")
    check(A.locator("[data-body-in]").count() == 0 and "登入雲端同步後" in A.inner_text("#view"), "signed out: no photo picker, told to sign in")
    # 貼上自己的 AI 讀好的文字：不用登入、不用我們的 AI，直接認名稱和數字
    A.click("[data-action=body-paste]"); A.click("[data-action=body-parse]"); check("讀不到數字" in A.inner_text("#body-msg"), "empty paste: says nothing found")
    A.fill("#body-text", "這是你的報告（測量日期：2026年2月3日，身高 160 cm）\n- **體重**：57.3 kg（正常 45.0~60.8）\n- **骨骼肌重 (SMM)**：21.5 kg\n- 體脂肪重：16.3 kg\n- 體脂肪率：28.4%\n- 基礎代謝率：1,255 kcal\n- 目標體重：55 kg\n| 部位 | 肌肉量 | 脂肪量 |\n| 左手臂 | 2.10 kg | 1.0 kg |\nID：0912345678")
    A.click("[data-action=body-parse]"); A.wait_for_timeout(200)
    got = {k: A.input_value(f"[data-body={k}]") for k in ("kg", "smm", "fat", "pbf", "bmr", "mla", "fla")}
    check(got == {"kg": "57.3", "smm": "21.5", "fat": "16.3", "pbf": "28.4", "bmr": "1255", "mla": "2.1", "fla": "1"} and A.input_value("#body-date") == "2026-02-03", f"paste filled the form {got}")
    check("讀到 7 個數字" in A.inner_text("#body-msg") and A.locator("details.body-d[open]").count() == 2, "says how many it read; filled sections are open")
    check(not body(A) and "0912345678" not in json.dumps(st_of(A)), "nothing saved before confirm; pasted text not stored")
    A.click("[data-action=body-save]"); A.wait_for_timeout(300); check(body(A).get("2026-02-03", {}).get("mla") == 2.1, "pasted record saved")
    A.evaluate("state.body={}; delete diet().weights['2026-02-03']; saveState(); render(); true"); A.wait_for_timeout(200)
    A.click("[data-action=body-new]")
    A.click("[data-action=body-save]"); check("至少要有體重" in A.inner_text("#body-msg"), "weight required")
    A.fill("[data-body=kg]", "72"); A.fill("[data-body=smm]", "500"); A.click("[data-action=body-save]")
    check("不太對" in A.inner_text("#body-msg"), "range check")
    A.fill("[data-body=smm]", "32"); A.fill("[data-body=fat]", "14.4"); A.fill("[data-body=pbf]", "20"); A.fill("#body-date", "2026-01-10"); A.dispatch_event("#body-date", "change")
    check(A.inner_text("#body-issues") == "", "consistent values: no warning")
    A.click("[data-action=body-save]"); A.wait_for_timeout(300)
    check(body(A) == {"2026-01-10": {"kg": 72, "smm": 32, "fat": 14.4, "pbf": 20}}, f"saved {body(A)}")
    check(st_of(A)["diet"]["weights"].get("2026-01-10") == 72, "weight copied")
    check("再量一次" in A.inner_text("#view"), "single record note")
    # 登入 → 本機資料搬進帳號、上傳
    sign_up(A, "her@test.dev"); her, _ = uid_of("her@test.dev")
    check(wait(lambda: (cloud_body(her) or {}).get("2026-01-10")), "manual record uploaded")
    A.reload(); A.wait_for_timeout(1500)
    check(wait(lambda: A.evaluate("aiMine()") is True, 20), "AI access checked after reload (test page now uses local back end)")
    opn(A)
    mode("slow"); scan(A); A.wait_for_selector(".body-busy"); A.screenshot(path=OUT / "body_busy.png")
    A.wait_for_selector("[data-body=kg]", timeout=8000)
    check(A.input_value("[data-body=kg]") == "70" and A.input_value("#body-date") == "2026-03-05" and A.input_value("[data-body=mtr]") == "25.1", "AI filled the form")
    check("2026-03-05" not in body(A), "nothing saved before confirm")
    check(A.inner_text("#body-issues") == "" and A.locator(".body-f.bad").count() == 0, "good read: no warning")
    A.click(".body-img"); A.wait_for_timeout(150); A.screenshot(path=OUT / "body_form.png")
    A.click("[data-action=body-save]"); A.wait_for_timeout(300)
    r = body(A)["2026-03-05"]; check(r["smm"] == 32.5 and r["frl"] == 1.9 and len(r) == 23, f"saved {len(r)}")
    check("data:image" not in json.dumps(st_of(A)["body"]), "photo not stored")
    check(json.loads(open("ai_calls.log").read().splitlines()[-1])["jpeg"], "server got jpeg")
    t = A.inner_text("#view"); check("2026/03/05" in t and "▲ 0.5" in t and "▼ 2" in t, "delta vs previous")
    A.screenshot(path=OUT / "body_main.png", full_page=True)
    for k in ("kg", "fat", "pbf", "smm"): A.click(f"[data-action=body-metric][data-v={k}]"); check(A.locator("#chart .dot:not(#hover-dot)").count() == 2, "chart " + k)
    # 圖上面寫現在多少、跟第一次比；每個點有數字；其他數字和各部位點了可以換成看它的圖；所有紀錄四個數字並排
    check("跟第一次" in A.inner_text(".body-sum") and A.locator("#chart .pt-label").count() == 1, "chart has a summary and point labels")
    check(A.locator(".body-more [data-action=body-metric]").count() == 0, "numbers with only one record are not tappable")
    A.evaluate("Object.assign(state.body['2026-01-10'], {bmi: 23.5, mla: 3.1}); render(); true"); A.wait_for_timeout(200)
    A.click(".body-more [data-action=body-metric] >> nth=0"); A.wait_for_timeout(300)
    check(A.locator(".body-other-on").count() == 1 and A.locator("#chart .dot:not(#hover-dot)").count() == 2 and A.evaluate("BODY_MORE.some(f=>f[0]===bodyMetric)"), "tap another number: charts it")
    A.click(".body-seg-t [data-action=body-metric] >> nth=0"); A.wait_for_timeout(300); check(A.evaluate("bodyMetric") == "mla", "tap a body part: charts it")
    A.click("[data-action=body-metric][data-v=smm]"); A.wait_for_timeout(200)
    check(A.locator(".body-cmp-r").count() == 2 and A.locator(".body-cmp-r >> nth=0").locator("small.ov-up, small.ov-down, small.muted").count() >= 1 and A.evaluate("document.documentElement.scrollWidth<=innerWidth"), "all records: side by side with changes")
    check(A.evaluate("document.documentElement.scrollWidth <= innerWidth"), "no sideways scroll")
    # 讀錯
    mode("wrong"); scan(A); A.wait_for_selector("[data-body=kg]", timeout=8000)
    check(A.locator(".body-f[data-f=fat].bad").count() == 1 and "對不上" in A.inner_text("#body-issues"), "inconsistent: flagged")
    check("會取代它" in A.inner_text("#body-dup") and not A.is_checked("#body-weight"), "duplicate date warned, weight kept")
    A.screenshot(path=OUT / "body_wrong.png", full_page=True)
    A.fill("[data-body=fat]", "12.6"); check(A.inner_text("#body-issues") == "", "fixing clears the warning")
    A.click("[data-action=close-modal]")
    for m, w in (("quota", "次數用完"), ("boom", "沒讀出來"), ("notreport", "看不出是 InBody")):
        mode(m); scan(A); A.wait_for_selector("[data-body=kg]", timeout=8000)
        check(w in A.inner_text("#body-msg") and A.locator(".body-img").count() == 1, "error " + m); A.click("[data-action=close-modal]")
    # 讀到一半關掉
    mode("slow"); scan(A); A.wait_for_selector(".body-busy"); A.click("[data-action=close-modal]"); A.wait_for_timeout(2800)
    check(not A.evaluate("document.querySelector('#modal').open"), "closed while reading stays closed"); mode("ok")
    # 第二台
    c2, B = device(b); sign_up(B, "her@test.dev", up=False)
    check(wait(lambda: len(body(B) or {}) == 2), "second device pulled")
    # 兩台都離線新增 → 合併
    add = lambda P, d, kg: P.evaluate(f"(state.body = cleanBody({{...state.body, '{d}': {{kg: {kg}}}}}), saveState())")
    c2.set_offline(True); add(B, "2026-04-01", 69); add(A, "2026-04-02", 68)
    check(wait(lambda: "2026-04-02" in (cloud_body(her) or {})), "A pushed"); c2.set_offline(False)
    check(wait(lambda: len(cloud_body(her)) == 4 and len(body(A)) == 4 and len(body(B)) == 4, 30), f"merged {len(cloud_body(her))} {len(body(A))} {len(body(B))}")
    # 舊版升級：本機沒有 body，但同步紀錄裡有 → 不能蓋掉雲端
    B.goto("about:blank"); A.wait_for_timeout(300)
    old = """(() => { const k = Object.keys(localStorage).find(x => x.startsWith('gymlog.v1.u.')); const s = JSON.parse(localStorage[k]); BODY localStorage[k] = JSON.stringify(s); })()"""
    for label, js in (("null", "delete s.body;"), ("added offline", "s.body = {'2026-05-05': {kg: 67}};")):
        B.goto(URL); B.wait_for_timeout(1500)
        B.evaluate("window.cloud.changed = () => {}"); B.evaluate(old.replace("BODY", js))
        B.reload(); B.wait_for_timeout(3500)
        check(len(cloud_body(her)) >= 4 and len(body(B)) >= 4, f"upgrade ({label}): cloud {len(cloud_body(her))} local {len(body(B))}")
    # 好友看得到的資料沒有身體組成
    st, sh = http("GET", f"{FS}/shared/{her}", token="owner"); check("smm" not in json.dumps(sh) and "pbf" not in json.dumps(sh), f"not shared {st}")
    # 備份 → 清除 → 匯入
    A.wait_for_timeout(500); dump = A.evaluate("JSON.stringify({...state, active: null})"); n = len(body(A))
    opn(A); A.locator(".an-ex[data-action=body-edit]").last.click(); check(A.inner_text("#modal h2") == "修改紀錄", "edit opens")
    A.click("[data-action=body-del]"); A.click("[data-confirm='1']"); A.wait_for_timeout(400)
    check(len(body(A)) == n - 1 and "2026-01-10" not in body(A) and "2026-01-10" in st_of(A)["diet"]["weights"], "delete one")
    check(wait(lambda: "2026-01-10" not in cloud_body(her)), "delete synced")
    A.evaluate("state.sessions=[];state.diet.meals=[];state.diet.weights={};saveState();setTab('me')"); A.locator("[data-action=wipe]").click(); A.click("[data-confirm='1']"); A.wait_for_timeout(400)
    check(body(A) == {} and wait(lambda: cloud_body(her) == {}), "wipe clears body")
    A.evaluate("t => { importText(t); }", dump)
    for _ in range(6):
        A.wait_for_timeout(350)
        if A.locator("[data-confirm='1']").count() and A.evaluate("document.querySelector('#modal').open"): A.click("[data-confirm='1']")
    check(len(body(A)) == n, f"restored {len(body(A))}/{n}")
    for th in ("dark", "cute"):
        A.evaluate(f"setTheme('{th}')"); opn(A); A.wait_for_timeout(700); A.screenshot(path=OUT / f"body_{th}.png")
print("errors", errors, "FAILS", fails)
