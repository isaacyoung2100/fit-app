"""後端休眠中：按鈕照樣出現、按下去等它醒來再送、等待時有提示；醒不來會講；一般情況不多問"""
import json, os, time
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
if os.path.exists("ai_mode.txt"): os.remove("ai_mode.txt")
AIURL = "localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8790');"
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    ca, A = device(b); ca.add_init_script(AIURL); sign_up(A, "her@test.dev"); A.reload(); A.wait_for_timeout(1500)
    check(A.evaluate("JSON.parse(localStorage.getItem('fitapp.aihealth')).ai") is True, "remembers health")
    S = {"asleep_until": 0, "health": 0, "est": []}
    def health(r):
        S["health"] += 1
        if time.time() < S["asleep_until"]: r.fulfill(status=503, content_type="text/html", body="<html>Service waking up</html>")
        else: r.continue_()
    ca.route("**/health", health)
    ca.on("request", lambda q: S["est"].append(time.time()) if q.url.endswith("/estimate") and q.method == "POST" else None)
    S["asleep_until"] = time.time() + 14
    t0 = time.time(); A.reload(); A.wait_for_timeout(1200)
    A.click("[data-tab=diet]"); A.click("[data-action=diet-add]"); A.locator("[data-photo-in]").nth(1).set_input_files(IMG)
    A.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']")
    check(A.locator(".ai-btn").count() == 1, "AI button shows while asleep")
    A.click(".ai-btn"); A.wait_for_timeout(4700)
    check("剛醒來" in A.locator("#toast").inner_text(), "says it is waking"); check("看照片中" in A.locator(".ai-btn").inner_text(), "still busy")
    check(not S["est"], "nothing sent while asleep")
    A.wait_for_function("document.querySelector('#mf-kcal').value !== '0'", timeout=40000)
    check(S["est"] and S["est"][0] >= S["asleep_until"], f"sent after wake ({S['est'][0]-t0:.1f}s)"); check(len(S["est"]) == 1, "sent once")
    n = S["health"]; A.click(".ai-btn"); A.wait_for_timeout(1500); check(S["health"] == n and len(S["est"]) == 2, "awake: no extra health check")
    # 醒著超過 10 分鐘沒用 → 再問一次
    A.evaluate("aiSeen = Date.now() - 11*60e3; true"); A.click(".ai-btn"); A.wait_for_timeout(1500); check(S["health"] == n + 1 and len(S["est"]) == 3, "asks again after 10 idle minutes")
    # 沒網路：馬上說，不會卡兩分鐘
    A.evaluate("aiSeen = 0; true"); ca.set_offline(True); A.click(".ai-btn"); A.wait_for_timeout(1500)
    check("沒有網路" in A.locator("#toast").inner_text(), "offline message right away"); check(not A.locator(".ai-btn").is_disabled(), "button back")
print("errors", errors if "errors" in globals() else "", "FAILS", fails if "fails" in globals() else FAILS)
