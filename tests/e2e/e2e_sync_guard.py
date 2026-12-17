"""(1) A current client must not strip fields it doesn't know and push them back.
(2) An open tab reloads itself when a new build is deployed."""
import time, json, subprocess
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b)
    sign_up(A, "her@test.dev")
    her, tok = uid_of("her@test.dev")
    meal = {"id": "mFuture", "date": "2026-12-08", "meal": "午餐", "name": "未來欄位", "kcal": 500, "p": 1, "c": 2, "f": 3, "note": "", "at": int(time.time()*1000), "futureField": "keep me"}
    st, _ = http("PATCH", f"{FS}/users/{her}/meals/mFuture", {"fields": {"v": {"stringValue": json.dumps(meal, ensure_ascii=False)}}}, token="owner")
    check(wait(lambda: any(m["id"] == "mFuture" for m in st_of(A)["diet"]["meals"])), "client got meal with unknown field")
    A.evaluate("saveState()")  # 觸發上傳
    time.sleep(4)
    cloud = [m for m in remote_docs(her, "meals") if m["id"] == "mFuture"][0]
    check(cloud.get("futureField") == "keep me", "unknown field not overwritten in cloud")

    # 自動更新
    page = b.new_page()
    page.add_init_script("localStorage.setItem('fitapp.welcome','off')")
    page.goto("http://127.0.0.1:8033/"); page.wait_for_timeout(800)
    b0 = page.evaluate("BUILD")
    page.evaluate("window.__marker = 1")
    time.sleep(1.1)
    subprocess.run(["python", str(ROOT / "build.py")], check=True, capture_output=True)
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_timeout(2500)
    check(page.evaluate("typeof window.__marker") == "undefined" and page.evaluate("BUILD") != b0, f"tab reloaded to new build ({b0} -> {page.evaluate('BUILD')})")
    # 開著視窗時不重整
    page.click("[data-tab=diet]"); page.click("[data-action=diet-add]")
    page.evaluate("window.__marker = 2"); time.sleep(1.1)
    subprocess.run(["python", str(ROOT / "build.py")], check=True, capture_output=True)
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); page.wait_for_timeout(2000)
    check(page.evaluate("window.__marker") == 2, "no reload while a form is open")
    b.close()
print("errors:", errors, "FAILS:", fails)
