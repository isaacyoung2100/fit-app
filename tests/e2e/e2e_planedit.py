"""課表：匯出（文字、檔案都能讀回來）、編輯頁一行一個動作點開才改、再點一次「我的」回到我的、訓練時不再有加重提示"""
from common import *  # noqa: F401,F403
import json
ORI = URL.split("/", 3)[0] + "//" + URL.split("/", 3)[2]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    # 不帶「全部展開」的旗標：看到的就是使用者平常看到的
    c = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-TW", accept_downloads=True); c.grant_permissions(["clipboard-read", "clipboard-write"], origin=ORI)
    SEE = "try{sessionStorage.removeItem('fitapp.meopen')}catch(e){}"  # 測試預設會把收合的全打開，這裡要看收起來的樣子
    c.add_init_script(EMU + SEE)
    P = c.new_page(); P.on("pageerror", lambda e: errors.append(str(e))); P.goto(URL); P.wait_for_function("typeof prog==='function' && document.querySelector('#view').children.length>0")
    P.evaluate("(()=>{const p=prog(),d=p.days[0];p.exercises[d.items[0][0]].note='座椅 3 格';d.items[1][3]={drop:[{r:8}]};d.items[2][3]={ss:true};p.exercises[d.items[1][0]].w=32.5;saveState();render()})()")
    # 1 我的 → 課表 → 返回鍵；再點一次「我的」也回到我的
    P.click("[data-tab=me]"); P.click("[data-action=me-view][data-v=plan]"); P.wait_for_selector(".plan-head")
    bk = P.locator(".back-link"); check(bk.count() == 1 and bk.inner_text().strip() == "我的" and bk.locator("svg").count() == 1 and "‹" not in bk.inner_text(), "back button is a pill with an icon: " + bk.inner_text())
    P.click("[data-tab=me]"); check(P.locator(".plan-head").count() == 0 and P.locator("[data-action=me-view][data-v=plan]").count() == 1, "tapping Me again goes back to Me")
    P.click("[data-action=me-view][data-v=plan]"); P.click(".back-link"); check(P.locator(".plan-head").count() == 0, "back button works")
    P.click("[data-action=me-view][data-v=plan]"); P.click("[data-action=plan-edit]"); P.wait_for_selector(".pe-top"); P.click("[data-tab=me]")
    check(P.locator(".pe-top").count() == 0 and P.locator("[data-action=me-view][data-v=plan]").count() == 1, "tapping Me while editing also goes back to Me")
    # 2 匯出：文字
    P.click("[data-action=me-view][data-v=plan]"); P.click("[data-action=plan-export]"); P.wait_for_selector("#px-text")
    t = P.input_value("#px-text"); n0 = P.evaluate("exById(prog().days[0].items[0][0]).name"); d0 = P.evaluate("prog().days[0].name")
    check(t.startswith(P.evaluate("prog().title")) and f"【{d0}】" in t and f"{n0} 3x10（座椅 3 格）" in t and "32.5kg（遞減 8 下）" in t and "\nA1 " in t and "\nA2 " in t, "text has days, weights, notes, drop set, superset:\n" + t[:260])
    P.click("[data-action=plan-export-copy]"); check(wait(lambda: P.evaluate("navigator.clipboard.readText()").replace("\r\n", "\n") == t) and "複製好了" in P.inner_text("#toast"), "copy puts the text on the clipboard")
    same = "JSON.stringify(X.days.map(d=>[d.name,d.focus,d.items.map(i=>[X.exercises[i[0]].name,i[1],i[2],i[3]||null])]))"
    a = P.evaluate("(()=>{const X=prog();return " + same + "})()")
    r = P.evaluate("(t)=>{const X=programFromText(t).program;return " + same + "}", t); check(r == a, "the text reads back to the same days, exercises, sets, drop set, superset\n" + a + "\n" + r)
    w = P.evaluate("(t)=>{const X=programFromText(t).program;return Object.values(X.exercises).filter(e=>e.w).map(e=>e.name+e.w+e.unit)}", t); check(len(w) == 1 and w[0].endswith("32.5kg"), f"weight comes back {w}")
    # 匯出：檔案
    with P.expect_download() as dl: P.click("[data-action=plan-export-file]")
    f = dl.value; path = OUT / "program.json"; f.save_as(path); j = json.loads(path.read_text(encoding="utf-8"))
    check(f.suggested_filename.startswith("課表_") and f.suggested_filename.endswith(".json") and j["kind"] == "program" and "sessions" not in j and "sessions" not in j["program"], "file is the program only: " + f.suggested_filename)
    r = P.evaluate("(t)=>{const X=programFromJson(t);return X&&" + same + "}", path.read_text(encoding="utf-8")); check(r == a, "the file reads back the same")
    P.screenshot(path=OUT / "export.png"); P.evaluate("closeModal()")
    # 貼回匯入：不需要 AI
    P.click("[data-action=plan-import]"); P.fill("#pi-text", t); P.click("[data-action=plan-import-go]"); P.wait_for_selector("[data-action=plan-import-apply]")
    check("沒有用 AI" in P.inner_text("#modal"), "pasting the exported text needs no AI"); P.evaluate("closeModal()")
    # 3 編輯：平常一行一個，點開才看到可以改的
    P.click("[data-action=plan-edit]"); P.wait_for_selector(".pe-day")
    n = P.evaluate("prog().days.reduce((n,d)=>n+d.items.length,0)")
    check(P.locator(".pe-row").count() == n and P.locator(".edit-ex").count() == 0 and P.locator("[data-pe=day-name]").count() == 0 and P.locator(".color-dot").count() == 0, f"collapsed: {n} one-line rows, no controls")
    r0 = P.locator(".pe-row").first.inner_text(); check(n0 in r0 and "3 組 × 10" in r0 and "有備註" in r0, "row shows name, sets × reps: " + r0.replace("\n", " "))
    check("遞減組" in P.locator(".pe-row").nth(1).inner_text() and "32.5 kg" in P.locator(".pe-row").nth(1).inner_text() and "超級組" in P.locator(".pe-row").nth(2).inner_text() and "超級組" in P.locator(".pe-row").nth(3).inner_text(), "row tags: drop set, weight, superset")
    P.screenshot(path=OUT / "edit_closed.png")
    P.locator(".pe-row").first.click(); check(P.locator(".edit-ex").count() == 1 and P.locator(".pe-row").count() == n - 1, "tap opens one")
    P.click("[data-action=item-step][data-d='0'][data-i='0'][data-k='1'][data-v='1']"); check(P.evaluate("prog().days[0].items[0][1]") == 4 and P.locator(".edit-ex").count() == 1, "stepper works and it stays open")
    P.locator(".pe-row").nth(1).click(); check(P.locator(".edit-ex").count() == 1 and P.locator(".pe-row").count() == n - 1 and "4 組 × 10" in P.locator(".pe-row").first.inner_text(), "opening another closes the first")
    P.click(".pe-close"); check(P.locator(".edit-ex").count() == 0, "close")
    P.locator(".pe-row").nth(1).click(); P.click("[data-action=item-move][data-v='-1']:not([disabled])"); check(P.locator(".edit-ex").count() == 1 and P.evaluate("document.querySelector('.pe-list').firstElementChild.classList.contains('edit-ex')"), "moved up and still open")
    P.screenshot(path=OUT / "edit_open.png"); P.click(".pe-close")
    # 加動作：新的直接展開
    P.click("[data-action=item-add][data-d='0']"); P.locator("#modal [data-action=item-pick]").first.click()
    check(P.locator(".edit-ex").count() == 1 and P.evaluate("prog().days[0].items.length") == 5 and P.evaluate("document.querySelector('.pe-day .pe-list').lastElementChild.classList.contains('edit-ex')"), "a new exercise opens right away")
    P.click(".edit-ex [data-action=item-del]"); P.click("[data-confirm='1']"); check(wait(lambda: P.locator(".edit-ex").count() == 0) and P.evaluate("prog().days[0].items.length") == 4 and P.locator(".edit-ex").count() == 0, "remove")
    # 一天的設定
    P.locator("[data-action=pe-day]").first.click(); check(P.locator("[data-pe=day-name]").count() == 1 and P.locator(".pe-day-panel .color-dot").count() >= 4, "day settings open")
    P.fill("[data-pe=day-name]", "腿日"); check(P.locator(".pe-day-name").first.inner_text() == "腿日" and P.evaluate("prog().days[0].name") == "腿日", "renaming updates the header as you type")
    P.screenshot(path=OUT / "edit_day.png")
    P.locator("[data-action=pe-day]").first.click(); check(P.locator("[data-pe=day-name]").count() == 0, "day settings close")
    P.click("[data-action=day-add]"); check(P.locator("[data-pe=day-name]").count() == 1 and P.locator(".pe-day").count() == P.evaluate("prog().days.length"), "a new day opens its settings")
    P.locator("[data-action=plan-done]").first.click(); check("課表已儲存" in P.inner_text("#toast") and P.locator(".plan-head").count() == 1, "done")
    # 4 訓練時：沒有加重／維持的提示
    P.evaluate("""(() => { const p = prog(), d = p.days[0]; state.sessions = [{ id: 's1', dayId: d.id, dayName: d.name, programId: p.id, unit: 'kg', startedAt: Date.now() - 3 * 864e5, endedAt: Date.now() - 3 * 864e5 + 1e6, note: '', mood: null,
      items: d.items.map(([id, n, r]) => ({ exId: id, target: r, sets: Array.from({ length: n }, () => ({ w: 20, r })) })) }]; saveState(); startSession(d.id); tab = 'train'; render(); })()"""); P.wait_for_selector(".ex-body")
    t = P.inner_text("#view"); check("上次" in t and "全組達標" not in t and "試著加重" not in t and "先維持重量" not in t and P.locator(".hint").count() == 0, "training card shows last time, no add-weight hint")
    P.screenshot(path=OUT / "train.png")
    # 5 英文、窄螢幕
    c2 = b.new_context(viewport={"width": 320, "height": 700}, locale="en-US"); c2.add_init_script(EMU + SEE + "localStorage.setItem('fitapp.lang','en');localStorage.setItem('fitapp.theme','dark');")
    Q = c2.new_page(); Q.on("pageerror", lambda e: errors.append(str(e))); Q.goto(URL); Q.wait_for_function("typeof prog==='function' && document.querySelector('#view').children.length>0")
    Q.evaluate("tab='me';meView='plan';render()"); fit = "[...document.querySelectorAll('#view *')].every(e=>{const r=e.getBoundingClientRect();return !r.width||(r.left>=-1&&r.right<=innerWidth+1)})"
    check(Q.evaluate(fit) and Q.locator(".plan-head-btns .btn").count() == 4 and Q.inner_text(".back-link").strip() == "Me", "English 320px: program page fits")
    Q.click("[data-action=plan-edit]"); Q.locator(".pe-row").first.click(); Q.locator("[data-action=pe-day]").first.click(); check(Q.evaluate(fit), "English 320px: editor fits"); Q.screenshot(path=OUT / "edit_en_320.png", full_page=True)
    c.close(); c2.close()
print("errors", errors, "FAILS", fails)
