"""好友分頁：底部分頁、詳細紀錄（每一組 / 進步 / 飲食）、分享飲食和照片的開關、規則（陌生人讀不到）、舊規則退回精簡版"""
import json, os, sys, shutil
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
OLD = len(sys.argv) > 1 and sys.argv[1] == "old"
SEED = open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[0]
DIET = """(async () => {
  const c = document.createElement('canvas'); c.width = c.height = 40; const x = c.getContext('2d'); x.fillStyle = '#c33'; x.fillRect(0, 0, 40, 40);
  const data = c.toDataURL('image/jpeg', .8); const pid = 'p' + Date.now().toString(36) + 'abcd';
  await photoPutLocal(pid, data);
  const k = todayKey();
  state.diet.meals.push({ id: 'm1', date: k, meal: '午餐', name: '雞胸便當', kcal: 650, p: 45, c: 70, f: 15, note: '偷偷備註', at: 1, pid },
                       { id: 'm2', date: k, meal: '晚餐', name: '牛肉麵', kcal: 800, p: 35, c: 90, f: 25, note: '', at: 2 });
  state.diet.weights[k] = 61.5;
  saveState(); window.cloud.changed && window.cloud.changed(); return pid; })()"""
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
def shared(uid, tok):
    st, r = http("GET", f"{FS}/shared/{uid}", token=tok)
    return st, (json.loads(r["fields"]["v"]["stringValue"]) if st == 200 else None), (r.get("fields", {}).get("ph", {}).get("booleanValue") if st == 200 else None)
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(email):
        c, P = device(b); P.on("pageerror", lambda e: errors.append(str(e))); sign_up(P, email); return c, P
    ca, A = dev("amy@test.dev"); cb, B = dev("bob@test.dev"); cc, C = dev("eve@test.dev")
    A.evaluate(SEED); pid = A.evaluate(DIET)
    amy, ta = uid_of("amy@test.dev"); bob, tb = uid_of("bob@test.dev"); eve, te = uid_of("eve@test.dev")
    # 好友在底部分頁，「我的」裡沒有了
    check(B.locator(".tabbar [data-tab]").count() == 5, "5 tabs")
    B.click("[data-tab=me]"); check("好友" not in B.locator("#view .me-link, #view [data-v=friends]").all_inner_texts().__str__(), "no friends link in 我的")
    A.click("[data-tab=friends]"); B.click("[data-tab=friends]"); A.wait_for_timeout(500)
    check(B.evaluate("tab") == "friends" and "加好友" in B.inner_text("#view"), "friends tab renders")
    kb = code(B); A.click("[data-action=fr-add-open]"); A.fill("#fr-code", kb); A.click("#modal [data-action=fr-add]")
    check(wait(lambda: "想加你好友" in B.inner_text("#view")), "request"); B.click("[data-action=fr-accept]")
    check(wait(lambda: B.locator(".fr-row-btn .fr-wk").count() > 0), "friends")
    check(wait(lambda: (shared(amy, tb)[1] or {}).get("ver", 1 if (shared(amy, tb)[1] or {}).get("list") else 0) == (1 if OLD else 2), 20), "amy summary version")
    st, v, ph = shared(amy, tb)
    print("summary chars", len(json.dumps(v, ensure_ascii=False)), "ph", ph)
    if OLD:
        check("x" not in v["list"][0] and "diet" not in v and "prog" not in v, "old rules: small summary only")
        A.wait_for_timeout(500)
        A.click("[data-tab=me]"); check("資料庫規則還沒更新" in A.inner_text("#view"), "amy sees rules warning")
        A.locator("#fr-share-diet").evaluate("e => e.click()"); check(wait(lambda: "規則還沒更新" in A.inner_text("#toast")), "can't share diet: " + A.inner_text("#toast"))
        check(not A.is_checked("#fr-share-diet"), "switch back off")
        B.click("[data-action=fr-open]"); B.wait_for_timeout(500)
        check("還看不到amy的詳細紀錄" in B.inner_text("#view") and "資料庫規則還沒更新" in B.inner_text("#view"), "bob told why")
        B.screenshot(path=OUT / "frd_old.png", full_page=True)
        print("errors", errors, "FAILS", fails); sys.exit()
    check("diet" not in v and "61.5" not in json.dumps(v) and "偷偷備註" not in json.dumps(v, ensure_ascii=False), "no diet / weight / notes by default")
    check(any(x.get("x") for x in v["list"]) and v["prog"] and len(v["wk"]) == 12, "sets, progress, weeks shared")
    # bob 看 amy 的詳細
    B.click("[data-action=fr-open]"); B.wait_for_timeout(400)
    t = B.inner_text("#view")
    check("連續達標" in t and "本週組數" not in t and "最近 12 週的組數" in t and "各肌群組數" in t, "train view")
    check("最近的訓練" not in t.replace("回應最近的訓練", ""), "no recent sessions list")
    check("沒有分享飲食" not in t and B.locator("[data-action=fr-sub][data-v=diet]").count() == 0, "no diet tab")
    B.screenshot(path=OUT / "frd_train.png", full_page=True)
    B.click("[data-action=fr-sub][data-v=prog]"); B.wait_for_timeout(200)
    check(B.locator(".frd-prog").count() >= 3 and B.locator(".frd-spark polyline").count() >= 3, "progress lines")
    B.evaluate("document.querySelectorAll('.frd-prog').forEach((d) => d.open = true); true"); check("（12×8）" in B.inner_text("#view") and "每一組" in B.inner_text("#view"), "each set with drop set in progress")
    B.evaluate("document.querySelector('.frd-prog').open = true; [...document.querySelectorAll('.frd-prog')].slice(1).forEach((d) => d.open = false); true")
    check("+" in B.inner_text("#view"), "shows improvement")
    B.screenshot(path=OUT / "frd_prog.png", full_page=True)
    # amy 打開分享飲食
    A.click("[data-tab=me]"); A.locator("#fr-share-diet").evaluate("e => e.checked || e.click()"); check(wait(lambda: "好友看得到你的飲食了" in A.inner_text("#toast")), "diet on: " + A.inner_text("#toast"))
    check(wait(lambda: B.locator("[data-action=fr-sub][data-v=diet]").count() == 1, 15), "bob gets diet tab")
    B.click("[data-action=fr-sub][data-v=diet]"); B.wait_for_timeout(300); t = B.inner_text("#view")
    check("雞胸便當" in t and "牛肉麵" in t and "1450" in t and "偷偷備註" not in t and "61.5" not in t, "diet view: " + t[:200])
    check(B.locator("img.frd-ph").count() == 0, "no photos yet")
    st, r = http("GET", f"{FS}/users/{amy}/photos/{pid}", token=tb); check(st == 403, f"bob can't read photo before sharing ({st})")
    check(A.locator("#fr-share-photo").count() == 0, "no photo switch: photos stay on the phone")
    B.screenshot(path=OUT / "frd_diet.png", full_page=True)
    st, r = http("GET", f"{FS}/users/{amy}/photos/{pid}", token=te); check(st == 403, f"eve can't read photo ({st})")
    st, r = http("GET", f"{FS}/users/{amy}/photos", token=tb); check(st == 403, f"bob can't list photos ({st})")
    st, r = http("GET", f"{FS}/users/{amy}/meals/x", token=tb); check(st in (403, 404) and st != 200, f"bob can't read meals ({st})")
    check(shared(amy, te)[0] == 403, "eve can't read summary")
    # 換手機重開：開關還在
    A.reload(); A.wait_for_timeout(1500); A.click("[data-tab=me]")
    check(wait(lambda: A.locator("#fr-share-diet").count() and A.is_checked("#fr-share-diet")), "switches kept after reload")
    # 預覽好友看到的我
    A.click("[data-action=fr-open][data-uid='@me']"); A.wait_for_timeout(300); t = A.inner_text("#view")
    check("這是好友看到的你" in t and "連續達標" in t, "preview shows train")
    check(A.locator("#view .st-btn").count() == 0, "no sticker buttons in preview")
    A.click("[data-action=fr-sub][data-v=diet]"); A.wait_for_timeout(300); t = A.inner_text("#view")
    check("雞胸便當" in t and "偷偷備註" not in t and "61.5" not in t, "preview diet, no notes/weight")
    check(A.locator("img.frd-ph").count() == 0, "no photos in preview")
    A.screenshot(path=OUT / "frd_preview.png", full_page=True)
    check(A.evaluate("tab") == "friends", "preview opens in 好友 tab")
    A.click("[data-action=fr-back]"); check("加好友" in A.inner_text("#view"), "back from preview")
    # 關掉飲食：照片也跟著關，規則馬上擋
    A.click("[data-tab=me]"); A.locator("#fr-share-diet").evaluate("e => !e.checked || e.click()"); check(wait(lambda: "看不到你的飲食" in A.inner_text("#toast")), "diet off")
    check(wait(lambda: B.locator("[data-action=fr-sub][data-v=diet]").count() == 0, 15), "bob's diet tab gone")
    st, r = http("GET", f"{FS}/users/{amy}/photos/{pid}", token=tb); check(st == 403, f"photo blocked again ({st})")
    st, v, ph = shared(amy, tb); check("diet" not in v and ph is False, "summary has no diet")
    A.click("[data-tab=me]"); A.click("[data-action=fr-open][data-uid='@me']"); A.wait_for_timeout(300)
    check(A.locator("[data-action=fr-sub][data-v=diet]").count() == 0 and "你沒有分享飲食" in A.inner_text("#view") and "、飲食" in A.inner_text(".frd-preview"), "preview without diet")
    A.click("[data-action=fr-back]")
    # 紅點在好友分頁；貼紙；返回
    B.click("[data-action=fr-back]"); check(B.locator(".fr-row-btn").count() == 1, "back to list")
    B.click("[data-tab=train]"); A.click("[data-tab=friends]")
    A.click(".fr-row-btn"); A.click(".fr-act[data-kind=poke] .st-q[data-s=go]")
    check(wait(lambda: B.evaluate("document.querySelector('.tabbar [data-tab=friends]').classList.contains('has-dot')")), "red dot on 好友 tab")
    check(not B.evaluate("document.querySelector('.tabbar [data-tab=me]').classList.contains('has-dot')"), "no dot on 我的")
    B.click("[data-tab=friends]"); check(wait(lambda: not B.evaluate("document.querySelector('.tabbar [data-tab=friends]').classList.contains('has-dot')")), "dot cleared")
    B.evaluate("location.hash = '#friends'"); B.reload(); B.wait_for_timeout(1500); check(B.evaluate("tab") == "friends", "#friends link opens tab")
print("errors", errors, "FAILS", fails)
