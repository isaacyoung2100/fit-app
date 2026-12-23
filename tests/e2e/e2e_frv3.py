"""好友 v3：列表一列一人、詳細頁互動按鈕、邀請連結；動作進度總覽；今天的分享只放進步的"""
import json, os, sys
from common import *  # noqa: F401,F403
http("DELETE", f"{AUTH}/emulator/v1/projects/demo-gymlog/accounts")
http("DELETE", "http://127.0.0.1:8089/emulator/v1/projects/demo-gymlog/databases/(default)/documents")
SEED = open("e2e_share_train.py", encoding="utf-8").read().split('SEED = """')[1].split('"""')[0]
def code(P):
    assert wait(lambda: P.evaluate("window.cloud.social.get() && window.cloud.social.get().code")), "no code"
    return P.evaluate("window.cloud.social.get().code")
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome")
    def dev(email):
        c, P = device(b); P.on("pageerror", lambda e: errors.append(str(e))); sign_up(P, email); return c, P
    ca, A = dev("amy@test.dev"); cb, B = dev("bob@test.dev")
    A.evaluate(SEED); A.wait_for_timeout(500)
    # 動作進度：預設總覽
    A.evaluate("tab='data'; dataView='ex'; progressGroup=null; progressEx=null; render(); true"); A.wait_for_timeout(300)
    t = A.inner_text("#view"); print(t[:600])
    check("本週變強的動作" in t and A.locator(".grp-ov.active").count() == 1, "overview is default")
    check("+" in A.inner_text(".ov-up-list"), "shows gains")
    A.screenshot(path=OUT / "v3_overview.png", full_page=True)
    A.click(".ov-up-list .an-ex >> nth=0"); A.wait_for_timeout(300); check(A.evaluate("progressEx") not in (None, "an") and A.evaluate("progressGroup") != "總覽", "tap exercise opens its chart")
    A.click(".grp-ov"); A.wait_for_timeout(200); check(A.evaluate("progressGroup") == "總覽", "back to overview")
    # 總覽：不列「下次可以加重」；近 4 週進步照肌群列；各肌群那張圖有格線刻度、平均寫出數字
    txt = A.inner_text("#view"); check("下次可以加重" not in txt, "no add-weight list on overview")
    check("近 4 週各肌群進步" in txt and A.evaluate("[...document.querySelectorAll('.an-ex[data-action=pick-grp]')].every(b=>GROUPS.includes(b.dataset.v))") and A.locator(".an-ex[data-action=pick-grp]").count() >= 1, "4-week progress is listed by muscle group")
    tk = A.evaluate("[...document.querySelectorAll('.ov-g-ticks em')].map(e=>+e.textContent)"); n = A.evaluate("+getComputedStyle(document.querySelector('.ov-groups')).getPropertyValue('--n')")
    check(len(tk) == n + 1 and tk[0] == 0 and all(b - a == tk[1] for a, b in zip(tk, tk[1:])), f"muscle chart has an even scale {tk}")
    over = A.evaluate("(()=>{const m=+[...document.querySelectorAll('.ov-g-ticks em')].pop().textContent;return [...document.querySelectorAll('.ov-g[data-action] .ov-g-track')].every(t=>[...t.children].every(c=>parseFloat(c.style.width||c.style.left)<=100))&&m>0})()")
    check(over and "平均" in A.inner_text(".ov-g[data-action] >> nth=0"), "bars stay inside the scale and the average is written out")
    # 今天的分享：只放進步的
    A.evaluate("openTrainShare('today'); true"); A.wait_for_selector("#modal .share-preview", timeout=15000)
    check(A.locator(".share-mode").count() == 1 and "只放進步的" in A.inner_text(".share-mode .active"), "mode toggle, improved-only default")
    txt = A.evaluate("trainShareText(periodStats('today'))"); print(txt)
    check("💪" in txt and "→" in txt, "share text lists improvements")
    A.screenshot(path=OUT / "v3_share_modal.png")
    A.evaluate("""(async () => { const c = await trainCard(periodStats('today')); return c.toDataURL('image/png'); })()""")
    img = A.evaluate("""(async () => { shareAll = false; const c = await trainCard(periodStats('today')); return c.toDataURL('image/jpeg', .85); })()""")
    import base64; open(OUT / "v3_share_today.jpg", "wb").write(base64.b64decode(img.split(",")[1]))
    A.click(".share-mode button >> nth=1"); A.wait_for_timeout(1200); check(A.evaluate("shareAll") is True, "switch to all exercises")
    A.evaluate("shareAll = false; closeModal(); true")
    # 加好友：視窗
    A.click("[data-tab=friends]"); A.wait_for_timeout(500)
    A.click("[data-action=fr-add-open]"); check("傳邀請連結" in A.inner_text("#modal"), "add modal")
    ka = code(A); A.screenshot(path=OUT / "v3_add.png"); A.click("#modal [data-action=close-modal]")
    # bob 點邀請連結
    B.goto(f"{URL}?add={ka}"); B.wait_for_timeout(2500)
    check(wait(lambda: B.locator("[data-confirm='1']").count() == 1), "bob asked to add amy")
    check("amy" in B.inner_text("#modal") or "amy" in B.inner_text("body"), "dialog names amy")
    B.click("[data-confirm='1']"); check(wait(lambda: "等amy接受" in B.inner_text("#toast") or "已送出" in B.inner_text("#toast")), "request sent: " + B.inner_text("#toast"))
    check("add=" not in B.url, "link param cleaned: " + B.url)
    check(wait(lambda: "想加你好友" in A.inner_text("#view")), "amy sees request"); A.click("[data-action=fr-accept]")
    check(wait(lambda: B.locator(".fr-row-btn .fr-wk").count() == 1), "bob's list row for amy")
    B.screenshot(path=OUT / "v3_list.png", full_page=True)
    # 詳細頁的互動
    B.click(".fr-row-btn"); B.wait_for_timeout(400)
    check(B.locator(".fr-act").count() >= 2 and "戳一下" in B.inner_text(".frd-acts") and B.locator(".fr-act[data-kind=day]").count() == 0 and B.locator(".fr-act[data-kind=poke] .st-q").count() == 3, "one row per thing, stickers right there")
    B.click(".fr-act[data-kind=poke] .st-q[data-s=go]"); B.wait_for_timeout(800)
    check(wait(lambda: "已送出「快去練！」" in B.inner_text(".frd-acts") and B.locator(".fr-act[data-kind=poke] .st-q.on").count() == 1), "sent sticker stays lit")
    B.screenshot(path=OUT / "v3_detail.png", full_page=True)
    # amy：列表有「新」，點進去看到
    A.click("[data-tab=data]"); A.wait_for_timeout(300); A.click("[data-tab=friends]")
    check(wait(lambda: A.locator(".fr-row-btn .fr-new").count() == 1 and "快去練！" in A.inner_text(".fr-row-btn")), "amy's row marked new: " + A.inner_text(".fr-row-btn"))
    A.screenshot(path=OUT / "v3_list_new.png", full_page=True)
    A.click("[data-tab=data]"); A.click("[data-tab=friends]"); check(A.locator(".fr-row-btn .fr-new").count() == 1, "still new until opened")
    A.click(".fr-row-btn"); check(wait(lambda: "bob給你的貼紙" in A.inner_text("#view")) and A.locator(".fr-got-row.new").count() == 1, "received stickers in detail, marked new")
    A.click("[data-action=fr-back]"); check(A.locator(".fr-row-btn .fr-new").count() == 0, "seen after opening")
    # 沒登入時點邀請連結
    cx, X = device(b); X.goto(f"{URL}?add={ka}"); X.wait_for_timeout(1500)
    check("你收到一個好友邀請" in X.inner_text("#view"), "invite card when signed out")
    X.screenshot(path=OUT / "v3_invite_out.png")
    # 貼上整段邀請訊息也能加
    cc, C = dev("eve@test.dev"); C.click("[data-tab=friends]"); C.wait_for_timeout(500); C.click("[data-action=fr-add-open]")
    msg = A.evaluate(f"`加我 Fit App 好友！點這個連結就能加：\\n${{inviteUrl('{ka}')}}\\n（iPhone…）`")
    C.fill("#fr-code", msg.replace("\n", " ")); C.click("#modal [data-action=fr-add]")
    check(wait(lambda: "等amy接受" in C.inner_text("#toast") or "已送出" in C.inner_text("#toast")), "pasted message works: " + C.inner_text("#toast"))
print("errors", errors, "FAILS", fails)
