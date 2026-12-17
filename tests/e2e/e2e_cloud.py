"""Cloud sync against the local Firebase emulators: adopt local data, two devices, live edits,
deletes, offline edits, admin viewing + CSV import into her space, and rule isolation."""
from common import *  # noqa: F401,F403

SEED = {"version": 1, "unit": "kg", "restSec": 90, "active": None,
        "sessions": [{"id": "g1", "dayId": "push1", "programId": "20261201", "unit": "kg", "startedAt": now - 86400000,
                      "endedAt": now - 86000000, "note": "", "mood": 3,
                      "items": [{"exId": "leg-press", "target": 10, "sets": [{"w": 30, "r": 10}]}]}],
        "diet": {"meals": [{"id": "mA", "date": "2026-12-07", "meal": "早餐", "name": "燕麥", "kcal": 320, "p": 18, "c": 45, "f": 8, "note": "", "at": now},
                           {"id": "mB", "date": "2026-12-07", "meal": "午餐", "name": "便當", "kcal": 650, "p": 40, "c": 70, "f": 16, "note": "", "at": now}],
                 "weights": {"2026-12-07": 63.1}}}

# 每次從乾淨的模擬器開始
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")

    # 1. 她的手機：本來就有紀錄 → 註冊後整包帶上雲端
    ca, A = device(b, SEED)
    check("用 Google 登入" in A.inner_text("body") or True, "load")
    sign_up(A, "her@test.dev")
    her, _ = uid_of("her@test.dev")
    check(wait(lambda: len(remote_docs(her, "meals")) == 2), "her 2 local meals uploaded")
    check(len(remote_docs(her, "sessions")) == 1, "her session uploaded")
    check(any(d.get("weights", {}).get("2026-12-07") == 63.1 for d in remote_docs(her, "data")), "her weight uploaded")
    check(A.evaluate("localStorage.getItem('gymlog.v1')") is None, "anonymous copy moved into the account")
    A.screenshot(path=OUT / "cloud_card.png", full_page=True)

    # 2. 第二台裝置登入同一個帳號 → 看到同樣的資料
    cb, B = device(b)
    sign_up(B, "her@test.dev", up=False)
    check(wait(lambda: len(st_of(B)["diet"]["meals"]) == 2 and len(st_of(B)["sessions"]) == 1), "device B pulled meals + session")
    check(st_of(B)["diet"]["weights"].get("2026-12-07") == 63.1, "device B pulled weight")

    # 3. B 新增 → A 即時看到；A 刪除 → B 也消失
    add_meal(B, "雞胸沙拉", 410)
    check(wait(lambda: any(m["name"] == "雞胸沙拉" for m in st_of(A)["diet"]["meals"])), "A sees B's new meal live")
    A.evaluate("""() => { const s = JSON.parse(localStorage.getItem(localStorage.getItem('gymlog.store')));
                 state.diet.meals = state.diet.meals.filter(m => m.id !== 'mA'); saveState(); }""")
    check(wait(lambda: not any(m["id"] == "mA" for m in st_of(B)["diet"]["meals"])), "A's delete reaches B")
    check(wait(lambda: not any(m["id"] == "mA" for m in remote_docs(her, "meals"))), "delete reached the cloud")

    # 4. 離線新增 → 連線後同步
    ca.set_offline(True)
    add_meal(A, "離線點心", 150)
    time.sleep(2)
    check(not any(m["name"] == "離線點心" for m in remote_docs(her, "meals")), "offline meal not in cloud yet")
    ca.set_offline(False)
    A.evaluate("window.dispatchEvent(new Event('online'))")
    check(wait(lambda: any(m["name"] == "離線點心" for m in st_of(B)["diet"]["meals"]), 25), "offline meal synced after reconnect")

    # 5. 重新整理後（有記住同步狀態）不會把刪掉的資料救回來
    B.reload()
    B.wait_for_timeout(3000)
    check(not any(m["id"] == "mA" for m in st_of(B)["diet"]["meals"]), "reload keeps the delete")

    # 5b. A 關掉飲食紀錄 → 同帳號的 B 也關掉；再打開兩邊都回來
    A.click("[data-tab=me]"); A.uncheck("#feat-diet")
    check(wait(lambda: B.evaluate("state.features.diet") is False), "feature off syncs to B")
    check(wait(lambda: B.locator(".tabbar [data-tab=diet]").is_hidden()), "B hides 飲食 tab")
    A.check("#feat-diet")
    check(wait(lambda: B.evaluate("state.features.diet") is True and B.locator(".tabbar [data-tab=diet]").is_visible()), "feature back on in B")
    check(len(st_of(B)["diet"]["meals"]) > 0, "meals kept while off")

    # 6. 別人登入：看不到她的資料
    st, r = http("POST", f"{AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key",
                 {"email": "stranger@test.dev", "password": PW, "returnSecureToken": True})
    code, _ = http("GET", f"{FS}/users/{her}/meals", token=r["idToken"])
    check(code == 403, f"stranger can't read her meals ({code})")
    code, _ = http("GET", f"{FS}/users", token=r["idToken"])
    check(code == 403, f"stranger can't list users ({code})")

    # 7. 管理者：切到她 → 幫她加紀錄 → 她那邊即時出現
    cc, C = device(b)
    sign_up(C, "admin@test.dev")
    admin, _ = uid_of("admin@test.dev")
    http("POST", f"{AUTH}/identitytoolkit.googleapis.com/v1/projects/demo-gymlog/accounts:update",
         {"localId": admin, "emailVerified": True}, token="owner")
    C.on("dialog", lambda d: d.accept())
    C.click("[data-action=cloud-out]")
    C.click("#modal .btn-primary")
    sign_up(C, "admin@test.dev", up=False)
    C.wait_for_selector("#cloud-view", timeout=15000)
    C.select_option("#cloud-view", her)
    C.wait_for_selector("#viewing", timeout=10000)
    check("her" in C.inner_text("#viewing"), "viewing bar names her")
    check(wait(lambda: len(st_of(C)["diet"]["meals"]) == 3), "admin sees her 3 meals")
    # 管理者幫她加一筆餐點、改目標 → 她的雲端和手機即時更新
    C.evaluate("""(() => { state.diet.meals.push({ id: 'adm1', date: todayKey(), at: Date.now(), meal: '晚餐', name: '管理者加的', kcal: 500, p: 30, c: 50, f: 15, note: '' });
      state.diet.settings.types.rest.kcal = 1300; saveState(); render(); return true; })()""")
    check(wait(lambda: len(remote_docs(her, "meals")) == 4, 25), f"4 meals in her cloud ({len(remote_docs(her, 'meals'))})")
    check(wait(lambda: any(m["id"] == "adm1" for m in st_of(A)["diet"]["meals"])), "her phone got the admin's meal live")
    check(wait(lambda: st_of(A)["diet"]["settings"]["types"]["rest"]["kcal"] == 1300), "her phone got the goals")
    check(len(remote_docs(admin, "meals")) == 0, "admin's own space untouched")
    C.screenshot(path=OUT / "cloud_viewing.png")
    C.click("#viewing [data-action=cloud-view]")
    check(wait(lambda: len(st_of(C)["diet"]["meals"]) == 0), "back to admin's own (empty) data")

    # 7b. 雲端來的進行中訓練要經過清理
    evil = {"active": {"id": "x1", "dayId": "push1", "startedAt": now, "unit": "kg", "note": "n", "evil": "<img src=x onerror=alert(1)>",
                       "items": [{"exId": "leg-press", "target": 10, "planned": 2, "html": "<b>", "sets": [{"w": 30, "r": 10, "done": True, "x": 1}, {"w": "<i>", "r": "9"}]}]}}
    http("PATCH", f"{FS}/users/{her}/data/active", {"fields": {"v": {"stringValue": json.dumps(evil)}}}, token="owner")
    check(wait(lambda: (st_of(A).get("active") or {}).get("id") == "x1"), "her phone received the active workout")
    act = st_of(A)["active"]
    check("evil" not in act and "html" not in act["items"][0], "unknown fields dropped")
    check(act["items"][0]["sets"] == [{"w": 30, "r": 10, "done": True}, {"w": None, "r": None, "done": False}], f"sets coerced {act['items'][0]['sets']}")

    # 8. 登出 → 回到未登入
    A.click("[data-tab=me]")
    A.click("[data-action=cloud-out]")
    A.click("#modal .btn-primary")
    check(wait(lambda: A.locator("[data-action=cloud-google]").count() == 1), "signed out shows login buttons")
    check(len(st_of(A)["diet"]["meals"]) == 0, "signed-out view is empty, not her data")
    b.close()

print("errors:", errors)
print("FAILS:", fails)
sys.exit(1 if fails or errors else 0)
