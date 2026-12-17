"""AI 估算：App → 本機後端（ai/app.py，Gemini 換成假的）"""
import json, os
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
for f in ("ai_calls.log", "ai_mode.txt"):
    if os.path.exists(f): os.remove(f)
AIURL = "localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8790');"
def calls(): return [json.loads(l) for l in open("ai_calls.log", encoding="utf-8")] if os.path.exists("ai_calls.log") else []
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    # 沒登入：沒有按鈕
    c0 = b.new_context(viewport={"width": 390, "height": 844}); c0.add_init_script(EMU); c0.add_init_script(AIURL)
    P = c0.new_page(); P.goto(URL); P.wait_for_timeout(800)
    P.click("[data-tab=diet]"); P.click("[data-action=diet-add]")
    P.locator("[data-photo-in]").nth(1).set_input_files(IMG)
    P.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']")
    check(P.locator(".ai-btn").count() == 0, "no AI button when signed out")
    c0.close()
    # 後端沒開：沒有按鈕
    c1 = b.new_context(viewport={"width": 390, "height": 844}); c1.add_init_script(EMU)
    c1.add_init_script("localStorage.setItem('fitapp.aiurl', 'http://127.0.0.1:8799');")
    Q = c1.new_page(); Q.goto(URL)
    sign_up(Q, "x@test.dev")
    Q.click("[data-tab=diet]"); Q.click("[data-action=diet-add]")
    Q.locator("[data-photo-in]").nth(1).set_input_files(IMG)
    Q.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']")
    check(Q.locator(".ai-btn").count() == 0, "no AI button when backend is down")
    c1.close()
    # 不在名單上的帳號：後端拒絕
    c2 = b.new_context(viewport={"width": 390, "height": 844}); c2.add_init_script(EMU); c2.add_init_script(AIURL)
    S = c2.new_page(); S.goto(URL)
    sign_up(S, "stranger@test.dev"); S.reload(); S.wait_for_timeout(1500)
    S.click("[data-tab=diet]"); S.click("[data-action=diet-add]")
    S.locator("[data-photo-in]").nth(1).set_input_files(IMG)
    S.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']")
    S.wait_for_timeout(3000)
    check(S.locator(".ai-btn").count() == 0, "stranger account sees no AI button")
    c2.close()
    # 登入 + 後端有開
    ca, A = device(b)
    ca.add_init_script(AIURL)
    sign_up(A, "her@test.dev")
    A.reload(); A.wait_for_timeout(1500)
    A.click("[data-tab=me]")
    check(A.locator("#ai-key").count() == 0, "no key setting for users")
    A.click("[data-tab=diet]"); A.click("[data-action=diet-add]")
    check(A.locator(".ai-btn").count() == 0, "no AI button before photo")
    A.locator("[data-photo-in]").nth(1).set_input_files(IMG)
    A.wait_for_selector("#mf-photo-box img.mf-photo[src^='data:image/jpeg']")
    check(A.locator(".ai-btn").count() == 1, "AI button after photo")
    A.click(".ai-btn")
    A.wait_for_function("document.querySelector('#mf-kcal').value !== '0'", timeout=10000)
    vals = A.evaluate("['name','kcal','p','c','f','s','note'].map(k => document.querySelector('#mf-'+k).value)")
    check(vals[:6] == ["總匯三明治", "512", "22.5", "48", "25", "5"], "fields filled: " + str(vals))
    check(vals[6].startswith("AI：") and "吐司 3 片 240" in vals[6] and "火腿蛋 272" in vals[6], "note lists each item")
    cl = calls()[-1]
    check(cl["jpeg"] and cl["n"] > 10000 and cl["hint"] == "", "backend got the jpeg")
    A.screenshot(path=OUT / "ai_filled.png")
    # 名字已填：不覆蓋、當提示傳過去
    A.fill("#mf-name", "我的早餐")
    A.click(".ai-btn"); A.wait_for_timeout(1000)
    check(A.locator("#mf-name").input_value() == "我的早餐", "keeps typed name")
    check(calls()[-1]["hint"] == "我的早餐", "name sent as hint")
    # 額度用完
    open("ai_mode.txt", "w").write("quota")
    A.click(".ai-btn"); A.wait_for_timeout(1000)
    check("次數用完" in A.locator("#toast").inner_text(), "quota message")
    # 處理中的樣子
    open("ai_mode.txt", "w").write("slow")
    A.click(".ai-btn"); A.wait_for_timeout(400)
    check("看照片中" in A.locator(".ai-btn").inner_text() and A.locator(".ai-btn").is_disabled(), "busy state")
    A.wait_for_timeout(2500)
    check(A.locator(".ai-btn").inner_text().strip() == "✨ AI 估算", "button restored")
    open("ai_mode.txt", "w").write("ok")
    A.click("[data-action=diet-save]"); A.wait_for_selector("#modal .share-preview", timeout=15000)
    st = A.evaluate("state.diet.meals[0]")
    check(st["kcal"] == 512 and st["name"] == "我的早餐" and st.get("s") == 5, "saved with AI numbers and sugar")
    A.click("[data-action=close-modal]") if A.locator("#modal[open]").count() else None
    A.evaluate("closeModal && closeModal(); render(); true"); A.wait_for_timeout(300)
    check("其中糖 5g" in A.inner_text("#view"), "day shows sugar")
    # 憑證被改：後端擋下
    r = A.evaluate("""fetch('http://127.0.0.1:8790/estimate', {method:'POST', headers:{'content-type':'application/json', authorization:'Bearer nope'}, body: JSON.stringify({image:'/9j/'})}).then(r => r.status)""")
    check(r == 401, "backend rejects bad token")
    b.close()
print("errors:", errors, "FAILS:", fails)
